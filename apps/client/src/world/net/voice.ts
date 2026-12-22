import { LOUDNESS_STEPS, RADIO, radioQuality } from '@deadair/shared';
import {
  ConnectionState,
  LocalAudioTrack,
  Room as LiveKitRoom,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import { create } from 'zustand';
import { api, isApiError } from '../../lib/api';
import { useVoicePrefs } from '../../stores/voice-prefs';
import { graph } from '../audio/graph';
import { microphone } from '../audio/microphone';
import { RadioReceiver } from '../audio/radio';
import { VoiceChain } from '../audio/voice-chain';
import { useGameStore } from '../game-store';
import { liveBodies } from './live-poses';
import { useRadioStore } from './radio-store';
import { roomConnection, useRoomStore } from './room-store';
import { speakerVolume } from './speaker-volume';

export type VoiceStatus = 'off' | 'connecting' | 'on' | 'unavailable' | 'denied' | 'error';

interface VoiceState {
  status: VoiceStatus;
  /** True while the microphone is actually sent. */
  transmitting: boolean;
  /** Per user id, from the player list. */
  localMuted: Record<string, boolean>;
  blocked: Record<string, boolean>;
  /** Remote audio tracks currently connected (exposed for the voice smoke test). */
  remoteTracks: number;
}

export const useVoiceStore = create<VoiceState>(() => ({
  status: 'off',
  transmitting: false,
  localMuted: {},
  blocked: {},
  remoteTracks: 0,
}));

interface Speaker {
  element: HTMLAudioElement;
  source: MediaStreamAudioSourceNode;
  chain: VoiceChain;
}

/** `asking`: R went down, the server has not answered yet. */
type RadioKey = 'up' | 'asking' | 'talking' | 'refused';

const UPDATE_MS = 100;
/** The last syllable is still on its way when the channel is given back. */
const TAIL_MS = 260;
const RETRY_MS = 1_000;

/**
 * Voice over LiveKit. The microphone is requested only from `join()` (the "Join voice"
 * button). In the lobby and on the results screen everyone hears everyone (V or open mic).
 * During a round there is only the walkie-talkie: the server says who has the channel, and
 * that one voice comes out of the radio.
 */
class VoiceManager {
  private room: LiveKitRoom | null = null;
  /** Our microphone while LiveKit lets us send it. */
  private mic: LocalAudioTrack | null = null;
  private publishing = false;
  private retryAt = 0;
  private readonly speakers = new Map<string, Speaker>();
  private radio: RadioReceiver | null = null;
  /** User id of whoever comes out of the radio, and until when their tail is heard. */
  private onAir: { userId: string; until: number } | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private unwatch: (() => void)[] = [];
  private openMic = false;
  private talkKey = false;
  private radioKey: RadioKey = 'up';
  /** Newest notice when R went down: older ones are not the answer. */
  private noticeBefore = 0;
  /** What `mic` was last told. */
  private sending = false;
  private sentLevel = 0;

  configure(options: { openMic: boolean }) {
    this.openMic = options.openMic;
    this.update();
  }

  async join(code: string): Promise<void> {
    if (this.room) return;
    useVoiceStore.setState({ status: 'connecting' });
    // Inside the click handler, so the browser allows audio output.
    if (!graph.unlock()) return this.stop('unavailable');
    let token;
    try {
      token = await api.voiceToken(code);
    } catch (error) {
      const unavailable =
        isApiError(error) && (error.code === 'VOICE_UNAVAILABLE' || error.code === 'NETWORK_ERROR');
      return this.stop(unavailable ? 'unavailable' : 'error');
    }
    try {
      const blocks = await api.listBlocks();
      useVoiceStore.setState({ blocked: Object.fromEntries(blocks.map((b) => [b.userId, true])) });
    } catch {
      // Not fatal: block filtering still applies to blocks made during this session.
    }

    this.radio ??= new RadioReceiver(graph);
    const room = new LiveKitRoom({
      adaptiveStream: false,
      dynacast: false,
      // The microphone is ours: it must survive an empty radio and a mute by the host.
      stopLocalTrackOnUnpublish: false,
    });
    this.room = room;
    room
      .on(RoomEvent.TrackSubscribed, (track, publication, participant) =>
        this.attach(track, publication, participant),
      )
      .on(RoomEvent.TrackUnsubscribed, (_track, _publication, participant) =>
        this.detach(participant.identity),
      )
      .on(RoomEvent.ParticipantDisconnected, (participant) => this.detach(participant.identity))
      .on(RoomEvent.Disconnected, () => {
        if (this.room === room) this.stop('off');
      });
    try {
      await room.connect(token.url, token.token, { autoSubscribe: true });
    } catch {
      return this.stop('unavailable');
    }
    try {
      await microphone.open('voice');
    } catch {
      return this.stop('denied');
    }
    if (this.room !== room) return; // left while the browser was asking
    useVoiceStore.setState({ status: 'on' });

    const follow = () => this.update();
    this.unwatch = [
      useGameStore.subscribe(follow),
      useRoomStore.subscribe(follow),
      useRadioStore.subscribe(follow),
    ];
    this.timer = setInterval(follow, UPDATE_MS);
    this.update();
  }

  leave() {
    this.stop('off');
  }

  /** Loudness of our own voice while it is being sent, 0…1 (for the level bars). */
  get level(): number {
    return useVoiceStore.getState().transmitting ? microphone.level : 0;
  }

  /** V: talks in the lobby and on the results screen. */
  setPushToTalk(held: boolean) {
    if (this.talkKey === held) return;
    this.talkKey = held;
    this.update();
  }

  /** R. Returns false when there is nothing to talk with: not in voice, or muted by the host. */
  setRadioKey(held: boolean): boolean {
    if (held) {
      const { players, sessionId } = useRoomStore.getState();
      const muted = players.some((p) => p.sessionId === sessionId && p.muted);
      if (useVoiceStore.getState().status !== 'on' || muted) return false;
      if (this.radioKey !== 'up') return true;
      this.radioKey = 'asking';
      this.noticeBefore = useGameStore.getState().notice?.id ?? 0;
      roomConnection.setRadioKey(true);
    } else if (this.radioKey !== 'up') {
      this.radioKey = 'up';
      roomConnection.setRadioKey(false);
    }
    this.update();
    return true;
  }

  setLocalMute(userId: string, muted: boolean) {
    useVoiceStore.setState((s) => ({ localMuted: { ...s.localMuted, [userId]: muted } }));
    this.update();
  }

  /** Blocked users are unsubscribed (LiveKit stops sending their audio) and silenced. */
  setBlocked(userId: string, blocked: boolean) {
    useVoiceStore.setState((s) => ({ blocked: { ...s.blocked, [userId]: blocked } }));
    const participant = this.room?.remoteParticipants.get(userId);
    participant?.getTrackPublication(Track.Source.Microphone)?.setSubscribed(!blocked);
    if (blocked) this.detach(userId);
  }

  // -------------------------------------------------------------------------

  /** At every change of the round, the players or our radio, and about 10× a second. */
  private update() {
    const playing = useGameStore.getState().view.phase === 'playing';
    this.followChannel(playing);
    this.keepPublished();
    this.transmit(playing);
    this.play(playing);
  }

  /** The server decides who has the channel; the key only asks for it. */
  private followChannel(playing: boolean) {
    if (this.radioKey === 'up') return;
    const { view, notice } = useGameStore.getState();
    const answer = notice && notice.id > this.noticeBefore ? notice.notice : null;
    if (playing && view.radioSpeaker === roomConnection.sessionId) this.radioKey = 'talking';
    else if (
      !playing ||
      this.radioKey === 'talking' ||
      answer === 'radio.busy' ||
      answer === 'radio.empty'
    ) {
      this.radioKey = 'refused';
    }
  }

  /**
   * An empty radio or a mute by the host takes the right to send away, and LiveKit drops our
   * microphone. Back with it as soon as it is allowed again.
   */
  private keepPublished() {
    const { room } = this;
    if (!room || this.publishing || room.state !== ConnectionState.Connected) return;
    const { localParticipant } = room;
    if (localParticipant.getTrackPublication(Track.Source.Microphone)) return;
    this.mic = null;
    const now = performance.now();
    if (!localParticipant.permissions?.canPublish || !microphone.track || now < this.retryAt) {
      return;
    }
    this.publishing = true;
    this.publish(room, microphone.track)
      .catch(() => {
        this.retryAt = performance.now() + RETRY_MS;
      })
      .finally(() => {
        this.publishing = false;
      });
  }

  private async publish(room: LiveKitRoom, track: MediaStreamTrack) {
    // Ours: LiveKit must never reopen or replace the device behind it.
    const mic = new LocalAudioTrack(track, undefined, true);
    // Muted before it is published: not a single word gets out without the talk key.
    await mic.mute();
    await room.localParticipant.publishTrack(mic, {
      source: Track.Source.Microphone,
      forceStereo: false,
    });
    if (this.room !== room) return;
    this.mic = mic;
    this.sending = false;
    this.update();
  }

  private transmit(playing: boolean) {
    const wanted = playing
      ? this.radioKey === 'asking' || this.radioKey === 'talking'
      : this.openMic || this.talkKey;
    const transmitting = this.mic !== null && wanted;
    if (useVoiceStore.getState().transmitting !== transmitting) {
      useVoiceStore.setState({ transmitting });
    }
    if (this.mic && this.sending !== transmitting) {
      this.sending = transmitting;
      void (transmitting ? this.mic.unmute() : this.mic.mute());
    }
    // During a round the server only listens to whoever has the channel.
    const counts = transmitting && (!playing || this.radioKey === 'talking');
    const { level } = microphone;
    this.sendLevel(counts && level > 0 ? Math.max(1, Math.round(level * LOUDNESS_STEPS)) : 0);
  }

  private sendLevel(level: number) {
    if (level === this.sentLevel) return;
    this.sentLevel = level;
    roomConnection.sendVoiceLevel(level);
  }

  /** Who is heard: everyone outside a round, during one only the voice on the radio. */
  private play(playing: boolean) {
    const { localMuted, blocked } = useVoiceStore.getState();
    const { volumes } = useVoicePrefs.getState();
    const { players, sessionId } = useRoomStore.getState();
    const { radioSpeaker } = useGameStore.getState().view;
    const listening = playing && useRadioStore.getState().on;
    const now = performance.now();
    const talker =
      listening && radioSpeaker !== sessionId
        ? players.find((p) => p.sessionId === radioSpeaker)
        : undefined;
    if (talker) this.onAir = { userId: talker.userId, until: now + TAIL_MS };
    else if (!listening || (this.onAir && now > this.onAir.until)) this.onAir = null;

    for (const [userId, { chain }] of this.speakers) {
      const volume = speakerVolume({
        percent: volumes[userId],
        locallyMuted: localMuted[userId],
        blocked: blocked[userId],
      });
      const present = players.some((p) => p.userId === userId);
      if (playing) chain.update(volume, this.onAir?.userId === userId ? 'radio' : 'off');
      else chain.update(volume, present ? 'plain' : 'off');
    }
    const battery = (this.onAir && liveBodies.get(this.onAir.userId)?.battery) ?? 100;
    this.radio?.update(this.onAir !== null, radioQuality((battery / 100) * RADIO.batterySeconds));
  }

  private attach(
    track: RemoteTrack,
    publication: RemoteTrackPublication,
    participant: RemoteParticipant,
  ) {
    const { context } = graph;
    if (track.kind !== Track.Kind.Audio || !context || !this.radio) return;
    if (useVoiceStore.getState().blocked[participant.identity]) {
      publication.setSubscribed(false);
      return;
    }
    this.detach(participant.identity);
    const stream = new MediaStream([track.mediaStreamTrack]);
    // Chrome only feeds a remote WebRTC stream into Web Audio while it is also attached to a
    // media element. The element stays muted: the voice is heard only through the chain.
    const element = new Audio();
    element.muted = true;
    element.srcObject = stream;
    void element.play().catch(() => undefined);
    const source = context.createMediaStreamSource(stream);
    const chain = new VoiceChain(graph, source, this.radio);
    this.speakers.set(participant.identity, { element, source, chain });
    useVoiceStore.setState({ remoteTracks: this.speakers.size });
    this.update();
  }

  private detach(identity: string) {
    const speaker = this.speakers.get(identity);
    if (!speaker) return;
    speaker.source.disconnect();
    speaker.chain.dispose();
    speaker.element.srcObject = null;
    this.speakers.delete(identity);
    useVoiceStore.setState({ remoteTracks: this.speakers.size });
  }

  private stop(status: VoiceStatus) {
    clearInterval(this.timer);
    for (const stop of this.unwatch.splice(0)) stop();
    this.setRadioKey(false);
    for (const identity of [...this.speakers.keys()]) this.detach(identity);
    this.onAir = null;
    this.radio?.update(false, 1);
    this.mic = null;
    const room = this.room;
    this.room = null;
    void room?.disconnect();
    microphone.close('voice');
    this.sendLevel(0);
    useVoiceStore.setState({ status, transmitting: false });
  }
}

export const voice = new VoiceManager();

import {
  createLocalAudioTrack,
  ParticipantEvent,
  Room as LiveKitRoom,
  RoomEvent,
  Track,
  type LocalAudioTrack,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import { doorsBetween } from '@deadair/shared';
import { create } from 'zustand';
import { api, isApiError } from '../../lib/api';
import { useGameStore } from '../game-store';
import { livePoses } from './live-poses';
import { muffle, PANNER_SETTINGS, speakerGain } from './proximity';
import { roomConnection } from './room-store';

export type VoiceStatus = 'off' | 'connecting' | 'on' | 'unavailable' | 'denied' | 'error';

interface VoiceState {
  status: VoiceStatus;
  /** True while the microphone is actually transmitting (open mic, or V held). */
  transmitting: boolean;
  /** False when the host muted us (LiveKit revoked publishing). */
  canPublish: boolean;
  /** Per user id, from the player list. */
  localMuted: Record<string, boolean>;
  volumes: Record<string, number>;
  blocked: Record<string, boolean>;
  /** Remote audio tracks currently playing (exposed for the voice smoke test). */
  remoteTracks: number;
}

export const useVoiceStore = create<VoiceState>(() => ({
  status: 'off',
  transmitting: false,
  canPublish: true,
  localMuted: {},
  volumes: {},
  blocked: {},
  remoteTracks: 0,
}));

interface Speaker {
  element: HTMLAudioElement;
  source: MediaStreamAudioSourceNode;
  gain: GainNode;
  /** Closes when a shut steel door is between us. */
  door: BiquadFilterNode;
  panner: PannerNode;
}

/**
 * Proximity voice over LiveKit. The microphone is requested only from `join()` (the
 * "Join voice" button). Each remote speaker plays through Gain → door filter → Panner (linear
 * distance model: full volume within 3 m, silent beyond 25 m) placed every frame at
 * the speaker's interpolated position, with the camera as the listener.
 */
class VoiceManager {
  private room: LiveKitRoom | null = null;
  private context: AudioContext | null = null;
  private mic: LocalAudioTrack | null = null;
  private readonly speakers = new Map<string, Speaker>();
  private frame = 0;
  private openMic = false;
  private pushToTalk = false;
  private masterVolume = 80;
  private voiceVolume = 100;

  configure(options: { openMic: boolean; masterVolume: number; voiceVolume: number }) {
    this.openMic = options.openMic;
    this.masterVolume = options.masterVolume;
    this.voiceVolume = options.voiceVolume;
    void this.applyTransmit();
  }

  async join(code: string): Promise<void> {
    if (this.room) return;
    useVoiceStore.setState({ status: 'connecting' });
    // Created inside the click handler, so the browser allows audio output.
    this.context = new AudioContext();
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

    const room = new LiveKitRoom({ adaptiveStream: false, dynacast: false });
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
    room.localParticipant.on(ParticipantEvent.IsSpeakingChanged, (speaking: boolean) =>
      roomConnection.setSpeaking(speaking && useVoiceStore.getState().transmitting),
    );
    room.localParticipant.on(ParticipantEvent.ParticipantPermissionsChanged, () => {
      const canPublish = room.localParticipant.permissions?.canPublish ?? false;
      useVoiceStore.setState({ canPublish });
      // The host unmuted us: publish the microphone again.
      if (
        canPublish &&
        this.mic &&
        !room.localParticipant.getTrackPublication(Track.Source.Microphone)
      ) {
        void room.localParticipant.publishTrack(this.mic).then(() => this.applyTransmit());
      }
      if (!canPublish) void this.applyTransmit();
    });

    try {
      await room.connect(token.url, token.token, { autoSubscribe: true });
    } catch {
      return this.stop('unavailable');
    }
    try {
      this.mic = await createLocalAudioTrack({
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });
    } catch {
      return this.stop('denied');
    }
    const canPublish = room.localParticipant.permissions?.canPublish ?? false;
    useVoiceStore.setState({ status: 'on', canPublish });
    if (canPublish)
      await room.localParticipant.publishTrack(this.mic, { source: Track.Source.Microphone });
    await this.applyTransmit();
    const loop = () => {
      this.update();
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  leave() {
    this.stop('off');
  }

  /** Loudness of our own microphone right now, 0…1 (for the level bars). */
  get level(): number {
    return useVoiceStore.getState().transmitting
      ? (this.room?.localParticipant.audioLevel ?? 0)
      : 0;
  }

  setPushToTalk(held: boolean) {
    if (this.pushToTalk === held) return;
    this.pushToTalk = held;
    void this.applyTransmit();
  }

  setLocalMute(userId: string, muted: boolean) {
    useVoiceStore.setState((s) => ({ localMuted: { ...s.localMuted, [userId]: muted } }));
  }

  setVolume(userId: string, volume: number) {
    useVoiceStore.setState((s) => ({ volumes: { ...s.volumes, [userId]: volume } }));
  }

  /** Blocked users are unsubscribed (LiveKit stops sending their audio) and silenced. */
  setBlocked(userId: string, blocked: boolean) {
    useVoiceStore.setState((s) => ({ blocked: { ...s.blocked, [userId]: blocked } }));
    const participant = this.room?.remoteParticipants.get(userId);
    participant?.getTrackPublication(Track.Source.Microphone)?.setSubscribed(!blocked);
    if (blocked) this.detach(userId);
  }

  private async applyTransmit() {
    const transmitting =
      Boolean(this.mic) && useVoiceStore.getState().canPublish && (this.openMic || this.pushToTalk);
    useVoiceStore.setState({ transmitting });
    if (!this.mic) return;
    if (transmitting) await this.mic.unmute();
    else {
      await this.mic.mute();
      roomConnection.setSpeaking(false);
    }
  }

  private attach(
    track: RemoteTrack,
    publication: RemoteTrackPublication,
    participant: RemoteParticipant,
  ) {
    if (track.kind !== Track.Kind.Audio || !this.context) return;
    if (useVoiceStore.getState().blocked[participant.identity]) {
      publication.setSubscribed(false);
      return;
    }
    this.detach(participant.identity);
    const stream = new MediaStream([track.mediaStreamTrack]);
    // Chrome only feeds a remote WebRTC stream into Web Audio while it is also
    // attached to a media element; the element itself stays muted.
    const element = new Audio();
    element.muted = true;
    element.srcObject = stream;
    void element.play().catch(() => undefined);
    const source = this.context.createMediaStreamSource(stream);
    const gain = this.context.createGain();
    const door = new BiquadFilterNode(this.context, { type: 'lowpass', frequency: 20_000 });
    const panner = new PannerNode(this.context, PANNER_SETTINGS);
    source.connect(gain).connect(door).connect(panner).connect(this.context.destination);
    this.speakers.set(participant.identity, { element, source, gain, door, panner });
    useVoiceStore.setState({ remoteTracks: this.speakers.size });
  }

  private detach(identity: string) {
    const speaker = this.speakers.get(identity);
    if (!speaker) return;
    speaker.source.disconnect();
    speaker.gain.disconnect();
    speaker.door.disconnect();
    speaker.panner.disconnect();
    speaker.element.srcObject = null;
    this.speakers.delete(identity);
    useVoiceStore.setState({ remoteTracks: this.speakers.size });
  }

  /** Every frame: listener = camera, each speaker at their interpolated position. */
  private update() {
    const context = this.context;
    if (!context) return;
    const { position, forward, up } = livePoses.listener;
    const listener = context.listener;
    if (listener.positionX) {
      listener.positionX.value = position.x;
      listener.positionY.value = position.y;
      listener.positionZ.value = position.z;
      listener.forwardX.value = forward.x;
      listener.forwardY.value = forward.y;
      listener.forwardZ.value = forward.z;
      listener.upX.value = up.x;
      listener.upY.value = up.y;
      listener.upZ.value = up.z;
    }
    const state = useVoiceStore.getState();
    const { doors } = useGameStore.getState().view;
    for (const [identity, speaker] of this.speakers) {
      const at = livePoses.remote.get(identity);
      if (at) {
        speaker.panner.positionX.value = at.x;
        speaker.panner.positionY.value = at.y;
        speaker.panner.positionZ.value = at.z;
      }
      const shut = at ? doorsBetween(position, at).filter((id) => doors[id] !== 'open').length : 0;
      const through = muffle(shut);
      speaker.door.frequency.setTargetAtTime(through.cutoff, context.currentTime, 0.08);
      speaker.gain.gain.value = at
        ? through.gain *
          speakerGain({
            masterVolume: (this.masterVolume * this.voiceVolume) / 100,
            playerVolume: state.volumes[identity] ?? 100,
            locallyMuted: state.localMuted[identity] ?? false,
            blocked: state.blocked[identity] ?? false,
          })
        : 0;
    }
  }

  private stop(status: VoiceStatus) {
    cancelAnimationFrame(this.frame);
    for (const identity of [...this.speakers.keys()]) this.detach(identity);
    this.mic?.stop();
    this.mic = null;
    const room = this.room;
    this.room = null;
    void room?.disconnect();
    void this.context?.close().catch(() => undefined);
    this.context = null;
    roomConnection.setSpeaking(false);
    useVoiceStore.setState({ status, transmitting: false, remoteTracks: 0, canPublish: true });
  }
}

export const voice = new VoiceManager();

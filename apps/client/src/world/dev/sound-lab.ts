import {
  LOUDNESS_STEPS,
  RADIO,
  radioQuality,
  SOUND,
  type Propagation,
  type Reach,
  type ReverbKind,
} from '@deadair/shared';
import { audio } from '../audio/engine';
import { glide, graph, SpatialEmitter } from '../audio/graph';
import { listenTo } from '../audio/measure';
import { microphone } from '../audio/microphone';
import { RadioReceiver } from '../audio/radio';
import { STEP_VOLUME } from '../audio/steps';
import { VoiceChain } from '../audio/voice-chain';
import { leveled, madeUpVoice } from './test-voice';
import type { SoundMoment } from './sound-scenes';

/** What is heard: something in the building, or a teammate on the radio. */
export type Source = 'person' | 'steps' | 'machine' | 'radio';

/** How far each of them carries. The radio reaches everywhere. */
export const REACHES: Record<Exclude<Source, 'radio'>, Reach> = {
  person: SOUND.calls,
  steps: SOUND.footsteps,
  machine: SOUND.charger,
};

export interface LabReading {
  /** Null on the radio, which has no place. */
  heard: Propagation | null;
  room: ReverbKind;
  /** Seconds of talking left. */
  battery: number;
}

const UPDATE_MS = 100;
const STEP_SECONDS = 0.5;
const LOW_BEEP_SECONDS = 6;

/**
 * The sound test without a room or a server: footsteps, a charging station and one recorded
 * voice through exactly the same engine, emitters and radio as in the game.
 */
export class SoundLab {
  /** Seconds of talking left in the radio. */
  battery: number = RADIO.batterySeconds;
  private voice: GainNode | null = null;
  private call: GainNode | null = null;
  private emitter: SpatialEmitter | null = null;
  private chain: VoiceChain | null = null;
  private radio: RadioReceiver | null = null;
  private recording: AudioBufferSourceNode | null = null;
  private updatedAt = 0;
  private stepAt = 0;
  private beepAt = 0;
  private talking = false;

  /** Inside a click. */
  start() {
    audio.unlock();
    const { context } = graph;
    if (!context || this.voice) return;
    this.voice = context.createGain();
    this.radio = new RadioReceiver(graph);
    this.chain = new VoiceChain(graph, this.voice, this.radio);
    this.call = new GainNode(context, { gain: 0 });
    this.emitter = new SpatialEmitter(graph, { at: graph.ear, reach: REACHES.person });
    this.voice.connect(this.call).connect(this.emitter.input);
    this.useMadeUpVoice();
  }

  private play(buffer: AudioBuffer) {
    this.stopVoice();
    this.recording = new AudioBufferSourceNode(graph.context!, { buffer, loop: true });
    this.recording.connect(this.voice!);
    this.recording.start();
  }

  private stopVoice() {
    this.recording?.stop();
    this.recording?.disconnect();
    this.recording = null;
  }

  useMadeUpVoice() {
    if (graph.context && this.voice) this.play(madeUpVoice(graph.context));
  }

  /** Any signal in place of the voice (used by the browser checks). */
  playNode(node: AudioNode) {
    this.stopVoice();
    node.connect(this.voice!);
  }

  /**
   * Records the player's own voice as others would receive it. It stays in the memory of this
   * page and is never sent anywhere.
   */
  async record(seconds: number, tick: (left: number, level: number) => void): Promise<void> {
    await microphone.open('lab');
    this.stopVoice();
    try {
      const recorder = new MediaRecorder(new MediaStream([microphone.track!]));
      const parts: Blob[] = [];
      recorder.ondataavailable = (event) => parts.push(event.data);
      const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
      recorder.start();
      const began = performance.now();
      const timer = setInterval(() => {
        // Rounded like the number that goes over the network.
        const level = Math.round(microphone.level * LOUDNESS_STEPS) / LOUDNESS_STEPS;
        tick(Math.max(0, seconds - (performance.now() - began) / 1000), level);
      }, 50);
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      clearInterval(timer);
      recorder.stop();
      await done;
      const data = await new Blob(parts, { type: recorder.mimeType }).arrayBuffer();
      this.play(leveled(await graph.context!.decodeAudioData(data)));
    } finally {
      microphone.close('lab');
    }
  }

  /** Every frame. Null `source`: silence. */
  update(moment: SoundMoment, source: Source | null): LabReading | null {
    const { emitter, call, chain, radio } = this;
    const { context } = graph;
    if (!emitter || !call || !chain || !radio || !context) return null;
    graph.setWorld(moment.shut, moment.waterY);
    graph.listen(moment.ear, { x: -Math.sin(moment.yaw), y: 0, z: -Math.cos(moment.yaw) });
    emitter.moveTo(moment.sound);
    audio.placeLoop('charger0', moment.sound);

    const now = performance.now();
    if (source === 'steps' && now - this.stepAt > STEP_SECONDS * 1000) {
      this.stepAt = now;
      audio.footstep(moment.sound, moment.waterY > -1 ? 'water' : 'concrete', STEP_VOLUME.run);
    }
    glide(call.gain, source === 'person' ? 1 : 0, context, 0.05);
    audio.setLoop('charger0', source === 'machine' ? 0.85 : 0, 1.2, 0.1);
    if (now - this.updatedAt >= UPDATE_MS) {
      const seconds = Math.min(0.5, (now - this.updatedAt) / 1000);
      this.updatedAt = now;
      this.transmit(source === 'radio' ? seconds : 0);
    }
    const place = source === 'machine' ? audio.heard('charger0') : emitter.heard;
    return {
      heard: source === 'radio' || source === null ? null : place,
      room: graph.room,
      battery: this.battery,
    };
  }

  /** Talks for `seconds` more, as long as there is battery. */
  private transmit(seconds: number) {
    const talking = seconds > 0 && this.battery > 0;
    if (talking) {
      this.battery = Math.max(0, this.battery - seconds);
      if (this.battery <= RADIO.lowSeconds && performance.now() > this.beepAt) {
        this.beepAt = performance.now() + LOW_BEEP_SECONDS * 1000;
        audio.radioLow();
      }
      if (this.battery === 0) audio.radioOff();
    }
    if (talking !== this.talking) {
      this.talking = talking;
      if (talking) audio.radioKey(true);
    }
    const open = talking && this.battery > 0;
    this.chain?.update(1, open ? 'radio' : 'off');
    this.radio?.update(open, radioQuality(this.battery));
  }

  /** What both ears get, for the level bars. */
  output() {
    return listenTo(graph.output);
  }

  stop() {
    this.stopVoice();
    audio.silence();
    this.chain?.dispose();
    this.radio?.dispose();
    this.emitter?.dispose();
    this.voice?.disconnect();
    this.call?.disconnect();
    this.voice = null;
    this.call = null;
    this.emitter = null;
    this.chain = null;
    this.radio = null;
  }
}

import {
  EYE_OFFSET,
  FALL,
  freshStamina,
  groundAt,
  LADDER_SPEED,
  LOUDNESS_STEPS,
  propagate,
  RADIO,
  radioQuality,
  restStamina,
  SOUND,
  spendStamina,
  SPRINT_SPEED,
  STAMINA,
  WALK_SPEED,
  type Propagation,
  type Reach,
  type ReverbKind,
  type Stamina,
} from '@deadair/shared';
import { Breathing } from '../audio/breath';
import { audio } from '../audio/engine';
import { glide, graph, SpatialEmitter } from '../audio/graph';
import { listenTo } from '../audio/measure';
import { microphone } from '../audio/microphone';
import { RadioReceiver } from '../audio/radio';
import { Feet, stepReach, surfaceOf, type StepSurface } from '../audio/steps';
import { VoiceChain } from '../audio/voice-chain';
import { leveled, madeUpVoice } from './test-voice';
import { HEAD, type SoundMoment } from './sound-scenes';

/** What is heard: something in the building, somebody out of breath, or a teammate on the radio. */
export type Source = 'person' | 'steps' | 'breath' | 'machine' | 'radio';
/** Who is out of breath: this player, or somebody else in the building. */
export type Runner = 'me' | 'man' | 'woman';
/** What the boots do. */
export type Gait = 'walk' | 'run' | 'climb' | 'land';

/** What is under the feet of whoever makes the sound. */
function surface({ sound: { x, y, z }, waterY }: SoundMoment): StepSurface {
  const feet = y - HEAD;
  return surfaceOf(groundAt(x, z, feet, 0.3), waterY - feet);
}

/** How far a sound carries. The radio reaches everywhere. */
export function reachOf(source: Source, moment: SoundMoment | null): Reach {
  if (source === 'steps') return stepReach(moment ? surface(moment) : 'concrete');
  return source === 'breath' ? SOUND.breath : source === 'machine' ? SOUND.charger : SOUND.calls;
}

export interface LabReading {
  /** Null on the radio, which has no place. */
  heard: Propagation | null;
  room: ReverbKind;
  /** Seconds of talking left. */
  battery: number;
  /** Of whoever sprints and rests, over and over. */
  stamina: Stamina;
  resting: boolean;
}

/** Seconds from running empty until the next sprint. */
const REST_SECONDS = 17;
const UPDATE_MS = 100;
/** Seconds between two landings, and how far they fell: a hop, off a crate, a whole floor. */
const LAND_SECONDS = 1.6;
const LAND_METRES = [0.8, 1.8, FALL.hurtMetres];
const LOW_BEEP_SECONDS = 6;

/**
 * The sound test without a room or a server: footsteps, a charging station and one recorded
 * voice through exactly the same engine, emitters and radio as in the game.
 */
export class SoundLab {
  /** Seconds of talking left in the radio. */
  battery: number = RADIO.batterySeconds;
  private runner: Runner = 'me';
  private breathing: Breathing | null = null;
  private stamina = freshStamina();
  private rested = 0;
  private frameAt = 0;
  private voice: GainNode | null = null;
  private call: GainNode | null = null;
  private emitter: SpatialEmitter | null = null;
  private chain: VoiceChain | null = null;
  private radio: RadioReceiver | null = null;
  private recording: AudioBufferSourceNode | null = null;
  private updatedAt = 0;
  gait: Gait = 'walk';
  private readonly feet = new Feet(false);
  private landings = 0;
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
    this.emitter = new SpatialEmitter(graph, { at: graph.ear, reach: SOUND.calls });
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

  /** Starts over with a full bar. */
  sprint(runner: Runner) {
    if (runner !== this.runner) {
      this.breathing?.stop();
      this.breathing = null;
    }
    this.runner = runner;
    this.stamina = freshStamina();
    this.rested = 0;
  }

  /** Sprints until empty, stands still, sprints again. */
  private breathe(seconds: number, moment: SoundMoment, active: boolean) {
    const { runner, stamina } = this;
    this.breathing ??= new Breathing(runner === 'me' ? undefined : { voice: runner, pitch: 1 });
    const at = runner === 'me' ? null : { ...moment.sound, y: moment.sound.y - 0.7 };
    if (!active) {
      this.breathing.update(seconds, null, at);
      return;
    }
    const running = this.rested === 0 && !stamina.exhausted;
    if (running) spendStamina(stamina, seconds / STAMINA.sprintSeconds);
    else {
      restStamina(stamina, seconds, true);
      this.rested += seconds;
      if (this.rested >= REST_SECONDS) this.rested = 0;
    }
    const { level, exhausted } = stamina;
    this.breathing.update(seconds, { level, exhausted, running }, at);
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
    const frame = Math.min(0.05, (now - this.frameAt) / 1000);
    this.frameAt = now;
    this.breathe(frame, moment, source === 'breath');
    if (source === 'steps') this.step(frame, moment);
    glide(call.gain, source === 'person' ? 1 : 0, context, 0.05);
    audio.setLoop('charger0', source === 'machine' ? 0.85 : 0, 1.2, 0.1);
    if (now - this.updatedAt >= UPDATE_MS) {
      const seconds = Math.min(0.5, (now - this.updatedAt) / 1000);
      this.updatedAt = now;
      this.transmit(source === 'radio' ? seconds : 0);
    }
    const place =
      source === 'machine'
        ? audio.heard('charger0')
        : source === 'breath'
          ? this.breathing?.heard
          : source === 'steps'
            ? propagate(moment.sound, moment.ear, moment.shut, reachOf(source, moment))
            : emitter.heard;
    return {
      heard: source === 'radio' || source === null ? null : (place ?? null),
      room: graph.room,
      battery: this.battery,
      stamina: { ...this.stamina },
      resting: this.rested > 0 || this.stamina.exhausted,
    };
  }

  /** At the pace of the game, however fast the scene moves. */
  private step(seconds: number, moment: SoundMoment) {
    const { feet, gait } = this;
    const at = { ...moment.sound, y: moment.sound.y - EYE_OFFSET };
    if (gait === 'climb') feet.climb(at, LADDER_SPEED * seconds);
    else if (gait === 'land') {
      const before = Math.floor(this.landings);
      this.landings += seconds / LAND_SECONDS;
      const n = Math.floor(this.landings);
      if (n !== before) feet.land(at, LAND_METRES[n % LAND_METRES.length]!, surface(moment));
    } else {
      const speed = gait === 'run' ? SPRINT_SPEED : WALK_SPEED;
      feet.walk(at, speed * seconds, gait, surface(moment));
    }
  }

  /** One of the recordings by itself, right in front of the listener. */
  playOne(id: string) {
    audio.recorded(null, { id, rate: 1, volume: 0.5, cutoff: 20_000 });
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
    this.breathing?.stop();
    this.breathing = null;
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

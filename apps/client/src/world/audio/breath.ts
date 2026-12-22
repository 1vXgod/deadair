import { BREATH, SOUND, STAMINA, type Point3, type Propagation } from '@deadair/shared';
import { glide, graph, SpatialEmitter } from './graph';
import { breathClips, recording, type BreathClip, type BreathVoice } from './recordings';

/** What decides how somebody breathes. */
export interface Vitals {
  /** Stamina, 0…1. */
  level: number;
  exhausted: boolean;
  running: boolean;
}

/** One breath in or out, ready to play. */
export interface Breath {
  clip: BreathClip;
  /** Shorter than the recording: it fades early. */
  seconds: number;
  /** Playback speed, and with it the pitch. */
  rate: number;
  /** 0…1. */
  volume: number;
  /** Low-pass in Hz. */
  cutoff: number;
}

const RESTED: Vitals = { level: 1, exhausted: false, running: false };
/** Below this effort nobody starts another breath. */
const AUDIBLE = 0.04;
/** How much easier it gets while still exhausted. */
const EASED = 0.15;
/** One of the recordings that fit best: at most so many, and hardly worse than the best. */
const CHOICE = 4;
const TOLERANCE = 0.4;
/** From the middle of the body to the mouth. */
const MOUTH = 0.7;
/** Seconds of silence after which somebody's place in the sound is given up. */
const LINGER = 3;

const mix = ([calm, hard]: readonly [number, number], share: number) =>
  calm + (hard - calm) * share;
const winded = (level: number) => 0.8 * Math.max(0, 1 - level / STAMINA.breathBelow) ** 1.3;

/**
 * How hard someone breathes, 0 (can't be heard) to 1 (just ran empty). `lowest` is the least
 * stamina since they ran empty: it stays heavy until they can sprint again, and only then calms
 * down.
 */
export function breathEffort(level: number, exhausted: boolean, lowest = 0): number {
  if (!exhausted) return winded(level);
  const back = (level - lowest) / Math.max(0.1, STAMINA.recoverAt - lowest);
  return 1 - EASED * Math.min(1, Math.max(0, back));
}

/** Decides when the next breath comes and what it is like. In, out, in, out, never twice alike. */
export class BreathPattern {
  /** 0…1, follows the stamina with some delay. */
  effort = 0;
  private pace = 0;
  private wait = 0;
  private inhale = true;
  private deep = false;
  private lowest = 1;
  private readonly last = new Map<boolean, string>();

  constructor(
    private readonly voice: BreathVoice,
    private readonly pitch = 1,
    private readonly clips: readonly BreathClip[] = breathClips,
    private readonly random: () => number = Math.random,
  ) {}

  /** Call every frame. Returns the breath that starts now, if one does. */
  update(delta: number, { level, exhausted, running }: Vitals): Breath | null {
    this.lowest = exhausted ? Math.min(this.lowest, level) : 1;
    const target = breathEffort(level, exhausted, this.lowest);
    this.effort = ease(this.effort, target, delta);
    // Runners breathe fast long before they breathe hard.
    this.pace = ease(this.pace, Math.max(target, running ? BREATH.runningPace : 0), delta);
    this.wait -= delta;
    if (this.wait > 0) return null;
    // It never breaks off: whoever breathed in also breathes out.
    if (this.effort < AUDIBLE && this.inhale) return null;
    return this.next();
  }

  private next(): Breath | null {
    const { inhale } = this;
    if (inhale) this.deep = this.random() * BREATH.deepOneIn < 1;
    const hard = this.pace ** 0.8;
    const wanted =
      mix(inhale ? BREATH.inSeconds : BREATH.outSeconds, hard) *
      (this.deep ? 1.25 : 1) *
      this.vary(BREATH.varySeconds);
    const clip = this.pick(inhale, wanted);
    // Still loading.
    if (!clip) return null;
    this.last.set(inhale, clip.id);
    this.inhale = !inhale;
    const pause = mix(inhale ? BREATH.turnSeconds : BREATH.restSeconds, hard) * this.vary(0.3);
    this.wait = wanted + pause;

    const rate = this.pitch * this.vary(BREATH.varyPitch);
    const decibels =
      mix(BREATH.decibels, this.effort ** 0.6) +
      (inhale ? BREATH.inDecibels : 0) +
      (this.deep ? BREATH.varyDecibels : 0) +
      (this.random() * 2 - 1) * BREATH.varyDecibels;
    return {
      clip,
      rate,
      seconds: Math.min(wanted, clip.seconds / rate),
      volume: 10 ** (decibels / 20),
      cutoff: mix(BREATH.cutoff, this.effort) * this.vary(0.12),
    };
  }

  /** One of the recordings that last about as long, but never the last one again. */
  private pick(inhale: boolean, seconds: number): BreathClip | undefined {
    // Too long is no harm, it fades early; too short leaves a hole.
    const misfit = (clip: BreathClip) => {
      const longer = Math.log(clip.seconds / seconds);
      return longer > 0 ? longer : -2 * longer;
    };
    const all = this.clips
      .filter((clip) => clip.voice === this.voice && clip.inhale === inhale)
      .sort((a, b) => misfit(a) - misfit(b));
    // Two at least, so that there is always another one.
    const fitting = all
      .slice(0, CHOICE)
      .filter((clip, i) => i < 2 || misfit(clip) < misfit(all[0]!) + TOLERANCE);
    const others = fitting.filter((clip) => clip.id !== this.last.get(inhale));
    const from = others.length > 0 ? others : fitting;
    return from[Math.min(from.length - 1, Math.floor(this.random() * from.length))];
  }

  private vary(share: number): number {
    return 1 + (this.random() * 2 - 1) * share;
  }
}

/** Out of breath fairly soon, calm again slowly. */
function ease(value: number, target: number, delta: number): number {
  const seconds = target > value ? BREATH.riseSeconds : BREATH.calmSeconds;
  return value + (target - value) * (1 - Math.exp(-delta / seconds));
}

/** Team mates don't all sound alike: the account decides whose recordings and how high. */
export function breathVoice(userId: string): { voice: BreathVoice; pitch: number } {
  let hash = 2_166_136_261;
  for (const char of userId) hash = Math.imul(hash ^ char.charCodeAt(0), 16_777_619);
  // Similar names must not sound similar.
  hash = Math.imul(hash ^ (hash >>> 15), 0x5bd1e995);
  hash = (hash ^ (hash >>> 13)) >>> 0;
  return { voice: hash % 2 === 0 ? 'man' : 'woman', pitch: 0.95 + ((hash >>> 8) % 100) / 1000 };
}

/** Every breath that was played, for the browser tests. `reached` is what arrives here, 0…1. */
export const breathLog: { id: string; own: boolean; volume: number; reached: number }[] = [];

/** Falls from 1 to 0 without a corner at either end. */
const FADE = Float32Array.from({ length: 33 }, (_, i) => 0.5 + 0.5 * Math.cos((Math.PI * i) / 32));

/** Somebody's breathing: in this player's own head, or at a team mate's mouth. */
export class Breathing {
  private readonly pattern: BreathPattern;
  private out: { level: GainNode; echo: GainNode | null; emitter: SpatialEmitter | null } | null =
    null;
  private silentAt = 0;

  /** `voice` and `pitch` of a team mate; nothing for this player. */
  constructor(who?: { voice: BreathVoice; pitch: number }) {
    this.pattern = new BreathPattern(who?.voice ?? 'man', who?.pitch);
  }

  /** How it reaches the listener; null for this player's own and while nothing is heard. */
  get heard(): Propagation | null {
    return this.out?.emitter?.heard ?? null;
  }

  /** Call every frame. `at` is the middle of the body; null for this player. */
  update(delta: number, vitals: Vitals | null, at: Point3 | null) {
    const { context } = graph;
    if (!context || !graph.running) return;
    const breath = this.pattern.update(delta, vitals ?? RESTED);
    if (breath) this.play(context, breath, at);
    if (!this.out) return;
    if (at) this.out.emitter?.moveTo(mouth(at));
    // Whoever talks on the radio comes first.
    glide(this.out.level.gain, graph.radioOpen ? BREATH.underRadio : 1, context, 0.12);
    if (context.currentTime > this.silentAt) this.stop();
  }

  private play(context: AudioContext, breath: Breath, at: Point3 | null) {
    const buffer = recording(breath.clip.id);
    if (!buffer) return;
    this.out ??= this.open(context, at);
    const volume = breath.volume * (at ? BREATH.others : BREATH.own);
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: breath.rate });
    const tone = new BiquadFilterNode(context, {
      type: 'lowpass',
      frequency: breath.cutoff,
      Q: 0,
    });
    const envelope = new GainNode(context, { gain: volume });
    const start = context.currentTime + 0.01;
    // The recordings have soft edges of their own; one that is cut short needs a new one.
    if (breath.seconds < (buffer.duration / breath.rate) * 0.98) {
      const half = breath.seconds / 2;
      envelope.gain.setValueCurveAtTime(
        FADE.map((v) => v * volume),
        start + half,
        half,
      );
    }
    source.connect(tone).connect(envelope).connect(this.out.level);
    source.start(start);
    source.stop(start + breath.seconds + 0.01);
    source.onended = () => {
      source.disconnect();
      tone.disconnect();
      envelope.disconnect();
    };
    this.silentAt = start + breath.seconds + LINGER;
    if (import.meta.env.DEV) {
      const reached = this.out.emitter?.heard.gain ?? 1;
      breathLog.push({ id: breath.clip.id, own: at === null, volume: breath.volume, reached });
    }
  }

  private open(context: AudioContext, at: Point3 | null) {
    const level = context.createGain();
    if (at) {
      const emitter = new SpatialEmitter(graph, { at: mouth(at), reach: SOUND.breath, wet: 0.6 });
      level.connect(emitter.input);
      return { level, echo: null, emitter };
    }
    const echo = new GainNode(context, { gain: 0.12 });
    level.connect(graph.sfx.dry);
    level.connect(echo).connect(graph.sfx.wet);
    return { level, echo, emitter: null };
  }

  /** Gives up the place in the sound. A breath that is still going fades out. */
  stop() {
    const { out } = this;
    this.out = null;
    if (!out || !graph.context) return;
    glide(out.level.gain, 0, graph.context, 0.05);
    setTimeout(() => {
      out.level.disconnect();
      out.echo?.disconnect();
      out.emitter?.dispose();
    }, 400);
  }
}

function mouth(at: Point3): Point3 {
  return { x: at.x, y: at.y + MOUTH, z: at.z };
}

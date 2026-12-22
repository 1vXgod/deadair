import { listenTo } from './measure';
import {
  propagate,
  reverbAt,
  REVERBS,
  SOUND,
  type OpeningId,
  type Point3,
  type Propagation,
  type Reach,
  type ReverbKind,
} from '@deadair/shared';

/**
 * The one audio context of the game and the way every sound gets from its place in the
 * building to the player's ears. Steps, machines and effects all use it:
 *
 *   source → low-pass → bass → volume → HRTF panner → effects → master → limiter → speakers
 *                         └──────────→ echo of the room the listener is in ┘
 *
 * Volume and tone come from the shared acoustics (distance, walls, doors, floors); the panner
 * only does the direction. Ears are bad at telling above from below, so the tone says it too:
 * from the floor above sounds are dull and heavy, from the floor below thin, with more echo.
 * Nothing is ever set in one step, so nothing clicks. Players' voices have no place in the
 * building: they go to `voice`, plain or through the walkie-talkie.
 */

export interface SoundVolumes {
  master: number;
  music: number;
  sfx: number;
  voice: number;
}

const CHECK_MS = 1000 / SOUND.occlusionHz;
/** Speech is mixed this much over the machines, so that it stays understandable. */
const VOICE_LEVEL = 1.25;
const MUSIC_LEVEL = 0.55;
/** Seconds: directions change smoothly between two frames, or fast ones crackle. */
const MOVE_EASE = 0.025;

export class AudioGraph {
  context: AudioContext | null = null;
  master!: GainNode;
  /** The last step before the speakers. */
  output!: AudioNode;
  music!: GainNode;
  /** Sounds in the building: straight to the ears, and into the echo of the room. */
  sfx!: { dry: GainNode; wet: GainNode };
  /** Players talking. */
  voice!: GainNode;
  /** Three seconds of white noise, for everything that hisses, rushes or crackles. */
  noise!: AudioBuffer;

  /** Where the player's head is and what it faces. */
  readonly ear = { x: 0, y: 1.6, z: 0 };
  readonly forward = { x: 0, y: 0, z: -1 };
  /** The room around the listener, as heard. */
  room: ReverbKind = 'tight';
  shut: ReadonlySet<OpeningId> = new Set();
  /** Somebody is coming through on the radio right now: other sounds may step back. */
  radioOpen = false;
  private waterY = -100;

  private readonly emitters = new Set<SpatialEmitter>();
  private readonly echoes = new Map<ReverbKind, GainNode>();
  private volumes: SoundVolumes = { master: 80, music: 60, sfx: 85, voice: 100 };
  private checkedAt = -1e9;

  /** Must run inside a click or key handler the first time (browser autoplay rules). */
  unlock(): AudioContext | null {
    if (typeof AudioContext === 'undefined') return null;
    if (!this.context) this.build(new AudioContext());
    if (this.context?.state === 'suspended') void this.context.resume().catch(() => undefined);
    return this.context;
  }

  get running(): boolean {
    return this.context?.state === 'running';
  }

  private build(context: AudioContext) {
    this.context = context;
    this.master = context.createGain();
    this.output = new DynamicsCompressorNode(context, {
      threshold: -10,
      ratio: 8,
      attack: 0.003,
      release: 0.18,
    });
    this.master.connect(this.output).connect(context.destination);
    this.music = context.createGain();
    this.music.connect(this.master);

    this.noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const echo = context.createGain();
    for (const kind of REVERBS) {
      const buffer = impulse(context, SOUND.reverb[kind]);
      const level = new GainNode(context, { gain: kind === this.room ? 1 : 0 });
      echo.connect(new ConvolverNode(context, { buffer })).connect(level).connect(this.master);
      this.echoes.set(kind, level);
    }
    this.sfx = { dry: context.createGain(), wet: context.createGain() };
    this.sfx.dry.connect(this.master);
    this.sfx.wet.connect(echo);
    this.voice = context.createGain();
    this.voice.connect(this.master);
    this.applyVolumes(0);
    this.check(true);
  }

  /** All from 0 to 100. */
  setVolumes(volumes: SoundVolumes) {
    this.volumes = volumes;
    this.applyVolumes(0.05);
  }

  private applyVolumes(ease: number) {
    if (!this.context) return;
    const { master, music, sfx, voice } = this.volumes;
    glide(this.master.gain, master / 100, this.context, ease);
    glide(this.music.gain, (music / 100) * MUSIC_LEVEL, this.context, ease);
    glide(this.sfx.dry.gain, sfx / 100, this.context, ease);
    glide(this.sfx.wet.gain, sfx / 100, this.context, ease);
    glide(this.voice.gain, (voice / 100) * VOICE_LEVEL, this.context, ease);
  }

  /** What stands between sounds and the listener. */
  setWorld(shut: ReadonlySet<OpeningId>, waterY: number) {
    this.shut = shut;
    this.waterY = waterY;
  }

  /** Every frame: the listener is the camera. Walls and rooms follow about 10× a second. */
  listen(position: Point3, forward: Point3, now = performance.now()) {
    copy(this.ear, position);
    copy(this.forward, forward);
    if (!this.context) return;
    placeListener(this.context, this.ear, this.forward);
    if (now - this.checkedAt < CHECK_MS) return;
    this.checkedAt = now;
    this.check(false);
  }

  /** Looks again at walls, doors and rooms. */
  check(atOnce: boolean) {
    if (!this.context) return;
    this.room = reverbAt(this.ear, this.waterY);
    for (const [kind, level] of this.echoes) {
      const wanted = kind === this.room ? SOUND.reverb[kind].level : 0;
      glide(level.gain, wanted, this.context, atOnce ? 0 : 0.22);
    }
    for (const emitter of this.emitters) emitter.check(atOnce);
  }

  get flooded(): boolean {
    return this.room === 'flooded';
  }

  add(emitter: SpatialEmitter) {
    this.emitters.add(emitter);
  }
  remove(emitter: SpatialEmitter) {
    this.emitters.delete(emitter);
  }
  /** How many sounds have a place right now (shown by the sound test page). */
  get placed(): number {
    return this.emitters.size;
  }
}

/** One sound with a place in the building. Connect anything to `input`. */
export class SpatialEmitter {
  readonly input: GainNode;
  readonly at: { x: number; y: number; z: number };
  /** What arrived at the listener at the last check. */
  heard!: Propagation;

  private readonly context: AudioContext;
  private readonly tone: BiquadFilterNode;
  private readonly bass: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly send: GainNode;
  private readonly panner: PannerNode;
  private readonly reach: Reach;
  private readonly wet: number;

  constructor(
    private readonly graph: AudioGraph,
    options: { at: Point3; reach: Reach; wet?: number },
  ) {
    const context = graph.context!;
    this.context = context;
    this.at = { x: options.at.x, y: options.at.y, z: options.at.z };
    this.reach = options.reach;
    this.wet = options.wet ?? 1;
    this.input = context.createGain();
    // Q 0 dB: no resonance, just duller.
    this.tone = new BiquadFilterNode(context, { type: 'lowpass', frequency: 18_000, Q: 0 });
    this.bass = new BiquadFilterNode(context, {
      type: 'lowshelf',
      frequency: SOUND.floors.bassBelow,
      gain: 0,
    });
    this.level = new GainNode(context, { gain: 0 });
    this.send = new GainNode(context, { gain: 0 });
    // Direction only: volume by distance is ours (rolloff 0 switches the panner's own off).
    this.panner = new PannerNode(context, {
      panningModel: 'HRTF',
      distanceModel: 'linear',
      rolloffFactor: 0,
      positionX: this.at.x,
      positionY: this.at.y,
      positionZ: this.at.z,
    });
    this.input.connect(this.tone).connect(this.bass);
    this.bass.connect(this.level).connect(this.panner).connect(graph.sfx.dry);
    this.bass.connect(this.send).connect(graph.sfx.wet);
    graph.add(this);
    this.check(true);
  }

  moveTo(p: Point3) {
    copy(this.at, p);
    glide(this.panner.positionX, p.x, this.context, MOVE_EASE);
    glide(this.panner.positionY, p.y, this.context, MOVE_EASE);
    glide(this.panner.positionZ, p.z, this.context, MOVE_EASE);
  }

  check(atOnce: boolean) {
    const { graph, context } = this;
    const heard = propagate(this.at, graph.ear, graph.shut, this.reach);
    this.heard = heard;
    const ease = atOnce ? 0 : SOUND.smoothing;
    const { aboveCutoff, aboveBass, aboveLevel, belowBass, belowEcho } = SOUND.floors;
    const above = Math.max(0, heard.above);
    const below = Math.max(0, -heard.above);
    const cutoff = graph.flooded ? Math.min(heard.cutoff, SOUND.floodedCutoff) : heard.cutoff;
    const muffled = cutoff ** (1 - above) * Math.min(cutoff, aboveCutoff) ** above;
    // The echo of a far sound falls less than the sound itself, and ends where it ends.
    const echo = heard.gain ** 0.6 * (1 + below * (belowEcho - 1));
    glide(this.level.gain, heard.gain * (1 - above * (1 - aboveLevel)), context, ease);
    glide(this.send.gain, this.wet * echo, context, ease);
    glide(this.tone.frequency, muffled, context, ease);
    glide(this.bass.gain, above * aboveBass + below * belowBass, context, ease);
  }

  dispose() {
    this.graph.remove(this);
    for (const node of [this.input, this.tone, this.bass, this.level, this.send, this.panner]) {
      node.disconnect();
    }
  }
}

/** Last value each parameter was sent to: unchanged targets cost nothing. */
const targets = new WeakMap<AudioParam, number>();

/** Moves a parameter smoothly; `ease` 0 sets it at once (only before a sound starts). */
export function glide(param: AudioParam, value: number, context: BaseAudioContext, ease: number) {
  if (ease <= 0) {
    param.cancelScheduledValues(0);
    param.value = value;
  } else if (targets.get(param) !== value) {
    param.setTargetAtTime(value, context.currentTime, ease);
  }
  targets.set(param, value);
}

function copy(to: { x: number; y: number; z: number }, from: Point3) {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}

/** Firefox still has only the older methods for the listener. */
interface OldListener {
  setPosition(x: number, y: number, z: number): void;
  setOrientation(x: number, y: number, z: number, ux: number, uy: number, uz: number): void;
}

function placeListener(context: AudioContext, at: Point3, forward: Point3) {
  const { listener } = context;
  // The head never tilts sideways: up follows from where it looks.
  const flat = Math.hypot(forward.x, forward.z);
  const up =
    flat < 1e-4
      ? { x: 0, y: 0, z: forward.y > 0 ? 1 : -1 }
      : { x: (-forward.x * forward.y) / flat, y: flat, z: (-forward.z * forward.y) / flat };
  if ('positionX' in listener) {
    const values = [
      [listener.positionX, at.x],
      [listener.positionY, at.y],
      [listener.positionZ, at.z],
      [listener.forwardX, forward.x],
      [listener.forwardY, forward.y],
      [listener.forwardZ, forward.z],
      [listener.upX, up.x],
      [listener.upY, up.y],
      [listener.upZ, up.z],
    ] as const;
    for (const [param, value] of values) glide(param, value, context, MOVE_EASE);
  } else {
    const old = listener as unknown as OldListener;
    old.setPosition(at.x, at.y, at.z);
    old.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
  }
}

/** A room's echo made from noise: decays by 60 dB in `seconds` and gets duller on the way. */
function impulse(
  context: BaseAudioContext,
  { seconds, cutoff, delay }: { seconds: number; cutoff: number; delay: number },
): AudioBuffer {
  const rate = context.sampleRate;
  const start = Math.round(rate * delay);
  const length = start + Math.ceil(rate * seconds);
  const buffer = context.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let low = 0;
    for (let i = start; i < length; i++) {
      const t = (i - start) / rate / seconds;
      const k = 1 - Math.exp((-2 * Math.PI * cutoff * (1 - 0.6 * t)) / rate);
      low += (Math.random() * 2 - 1 - low) * k;
      data[i] = low * Math.exp(-6.9 * t);
    }
  }
  return buffer;
}

export const graph = new AudioGraph();

// Development builds let the browser tests measure what comes out.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__deadairSound = { graph, listenTo };
}

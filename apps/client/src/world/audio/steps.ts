import {
  FALL,
  groundAt,
  PLAYER_CENTER_Y,
  roomAt,
  SOUND,
  STEPS,
  type Ground,
  type Point3,
} from '@deadair/shared';
import { waterSurface } from '../facility/water-surface';
import { audio } from './engine';
import { graph } from './graph';
import { recordingIds } from './recordings';

/** Under somebody's feet. Every surface has its own recordings. */
export type StepSurface = 'stairs' | 'grate' | 'concrete' | 'water';
/** Recordings of one kind: stairs-1.wav, stairs-2.wav and so on. */
export type StepKind = StepSurface | 'rung' | 'grab' | 'creak' | 'land-floor' | 'land-metal';

/** How deep the feet of someone whose middle is at `p` are under water. */
export function waterDepth(p: Point3): number {
  return roomAt(p, 1) ? waterSurface.y - (p.y - PLAYER_CENTER_Y) : 0;
}

/** Metal steps ring longer than the grates of the gallery. */
export function surfaceOf(ground: Ground | null, depth: number): StepSurface {
  if (depth > 0.05) return 'water';
  if (!ground?.metal) return 'concrete';
  return ground.room === 'stairs' ? 'stairs' : 'grate';
}

/** What someone whose middle is at `p` walks on. */
export function stepSurface(p: Point3): StepSurface {
  return surfaceOf(groundAt(p.x, p.z, p.y - PLAYER_CENTER_Y, 0.3), waterDepth(p));
}

/** How far a step carries. Metal further than concrete and water. */
export const stepReach = (surface: StepSurface) =>
  surface === 'stairs' || surface === 'grate' ? SOUND.metalSteps : SOUND.footsteps;

/** One recording as it is played. */
export interface StepSound {
  id: string;
  /** Speed, and with it pitch: 1 as recorded. */
  rate: number;
  volume: number;
  cutoff: number;
}

/** Chooses recordings so that nobody hears the same one twice in a row. */
export class StepPicker {
  private readonly recent = new Map<StepKind, string[]>();

  constructor(
    private readonly pitch = 1,
    private readonly ids: (kind: StepKind) => readonly string[] = recordingIds,
    private readonly random: () => number = Math.random,
  ) {}

  next(kind: StepKind, { decibels, cutoff }: { decibels: number; cutoff: number }) {
    const all = this.ids(kind);
    if (all.length === 0) return null;
    const recent = this.recent.get(kind) ?? [];
    const fresh = all.filter((id) => !recent.includes(id));
    const id = fresh[Math.min(fresh.length - 1, Math.floor(this.random() * fresh.length))]!;
    const memory = Math.min(STEPS.remember, all.length - 1);
    this.recent.set(kind, memory > 0 ? [...recent, id].slice(-memory) : []);
    const vary = () => this.random() * 2 - 1;
    return {
      id,
      rate: this.pitch * (1 + vary() * STEPS.varyPitch),
      volume: 10 ** ((decibels + vary() * STEPS.varyDecibels) / 20),
      cutoff: cutoff * (1 + vary() * 0.12),
    } satisfies StepSound;
  }
}

/** Every step, grab and landing that was played, for the browser tests. */
export const stepLog: (StepSound & { at: Point3; own: boolean })[] = [];

const mix = ([from, to]: readonly [number, number], share: number) => from + (to - from) * share;

/**
 * Somebody's boots and hands. They count what was actually covered, and the figure is drawn from
 * the same count, so every sound falls on the moment a foot or a hand lands.
 */
export class Feet {
  /** Steps taken, or boots set on the ladder. A foot lands at every whole number. */
  taken = 0;
  private readonly picker: StepPicker;

  /** `own`: this player's. `pitch`: not everybody weighs the same. */
  constructor(
    private readonly own: boolean,
    pitch = 1,
  ) {
    this.picker = new StepPicker(pitch);
  }

  /** On the ground: `metres` further along the floor. `at` is always the middle of the body. */
  walk(at: Point3, metres: number, gait: 'walk' | 'run', surface = stepSurface(at)) {
    const before = this.taken;
    this.taken += metres / STEPS.strideMetres[gait];
    if (Math.floor(this.taken) !== Math.floor(before)) {
      this.play(at, surface, STEPS[gait], stepReach(surface));
    }
  }

  /** On the ladder: `metres` up or down. A boot at every whole number, a hand halfway between. */
  climb(at: Point3, metres: number) {
    const before = this.taken;
    this.taken += Math.abs(metres) / STEPS.climbMetres;
    if (Math.floor(this.taken) !== Math.floor(before)) {
      this.play(at, 'rung', STEPS.boot, SOUND.metalSteps);
      if (Math.random() * STEPS.creakOneIn < 1) {
        this.play(at, 'creak', STEPS.creak, SOUND.metalSteps, 0);
      }
    }
    if (Math.floor(this.taken + 0.5) !== Math.floor(before + 0.5)) {
      this.play(at, 'grab', STEPS.hand, SOUND.metalSteps, HANDS);
    }
  }

  /** Pushes off for a jump. */
  takeOff(at: Point3, surface = stepSurface(at)) {
    this.play(at, surface, STEPS.takeOff, stepReach(surface));
  }

  /** Comes down after falling `metres`: both boots at once, heavier the further it was. */
  land(at: Point3, metres: number, surface = stepSurface(at)) {
    const weight = Math.min(1, Math.max(0, metres / FALL.hurtMetres));
    const strength = {
      decibels: mix(STEPS.land.decibels, weight),
      cutoff: mix(STEPS.land.cutoff, weight),
    };
    const reach = weight === 1 ? SOUND.crash : stepReach(surface);
    const metal = surface === 'stairs' || surface === 'grate';
    this.play(at, metal ? 'land-metal' : 'land-floor', strength, reach);
    if (surface === 'water') this.play(at, 'water', strength, reach);
  }

  private play(
    at: Point3,
    kind: StepKind,
    strength: { decibels: number; cutoff: number },
    reach: { full: number; silent: number },
    height = FEET,
  ) {
    const sound = this.picker.next(kind, strength);
    if (!sound) return;
    // Whoever talks on the radio comes first.
    const volume = sound.volume * (graph.radioOpen ? STEPS.underRadio : 1);
    audio.recorded({ x: at.x, y: at.y + height, z: at.z, reach }, { ...sound, volume });
    if (import.meta.env.DEV) stepLog.push({ ...sound, volume, at: { ...at }, own: this.own });
  }
}

/** Boots and hands, from the middle of the body. */
const FEET = -0.8;
const HANDS = 0.5;

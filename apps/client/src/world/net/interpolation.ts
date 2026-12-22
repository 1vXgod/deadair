import { MOVEMENT_STATES, NETWORK_TICK_HZ } from '@deadair/shared';

/**
 * Snapshot interpolation for remote players. Each server patch (20 Hz) adds a sample, and
 * everyone is drawn a little in the past, between the two samples around that moment: motion is
 * smooth although updates are discrete and never arrive evenly.
 *
 * When the connection stutters, three things keep it calm. The delay grows to what the last
 * seconds would have needed. If the samples run out all the same, the last pose is held rather
 * than guessed. And when the missing samples then arrive all at once, the figure hurries after
 * them along the way it really took (round the landing, not through the railing) instead of
 * jumping.
 */

export const INTERPOLATION_DELAY_MS = 100;
/** Longest delay while the connection stutters. */
export const MAX_DELAY_MS = 250;
/** Samples older than this (relative to the newest) are dropped. */
const BUFFER_SPAN_MS = 1000;
const TICK_MS = 1000 / NETWORK_TICK_HZ;
const IDLE = MOVEMENT_STATES.indexOf('idle');

/** Updates that came late are remembered this long. */
const MEMORY_MS = 4000;
/** No delay could hide a longer silence. */
const LONGEST_STUTTER_MS = 600;
/** How fast the delay grows and shrinks, in milliseconds per millisecond. */
const GROW = 0.25;
const SHRINK = 0.05;

/** Metres per second at which a figure hurries after its place, when it is behind... */
export const CATCH_UP_SPEED = 9;
/** ...or faster, so that it never takes much longer than this (seconds). */
const CATCH_UP_SECONDS = 0.4;
/** Further away than this somebody was put somewhere else, and is not late. */
const MOVED_METRES = 10;

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: number;
}

interface Sample extends Pose {
  t: number;
  /** Counts up, also when samples arrive at the same moment. */
  n: number;
}

/** Shortest signed angle from `from` to `to`, in (-π, π]. */
export function angleDelta(from: number, to: number): number {
  const d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) return d - 2 * Math.PI;
  if (d <= -Math.PI) return d + 2 * Math.PI;
  return d;
}

export function lerpAngle(from: number, to: number, t: number): number {
  return from + angleDelta(from, to) * t;
}

/** Between two poses, 0…1. */
function between(a: Pose, b: Pose, f: number): Pose {
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    yaw: lerpAngle(a.yaw, b.yaw, f),
    state: f < 0.5 ? a.state : b.state,
  };
}

const apart = (a: Pose, b: Pose) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

export class SnapshotBuffer {
  private readonly samples: Sample[] = [];
  private count = 0;
  /** Updates that came later than they should have, and how late. */
  private late: { t: number; gap: number }[] = [];
  /** What is on the screen, and the last sample on the way there. */
  private drawn: { pose: Pose; passed: number; at: number } | null = null;
  /** How far in the past everything is drawn (ms). */
  delay = INTERPOLATION_DELAY_MS;

  push(t: number, pose: Pose): void {
    const last = this.samples.at(-1);
    if (last && t < last.t) return; // out of order: ignore
    const gap = last ? t - last.t : 0;
    if (last && gap > TICK_MS * 1.5) {
      if (last.state === IDLE) {
        // They stood still all the time, and did not creep here since the last update.
        this.samples.push({ ...last, t: t - TICK_MS, n: ++this.count });
      } else if (gap < LONGEST_STUTTER_MS) this.late.push({ t, gap });
    }
    this.samples.push({ ...pose, t, n: ++this.count });
    while (this.samples.length > 2 && this.samples[0]!.t < t - BUFFER_SPAN_MS) this.samples.shift();
  }

  get size(): number {
    return this.samples.length;
  }

  latest(): Pose | undefined {
    return this.samples.at(-1);
  }

  /** Where they were `delay` ms before `now`, and the last sample before that moment. */
  private find(now: number, delay: number): { pose: Pose; passed: number } | undefined {
    const renderTime = now - delay;
    const samples = this.samples;
    const first = samples[0];
    if (!first) return undefined;
    if (renderTime <= first.t) return { pose: first, passed: first.n };
    for (let i = samples.length - 1; i > 0; i--) {
      const a = samples[i - 1]!;
      const b = samples[i]!;
      if (renderTime >= a.t && renderTime <= b.t) {
        // Nobody runs across the building within one update: they were put there.
        if (renderTime < b.t && apart(a, b) > MOVED_METRES) return { pose: a, passed: a.n };
        const span = b.t - a.t;
        const f = span > 0 ? (renderTime - a.t) / span : 1;
        return { pose: between(a, b, f), passed: f < 1 ? a.n : b.n };
      }
    }
    // Past the newest sample: hold the last pose (no extrapolation).
    const last = samples.at(-1)!;
    return { pose: last, passed: last.n };
  }

  /** Where they were `delay` ms before `now`. */
  sample(now: number, delay = INTERPOLATION_DELAY_MS): Pose | undefined {
    return this.find(now, delay)?.pose;
  }

  /** The pose to draw in this frame. */
  draw(now: number): Pose | undefined {
    const seconds = this.drawn ? Math.max(0, now - this.drawn.at) / 1000 : 0;
    this.adapt(now, seconds);
    const goal = this.find(now, this.delay);
    if (!goal) return undefined;
    if (!this.drawn || seconds > 1 || apart(this.drawn.pose, goal.pose) > MOVED_METRES) {
      this.drawn = { ...goal, at: now };
      return goal.pose;
    }
    const { drawn } = this;
    drawn.at = now;
    const { passed } = drawn;
    const way: { pose: Pose; passed: number }[] = [
      ...this.samples
        .filter(({ n }) => n > passed && n <= goal.passed)
        .map((s) => ({ pose: s, passed: s.n })),
      goal,
    ];
    let length = 0;
    let from = drawn.pose;
    for (const { pose } of way) {
      length += apart(from, pose);
      from = pose;
    }
    let left = Math.max(CATCH_UP_SPEED, length / CATCH_UP_SECONDS) * seconds;
    for (const next of way) {
      const distance = apart(drawn.pose, next.pose);
      if (distance > left) {
        drawn.pose = { ...between(drawn.pose, next.pose, left / distance), state: next.pose.state };
        break;
      }
      left -= distance;
      drawn.pose = next.pose;
      drawn.passed = next.passed;
    }
    return drawn.pose;
  }

  /** Draws further in the past while updates come late, and gets back when they don't. */
  private adapt(now: number, seconds: number) {
    this.late = this.late.filter(({ t }) => now - t < MEMORY_MS);
    const latest = Math.max(0, ...this.late.map(({ gap }) => gap));
    const wanted = Math.min(MAX_DELAY_MS, Math.max(INTERPOLATION_DELAY_MS, latest * 1.1));
    const change = (wanted > this.delay ? GROW : SHRINK) * Math.min(seconds, 0.1) * 1000;
    this.delay += Math.min(change, Math.max(-change, wanted - this.delay));
  }
}

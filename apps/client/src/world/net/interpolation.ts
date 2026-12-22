/**
 * Snapshot interpolation for remote players. Each server patch (20 Hz) adds a sample;
 * rendering happens INTERPOLATION_DELAY_MS in the past, between the two samples that
 * surround that moment, so motion is smooth even though updates are discrete and
 * arrive with jitter. If the buffer runs dry (a late packet), the last known pose is
 * held rather than guessed, which avoids rubber-banding when the real data arrives.
 */

export const INTERPOLATION_DELAY_MS = 100;
/** Samples older than this (relative to the newest) are dropped. */
const BUFFER_SPAN_MS = 1000;

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: number;
}

interface Sample extends Pose {
  t: number;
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

export class SnapshotBuffer {
  private readonly samples: Sample[] = [];

  push(t: number, pose: Pose): void {
    const last = this.samples.at(-1);
    if (last && t < last.t) return; // out of order: ignore
    this.samples.push({ ...pose, t });
    while (this.samples.length > 2 && this.samples[0]!.t < t - BUFFER_SPAN_MS) this.samples.shift();
  }

  get size(): number {
    return this.samples.length;
  }

  latest(): Pose | undefined {
    return this.samples.at(-1);
  }

  /** The pose to draw at `now` (ms), INTERPOLATION_DELAY_MS behind the newest data. */
  sample(now: number, delay = INTERPOLATION_DELAY_MS): Pose | undefined {
    const renderTime = now - delay;
    const samples = this.samples;
    if (samples.length === 0) return undefined;
    const first = samples[0]!;
    if (renderTime <= first.t) return first;
    for (let i = samples.length - 1; i > 0; i--) {
      const a = samples[i - 1]!;
      const b = samples[i]!;
      if (renderTime >= a.t && renderTime <= b.t) {
        const span = b.t - a.t;
        const f = span > 0 ? (renderTime - a.t) / span : 1;
        return {
          x: a.x + (b.x - a.x) * f,
          y: a.y + (b.y - a.y) * f,
          z: a.z + (b.z - a.z) * f,
          yaw: lerpAngle(a.yaw, b.yaw, f),
          state: f < 0.5 ? a.state : b.state,
        };
      }
    }
    // Render time is past the newest sample: hold the last pose (no extrapolation).
    return samples.at(-1);
  }
}

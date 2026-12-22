import { SPRINT_SPEED } from '@deadair/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  angleDelta,
  CATCH_UP_SPEED,
  INTERPOLATION_DELAY_MS,
  MAX_DELAY_MS,
  SnapshotBuffer,
  type Pose,
} from './interpolation';
import { parseNetSim, RESEND_MS, SlowLine } from './netsim';
import { speakerVolume } from './speaker-volume';

const pose = (x: number, yaw = 0, state = 1) => ({ x, y: 1, z: 0, yaw, state });
const FRAME = 1000 / 60;
const distance = (a: Pose, b: Pose) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

/** Draws at 60 frames per second while `arrivals` (time, pose) come in; returns every frame. */
function watch(arrivals: readonly (readonly [number, Pose])[], until: number) {
  const buffer = new SnapshotBuffer();
  const waiting = [...arrivals];
  const frames: { t: number; pose: Pose; delay: number }[] = [];
  for (let t = 0; t < until; t += FRAME) {
    while (waiting[0] && waiting[0][0] <= t) buffer.push(...waiting.shift()!);
    const drawn = buffer.draw(t);
    if (drawn) frames.push({ t, pose: { ...drawn }, delay: buffer.delay });
  }
  return frames;
}

/** Someone who walks along at `speed`, as sent every 50 ms; `late` says when it arrives. */
const walker = (
  speed: number,
  seconds: number,
  late: (sentAt: number) => number,
  at: (metres: number) => Pose = pose,
) =>
  Array.from({ length: seconds * 20 + 1 }, (_, i) => {
    const sent = i * 50;
    return [late(sent), at((speed * sent) / 1000)] as const;
  });

/** Metres per second from one frame to the next. */
const speeds = (frames: { pose: Pose }[]) =>
  frames.slice(1).map((frame, i) => (distance(frames[i]!.pose, frame.pose) / FRAME) * 1000);

describe('SnapshotBuffer', () => {
  it('renders 100 ms in the past, interpolating between surrounding samples', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(1000, pose(0));
    buffer.push(1050, pose(1));
    buffer.push(1100, pose(2));
    expect(buffer.sample(1100 + INTERPOLATION_DELAY_MS)?.x).toBe(2);
    expect(buffer.sample(1025 + INTERPOLATION_DELAY_MS)?.x).toBeCloseTo(0.5);
    expect(buffer.sample(1075 + INTERPOLATION_DELAY_MS)?.x).toBeCloseTo(1.5);
  });

  it('holds the last pose when data is late instead of extrapolating', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(0, pose(0));
    buffer.push(50, pose(1));
    expect(buffer.sample(500)?.x).toBe(1);
  });

  it('produces evenly spaced positions from jittery arrivals (no visible jitter)', () => {
    const buffer = new SnapshotBuffer();
    // Moving 1 m per 50 ms, but samples arrive with ±15 ms jitter on their timestamps.
    const jitter = [0, 12, -9, 15, -14, 5, -3, 11, -12, 8];
    jitter.forEach((j, i) => buffer.push(i * 50 + j, pose(i)));
    const xs = [200, 216, 233, 250, 266, 283, 300].map(
      (t) => buffer.sample(t + INTERPOLATION_DELAY_MS)!.x,
    );
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!);
  });

  it('interpolates yaw the short way round', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(0, pose(0, 6.2));
    buffer.push(100, pose(0, 0.1));
    const yaw = buffer.sample(50 + INTERPOLATION_DELAY_MS)!.yaw;
    expect(Math.abs(angleDelta(yaw, 0))).toBeLessThan(0.15);
    expect(angleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6);
  });

  it('ignores out-of-order samples', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(100, pose(5));
    buffer.push(50, pose(9));
    expect(buffer.size).toBe(1);
  });

  it('hurries after samples that come late, and never jumps', () => {
    // From second 1 on nothing comes for 0.4 s, then everything at once.
    const stuck = (t: number) => (t > 1000 && t < 1400 ? 1400 : t);
    const frames = watch(walker(SPRINT_SPEED, 3, stuck), 3000);
    for (const speed of speeds(frames)) expect(speed).toBeLessThan(CATCH_UP_SPEED * 1.01);
    for (let i = 1; i < frames.length; i++) {
      expect(frames[i]!.pose.x).toBeGreaterThanOrEqual(frames[i - 1]!.pose.x);
    }
    // A second later they are where they should be, and just as fast.
    const { t, pose: end, delay } = frames.at(-1)!;
    expect(end.x).toBeCloseTo((SPRINT_SPEED * (t - delay)) / 1000, 1);
    expect(speeds(frames.slice(-20)).every((s) => Math.abs(s - SPRINT_SPEED) < 0.6)).toBe(true);
  });

  it('hurries along the way they took: round a corner, not through it', () => {
    // Up to x = 3, then back beside it, like the two flights of a staircase.
    const corner = (m: number): Pose =>
      m < 3 ? { ...pose(m) } : m < 4.5 ? { ...pose(3), z: m - 3 } : { ...pose(7.5 - m), z: 1.5 };
    const stuck = (t: number) => (t > 500 && t < 1200 ? 1200 : t);
    const frames = watch(walker(4.5, 2, stuck, corner), 2400);
    for (const { pose: p } of frames) {
      const off = Math.min(
        Math.hypot(Math.max(0, p.x - 3), p.z),
        Math.hypot(p.x - 3, Math.max(0, p.z - 1.5)),
        Math.hypot(Math.max(0, p.x - 3), p.z - 1.5),
      );
      expect(off).toBeLessThan(0.08);
    }
    expect(Math.max(...speeds(frames))).toBeLessThan(12);
  });

  it('draws further in the past while the connection stutters, and gets back afterwards', () => {
    // Every fifth update holds up the ones behind it for 0.15 s.
    const uneven = (t: number) => {
      const held = Math.floor(t / 250) * 250;
      return t < 5000 ? Math.max(t, held + 150) : t;
    };
    const frames = watch(walker(3, 14, uneven), 14_000);
    const delays = frames.map(({ delay }) => delay);
    expect(Math.max(...delays)).toBeGreaterThan(INTERPOLATION_DELAY_MS + 40);
    expect(Math.max(...delays)).toBeLessThanOrEqual(MAX_DELAY_MS);
    expect(delays.at(-1)).toBeCloseTo(INTERPOLATION_DELAY_MS, 0);
    // Once it has got used to that, nobody stops in the middle of a walk any more.
    const steady = frames.filter(({ t }) => t > 2000 && t < 5000);
    expect(Math.min(...speeds(steady))).toBeGreaterThan(0.5);
  });

  it('starts from where they stood, however long ago that was', () => {
    const IDLE = 0;
    const frames = watch(
      [
        [0, pose(0, 0, IDLE)],
        ...walker(
          3,
          1,
          (t) => 4000 + t,
          (m) => pose(m + 0.15),
        ),
      ],
      5000,
    );
    expect(Math.max(...speeds(frames))).toBeLessThan(3.5);
  });

  it('shows somebody who was put elsewhere there at once', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(0, pose(0));
    expect(buffer.draw(150)?.x).toBe(0);
    buffer.push(200, pose(40));
    expect(buffer.draw(150 + FRAME)?.x).toBe(0);
    expect(buffer.draw(450)?.x).toBe(40);
  });
});

describe('volume per player', () => {
  it('follows the slider and is nothing for muted or blocked players', () => {
    const nobody = { percent: undefined, locallyMuted: undefined, blocked: undefined };
    expect(speakerVolume(nobody)).toBe(1);
    expect(speakerVolume({ ...nobody, percent: 50 })).toBe(0.5);
    expect(speakerVolume({ ...nobody, percent: 200 })).toBe(2);
    expect(speakerVolume({ ...nobody, percent: 200, locallyMuted: true })).toBe(0);
    expect(speakerVolume({ ...nobody, blocked: true })).toBe(0);
  });
});

describe('dev network simulator', () => {
  it('only runs in development and clamps its settings', () => {
    expect(parseNetSim('?netsim=150,0.05', false)).toBeNull();
    expect(parseNetSim('?netsim=150,0.05', true)).toEqual({ latencyMs: 150, loss: 0.05 });
    expect(parseNetSim('?netsim=99999,5', true)).toEqual({ latencyMs: 2000, loss: 0.9 });
    expect(parseNetSim('?room=ABCDE', true)).toBeNull();
  });

  describe('delivers', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('late, but in order: a lost message holds up the ones behind it', () => {
      const got: [number, number][] = [];
      // Jitter and loss for each message: the second one is lost.
      const random = [0.5, 0.9, 0.5, 0.01, 0.5, 0.9, 0.5, 0.9];
      const line = new SlowLine({ latencyMs: 100, loss: 0.1 }, () => random.shift()!);
      const start = performance.now();
      for (let i = 0; i < 4; i++) {
        line.send(() => got.push([i, Math.round(performance.now() - start)]));
        vi.advanceTimersByTime(50);
      }
      vi.advanceTimersByTime(1000);
      expect(got.map(([i]) => i)).toEqual([0, 1, 2, 3]);
      expect(got[0]![1]).toBe(100);
      for (const [, at] of got.slice(1)) expect(at).toBe(50 + 100 + RESEND_MS);
    });

    it('at once without a simulation', () => {
      const deliver = vi.fn();
      new SlowLine(null).send(deliver);
      expect(deliver).toHaveBeenCalledOnce();
    });
  });
});

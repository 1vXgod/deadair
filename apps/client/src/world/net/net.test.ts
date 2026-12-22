import { describe, expect, it } from 'vitest';
import { angleDelta, INTERPOLATION_DELAY_MS, SnapshotBuffer } from './interpolation';
import { parseNetSim } from './netsim';
import { speakerVolume } from './speaker-volume';

const pose = (x: number, yaw = 0, state = 1) => ({ x, y: 1, z: 0, yaw, state });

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
});

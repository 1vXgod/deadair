import { NETWORK_TICK_HZ, SPAWN_CENTER, SPRINT_SPEED, WALK_SPEED } from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { RingBuffer, SlidingWindowLimiter } from '../src/realtime/chat.js';
import {
  createTrack,
  OffenceCounter,
  validateMove,
  type MovementTrack,
  type Vec3,
} from '../src/realtime/movement.js';

const TICK_MS = 1000 / NETWORK_TICK_HZ;
const GROUND_Y = SPAWN_CENTER.y;

/** Simulates a client walking in +x at `speed` m/s, one update per tick. */
function run(track: MovementTrack, speed: number, ticks: number, start = 0) {
  const results = [];
  for (let i = 1; i <= ticks; i++) {
    const next: Vec3 = { ...track.position, x: track.position.x + speed / NETWORK_TICK_HZ };
    results.push(validateMove(track, next, 'run', start + i * TICK_MS));
  }
  return results;
}

describe('validateMove', () => {
  it('accepts walking and sprinting at legal speed for a long time', () => {
    const track = createTrack({ x: -50, y: GROUND_Y, z: 0 }, 0);
    expect(run(track, WALK_SPEED, 100).every((r) => r.ok)).toBe(true);
    expect(run(track, SPRINT_SPEED, 100, 100 * TICK_MS).every((r) => r.ok)).toBe(true);
  });

  it('accepts a burst of updates that arrive together after a stall', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    // 10 updates covering 0.5 s of sprinting, all received at t = 500 ms.
    for (let i = 1; i <= 10; i++) {
      const next = { ...track.position, x: (i * SPRINT_SPEED) / NETWORK_TICK_HZ };
      expect(validateMove(track, next, 'run', 500).ok).toBe(true);
    }
  });

  it('rejects a speed hack and leaves the position unchanged', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    const results = run(track, SPRINT_SPEED * 2, 40);
    expect(results.filter((r) => !r.ok && r.reason === 'too_fast').length).toBeGreaterThan(10);
    // Accepted progress never exceeds what a legal sprinter could cover (+ slack).
    expect(track.position.x).toBeLessThanOrEqual(SPRINT_SPEED * 1.25 * 2 + 0.5 + 1e-9);
  });

  it('does not let a client gain speed by sending updates faster than 20 Hz', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    // 100 updates per second, each 0.2 m: 20 m/s if all were accepted.
    for (let i = 1; i <= 200; i++) {
      validateMove(track, { ...track.position, x: track.position.x + 0.2 }, 'run', i * 10);
    }
    expect(track.position.x).toBeLessThanOrEqual(SPRINT_SPEED * 1.25 * 2 + 0.5 + 1e-9);
  });

  it('rejects a teleport even with a full budget', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    expect(validateMove(track, { x: 7, y: GROUND_Y, z: 0 }, 'run', 5_000)).toEqual({
      ok: false,
      reason: 'teleport',
    });
    expect(track.position.x).toBe(0);
  });

  it('rejects positions outside the world', () => {
    const track = createTrack({ x: 59, y: GROUND_Y, z: 0 }, 0);
    expect(validateMove(track, { x: 62, y: GROUND_Y, z: 0 }, 'run', 1000)).toEqual({
      ok: false,
      reason: 'out_of_bounds',
    });
    expect(validateMove(track, { x: 59, y: 31, z: 0 }, 'jump', 2000).ok).toBe(false);
  });

  it('allows a normal jump but not flying or chained jumps upward', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    expect(validateMove(track, { x: 0, y: GROUND_Y + 1.0, z: 0 }, 'jump', 300).ok).toBe(true);
    expect(validateMove(track, { x: 0, y: GROUND_Y + 1.5, z: 0 }, 'jump', 350).ok).toBe(true);
    expect(validateMove(track, { x: 0, y: GROUND_Y + 2.5, z: 0 }, 'jump', 400)).toEqual({
      ok: false,
      reason: 'too_high',
    });
    // Landing back down re-grounds the player, and a fresh jump is fine again.
    expect(validateMove(track, { x: 0, y: GROUND_Y, z: 0 }, 'idle', 900).ok).toBe(true);
    expect(validateMove(track, { x: 0, y: GROUND_Y + 1.0, z: 0 }, 'jump', 1200).ok).toBe(true);
  });

  it('accepts a respawn to the spawn point after falling off the world', () => {
    const track = createTrack({ x: 40, y: -19.5, z: 40 }, 0);
    expect(validateMove(track, { ...SPAWN_CENTER }, 'fall', 100).ok).toBe(true);
    // But not a "respawn" while standing on the ground far away.
    const standing = createTrack({ x: 40, y: GROUND_Y, z: 40 }, 0);
    expect(validateMove(standing, { ...SPAWN_CENTER }, 'idle', 100).ok).toBe(false);
  });
});

describe('OffenceCounter', () => {
  it('reports once per window after the threshold', () => {
    const counter = new OffenceCounter(3, 1000);
    expect(counter.record(0)).toBeNull();
    expect(counter.record(10)).toBeNull();
    expect(counter.record(20)).toBe(3);
    expect(counter.record(30)).toBeNull();
    // At 1100 only the event at 30 ms is still inside the 1 s window.
    expect(counter.record(1100)).toBeNull();
    expect(counter.record(1105)).toBeNull();
    expect(counter.record(1110)).toBe(3);
  });
});

describe('chat helpers', () => {
  it('allows 5 messages per 5 seconds per player', () => {
    const limiter = new SlidingWindowLimiter(5, 5000);
    for (let i = 0; i < 5; i++) expect(limiter.tryConsume('a', i * 100)).toBe(true);
    expect(limiter.tryConsume('a', 600)).toBe(false);
    expect(limiter.tryConsume('b', 600)).toBe(true);
    expect(limiter.tryConsume('a', 5001)).toBe(true);
  });

  it('keeps only the latest entries', () => {
    const buffer = new RingBuffer<number>(3);
    for (let i = 1; i <= 5; i++) buffer.push(i);
    expect(buffer.toArray()).toEqual([3, 4, 5]);
  });
});

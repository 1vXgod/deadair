import { describe, expect, it } from 'vitest';
import {
  distanceCutoff,
  distanceGain,
  propagate,
  reverbAt,
  shutOpenings,
  straightLine,
  wayRound,
  type ShutOpenings,
} from './acoustics.js';
import { SOUND } from './balance.js';
import { ROOMS, type OpeningId } from './layout.js';

const at = (x: number, z: number, y = 1.6) => ({ x, y, z });
const shut = (...ids: OpeningId[]): ShutOpenings => new Set(ids);
const call = SOUND.calls;

describe('distance', () => {
  it('is full to 2 m, only falls after that, and is silent from 25 m', () => {
    expect(distanceGain(0, call)).toBe(1);
    expect(distanceGain(2, call)).toBe(1);
    let before = 1;
    for (let d = 2.1; d < 25; d += 0.1) {
      const gain = distanceGain(d, call);
      expect(gain).toBeLessThan(before);
      // No step anywhere: 10 cm never changes the volume by more than 5 %.
      expect(before - gain).toBeLessThan(0.05);
      before = gain;
    }
    expect(distanceGain(25, call)).toBe(0);
    expect(distanceGain(400, call)).toBe(0);
  });

  it('gets duller with distance', () => {
    expect(distanceCutoff(1, call)).toBe(SOUND.cutoffNear);
    expect(distanceCutoff(10, call)).toBeLessThan(distanceCutoff(5, call));
    expect(distanceCutoff(25, call)).toBeCloseTo(SOUND.cutoffFar);
  });
});

describe('walls and doors', () => {
  const hall = at(4, 3);
  const generator = at(24, 0);

  it('has nothing in the way inside a room or through an open doorway', () => {
    expect(straightLine(at(-8, -8), at(8, 8), shut())).toEqual({ walls: 0, doors: 0 });
    expect(straightLine(at(5, 0), at(25, 0), shut())).toEqual({ walls: 0, doors: 0 });
    expect(propagate(at(5, 0), at(25, 0), shut(), call).clear).toBe(true);
  });

  it('counts a shut door and a wall once each', () => {
    expect(straightLine(at(5, 0), at(25, 0), shut('generator'))).toEqual({ walls: 0, doors: 1 });
    // From the hall into the generator room beside the corridor: two walls.
    expect(straightLine(at(9, 6), at(24, 6), shut()).walls).toBeGreaterThanOrEqual(2);
  });

  it('is much quieter and duller behind a shut door than through an open one', () => {
    const open = propagate(at(15, 0), at(22, 0), shut(), call);
    const closed = propagate(at(15, 0), at(22, 0), shut('generator'), call);
    expect(closed.gain).toBeLessThan(open.gain * 0.55);
    expect(closed.cutoff).toBeLessThan(700);
    expect(open.cutoff).toBeGreaterThan(3_000);
  });

  it('comes round an open corner better than through the wall alone', () => {
    const around = propagate(at(9, 6), at(14, 0), shut(), call);
    expect(around.clear).toBe(false);
    expect(around.gain).toBeGreaterThan(distanceGain(around.distance, call) * SOUND.wallGain);
    expect(around.gain).toBeLessThan(distanceGain(around.distance, call));
    expect(around.cutoff).toBeGreaterThan(SOUND.wallCutoff);
  });

  it('finds the way through several rooms and knows the shut doors on it', () => {
    const way = wayRound(at(-26, 0), at(26, 0), shut('control'));
    expect(way?.doors).toBe(1);
    expect(way!.length).toBeGreaterThanOrEqual(52);
    expect(wayRound(hall, at(500, 0), shut())).toBeNull();
    expect(wayRound(hall, hall, shut())).toEqual({ length: 0, doors: 0 });
  });

  it('is the same in both directions and always within 0…1', () => {
    for (const a of [hall, generator, at(-26, 3), at(0, 30, 0), at(0, 15, 0.5)]) {
      for (const b of [hall, generator, at(-26, 3), at(0, 30, 0), at(0, 15, 0.5)]) {
        const there = propagate(a, b, shut('pump'), call);
        const back = propagate(b, a, shut('pump'), call);
        expect(there.gain).toBeCloseTo(back.gain, 5);
        expect(there.gain).toBeGreaterThanOrEqual(0);
        expect(there.gain).toBeLessThanOrEqual(1);
        expect(there.cutoff).toBeGreaterThan(50);
      }
    }
  });

  it('reads the shut openings from the round', () => {
    const doors = { generator: 'open', control: 'closed', pump: 'locked' } as const;
    expect([...shutOpenings({ doors, exit: 'locked' })].sort()).toEqual([
      'control',
      'exit',
      'pump',
    ]);
    expect(shutOpenings({ doors, exit: 'open' }).has('exit')).toBe(false);
  });
});

describe('rooms', () => {
  it('echoes in the hall, less in rooms, hardly in corridors, dull in water', () => {
    expect(reverbAt(at(0, 0), -5)).toBe('hall');
    expect(reverbAt(at(-26, 0), -5)).toBe('room');
    expect(reverbAt(at(14, 0), -5)).toBe('tight');
    expect(reverbAt(at(0, 30, -1), -5)).toBe('room');
    expect(reverbAt(at(0, 30, -1), ROOMS.pump.floor + 1)).toBe('flooded');
  });
});

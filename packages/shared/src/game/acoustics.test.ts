import { describe, expect, it } from 'vitest';
import {
  distanceCutoff,
  distanceGain,
  floorsAbove,
  propagate,
  reverbAt,
  shutOpenings,
  straightLine,
  walkingDistance,
  wayRound,
  withinReach,
  type ShutOpenings,
} from './acoustics.js';
import { SOUND } from './balance.js';
import { DOOR_IDS, ROOMS, UPPER_FLOOR, type DoorId, type OpeningId } from './layout.js';
import type { DoorStatus } from './state.js';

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
    const places = [
      ...[hall, generator, at(-26, 3), at(0, 30, 0), at(0, 15, 0.5)],
      ...[at(20, 0, 6.6), at(27, 14, 6.6), at(41, 6, 6.6), at(39, -6, 2.9), at(16, 30, 0)],
    ];
    for (const a of places) {
      for (const b of places) {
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
    const doors = Object.fromEntries(DOOR_IDS.map((id) => [id, 'open'])) as Record<
      DoorId,
      DoorStatus
    >;
    doors.control = 'closed';
    doors.pump = 'locked';
    expect([...shutOpenings({ doors, exit: 'locked' })].sort()).toEqual([
      'control',
      'exit',
      'pump',
    ]);
    expect(shutOpenings({ doors, exit: 'open' }).has('exit')).toBe(false);
  });
});

describe('between the floors', () => {
  const upstairs = (x: number, z: number) => at(x, z, UPPER_FLOOR + 1.6);
  const step = (x: number, z: number, floor = 0) => at(x, z, floor + 0.05);

  it('hears the gallery through its grate, and a room upstairs through floor and walls', () => {
    expect(propagate(step(20, 4, UPPER_FLOOR), at(24, 0), shut(), SOUND.metalSteps).clear).toBe(
      true,
    );
    // From the shift office straight down there is only rock.
    expect(straightLine(upstairs(27, 16), at(27, 4), shut()).walls).toBeGreaterThan(0);
    expect(straightLine(upstairs(16, 0), at(16, 0), shut()).walls).toBeGreaterThan(0);
  });

  it('tells above from below, and calls neither on the same floor, on the ramp and on crates', () => {
    expect(floorsAbove(step(20, 4, UPPER_FLOOR), at(24, 0))).toBe(1);
    expect(floorsAbove(step(24, 0), upstairs(20, 4))).toBe(-1);
    expect(floorsAbove(step(5, 5), at(-8, 2))).toBe(0);
    expect(floorsAbove(at(5, 5, 0.9), at(-8, 2))).toBe(0);
    expect(floorsAbove(at(25, 7, 4.4), at(30, 0))).toBe(0);
    expect(Math.abs(floorsAbove(step(0, 30, -1.8), at(0, 5)))).toBeLessThan(0.3);
  });

  it('changes smoothly on the way up the stairs', () => {
    const ear = at(33, -6.5);
    let before = 0;
    const way: [number, number][] = [];
    for (let x = 35.5; x <= 43; x += 0.1) way.push([x, -6.5]);
    for (let x = 43; x >= 35.5; x -= 0.1) way.push([x, -3.5]);
    for (const [x, z] of way) {
      const rise = x < 37.2 ? 0 : x > 41.2 ? 2.5 : (x - 37.2) * 0.625;
      const height = z < -5 ? rise : 5 - rise;
      const now = floorsAbove(step(x, z, height), ear);
      expect(now).toBeGreaterThanOrEqual(before - 0.001);
      expect(now - before).toBeLessThan(0.05);
      before = now;
    }
    expect(before).toBe(1);
  });

  it('comes up the stairwell and through the doors upstairs', () => {
    const open = wayRound(at(30, -6.5), upstairs(40, 4), shut())!;
    // Up through the open middle of the hall, not round the stairs.
    expect(open.length).toBeLessThan(18);
    expect(wayRound(at(30, -6.5), upstairs(40, 4), shut('switchroom'))!.doors).toBe(1);
    expect(
      propagate(step(27, 12, UPPER_FLOOR), upstairs(27, 6.7), shut('office'), SOUND.footsteps),
    ).toMatchObject({ clear: false, above: 0 });
  });

  it('measures the walk over the stairs, and never through the bolted hatch', () => {
    const downstairs = walkingDistance(at(33, -6.5, 0.9), at(33, -3.5, 5.9))!;
    expect(downstairs).toBeGreaterThan(15);
    expect(downstairs).toBeLessThan(24);
    // Shift office to pump office: down the stairs and round through the hall.
    const long = walkingDistance(at(27, 14, 5.9), at(16, 31.5, -0.9))!;
    expect(long).toBeGreaterThan(100);
    expect(long).toBeLessThan(130);
  });

  it('lets hands reach only what is not behind a wall, a floor, a grate or a shut door', () => {
    const eye = upstairs(27, 7);
    expect(withinReach(eye, upstairs(27, 9), shut())).toBe(true);
    expect(withinReach(eye, upstairs(27, 9), shut('office'))).toBe(false);
    expect(withinReach(eye, at(27, 8, 6.3), shut('office'), 'office')).toBe(true);
    // Something lying on the gallery, from below: the grate is in the way.
    expect(withinReach(at(20.5, 0, 2.6), at(20.5, 0.4, 5.12), shut())).toBe(false);
    // Over the railing, through the open middle.
    expect(withinReach(upstairs(21.3, 0), at(22.6, 0, 4.9), shut())).toBe(true);
  });
});

describe('rooms', () => {
  it('echoes in the hall, less in rooms, hardly in corridors, dull in water', () => {
    expect(reverbAt(at(0, 0), -5)).toBe('hall');
    expect(reverbAt(at(-26, 0), -5)).toBe('room');
    expect(reverbAt(at(14, 0), -5)).toBe('tight');
    expect(reverbAt(at(0, 30, -1), -5)).toBe('room');
    expect(reverbAt(at(0, 30, -1), ROOMS.pump.floor + 1)).toBe('flooded');
    expect(reverbAt(at(21, 25, -1), 0.4)).toBe('flooded');
    // The generator hall is two floors high, whichever of them you stand on.
    expect(reverbAt(at(24, 0), -5)).toBe('hall');
    expect(reverbAt(at(20, 0, 6.6), -5)).toBe('hall');
    // Water never reaches the upper floor, the passage above the shaft included.
    for (const [x, z] of [
      [21, 22],
      [27, 14],
      [20, 0],
    ] as const) {
      expect(reverbAt(at(x, z, 6.6), 0.42)).not.toBe('flooded');
    }
  });
});

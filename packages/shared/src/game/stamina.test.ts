import { describe, expect, it } from 'vitest';
import { FULL_MAP, INFECTED_SPEED, LIFT, SPRINT_SPEED, STAMINA, WALK_SPEED } from './balance.js';
import {
  freshStamina,
  maySprint,
  restStamina,
  spendStamina,
  travelSeconds,
  walkSpeed,
  type Stamina,
} from './stamina.js';

const STEP = 1 / 60;

/** Seconds until `done`, calling `step` at 60 frames per second. */
function until(done: () => boolean, step: () => void): number {
  let seconds = 0;
  for (; !done() && seconds < 60; seconds += STEP) step();
  return seconds;
}
const sprint = (s: Stamina) => () => spendStamina(s, STEP / STAMINA.sprintSeconds);
const rest = (s: Stamina, standing: boolean) => () => restStamina(s, STEP, standing);

describe('stamina', () => {
  it('lasts about 8 seconds of sprinting', () => {
    const s = freshStamina();
    expect(until(() => s.exhausted, sprint(s))).toBeCloseTo(8, 0);
    expect(s.level).toBe(0);
  });

  it('waits 1.5 seconds, then refills in about 12, faster standing still', () => {
    const times = [true, false].map((standing) => {
      const s = freshStamina();
      spendStamina(s, 0.999);
      const wait = until(() => s.level > 0.0015, rest(s, standing));
      expect(wait).toBeCloseTo(1.5, 1);
      return until(() => s.level >= 1, rest(s, standing));
    }) as [number, number];
    expect(times[0]).toBeLessThan(times[1]);
    expect((times[0] + times[1]) / 2).toBeCloseTo(12, 0);
  });

  it('after running empty: no sprint until 30%, and slower walking for 3 seconds', () => {
    const s = freshStamina();
    spendStamina(s, 1);
    expect(maySprint(s, false)).toBe(false);
    expect(walkSpeed(s)).toBeLessThan(WALK_SPEED);
    expect(until(() => walkSpeed(s) === WALK_SPEED, rest(s, false))).toBeCloseTo(3, 1);
    until(() => maySprint(s, false), rest(s, false));
    expect(s.level).toBeCloseTo(0.3, 2);
  });

  it('stopping in time avoids the exhaustion', () => {
    const s = freshStamina();
    spendStamina(s, 0.95);
    expect(maySprint(s, false)).toBe(true);
    expect(walkSpeed(s)).toBe(WALK_SPEED);
  });

  it('rules out sprinting with a heavy item', () => {
    expect(maySprint(freshStamina(), true)).toBe(false);
  });

  it('counts one long rest the same as many short ones', () => {
    const [once, often] = [freshStamina(), freshStamina()];
    for (const s of [once, often]) spendStamina(s, 0.8);
    restStamina(once, 5, true);
    for (let i = 0; i < 50; i++) restStamina(often, 0.1, true);
    expect(once.level).toBeCloseTo(often.level, 6);
  });
});

describe('balance', () => {
  it('basic infected are faster than a walk and slower than a sprint', () => {
    expect(INFECTED_SPEED).toBeGreaterThan(WALK_SPEED);
    expect(INFECTED_SPEED).toBeLessThan(WALK_SPEED * 1.2);
    expect(INFECTED_SPEED).toBeLessThan(SPRINT_SPEED * 0.8);
  });

  it('crosses the full map in about 90 seconds', () => {
    expect(travelSeconds(FULL_MAP.longestWay)).toBeGreaterThan(80);
    expect(travelSeconds(FULL_MAP.longestWay)).toBeLessThan(95);
  });

  it('reaches the lift from the farthest place even when it was called at the worst moment', () => {
    // Out of breath when the call comes. The doors stay open longer still, for doors and detours.
    expect(travelSeconds(FULL_MAP.longestWayToLift, 'exhausted')).toBeLessThan(LIFT.arrivalSeconds);
  });
});

import { SPRINT_SPEED, STAMINA, WALK_SPEED } from './balance.js';

/**
 * How much running someone has left. The client steers its own copy every frame so that
 * movement stays smooth; the server keeps another one from the distance really covered.
 */
export interface Stamina {
  /** 1 = full, 0 = empty. */
  level: number;
  /** Seconds since it was last used. */
  rested: number;
  /** Ran empty: no sprinting until `STAMINA.recoverAt`. */
  exhausted: boolean;
  /** Seconds of slower walking left. */
  slow: number;
}

export function freshStamina(): Stamina {
  return { level: 1, rested: STAMINA.waitSeconds, exhausted: false, slow: 0 };
}

/** Uses up `share` of a full bar. */
export function spendStamina(s: Stamina, share: number) {
  s.level = Math.max(0, s.level - share);
  s.rested = 0;
  if (s.level > 0 || s.exhausted) return;
  s.exhausted = true;
  s.slow = STAMINA.slowSeconds;
}

/** `seconds` without sprinting. The refill starts after `wait` seconds. */
export function restStamina(
  s: Stamina,
  seconds: number,
  standing: boolean,
  wait: number = STAMINA.waitSeconds,
) {
  const before = s.rested;
  s.rested += seconds;
  s.slow = Math.max(0, s.slow - seconds);
  const refilling = s.rested - Math.max(before, wait);
  if (refilling <= 0) return;
  const full = standing ? STAMINA.refillStandingSeconds : STAMINA.refillWalkingSeconds;
  s.level = Math.min(1, s.level + refilling / full);
  if (s.level >= STAMINA.recoverAt) s.exhausted = false;
}

export function maySprint(s: Stamina, heavy: boolean): boolean {
  return !s.exhausted && !heavy;
}

/** Walking speed right now: a little lower just after running empty. */
export function walkSpeed(s: Stamina): number {
  return s.slow > 0 ? WALK_SPEED * STAMINA.slowFactor : WALK_SPEED;
}

/**
 * Seconds for `metres` for someone who simply holds the sprint key all the way (a clever runner is
 * faster). For planning distances: the size of the map and the arrival of the lift.
 */
export function travelSeconds(metres: number, start: 'fresh' | 'exhausted' = 'fresh'): number {
  const s = freshStamina();
  if (start === 'exhausted') spendStamina(s, 1);
  const step = 0.05;
  let seconds = 0;
  for (let left = metres; left > 0; seconds += step) {
    if (maySprint(s, false)) {
      left -= SPRINT_SPEED * step;
      spendStamina(s, step / STAMINA.sprintSeconds);
    } else {
      left -= walkSpeed(s) * step;
      restStamina(s, step, false);
    }
  }
  return seconds;
}

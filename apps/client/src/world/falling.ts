import { GRAVITY } from '@deadair/shared';

/** Seconds something takes to fall this far. */
export const fallSeconds = (metres: number) => Math.sqrt((2 * metres) / GRAVITY);

/** What hits the floor hard bounces twice: seconds in the air. The sound uses the same times. */
export const BOUNCES = [0.28, 0.18] as const;

/** How high something is over its place on the floor, `age` seconds after it was let go. */
export function fallHeight(metres: number, age: number): number {
  const landed = fallSeconds(metres);
  if (age < landed) return metres - (GRAVITY * age * age) / 2;
  let t = age - landed;
  if (metres < 1) return 0;
  for (const seconds of BOUNCES) {
    if (t < seconds) return (GRAVITY * t * (seconds - t)) / 2;
    t -= seconds;
  }
  return 0;
}

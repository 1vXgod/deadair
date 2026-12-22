import { UPPER_FLOOR } from '@deadair/shared';
import { expect, it } from 'vitest';
import { BOUNCES, fallHeight, fallSeconds } from './falling';

it('something dropped from the gallery falls, lands and bounces twice', () => {
  const landed = fallSeconds(UPPER_FLOOR);
  expect(landed).toBeCloseTo(0.77, 1);
  expect(fallHeight(UPPER_FLOOR, 0)).toBe(UPPER_FLOOR);
  expect(fallHeight(UPPER_FLOOR, landed / 2)).toBeCloseTo(UPPER_FLOOR * 0.75, 5);
  expect(fallHeight(UPPER_FLOOR, landed)).toBeCloseTo(0, 5);
  expect(fallHeight(UPPER_FLOOR, landed + BOUNCES[0] / 2)).toBeGreaterThan(0.1);
  expect(fallHeight(UPPER_FLOOR, landed + BOUNCES[0] + BOUNCES[1] / 2)).toBeGreaterThan(0.03);
  expect(fallHeight(UPPER_FLOOR, landed + 1)).toBe(0);
  // Put down at the feet: no show.
  expect(fallHeight(0.05, 0.3)).toBe(0);
});

import type { SwitchColor } from '@deadair/shared';

/**
 * Every colour of a puzzle also has a shape, for people who can't tell the colours apart and for
 * dark rooms. Corners in a box of 100 by 100.
 */
export const SWITCH_SHAPES: Record<SwitchColor, readonly (readonly [number, number])[] | 'circle'> =
  {
    red: [
      [50, 8],
      [96, 90],
      [4, 90],
    ],
    yellow: [
      [10, 10],
      [90, 10],
      [90, 90],
      [10, 90],
    ],
    blue: 'circle',
  };

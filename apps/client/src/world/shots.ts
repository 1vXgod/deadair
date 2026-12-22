export type Shot = readonly [
  from: readonly number[],
  to: readonly number[],
  look: readonly number[],
];

export const SHOTS: readonly Shot[] = [
  [
    [-8.6, 1.7, 7.6],
    [-6.2, 1.9, 8.2],
    [-0.6, 2.3, -3],
  ],
  [
    [30.6, 1.7, 5.4],
    [28.2, 1.8, 5.6],
    [26, 1.5, -4],
  ],
  [
    [5.4, 1.2, 25],
    [3.2, 1.3, 25.4],
    [-2.4, -0.4, 34],
  ],
  [
    [-21, 1.8, 2.8],
    [-22, 1.7, 1.2],
    [-31, 1.7, -2],
  ],
];
/** The lobby stays on the crew around the reactor. */
export const LOBBY_SHOTS: readonly Shot[] = [
  [
    [-8.2, 1.75, 8.4],
    [-7, 1.8, 8.9],
    [-1.4, 1.9, 0],
  ],
];

import { RELAY_COLUMNS, RELAY_ROWS, SYMBOL_COUNT, WALL_SIZE } from '@deadair/shared';
import { shuffled, type Random } from '../random.js';

/** Puzzle B: two symbols belong together when they touch on the wall, not diagonally. */
export function touch(wall: readonly number[], a: number, b: number): boolean {
  const [i, k] = [wall.indexOf(a), wall.indexOf(b)];
  if (i < 0 || k < 0) return false;
  const columns = Math.abs((i % WALL_SIZE) - (k % WALL_SIZE));
  const rows = Math.abs(Math.floor(i / WALL_SIZE) - Math.floor(k / WALL_SIZE));
  return columns + rows === 1;
}

/** Every pair in a row that touches. A fair row has exactly one. */
export function pairs(wall: readonly number[], row: readonly number[]): [number, number][] {
  return row.flatMap((a, i) =>
    row.slice(i + 1).flatMap((b): [number, number][] => (touch(wall, a, b) ? [[a, b]] : [])),
  );
}

export const createWall = (random: Random): number[] =>
  shuffled(random, [...Array(SYMBOL_COUNT).keys()]).slice(0, WALL_SIZE ** 2);

/** Rows without a symbol in common, each with one pair that touches. */
export function createRows(random: Random, wall: readonly number[]): number[][] {
  for (;;) {
    const symbols = shuffled(random, wall);
    const rows = Array.from({ length: RELAY_ROWS }, (_, i) =>
      symbols.slice(i * RELAY_COLUMNS, (i + 1) * RELAY_COLUMNS),
    );
    if (rows.every((row) => pairs(wall, row).length === 1)) return rows;
  }
}

/** All three cables together: right or wrong, never which one. */
export function rowsSolved(
  wall: readonly number[],
  rows: readonly (readonly number[])[],
  picks: readonly (readonly [number, number])[],
): boolean {
  return rows.every((row, i) => {
    const [a, b] = picks[i] ?? [-1, -1];
    return row.includes(a) && row.includes(b) && touch(wall, a, b);
  });
}

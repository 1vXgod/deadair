import { SYMBOL_COUNT } from '@deadair/shared';
import { expect, it } from 'vitest';
import { COLOR_HEX, COLOR_SHAPES } from './color-shapes';
import { SYMBOLS } from './symbols';

it('draws a different symbol for every number', () => {
  expect(SYMBOLS).toHaveLength(SYMBOL_COUNT);
  expect(new Set(SYMBOLS.map((art) => JSON.stringify(art))).size).toBe(SYMBOL_COUNT);
});

it('gives every colour a shape and a paint of its own', () => {
  const colors = Object.keys(COLOR_SHAPES);
  expect(new Set(Object.values(COLOR_SHAPES).map((s) => JSON.stringify(s))).size).toBe(
    colors.length,
  );
  expect(new Set(Object.values(COLOR_HEX)).size).toBe(colors.length);
});

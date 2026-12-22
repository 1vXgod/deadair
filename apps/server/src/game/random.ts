import { randomInt } from 'node:crypto';

export type Random = () => number;

/** Deterministic numbers from 0 to 1 (mulberry32): the same seed gives the same round again. */
export function seeded(seed: number): Random {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const newSeed = (): number => randomInt(2 ** 32);

/** Starts with a known seed, such as one from the log, and goes on with those behind it. */
export function seedsFrom(first: number): () => number {
  let next = first;
  return () => next++;
}

export function pick<T>(random: Random, items: readonly T[]): T {
  return items[Math.min(items.length - 1, Math.floor(random() * items.length))]!;
}

/** A whole number from `low` to `high`, both included. */
export const between = (random: Random, low: number, high: number): number =>
  low + Math.min(high - low, Math.floor(random() * (high - low + 1)));

export function shuffled<T>(random: Random, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const k = between(random, 0, i);
    [out[i], out[k]] = [out[k]!, out[i]!];
  }
  return out;
}

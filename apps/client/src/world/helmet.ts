export const HELMET_COLORS = [
  '#e8b31c',
  '#e6e9ee',
  '#3f7fd6',
  '#c8372b',
  '#49a35b',
  '#8c5bc0',
  '#2fb0b5',
  '#dd7fae',
] as const;

/** Stable helmet colour per player, so people can tell each other apart. */
export function helmetColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return HELMET_COLORS[h % HELMET_COLORS.length]!;
}

/**
 * The symbols of the relay puzzle, by number. Many look alike on purpose, so that they have to be
 * described exactly. SVG paths in a box of 100 by 100, for the page and for textures.
 */
export interface SymbolArt {
  /** Drawn as a line. */
  line: string;
  /** Filled in. */
  fill?: string;
}

const circle = (r: number, x = 50, y = 50) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const RING = circle(36);
const BOX = 'M16 16h68v68h-68z';
const DIAMOND = 'M50 8L92 50L50 92L8 50z';
const UP = 'M50 14L90 84H10z';
const DOWN = 'M50 86L90 16H10z';
const DOT = circle(10);
const PLUS = 'M50 14V86M14 50H86';
const CROSS = 'M20 20L80 80M80 20L20 80';

export const SYMBOLS: readonly SymbolArt[] = [
  // Circles
  { line: RING, fill: 'M50 14a36 36 0 0 0 0 72z' },
  { line: RING, fill: 'M50 14a36 36 0 0 1 0 72z' },
  { line: RING, fill: 'M14 50a36 36 0 0 1 72 0z' },
  { line: RING, fill: 'M14 50a36 36 0 0 0 72 0z' },
  { line: RING, fill: DOT },
  { line: RING + circle(17) },
  { line: RING + PLUS },
  { line: `${RING}M24.5 24.5L75.5 75.5M75.5 24.5L24.5 75.5` },
  // Squares
  { line: `${BOX}M36 36h28v28h-28z` },
  { line: `${BOX}M16 84L84 16` },
  { line: `${BOX}M16 16L84 84` },
  { line: BOX, fill: DOT },
  { line: BOX, fill: 'M16 16h34v68h-34z' },
  { line: BOX, fill: 'M16 16h68v34h-68z' },
  // Diamonds
  { line: DIAMOND, fill: DOT },
  { line: `${DIAMOND}M8 50H92` },
  { line: `${DIAMOND}M50 8V92` },
  // Triangles
  { line: UP },
  { line: DOWN },
  { line: UP, fill: circle(9, 50, 62) },
  // Lines
  { line: CROSS },
  { line: PLUS },
  {
    line: `${circle(17)}${[0, 45, 90, 135, 180, 225, 270, 315]
      .map((degrees) => {
        const [x, y] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
        const at = (r: number) => `${(50 + x * r).toFixed(1)} ${(50 + y * r).toFixed(1)}`;
        return `M${at(28)}L${at(42)}`;
      })
      .join('')}`,
  },
  { line: 'M18 14H82L18 86H82z' },
];

/** How thick the lines are, in the same box. */
export const SYMBOL_LINE = 8;

/** Draws a symbol into a square with its middle at (x, y). */
export function drawSymbol(
  c: CanvasRenderingContext2D,
  id: number,
  x: number,
  y: number,
  size: number,
  ink: string,
) {
  const art = SYMBOLS[id]!;
  c.save();
  c.translate(x - size / 2, y - size / 2);
  c.scale(size / 100, size / 100);
  c.strokeStyle = c.fillStyle = ink;
  c.lineWidth = SYMBOL_LINE;
  c.lineJoin = c.lineCap = 'round';
  if (art.fill) c.fill(new Path2D(art.fill));
  c.stroke(new Path2D(art.line));
  c.restore();
}

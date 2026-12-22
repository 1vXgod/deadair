import type { PuzzleColor } from '@deadair/shared';

type Shape = readonly (readonly [number, number])[] | 'circle';

/**
 * Every colour of a puzzle also has a shape, for people who can't tell the colours apart and for
 * dark rooms. Corners in a box of 100 by 100.
 */
export const COLOR_SHAPES: Record<PuzzleColor, Shape> = {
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
  white: [
    [50, 2],
    [98, 50],
    [50, 98],
    [2, 50],
  ],
  // A cross standing on its feet.
  black: [
    [34, 6],
    [66, 6],
    [66, 34],
    [94, 34],
    [94, 66],
    [66, 66],
    [66, 94],
    [34, 94],
    [34, 66],
    [6, 66],
    [6, 34],
    [34, 34],
  ],
  green: [
    [50, 3],
    [91, 26.5],
    [91, 73.5],
    [50, 97],
    [9, 73.5],
    [9, 26.5],
  ],
};

/** The colours as paint, on machines and on the screen. */
export const COLOR_HEX: Record<PuzzleColor, string> = {
  red: '#e2261c',
  yellow: '#f0b012',
  blue: '#2c72e8',
  white: '#f1eee4',
  black: '#15171b',
  green: '#2fa35c',
};

/** Draws the shape of a colour with its middle at (x, y). */
export function drawShape(
  c: CanvasRenderingContext2D,
  color: PuzzleColor,
  x: number,
  y: number,
  size: number,
  ink = COLOR_HEX[color],
  edge?: string,
) {
  const shape = COLOR_SHAPES[color];
  c.beginPath();
  if (shape === 'circle') c.arc(x, y, size * 0.44, 0, Math.PI * 2);
  else {
    for (const [px, py] of shape) {
      c.lineTo(x + (px / 100 - 0.5) * size, y + (py / 100 - 0.5) * size);
    }
    c.closePath();
  }
  c.fillStyle = ink;
  c.fill();
  if (!edge) return;
  c.strokeStyle = edge;
  c.lineWidth = size * 0.07;
  c.lineJoin = 'round';
  c.stroke();
}

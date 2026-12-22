import { seeded } from './textures';

/** What stencils, signs and screens have in common. */

export const DISPLAY_FONT = '"Barlow Condensed", "Arial Narrow", Impact, sans-serif';

/** The stencil font must be ready before it is drawn into textures. */
export function loadDisplayFont(): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  const sample = 'B2 Power Përmbytja Çelësi';
  return Promise.all([
    document.fonts.load(`800 100px ${DISPLAY_FONT}`, sample),
    document.fonts.load(`600 60px ${DISPLAY_FONT}`, sample),
  ]).catch(() => undefined);
}

export type Arrow = 'left' | 'right' | 'up' | 'down';

/** An arrow 72 wide at `scale` 1, with its middle at (x, y). */
export function drawArrow(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  arrow: Arrow,
  scale = 1,
) {
  c.save();
  c.translate(x, y);
  c.rotate({ right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[arrow]);
  c.scale(scale, scale);
  c.beginPath();
  c.moveTo(-34, -9);
  c.lineTo(4, -9);
  c.lineTo(4, -28);
  c.lineTo(38, 0);
  c.lineTo(4, 28);
  c.lineTo(4, 9);
  c.lineTo(-34, 9);
  c.fill();
  c.restore();
}

/** Chips and scratches. `ink` null takes the paint away instead of covering it. */
export function wear(
  c: CanvasRenderingContext2D,
  width: number,
  height: number,
  seed: number,
  ink: string | null,
  amount = 0.75,
) {
  const random = seeded(seed + 100);
  c.globalCompositeOperation = ink ? 'source-atop' : 'destination-out';
  c.fillStyle = ink ?? 'rgba(0,0,0,0.75)';
  for (let i = 0; i < width * amount; i++) {
    const r = random() ** 4 * 7 + 0.5;
    c.fillRect(random() * width, random() * height, r * (1 + random() * 2.5), r);
  }
}

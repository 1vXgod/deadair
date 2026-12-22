import {
  LOWER_FLOOR,
  ROOM_PLACES,
  SECTORS,
  UPPER_FLOOR,
  type Language,
  type RoomId,
} from '@deadair/shared';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { translate } from '../../i18n';
import { drawArrow, DISPLAY_FONT, wear, type Arrow } from './paint';
import type { Vec } from './kit';

/**
 * The signs that say where one is and where a way leads: the sector's letter with the floor
 * (0 basement, 1 lower, 2 upper) in the sector's colour, the room, and both in words. Every
 * doorway and every staircase has one on each side; `signs.test.ts` checks that.
 */
export interface Sign {
  /** The room it points to. */
  to: RoomId;
  /** The way there, where that matters more than the name of the room. */
  by?: 'stairs' | 'ladder';
  arrow?: Arrow;
  position: Vec;
  /** Turn around Y; 0 faces +z. */
  turn: number;
  size: readonly [number, number];
  /** Hangs from the ceiling instead of on a wall. */
  hanging?: boolean;
}

/** Facing +x, -x, +z and -z. */
const [EASTWARD, WESTWARD, SOUTHWARD, NORTHWARD] = [Math.PI / 2, -Math.PI / 2, 0, Math.PI];
const L = LOWER_FLOOR;
const U = UPPER_FLOOR;
const BIG = [2.9, 0.62] as const;
const MIDDLE = [2.5, 0.48] as const;
const SMALL = [2, 0.42] as const;
/** For the narrow strip between a door and a low ceiling. */
const FLAT = [2.5, 0.33] as const;

export const SIGNS: readonly Sign[] = [
  // The lift hall: one next to each of the three ways out.
  { to: 'generator', arrow: 'right', position: [10.36, 2.72, -4.95], turn: WESTWARD, size: BIG },
  { to: 'control', arrow: 'right', position: [-10.76, 2.35, 5.2], turn: EASTWARD, size: BIG },
  { to: 'pump', arrow: 'right', position: [3.95, 2.4, 9.76], turn: NORTHWARD, size: BIG },
  // The corridors.
  { to: 'generator', position: [13.77, 2.74, 0], turn: WESTWARD, size: MIDDLE, hanging: true },
  { to: 'hall', position: [13.83, 2.74, 0], turn: EASTWARD, size: MIDDLE, hanging: true },
  { to: 'control', position: [-13.77, 2.74, 0], turn: EASTWARD, size: MIDDLE, hanging: true },
  { to: 'hall', position: [-13.83, 2.74, 0], turn: WESTWARD, size: MIDDLE, hanging: true },
  { to: 'pump', position: [0.35, 2.66, 11.17], turn: NORTHWARD, size: SMALL, hanging: true },
  { to: 'hall', position: [0.35, 2.66, 11.23], turn: SOUTHWARD, size: SMALL, hanging: true },
  { to: 'pump', position: [0, L + 3.36, 21.76], turn: NORTHWARD, size: MIDDLE },
  // The rooms of the lower floor.
  { to: 'hall', position: [19.24, 3.32, 0], turn: EASTWARD, size: MIDDLE },
  { to: 'hall', position: [-19.24, 2.1, -2.75], turn: WESTWARD, size: SMALL },
  { to: 'hall', position: [0, L + 3.36, 22.24], turn: SOUTHWARD, size: MIDDLE },
  { to: 'pumpoffice', position: [8.76, L + 3.32, 31], turn: WESTWARD, size: MIDDLE },
  { to: 'pump', position: [9.24, L + 3.2, 31], turn: EASTWARD, size: FLAT },
  // The Power stairs: at the foot, on the landing, at the top.
  {
    ...{ to: 'gallery', by: 'stairs', arrow: 'up' },
    ...{ position: [34.76, 3.32, -5.9], turn: WESTWARD, size: MIDDLE },
  },
  { to: 'generator', position: [35.24, 3.32, -6.5], turn: EASTWARD, size: MIDDLE },
  {
    ...{ to: 'gallery', by: 'stairs', arrow: 'up' },
    ...{ position: [44.76, U / 2 + 1.85, -6.2], turn: WESTWARD, size: SMALL },
  },
  {
    ...{ to: 'generator', by: 'stairs', arrow: 'down' },
    ...{ position: [44.76, U / 2 + 1.85, -3.5], turn: WESTWARD, size: SMALL },
  },
  { to: 'gallery', position: [35.24, U + 3.32, -3.5], turn: EASTWARD, size: MIDDLE },
  {
    ...{ to: 'generator', by: 'stairs', arrow: 'down' },
    ...{ position: [34.76, U + 3.32, -3.5], turn: WESTWARD, size: MIDDLE },
  },
  // The rooms of the upper floor.
  { to: 'switchroom', position: [34.76, U + 3.32, 3], turn: WESTWARD, size: MIDDLE },
  { to: 'gallery', position: [35.24, U + 3.2, 3], turn: EASTWARD, size: FLAT },
  { to: 'office', position: [24.4, U + 2, 7.76], turn: NORTHWARD, size: SMALL },
  { to: 'gallery', position: [29.8, U + 1.95, 8.24], turn: SOUTHWARD, size: SMALL },
  { to: 'switchroom', position: [34.76, U + 1.95, 13.75], turn: WESTWARD, size: SMALL },
  { to: 'office', position: [35.24, U + 3.2, 11], turn: EASTWARD, size: FLAT },
  // The ladder in the service shaft.
  {
    ...{ to: 'pumpoffice', by: 'ladder', arrow: 'down' },
    // On the air duct in front of the passage.
    ...{ position: [20.6, U + 2.6, 18.26], turn: NORTHWARD, size: MIDDLE },
  },
  { to: 'office', position: [20.24, U + 1.7, 22.3], turn: EASTWARD, size: SMALL },
  { to: 'pumpoffice', position: [21, L + 2.6, 25.54], turn: NORTHWARD, size: [1.5, 0.34] },
  {
    ...{ to: 'office', by: 'ladder', arrow: 'up' },
    ...{ position: [21, L + 2.6, 26.24], turn: SOUTHWARD, size: SMALL },
  },
];

const EVACUATION = { plate: '#0f3b22', ink: '#aef5c5' };
const PLATE = '#14171c';
const PAPER = '#f2efe6';

/** "B2", or null for the lift hall, which belongs to no sector. */
export function placeCode(room: RoomId): string | null {
  const { sector, floor } = ROOM_PLACES[room];
  return sector && `${SECTORS[sector].letter}${floor}`;
}

/** The two lines on a sign: the room (or the stairs), and "Power, upper floor". */
export function signText({ to, by }: Pick<Sign, 'to' | 'by'>, language: Language) {
  const { sector, floor } = ROOM_PLACES[to];
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  return {
    title: t(by ? `sign.${by}` : `sign.room.${to}`),
    place: sector
      ? `${t(`sign.sector.${sector}`)}, ${t(`sign.floor.${floor}`)}`
      : t('sign.evacuation'),
  };
}

const HEIGHT = 144;

export function signTexture(sign: Sign, language: Language, seed: number): CanvasTexture {
  const h = HEIGHT;
  const w = Math.min(1024, Math.round((h * sign.size[0]) / sign.size[1]));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  const { sector } = ROOM_PLACES[sign.to];
  const color = sector ? SECTORS[sector].color : EVACUATION.ink;
  const { title, place } = signText(sign, language);
  c.fillStyle = sector ? PLATE : EVACUATION.plate;
  c.fillRect(0, 0, w, h);
  c.textBaseline = 'middle';

  // The tile with the code; a lift for the hall.
  const tile = h * 1.16;
  c.fillStyle = color;
  c.fillRect(0, 0, tile, h);
  c.fillStyle = sector ? '#0d0f12' : EVACUATION.plate;
  const code = placeCode(sign.to);
  if (code) {
    c.textAlign = 'center';
    c.font = `800 ${h * 0.94}px ${DISPLAY_FONT}`;
    c.fillText(code, tile / 2, h * 0.55);
  } else {
    for (const [y, up] of [
      [0.3, -1],
      [0.7, 1],
    ] as const) {
      c.beginPath();
      c.moveTo(tile / 2 - h * 0.22, h * (y - up * 0.11));
      c.lineTo(tile / 2 + h * 0.22, h * (y - up * 0.11));
      c.lineTo(tile / 2, h * (y + up * 0.15));
      c.fill();
    }
  }

  const pad = h * 0.17;
  const arrow = sign.arrow ? h * 0.72 : 0;
  const room = w - tile - pad * 2 - arrow;
  const line = (text: string, weight: number, size: number, x: number, y: number, fits: number) => {
    c.font = `${weight} ${size}px ${DISPLAY_FONT}`;
    const wide = c.measureText(text).width;
    if (wide > fits) c.font = `${weight} ${(size * fits) / wide}px ${DISPLAY_FONT}`;
    c.fillText(text, x, y);
    return Math.min(wide, fits);
  };
  c.textAlign = 'left';
  if (w / h > 6.5) {
    // Low and wide: both in one line.
    c.fillStyle = PAPER;
    const used = line(title, 800, h * 0.62, tile + pad, h * 0.54, room * 0.5);
    c.fillStyle = color;
    line(place, 600, h * 0.42, tile + pad * 2 + used, h * 0.56, room - used - pad);
  } else {
    c.fillStyle = PAPER;
    line(title, 800, h * 0.52, tile + pad, h * 0.34, room);
    c.fillStyle = color;
    line(place, 600, h * 0.33, tile + pad, h * 0.75, room);
  }
  if (sign.arrow) {
    c.fillStyle = PAPER;
    drawArrow(c, w - pad * 0.7 - arrow / 2, h / 2, sign.arrow, (h * 0.62) / 72);
  }
  wear(c, w, h, seed, 'rgba(20,18,16,0.45)', 0.35);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

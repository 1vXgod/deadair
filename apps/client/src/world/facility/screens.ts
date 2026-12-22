import {
  LADDER_WELL,
  OPENINGS,
  ROOM_IDS,
  ROOM_PLACES,
  ROOMS,
  SECTOR_IDS,
  SECTORS,
  STAIRWELL,
  type Language,
  type OpeningId,
  type RoomId,
} from '@deadair/shared';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { translate } from '../../i18n';
import { DISPLAY_FONT } from './paint';
import { placeCode } from './signs';

/** The pictures on the screens of the control room. */

export interface Systems {
  power: boolean;
  relays: boolean;
  pumps: boolean;
  exit: boolean;
}

const ALERT = '#ff5a45';
const GOOD = '#6dffa4';
export const SCREEN_KINDS = ['map', 'curves', 'status', 'log'] as const;
export type ScreenKind = (typeof SCREEN_KINDS)[number];

const WIDTH = 384;
const HEIGHT = 288;

export function drawScreen(kind: ScreenKind, systems: Systems, language: Language): CanvasTexture {
  const restored = systems.power && systems.relays && systems.pumps;
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key).toUpperCase();
  // The map is read from close up.
  const sharp = kind === 'map' ? 2 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * sharp;
  canvas.height = HEIGHT * sharp;
  const c = canvas.getContext('2d')!;
  c.scale(sharp, sharp);
  const blue = kind !== 'status';
  const main = blue ? '#7db4ff' : restored ? GOOD : '#ff6a55';
  c.fillStyle = blue ? '#06142b' : restored ? '#04190e' : '#220605';
  c.fillRect(0, 0, WIDTH, HEIGHT);
  c.strokeStyle = blue
    ? 'rgba(90,150,255,0.18)'
    : restored
      ? 'rgba(90,255,150,0.14)'
      : 'rgba(255,90,70,0.16)';
  for (let x = 0; x < WIDTH; x += 24) c.strokeRect(x, 0, 24, HEIGHT);
  for (let y = 0; y < HEIGHT; y += 24) c.strokeRect(0, y, WIDTH, 24);
  c.fillStyle = main;
  c.strokeStyle = main;
  c.lineWidth = 3;
  c.font = `700 30px ${DISPLAY_FONT}`;
  if (kind === 'map') drawMap(c, systems, t);
  else if (kind === 'curves') {
    c.fillText(t('screen.waterLoad'), 16, 34);
    for (let k = 0; k < 3; k++) {
      c.globalAlpha = 1 - k * 0.3;
      c.beginPath();
      for (let x = 0; x < 352; x += 4) {
        const y = 120 + k * 52 - Math.sin(x * 0.03 + k * 2) * 18 - Math.sin(x * 0.11 + k) * 7;
        if (x === 0) c.moveTo(16, y);
        else c.lineTo(16 + x, y);
      }
      c.stroke();
    }
    c.globalAlpha = 1;
  } else if (kind === 'status') {
    c.font = `800 52px ${DISPLAY_FONT}`;
    c.fillText(t(restored ? 'screen.online' : 'screen.failure'), 30, 82, 324);
    c.font = `600 27px ${DISPLAY_FONT}`;
    for (const [i, [name, value, ok]] of (
      [
        ['screen.power', systems.power ? 'screen.on' : 'screen.off', systems.power],
        ['screen.relays', systems.relays ? 'screen.on' : 'screen.off', systems.relays],
        ['screen.pumps', systems.pumps ? 'screen.on' : 'screen.off', systems.pumps],
        ['screen.lift', systems.exit ? 'screen.open' : 'screen.locked', systems.exit],
      ] as const
    ).entries()) {
      const y = 130 + i * 38;
      c.fillStyle = ok ? GOOD : ALERT;
      c.textAlign = 'left';
      c.fillText(t(name), 32, y);
      const from = 40 + c.measureText(t(name)).width;
      c.textAlign = 'right';
      c.fillText(t(value), 352, y);
      const to = 344 - c.measureText(t(value)).width;
      for (let x = from; x < to; x += 8) c.fillRect(x, y - 3, 3, 3);
    }
    c.textAlign = 'left';
    c.strokeRect(12, 12, 360, 264);
  } else {
    c.font = `500 19px "Consolas", monospace`;
    for (let i = 0; i < 11; i++)
      c.fillText(
        `${(i * 7919 + 4096).toString(16).padStart(6, '0')}  ${'#'.repeat(3 + ((i * 5) % 11))}`,
        16,
        32 + i * 24,
      );
  }
  c.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 0; y < HEIGHT; y += 4) c.fillRect(0, y, WIDTH, 1.6);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Pixels per metre on the map. */
const SCALE = 3.12;
/** Where each floor is drawn: the screen position of the point (0, 0) of the building. */
const LOWER = { x: 14 + 31 * SCALE, y: 62 + 16 * SCALE };
const UPPER = { x: 278 - 19 * SCALE, y: 88 + 8 * SCALE };
/** Rooms seen on both floors. */
const BOTH: readonly RoomId[] = ['stairs', 'shaft'];
/** Rooms with their code on the map; the others are obvious or too small. */
const NAMED: readonly RoomId[] = [
  'control',
  'generator',
  'pump',
  'pumpoffice',
  'gallery',
  'switchroom',
  'office',
];

/** The real floor plan, both floors next to each other, in the colours of the sectors. */
function drawMap(
  c: CanvasRenderingContext2D,
  systems: Systems,
  t: (key: Parameters<typeof translate>[1]) => string,
) {
  const upper = (id: RoomId) => ROOM_PLACES[id].floor === 2;
  for (const floor of [1, 2] as const) {
    const at = floor === 2 ? UPPER : LOWER;
    c.fillStyle = '#e8eefc';
    c.font = `700 21px ${DISPLAY_FONT}`;
    const title = `${floor}  ${t(`sign.floor.${floor}`)}`;
    c.fillText(title, floor === 2 ? 270 : 14, 30, floor === 2 ? 104 : 200);
    for (const id of ROOM_IDS) {
      if (!BOTH.includes(id) && upper(id) !== (floor === 2)) continue;
      const r = ROOMS[id];
      const { sector } = ROOM_PLACES[id];
      const color = sector ? SECTORS[sector].color : '#c9d4ea';
      const [x, y] = [at.x + r.minX * SCALE, at.y + r.minZ * SCALE];
      const [w, h] = [(r.maxX - r.minX) * SCALE, (r.maxZ - r.minZ) * SCALE];
      c.fillStyle = color;
      c.globalAlpha = 0.2;
      c.fillRect(x, y, w, h);
      c.globalAlpha = 1;
      c.strokeStyle = color;
      c.lineWidth = 1.4;
      c.strokeRect(x, y, w, h);
      if (id === 'stairs') {
        for (let k = 0; k <= 7; k++) {
          const s =
            at.x + (STAIRWELL.startX + (k * (STAIRWELL.endX - STAIRWELL.startX)) / 7) * SCALE;
          line(c, s, y, s, y + h);
        }
      } else if (id === 'shaft') {
        for (let k = 0; k < 3; k++) {
          const s = at.y + (LADDER_WELL.minZ - 0.8 + k * 0.9) * SCALE;
          line(c, x, s, x + w, s);
        }
      }
      if (NAMED.includes(id)) {
        c.fillStyle = color;
        c.font = `800 17px ${DISPLAY_FONT}`;
        c.textAlign = 'center';
        // The open middle of the hall is empty on the upper floor: its code goes to the side.
        c.fillText(placeCode(id)!, x + w / 2, id === 'gallery' ? y + h - 3 : y + h / 2 + 6);
        c.textAlign = 'left';
      }
    }
    // Doorways are gaps in the walls.
    c.lineWidth = 2.2;
    c.strokeStyle = '#06142b';
    for (const id of Object.keys(OPENINGS) as OpeningId[]) {
      const o = OPENINGS[id];
      if (o.rooms.some((room) => !BOTH.includes(room) && upper(room) !== (floor === 2))) continue;
      const half = (o.width / 2) * SCALE - 1;
      const [x, y] = [at.x + o.x * SCALE, at.y + o.z * SCALE];
      if (o.axis === 'x') line(c, x, y - half, x, y + half);
      else line(c, x - half, y, x + half, y);
    }
  }
  // The machines that matter: red until they work.
  for (const [at, x, z, ok] of [
    [LOWER, 24, 4.6, systems.power],
    [UPPER, 42.5, 0.6, systems.relays],
    [LOWER, 0, 34.6, systems.pumps],
    [LOWER, 0, -13, systems.exit],
  ] as const) {
    c.fillStyle = ok ? GOOD : ALERT;
    c.fillRect(at.x + x * SCALE - 4, at.y + z * SCALE - 4, 8, 8);
  }
  // This screen.
  c.strokeStyle = '#ffffff';
  c.lineWidth = 1.6;
  c.beginPath();
  c.arc(LOWER.x - 27.6 * SCALE, LOWER.y + 2 * SCALE, 4, 0, Math.PI * 2);
  c.stroke();
  // What the letters and colours mean.
  c.font = `700 17px ${DISPLAY_FONT}`;
  const here = SECTOR_IDS.filter((id) => ROOM_IDS.some((room) => ROOM_PLACES[room].sector === id));
  let x = 14;
  for (const id of here) {
    c.fillStyle = SECTORS[id].color;
    const text = `${SECTORS[id].letter}  ${t(`sign.sector.${id}`)}`;
    c.fillText(text, x, 272);
    x += c.measureText(text).width + 24;
  }
}

function line(c: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();
}

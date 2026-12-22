import {
  FUEL_MAX,
  WALL_SIZE,
  type ButtonColor,
  type ComputerStatus,
  type Machine,
} from '@deadair/shared';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { COLOR_HEX, drawShape } from '../color-shapes';
import { drawSymbol } from '../symbols';
import { DISPLAY_FONT } from './paint';

/**
 * What is written and drawn on the machines and walls of the puzzles. Each function returns a new
 * texture; whoever shows it (Drawing.tsx) throws it away again.
 */

type Canvas2D = CanvasRenderingContext2D;

const INK = '#15171b';
const PAPER = '#ece7d8';
const ENAMEL = '#a3a9b3';
const DARK = '#14171c';

function picture(width: number, height: number, paint: (c: Canvas2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  paint(c);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** One line of text, smaller if it doesn't fit. Only the weights 600 and 800 are loaded in time. */
function write(
  c: Canvas2D,
  text: string,
  x: number,
  y: number,
  size: number,
  {
    ink = INK,
    weight = 600,
    fits = Infinity,
  }: { ink?: string; weight?: number; fits?: number } = {},
) {
  c.fillStyle = ink;
  c.font = `${weight} ${size}px ${DISPLAY_FONT}`;
  const wide = c.measureText(text).width;
  if (wide > fits) c.font = `${weight} ${(size * fits) / wide}px ${DISPLAY_FONT}`;
  c.fillText(text, x, y);
}

function plate(c: Canvas2D, x: number, y: number, w: number, h: number, color: string, r = 10) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fillStyle = color;
  c.fill();
}

// ---------------------------------------------------------------------------
// The generator's switchboard
// ---------------------------------------------------------------------------

/** Metres. */
export const MACHINE_FACE = [2, 0.35] as const;
const FACE_SCALE = 640;
/** Where the cable at this place hangs, from the middle of the face. */
export const cableX = (i: number) => -0.86 + i * 0.16;

/** The front of the machine: a tag with a shape under every cable, serial number, temperature. */
export function machineFace({ cables, serial, temperature }: Machine, serialWord: string) {
  const [w, h] = MACHINE_FACE.map((v) => v * FACE_SCALE) as [number, number];
  return picture(w, h, (c) => {
    c.fillStyle = ENAMEL;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(20,23,28,0.5)';
    c.lineWidth = 4;
    c.strokeRect(8, 8, w - 16, h - 16);
    for (const [i, color] of cables.entries()) {
      const x = (cableX(i) + 1) * FACE_SCALE;
      plate(c, x - 36, h - 88, 72, 72, '#f4f1e8');
      drawShape(c, color, x, h - 52, 50, COLOR_HEX[color], INK);
    }
    // Stamped into a steel plate.
    plate(c, 606, 26, 320, h - 52, '#d7dbe1');
    write(c, serialWord, 766, 58, 34, { fits: 290 });
    write(c, serial.split('').join(' '), 766, 136, 118, { weight: 800, fits: 290 });
    // The display with its own light.
    plate(c, 952, 26, 300, h - 52, '#0b0d10');
    write(c, `${temperature} °C`, 1102, 118, 124, { ink: '#ffb84a', weight: 800, fits: 262 });
  });
}

/** Clockwise from the top, in degrees. */
export const fuelAngle = (value: number) => -125 + ((value - 1) * 250) / (FUEL_MAX - 1);

/** Numbers round the fuel valve. */
export function fuelDial() {
  return picture(256, 256, (c) => {
    c.fillStyle = ENAMEL;
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = INK;
    c.lineWidth = 6;
    c.beginPath();
    c.arc(
      128,
      128,
      66,
      ((fuelAngle(1) - 90) * Math.PI) / 180,
      ((fuelAngle(FUEL_MAX) - 90) * Math.PI) / 180,
    );
    c.stroke();
    for (let n = 1; n <= FUEL_MAX; n++) {
      const a = (fuelAngle(n) * Math.PI) / 180;
      write(c, String(n), 128 + 96 * Math.sin(a), 132 - 96 * Math.cos(a), 52, { weight: 800 });
    }
  });
}

/** Metres: the slot of the lever on the left, next to it what its two ends mean. */
export const ON_OFF_FACE = [0.36, 0.38] as const;
/** The middle of the slot, from the middle of the plate. */
export const SLOT_X = -0.11;

/** Behind the lever of the cooling: on at the top, off at the bottom. */
export function onOffPlate(on: string, off: string) {
  const scale = 800;
  const [w, h] = ON_OFF_FACE.map((v) => Math.round(v * scale)) as [number, number];
  return picture(w, h, (c) => {
    c.fillStyle = ENAMEL;
    c.fillRect(0, 0, w, h);
    c.fillStyle = DARK;
    c.fillRect(w / 2 + SLOT_X * scale - 16, 30, 32, h - 60);
    write(c, on, w * 0.68, 58, 70, { weight: 800, fits: w * 0.52 });
    write(c, off, w * 0.68, h - 56, 70, { weight: 800, fits: w * 0.52 });
  });
}

/** The face of a start button: its colour, and the shape that belongs to it. */
export function buttonCap(color: ButtonColor) {
  return picture(128, 128, (c) => {
    c.fillStyle = COLOR_HEX[color];
    c.fillRect(0, 0, 128, 128);
    drawShape(c, color, 64, 64, 66, color === 'white' ? '#22262d' : '#ffffff');
  });
}

// ---------------------------------------------------------------------------
// The pumps
// ---------------------------------------------------------------------------

/** Clockwise from the top, in degrees, for a value from 0 to 100. */
export const gaugeAngle = (value: number) => -135 + value * 2.7;

/** The dial of the pressure gauge: a line for every 2, a number for every 10. */
export function gaugeDial(title: string) {
  return picture(1024, 1024, (c) => {
    c.fillStyle = PAPER;
    c.fillRect(0, 0, 1024, 1024);
    c.strokeStyle = INK;
    for (let v = 0; v <= 100; v += 2) {
      const a = (gaugeAngle(v) * Math.PI) / 180;
      const long = v % 10 === 0;
      c.lineWidth = long ? 9 : 4.5;
      c.beginPath();
      for (const r of [478, long ? 416 : 440]) {
        c.lineTo(512 + r * Math.sin(a), 512 - r * Math.cos(a));
      }
      c.stroke();
      if (long) {
        write(c, String(v), 512 + 356 * Math.sin(a), 518 - 356 * Math.cos(a), 88, { weight: 800 });
      }
    }
    write(c, title, 512, 668, 60, { fits: 400 });
  });
}

// ---------------------------------------------------------------------------
// The relays
// ---------------------------------------------------------------------------

/** Metres: 16 symbols in a square, under a title. */
export const SYMBOL_BOARD = [2, 2.22] as const;

export function symbolBoard(title: string, wall: readonly number[]) {
  const [w, h] = [1024, Math.round((1024 * SYMBOL_BOARD[1]) / SYMBOL_BOARD[0])];
  const top = h - w;
  const cell = w / WALL_SIZE;
  return picture(w, h, (c) => {
    c.fillStyle = '#e8e4d6';
    c.fillRect(0, 0, w, h);
    c.fillStyle = DARK;
    c.fillRect(0, 0, w, top);
    write(c, title, w / 2, top * 0.54, 78, { ink: PAPER, weight: 800, fits: w - 80 });
    c.strokeStyle = '#8d8a7e';
    c.lineWidth = 4;
    for (let i = 1; i < WALL_SIZE; i++) {
      for (const [x1, y1, x2, y2] of [
        [i * cell, top, i * cell, h],
        [0, top + i * cell, w, top + i * cell],
      ] as const) {
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
        c.stroke();
      }
    }
    for (const [i, id] of wall.entries()) {
      const [column, row] = [i % WALL_SIZE, Math.floor(i / WALL_SIZE)];
      drawSymbol(c, id, (column + 0.5) * cell, top + (row + 0.5) * cell, cell * 0.68, INK);
    }
  });
}

/** Metres, and where the relays are on it, from its middle. */
export const RELAY_FACE = [1.44, 1.2] as const;
export const relayX = (column: number) => -0.54 + column * 0.31;
export const relayY = (row: number) => 0.25 - row * 0.32;

/** The symbols of the relays on the board. */
export function relayFace(title: string, rows: readonly (readonly number[])[]) {
  const scale = 720;
  const [w, h] = RELAY_FACE.map((v) => Math.round(v * scale)) as [number, number];
  return picture(w, h, (c) => {
    c.fillStyle = '#2b3038';
    c.fillRect(0, 0, w, h);
    write(c, title, w / 2, 62, 74, { ink: PAPER, weight: 800, fits: w - 80 });
    for (const [r, row] of rows.entries()) {
      for (const [i, id] of row.entries()) {
        const [x, y] = [w / 2 + relayX(i) * scale, h / 2 - relayY(r) * scale];
        plate(c, x - 86, y - 86, 172, 172, '#dfe3ea', 14);
        drawSymbol(c, id, x, y, 132, INK);
      }
    }
  });
}

// ---------------------------------------------------------------------------
// The pump office and the computer
// ---------------------------------------------------------------------------

/** Metres. */
export const STAFF_FACE = [1.4, 1.1] as const;

/** Who works on this shift, what they do and since when. */
export function staffFace(
  title: string,
  lines: readonly { name: string; about: string; since: string }[],
) {
  const [w, h] = STAFF_FACE.map((v) => Math.round(v * 720)) as [number, number];
  return picture(w, h, (c) => {
    c.fillStyle = PAPER;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#2f6076';
    c.fillRect(0, 0, w, 116);
    write(c, title, w / 2, 62, 80, { ink: PAPER, weight: 800, fits: w - 80 });
    const row = (h - 116) / Math.max(1, lines.length);
    c.textAlign = 'left';
    for (const [i, { name, about, since }] of lines.entries()) {
      const y = 116 + row * (i + 0.5);
      if (i > 0) {
        c.fillStyle = '#a9a493';
        c.fillRect(40, y - row / 2 - 2, w - 80, 4);
      }
      write(c, name, 48, y - 38, 92, { weight: 800, fits: w - 96 });
      write(c, about, 48, y + 46, 54, { ink: '#4a4d52', weight: 600, fits: w * 0.5 });
      c.textAlign = 'right';
      write(c, since, w - 48, y + 46, 66, { weight: 800, fits: w * 0.42 });
      c.textAlign = 'left';
    }
  });
}

/** The sign on the door of a locker. */
export function lockerTag(number: number, name: string | null) {
  return picture(368, 168, (c) => {
    c.fillStyle = PAPER;
    c.fillRect(0, 0, 368, 168);
    write(c, String(number), 184, name ? 56 : 90, name ? 96 : 120, { weight: 800 });
    if (name) write(c, name, 184, 132, 50, { fits: 340 });
  });
}

/** What the computer in the shift office shows to the rest of the room. */
export function monitorPicture(status: Exclude<ComputerStatus, 'off'>, password: string) {
  return picture(512, 304, (c) => {
    c.fillStyle = '#0a2440';
    c.fillRect(0, 0, 512, 304);
    if (status === 'login') {
      // A closed padlock.
      c.strokeStyle = '#a9cbf5';
      c.lineWidth = 12;
      c.beginPath();
      c.arc(256, 84, 28, Math.PI, 0);
      c.lineTo(284, 104);
      c.moveTo(228, 84);
      c.lineTo(228, 104);
      c.stroke();
      plate(c, 210, 102, 92, 66, '#a9cbf5');
      write(c, password, 256, 218, 50, { ink: '#d9e9ff', fits: 460 });
      plate(c, 126, 252, 260, 30, '#173a61', 6);
      return;
    }
    for (let i = 0; i < 5; i++) {
      const y = 40 + i * 54;
      plate(c, 44, y - 16, 28, 36, '#ffc64f', 4);
      plate(c, 92, y - 8, 180 + ((i * 97) % 190), 18, '#7fa8d6', 4);
    }
  });
}

/** Keys and display of the code lock. */
export function codeLockFace() {
  return picture(200, 312, (c) => {
    c.fillStyle = '#2b3038';
    c.fillRect(0, 0, 200, 312);
    plate(c, 16, 14, 168, 54, '#0b0d10', 6);
    write(c, '– – – –', 100, 42, 40, { ink: '#ffb84a' });
    for (const [i, key] of [...'123456789C0E'].entries()) {
      const [x, y] = [37 + (i % 3) * 63, 102 + Math.floor(i / 3) * 57];
      plate(c, x - 26, y - 23, 52, 46, '#c9ced6', 7);
      write(c, key, x, y + 2, 38, { weight: 800 });
    }
  });
}

/** Digits that change every second: one canvas for every clock on the walls. */
export class ClockFace {
  readonly texture: CanvasTexture;
  private readonly c: Canvas2D;
  private shown = '';

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = 288;
    canvas.height = 112;
    this.c = canvas.getContext('2d')!;
    this.c.textAlign = 'center';
    this.c.textBaseline = 'middle';
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.show('');
  }

  show(text: string) {
    if (text === this.shown) return;
    this.shown = text;
    this.c.fillStyle = '#0b0d10';
    this.c.fillRect(0, 0, 288, 112);
    write(this.c, text, 144, 60, 112, { ink: '#ff6a55', weight: 800 });
    this.texture.needsUpdate = true;
  }
}

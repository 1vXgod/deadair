import { type DOORS, LOWER_FLOOR, SWITCH_COLORS, type SwitchColor } from '@deadair/shared';
import { CanvasTexture, MeshStandardMaterial, SRGBColorSpace } from 'three';
import type { Vec } from './kit';
import { seeded } from './textures';

export const DISPLAY_FONT = '"Barlow Condensed", "Arial Narrow", Impact, sans-serif';

/** The stencil font must be ready before it is drawn into textures. */
export function loadDisplayFont(): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  return Promise.all([
    document.fonts.load(`800 100px ${DISPLAY_FONT}`, 'SECTOR B'),
    document.fonts.load(`600 60px ${DISPLAY_FONT}`, 'SECTOR B'),
  ]).catch(() => undefined);
}

export interface Decal {
  text: string;
  position: Vec;
  /** Turn around Y; 0 faces +z. */
  turn: number;
  /** World size of the plane. */
  size: readonly [number, number];
  color: string;
  arrow?: 'left' | 'right' | 'up' | 'down';
  /** Painted plate behind the text (signs) instead of a bare stencil. */
  plate?: string;
  opacity?: number;
}

const WEST = Math.PI / 2; // on a west wall, facing east
const EAST = -Math.PI / 2;
const STENCIL = '#15171b';

export const DECALS: readonly Decal[] = [
  {
    text: 'SECTOR B',
    position: [-6.8, 2.85, -9.77],
    turn: 0,
    size: [6.6, 2.0],
    color: '#d9d4ca',
    opacity: 0.85,
  },
  {
    text: 'SECTOR B',
    position: [10.76, 2.75, 7],
    turn: EAST,
    size: [4.6, 1.35],
    color: STENCIL,
    opacity: 0.8,
  },
  {
    text: 'GENERATOR',
    position: [10.76, 2.35, -4.95],
    turn: EAST,
    size: [2.3, 0.62],
    color: '#e0a01e',
    plate: '#1b1e23',
    arrow: 'right',
  },
  {
    text: 'CONTROL',
    position: [-10.76, 2.35, 4.8],
    turn: WEST,
    size: [2.1, 0.62],
    color: '#9cc0ff',
    plate: '#1b1e23',
    arrow: 'right',
  },
  {
    text: 'PUMP ROOM',
    position: [3.9, 2.4, 9.76],
    turn: Math.PI,
    size: [2.4, 0.62],
    color: '#8fd0ff',
    plate: '#1b1e23',
    arrow: 'right',
  },
  {
    text: 'PUMP ROOM',
    position: [2.17, 0.75, 15],
    turn: EAST,
    size: [3.1, 0.95],
    color: STENCIL,
    arrow: 'right',
    opacity: 0.85,
  },
  {
    text: 'MAINTENANCE',
    position: [-16.4, 1.75, 1.97],
    turn: Math.PI,
    size: [2.6, 0.7],
    color: STENCIL,
    arrow: 'right',
    opacity: 0.85,
  },
  {
    text: 'G-01',
    position: [22.2, 2.7, -7.76],
    turn: 0,
    size: [2.0, 1.1],
    color: STENCIL,
    opacity: 0.8,
  },
  {
    text: 'DANGER  HIGH VOLTAGE',
    position: [34.76, 3.3, -4.9],
    turn: EAST,
    size: [2.6, 0.6],
    color: '#ffe08a',
    plate: '#7c1a14',
  },
  {
    text: 'MAIN SWITCHBOARD',
    position: [34.62, 2.62, 1.35],
    turn: EAST,
    size: [2.1, 0.32],
    color: '#e7e9ee',
    plate: '#20242a',
  },
  {
    text: 'FUSE',
    position: [34.09, 2.0, -0.75],
    turn: EAST,
    size: [0.6, 0.2],
    color: '#20242a',
    plate: '#e0a01e',
  },
  {
    text: 'LEVEL -1',
    position: [-8.76, 0.75, 29.8],
    turn: WEST,
    size: [3.8, 1.25],
    color: STENCIL,
    opacity: 0.8,
  },
  {
    text: 'MAIN VALVE',
    position: [-5.6, LOWER_FLOOR + 1.88, 33.0],
    turn: Math.PI,
    size: [1.0, 0.24],
    color: '#e7e9ee',
    plate: '#2f6076',
  },
  {
    text: 'PUMP CONTROL',
    position: [6.4, LOWER_FLOOR + 2.02, 33],
    turn: EAST,
    size: [1.16, 0.18],
    color: '#e7e9ee',
    plate: '#2f6076',
  },
  {
    text: 'EVACUATION LIFT',
    position: [0, 3.93, -9.29],
    turn: 0,
    size: [3.6, 0.6],
    color: '#aef5c5',
    plate: '#0f3b22',
  },
  {
    text: 'EXIT OVERRIDE',
    position: [-29.32, 1.53, -1],
    turn: WEST,
    size: [0.9, 0.17],
    color: '#1b1e23',
    plate: '#e0a01e',
  },
  {
    text: 'KEEP CLEAR',
    position: [0, 1.7, -15.62],
    turn: 0,
    size: [2.6, 0.7],
    color: STENCIL,
    opacity: 0.7,
  },
];

function decalTexture(decal: Decal, seed: number): CanvasTexture {
  const height = 128;
  const width = Math.min(1024, Math.round((height * decal.size[0]) / decal.size[1]));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  const random = seeded(seed + 100);
  if (decal.plate) {
    c.fillStyle = decal.plate;
    c.fillRect(0, 0, width, height);
    c.strokeStyle = decal.color;
    c.lineWidth = 4;
    c.strokeRect(9, 9, width - 18, height - 18);
  }
  c.fillStyle = decal.color;
  c.strokeStyle = decal.color;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  const arrow = decal.arrow ? height * 0.85 : 0;
  const room = width - (decal.plate ? 44 : 16) - arrow;
  let size = height * (decal.plate ? 0.72 : 0.98);
  c.font = `800 ${size}px ${DISPLAY_FONT}`;
  const measured = c.measureText(decal.text).width;
  if (measured > room) size *= room / measured;
  c.font = `800 ${size}px ${DISPLAY_FONT}`;
  const textWidth = c.measureText(decal.text).width;
  const x = (width - arrow - textWidth) / 2;
  c.fillText(decal.text, x, height * 0.54);
  if (decal.arrow) {
    const cx = x + textWidth + arrow * 0.62;
    c.save();
    c.translate(cx, height / 2);
    c.rotate({ right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[decal.arrow]);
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
  // Wear: chips and scratches eat the paint.
  c.globalCompositeOperation = decal.plate ? 'source-atop' : 'destination-out';
  c.fillStyle = decal.plate ? 'rgba(20,18,16,0.5)' : 'rgba(0,0,0,0.75)';
  for (let i = 0; i < width * 0.75; i++) {
    const r = random() ** 4 * 7 + 0.5;
    c.fillRect(random() * width, random() * height, r * (1 + random() * 2.5), r);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function decalMaterial(decal: Decal, seed: number): MeshStandardMaterial {
  const map = decalTexture(decal, seed);
  return new MeshStandardMaterial({
    map,
    transparent: true,
    opacity: decal.opacity ?? 1,
    roughness: 0.75,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    // Signs stay readable in the dark.
    ...(decal.plate ? { emissive: '#ffffff', emissiveIntensity: 0.22, emissiveMap: map } : {}),
  });
}

export const SWITCH_HEX: Record<SwitchColor, string> = {
  red: '#e2261c',
  yellow: '#f0b012',
  blue: '#2c72e8',
};
export const SWITCH_ORDER = SWITCH_COLORS;
export const DOOR_LABELS: Record<keyof typeof DOORS, string> = {
  generator: 'GENERATOR',
  control: 'CONTROL',
  pump: 'PUMPS',
};

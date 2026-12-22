import { GAUGE, LOWER_FLOOR, SECTORS, UPPER_FLOOR, type Language } from '@deadair/shared';
import { CanvasTexture, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { translate } from '../../i18n';
import type { Vec } from './kit';
import { DISPLAY_FONT, drawArrow, wear, type Arrow } from './paint';

/** Stencils on walls and plates on machines. Signs that show the way are in signs.ts. */
export interface Decal {
  text: string;
  position: Vec;
  /** Turn around Y; 0 faces +z. */
  turn: number;
  /** World size of the plane. */
  size: readonly [number, number];
  color: string;
  arrow?: Arrow;
  /** Painted plate behind the text (signs) instead of a bare stencil. */
  plate?: string;
  opacity?: number;
}

const WEST = Math.PI / 2; // on a west wall, facing east
const EAST = -Math.PI / 2;
const STENCIL = '#15171b';

export function decals(language: Language): readonly Decal[] {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key).toUpperCase();
  const letter = (sector: keyof typeof SECTORS, floor: 1 | 2 | '' = '') => ({
    text: SECTORS[sector].letter + floor,
    color: SECTORS[sector].color,
    opacity: 0.85,
  });
  const gaugeAt = translate(language, 'sign.gaugeAt', { place: 'B2' }).toUpperCase();
  return [
    {
      text: t('sign.room.hall'),
      position: [-6.8, 2.85, -9.77],
      turn: 0,
      size: [6.6, 2.0],
      color: '#d9d4ca',
      opacity: 0.85,
    },
    // The three sectors, large, on the other side of each way out of the lift hall.
    {
      ...letter('power'),
      ...{ position: [10.76, 2.75, 6.1], turn: EAST, size: [2.7, 1.5], arrow: 'left' },
    },
    {
      ...letter('control'),
      ...{ position: [-10.76, 2.85, -7.7], turn: WEST, size: [2.7, 1.5], arrow: 'left' },
    },
    {
      ...letter('water'),
      ...{ position: [-4.4, 2.75, 9.76], turn: Math.PI, size: [2.7, 1.5], arrow: 'left' },
    },
    { ...letter('water', 1), position: [-8.76, 0.75, 29.8], turn: WEST, size: [2.6, 1.4] },
    {
      ...letter('power', 2),
      ...{ position: [22.9, UPPER_FLOOR + 2.1, -7.76], turn: 0, size: [2.6, 1.4] },
    },
    {
      text: t('sign.room.pump'),
      position: [2.17, 0.75, 15],
      turn: EAST,
      size: [3.1, 0.95],
      color: STENCIL,
      arrow: 'right',
      opacity: 0.85,
    },
    {
      text: t('sign.maintenance'),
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
      text: t('sign.highVoltage'),
      position: [19.24, 2.95, -6.5],
      turn: WEST,
      size: [2.4, 0.55],
      color: '#ffe08a',
      plate: '#7c1a14',
    },
    {
      text: t('sign.switchboard'),
      position: [34.62, 2.62, 1.35],
      turn: EAST,
      size: [2.1, 0.32],
      color: '#e7e9ee',
      plate: '#20242a',
    },
    {
      text: t('sign.fuse'),
      position: [34.09, 2.0, -0.75],
      turn: EAST,
      size: [0.6, 0.2],
      color: '#20242a',
      plate: '#e0a01e',
    },
    {
      text: t('sign.valve'),
      position: [-5.6, LOWER_FLOOR + 1.88, 33.03],
      turn: Math.PI,
      size: [1.0, 0.24],
      color: '#e7e9ee',
      plate: '#2f6076',
    },
    // Whoever is at the valve has to know where the others are needed.
    {
      ...{ text: gaugeAt, position: [-5.6, LOWER_FLOOR + 2.16, 33.03], turn: Math.PI },
      ...{ size: [1.34, 0.2], color: SECTORS.power.color, plate: '#14171c', arrow: 'up' },
    },
    {
      ...{ text: gaugeAt, position: [6.5, LOWER_FLOOR + 1.6, 33], turn: EAST },
      ...{ size: [1, 0.16], color: SECTORS.power.color, plate: '#14171c', arrow: 'up' },
    },
    {
      ...{ text: t('sign.pumpControl'), turn: WEST },
      ...{ position: [GAUGE.x + 0.086, UPPER_FLOOR + 1.42, GAUGE.z], size: [0.8, 0.13] },
      ...{ color: '#e7e9ee', plate: '#2f6076' },
    },
    {
      text: t('sign.evacuation'),
      position: [0, 3.93, -9.29],
      turn: 0,
      size: [3.6, 0.6],
      color: '#aef5c5',
      plate: '#0f3b22',
    },
    {
      text: t('sign.override'),
      position: [-29.32, 1.53, -1],
      turn: WEST,
      size: [0.9, 0.17],
      color: '#1b1e23',
      plate: '#e0a01e',
    },
    {
      text: t('sign.keepClear'),
      position: [0, 1.7, -15.62],
      turn: 0,
      size: [2.6, 0.7],
      color: STENCIL,
      opacity: 0.7,
    },
  ];
}

function decalTexture(decal: Decal, seed: number): CanvasTexture {
  const height = 128;
  const width = Math.min(1024, Math.round((height * decal.size[0]) / decal.size[1]));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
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
  const before = decal.arrow === 'left' ? arrow : 0;
  const x = (width - arrow - textWidth) / 2 + before;
  c.fillText(decal.text, x, height * 0.54);
  if (decal.arrow) {
    drawArrow(c, before ? x - arrow * 0.62 : x + textWidth + arrow * 0.62, height / 2, decal.arrow);
  }
  wear(c, width, height, seed, decal.plate ? 'rgba(20,18,16,0.5)' : null);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Paint on a wall: just in front of it, and readable in the dark if it `glows`. */
export function paintMaterial(map: CanvasTexture, glows: number, opacity = 1) {
  return new MeshStandardMaterial({
    map,
    transparent: true,
    opacity,
    roughness: 0.75,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    ...(glows > 0 ? { emissive: '#ffffff', emissiveIntensity: glows, emissiveMap: map } : {}),
  });
}

export function decalMaterial(decal: Decal, seed: number): MeshStandardMaterial {
  return paintMaterial(decalTexture(decal, seed), decal.plate ? 0.22 : 0, decal.opacity);
}

import type { RoomId } from '@deadair/shared';
import type { Vec } from './kit';

/** When a light is on. Emergency lights stop once power is back. */
export type Circuit = 'always' | 'emergency' | 'powered';

export interface Fixture {
  room: RoomId;
  position: Vec;
  /** Direction the light falls (unit-ish); used for the visible beam. */
  aim?: Vec;
  color: string;
  /** Candela, as three.js point/spot lights use. */
  intensity: number;
  range: number;
  circuit: Circuit;
  /** Lens size; omitted for lights whose lens is part of another model (screens). */
  lens?: Vec;
  /** Rotation of the lens around Y. */
  turn?: number;
  /** 0 = steady … 1 = failing. */
  flicker?: number;
  /** Rotating warning light. */
  beacon?: boolean;
  /** A main light of the room: may cast shadows and has a visible beam. */
  key?: boolean;
  /**
   * Candela while all other lights are out: this one has a battery of its own and still glows,
   * very dimly. Every room has one, near a door where possible, so that nobody without a
   * flashlight is stuck.
   */
  backup?: number;
}

export const RED = '#ff4636';
export const AMBER = '#ffc27a';
export const BLUE = '#86b6ff';
export const WHITE = '#dfe8ff';
export const GREEN = '#6dffa4';

const f = (
  room: RoomId,
  position: Vec,
  color: string,
  intensity: number,
  range: number,
  circuit: Circuit,
  rest: Partial<Fixture> = {},
): Fixture => ({ room, position, color, intensity, range, circuit, ...rest });

const STRIP: Vec = [1.5, 0.07, 0.2];
const WALL_LAMP: Vec = [0.62, 0.2, 0.09];
const DOWN: Vec = [0, -1, 0];

export const FIXTURES: readonly Fixture[] = [
  // ---- Hall: red emergency light over cold machinery --------------------------------
  f('hall', [-10.62, 3.9, 6.2], RED, 60, 15, 'emergency', {
    lens: WALL_LAMP,
    turn: Math.PI / 2,
    backup: 15,
  }),
  f('hall', [-10.62, 4.4, -3.4], RED, 60, 15, 'emergency', {
    lens: WALL_LAMP,
    turn: Math.PI / 2,
    flicker: 0.35,
  }),
  f('hall', [10.62, 4.1, -6.2], RED, 60, 15, 'emergency', {
    lens: WALL_LAMP,
    turn: Math.PI / 2,
    backup: 15,
  }),
  f('hall', [10.62, 4.1, 5.6], RED, 48, 14, 'emergency', {
    lens: WALL_LAMP,
    turn: Math.PI / 2,
    flicker: 0.2,
  }),
  f('hall', [-5.6, 6.1, 3.6], RED, 165, 19, 'emergency', { lens: STRIP, aim: DOWN, key: true }),
  f('hall', [6.2, 6.1, -4.4], RED, 150, 19, 'emergency', { lens: STRIP, aim: DOWN, key: true }),
  f('hall', [-3.6, 4.35, -9.55], RED, 34, 11, 'always', { beacon: true }),
  f('hall', [3.6, 4.35, -9.55], RED, 34, 11, 'always', { beacon: true }),
  f('hall', [-6.8, 4.75, -8.9], RED, 46, 9, 'always', { lens: [1.1, 0.12, 0.16] }),
  f('hall', [0, 3.2, 3.1], BLUE, 30, 9, 'always'),
  f('hall', [0, 3.2, -3.1], BLUE, 24, 8, 'always'),
  f('hall', [7.4, 3.1, 8.6], AMBER, 26, 8, 'always', {
    lens: [0.34, 0.22, 0.34],
    aim: DOWN,
    backup: 15,
  }),
  f('hall', [-5.6, 6.1, -4.6], WHITE, 210, 19, 'powered', { lens: STRIP, aim: DOWN, key: true }),
  f('hall', [5.6, 6.1, 4.6], WHITE, 210, 19, 'powered', { lens: STRIP, aim: DOWN, key: true }),
  // ---- East corridor ---------------------------------------------------------------
  f('east', [13.4, 3.05, 0], RED, 24, 9, 'emergency', {
    lens: [0.9, 0.07, 0.18],
    aim: DOWN,
    flicker: 0.5,
  }),
  f('east', [17.2, 2.9, -1.75], AMBER, 22, 8, 'always', { lens: [0.34, 0.2, 0.09], backup: 5 }),
  f('east', [15, 3.05, 0], WHITE, 34, 10, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Generator room: warm industrial light ----------------------------------------
  f('generator', [24.4, 4.75, 0.6], AMBER, 170, 15, 'always', {
    lens: [0.5, 0.1, 0.5],
    aim: DOWN,
    key: true,
  }),
  f('generator', [31, 4.75, 1.2], AMBER, 190, 15, 'always', {
    lens: [0.5, 0.1, 0.5],
    aim: DOWN,
    key: true,
    flicker: 0.12,
  }),
  f('generator', [33.1, 3.5, 1.35], WHITE, 16, 6, 'always'),
  f('generator', [27, 3.6, -7.5], AMBER, 20, 10, 'always', { lens: WALL_LAMP, backup: 12 }),
  f('generator', [21, 3.5, 7.5], RED, 30, 10, 'emergency', {
    lens: WALL_LAMP,
    flicker: 0.25,
    backup: 12,
  }),
  f('generator', [30.5, 3.5, 7.5], RED, 26, 9, 'emergency', { lens: WALL_LAMP }),
  f('generator', [27.5, 4.75, 4.6], WHITE, 80, 15, 'powered', { lens: STRIP, aim: DOWN }),
  f('generator', [23, 4.75, -5.6], WHITE, 34, 11, 'powered', { lens: STRIP, aim: DOWN }),
  f('generator', [31.6, 4.75, -5.4], WHITE, 34, 11, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- West corridor: maintenance ---------------------------------------------------
  f('west', [-13, 3.05, 0], RED, 24, 9, 'emergency', { lens: [0.9, 0.07, 0.18], aim: DOWN }),
  f('west', [-15.2, 2.75, -1.75], WHITE, 14, 6, 'always', {
    lens: [0.5, 0.12, 0.09],
    flicker: 0.15,
    backup: 3.5,
  }),
  f('west', [-17, 3.05, 0], WHITE, 30, 9, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Control room: monitors ---------------------------------------------------------
  f('control', [-29, 2.2, -3.4], BLUE, 38, 10, 'always'),
  f('control', [-29, 2.2, 1.4], BLUE, 38, 10, 'always'),
  f('control', [-24.5, 3.35, -1], BLUE, 74, 12, 'always', {
    lens: STRIP,
    aim: DOWN,
    key: true,
    flicker: 0.1,
  }),
  f('control', [-24.5, 2.9, -6.6], WHITE, 14, 6, 'always', {
    lens: [0.6, 0.12, 0.09],
    backup: 7,
  }),
  f('control', [-20.2, 3.1, 4.6], RED, 20, 8, 'emergency', {
    lens: WALL_LAMP,
    flicker: 0.3,
    backup: 7,
  }),
  f('control', [-22, 3.35, 2], WHITE, 60, 11, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- South corridor and pump room: cold, wet --------------------------------------------
  f('south', [0, 2.85, 12.6], RED, 26, 9, 'emergency', {
    lens: [0.9, 0.07, 0.18],
    aim: DOWN,
    flicker: 0.4,
    backup: 5,
  }),
  f('south', [0, 2.85, 18.4], BLUE, 40, 10, 'always', { lens: STRIP, aim: DOWN, backup: 5 }),
  f('pump', [-3.8, 3.2, 27], BLUE, 260, 18, 'always', { lens: STRIP, aim: DOWN, key: true }),
  f('pump', [3.8, 3.2, 33.4], BLUE, 260, 18, 'always', {
    lens: STRIP,
    aim: DOWN,
    key: true,
    flicker: 0.15,
  }),
  f('pump', [-8.6, 1.2, 33], AMBER, 24, 7, 'always', {
    lens: WALL_LAMP,
    turn: Math.PI / 2,
    backup: 9,
  }),
  f('pump', [8.6, 1.4, 31], GREEN, 9, 6, 'always', { lens: [0.24, 0.12, 0.09], turn: Math.PI / 2 }),
  f('pump', [5.2, 1.0, 22.5], WHITE, 12, 5, 'always', { lens: [0.5, 0.12, 0.09], backup: 9 }),
  f('pump', [0, 3.2, 36], WHITE, 90, 13, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Evacuation lift ----------------------------------------------------------------------
  f('exit', [0, 3.9, -13.2], GREEN, 60, 11, 'always', { lens: STRIP, aim: DOWN, backup: 10 }),
];

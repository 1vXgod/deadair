import { ROOMS, type RoomId } from '@deadair/shared';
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

/** Where the light comes from: under a ceiling lamp, in front of a wall lamp. */
export function lightPoint({ room, position, aim, lens, turn }: Fixture): Vec {
  const [x, y, z] = position;
  if (aim) return [x, y - 0.15, z];
  if (!lens) return position;
  const r = ROOMS[room];
  if (turn) return [x + 0.3 * Math.sign((r.minX + r.maxX) / 2 - x), y, z];
  return [x, y, z + 0.3 * Math.sign((r.minZ + r.maxZ) / 2 - z)];
}

const STRIP: Vec = [1.5, 0.07, 0.2];
const WALL_LAMP: Vec = [0.62, 0.2, 0.09];
const DOWN: Vec = [0, -1, 0];

export const FIXTURES: readonly Fixture[] = [
  // ---- Hall: red emergency light over cold machinery --------------------------------
  f('hall', [-10.62, 3.9, 6.7], RED, 60, 15, 'emergency', {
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
  f('east', [15.65, 3.05, 0], RED, 24, 9, 'emergency', {
    lens: [0.9, 0.07, 0.18],
    aim: DOWN,
    flicker: 0.5,
  }),
  f('east', [17.2, 2.9, -1.75], AMBER, 22, 8, 'always', { lens: [0.34, 0.2, 0.09], backup: 5 }),
  f('east', [16.95, 3.05, 0], WHITE, 34, 10, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Generator hall: warm industrial light, from lamps that hang into its open middle ----
  f('gallery', [24.3, 7.3, 1.2], AMBER, 330, 20, 'always', {
    lens: [0.6, 0.12, 0.6],
    aim: DOWN,
    key: true,
  }),
  f('gallery', [30.4, 7.3, -1.4], AMBER, 350, 20, 'always', {
    lens: [0.6, 0.12, 0.6],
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
  f('generator', [20.4, 3.6, -3.4], AMBER, 26, 9, 'always', { lens: [0.34, 0.2, 0.34], aim: DOWN }),
  f('generator', [27.5, 4.3, 5.9], WHITE, 70, 14, 'powered', { lens: STRIP, aim: DOWN }),
  f('generator', [23, 4.3, -6.4], WHITE, 34, 11, 'powered', { lens: STRIP, aim: DOWN }),
  f('generator', [31.6, 4.3, -6.4], WHITE, 40, 11, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Gallery ------------------------------------------------------------------------
  f('gallery', [34.62, 8.25, -0.25], AMBER, 24, 9, 'always', {
    lens: WALL_LAMP,
    turn: Math.PI / 2,
    backup: 8,
  }),
  f('gallery', [27, 8.25, 7.62], AMBER, 24, 9, 'always', { lens: WALL_LAMP, backup: 8 }),
  f('gallery', [19.38, 7.9, 1.6], RED, 30, 10, 'emergency', {
    lens: WALL_LAMP,
    turn: Math.PI / 2,
    flicker: 0.2,
  }),
  f('gallery', [27, 8.5, -6.2], WHITE, 90, 15, 'powered', { lens: STRIP, aim: DOWN }),
  f('gallery', [27, 8.5, 4.4], WHITE, 90, 15, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Stairs: one tired lamp. In a blackout next to nothing is left ---------------------
  f('stairs', [44.62, 6.6, -5], WHITE, 62, 13, 'always', {
    lens: WALL_LAMP,
    turn: Math.PI / 2,
    flicker: 0.25,
    backup: 1.6,
  }),
  f('stairs', [38.6, 7.9, -2.38], RED, 26, 9, 'emergency', { lens: WALL_LAMP }),
  f('stairs', [38.4, 3.6, -7.62], AMBER, 16, 7, 'always', { lens: [0.34, 0.2, 0.09] }),
  f('stairs', [40.6, 8.1, -5], WHITE, 120, 14, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Switch room --------------------------------------------------------------------
  f('switchroom', [37.8, 7.95, 5.6], AMBER, 120, 14, 'always', {
    lens: STRIP,
    aim: DOWN,
    key: true,
    flicker: 0.15,
  }),
  f('switchroom', [44, 7.95, 9.4], AMBER, 46, 11, 'always', { lens: [0.6, 0.1, 0.2], aim: DOWN }),
  f('switchroom', [35.38, 8.2, 5.5], AMBER, 18, 8, 'always', {
    lens: [0.5, 0.16, 0.09],
    turn: Math.PI / 2,
    backup: 7,
  }),
  f('switchroom', [42.6, 7.5, -1.62], RED, 26, 9, 'emergency', { lens: WALL_LAMP, flicker: 0.3 }),
  f('switchroom', [44, 7.95, 2.6], WHITE, 90, 13, 'powered', { lens: STRIP, aim: DOWN }),
  f('switchroom', [39.6, 7.95, 8.8], WHITE, 90, 13, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Shift office -------------------------------------------------------------------
  f('office', [24.6, 7.7, 13.9], AMBER, 100, 13, 'always', { lens: STRIP, aim: DOWN, key: true }),
  f('office', [30.8, 7.7, 13.9], AMBER, 60, 11, 'always', {
    lens: STRIP,
    aim: DOWN,
    flicker: 0.3,
  }),
  f('office', [25.1, 7.4, 8.38], WHITE, 14, 7, 'always', { lens: [0.5, 0.12, 0.09], backup: 7 }),
  f('office', [24.3, 7.5, 19.62], RED, 22, 8, 'emergency', { lens: WALL_LAMP, backup: 5 }),
  f('office', [28, 7.7, 17.2], WHITE, 80, 13, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Service shaft ------------------------------------------------------------------
  f('shaft', [21, 6.95, 24.2], AMBER, 22, 9, 'always', {
    lens: [0.34, 0.16, 0.34],
    aim: DOWN,
    flicker: 0.2,
    backup: 3,
  }),
  f('shaft', [20.24, 1.9, 25.1], GREEN, 7, 5, 'always', {
    lens: [0.24, 0.12, 0.09],
    turn: Math.PI / 2,
    backup: 3,
  }),
  // ---- West corridor: maintenance ---------------------------------------------------
  f('west', [-15.65, 3.05, 0], RED, 24, 9, 'emergency', { lens: [0.9, 0.07, 0.18], aim: DOWN }),
  f('west', [-15.6, 2.75, -1.75], WHITE, 5, 6, 'always', {
    lens: [0.5, 0.12, 0.09],
    flicker: 0.15,
    backup: 3.5,
  }),
  f('west', [-16.95, 3.05, 0], WHITE, 30, 9, 'powered', { lens: STRIP, aim: DOWN }),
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
  f('south', [0, 2.85, 13.7], RED, 26, 9, 'emergency', {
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
  f('pump', [8.6, 1.5, 33.1], GREEN, 9, 6, 'always', {
    lens: [0.24, 0.12, 0.09],
    turn: Math.PI / 2,
  }),
  f('pump', [5.2, 1.0, 22.5], WHITE, 12, 5, 'always', { lens: [0.5, 0.12, 0.09], backup: 9 }),
  f('pump', [0, 3.2, 36], WHITE, 90, 13, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Pump office ---------------------------------------------------------------------
  f('pumpoffice', [15.2, 1.22, 31.4], BLUE, 90, 12, 'always', {
    lens: STRIP,
    aim: DOWN,
    key: true,
    flicker: 0.12,
  }),
  f('pumpoffice', [9.38, 1.42, 33.1], AMBER, 14, 7, 'always', {
    lens: [0.5, 0.14, 0.09],
    turn: Math.PI / 2,
    backup: 6,
  }),
  f('pumpoffice', [19.3, 0.92, 26.38], RED, 14, 6, 'always', {
    lens: [0.4, 0.14, 0.09],
    backup: 5,
  }),
  f('pumpoffice', [20.2, 1.22, 32.6], WHITE, 60, 11, 'powered', { lens: STRIP, aim: DOWN }),
  // ---- Evacuation lift ----------------------------------------------------------------------
  f('exit', [0, 3.9, -13.2], GREEN, 60, 11, 'always', { lens: STRIP, aim: DOWN, backup: 10 }),
];

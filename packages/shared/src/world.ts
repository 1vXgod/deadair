import { JUMP_SPEED } from './game/balance.js';

/**
 * World and physics numbers shared by the client's character controller and the
 * server's movement validation, so both sides always agree. Speeds are in `game/balance.ts`.
 */

/** The site is a square from -WORLD_HALF_SIZE to +WORLD_HALF_SIZE (metres). */
export const WORLD_HALF_SIZE = 60;
/** Lowest and highest capsule-centre height the server accepts (below RESPAWN_Y respawns). */
export const WORLD_MIN_Y = -25;
export const WORLD_MAX_Y = 30;

export const PLAYER_RADIUS = 0.35;
export const PLAYER_HALF_HEIGHT = 0.55;

export const GRAVITY = 17;
export const ACCELERATION = 14;
export const RESPAWN_Y = -20;
/** Height of the capsule's centre above its feet (1.8 m tall capsule). */
export const PLAYER_CENTER_Y = PLAYER_HALF_HEIGHT + PLAYER_RADIUS;
/** Feet position on the ground where players spawn and respawn. */
export const SPAWN_FEET = { x: -5, y: 0, z: 7.5 } as const;
/**
 * Network positions are the capsule centre (what the physics body reports), in metres.
 * The spawn centre sits 5 cm above the ground so the capsule never starts embedded.
 */
export const SPAWN_CENTER = {
  x: SPAWN_FEET.x,
  y: SPAWN_FEET.y + PLAYER_CENTER_Y + 0.05,
  z: SPAWN_FEET.z,
} as const;

/** Highest a jump can lift the feet above the take-off point: v² / 2g ≈ 1.02 m. */
export const MAX_JUMP_HEIGHT = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);

/** 'climb': on a ladder. */
export const MOVEMENT_STATES = ['idle', 'walk', 'run', 'jump', 'fall', 'climb'] as const;
export type MovementState = (typeof MOVEMENT_STATES)[number];

/** Client → server position updates and server → client patches, per second. */
export const NETWORK_TICK_HZ = 20;

/**
 * Positions travel as integer centimetres (int16 covers ±327 m) and yaw as an
 * unsigned 16-bit fraction of a full turn, so each update is a few bytes.
 */
export const POSITION_SCALE = 100;
export const YAW_STEPS = 65_536;

export function quantizePosition(metres: number): number {
  return Math.round(metres * POSITION_SCALE);
}

export function dequantizePosition(centimetres: number): number {
  return centimetres / POSITION_SCALE;
}

/** Any angle in radians → 0…65535. */
export function quantizeYaw(radians: number): number {
  const turn = radians / (2 * Math.PI);
  const fraction = turn - Math.floor(turn);
  return Math.round(fraction * YAW_STEPS) % YAW_STEPS;
}

export function dequantizeYaw(steps: number): number {
  return (steps / YAW_STEPS) * 2 * Math.PI;
}

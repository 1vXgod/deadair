import { STAIRS } from './balance.js';
import { groundAt, groundSlope } from './layout.js';

export interface Footing {
  /** Share of the normal speed. */
  speed: number;
  /** Sprinting uses this many times the usual stamina. */
  stamina: number;
}

const LEVEL: Footing = { speed: 1, stamina: 1 };

/**
 * What stairs do to someone who walks from (x, z) in the direction (dx, dz). Going across them
 * counts for less than going straight up. The client moves by this and the server checks it.
 */
export function footing(
  x: number,
  z: number,
  feet: number,
  dx: number,
  dz: number,
  heavy: boolean,
): Footing {
  const ground = groundAt(x, z, feet, 0.2);
  if (!ground?.risers) return LEVEL;
  const slope = groundSlope(ground);
  const length = Math.hypot(dx, dz) * Math.hypot(slope.x, slope.z);
  const up = length > 0 ? Math.max(0, (dx * slope.x + dz * slope.z) / length) : 0;
  return {
    speed: (1 - (1 - STAIRS.upSpeed) * up) * (heavy ? STAIRS.heavySpeed : 1),
    stamina: 1 + (STAIRS.upStamina - 1) * up,
  };
}

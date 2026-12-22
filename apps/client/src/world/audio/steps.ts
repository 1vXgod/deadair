import { PLAYER_CENTER_Y, roomAt, type Point3 } from '@deadair/shared';
import { waterSurface } from '../facility/water-surface';
import type { StepSurface } from './engine';

/** Metres between two steps, and how loud they are. */
export const STRIDE = { walk: 1.05, run: 1.45 };
export const STEP_VOLUME = { walk: 0.5, run: 0.85 };

/** How deep the feet of someone whose middle is at `p` are under water. */
export function waterDepth(p: Point3): number {
  return roomAt(p.x, p.z, 1) ? waterSurface.y - (p.y - PLAYER_CENTER_Y) : 0;
}

/** What someone whose middle is at `p` walks on: the ramp to the pump room is steel. */
export function stepSurface(p: Point3): StepSurface {
  if (waterDepth(p) > 0.05) return 'water';
  return Math.abs(p.x) < 2.6 && p.z > 11.5 && p.z < 19 ? 'metal' : 'concrete';
}

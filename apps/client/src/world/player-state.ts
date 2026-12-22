import { SPAWN_FEET, type MovementState } from '@deadair/shared';
import { Vector3 } from 'three';

export const SPAWN_POSITION: [number, number, number] = [SPAWN_FEET.x, SPAWN_FEET.y, SPAWN_FEET.z];

export interface PlayerSnapshot {
  /** Feet position. */
  position: Vector3;
  /** Where the player looks: yaw 0 is -z, positive pitch looks down. */
  yaw: number;
  pitch: number;
  /** Capsule centre (what the network sends), body heading and movement state. */
  center: Vector3;
  facing: number;
  movement: MovementState;
  /** Set to move the capsule (centre) immediately: server spawn, restore or correction. */
  teleport: Vector3 | null;
}

export function createPlayerSnapshot(): PlayerSnapshot {
  return {
    position: new Vector3(...SPAWN_POSITION),
    yaw: 0,
    pitch: 0,
    center: new Vector3(),
    facing: Math.PI,
    movement: 'idle',
    teleport: null,
  };
}

/** Asks the controller to move the player to `to` on its next frame (server correction). */
export function requestTeleport(snapshot: PlayerSnapshot, to: { x: number; y: number; z: number }) {
  snapshot.teleport = new Vector3(to.x, to.y, to.z);
}

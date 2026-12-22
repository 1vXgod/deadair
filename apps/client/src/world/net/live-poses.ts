import type { Vector3 } from 'three';

export interface TorchPose {
  on: boolean;
  position: Vector3;
  direction: Vector3;
}

/**
 * Where everyone is being drawn this frame, keyed by user id. Written by the scene every
 * frame (interpolated remote positions) and read by the torch lights.
 */
export const livePoses = {
  /** Middle of the body, metres. */
  remote: new Map<string, Vector3>(),
  torches: new Map<string, TorchPose>(),
};

/** What the server tells about the others, keyed by user id. */
export interface LiveBody {
  /** 0…1; 0 = not talking. */
  loudness: number;
  /** Percent. */
  battery: number;
  /** 0…1. */
  stamina: number;
  exhausted: boolean;
}
export const liveBodies = new Map<string, LiveBody>();

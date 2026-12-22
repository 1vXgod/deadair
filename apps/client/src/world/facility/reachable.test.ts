import {
  DOCUMENT_SPOTS,
  EXIT_ZONE,
  EYE_OFFSET,
  floorHeight,
  FUSE_SPOTS,
  INTERACT_POINTS,
  INTERACT_RANGE,
  LOBBY_POINTS,
  PLAYER_CENTER_Y,
  PLAYER_RADIUS,
  roomAt,
  SPAWN_POINTS,
  type Point3,
} from '@deadair/shared';
import { Euler, Quaternion, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { facilityBuilding } from './building';

/** Metres between the positions tried. */
const STEP = 0.15;
/** Heights of the spheres that stand in for the player's capsule; lower things are steps. */
const SPHERES = [0.71, 1.1, 1.45];

const key = (i: number, k: number) => `${i},${k}`;
let blocked: (x: number, z: number) => boolean;
let reached: Map<string, Point3>;

beforeAll(() => {
  const boxes = facilityBuilding().colliders.map((c) => ({
    centre: new Vector3(...c.position),
    half: new Vector3(...c.half),
    inverse: new Quaternion().setFromEuler(new Euler(...(c.rotation ?? [0, 0, 0]))).invert(),
    radius: Math.hypot(...c.half) + PLAYER_RADIUS,
  }));
  const p = new Vector3();
  blocked = (x, z) => {
    if (!roomAt(x, z)) return true;
    const floor = floorHeight(x, z);
    return boxes.some((box) =>
      SPHERES.some((height) => {
        p.set(x, floor + height, z).sub(box.centre);
        if (p.lengthSq() > box.radius ** 2) return false;
        p.applyQuaternion(box.inverse);
        const dx = Math.max(0, Math.abs(p.x) - box.half.x);
        const dy = Math.max(0, Math.abs(p.y) - box.half.y);
        const dz = Math.max(0, Math.abs(p.z) - box.half.z);
        return dx * dx + dy * dy + dz * dz < PLAYER_RADIUS ** 2;
      }),
    );
  };

  // Everywhere a player can walk from the first spawn, with every door open.
  const start: [number, number] = [
    Math.round(SPAWN_POINTS[0]!.x / STEP),
    Math.round(SPAWN_POINTS[0]!.z / STEP),
  ];
  reached = new Map();
  const seen = new Set([key(...start)]);
  const queue = [start];
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [i, k] = next;
    const x = i * STEP;
    const z = k * STEP;
    if (blocked(x, z)) continue;
    reached.set(key(i, k), { x, y: floorHeight(x, z) + PLAYER_CENTER_Y + EYE_OFFSET, z });
    for (const [di, dk] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const id = key(i + di, k + dk);
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push([i + di, k + dk]);
    }
  }
});

/** Shortest distance from the eyes of someone standing anywhere reachable. */
function closest(to: Point3): number {
  let best = Infinity;
  for (const eye of reached.values()) {
    best = Math.min(best, Math.hypot(eye.x - to.x, eye.y - to.y, eye.z - to.z));
  }
  return best;
}

describe('the built facility', () => {
  it.each([
    ...FUSE_SPOTS.map((p, i) => [`fuse spot ${i} (${p.room})`, p] as const),
    ...DOCUMENT_SPOTS.map((p, i) => [`document spot ${i} (${p.room})`, p] as const),
    ...Object.entries(INTERACT_POINTS),
  ])('lets a player walk within comfortable reach of %s', (_name, point) => {
    expect(closest(point)).toBeLessThan(INTERACT_RANGE * 0.8);
  });

  it('starts nobody inside furniture', () => {
    for (const p of [...SPAWN_POINTS, ...LOBBY_POINTS]) {
      expect(blocked(p.x, p.z), `${p.x}, ${p.z}`).toBe(false);
    }
  });

  it('has a way into the lift', () => {
    const inside = [...reached.values()].filter((p) => p.z < EXIT_ZONE.maxZ - 1);
    expect(inside.length).toBeGreaterThan(20);
  });
});

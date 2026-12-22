import { floorHeight, PLAYER_RADIUS, roomAt } from '@deadair/shared';
import { Euler, Quaternion, Vector3 } from 'three';
import { facilityBuilding } from '../world/facility/building';

/**
 * Where a player can walk in the facility as it is really built, with every door open. For the
 * tests: is everything reachable, and which way must a test player go?
 */

export type Spot = [x: number, z: number];
/** Metres between the positions tried. */
const STEP = 0.15;
/** Heights of the spheres that stand in for the player's capsule; lower things are steps. */
const SPHERES = [0.71, 1.1, 1.45];

const key = (i: number, k: number) => `${i},${k}`;

/** Is a wall or furniture in the way of someone standing there? `margin` keeps more distance. */
export function obstacles(margin = 0): (x: number, z: number) => boolean {
  const radius = PLAYER_RADIUS + margin;
  const boxes = facilityBuilding().colliders.map((c) => ({
    centre: new Vector3(...c.position),
    half: new Vector3(...c.half),
    inverse: new Quaternion().setFromEuler(new Euler(...(c.rotation ?? [0, 0, 0]))).invert(),
    reach: Math.hypot(...c.half) + radius,
  }));
  const p = new Vector3();
  return (x, z) => {
    if (!roomAt(x, z)) return true;
    const floor = floorHeight(x, z);
    return boxes.some((box) =>
      SPHERES.some((height) => {
        p.set(x, floor + height, z).sub(box.centre);
        if (p.lengthSq() > box.reach ** 2) return false;
        p.applyQuaternion(box.inverse);
        const dx = Math.max(0, Math.abs(p.x) - box.half.x);
        const dy = Math.max(0, Math.abs(p.y) - box.half.y);
        const dz = Math.max(0, Math.abs(p.z) - box.half.z);
        return dx * dx + dy * dy + dz * dz < radius ** 2;
      }),
    );
  };
}

/** Every position that can be reached, nearest first, each with the one before it. */
export function reachable(
  [x, z]: Spot,
  blocked: (x: number, z: number) => boolean,
): Map<string, { at: Spot; before: string | null }> {
  const start: Spot = [Math.round(x / STEP), Math.round(z / STEP)];
  const reached = new Map([
    [
      key(...start),
      { at: [start[0] * STEP, start[1] * STEP] as Spot, before: null as string | null },
    ],
  ]);
  const queue = [start];
  for (const [i, k] of queue) {
    for (const [di, dk] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const [ni, nk] = [i + di, k + dk];
      if (reached.has(key(ni, nk)) || blocked(ni * STEP, nk * STEP)) continue;
      reached.set(key(ni, nk), { at: [ni * STEP, nk * STEP], before: key(i, k) });
      queue.push([ni, nk]);
    }
  }
  return reached;
}

/** The corners of a way from one place to within 0.4 m of another, clear of the furniture. */
export function wayTo(from: Spot, to: Spot): Spot[] {
  const blocked = obstacles(0.12);
  const reached = reachable(from, blocked);
  const end = [...reached.values()].find(
    ({ at }) => Math.hypot(at[0] - to[0], at[1] - to[1]) < 0.4,
  );
  if (!end) throw new Error(`No way from ${from.join(', ')} to ${to.join(', ')}`);
  const way: Spot[] = [];
  for (let next: typeof end | undefined = end; next; next = reached.get(next.before ?? '')) {
    way.unshift(next.at);
  }
  const clear = (a: Spot, b: Spot) => {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
    for (let s = 1; s < steps; s++) {
      const share = s / steps;
      if (blocked(a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share)) return false;
    }
    return true;
  };
  const corners: Spot[] = [];
  for (let i = 0; i < way.length - 1;) {
    let far = way.length - 1;
    while (far > i + 1 && !clear(way[i]!, way[far]!)) far--;
    corners.push(way[far]!);
    i = far;
  }
  return corners.length > 0 ? corners : [end.at];
}

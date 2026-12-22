import {
  atLadder,
  DOOR_IDS,
  DOORS,
  EYE_OFFSET,
  groundAt,
  groundHeight,
  INTERACT_RANGE,
  LADDER_WELL,
  PLAYER_CENTER_Y,
  PLAYER_RADIUS,
  roomAt,
  UPPER_FLOOR,
  withinReach,
  type DoorId,
  type Point3,
} from '@deadair/shared';
import { Euler, Quaternion, Vector3 } from 'three';
import { facilityBuilding } from '../world/facility/building';

/**
 * Where a player can walk in the facility as it is really built, on both floors, with every door
 * open. For the tests: is everything reachable, and which way must a test player go?
 */

/** A place on a floor; `feet` is the height of that floor. */
export type Spot = [x: number, z: number, feet: number];
/** Metres between the positions tried. */
const STEP = 0.15;
/** A floor this much higher or lower (metres) is an edge, not a step. */
const EDGE = 0.35;
/** Heights of the spheres that stand in for the player's capsule; lower things are steps. */
const SPHERES = [0.71, 1.1, 1.45];
/** Furniture is looked up by squares of this size (metres). */
const SQUARE = 2;

export type Blocked = (x: number, z: number, feet: number) => boolean;

/** Is a wall or furniture in the way of someone standing there? `margin` keeps more distance. */
export function obstacles(margin = 0): Blocked {
  const radius = PLAYER_RADIUS + margin;
  const squares = new Map<string, Box[]>();
  interface Box {
    centre: Vector3;
    half: Vector3;
    inverse: Quaternion;
    reach: number;
  }
  const square = (v: number) => Math.floor(v / SQUARE);
  for (const c of facilityBuilding().colliders) {
    const box: Box = {
      centre: new Vector3(...c.position),
      half: new Vector3(...c.half),
      inverse: new Quaternion().setFromEuler(new Euler(...(c.rotation ?? [0, 0, 0]))).invert(),
      reach: Math.hypot(...c.half) + radius,
    };
    // Straight boxes reach less far than their diagonal.
    const turned = (c.rotation ?? []).some((angle) => Math.abs(angle) > 1e-6);
    const [rx, rz] = turned ? [box.reach, box.reach] : [c.half[0] + radius, c.half[2] + radius];
    for (let i = square(box.centre.x - rx); i <= square(box.centre.x + rx); i++) {
      for (let k = square(box.centre.z - rz); k <= square(box.centre.z + rz); k++) {
        const list = squares.get(`${i},${k}`);
        if (list) list.push(box);
        else squares.set(`${i},${k}`, [box]);
      }
    }
  }
  const p = new Vector3();
  return (x, z, feet) => {
    if (!roomAt({ x, y: feet + PLAYER_CENTER_Y, z })) return true;
    return (squares.get(`${square(x)},${square(z)}`) ?? []).some((box) =>
      SPHERES.some((height) => {
        p.set(x, feet + height, z).sub(box.centre);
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

/** The height of the floor one step on, or null where there is an edge or a wall. */
function stepTo(x: number, z: number, feet: number, blocked: Blocked): number | null {
  const ground = groundAt(x, z, feet);
  if (!ground) return null;
  const height = groundHeight(ground, x, z);
  return Math.abs(height - feet) > EDGE || blocked(x, z, height) ? null : height;
}

interface Reached {
  at: Spot;
  before: string | null;
}
const key = (i: number, k: number, feet: number) => `${i},${k},${Math.round(feet * 5)}`;

/** Every place that can be walked to (and climbed to), nearest first, each with the one before. */
export function reachable(
  [x, z, feet]: Spot,
  blocked: Blocked,
  until?: (at: Spot) => boolean,
): Map<string, Reached> {
  const first: Spot = [Math.round(x / STEP), Math.round(z / STEP), feet];
  const reached = new Map<string, Reached>();
  const queue: Spot[] = [];
  const add = (i: number, k: number, height: number, before: string | null) => {
    const id = key(i, k, height);
    if (reached.has(id)) return;
    reached.set(id, { at: [i * STEP, k * STEP, height], before });
    queue.push([i, k, height]);
  };
  add(...first, null);
  for (const [i, k, height] of queue) {
    const id = key(i, k, height);
    if (until?.([i * STEP, k * STEP, height])) break;
    for (const [di, dk] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const [ni, nk] = [i + di, k + dk];
      const next = stepTo(ni * STEP, nk * STEP, height, blocked);
      if (next !== null) add(ni, nk, next, id);
    }
    // The ladder joins the edge above with the bottom of the shaft.
    const [at, edge] = [k * STEP, LADDER_WELL.minZ];
    const body = { x: i * STEP, y: height + PLAYER_CENTER_Y, z: edge + 0.5 };
    if (!atLadder(body) || Math.abs(at - edge) > 0.75) continue;
    const other = Math.round((edge + (at < edge ? 0.6 : -0.45)) / STEP);
    const ground = groundAt(i * STEP, other * STEP, at < edge ? height : UPPER_FLOOR);
    if (ground && ground.room === 'shaft') {
      const next = groundHeight(ground, i * STEP, other * STEP);
      if (!blocked(i * STEP, other * STEP, next)) add(i, other, next, id);
    }
  }
  return reached;
}

/**
 * The corners of a way to within 0.4 m of another place, clear of the furniture. All doors count
 * as open except the `closed` ones.
 */
export function wayTo(from: Spot, to: Spot, closed: readonly DoorId[] = []): Spot[] {
  return findWay(from, closed, ([x, z, feet]) => {
    return Math.hypot(x - to[0], z - to[1]) < 0.4 && Math.abs(feet - to[2]) < 1;
  });
}

/** The same to the nearest place from which hands get to something, even with every door shut. */
export function wayToReach(from: Spot, thing: Point3, closed: readonly DoorId[] = []): Spot[] {
  const shut = new Set(DOOR_IDS);
  return findWay(from, closed, ([x, z, feet]) => {
    const eye = { x, y: feet + PLAYER_CENTER_Y + EYE_OFFSET, z };
    const distance = Math.hypot(thing.x - eye.x, thing.y - eye.y, thing.z - eye.z);
    return distance < INTERACT_RANGE * 0.75 && withinReach(eye, thing, shut);
  });
}

function findWay(from: Spot, closed: readonly DoorId[], there: (at: Spot) => boolean): Spot[] {
  const [near, clearOf] = [obstacles(), obstacles(0.12)];
  const blocked: Blocked = (x, z, feet) => {
    if (closed.some((id) => Math.hypot(x - DOORS[id].x, z - DOORS[id].z) < 0.6)) return true;
    // Whoever leans on something may leave it.
    const starting = Math.hypot(x - from[0], z - from[1]) < 0.6;
    return starting ? near(x, z, feet) : clearOf(x, z, feet);
  };
  const reached = reachable(from, blocked, there);
  const end = [...reached.values()].find(({ at }) => there(at));
  if (!end) throw new Error(`No way from ${from.map((v) => v.toFixed(2)).join(', ')}`);
  const way: Spot[] = [];
  for (let next: Reached | undefined = end; next; next = reached.get(next.before ?? '')) {
    way.unshift(next.at);
  }
  const clear = (a: Spot, b: Spot) => {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
    let feet = a[2];
    for (let s = 1; s <= steps; s++) {
      const share = s / steps;
      const next = stepTo(
        a[0] + (b[0] - a[0]) * share,
        a[1] + (b[1] - a[1]) * share,
        feet,
        blocked,
      );
      if (next === null) return false;
      feet = next;
    }
    return Math.abs(feet - b[2]) < EDGE;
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

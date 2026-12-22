/**
 * How sound travels through the facility. Pure geometry on the shared layout, so the client
 * can place every sound with it and the server can decide who (or what) hears a noise.
 */
import { SOUND } from './balance.js';
import {
  DOOR_IDS,
  DOORS,
  EXIT_DOOR,
  floorHeight,
  OPENINGS,
  ROOM_IDS,
  ROOMS,
  roomAt,
  STAIRWELL,
  UPPER_FLOOR,
  WELL,
  type OpeningId,
  type Point3,
  type RoomId,
} from './layout.js';
import type { GameView } from './state.js';

/** Which openings are shut right now. */
export type ShutOpenings = ReadonlySet<OpeningId>;

export function shutOpenings(view: Pick<GameView, 'doors' | 'exit'>): Set<OpeningId> {
  const shut = new Set<OpeningId>();
  for (const id of DOOR_IDS) if (view.doors[id] !== 'open') shut.add(id);
  if (view.exit !== 'open') shut.add('exit');
  return shut;
}

/**
 * The gallery hangs in the generator hall: a grate with an open middle. For sound the two are one
 * room.
 */
const spaceOf = (room: RoomId): RoomId => (room === 'gallery' ? 'generator' : room);

const GAPS = (Object.keys(OPENINGS) as OpeningId[]).map((id) => {
  const o = OPENINGS[id];
  return {
    id,
    axis: o.axis,
    /** Position of the wall along `axis`. */
    plane: o.axis === 'x' ? o.x : o.z,
    /** Middle of the opening along the wall. */
    at: o.axis === 'x' ? o.z : o.x,
    width: o.width,
    bottom: o.y,
    top: o.y + o.height,
    middle: { x: o.x, y: o.y + Math.min(1.5, o.height / 2), z: o.z },
    rooms: o.rooms,
  };
});
type Gap = (typeof GAPS)[number];

type Axis = 'x' | 'y' | 'z';
interface Plane {
  axis: Axis;
  at: number;
  /** Its extent along the other two axes. */
  sides: readonly [Axis, number, number][];
}

/** Every wall, floor and ceiling. Rooms that touch share the plane between them. */
const PLANES: Plane[] = ROOM_IDS.flatMap((id) => {
  const r = ROOMS[id];
  const x: [Axis, number, number] = ['x', r.minX, r.maxX];
  const y: [Axis, number, number] = ['y', r.floor, r.ceiling];
  const z: [Axis, number, number] = ['z', r.minZ, r.maxZ];
  return [
    { axis: 'x', at: r.minX, sides: [y, z] },
    { axis: 'x', at: r.maxX, sides: [y, z] },
    { axis: 'z', at: r.minZ, sides: [x, y] },
    { axis: 'z', at: r.maxZ, sides: [x, y] },
    { axis: 'y', at: r.floor, sides: [x, z] },
    { axis: 'y', at: r.ceiling, sides: [x, z] },
  ];
});

function isGrate(plane: Plane, p: Point3): boolean {
  const { minX, maxX, minZ, maxZ } = ROOMS.gallery;
  return (
    plane.axis === 'y' &&
    plane.at === UPPER_FLOOR &&
    p.x > minX &&
    p.x < maxX &&
    p.z > minZ &&
    p.z < maxZ
  );
}
const inWell = (p: Point3) =>
  p.x > WELL.minX && p.x < WELL.maxX && p.z > WELL.minZ && p.z < WELL.maxZ;

/** What the straight line between two points passes through: walls and floors, and shut doors. */
export function straightLine(
  a: Point3,
  b: Point3,
  shut: ShutOpenings,
  /** Sound passes through the grate of the gallery, hands don't. */
  throughGrate = true,
): { walls: number; doors: number } {
  const walls = new Set<string>();
  const doors = new Set<OpeningId>();
  for (const plane of PLANES) {
    const { axis, at, sides } = plane;
    if (a[axis] < at === b[axis] < at) continue;
    const t = (at - a[axis]) / (b[axis] - a[axis]);
    const p = {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    };
    if (sides.some(([side, low, high]) => p[side] < low || p[side] > high)) continue;
    if (isGrate(plane, p) && (throughGrate || inWell(p))) continue;
    const gap = GAPS.find(
      (g) =>
        g.axis === axis &&
        Math.abs(g.plane - at) < 0.01 &&
        Math.abs((axis === 'x' ? p.z : p.x) - g.at) <= g.width / 2 &&
        p.y >= g.bottom &&
        p.y <= g.top,
    );
    if (!gap) walls.add(`${axis}${at}`);
    else if (shut.has(gap.id)) doors.add(gap.id);
  }
  return { walls: walls.size, doors: doors.size };
}

/**
 * Whether hands get from `eye` to a thing at `point`: no wall, floor or shut door between them.
 * `door`: the thing is this door itself.
 */
export function withinReach(
  eye: Point3,
  point: Point3,
  shut: ShutOpenings,
  door?: OpeningId,
): boolean {
  const others = new Set(shut);
  if (door) others.delete(door);
  const { walls, doors } = straightLine(eye, point, others, false);
  return walls + doors === 0;
}

interface WayRules {
  shut: ShutOpenings;
  roomOf: (room: RoomId) => RoomId;
  metres: (room: RoomId, a: Point3, b: Point3) => number;
  passable?: (gap: Gap) => boolean;
}

/** The easiest way from room to room through openings: its length and the shut doors on it. */
function findWay(a: Point3, b: Point3, rules: WayRules): { length: number; doors: number } | null {
  const { shut, roomOf, metres, passable } = rules;
  const from = roomAt(a, 0.3);
  const to = roomAt(b, 0.3);
  if (!from || !to) return null;
  const goal = roomOf(to);
  if (roomOf(from) === goal) return { length: metres(goal, a, b), doors: 0 };

  interface Node {
    at: Point3;
    room: RoomId;
    length: number;
    doors: number;
    cost: number;
  }
  const best = new Map<string, number>();
  const queue: Node[] = [{ at: a, room: roomOf(from), length: 0, doors: 0, cost: 0 }];
  let result: { length: number; doors: number; cost: number } | null = null;
  while (queue.length > 0) {
    queue.sort((m, n) => m.cost - n.cost);
    const node = queue.shift()!;
    if (result && node.cost >= result.cost) break;
    if (node.room === goal) {
      const last = metres(goal, node.at, b);
      const cost = node.cost + last;
      if (!result || cost < result.cost) {
        result = { length: node.length + last, doors: node.doors, cost };
      }
      continue;
    }
    for (const gap of GAPS) {
      if (passable && !passable(gap)) continue;
      const sides = gap.rooms.map(roomOf);
      if (!sides.includes(node.room)) continue;
      const next = sides[0] === node.room ? sides[1]! : sides[0]!;
      const step = metres(node.room, node.at, gap.middle);
      const closed = shut.has(gap.id) ? 1 : 0;
      const cost = node.cost + step + closed * SOUND.doorDetourMetres;
      const key = `${gap.id}>${next}`;
      if (cost >= (best.get(key) ?? Infinity)) continue;
      best.set(key, cost);
      queue.push({
        at: gap.middle,
        room: next,
        length: node.length + step,
        doors: node.doors + closed,
        cost,
      });
    }
  }
  return result && { length: result.length, doors: result.doors };
}

const straight = (_: RoomId, a: Point3, b: Point3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** How sound gets round: through doorways and up the stairwell. */
export function wayRound(
  a: Point3,
  b: Point3,
  shut: ShutOpenings,
): { length: number; doors: number } | null {
  return findWay(a, b, { shut, roomOf: spaceOf, metres: straight });
}

/** Metres on foot along one flight and back along the next, landings included. */
const STAIRS_ON_FOOT =
  2 * Math.hypot(STAIRWELL.endX - STAIRWELL.startX, STAIRWELL.landing) +
  2 * (STAIRWELL.startX - ROOMS.stairs.minX) +
  2 +
  (ROOMS.stairs.maxZ - ROOMS.stairs.minZ) / 2;

/** Metres to walk from one place to another. The bolted hatch doesn't count as a way. */
export function walkingDistance(a: Point3, b: Point3): number | null {
  const way = findWay(a, b, {
    shut: new Set(),
    roomOf: (room) => room,
    metres: (room, p, q) =>
      room === 'stairs' && Math.abs(p.y - q.y) > 3 ? STAIRS_ON_FOOT : straight(room, p, q),
    passable: (gap) => gap.id !== 'hatch',
  });
  return way && way.length;
}

export interface Reach {
  /** Full volume up to here (metres). */
  full: number;
  /** Silent from here on. */
  silent: number;
}

/** 1 close by, falling the way sound does in the open, and exactly 0 at the end of its reach. */
export function distanceGain(distance: number, { full, silent }: Reach): number {
  if (distance <= full) return 1;
  if (distance >= silent) return 0;
  const t = (distance - full) / (silent - full);
  return (full / distance) ** SOUND.falloff * (1 - t * t);
}

/** Air and clutter swallow the high end first: far sounds are duller. */
export function distanceCutoff(distance: number, { full, silent }: Reach): number {
  const t = Math.min(1, Math.max(0, (distance - full) / (silent - full)));
  return SOUND.cutoffNear * (SOUND.cutoffFar / SOUND.cutoffNear) ** Math.sqrt(t);
}

export interface Propagation {
  /** Volume that arrives, 0…1. */
  gain: number;
  /** Low-pass frequency, Hz. */
  cutoff: number;
  /** Metres in a straight line. */
  distance: number;
  /** Nothing but air on the straight line. */
  clear: boolean;
  /** 1: from a floor above, -1: from a floor below, 0: from this one. */
  above: number;
}

/** Whether the floor under `source` is above or below the one under `ear`: -1…1. */
export function floorsAbove(source: Point3, ear: Point3): number {
  const { same, apart } = SOUND.floors;
  // Lowered a little: a machine under the ceiling is not on the floor above.
  const under = (p: Point3) => floorHeight(p.x, p.z, p.y - 0.5);
  const up = under(source) - under(ear);
  const beyond = (Math.abs(up) - same) / (apart - same);
  return Math.sign(up) * Math.min(1, Math.max(0, beyond));
}

/**
 * What arrives at `ear` of a sound made at `source`: the straight line (through walls and
 * shut doors) and the way round through doorways, whichever is louder, blended so that
 * walking past a doorway never makes a jump.
 */
export function propagate(
  source: Point3,
  ear: Point3,
  shut: ShutOpenings,
  reach: Reach,
): Propagation {
  const distance = Math.hypot(source.x - ear.x, source.y - ear.y, source.z - ear.z);
  const above = floorsAbove(source, ear);
  const line = straightLine(source, ear, shut);
  const blocked = line.walls + line.doors;
  const through = {
    gain:
      distanceGain(distance, reach) * SOUND.wallGain ** line.walls * SOUND.doorGain ** line.doors,
    cutoff: Math.min(
      distanceCutoff(distance, reach),
      line.walls ? SOUND.wallCutoff / line.walls : Infinity,
      line.doors ? SOUND.doorCutoff / line.doors : Infinity,
    ),
  };
  if (blocked === 0) return { ...through, distance, clear: true, above };
  const round = wayRound(source, ear, shut);
  if (!round) return { ...through, distance, clear: false, above };
  const around = {
    gain: distanceGain(round.length, reach) * SOUND.cornerGain * SOUND.doorGain ** round.doors,
    cutoff: Math.min(
      distanceCutoff(round.length, reach) * SOUND.cornerCutoffFactor,
      round.doors ? SOUND.doorCutoff / round.doors : Infinity,
    ),
  };
  const total = through.gain + around.gain;
  if (total <= 0) return { gain: 0, cutoff: through.cutoff, distance, clear: false, above };
  const w = around.gain / total;
  return {
    gain: Math.max(through.gain, around.gain),
    cutoff: through.cutoff ** (1 - w) * around.cutoff ** w,
    distance,
    clear: false,
    above,
  };
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

export const REVERBS = ['hall', 'room', 'tight', 'flooded'] as const;
export type ReverbKind = (typeof REVERBS)[number];

const volumeOf = (r: (typeof ROOMS)[RoomId]) =>
  (r.maxX - r.minX) * (r.maxZ - r.minZ) * (r.ceiling - r.floor);

/** How the room around the listener rings. */
export function reverbAt(ear: Point3, waterY: number): ReverbKind {
  const id = roomAt(ear, 0.3);
  if (!id) return 'tight';
  const r = ROOMS[id];
  // Rooms below the hall floor fill up. The top of the ramp and of the shaft stay dry.
  if (waterY > r.floor + SOUND.floodedDepth && floorHeight(ear.x, ear.z, ear.y) < 0) {
    return 'flooded';
  }
  const space = ROOM_IDS.filter((other) => spaceOf(other) === spaceOf(id));
  const volume = space.reduce((sum, other) => sum + volumeOf(ROOMS[other]), 0);
  return volume > SOUND.hallVolume ? 'hall' : volume > SOUND.roomVolume ? 'room' : 'tight';
}

/** Doors by opening, for callers that need the object behind an opening. */
export const OPENING_DOORS = { ...DOORS, exit: EXIT_DOOR };

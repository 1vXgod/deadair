/**
 * How sound travels through the facility. Pure geometry on the shared layout, so the client
 * can place every sound with it and the server can decide who (or what) hears a noise.
 */
import { SOUND } from './balance.js';
import {
  DOORS,
  EXIT_DOOR,
  OPENINGS,
  ROOM_IDS,
  ROOMS,
  roomAt,
  type OpeningId,
  type Point3,
  type RoomId,
} from './layout.js';
import type { GameView } from './state.js';

/** Which openings are shut right now. */
export type ShutOpenings = ReadonlySet<OpeningId>;

export function shutOpenings(view: Pick<GameView, 'doors' | 'exit'>): Set<OpeningId> {
  const shut = new Set<OpeningId>();
  for (const id of ['generator', 'control', 'pump'] as const) {
    if (view.doors[id] !== 'open') shut.add(id);
  }
  if (view.exit !== 'open') shut.add('exit');
  return shut;
}

interface Gap {
  id: OpeningId;
  axis: 'x' | 'z';
  /** Position of the wall along `axis`. */
  plane: number;
  /** Middle of the opening along the wall. */
  at: number;
  width: number;
  rooms: readonly [RoomId, RoomId];
}

const GAPS: Gap[] = (Object.keys(OPENINGS) as OpeningId[]).map((id) => {
  const o = OPENINGS[id];
  return {
    id,
    axis: o.axis,
    plane: o.axis === 'x' ? o.x : o.z,
    at: o.axis === 'x' ? o.z : o.x,
    width: o.width,
    rooms: o.rooms,
  };
});

/** Every wall once: rooms that touch share the plane between them. */
const WALLS = ROOM_IDS.flatMap((id) => {
  const r = ROOMS[id];
  return [
    { axis: 'x' as const, plane: r.minX, from: r.minZ, to: r.maxZ },
    { axis: 'x' as const, plane: r.maxX, from: r.minZ, to: r.maxZ },
    { axis: 'z' as const, plane: r.minZ, from: r.minX, to: r.maxX },
    { axis: 'z' as const, plane: r.maxZ, from: r.minX, to: r.maxX },
  ];
});

type Flat = Pick<Point3, 'x' | 'z'>;

/** What the straight line between two points passes through. */
export function straightLine(
  a: Flat,
  b: Flat,
  shut: ShutOpenings,
): { walls: number; doors: number } {
  const walls = new Set<string>();
  const doors = new Set<OpeningId>();
  for (const wall of WALLS) {
    const [a0, b0, a1, b1] = wall.axis === 'x' ? [a.x, b.x, a.z, b.z] : [a.z, b.z, a.x, b.x];
    if (a0 < wall.plane === b0 < wall.plane) continue;
    const across = a1 + ((b1 - a1) * (wall.plane - a0)) / (b0 - a0);
    if (across < wall.from || across > wall.to) continue;
    const gap = GAPS.find(
      (g) =>
        g.axis === wall.axis &&
        Math.abs(g.plane - wall.plane) < 0.01 &&
        Math.abs(across - g.at) <= g.width / 2,
    );
    if (!gap) walls.add(`${wall.axis}${wall.plane}`);
    else if (shut.has(gap.id)) doors.add(gap.id);
  }
  return { walls: walls.size, doors: doors.size };
}

/** The easiest way round through doorways: its length and the shut doors on it. */
export function wayRound(
  a: Point3,
  b: Point3,
  shut: ShutOpenings,
): { length: number; doors: number } | null {
  const from = roomAt(a.x, a.z, 0.3);
  const to = roomAt(b.x, b.z, 0.3);
  if (!from || !to) return null;
  const direct = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  if (from === to) return { length: direct, doors: 0 };

  interface Node {
    x: number;
    z: number;
    room: RoomId;
    length: number;
    doors: number;
    cost: number;
  }
  const best = new Map<string, number>();
  const queue: Node[] = [{ x: a.x, z: a.z, room: from, length: 0, doors: 0, cost: 0 }];
  let result: { length: number; doors: number; cost: number } | null = null;
  while (queue.length > 0) {
    queue.sort((m, n) => m.cost - n.cost);
    const node = queue.shift()!;
    if (result && node.cost >= result.cost) break;
    if (node.room === to) {
      const last = Math.hypot(node.x - b.x, node.z - b.z);
      const cost = node.cost + last;
      if (!result || cost < result.cost) {
        result = { length: node.length + last, doors: node.doors, cost };
      }
      continue;
    }
    for (const gap of GAPS) {
      if (!gap.rooms.includes(node.room)) continue;
      const next = gap.rooms[0] === node.room ? gap.rooms[1] : gap.rooms[0];
      const x = gap.axis === 'x' ? gap.plane : gap.at;
      const z = gap.axis === 'x' ? gap.at : gap.plane;
      const step = Math.hypot(node.x - x, node.z - z);
      const closed = shut.has(gap.id) ? 1 : 0;
      const cost = node.cost + step + closed * SOUND.doorDetourMetres;
      const key = `${gap.id}>${next}`;
      if (cost >= (best.get(key) ?? Infinity)) continue;
      best.set(key, cost);
      queue.push({
        x,
        z,
        room: next,
        length: node.length + step,
        doors: node.doors + closed,
        cost,
      });
    }
  }
  return result && { length: Math.max(direct, result.length), doors: result.doors };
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
  if (blocked === 0) return { ...through, distance, clear: true };
  const round = wayRound(source, ear, shut);
  if (!round) return { ...through, distance, clear: false };
  const around = {
    gain: distanceGain(round.length, reach) * SOUND.cornerGain * SOUND.doorGain ** round.doors,
    cutoff: Math.min(
      distanceCutoff(round.length, reach) * SOUND.cornerCutoffFactor,
      round.doors ? SOUND.doorCutoff / round.doors : Infinity,
    ),
  };
  const total = through.gain + around.gain;
  if (total <= 0) return { gain: 0, cutoff: through.cutoff, distance, clear: false };
  const w = around.gain / total;
  return {
    gain: Math.max(through.gain, around.gain),
    cutoff: through.cutoff ** (1 - w) * around.cutoff ** w,
    distance,
    clear: false,
  };
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

export const REVERBS = ['hall', 'room', 'tight', 'flooded'] as const;
export type ReverbKind = (typeof REVERBS)[number];

/** How the room around the listener rings. */
export function reverbAt(ear: Point3, waterY: number): ReverbKind {
  const id = roomAt(ear.x, ear.z, 0.3);
  if (!id) return 'tight';
  const r = ROOMS[id];
  if (waterY > r.floor + SOUND.floodedDepth && r.floor < 0) return 'flooded';
  const volume = (r.maxX - r.minX) * (r.maxZ - r.minZ) * (r.ceiling - r.floor);
  return volume > SOUND.hallVolume ? 'hall' : volume > SOUND.roomVolume ? 'room' : 'tight';
}

/** Doors by opening, for callers that need the object behind an opening. */
export const OPENING_DOORS = { ...DOORS, exit: EXIT_DOOR };

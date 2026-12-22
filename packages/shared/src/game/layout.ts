/**
 * SECTOR B, as data. The client builds its geometry and colliders from this file and
 * the server uses it to decide where players can be, what they can reach and who has
 * made it out, so both sides always agree on the building.
 *
 * Metres. +X is east, +Z is south, Y is up; the hall floor is y = 0.
 *
 *                      [ exit bay ]
 *   [ control ]--west--[   hall   ]--east--[ generator ]
 *                      [  south   ]  (ramp down)
 *                      [   pump   ]  (lower level: this is what floods)
 */
import { PLAYER_CENTER_Y } from '../world.js';

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

export const ROOM_IDS = [
  'hall',
  'east',
  'generator',
  'west',
  'control',
  'south',
  'pump',
  'exit',
] as const;
export type RoomId = (typeof ROOM_IDS)[number];

export interface RoomVolume {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floor: number;
  ceiling: number;
}

/** Floor height of the lower level. */
export const LOWER_FLOOR = -1.8;

export const ROOMS: Record<RoomId, RoomVolume> = {
  hall: { minX: -11, maxX: 11, minZ: -10, maxZ: 10, floor: 0, ceiling: 7 },
  east: { minX: 11, maxX: 19, minZ: -2.2, maxZ: 2.2, floor: 0, ceiling: 3.4 },
  generator: { minX: 19, maxX: 35, minZ: -8, maxZ: 8, floor: 0, ceiling: 5.6 },
  west: { minX: -19, maxX: -11, minZ: -2.2, maxZ: 2.2, floor: 0, ceiling: 3.4 },
  control: { minX: -31, maxX: -19, minZ: -7, maxZ: 5, floor: 0, ceiling: 3.8 },
  south: { minX: -2.4, maxX: 2.4, minZ: 10, maxZ: 22, floor: LOWER_FLOOR, ceiling: 3.2 },
  pump: { minX: -9, maxX: 9, minZ: 22, maxZ: 38, floor: LOWER_FLOOR, ceiling: 3.8 },
  exit: { minX: -3, maxX: 3, minZ: -16, maxZ: -10, floor: 0, ceiling: 4.2 },
};

/** The south corridor ramps from the hall floor down to the lower level. */
export const RAMP = { startZ: 12, endZ: 18 } as const;

/** Height of the floor under a point. */
export function floorHeight(x: number, z: number): number {
  if (z >= ROOMS.pump.minZ) return LOWER_FLOOR;
  if (z > ROOMS.hall.maxZ && Math.abs(x) <= ROOMS.south.maxX + 0.5) {
    const t = Math.min(1, Math.max(0, (z - RAMP.startZ) / (RAMP.endZ - RAMP.startZ)));
    return LOWER_FLOOR * t;
  }
  return 0;
}

export function roomAt(x: number, z: number, margin = 0): RoomId | null {
  for (const id of ROOM_IDS) {
    const r = ROOMS[id];
    if (
      x >= r.minX - margin &&
      x <= r.maxX + margin &&
      z >= r.minZ - margin &&
      z <= r.maxZ + margin
    ) {
      return id;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Doors
// ---------------------------------------------------------------------------

export const DOOR_IDS = ['generator', 'control', 'pump'] as const;
export type DoorId = (typeof DOOR_IDS)[number];

export interface DoorSpec {
  /** Centre of the opening, on the floor. */
  x: number;
  y: number;
  z: number;
  /** Axis the doorway is crossed along. */
  axis: 'x' | 'z';
  width: number;
  height: number;
}

export const DOORS: Record<DoorId, DoorSpec> = {
  generator: { x: 19, y: 0, z: 0, axis: 'x', width: 2.6, height: 2.7 },
  control: { x: -19, y: 0, z: 0, axis: 'x', width: 2.6, height: 2.7 },
  pump: { x: 0, y: LOWER_FLOOR, z: 22, axis: 'z', width: 2.6, height: 2.7 },
};

/** The blast door in front of the evacuation lift. Opened by the override, never by hand. */
export const EXIT_DOOR: DoorSpec = { x: 0, y: 0, z: -10, axis: 'z', width: 4.4, height: 3.5 };

export type OpeningId = 'east' | 'west' | 'south' | DoorId | 'exit';

/** Every way from one room to the next, with or without a door. */
export const OPENINGS: Record<OpeningId, DoorSpec & { rooms: readonly [RoomId, RoomId] }> = {
  east: { x: 11, y: 0, z: 0, axis: 'x', width: 4, height: 3.4, rooms: ['hall', 'east'] },
  west: { x: -11, y: 0, z: 0, axis: 'x', width: 4, height: 3.4, rooms: ['hall', 'west'] },
  south: { x: 0, y: 0, z: 10, axis: 'z', width: 4.4, height: 3.2, rooms: ['hall', 'south'] },
  generator: { ...DOORS.generator, rooms: ['east', 'generator'] },
  control: { ...DOORS.control, rooms: ['west', 'control'] },
  pump: { ...DOORS.pump, rooms: ['south', 'pump'] },
  exit: { ...EXIT_DOOR, rooms: ['hall', 'exit'] },
};

/** Standing inside this volume during the evacuation counts as escaped. */
export const EXIT_ZONE = { minX: -3, maxX: 3, minZ: -16, maxZ: -11 } as const;

export function inExitZone(p: { x: number; z: number }): boolean {
  return (
    p.x >= EXIT_ZONE.minX && p.x <= EXIT_ZONE.maxX && p.z >= EXIT_ZONE.minZ && p.z <= EXIT_ZONE.maxZ
  );
}

/** True when the segment a→b passes through the plane of `door` (inside its opening). */
export function crossesDoor(
  a: { x: number; z: number },
  b: { x: number; z: number },
  door: DoorSpec,
): boolean {
  const [a0, b0, plane] = door.axis === 'x' ? [a.x, b.x, door.x] : [a.z, b.z, door.z];
  if (a0 < plane === b0 < plane) return false;
  const t = (plane - a0) / (b0 - a0);
  const cross = door.axis === 'x' ? a.z + (b.z - a.z) * t - door.z : a.x + (b.x - a.x) * t - door.x;
  return Math.abs(cross) <= door.width / 2 + 0.6;
}

/** The doors between two points (nothing can be used through a shut one). */
export function doorsBetween(a: { x: number; z: number }, b: { x: number; z: number }): DoorId[] {
  return DOOR_IDS.filter((id) => {
    const d = DOORS[id];
    const behind = (p: { x: number; z: number }) =>
      id === 'generator' ? p.x > d.x : id === 'control' ? p.x < d.x : p.z > d.z;
    return behind(a) !== behind(b);
  });
}

// ---------------------------------------------------------------------------
// Things players use
// ---------------------------------------------------------------------------

export const SWITCH_COLORS = ['red', 'yellow', 'blue'] as const;
export type SwitchColor = (typeof SWITCH_COLORS)[number];

export const INTERACTABLE_IDS = [
  'door.generator',
  'door.control',
  'door.pump',
  'fuse',
  'document',
  'generator.fuse',
  'generator.red',
  'generator.yellow',
  'generator.blue',
  'pump.valve',
  'pump.panel',
  'exit.override',
] as const;
export type InteractableId = (typeof INTERACTABLE_IDS)[number];

/** Things that lie somewhere else every round. */
export type LooseId = 'fuse' | 'document';

/** Where fixed interactables sit (what the player looks at). */
export const INTERACT_POINTS: Record<Exclude<InteractableId, LooseId>, Point3> = {
  'door.generator': { x: 19, y: 1.3, z: 0 },
  'door.control': { x: -19, y: 1.3, z: 0 },
  'door.pump': { x: 0, y: LOWER_FLOOR + 1.3, z: 22 },
  'generator.fuse': { x: 33.75, y: 1.45, z: -0.75 },
  'generator.red': { x: 33.75, y: 1.3, z: 0.65 },
  'generator.yellow': { x: 33.75, y: 1.3, z: 1.35 },
  'generator.blue': { x: 33.75, y: 1.3, z: 2.05 },
  'pump.valve': { x: -5.6, y: LOWER_FLOOR + 1.35, z: 33 },
  'pump.panel': { x: 6.4, y: LOWER_FLOOR + 1.4, z: 33 },
  'exit.override': { x: -29.3, y: 1.12, z: -1 },
};

/**
 * Where charging stations for the walkie-talkies may hang. Every round uses a few of them, each
 * in another room. `rotationY` turns the front (+z) into the room.
 */
export const STATION_SPOTS: readonly (Point3 & { room: RoomId; rotationY: number })[] = [
  { x: -19.32, y: 1.3, z: 3.2, room: 'control', rotationY: -Math.PI / 2 },
  { x: -22, y: 1.3, z: -6.68, room: 'control', rotationY: 0 },
  { x: -25.2, y: 1.3, z: 4.68, room: 'control', rotationY: Math.PI },
  { x: 19.32, y: 1.3, z: -4.6, room: 'generator', rotationY: Math.PI / 2 },
  { x: 29.7, y: 1.3, z: 7.68, room: 'generator', rotationY: Math.PI },
  { x: 29, y: 1.3, z: -7.68, room: 'generator', rotationY: 0 },
  { x: 8.68, y: LOWER_FLOOR + 1.5, z: 35.4, room: 'pump', rotationY: -Math.PI / 2 },
  { x: -8.68, y: LOWER_FLOOR + 1.5, z: 35.6, room: 'pump', rotationY: Math.PI / 2 },
  { x: 2.6, y: LOWER_FLOOR + 1.5, z: 37.68, room: 'pump', rotationY: Math.PI },
  { x: -10.68, y: 1.3, z: -5.8, room: 'hall', rotationY: Math.PI / 2 },
  { x: 4.6, y: 1.3, z: -9.68, room: 'hall', rotationY: 0 },
];

/** Where the fuse may be hidden at the start of a round. */
export const FUSE_SPOTS: readonly (Point3 & { room: RoomId })[] = [
  { x: 8.9, y: 1.02, z: 7.6, room: 'hall' },
  { x: -13.4, y: 0.98, z: 1.75, room: 'west' },
  { x: -29.9, y: 0.98, z: 3.7, room: 'control' },
  { x: -7.7, y: LOWER_FLOOR + 1.02, z: 25, room: 'pump' },
];

/** Where the switch-sequence document may be pinned or left. Never the generator room. */
export const DOCUMENT_SPOTS: readonly (Point3 & { room: RoomId; rotationY: number })[] = [
  { x: -24.5, y: 1.55, z: -6.72, room: 'control', rotationY: 0 },
  { x: 5.2, y: LOWER_FLOOR + 1.6, z: 22.28, room: 'pump', rotationY: 0 },
  { x: -15.2, y: 1.6, z: -1.92, room: 'west', rotationY: 0 },
];

/** Feet positions at the start of a round, one per player (up to the room maximum). */
export const SPAWN_POINTS: readonly Point3[] = Array.from({ length: 20 }, (_, i) => ({
  x: -8 + (i % 5) * 1.5,
  y: 0,
  z: 8.6 - Math.floor(i / 5) * 1.3,
}));

/** Where the crew waits between rounds: rings around the hall reactor (feet positions). */
export const LOBBY_POINTS: readonly Point3[] = Array.from({ length: 21 }, (_, i) => {
  const angle = ([12, -8, 32, 52, -28, 72, -48][i % 7]! * Math.PI) / 180;
  const radius = 4.8 + Math.floor(i / 7) * 1.3;
  return { x: Math.sin(angle) * radius, y: 0, z: Math.cos(angle) * radius };
});

export function spawnCenter(index: number, points = SPAWN_POINTS): Point3 {
  const p = points[index % points.length]!;
  return { x: p.x, y: p.y + PLAYER_CENTER_Y + 0.05, z: p.z };
}

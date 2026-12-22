/**
 * The building, as data. The client builds its geometry and colliders from this file and
 * the server uses it to decide where players can be, what they can reach and who has
 * made it out, so both sides always agree on the building.
 *
 * Metres. +X is east, +Z is south, Y is up; the hall floor is y = 0.
 *
 * Upper floor (y = 5):
 *                                          [ gallery ]--[ stairs ]
 *                                          [ round a ]--[ switch room ]
 *                                          [  well   ]        |
 *                                          [ shift office ]---+
 *                                             |
 *                                          [ shaft ]  (down to the pump office)
 * Lower floor (y = 0, the south side at y = -1.8):
 *                      [ exit bay ]
 *   [ control ]--west--[   hall   ]--east--[ generator ]--[ stairs ]
 *                      [  south   ]  (ramp down)
 *                      [   pump   ]--[ pump office ]--[ shaft ]
 *                      (the pump side is what floods)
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
  'stairs',
  'gallery',
  'switchroom',
  'office',
  'pumpoffice',
  'shaft',
] as const;
export type RoomId = (typeof ROOM_IDS)[number];

export interface RoomVolume {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Its lowest floor. */
  floor: number;
  ceiling: number;
}

/** Floor height of the south side. */
export const LOWER_FLOOR = -1.8;
/** Floor height upstairs. */
export const UPPER_FLOOR = 5;

export const ROOMS: Record<RoomId, RoomVolume> = {
  hall: { minX: -11, maxX: 11, minZ: -10, maxZ: 10, floor: 0, ceiling: 7 },
  east: { minX: 11, maxX: 19, minZ: -2.2, maxZ: 2.2, floor: 0, ceiling: 3.4 },
  /** Its ceiling is the grate of the gallery, with a wide opening in the middle. */
  generator: { minX: 19, maxX: 35, minZ: -8, maxZ: 8, floor: 0, ceiling: UPPER_FLOOR },
  west: { minX: -19, maxX: -11, minZ: -2.2, maxZ: 2.2, floor: 0, ceiling: 3.4 },
  control: { minX: -31, maxX: -19, minZ: -7, maxZ: 5, floor: 0, ceiling: 3.8 },
  south: { minX: -2.4, maxX: 2.4, minZ: 10, maxZ: 22, floor: LOWER_FLOOR, ceiling: 3.2 },
  pump: { minX: -9, maxX: 9, minZ: 22, maxZ: 38, floor: LOWER_FLOOR, ceiling: 3.8 },
  exit: { minX: -3, maxX: 3, minZ: -16, maxZ: -10, floor: 0, ceiling: 4.2 },
  stairs: { minX: 35, maxX: 45, minZ: -8, maxZ: -2, floor: 0, ceiling: 8.6 },
  gallery: { minX: 19, maxX: 35, minZ: -8, maxZ: 8, floor: UPPER_FLOOR, ceiling: 9.4 },
  switchroom: { minX: 35, maxX: 47, minZ: -2, maxZ: 14, floor: UPPER_FLOOR, ceiling: 8.4 },
  office: { minX: 19, maxX: 35, minZ: 8, maxZ: 20, floor: UPPER_FLOOR, ceiling: 8.2 },
  pumpoffice: { minX: 9, maxX: 23, minZ: 26, maxZ: 37, floor: LOWER_FLOOR, ceiling: 1.6 },
  shaft: { minX: 20, maxX: 22, minZ: 20, maxZ: 26, floor: LOWER_FLOOR, ceiling: 7.4 },
};

/** The room around a point, or the nearest one at most `margin` away. */
export function roomAt(p: Point3, margin = 0): RoomId | null {
  let nearest: RoomId | null = null;
  let distance = margin;
  for (const id of ROOM_IDS) {
    const r = ROOMS[id];
    const outside = Math.max(
      r.minX - p.x,
      p.x - r.maxX,
      r.minZ - p.z,
      p.z - r.maxZ,
      r.floor - p.y,
      p.y - r.ceiling,
    );
    // On the floor of the room above is not under the ceiling of the room below.
    if (outside <= 0 && p.y < r.ceiling) return id;
    if (outside <= distance) {
      nearest = id;
      distance = outside;
    }
  }
  return nearest;
}

// ---------------------------------------------------------------------------
// Sectors
// ---------------------------------------------------------------------------

export const SECTOR_IDS = ['control', 'power', 'water', 'medical', 'storage', 'labs'] as const;
export type SectorId = (typeof SECTOR_IDS)[number];

/**
 * The letter and the colour of each sector on every sign. The colours were picked to look
 * different from each other for colour-blind people too.
 */
export const SECTORS: Record<SectorId, { letter: string; color: string }> = {
  control: { letter: 'A', color: '#5087ff' },
  power: { letter: 'B', color: '#ffc64f' },
  water: { letter: 'C', color: '#3bdcff' },
  medical: { letter: 'D', color: '#52b87a' },
  storage: { letter: 'E', color: '#f06430' },
  labs: { letter: 'F', color: '#e58abe' },
};

/** 0 is the basement, 1 the lower floor, 2 the upper floor: "B2" is Power, upper floor. */
export type FloorNumber = 0 | 1 | 2;

/** The lift hall and the lift belong to no sector. */
export const ROOM_PLACES: Record<RoomId, { sector: SectorId | null; floor: FloorNumber }> = {
  hall: { sector: null, floor: 1 },
  exit: { sector: null, floor: 1 },
  east: { sector: 'power', floor: 1 },
  generator: { sector: 'power', floor: 1 },
  stairs: { sector: 'power', floor: 1 },
  gallery: { sector: 'power', floor: 2 },
  switchroom: { sector: 'power', floor: 2 },
  office: { sector: 'power', floor: 2 },
  west: { sector: 'control', floor: 1 },
  control: { sector: 'control', floor: 1 },
  south: { sector: 'water', floor: 1 },
  pump: { sector: 'water', floor: 1 },
  pumpoffice: { sector: 'water', floor: 1 },
  shaft: { sector: 'water', floor: 1 },
};

// ---------------------------------------------------------------------------
// Floors, the ramp and the stairs
// ---------------------------------------------------------------------------

/** A piece of floor, flat or rising evenly along one axis. */
export interface Ground {
  room: RoomId;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height at the low and at the high end of `axis`. */
  heights: readonly [number, number];
  axis: 'x' | 'z';
  /** Stairs with this many risers. Feet and colliders follow the slope through their middle. */
  risers?: number;
  /** Bare metal: every step rings. */
  metal?: boolean;
}

/** The south corridor ramps from the hall floor down to the pumps. */
export const RAMP = { startZ: 12, endZ: 18 } as const;

/** The open middle of the generator hall, seen from the gallery round it. */
export const WELL = { minX: 21.6, maxX: 32.4, minZ: -5.4, maxZ: 5.4 } as const;

/** The Power stairs: up along the north side, round on the landing, back along the south side. */
export const STAIRWELL = {
  /** The flights begin and end here... */
  startX: 37.2,
  /** ...and here, at the landing between them. */
  endX: 41.2,
  /** Between the two flights. */
  middleZ: -5,
  landing: UPPER_FLOOR / 2,
  /** Per flight: steps of 18 by 29 centimetres. */
  risers: 14,
} as const;

/** The ladder in the service shaft hangs on the north side of its deep end. */
export const LADDER_WELL = { minX: 20, maxX: 22, minZ: 24.6, maxZ: 26 } as const;

const flat = (
  room: RoomId,
  [minX, maxX, minZ, maxZ]: readonly [number, number, number, number],
  height: number,
  metal = false,
): Ground => ({ room, minX, maxX, minZ, maxZ, heights: [height, height], axis: 'x', metal });
const whole = (room: RoomId): Ground => {
  const r = ROOMS[room];
  return flat(room, [r.minX, r.maxX, r.minZ, r.maxZ], r.floor);
};

/** Everything people walk on. */
export const GROUND: readonly Ground[] = [
  ...(['hall', 'east', 'generator', 'west', 'control', 'exit', 'pump'] as const).map(whole),
  ...(['switchroom', 'office', 'pumpoffice'] as const).map(whole),
  flat('south', [-2.4, 2.4, 10, RAMP.startZ], 0),
  {
    ...flat('south', [-2.4, 2.4, RAMP.startZ, RAMP.endZ], 0),
    heights: [0, LOWER_FLOOR],
    axis: 'z',
  },
  flat('south', [-2.4, 2.4, RAMP.endZ, 22], LOWER_FLOOR),
  flat('gallery', [19, 35, -8, WELL.minZ], UPPER_FLOOR, true),
  flat('gallery', [19, 35, WELL.maxZ, 8], UPPER_FLOOR, true),
  flat('gallery', [19, WELL.minX, WELL.minZ, WELL.maxZ], UPPER_FLOOR, true),
  flat('gallery', [WELL.maxX, 35, WELL.minZ, WELL.maxZ], UPPER_FLOOR, true),
  flat('stairs', [35, STAIRWELL.startX, -8, STAIRWELL.middleZ], 0),
  {
    ...flat('stairs', [STAIRWELL.startX, STAIRWELL.endX, -8, STAIRWELL.middleZ], 0, true),
    heights: [0, STAIRWELL.landing],
    risers: STAIRWELL.risers,
  },
  flat('stairs', [STAIRWELL.endX, 45, -8, -2], STAIRWELL.landing, true),
  {
    ...flat('stairs', [STAIRWELL.startX, STAIRWELL.endX, STAIRWELL.middleZ, -2], 0, true),
    heights: [UPPER_FLOOR, STAIRWELL.landing],
    risers: STAIRWELL.risers,
  },
  flat('stairs', [35, STAIRWELL.startX, STAIRWELL.middleZ, -2], UPPER_FLOOR, true),
  flat('shaft', [20, 22, 20, LADDER_WELL.minZ], UPPER_FLOOR, true),
  flat('shaft', [20, 22, LADDER_WELL.minZ, 26], LOWER_FLOOR),
];

/** How far above the feet a floor may be and still be the one they stand on (a step, a slope). */
const STEP_UP = 0.6;

export function groundHeight(g: Ground, x: number, z: number): number {
  const [from, to] = g.heights;
  if (from === to) return from;
  const t = g.axis === 'x' ? (x - g.minX) / (g.maxX - g.minX) : (z - g.minZ) / (g.maxZ - g.minZ);
  return from + (to - from) * Math.min(1, Math.max(0, t));
}

/** How the floor rises towards +x and +z, in metres per metre. */
export function groundSlope(g: Ground): { x: number; z: number } {
  const rise = g.heights[1] - g.heights[0];
  return g.axis === 'x'
    ? { x: rise / (g.maxX - g.minX), z: 0 }
    : { x: 0, z: rise / (g.maxZ - g.minZ) };
}

/**
 * The floor under someone whose feet are at height `feet`: the highest one that isn't above them.
 * `margin` also finds a floor whose edge is that close.
 */
export function groundAt(x: number, z: number, feet: number, margin = 0): Ground | null {
  let found: Ground | null = null;
  let height = -Infinity;
  for (const g of GROUND) {
    if (x < g.minX - margin || x > g.maxX + margin) continue;
    if (z < g.minZ - margin || z > g.maxZ + margin) continue;
    const y = groundHeight(g, x, z);
    if (y > feet + STEP_UP || y <= height) continue;
    found = g;
    height = y;
  }
  return found;
}

/** Height of the floor under someone whose feet are at height `feet`. */
export function floorHeight(x: number, z: number, feet: number): number {
  const ground = groundAt(x, z, feet) ?? groundAt(x, z, feet, 0.5);
  return ground ? groundHeight(ground, x, z) : 0;
}

/** The lowest floor at a place: nobody can be further down than this. Null between the floors. */
export function lowestFloor(x: number, z: number, margin = 0): number | null {
  let lowest: number | null = null;
  for (const g of GROUND) {
    if (x < g.minX - margin || x > g.maxX + margin) continue;
    if (z < g.minZ - margin || z > g.maxZ + margin) continue;
    const y = groundHeight(g, x, z);
    if (lowest === null || y < lowest) lowest = y;
  }
  return lowest;
}

/** Whether someone (the middle of the body) can hold on to the ladder. */
export function atLadder(p: Point3, margin = 0): boolean {
  const feet = p.y - PLAYER_CENTER_Y;
  return (
    p.x >= LADDER_WELL.minX - margin &&
    p.x <= LADDER_WELL.maxX + margin &&
    p.z >= LADDER_WELL.minZ - margin &&
    p.z <= LADDER_WELL.maxZ + margin &&
    feet <= UPPER_FLOOR + 0.1 + margin
  );
}

// ---------------------------------------------------------------------------
// Doors
// ---------------------------------------------------------------------------

export const DOOR_IDS = [
  'generator',
  'control',
  'pump',
  'switchroom',
  'office',
  'pumpoffice',
  'hatch',
] as const;
export type DoorId = (typeof DOOR_IDS)[number];

/**
 * The hatch at the bottom of the service shaft is bolted on the inside. Whoever comes down the
 * ladder can open it, and then it stays open. No lockdown touches it.
 */
export const SLIDING_DOORS = DOOR_IDS.filter((id) => id !== 'hatch');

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

const sliding = (x: number, y: number, z: number, axis: 'x' | 'z'): DoorSpec => ({
  x,
  y,
  z,
  axis,
  width: 2.6,
  height: 2.7,
});

export const DOORS: Record<DoorId, DoorSpec> = {
  generator: sliding(19, 0, 0, 'x'),
  control: sliding(-19, 0, 0, 'x'),
  pump: sliding(0, LOWER_FLOOR, 22, 'z'),
  switchroom: sliding(35, UPPER_FLOOR, 3, 'x'),
  office: sliding(27, UPPER_FLOOR, 8, 'z'),
  pumpoffice: sliding(9, LOWER_FLOOR, 31, 'x'),
  hatch: { x: 21, y: LOWER_FLOOR, z: 26, axis: 'z', width: 1.1, height: 2.05 },
};

/** The blast door in front of the evacuation lift. Opened by the override, never by hand. */
export const EXIT_DOOR: DoorSpec = { x: 0, y: 0, z: -10, axis: 'z', width: 4.4, height: 3.5 };

export type OpeningId =
  'east' | 'west' | 'south' | 'stairsLow' | 'stairsHigh' | 'archway' | 'passage' | DoorId | 'exit';

/** Every way from one room to the next, with or without a door. */
export const OPENINGS: Record<OpeningId, DoorSpec & { rooms: readonly [RoomId, RoomId] }> = {
  east: { x: 11, y: 0, z: 0, axis: 'x', width: 4, height: 3.4, rooms: ['hall', 'east'] },
  west: { x: -11, y: 0, z: 0, axis: 'x', width: 4, height: 3.4, rooms: ['hall', 'west'] },
  south: { x: 0, y: 0, z: 10, axis: 'z', width: 4.4, height: 3.2, rooms: ['hall', 'south'] },
  stairsLow: {
    ...{ x: 35, y: 0, z: -6.5, axis: 'x', width: 2.3, height: 2.7 },
    rooms: ['generator', 'stairs'],
  },
  stairsHigh: {
    ...{ x: 35, y: UPPER_FLOOR, z: -3.5, axis: 'x', width: 2.3, height: 2.7 },
    rooms: ['stairs', 'gallery'],
  },
  archway: {
    ...{ x: 35, y: UPPER_FLOOR, z: 11, axis: 'x', width: 2.4, height: 2.7 },
    rooms: ['office', 'switchroom'],
  },
  passage: {
    ...{ x: 21, y: UPPER_FLOOR, z: 20, axis: 'z', width: 1.3, height: 2.2 },
    rooms: ['office', 'shaft'],
  },
  generator: { ...DOORS.generator, rooms: ['east', 'generator'] },
  control: { ...DOORS.control, rooms: ['west', 'control'] },
  pump: { ...DOORS.pump, rooms: ['south', 'pump'] },
  switchroom: { ...DOORS.switchroom, rooms: ['gallery', 'switchroom'] },
  office: { ...DOORS.office, rooms: ['gallery', 'office'] },
  pumpoffice: { ...DOORS.pumpoffice, rooms: ['pump', 'pumpoffice'] },
  hatch: { ...DOORS.hatch, rooms: ['shaft', 'pumpoffice'] },
  exit: { ...EXIT_DOOR, rooms: ['hall', 'exit'] },
};
const OPENING_LIST = (Object.keys(OPENINGS) as OpeningId[]).map((id) => ({ id, ...OPENINGS[id] }));

/** Standing inside this volume during the evacuation counts as escaped. */
export const EXIT_ZONE = { minX: -3, maxX: 3, minZ: -16, maxZ: -11 } as const;

export function inExitZone(p: { x: number; z: number }): boolean {
  return (
    p.x >= EXIT_ZONE.minX && p.x <= EXIT_ZONE.maxX && p.z >= EXIT_ZONE.minZ && p.z <= EXIT_ZONE.maxZ
  );
}

/** Between two updates people cut corners; this much of a detour (metres) is still the same way. */
const CORNER = 0.8;

/**
 * How someone got from `from` to `to` (the middle of the body): inside one room, through one of
 * the openings, or over the railing of the gallery ('well'). Null when there is a wall or a floor
 * between them.
 */
export function wayThrough(from: Point3, to: Point3): OpeningId | 'well' | 'room' | null {
  const a = roomAt(from, 0.3);
  const b = roomAt(to, 0.3);
  if (!a || !b) return null;
  if (a === b) return 'room';
  if ((a === 'gallery' && b === 'generator') || (a === 'generator' && b === 'gallery')) {
    const t = (UPPER_FLOOR - from.y) / (to.y - from.y);
    const x = from.x + (to.x - from.x) * t;
    const z = from.z + (to.z - from.z) * t;
    const inside =
      x > WELL.minX - 0.5 && x < WELL.maxX + 0.5 && z > WELL.minZ - 0.5 && z < WELL.maxZ + 0.5;
    return inside ? 'well' : null;
  }
  for (const o of OPENING_LIST) {
    if (!o.rooms.includes(a) || !o.rooms.includes(b)) continue;
    const [from0, from1] = o.axis === 'x' ? [from.x, from.z] : [from.z, from.x];
    const [to0, to1] = o.axis === 'x' ? [to.x, to.z] : [to.z, to.x];
    const [plane, middle] = o.axis === 'x' ? [o.x, o.z] : [o.z, o.x];
    const t = from0 === to0 ? 0 : Math.min(1, Math.max(0, (plane - from0) / (to0 - from0)));
    const height = from.y + (to.y - from.y) * t;
    if (height < o.y - 0.3 || height > o.y + o.height + 0.3) continue;
    const half = o.width / 2 - 0.3;
    const cross = Math.min(middle + half, Math.max(middle - half, from1 + (to1 - from1) * t));
    const way = Math.hypot(plane - from0, cross - from1) + Math.hypot(plane - to0, cross - to1);
    if (way - Math.hypot(to0 - from0, to1 - from1) <= CORNER) return o.id;
  }
  return null;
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
  'door.switchroom',
  'door.office',
  'door.pumpoffice',
  'door.hatch',
  'fuse',
  'document',
  'generator.fuse',
  'generator.red',
  'generator.yellow',
  'generator.blue',
  'generator.fuel',
  'generator.cooling',
  'start.green',
  'start.white',
  'start.red',
  'pump.valve',
  'pump.left',
  'pump.right',
  'pump.lever',
  'pump.panel',
  'relays',
  'computer',
  'keypad',
  'worker',
  'medkit',
  'exit.override',
] as const;
export type InteractableId = (typeof INTERACTABLE_IDS)[number];

/** Things that lie somewhere else every round. */
export type LooseId = 'fuse' | 'document' | 'worker' | 'medkit';

/** Used for as long as E is held down. */
export const HOLD_IDS = ['pump.valve', 'pump.left', 'pump.right', 'pump.panel'] as const;
export type HoldId = (typeof HOLD_IDS)[number];

const handle = (id: DoorId, height = 1.3): Point3 => ({
  x: DOORS[id].x,
  y: DOORS[id].y + height,
  z: DOORS[id].z,
});

/** Where fixed interactables sit (what the player looks at). */
export const INTERACT_POINTS: Record<Exclude<InteractableId, LooseId>, Point3> = {
  'door.generator': handle('generator'),
  'door.control': handle('control'),
  'door.pump': handle('pump'),
  'door.switchroom': handle('switchroom'),
  'door.office': handle('office'),
  'door.pumpoffice': handle('pumpoffice'),
  'door.hatch': handle('hatch', 1.1),
  'generator.fuse': { x: 33.75, y: 1.45, z: -0.75 },
  'generator.red': { x: 33.75, y: 1.3, z: 0.65 },
  'generator.yellow': { x: 33.75, y: 1.3, z: 1.35 },
  'generator.blue': { x: 33.75, y: 1.3, z: 2.05 },
  // The same panel with the controls of the manual.
  'generator.fuel': { x: 33.8, y: 1.18, z: 0.62 },
  'generator.cooling': { x: 33.8, y: 1.18, z: 1.16 },
  'start.green': { x: 33.8, y: 1.18, z: 1.58 },
  'start.white': { x: 33.8, y: 1.18, z: 1.92 },
  'start.red': { x: 33.8, y: 1.18, z: 2.26 },
  // The valve wheel: held in the middle, turned at its sides. Whoever stands there faces south.
  'pump.valve': { x: -5.6, y: LOWER_FLOOR + 1.35, z: 32.72 },
  'pump.left': { x: -5.22, y: LOWER_FLOOR + 1.35, z: 32.72 },
  'pump.right': { x: -5.98, y: LOWER_FLOOR + 1.35, z: 32.72 },
  'pump.lever': { x: -6.62, y: LOWER_FLOOR + 1.2, z: 32.8 },
  // Upstairs, under the only gauge.
  'pump.panel': { x: 35.4, y: UPPER_FLOOR + 1.12, z: 6.4 },
  relays: { x: 42.5, y: UPPER_FLOOR + 1.5, z: -1.6 },
  computer: { x: 24.4, y: UPPER_FLOOR + 1.08, z: 14.26 },
  keypad: { x: 22.05, y: LOWER_FLOOR + 1.35, z: 26.28 },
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
  { x: 19.32, y: UPPER_FLOOR + 1.3, z: 17.4, room: 'office', rotationY: Math.PI / 2 },
  { x: 37.6, y: UPPER_FLOOR + 1.3, z: -1.68, room: 'switchroom', rotationY: 0 },
  { x: 12.6, y: LOWER_FLOOR + 1.4, z: 36.68, room: 'pumpoffice', rotationY: Math.PI },
];

/** Where the fuse may be hidden at the start of a round. From upstairs it has to be carried down. */
export const FUSE_SPOTS: readonly (Point3 & { room: RoomId })[] = [
  { x: 8.9, y: 1.02, z: 7.6, room: 'hall' },
  { x: -13.4, y: 0.98, z: 1.75, room: 'west' },
  { x: -29.9, y: 0.98, z: 3.7, room: 'control' },
  { x: -7.7, y: LOWER_FLOOR + 1.02, z: 25, room: 'pump' },
  { x: 30.4, y: UPPER_FLOOR + 0.98, z: 19.5, room: 'office' },
  { x: 38.6, y: UPPER_FLOOR + 1.02, z: 13.4, room: 'switchroom' },
];

/** Where the switch-sequence document may be pinned or left. Never the generator room. */
export const DOCUMENT_SPOTS: readonly (Point3 & { room: RoomId; rotationY: number })[] = [
  { x: -24.5, y: 1.55, z: -6.72, room: 'control', rotationY: 0 },
  { x: 5.2, y: LOWER_FLOOR + 1.6, z: 22.28, room: 'pump', rotationY: 0 },
  { x: -15.2, y: 1.6, z: -1.92, room: 'west', rotationY: 0 },
  { x: 23.6, y: UPPER_FLOOR + 1.6, z: 8.28, room: 'office', rotationY: 0 },
  { x: 14.6, y: LOWER_FLOOR + 1.6, z: 26.28, room: 'pumpoffice', rotationY: 0 },
];

/** A place on a wall. `rotationY` turns the front (+z) into the room. */
export type WallSpot = Point3 & { room: RoomId; rotationY: number };

/** The only gauge of the pumps, above their switch. */
export const GAUGE: WallSpot = {
  ...{ x: 35.2, y: UPPER_FLOOR + 2.02, z: 6.4 },
  ...{ room: 'switchroom', rotationY: Math.PI / 2 },
};

/** Clocks where two players have to agree on a moment: next to the gauge, and above the valve. */
export const CLOCK_SPOTS: readonly WallSpot[] = [
  { x: 35.2, y: UPPER_FLOOR + 2.1, z: 7.6, room: 'switchroom', rotationY: Math.PI / 2 },
  { x: -5.6, y: LOWER_FLOOR + 2.48, z: 33.06, room: 'pump', rotationY: Math.PI },
];

/** Where the wall with the 16 symbols may be. */
export const SYMBOL_WALL_SPOTS: readonly WallSpot[] = [
  { x: -4.6, y: LOWER_FLOOR + 1.85, z: 37.8, room: 'pump', rotationY: Math.PI },
  { x: 17.7, y: LOWER_FLOOR + 1.75, z: 26.2, room: 'pumpoffice', rotationY: 0 },
];

/** The names of the shift, for the password. */
export const STAFF_BOARD: WallSpot = {
  ...{ x: 9.2, y: LOWER_FLOOR + 1.7, z: 34.3 },
  ...{ room: 'pumpoffice', rotationY: Math.PI / 2 },
};
/** The doors of the four lockers, from left to right for whoever stands in front of them. */
export const LOCKER_SPOTS: readonly WallSpot[] = [0, 1, 2, 3].map((i) => ({
  ...{ x: 16.9 + (1.5 - i) * 0.63, y: LOWER_FLOOR + 1.31, z: 36.2 },
  ...{ room: 'pumpoffice' as const, rotationY: Math.PI },
}));

/** Where the injured worker may sit, back to the wall. The point is their chest. */
export const WORKER_SPOTS: readonly WallSpot[] = [
  { x: 19.6, y: 0.62, z: 6.6, room: 'generator', rotationY: Math.PI / 2 },
  { x: 19.6, y: UPPER_FLOOR + 0.62, z: -5.2, room: 'gallery', rotationY: Math.PI / 2 },
  { x: 45.8, y: UPPER_FLOOR + 0.62, z: -1.4, room: 'switchroom', rotationY: 0 },
  { x: 34.4, y: UPPER_FLOOR + 0.62, z: 18.6, room: 'office', rotationY: -Math.PI / 2 },
  { x: -8.4, y: LOWER_FLOOR + 0.62, z: 29.6, room: 'pump', rotationY: Math.PI / 2 },
  { x: 12.4, y: LOWER_FLOOR + 0.62, z: 26.6, room: 'pumpoffice', rotationY: 0 },
];

/** First-aid boxes. The medkit is in the one farthest from the worker. */
export const MEDKIT_SPOTS: readonly WallSpot[] = [
  { x: 19.3, y: 1.35, z: 4.6, room: 'generator', rotationY: Math.PI / 2 },
  { x: 40.7, y: UPPER_FLOOR + 1.35, z: 13.7, room: 'switchroom', rotationY: Math.PI },
  { x: 19.3, y: UPPER_FLOOR + 1.35, z: 13.2, room: 'office', rotationY: Math.PI / 2 },
  { x: -3.3, y: LOWER_FLOOR + 1.35, z: 22.3, room: 'pump', rotationY: 0 },
  { x: 22.7, y: LOWER_FLOOR + 1.35, z: 29.2, room: 'pumpoffice', rotationY: -Math.PI / 2 },
];

// ---------------------------------------------------------------------------
// Dropping things
// ---------------------------------------------------------------------------

/** How far in front of the body something is held out (metres). */
const HELD_OUT = 0.75;
/** Something lying on the floor: its middle is this high. */
const LYING = 0.12;
/** The generator stands under the edge of the gallery: what falls on it slides off in front. */
const ROLLS_OFF = { minX: 21.3, maxX: 31.3, minZ: -6, maxZ: -2.4, toZ: -2 } as const;

/**
 * Where something ends up when it is put down: at the feet, or on the floor below when someone
 * holds it out over a railing or an edge. `facing` is the direction of the body.
 */
export function dropPlace(from: Point3, facing: number): Point3 {
  const feet = from.y - PLAYER_CENTER_Y;
  const here = floorHeight(from.x, from.z, feet);
  const x = from.x + Math.sin(facing) * HELD_OUT;
  const z = from.z + Math.cos(facing) * HELD_OUT;
  const below = groundAt(x, z, feet);
  if (below && roomAt({ x, y: from.y, z }) === roomAt(from)) {
    const y = groundHeight(below, x, z);
    if (here - y > 1) {
      const slides =
        below.room === 'generator' &&
        x > ROLLS_OFF.minX &&
        x < ROLLS_OFF.maxX &&
        z > ROLLS_OFF.minZ &&
        z < ROLLS_OFF.maxZ;
      return { x, y: y + LYING, z: slides ? ROLLS_OFF.toZ : z };
    }
  }
  return { x: from.x, y: here + LYING, z: from.z };
}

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

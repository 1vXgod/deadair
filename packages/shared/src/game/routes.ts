/**
 * Ways through the building for bots, as points in the middle of rooms and doorways. A test on the
 * client walks every one of them through the furniture that is really there.
 */
import { LOWER_FLOOR, STAIRWELL, UPPER_FLOOR, type DoorId, type Point3 } from './layout.js';

/** Development only: what a tester can tell the bots to do. `add` and `remove` in the lobby. */
export const BOT_ORDERS = [
  'add',
  'remove',
  'follow',
  'wait',
  'valve',
  'panel',
  'left',
  'right',
  'lift',
] as const;
/** Bots are players without an account. */
export const isBot = (userId: string): boolean => userId.startsWith('bot-');

export type BotOrder = (typeof BOT_ORDERS)[number];

/** Feet on the floor. */
type Spot = readonly [x: number, z: number, feet: number];
const L = LOWER_FLOOR;
const U = UPPER_FLOOR;
const { startX, endX, middleZ, landing } = STAIRWELL;
const north = (middleZ - 8) / 2;
const south = (middleZ - 2) / 2;

export const ROUTE_POINTS = {
  hallS: [0, 7.6, 0],
  hallE: [7.4, 0.6, 0],
  hallW: [-7.4, 0.6, 0],
  hallN: [0, -7.4, 0],
  hallSE: [6, 5.6, 0],
  hallSW: [-6, 5.6, 0],
  hallNE: [6, -5.6, 0],
  hallNW: [-6, -5.6, 0],
  lift: [0, -13, 0],
  eastDoor: [17.4, 0, 0],
  genDoor: [20.6, 0, 0],
  genSouth: [27, 3.6, 0],
  genPanel: [32.3, 1.3, 0],
  genNorth: [33, -5, 0],
  stairsIn: [36.1, north, 0],
  flightTop: [endX + 0.8, north, landing],
  landing: [endX + 0.8, south, landing],
  stairsOut: [startX - 0.8, south, U],
  galleryE: [33.7, -3.5, U],
  switchDoorW: [33.6, 3, U],
  switchDoorE: [36.6, 3, U],
  panel: [36.7, 6.4, U],
  archE: [37, 11, U],
  archW: [33, 11, U],
  westDoor: [-17.4, 0, 0],
  controlDoor: [-20.8, 0, 0],
  controlIn: [-23, 0, 0],
  south: [0, 11.4, 0],
  pumpDoorN: [0, 20.4, L],
  pumpDoorS: [0, 23.8, L],
  pumpMid: [0, 29.2, L],
  valve: [-5.6, 31.5, L],
  pumpEast: [7, 31, L],
  pumpOffice: [11, 31, L],
} as const satisfies Record<string, Spot>;
export type RoutePoint = keyof typeof ROUTE_POINTS;

/** Straight ways between two points, with the door on them. */
export const ROUTES: readonly (readonly [RoutePoint, RoutePoint, DoorId?])[] = [
  ['hallS', 'hallSE'],
  ['hallS', 'hallSW'],
  ['hallSE', 'hallE'],
  ['hallSW', 'hallW'],
  ['hallE', 'hallNE'],
  ['hallW', 'hallNW'],
  ['hallNE', 'hallN'],
  ['hallNW', 'hallN'],
  ['hallN', 'lift'],
  ['hallE', 'eastDoor'],
  ['eastDoor', 'genDoor', 'generator'],
  ['genDoor', 'genSouth'],
  ['genSouth', 'genPanel'],
  ['genPanel', 'genNorth'],
  ['genNorth', 'stairsIn'],
  ['stairsIn', 'flightTop'],
  ['flightTop', 'landing'],
  ['landing', 'stairsOut'],
  ['stairsOut', 'galleryE'],
  ['galleryE', 'switchDoorW'],
  ['switchDoorW', 'switchDoorE', 'switchroom'],
  ['switchDoorE', 'panel'],
  ['panel', 'archE'],
  ['archE', 'archW'],
  ['hallW', 'westDoor'],
  ['westDoor', 'controlDoor', 'control'],
  ['controlDoor', 'controlIn'],
  ['hallS', 'south'],
  ['south', 'pumpDoorN'],
  ['pumpDoorN', 'pumpDoorS', 'pump'],
  ['pumpDoorS', 'pumpMid'],
  ['pumpMid', 'valve'],
  ['pumpMid', 'pumpEast'],
  ['pumpEast', 'pumpOffice', 'pumpoffice'],
];

const spotOf = (id: RoutePoint): Spot => ROUTE_POINTS[id];
const metres = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The point closest to someone whose feet are at `p`. */
export function nearestRoutePoint(p: Point3): RoutePoint {
  const from: Spot = [p.x, p.z, p.y];
  // Never the one above or below.
  const cost = (id: RoutePoint) =>
    metres(from, spotOf(id)) + 20 * Math.max(0, Math.abs(spotOf(id)[2] - p.y) - 0.8);
  return (Object.keys(ROUTE_POINTS) as RoutePoint[]).reduce((a, b) => (cost(b) < cost(a) ? b : a));
}

export interface RouteStep {
  to: RoutePoint;
  door: DoorId | undefined;
}

/** The shortest way from one point to another, without the first point. */
export function route(from: RoutePoint, to: RoutePoint): RouteStep[] {
  const best = new Map<RoutePoint, { metres: number; before: RoutePoint | null; door?: DoorId }>([
    [from, { metres: 0, before: null }],
  ]);
  const open = new Set<RoutePoint>([from]);
  while (open.size > 0) {
    const at = [...open].reduce((a, b) => (best.get(b)!.metres < best.get(a)!.metres ? b : a));
    open.delete(at);
    if (at === to) break;
    for (const [a, b, door] of ROUTES) {
      const next = a === at ? b : b === at ? a : null;
      if (!next) continue;
      const length = best.get(at)!.metres + metres(spotOf(at), spotOf(next));
      if (length >= (best.get(next)?.metres ?? Infinity)) continue;
      best.set(next, { metres: length, before: at, ...(door ? { door } : {}) });
      open.add(next);
    }
  }
  const steps: RouteStep[] = [];
  for (let id = to; id !== from;) {
    const step = best.get(id);
    if (!step?.before) return [];
    steps.unshift({ to: id, door: step.door });
    id = step.before;
  }
  return steps;
}

import {
  CLOCK_SPOTS,
  DOCUMENT_SPOTS,
  EXIT_ZONE,
  EYE_OFFSET,
  FUSE_SPOTS,
  GAUGE,
  INTERACT_POINTS,
  INTERACT_RANGE,
  LOBBY_POINTS,
  LOCKER_SPOTS,
  LOWER_FLOOR,
  MEDKIT_SPOTS,
  PLAYER_CENTER_Y,
  RADIO,
  ROOM_IDS,
  roomAt,
  SPAWN_POINTS,
  STAFF_BOARD,
  STATION_SPOTS,
  SYMBOL_WALL_SPOTS,
  UPPER_FLOOR,
  withinReach,
  WORKER_SPOTS,
  type DoorId,
  type Point3,
  type WallSpot,
} from '@deadair/shared';
import { Box3, Euler, Quaternion, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { obstacles, reachable, wayTo } from '../../test/walkable';
import { facilityBuilding } from './building';

const HEAD = PLAYER_CENTER_Y + EYE_OFFSET;
const blocked = obstacles();
/** The eyes of someone standing anywhere they can walk to from the first spawn. */
const eyes: Point3[] = [
  ...reachable([SPAWN_POINTS[0]!.x, SPAWN_POINTS[0]!.z, 0], blocked).values(),
].map(({ at: [x, z, feet] }) => ({ x, y: feet + HEAD, z }));

/** Shortest distance from the eyes of someone who can really get their hands on it. */
function closest(to: Point3, door?: DoorId): number {
  let best = Infinity;
  for (const eye of eyes) {
    const distance = Math.hypot(eye.x - to.x, eye.y - to.y, eye.z - to.z);
    if (distance < best && withinReach(eye, to, new Set(), door)) best = distance;
  }
  return best;
}

const boxes = facilityBuilding().colliders.map(({ position, half, rotation }) => ({
  centre: new Vector3(...position),
  box: new Box3(new Vector3(...half).negate(), new Vector3(...half)),
  inverse: new Quaternion().setFromEuler(new Euler(...(rotation ?? [0, 0, 0]))).invert(),
}));
/** Nothing solid between the eyes and something on a wall (whose own box doesn't count). */
function inSight(from: Point3, to: Point3): boolean {
  const [eye, end] = [new Vector3(from.x, from.y, from.z), new Vector3(to.x, to.y, to.z)];
  const metres = eye.distanceTo(end) - 0.25;
  const hit = new Vector3();
  return boxes.every(({ centre, box, inverse }) => {
    const start = eye.clone().sub(centre).applyQuaternion(inverse);
    const way = end.clone().sub(eye).normalize().applyQuaternion(inverse);
    const at = new Ray(start, way).intersectBox(box, hit);
    return !at || at.distanceTo(start) > metres;
  });
}

describe('the built facility', () => {
  it.each(ROOM_IDS)('has a way into the room %s', (room) => {
    const inside = eyes.filter((eye) => roomAt({ ...eye, y: eye.y - EYE_OFFSET }) === room);
    expect(inside.length).toBeGreaterThan(20);
  });

  it.each([
    ...FUSE_SPOTS.map((p, i) => [`fuse spot ${i} (${p.room})`, p] as const),
    ...DOCUMENT_SPOTS.map((p, i) => [`document spot ${i} (${p.room})`, p] as const),
    ...MEDKIT_SPOTS.map((p, i) => [`first-aid box ${i} (${p.room})`, p] as const),
    ...WORKER_SPOTS.map((p, i) => [`injured worker ${i} (${p.room})`, p] as const),
    ...Object.entries(INTERACT_POINTS),
  ])('lets a player walk within comfortable reach of %s', (name, point) => {
    const door = name.startsWith('door.') ? (name.slice(5) as DoorId) : undefined;
    expect(closest(point, door)).toBeLessThan(INTERACT_RANGE * 0.8);
  });

  /** Things to read on the walls, and from how far away (metres). */
  const readable: [string, WallSpot, number][] = [
    ['the gauge', GAUGE, 2.6],
    ['the staff board', STAFF_BOARD, 2.6],
    ...LOCKER_SPOTS.map((p, i): [string, WallSpot, number] => [`locker ${i}`, p, 2.6]),
    ...SYMBOL_WALL_SPOTS.map((p, i): [string, WallSpot, number] => [
      `the wall of symbols ${i} (${p.room})`,
      p,
      2.6,
    ]),
    ...CLOCK_SPOTS.map((p, i): [string, WallSpot, number] => [`clock ${i} (${p.room})`, p, 4]),
  ];
  it.each(readable)('lets a player stand in front of %s and read it', (_name, spot, metres) => {
    const out = new Vector3(Math.sin(spot.rotationY), 0, Math.cos(spot.rotationY));
    const readers = eyes.filter((eye) => {
      const way = new Vector3(eye.x - spot.x, eye.y - spot.y, eye.z - spot.z);
      const far = way.length();
      return far < metres && way.dot(out) > far * 0.8 && inSight(eye, spot);
    });
    expect(readers.length).toBeGreaterThan(10);
  });

  it('shows the clock to whoever holds the valve wheel or the pump switch', () => {
    for (const [i, id] of (['pump.panel', 'pump.valve'] as const).entries()) {
      const thing = INTERACT_POINTS[id];
      const hands = eyes.filter((eye) => {
        const far = Math.hypot(eye.x - thing.x, eye.y - thing.y, eye.z - thing.z);
        return far < INTERACT_RANGE * 0.8 && withinReach(eye, thing, new Set());
      });
      const seen = hands.filter((eye) => inSight(eye, CLOCK_SPOTS[i]!));
      expect(seen.length / hands.length, id).toBeGreaterThan(0.5);
    }
  });

  it.each(STATION_SPOTS.map((s, i) => [`${i} (${s.room})`, s] as const))(
    'has room to stand at charging station %s',
    (_name, station) => {
      // The server measures from the middle of the body, not from the eyes.
      const spots = eyes.filter(
        (eye) =>
          Math.hypot(eye.x - station.x, eye.y - EYE_OFFSET - station.y, eye.z - station.z) <
          RADIO.stationRange * 0.8,
      );
      expect(spots.length).toBeGreaterThan(5);
    },
  );

  it('starts nobody inside furniture', () => {
    for (const p of [...SPAWN_POINTS, ...LOBBY_POINTS]) {
      expect(blocked(p.x, p.z, p.y), `${p.x}, ${p.z}`).toBe(false);
    }
  });

  it('has a way into the lift', () => {
    const inside = eyes.filter((p) => p.z < EXIT_ZONE.maxZ - 1);
    expect(inside.length).toBeGreaterThan(20);
  });

  it('finds a way round the reactor', () => {
    const way = wayTo([-7, 3, 0], [7, -3, 0]);
    expect(way.length).toBeGreaterThan(1);
    expect(Math.hypot(way.at(-1)![0] - 7, way.at(-1)![1] + 3)).toBeLessThan(0.4);
  });

  it('finds the way up the stairs and down the ladder, not over the railing', () => {
    const up = wayTo([21, 0, 0], [21, 15, UPPER_FLOOR]);
    expect(up.some(([x, , feet]) => x > 41 && feet === UPPER_FLOOR / 2)).toBe(true);
    const down = wayTo([21, 15, UPPER_FLOOR], [15, 30, LOWER_FLOOR]);
    expect(down.every(([x]) => x > 12 && x < 23)).toBe(true);
    const back = wayTo([15, 30, LOWER_FLOOR], [21, 15, UPPER_FLOOR]);
    expect(back.every(([x]) => x > 12 && x < 23)).toBe(true);
  });
});

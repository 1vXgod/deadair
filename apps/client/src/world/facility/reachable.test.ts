import {
  DOCUMENT_SPOTS,
  EXIT_ZONE,
  EYE_OFFSET,
  FUSE_SPOTS,
  INTERACT_POINTS,
  INTERACT_RANGE,
  LOBBY_POINTS,
  LOWER_FLOOR,
  PLAYER_CENTER_Y,
  RADIO,
  ROOM_IDS,
  roomAt,
  SPAWN_POINTS,
  STATION_SPOTS,
  UPPER_FLOOR,
  withinReach,
  type DoorId,
  type Point3,
} from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { obstacles, reachable, wayTo } from '../../test/walkable';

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

describe('the built facility', () => {
  it.each(ROOM_IDS)('has a way into the room %s', (room) => {
    const inside = eyes.filter((eye) => roomAt({ ...eye, y: eye.y - EYE_OFFSET }) === room);
    expect(inside.length).toBeGreaterThan(20);
  });

  it.each([
    ...FUSE_SPOTS.map((p, i) => [`fuse spot ${i} (${p.room})`, p] as const),
    ...DOCUMENT_SPOTS.map((p, i) => [`document spot ${i} (${p.room})`, p] as const),
    ...Object.entries(INTERACT_POINTS),
  ])('lets a player walk within comfortable reach of %s', (name, point) => {
    const door = name.startsWith('door.') ? (name.slice(5) as DoorId) : undefined;
    expect(closest(point, door)).toBeLessThan(INTERACT_RANGE * 0.8);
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

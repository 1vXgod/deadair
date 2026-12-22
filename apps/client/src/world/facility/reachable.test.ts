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
  RADIO,
  SPAWN_POINTS,
  STATION_SPOTS,
  type Point3,
} from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { obstacles, reachable, wayTo } from '../../test/walkable';

const blocked = obstacles();
/** The eyes of someone standing anywhere they can walk to from the first spawn. */
const eyes: Point3[] = [
  ...reachable([SPAWN_POINTS[0]!.x, SPAWN_POINTS[0]!.z], blocked).values(),
].map(({ at: [x, z] }) => ({ x, y: floorHeight(x, z) + PLAYER_CENTER_Y + EYE_OFFSET, z }));

/** Shortest distance from the eyes of someone standing anywhere reachable. */
function closest(to: Point3): number {
  let best = Infinity;
  for (const eye of eyes) {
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
      expect(blocked(p.x, p.z), `${p.x}, ${p.z}`).toBe(false);
    }
  });

  it('has a way into the lift', () => {
    const inside = eyes.filter((p) => p.z < EXIT_ZONE.maxZ - 1);
    expect(inside.length).toBeGreaterThan(20);
  });

  it('finds a way round the reactor', () => {
    const way = wayTo([-7, 3], [7, -3]);
    expect(way.length).toBeGreaterThan(1);
    expect(Math.hypot(way.at(-1)![0] - 7, way.at(-1)![1] + 3)).toBeLessThan(0.4);
  });
});

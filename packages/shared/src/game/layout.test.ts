import { describe, expect, it } from 'vitest';
import { PLAYER_CENTER_Y } from '../world.js';
import { FALL, STAIRS } from './balance.js';
import {
  atLadder,
  DOCUMENT_SPOTS,
  dropPlace,
  floorHeight,
  FUSE_SPOTS,
  GROUND,
  groundHeight,
  lowestFloor,
  LOWER_FLOOR,
  OPENINGS,
  ROOM_IDS,
  ROOM_PLACES,
  roomAt,
  ROOMS,
  SECTOR_IDS,
  SECTORS,
  STATION_SPOTS,
  UPPER_FLOOR,
  wayThrough,
  WELL,
  type OpeningId,
  type RoomId,
} from './layout.js';
import { footing } from './stairs.js';

/** The middle of a body whose feet are at (x, y, z). */
const body = (x: number, y: number, z: number) => ({ x, y: y + PLAYER_CENTER_Y, z });
const openings = Object.entries(OPENINGS) as [OpeningId, (typeof OPENINGS)[OpeningId]][];

describe('rooms on two floors', () => {
  it('do not overlap', () => {
    for (const a of ROOM_IDS) {
      for (const b of ROOM_IDS) {
        if (a >= b) continue;
        const [r, s] = [ROOMS[a], ROOMS[b]];
        const overlap = Math.min(
          Math.min(r.maxX, s.maxX) - Math.max(r.minX, s.minX),
          Math.min(r.maxZ, s.maxZ) - Math.max(r.minZ, s.minZ),
          Math.min(r.ceiling, s.ceiling) - Math.max(r.floor, s.floor),
        );
        expect(overlap, `${a} and ${b}`).toBeLessThanOrEqual(0);
      }
    }
  });

  it('are told apart by height', () => {
    expect(roomAt(body(20, 0, 0))).toBe('generator');
    expect(roomAt(body(20, UPPER_FLOOR, 0))).toBe('gallery');
    // Feet on the grate, a centimetre into it, and someone standing under it.
    expect(roomAt({ x: 20, y: UPPER_FLOOR, z: 0 })).toBe('gallery');
    expect(roomAt({ x: 20, y: UPPER_FLOOR - 0.01, z: 0 })).toBe('generator');
    expect(roomAt(body(27, UPPER_FLOOR, 14))).toBe('office');
    expect(roomAt(body(27, 0, 14))).toBeNull();
    expect(roomAt(body(0, UPPER_FLOOR + 4, 0))).toBeNull();
    expect(roomAt({ x: 11.2, y: 1, z: 5 }, 0.25)).toBe('hall');
    expect(roomAt({ x: 11.3, y: 1, z: 5 }, 0.25)).toBeNull();
  });

  it('meet at every opening, on a floor on both sides', () => {
    for (const [id, o] of openings) {
      const [dx, dz] = o.axis === 'x' ? [0.6, 0] : [0, 0.6];
      const sides = [-1, 1].map((s) => body(o.x + dx * s, o.y, o.z + dz * s));
      expect(new Set(sides.map((p) => roomAt(p))), id).toEqual(new Set(o.rooms));
      for (const p of sides) expect(floorHeight(p.x, p.z, o.y), id).toBeCloseTo(o.y);
      for (const room of o.rooms) {
        expect(o.y + o.height, id).toBeLessThanOrEqual(ROOMS[room].ceiling + 0.001);
      }
    }
  });

  it('can all be reached, and nobody is trapped when one door of the loop is shut', () => {
    const reach = (without?: OpeningId) => {
      const seen = new Set<RoomId>(['hall']);
      for (let more = true; more;) {
        more = false;
        for (const [id, { rooms }] of openings) {
          if (id === without || rooms.every((r) => seen.has(r) === seen.has(rooms[0]))) continue;
          for (const r of rooms) seen.add(r);
          more = true;
        }
      }
      return seen;
    };
    expect(reach().size).toBe(ROOM_IDS.length);
    for (const id of ['office', 'switchroom', 'archway', 'stairsHigh', 'pumpoffice'] as const) {
      expect(reach(id).size, id).toBe(ROOM_IDS.length);
    }
  });

  it('put everything that moves around into the room it says', () => {
    for (const p of [...FUSE_SPOTS, ...DOCUMENT_SPOTS, ...STATION_SPOTS]) {
      expect(roomAt(p)).toBe(p.room);
      const floor = floorHeight(p.x, p.z, ROOMS[p.room].floor);
      expect(p.y - floor).toBeGreaterThan(0.8);
      expect(p.y - floor).toBeLessThan(1.8);
    }
    expect(DOCUMENT_SPOTS.some((p) => p.room === 'generator' || p.room === 'gallery')).toBe(false);
  });

  it('have a sector, a floor number and a colour of their own on the signs', () => {
    expect(SECTOR_IDS.map((id) => SECTORS[id].letter)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(new Set(SECTOR_IDS.map((id) => SECTORS[id].color)).size).toBe(SECTOR_IDS.length);
    expect(ROOM_PLACES.switchroom).toEqual({ sector: 'power', floor: 2 });
    for (const id of ROOM_IDS) {
      if (id === 'stairs' || id === 'shaft') continue; // they join two floors
      expect(ROOM_PLACES[id].floor, id).toBe(ROOMS[id].floor === UPPER_FLOOR ? 2 : 1);
    }
  });
});

describe('the ground', () => {
  it('covers every room, and pieces of one floor meet without a step', () => {
    for (const g of GROUND) {
      const r = ROOMS[g.room];
      expect(g.minX).toBeGreaterThanOrEqual(r.minX);
      expect(g.maxX).toBeLessThanOrEqual(r.maxX);
      expect(g.minZ).toBeGreaterThanOrEqual(r.minZ);
      expect(g.maxZ).toBeLessThanOrEqual(r.maxZ);
    }
    for (const id of ROOM_IDS) {
      const r = ROOMS[id];
      const area = GROUND.filter((g) => g.room === id).reduce(
        (sum, g) => sum + (g.maxX - g.minX) * (g.maxZ - g.minZ),
        0,
      );
      const open = id === 'gallery' ? (WELL.maxX - WELL.minX) * (WELL.maxZ - WELL.minZ) : 0;
      expect(area + open, id).toBeCloseTo((r.maxX - r.minX) * (r.maxZ - r.minZ), 5);
    }
  });

  it('is the floor someone stands on, not the one above their head', () => {
    expect(floorHeight(20, 0, 0)).toBe(0);
    expect(floorHeight(20, 0, UPPER_FLOOR)).toBe(UPPER_FLOOR);
    expect(floorHeight(20, 0, UPPER_FLOOR - 0.1)).toBe(UPPER_FLOOR);
    expect(floorHeight(20, 0, 3)).toBe(0);
    expect(floorHeight(27, 0, UPPER_FLOOR)).toBe(0);
    expect(floorHeight(0, 30, LOWER_FLOOR)).toBe(LOWER_FLOOR);
    expect(floorHeight(0, 15, 0)).toBeCloseTo(LOWER_FLOOR / 2);
    expect(lowestFloor(36, -3.5)).toBe(UPPER_FLOOR);
    expect(lowestFloor(21, 22)).toBe(UPPER_FLOOR);
    expect(lowestFloor(27, 0)).toBe(0);
    expect(lowestFloor(500, 0)).toBeNull();
  });

  it('rises along the stairs from one floor to the other', () => {
    let feet = 0;
    const heights: number[] = [];
    for (let x = 35.2; x < 43; x += 0.05) heights.push((feet = floorHeight(x, -6.5, feet)));
    for (let z = -6.5; z < -3.5; z += 0.05) heights.push((feet = floorHeight(43, z, feet)));
    for (let x = 43; x > 35.2; x -= 0.05) heights.push((feet = floorHeight(x, -3.5, feet)));
    expect(heights[0]).toBe(0);
    expect(heights.at(-1)).toBe(UPPER_FLOOR);
    for (let i = 1; i < heights.length; i++) {
      expect(heights[i]! - heights[i - 1]!).toBeGreaterThanOrEqual(0);
      expect(heights[i]! - heights[i - 1]!).toBeLessThan(0.05);
    }
  });
});

describe('getting from room to room', () => {
  it('works through every opening and cuts corners, but never through a wall', () => {
    for (const [id, o] of openings) {
      const [dx, dz] = o.axis === 'x' ? [1, 0] : [0, 1];
      const from = body(o.x - dx, o.y, o.z - dz);
      const to = body(o.x + dx, o.y, o.z + dz);
      expect(wayThrough(from, to), id).toBe(id);
      expect(wayThrough(to, from), id).toBe(id);
      // Along the wall, three metres beside the opening.
      const aside = o.width / 2 + 3;
      const [ax, az] = o.axis === 'x' ? [0, aside] : [aside, 0];
      for (const s of [-1, 1]) {
        const a = body(from.x + ax * s, o.y, from.z + az * s);
        const b = body(to.x + ax * s, o.y, to.z + az * s);
        expect(wayThrough(a, b), `beside ${id}`).not.toBe(id);
      }
    }
    // Round the door post between two updates.
    expect(wayThrough(body(18.5, 0, 1.6), body(19.5, 0, 0.8))).toBe('generator');
    expect(wayThrough(body(18.5, 0, 1.8), body(19.5, 0, 5))).toBeNull();
  });

  it('never goes through a floor, except over the railing into the hall below', () => {
    const over = (x: number, z: number) =>
      wayThrough({ x, y: UPPER_FLOOR + 0.3, z }, { x, y: UPPER_FLOOR - 0.3, z });
    expect(over(27, 0)).toBe('well');
    expect(over(WELL.minX + 0.4, 0)).toBe('well');
    expect(over(20, 0)).toBeNull();
    expect(wayThrough(body(27, UPPER_FLOOR, 14), body(27, 0, 4))).toBeNull();
    expect(wayThrough(body(33, 0, -6.5), body(36, UPPER_FLOOR, -3.5))).toBeNull();
  });
});

describe('dropping', () => {
  const north = Math.PI;
  const south = 0;
  const east = Math.PI / 2;

  it('puts things at the feet, on any floor and on the stairs', () => {
    expect(dropPlace(body(3, 0, 4), east)).toEqual({ x: 3, y: 0.12, z: 4 });
    expect(dropPlace(body(27, UPPER_FLOOR, 14), east)).toEqual({ x: 27, y: 5.12, z: 14 });
    expect(dropPlace(body(39.2, 1.25, -6.5), east).y).toBeCloseTo(1.37);
    // Someone who jumps while letting go.
    expect(dropPlace(body(3, 0.8, 4), east).y).toBeCloseTo(0.12);
  });

  it('drops them over the railing to the floor below, never into the generator', () => {
    const under = dropPlace(body(21.2, UPPER_FLOOR, 0), east);
    expect([under.x, under.y, under.z].map((n) => +n.toFixed(3))).toEqual([21.95, 0.12, 0]);
    // Facing away from the edge they stay up here.
    expect(dropPlace(body(21.2, UPPER_FLOOR, 0), -east).y).toBeCloseTo(5.12);
    // Over the generator: they slide off in front of it.
    const slid = dropPlace(body(26, UPPER_FLOOR, -5.8), south);
    expect(slid.y).toBeCloseTo(0.12);
    expect(slid.z).toBeGreaterThan(-2.65);
    // Down the shaft, for whoever can't climb with full hands.
    expect(dropPlace(body(21, UPPER_FLOOR, 24.2), south)).toMatchObject({
      y: LOWER_FLOOR + 0.12,
    });
    // Over the rail between the two flights.
    expect(dropPlace(body(38, 4.5, -4.6), north).y).toBeLessThan(1.2);
  });

  it('never leaves anything outside the rooms', () => {
    for (const g of GROUND) {
      for (let i = 0; i < 12; i++) {
        for (let k = 0; k < 16; k++) {
          const x = g.minX + 0.35 + ((g.maxX - g.minX - 0.7) * (i % 4)) / 3;
          const z = g.minZ + 0.35 + ((g.maxZ - g.minZ - 0.7) * Math.floor(i / 4)) / 2;
          const p = dropPlace(body(x, groundHeight(g, x, z), z), (k / 8) * Math.PI);
          expect(roomAt(p)).not.toBeNull();
          expect(p.y - floorHeight(p.x, p.z, p.y)).toBeCloseTo(0.12, 1);
        }
      }
    }
  });
});

describe('stairs and ladder', () => {
  it('are slower and more tiring going up, slower still with full hands', () => {
    const up = footing(39, -6.5, 1.2, 1, 0, false);
    expect(up).toEqual({ speed: STAIRS.upSpeed, stamina: STAIRS.upStamina });
    expect(footing(39, -6.5, 1.2, -1, 0, false)).toEqual({ speed: 1, stamina: 1 });
    // The second flight goes up the other way.
    expect(footing(39, -3.5, 3.9, -1, 0, false).speed).toBe(STAIRS.upSpeed);
    // Across the steps, and half across.
    expect(footing(39, -6.5, 1.2, 0, 1, false).speed).toBe(1);
    expect(footing(39, -6.5, 1.2, 1, 1, false).speed).toBeGreaterThan(STAIRS.upSpeed);
    expect(footing(39, -6.5, 1.2, -1, 0, true).speed).toBe(STAIRS.heavySpeed);
    expect(footing(39, -6.5, 1.2, 1, 0, true).speed).toBeCloseTo(
      STAIRS.heavySpeed * STAIRS.upSpeed,
    );
  });

  it('nothing changes on level floors and on the ramp to the pumps', () => {
    for (const [x, z, feet] of [
      [0, 0, 0],
      [0, 15, -0.9],
      [43, -5, 2.5],
      [27, 14, 5],
    ] as const) {
      expect(footing(x, z, feet, 1, 1, true)).toEqual({ speed: 1, stamina: 1 });
    }
  });

  it('holds only whoever is in the deep end of the shaft', () => {
    expect(atLadder(body(21, 1, 25.2))).toBe(true);
    expect(atLadder(body(21, UPPER_FLOOR, 25))).toBe(true);
    expect(atLadder(body(21, UPPER_FLOOR, 22))).toBe(false);
    expect(atLadder(body(21, LOWER_FLOOR, 27))).toBe(false);
  });

  it('a jump over the railing hurts, a jump from the half landing does not', () => {
    expect(UPPER_FLOOR).toBeGreaterThan(FALL.hurtMetres);
    expect(UPPER_FLOOR / 2).toBeLessThan(FALL.hurtMetres);
    expect(-LOWER_FLOOR).toBeLessThan(FALL.hurtMetres);
  });
});

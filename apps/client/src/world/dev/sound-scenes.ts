import {
  EYE_OFFSET,
  floorHeight,
  LADDER_WELL,
  LOWER_FLOOR,
  lowestFloor,
  PLAYER_CENTER_Y,
  STAIRWELL,
  UPPER_FLOOR,
  waterHeight,
  type OpeningId,
  type Point3,
} from '@deadair/shared';

/** One moment of the sound test: where the listener and the sound are, and what the building is like. */
export interface SoundMoment {
  ear: Point3;
  /** Radians, 0 looks north (−z), as in the game. */
  yaw: number;
  sound: Point3;
  shut: ReadonlySet<OpeningId>;
  waterY: number;
}

export interface SoundScene {
  id: string;
  title: string;
  /** What to listen for. */
  expect: string;
  seconds: number;
  at: (t: number) => SoundMoment;
}

/** From the floor to the ears. */
export const HEAD = PLAYER_CENTER_Y + EYE_OFFSET;
/** Head height at a place. `feet` tells the floors apart; without it, it is the lowest one. */
export const head = (x: number, z: number, feet = lowestFloor(x, z) ?? 0): Point3 => ({
  x,
  y: floorHeight(x, z, feet) + HEAD,
  z,
});
const NORTH = 0;
const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;
const OPEN: ReadonlySet<OpeningId> = new Set(['exit']);
export const DRY = waterHeight(0);
export const FLOODED = waterHeight(0.55);

function moment(
  ear: Point3,
  yaw: number,
  sound: Point3,
  more: Partial<SoundMoment> = {},
): SoundMoment {
  return { ear, yaw, sound, shut: OPEN, waterY: DRY, ...more };
}

/** There and back between 0 and 1, slow at the turning points. */
const swing = (t: number, seconds: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / seconds);

/** Walks along points (x, z, and the height of the floor); `share` 0…1 of the whole way. */
function along(points: readonly (readonly [number, number, number])[], share: number): Point3 {
  const lengths = points
    .slice(1)
    .map(([x, z], i) => Math.hypot(x - points[i]![0], z - points[i]![1]));
  let left = share * lengths.reduce((a, b) => a + b, 0);
  for (const [i, length] of lengths.entries()) {
    if (left > length && i < lengths.length - 1) {
      left -= length;
      continue;
    }
    const [ax, az, from] = points[i]!;
    const [bx, bz, to] = points[i + 1]!;
    const s = Math.min(1, left / length);
    return head(ax + (bx - ax) * s, az + (bz - az) * s, from + (to - from) * s);
  }
  return head(...points[0]!);
}

const ROUND = 10;
const circle = (x: number, z: number, radius: number, t: number) => {
  const a = (2 * Math.PI * t) / ROUND;
  return head(x + Math.sin(a) * radius, z - Math.cos(a) * radius);
};

/** To and fro on the west side of the generator hall, 5 seconds on each of two floors. */
const gangway = (t: number, first: number, second: number) =>
  head(20.4, -3.5 + 4 * swing(t, 5), Math.floor(t / 5) % 2 === 0 ? first : second);

/** From the generator hall over both flights to the gallery. */
const FLIGHTS: readonly (readonly [number, number, number])[] = [
  [33.5, -6.5, 0],
  [STAIRWELL.startX, -6.5, 0],
  [STAIRWELL.endX, -6.5, STAIRWELL.landing],
  [42.4, -5, STAIRWELL.landing],
  [STAIRWELL.endX, -3.5, STAIRWELL.landing],
  [STAIRWELL.startX, -3.5, UPPER_FLOOR],
  [33.6, -3.5, UPPER_FLOOR],
];

/** One place of every surface: x, z, height, flooded. */
const GROUNDS = [
  [5, 4, 0, false],
  [20.2, 2, UPPER_FLOOR, false],
  [43, -6, STAIRWELL.landing, false],
  [0, 28, LOWER_FLOOR, true],
] as const;

/** The tour, in order. Everything happens in the real facility. */
export const SOUND_SCENES: readonly SoundScene[] = [
  {
    id: 'circle',
    title: 'Circles around you',
    expect: 'Starts in front, then right, behind you, left. Always equally loud.',
    seconds: ROUND * 2,
    at: (t) => moment(head(6, 4), NORTH, circle(6, 4, 2, t)),
  },
  {
    id: 'away',
    title: 'Moves away and comes back',
    expect: 'Full volume close by, then quieter and duller. Silent outside the dashed circle.',
    seconds: 24,
    at: (t) => moment(head(-9, 0), EAST, head(-8 + 28 * swing(t, 24), 0)),
  },
  {
    id: 'wall',
    title: 'Goes behind a wall',
    expect: 'Clear in the hall. Muffled as soon as the corner is between you.',
    seconds: 18,
    at: (t) =>
      moment(
        head(8, 5.5),
        EAST,
        along(
          [
            [6.5, 1, 0],
            [11, 0, 0],
            [17, 0, 0],
          ],
          swing(t, 18),
        ),
      ),
  },
  {
    id: 'door',
    title: 'Behind a door',
    expect: 'The steel door opens and closes every 4 seconds.',
    seconds: 16,
    at: (t) =>
      moment(head(16.5, 0), EAST, head(21.5, 0), {
        shut: Math.floor(t / 4) % 2 === 0 ? new Set(['exit', 'generator']) : OPEN,
      }),
  },
  {
    id: 'rooms',
    title: 'Hall, corridor, control room',
    expect: 'Always equally near. The hall echoes, the corridor is dry, the room is in between.',
    seconds: 18,
    at: (t) => {
      const places = [
        [5, 5],
        [-15.5, 1.2],
        [-23, -1],
      ] as const;
      const [x, z] = places[Math.min(2, Math.floor(t / 6))]!;
      return moment(head(x, z), NORTH, head(x + 1.8, z - 1.6), {
        shut: new Set(['exit', 'control', 'generator', 'pump']),
      });
    },
  },
  {
    id: 'flooded',
    title: 'Flooded pump room',
    expect: 'Dry for 5 seconds, then deep water for 5: everything turns dull.',
    seconds: 20,
    at: (t) =>
      moment(head(0, 29), NORTH, circle(0, 29, 3, t), {
        waterY: Math.floor(t / 5) % 2 === 0 ? DRY : FLOODED,
      }),
  },
  {
    id: 'above',
    title: 'On the floor above you',
    expect: 'On your floor for 5 seconds, then on the grate above you: dull and heavy.',
    seconds: 20,
    at: (t) => moment(head(20.4, 3, 0), NORTH, gangway(t, 0, UPPER_FLOOR)),
  },
  {
    id: 'below',
    title: 'On the floor below you',
    expect: 'On the grate beside you for 5 seconds, then in the hall below: thin, with more echo.',
    seconds: 20,
    at: (t) => moment(head(20.4, 3, UPPER_FLOOR), NORTH, gangway(t, UPPER_FLOOR, 0)),
  },
  {
    id: 'stairs',
    title: 'Up the stairs and past you',
    expect: 'From below on your right, past you on the landing, and on up to your left. And back.',
    seconds: 28,
    at: (t) =>
      moment(head(44, STAIRWELL.middleZ, STAIRWELL.landing), WEST, along(FLIGHTS, swing(t, 28))),
  },
  {
    id: 'ladder',
    title: 'Up and down the ladder',
    expect: 'You stand at the foot of it. Up to the hatch above you, then down again.',
    seconds: 16,
    at: (t) => {
      const x = (LADDER_WELL.minX + LADDER_WELL.maxX) / 2;
      const y = LOWER_FLOOR + HEAD + (UPPER_FLOOR - LOWER_FLOOR) * swing(t, 16);
      return moment(head(x, LADDER_WELL.maxZ - 0.2, LOWER_FLOOR), NORTH, {
        x,
        y,
        z: LADDER_WELL.minZ + 0.5,
      });
    },
  },
  {
    id: 'surfaces',
    title: 'Concrete, grate, stairs, water',
    expect: 'Two metres in front of you, 5 seconds on each.',
    seconds: 20,
    at: (t) => {
      const [x, z, feet, wet] = GROUNDS[Math.min(3, Math.floor(t / 5))]!;
      return moment(head(x, z + 2, feet), NORTH, head(x, z, feet), { waterY: wet ? FLOODED : DRY });
    },
  },
];

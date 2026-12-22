import {
  FALL,
  LADDER_SPEED,
  LOWER_FLOOR,
  lowestFloor,
  OPENINGS,
  PLAYER_CENTER_Y,
  SPRINT_SPEED,
  STAIRS,
  STAIRWELL,
  UPPER_FLOOR,
  WALK_SPEED,
  type OpeningId,
} from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { STILL, WalkSim, type Frame } from '../test/walk-sim';
import { Eyes } from './eyes';
import { restHeight } from './walker';

const NORTH = 0;
const SOUTH = Math.PI;
const EAST = -Math.PI / 2;
type Way = readonly (readonly [number, number])[];

/** From the generator hall up both flights to the gallery. */
const STAIRS_UP: Way = [
  [33.5, -6.5],
  [36, -6.5],
  [43, -6.5],
  [43, -3.5],
  [36, -3.5],
  [33.6, -3.5],
];
const STAIRS_DOWN: Way = [...STAIRS_UP].reverse();

const mean = (list: number[]) => list.reduce((sum, n) => sum + n, 0) / list.length;
const ON_FLIGHTS = (f: Frame) =>
  f.at.x > STAIRWELL.startX + 0.6 && f.at.x < STAIRWELL.endX - 0.5 && f.at.z < -2;

describe.each([30, 60, 144])('the stairs at %i frames a second', (fps) => {
  it.each([
    ['walking', false],
    ['sprinting', true],
  ])('are smooth %s up and down', (_name, sprint) => {
    const top = sprint ? SPRINT_SPEED : WALK_SPEED;
    for (const [way, start, end, share] of [
      [STAIRS_UP, [32.5, 0, -6.5], UPPER_FLOOR, STAIRS.upSpeed],
      [STAIRS_DOWN, [33.6, UPPER_FLOOR, -3.5], 0, 1],
    ] as const) {
      const sim = new WalkSim(start, fps);
      sim.go(way, { sprint });
      expect(sim.feet).toBeCloseTo(end, 1);
      expect(sim.refused).toEqual([]);
      // Both feet on the ground all the way, and exactly on it: no hops, no sinking.
      expect(sim.frames.filter((f) => f.state === 'fall' || f.state === 'jump')).toEqual([]);
      for (const { at, feet } of sim.frames) {
        expect(Math.abs(feet - restHeight(at.x, at.z, feet)!)).toBeLessThan(fps < 60 ? 0.05 : 0.03);
      }
      const flights = sim.frames.filter(ON_FLIGHTS);
      expect(mean(flights.map((f) => f.speed)) / (top * share)).toBeGreaterThan(0.97);
      expect(mean(flights.map((f) => f.speed)) / (top * share)).toBeLessThan(1.04);
      for (const { speed } of flights) expect(speed).toBeGreaterThan(top * share * 0.9);
    }
  });

  it('keep the view calm where floor and slope meet', () => {
    for (const [way, start] of [
      [STAIRS_UP, [32.5, 0, -6.5]],
      [STAIRS_DOWN, [33.6, UPPER_FLOOR, -3.5]],
    ] as const) {
      const sim = new WalkSim(start, fps);
      sim.go(way, { sprint: true });
      const eyes = new Eyes();
      const heights = sim.frames.map(({ at }) => at.y + eyes.step(1 / fps, at.y, true));
      /** The hardest jerk (m/s²) up or down. */
      const jerk = (list: number[]) =>
        Math.max(...list.slice(2).map((y, i) => Math.abs(y - 2 * list[i + 1]! + list[i]!))) *
        fps ** 2;
      const lag = heights.map((y, i) => Math.abs(y - sim.frames[i]!.at.y));
      // (Without the smoothing up to 540, and more at every higher frame rate.)
      expect(jerk(heights)).toBeLessThan(75);
      expect(Math.max(...lag)).toBeLessThan(0.18);
      expect(lag.at(-1)).toBeLessThan(0.02);
    }
  });

  it('do not let anyone slide who stands still', () => {
    for (const [x, feet, z] of [
      [39, 1.2, -6.5],
      [38, 4.6, -3.2],
      [41.1, 2.5, -6.5],
      [37.3, 0.1, -7.4],
    ] as const) {
      const sim = new WalkSim([x, feet, z], fps);
      const before = sim.at;
      sim.wait(2);
      const { at } = sim;
      expect(Math.hypot(at.x - before.x, at.y - before.y, at.z - before.z)).toBeLessThan(0.002);
    }
  });
});

describe('the stairs', () => {
  it('are slower with full hands, both ways', () => {
    const sim = new WalkSim([32.5, 0, -6.5]);
    sim.heavy = true;
    sim.go(STAIRS_UP, { sprint: true });
    const up = mean(sim.frames.filter(ON_FLIGHTS).map((f) => f.speed));
    expect(up / (WALK_SPEED * STAIRS.upSpeed * STAIRS.heavySpeed)).toBeCloseTo(1, 1);
    sim.frames.length = 0;
    sim.go(STAIRS_DOWN);
    const down = mean(sim.frames.filter(ON_FLIGHTS).map((f) => f.speed));
    expect(down / (WALK_SPEED * STAIRS.heavySpeed)).toBeCloseTo(1, 1);
    expect(sim.refused).toEqual([]);
  });

  it('can be crossed, and walls and railings only slow people down', () => {
    // Along the wall and the railing, at every angle.
    for (const slant of [-1, -0.6, -0.25, 0.25, 0.6, 1]) {
      const up = new WalkSim([36, 0, -6.5]);
      up.wait(6, { ...STILL, ahead: 1, yaw: EAST + slant });
      expect(up.at.x, `up at ${slant}`).toBeGreaterThan(44);
      const down = new WalkSim([43, STAIRWELL.landing, -6.5]);
      down.wait(6, { ...STILL, ahead: 1, yaw: -EAST + slant });
      expect(down.at.x, `down at ${slant}`).toBeLessThan(36);
      expect([...up.refused, ...down.refused]).toEqual([]);
    }
  });
});

describe('the ladder', () => {
  it('takes whoever walks over the edge, down to the hatch and into the pump office', () => {
    const sim = new WalkSim([21, UPPER_FLOOR, 22]);
    sim.wait(8, { ...STILL, ahead: 1, sprint: true, yaw: SOUTH });
    expect(sim.room).toBe('pumpoffice');
    expect(sim.feet).toBeCloseTo(LOWER_FLOOR, 1);
    expect(sim.refused).toEqual([]);
    const climbing = sim.frames.filter((f) => f.state === 'climb');
    const middle = climbing.filter((f) => f.feet > 0 && f.feet < 4);
    expect(mean(middle.map((f) => -f.rise))).toBeCloseTo(LADDER_SPEED, 1);
    expect(sim.walker.limping).toBe(false);
  });

  it('is climbed by walking against it, and left at the top', () => {
    const sim = new WalkSim([21.2, LOWER_FLOOR, 28]);
    sim.wait(9, { ...STILL, ahead: 1, sprint: true, yaw: NORTH });
    expect(sim.feet).toBeCloseTo(UPPER_FLOOR, 1);
    expect(sim.at.z).toBeLessThan(22);
    expect(sim.refused).toEqual([]);
    const middle = sim.frames.filter((f) => f.state === 'climb' && f.feet > 0 && f.feet < 4);
    expect(mean(middle.map((f) => f.rise))).toBeCloseTo(LADDER_SPEED, 1);
  });

  it('holds whoever stops, and lets go of whoever jumps', () => {
    const sim = new WalkSim([21, UPPER_FLOOR, 24.2]);
    sim.wait(2, { ...STILL, ahead: 1, yaw: SOUTH });
    expect(sim.walker.state).toBe('climb');
    const { feet } = sim;
    sim.wait(1.5);
    expect(sim.feet).toBeCloseTo(feet, 2);
    sim.wait(0.1, { ...STILL, jump: true });
    expect(sim.walker.state).not.toBe('climb');
    sim.wait(2);
    expect(sim.feet).toBeCloseTo(LOWER_FLOOR, 1);
    expect(sim.refused).toEqual([]);
  });

  it('stops whoever has full hands at the edge, but not below', () => {
    const sim = new WalkSim([21, UPPER_FLOOR, 22]);
    sim.heavy = true;
    sim.wait(1.5, { ...STILL, ahead: 1, yaw: SOUTH });
    expect(sim.walker.handsFull).toBe(true);
    // Not with a jump either.
    for (let i = 0; i < 4; i++) {
      sim.wait(0.1, { ...STILL, ahead: 1, jump: true, yaw: SOUTH });
      sim.wait(0.6, { ...STILL, ahead: 1, yaw: SOUTH });
    }
    expect(sim.feet).toBeCloseTo(UPPER_FLOOR, 1);
    expect(sim.at.z).toBeLessThan(24.6);
    sim.wait(1, { ...STILL, ahead: 1, yaw: NORTH });
    expect(sim.at.z).toBeLessThan(22);
    const below = new WalkSim([21, LOWER_FLOOR, 28]);
    below.heavy = true;
    below.wait(3, { ...STILL, ahead: 1, yaw: NORTH });
    expect(below.feet).toBeCloseTo(LOWER_FLOOR, 1);
    expect([...sim.refused, ...below.refused]).toEqual([]);
  });

  it('is the way out of the flooded shaft', () => {
    const sim = new WalkSim([21, LOWER_FLOOR, 25.2]);
    sim.water = 0.42;
    sim.wait(3);
    expect(sim.walker.floating).toBe(true);
    sim.wait(7, { ...STILL, ahead: 1, yaw: NORTH });
    expect(sim.feet).toBeCloseTo(UPPER_FLOOR, 1);
    // And down again until the water carries them.
    sim.go([[21, 24.2]]);
    sim.wait(5, { ...STILL, ahead: 1, yaw: SOUTH });
    expect(sim.walker.floating).toBe(true);
    expect(sim.refused).toEqual([]);
  });
});

describe('falling', () => {
  /** Runs at the railing of the gallery and jumps. */
  function leap(sprint: boolean, from: number) {
    const sim = new WalkSim([34, UPPER_FLOOR, 0]);
    const input = { ...STILL, ahead: 1, sprint, yaw: -EAST };
    while (sim.at.x > from) sim.step(input);
    sim.step({ ...input, jump: true });
    for (let i = 0; i < 90 && sim.feet > 0.1; i++) sim.step(input);
    return sim;
  }

  it('over the railing takes a jump, hurts, and leaves a limp', () => {
    const tries = [33, 33.15, 33.3, 33.45].flatMap((from) => [leap(true, from), leap(false, from)]);
    const over = tries.filter((sim) => sim.feet < 1);
    expect(over.length).toBeGreaterThan(3);
    for (const sim of tries) expect(sim.refused).toEqual([]);
    for (const sim of over) {
      expect(sim.room).toBe('generator');
      sim.wait(0.1);
      expect(sim.walker.limping).toBe(true);
      sim.frames.length = 0;
      sim.wait(1.2, { ...STILL, ahead: 1, sprint: true, yaw: SOUTH });
      expect(sim.frames.at(-1)!.speed).toBeCloseTo(WALK_SPEED * FALL.limpFactor, 1);
      expect(sim.frames.at(-1)!.state).toBe('walk');
      sim.wait(3, { ...STILL });
      expect(sim.walker.limping).toBe(false);
      sim.wait(0.8, { ...STILL, ahead: 1, sprint: true, yaw: NORTH });
      expect(sim.walker.sprinting).toBe(true);
      expect(sim.refused).toEqual([]);
    }
  });

  it('nobody walks through the railing', () => {
    const sim = new WalkSim([34, UPPER_FLOOR, 0]);
    sim.wait(3, { ...STILL, ahead: 1, sprint: true, yaw: -EAST });
    expect(sim.feet).toBeCloseTo(UPPER_FLOOR, 1);
  });

  it('from the half landing does no harm', () => {
    // Over the railing between the flights, from as high as the landing.
    const sim = new WalkSim([40.6, 2.9, -4.4]);
    for (let i = 0; i < 4 && sim.at.z > -5.4; i++) {
      sim.wait(0.5, { ...STILL, ahead: 1, jump: true, yaw: NORTH });
      sim.wait(0.3, { ...STILL, ahead: 1, yaw: NORTH });
    }
    expect(sim.walker.limping).toBe(false);
    expect(sim.refused).toEqual([]);
  });
});

describe('the building', () => {
  const openings = (Object.entries(OPENINGS) as [OpeningId, (typeof OPENINGS)[OpeningId]][]).filter(
    ([id]) => id !== 'exit', // its door is not part of the simulation
  );

  it.each(openings)('lets people through the opening %s, also along its edge', (_id, o) => {
    const alongX = o.axis === 'x';
    for (const way of [1, -1]) {
      for (const aside of [-0.5, 0, 0.5]) {
        const off = aside * Math.min(o.width - 0.85, 1.8);
        const place = (along: number): [number, number] =>
          alongX ? [o.x + along * way, o.z + off] : [o.x + off, o.z + along * way];
        // Not from the middle of the ladder.
        const near = _id === 'hatch' ? 0.75 : 1.1;
        const [x, z] = place(-near);
        const sim = new WalkSim([x, o.y, z]);
        sim.go([place(near)]);
        expect(sim.refused).toEqual([]);
        expect(sim.feet).toBeCloseTo(o.y, 1);
      }
    }
  });

  it('has no hole and no trap, whatever people do', () => {
    let seed = 7;
    const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
    const starts: [number, number, number][] = [
      [34, UPPER_FLOOR, 0],
      [20.4, UPPER_FLOOR, -3],
      [27, UPPER_FLOOR, 6.6],
      [36, 0, -6.5],
      [43, STAIRWELL.landing, -5],
      [36, UPPER_FLOOR, -3.5],
      [38, UPPER_FLOOR, 4],
      [43.5, UPPER_FLOOR, 10],
      [22, UPPER_FLOOR, 15],
      [32, UPPER_FLOOR, 16.5],
      [21, UPPER_FLOOR, 22],
      [21, LOWER_FLOOR, 25.2],
      [18, LOWER_FLOOR, 28.5],
      [12, LOWER_FLOOR, 33.5],
      [7.6, LOWER_FLOOR, 31],
      [33, 0, 2],
    ];
    for (const start of starts) {
      const sim = new WalkSim(start);
      sim.water = random() < 0.4 ? -1.9 + random() * 2.3 : -10;
      const seen: [number, number][] = [];
      for (let k = 0; k < 14; k++) {
        const input = {
          ahead: random() < 0.85 ? 1 : -1,
          aside: random() < 0.3 ? Math.sign(random() - 0.5) : 0,
          sprint: random() < 0.5,
          jump: random() < 0.35,
          yaw: random() * Math.PI * 2,
        };
        const from = sim.at;
        sim.wait(0.4, input);
        sim.wait(0.5 + random() * 0.6, { ...input, jump: false });
        seen.push([from.x, from.z]);
        const { at } = sim;
        const label = `from ${start.join(', ')}: ${[at.x, at.y, at.z].map((n) => n.toFixed(2)).join(', ')}`;
        expect(sim.room, label).not.toBeNull();
        expect(at.y - PLAYER_CENTER_Y, label).toBeGreaterThan(lowestFloor(at.x, at.z, 0.4)! - 0.05);
        expect(sim.refused, label).toEqual([]);
      }
      const spread = Math.max(...seen.map(([x, z]) => Math.hypot(x - start[0], z - start[2])));
      expect(spread, `stuck at ${start.join(', ')}`).toBeGreaterThan(1);
    }
  });
});

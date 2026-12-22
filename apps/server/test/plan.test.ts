import { DOCUMENT_SPOTS, ROUND_SECONDS_CHOICES, type Machine } from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import {
  createPlan,
  nextPlan,
  planProblems,
  planSeconds,
  type RoundPlan,
} from '../src/game/plan.js';
import { solveButton, solveCooling, solveFuel, solveManual } from '../src/game/puzzles/manual.js';
import { pairs, rowsSolved, touch } from '../src/game/puzzles/relays.js';
import { solvePassword } from '../src/game/puzzles/shift.js';

const plans = Array.from({ length: 1500 }, (_, i) => createPlan(i * 7919));
const kinds = (of: (plan: RoundPlan) => string | number) => new Set(plans.map(of)).size;

describe('puzzle A: manual and machine', () => {
  const machine: Machine = {
    cables: ['red', 'blue', 'red', 'yellow', 'black'],
    serial: '7352',
    temperature: 74,
  };

  it('solves the example the owner approved', () => {
    expect(
      solveManual(
        {
          fuel: { kind: 'count', color: 'red', add: 1 },
          cooling: { kind: 'above', degrees: 60 },
          button: { kind: 'parity', a: 'yellow', b: 'black' },
        },
        machine,
      ),
    ).toEqual({ fuel: 3, cooling: true, button: 'red' });
  });

  it('reads every rule the way the manual words it', () => {
    expect(solveFuel({ kind: 'digit', place: 'last' }, machine)).toBe(2);
    expect(solveFuel({ kind: 'position', color: 'yellow' }, machine)).toBe(4);
    expect(solveFuel({ kind: 'tens', minus: 2 }, machine)).toBe(5);
    expect(solveCooling({ kind: 'cable', color: 'white' }, machine)).toBe(false);
    expect(solveCooling({ kind: 'digits' }, machine)).toBe(true);
    expect(solveCooling({ kind: 'ends' }, machine)).toBe(false);
    expect(solveButton({ kind: 'parity', a: 'black', b: 'red' }, machine)).toBe('green');
    expect(solveButton({ kind: 'compare', a: 'blue', b: 'red' }, machine)).toBe('white');
    expect(solveButton({ kind: 'middle' }, machine)).toBe('red');
    expect(solveButton({ kind: 'bands' }, machine)).toBe('red');
  });
});

describe('puzzle B: the neighbours', () => {
  const wall = [...Array(16).keys()];
  it('counts side by side and above, never diagonally or round the edge', () => {
    expect(touch(wall, 0, 1)).toBe(true);
    expect(touch(wall, 1, 5)).toBe(true);
    expect(touch(wall, 0, 5)).toBe(false);
    expect(touch(wall, 3, 4)).toBe(false);
    expect(touch(wall, 3, 99)).toBe(false);
  });
  it('accepts exactly one of all the possible answers', () => {
    const { wall: w, rows } = plans[0]!.setup;
    const options = rows.map((row) =>
      row.flatMap((a, i) => row.slice(i + 1).map((b): [number, number] => [a, b])),
    );
    let right = 0;
    for (const a of options[0]!)
      for (const b of options[1]!)
        for (const c of options[2]!) if (rowsSolved(w, rows, [a, b, c])) right++;
    expect(right).toBe(1);
    // The cables work in both directions.
    const answer = rows.map((row) => pairs(w, row)[0]!.toReversed() as [number, number]);
    expect(rowsSolved(w, rows, answer)).toBe(true);
  });
});

describe('puzzle C: the password', () => {
  it('solves the example the owner approved, and tells the two Kodras apart', () => {
    const lockers = [
      { number: 14, name: 'A. KODRA' },
      { number: 27, name: 'E. KODRA' },
      { number: 31, name: 'B. DERVISHI' },
    ];
    const board = [
      { name: 'A. KODRA', since: 2009 },
      { name: 'E. KODRA', since: 2011 },
      { name: 'B. DERVISHI', since: 2015 },
    ];
    const solve = (hint: Parameters<typeof solvePassword>[1]) =>
      solvePassword('ELIRA KODRA', hint, 'B. DERVISHI', lockers, board);
    expect(solve('lockerYear')).toEqual(['272011']);
    expect(solve('yearLocker')).toEqual(['201127']);
    expect(solve('colleague')).toEqual(['312011']);
  });
});

describe('plans', () => {
  it('can all be completed, with one answer each, even with the worker dead', () => {
    for (const plan of plans) {
      expect(planProblems(plan, Math.min(...ROUND_SECONDS_CHOICES)), `seed ${plan.seed}`).toEqual(
        [],
      );
      expect(plan.password).toMatch(/^\d{6}$/);
      expect(plan.files).toHaveLength(7);
    }
    expect(Math.max(...plans.map(planSeconds))).toBeLessThan(270);
  });

  it('are found out when they cannot be completed', () => {
    const plan = createPlan(5);
    const broken = (change: (p: RoundPlan) => void) => {
      const copy = { ...structuredClone({ ...plan, random: null }), random: plan.random };
      change(copy);
      return planProblems(copy, 480);
    };
    expect(broken((p) => (p.password = '000000'))).toEqual(['password']);
    expect(broken((p) => (p.setup.rows[0] = [...p.setup.wall.slice(0, 4)]))).toEqual(['rows']);
    expect(broken((p) => (p.settings.fuel = 9))).toEqual(['manual']);
    expect(broken((p) => (p.files = []))).toEqual(['range']);
    expect(broken((p) => (p.pressure.start = p.pressure.low + 1))).toEqual(['pressure']);
    expect(planProblems(plan, 300)).toEqual([]);
  });

  it('come out the same for the same seed, and very different for others', () => {
    const strip = ({ random: _, ...rest }: RoundPlan) => rest;
    expect(strip(createPlan(77))).toEqual(strip(createPlan(77)));
    expect(kinds((p) => p.setup.start)).toBe(2);
    expect(kinds((p) => p.manual.fuel.kind + p.manual.cooling.kind + p.manual.button.kind)).toBe(
      64,
    );
    expect(kinds((p) => p.fuseSpot)).toBe(6);
    expect(kinds((p) => p.setup.worker.spot)).toBe(6);
    expect(kinds((p) => p.password)).toBeGreaterThan(400);
    expect(kinds((p) => JSON.stringify(p.setup.wall))).toBe(plans.length);
    for (const p of plans.filter((q) => q.setup.start === 'manual')) {
      expect(DOCUMENT_SPOTS[p.documentSpot]!.room).not.toBe('office');
    }
  });

  it('do not repeat the last rounds', () => {
    let seed = 0;
    const recent: RoundPlan[] = [];
    for (let round = 0; round < 60; round++) {
      const plan = nextPlan(() => seed++, 480, recent);
      const last = recent.at(-1);
      if (last) {
        expect(plan.fuseSpot).not.toBe(last.fuseSpot);
        expect(plan.documentSpot).not.toBe(last.documentSpot);
        expect(plan.setup.worker.spot).not.toBe(last.setup.worker.spot);
      }
      recent.push(plan);
      if (recent.length > 4) recent.shift();
    }
  });
});

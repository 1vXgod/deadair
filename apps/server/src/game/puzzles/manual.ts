import {
  CABLE_COLORS,
  FUEL_MAX,
  type ButtonColor,
  type ButtonRule,
  type CableColor,
  type CoolingRule,
  type FuelRule,
  type Machine,
  type Manual,
} from '@deadair/shared';
import { between, pick, shuffled, type Random } from '../random.js';

/** Puzzle A: what the machine shows plus the rules of the manual make exactly one setting. */
export interface StartSettings {
  fuel: number;
  cooling: boolean;
  button: ButtonColor;
}

const count = (machine: Machine, color: CableColor) =>
  machine.cables.filter((c) => c === color).length;
const digit = (machine: Machine, place: 'first' | 'last') =>
  Number(place === 'first' ? machine.serial[0] : machine.serial.at(-1));

export function solveFuel(rule: FuelRule, machine: Machine): number {
  switch (rule.kind) {
    case 'count':
      return count(machine, rule.color) + rule.add;
    case 'digit':
      return digit(machine, rule.place);
    case 'position':
      return count(machine, rule.color) === 1 ? machine.cables.indexOf(rule.color) + 1 : 0;
    case 'tens':
      return Math.floor(machine.temperature / 10) - rule.minus;
  }
}

export function solveCooling(rule: CoolingRule, machine: Machine): boolean {
  switch (rule.kind) {
    case 'above':
      return machine.temperature > rule.degrees;
    case 'cable':
      return machine.cables.includes(rule.color);
    case 'digits':
      return digit(machine, 'first') > digit(machine, 'last');
    case 'ends':
      return machine.cables[0] === machine.cables.at(-1);
  }
}

export function solveButton(rule: ButtonRule, machine: Machine): ButtonColor {
  switch (rule.kind) {
    case 'parity': {
      const { cables } = machine;
      const touching = cables.some((c, i) => {
        const next = cables[i + 1];
        return (c === rule.a && next === rule.b) || (c === rule.b && next === rule.a);
      });
      if (touching) return 'red';
      return digit(machine, 'last') % 2 === 0 ? 'green' : 'white';
    }
    case 'compare': {
      const more = count(machine, rule.a) - count(machine, rule.b);
      return more > 0 ? 'green' : more < 0 ? 'white' : 'red';
    }
    case 'middle': {
      const middle = machine.cables[2];
      return middle === 'yellow'
        ? 'green'
        : middle === 'red' || middle === 'blue'
          ? 'red'
          : 'white';
    }
    case 'bands':
      return machine.temperature < 50 ? 'green' : machine.temperature < 70 ? 'white' : 'red';
  }
}

export const solveManual = (manual: Manual, machine: Machine): StartSettings => ({
  fuel: solveFuel(manual.fuel, machine),
  cooling: solveCooling(manual.cooling, machine),
  button: solveButton(manual.button, machine),
});

/** Is a rule clear for this machine: one answer, on the dial, and nothing on the edge? */
export function isClear({ fuel, cooling }: Manual, machine: Machine): boolean {
  const n = solveFuel(fuel, machine);
  if (!Number.isInteger(n) || n < 1 || n > FUEL_MAX) return false;
  if (cooling.kind === 'above' && Math.abs(machine.temperature - cooling.degrees) < 3) return false;
  return cooling.kind !== 'digits' || digit(machine, 'first') !== digit(machine, 'last');
}

export function createManual(random: Random): { machine: Machine; manual: Manual } {
  const [a, b] = shuffled(random, CABLE_COLORS) as [CableColor, CableColor];
  const color = pick(random, CABLE_COLORS);
  const fuel: FuelRule = pick<() => FuelRule>(random, [
    () => ({ kind: 'count', color, add: between(random, 1, 3) }),
    () => ({ kind: 'digit', place: pick(random, ['first', 'last'] as const) }),
    () => ({ kind: 'position', color }),
    () => ({ kind: 'tens', minus: between(random, 1, 3) }),
  ])();
  const cooling: CoolingRule = pick<() => CoolingRule>(random, [
    () => ({ kind: 'above', degrees: 5 * between(random, 10, 14) }),
    () => ({ kind: 'cable', color: pick(random, CABLE_COLORS) }),
    () => ({ kind: 'digits' }),
    () => ({ kind: 'ends' }),
  ])();
  const button: ButtonRule = pick<() => ButtonRule>(random, [
    () => ({ kind: 'parity', a, b }),
    () => ({ kind: 'compare', a, b }),
    () => ({ kind: 'middle' }),
    () => ({ kind: 'bands' }),
  ])();
  const manual = { fuel, cooling, button };
  for (;;) {
    const machine: Machine = {
      cables: Array.from({ length: 5 }, () => pick(random, CABLE_COLORS)),
      serial: Array.from({ length: 4 }, () => between(random, 1, 9)).join(''),
      temperature: between(random, 35, 89),
    };
    // At least three colours, so that the machine is worth describing.
    if (new Set(machine.cables).size >= 3 && isClear(manual, machine)) return { machine, manual };
  }
}

import {
  PRESSURE,
  WALL_SIZE,
  type ButtonColor,
  type CableColor,
  type Machine,
  type Manual,
  type RoundSetup,
  type ScreenPayload,
} from '../packages/shared/src/index.js';

/**
 * Works out the answers from what players can see and read, without the server's own solvers: a
 * second opinion on whether the puzzles say what they mean.
 */

/** The manual, applied to the machine. */
export function readManual(
  { fuel, cooling, button }: Manual,
  { cables, serial, temperature }: Machine,
) {
  const many = (color: CableColor) => cables.filter((c) => c === color).length;
  const [first, last] = [Number(serial[0]), Number(serial[3])];
  const valve = {
    count: () => fuel.kind === 'count' && many(fuel.color) + fuel.add,
    digit: () => fuel.kind === 'digit' && (fuel.place === 'first' ? first : last),
    position: () => fuel.kind === 'position' && cables.indexOf(fuel.color) + 1,
    tens: () => fuel.kind === 'tens' && Number(String(temperature)[0]) - fuel.minus,
  }[fuel.kind]();
  const cold = {
    above: () => cooling.kind === 'above' && temperature > cooling.degrees,
    cable: () => cooling.kind === 'cable' && many(cooling.color) > 0,
    digits: () => first > last,
    ends: () => cables[0] === cables[4],
  }[cooling.kind]();
  const press = (): ButtonColor => {
    if (button.kind === 'parity') {
      const row = cables.join(' ');
      const { a, b } = button;
      if (row.includes(`${a} ${b}`) || row.includes(`${b} ${a}`)) return 'red';
      return [0, 2, 4, 6, 8].includes(last) ? 'green' : 'white';
    }
    if (button.kind === 'compare') {
      const [a, b] = [many(button.a), many(button.b)];
      return a > b ? 'green' : b > a ? 'white' : 'red';
    }
    if (button.kind === 'middle') {
      const colors: Record<CableColor, ButtonColor> = {
        ...{ yellow: 'green', red: 'red', blue: 'red', black: 'white', white: 'white' },
      };
      return colors[cables[2]!];
    }
    return temperature >= 70 ? 'red' : temperature >= 50 ? 'white' : 'green';
  };
  return { fuel: Number(valve), cooling: cold, button: press() };
}

/** For every row of the relay board: two symbols that touch on the wall, and two that don't. */
export function readWall({ wall, rows }: Pick<RoundSetup, 'wall' | 'rows'>) {
  const next = (a: number, b: number) => {
    const [i, k] = [wall.indexOf(a), wall.indexOf(b)].sort((p, q) => p - q) as [number, number];
    return k - i === WALL_SIZE || (k - i === 1 && k % WALL_SIZE !== 0);
  };
  return rows.map((row) => {
    const all = row.flatMap((a, i) => row.slice(i + 1).map((b) => [a, b] as [number, number]));
    const right = all.filter(([a, b]) => next(a, b));
    if (right.length !== 1) throw new Error(`${right.length} pairs touch in ${row.join()}`);
    return { right: right[0]!, wrong: all.find(([a, b]) => !next(a, b))! };
  });
}

/** The password: the login screen, the lockers and the staff board together. */
export function readPassword(
  screen: Extract<ScreenPayload, { mode: 'login' }>,
  { lockers, staff }: Pick<RoundSetup, 'lockers' | 'staff'>,
): string {
  const [first, last] = screen.user.split(' ') as [string, string];
  const me = `${first[0]}. ${last}`;
  const year = staff.find((s) => s.name === me)!.since;
  const locker = (name: string) => lockers.find((l) => l.name === name)!.number;
  const { kind, colleague } = screen.hint;
  if (kind === 'yearLocker') return `${year}${locker(me)}`;
  return `${locker(kind === 'colleague' ? colleague : me)}${year}`;
}

/** The range for the pressure, if this email is the one with it. */
export function readRange(body: string): [low: number, high: number] | null {
  const numbers = [...body.matchAll(/\b\d{2}\b/g)].map(([n]) => Number(n));
  const [low, high] = [Math.min(...numbers), Math.max(...numbers)];
  return high - low === PRESSURE.width ? [low, high] : null;
}

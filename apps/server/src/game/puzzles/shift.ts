import {
  DEPARTMENTS,
  HINT_KINDS,
  LOCKER_SPOTS,
  type HintKind,
  type StaffMember,
} from '@deadair/shared';
import { between, pick, shuffled, type Random } from '../random.js';

/** Puzzle C: who worked here, whose computer it is, and what the password is made of. */
export interface Shift {
  staff: StaffMember[];
  lockers: { number: number; name: string | null }[];
  /** The computer belongs to staff[owner]. */
  owner: number;
  /** "ELIRA KODRA": the full first name, which the lockers don't have. */
  user: string;
  hint: HintKind;
  /** Whose locker the hint `colleague` means. */
  colleague: number;
}

const FIRST_NAMES = {
  A: ['ARTA', 'AGIM'],
  B: ['BESA', 'BLERIM'],
  D: ['DRITA', 'DARDAN'],
  E: ['ELIRA', 'ENDRIT'],
  G: ['GENTA', 'GENC'],
  L: ['LIRA', 'LULZIM'],
  M: ['MIRA', 'MENTOR'],
  V: ['VERA', 'VALON'],
} as const;
type Initial = keyof typeof FIRST_NAMES;
const LAST_NAMES = [
  ...['KODRA', 'DERVISHI', 'HOXHA', 'SHEHU', 'BERISHA'],
  ...['GJONI', 'LESHI', 'MARKU', 'PRIFTI', 'ZEKA'],
];

export function createShift(random: Random): Shift {
  const initials = shuffled(random, Object.keys(FIRST_NAMES) as Initial[]);
  const [family, other] = shuffled(random, LAST_NAMES) as [string, string];
  // Two of them share a last name, so the first name matters.
  const names = [
    `${initials[0]!}. ${family}`,
    `${initials[1]!}. ${family}`,
    `${initials[2]!}. ${other}`,
  ];
  const numbers = shuffled(
    random,
    Array.from({ length: 40 }, (_, i) => i + 10),
  ).slice(0, LOCKER_SPOTS.length);
  const years = shuffled(
    random,
    Array.from({ length: 18 }, (_, i) => i + 2004),
  );
  const departments = shuffled(random, [...DEPARTMENTS, pick(random, DEPARTMENTS)]);
  const staff = names.map((name, i) => ({
    name,
    department: departments[i]!,
    since: years[i]!,
    locker: numbers[i]!,
  }));
  const owner = between(random, 0, 1);
  return {
    staff: shuffledStaff(random, staff, owner),
    lockers: numbers
      .map((number, i) => ({ number, name: names[i] ?? null }))
      .sort((a, b) => a.number - b.number),
    owner: 0,
    user: `${pick(random, FIRST_NAMES[initials[owner]!])} ${family}`,
    hint: pick(random, HINT_KINDS),
    colleague: between(random, 1, 2),
  };
}

/** The owner first, the others behind. The board on the wall has them by year. */
function shuffledStaff(random: Random, staff: StaffMember[], owner: number): StaffMember[] {
  return [
    staff[owner]!,
    ...shuffled(
      random,
      staff.filter((_, i) => i !== owner),
    ),
  ];
}

/** The password as a player works it out: from the screen, the lockers and the staff board. */
export function solvePassword(
  user: string,
  hint: HintKind,
  colleague: string,
  lockers: Shift['lockers'],
  board: readonly { name: string; since: number }[],
): string[] {
  const [first, last] = user.split(' ') as [string, string];
  const mine = board.filter((s) => s.name === `${first[0]}. ${last}`);
  return mine.flatMap(({ name, since }) => {
    const owner = hint === 'colleague' ? colleague : name;
    return lockers
      .filter((l) => l.name === owner)
      .map(({ number }) => (hint === 'yearLocker' ? `${since}${number}` : `${number}${since}`));
  });
}

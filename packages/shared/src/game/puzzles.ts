/**
 * What the tasks of a round look like. Everything in `RoundSetup` can be seen on the machines and
 * walls, so every client knows it. Rules, answers and the contents of the computer stay on the
 * server and are only sent to whoever stands in front of them.
 */
import type { Language } from '../constants.js';
import type { SwitchColor } from './layout.js';

// ---------------------------------------------------------------------------
// Task 1: cold start. A start-up sheet with four switches, or a machine and its manual.
// ---------------------------------------------------------------------------

export const START_KINDS = ['sheet', 'manual'] as const;
export type StartKind = (typeof START_KINDS)[number];

export const CABLE_COLORS = ['red', 'blue', 'yellow', 'black', 'white'] as const;
export type CableColor = (typeof CABLE_COLORS)[number];
export const BUTTON_COLORS = ['green', 'white', 'red'] as const;
export type ButtonColor = (typeof BUTTON_COLORS)[number];
/** Every colour that means something. Each has a symbol of its own as well. */
export type PuzzleColor = SwitchColor | CableColor | ButtonColor;

/** What the generator shows. */
export interface Machine {
  /** From left to right. */
  cables: CableColor[];
  /** Four digits. */
  serial: string;
  /** Degrees Celsius. */
  temperature: number;
}

/** The fuel valve goes from 1 to this. */
export const FUEL_MAX = 6;

export type FuelRule =
  | { kind: 'count'; color: CableColor; add: number }
  | { kind: 'digit'; place: 'first' | 'last' }
  | { kind: 'position'; color: CableColor }
  | { kind: 'tens'; minus: number };
export type CoolingRule =
  | { kind: 'above'; degrees: number }
  | { kind: 'cable'; color: CableColor }
  | { kind: 'digits' }
  | { kind: 'ends' };
export type ButtonRule =
  | { kind: 'parity'; a: CableColor; b: CableColor }
  | { kind: 'compare'; a: CableColor; b: CableColor }
  | { kind: 'middle' }
  | { kind: 'bands' };
export interface Manual {
  fuel: FuelRule;
  cooling: CoolingRule;
  button: ButtonRule;
}

/** What hangs at the document spot, sent only to whoever reads it. */
export type DocumentPayload =
  { kind: 'sheet'; sequence: SwitchColor[] } | { kind: 'manual'; manual: Manual };

// ---------------------------------------------------------------------------
// Task 3: the relays
// ---------------------------------------------------------------------------

/** How many symbols there are to pick from. The client draws them by number. */
export const SYMBOL_COUNT = 24;
/** The wall is this many symbols wide and high. */
export const WALL_SIZE = 4;
export const RELAY_ROWS = 3;
export const RELAY_COLUMNS = 4;

// ---------------------------------------------------------------------------
// The computer and the people of the shift
// ---------------------------------------------------------------------------

export const DEPARTMENTS = ['pumps', 'electrical'] as const;
export type Department = (typeof DEPARTMENTS)[number];

export interface StaffMember {
  /** As on the locker: "E. KODRA". */
  name: string;
  department: Department;
  /** The year they started. */
  since: number;
  locker: number;
}

export const HINT_KINDS = ['lockerYear', 'yearLocker', 'colleague'] as const;
/** The password: my locker then my year, the other way round, or a colleague's locker first. */
export type HintKind = (typeof HINT_KINDS)[number];

/** Digits of the computer's password, and of the code lock at the shaft. */
export const PASSWORD_LENGTH = 6;
export const SHAFT_CODE_LENGTH = 4;

export type LocalText = Record<Language, string>;

/** The computer as whoever sits in front of it sees it right now. */
export type ScreenPayload = {
  /** This player has the keyboard; the others look over their shoulder. */
  mine: boolean;
} & (
  | {
      mode: 'login';
      user: string;
      hint: { kind: HintKind; colleague: string };
      typed: string;
      /** The last password was wrong. */
      wrong: boolean;
      /** Seconds until it takes another password, or 0. */
      locked: number;
    }
  | { mode: 'desktop'; files: ComputerFile[]; bin: boolean }
  | { mode: 'file'; title: LocalText; body: LocalText; bin: boolean }
);
export interface ComputerFile {
  id: number;
  title: LocalText;
  /** In the recycle bin. */
  deleted: boolean;
}

// ---------------------------------------------------------------------------
// The injured worker
// ---------------------------------------------------------------------------

export const WORKER_STATUSES = ['waiting', 'found', 'saved', 'dead'] as const;
export type WorkerStatus = (typeof WORKER_STATUSES)[number];

/** What the worker can say about a task. */
export const WORKER_TOPICS = ['pressure', 'fuel', 'password'] as const;
export type WorkerTopic = (typeof WORKER_TOPICS)[number];

/** Everything the worker says, by name; the client has the words. `cut`: dying before the end. */
export const SPEECH_LINES = [
  'hello',
  'pressure',
  'pressure.cut',
  'fuel',
  'fuel.cut',
  'password',
  'password.cut',
  'shaft',
  'shaft.cut',
  'thanks',
  'last',
] as const;
export type SpeechLine = (typeof SPEECH_LINES)[number];
export interface Speech {
  line: SpeechLine;
  vars: Record<string, string | number>;
}

// ---------------------------------------------------------------------------

/** What anybody can see in the building this round. */
export interface RoundSetup {
  start: StartKind;
  machine: Machine;
  /** Which of SYMBOL_WALL_SPOTS the wall is at, and its symbols row by row. */
  wallSpot: number;
  wall: number[];
  /** The rows of the relay board. */
  rows: number[][];
  /** The lockers from left to right; null has no name on it. */
  lockers: { number: number; name: string | null }[];
  staff: { name: string; department: Department; since: number }[];
  /** Which of WORKER_SPOTS, and what they do. */
  worker: { spot: number; name: string; department: Department };
}

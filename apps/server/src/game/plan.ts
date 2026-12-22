import {
  DOCUMENT_SPOTS,
  FUSE_SPOTS,
  INTERACT_POINTS,
  LOCKER_SPOTS,
  OPENINGS,
  PRESSURE,
  roomAt,
  SEQUENCE_LENGTH,
  SHAFT_CODE_LENGTH,
  SPAWN_POINTS,
  STAFF_BOARD,
  START_KINDS,
  SWITCH_COLORS,
  SYMBOL_WALL_SPOTS,
  travelSeconds,
  WALL_SIZE,
  walkingDistance,
  WORKER,
  WORKER_SPOTS,
  type Manual,
  type OpeningId,
  type Point3,
  type RoomId,
  type RoundSetup,
  type StartKind,
  type SwitchColor,
} from '@deadair/shared';
import { createFiles, type FileText } from './puzzles/files.js';
import { createManual, isClear, solveManual, type StartSettings } from './puzzles/manual.js';
import { createRows, createWall, pairs } from './puzzles/relays.js';
import { createShift, solvePassword, type Shift } from './puzzles/shift.js';
import { between, pick, seeded, type Random } from './random.js';

/**
 * Everything one round is made of, worked out before it starts. The same seed makes the same plan.
 * Only `setup` is for everybody's eyes; the rest stays on the server.
 */
export interface RoundPlan {
  seed: number;
  setup: RoundSetup;
  fuseSpot: number;
  documentSpot: number;
  /** Of the start-up sheet. */
  sequence: SwitchColor[];
  manual: Manual;
  settings: StartSettings;
  pressure: {
    low: number;
    high: number;
    /** Where the needle starts. */
    start: number;
    /** What turning to the right does to it. */
    right: 1 | -1;
  };
  shift: Shift;
  password: string;
  shaftCode: string;
  files: FileText[];
  /** Goes on where the plan ended: for whatever is left to chance during the round. */
  random: Random;
}

/** The manual never hangs in the sector of the machine it is about. */
const MANUAL_SPOTS = DOCUMENT_SPOTS.flatMap((s, i) => (s.room === 'office' ? [] : [i]));

/** Never the same switch twice in a row, so every press visibly moves another lever. */
function createSequence(random: Random): SwitchColor[] {
  const out: SwitchColor[] = [];
  while (out.length < SEQUENCE_LENGTH) {
    out.push(
      pick(
        random,
        SWITCH_COLORS.filter((c) => c !== out.at(-1)),
      ),
    );
  }
  return out;
}

export function createPlan(seed: number): RoundPlan {
  const random = seeded(seed);
  const start: StartKind = pick(random, START_KINDS);
  const { machine, manual } = createManual(random);
  const documentSpot =
    start === 'manual' ? pick(random, MANUAL_SPOTS) : between(random, 0, DOCUMENT_SPOTS.length - 1);
  const wall = createWall(random);
  const low = between(random, 25, 78);
  const high = low + PRESSURE.width;
  const starts = Array.from({ length: 91 }, (_, i) => i + 5).filter(
    (v) => v <= low - PRESSURE.startsOff || v >= high + PRESSURE.startsOff,
  );
  const shift = createShift(random);
  const shaftCode = Array.from({ length: SHAFT_CODE_LENGTH }, () => between(random, 0, 9)).join('');
  const injured = pick(random, shift.staff);
  const [password = ''] = solvePassword(
    shift.user,
    shift.hint,
    shift.staff[shift.colleague]!.name,
    shift.lockers,
    shift.staff,
  );
  return {
    seed,
    setup: {
      start,
      machine,
      wallSpot: between(random, 0, SYMBOL_WALL_SPOTS.length - 1),
      wall,
      rows: createRows(random, wall),
      lockers: shift.lockers,
      staff: [...shift.staff]
        .sort((a, b) => a.since - b.since)
        .map(({ name, department, since }) => ({ name, department, since })),
      worker: {
        spot: between(random, 0, WORKER_SPOTS.length - 1),
        name: injured.name,
        department: injured.department,
      },
    },
    fuseSpot: between(random, 0, FUSE_SPOTS.length - 1),
    documentSpot,
    sequence: createSequence(random),
    manual,
    settings: solveManual(manual, machine),
    pressure: { low, high, start: pick(random, starts), right: pick(random, [1, -1] as const) },
    shift,
    password,
    shaftCode,
    files: createFiles(random, { shift, range: [low, high], shaftCode }),
    random,
  };
}

// ---------------------------------------------------------------------------
// Proof that a round can be completed
// ---------------------------------------------------------------------------

/** Rooms that can be walked to while these ways are shut. */
export function openRooms(from: RoomId, shut: ReadonlySet<OpeningId>): Set<RoomId> {
  const seen = new Set([from]);
  for (const room of seen) {
    for (const [id, { rooms }] of Object.entries(OPENINGS)) {
      if (shut.has(id as OpeningId) || !rooms.includes(room)) continue;
      for (const next of rooms) seen.add(next);
    }
  }
  return seen;
}

interface Step {
  gives: string;
  /** Where one has to be able to go. */
  at: Point3[];
  needs: string[];
}

/** What has to be known or done for what. The injured worker is in none of it. */
function steps(plan: RoundPlan): Step[] {
  const at = INTERACT_POINTS;
  return [
    { gives: 'fuse', at: [FUSE_SPOTS[plan.fuseSpot]!, at['generator.fuse']], needs: [] },
    { gives: 'start', at: [DOCUMENT_SPOTS[plan.documentSpot]!], needs: [] },
    { gives: 'power', at: [at['generator.fuel']], needs: ['fuse', 'start'] },
    { gives: 'password', at: [STAFF_BOARD, LOCKER_SPOTS[0]!, at.computer], needs: [] },
    { gives: 'range', at: [at.computer], needs: ['power', 'password'] },
    { gives: 'pumps', at: [at['pump.valve'], at['pump.panel']], needs: ['power', 'range'] },
    { gives: 'relays', at: [SYMBOL_WALL_SPOTS[plan.setup.wallSpot]!, at.relays], needs: [] },
    { gives: 'exit', at: [at['exit.override']], needs: ['power', 'pumps', 'relays'] },
  ];
}

/** Where to stand for something on a wall: a step into the room. */
const front = (p: Point3 & { rotationY?: number }): Point3 => ({
  x: p.x + 0.6 * Math.sin(p.rotationY ?? 0) * (p.rotationY === undefined ? 0 : 1),
  y: p.y,
  z: p.z + (p.rotationY === undefined ? 0 : 0.6 * Math.cos(p.rotationY)),
});

function seconds(...way: (Point3 & { rotationY?: number })[]): number {
  let metres = 0;
  for (let i = 1; i < way.length; i++) {
    metres += walkingDistance(front(way[i - 1]!), front(way[i]!)) ?? Infinity;
  }
  return travelSeconds(metres);
}

/** Seconds to read, talk and work at each stop. */
const HANDLING = 20;

/** Seconds three players with radios need when all goes well but the clock was cut by a death. */
export function planSeconds(plan: RoundPlan): number {
  const at = INTERACT_POINTS;
  const spawn = { ...SPAWN_POINTS[0]!, y: 1 };
  const sheet = DOCUMENT_SPOTS[plan.documentSpot]!;
  const wall = SYMBOL_WALL_SPOTS[plan.setup.wallSpot]!;
  const carrier = seconds(spawn, FUSE_SPOTS[plan.fuseSpot]!, at['generator.fuse']) * 1.2;
  const reader = seconds(spawn, sheet) + HANDLING;
  const power = Math.max(carrier, reader) + HANDLING;
  const computer = Math.max(power, seconds(spawn, STAFF_BOARD, at.computer)) + 2 * HANDLING;
  const valve = Math.max(computer, power + seconds(sheet, at['pump.valve'])) + 1.5 * HANDLING;
  const relays =
    Math.max(power + seconds(at['generator.fuse'], at.relays), power + seconds(sheet, wall)) +
    2 * HANDLING;
  const done = Math.max(valve, relays) + seconds(at['pump.valve'], at['exit.override']);
  const lift = { x: 0, y: 1, z: -13 };
  return done + Math.max(seconds(at['exit.override'], lift), seconds(at.relays, lift));
}

/** Everything that is wrong with a plan; empty means the round can be completed. */
export function planProblems(plan: RoundPlan, roundSeconds: number): string[] {
  const problems: string[] = [];
  const { setup, manual, settings, pressure, shift } = plan;

  // One clear answer each, worked out again from what players can see.
  const again = solveManual(manual, setup.machine);
  if (!isClear(manual, setup.machine) || JSON.stringify(again) !== JSON.stringify(settings)) {
    problems.push('manual');
  }
  if (new Set(setup.wall).size !== WALL_SIZE ** 2) problems.push('wall');
  if (setup.rows.some((row) => pairs(setup.wall, row).length !== 1)) problems.push('rows');
  const passwords = solvePassword(
    shift.user,
    shift.hint,
    shift.staff[shift.colleague]!.name,
    setup.lockers,
    setup.staff,
  );
  if (passwords.length !== 1 || passwords[0] !== plan.password) problems.push('password');
  if (new Set(setup.lockers.map((l) => l.number)).size !== setup.lockers.length) {
    problems.push('lockers');
  }
  if (pressure.start >= pressure.low && pressure.start <= pressure.high) problems.push('pressure');
  const text = plan.files.map((f) => f.body.en).join('\n');
  if (!text.includes(String(pressure.low)) || !text.includes(String(pressure.high))) {
    problems.push('range');
  }

  // Nothing is locked behind its own answer: with the hatch shut and the worker dead.
  const rooms = openRooms('hall', new Set<OpeningId>(['hatch', 'exit']));
  const done = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const { gives, at, needs } of steps(plan)) {
      if (done.has(gives) || needs.some((n) => !done.has(n))) continue;
      const reachable = at.every((p) => {
        const room = roomAt(p, 0.4);
        return room !== null && rooms.has(room);
      });
      if (reachable) grew = Boolean(done.add(gives));
    }
  }
  if (!done.has('exit')) problems.push('locked');

  // Very short rounds are only for testing.
  if (roundSeconds >= 300 && planSeconds(plan) - WORKER.deadSeconds > roundSeconds) {
    problems.push('time');
  }
  return problems;
}

/** What players would notice as "the same again". */
const features = (plan: RoundPlan): string[] => [
  plan.setup.start,
  `fuse ${plan.fuseSpot}`,
  `sheet ${plan.documentSpot}`,
  `worker ${plan.setup.worker.spot}`,
  `wall ${plan.setup.wallSpot}`,
  plan.shift.hint,
];
const PLACES = /^(fuse|sheet|worker) /;

/** A plan that can be completed and isn't like one of the last few. */
export function nextPlan(
  seed: () => number,
  roundSeconds: number,
  recent: readonly RoundPlan[],
): RoundPlan {
  let fallback: RoundPlan | null = null;
  for (let attempt = 0; attempt < 200; attempt++) {
    const plan = createPlan(seed());
    if (planProblems(plan, roundSeconds).length > 0) continue;
    fallback ??= plan;
    const mine = features(plan);
    const alike = recent.some((old, i) => {
      const same = mine.filter((f) => features(old).includes(f));
      const last = i === recent.length - 1;
      return same.length >= 4 || (last && same.some((f) => PLACES.test(f)));
    });
    if (!alike) return plan;
  }
  if (!fallback) throw new Error('no round that can be completed');
  return fallback;
}

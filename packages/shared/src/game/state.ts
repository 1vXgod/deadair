import { z } from 'zod';
import { BOT_ORDERS } from './routes.js';
import {
  HOLD_IDS,
  INTERACTABLE_IDS,
  SWITCH_COLORS,
  type DoorId,
  type InteractableId,
  type Point3,
  type RoomId,
  type SwitchColor,
} from './layout.js';
import {
  BUTTON_COLORS,
  CABLE_COLORS,
  FUEL_MAX,
  PASSWORD_LENGTH,
  RELAY_ROWS,
  SHAFT_CODE_LENGTH,
  SYMBOL_COUNT,
  type ButtonColor,
  type DocumentPayload,
  type RoundSetup,
  type WorkerStatus,
  type WorkerTopic,
} from './puzzles.js';
import { ROUND_SECONDS_MAX, ROUND_SECONDS_MIN } from './balance.js';

// Enumerations travel as their index (uint8) in the synced room state.

export const GAME_PHASES = ['lobby', 'playing', 'won', 'lost'] as const;
export type GamePhase = (typeof GAME_PHASES)[number];

export const FUSE_STATUSES = ['world', 'carried', 'installed'] as const;
export type FuseStatus = (typeof FUSE_STATUSES)[number];

export const GENERATOR_STATUSES = ['noFuse', 'ready', 'starting', 'running', 'tripped'] as const;
export type GeneratorStatus = (typeof GENERATOR_STATUSES)[number];

export const PUMP_STATUSES = ['noPower', 'standby', 'running'] as const;
export type PumpStatus = (typeof PUMP_STATUSES)[number];

export const EXIT_STATUSES = ['locked', 'ready', 'open'] as const;
export type ExitStatus = (typeof EXIT_STATUSES)[number];

export const COMPUTER_STATUSES = ['off', 'login', 'open'] as const;
/** What can be seen on its screen from across the room. */
export type ComputerStatus = (typeof COMPUTER_STATUSES)[number];

export const MEDKIT_STATUSES = ['world', 'carried', 'used'] as const;
export type MedkitStatus = (typeof MEDKIT_STATUSES)[number];

export const DOOR_STATUSES = ['closed', 'open', 'locked'] as const;
export type DoorStatus = (typeof DOOR_STATUSES)[number];

/** The field of the synced state that holds each door. */
export const DOOR_FIELDS = {
  generator: 'doorGenerator',
  control: 'doorControl',
  pump: 'doorPump',
  switchroom: 'doorSwitchroom',
  office: 'doorOffice',
  pumpoffice: 'doorPumpoffice',
  hatch: 'doorHatch',
} as const satisfies Record<DoorId, string>;

/** Between rounds: everything shut, the hatch bolted. */
export const SHUT_DOORS: Readonly<Record<DoorId, DoorStatus>> = {
  generator: 'closed',
  control: 'closed',
  pump: 'closed',
  switchroom: 'closed',
  office: 'closed',
  pumpoffice: 'closed',
  hatch: 'locked',
};

export const LOSS_REASONS = ['none', 'time', 'flood'] as const;
export type LossReason = (typeof LOSS_REASONS)[number];

/** What every player carries that runs on a battery. */
export const DEVICES = ['radio', 'flashlight'] as const;
export type Device = (typeof DEVICES)[number];

/** A charging station: one device of one player at a time. */
export interface Station {
  /** Index into STATION_SPOTS. */
  spot: number;
  /** Session id of whoever is charging there, or ''. */
  user: string;
  /** Which of their devices is in it. */
  device: Device;
}

/** Everything about a round that every player may know. No rule and no answer is here. */
export interface GameView {
  phase: GamePhase;
  /** Learning alone: no clock, no flood, and a stand-in at the second switch. */
  practice: boolean;
  /** Players needed to start a round. */
  minPlayers: number;
  /** This server has bots for testing (never a public one). */
  botsAllowed: boolean;
  /** What the machines and walls look like this round. Null before the first one. */
  setup: RoundSetup | null;
  round: number;
  roundSeconds: number;
  /** In practice: seconds since the start. */
  timeLeft: number;
  /** 0 (dry) … 1 (lost to the flood). */
  water: number;
  fuse: FuseStatus;
  /** Session id of the carrier, or ''. */
  fuseHolder: string;
  fusePosition: Point3;
  documentSpot: number;
  generator: GeneratorStatus;
  /** Switches pressed so far in the current attempt. */
  generatorProgress: number;
  /** The fuel valve (1…6) and the cooling, when the round has a manual. */
  fuel: number;
  cooling: boolean;
  /** The breaker tripped: no power in the Power sector for a moment. */
  powerCut: boolean;
  pump: PumpStatus;
  valveEngaged: boolean;
  panelEngaged: boolean;
  /** How long both have been held, 0…1. */
  pumpProgress: number;
  /** Only one player is left: the lever at the valve wheel works. */
  solo: boolean;
  relays: boolean;
  /** The breaker is out: the board takes no cables for a moment. */
  relaysLocked: boolean;
  computer: ComputerStatus;
  worker: WorkerStatus;
  /** 0…1. */
  workerLife: number;
  /** They have been asked something: too late to save them. */
  workerAsked: boolean;
  /** They can still tell the code of the service shaft. */
  workerShaft: boolean;
  /** What they can help with. Null: every task they know is done. */
  workerTopic: WorkerTopic | null;
  medkit: MedkitStatus;
  /** Session id of the carrier, or ''. */
  medkitHolder: string;
  medkitPosition: Point3;
  exit: ExitStatus;
  doors: Record<DoorId, DoorStatus>;
  /** Session id of whoever is talking on the radio, or ''. */
  radioSpeaker: string;
  /** The charging stations of this round. */
  stations: Station[];
  lossReason: LossReason;
  /** Seconds the finished round lasted. */
  duration: number;
}

export const OBJECTIVES = ['power', 'relays', 'pumps', 'exit', 'evacuate'] as const;
export type Objective = (typeof OBJECTIVES)[number];

export function objectivesDone(
  view: Pick<GameView, 'generator' | 'relays' | 'pump' | 'exit' | 'phase'>,
): Record<Objective, boolean> {
  return {
    power: view.generator === 'running',
    relays: view.relays,
    pumps: view.pump === 'running',
    exit: view.exit === 'open',
    evacuate: view.phase === 'won',
  };
}

// ---------------------------------------------------------------------------
// Client → server
// ---------------------------------------------------------------------------

export const interactMessageSchema = z.strictObject({ target: z.enum(INTERACTABLE_IDS) });
export const emptyMessageSchema = z.strictObject({});
export const roundSettingsMessageSchema = z.strictObject({
  roundSeconds: z.int().min(ROUND_SECONDS_MIN).max(ROUND_SECONDS_MAX),
});
export const flashlightMessageSchema = z.strictObject({ on: z.boolean() });
/** The radio's talk key went down or up. */
export const radioMessageSchema = z.strictObject({ on: z.boolean() });
/** At a charging station: charge this device, not the other one. */
export const chargeMessageSchema = z.strictObject({ device: z.enum(DEVICES) });
export const startMessageSchema = z.strictObject({ practice: z.boolean().optional() });
/** Which control the player holds E on right now, or none. */
export const holdMessageSchema = z.strictObject({ target: z.enum(HOLD_IDS).nullable() });
const symbol = z
  .int()
  .min(0)
  .max(SYMBOL_COUNT - 1);
/** One cable per row, between two symbols. */
export const relaysMessageSchema = z.strictObject({
  picks: z.array(z.tuple([symbol, symbol])).length(RELAY_ROWS),
});
export const keypadMessageSchema = z.strictObject({
  code: z.string().regex(new RegExp(`^\\d{${SHAFT_CODE_LENGTH}}$`)),
});
export const computerMessageSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('leave') }),
  z.strictObject({
    action: z.literal('type'),
    text: z.string().regex(new RegExp(`^\\d{0,${PASSWORD_LENGTH}}$`)),
  }),
  z.strictObject({ action: z.literal('enter') }),
  z.strictObject({ action: z.literal('bin'), open: z.boolean() }),
  z.strictObject({ action: z.literal('open'), file: z.int().min(0).max(20) }),
  z.strictObject({ action: z.literal('close') }),
]);
export type ComputerAction = z.output<typeof computerMessageSchema>;
/** To the injured worker: a question, or the medkit. */
export const WORKER_ACTIONS = ['task', 'shaft', 'save'] as const;
export type WorkerAction = (typeof WORKER_ACTIONS)[number];
export const workerMessageSchema = z.strictObject({ action: z.enum(WORKER_ACTIONS) });
/** Development only. */
export const botMessageSchema = z.strictObject({ order: z.enum(BOT_ORDERS) });

// ---------------------------------------------------------------------------
// Server → client
// ---------------------------------------------------------------------------

/** Private feedback for the player who tried something. */
export const NOTICES = [
  'fuse.taken',
  'fuse.pickedUp',
  'generator.needsFuse',
  'generator.hasFuse',
  'generator.notCarrying',
  'generator.busy',
  'generator.locked',
  'pump.noPower',
  'pump.needPartner',
  'pump.running',
  'pump.lever',
  'pump.leverLocked',
  'pump.standIn',
  'relays.locked',
  'computer.noPower',
  'computer.cut',
  'keypad.wrong',
  'keypad.locked',
  'hands.full',
  'medkit.taken',
  'medkit.pickedUp',
  'worker.noMedkit',
  'worker.tooLate',
  'exit.systemsOffline',
  'exit.open',
  'door.locked',
  'hatch.bolted',
  'fall.hurt',
  'ladder.fullHands',
  'radio.busy',
  'radio.empty',
  'radio.recharged',
  'flashlight.empty',
  'flashlight.recharged',
] as const;
export type Notice = (typeof NOTICES)[number];

/** Public-address lines, heard and read by everyone. */
export const ANNOUNCEMENTS = [
  'round.start',
  'generator.tripped',
  'generator.starting',
  'power.restored',
  'pumps.restored',
  'pumps.burst',
  'pumps.stalled',
  'relays.done',
  'relays.wrong',
  'worker.saved',
  'worker.dead',
  'hint.fuse',
  'hint.sheet',
  'hint.manual',
  'hint.relays',
  'hint.computer',
  'hint.pumps',
  'hint.exit',
  'exit.unlocked',
  'time.120',
  'time.60',
  'time.30',
  'flood.50',
  'flood.75',
  'flood.90',
  'incident.tremor',
  'incident.blackout',
  'incident.steam',
  'incident.lockdown',
  'round.won',
  'round.lost.time',
  'round.lost.flood',
] as const;
export type Announcement = (typeof ANNOUNCEMENTS)[number];

export const INCIDENTS = ['tremor', 'blackout', 'steam', 'lockdown'] as const;
export type Incident = (typeof INCIDENTS)[number];

/** One-off things that happened in the world, for sound and animation. */
export type WorldEffect =
  | { kind: 'switch'; color: SwitchColor; by: string }
  | { kind: 'control'; at: InteractableId; by: string }
  /** The generator was started with the wrong settings. */
  | { kind: 'bang' }
  | { kind: 'burst' }
  | { kind: 'breaker' }
  | { kind: 'keypad'; ok: boolean }
  | { kind: 'computer'; what: 'key' | 'wrong' | 'open' }
  /** The injured worker calls, groans or falls silent. */
  | { kind: 'worker'; what: 'call' | 'groan' | 'dies' }
  /** The clock was moved. `why` is shown next to it. */
  | { kind: 'clock'; seconds: number; why: 'saved' | 'dead' | 'relays' | 'hint' }
  | { kind: 'fuse.pickup'; by: string }
  /** `metres`: how far it fell, over a railing or an edge. */
  | { kind: 'fuse.drop'; by: string; metres: number }
  | { kind: 'fuse.install'; by: string }
  | { kind: 'incident'; incident: Incident; durationMs: number };

const cable = z.enum(CABLE_COLORS);
export const documentPayloadSchema: z.ZodType<DocumentPayload> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('sheet'), sequence: z.array(z.enum(SWITCH_COLORS)) }),
  z.object({
    kind: z.literal('manual'),
    manual: z.object({
      fuel: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('count'), color: cable, add: z.int().max(FUEL_MAX) }),
        z.object({ kind: z.literal('digit'), place: z.enum(['first', 'last']) }),
        z.object({ kind: z.literal('position'), color: cable }),
        z.object({ kind: z.literal('tens'), minus: z.int() }),
      ]),
      cooling: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('above'), degrees: z.int() }),
        z.object({ kind: z.literal('cable'), color: cable }),
        z.object({ kind: z.literal('digits') }),
        z.object({ kind: z.literal('ends') }),
      ]),
      button: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('parity'), a: cable, b: cable }),
        z.object({ kind: z.literal('compare'), a: cable, b: cable }),
        z.object({ kind: z.literal('middle') }),
        z.object({ kind: z.literal('bands') }),
      ]),
    }),
  }),
]);

/** What opens in front of whoever used it. */
export type PanelId = 'relays' | 'keypad';

export interface AnnouncePayload {
  line: Announcement;
  /** For hints: the room they are about. */
  room?: RoomId;
}

/** For the buttons with which a start is tried. */
export const START_BUTTONS: readonly (readonly [`start.${ButtonColor}`, ButtonColor])[] =
  BUTTON_COLORS.map((color) => [`start.${color}`, color] as const);

export const GAME_MESSAGES = {
  start: 'game.start',
  toLobby: 'game.toLobby',
  roundSettings: 'game.roundSettings',
  interact: 'game.interact',
  drop: 'game.drop',
  flashlight: 'game.flashlight',
  radio: 'game.radio',
  charge: 'game.charge',
  hold: 'game.hold',
  relays: 'game.relays',
  keypad: 'game.keypad',
  computer: 'game.computer',
  worker: 'game.worker',
  bot: 'game.bot',
} as const;

export const GAME_EVENTS = {
  notice: 'game.notice',
  announce: 'game.announce',
  effect: 'game.effect',
  /** The start-up sheet or the manual, sent only to a player standing at it. */
  document: 'game.document',
  /** Something to work on opens for this player, or closes (null). */
  panel: 'game.panel',
  /** The computer, only for those in front of it. Null: it went dark, or they left. */
  screen: 'game.screen',
  /** Where the needle is, only for those who can see the gauge. */
  gauge: 'game.gauge',
  /** The injured worker talks to those nearby. */
  speech: 'game.speech',
} as const;

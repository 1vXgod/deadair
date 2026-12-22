import { z } from 'zod';
import {
  INTERACTABLE_IDS,
  SWITCH_COLORS,
  type DoorId,
  type Point3,
  type SwitchColor,
} from './layout.js';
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

/** Everything about a round that every player may know. The switch sequence is not here. */
export interface GameView {
  phase: GamePhase;
  round: number;
  roundSeconds: number;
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
  pump: PumpStatus;
  valveEngaged: boolean;
  panelEngaged: boolean;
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

export const OBJECTIVES = ['power', 'pumps', 'exit', 'evacuate'] as const;
export type Objective = (typeof OBJECTIVES)[number];

export function objectivesDone(
  view: Pick<GameView, 'generator' | 'pump' | 'exit' | 'phase'>,
): Record<Objective, boolean> {
  return {
    power: view.generator === 'running',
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
  | { kind: 'valve'; by: string }
  | { kind: 'panel'; by: string }
  | { kind: 'fuse.pickup'; by: string }
  /** `metres`: how far it fell, over a railing or an edge. */
  | { kind: 'fuse.drop'; by: string; metres: number }
  | { kind: 'fuse.install'; by: string }
  | { kind: 'incident'; incident: Incident; durationMs: number };

export interface DocumentPayload {
  sequence: SwitchColor[];
}

export const documentPayloadSchema = z.object({ sequence: z.array(z.enum(SWITCH_COLORS)) });

export const GAME_MESSAGES = {
  start: 'game.start',
  toLobby: 'game.toLobby',
  roundSettings: 'game.roundSettings',
  interact: 'game.interact',
  drop: 'game.drop',
  flashlight: 'game.flashlight',
  radio: 'game.radio',
  charge: 'game.charge',
} as const;

export const GAME_EVENTS = {
  notice: 'game.notice',
  announce: 'game.announce',
  effect: 'game.effect',
  /** The switch sequence, sent only to a player standing at the document. */
  document: 'game.document',
} as const;

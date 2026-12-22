import {
  INTERACT_POINTS,
  LOWER_FLOOR,
  MIN_PLAYERS,
  ROUND_SECONDS_DEFAULT,
  SHUT_DOORS,
  WATER_START,
  type AnnouncePayload,
  type DocumentPayload,
  type GameView,
  type Incident,
  type InteractableId,
  type Notice,
  type PanelId,
  type Point3,
  type ScreenPayload,
  type Speech,
  type SwitchColor,
  type WorldEffect,
} from '@deadair/shared';
import { create } from 'zustand';

/** What the facility looks like before any server state arrives (menu, solo walk). */
export const IDLE_VIEW: GameView = {
  phase: 'lobby',
  practice: false,
  minPlayers: MIN_PLAYERS,
  botsAllowed: false,
  setup: null,
  round: 0,
  roundSeconds: ROUND_SECONDS_DEFAULT,
  timeLeft: ROUND_SECONDS_DEFAULT,
  water: WATER_START,
  fuse: 'world',
  fuseHolder: '',
  fusePosition: { x: 8.9, y: 1.02, z: 7.6 },
  documentSpot: 0,
  generator: 'noFuse',
  generatorProgress: 0,
  fuel: 1,
  cooling: false,
  powerCut: false,
  pump: 'noPower',
  valveEngaged: false,
  panelEngaged: false,
  pumpProgress: 0,
  solo: false,
  relays: false,
  relaysLocked: false,
  computer: 'off',
  worker: 'waiting',
  workerLife: 1,
  workerAsked: false,
  workerShaft: false,
  workerTopic: null,
  medkit: 'world',
  medkitHolder: '',
  medkitPosition: { x: 0, y: -50, z: 0 },
  exit: 'locked',
  doors: SHUT_DOORS,
  radioSpeaker: '',
  stations: [],
  lossReason: 'none',
  duration: 0,
};

/** A change of the clock and the reason for it. */
export type ClockChange = Pick<Extract<WorldEffect, { kind: 'clock' }>, 'seconds' | 'why'>;

interface GameStoreState {
  view: GameView;
  /** Latest message of each sort; `id` changes with every new one. */
  notice: { id: number; notice: Notice } | null;
  announcement: ({ id: number } & AnnouncePayload) | null;
  speech: ({ id: number } & Speech) | null;
  clock: ({ id: number } & ClockChange) | null;
  /** The document being read, straight from the server; null when closed. */
  document: DocumentPayload | null;
  /** What this player is working on: the relay board or the code lock. */
  panel: PanelId | null;
  /** The computer, while this player is in front of it. */
  screen: ScreenPayload | null;
}

const NOTHING: Omit<GameStoreState, 'view'> = {
  notice: null,
  announcement: null,
  speech: null,
  clock: null,
  document: null,
  panel: null,
  screen: null,
};

export const useGameStore = create<GameStoreState>(() => ({ view: IDLE_VIEW, ...NOTHING }));

/** Shows a new message of one sort, even when it says the same as the last one. */
export function showMessage<K extends 'notice' | 'announcement' | 'speech' | 'clock'>(
  kind: K,
  message: Omit<NonNullable<GameStoreState[K]>, 'id'>,
) {
  useGameStore.setState((s) => ({ [kind]: { ...message, id: (s[kind]?.id ?? 0) + 1 } }));
}

/** Moments the scene animates, written by the network layer and read every frame. */
export const worldFx = {
  /** performance.now() of the last press, per switch. */
  switches: { red: -1e9, yellow: -1e9, blue: -1e9 } as Record<SwitchColor, number>,
  /** The same for everything else that is pressed or moved. */
  controls: {} as Partial<Record<InteractableId, number>>,
  /** The valve wheel turns: 1 to the right, -1 to the left. */
  wheel: { way: 0, until: -1e9, by: '' },
  /** The needle of the gauge, while this player can see it. */
  gauge: null as number | null,
  /** The last code at the hatch. */
  keypad: { at: -1e9, ok: false },
  /** The last short circuit. */
  flash: { startedAt: -1e9, at: { x: 0, y: 0, z: 0 } },
  /** Until then water shoots out of a pipe at the pumps. */
  burstUntil: -1e9,
  incident: null as { incident: Incident; startedAt: number; until: number } | null,
  /** The last time the fuse was let go, and how far it fell. */
  fuseFall: { startedAt: -1e9, metres: 0 },
};

/** How long the wheel goes on turning after the last word from the server. */
const WHEEL_MS = 1000;
const BURST_MS = 6000;
/** Where it bangs: at the switchboard, or at the relay board. */
const { 'start.white': BOARD, relays: RELAY_BOARD } = INTERACT_POINTS;
/** The pipe behind the valve. */
export const BURST_PIPE: Point3 = { x: -5.9, y: LOWER_FLOOR + 0.8, z: 34.3 };

/** Notes what the scene has to animate, then tells everybody who listens. */
export function applyEffect(effect: WorldEffect, now = performance.now()) {
  switch (effect.kind) {
    case 'switch':
      worldFx.switches[effect.color] = now;
      break;
    case 'control':
      worldFx.controls[effect.at] = now;
      if (effect.at === 'pump.left' || effect.at === 'pump.right') {
        const way = effect.at === 'pump.right' ? 1 : -1;
        worldFx.wheel = { way, until: now + WHEEL_MS, by: effect.by };
      }
      break;
    case 'keypad':
      worldFx.keypad = { at: now, ok: effect.ok };
      break;
    case 'bang':
      worldFx.flash = { startedAt: now, at: { ...BOARD, x: BOARD.x - 0.4, y: BOARD.y + 0.4 } };
      break;
    case 'breaker':
      worldFx.flash = { startedAt: now, at: { ...RELAY_BOARD, z: RELAY_BOARD.z + 0.4 } };
      break;
    case 'burst':
      worldFx.burstUntil = now + BURST_MS;
      break;
    case 'clock':
      if (effect.seconds !== 0) showMessage('clock', { seconds: effect.seconds, why: effect.why });
      break;
    case 'incident':
      worldFx.incident = {
        incident: effect.incident,
        startedAt: now,
        until: now + effect.durationMs,
      };
      break;
    case 'fuse.drop':
      worldFx.fuseFall = { startedAt: now, metres: effect.metres };
      break;
  }
  gameSignals.emit(effect);
}

/** One-off effects for whoever wants to react to them (sound). */
const listeners = new Set<(effect: WorldEffect) => void>();
export const gameSignals = {
  emit(effect: WorldEffect) {
    for (const listener of listeners) listener(effect);
  },
  on(listener: (effect: WorldEffect) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function activeIncident(incident: Incident, now = performance.now()): boolean {
  return worldFx.incident?.incident === incident && now < worldFx.incident.until;
}

export function resetGameStore() {
  useGameStore.setState({ view: IDLE_VIEW, ...NOTHING });
  worldFx.incident = null;
  worldFx.gauge = null;
}

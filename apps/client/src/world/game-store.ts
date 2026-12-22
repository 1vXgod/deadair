import {
  ROUND_SECONDS_DEFAULT,
  SHUT_DOORS,
  WATER_START,
  type Announcement,
  type GameView,
  type Incident,
  type Notice,
  type SwitchColor,
  type WorldEffect,
} from '@deadair/shared';
import { create } from 'zustand';

/** What the facility looks like before any server state arrives (menu, solo walk). */
export const IDLE_VIEW: GameView = {
  phase: 'lobby',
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
  pump: 'noPower',
  valveEngaged: false,
  panelEngaged: false,
  exit: 'locked',
  doors: SHUT_DOORS,
  radioSpeaker: '',
  stations: [],
  lossReason: 'none',
  duration: 0,
};

interface GameStoreState {
  view: GameView;
  /** Latest private notice / public announcement; `id` changes on every message. */
  notice: { id: number; notice: Notice } | null;
  announcement: { id: number; line: Announcement } | null;
  /** The document being read, straight from the server; null when closed. */
  document: SwitchColor[] | null;
}

export const useGameStore = create<GameStoreState>(() => ({
  view: IDLE_VIEW,
  notice: null,
  announcement: null,
  document: null,
}));

/** Moments the scene animates, written by the network layer and read every frame. */
export const worldFx = {
  /** performance.now() of the last press, per switch. */
  switches: { red: -1e9, yellow: -1e9, blue: -1e9 } as Record<SwitchColor, number>,
  incident: null as { incident: Incident; startedAt: number; until: number } | null,
  /** The last time the fuse was let go, and how far it fell. */
  fuseFall: { startedAt: -1e9, metres: 0 },
};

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
  useGameStore.setState({ view: IDLE_VIEW, notice: null, announcement: null, document: null });
  worldFx.incident = null;
}

import { stationNear, stationsPowered, type GameView, type Point3 } from '@deadair/shared';
import { create } from 'zustand';

/** What the charging station the player stands at is doing for them. */
export type AtStation = 'none' | 'noPower' | 'busy' | 'charging';

/** The player's own walkie-talkie. */
interface RadioState {
  /** Percent, from the server. */
  battery: number;
  /** False after it ran empty, until it has been charged again. */
  on: boolean;
  station: AtStation;
}

export const FULL_RADIO: RadioState = { battery: 100, on: true, station: 'none' };

export const useRadioStore = create<RadioState>(() => FULL_RADIO);

/** Tells React only about real changes. */
export function setRadio(next: Partial<RadioState>) {
  const now = useRadioStore.getState();
  const changed = (Object.keys(next) as (keyof RadioState)[]).some((key) => next[key] !== now[key]);
  if (changed) useRadioStore.setState(next);
}

/** `at` is the middle of the player's body. */
export function atStation(
  view: Pick<GameView, 'stations' | 'generator'>,
  sessionId: string | null,
  at: Point3,
): AtStation {
  const station = stationNear(view.stations, at);
  if (!station) return 'none';
  if (!stationsPowered(view)) return 'noPower';
  if (station.user === '') return 'none';
  return station.user === sessionId ? 'charging' : 'busy';
}

import {
  stationNear,
  stationPowered,
  type Device,
  type GameView,
  type Point3,
} from '@deadair/shared';
import { create } from 'zustand';

/** The charging station the player stands at. */
export interface AtStation {
  state: 'none' | 'noPower' | 'busy' | 'charging';
  /** Which of our devices is in it. */
  charging: Device | null;
  /** What E would put in now: only one of them charges at a time. */
  offer: Device | null;
}

const NOWHERE: AtStation = { state: 'none', charging: null, offer: null };

export const useStationStore = create<AtStation>(() => NOWHERE);

/** Tells React only about real changes. */
export function setStation(next: AtStation) {
  const now = useStationStore.getState();
  if (next.state !== now.state || next.charging !== now.charging || next.offer !== now.offer) {
    useStationStore.setState(next);
  }
}

/** `at` is the middle of the player's body, `batteries` are in percent. */
export function atStation(
  view: Pick<GameView, 'phase' | 'stations' | 'generator' | 'powerCut'>,
  sessionId: string | null,
  at: Point3,
  batteries: Record<Device, number>,
): AtStation {
  const station = view.phase === 'playing' ? stationNear(view.stations, at) : undefined;
  if (!station) return NOWHERE;
  if (!stationPowered(view, station)) return { ...NOWHERE, state: 'noPower' };
  const free = station.user === '';
  if (!free && station.user !== sessionId) return { ...NOWHERE, state: 'busy' };
  const charging = free ? null : station.device;
  // What isn't in the station by itself: the other device, or a flashlight that is still on.
  const other = charging === 'flashlight' ? 'radio' : 'flashlight';
  const offer = batteries[other] < 100 ? other : null;
  return { state: free ? 'none' : 'charging', charging, offer };
}

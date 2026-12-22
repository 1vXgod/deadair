import { RADIO } from './balance.js';
import { STATION_SPOTS, type Point3 } from './layout.js';
import type { GameView, Station } from './state.js';

/** 0 (nothing gets through) … 1 (clear): the voice breaks up with the last of the battery. */
export function radioQuality(seconds: number): number {
  return Math.min(1, 0.25 + (0.75 * seconds) / RADIO.breakUpSeconds);
}

/** How many charging stations a level has. */
export function stationCount(level: number): number {
  const counts = RADIO.stationsPerLevel;
  return counts[Math.min(counts.length, Math.max(1, level)) - 1]!;
}

/** The charging station someone is standing at (middle of the body), if any. */
export function stationNear(stations: readonly Station[], p: Point3): Station | undefined {
  return stations.find(({ spot }) => {
    const s = STATION_SPOTS[spot]!;
    return Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z) <= RADIO.stationRange;
  });
}

/** Stations need mains power. One generator still feeds all rooms. */
export function stationsPowered(view: Pick<GameView, 'generator'>): boolean {
  return view.generator === 'running';
}

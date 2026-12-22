import { liveBodies } from './live-poses';
import { useRadioStore } from './radio-store';
import { useRoomStore } from './room-store';

/** How full this player's radio is, 0…1. Shown and heard at the charging station they use. */
export function chargeOf(sessionId: string): number {
  const { players, sessionId: me } = useRoomStore.getState();
  if (sessionId === me) return useRadioStore.getState().battery / 100;
  const player = players.find((p) => p.sessionId === sessionId);
  return ((player && liveBodies.get(player.userId)?.battery) ?? 0) / 100;
}

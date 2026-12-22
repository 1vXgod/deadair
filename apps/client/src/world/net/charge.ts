import type { Device } from '@deadair/shared';
import { liveBodies } from './live-poses';
import { useRadioStore } from './radio-store';
import { useRoomStore } from './room-store';
import { useTorchStore } from './torch-store';

/** How full this player's device is, 0…1. Shown and heard at the charging station it is in. */
export function chargeOf(sessionId: string, device: Device): number {
  const { players, sessionId: me } = useRoomStore.getState();
  if (sessionId === me) {
    const own = device === 'radio' ? useRadioStore : useTorchStore;
    return own.getState().battery / 100;
  }
  const player = players.find((p) => p.sessionId === sessionId);
  const body = player && liveBodies.get(player.userId);
  return ((device === 'radio' ? body?.battery : body?.lightBattery) ?? 0) / 100;
}

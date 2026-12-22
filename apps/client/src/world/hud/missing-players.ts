import { useGameStore } from '../game-store';
import { useRoomStore } from '../net/room-store';

/** How many players a round needs, and how many of them aren't here yet. */
export function useMissingPlayers(): { count: number; missing: number } {
  const count = useGameStore((s) => s.view.minPlayers);
  const here = useRoomStore((s) => s.players.filter((p) => p.connected).length);
  return { count, missing: Math.max(0, count - here) };
}

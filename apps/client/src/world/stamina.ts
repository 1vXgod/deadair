import { freshStamina, HEAVY_ITEMS, type GameView } from '@deadair/shared';

/** This player's own stamina: steered by the controller every frame, read by the bar and the sound. */
export const myStamina = freshStamina();

/** A new round, or the server's count after joining again. */
export function setMyStamina(level = 1, exhausted = false) {
  Object.assign(myStamina, freshStamina(), { level, exhausted });
  if (level < 1) myStamina.rested = 0;
}

export function carriesHeavy(
  view: Pick<GameView, 'fuse' | 'fuseHolder'>,
  sessionId: string | null,
): boolean {
  return HEAVY_ITEMS.fuse && view.fuse === 'carried' && view.fuseHolder === sessionId;
}

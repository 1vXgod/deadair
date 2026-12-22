import type { GameView, InteractableId } from '@deadair/shared';
import type { RoundPlan } from './plan.js';
import type { RoundEvents, RoundPlayer } from './round.js';

/** What the round offers to its tasks. */
export interface TaskHost {
  readonly view: GameView;
  readonly events: RoundEvents;
  readonly plan: RoundPlan;
  players(): RoundPlayer[];
  /** In reach, and nothing in between. */
  canReach(player: RoundPlayer, target: InteractableId): boolean;
  /** Moves the clock and tells everybody why. */
  changeClock(seconds: number, why: 'saved' | 'dead' | 'relays' | 'hint'): void;
  /** Something got done: the intercom has no reason to help yet. */
  progress(): void;
  flood(share: number): void;
}

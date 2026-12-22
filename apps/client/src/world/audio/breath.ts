import { STAMINA, type Point3 } from '@deadair/shared';
import { audio } from './engine';

/** How hard someone breathes, 0 (can't be heard) to 1 (panting after running empty). */
export function breathEffort(level: number, exhausted: boolean): number {
  if (exhausted) return 1;
  return 0.8 * Math.max(0, 1 - level / STAMINA.breathBelow);
}

/** Seconds of one breath in or out. */
function breathSeconds(effort: number): number {
  return 1.05 - 0.72 * effort;
}

/** One person's breathing: in and out, faster and louder the emptier their stamina. */
export class Breathing {
  private effort = 0;
  private left = 0;
  private inhale = true;

  /** Call every frame. `at` is the middle of the body; null for this player's own breath. */
  update(delta: number, level: number, exhausted: boolean, at: Point3 | null) {
    const target = breathEffort(level, exhausted);
    // Out of breath quickly, calm again slowly.
    const rate = target > this.effort ? 3 : 0.7;
    this.effort += (target - this.effort) * (1 - Math.exp(-rate * delta));
    this.left -= delta;
    if (this.effort < 0.04 || this.left > 0) return;
    this.left = breathSeconds(this.effort) * (this.inhale ? 0.9 : 1.1);
    audio.breath(at, this.effort, this.inhale, this.left);
    this.inhale = !this.inhale;
  }
}

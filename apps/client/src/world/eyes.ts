import { MathUtils } from 'three';

/** How quickly the eyes catch up with the body (per second). */
const EASE = 9;
/** The eyes are never further than this from where they belong (metres). */
const FARTHEST = 0.32;

/**
 * Keeps the view calm. Where a floor turns into a slope, or someone steps onto a thing, the body
 * changes its height from one frame to the next; the eyes follow in a short curve instead. On an
 * even slope they are exactly where they belong, and in the air they do what the body does.
 */
export class Eyes {
  private offset = 0;
  private drift = 0;
  private rise = 0;
  private height: number | null = null;
  private onFeet = false;

  /** After a teleport: nothing to catch up with. */
  reset() {
    this.offset = this.drift = this.rise = 0;
    this.height = null;
  }

  /** One frame with the body at `height`: metres to add to the height of the eyes. */
  step(delta: number, height: number, onFeet: boolean): number {
    if (delta <= 0) return this.offset;
    const rise = this.height === null ? 0 : (height - this.height) / delta;
    if (onFeet && this.onFeet) this.drift -= rise - this.rise;
    this.height = height;
    this.rise = rise;
    this.onFeet = onFeet;
    // A spring that never overshoots, solved exactly, so the frame rate makes no difference.
    const pull = this.drift + EASE * this.offset;
    const fade = Math.exp(-EASE * delta);
    this.offset = MathUtils.clamp((this.offset + pull * delta) * fade, -FARTHEST, FARTHEST);
    this.drift = (this.drift - EASE * pull * delta) * fade;
    return this.offset;
  }
}

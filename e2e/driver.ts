import {
  EYE_OFFSET,
  STATION_SPOTS,
  type GameView,
  type InteractableId,
  type Point3,
} from '../packages/shared/src/index.js';
import { expect, type Page } from '@playwright/test';

/** The dev-only hook the world page exposes (see WorldPage.tsx). */
interface GameHook {
  position(): [number, number, number];
  look(yaw: number, pitch: number): void;
  view(): GameView;
  document(): string[] | null;
  stamina(): { level: number; exhausted: boolean };
  target(): InteractableId | null;
  setRoundSeconds(seconds: number): void;
}
type HookWindow = Window & { __deadairGame: GameHook };

/**
 * Plays like a person: real key presses, the client's own physics and collisions, and E
 * only when the crosshair is on something. Only the mouse is replaced (by setting where
 * the player looks).
 */
export class Driver {
  constructor(readonly page: Page) {}

  view(): Promise<GameView> {
    return this.page.evaluate(() => (window as unknown as HookWindow).__deadairGame.view());
  }

  document(): Promise<string[] | null> {
    return this.page.evaluate(() => (window as unknown as HookWindow).__deadairGame.document());
  }

  stamina() {
    return this.page.evaluate(() => (window as unknown as HookWindow).__deadairGame.stamina());
  }

  /** Shorter than the lobby offers; the server still decides whether it is allowed. */
  setRoundSeconds(seconds: number): Promise<void> {
    return this.page.evaluate(
      (value) => (window as unknown as HookWindow).__deadairGame.setRoundSeconds(value),
      seconds,
    );
  }

  /** Middle of the body. */
  position() {
    return this.page.evaluate(() => (window as unknown as HookWindow).__deadairGame.position());
  }

  /** Runs through the points in order, stepping back when caught on a corner. Fails when stuck. */
  async run(...points: [x: number, z: number][]) {
    // Turn first: otherwise the run starts in whatever direction we were looking.
    await this.page.evaluate(([x, z]) => {
      const game = (window as unknown as HookWindow).__deadairGame;
      const at = game.position();
      game.look(Math.atan2(at[0] - x, at[2] - z), 0.05);
    }, points[0]!);
    await this.page.keyboard.down('ShiftLeft');
    await this.page.keyboard.down('KeyW');
    try {
      for (const [index, point] of points.entries()) {
        const last = index === points.length - 1;
        const result = await this.page.evaluate(
          async ([x, z, stop, backX, backZ]) => {
            const game = (window as unknown as HookWindow).__deadairGame;
            const deadline = performance.now() + 25_000;
            let at = game.position();
            const back = [backX ?? at[0], backZ ?? at[2]] as const;
            let best = Infinity;
            let progressAt = performance.now();
            let retreatUntil = 0;
            // For the message when it fails: did we hit something, or did the keys let go?
            let blurs = 0;
            const blur = () => blurs++;
            window.addEventListener('blur', blur);
            const range = [at[0], at[0], at[2], at[2]];
            while (performance.now() < deadline) {
              at = game.position();
              range[0] = Math.min(range[0]!, at[0]);
              range[1] = Math.max(range[1]!, at[0]);
              range[2] = Math.min(range[2]!, at[2]);
              range[3] = Math.max(range[3]!, at[2]);
              const dx = x - at[0];
              const dz = z - at[2];
              if (Math.hypot(dx, dz) < 0.4) {
                // Let go here and now: on a busy machine the real key-up comes metres later.
                window.removeEventListener('blur', blur);
                if (stop) {
                  for (const code of ['KeyW', 'ShiftLeft']) {
                    window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
                  }
                }
                return null;
              }
              const now = performance.now();
              const left = Math.hypot(dx, dz);
              if (left < best - 0.1) {
                best = left;
                progressAt = now;
              } else if (now - progressAt > 1000) {
                retreatUntil = now + 500;
                progressAt = now + 500;
                best = Infinity;
              }
              if (now < retreatUntil) {
                game.look(Math.atan2(at[0] - back[0], at[2] - back[1]), 0.05);
              } else {
                game.look(Math.atan2(-dx, -dz), 0.05);
              }
              await new Promise((resolve) => requestAnimationFrame(resolve));
            }
            window.removeEventListener('blur', blur);
            return { at, range, blurs, lock: document.pointerLockElement !== null };
          },
          [...point, last, points[index - 1]?.[0], points[index - 1]?.[1]] as const,
        );
        expect(result, `stuck on the way to ${point.join(', ')}`).toBeNull();
      }
    } finally {
      await this.page.keyboard.up('KeyW');
      await this.page.keyboard.up('ShiftLeft');
    }
  }

  /** Finds its own way within a room (or through open doors) and runs there. */
  async walk(x: number, z: number) {
    const way = await this.page.evaluate(
      async ([x, z, file]) => {
        const { wayTo } = (await import(file)) as {
          wayTo: (from: [number, number], to: [number, number]) => [number, number][];
        };
        const at = (window as unknown as HookWindow).__deadairGame.position();
        return wayTo([at[0], at[2]], [x, z]);
      },
      [x, z, '/src/test/walkable.ts'] as const,
    );
    await this.run(...way);
  }

  /** Stands in front of a charging station (from inside its room). */
  async walkToStation(spot: number) {
    const { x, z, rotationY } = STATION_SPOTS[spot]!;
    await this.walk(x + Math.sin(rotationY), z + Math.cos(rotationY));
  }

  /** Looks at `at` until the prompt for `target` shows, then presses E. */
  async use(target: InteractableId, at: Point3) {
    await expect
      .poll(
        () =>
          this.page.evaluate(
            ([x, y, z, eye]) => {
              const game = (window as unknown as HookWindow).__deadairGame;
              const p = game.position();
              const dx = x - p[0];
              const dy = y - (p[1] + eye);
              const dz = z - p[2];
              game.look(Math.atan2(-dx, -dz), -Math.atan2(dy, Math.hypot(dx, dz)));
              return game.target();
            },
            [at.x, at.y, at.z, EYE_OFFSET] as const,
          ),
        { message: `crosshair on ${target}`, timeout: 8000, intervals: [60] },
      )
      .toBe(target);
    await this.page.keyboard.press('KeyE');
    await this.page.waitForTimeout(260);
  }
}

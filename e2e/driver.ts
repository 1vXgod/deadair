import {
  DOOR_IDS,
  DOORS,
  EYE_OFFSET,
  floorHeight,
  INTERACT_POINTS,
  PLAYER_CENTER_Y,
  STATION_SPOTS,
  type DocumentPayload,
  type DoorId,
  type GameView,
  type InteractableId,
  type Point3,
  type ScreenPayload,
} from '../packages/shared/src/index.js';
import { expect, type Page } from '@playwright/test';

/** A place on the floor. `feet`: the height of that floor, where one is above the other. */
export type Point = readonly [x: number, z: number, feet?: number];
type Spot = [x: number, z: number, feet: number];

/** This far from a door people stop to open it, and this far behind it they are through. */
const AT_DOOR = 1.6;
/** There is less room at the bottom of the ladder. */
const IN_SHAFT = 0.7;

/** The first door on a way: where to stand in front of it, and where one is through. */
function doorOn(from: Spot, way: Spot[]): { door: DoorId; before: Point[]; behind: Point } | null {
  let a = from;
  for (const [i, b] of way.entries()) {
    const crossed = DOOR_IDS.map((door) => {
      const { x, y, z, axis, width } = DOORS[door];
      const [start, end, middle] = axis === 'x' ? [a[0], b[0], x] : [a[1], b[1], z];
      const share = (middle - start) / (end - start);
      const aside =
        axis === 'x' ? a[1] + (b[1] - a[1]) * share - z : a[0] + (b[0] - a[0]) * share - x;
      const height = a[2] + (b[2] - a[2]) * share - y;
      const through = share > 0 && share <= 1 && Math.abs(aside) < width / 2;
      return { door, share: through && Math.abs(height) < 1 ? share : Infinity };
    }).sort((p, q) => p.share - q.share)[0]!;
    if (crossed.share < Infinity) {
      const { x, y, z, axis } = DOORS[crossed.door];
      const side = Math.sign(axis === 'x' ? a[0] - x : a[1] - z);
      const beside = (s: number): Point => {
        const metres = s * (crossed.door === 'hatch' && s < 0 ? IN_SHAFT : AT_DOOR);
        return axis === 'x' ? [x + metres, z, y] : [x, z + metres, y];
      };
      return {
        door: crossed.door,
        before: [...way.slice(0, i), beside(side)],
        behind: beside(-side),
      };
    }
    a = b;
  }
  return null;
}

/** The dev-only hook the world page exposes (see WorldPage.tsx). */
interface GameHook {
  position(): [number, number, number];
  look(yaw: number, pitch: number): void;
  view(): GameView;
  document(): DocumentPayload | null;
  screen(): ScreenPayload | null;
  gauge(): number | null;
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
  /** Whether the way down may be the ladder. It opens the hatch at the bottom for everyone. */
  shaft = true;

  constructor(readonly page: Page) {}

  view(): Promise<GameView> {
    return this.page.evaluate(() => (window as unknown as HookWindow).__deadairGame.view());
  }

  document(): Promise<DocumentPayload | null> {
    return this.page.evaluate(() => (window as unknown as HookWindow).__deadairGame.document());
  }

  /** What the computer shows this player. */
  screen(): Promise<ScreenPayload | null> {
    return this.page.evaluate(() => (window as unknown as HookWindow).__deadairGame.screen());
  }

  /** Where this player sees the needle, or null from anywhere but the switch room. */
  gauge(): Promise<number | null> {
    return this.page.evaluate(() => (window as unknown as HookWindow).__deadairGame.gauge());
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

  /** Where the feet are. */
  private async spot(): Promise<Spot> {
    const [x, y, z] = await this.position();
    return [x, z, y - PLAYER_CENTER_Y];
  }

  /**
   * Runs through the points in order (also up and down the stairs and the ladder), stepping back
   * when caught on a corner. Fails when stuck.
   */
  async run(...points: Point[]) {
    expect(await this.follow(points, Infinity)).toBeNull();
  }

  /** The same, but gives up when caught `patience` times. Returns null, or where it ended. */
  private async follow(points: Point[], patience: number) {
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
          async ([x, z, y, stop, backX, backZ, patience]) => {
            let caught = 0;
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
              const dy = y === null ? 0 : y - at[1];
              if (Math.hypot(dx, dz) < 0.4 && Math.abs(dy) < 0.7) {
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
              const left = Math.hypot(dx, dy, dz);
              if (left < best - 0.1) {
                best = left;
                progressAt = now;
              } else if (now - progressAt > 1000) {
                if (++caught >= patience) break;
                retreatUntil = now + 500;
                progressAt = now + 500;
                best = Infinity;
              }
              if (now < retreatUntil) {
                game.look(Math.atan2(at[0] - back[0], at[2] - back[1]), 0.05);
              } else if (Math.hypot(dx, dz) < 0.4) {
                // On the ladder: towards the wall (north) is up.
                game.look(dy > 0 ? 0 : Math.PI, 0.05);
              } else {
                game.look(Math.atan2(-dx, -dz), 0.05);
              }
              await new Promise((resolve) => requestAnimationFrame(resolve));
            }
            window.removeEventListener('blur', blur);
            return { at, range, blurs, lock: document.pointerLockElement !== null };
          },
          [
            point[0],
            point[1],
            point[2] === undefined ? null : point[2] + PLAYER_CENTER_Y,
            last,
            points[index - 1]?.[0],
            points[index - 1]?.[1],
            // Infinity doesn't survive every way into the page.
            Math.min(patience, 1000),
          ] as const,
        );
        if (result) return { ...result, to: point };
      }
      return null;
    } finally {
      await this.page.keyboard.up('KeyW');
      await this.page.keyboard.up('ShiftLeft');
    }
  }

  /** Goes anywhere in the building, over stairs and the ladder, opening doors on the way. */
  async go(x: number, z: number, feet = 0) {
    await this.travel('wayTo', [x, z, feet]);
  }

  /** Goes to where hands get to something. */
  async reach(thing: Point3) {
    await this.travel('wayToReach', { x: thing.x, y: thing.y, z: thing.z });
  }

  /** Stands in front of a charging station. */
  async goToStation(spot: number) {
    const { x, y, z, rotationY } = STATION_SPOTS[spot]!;
    await this.go(x + Math.sin(rotationY), z + Math.cos(rotationY), floorHeight(x, z, y - 1));
  }

  private async travel(find: 'wayTo' | 'wayToReach', to: Spot | Point3) {
    let lost: unknown;
    for (let legs = 0; legs < 14; legs++) {
      const from = await this.spot();
      const { doors: now } = await this.view();
      // The hatch is bolted on the side of the shaft, and nobody climbs with full hands.
      const fromShaft = from[2] > 2 || (from[1] < DOORS.hatch.z && from[1] > 20 && from[0] > 19);
      const full = await this.page.getByTestId('carrying').isVisible();
      const shaft = now.hatch === 'open' || (fromShaft && this.shaft);
      const closed: DoorId[] = !full && shaft ? [] : ['hatch'];
      const way = await this.page.evaluate(
        async ([file, find, from, to, closed]) => {
          const walkable = (await import(file)) as Record<string, (...args: unknown[]) => Spot[]>;
          return walkable[find]!(from, to, closed);
        },
        ['/src/test/walkable.ts', find, from, to, closed] as const,
      );
      const next = doorOn(from, way);
      // Whoever took a wrong turn, such as up again on the landing, looks for the way anew.
      const stuck = await this.follow(next ? next.before : way, 2);
      if (stuck) {
        lost = stuck;
        continue;
      }
      if (!next) return;
      await this.passDoor(next.door, next.behind);
    }
    throw new Error(`Never got there, last stuck at ${JSON.stringify(lost)}`);
  }

  async openDoor(door: DoorId) {
    await expect(async () => {
      if ((await this.view()).doors[door] !== 'open') {
        await this.use(`door.${door}`, INTERACT_POINTS[`door.${door}`]);
      }
      // Give the server time to answer: pressing E again too early would close it.
      await expect
        .poll(async () => (await this.view()).doors[door], { timeout: 4000 })
        .toBe('open');
    }).toPass({ timeout: 45_000 });
  }

  /**
   * Opens a door and goes through. When the computer stalls, the server may put the player back
   * and the door shuts by itself meanwhile. A person would press E again, and so does this.
   */
  private async passDoor(door: DoorId, behind: Point) {
    for (let attempt = 1; ; attempt++) {
      await this.openDoor(door);
      await this.run(behind);
      await this.page.waitForTimeout(300);
      const [atX, atZ] = await this.spot();
      if (Math.hypot(atX - behind[0], atZ - behind[1]) < 1.5) return;
      expect(attempt, `put back from the ${door} door again and again`).toBeLessThan(3);
      console.warn(`Put back from the ${door} door to ${atX.toFixed(1)}, ${atZ.toFixed(1)}`);
    }
  }

  /** Looks at `at` until the prompt for `target` shows. */
  async aim(target: InteractableId, at: Point3) {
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
  }

  async use(target: InteractableId, at: Point3) {
    await this.aim(target, at);
    await this.page.keyboard.press('KeyE');
    await this.page.waitForTimeout(260);
  }

  /** Takes hold of a wheel or a switch, until `letGo`. */
  async hold(target: InteractableId, at: Point3) {
    await this.aim(target, at);
    await this.page.keyboard.down('KeyE');
  }
  letGo() {
    return this.page.keyboard.up('KeyE');
  }
}

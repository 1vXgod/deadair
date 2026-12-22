import { SPRINT_SPEED, WALK_SPEED } from '../packages/shared/src/index.js';
import { expect, type Browser, type Page } from '@playwright/test';
import { launchBrowser } from './browsers.js';
import { Driver } from './driver.js';
import { registerVerified, startRound, waitForRoom, test } from './helpers.js';

interface Hooks {
  __deadairGame: {
    position(): [number, number, number];
    stamina(): { level: number; exhausted: boolean };
  };
  __deadairNet: {
    rejectedMoves(): string[];
    bodies(): { stamina: number; exhausted: boolean }[];
  };
  __track?: Sample[];
}
interface Sample {
  /** Seconds. */
  t: number;
  x: number;
  z: number;
  level: number;
  exhausted: boolean;
}

let second: Browser;
test.beforeAll(async () => (second = await launchBrowser()));
test.afterAll(() => second.close());

/** Notes position and stamina in every frame from now on. */
function record(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as Hooks;
    const track: Sample[] = (w.__track = []);
    const frame = (now: number) => {
      const [x, , z] = w.__deadairGame.position();
      const { level, exhausted } = w.__deadairGame.stamina();
      track.push({ t: now / 1000, x, z, level, exhausted });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/** Metres per second between two moments: the fastest quarter of a second, so corners don't count. */
function topSpeed(track: Sample[], from: number, to: number): number {
  let top = 0;
  for (const [i, a] of track.entries()) {
    if (a.t < from || a.t > to) continue;
    let metres = 0;
    for (let j = i + 1; j < track.length && track[j]!.t <= to; j++) {
      metres += Math.hypot(track[j]!.x - track[j - 1]!.x, track[j]!.z - track[j - 1]!.z);
      const seconds = track[j]!.t - a.t;
      if (seconds < 0.25) continue;
      top = Math.max(top, metres / seconds);
      break;
    }
  }
  return top;
}

interface Breath {
  id: string;
  own: boolean;
  volume: number;
  reached: number;
}
/** Every breath this page has played. */
const breaths = (page: Page) =>
  page.evaluate(
    async (file) => ((await import(file)) as { breathLog: Breath[] }).breathLog,
    '/src/world/audio/breath.ts',
  );

/** In, out, in, out, and never the same recording twice in a row. */
function expectNatural(list: Breath[]) {
  for (const [i, { id }] of list.entries()) {
    expect(id).toContain(i % 2 === 0 ? '-in-' : '-out-');
    if (i >= 2) expect(id).not.toBe(list[i - 2]!.id);
  }
}

test('sprinting is limited, runs out smoothly, and the other player notices', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const [first, other] = await Promise.all([
    registerVerified(browser, request, 'spa'),
    registerVerified(second, request, 'spb'),
  ]);
  await first.page.goto('/online');
  await first.page.getByTestId('create-name').fill('Sprint');
  await first.page.getByTestId('create-submit').click();
  await waitForRoom(first.page);
  const code = (await first.page.getByTestId('room-code').textContent())!.trim();
  await other.page.goto(`/play?room=${code}`);
  await waitForRoom(other.page);
  await startRound(first.page, other.page);

  const a = new Driver(first.page);
  const bar = first.page.getByTestId('stamina');
  await expect(bar).toHaveAttribute('data-shown', 'false');
  const seen = () =>
    other.page.evaluate(() => (window as unknown as Hooks).__deadairNet.bodies()[0]!);
  expect(await seen()).toMatchObject({ stamina: 1, exhausted: false });

  // Twice round the reactor with the sprint key held: more than a full bar.
  await a.run([-5, 6]);
  const rejected = () =>
    first.page.evaluate(() => (window as unknown as Hooks).__deadairNet.rejectedMoves());
  // At the start one packet with the place in the lobby may still be on its way.
  const before = await rejected();
  await record(first.page);
  const lap: [number, number][] = [
    [-6.5, 0],
    [-5, -6],
    [5, -6],
    [6.5, 0],
    [4.8, 6.4],
    [-5, 6],
  ];
  await Promise.all([
    a.run(...lap, ...lap),
    expect.poll(async () => (await seen()).exhausted, { timeout: 40_000 }).toBe(true),
    expect(bar)
      .toHaveAttribute('data-exhausted', 'true', { timeout: 40_000 })
      .then(async () => {
        if (process.env.E2E_SHOTS)
          await first.page.screenshot({ path: `${process.env.E2E_SHOTS}/sprint-exhausted.png` });
      }),
  ]);

  const track = await first.page.evaluate(() => (window as unknown as Hooks).__track!);
  const empty = track.find((s) => s.exhausted)!.t;
  const again = track.find((s) => s.t > empty && !s.exhausted)?.t ?? Infinity;
  expect(again - empty).toBeGreaterThan(4);
  expect(topSpeed(track, empty - 3, empty)).toBeGreaterThan(SPRINT_SPEED * 0.9);
  expect(topSpeed(track, empty - 3, empty)).toBeLessThan(SPRINT_SPEED * 1.1);
  expect(topSpeed(track, empty + 1, empty + 2.8)).toBeLessThan(WALK_SPEED * 0.95);
  // Slows down, never stops or jumps back: no frame moves further than sprinting allows.
  for (const [i, s] of track.entries()) {
    const last = track[i - 1];
    if (!last) continue;
    const metres = Math.hypot(s.x - last.x, s.z - last.z);
    expect(metres).toBeLessThan(SPRINT_SPEED * 1.3 * Math.max(s.t - last.t, 1 / 20) + 0.05);
  }
  expect(await rejected()).toEqual(before);

  // Standing still brings it back, and then the bar goes away.
  await expect(bar).toHaveAttribute('data-shown', 'false', { timeout: 15_000 });
  await expect.poll(async () => (await seen()).stamina, { timeout: 5_000 }).toBe(1);

  // Both hear the runner breathe: it builds up, and it has calmed down by now.
  const own = await breaths(first.page);
  expectNatural(own);
  expect(own.every((b) => b.own)).toBe(true);
  const loudest = Math.max(...own.map((b) => b.volume));
  expect(own[0]!.volume).toBeLessThan(loudest / 5);
  expect(own.at(-1)!.volume).toBeLessThan(loudest / 3);
  const others = await breaths(other.page);
  expectNatural(others);
  expect(others.every((b) => !b.own)).toBe(true);
  expect(Math.max(...others.map((b) => b.volume * b.reached))).toBeGreaterThan(0.05);
});

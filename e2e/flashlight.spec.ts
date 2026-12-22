import { FLASHLIGHT } from '../packages/shared/src/index.js';
import { expect, type Browser, type Page } from '@playwright/test';
import { launchBrowser } from './browsers.js';
import { Driver } from './driver.js';
import { registerVerified, startRound, waitForRoom, test } from './helpers.js';

let second: Browser;
test.beforeAll(async () => (second = await launchBrowser(process.env.E2E_SECOND)));
test.afterAll(() => second.close());

const SHOTS = process.env.E2E_SHOTS;
const torch = (page: Page) => page.getByTestId('flashlight');
const battery = async (page: Page) => Number(await torch(page).getAttribute('data-battery'));

/** The flashlights of the others as this page draws them: how bright, and which way they point. */
function beams(page: Page) {
  return page.evaluate(async (file) => {
    const { livePoses } = (await import(file)) as {
      livePoses: {
        torches: Map<string, { glow: number; direction: { x: number; y: number; z: number } }>;
      };
    };
    return [...livePoses.torches.values()].map(({ glow, direction: { x, z } }) => ({
      glow,
      yaw: Math.atan2(x, z),
    }));
  }, '/src/world/net/live-poses.ts');
}

/** Counts the clicks of flashlight buttons this page plays: the own ones, and others in 3D. */
function countClicks(page: Page) {
  return page.evaluate(async (file) => {
    const { audio } = (await import(file)) as {
      audio: { torchClick(at?: unknown): void };
    };
    const w = window as unknown as { __clicks: { own: number; others: number } };
    w.__clicks = { own: 0, others: 0 };
    const play = audio.torchClick.bind(audio);
    audio.torchClick = (at?: unknown) => {
      w.__clicks[at ? 'others' : 'own']++;
      play(at);
    };
  }, '/src/world/audio/engine.ts');
}
const clicks = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __clicks: { own: number; others: number } }).__clicks,
  );

test('flashlights are off until F, seen by the team, and use their battery only while on', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const [first, other] = await Promise.all([
    registerVerified(browser, request, 'fla'),
    registerVerified(second, request, 'flb'),
  ]);
  const pages = [first.page, other.page];
  if (process.env.E2E_QUALITY) {
    for (const page of pages) {
      const { origin } = new URL(page.url());
      await page.request.patch(`${origin}/api/settings`, {
        data: { graphicsQuality: process.env.E2E_QUALITY },
        headers: { Origin: origin },
      });
    }
  }
  await first.page.goto('/online');
  await first.page.getByTestId('create-name').fill('Flashlight');
  await first.page.getByTestId('create-submit').click();
  await waitForRoom(first.page);
  const code = (await first.page.getByTestId('room-code').textContent())!.trim();
  await other.page.goto(`/play?room=${code}`);
  await waitForRoom(other.page);
  const a = new Driver(first.page);
  const b = new Driver(other.page);
  const shot = async (page: Page, name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/flashlight-${name}.png` });
  };

  await test.step('a round without mains power starts dark, with a hint', async () => {
    const hints = pages.map(async (page) => {
      await expect(page.getByTestId('torch-hint')).toBeVisible({ timeout: 30_000 });
      if (page === a.page) await shot(page, 'hint');
    });
    await Promise.all([startRound(a.page, b.page), ...hints]);
    for (const page of pages) {
      await expect(page.getByTestId('torch-hint')).toHaveCount(0, { timeout: 12_000 });
      await expect(torch(page)).toHaveAttribute('data-on', 'false');
      expect(await battery(page)).toBe(100);
      await countClicks(page);
    }
    expect((await beams(b.page)).map(({ glow }) => glow)).toEqual([0]);
  });

  await a.run([-5, 6]);
  await b.run([-1.5, 7.5]);
  const look = (d: Driver, yaw: number, pitch = 0) =>
    d.page.evaluate(
      ([yaw, pitch]) =>
        (
          window as unknown as {
            __deadairGame: { look(yaw: number, pitch: number): void };
          }
        ).__deadairGame.look(yaw, pitch),
      [yaw, pitch] as const,
    );
  // A looks at the west wall, B at A from the side.
  await look(a, Math.PI / 2);
  const [from, to] = [await b.position(), await a.position()];
  await look(b, Math.atan2(from[0] - to[0], from[2] - to[2]));
  await a.page.waitForTimeout(700);
  await shot(b.page, 'mate-off');

  await test.step('F switches it on, and the other player sees and hears it', async () => {
    await a.page.keyboard.press('KeyF');
    await expect(torch(a.page)).toHaveAttribute('data-on', 'true');
    await expect.poll(async () => (await beams(b.page))[0]!.glow).toBe(1);
    const [beam] = await beams(b.page);
    // Towards the west wall, like A.
    expect(Math.abs(Math.abs(beam!.yaw) - Math.PI / 2)).toBeLessThan(0.2);
    expect(await clicks(a.page)).toEqual({ own: 1, others: 0 });
    expect(await clicks(b.page)).toEqual({ own: 0, others: 1 });
    await a.page.waitForTimeout(500);
    await shot(a.page, 'on');
    await shot(b.page, 'mate-on');
  });

  await test.step('the battery only counts down while it is on', async () => {
    const onePercent = FLASHLIGHT.batterySeconds * 10;
    const start = await battery(a.page);
    await a.page.waitForTimeout(6 * onePercent);
    const used = start - (await battery(a.page));
    expect(used).toBeGreaterThanOrEqual(4);
    expect(used).toBeLessThanOrEqual(9);

    await a.page.keyboard.press('KeyF');
    await expect(torch(a.page)).toHaveAttribute('data-on', 'false');
    await expect.poll(async () => (await beams(b.page))[0]!.glow).toBe(0);
    await a.page.waitForTimeout(400);
    const left = await battery(a.page);
    await a.page.waitForTimeout(4 * onePercent);
    // Neither less nor more: it doesn't recharge by itself either.
    expect(await battery(a.page)).toBe(left);
    expect(await battery(b.page)).toBe(100);
    expect(await clicks(b.page)).toEqual({ own: 0, others: 2 });
  });

  await test.step('what the client claims does not matter', async () => {
    const left = await battery(a.page);
    await a.page.evaluate(async (file) => {
      const { useTorchStore } = (await import(file)) as {
        useTorchStore: { setState(state: { battery: number }): void };
      };
      useTorchStore.setState({ battery: 100 });
    }, '/src/world/net/torch-store.ts');
    await a.page.keyboard.press('KeyF');
    await expect.poll(() => battery(a.page)).toBeLessThanOrEqual(left);
    await a.page.keyboard.press('KeyF');
    await expect(torch(a.page)).toHaveAttribute('data-on', 'false');
  });
});

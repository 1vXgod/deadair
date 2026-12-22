import { chromium, expect, test, type Browser } from '@playwright/test';
import { CHROMIUM_ARGS, E2E_CHANNEL } from './chromium-args.js';
import { Driver } from './driver.js';
import { enterPlay, registerVerified, startRound, waitForRoom } from './helpers.js';

let second: Browser;
test.beforeAll(async () => {
  second = await chromium.launch({
    args: CHROMIUM_ARGS,
    ...(E2E_CHANNEL ? { channel: E2E_CHANNEL } : {}),
  });
});
test.afterAll(async () => {
  await second.close();
});

const seconds = (clock: string) => {
  const [m, s] = clock.split(':').map(Number);
  return m! * 60 + s!;
};

test('time runs out: both lose, a reload keeps the round, and the lobby comes back', async ({
  browser,
  request,
}) => {
  test.setTimeout(360_000);
  const [a, b] = await Promise.all([
    registerVerified(browser, request, 'lsa'),
    registerVerified(second, request, 'lsb'),
  ]);
  await a.page.goto('/online');
  await a.page.getByTestId('create-name').fill('Too late');
  await a.page.getByTestId('create-submit').click();
  await waitForRoom(a.page);
  const code = (await a.page.getByTestId('room-code').textContent())!.trim();
  await b.page.goto(`/play?room=${code}`);
  await waitForRoom(b.page);

  const host = new Driver(a.page);
  const guest = new Driver(b.page);
  await host.setRoundSeconds(120);
  await expect.poll(async () => (await guest.view()).roundSeconds).toBe(120);
  await startRound(a.page, b.page);
  const water = (await host.view()).water;

  // B reloads in the middle of the round and is back in the same one.
  await b.page.reload();
  await waitForRoom(b.page);
  await expect(b.page.getByTestId('world')).toHaveAttribute('data-phase', 'playing');
  await enterPlay(b.page);
  expect((await guest.view()).round).toBe((await host.view()).round);
  const clocks = await Promise.all(
    [a, b].map(({ page }) => page.getByTestId('time-left').textContent()),
  );
  expect(Math.abs(seconds(clocks[0]!) - seconds(clocks[1]!))).toBeLessThanOrEqual(1);

  // Nobody helps: the water rises and the clock runs out for both.
  await expect
    .poll(async () => (await host.view()).water, { timeout: 60_000 })
    .toBeGreaterThan(water);
  for (const { page } of [a, b]) {
    await expect(page.getByTestId('results')).toHaveAttribute('data-outcome', 'lost', {
      timeout: 150_000,
    });
  }
  if (process.env.E2E_SHOTS) {
    await a.page.screenshot({ path: `${process.env.E2E_SHOTS}/8-lost.jpg`, type: 'jpeg' });
  }
  await expect(b.page.getByTestId('play-again')).toHaveCount(0);

  await a.page.getByTestId('return-to-lobby').click();
  for (const { page } of [a, b]) await expect(page.getByTestId('room-lobby')).toBeVisible();
  await expect(a.page.getByTestId('lobby-players').locator('[data-name]')).toHaveCount(2);
  expect(await guest.view()).toMatchObject({ phase: 'lobby', fuse: 'world', exit: 'locked' });
});

import { INTERACT_POINTS, WORKER_SPOTS } from '../packages/shared/src/index.js';
import { expect } from '@playwright/test';
import { Driver } from './driver.js';
import {
  enterPlay,
  gather,
  picture,
  registerVerified,
  remotePositions,
  setQuality,
  startRound,
  test,
} from './helpers.js';

test('alone: practice has no clock, and the injured worker answers two questions', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const { page } = await registerVerified(browser, request, 'pra');
  await setQuality(page);
  await gather('Practice', page);
  const me = new Driver(page);
  await page.getByTestId('practice').click();
  const world = page.getByTestId('world');
  await expect(world).toHaveAttribute('data-phase', 'playing');
  if ((await world.getAttribute('data-mode')) !== 'playing') await enterPlay(page);
  const view = await me.view();
  expect(view).toMatchObject({ practice: true, solo: false });
  const time = page.getByTestId('time-left');
  await expect(time).toHaveText(/^00:/);

  const injured = WORKER_SPOTS[view.setup!.worker.spot]!;
  await me.reach(injured);
  await me.aim('worker', injured);
  const card = page.getByTestId('worker-card');
  await expect(card).toHaveAttribute('data-asked', 'false');
  await expect(page.getByTestId('worker-save')).toHaveAttribute('data-able', 'false');
  const speech = page.getByTestId('speech');
  await expect(speech).toHaveAttribute('data-line', 'hello');
  await picture(page, 'practice-worker');
  // The first question is about a task, the second about the shaft. After that nobody can save them.
  await page.keyboard.press('Digit1');
  await expect(speech).toHaveAttribute('data-line', /^(pressure|fuel|password)$/);
  await expect(card).toHaveAttribute('data-asked', 'true');
  await expect(page.getByTestId('worker-save')).toHaveCount(0);
  await expect(page.getByTestId('worker-task')).toHaveCount(0);
  await picture(page, 'practice-asked');
  await page.keyboard.press('Digit1');
  await expect(speech).toHaveAttribute('data-line', 'shaft');
  await expect(speech).toContainText(/\d{4}/);

  // Time goes up, the water doesn't.
  await expect(time).not.toHaveText(/^00:0/);
  expect((await me.view()).water).toBeCloseTo(view.water, 5);

  await page.evaluate(() => document.exitPointerLock());
  await picture(page, 'practice-pause');
  await page.getByTestId('end-practice').click();
  await expect(page.getByTestId('room-lobby')).toBeVisible();
});

test('test players make up the numbers and do as they are told', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const { page } = await registerVerified(browser, request, 'bot');
  await setQuality(page);
  await gather('Bots', page);
  const names = page.getByTestId('lobby-players').locator('[data-name]');
  for (const count of [2, 3]) {
    await page.getByTestId('bot-add').click();
    await expect(names).toHaveCount(count);
  }
  await picture(page, 'bots-lobby');
  await expect(page.getByTestId('start-game')).toBeEnabled();
  await startRound(page);
  await expect.poll(async () => (await remotePositions(page)).length).toBe(2);

  await page.keyboard.press('KeyB');
  const orders = page.getByTestId('bot-orders');
  await expect(orders).toBeVisible();
  await picture(page, 'bots-orders');
  // One of them goes upstairs to the pump switch, opening doors on the way.
  const panel = INTERACT_POINTS['pump.panel'];
  const key = orders.locator('li', { hasText: 'switch' }).locator('kbd');
  await page.keyboard.press(`Digit${(await key.first().textContent())!.trim()}`);
  await expect(orders).toHaveCount(0);
  await expect
    .poll(
      async () => {
        const all = (await remotePositions(page)).filter((p) => p !== null);
        return Math.min(...all.map((p) => Math.hypot(p.x - panel.x, p.y - panel.y, p.z - panel.z)));
      },
      { timeout: 90_000 },
    )
    .toBeLessThan(2);
});

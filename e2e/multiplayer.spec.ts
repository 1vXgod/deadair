import { chromium, expect, test, type Browser } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { CHROMIUM_ARGS, E2E_CHANNEL } from './chromium-args.js';
import { registerVerified, remotePositions, startRound, waitForRoom } from './helpers.js';

/** Whether the API server (which reads the root .env) has LiveKit configured. */
function liveKitConfigured(): boolean {
  if (process.env.LIVEKIT_URL) return true;
  if (!existsSync('.env')) return false;
  return Boolean(parseEnv(readFileSync('.env', 'utf8')).LIVEKIT_URL);
}

// Each player gets its own browser process: two software-rendered 3D pages sharing one
// GPU process starve each other on small machines.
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

test('two players: create, join by code, movement, chat, reload restore, kick', async ({
  browser,
  request,
}) => {
  test.setTimeout(480_000);
  const a = await registerVerified(browser, request, 'mpa');
  const b = await registerVerified(second, request, 'mpb');

  // A creates a room.
  await a.page.goto('/online');
  await a.page.getByTestId('create-name').fill('E2E room');
  await a.page.getByTestId('create-submit').click();
  await expect(a.page).toHaveURL(/\/play\?room=[A-Z0-9]{5}$/, { timeout: 60_000 });
  await waitForRoom(a.page);
  const code = (await a.page.getByTestId('room-code').textContent())!.trim();
  expect(code).toMatch(/^[A-Z0-9]{5}$/);

  // B joins by code.
  await b.page.goto('/online');
  await b.page.getByTestId('join-code').fill(code.toLowerCase());
  await b.page.getByTestId('join-code-submit').click();
  await expect(b.page).toHaveURL(new RegExp(`room=${code}$`), { timeout: 60_000 });
  await waitForRoom(b.page);
  await expect(a.page.getByTestId('player-count')).toHaveText(/^2\//);
  await expect(b.page.getByTestId('player-count')).toHaveText(/^2\//);

  // The lobby shows both players and who is ready; only the host can start.
  await expect(b.page.getByTestId('start-game')).toHaveCount(0);
  await b.page.getByTestId('ready').click();
  await expect(
    a.page.locator(`[data-testid="lobby-players"] [data-name="${b.username}"]`),
  ).toHaveAttribute('data-ready', 'true');

  // The round starts for both. A walks forward; B sees A's position change.
  await startRound(a.page, b.page);
  await expect.poll(async () => (await remotePositions(b.page)).length).toBe(1);
  const before = (await remotePositions(b.page))[0]!;
  await a.page.keyboard.down('KeyW');
  await a.page.waitForTimeout(1200);
  await a.page.keyboard.up('KeyW');
  await expect
    .poll(async () => {
      const now = (await remotePositions(b.page))[0]!;
      return Math.hypot(now.x - before.x, now.z - before.z);
    })
    .toBeGreaterThan(1);

  // Chat both ways (Enter opens, Enter sends).
  await a.page.keyboard.press('Enter');
  await a.page.getByTestId('chat-input').fill('hello from A <b>bold</b>');
  await a.page.keyboard.press('Enter');
  await expect(b.page.getByTestId('chat')).toContainText('hello from A <b>bold</b>');

  await b.page.keyboard.press('Enter');
  await b.page.getByTestId('chat-input').fill('hi A, B here');
  await b.page.keyboard.press('Enter');
  await expect(a.page.getByTestId('chat')).toContainText('hi A, B here');

  // B reloads and is restored into the same room without a fresh join.
  // Both pause (the scene then renders at a low rate) so the reload isn't starved of CPU.
  await a.page.evaluate(() => document.exitPointerLock());
  await b.page.evaluate(() => document.exitPointerLock());
  await expect(b.page.getByTestId('world')).not.toHaveAttribute('data-mode', 'playing');
  await b.page.reload({ waitUntil: 'commit' });
  await waitForRoom(b.page);
  // Still the same round, with the same clock.
  await expect(b.page.getByTestId('world')).toHaveAttribute('data-phase', 'playing');
  await expect(b.page.getByTestId('time-left')).toHaveText(/^0[1-9]:/);
  await expect.poll(async () => (await remotePositions(b.page)).length).toBe(1);
  await expect(b.page.getByTestId('chat')).toContainText('hello from A');
  await expect(a.page.getByTestId('chat')).not.toContainText(`${b.username} left`);

  // A (host) resumes from the pause menu and kicks B from the player list.
  await a.page.getByRole('button', { name: 'Resume' }).click();
  await expect(a.page.getByTestId('world')).toHaveAttribute('data-mode', 'playing');
  await a.page.keyboard.press('Tab');
  const row = a.page.locator(`[data-testid="player-row"][data-name="${b.username}"]`);
  await row.getByTestId('kick').click();
  await expect(b.page.getByTestId('room-overlay')).toHaveAttribute('data-status', 'kicked');
  await expect.poll(async () => (await remotePositions(a.page)).length).toBe(0);

  // The 10-minute ban: rejoining by code is refused.
  await b.page.goto(`/play?room=${code}`);
  await expect(b.page.getByTestId('room-status-message')).toHaveText(/removed from this room/);
});

test('voice smoke: joining voice with a fake microphone', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const a = await registerVerified(browser, request, 'vca');
  const b = await registerVerified(second, request, 'vcb');
  await a.page.goto('/online');
  await a.page.getByTestId('create-name').fill('Voice room');
  await a.page.getByTestId('create-submit').click();
  await waitForRoom(a.page);
  const code = (await a.page.getByTestId('room-code').textContent())!.trim();
  await b.page.goto(`/play?room=${code}`);
  await waitForRoom(b.page);

  for (const page of [a.page, b.page]) await page.getByTestId('join-voice').click();
  const voice = a.page.getByTestId('voice');
  await expect(voice).not.toHaveAttribute('data-voice-status', /off|connecting/, {
    timeout: 20_000,
  });

  if (liveKitConfigured()) {
    // A real LiveKit server: both connect and each hears the other's track.
    for (const page of [a.page, b.page]) {
      await expect(page.getByTestId('voice')).toHaveAttribute('data-voice-status', 'on');
      await expect(page.getByTestId('voice')).toHaveAttribute('data-remote-tracks', '1', {
        timeout: 20_000,
      });
    }
  } else {
    // No LiveKit configured: voice reports itself unavailable and the room keeps working.
    await expect(voice).toHaveAttribute('data-voice-status', 'unavailable');
    await a.page.getByTestId('chat-input').fill('still works');
    await a.page.keyboard.press('Enter');
    await expect(b.page.getByTestId('chat')).toContainText('still works');
  }
});

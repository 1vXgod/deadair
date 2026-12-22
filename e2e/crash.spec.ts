import { expect, test, type Page } from '@playwright/test';
import { registerVerified, waitForRoom } from './helpers.js';

/** The browser gets this source instead of the real file, as if someone had broken it. */
const breakFile = (page: Page, file: string, source: string) =>
  page.route(`**/src/${file}*`, (route) =>
    route.fulfill({ contentType: 'text/javascript', body: source }),
  );

const crash = (page: Page) => page.getByRole('alertdialog');

async function reload(page: Page) {
  await page.unrouteAll();
  await crash(page).getByRole('button', { name: 'Reload' }).click();
}

test('the app cannot start: a message and a reload button, not a white page', async ({ page }) => {
  await test.step('an export is missing', async () => {
    await breakFile(page, 'features/settings/VoiceSettings.tsx', 'export const other = 0;');
    await page.goto('/');
    await expect(crash(page)).toContainText('The game has stopped');
    await expect(crash(page)).toContainText('VoiceSettings');
    await reload(page);
    await expect(page.getByLabel('Email or username')).toBeVisible();
    await expect(crash(page)).toHaveCount(0);
  });

  await test.step('a file is missing', async () => {
    await page.route('**/src/pages/MainMenuPage.tsx*', (route) => route.abort());
    await page.goto('/');
    await expect(crash(page)).toContainText('The game has stopped');
    await reload(page);
    await expect(page.getByLabel('Email or username')).toBeVisible();
  });

  await test.step('in Albanian too', async () => {
    await page.evaluate(() => localStorage.setItem('deadair.language', 'sq'));
    await breakFile(page, 'router.tsx', 'throw new Error("test");');
    await page.goto('/');
    await expect(crash(page)).toContainText('Loja u ndal');
    await expect(crash(page).getByRole('button', { name: 'Ringarko' })).toBeFocused();
  });
});

test('a page that crashes shows the same screen', async ({ page }) => {
  await breakFile(
    page,
    'world/DevScenePage.tsx',
    'export function DevScenePage() { throw new Error("broken on purpose"); }',
  );
  await page.goto('/dev/scene');
  await expect(crash(page)).toContainText('broken on purpose');
  // Going back in the browser leaves it behind.
  await page.evaluate(() => {
    history.pushState(null, '', '/login');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByLabel('Email or username')).toBeVisible();
  await expect(crash(page)).toHaveCount(0);
});

test('a crash in a round: reloading puts the player back into it', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const a = await registerVerified(browser, request, 'crash_a');
  const b = await registerVerified(browser, request, 'crash_b');

  // The menu works even when the 3D scene behind it does not.
  await a.page.request.patch(`${new URL(a.page.url()).origin}/api/settings`, {
    data: { graphicsQuality: 'medium' },
    headers: { Origin: new URL(a.page.url()).origin },
  });
  await breakFile(
    a.page,
    'world/SceneBackdrop.tsx',
    'export default function Broken() { throw new Error("no scene"); }',
  );
  await a.page.reload();
  await expect(a.page.getByTestId('play-button')).toBeVisible();
  await expect(crash(a.page)).toHaveCount(0);
  await a.page.unrouteAll();

  await a.page.getByTestId('play-button').click();
  await a.page.getByTestId('create-name').fill('Crash');
  await a.page.getByTestId('create-submit').click();
  await waitForRoom(a.page);
  const code = (await a.page.getByTestId('room-code').textContent())!.trim();
  // This part of the screen exists only during a round.
  await breakFile(
    b.page,
    'world/hud/DocumentOverlay.tsx',
    'export function DocumentOverlay() { throw new Error("mid-round"); }',
  );
  await b.page.goto(`/play?room=${code}`);
  await waitForRoom(b.page);
  await a.page.getByTestId('start-game').click();
  await expect(a.page.getByTestId('world')).toHaveAttribute('data-phase', 'playing');
  await expect(crash(b.page)).toContainText('mid-round');
  // The page is gone, the player is not: longer than the delay after which a page leaves.
  await b.page.waitForTimeout(1_000);
  await expect(a.page.getByTestId('crew-news')).toHaveCount(0);
  await reload(b.page);
  await waitForRoom(b.page);
  await expect(b.page.getByTestId('world')).toHaveAttribute('data-phase', 'playing');
  await expect(crash(b.page)).toHaveCount(0);
  await a.page.keyboard.press('Tab');
  await expect(a.page.getByTestId('player-row')).toHaveCount(2);
});

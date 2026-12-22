import {
  expect,
  test as base,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { CLIENT_URL, MAILPIT_URL } from './stack.js';

const players: BrowserContext[] = [];

/** Closes the players' pages after every test: open 3D pages go on rendering and slow down the next. */
export const test = base.extend<{ tidy: void }>({
  tidy: [
    async ({ browserName: _ }, use) => {
      await use();
      await Promise.all(players.splice(0).map((context) => context.close()));
    },
    { auto: true },
  ],
});

interface MailpitSearch {
  messages: { ID: string }[];
}

/** Polls Mailpit for the newest message sent to `to` and returns its text body. */
export async function waitForEmail(request: APIRequestContext, to: string): Promise<string> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const search = await request.get(`${MAILPIT_URL}/api/v1/search`, {
      params: { query: `to:"${to}"` },
    });
    expect(search.ok()).toBe(true);
    const { messages } = (await search.json()) as MailpitSearch;
    const first = messages[0];
    if (first) {
      const message = await request.get(`${MAILPIT_URL}/api/v1/message/${first.ID}`);
      expect(message.ok()).toBe(true);
      return ((await message.json()) as { Text: string }).Text;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`No email for ${to} arrived in Mailpit`);
}

/** Registers a new account through the UI and verifies it with the emailed link. */
export async function registerVerified(
  browser: Browser,
  request: APIRequestContext,
  prefix: string,
): Promise<{ page: Page; username: string }> {
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const username = `${prefix}_${suffix}`.slice(0, 20);
  const email = `${username}@example.com`;
  const context = await browser.newContext({
    baseURL: CLIENT_URL,
    viewport: { width: 1280, height: 720 },
    // Firefox is told by its preferences instead (see browsers.ts).
    ...(browser.browserType().name() === 'chromium' ? { permissions: ['microphone'] } : {}),
  });
  players.push(context);
  const page = await context.newPage();
  await page.goto('/register');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill('a long e2e passphrase');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(`We sent a link to ${email}`)).toBeVisible({ timeout: 45_000 });
  const text = await waitForEmail(request, email);
  const link = /https?:\/\/\S+\/verify-email\?token=[A-Za-z0-9_-]+/.exec(text)?.[0];
  expect(link, 'verification link in the email').toBeTruthy();
  await page.goto(link!);
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible();
  // Several 3D pages share one machine: use the light graphics preset.
  const origin = new URL(page.url()).origin;
  const settings = await page.request.patch(`${origin}/api/settings`, {
    data: { graphicsQuality: 'low' },
    headers: { Origin: origin },
  });
  expect(settings.ok()).toBe(true);
  // Reload the session so the client sees the verified flag.
  await page.goto('/');
  await expect(page.getByTestId('play-button')).toBeVisible();
  await expect(page.getByText('Please verify your email.')).toHaveCount(0);
  return { page, username };
}

/** Waits until the world is rendered and connected to its room. */
export async function waitForRoom(page: Page) {
  const world = page.getByTestId('world');
  await expect(world).toHaveAttribute('data-ready', 'true', { timeout: 90_000 });
  await expect(world).toHaveAttribute('data-net', 'connected', { timeout: 20_000 });
}

/** The first player opens a room, the others come in with its code. Returns the code. */
export async function gather(name: string, host: Page, ...others: Page[]): Promise<string> {
  await host.goto('/online');
  await host.getByTestId('create-name').fill(name);
  await host.getByTestId('create-submit').click();
  await waitForRoom(host);
  const code = (await host.getByTestId('room-code').textContent())!.trim();
  await Promise.all(
    others.map((page) => page.goto(`/play?room=${code}`).then(() => waitForRoom(page))),
  );
  return code;
}

/** `E2E_QUALITY=high`: pictures worth looking at, on a computer that can draw them. */
export async function setQuality(...pages: Page[]) {
  if (!process.env.E2E_QUALITY) return;
  for (const page of pages) {
    const { origin } = new URL(page.url());
    await page.request.patch(`${origin}/api/settings`, {
      data: { graphicsQuality: process.env.E2E_QUALITY },
      headers: { Origin: origin },
    });
  }
}

/** With `E2E_SHOTS` set to a folder: pictures of the page there, in English and in Albanian. */
export async function picture(page: Page, name: string) {
  const folder = process.env.E2E_SHOTS;
  if (!folder) return;
  const speak = (language: 'en' | 'sq') =>
    page.evaluate(
      async ([file, language]) => {
        const { useSettingsStore } = (await import(file)) as {
          useSettingsStore: { setState(state: { language: string }): void };
        };
        useSettingsStore.setState({ language });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      },
      ['/src/stores/settings.ts', language] as const,
    );
  for (const [language, ending] of [
    ['sq', '-sq'],
    ['en', ''],
  ] as const) {
    await speak(language);
    await page.screenshot({ path: `${folder}/${name}${ending}.jpg`, type: 'jpeg', quality: 88 });
  }
}

export async function enterPlay(page: Page) {
  await page.getByTestId('click-to-play').click();
  await expect(page.getByTestId('world')).toHaveAttribute('data-mode', 'playing');
}

/** The host starts the round (which captures the mouse); the others click once to deploy. */
export async function startRound(host: Page, ...others: Page[]) {
  await host.getByTestId('start-game').click();
  for (const page of [host, ...others]) {
    const world = page.getByTestId('world');
    await expect(world).toHaveAttribute('data-phase', 'playing');
    if ((await world.getAttribute('data-mode')) !== 'playing') await enterPlay(page);
  }
}

export function remotePositions(page: Page) {
  return page.evaluate(() =>
    (
      window as unknown as {
        __deadairNet: { remotePositions(): ({ x: number; y: number; z: number } | null)[] };
      }
    ).__deadairNet.remotePositions(),
  );
}

/** Moves of this player that the server refused. A fair player has none. */
export function rejectedMoves(page: Page): Promise<string[]> {
  return page.evaluate(() => [
    ...(
      window as unknown as { __deadairNet: { rejectedMoves(): string[] } }
    ).__deadairNet.rejectedMoves(),
  ]);
}

/** How loud the players' voices are on this computer: the highest sample while listening. */
export function voices(page: Page, ms = 1_600): Promise<number> {
  return page.evaluate(async (ms) => {
    const { graph, listenTo } = (
      window as unknown as {
        __deadairSound: {
          graph: { voice: AudioNode };
          listenTo: (node: AudioNode) => {
            read(ms: number): Promise<{ peak: number }>;
            stop(): void;
          };
        };
      }
    ).__deadairSound;
    const ear = listenTo(graph.voice);
    const { peak } = await ear.read(ms);
    ear.stop();
    return peak;
  }, ms);
}

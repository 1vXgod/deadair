import { RADIO } from '../packages/shared/src/index.js';
import { expect, type Browser, type Page } from '@playwright/test';
import { launchBrowser } from './browsers.js';
import { Driver } from './driver.js';
import { registerVerified, startRound, voices, waitForRoom, test } from './helpers.js';

const HEARD = 0.004;
const SILENT = 0.0005;

let others: Browser[];
test.beforeAll(async () => {
  // `E2E_SECOND=firefox` or `msedge`: the second player uses that browser.
  others = await Promise.all([launchBrowser(process.env.E2E_SECOND), launchBrowser()]);
});
test.afterAll(async () => {
  await Promise.all(others.map((browser) => browser.close()));
});

const radio = (page: Page) => page.getByTestId('radio');

async function expectHeard(...pages: Page[]) {
  await Promise.all(
    pages.map((page) =>
      expect.poll(() => voices(page), { timeout: 12_000 }).toBeGreaterThan(HEARD),
    ),
  );
}
async function expectSilent(...pages: Page[]) {
  await Promise.all(
    pages.map((page) => expect.poll(() => voices(page), { timeout: 8_000 }).toBeLessThan(SILENT)),
  );
}

/** LiveKit as this page sees it; `cheat` ignores the client's own rule about sending. */
function sending(page: Page, cheat = false) {
  return page.evaluate(
    async ([file, cheat]) => {
      interface Participant {
        permissions?: { canPublish: boolean; canSubscribe: boolean };
        trackPublications: Map<string, unknown>;
        publishTrack(track: MediaStreamTrack): Promise<unknown>;
      }
      const { voice } = (await import(file)) as {
        voice: { room: { localParticipant: Participant } };
      };
      const me = voice.room.localParticipant;
      const allowed = { ...me.permissions };
      let result = 'not tried';
      if (cheat) {
        Object.defineProperty(me, 'permissions', {
          configurable: true,
          get: () => ({ ...allowed, canPublish: true }),
        });
        const context = new AudioContext();
        const output = context.createMediaStreamDestination();
        const tone = context.createOscillator();
        tone.connect(output);
        tone.start();
        result = await Promise.race([
          me.publishTrack(output.stream.getAudioTracks()[0]!).then(
            () => 'published',
            (error: Error) => `refused: ${error.message}`,
          ),
          new Promise<string>((resolve) => setTimeout(() => resolve('refused: no answer'), 6_000)),
        ]);
        Reflect.deleteProperty(me, 'permissions');
      }
      return { talk: allowed.canPublish, hear: allowed.canSubscribe, result };
    },
    ['/src/world/net/voice.ts', cheat] as const,
  );
}

test('three players: free voice in the lobby, only the radio in a round, silence when it is empty', async ({
  browser,
  request,
}) => {
  test.setTimeout(300_000);
  const [a, b, c] = (
    await Promise.all([
      registerVerified(browser, request, 'rda'),
      registerVerified(others[0]!, request, 'rdb'),
      registerVerified(others[1]!, request, 'rdc'),
    ])
  ).map(({ page }) => page) as [Page, Page, Page];
  const all = [a, b, c];
  await a.goto('/online');
  await a.getByTestId('create-name').fill('Radio');
  await a.getByTestId('create-submit').click();
  await waitForRoom(a);
  const code = (await a.getByTestId('room-code').textContent())!.trim();
  await Promise.all(
    [b, c].map(async (page) => {
      await page.goto(`/play?room=${code}`);
      await waitForRoom(page);
    }),
  );

  await test.step('lobby: V reaches everyone', async () => {
    for (const page of all) await page.getByTestId('join-voice').click();
    for (const page of all) {
      await expect(page.getByTestId('voice')).toHaveAttribute('data-remote-tracks', '2', {
        timeout: 25_000,
      });
    }
    await expectSilent(...all);
    await a.keyboard.down('KeyV');
    await expectHeard(b, c);
    await a.keyboard.up('KeyV');
    await expectSilent(b, c);
    await b.keyboard.down('KeyV');
    await expectHeard(a, c);
    await b.keyboard.up('KeyV');
    // Voices leave the game's own sound chain only: no media element may play them as well.
    for (const page of all) {
      const loud = await page.evaluate(async (file) => {
        const { voice } = (await import(file)) as {
          voice: { speakers: Map<string, { element: HTMLAudioElement }> };
        };
        return [...voice.speakers.values()].filter(({ element }) => !element.muted).length;
      }, '/src/world/net/voice.ts');
      expect(loud).toBe(0);
    }
  });

  const host = new Driver(a);
  await host.setRoundSeconds(120);
  await expect.poll(async () => (await host.view()).roundSeconds).toBe(120);
  await startRound(a, b, c);

  await test.step('round: no chat and no voice through the air', async () => {
    for (const page of all) await expect(page.getByTestId('chat')).toHaveCount(0);
    await a.keyboard.press('Enter');
    await expect(a.getByTestId('chat-input')).toHaveCount(0);
    await expect(a.getByTestId('world')).toHaveAttribute('data-mode', 'playing');
    await a.keyboard.down('KeyV');
    await expectSilent(b, c);
    await a.keyboard.up('KeyV');
  });

  await test.step('round: the radio, one at a time', async () => {
    await a.keyboard.down('KeyR');
    await expect(radio(a)).toHaveAttribute('data-state', 'talking');
    for (const page of [b, c]) await expect(radio(page)).toHaveAttribute('data-state', 'listening');
    await expectHeard(b, c);
    await b.keyboard.down('KeyR');
    await expect(b.getByText('Channel busy')).toBeVisible();
    await expect(radio(b)).toHaveAttribute('data-state', 'listening');
    await b.keyboard.up('KeyR');
    if (process.env.E2E_SHOTS) {
      await a.screenshot({ path: `${process.env.E2E_SHOTS}/radio-a.jpg`, type: 'jpeg' });
      await b.screenshot({ path: `${process.env.E2E_SHOTS}/radio-b.jpg`, type: 'jpeg' });
    }
  });

  await test.step('an empty radio neither sends nor hears, whatever the client does', async () => {
    // A is still holding R.
    await expect(radio(a)).toHaveAttribute('data-state', 'off', {
      timeout: (RADIO.batterySeconds + 5) * 1000,
    });
    await a.keyboard.up('KeyR');
    await expectSilent(b, c);
    await expect.poll(async () => (await sending(a)).talk).toBe(false);
    const cheating = sending(a, true);
    await b.keyboard.down('KeyR');
    await expectHeard(c);
    expect(await voices(a)).toBeLessThan(SILENT);
    await b.keyboard.up('KeyR');
    const { result, ...allowed } = await cheating;
    expect(allowed).toEqual({ talk: false, hear: false });
    expect(result).toContain('refused');
  });

  await test.step('results: everyone talks and hears again', async () => {
    for (const page of all)
      await expect(page.getByTestId('results')).toBeVisible({ timeout: 125_000 });
    await a.keyboard.down('KeyV');
    await expectHeard(b, c);
    await a.keyboard.up('KeyV');
    await expectSilent(b, c);
    await b.keyboard.down('KeyV');
    await expectHeard(a, c);
    await b.keyboard.up('KeyV');
    if (process.env.E2E_SHOTS) {
      await a.screenshot({ path: `${process.env.E2E_SHOTS}/radio-results.jpg`, type: 'jpeg' });
    }
  });
});

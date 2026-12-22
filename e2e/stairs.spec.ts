import {
  floorHeight,
  LOWER_FLOOR,
  PLAYER_CENTER_Y,
  SPRINT_SPEED,
  STAIRWELL,
  UPPER_FLOOR,
} from '../packages/shared/src/index.js';
import { expect, type Browser, type Page } from '@playwright/test';
import { launchBrowser } from './browsers.js';
import { Driver } from './driver.js';
import { registerVerified, rejectedMoves, startRound, waitForRoom, test } from './helpers.js';

/** Late by 120 ms (±20%), and one message in thirty has to be sent again. */
const BAD_CONNECTION = '&netsim=120,0.033';
const SHOTS = process.env.E2E_SHOTS;

let others: Browser[];
test.beforeAll(async () => {
  others = await Promise.all([launchBrowser(process.env.E2E_SECOND), launchBrowser()]);
});
test.afterAll(async () => {
  await Promise.all(others.map((browser) => browser.close()));
});

interface Seen {
  /** Seconds. */
  t: number;
  x: number;
  y: number;
  z: number;
}

/** Notes in every frame where this page draws the player called `name`. */
async function watch(page: Page, name: string) {
  await page.evaluate(
    async ([name, store, poses]) => {
      const { useRoomStore } = (await import(store)) as {
        useRoomStore: { getState(): { players: { displayName: string; userId: string }[] } };
      };
      const { livePoses } = (await import(poses)) as {
        livePoses: { remote: Map<string, { x: number; y: number; z: number }> };
      };
      const { userId } = useRoomStore.getState().players.find((p) => p.displayName === name)!;
      const w = window as unknown as { __seen?: Record<string, Seen[]> };
      const seen: Seen[] = ((w.__seen ??= {})[name] = []);
      const frame = (now: number) => {
        const at = livePoses.remote.get(userId);
        if (at) seen.push({ t: now / 1000, x: at.x, y: at.y, z: at.z });
        if (w.__seen?.[name] === seen) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    },
    [name, '/src/world/net/room-store.ts', '/src/world/net/live-poses.ts'] as const,
  );
}
const seenOf = (page: Page, name: string) =>
  page.evaluate((name) => {
    const w = window as unknown as { __seen: Record<string, Seen[]> };
    const seen = w.__seen[name]!;
    delete w.__seen[name];
    return seen;
  }, name);

interface Step {
  id: string;
  own: boolean;
  volume: number;
}
/** Every step, grab and landing this page has played: its player's own, or everybody else's. */
const steps = (page: Page, own: boolean) =>
  page.evaluate(
    async ([file, own]) =>
      ((await import(file)) as { stepLog: Step[] }).stepLog.filter((s) => s.own === own),
    ['/src/world/audio/steps.ts', own] as const,
  );
const kindsOf = (list: Step[]) => new Set(list.map(({ id }) => id.replace(/-\d+$/, '')));

/** How well a figure moved on somebody's screen, while it was on the stairs. */
function judge(seen: Seen[]) {
  const { startX, endX } = STAIRWELL;
  let fastest = 0;
  let off = 0;
  let still = 0;
  const steps = seen.slice(1).map((b, i) => ({ a: seen[i]!, b }));
  const climbing = steps.filter(({ b }) => b.x > startX && b.x < endX);
  for (const { a, b } of steps) {
    const seconds = Math.max(b.t - a.t, 1 / 240);
    fastest = Math.max(fastest, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / seconds);
  }
  for (const { a, b } of climbing) {
    if (Math.hypot(b.x - a.x, b.z - a.z) / (b.t - a.t) < 0.5) still++;
    const feet = b.y - PLAYER_CENTER_Y;
    off = Math.max(off, Math.abs(feet - floorHeight(b.x, b.z, feet)));
  }
  return { fastest, off, still: still / climbing.length, frames: climbing.length };
}

test('three players on two floors: stairs, railing and ladder, one on a bad connection', async ({
  browser,
  request,
}) => {
  test.setTimeout(300_000);
  const people = await Promise.all([
    registerVerified(browser, request, 'sta'),
    registerVerified(others[0]!, request, 'stb'),
    registerVerified(others[1]!, request, 'stc'),
  ]);
  const [a, b, c] = people.map(({ page }) => new Driver(page)) as [Driver, Driver, Driver];
  const [nameA, , nameC] = people.map(({ username }) => username) as [string, string, string];
  const errors: string[] = [];
  for (const { page } of people) page.on('pageerror', (error) => errors.push(error.message));
  await a.page.goto('/online');
  await a.page.getByTestId('create-name').fill('Stairs');
  await a.page.getByTestId('create-submit').click();
  await waitForRoom(a.page);
  const code = (await a.page.getByTestId('room-code').textContent())!.trim();
  await Promise.all([
    b.page.goto(`/play?room=${code}`).then(() => waitForRoom(b.page)),
    c.page.goto(`/play?room=${code}${BAD_CONNECTION}`).then(() => waitForRoom(c.page)),
  ]);
  const tenMinutes = a.page.getByRole('radio', { name: '10 min' });
  await tenMinutes.click();
  await expect(tenMinutes).toBeChecked();
  await startRound(a.page, b.page, c.page);

  const foot = [33.6, -6.5, 0] as const;
  const top = [33.4, -3.5, UPPER_FLOOR] as const;
  await test.step('A waits below, B on the landing, C goes on to the upper floor', async () => {
    await a.go(...foot);
    await Promise.all([b.go(44.1, -7.1, STAIRWELL.landing), c.go(...top)]);
  });
  // At the start one packet with the place in the lobby may still be on its way.
  const before = await Promise.all(people.map(({ page }) => rejectedMoves(page)));

  await test.step('A and C pass each other on the stairs, there and back', async () => {
    await Promise.all([watch(b.page, nameA), watch(b.page, nameC), watch(c.page, nameA)]);
    await Promise.all([a.go(...top), c.go(...foot)]);
    if (SHOTS) await b.page.screenshot({ path: `${SHOTS}/stairs-b.jpg`, type: 'jpeg' });
    await Promise.all([a.go(...foot), c.go(...top)]);
    const views = {
      'A on the screen of B': judge(await seenOf(b.page, nameA)),
      'C, badly connected, on the screen of B': judge(await seenOf(b.page, nameC)),
      'A on the screen of C': judge(await seenOf(c.page, nameA)),
    };
    for (const [who, { fastest, off, still, frames }] of Object.entries(views)) {
      console.log(
        `${who}: ${frames} frames on the stairs, fastest ${fastest.toFixed(1)} m/s, ` +
          `${(100 * still).toFixed(1)}% standing still, feet up to ${(100 * off).toFixed(0)} cm off the steps`,
      );
      expect(frames, who).toBeGreaterThan(200);
      // Hurries when updates come late, but never jumps, floats or sinks into the steps.
      expect(fastest, who).toBeLessThan(SPRINT_SPEED * 2.6);
      expect(off, who).toBeLessThan(0.3);
    }
    expect(views['A on the screen of B'].still).toBeLessThan(0.08);
  });

  await test.step('C climbs down the ladder and opens the hatch, for everyone', async () => {
    expect((await a.view()).doors.hatch).toBe('locked');
    await c.go(16, 30, LOWER_FLOOR);
    await expect.poll(async () => (await a.view()).doors.hatch).toBe('open');
    expect((await c.position())[1]).toBeCloseTo(LOWER_FLOOR + PLAYER_CENTER_Y, 1);
  });

  await test.step('A jumps over the railing: that hurts, but A stays in the building', async () => {
    await a.go(26, 6.6, UPPER_FLOOR);
    await a.page.evaluate(() => {
      (
        window as unknown as { __deadairGame: { look(yaw: number, pitch: number): void } }
      ).__deadairGame.look(0, 0.3);
    });
    await a.page.keyboard.down('ShiftLeft');
    await a.page.keyboard.down('KeyW');
    await a.page.waitForTimeout(80);
    await a.page.keyboard.down('Space');
    await expect.poll(async () => (await a.position())[1], { timeout: 6_000 }).toBeLessThan(3);
    for (const key of ['Space', 'KeyW', 'ShiftLeft']) await a.page.keyboard.up(key);
    await expect(a.page.getByTestId('notice')).toContainText('Bad landing');
    const [x, y, z] = await a.position();
    expect(y).toBeCloseTo(floorHeight(x, z, 0) + PLAYER_CENTER_Y, 0);
    if (SHOTS) await a.page.screenshot({ path: `${SHOTS}/stairs-fall.jpg`, type: 'jpeg' });
  });

  await test.step('boots, hands and landings are recordings, also those of the others', async () => {
    const [own, ofC, heard] = await Promise.all([
      steps(a.page, true),
      steps(c.page, true),
      steps(b.page, false),
    ]);
    expect([...kindsOf(own)]).toEqual(
      expect.arrayContaining(['concrete', 'stairs', 'grate', 'land-floor']),
    );
    expect([...kindsOf(ofC)]).toEqual(expect.arrayContaining(['rung', 'grab']));
    // The hatch at the foot of the ladder is far from B: silent there, but played all the same.
    expect([...kindsOf(heard)]).toEqual(
      expect.arrayContaining(['stairs', 'grate', 'rung', 'grab', 'land-floor']),
    );
    for (const list of [own, ofC]) {
      const boots = list.filter(({ id }) => id.startsWith('stairs-'));
      expect(boots.length).toBeGreaterThan(20);
      for (const [i, { id }] of boots.entries()) expect(id).not.toBe(boots[i - 1]?.id);
    }
    // As many hands as boots on the ladder.
    const count = (kind: string) => ofC.filter(({ id }) => id.startsWith(`${kind}-`)).length;
    expect(Math.abs(count('rung') - count('grab'))).toBeLessThanOrEqual(1);
  });

  // The server never had to put anybody back, whatever the connection.
  expect(await Promise.all(people.map(({ page }) => rejectedMoves(page)))).toEqual(before);
  expect(errors).toEqual([]);
});

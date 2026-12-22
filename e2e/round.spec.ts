import {
  DOCUMENT_SPOTS,
  INTERACT_POINTS,
  STATION_SPOTS,
  type DoorId,
  type InteractableId,
  type RoomId,
} from '../packages/shared/src/index.js';
import { chromium, expect, type Browser, type Locator } from '@playwright/test';
import { CHROMIUM_ARGS, E2E_CHANNEL } from './chromium-args.js';
import { Driver } from './driver.js';
import { registerVerified, startRound, voices, waitForRoom, test } from './helpers.js';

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

/** Set to a folder to keep pictures of every stage. */
const SHOTS = process.env.E2E_SHOTS;

async function openDoor(d: Driver, door: DoorId) {
  await expect(async () => {
    if ((await d.view()).doors[door] !== 'open') {
      await d.use(`door.${door}`, INTERACT_POINTS[`door.${door}`]);
    }
    // Give the server time to answer: pressing E again too early would close it.
    await expect.poll(async () => (await d.view()).doors[door], { timeout: 4000 }).toBe('open');
  }).toPass({ timeout: 45_000 });
}

/**
 * Opens a door and goes through. When the computer stalls, the server may put the player back and
 * the door shuts by itself meanwhile. A person would press E again, and so does this.
 */
async function passDoor(d: Driver, door: DoorId, [x, z]: [number, number]) {
  for (let attempt = 1; ; attempt++) {
    await openDoor(d, door);
    await d.run([x, z]);
    await d.page.waitForTimeout(300);
    const [atX, , atZ] = await d.position();
    if (Math.hypot(atX - x, atZ - z) < 1.5) return;
    expect(attempt, `put back from the ${door} door again and again`).toBeLessThan(3);
    console.warn(`Put back from the ${door} door to ${atX.toFixed(1)}, ${atZ.toFixed(1)}`);
  }
}

/** From the middle of the hall (west side for control, east for the generator). */
async function enter(d: Driver, room: RoomId) {
  if (room === 'generator') {
    await d.run([4.8, 6.4], [8.6, 1], [17.3, 0]);
    await passDoor(d, 'generator', [21.5, 0]);
  } else if (room === 'control') {
    await d.run([-7, 3], [-10, 0], [-17.3, 0]);
    await passDoor(d, 'control', [-21.5, 0]);
  } else if (room === 'pump') {
    await d.run([0, 8.4], [0, 12], [0, 20.4]);
    await passDoor(d, 'pump', [0, 24]);
  }
}

async function leave(d: Driver, room: RoomId) {
  if (room === 'generator') {
    await d.run([21, 0]);
    await passDoor(d, 'generator', [17, 0]);
    await d.run([8.6, 1], [4.8, 6.4]);
  } else if (room === 'control') {
    await d.run([-21, 0]);
    await passDoor(d, 'control', [-17, 0]);
    await d.run([-10, 0], [-7, 3]);
  } else if (room === 'pump') {
    await d.run([0, 24], [0, 23.6]);
    await passDoor(d, 'pump', [0, 20.4]);
    await d.run([0, 12], [0, 8.4]);
  }
}

/** Between the two desks in the control room. */
const AISLE: [number, number][] = [
  [-23.6, -1.2],
  [-27.3, -1.2],
];

const at = (id: Exclude<InteractableId, 'fuse' | 'document'>) => INTERACT_POINTS[id];

test('two players save the facility: fuse, sequence, pumps, override, evacuation', async ({
  browser,
  request,
}) => {
  test.setTimeout(600_000);
  const [first, other] = await Promise.all([
    registerVerified(browser, request, 'rna'),
    registerVerified(second, request, 'rnb'),
  ]);
  const errors: string[] = [];
  for (const { page } of [first, other]) {
    page.on('pageerror', (error) => errors.push(error.message));
    if (process.env.E2E_QUALITY) {
      const origin = new URL(page.url()).origin;
      await page.request.patch(`${origin}/api/settings`, {
        data: { graphicsQuality: process.env.E2E_QUALITY },
        headers: { Origin: origin },
      });
    }
  }
  await first.page.goto('/online');
  await first.page.getByTestId('create-name').fill('Round');
  await first.page.getByTestId('create-submit').click();
  await waitForRoom(first.page);
  const code = (await first.page.getByTestId('room-code').textContent())!.trim();
  await other.page.goto(`/play?room=${code}`);
  await waitForRoom(other.page);
  // Ten minutes: software rendering is slow, and this test is not about the clock.
  // The radio follows the server's answer, so click and then wait for it.
  const tenMinutes = first.page.getByRole('radio', { name: '10 min' });
  await tenMinutes.click();
  await expect(tenMinutes).toBeChecked();

  const a = new Driver(first.page);
  const b = new Driver(other.page);
  const shot = async (name: string) => {
    if (!SHOTS) return;
    await Promise.all([
      a.page.screenshot({ path: `${SHOTS}/${name}-a.jpg`, type: 'jpeg', quality: 88 }),
      b.page.screenshot({ path: `${SHOTS}/${name}-b.jpg`, type: 'jpeg', quality: 88 }),
    ]);
  };
  if (SHOTS) await a.page.waitForTimeout(1200);
  await shot('0-lobby');
  for (const { page } of [first, other]) await page.getByTestId('join-voice').click();
  for (const { page } of [first, other]) {
    await expect(page.getByTestId('voice')).toHaveAttribute('data-remote-tracks', '1', {
      timeout: 25_000,
    });
  }
  await startRound(a.page, b.page);
  await expect(b.page.getByTestId('time-left')).toHaveText(/^(10:00|09:)/);
  // B uses the flashlight on the way to the sheet, and will need a station for it later.
  const torch = b.page.getByTestId('flashlight');
  await expect(torch).toHaveAttribute('data-on', 'false');
  await b.page.keyboard.press('KeyF');
  await expect(torch).toHaveAttribute('data-on', 'true');

  // A fetches the fuse and carries it to the generator; B finds the start-up sheet.
  const view = await a.view();
  const fuseRoom = (['hall', 'west', 'control', 'pump'] as const)[
    [8.9, -13.4, -29.9, -7.7].findIndex((x) => Math.abs(x - view.fusePosition.x) < 0.2)
  ]!;
  const sheet = DOCUMENT_SPOTS[view.documentSpot]!;
  const fetchFuse = async () => {
    const f = view.fusePosition;
    if (fuseRoom === 'hall') await a.run([4.8, 6.6], [8.2, 6.2]);
    else if (fuseRoom === 'west') await a.run([-7, 3], [-10, 0], [-13.4, 0.4]);
    else {
      await enter(a, fuseRoom);
      if (fuseRoom === 'control') await a.run(...AISLE, [-27.3, 3], [-28.9, 3.4]);
      else await a.run([-6.4, 25]);
    }
    await a.use('fuse', f);
    await expect(a.page.getByTestId('carrying')).toBeVisible();
    // Only one of us can hold it, and the other one is told so.
    await expect.poll(async () => (await b.view()).fuse).toBe('carried');
    await shot('1-carrying');
    // The fuse is heavy: with the sprint key held, A walks and gets its breath back.
    const { level } = await a.stamina();
    if (fuseRoom === 'west') await a.run([-10, 0], [-7, 3]);
    else if (fuseRoom === 'hall') await a.run([4.8, 6.4]);
    else {
      if (fuseRoom === 'control') await a.run([-27.3, 3], ...[...AISLE].reverse());
      await leave(a, fuseRoom);
    }
    await enter(a, 'generator');
    await a.run([32.4, -0.4]);
    expect((await a.stamina()).level).toBeGreaterThanOrEqual(level);
    await a.use('generator.fuse', at('generator.fuse'));
    await expect.poll(async () => (await a.view()).fuse).toBe('installed');
  };
  const readSheet = async () => {
    if (sheet.room === 'west') await b.run([-7, 3], [-10, 0], [-15.2, -0.3]);
    else {
      await enter(b, sheet.room);
      await b.run(sheet.room === 'control' ? [-24.5, -5.2] : [5.2, 23.8]);
    }
    await b.use('document', sheet);
    await expect(b.page.getByTestId('document')).toBeVisible();
    return (await b.document())!;
  };
  const [, sequence] = await Promise.all([fetchFuse(), readSheet()]);
  await shot('2-sequence');
  expect(sequence).toHaveLength(4);

  // A never sees the sequence: B tells it over the radio, which costs battery.
  expect(await a.document()).toBeNull();
  const radio = b.page.getByTestId('radio');
  await b.page.keyboard.down('KeyR');
  await expect(radio).toHaveAttribute('data-state', 'talking');
  await expect.poll(() => voices(a.page), { timeout: 10_000 }).toBeGreaterThan(0.004);
  await b.page.waitForTimeout(3_000);
  await b.page.keyboard.up('KeyR');
  const battery = async (of: Locator) => Number(await of.getAttribute('data-battery'));
  expect(await battery(radio)).toBeLessThan(92);
  await a.run([32.4, 1.35]);
  for (const color of sequence as ('red' | 'yellow' | 'blue')[]) {
    await a.use(`generator.${color}`, at(`generator.${color}`));
  }
  await expect(b.page.locator('[data-objective="power"]')).toHaveAttribute('data-done', 'true');
  await shot('3-power');

  // With the power back, B charges at whichever station is on the way.
  const stations = (await b.view()).stations.map(({ spot }) => ({ spot, ...STATION_SPOTS[spot]! }));
  expect(stations).toHaveLength(3);
  const station =
    stations.find((s) => s.room === 'hall') ?? stations.find((s) => s.room === 'generator')!;
  if (sheet.room === 'west') await b.run([-10, 0], [-7, 3]);
  else await leave(b, sheet.room);
  if (station.room === 'generator') await enter(b, 'generator');
  await b.walkToStation(station.spot);
  // One device at a time. The flashlight is on, so the radio goes first; E swaps them.
  await expect(radio).toHaveAttribute('data-charging', 'true');
  await expect(torch).toHaveAttribute('data-charging', 'false');
  await expect.poll(async () => (await a.view()).stations.some((s) => s.user !== '')).toBe(true);
  await shot('3b-charging-radio');
  await expect(b.page.locator('[data-target="charge.flashlight"]')).toBeVisible();
  await b.page.keyboard.press('KeyE');
  await expect(torch).toHaveAttribute('data-charging', 'true');
  await expect(torch).toHaveAttribute('data-on', 'false');
  await expect(radio).toHaveAttribute('data-charging', 'false');
  const waiting = await battery(radio);
  expect(waiting).toBeLessThan(100);
  await b.page.waitForTimeout(800);
  await shot('3c-charging-flashlight');
  expect(await battery(radio)).toBe(waiting);
  await expect(b.page.locator('[data-target="charge.radio"]')).toBeVisible();
  // Once the flashlight is full, the station goes on with the radio by itself.
  await expect.poll(() => battery(torch), { timeout: 35_000 }).toBe(100);
  await expect.poll(() => battery(radio), { timeout: 25_000 }).toBe(100);
  await expect(radio).toHaveAttribute('data-station', 'none');
  if (station.room === 'generator') await leave(b, 'generator');
  else await b.walk(-5, 5);

  // Pumps: valve and panel together.
  await Promise.all([
    leave(a, 'generator').then(() => enter(a, 'pump')),
    b.walk(0, 8.4).then(() => enter(b, 'pump')),
  ]);
  await Promise.all([a.run([-5.6, 31.6]), b.run([3.4, 30], [5.1, 33])]);
  await shot('4-pump');
  await Promise.all([a.use('pump.valve', at('pump.valve')), b.use('pump.panel', at('pump.panel'))]);
  await expect(a.page.locator('[data-objective="pumps"]')).toHaveAttribute('data-done', 'true');

  // B overrides the exit from the control room while A waits at the lift.
  await Promise.all([
    leave(a, 'pump').then(() => a.run([4.8, 6.4], [5.4, 0], [3, -6.6], [0, -7.4])),
    (async () => {
      await b.run([3.4, 30]);
      await leave(b, 'pump');
      await enter(b, 'control');
      await b.run([-23.2, -1.2], [-28.2, -1]);
      await shot('5-control');
      await b.use('exit.override', at('exit.override'));
    })(),
  ]);
  await expect(a.page.locator('[data-objective="exit"]')).toHaveAttribute('data-done', 'true');
  await a.page.waitForTimeout(2200);
  await shot('6-exit');
  await a.run([0, -13]);
  await leave(b, 'control');
  // The round is won the moment the last of us crosses the threshold.
  await b.run([-6.2, -3], [-3, -7], [0, -8], [0.5, -10.6]);
  await b.page.keyboard.down('KeyW');

  for (const { page } of [first, other]) {
    await expect(page.getByTestId('results')).toHaveAttribute('data-outcome', 'won');
  }
  await b.page.keyboard.up('KeyW');
  await shot('7-results');

  // Play again starts clean for both; then back to the lobby after leaving it lost.
  await first.page.getByTestId('play-again').click();
  await expect(other.page.getByTestId('world')).toHaveAttribute('data-phase', 'playing');
  const again = await b.view();
  expect(again).toMatchObject({ fuse: 'world', generator: 'noFuse', exit: 'locked' });
  expect(errors).toEqual([]);
});

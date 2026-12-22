import {
  DOCUMENT_SPOTS,
  INTERACT_POINTS,
  LOCKER_SPOTS,
  PRESSURE,
  ROOM_PLACES,
  STAFF_BOARD,
  STATION_SPOTS,
  SYMBOL_WALL_SPOTS,
  WORKER,
  WORKER_SPOTS,
  type InteractableId,
  type SectorId,
} from '../packages/shared/src/index.js';
import { expect, type Browser, type Locator } from '@playwright/test';
import { launchBrowser } from './browsers.js';
import { Driver } from './driver.js';
import {
  gather,
  picture,
  registerVerified,
  setQuality,
  startRound,
  voices,
  waitForRoom,
  test,
} from './helpers.js';
import { readManual, readPassword, readRange, readWall } from './solve.js';

let others: Browser[];
test.beforeAll(async () => {
  others = await Promise.all([launchBrowser(process.env.E2E_SECOND), launchBrowser()]);
});
test.afterAll(async () => {
  await Promise.all(others.map((browser) => browser.close()));
});

const at = (id: Exclude<InteractableId, 'fuse' | 'document' | 'medkit' | 'worker'>) =>
  INTERACT_POINTS[id];

test('three players save the facility: start, computer, relays, pressure, a worker, the lift', async ({
  browser,
  request,
}) => {
  test.setTimeout(600_000);
  const people = await Promise.all([
    registerVerified(browser, request, 'rna'),
    registerVerified(others[0]!, request, 'rnb'),
    registerVerified(others[1]!, request, 'rnc'),
  ]);
  const pages = people.map(({ page }) => page);
  const [a, b, c] = pages.map((page) => new Driver(page)) as [Driver, Driver, Driver];
  // The shaft is for the code lock: coming down inside, B would open it by hand.
  for (const d of [a, b, c]) d.shaft = false;
  const errors: string[] = [];
  for (const page of pages) page.on('pageerror', (error) => errors.push(error.message));
  await setQuality(...pages);
  const shot = async (name: string, ...who: Driver[]) => {
    for (const d of who) await picture(d.page, `${name}-${'abc'[[a, b, c].indexOf(d)]}`);
  };

  await test.step('the lobby waits until three are here', async () => {
    const code = await gather('Round', a.page);
    const start = a.page.getByTestId('start-game');
    const { minPlayers } = await a.view();
    if (minPlayers === 3) {
      await expect(start).toBeDisabled();
      await expect(a.page.getByTestId('lobby-status')).toContainText('2');
      await expect(a.page.getByTestId('practice')).toBeEnabled();
      await shot('0-alone', a);
    }
    for (const { page } of [b, c]) {
      await page.goto(`/play?room=${code}`);
      await waitForRoom(page);
      await page.getByTestId('ready').click();
    }
    await expect(start).toBeEnabled();
    // Ten minutes: this test is not about the clock. The radio button follows the server's answer.
    const tenMinutes = a.page.getByRole('radio', { name: '10 min' });
    await tenMinutes.click();
    await expect(tenMinutes).toBeChecked();
    await shot('0-lobby', a, b);
  });

  await Promise.all(pages.map((page) => page.getByTestId('join-voice').click()));
  for (const page of pages) {
    await expect(page.getByTestId('voice')).toHaveAttribute('data-remote-tracks', '2', {
      timeout: 25_000,
    });
  }
  await startRound(a.page, b.page, c.page);
  await expect(b.page.getByTestId('time-left')).toHaveText(/^(10:00|09:)/);
  // B will need a station for the flashlight later.
  const torch = b.page.getByTestId('flashlight');
  await expect(torch).toHaveAttribute('data-on', 'false');
  await b.page.keyboard.press('KeyF');
  await expect(torch).toHaveAttribute('data-on', 'true');

  const view = await a.view();
  const setup = view.setup!;
  const everyone = <T>(check: (d: Driver) => Promise<T>) => Promise.all([a, b, c].map(check));
  const clockMoved = (seconds: number) =>
    everyone((d) =>
      expect(d.page.getByTestId('clock-change')).toHaveAttribute('data-seconds', String(seconds)),
    );
  const done = (objective: string) =>
    everyone((d) =>
      expect(d.page.locator(`[data-objective="${objective}"]`)).toHaveAttribute(
        'data-done',
        'true',
      ),
    );

  const fetchFuse = async () => {
    await a.reach(view.fusePosition);
    await a.use('fuse', view.fusePosition);
    await expect(a.page.getByTestId('carrying')).toBeVisible();
    // Only one of us can hold it, and the others are told so.
    await expect.poll(async () => (await b.view()).fuse).toBe('carried');
    await shot('1-fuse', a);
    // The fuse is heavy: with the sprint key held, A walks and gets its breath back.
    const { level } = await a.stamina();
    await a.reach(at('generator.fuse'));
    expect((await a.stamina()).level).toBeGreaterThanOrEqual(level);
    await a.use('generator.fuse', at('generator.fuse'));
    await expect.poll(async () => (await a.view()).fuse).toBe('installed');
    await a.run([32.4, 1.35]);
  };
  const readDocument = async () => {
    const spot = DOCUMENT_SPOTS[view.documentSpot]!;
    await b.reach(spot);
    await b.use('document', spot);
    await expect(b.page.getByTestId('document')).toHaveAttribute('data-kind', setup.start);
    await shot('1-document', b);
  };
  const saveWorker = async () => {
    const injured = WORKER_SPOTS[setup.worker.spot]!;
    await c.reach(view.medkitPosition);
    await c.use('medkit', view.medkitPosition);
    await expect(c.page.getByTestId('carrying')).toBeVisible();
    await c.reach(injured);
    await c.aim('worker', injured);
    const save = c.page.getByTestId('worker-save');
    await expect(save).toHaveAttribute('data-able', 'true');
    await shot('1-worker', c);
    await c.page.keyboard.press(`Digit${(await save.locator('kbd').textContent())!.trim()}`);
    await clockMoved(WORKER.savedSeconds);
    // They thank C. Whoever is too far away to hear it can't read it either.
    await expect(c.page.getByTestId('speech')).toHaveAttribute('data-line', 'thanks');
    for (const d of [a, b]) {
      const [x, y, z] = await d.position();
      const metres = Math.hypot(x - injured.x, y - injured.y, z - injured.z);
      if (metres < WORKER.hearMetres * 2) continue;
      await expect(d.page.locator('[data-testid="speech"][data-line="thanks"]')).toHaveCount(0);
    }
    await shot('1-saved', c);
    await expect.poll(async () => (await b.view()).worker).toBe('saved');
    await expect(c.page.getByTestId('worker-card')).toHaveCount(0);
  };
  await test.step('at the same time: the fuse, the instructions, the injured worker', () =>
    Promise.all([fetchFuse(), readDocument(), saveWorker()]));

  const radio = b.page.getByTestId('radio');
  const battery = async (of: Locator) => Number(await of.getAttribute('data-battery'));
  await test.step('B reads it out over the radio, A starts the generator', async () => {
    const document = (await b.document())!;
    // What it says never got to the others: B has to tell them, and that costs battery.
    expect(await a.document()).toBeNull();
    expect(await c.document()).toBeNull();
    await b.page.keyboard.down('KeyR');
    await expect(radio).toHaveAttribute('data-state', 'talking');
    for (const { page } of [a, c]) {
      await expect.poll(() => voices(page), { timeout: 10_000 }).toBeGreaterThan(0.004);
    }
    await b.page.waitForTimeout(2_500);
    await b.page.keyboard.up('KeyR');
    expect(await battery(radio)).toBeLessThan(92);

    if (document.kind === 'sheet') {
      expect(document.sequence).toHaveLength(4);
      for (const color of document.sequence) {
        await a.use(`generator.${color}`, at(`generator.${color}`));
      }
    } else {
      const { fuel, cooling, button } = readManual(document.manual, setup.machine);
      await expect(async () => {
        if ((await a.view()).fuel !== fuel) await a.use('generator.fuel', at('generator.fuel'));
        expect((await a.view()).fuel).toBe(fuel);
      }).toPass({ timeout: 20_000, intervals: [50] });
      if ((await a.view()).cooling !== cooling) {
        await a.use('generator.cooling', at('generator.cooling'));
        await expect.poll(async () => (await a.view()).cooling).toBe(cooling);
      }
      await shot('2-machine', a);
      await a.use(`start.${button}`, at(`start.${button}`));
    }
    await done('power');
    await shot('2-power', a);
  });

  /** Everything B needs a station for: one device at a time, E swaps them. */
  const charge = async () => {
    const stations = (await b.view()).stations.map(({ spot }) => ({
      spot,
      ...STATION_SPOTS[spot]!,
    }));
    expect(stations).toHaveLength(3);
    // On B's way to the pumps, and not where A is about to cut the power.
    const inSector = (sector: SectorId) =>
      stations.find((s) => ROOM_PLACES[s.room].sector === sector);
    await b.goToStation((inSector('water') ?? inSector('control') ?? stations[0]!).spot);
    // The flashlight is on, so the radio goes first.
    await expect(radio).toHaveAttribute('data-charging', 'true', { timeout: 25_000 });
    await expect(torch).toHaveAttribute('data-charging', 'false');
    await expect.poll(async () => (await a.view()).stations.some((s) => s.user !== '')).toBe(true);
    await shot('3-charging', b);
    await expect(b.page.locator('[data-target="charge.flashlight"]')).toBeVisible();
    await b.page.keyboard.press('KeyE');
    await expect(torch).toHaveAttribute('data-charging', 'true');
    await expect(torch).toHaveAttribute('data-on', 'false');
    await expect(radio).toHaveAttribute('data-charging', 'false');
    // Once the flashlight is full, the station goes on with the radio by itself.
    await expect.poll(() => battery(torch), { timeout: 45_000 }).toBe(100);
    await expect.poll(() => battery(radio), { timeout: 35_000 }).toBe(100);
    await expect(radio).toHaveAttribute('data-station', 'none');
  };

  const computer = c.page.getByTestId('computer');
  const logIn = async () => {
    // The lockers and the staff board first: the clues to the password.
    for (const clue of [LOCKER_SPOTS[1]!, STAFF_BOARD, at('computer')]) await c.reach(clue);
    await c.use('computer', at('computer'));
    await expect(computer).toHaveAttribute('data-screen', 'login');
    await expect(c.page.getByTestId('pc-clock')).toHaveText(/^0\d:\d\d$/);
    const screen = (await c.screen())!;
    if (screen.mode !== 'login') throw new Error(`${screen.mode} instead of the login`);
    await c.page.keyboard.type('000000');
    await c.page.keyboard.press('Enter');
    await expect.poll(async () => await c.screen()).toMatchObject({ wrong: true, typed: '' });
    const password = readPassword(screen, setup);
    await c.page.keyboard.type(password);
    await expect(c.page.getByTestId('pc-password')).toHaveAttribute('data-value', password);
    await shot('3-login', c);
    await c.page.keyboard.press('Enter');
    await expect(computer).toHaveAttribute('data-screen', 'desktop');
  };
  const connect = async (which: 'right' | 'wrong') => {
    const rows = readWall((await a.view()).setup!);
    for (const [i, row] of rows.entries()) {
      // One mistake is enough: the other two rows are right.
      const [p, q] = i === 1 ? row[which] : row.right;
      await a.page.getByTestId(`relay-${i}-${p}`).click();
      await a.page.getByTestId(`relay-${i}-${q}`).click();
    }
    await shot(`3-relays-${which}`, a);
    await a.page.getByTestId('relays-connect').click();
  };
  const relays = async (loggedIn: Promise<void>) => {
    await a.reach(SYMBOL_WALL_SPOTS[setup.wallSpot]!);
    await a.reach(at('relays'));
    await a.use('relays', at('relays'));
    await expect(a.page.getByTestId('panel-relays')).toBeVisible();
    await loggedIn;
    const before = (await a.view()).setup!.rows;
    await connect('wrong');
    await clockMoved(-15);
    // New rows, and no power where C is reading.
    expect((await a.view()).setup!.rows).not.toEqual(before);
    await expect(computer).toHaveCount(0);
    await shot('3-cut', a, c);
    await expect(c.page.getByTestId('world')).toHaveAttribute('data-mode', 'playing');
    await expect.poll(async () => (await a.view()).relaysLocked, { timeout: 15_000 }).toBe(false);
    await connect('right');
    await done('relays');
    await expect(a.page.getByTestId('panel-relays')).toHaveCount(0);
    await expect(a.page.getByTestId('world')).toHaveAttribute('data-mode', 'playing');
  };
  const readFiles = async () => {
    // The power is back, and somebody is still logged in.
    await expect.poll(async () => (await c.view()).computer, { timeout: 25_000 }).toBe('open');
    await c.use('computer', at('computer'));
    const search = async <T>(tab: 'pc-files' | 'pc-bin', find: (body: string) => T | null) => {
      await c.page.getByTestId(tab).click();
      const files = c.page.locator('[data-testid^="pc-file-"]');
      await expect(c.page.getByTestId(tab)).toHaveAttribute('aria-pressed', 'true');
      for (let i = 0; i < (await files.count()); i++) {
        await files.nth(i).click();
        const file = c.page.getByTestId('pc-file');
        await expect(file).toBeVisible();
        const found = find((await file.textContent()) ?? '');
        if (found) await shot(`3-file-${tab}`, c);
        await c.page.getByTestId('pc-back').click();
        if (found) return found;
        await expect(files.first()).toBeVisible();
      }
      throw new Error(`Nothing in ${tab}`);
    };
    const code = await search('pc-files', (body) => /Code: (\d{4})/.exec(body)?.[1] ?? null);
    const range = await search('pc-bin', readRange);
    await shot('3-desktop', c);
    await c.page.keyboard.press('Escape');
    await expect(computer).toHaveCount(0);
    await expect(c.page.getByTestId('world')).toHaveAttribute('data-mode', 'playing');
    return { code, range };
  };
  const { code, range } =
    await test.step('at the same time: B charges, C reads the computer, A connects the relays', async () => {
      const loggedIn = logIn();
      const [files] = await Promise.all([relays(loggedIn).then(readFiles), charge(), loggedIn]);
      return files;
    });

  await test.step('A reads the gauge upstairs, B turns the wheel, both hold on', async () => {
    const [low, high] = range;
    await Promise.all([a.reach(at('pump.panel')), b.reach(at('pump.valve'))]);
    expect(await b.gauge()).toBeNull();
    // B turns blind, for as long as A says. Then A reads the needle once it rests.
    const turn = async (wheel: 'pump.left' | 'pump.right', seconds: number) => {
      await b.hold(wheel, at(wheel));
      await b.page.waitForTimeout(seconds * 1000);
      await b.letGo();
      for (let before = await a.gauge(); ;) {
        await a.page.waitForTimeout(300);
        const now = (await a.gauge())!;
        if (now === before) return now;
        before = now;
      }
    };
    // Which way is up is different every round.
    const first = (await a.gauge())!;
    let needle = await turn('pump.right', 0.5);
    const right = Math.sign(needle - first);
    expect(right).not.toBe(0);
    const middle = (low + high) / 2;
    for (let tries = 0; Math.abs(needle - middle) > 2; tries++) {
      expect(tries, 'turning the wheel').toBeLessThan(6);
      const wheel = middle > needle === right > 0 ? 'pump.right' : 'pump.left';
      needle = await turn(wheel, Math.abs(middle - needle) / PRESSURE.perSecond);
    }
    await a.aim('pump.panel', at('pump.panel'));
    await shot('4-gauge', a);
    await Promise.all([
      a.hold('pump.panel', at('pump.panel')),
      b.hold('pump.valve', at('pump.valve')),
    ]);
    for (const { page } of [a, b]) {
      await expect(page.getByTestId('hold-progress')).toHaveAttribute('data-both', 'true');
    }
    await shot('4-hold', b);
    await done('pumps');
    await Promise.all([a.letGo(), b.letGo()]);
  });

  const openShaft = async () => {
    await b.reach(at('keypad'));
    await b.use('keypad', at('keypad'));
    await expect(b.page.getByTestId('panel-keypad')).toBeVisible();
    await b.page.keyboard.type(code);
    await shot('5-keypad', b);
    await b.page.keyboard.press('Enter');
    await expect(b.page.getByTestId('panel-keypad')).toHaveCount(0);
    await expect.poll(async () => (await a.view()).doors.hatch).toBe('open');
    await b.go(0, -8);
  };
  const override = async () => {
    await c.reach(at('exit.override'));
    await c.use('exit.override', at('exit.override'));
  };
  await test.step('B opens the shaft with the code, C the lift, and everyone leaves', async () => {
    await Promise.all([a.go(0, -7.4), override(), openShaft()]);
    await done('exit');
    await a.page.waitForTimeout(2200);
    await shot('6-exit', a);
    await a.run([0, -13]);
    await b.run([-1, -12.4]);
    // The round is won the moment the last of us crosses the threshold.
    await c.go(0, -8);
    await c.run([0.5, -10.6]);
    await c.page.keyboard.down('KeyW');
    for (const page of pages) {
      await expect(page.getByTestId('results')).toHaveAttribute('data-outcome', 'won');
    }
    await c.page.keyboard.up('KeyW');
    await shot('7-results', a, b);
  });

  // Play again starts clean for everyone, with another plan.
  await a.page.getByTestId('play-again').click();
  await expect(b.page.getByTestId('world')).toHaveAttribute('data-phase', 'playing');
  const again = await b.view();
  expect(again).toMatchObject({
    ...{ fuse: 'world', generator: 'noFuse', relays: false, pump: 'noPower', exit: 'locked' },
    ...{ worker: 'waiting', computer: 'off', medkit: 'world' },
  });
  expect(again.setup).not.toEqual(setup);
  expect(errors).toEqual([]);
});

/**
 * A whole round over real WebSockets: three clients walk at legal speed through the movement
 * validator, use things only by asking the server, and tell each other what only one of them sees.
 * The stairs and the railing are left out here: floors.test.ts is about them.
 */
import {
  DOCUMENT_SPOTS,
  GAME_MESSAGES,
  GAME_PHASES,
  UPPER_FLOOR,
  type DocumentPayload,
} from '@deadair/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solveManual } from '../src/game/puzzles/manual.js';
import { pairs } from '../src/game/puzzles/relays.js';
import { type Bot, goTo, leaveAll, place, start, team } from './game-bot.js';
import { createTestContext, type TestContext } from './helpers.js';
import { listen, serverRoom, sleep, waitFor } from './rooms-helpers.js';

let ctx: TestContext;
let endpoint: string;

beforeAll(async () => {
  ctx = await createTestContext({
    realtime: true,
    roomTiming: { reconnectSeconds: 5, emptyDisposeMs: 2000 },
    config: { minPlayers: 3 },
  });
  endpoint = await listen(ctx);
});
afterAll(async () => {
  await leaveAll();
  await ctx?.close();
});

/** Starts the generator with what somebody else read out. */
async function startGenerator(bot: Bot, document: DocumentPayload) {
  if (document.kind === 'sheet') {
    for (const color of document.sequence) await bot.use(`generator.${color}`);
    return;
  }
  const { fuel, cooling, button } = solveManual(document.manual, bot.setup.machine);
  while (bot.game.fuel !== fuel) await bot.use('generator.fuel');
  if (bot.game.cooling !== cooling) await bot.use('generator.cooling');
  await bot.use(`start.${button}`);
}

describe('a full round', () => {
  it('three players restore everything, escape and play again', { timeout: 90_000 }, async () => {
    const { room, bots } = await team(ctx, endpoint, 3);
    const [a, b, turner] = bots as [Bot, Bot, Bot];
    await start(bots);
    // Known spots, so the walk is the same every time. The answers stay random.
    const { round } = serverRoom(room.id);
    round.view.fusePosition = { x: 2, y: 0.12, z: 7 };
    round.view.documentSpot = 2;
    const sheet = DOCUMENT_SPOTS[2]!;
    expect(sheet.room).toBe('west');
    const wheel = (async () => {
      await goTo(turner, 'pump');
      await turner.path([-5.6, 31.5]);
    })();

    // Two grab the fuse in the same instant: exactly one gets it.
    await Promise.all([a.walk(2, 6.5), b.walk(1.5, 7.5)]);
    a.send(GAME_MESSAGES.interact, { target: 'fuse' });
    b.send(GAME_MESSAGES.interact, { target: 'fuse' });
    await waitFor(() => a.game.fuse === 1 && b.game.fuse === 1);
    const carrier = a.game.fuseHolder === a.id ? a : b;
    const reader = carrier === a ? b : a;
    await waitFor(() => reader.notices.includes('fuse.taken'));

    // One reads the document, the other installs the fuse and starts the generator.
    await Promise.all([
      (async () => {
        await goTo(carrier, 'generator');
        await carrier.walk(32.3, 0.7);
        await carrier.use('generator.fuse');
        await waitFor(() => reader.document !== null, 15_000, 'the document');
        await startGenerator(carrier, reader.document!);
      })(),
      (async () => {
        await reader.path([-7, 5], [-9, 0], [sheet.x, 0]);
        await reader.use('document');
        await waitFor(() => reader.document !== null);
        // On to the control room, where the way out is opened at the end.
        await reader.path([-17.6, 0]);
        await reader.openDoor('control');
        await reader.path([-21, 0], [-28, -1]);
      })(),
    ]);
    expect(carrier.document).toBeNull();
    expect(turner.document).toBeNull();
    await waitFor(() => bots.every((x) => x.game.generator === 3), 6000, 'power');

    // Upstairs: the relays, then the gauge. Whoever is at the wheel hears where the needle is.
    place(room.id, carrier, 33.6, UPPER_FLOOR, 1);
    await carrier.path([33.6, 3]);
    await carrier.openDoor('switchroom');
    await carrier.path([36.6, 3], [41.6, -0.6]);
    await carrier.use('relays');
    await waitFor(() => carrier.panel === 'relays');
    const { wall, rows } = carrier.setup;
    carrier.send(GAME_MESSAGES.relays, { picks: rows.map((row) => pairs(wall, row)[0]!) });
    await waitFor(() => bots.every((x) => x.game.relays) && carrier.panel === null, 3000, 'relays');
    await carrier.path([36.7, 6.4]);
    await wheel;
    await waitFor(() => carrier.gauge !== null);
    const { low, high } = round.plan.pressure;
    const goal = (low + high) / 2;
    const first = carrier.gauge!;
    turner.hold('pump.right');
    await waitFor(() => Math.abs(carrier.gauge! - first) > 1, 3000, 'the needle moves');
    const rightIsUp = carrier.gauge! > first;
    turner.hold(goal > first === rightIsUp ? 'pump.right' : 'pump.left');
    await waitFor(() => Math.abs(carrier.gauge! - goal) < 1.6, 12_000, 'the right pressure');
    turner.hold('pump.valve');
    const flooded = turner.game.water;
    await waitFor(() => turner.game.valveEngaged, 3000, 'wheel');
    carrier.hold('pump.panel');
    await waitFor(() => bots.every((x) => x.game.pump === 2), 8000, 'pumps');
    await waitFor(() => turner.game.water < flooded, 3000, 'draining');
    expect(turner.gauge).toBeNull();

    // Override in the control room, then everyone to the lift.
    await reader.use('exit.override');
    await waitFor(() => bots.every((x) => x.game.exit === 2), 3000, 'exit open');
    await Promise.all([
      (async () => {
        await reader.path([-20.8, 0]);
        await reader.openDoor('control');
        await reader.path([-17.4, 0], [-9, 0], [-4, -7], [0, -8.5], [1, -13]);
      })(),
      (async () => {
        await turner.path([0, 24]);
        await turner.openDoor('pump');
        await turner.path([0, 9], [5, 0], [0, -8.5], [0, -13]);
      })(),
      (async () => {
        place(room.id, carrier, 20.8, 0, 0);
        await carrier.openDoor('generator');
        await carrier.path([17.4, 0], [9, 0], [4, -7], [0, -8.5]);
        expect(a.game.phase).toBe(1);
        await carrier.path([-1, -13]);
      })(),
    ]);
    await waitFor(
      () => bots.every((x) => x.game.phase === GAME_PHASES.indexOf('won')),
      4000,
      'win',
    );
    await waitFor(() =>
      [...a.joined.room.state.players.values()].every(
        (p) => (p as unknown as { escaped: boolean }).escaped,
      ),
    );
    for (const { joined } of bots) {
      expect(joined.corrections.filter((c) => c.reason !== 'round_start')).toHaveLength(0);
    }

    // Play again: a clean facility and everyone back at the start.
    await sleep(100);
    await start(bots);
    expect(a.game).toMatchObject({ generator: 0, pump: 0, relays: false, exit: 0, fuse: 0 });
    expect(a.position.z).toBeGreaterThan(5);
  });
});

/**
 * A whole round over real WebSockets: every client walks at legal speed through the
 * movement validator and uses things only by asking the server.
 */
import { DOCUMENT_SPOTS, GAME_MESSAGES, GAME_PHASES, INTERACT_POINTS } from '@deadair/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Bot, goTo, leaveAll, start, team } from './game-bot.js';
import { createTestContext, type TestContext } from './helpers.js';
import { listen, serverRoom, waitFor } from './rooms-helpers.js';

let ctx: TestContext;
let endpoint: string;

beforeAll(async () => {
  ctx = await createTestContext({
    realtime: true,
    roomTiming: { reconnectSeconds: 5, emptyDisposeMs: 2000 },
  });
  endpoint = await listen(ctx);
});
afterAll(async () => {
  await leaveAll();
  await ctx?.close();
});

describe('a full round', () => {
  it('two players restore everything, escape and play again', { timeout: 90_000 }, async () => {
    const { room, bots } = await team(ctx, endpoint, 2);
    const [a, b] = bots as [Bot, Bot];
    await start(bots);
    // Known spots, so the walk is the same every time. The sequence stays random.
    const server = serverRoom(room.id);
    server.round.view.fusePosition = { x: 2, y: 0.12, z: 7 };
    server.round.view.documentSpot = 0;

    // Both grab the fuse in the same instant: exactly one gets it.
    await Promise.all([a.walk(2, 6.5), b.walk(1.5, 7.5)]);
    a.send(GAME_MESSAGES.interact, { target: 'fuse' });
    b.send(GAME_MESSAGES.interact, { target: 'fuse' });
    await waitFor(() => a.game.fuse === 1 && b.game.fuse === 1);
    const carrier = a.game.fuseHolder === a.id ? a : b;
    const reader = carrier === a ? b : a;
    await waitFor(() => reader.notices.includes('fuse.taken'));

    // One reads the document, the other installs the fuse.
    await Promise.all([goTo(carrier, 'generator'), goTo(reader, 'control')]);
    const doc = DOCUMENT_SPOTS[0]!;
    await Promise.all([
      (async () => {
        await carrier.walk(32.3, 0.7);
        await carrier.use('generator.fuse');
      })(),
      (async () => {
        await reader.walk(doc.x, doc.z + 1.2);
        await reader.use('document');
      })(),
    ]);
    await waitFor(() => reader.sequence !== null && reader.game.generator === 1);
    expect(carrier.sequence).toBeNull();
    for (const color of reader.sequence!) await carrier.use(`generator.${color}`);
    await waitFor(() => a.game.generator === 3 && b.game.generator === 3, 6000, 'power');

    // Meet at the pump: valve and panel together.
    await Promise.all([
      (async () => {
        await carrier.path([20.8, 0]);
        await carrier.openDoor('generator');
        await carrier.path([17.4, 0], [9, 0], [5, 7]);
      })(),
      (async () => {
        await reader.path([-20.8, 0]);
        await reader.openDoor('control');
        await reader.path([-17.4, 0], [-9, 0]);
      })(),
    ]);
    // Doors may have auto-closed or been opened by the other: go in one after another.
    await goTo(carrier, 'pump');
    await reader.path([0, 9], [0, 20.6]);
    await reader.openDoor('pump');
    await reader.path([0, 24]);
    const valve = INTERACT_POINTS['pump.valve'];
    const panel = INTERACT_POINTS['pump.panel'];
    await Promise.all([
      carrier.path([valve.x, valve.z - 1.3]),
      reader.path([panel.x - 1.3, panel.z]),
    ]);
    const flooded = a.game.water;
    await Promise.all([carrier.use('pump.valve'), reader.use('pump.panel')]);
    await waitFor(() => a.game.pump === 2 && b.game.pump === 2, 3000, 'pumps');
    await waitFor(() => a.game.water < flooded, 3000, 'draining');

    // Override in the control room, then everyone to the lift.
    await reader.path([0, 24], [0, 23.4]);
    await reader.openDoor('pump');
    await Promise.all([
      (async () => {
        await reader.path([0, 9], [-9, 0], [-17.6, 0]);
        await reader.openDoor('control');
        await reader.path([-21, 0], [-28, -1]);
        await reader.use('exit.override');
      })(),
      (async () => {
        await carrier.path([0, 24], [0, 23.4]);
        await carrier.openDoor('pump');
        await carrier.path([0, 9], [5, 0], [0, -8.5]);
      })(),
    ]);
    await waitFor(() => a.game.exit === 2 && b.game.exit === 2, 3000, 'exit open');
    await carrier.path([0, -13]);
    await waitFor(() => a.joined.room.state.players.get(carrier.id)!.connected);
    expect(a.game.phase).toBe(1);
    await reader.path([-20.8, 0]);
    await reader.openDoor('control');
    await reader.path([-17.4, 0], [-9, 0], [-4, -7], [0, -8.5], [1, -13]);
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
    expect(a.joined.corrections.filter((c) => c.reason !== 'round_start')).toHaveLength(0);
    expect(b.joined.corrections.filter((c) => c.reason !== 'round_start')).toHaveLength(0);

    // Play again: a clean facility and everyone back at the start.
    await start(bots);
    expect(a.game).toMatchObject({ generator: 0, pump: 0, exit: 0, fuse: 0 });
    expect(a.position.z).toBeGreaterThan(5);
  });
});

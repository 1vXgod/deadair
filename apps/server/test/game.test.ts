import { GAME_MESSAGES } from '@deadair/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Bot, leaveAll, start, team, type GameFields } from './game-bot.js';
import { createTestContext, type TestContext } from './helpers.js';
import { listen, serverRoom, sleep, waitFor } from './rooms-helpers.js';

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

describe('host controls of the round', () => {
  it('lets only the host start it, configure its length and return to the lobby', async () => {
    const { bots } = await team(ctx, endpoint, 2);
    const [a, b] = bots as [Bot, Bot];
    b.send(GAME_MESSAGES.start);
    await waitFor(() => b.joined.errors.includes('not_host'));
    expect(a.game.phase).toBe(0);
    a.send(GAME_MESSAGES.roundSettings, { roundSeconds: 300 });
    await waitFor(() => b.game.timeLeft === 300);
    a.send(GAME_MESSAGES.roundSettings, { roundSeconds: 5 }); // invalid: ignored
    await waitFor(() => a.joined.errors.includes('invalid'));
    await start(bots);
    a.send(GAME_MESSAGES.toLobby); // not in the middle of a round
    await sleep(200);
    expect(a.game.phase).toBe(1);
    await waitFor(() => a.game.timeLeft < 300 && a.game.timeLeft === b.game.timeLeft);
  });
});

describe('reconnection during a round', () => {
  it('drops the fuse at once and restores the player into the same game', async () => {
    const { room, bots } = await team(ctx, endpoint, 2);
    const [a, b] = bots as [Bot, Bot];
    await start(bots);
    serverRoom(room.id).round.view.fusePosition = { x: b.position.x, y: 0.12, z: b.position.z };
    await b.use('fuse');
    await waitFor(() => a.game.fuseHolder === b.id);
    const token = b.joined.room.reconnectionToken;
    await b.joined.room.leave(false); // network drop, not a consented leave
    await waitFor(() => a.game.fuse === 0 && a.game.fuseHolder === '', 4000, 'fuse dropped');
    const again = await b.joined.client.reconnect(token);
    await waitFor(() => (again.state as { game?: GameFields })?.game?.phase === 1);
    expect(again.sessionId).toBe(b.id);
    expect((again.state as { game: GameFields }).game.round).toBe(a.game.round);
    // The fuse is there for anyone, exactly once.
    await a.walk(b.position.x + 0.5, b.position.z);
    await a.use('fuse');
    await waitFor(() => a.game.fuseHolder === a.id);
    await again.leave();
  });
});

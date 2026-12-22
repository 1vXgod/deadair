/** Who may start what, practice, bots, and what leaves the server, over real WebSockets. */
import { GAME_MESSAGES, LOWER_FLOOR, UPPER_FLOOR, type LocalText } from '@deadair/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Bot, leaveAll, place, start, team } from './game-bot.js';
import { createTestContext, type TestContext } from './helpers.js';
import { listen, serverRoom, sleep, waitFor } from './rooms-helpers.js';

const SEED = 20_261_222;
let ctx: TestContext;
let endpoint: string;

beforeAll(async () => {
  ctx = await createTestContext({
    realtime: true,
    roomTiming: { reconnectSeconds: 5, emptyDisposeMs: 2000 },
    config: { minPlayers: 3, roundSeed: SEED },
  });
  endpoint = await listen(ctx);
});
afterAll(async () => {
  await leaveAll();
  await ctx?.close();
});

const synced = (bot: Bot) => JSON.stringify(bot.joined.room.state);

describe('the size of the team', () => {
  it('needs three to start; practice is for one, and can be ended at any time', async () => {
    const { bots } = await team(ctx, endpoint, 1);
    const [a] = bots as [Bot];
    expect(a.game).toMatchObject({ minPlayers: 3, practice: false });
    a.send(GAME_MESSAGES.start);
    await waitFor(() => a.joined.errors.includes('too_few_players'));
    expect(a.game.phase).toBe(0);
    await start(bots, true);
    expect(a.game.practice).toBe(true);
    await waitFor(() => a.game.timeLeft >= 1 && a.game.timeLeft < 30);
    a.send(GAME_MESSAGES.toLobby);
    await waitFor(() => a.game.phase === 0 && !a.game.practice);
  });
});

describe('ROUND_SEED', () => {
  it('starts every room with the same round, and goes on with others', async () => {
    const seeds: number[] = [];
    const setups: unknown[] = [];
    for (let room = 0; room < 2; room++) {
      const { room: made, bots } = await team(ctx, endpoint, 1);
      const [a] = bots as [Bot];
      await start(bots, true);
      seeds.push(serverRoom(made.id).round.plan.seed);
      setups.push(a.setup);
      a.send(GAME_MESSAGES.toLobby);
      await waitFor(() => a.game.phase === 0);
      await start(bots, true);
      expect(a.setup).not.toEqual(setups[0]);
      await a.joined.room.leave();
    }
    expect(seeds).toEqual([SEED, SEED]);
    expect(setups[1]).toEqual(setups[0]);
  });
});

describe('bots', () => {
  it('fill up the team when the host asks, stand in the room and leave again', async () => {
    const { bots } = await team(ctx, endpoint, 2);
    const [a, b] = bots as [Bot, Bot];
    b.send(GAME_MESSAGES.bot, { order: 'add' });
    await waitFor(() => b.joined.errors.includes('not_host'));
    a.send(GAME_MESSAGES.bot, { order: 'add' });
    a.send(GAME_MESSAGES.bot, { order: 'add' });
    const names = () => [...b.joined.room.state.players.values()].map((p) => p.displayName);
    await waitFor(() => names().includes('Bot 1') && names().includes('Bot 2'));
    // The host can send them away like anybody else, without a ban.
    a.send('kick', { sessionId: 'bot-1' });
    await waitFor(() => !names().includes('Bot 1'));
    await start(bots);
    const before = { ...b.joined.room.state.players.get('bot-2')! };
    await a.path([-2, 4]);
    await waitFor(
      () => {
        const now = b.joined.room.state.players.get('bot-2')!;
        return Math.hypot(now.x - before.x, now.z - before.z) > 100;
      },
      6000,
      'the bot to follow',
    );
    await a.joined.room.leave();
    await b.joined.room.leave();
  });
});

describe('what leaves the server', () => {
  it('is never an answer, only what somebody is looking at', async () => {
    const { room, bots } = await team(ctx, endpoint, 3);
    const [a, b, c] = bots as [Bot, Bot, Bot];
    await start(bots);
    const { round } = serverRoom(room.id);
    const { plan } = round;
    const secrets = () => {
      for (const text of [plan.password, plan.shaftCode, plan.shift.user]) {
        expect(synced(a)).not.toContain(`"${text}"`);
      }
      expect(synced(a)).not.toMatch(/sequence|manual"|pressure|hint|files|settings/);
      const bodies = plan.files.map((f) => JSON.stringify(f.body.en).slice(1, 40));
      for (const body of bodies) expect(synced(a)).not.toContain(body);
    };
    expect(a.setup.wall).toEqual(plan.setup.wall);
    expect(Object.keys(a.setup).sort()).toEqual(Object.keys(plan.setup).sort());
    secrets();

    // The screen goes to those in front of it, a file only once it is opened.
    round.view.generator = 'running';
    round.view.pump = 'standby';
    place(room.id, a, 24.4, UPPER_FLOOR, 15.2);
    place(room.id, b, 25.2, UPPER_FLOOR, 15.4);
    await a.use('computer');
    await b.use('computer');
    await waitFor(() => a.screen?.mode === 'login' && b.screen?.mode === 'login');
    expect([a.screen!.mine, b.screen!.mine]).toEqual([true, false]);
    a.send(GAME_MESSAGES.computer, { action: 'type', text: plan.password });
    a.send(GAME_MESSAGES.computer, { action: 'enter' });
    await waitFor(() => b.screen?.mode === 'desktop' && a.game.computer === 2);
    const seen: LocalText[] = [];
    const id = plan.files.findIndex((f) => !f.deleted);
    expect(JSON.stringify(b.screen)).not.toContain('body');
    a.send(GAME_MESSAGES.computer, { action: 'open', file: id });
    await waitFor(() => b.screen?.mode === 'file');
    if (b.screen?.mode === 'file') seen.push(b.screen.body);
    expect(seen).toEqual([plan.files[id]!.body]);
    expect(c.screen).toBeNull();
    secrets();

    // The needle only upstairs, and what the injured worker says only next to them.
    expect(a.gauge).toBeNull();
    place(room.id, c, 37, UPPER_FLOOR, 6.4);
    await waitFor(() => c.gauge !== null);
    expect([a.gauge, b.gauge]).toEqual([null, null]);
    a.send(GAME_MESSAGES.worker, { action: 'task' });
    a.send(GAME_MESSAGES.keypad, { code: plan.shaftCode }); // from far away
    await sleep(200);
    expect(round.view.doors.hatch).toBe('locked');
    expect(a.speech.filter((s) => s.line !== 'hello')).toEqual([]);
    place(room.id, a, 22, LOWER_FLOOR, 27.4);
    a.send(GAME_MESSAGES.keypad, { code: '12345' }); // not a code
    await waitFor(() => a.joined.errors.includes('invalid'));
    a.send(GAME_MESSAGES.keypad, { code: plan.shaftCode });
    await waitFor(() => c.game.doorHatch === 1);
    secrets();
  });
});

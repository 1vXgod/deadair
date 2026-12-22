import { DEVICES, GAME_MESSAGES } from '@deadair/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Bot, leaveAll, start, team, type GameFields } from './game-bot.js';
import { createTestContext, type TestContext } from './helpers.js';
import { listen, playerOf, serverRoom, sleep, waitFor } from './rooms-helpers.js';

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

describe('talking during a round', () => {
  it('leaves only the radio: no chat, one speaker, and only the speaker makes voice noise', async () => {
    const { bots } = await team(ctx, endpoint, 2);
    const [a, b] = bots as [Bot, Bot];
    const said = (text: string) => a.joined.chat.some((m) => m.kind === 'user' && m.text === text);
    b.send('chat', { text: 'in the lobby' });
    await waitFor(() => said('in the lobby'));
    b.send('voice', { level: 7 });
    await waitFor(() => playerOf(a.joined, b.joined)?.loudness === 7);

    await start(bots);
    await waitFor(() => playerOf(a.joined, b.joined)?.loudness === 0);
    b.send('chat', { text: 'during the round' });
    await waitFor(() => b.joined.errors.includes('invalid'));
    b.send('voice', { level: 7 });
    await sleep(200);
    expect(playerOf(a.joined, b.joined)?.speaking).toBe(false);
    expect(said('during the round')).toBe(false);

    b.send(GAME_MESSAGES.radio, { on: true });
    await waitFor(() => a.game.radioSpeaker === b.id);
    a.send(GAME_MESSAGES.radio, { on: true });
    await waitFor(() => a.notices.includes('radio.busy'));
    b.send('voice', { level: 7 });
    await waitFor(() => playerOf(a.joined, b.joined)?.loudness === 7);
    await waitFor(() => (playerOf(a.joined, b.joined)?.battery ?? 100) < 100);
    expect(playerOf(a.joined, a.joined)?.battery).toBe(100);
    b.send('voice', { level: 16 }); // out of range
    await waitFor(() => b.joined.errors.filter((e) => e === 'invalid').length === 2);
    b.send(GAME_MESSAGES.radio, { on: false });
    await waitFor(() => a.game.radioSpeaker === '');
    expect(playerOf(a.joined, b.joined)?.speaking).toBe(false);

    // A player muted by the host loses the channel and can't take it.
    b.send(GAME_MESSAGES.radio, { on: true });
    await waitFor(() => a.game.radioSpeaker === b.id);
    a.send('mute', { sessionId: b.id, muted: true });
    await waitFor(() => a.game.radioSpeaker === '');
    b.send(GAME_MESSAGES.radio, { on: true });
    await sleep(200);
    expect(a.game.radioSpeaker).toBe('');
  });

  it('tells everyone where the charging stations are and who is using one', async () => {
    const { room, bots } = await team(ctx, endpoint, 2);
    const [a, b] = bots as [Bot, Bot];
    await start(bots);
    const { round } = serverRoom(room.id);
    await waitFor(() => b.game.stations.length === round.view.stations.length);
    expect([...b.game.stations].map((s) => s.spot)).toEqual(round.view.stations.map((s) => s.spot));
    // Nobody walks there in this test, so the stations' own clock stands still.
    round.stations.tick = () => {};
    round.view.stations[1]!.user = a.id;
    round.view.stations[1]!.device = 'flashlight';
    await waitFor(() => b.game.stations[1]?.user === a.id);
    expect(DEVICES[b.game.stations[1]!.device]).toBe('flashlight');
  });
});

describe('flashlights', () => {
  it('shows everyone who has one on, and counts the battery itself', async () => {
    const { room, bots } = await team(ctx, endpoint, 2);
    const [a, b] = bots as [Bot, Bot];
    const seen = () => playerOf(b.joined, a.joined)!;
    a.send(GAME_MESSAGES.flashlight, { on: true }); // not in the lobby
    await start(bots);
    expect(seen().flashlight).toBe(false);
    a.send(GAME_MESSAGES.flashlight, { on: true });
    await waitFor(() => seen().flashlight);
    await waitFor(() => seen().lightBattery < 100, 5000, 'battery drains');
    expect(playerOf(b.joined, b.joined)).toMatchObject({ flashlight: false, lightBattery: 100 });
    a.send(GAME_MESSAGES.flashlight, { on: false });
    await waitFor(() => !seen().flashlight);
    const left = seen().lightBattery;
    await sleep(2500);
    expect(seen().lightBattery).toBe(left);

    // Empty: the client may ask as often as it likes.
    a.send(GAME_MESSAGES.flashlight, { on: true });
    await waitFor(() => seen().flashlight);
    serverRoom(room.id).round.flashlights.batteries.drain(seen(), 1000);
    await waitFor(() => !seen().flashlight && seen().lightBattery === 0);
    await waitFor(() => a.notices.includes('flashlight.empty'));
    a.send(GAME_MESSAGES.flashlight, { on: true });
    await waitFor(() => a.notices.filter((n) => n === 'flashlight.empty').length === 2);
    expect(seen().flashlight).toBe(false);

    // No station here, so nothing to choose; and only the two devices exist.
    a.send(GAME_MESSAGES.charge, { device: 'flashlight' });
    a.send(GAME_MESSAGES.charge, { device: 'fuse' });
    await waitFor(() => a.joined.errors.includes('invalid'));
    expect([...b.game.stations].every((s) => s.user === '')).toBe(true);
    expect(seen().lightBattery).toBe(0);
  });
});

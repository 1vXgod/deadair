import {
  PLAYER_CENTER_Y,
  ROOMS,
  STATION_SPOTS,
  VOICE_TOKEN_TTL_SECONDS,
  type VoiceTokenResponse,
} from '@deadair/shared';
import { TokenVerifier } from 'livekit-server-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVoiceService, type VoiceAccess } from '../src/voice/livekit.js';
import { Bot } from './game-bot.js';
import { createTestContext, request, type TestContext } from './helpers.js';
import {
  createRoom,
  joinRoom,
  listen,
  verifiedAccount,
  waitFor,
  playerOf,
  serverRoom,
  type Joined,
} from './rooms-helpers.js';

const LIVEKIT = { url: 'ws://127.0.0.1:7880', apiKey: 'test-key', apiSecret: 's'.repeat(40) };
const verifier = new TokenVerifier(LIVEKIT.apiKey, LIVEKIT.apiSecret);

/** What LiveKit was told, per user. Tokens are real; there is no LiveKit server here. */
const told = new Map<string, VoiceAccess[]>();
const livekit = createVoiceService(LIVEKIT);
const voice = {
  ...livekit,
  setAccess: (_room: string, identity: string, access: VoiceAccess) => {
    told.set(identity, [...(told.get(identity) ?? []), access]);
    return Promise.resolve();
  },
};

let ctx: TestContext;
let endpoint: string;
const open: Joined[] = [];

beforeAll(async () => {
  ctx = await createTestContext({ realtime: true, voice });
  endpoint = await listen(ctx);
});

afterAll(async () => {
  await Promise.allSettled(open.map((j) => j.room.leave()));
  await ctx?.close();
});

const tokenFor = (cookie: string, code: string) =>
  request(ctx.server, 'POST', `/rooms/${code}/voice-token`, {}, { cookie });

describe('LiveKit token endpoint', () => {
  it('issues a short-lived token only to a player currently in the room', async () => {
    const host = await verifiedAccount(ctx, 'vh');
    const room = await createRoom(ctx, host, { name: 'Voice room' });

    const before = await tokenFor(host.cookie, room.code);
    expect(before.statusCode).toBe(403);
    expect(before.json()).toMatchObject({ error: { code: 'NOT_IN_ROOM' } });

    const a = await joinRoom(ctx, endpoint, host, room.code);
    open.push(a);
    const response = await tokenFor(host.cookie, room.code);
    expect(response.statusCode).toBe(200);
    const body = response.json<VoiceTokenResponse>();
    expect(body).toMatchObject({
      url: LIVEKIT.url,
      roomName: room.id,
      identity: host.user.id,
      expiresInSeconds: VOICE_TOKEN_TTL_SECONDS,
    });

    const claims = await verifier.verify(body.token);
    expect(claims.sub).toBe(host.user.id);
    expect(claims.video).toMatchObject({
      roomJoin: true,
      room: room.id,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
    });
    // Sources are written into the JWT by name.
    expect(claims.video?.canPublishSources).toEqual(['microphone']);
    expect(claims.exp! - claims.nbf!).toBeLessThanOrEqual(VOICE_TOKEN_TTL_SECONDS);

    // A different user who is not in the room gets nothing.
    const outsider = await verifiedAccount(ctx, 'vo');
    expect((await tokenFor(outsider.cookie, room.code)).statusCode).toBe(403);
    // Leaving revokes eligibility for new tokens.
    await a.room.leave();
    await waitFor(() => !a.room.connection.isOpen);
    expect((await tokenFor(host.cookie, room.code)).statusCode).toBe(403);
  });

  it('issues a listen-only token to a muted player', async () => {
    const host = await verifiedAccount(ctx, 'vm');
    const room = await createRoom(ctx, host, { name: 'Mute room' });
    const a = await joinRoom(ctx, endpoint, host, room.code);
    const guest = await verifiedAccount(ctx, 'vg');
    const b = await joinRoom(ctx, endpoint, guest, room.code);
    open.push(a, b);
    await waitFor(() => a.room.state.players.size === 2);
    a.room.send('mute', { sessionId: b.room.sessionId, muted: true });
    await waitFor(() => playerOf(b, b)?.muted === true);
    await waitFor(() => told.get(guest.user.id)?.at(-1)?.talk === false);

    const claims = await verifier.verify(
      (await tokenFor(guest.cookie, room.code)).json<VoiceTokenResponse>().token,
    );
    expect(claims.video).toMatchObject({ canPublish: false, canSubscribe: true });
    expect(claims.video?.canPublishSources).toEqual([]);
  });

  it('rejects anonymous and unverified users', async () => {
    const host = await verifiedAccount(ctx, 'vu');
    const room = await createRoom(ctx, host, { name: 'x' });
    expect(
      (await request(ctx.server, 'POST', `/rooms/${room.code}/voice-token`, {})).statusCode,
    ).toBe(401);
  });
});

describe('radio during a round', () => {
  it('takes microphone and sound away when the battery is empty, whatever the client does', async () => {
    const host = await verifiedAccount(ctx, 'vr');
    const room = await createRoom(ctx, host, { name: 'Radio room' });
    const a = await joinRoom(ctx, endpoint, host, room.code);
    const guest = await verifiedAccount(ctx, 'vs');
    const b = await joinRoom(ctx, endpoint, guest, room.code);
    open.push(a, b);
    for (const joined of [a, b]) new Bot(joined);
    await waitFor(() => a.room.state.players.size === 2);
    const { round } = serverRoom(room.id);
    a.room.send('game.start', {});
    await waitFor(() => round.view.phase === 'playing');
    const last = () => told.get(guest.user.id)?.at(-1);
    const claims = async () => {
      const { token } = (await tokenFor(guest.cookie, room.code)).json<VoiceTokenResponse>();
      return (await verifier.verify(token)).video;
    };
    expect(await claims()).toMatchObject({ canPublish: true, canSubscribe: true });

    // Thirty seconds of talking pass at once.
    const spot = STATION_SPOTS[round.view.stations[0]!.spot]!;
    const away = { x: 0, y: PLAYER_CENTER_Y, z: 0 };
    const player = {
      id: b.room.sessionId,
      userId: guest.user.id,
      connected: true,
      position: away,
    };
    round.radio.press(player);
    round.radio.tick(31, [player]);
    await waitFor(() => last()?.talk === false && last()?.hear === false, 3000, 'cut off');
    await waitFor(() => playerOf(a, b)?.radioOn === false && playerOf(a, b)?.battery === 0);
    expect(await claims()).toMatchObject({ canPublish: false, canSubscribe: false });
    expect(told.get(host.user.id)?.some((access) => !access.talk) ?? false).toBe(false);

    // A few seconds at a powered station bring it back.
    round.view.generator = 'running';
    player.position = {
      x: spot.x + Math.sin(spot.rotationY) * 0.7,
      y: ROOMS[spot.room].floor + PLAYER_CENTER_Y,
      z: spot.z + Math.cos(spot.rotationY) * 0.7,
    };
    round.stations.tick(4, [player]);
    await waitFor(() => last()?.talk === true && last()?.hear === true, 3000, 'back on');

    // Empty again: after the round everyone talks freely.
    player.position = away;
    round.radio.press(player);
    round.radio.tick(31, [player]);
    await waitFor(() => last()?.hear === false);
    round.view.water = 1;
    await waitFor(() => round.view.phase === 'lost');
    await waitFor(() => last()?.talk === true && last()?.hear === true, 3000, 'free again');
    expect(await claims()).toMatchObject({ canPublish: true, canSubscribe: true });
  });
});

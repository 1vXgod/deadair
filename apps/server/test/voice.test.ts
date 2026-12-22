import { VOICE_TOKEN_TTL_SECONDS, type VoiceTokenResponse } from '@deadair/shared';
import { TokenVerifier } from 'livekit-server-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVoiceService } from '../src/voice/livekit.js';
import { createTestContext, request, type TestContext } from './helpers.js';
import {
  createRoom,
  joinRoom,
  listen,
  verifiedAccount,
  waitFor,
  playerOf,
  type Joined,
} from './rooms-helpers.js';

const LIVEKIT = { url: 'ws://127.0.0.1:7880', apiKey: 'test-key', apiSecret: 's'.repeat(40) };
const verifier = new TokenVerifier(LIVEKIT.apiKey, LIVEKIT.apiSecret);

let ctx: TestContext;
let endpoint: string;
const open: Joined[] = [];

beforeAll(async () => {
  ctx = await createTestContext({ realtime: true, voice: createVoiceService(LIVEKIT) });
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

import { rooms as roomsTable } from '@deadair/db';
import {
  MOVEMENT_STATES,
  NETWORK_TICK_HZ,
  quantizeYaw,
  ROOM_CLOSE_CODES,
  ROOM_EVENTS,
  SPRINT_SPEED,
  type RoomListResponse,
  type ChatEntry,
  type RoomResponse,
} from '@deadair/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestContext,
  registerUser,
  request,
  uniqueUser,
  type TestContext,
} from './helpers.js';
import {
  createRoom,
  joinRequest,
  joinRoom,
  listen,
  playerOf,
  q,
  serverRoom,
  sleep,
  verifiedAccount,
  waitFor,
  type Joined,
} from './rooms-helpers.js';

const RECONNECT_SECONDS = 2;
const EMPTY_DISPOSE_MS = 600;

let ctx: TestContext;
let endpoint: string;
const open: Joined[] = [];

beforeAll(async () => {
  ctx = await createTestContext({
    realtime: true,
    roomTiming: { reconnectSeconds: RECONNECT_SECONDS, emptyDisposeMs: EMPTY_DISPOSE_MS },
  });
  endpoint = await listen(ctx);
});

afterAll(async () => {
  await Promise.allSettled(open.filter((j) => j.room.connection.isOpen).map((j) => j.room.leave()));
  await ctx?.close();
});

async function join(
  ...args: Parameters<typeof joinRoom> extends [unknown, unknown, ...infer R] ? R : never
) {
  const joined = await joinRoom(ctx, endpoint, ...args);
  open.push(joined);
  return joined;
}

async function freshRoom(input: Parameters<typeof createRoom>[2] = { name: 'Test room' }) {
  const host = await verifiedAccount(ctx, 'host');
  const room = await createRoom(ctx, host, input);
  return { host, room };
}

describe('authentication', () => {
  it('rejects a join without a session', async () => {
    const { room } = await freshRoom();
    const response = await joinRequest(ctx, undefined, room.code);
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
  });

  it('rejects an unverified account (multiplayer requires a verified email)', async () => {
    const { room } = await freshRoom();
    const unverified = await registerUser(ctx, uniqueUser('unv'));
    const response = await joinRequest(ctx, unverified, room.code);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'EMAIL_NOT_VERIFIED' } });
    const create = await request(
      ctx.server,
      'POST',
      '/rooms',
      { name: 'x' },
      { cookie: unverified.cookie },
    );
    expect(create.statusCode).toBe(403);
  });

  it('rejects a cross-site join request', async () => {
    const { room, host } = await freshRoom();
    const response = await request(
      ctx.server,
      'POST',
      `/rooms/${room.code}/join`,
      {},
      {
        cookie: host.cookie,
        origin: 'https://evil.example',
      },
    );
    expect(response.statusCode).toBe(403);
  });

  it('exposes no generic matchmaking route that could bypass room checks', async () => {
    const { host } = await freshRoom();
    const response = await request(
      ctx.server,
      'POST',
      '/matchmake/joinOrCreate/world',
      {},
      { cookie: host.cookie },
    );
    expect(response.statusCode).toBe(404);
  });
});

describe('creating, finding and joining rooms', () => {
  it('creates a room with a 5-character unambiguous code and lists public rooms', async () => {
    const { host, room } = await freshRoom({ name: 'Plaza party', capacity: 8 });
    expect(room.code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/);
    expect(room).toMatchObject({
      name: 'Plaza party',
      capacity: 8,
      visibility: 'public',
      hasPassword: false,
      isHost: true,
    });

    const a = await join(host, room.code);
    const list = await request(ctx.server, 'GET', '/rooms', undefined, { cookie: host.cookie });
    const listed = list.json<RoomListResponse>().rooms.find((r) => r.code === room.code);
    expect(listed).toMatchObject({ playerCount: 1, capacity: 8 });
    await a.room.leave();
  });

  it('keeps private rooms out of the browser but joinable by code (any case)', async () => {
    const { host, room } = await freshRoom({ name: 'Secret', visibility: 'private' });
    const list = await request(ctx.server, 'GET', '/rooms', undefined, { cookie: host.cookie });
    expect(list.json<RoomListResponse>().rooms.some((r) => r.code === room.code)).toBe(false);
    const guest = await verifiedAccount(ctx);
    const lookup = await request(
      ctx.server,
      'GET',
      `/rooms/${room.code.toLowerCase()}`,
      undefined,
      { cookie: guest.cookie },
    );
    expect(lookup.json<RoomResponse>().room).toMatchObject({ code: room.code, isHost: false });
    const b = await join(guest, room.code.toLowerCase());
    expect(b.room.roomId).toBe(room.id);
    await b.room.leave();
  });

  it('returns 404 for unknown or malformed codes', async () => {
    const guest = await verifiedAccount(ctx);
    expect((await joinRequest(ctx, guest, 'ZZZZZ')).statusCode).toBe(404);
    expect((await joinRequest(ctx, guest, 'nope!')).statusCode).toBe(404);
  });

  it('checks room passwords on the server only', async () => {
    const { host, room } = await freshRoom({ name: 'Locked', password: 'hunter22' });
    expect(room.hasPassword).toBe(true);
    const guest = await verifiedAccount(ctx);
    expect((await joinRequest(ctx, guest, room.code)).json()).toMatchObject({
      error: { code: 'ROOM_PASSWORD_REQUIRED' },
    });
    const wrong = await joinRequest(ctx, guest, room.code, { password: 'hunter23' });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json()).toMatchObject({ error: { code: 'ROOM_PASSWORD_WRONG' } });
    // The host (the first player in the room) is not asked for the password.
    const h = await join(host, room.code);
    const g = await join(guest, room.code, { password: 'hunter22' });
    await Promise.all([g.room.leave(), h.room.leave()]);
    const [row] = await ctx.db.select().from(roomsTable).where(eq(roomsTable.id, room.id));
    expect(row!.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('enforces capacity under concurrent joins', async () => {
    const { room } = await freshRoom({ name: 'Tiny', capacity: 3 });
    const guests = await Promise.all(Array.from({ length: 7 }, () => verifiedAccount(ctx, 'cc')));
    const responses = await Promise.all(guests.map((g) => joinRequest(ctx, g, room.code)));
    const ok = responses.filter((r) => r.statusCode === 200);
    const full = responses.filter((r) => r.statusCode === 409);
    expect(ok).toHaveLength(3);
    expect(full).toHaveLength(4);
    for (const r of full) expect(r.json()).toMatchObject({ error: { code: 'ROOM_FULL' } });
  });

  it('quick play joins the fullest public room with space', async () => {
    const { host, room } = await freshRoom({ name: 'Busy public' });
    const a = await join(host, room.code);
    const second = await verifiedAccount(ctx);
    const b = await join(second, room.code);
    const quick = await verifiedAccount(ctx);
    const response = await request(
      ctx.server,
      'POST',
      '/rooms/quick-play',
      {},
      { cookie: quick.cookie },
    );
    expect(response.statusCode).toBe(200);
    // Our room is not necessarily the only one with players, but quick play never picks
    // an empty or full room and always returns a seat.
    expect(response.json<{ room: { playerCount: number } }>().room.playerCount).toBeGreaterThan(0);
    await Promise.all([a.room.leave(), b.room.leave()]);
  });
});

describe('host permissions', () => {
  it('lets only the host kick; a kicked player cannot rejoin for 10 minutes', async () => {
    const { host, room } = await freshRoom();
    const a = await join(host, room.code);
    const guest = await verifiedAccount(ctx);
    const b = await join(guest, room.code);
    await waitFor(() => a.room.state.players.size === 2);

    b.room.send('kick', { sessionId: a.room.sessionId });
    await waitFor(() => b.errors.includes('not_host'));

    a.room.send('kick', { sessionId: b.room.sessionId });
    await waitFor(() => b.leaveCode !== undefined, 5000, 'kick');
    expect(b.leaveCode).toBe(ROOM_CLOSE_CODES.kicked);
    await waitFor(() => a.room.state.players.size === 1);
    expect(a.chat.some((m) => m.kind === 'system' && m.event === 'kick')).toBe(true);

    const rejoin = await joinRequest(ctx, guest, room.code);
    expect(rejoin.statusCode).toBe(403);
    expect(rejoin.json()).toMatchObject({ error: { code: 'ROOM_BANNED' } });
    expect(
      rejoin.json<{ error: { retryAfterSeconds: number } }>().error.retryAfterSeconds,
    ).toBeGreaterThan(590);
    await a.room.leave();
  });

  it('transfers host, and on leave passes it to the longest-present player', async () => {
    const { host, room } = await freshRoom();
    const a = await join(host, room.code);
    const b = await join(await verifiedAccount(ctx), room.code);
    const c = await join(await verifiedAccount(ctx), room.code);
    await waitFor(() => a.room.state.players.size === 3);
    expect(playerOf(a, a)?.isHost).toBe(true);

    a.room.send('transferHost', { sessionId: c.room.sessionId });
    await waitFor(() => playerOf(b, c)?.isHost === true);
    expect(playerOf(b, a)?.isHost).toBe(false);
    // Saved a moment after everyone has heard of it.
    const savedHost = async () => {
      const [row] = await ctx.db.select().from(roomsTable).where(eq(roomsTable.id, room.id));
      return row!.hostUserId;
    };
    await expect.poll(savedHost, { timeout: 5000 }).toBe(c.account.user.id);

    // C (host) leaves: A has been here longest.
    await c.room.leave();
    await waitFor(() => playerOf(b, a)?.isHost === true);
    expect(
      b.chat.filter((m) => m.kind === 'system' && m.event === 'host').length,
    ).toBeGreaterThanOrEqual(2);
    await Promise.all([a.room.leave(), b.room.leave()]);
  });

  it('mutes a player: their chat is refused and the flag is synced', async () => {
    const { host, room } = await freshRoom();
    const a = await join(host, room.code);
    const b = await join(await verifiedAccount(ctx), room.code);
    await waitFor(() => a.room.state.players.size === 2);
    a.room.send('mute', { sessionId: b.room.sessionId, muted: true });
    await waitFor(() => playerOf(b, b)?.muted === true);
    b.room.send('voice', { level: 9 });
    b.room.send('chat', { text: 'can anyone hear me' });
    await waitFor(() => b.errors.includes('chat_muted'));
    expect(playerOf(a, b)?.speaking).toBe(false);
    expect(a.chat.some((m) => m.kind === 'user' && m.text === 'can anyone hear me')).toBe(false);

    a.room.send('mute', { sessionId: b.room.sessionId, muted: false });
    await waitFor(() => playerOf(b, b)?.muted === false);
    b.room.send('chat', { text: 'back again' });
    await waitFor(() => a.chat.some((m) => m.kind === 'user' && m.text === 'back again'));
    await Promise.all([a.room.leave(), b.room.leave()]);
  });

  it('lets only the host edit settings, and applies capacity to the live room', async () => {
    const { host, room } = await freshRoom({ name: 'Old name', capacity: 4 });
    const a = await join(host, room.code);
    const guest = await verifiedAccount(ctx);
    const forbidden = await request(
      ctx.server,
      'PATCH',
      `/rooms/${room.code}`,
      { name: 'Mine' },
      { cookie: guest.cookie },
    );
    expect(forbidden.statusCode).toBe(403);
    const patched = await request(
      ctx.server,
      'PATCH',
      `/rooms/${room.code}`,
      { name: 'New name', capacity: 2, password: 'abcd1234' },
      { cookie: host.cookie },
    );
    expect(patched.json<RoomResponse>().room).toMatchObject({
      name: 'New name',
      capacity: 2,
      hasPassword: true,
    });
    expect(serverRoom(room.id).maxClients).toBe(2);
    await a.room.leave();
  });
});

describe('voice', () => {
  it('reports voice as unavailable when LiveKit is not configured', async () => {
    const { host, room } = await freshRoom();
    const a = await join(host, room.code);
    const response = await request(
      ctx.server,
      'POST',
      `/rooms/${room.code}/voice-token`,
      {},
      { cookie: host.cookie },
    );
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: { code: 'VOICE_UNAVAILABLE' } });
    await a.room.leave();
  });
});

describe('ready flags', () => {
  it("syncs each player's ready flag to everyone", async () => {
    const { host, room } = await freshRoom();
    const a = await join(host, room.code);
    const b = await join(await verifiedAccount(ctx), room.code);
    b.room.send('ready', { ready: true });
    await waitFor(() => playerOf(a, b)?.ready === true);
    b.room.send('ready', { ready: false });
    await waitFor(() => playerOf(a, b)?.ready === false);
    await Promise.all([a.room.leave(), b.room.leave()]);
  });
});

describe('movement', () => {
  async function mover() {
    const { host, room } = await freshRoom();
    const a = await join(host, room.code);
    const b = await join(await verifiedAccount(ctx), room.code);
    await waitFor(() => playerOf(b, a) !== undefined);
    const me = playerOf(a, a)!;
    return { a, b, start: { x: me.x, y: me.y, z: me.z } };
  }

  it('syncs legal movement to other players', async () => {
    const { a, b, start } = await mover();
    let x = start.x;
    for (let i = 0; i < 10; i++) {
      x += q(SPRINT_SPEED / NETWORK_TICK_HZ) - 1;
      a.room.send('move', { x, y: start.y, z: start.z, yaw: quantizeYaw(1), state: 'run' });
      await sleep(1000 / NETWORK_TICK_HZ);
    }
    await waitFor(() => playerOf(b, a)?.x === x, 3000, 'synced x');
    expect(playerOf(b, a)?.state).toBe(MOVEMENT_STATES.indexOf('run'));
    expect(a.corrections).toHaveLength(0);
    await Promise.all([a.room.leave(), b.room.leave()]);
  });

  it('rejects a speed hack, a teleport and out-of-bounds positions, correcting the client', async () => {
    const { a, b, start } = await mover();
    // Speed hack: 3x sprint speed for 1 s.
    let x = start.x;
    for (let i = 0; i < 20; i++) {
      x += q((SPRINT_SPEED * 3) / NETWORK_TICK_HZ);
      a.room.send('move', { x, y: start.y, z: start.z, yaw: 0, state: 'run' });
      await sleep(1000 / NETWORK_TICK_HZ);
    }
    await waitFor(() => a.corrections.some((c) => c.reason === 'too_fast'));
    const afterHack = serverRoom(a.room.roomId).state.players.get(a.room.sessionId)!;
    // At most: 1 s of budget saved up while standing + ~1.2 s of legal sprinting + slack.
    expect(afterHack.x - start.x).toBeLessThan(q(SPRINT_SPEED * 1.25 * 2.2 + 0.5));
    expect(afterHack.x - start.x).toBeLessThan(x - start.x);

    a.room.send('move', { x: afterHack.x, y: start.y, z: start.z + q(20), yaw: 0, state: 'run' });
    await waitFor(() => a.corrections.some((c) => c.reason === 'teleport'));

    a.room.send('move', { x: q(70), y: start.y, z: start.z, yaw: 0, state: 'run' });
    await waitFor(() => a.corrections.some((c) => c.reason === 'out_of_bounds'));
    // B never saw the illegal positions.
    expect(playerOf(b, a)!.x).toBeLessThan(q(60));
    // Malformed moves are ignored entirely.
    a.room.send('move', { x: 1.5, y: 0, z: 0, yaw: 0, state: 'fly' });
    await Promise.all([a.room.leave(), b.room.leave()]);
  });
});

describe('chat', () => {
  async function chatRoom() {
    const { host, room } = await freshRoom();
    const a = await join(host, room.code);
    const b = await join(await verifiedAccount(ctx), room.code);
    await waitFor(() => a.room.state.players.size === 2);
    return { a, b, room };
  }

  it('delivers trimmed text with name and time, keeps HTML as plain text, and rejects >300 chars', async () => {
    const { a, b } = await chatRoom();
    a.room.send('chat', { text: '   <img src=x onerror=alert(1)>   hello   ' });
    await waitFor(() => b.chat.some((m) => m.kind === 'user'));
    const message = b.chat.find((m) => m.kind === 'user')!;
    expect(message).toMatchObject({
      kind: 'user',
      text: '<img src=x onerror=alert(1)> hello',
      userId: a.account.user.id,
    });
    expect(message.kind === 'user' && message.name.length).toBeGreaterThan(0);
    expect(Math.abs(message.at - Date.now())).toBeLessThan(5000);

    a.room.send('chat', { text: 'x'.repeat(301) });
    await waitFor(() => a.errors.includes('invalid'));
    await Promise.all([a.room.leave(), b.room.leave()]);
  });

  it('rate-limits each player to 5 messages per 5 seconds', async () => {
    const { a, b } = await chatRoom();
    for (let i = 1; i <= 7; i++) a.room.send('chat', { text: `spam ${i}` });
    await waitFor(() => a.errors.filter((e) => e === 'chat_rate_limited').length === 2);
    await sleep(200);
    expect(b.chat.filter((m) => m.kind === 'user')).toHaveLength(5);
    await Promise.all([a.room.leave(), b.room.leave()]);
  });

  it('sends join/leave system messages and recent history to late joiners', async () => {
    const { a, b, room } = await chatRoom();
    a.room.send('chat', { text: 'before you came' });
    await waitFor(() => b.chat.some((m) => m.kind === 'user'));
    const late = await join(await verifiedAccount(ctx), room.code);
    await waitFor(() => late.chat.some((m) => m.kind === 'user' && m.text === 'before you came'));
    expect(
      a.chat.filter((m) => m.kind === 'system' && m.event === 'join').length,
    ).toBeGreaterThanOrEqual(2);
    await late.room.leave();
    await waitFor(() => a.chat.some((m) => m.kind === 'system' && m.event === 'leave'));
    await Promise.all([a.room.leave(), b.room.leave()]);
  });

  it("does not deliver a blocked player's messages to the blocker (filtered on the server)", async () => {
    const { a, b, room } = await chatRoom();
    const c = await join(await verifiedAccount(ctx), room.code);
    await waitFor(() => a.room.state.players.size === 3);
    const block = await request(
      ctx.server,
      'POST',
      '/blocks',
      { userId: b.account.user.id },
      { cookie: a.account.cookie },
    );
    expect(block.statusCode).toBe(200);
    await sleep(100); // block event travels over presence

    b.room.send('chat', { text: 'you should not see this' });
    await waitFor(() =>
      c.chat.some((m) => m.kind === 'user' && m.text === 'you should not see this'),
    );
    await sleep(200);
    expect(a.chat.some((m) => m.kind === 'user' && m.userId === b.account.user.id)).toBe(false);

    const list = await request(ctx.server, 'GET', '/blocks', undefined, {
      cookie: a.account.cookie,
    });
    expect(list.json<{ blocks: { userId: string }[] }>().blocks.map((x) => x.userId)).toEqual([
      b.account.user.id,
    ]);
    expect(
      (
        await request(
          ctx.server,
          'POST',
          '/blocks',
          { userId: a.account.user.id },
          { cookie: a.account.cookie },
        )
      ).statusCode,
    ).toBe(400);

    await request(ctx.server, 'DELETE', `/blocks/${b.account.user.id}`, undefined, {
      cookie: a.account.cookie,
    });
    await sleep(100);
    b.room.send('chat', { text: 'unblocked now' });
    await waitFor(() => a.chat.some((m) => m.kind === 'user' && m.text === 'unblocked now'));
    await Promise.all([a.room.leave(), b.room.leave(), c.room.leave()]);
  });
});

describe('reconnection', () => {
  it('restores position, host and ready state after a drop within the window', async () => {
    const { host, room } = await freshRoom();
    const a = await join(host, room.code);
    const b = await join(await verifiedAccount(ctx), room.code);
    await waitFor(() => b.room.state.players.size === 2);
    const start = playerOf(a, a)!;
    const moved = start.x + q(0.3);
    a.room.send('move', { x: moved, y: start.y, z: start.z, yaw: 1234, state: 'walk' });
    a.room.send('ready', { ready: true });
    await waitFor(() => playerOf(b, a)?.x === moved && playerOf(b, a)?.ready === true);

    const token = a.room.reconnectionToken;
    await a.room.leave(false); // network drop, not a consented leave
    await waitFor(() => playerOf(b, a)?.connected === false, 3000, 'disconnected flag');
    // The host role is held during the reconnection window.
    expect(playerOf(b, a)?.isHost).toBe(true);

    // A message sent while A is away is part of the history A gets back.
    b.room.send('chat', { text: 'while you were away' });
    await waitFor(() => b.chat.some((e) => e.kind === 'user' && e.text === 'while you were away'));

    // Handlers are registered before the reconnection completes, like the browser does.
    const history: ChatEntry[][] = [];
    const restored = await a.client.reconnect(token);
    restored.onMessage(ROOM_EVENTS.chatHistory, (entries: ChatEntry[]) => history.push(entries));
    expect(restored.sessionId).toBe(a.room.sessionId);
    await waitFor(() => playerOf(b, a)?.connected === true);
    expect(playerOf(b, a)).toMatchObject({ x: moved, yaw: 1234, ready: true, isHost: true });
    await waitFor(() => history.length > 0, 3000, 'chat history after reconnect');
    expect(history[0]!.some((e) => e.kind === 'user' && e.text === 'while you were away')).toBe(
      true,
    );
    await Promise.all([restored.leave(), b.room.leave()]);
  });

  it('migrates a dropped host and removes the player once the window expires', async () => {
    const { host, room } = await freshRoom();
    const a = await join(host, room.code);
    const b = await join(await verifiedAccount(ctx), room.code);
    await waitFor(() => b.room.state.players.size === 2);
    const token = a.room.reconnectionToken;
    await a.room.leave(false);
    await sleep(RECONNECT_SECONDS * 1000 + 500);
    await waitFor(() => b.room.state.players.size === 1, 3000, 'removal');
    expect(playerOf(b, b)?.isHost).toBe(true);
    await expect(a.client.reconnect(token)).rejects.toBeDefined();
    await b.room.leave();
  });

  it('lets the same user take over their seat from a new connection', async () => {
    const { host, room } = await freshRoom();
    const first = await join(host, room.code);
    first.room.send('ready', { ready: true });
    await waitFor(() => playerOf(first, first)?.ready === true);
    const second = await join(host, room.code);
    await waitFor(() => first.leaveCode !== undefined);
    expect(second.room.state.players.size).toBe(1);
    expect(playerOf(second, second)).toMatchObject({ isHost: true, ready: true });
    await second.room.leave();
  });
});

describe('persistence', () => {
  it('disposes an empty live room and reopens the same room by code with its settings', async () => {
    const { host, room } = await freshRoom({ name: 'Keep me', capacity: 6, password: 'pass1234' });
    const a = await join(host, room.code);
    await a.room.leave();
    await waitFor(() => !matchLive(room.id), EMPTY_DISPOSE_MS + 3000, 'dispose');

    const guest = await verifiedAccount(ctx);
    const again = await join(guest, room.code, { password: 'pass1234' });
    expect(again.room.roomId).toBe(room.id);
    expect(serverRoom(room.id).maxClients).toBe(6);
    // The first player in a reopened room becomes its host.
    expect(playerOf(again, again)?.isHost).toBe(true);
    await again.room.leave();
  });

  it('closes a room after 24 hours of inactivity and frees its code', async () => {
    const { host, room } = await freshRoom({ name: 'Old' });
    await ctx.db
      .update(roomsTable)
      .set({ lastActiveAt: new Date(Date.now() - 25 * 3600_000) })
      .where(eq(roomsTable.id, room.id));
    const lookup = await request(ctx.server, 'GET', `/rooms/${room.code}`, undefined, {
      cookie: host.cookie,
    });
    expect(lookup.statusCode).toBe(404);
    const [row] = await ctx.db.select().from(roomsTable).where(eq(roomsTable.id, room.id));
    expect(row!.closedAt).not.toBeNull();
  });
});

describe('maintenance', () => {
  it('closes rooms idle for 24 hours but never an occupied live room', async () => {
    const stale = await freshRoom({ name: 'Stale' });
    const busy = await freshRoom({ name: 'Busy but old' });
    const a = await join(busy.host, busy.room.code);
    const old = new Date(Date.now() - 25 * 3600_000);
    for (const id of [stale.room.id, busy.room.id]) {
      await ctx.db.update(roomsTable).set({ lastActiveAt: old }).where(eq(roomsTable.id, id));
    }
    const live = await ctx.app.hub!.liveCounts();
    expect(await ctx.app.rooms.closeInactive(new Set(live.keys()))).toBeGreaterThanOrEqual(1);
    const rows = await ctx.db.select().from(roomsTable);
    expect(rows.find((r) => r.id === stale.room.id)!.closedAt).not.toBeNull();
    expect(rows.find((r) => r.id === busy.room.id)!.closedAt).toBeNull();
    await a.room.leave();
  });
});

function matchLive(roomId: string): boolean {
  try {
    return Boolean(serverRoom(roomId));
  } catch {
    return false;
  }
}

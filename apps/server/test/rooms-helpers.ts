// Server-side room helpers from @colyseus/testing (waitForNextPatch, waitForMessage, ...).
import '@colyseus/testing/Room.ext';
import { matchMaker } from '@colyseus/core';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { users } from '@deadair/db';
import {
  quantizePosition,
  ROOM_EVENTS,
  type ChatEntry,
  type CreateRoomInput,
  type JoinRoomResponse,
  type RoomResponse,
} from '@deadair/shared';
import { eq } from 'drizzle-orm';
import type { WorldRoomInstance } from '../src/realtime/world-room.js';
import { ORIGIN, registerUser, request, uniqueUser, type TestContext } from './helpers.js';

export interface PlayerState {
  userId: string;
  displayName: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: number;
  ready: boolean;
  isHost: boolean;
  muted: boolean;
  speaking: boolean;
  loudness: number;
  battery: number;
  radioOn: boolean;
  flashlight: boolean;
  lightBattery: number;
  connected: boolean;
}
export interface WorldStateView {
  players: Map<string, PlayerState>;
}

export type Account = Awaited<ReturnType<typeof registerUser>>;

/** A live test server: HTTP via inject, WebSocket via a real listening port. */
export async function listen(ctx: TestContext): Promise<string> {
  await ctx.server.listen({ host: '127.0.0.1', port: 0 });
  const address = ctx.server.server.address();
  if (!address || typeof address === 'string') throw new Error('no address');
  return `http://127.0.0.1:${address.port}`;
}

export async function verifiedAccount(ctx: TestContext, prefix = 'rm'): Promise<Account> {
  const account = await registerUser(ctx, uniqueUser(prefix));
  await ctx.db
    .update(users)
    .set({ emailVerifiedAt: new Date() })
    .where(eq(users.id, account.user.id));
  return account;
}

export async function createRoom(ctx: TestContext, host: Account, input: CreateRoomInput) {
  const response = await request(ctx.server, 'POST', '/rooms', input, { cookie: host.cookie });
  if (response.statusCode !== 201) throw new Error(`create failed: ${response.body}`);
  return response.json<RoomResponse>().room;
}

export function joinRequest(
  ctx: TestContext,
  account: Account | undefined,
  code: string,
  body = {},
) {
  return request(ctx.server, 'POST', `/rooms/${code}/join`, body, { cookie: account?.cookie });
}

export interface Joined {
  room: ClientRoom<WorldRoomInstance, WorldStateView>;
  client: Client;
  account: Account;
  chat: ChatEntry[];
  errors: string[];
  corrections: { x: number; y: number; z: number; reason: string }[];
  leaveCode: number | undefined;
}

/** Joins over HTTP (all server-side checks) and connects the WebSocket with the seat. */
export async function joinRoom(
  ctx: TestContext,
  endpoint: string,
  account: Account,
  code: string,
  body: Record<string, unknown> = {},
): Promise<Joined> {
  const response = await joinRequest(ctx, account, code, body);
  if (response.statusCode !== 200)
    throw new Error(`join failed: ${response.statusCode} ${response.body}`);
  const { reservation } = response.json<JoinRoomResponse>();
  const client = new Client(endpoint, { headers: { Cookie: account.cookie, Origin: ORIGIN } });
  const room = (await client.consumeSeatReservation(
    reservation as never,
  )) as unknown as Joined['room'];
  const joined = attach({ room, client, account });
  // Otherwise room.state stays empty until the first patch arrives.
  await room.waitForInitialState();
  return joined;
}

export function attach(base: Pick<Joined, 'room' | 'client' | 'account'>): Joined {
  const joined: Joined = { ...base, chat: [], errors: [], corrections: [], leaveCode: undefined };
  joined.room.onMessage(ROOM_EVENTS.chat, (entry: ChatEntry) => joined.chat.push(entry));
  joined.room.onMessage(ROOM_EVENTS.chatHistory, (entries: ChatEntry[]) =>
    joined.chat.push(...entries),
  );
  joined.room.onMessage(ROOM_EVENTS.error, ({ code }: { code: string }) =>
    joined.errors.push(code),
  );
  joined.room.onMessage(ROOM_EVENTS.correction, (c: Joined['corrections'][number]) =>
    joined.corrections.push(c),
  );
  joined.room.onMessage(ROOM_EVENTS.settings, () => {});
  joined.room.onLeave((code: number) => {
    joined.leaveCode = code;
  });
  return joined;
}

export function serverRoom(roomId: string): WorldRoomInstance {
  return matchMaker.getLocalRoomById(roomId) as unknown as WorldRoomInstance;
}

export async function waitFor(condition: () => boolean, timeoutMs = 5000, what = 'condition') {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export function playerOf(view: Joined, who: Joined): PlayerState | undefined {
  return view.room.state.players.get(who.room.sessionId);
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const q = quantizePosition;

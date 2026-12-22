import {
  LocalDriver,
  LocalPresence,
  ServerError,
  Server as ColyseusServer,
  createAuthContext,
  matchMaker,
  type AuthContext,
  type Presence,
} from '@colyseus/core';
// Not re-exported from the package root; same module instance as the core uses.
import { setTransport } from '@colyseus/core/Transport';
import { RedisDriver } from '@colyseus/redis-driver';
import { RedisPresence } from '@colyseus/redis-presence';
import { Redis } from 'ioredis';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { RECONNECT_WINDOW_SECONDS, ROOM_EMPTY_DISPOSE_MS } from '@deadair/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { SessionService } from '../auth/sessions.js';
import type { AppConfig } from '../config.js';
import { AppError } from '../errors.js';
import { isOriginAllowed, requestOrigin } from '../http/csrf.js';
import type { RoomService } from '../rooms/service.js';
import type { VoiceService } from '../voice/livekit.js';
import {
  createWorldRoom,
  WORLD_ROOM_NAME,
  type BlockEvent,
  type RoomMemberInfo,
  type WorldPlayerAuth,
  type WorldRoomInstance,
  type WorldRoomTiming,
} from './world-room.js';

export { WORLD_ROOM_NAME } from './world-room.js';

export type SeatReservation = Awaited<ReturnType<typeof matchMaker.joinById>>;

export const DEFAULT_ROOM_TIMING: WorldRoomTiming = {
  reconnectSeconds: RECONNECT_WINDOW_SECONDS,
  emptyDisposeMs: ROOM_EMPTY_DISPOSE_MS,
  touchIntervalMs: 5 * 60_000,
};

function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/**
 * What the HTTP layer needs from the realtime layer. Every method works across
 * processes when Redis is configured (room listings live in the Redis driver and room
 * calls travel over Redis presence).
 */
export interface RealtimeHub {
  /** Live player counts (connected + reconnecting) by room id. */
  liveCounts(): Promise<Map<string, number>>;
  isLive(roomId: string): Promise<boolean>;
  /**
   * Starts the live room if needed and reserves a seat for the requesting browser.
   * Throws ROOM_FULL when there is no space (checked atomically by the room).
   */
  reserveSeat(roomId: string, capacity: number, request: FastifyRequest): Promise<SeatReservation>;
  applySettings(roomId: string, settings: { name: string; capacity: number }): Promise<void>;
  /** The user's connected session in the room, or null if they are not in it. */
  member(roomId: string, userId: string): Promise<RoomMemberInfo | null>;
  publishBlock(event: BlockEvent): Promise<void>;
}

export interface RealtimeDeps {
  config: AppConfig;
  sessions: SessionService;
  rooms: RoomService;
  voice: VoiceService | undefined;
  timing?: Partial<WorldRoomTiming>;
}

/**
 * Attaches Colyseus to the Fastify HTTP server:
 * - WebSocket upgrades are handled by the Colyseus transport (cross-site upgrades are
 *   refused by an Origin check, which prevents cross-site WebSocket hijacking);
 * - there is no generic matchmaking route: seats are only handed out by the room
 *   endpoints (/rooms/...), after the session, password, ban and capacity checks. The
 *   one matchmaking method exposed is `reconnect`, which only restores a seat the
 *   holder of a valid reconnection token already had;
 * - the room's onAuth still validates the session cookie on every seat reservation.
 * Must be called before the Fastify instance is ready.
 */
export async function attachRealtime(
  app: FastifyInstance,
  deps: RealtimeDeps,
): Promise<RealtimeHub> {
  const { config, sessions } = deps;
  const timing = { ...DEFAULT_ROOM_TIMING, ...deps.timing };
  const blocksChannel = `${config.redis.keyPrefix}blocks`;

  const authenticate = async (context: AuthContext): Promise<WorldPlayerAuth> => {
    const token = readCookie(context.headers.get('cookie'), config.cookie.name);
    const auth = token ? await sessions.validate(token, { touch: false }) : null;
    if (!auth) throw new ServerError(401, 'UNAUTHENTICATED');
    if (!auth.user.emailVerifiedAt) throw new ServerError(403, 'EMAIL_NOT_VERIFIED');
    return { userId: auth.user.id, username: auth.user.username };
  };

  const transport = new WebSocketTransport({
    beforeUpgrade: (_request, context) => {
      const origin = requestOrigin({
        origin: context.headers.get('origin'),
        referer: context.headers.get('referer'),
      });
      if (!isOriginAllowed(origin, config.allowedOrigins)) {
        return new Response('Forbidden origin', { status: 403 });
      }
      return undefined;
    },
  });

  let presence: Presence;
  let driver: matchMaker.MatchMakerDriver;
  if (config.redis.url) {
    // Colyseus uses fixed key names (e.g. "roomcaches"); the ioredis keyPrefix puts
    // them under our namespace, so dev, tests and load tests can share one database.
    // (Colyseus issues no KEYS/SCAN/Lua, so the prefix applies to every key it uses.)
    const keyPrefix = `${config.redis.keyPrefix}cy:`;
    presence = new RedisPresence(new Redis(config.redis.url, { keyPrefix }));
    driver = new RedisDriver(new Redis(config.redis.url, { keyPrefix }));
  } else {
    if (config.env !== 'test') {
      app.log.warn('REDIS_URL is not set: rooms use in-memory presence (single process only)');
    }
    presence = new LocalPresence();
    driver = new LocalDriver();
  }

  const gameServer = new ColyseusServer({
    transport,
    presence,
    driver,
    greet: false,
    gracefullyShutdown: false,
  });
  gameServer.define(
    WORLD_ROOM_NAME,
    createWorldRoom({
      authenticate,
      rooms: deps.rooms,
      voice: deps.voice,
      log: app.log,
      timing,
      blocksChannel,
      minPlayers: config.minPlayers,
      roundSeed: config.roundSeed,
      bots: config.env !== 'production',
    }),
  );

  transport.attachToServer(app.server);
  setTransport(transport);
  await matchMaker.accept();

  const findLive = async (roomId: string) => {
    const [room] = await matchMaker.query({ name: WORLD_ROOM_NAME, roomId });
    return room;
  };

  /** Creates the live room once, even when several requests race (lock in presence). */
  const ensureLive = async (roomId: string, capacity: number) => {
    if (await findLive(roomId)) return;
    const lockKey = `${config.redis.keyPrefix}room-create:${roomId}`;
    const ticket = await presence.incr(lockKey);
    if (ticket === 1) {
      await presence.expire(lockKey, 10);
      try {
        if (!(await findLive(roomId))) {
          await matchMaker.createRoom(WORLD_ROOM_NAME, { roomId, capacity });
        }
      } finally {
        presence.del(lockKey);
      }
      return;
    }
    for (let i = 0; i < 100; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (await findLive(roomId)) return;
    }
    throw new AppError(503, 'INTERNAL_ERROR', 'The room did not start in time. Try again.');
  };

  const authContextFor = (request: FastifyRequest) => {
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
      if (typeof value === 'string') headers.set(key, value);
      else if (Array.isArray(value)) headers.set(key, value.join(', '));
    }
    return createAuthContext({ headers, remoteAddress: request.ip });
  };

  app.post<{ Params: { roomId: string } }>(
    '/matchmake/reconnect/:roomId',
    async (request, reply) => {
      try {
        const reservation: unknown = await matchMaker.controller.invokeMethod(
          'reconnect',
          request.params.roomId,
          request.body ?? {},
          authContextFor(request),
        );
        return reservation;
      } catch (error) {
        const code = error instanceof ServerError ? error.code : 500;
        return reply.status(matchMaker.controller.getHttpStatus(code)).send({
          error: { code: 'NOT_FOUND', message: 'This seat can no longer be restored.' },
        });
      }
    },
  );

  const hub: RealtimeHub = {
    async liveCounts() {
      const live = await matchMaker.query({ name: WORLD_ROOM_NAME });
      return new Map(live.map((room) => [room.roomId, room.clients]));
    },

    async isLive(roomId) {
      return Boolean(await findLive(roomId));
    },

    async reserveSeat(roomId, capacity, request) {
      await ensureLive(roomId, capacity);
      try {
        return await matchMaker.joinById(roomId, {}, authContextFor(request));
      } catch (error) {
        if (error instanceof ServerError && error.code === 401) {
          throw new AppError(401, 'UNAUTHENTICATED', 'You need to be logged in to do that.');
        }
        if (error instanceof ServerError && error.code === 403) {
          throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email to play online.');
        }
        // Every seat is taken or reserved by a concurrent join: the room refused the
        // seat (SeatReservationError) or is locked (ServerError "... is locked").
        const name = error instanceof Error ? error.name : '';
        const message = error instanceof Error ? error.message : '';
        if (name === 'SeatReservationError' || /is locked|already full/.test(message)) {
          throw new AppError(409, 'ROOM_FULL', 'This room is full.');
        }
        throw error;
      }
    },

    async applySettings(roomId, settings) {
      if (!(await findLive(roomId))) return;
      await matchMaker.remoteRoomCall<WorldRoomInstance>(roomId, 'applySettings', [settings]);
    },

    async member(roomId, userId) {
      if (!(await findLive(roomId))) return null;
      return (await matchMaker.remoteRoomCall<WorldRoomInstance>(roomId, 'hasUser', [
        userId,
      ])) as RoomMemberInfo | null;
    },

    async publishBlock(event) {
      await presence.publish(blocksChannel, event);
    },
  };

  app.addHook('onClose', async () => {
    await matchMaker.gracefullyShutdown();
    transport.shutdown();
  });

  return hub;
}

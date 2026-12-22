import {
  blockUserSchema,
  createRoomSchema,
  joinRoomSchema,
  roomCodeSchema,
  updateRoomSchema,
  type BlockListResponse,
  type JoinRoomResponse,
  type OkResponse,
  type RoomListResponse,
  type RoomResponse,
  type VoiceTokenResponse,
  ROOM_CAPACITY_DEFAULT,
} from '@deadair/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config.js';
import { AppError } from '../errors.js';
import { requireAuth } from '../http/session.js';
import { parseBody } from '../http/validation.js';
import type { RealtimeHub } from '../realtime/index.js';
import type { VoiceService } from '../voice/livekit.js';
import { roomNotFound, toRoomSummary, type RoomService, type RoomWithHost } from './service.js';

function requireVerified(request: FastifyRequest) {
  const auth = requireAuth(request);
  if (!auth.user.emailVerifiedAt) {
    throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email to play online.');
  }
  return auth;
}

function parseCode(raw: string): string {
  const result = roomCodeSchema.safeParse(raw);
  if (!result.success) throw roomNotFound();
  return result.data;
}

/**
 * Room endpoints. These are the only way to obtain a seat in a live room: every join
 * passes the session, verified-email, ban and password checks here, and capacity is
 * enforced atomically by the room's seat reservation.
 */
export function registerRoomRoutes(
  app: FastifyInstance,
  deps: {
    config: AppConfig;
    rooms: RoomService;
    hub: RealtimeHub;
    voice: VoiceService | undefined;
  },
): void {
  const { config, rooms, hub, voice } = deps;
  const joinLimit = { config: { rateLimit: config.rateLimits.roomJoin } };

  const findByCode = async (raw: string) => {
    const room = await rooms.findOpenByCode(parseCode(raw), (id) => hub.isLive(id));
    if (!room) throw roomNotFound();
    return room;
  };

  const summary = async (room: RoomWithHost, viewerId: string) => {
    const counts = await hub.liveCounts();
    return toRoomSummary(room, counts.get(room.id) ?? 0, viewerId);
  };

  const join = async (
    room: RoomWithHost,
    request: FastifyRequest,
    password: string | undefined,
  ) => {
    const { user } = requireVerified(request);
    await rooms.assertNotBanned(room.id, user.id);
    // The room's host (its creator, or whoever holds the role) is never asked for it.
    if (room.hostUserId !== user.id) await rooms.verifyPassword(room, password);
    const reservation = await hub.reserveSeat(room.id, room.capacity, request);
    return {
      room: await summary(room, user.id),
      reservation: reservation as unknown as Record<string, unknown>,
    } satisfies JoinRoomResponse;
  };

  app.get('/rooms', async (request) => {
    const { user } = requireAuth(request);
    const [list, counts] = await Promise.all([rooms.listPublic(), hub.liveCounts()]);
    const result = list
      .map((room) => toRoomSummary(room, counts.get(room.id) ?? 0, user.id))
      .sort((a, b) => b.playerCount - a.playerCount);
    return { rooms: result } satisfies RoomListResponse;
  });

  app.post('/rooms', async (request, reply) => {
    const { user } = requireVerified(request);
    const input = parseBody(createRoomSchema, request.body);
    const created = await rooms.create(user.id, input);
    const room = await rooms.findOpenById(created.id);
    if (!room) throw roomNotFound();
    return reply.status(201).send({ room: await summary(room, user.id) } satisfies RoomResponse);
  });

  app.get<{ Params: { code: string } }>('/rooms/:code', async (request) => {
    const { user } = requireAuth(request);
    const room = await findByCode(request.params.code);
    return { room: await summary(room, user.id) } satisfies RoomResponse;
  });

  app.post<{ Params: { code: string } }>('/rooms/:code/join', joinLimit, async (request) => {
    requireVerified(request);
    const { password } = parseBody(joinRoomSchema, request.body);
    return join(await findByCode(request.params.code), request, password);
  });

  /** Joins the fullest public room without a password that has space, or creates one. */
  app.post('/rooms/quick-play', joinLimit, async (request) => {
    const { user } = requireVerified(request);
    const [list, counts] = await Promise.all([rooms.listPublic(), hub.liveCounts()]);
    const candidates = list
      .filter((room) => !room.passwordHash)
      .map((room) => ({ room, players: counts.get(room.id) ?? 0 }))
      .filter(({ room, players }) => players > 0 && players < room.capacity)
      .sort((a, b) => b.players - a.players);
    for (const { room } of candidates) {
      try {
        return await join(room, request, undefined);
      } catch (error) {
        // Filled up meanwhile, or this player was kicked from it: try the next one.
        if (
          error instanceof AppError &&
          (error.code === 'ROOM_FULL' || error.code === 'ROOM_BANNED')
        )
          continue;
        throw error;
      }
    }
    const name = `${await rooms.displayName(user.id)}'s room`.slice(0, 40);
    const created = await rooms.create(user.id, {
      name,
      visibility: 'public',
      capacity: ROOM_CAPACITY_DEFAULT,
    });
    const room = await rooms.findOpenById(created.id);
    if (!room) throw roomNotFound();
    return join(room, request, undefined);
  });

  app.patch<{ Params: { code: string } }>('/rooms/:code', async (request) => {
    const { user } = requireVerified(request);
    const room = await findByCode(request.params.code);
    if (room.hostUserId !== user.id)
      throw new AppError(403, 'FORBIDDEN', 'Only the host can change the room.');
    const changes = parseBody(updateRoomSchema, request.body);
    const updated = await rooms.update(room, changes);
    await hub.applySettings(room.id, { name: updated.name, capacity: updated.capacity });
    return {
      room: await summary({ ...updated, hostUsername: room.hostUsername }, user.id),
    } satisfies RoomResponse;
  });

  app.post<{ Params: { code: string } }>('/rooms/:code/voice-token', async (request) => {
    const { user } = requireVerified(request);
    if (!voice)
      throw new AppError(503, 'VOICE_UNAVAILABLE', 'Voice chat is not available right now.');
    const room = await findByCode(request.params.code);
    const member = await hub.member(room.id, user.id);
    if (!member) throw new AppError(403, 'NOT_IN_ROOM', 'Join the room before joining voice.');
    const { token, expiresInSeconds } = await voice.createToken({
      roomName: room.id,
      identity: user.id,
      name: member.displayName,
      canPublish: !member.muted,
    });
    return {
      url: voice.url,
      token,
      roomName: room.id,
      identity: user.id,
      expiresInSeconds,
    } satisfies VoiceTokenResponse;
  });

  // -------------------------------------------------------------------------
  // Blocks
  // -------------------------------------------------------------------------

  app.get('/blocks', async (request) => {
    const { user } = requireAuth(request);
    return { blocks: await rooms.listBlocks(user.id) } satisfies BlockListResponse;
  });

  app.post('/blocks', async (request) => {
    const { user } = requireAuth(request);
    const { userId } = parseBody(blockUserSchema, request.body);
    await rooms.block(user.id, userId);
    await hub.publishBlock({ blockerId: user.id, blockedId: userId, blocked: true });
    return { ok: true } satisfies OkResponse;
  });

  app.delete<{ Params: { userId: string } }>('/blocks/:userId', async (request) => {
    const { user } = requireAuth(request);
    const { userId } = parseBody(blockUserSchema, { userId: request.params.userId });
    await rooms.unblock(user.id, userId);
    await hub.publishBlock({ blockerId: user.id, blockedId: userId, blocked: false });
    return { ok: true } satisfies OkResponse;
  });
}

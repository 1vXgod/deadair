import { randomInt } from 'node:crypto';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_INACTIVE_CLOSE_MS,
  ROOM_KICK_BAN_MS,
  type RoomSummary,
  type RoomVisibility,
} from '@deadair/shared';
import {
  profiles,
  roomBans,
  roomMembers,
  rooms,
  userBlocks,
  users,
  type Database,
  type Room,
} from '@deadair/db';
import { and, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { PasswordHasher } from '../auth/password.js';
import { AppError } from '../errors.js';

/** Generates a code from the unambiguous alphabet with a CSPRNG. */
export function generateRoomCode(random: (max: number) => number = randomInt): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++)
    code += ROOM_CODE_ALPHABET[random(ROOM_CODE_ALPHABET.length)];
  return code;
}

const CODE_ATTEMPTS = 10;

export const roomNotFound = () => new AppError(404, 'NOT_FOUND', 'Room not found.');

function isUniqueViolation(error: unknown, constraint: string): boolean {
  const e = error as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const inner = e.cause ?? e;
  return inner.code === '23505' && inner.constraint === constraint;
}

export interface RoomSettingsInput {
  name: string;
  visibility: RoomVisibility;
  capacity: number;
  /** Plain password, or undefined / '' for none. */
  password?: string | undefined;
}

export type RoomWithHost = Room & { hostUsername: string };

/**
 * Room records in PostgreSQL: creation with unique codes, lookups that apply the
 * 24-hour inactivity rule, host-only edits, kick bans and blocks. Live player counts
 * come from the realtime layer and are merged in by the caller.
 */
export class RoomService {
  constructor(
    private readonly db: Database,
    private readonly hasher: PasswordHasher,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async create(
    hostUserId: string,
    input: RoomSettingsInput,
    random?: (max: number) => number,
  ): Promise<Room> {
    const passwordHash = input.password ? await this.hasher.hash(input.password) : null;
    for (let attempt = 1; ; attempt++) {
      try {
        const [room] = await this.db
          .insert(rooms)
          .values({
            code: generateRoomCode(random),
            name: input.name,
            hostUserId,
            visibility: input.visibility,
            capacity: input.capacity,
            passwordHash,
          })
          .returning();
        return room!;
      } catch (error) {
        if (attempt < CODE_ATTEMPTS && isUniqueViolation(error, 'rooms_code_open_unique')) continue;
        throw error;
      }
    }
  }

  /**
   * The open room with this code, or null. A room idle for 24 hours is closed here
   * (and by the maintenance job) unless `isLive` says players are in it right now.
   */
  async findOpenByCode(
    code: string,
    isLive: (roomId: string) => Promise<boolean>,
  ): Promise<RoomWithHost | null> {
    const [row] = await this.db
      .select({ room: rooms, hostUsername: users.username })
      .from(rooms)
      .innerJoin(users, eq(users.id, rooms.hostUserId))
      .where(and(eq(rooms.code, code), isNull(rooms.closedAt)))
      .limit(1);
    if (!row) return null;
    if (this.isStale(row.room) && !(await isLive(row.room.id))) {
      await this.db.update(rooms).set({ closedAt: this.now() }).where(eq(rooms.id, row.room.id));
      return null;
    }
    return { ...row.room, hostUsername: row.hostUsername };
  }

  async findOpenById(id: string): Promise<RoomWithHost | null> {
    const [row] = await this.db
      .select({ room: rooms, hostUsername: users.username })
      .from(rooms)
      .innerJoin(users, eq(users.id, rooms.hostUserId))
      .where(and(eq(rooms.id, id), isNull(rooms.closedAt)))
      .limit(1);
    return row ? { ...row.room, hostUsername: row.hostUsername } : null;
  }

  /** Open public rooms active in the last 24 hours, most recent first. */
  async listPublic(limit = 100): Promise<RoomWithHost[]> {
    const since = new Date(this.now().getTime() - ROOM_INACTIVE_CLOSE_MS);
    const rows = await this.db
      .select({ room: rooms, hostUsername: users.username })
      .from(rooms)
      .innerJoin(users, eq(users.id, rooms.hostUserId))
      .where(
        and(eq(rooms.visibility, 'public'), isNull(rooms.closedAt), gt(rooms.lastActiveAt, since)),
      )
      .orderBy(desc(rooms.lastActiveAt))
      .limit(limit);
    return rows.map((r) => ({ ...r.room, hostUsername: r.hostUsername }));
  }

  async verifyPassword(room: Room, password: string | undefined): Promise<void> {
    if (!room.passwordHash) return;
    if (!password) throw new AppError(403, 'ROOM_PASSWORD_REQUIRED', 'This room needs a password.');
    if (!(await this.hasher.verify(room.passwordHash, password))) {
      throw new AppError(403, 'ROOM_PASSWORD_WRONG', 'Wrong room password.');
    }
  }

  /** Throws ROOM_BANNED (with seconds left) if the user was kicked in the last 10 minutes. */
  async assertNotBanned(roomId: string, userId: string): Promise<void> {
    const [ban] = await this.db
      .select({ until: roomBans.bannedUntil })
      .from(roomBans)
      .where(
        and(
          eq(roomBans.roomId, roomId),
          eq(roomBans.userId, userId),
          gt(roomBans.bannedUntil, this.now()),
        ),
      )
      .limit(1);
    if (ban) {
      throw new AppError(403, 'ROOM_BANNED', 'You were removed from this room. Try again later.', {
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((ban.until.getTime() - this.now().getTime()) / 1000),
        ),
      });
    }
  }

  async ban(roomId: string, userId: string, bannedBy: string): Promise<Date> {
    const bannedUntil = new Date(this.now().getTime() + ROOM_KICK_BAN_MS);
    await this.db
      .insert(roomBans)
      .values({ roomId, userId, bannedBy, bannedUntil })
      .onConflictDoUpdate({
        target: [roomBans.roomId, roomBans.userId],
        set: { bannedUntil, bannedBy },
      });
    return bannedUntil;
  }

  async update(
    room: Room,
    changes: {
      name?: string | undefined;
      visibility?: RoomVisibility | undefined;
      capacity?: number | undefined;
      password?: string | null | undefined;
    },
  ): Promise<Room> {
    const values: Partial<typeof rooms.$inferInsert> = {};
    if (changes.name !== undefined) values.name = changes.name;
    if (changes.visibility !== undefined) values.visibility = changes.visibility;
    if (changes.capacity !== undefined) values.capacity = changes.capacity;
    if (changes.password === null) values.passwordHash = null;
    else if (changes.password !== undefined)
      values.passwordHash = await this.hasher.hash(changes.password);
    if (Object.keys(values).length === 0) return room;
    const [updated] = await this.db
      .update(rooms)
      .set(values)
      .where(eq(rooms.id, room.id))
      .returning();
    return updated!;
  }

  async setHost(roomId: string, hostUserId: string): Promise<void> {
    await this.db.update(rooms).set({ hostUserId }).where(eq(rooms.id, roomId));
  }

  async touch(roomId: string): Promise<void> {
    await this.db.update(rooms).set({ lastActiveAt: this.now() }).where(eq(rooms.id, roomId));
  }

  async recordJoin(roomId: string, userId: string): Promise<void> {
    const now = this.now();
    await this.db
      .insert(roomMembers)
      .values({ roomId, userId, firstJoinedAt: now, lastJoinedAt: now })
      .onConflictDoUpdate({
        target: [roomMembers.roomId, roomMembers.userId],
        set: { lastJoinedAt: now, joinCount: sql`${roomMembers.joinCount} + 1` },
      });
    await this.touch(roomId);
  }

  async recordLeave(roomId: string, userId: string): Promise<void> {
    await this.db
      .update(roomMembers)
      .set({ lastLeftAt: this.now() })
      .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
    await this.touch(roomId);
  }

  /** Closes open rooms idle for 24 hours, except those `liveIds` says are occupied. */
  async closeInactive(liveIds: ReadonlySet<string>): Promise<number> {
    const cutoff = new Date(this.now().getTime() - ROOM_INACTIVE_CLOSE_MS);
    const stale = await this.db
      .select({ id: rooms.id })
      .from(rooms)
      .where(and(isNull(rooms.closedAt), lt(rooms.lastActiveAt, cutoff)));
    const ids = stale.map((r) => r.id).filter((id) => !liveIds.has(id));
    if (ids.length === 0) return 0;
    await this.db.update(rooms).set({ closedAt: this.now() }).where(inArray(rooms.id, ids));
    return ids.length;
  }

  async displayName(userId: string): Promise<string> {
    const [row] = await this.db
      .select({ displayName: profiles.displayName, username: users.username })
      .from(users)
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1);
    return row?.displayName ?? row?.username ?? 'Player';
  }

  // -------------------------------------------------------------------------
  // Blocks
  // -------------------------------------------------------------------------

  /** User ids that `userId` has blocked. */
  async blockedBy(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: userBlocks.blockedId })
      .from(userBlocks)
      .where(eq(userBlocks.blockerId, userId));
    return rows.map((r) => r.id);
  }

  async listBlocks(userId: string) {
    return this.db
      .select({ userId: users.id, username: users.username, displayName: profiles.displayName })
      .from(userBlocks)
      .innerJoin(users, eq(users.id, userBlocks.blockedId))
      .innerJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(userBlocks.blockerId, userId))
      .orderBy(users.username);
  }

  async block(blockerId: string, blockedId: string): Promise<void> {
    if (blockerId === blockedId)
      throw new AppError(400, 'BAD_REQUEST', 'You cannot block yourself.');
    const [target] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, blockedId))
      .limit(1);
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Player not found.');
    await this.db.insert(userBlocks).values({ blockerId, blockedId }).onConflictDoNothing();
  }

  async unblock(blockerId: string, blockedId: string): Promise<void> {
    await this.db
      .delete(userBlocks)
      .where(and(eq(userBlocks.blockerId, blockerId), eq(userBlocks.blockedId, blockedId)));
  }

  private isStale(room: Room): boolean {
    return room.lastActiveAt.getTime() < this.now().getTime() - ROOM_INACTIVE_CLOSE_MS;
  }
}

export function toRoomSummary(
  room: RoomWithHost,
  playerCount: number,
  viewerId: string,
): RoomSummary {
  return {
    id: room.id,
    code: room.code,
    name: room.name,
    visibility: room.visibility,
    hasPassword: room.passwordHash !== null,
    capacity: room.capacity,
    playerCount,
    hostUsername: room.hostUsername,
    isHost: room.hostUserId === viewerId,
  };
}

import {
  BIO_MAX_LENGTH,
  DEFAULT_SETTINGS,
  DISPLAY_NAME_MAX_LENGTH,
  GRAPHICS_QUALITIES,
  LANGUAGES,
  MOUSE_SENSITIVITY_MAX,
  MOUSE_SENSITIVITY_MIN,
  OJRO_STARTING_BALANCE,
  ROOM_CAPACITY_DEFAULT,
  ROOM_CAPACITY_MAX,
  ROOM_CAPACITY_MIN,
  ROOM_NAME_MAX_LENGTH,
  ROOM_VISIBILITIES,
  VOLUME_MAX,
  VOLUME_MIN,
  type AvatarConfig,
} from '@deadair/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  inet,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const graphicsQualityEnum = pgEnum('graphics_quality', GRAPHICS_QUALITIES);
export const languageEnum = pgEnum('language', LANGUAGES);
export const roomVisibilityEnum = pgEnum('room_visibility', ROOM_VISIBILITIES);

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Always stored lowercased (enforced by a CHECK constraint). */
    email: text('email').notNull(),
    /** Stored as typed; uniqueness is case-insensitive via an index on lower(username). */
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    emailVerifiedAt: timestamptz('email_verified_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex('users_email_unique').on(t.email),
    uniqueIndex('users_username_lower_unique').on(sql`lower(${t.username})`),
    check('users_email_lowercase', sql`${t.email} = lower(${t.email})`),
  ],
);

/**
 * Login sessions. `id` is the SHA-256 (hex) of the random token held in the session
 * cookie; the raw token is never stored.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
    lastSeenAt: timestamptz('last_seen_at').notNull().defaultNow(),
    userAgent: text('user_agent'),
    ip: inet('ip'),
  },
  (t) => [
    index('sessions_user_id_idx').on(t.userId),
    index('sessions_expires_at_idx').on(t.expiresAt),
  ],
);

/** Single-use email verification links (SHA-256 of the token, 24h lifetime). */
export const emailVerificationTokens = pgTable(
  'email_verification_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
    usedAt: timestamptz('used_at'),
  },
  (t) => [
    index('email_verification_tokens_user_id_idx').on(t.userId),
    index('email_verification_tokens_expires_at_idx').on(t.expiresAt),
  ],
);

/** Single-use password reset links (SHA-256 of the token, 1h lifetime). */
export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
    usedAt: timestamptz('used_at'),
  },
  (t) => [
    index('password_reset_tokens_user_id_idx').on(t.userId),
    index('password_reset_tokens_expires_at_idx').on(t.expiresAt),
  ],
);

// ---------------------------------------------------------------------------
// Profile and settings
// ---------------------------------------------------------------------------

export const profiles = pgTable(
  'profiles',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    displayName: text('display_name').notNull(),
    bio: text('bio').notNull().default(''),
    avatarConfig: jsonb('avatar_config').$type<AvatarConfig>().notNull().default({}),
    /** Server-owned currency. No API endpoint lets a client write it. */
    ojroBalance: bigint('ojro_balance', { mode: 'number' })
      .notNull()
      .default(OJRO_STARTING_BALANCE),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check('profiles_ojro_balance_nonnegative', sql`${t.ojroBalance} >= 0`),
    check(
      'profiles_display_name_length',
      sql`char_length(${t.displayName}) between 1 and ${sql.raw(String(DISPLAY_NAME_MAX_LENGTH))}`,
    ),
    check('profiles_bio_length', sql`char_length(${t.bio}) <= ${sql.raw(String(BIO_MAX_LENGTH))}`),
  ],
);

export const userSettings = pgTable(
  'user_settings',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    graphicsQuality: graphicsQualityEnum('graphics_quality')
      .notNull()
      .default(DEFAULT_SETTINGS.graphicsQuality),
    masterVolume: smallint('master_volume').notNull().default(DEFAULT_SETTINGS.masterVolume),
    musicVolume: smallint('music_volume').notNull().default(DEFAULT_SETTINGS.musicVolume),
    sfxVolume: smallint('sfx_volume').notNull().default(DEFAULT_SETTINGS.sfxVolume),
    voiceVolume: smallint('voice_volume').notNull().default(DEFAULT_SETTINGS.voiceVolume),
    mouseSensitivity: doublePrecision('mouse_sensitivity')
      .notNull()
      .default(DEFAULT_SETTINGS.mouseSensitivity),
    /** Disables camera sway and (later) the drunk screen effect. */
    motionReduced: boolean('motion_reduced').notNull().default(DEFAULT_SETTINGS.motionReduced),
    language: languageEnum('language').notNull().default(DEFAULT_SETTINGS.language),
    /** Voice chat: open mic instead of push-to-talk. */
    voiceOpenMic: boolean('voice_open_mic').notNull().default(DEFAULT_SETTINGS.voiceOpenMic),
    updatedAt: timestamptz('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check(
      'user_settings_master_volume_range',
      sql`${t.masterVolume} between ${sql.raw(String(VOLUME_MIN))} and ${sql.raw(String(VOLUME_MAX))}`,
    ),
    check(
      'user_settings_sfx_volume_range',
      sql`${t.sfxVolume} between ${sql.raw(String(VOLUME_MIN))} and ${sql.raw(String(VOLUME_MAX))}`,
    ),
    check(
      'user_settings_voice_volume_range',
      sql`${t.voiceVolume} between ${sql.raw(String(VOLUME_MIN))} and ${sql.raw(String(VOLUME_MAX))}`,
    ),
    check(
      'user_settings_music_volume_range',
      sql`${t.musicVolume} between ${sql.raw(String(VOLUME_MIN))} and ${sql.raw(String(VOLUME_MAX))}`,
    ),
    check(
      'user_settings_mouse_sensitivity_range',
      sql`${t.mouseSensitivity} between ${sql.raw(String(MOUSE_SENSITIVITY_MIN))} and ${sql.raw(String(MOUSE_SENSITIVITY_MAX))}`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Rooms and blocks (Milestone 2)
// ---------------------------------------------------------------------------

/**
 * A multiplayer room. The record outlives the live Colyseus room: the same code
 * reopens it with the same settings until 24 hours without activity, when it is
 * closed (`closed_at`) and its code may be given to a new room.
 */
export const rooms = pgTable(
  'rooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    hostUserId: uuid('host_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    visibility: roomVisibilityEnum('visibility').notNull().default('public'),
    /** argon2id hash; null when the room has no password. */
    passwordHash: text('password_hash'),
    capacity: smallint('capacity').notNull().default(ROOM_CAPACITY_DEFAULT),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    lastActiveAt: timestamptz('last_active_at').notNull().defaultNow(),
    closedAt: timestamptz('closed_at'),
  },
  (t) => [
    // Codes are unique among open rooms; a closed room's code can be reused.
    uniqueIndex('rooms_code_open_unique')
      .on(t.code)
      .where(sql`${t.closedAt} is null`),
    index('rooms_code_idx').on(t.code),
    index('rooms_visibility_last_active_idx').on(t.visibility, t.lastActiveAt),
    check(
      'rooms_capacity_range',
      sql`${t.capacity} between ${sql.raw(String(ROOM_CAPACITY_MIN))} and ${sql.raw(String(ROOM_CAPACITY_MAX))}`,
    ),
    check(
      'rooms_name_length',
      sql`char_length(${t.name}) between 1 and ${sql.raw(String(ROOM_NAME_MAX_LENGTH))}`,
    ),
    check('rooms_code_format', sql`${t.code} ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$'`),
  ],
);

/** Who has been in which room (join history), one row per room and user. */
export const roomMembers = pgTable(
  'room_members',
  {
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    firstJoinedAt: timestamptz('first_joined_at').notNull().defaultNow(),
    lastJoinedAt: timestamptz('last_joined_at').notNull().defaultNow(),
    lastLeftAt: timestamptz('last_left_at'),
    joinCount: bigint('join_count', { mode: 'number' }).notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.roomId, t.userId] }),
    index('room_members_user_id_idx').on(t.userId),
  ],
);

/**
 * Kick bans. Stored in the database because a ban (10 minutes) can outlast the live
 * room, which is disposed 5 minutes after it empties.
 */
export const roomBans = pgTable(
  'room_bans',
  {
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bannedUntil: timestamptz('banned_until').notNull(),
    bannedBy: uuid('banned_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.roomId, t.userId] }),
    index('room_bans_banned_until_idx').on(t.bannedUntil),
  ],
);

/** A blocker never sees the blocked user's chat and never hears their voice. */
export const userBlocks = pgTable(
  'user_blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index('user_blocks_blocked_id_idx').on(t.blockedId),
    check('user_blocks_not_self', sql`${t.blockerId} <> ${t.blockedId}`),
  ],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type Profile = typeof profiles.$inferSelect;
export type UserSettingsRow = typeof userSettings.$inferSelect;
export type Room = typeof rooms.$inferSelect;
export type NewRoom = typeof rooms.$inferInsert;

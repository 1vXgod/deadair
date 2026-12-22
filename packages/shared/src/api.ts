import { z } from 'zod';
import { avatarConfigSchema } from './schemas/profile.js';
import { settingsSchema } from './schemas/settings.js';
import { ROOM_VISIBILITIES } from './constants.js';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export const API_ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_ERROR',
  'INVALID_CREDENTIALS',
  'UNAUTHENTICATED',
  'EMAIL_NOT_VERIFIED',
  'DUPLICATE_ACCOUNT',
  'ALREADY_VERIFIED',
  'TOKEN_INVALID',
  'TOKEN_EXPIRED',
  'TOKEN_USED',
  'CSRF_REJECTED',
  'NOT_FOUND',
  'UNSUPPORTED_MEDIA_TYPE',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'FORBIDDEN',
  'ROOM_FULL',
  'ROOM_PASSWORD_REQUIRED',
  'ROOM_PASSWORD_WRONG',
  'ROOM_BANNED',
  'NOT_IN_ROOM',
  'VOICE_UNAVAILABLE',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

const errorCodeSet: ReadonlySet<string> = new Set(API_ERROR_CODES);

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === 'string' && errorCodeSet.has(value);
}

/** Every non-2xx JSON response from the API has this shape. */
export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    /** Field path → validation message key (see VALIDATION_MESSAGES). */
    fields: z.record(z.string(), z.string()).optional(),
    retryAfterSeconds: z.number().optional(),
  }),
});

export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

const isoDate = z.iso.datetime({ offset: true });

/** The signed-in user's own account (includes private fields such as email). */
export const authUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  username: z.string(),
  emailVerified: z.boolean(),
  emailVerifiedAt: isoDate.nullable(),
  createdAt: isoDate,
});

export const authResponseSchema = z.object({ user: authUserSchema });

/** How to get an account here: with an email address, or with an invite code and no email. */
export const signupResponseSchema = z.object({ invite: z.boolean() });

/** The signed-in user's own profile. `ojroBalance` is read-only for clients. */
export const ownProfileSchema = z.object({
  username: z.string(),
  displayName: z.string(),
  bio: z.string(),
  avatarConfig: avatarConfigSchema,
  ojroBalance: z.number().int().nonnegative(),
  createdAt: isoDate,
});

export const ownProfileResponseSchema = z.object({ profile: ownProfileSchema });

/** What other players may see about a user. */
export const publicProfileSchema = z.object({
  username: z.string(),
  displayName: z.string(),
  bio: z.string(),
  avatarConfig: avatarConfigSchema,
  memberSince: isoDate,
});

export const publicProfileResponseSchema = z.object({ profile: publicProfileSchema });

export const settingsResponseSchema = z.object({ settings: settingsSchema });

/** Generic acknowledgement for endpoints that return no data. */
export const okResponseSchema = z.object({ ok: z.literal(true) });

/** A room as listed in the browser or returned after create/lookup. */
export const roomSummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  visibility: z.enum(ROOM_VISIBILITIES),
  hasPassword: z.boolean(),
  capacity: z.int(),
  /** Players currently connected (including those inside the reconnection window). */
  playerCount: z.int().nonnegative(),
  hostUsername: z.string(),
  /** Whether the requesting user is the room's host. */
  isHost: z.boolean(),
});

export const roomResponseSchema = z.object({ room: roomSummarySchema });
export const roomListResponseSchema = z.object({ rooms: z.array(roomSummarySchema) });

/**
 * A Colyseus seat reservation: the client hands it to `consumeSeatReservation()`.
 * Opaque to the API layer (its shape belongs to Colyseus).
 */
export const joinRoomResponseSchema = z.object({
  room: roomSummarySchema,
  reservation: z.record(z.string(), z.unknown()),
});

export const blockListResponseSchema = z.object({
  blocks: z.array(z.object({ userId: z.uuid(), username: z.string(), displayName: z.string() })),
});

export const voiceTokenResponseSchema = z.object({
  url: z.string(),
  token: z.string(),
  /** LiveKit room name (the game room id) and the identity (user id) in the token. */
  roomName: z.string(),
  identity: z.string(),
  expiresInSeconds: z.int(),
});

export type RoomSummary = z.infer<typeof roomSummarySchema>;
export type RoomResponse = z.infer<typeof roomResponseSchema>;
export type RoomListResponse = z.infer<typeof roomListResponseSchema>;
export type JoinRoomResponse = z.infer<typeof joinRoomResponseSchema>;
export type BlockListResponse = z.infer<typeof blockListResponseSchema>;
export type VoiceTokenResponse = z.infer<typeof voiceTokenResponseSchema>;
export type AuthUser = z.infer<typeof authUserSchema>;
export type AuthResponse = z.infer<typeof authResponseSchema>;
export type SignupResponse = z.infer<typeof signupResponseSchema>;
export type OwnProfile = z.infer<typeof ownProfileSchema>;
export type OwnProfileResponse = z.infer<typeof ownProfileResponseSchema>;
export type PublicProfile = z.infer<typeof publicProfileSchema>;
export type PublicProfileResponse = z.infer<typeof publicProfileResponseSchema>;
export type SettingsResponse = z.infer<typeof settingsResponseSchema>;
export type OkResponse = z.infer<typeof okResponseSchema>;

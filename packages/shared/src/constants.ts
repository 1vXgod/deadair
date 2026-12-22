/** Product name, used in emails and UI. */
export const APP_NAME = 'DEAD AIR';

// ---------------------------------------------------------------------------
// Economy
// ---------------------------------------------------------------------------

/**
 * OJRO granted to every new profile (stored as the database column default).
 * ASSUMPTION: docs/SPEC.md was not available when Milestone 1 was built;
 * confirm this value against the spec.
 */
export const OJRO_STARTING_BALANCE = 1000;

// ---------------------------------------------------------------------------
// Account rules
// ---------------------------------------------------------------------------

export const EMAIL_MAX_LENGTH = 254;

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;
/** Usernames must start with a letter. */
export const USERNAME_FIRST_CHAR_PATTERN = /^[A-Za-z]/;
/** Usernames may only contain ASCII letters, digits and underscores. */
export const USERNAME_ALLOWED_CHARS_PATTERN = /^[A-Za-z0-9_]+$/;
/**
 * Names nobody may register (compared case-insensitively). "me" is reserved because
 * `/profiles/me` would otherwise be ambiguous with `/profiles/:username`.
 */
export const RESERVED_USERNAMES: readonly string[] = [
  'admin',
  'administrator',
  'api',
  'deadair',
  'me',
  'mod',
  'moderator',
  'null',
  'official',
  'root',
  'staff',
  'support',
  'system',
  'undefined',
];

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const DISPLAY_NAME_MAX_LENGTH = 32;
export const BIO_MAX_LENGTH = 300;

// ---------------------------------------------------------------------------
// Sessions and one-time tokens
// ---------------------------------------------------------------------------

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const SESSION_TTL_DAYS = 30;
/** Sessions expire after 30 days of inactivity (rolling). */
export const SESSION_TTL_MS = SESSION_TTL_DAYS * DAY_MS;
/** Email verification links are valid for 24 hours. */
export const EMAIL_VERIFICATION_TTL_MS = 24 * HOUR_MS;
/** Password reset links are valid for 1 hour. */
export const PASSWORD_RESET_TTL_MS = HOUR_MS;

/** Random bytes in session and email tokens. */
export const TOKEN_BYTES = 32;
/** 32 random bytes encoded as base64url (no padding) are always 43 characters. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// ---------------------------------------------------------------------------
// Rooms (Milestone 2)
// ---------------------------------------------------------------------------

/** Room codes: 5 characters, without the look-alikes 0/O, 1/I/L. */
export const ROOM_CODE_LENGTH = 5;
export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const ROOM_CODE_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/;

export const ROOM_VISIBILITIES = ['public', 'private'] as const;
export type RoomVisibility = (typeof ROOM_VISIBILITIES)[number];

export const ROOM_NAME_MAX_LENGTH = 40;
export const ROOM_PASSWORD_MIN_LENGTH = 4;
export const ROOM_PASSWORD_MAX_LENGTH = 64;
export const ROOM_CAPACITY_MIN = 2;
export const ROOM_CAPACITY_MAX = 20;
export const ROOM_CAPACITY_DEFAULT = 8;

/** A live room with nobody in it is disposed after 5 minutes (its record stays). */
export const ROOM_EMPTY_DISPOSE_MS = 5 * MINUTE_MS;
/** A room record with no activity for 24 hours is closed; its code can then be reused. */
export const ROOM_INACTIVE_CLOSE_MS = 24 * HOUR_MS;
/** A kicked player cannot rejoin the same room for 10 minutes. */
export const ROOM_KICK_BAN_MS = 10 * MINUTE_MS;
/** A dropped player (and a dropped host's role) is held for 60 seconds. */
export const RECONNECT_WINDOW_SECONDS = 60;

export const CHAT_MESSAGE_MAX_LENGTH = 300;
export const CHAT_RATE_LIMIT = { max: 5, windowMs: 5_000 } as const;
export const CHAT_HISTORY_SIZE = 50;

/** Voice: full volume within 3 m, silent beyond 25 m. LiveKit tokens live 10 minutes. */
export const VOICE_FULL_VOLUME_DISTANCE = 3;
export const VOICE_SILENT_DISTANCE = 25;
export const VOICE_TOKEN_TTL_SECONDS = 10 * 60;

// ---------------------------------------------------------------------------
// User settings
// ---------------------------------------------------------------------------

export const GRAPHICS_QUALITIES = ['low', 'medium', 'high'] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

export const LANGUAGES = ['en', 'sq'] as const;
export type Language = (typeof LANGUAGES)[number];

export const VOLUME_MIN = 0;
export const VOLUME_MAX = 100;

export const MOUSE_SENSITIVITY_MIN = 0.1;
export const MOUSE_SENSITIVITY_MAX = 3;
export const MOUSE_SENSITIVITY_STEP = 0.05;

export const DEFAULT_SETTINGS = {
  graphicsQuality: 'medium',
  masterVolume: 80,
  musicVolume: 60,
  sfxVolume: 85,
  voiceVolume: 100,
  mouseSensitivity: 1,
  motionReduced: false,
  language: 'en',
  voiceOpenMic: false,
} as const satisfies {
  graphicsQuality: GraphicsQuality;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  voiceVolume: number;
  mouseSensitivity: number;
  motionReduced: boolean;
  language: Language;
  voiceOpenMic: boolean;
};

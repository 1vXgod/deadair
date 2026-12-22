import { INVITE_CODE_MIN_LENGTH, MIN_PLAYERS, normalizeInviteCode } from '@deadair/shared';
import { z } from 'zod';

export interface RateLimitRule {
  max: number;
  /** Window length in milliseconds. */
  timeWindow: number;
}

export interface MailConfig {
  transport: 'smtp' | 'resend';
  from: string;
  smtp: { host: string; port: number; secure: boolean; user?: string; password?: string };
  resendApiKey?: string;
}

export interface LiveKitConfig {
  /** WebSocket URL the browser connects to, e.g. ws://127.0.0.1:7880 or wss://x.livekit.cloud. */
  url: string;
  apiKey: string;
  apiSecret: string;
}

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  /** Public URL of the web client, used for links in emails. */
  appUrl: string;
  /** Browser origins allowed to send state-changing requests and join rooms. */
  allowedOrigins: string[];
  cookie: { name: string; secure: boolean };
  /** false, true, or a comma-separated list of trusted proxy IPs/CIDRs. */
  trustProxy: boolean | string;
  logLevel: string;
  databaseUrl: string;
  /**
   * Redis for Colyseus presence/driver and the auth rate limiter. Required in production
   * unless SINGLE_PROCESS says there is only this one server; then, as in development, the
   * process uses in-memory equivalents.
   */
  redis: { url: string | undefined; keyPrefix: string };
  /** LiveKit voice. Voice reports "unavailable" when this is unset. */
  livekit: LiveKitConfig | undefined;
  mail: MailConfig;
  /**
   * Set: only who knows this code can sign up, with a username and a password. No email
   * address is asked for and no email is sent. Normalized (see `normalizeInviteCode`).
   */
  inviteCode: string | null;
  rateLimits: {
    login: RateLimitRule;
    register: RateLimitRule;
    forgotPassword: RateLimitRule;
    resendVerification: RateLimitRule;
    /** Room joins and quick play, per IP (slows down room-password guessing). */
    roomJoin: RateLimitRule;
  };
  /** Players needed to start a round. Below MIN_PLAYERS only for tests. */
  minPlayers: number;
  /** Development and tests: every room starts with the round of this seed. */
  roundSeed: number | null;
  /** argon2id cost parameters (defaults follow the argon2 package / OWASP guidance). */
  argon2: { memoryCost: number; timeCost: number; parallelism: number };
}

const MINUTE = 60_000;

export const DEFAULT_RATE_LIMITS: AppConfig['rateLimits'] = {
  login: { max: 10, timeWindow: 15 * MINUTE },
  register: { max: 10, timeWindow: 60 * MINUTE },
  forgotPassword: { max: 5, timeWindow: 60 * MINUTE },
  resendVerification: { max: 3, timeWindow: 15 * MINUTE },
  roomJoin: { max: 30, timeWindow: 5 * MINUTE },
};

export const DEFAULT_ARGON2 = { memoryCost: 65_536, timeCost: 3, parallelism: 4 };

const booleanString = z
  .enum(['true', 'false', '1', '0', ''])
  .transform((value) => value === 'true' || value === '1');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(0).max(65_535).default(3101),
    APP_URL: z.url().default('http://localhost:5273'),
    ALLOWED_ORIGINS: z.string().default('http://localhost:5273'),
    COOKIE_SECURE: booleanString.optional(),
    TRUST_PROXY: z.string().default('false'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    REDIS_URL: z.string().optional(),
    REDIS_KEY_PREFIX: z.string().default('kos:'),
    /** One server process and no more, so production needs no Redis (an online playtest). */
    SINGLE_PROCESS: booleanString.default(false),
    INVITE_CODE: z
      .string()
      .transform(normalizeInviteCode)
      .refine((code) => code === '' || code.length >= INVITE_CODE_MIN_LENGTH, {
        error: `needs at least ${INVITE_CODE_MIN_LENGTH} letters or digits`,
      })
      .default(''),
    /** Development/test only: multiplies every rate limit (e.g. for E2E runs). */
    RATE_LIMIT_MULTIPLIER: z.coerce.number().int().min(1).max(1000).default(1),
    /** Development/test only: lets fewer players start a round (e.g. for E2E runs). */
    MIN_PLAYERS: z.coerce.number().int().min(1).max(MIN_PLAYERS).default(MIN_PLAYERS),
    /** Development/test only: play the round with this seed from the log again. */
    ROUND_SEED: z
      .string()
      .regex(/^\d{1,10}$/, 'must be a seed from the log')
      .optional(),
    LIVEKIT_URL: z.string().optional(),
    LIVEKIT_API_KEY: z.string().optional(),
    LIVEKIT_API_SECRET: z.string().optional(),
    MAIL_TRANSPORT: z.enum(['smtp', 'resend']).default('smtp'),
    MAIL_FROM: z.string().min(1).default('DEAD AIR <no-reply@deadair.local>'),
    SMTP_HOST: z.string().default('127.0.0.1'),
    SMTP_PORT: z.coerce.number().int().default(1125),
    SMTP_SECURE: booleanString.default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.REDIS_URL && !env.SINGLE_PROCESS) {
      ctx.addIssue({
        code: 'custom',
        path: ['REDIS_URL'],
        message: 'REDIS_URL is required in production (or SINGLE_PROCESS=true for one server)',
      });
    }
    if (env.NODE_ENV === 'production' && env.RATE_LIMIT_MULTIPLIER !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['RATE_LIMIT_MULTIPLIER'],
        message: 'RATE_LIMIT_MULTIPLIER cannot be used in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.MIN_PLAYERS !== MIN_PLAYERS) {
      ctx.addIssue({
        code: 'custom',
        path: ['MIN_PLAYERS'],
        message: 'MIN_PLAYERS cannot be changed in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.ROUND_SEED !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['ROUND_SEED'],
        message: 'ROUND_SEED cannot be used in production',
      });
    }
    const livekit = [env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET];
    if (livekit.some(Boolean) && !livekit.every(Boolean)) {
      ctx.addIssue({
        code: 'custom',
        path: ['LIVEKIT_URL'],
        message: 'Set all of LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET, or none',
      });
    }
    if (env.MAIL_TRANSPORT === 'resend' && !env.RESEND_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['RESEND_API_KEY'],
        message: 'RESEND_API_KEY is required when MAIL_TRANSPORT=resend',
      });
    }
  });

function parseTrustProxy(value: string): boolean | string {
  const trimmed = value.trim();
  if (trimmed === 'true') return true;
  if (trimmed === '' || trimmed === 'false') return false;
  return trimmed;
}

export function sessionCookieName(secure: boolean): string {
  // The __Host- prefix makes browsers refuse the cookie unless it is Secure,
  // host-only and Path=/, which blocks cookie injection from sibling subdomains.
  return secure ? '__Host-kos_session' : 'kos_session';
}

/** Reads and validates configuration from environment variables. Throws on invalid input. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  const e = parsed.data;
  const secure = e.COOKIE_SECURE ?? e.NODE_ENV === 'production';
  const optional = (value: string | undefined) => (value ? value : undefined);

  return {
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    appUrl: e.APP_URL.replace(/\/+$/, ''),
    allowedOrigins: e.ALLOWED_ORIGINS.split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
    cookie: { name: sessionCookieName(secure), secure },
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    redis: { url: optional(e.REDIS_URL), keyPrefix: e.REDIS_KEY_PREFIX },
    livekit:
      e.LIVEKIT_URL && e.LIVEKIT_API_KEY && e.LIVEKIT_API_SECRET
        ? { url: e.LIVEKIT_URL, apiKey: e.LIVEKIT_API_KEY, apiSecret: e.LIVEKIT_API_SECRET }
        : undefined,
    mail: {
      transport: e.MAIL_TRANSPORT,
      from: e.MAIL_FROM,
      smtp: {
        host: e.SMTP_HOST,
        port: e.SMTP_PORT,
        secure: e.SMTP_SECURE,
        user: optional(e.SMTP_USER),
        password: optional(e.SMTP_PASSWORD),
      },
      resendApiKey: optional(e.RESEND_API_KEY),
    },
    inviteCode: e.INVITE_CODE || null,
    rateLimits: scaleRateLimits(DEFAULT_RATE_LIMITS, e.RATE_LIMIT_MULTIPLIER),
    minPlayers: e.MIN_PLAYERS,
    roundSeed: e.ROUND_SEED === undefined ? null : Number(e.ROUND_SEED),
    argon2: DEFAULT_ARGON2,
  };
}

function scaleRateLimits(limits: AppConfig['rateLimits'], factor: number): AppConfig['rateLimits'] {
  if (factor === 1) return limits;
  return Object.fromEntries(
    Object.entries(limits).map(([name, limit]) => [name, { ...limit, max: limit.max * factor }]),
  ) as AppConfig['rateLimits'];
}

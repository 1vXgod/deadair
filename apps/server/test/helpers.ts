import { createDb, runMigrations, type Database, type DbConnection } from '@deadair/db';
import { createDatabase, dropDatabase, readTestEnv, uniqueDatabaseName } from '@deadair/db/testing';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { Redis } from 'ioredis';
import { inject } from 'vitest';
import { buildApp, type App, type BuildAppOptions } from '../src/app.js';
import { DEFAULT_RATE_LIMITS, sessionCookieName, type AppConfig } from '../src/config.js';
import { MemoryMailer } from '../src/mail/index.js';

export const ORIGIN = 'http://localhost:5273';

/**
 * Redis used by tests: TEST_REDIS_URL, else REDIS_URL (environment or `.env`). Each
 * test context works under its own `kos-test:<database>:` key prefix, which it deletes
 * on close, so tests never touch dev keys (`kos:`) in a shared database.
 */
export const TEST_REDIS_URL = readTestEnv('TEST_REDIS_URL') ?? readTestEnv('REDIS_URL');

/** Deletes every key under `prefix` (used to clean up after a test context). */
export async function deleteRedisPrefix(url: string, prefix: string): Promise<number> {
  const client = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 2 });
  let deleted = 0;
  try {
    await client.connect();
    let cursor = '0';
    do {
      const [next, keys] = await client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 500);
      cursor = next;
      if (keys.length > 0) deleted += await client.del(...keys);
    } while (cursor !== '0');
  } finally {
    client.disconnect();
  }
  return deleted;
}

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const relaxed = { max: 10_000, timeWindow: 60_000 };
  return {
    env: 'test',
    host: '127.0.0.1',
    port: 0,
    appUrl: ORIGIN,
    allowedOrigins: [ORIGIN],
    cookie: { name: sessionCookieName(false), secure: false },
    trustProxy: false,
    logLevel: 'silent',
    databaseUrl: '',
    redis: { url: undefined, keyPrefix: 'kos-test:' },
    livekit: undefined,
    mail: {
      transport: 'smtp',
      from: 'DEAD AIR <test@deadair.local>',
      smtp: { host: 'localhost', port: 1125, secure: false },
    },
    inviteCode: null,
    // Generous limits so ordinary tests never trip them; rate-limit tests override.
    rateLimits: {
      login: relaxed,
      register: relaxed,
      forgotPassword: relaxed,
      resendVerification: relaxed,
      roomJoin: relaxed,
    },
    // Most tests are about something else than the size of the team.
    minPlayers: 1,
    roundSeed: null,
    // Cheap argon2 parameters keep the suite fast (production uses DEFAULT_ARGON2).
    argon2: { memoryCost: 4096, timeCost: 2, parallelism: 1 },
    ...overrides,
  };
}

export { DEFAULT_RATE_LIMITS };

export interface TestContext {
  app: App;
  server: FastifyInstance;
  db: Database;
  pool: DbConnection['pool'];
  mailer: MemoryMailer;
  config: AppConfig;
  close: () => Promise<void>;
}

/** A fresh, migrated database and app instance. */
export async function createTestContext(
  options: {
    config?: Partial<AppConfig>;
    realtime?: boolean;
    roomTiming?: BuildAppOptions['roomTiming'];
    voice?: BuildAppOptions['voice'];
  } = {},
): Promise<TestContext> {
  const adminUrl = inject('pgAdminUrl');
  const name = uniqueDatabaseName();
  const url = await createDatabase(adminUrl, name);
  await runMigrations(url);
  const { db, pool, close: closeDb } = createDb(url, { max: 10 });
  const mailer = new MemoryMailer();
  // Each context gets its own Redis key prefix, so parallel test files never share
  // rate-limit counters, locks or presence channels.
  const config = testConfig({
    redis: { url: TEST_REDIS_URL, keyPrefix: `kos-test:${name}:` },
    ...options.config,
    databaseUrl: url,
  });
  const app = await buildApp({
    config,
    db,
    mailer,
    logger: false,
    realtime: options.realtime,
    ...(options.roomTiming ? { roomTiming: options.roomTiming } : {}),
    ...(options.voice ? { voice: options.voice } : {}),
  });
  await app.server.ready();

  return {
    app,
    server: app.server,
    db,
    pool,
    mailer,
    config,
    close: async () => {
      await app.server.close();
      await closeDb();
      await dropDatabase(adminUrl, name);
      if (config.redis.url) await deleteRedisPrefix(config.redis.url, config.redis.keyPrefix);
    },
  };
}

// ---------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface RequestOptions {
  cookie?: string | undefined;
  origin?: string | null;
  headers?: Record<string, string>;
}

export function request(
  server: FastifyInstance,
  method: Method,
  url: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.origin !== null) headers.origin = options.origin ?? ORIGIN;
  if (options.cookie) headers.cookie = options.cookie;
  if (body !== undefined) headers['content-type'] ??= 'application/json';
  return server.inject({
    method,
    url,
    headers,
    ...(body !== undefined
      ? { payload: typeof body === 'string' ? body : JSON.stringify(body) }
      : {}),
  });
}

/** `name=value` for the session cookie set by a response, if any. */
export function sessionCookieFrom(response: LightMyRequestResponse, cookieName: string) {
  const cookie = response.cookies.find((c) => c.name === cookieName);
  return cookie && cookie.value ? `${cookie.name}=${cookie.value}` : undefined;
}

let counter = 0;
export function uniqueUser(prefix = 'player') {
  counter += 1;
  const id = `${Date.now().toString(36)}${counter}`;
  return {
    email: `${prefix}.${id}@example.com`,
    username: `${prefix}_${id}`.slice(0, 20),
    password: 'correct horse battery staple',
  };
}

export async function registerUser(ctx: TestContext, user = uniqueUser()) {
  const response = await request(ctx.server, 'POST', '/auth/register', user);
  if (response.statusCode !== 201) {
    throw new Error(`register failed: ${response.statusCode} ${response.body}`);
  }
  const cookie = sessionCookieFrom(response, ctx.config.cookie.name);
  if (!cookie) throw new Error('register did not set a session cookie');
  const body = response.json<{ user: { id: string; email: string; username: string } }>();
  return { ...user, cookie, user: body.user };
}

/** Extracts the token from the most recent email link sent to `to` with `path`. */
export async function tokenFromEmail(
  ctx: TestContext,
  to: string,
  path: '/verify-email' | '/reset-password',
) {
  await ctx.app.background.idle();
  const message = ctx.mailer.to(to).findLast((m) => m.text.includes(path));
  if (!message) throw new Error(`no ${path} email sent to ${to}`);
  const match = new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`).exec(message.text);
  if (!match?.[1]) throw new Error('no token in email');
  return match[1];
}

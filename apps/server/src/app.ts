import fastifyCookie from '@fastify/cookie';
import fastifyRateLimit from '@fastify/rate-limit';
import type { Database } from '@deadair/db';
import { Redis } from 'ioredis';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { registerAuthRoutes } from './auth/routes.js';
import { PasswordHasher } from './auth/password.js';
import { AuthService } from './auth/service.js';
import { SessionService } from './auth/sessions.js';
import { BackgroundTasks } from './background.js';
import type { AppConfig } from './config.js';
import { AppError } from './errors.js';
import { registerCsrfProtection } from './http/csrf.js';
import { registerErrorHandling } from './http/errors.js';
import { registerSessionLoader } from './http/session.js';
import type { Mailer } from './mail/index.js';
import { registerProfileRoutes } from './profiles/routes.js';
import { attachRealtime, type RealtimeHub } from './realtime/index.js';
import type { WorldRoomTiming } from './realtime/world-room.js';
import { registerRoomRoutes } from './rooms/routes.js';
import { RoomService } from './rooms/service.js';
import { registerSettingsRoutes } from './settings/routes.js';
import { createVoiceService, type VoiceService } from './voice/livekit.js';

export interface BuildAppOptions {
  config: AppConfig;
  db: Database;
  mailer: Mailer;
  /**
   * Attach the Colyseus realtime server and the room endpoints (one per process).
   * Default: false.
   */
  realtime?: boolean;
  /** Overrides room timings (tests use short reconnection and dispose windows). */
  roomTiming?: Partial<WorldRoomTiming>;
  /** Overrides the LiveKit service (tests). Default: built from config.livekit. */
  voice?: VoiceService;
  logger?: FastifyServerOptions['logger'];
}

export interface App {
  server: FastifyInstance;
  sessions: SessionService;
  background: BackgroundTasks;
  rooms: RoomService;
  /** Present when `realtime` is enabled. */
  hub: RealtimeHub | undefined;
}

export async function buildApp(options: BuildAppOptions): Promise<App> {
  const { config, db, mailer } = options;

  const server = Fastify({
    logger: options.logger ?? {
      level: config.logLevel,
      redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
    },
    trustProxy: config.trustProxy,
    bodyLimit: 16 * 1024,
  });

  // JSON bodies only: removing the text/plain parser means a cross-site HTML form
  // (which can only send urlencoded, multipart or text/plain) always gets a 415.
  server.removeContentTypeParser('text/plain');

  const background = new BackgroundTasks(server.log);
  const sessions = new SessionService(db);
  const hasher = new PasswordHasher(config.argon2);
  const auth = new AuthService({ db, config, mailer, hasher, sessions, background });
  const rooms = new RoomService(db, hasher);
  const voice = options.voice ?? (config.livekit ? createVoiceService(config.livekit) : undefined);
  // Shared rate-limit counters across processes; in-memory when Redis is not configured.
  const redis = config.redis.url
    ? new Redis(config.redis.url, { maxRetriesPerRequest: 2, lazyConnect: false })
    : undefined;

  registerErrorHandling(server);
  registerCsrfProtection(server, config.allowedOrigins);
  await server.register(fastifyCookie);
  await server.register(fastifyRateLimit, {
    global: false,
    ...(redis ? { redis, nameSpace: `${config.redis.keyPrefix}rl:` } : {}),
    errorResponseBuilder: (_request, context) =>
      new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.', {
        retryAfterSeconds: Math.max(1, Math.ceil(context.ttl / 1000)),
      }),
  });
  registerSessionLoader(server, config, sessions);

  server.get('/health', () => ({ ok: true }));
  registerAuthRoutes(server, { config, auth, sessions });
  registerProfileRoutes(server, { db });
  registerSettingsRoutes(server, { db });

  let hub: RealtimeHub | undefined;
  if (options.realtime) {
    hub = await attachRealtime(server, {
      config,
      sessions,
      rooms,
      voice,
      ...(options.roomTiming ? { timing: options.roomTiming } : {}),
    });
    registerRoomRoutes(server, { config, rooms, hub, voice });
  }

  server.addHook('onClose', async () => {
    await background.idle();
    await redis?.quit();
  });

  return { server, sessions, background, rooms, hub };
}

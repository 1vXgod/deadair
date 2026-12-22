import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { SessionService, AuthenticatedSession } from '../auth/sessions.js';
import type { AppConfig } from '../config.js';
import { unauthenticated } from '../errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** The signed-in session, or null for anonymous requests. */
    auth: AuthenticatedSession | null;
  }
}

export function setSessionCookie(
  reply: FastifyReply,
  config: AppConfig,
  token: string,
  expiresAt: Date,
): void {
  reply.setCookie(config.cookie.name, token, {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(config.cookie.name, {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: 'lax',
    path: '/',
  });
}

/** Resolves the session cookie on every request into `request.auth`. */
export function registerSessionLoader(
  app: FastifyInstance,
  config: AppConfig,
  sessions: SessionService,
): void {
  app.decorateRequest('auth', null);
  app.addHook('preHandler', async (request, reply) => {
    const token = request.cookies[config.cookie.name];
    if (!token) return;
    const auth = await sessions.validate(token);
    if (!auth) {
      clearSessionCookie(reply, config);
      return;
    }
    request.auth = auth;
    if (auth.refreshed) setSessionCookie(reply, config, token, auth.expiresAt);
  });
}

export function requireAuth(request: FastifyRequest): AuthenticatedSession {
  if (!request.auth) throw unauthenticated();
  return request.auth;
}

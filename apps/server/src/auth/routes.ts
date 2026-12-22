import {
  forgotPasswordSchema,
  inviteRegisterSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  type AuthResponse,
  type OkResponse,
  type SignupResponse,
} from '@deadair/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppConfig, RateLimitRule } from '../config.js';
import { parseBody } from '../http/validation.js';
import { clearSessionCookie, requireAuth, setSessionCookie } from '../http/session.js';
import type { AuthService, ClientMeta } from './service.js';
import type { SessionService } from './sessions.js';
import { toAuthUser } from './service.js';

const meta = (request: FastifyRequest): ClientMeta => ({
  userAgent: request.headers['user-agent'],
  ip: request.ip,
});

const limit = (rule: RateLimitRule) => ({ rateLimit: rule });

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: { config: AppConfig; auth: AuthService; sessions: SessionService },
): void {
  const { config, auth, sessions } = deps;
  const ok: OkResponse = { ok: true };
  const invite = config.inviteCode !== null;

  app.get('/auth/signup', () => ({ invite }) satisfies SignupResponse);

  app.post(
    '/auth/register',
    { config: limit(config.rateLimits.register) },
    async (request, reply) => {
      const data = parseBody(invite ? inviteRegisterSchema : registerSchema, request.body);
      if (request.auth) await sessions.delete(request.auth.sessionId);
      const result = await ('inviteCode' in data
        ? auth.registerInvited(data, meta(request))
        : auth.register(data, meta(request)));
      setSessionCookie(reply, config, result.session.token, result.session.expiresAt);
      return reply.status(201).send({ user: result.user } satisfies AuthResponse);
    },
  );

  app.post('/auth/login', { config: limit(config.rateLimits.login) }, async (request, reply) => {
    const { identifier, password } = parseBody(loginSchema, request.body);
    const result = await auth.login(identifier, password, meta(request));
    // Never keep a pre-existing session alive across a login (session fixation).
    if (request.auth) await sessions.delete(request.auth.sessionId);
    setSessionCookie(reply, config, result.session.token, result.session.expiresAt);
    return { user: result.user } satisfies AuthResponse;
  });

  app.post('/auth/logout', async (request, reply) => {
    if (request.auth) await sessions.delete(request.auth.sessionId);
    clearSessionCookie(reply, config);
    return reply.status(204).send();
  });

  app.get('/auth/me', (request) => {
    const { user } = requireAuth(request);
    return { user: toAuthUser(user) } satisfies AuthResponse;
  });

  // Everything below needs an email address, which invited players don't have.
  if (invite) return;

  app.post('/auth/verify-email', async (request) => {
    const { token } = parseBody(verifyEmailSchema, request.body);
    await auth.verifyEmail(token);
    return ok;
  });

  app.post(
    '/auth/resend-verification',
    { config: limit(config.rateLimits.resendVerification) },
    async (request, reply) => {
      const { user } = requireAuth(request);
      await auth.resendVerification(user);
      return reply.status(202).send(ok);
    },
  );

  app.post(
    '/auth/forgot-password',
    { config: limit(config.rateLimits.forgotPassword) },
    async (request, reply) => {
      const { email } = parseBody(forgotPasswordSchema, request.body);
      auth.requestPasswordReset(email);
      // Identical response whether or not the email belongs to an account.
      return reply.status(202).send(ok);
    },
  );

  app.post('/auth/reset-password', async (request) => {
    const { token, password } = parseBody(resetPasswordSchema, request.body);
    await auth.resetPassword(token, password, request.auth?.sessionId);
    return ok;
  });
}

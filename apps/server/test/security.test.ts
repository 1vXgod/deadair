import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestContext,
  registerUser,
  request,
  uniqueUser,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext({
    config: {
      rateLimits: {
        login: { max: 3, timeWindow: 60_000 },
        register: { max: 2, timeWindow: 60_000 },
        forgotPassword: { max: 2, timeWindow: 60_000 },
        resendVerification: { max: 1, timeWindow: 60_000 },
        roomJoin: { max: 100, timeWindow: 60_000 },
      },
    },
  });
});

afterAll(async () => {
  await ctx?.close();
});

describe('rate limiting', () => {
  it('limits login attempts per IP and reports when to retry', async () => {
    const attempt = () =>
      request(ctx.server, 'POST', '/auth/login', {
        identifier: 'x@example.com',
        password: 'nope1234',
      });
    for (let i = 0; i < 3; i++) expect((await attempt()).statusCode).toBe(401);
    const blocked = await attempt();
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect(
      blocked.json<{ error: { retryAfterSeconds: number } }>().error.retryAfterSeconds,
    ).toBeGreaterThan(0);
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('limits registrations', async () => {
    const statuses = [];
    for (let i = 0; i < 3; i++) {
      statuses.push(
        (await request(ctx.server, 'POST', '/auth/register', uniqueUser(`rl${i}`))).statusCode,
      );
    }
    expect(statuses).toEqual([201, 201, 429]);
  });

  it('limits forgot-password requests', async () => {
    const send = () =>
      request(ctx.server, 'POST', '/auth/forgot-password', { email: 'a@example.com' });
    expect((await send()).statusCode).toBe(202);
    expect((await send()).statusCode).toBe(202);
    expect((await send()).statusCode).toBe(429);
  });

  it('limits verification resends', async () => {
    // Registration is rate limited in this context, so create the user through the DB-backed helper context.
    const other = await createTestContext();
    try {
      const account = await registerUser(other, uniqueUser('rs'));
      const limited = await createTestContextSharingDb(other);
      const send = () =>
        request(limited, 'POST', '/auth/resend-verification', undefined, {
          cookie: account.cookie,
        });
      expect((await send()).statusCode).toBe(202);
      expect((await send()).statusCode).toBe(429);
      await limited.close();
    } finally {
      await other.close();
    }
  });
});

/** A second app instance on the same database, with the strict limits of this file. */
async function createTestContextSharingDb(source: TestContext) {
  const { buildApp } = await import('../src/app.js');
  const app = await buildApp({
    config: { ...source.config, rateLimits: ctx.config.rateLimits },
    db: source.db,
    mailer: source.mailer,
    logger: false,
  });
  await app.server.ready();
  return app.server;
}

describe('CSRF protection (Origin check)', () => {
  it('rejects state-changing requests from a foreign origin', async () => {
    const response = await request(
      ctx.server,
      'POST',
      '/auth/forgot-password',
      { email: 'a@example.com' },
      { origin: 'https://evil.example' },
    );
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'CSRF_REJECTED' } });
  });

  it('rejects state-changing requests without Origin or Referer', async () => {
    const response = await request(ctx.server, 'POST', '/auth/logout', undefined, { origin: null });
    expect(response.statusCode).toBe(403);
  });

  it('rejects a cookie-authenticated PATCH from another site even with a valid session', async () => {
    const other = await createTestContext();
    try {
      const account = await registerUser(other, uniqueUser('csrf'));
      const response = await request(
        other.server,
        'PATCH',
        '/profiles/me',
        { bio: 'pwned' },
        { cookie: account.cookie, origin: 'https://evil.example' },
      );
      expect(response.statusCode).toBe(403);
      const profile = await request(other.server, 'GET', '/profiles/me', undefined, {
        cookie: account.cookie,
        origin: 'https://evil.example',
      });
      // Reads are allowed (and harmless: CORS stops the other site from reading them).
      expect(profile.json()).toMatchObject({ profile: { bio: '' } });
    } finally {
      await other.close();
    }
  });

  it('accepts a matching Referer when Origin is absent', async () => {
    const response = await request(ctx.server, 'POST', '/auth/logout', undefined, {
      origin: null,
      headers: { referer: 'http://localhost:5273/settings' },
    });
    expect(response.statusCode).toBe(204);
  });

  it('rejects non-JSON bodies (what a cross-site HTML form could send)', async () => {
    const response = await request(ctx.server, 'POST', '/auth/verify-email', 'token=abc', {
      headers: { 'content-type': 'text/plain' },
    });
    expect(response.statusCode).toBe(415);
    expect(response.json()).toMatchObject({ error: { code: 'UNSUPPORTED_MEDIA_TYPE' } });
  });
});

describe('error shape', () => {
  it('returns JSON errors for unknown routes and malformed JSON', async () => {
    const missing = await request(ctx.server, 'GET', '/nope');
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });

    const malformed = await request(ctx.server, 'POST', '/auth/verify-email', '{"token":');
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toMatchObject({ error: { code: 'BAD_REQUEST' } });
  });
});

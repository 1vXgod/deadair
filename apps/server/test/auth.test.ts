import {
  emailVerificationTokens,
  passwordResetTokens,
  profiles,
  sessions,
  users,
} from '@deadair/db';
import { OJRO_STARTING_BALANCE, SESSION_TTL_MS } from '@deadair/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/auth/tokens.js';
import {
  createTestContext,
  registerUser,
  request,
  sessionCookieFrom,
  tokenFromEmail,
  uniqueUser,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await ctx?.close();
});

beforeEach(() => {
  ctx.mailer.clear();
});

const me = (cookie?: string) => request(ctx.server, 'GET', '/auth/me', undefined, { cookie });

describe('POST /auth/register', () => {
  it('creates the account, profile and settings, signs the user in and sends a verification email', async () => {
    const input = uniqueUser('reg');
    const response = await request(ctx.server, 'POST', '/auth/register', {
      ...input,
      email: `  ${input.email.toUpperCase()} `,
    });

    expect(response.statusCode).toBe(201);
    const { user } = response.json<{ user: Record<string, unknown> }>();
    expect(user).toMatchObject({
      email: input.email,
      username: input.username,
      emailVerified: false,
      emailVerifiedAt: null,
    });
    expect(JSON.stringify(response.json())).not.toMatch(/password|hash/i);

    const cookie = response.cookies.find((c) => c.name === ctx.config.cookie.name);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(cookie?.secure).toBeFalsy();
    expect(cookie?.expires!.getTime()).toBeGreaterThan(Date.now() + SESSION_TTL_MS - 60_000);

    const [row] = await ctx.db.select().from(users).where(eq(users.email, input.email));
    expect(row!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row!.passwordHash).not.toContain(input.password);
    const [profile] = await ctx.db.select().from(profiles).where(eq(profiles.userId, row!.id));
    expect(profile).toMatchObject({
      displayName: input.username,
      ojroBalance: OJRO_STARTING_BALANCE,
    });

    // The raw session token is never stored: only its SHA-256 hash.
    const token = cookie!.value;
    const [session] = await ctx.db.select().from(sessions).where(eq(sessions.userId, row!.id));
    expect(session!.id).toBe(hashToken(token));
    expect(session!.id).not.toBe(token);

    const verifyToken = await tokenFromEmail(ctx, input.email, '/verify-email');
    expect(verifyToken).toHaveLength(43);
    const [stored] = await ctx.db
      .select()
      .from(emailVerificationTokens)
      .where(eq(emailVerificationTokens.userId, row!.id));
    expect(stored!.tokenHash).toBe(hashToken(verifyToken));
    expect(stored!.expiresAt.getTime() - Date.now()).toBeGreaterThan(23 * 3600_000);
  });

  it('rejects invalid input with per-field validation messages', async () => {
    const response = await request(ctx.server, 'POST', '/auth/register', {
      email: 'nope',
      username: '1x',
      password: 'short',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        fields: {
          email: 'email.invalid',
          username: 'username.tooShort',
          password: 'password.tooShort',
        },
      },
    });
  });

  it('rejects a duplicate email (case-insensitive) and a duplicate username (case-insensitive)', async () => {
    const existing = await registerUser(ctx, uniqueUser('dup'));

    const sameEmail = await request(ctx.server, 'POST', '/auth/register', {
      ...uniqueUser('dup'),
      email: existing.email.toUpperCase(),
    });
    expect(sameEmail.statusCode).toBe(409);
    expect(sameEmail.json()).toMatchObject({
      error: { code: 'DUPLICATE_ACCOUNT', fields: { email: 'email.taken' } },
    });

    const sameUsername = await request(ctx.server, 'POST', '/auth/register', {
      ...uniqueUser('dup'),
      username: existing.username.toUpperCase(),
    });
    expect(sameUsername.statusCode).toBe(409);
    expect(sameUsername.json()).toMatchObject({
      error: { code: 'DUPLICATE_ACCOUNT', fields: { username: 'username.taken' } },
    });

    const both = await request(ctx.server, 'POST', '/auth/register', {
      email: existing.email,
      username: existing.username.toLowerCase(),
      password: existing.password,
    });
    expect(both.json()).toMatchObject({
      error: { fields: { email: 'email.taken', username: 'username.taken' } },
    });
  });

  it('allows exactly one of many concurrent registrations with the same email', async () => {
    const email = uniqueUser('race').email;
    const attempts = Array.from({ length: 8 }, (_, i) =>
      request(ctx.server, 'POST', '/auth/register', {
        ...uniqueUser(`race${i}`),
        email,
      }),
    );
    const responses = await Promise.all(attempts);
    const statuses = responses.map((r) => r.statusCode).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409, 409, 409]);
    for (const r of responses.filter((r) => r.statusCode === 409)) {
      expect(r.json()).toMatchObject({
        error: { code: 'DUPLICATE_ACCOUNT', fields: { email: 'email.taken' } },
      });
    }
    const rows = await ctx.db.select().from(users).where(eq(users.email, email));
    expect(rows).toHaveLength(1);
  });

  it('allows exactly one of many concurrent registrations with the same username in different cases', async () => {
    const base = uniqueUser('Case').username;
    const variants = [base, base.toUpperCase(), base.toLowerCase(), base, base.toUpperCase()];
    const responses = await Promise.all(
      variants.map((username, i) =>
        request(ctx.server, 'POST', '/auth/register', { ...uniqueUser(`c${i}`), username }),
      ),
    );
    expect(responses.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(responses.filter((r) => r.statusCode === 409)).toHaveLength(4);
    const rows = await ctx.db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.username})`, base.toLowerCase()));
    expect(rows).toHaveLength(1);
  });
});

describe('login, me and logout', () => {
  it('logs in with email or username (any case) and returns the user', async () => {
    const account = await registerUser(ctx, uniqueUser('login'));

    for (const identifier of [account.email.toUpperCase(), account.username.toLowerCase()]) {
      const response = await request(ctx.server, 'POST', '/auth/login', {
        identifier,
        password: account.password,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        user: { id: account.user.id, emailVerified: false },
      });
      const cookie = sessionCookieFrom(response, ctx.config.cookie.name);
      expect(cookie).toBeDefined();
      const meResponse = await me(cookie);
      expect(meResponse.statusCode).toBe(200);
      expect(meResponse.json()).toMatchObject({ user: { username: account.username } });
    }
  });

  it('rejects a wrong password and an unknown account with the same error', async () => {
    const account = await registerUser(ctx, uniqueUser('wrong'));
    const wrong = await request(ctx.server, 'POST', '/auth/login', {
      identifier: account.email,
      password: 'not the password',
    });
    const unknown = await request(ctx.server, 'POST', '/auth/login', {
      identifier: 'nobody@example.com',
      password: 'whatever123',
    });
    for (const response of [wrong, unknown]) {
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        error: { code: 'INVALID_CREDENTIALS', message: 'Wrong email/username or password.' },
      });
      expect(sessionCookieFrom(response, ctx.config.cookie.name)).toBeUndefined();
    }
  });

  it('replaces an existing session on login (no session fixation)', async () => {
    const account = await registerUser(ctx, uniqueUser('fix'));
    const response = await request(
      ctx.server,
      'POST',
      '/auth/login',
      { identifier: account.email, password: account.password },
      { cookie: account.cookie },
    );
    const newCookie = sessionCookieFrom(response, ctx.config.cookie.name);
    expect(newCookie).not.toBe(account.cookie);
    expect((await me(account.cookie)).statusCode).toBe(401);
    expect((await me(newCookie)).statusCode).toBe(200);
  });

  it('returns 401 from /auth/me without a valid session', async () => {
    expect((await me()).statusCode).toBe(401);
    const bogus = await me(`${ctx.config.cookie.name}=${'x'.repeat(43)}`);
    expect(bogus.statusCode).toBe(401);
    expect(bogus.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
  });

  it('logout deletes the session row and clears the cookie', async () => {
    const account = await registerUser(ctx, uniqueUser('out'));
    const token = account.cookie.split('=')[1]!;
    const response = await request(ctx.server, 'POST', '/auth/logout', undefined, {
      cookie: account.cookie,
    });
    expect(response.statusCode).toBe(204);
    const cleared = response.cookies.find((c) => c.name === ctx.config.cookie.name);
    expect(cleared?.value).toBe('');
    const rows = await ctx.db
      .select()
      .from(sessions)
      .where(eq(sessions.id, hashToken(token)));
    expect(rows).toHaveLength(0);
    expect((await me(account.cookie)).statusCode).toBe(401);
  });
});

describe('session expiry', () => {
  it('rejects and deletes an expired session', async () => {
    const account = await registerUser(ctx, uniqueUser('exp'));
    const id = hashToken(account.cookie.split('=')[1]!);
    await ctx.db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.id, id));

    const response = await me(account.cookie);
    expect(response.statusCode).toBe(401);
    expect(await ctx.db.select().from(sessions).where(eq(sessions.id, id))).toHaveLength(0);
  });

  it('slides the 30-day expiry forward on activity (rolling sessions)', async () => {
    const account = await registerUser(ctx, uniqueUser('roll'));
    const id = hashToken(account.cookie.split('=')[1]!);
    const soon = new Date(Date.now() + 60_000);
    await ctx.db
      .update(sessions)
      .set({ expiresAt: soon, lastSeenAt: new Date(Date.now() - 3600_000) })
      .where(eq(sessions.id, id));

    const response = await me(account.cookie);
    expect(response.statusCode).toBe(200);
    const [row] = await ctx.db.select().from(sessions).where(eq(sessions.id, id));
    expect(row!.expiresAt.getTime()).toBeGreaterThan(Date.now() + SESSION_TTL_MS - 60_000);
    const refreshed = response.cookies.find((c) => c.name === ctx.config.cookie.name);
    expect(refreshed?.expires!.getTime()).toBeGreaterThan(Date.now() + SESSION_TTL_MS - 60_000);
  });
});

describe('email verification', () => {
  it('verifies with a valid token, and the token cannot be reused', async () => {
    const account = await registerUser(ctx, uniqueUser('ver'));
    const token = await tokenFromEmail(ctx, account.email, '/verify-email');

    const first = await request(ctx.server, 'POST', '/auth/verify-email', { token });
    expect(first.statusCode).toBe(200);
    expect((await me(account.cookie)).json()).toMatchObject({ user: { emailVerified: true } });

    const second = await request(ctx.server, 'POST', '/auth/verify-email', { token });
    expect(second.statusCode).toBe(400);
    expect(second.json()).toMatchObject({ error: { code: 'TOKEN_USED' } });
  });

  it('rejects an expired token', async () => {
    const account = await registerUser(ctx, uniqueUser('vexp'));
    const token = await tokenFromEmail(ctx, account.email, '/verify-email');
    await ctx.db
      .update(emailVerificationTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(emailVerificationTokens.tokenHash, hashToken(token)));

    const response = await request(ctx.server, 'POST', '/auth/verify-email', { token });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'TOKEN_EXPIRED' } });
    expect((await me(account.cookie)).json()).toMatchObject({ user: { emailVerified: false } });
  });

  it('rejects unknown and malformed tokens', async () => {
    const unknown = await request(ctx.server, 'POST', '/auth/verify-email', {
      token: 'a'.repeat(43),
    });
    expect(unknown.json()).toMatchObject({ error: { code: 'TOKEN_INVALID' } });
    const malformed = await request(ctx.server, 'POST', '/auth/verify-email', { token: 'abc' });
    expect(malformed.json()).toMatchObject({
      error: { code: 'VALIDATION_ERROR', fields: { token: 'token.invalid' } },
    });
  });

  it('resend issues a new link and invalidates the previous one', async () => {
    const account = await registerUser(ctx, uniqueUser('res'));
    const oldToken = await tokenFromEmail(ctx, account.email, '/verify-email');

    const response = await request(ctx.server, 'POST', '/auth/resend-verification', undefined, {
      cookie: account.cookie,
    });
    expect(response.statusCode).toBe(202);
    const newToken = await tokenFromEmail(ctx, account.email, '/verify-email');
    expect(newToken).not.toBe(oldToken);

    const old = await request(ctx.server, 'POST', '/auth/verify-email', { token: oldToken });
    expect(old.json()).toMatchObject({ error: { code: 'TOKEN_INVALID' } });
    const fresh = await request(ctx.server, 'POST', '/auth/verify-email', { token: newToken });
    expect(fresh.statusCode).toBe(200);

    const again = await request(ctx.server, 'POST', '/auth/resend-verification', undefined, {
      cookie: account.cookie,
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: { code: 'ALREADY_VERIFIED' } });
  });

  it('resend requires a session', async () => {
    const response = await request(ctx.server, 'POST', '/auth/resend-verification');
    expect(response.statusCode).toBe(401);
  });
});

describe('forgot and reset password', () => {
  it('responds identically whether or not the email exists, and only emails real accounts', async () => {
    const account = await registerUser(ctx, uniqueUser('forgot'));
    await ctx.app.background.idle();
    ctx.mailer.clear();

    const known = await request(ctx.server, 'POST', '/auth/forgot-password', {
      email: account.email.toUpperCase(),
    });
    const unknown = await request(ctx.server, 'POST', '/auth/forgot-password', {
      email: 'ghost@example.com',
    });
    expect(known.statusCode).toBe(202);
    expect(unknown.statusCode).toBe(202);
    expect(known.body).toBe(unknown.body);

    await ctx.app.background.idle();
    expect(ctx.mailer.messages.map((m) => m.to)).toEqual([account.email]);
    expect(ctx.mailer.messages[0]!.text).toContain('/reset-password?token=');
  });

  it('resets the password with a single-use token and signs out all other sessions', async () => {
    const account = await registerUser(ctx, uniqueUser('reset'));
    const otherLogin = await request(ctx.server, 'POST', '/auth/login', {
      identifier: account.email,
      password: account.password,
    });
    const otherCookie = sessionCookieFrom(otherLogin, ctx.config.cookie.name);
    expect((await me(otherCookie)).statusCode).toBe(200);

    await request(ctx.server, 'POST', '/auth/forgot-password', { email: account.email });
    const token = await tokenFromEmail(ctx, account.email, '/reset-password');
    const [stored] = await ctx.db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, hashToken(token)));
    expect(stored!.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(3600_000);

    const newPassword = 'a brand new passphrase';
    const reset = await request(ctx.server, 'POST', '/auth/reset-password', {
      token,
      password: newPassword,
    });
    expect(reset.statusCode).toBe(200);

    // Every existing session is gone.
    expect((await me(account.cookie)).statusCode).toBe(401);
    expect((await me(otherCookie)).statusCode).toBe(401);

    // Single use.
    const reuse = await request(ctx.server, 'POST', '/auth/reset-password', {
      token,
      password: 'yet another password',
    });
    expect(reuse.json()).toMatchObject({ error: { code: 'TOKEN_USED' } });

    // Old password no longer works, the new one does, and the email is now verified.
    const oldLogin = await request(ctx.server, 'POST', '/auth/login', {
      identifier: account.email,
      password: account.password,
    });
    expect(oldLogin.statusCode).toBe(401);
    const newLogin = await request(ctx.server, 'POST', '/auth/login', {
      identifier: account.email,
      password: newPassword,
    });
    expect(newLogin.statusCode).toBe(200);
    expect(newLogin.json()).toMatchObject({ user: { emailVerified: true } });
  });

  it('keeps the current session when the reset comes from a signed-in browser of the same user', async () => {
    const account = await registerUser(ctx, uniqueUser('keep'));
    const second = await request(ctx.server, 'POST', '/auth/login', {
      identifier: account.email,
      password: account.password,
    });
    const secondCookie = sessionCookieFrom(second, ctx.config.cookie.name);

    await request(ctx.server, 'POST', '/auth/forgot-password', { email: account.email });
    const token = await tokenFromEmail(ctx, account.email, '/reset-password');
    const reset = await request(
      ctx.server,
      'POST',
      '/auth/reset-password',
      { token, password: 'fresh password 123' },
      { cookie: account.cookie },
    );
    expect(reset.statusCode).toBe(200);
    expect((await me(account.cookie)).statusCode).toBe(200);
    expect((await me(secondCookie)).statusCode).toBe(401);
  });

  it('rejects an expired reset token, and a new request invalidates older links', async () => {
    const account = await registerUser(ctx, uniqueUser('rexp'));
    await request(ctx.server, 'POST', '/auth/forgot-password', { email: account.email });
    const first = await tokenFromEmail(ctx, account.email, '/reset-password');
    await request(ctx.server, 'POST', '/auth/forgot-password', { email: account.email });
    const second = await tokenFromEmail(ctx, account.email, '/reset-password');

    const stale = await request(ctx.server, 'POST', '/auth/reset-password', {
      token: first,
      password: 'irrelevant pass',
    });
    expect(stale.json()).toMatchObject({ error: { code: 'TOKEN_INVALID' } });

    await ctx.db
      .update(passwordResetTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(passwordResetTokens.tokenHash, hashToken(second)));
    const expired = await request(ctx.server, 'POST', '/auth/reset-password', {
      token: second,
      password: 'irrelevant pass',
    });
    expect(expired.json()).toMatchObject({ error: { code: 'TOKEN_EXPIRED' } });
  });
});

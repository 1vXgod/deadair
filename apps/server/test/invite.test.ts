import { emailVerificationTokens, users } from '@deadair/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_RATE_LIMITS, testConfig } from './helpers.js';
import {
  createTestContext,
  request,
  sessionCookieFrom,
  uniqueUser,
  type TestContext,
} from './helpers.js';

const CODE = 'K7QM4XWD';
let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext({ config: { inviteCode: CODE }, realtime: true });
});
afterAll(async () => {
  await ctx?.close();
});

function invited(prefix: string, inviteCode: unknown = 'k7qm-4xwd') {
  const { username, password } = uniqueUser(prefix);
  return { inviteCode, username, password };
}
const signUp = (body: unknown) => request(ctx.server, 'POST', '/auth/register', body);

describe('a server for invited players', () => {
  it('says that it wants a code; others want an email address', async () => {
    const ours = await request(ctx.server, 'GET', '/auth/signup');
    expect(ours.json()).toEqual({ invite: true });
    const other = await createTestContext();
    const theirs = await request(other.server, 'GET', '/auth/signup');
    expect(theirs.json()).toEqual({ invite: false });
    await other.close();
  });

  it('creates an account that can play at once, and sends no email', async () => {
    const input = invited('inv');
    const response = await signUp(input);
    expect(response.statusCode).toBe(201);
    const { user } = response.json<{ user: { id: string; emailVerified: boolean } }>();
    expect(user.emailVerified).toBe(true);

    const cookie = sessionCookieFrom(response, ctx.config.cookie.name);
    const room = { name: 'Playtest', visibility: 'private', capacity: 8 };
    const created = await request(ctx.server, 'POST', '/rooms', room, { cookie });
    expect(created.statusCode).toBe(201);

    await ctx.app.background.idle();
    expect(ctx.mailer.messages).toHaveLength(0);
    const tokens = await ctx.db
      .select()
      .from(emailVerificationTokens)
      .where(eq(emailVerificationTokens.userId, user.id));
    expect(tokens).toHaveLength(0);
    // Nobody can ever receive mail at such an address.
    const [row] = await ctx.db.select().from(users).where(eq(users.id, user.id));
    expect(row!.email).toBe(`${input.username.toLowerCase()}@invited.invalid`);
  });

  it('logs invited players in with their name', async () => {
    const input = invited('log');
    await signUp(input);
    const { username, password } = input;
    const login = (secret: string) =>
      request(ctx.server, 'POST', '/auth/login', { identifier: username, password: secret });
    expect((await login(password)).statusCode).toBe(200);
    expect((await login('not the password')).statusCode).toBe(401);
  });

  it('refuses a wrong or missing code, before it says anything about the name', async () => {
    const taken = invited('taken');
    await signUp(taken);
    for (const inviteCode of ['K7QM4XWE', 'K7QM', 'x'.repeat(64)]) {
      const response = await signUp({ ...taken, inviteCode });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: 'VALIDATION_ERROR', fields: { inviteCode: 'invite.wrong' } },
      });
      expect(response.body).not.toContain('taken');
    }
    const { inviteCode: _, ...without } = taken;
    expect((await signUp(without)).json()).toMatchObject({
      error: { fields: { inviteCode: 'invite.required' } },
    });
    // With the right code it does.
    expect((await signUp(taken)).json()).toMatchObject({
      error: { code: 'DUPLICATE_ACCOUNT', fields: { username: 'username.taken' } },
    });
  });

  it('has no way in with an email address', async () => {
    expect((await signUp(uniqueUser('mail'))).statusCode).toBe(400);
    for (const path of [
      '/auth/verify-email',
      '/auth/resend-verification',
      '/auth/forgot-password',
      '/auth/reset-password',
    ]) {
      const response = await request(ctx.server, 'POST', path, { email: 'someone@example.com' });
      expect(response.statusCode, path).toBe(404);
    }
  });

  it('does not know the demo accounts', async () => {
    for (const identifier of ['Demo', 'Mira', 'demo@deadair.local']) {
      const login = { identifier, password: 'deadair-demo' };
      expect((await request(ctx.server, 'POST', '/auth/login', login)).statusCode).toBe(401);
    }
  });
});

describe('guessing the code', () => {
  it('runs into the limit for signing up, each address on its own', async () => {
    const { rateLimits } = testConfig();
    const strict = await createTestContext({
      config: {
        inviteCode: CODE,
        trustProxy: '127.0.0.1',
        rateLimits: { ...rateLimits, register: DEFAULT_RATE_LIMITS.register },
      },
    });
    const attempt = (ip: string, body: unknown) =>
      request(strict.server, 'POST', '/auth/register', body, {
        headers: { 'x-forwarded-for': ip },
      });
    for (let i = 0; i < DEFAULT_RATE_LIMITS.register.max; i++) {
      expect((await attempt('203.0.113.7', invited('no', 'WRONGCODE'))).statusCode).toBe(400);
    }
    expect((await attempt('203.0.113.7', invited('no'))).statusCode).toBe(429);
    expect((await attempt('203.0.113.8', invited('yes'))).statusCode).toBe(201);
    await strict.close();
  });
});

import { profiles } from '@deadair/db';
import { DEFAULT_SETTINGS, OJRO_STARTING_BALANCE } from '@deadair/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestContext,
  registerUser,
  request,
  uniqueUser,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let account: Awaited<ReturnType<typeof registerUser>>;

beforeAll(async () => {
  ctx = await createTestContext();
  account = await registerUser(ctx, uniqueUser('prof'));
});

afterAll(async () => {
  await ctx?.close();
});

const get = (url: string, cookie = account.cookie) =>
  request(ctx.server, 'GET', url, undefined, { cookie });
const patch = (url: string, body: unknown, cookie = account.cookie) =>
  request(ctx.server, 'PATCH', url, body, { cookie });

async function balanceInDb() {
  const [row] = await ctx.db.select().from(profiles).where(eq(profiles.userId, account.user.id));
  return row!.ojroBalance;
}

describe('profiles', () => {
  it('GET /profiles/me returns the own profile with the starting OJRO balance', async () => {
    const response = await get('/profiles/me');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      profile: {
        username: account.username,
        displayName: account.username,
        bio: '',
        avatarConfig: {},
        ojroBalance: OJRO_STARTING_BALANCE,
      },
    });
  });

  it('PATCH /profiles/me updates display name and bio (normalized)', async () => {
    const response = await patch('/profiles/me', {
      displayName: '  Arbër   Çeku ',
      bio: 'Darts\r\nand poker',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      profile: { displayName: 'Arbër Çeku', bio: 'Darts\nand poker' },
    });
    expect((await get('/profiles/me')).json()).toMatchObject({
      profile: { displayName: 'Arbër Çeku' },
    });
  });

  it('PATCH /profiles/me validates fields', async () => {
    const response = await patch('/profiles/me', { displayName: '', bio: 'x'.repeat(301) });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        fields: { displayName: 'displayName.required', bio: 'bio.tooLong' },
      },
    });
  });

  it.each([
    { ojroBalance: 999_999_999 },
    { ojro_balance: 999_999_999 },
    { displayName: 'Rich', ojroBalance: 5_000_000 },
    { profile: { ojroBalance: 1 } },
  ])('never lets the client change ojro_balance: %j', async (body) => {
    const before = await balanceInDb();
    const response = await patch('/profiles/me', body);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    expect(await balanceInDb()).toBe(before);
  });

  it('no endpoint accepts a balance: settings and register reject it too', async () => {
    const before = await balanceInDb();
    const settings = await patch('/settings', { ojroBalance: 1_000_000 });
    expect(settings.statusCode).toBe(400);
    const register = await request(ctx.server, 'POST', '/auth/register', {
      ...uniqueUser('rich'),
      ojroBalance: 1_000_000,
    });
    expect(register.statusCode).toBe(400);
    expect(await balanceInDb()).toBe(before);
  });

  it('GET /profiles/:username returns only public fields, case-insensitively', async () => {
    const viewer = await registerUser(ctx, uniqueUser('view'));
    const response = await get(`/profiles/${account.username.toUpperCase()}`, viewer.cookie);
    expect(response.statusCode).toBe(200);
    const { profile } = response.json<{ profile: Record<string, unknown> }>();
    expect(Object.keys(profile).sort()).toEqual([
      'avatarConfig',
      'bio',
      'displayName',
      'memberSince',
      'username',
    ]);
    expect(profile.username).toBe(account.username);
    expect(response.body).not.toContain(account.email);
    expect(response.body).not.toMatch(/ojro|balance|password/i);
  });

  it('GET /profiles/:username returns 404 for unknown users and requires a session', async () => {
    expect((await get('/profiles/nobody_here')).statusCode).toBe(404);
    expect((await get('/profiles/bad-name!')).statusCode).toBe(404);
    const anonymous = await request(ctx.server, 'GET', `/profiles/${account.username}`);
    expect(anonymous.statusCode).toBe(401);
  });

  it('profile endpoints require a session', async () => {
    expect((await request(ctx.server, 'GET', '/profiles/me')).statusCode).toBe(401);
    expect((await request(ctx.server, 'PATCH', '/profiles/me', { bio: 'x' })).statusCode).toBe(401);
  });
});

describe('settings', () => {
  it('GET /settings returns defaults for a new account', async () => {
    const response = await get('/settings');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ settings: DEFAULT_SETTINGS });
  });

  it('PATCH /settings saves a partial update and returns the full settings', async () => {
    const response = await patch('/settings', {
      graphicsQuality: 'low',
      mouseSensitivity: 1.35,
      motionReduced: true,
      language: 'sq',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      settings: {
        ...DEFAULT_SETTINGS,
        graphicsQuality: 'low',
        mouseSensitivity: 1.35,
        motionReduced: true,
        language: 'sq',
      },
    });
    expect((await get('/settings')).json()).toMatchObject({
      settings: { mouseSensitivity: 1.35, language: 'sq' },
    });
  });

  it('PATCH /settings rejects out-of-range values', async () => {
    const response = await patch('/settings', { masterVolume: 150, graphicsQuality: 'ultra' });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: {
        fields: { masterVolume: 'settings.volume', graphicsQuality: 'settings.graphicsQuality' },
      },
    });
  });

  it('settings require a session', async () => {
    expect((await request(ctx.server, 'GET', '/settings')).statusCode).toBe(401);
  });
});

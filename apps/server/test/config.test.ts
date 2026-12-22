import { describe, expect, it } from 'vitest';
import { DEFAULT_RATE_LIMITS, loadConfig } from '../src/config.js';

const base = { DATABASE_URL: 'postgres://x@localhost/db' };

describe('MIN_PLAYERS', () => {
  it('is three, and only tests can lower it', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'development' }).minPlayers).toBe(3);
    expect(loadConfig({ ...base, NODE_ENV: 'test', MIN_PLAYERS: '1' }).minPlayers).toBe(1);
    const production = { ...base, NODE_ENV: 'production', REDIS_URL: 'redis://localhost' };
    expect(loadConfig(production).minPlayers).toBe(3);
    expect(() => loadConfig({ ...production, MIN_PLAYERS: '1' })).toThrow(/MIN_PLAYERS/);
  });
});

describe('ROUND_SEED', () => {
  it('replays a logged round in development, and never on a public server', () => {
    const development = { ...base, NODE_ENV: 'development' };
    expect(loadConfig(development).roundSeed).toBeNull();
    expect(loadConfig({ ...development, ROUND_SEED: '4294967295' }).roundSeed).toBe(2 ** 32 - 1);
    expect(() => loadConfig({ ...development, ROUND_SEED: '' })).toThrow(/ROUND_SEED/);
    const production = { ...base, NODE_ENV: 'production', REDIS_URL: 'redis://localhost' };
    expect(() => loadConfig({ ...production, ROUND_SEED: '7' })).toThrow(/ROUND_SEED/);
  });
});

describe('an online playtest', () => {
  const playtest = { ...base, NODE_ENV: 'production', SINGLE_PROCESS: 'true' };

  it('runs like production, as one process without Redis', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(/REDIS_URL/);
    expect(() => loadConfig({ ...playtest, SINGLE_PROCESS: 'false' })).toThrow(/REDIS_URL/);
    const config = loadConfig(playtest);
    expect(config).toMatchObject({ env: 'production', minPlayers: 3, roundSeed: null });
    expect(config.redis.url).toBeUndefined();
    expect(config.cookie.secure).toBe(true);
    expect(() => loadConfig({ ...playtest, MIN_PLAYERS: '1' })).toThrow(/MIN_PLAYERS/);
  });

  it('takes an invite code that is long enough, and none by default', () => {
    expect(loadConfig(playtest).inviteCode).toBeNull();
    expect(loadConfig({ ...playtest, INVITE_CODE: '' }).inviteCode).toBeNull();
    expect(loadConfig({ ...playtest, INVITE_CODE: 'k7qm-4xwd' }).inviteCode).toBe('K7QM4XWD');
    expect(() => loadConfig({ ...playtest, INVITE_CODE: 'k7-qm-4x' })).toThrow(/INVITE_CODE/);
  });
});

describe('RATE_LIMIT_MULTIPLIER', () => {
  it('scales every limit in development', () => {
    const config = loadConfig({ ...base, NODE_ENV: 'development', RATE_LIMIT_MULTIPLIER: '50' });
    expect(config.rateLimits.register.max).toBe(DEFAULT_RATE_LIMITS.register.max * 50);
    expect(config.rateLimits.login.timeWindow).toBe(DEFAULT_RATE_LIMITS.login.timeWindow);
  });

  it('defaults to the real limits', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'development' }).rateLimits).toEqual(
      DEFAULT_RATE_LIMITS,
    );
  });

  it('is refused in production', () => {
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        REDIS_URL: 'redis://localhost',
        RATE_LIMIT_MULTIPLIER: '50',
      }),
    ).toThrow(/RATE_LIMIT_MULTIPLIER/);
  });
});

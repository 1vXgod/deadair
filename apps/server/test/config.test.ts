import { describe, expect, it } from 'vitest';
import { DEFAULT_RATE_LIMITS, loadConfig } from '../src/config.js';

const base = { DATABASE_URL: 'postgres://x@localhost/db' };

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

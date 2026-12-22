import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The stack the browser tests run against: its own database and ports, next to (and never
 * touching) the ones used for playing and developing. Mailpit and LiveKit are shared.
 */
const envFile = resolve(import.meta.dirname, '../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const clientPort = Number(process.env.E2E_CLIENT_PORT ?? 5274);
const apiPort = Number(process.env.E2E_API_PORT ?? 3102);

export const CLIENT_URL = `http://localhost:${clientPort}`;
export const API_URL = `http://127.0.0.1:${apiPort}`;
export const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8125';
/** Marks test emails, so that they can be removed from the shared inbox afterwards. */
export const MAIL_SENDER = 'e2e@deadair.local';

function databaseUrl(): string {
  const url = new URL(
    process.env.DATABASE_URL ?? 'postgres://deadair:deadair@localhost:5532/deadair',
  );
  url.pathname = '/deadair_e2e';
  return url.href;
}

export const SERVER_ENV = {
  NODE_ENV: 'development',
  PORT: String(apiPort),
  APP_URL: CLIENT_URL,
  ALLOWED_ORIGINS: CLIENT_URL,
  // `e2e:reset` refuses any database whose name does not end in _e2e.
  DATABASE_URL: databaseUrl(),
  REDIS_KEY_PREFIX: 'deadair-e2e:',
  MAIL_FROM: `DEAD AIR tests <${MAIL_SENDER}>`,
  // Each run registers several accounts from one address.
  RATE_LIMIT_MULTIPLIER: '50',
};

export const CLIENT_ENV = {
  CLIENT_PORT: String(clientPort),
  API_PROXY_TARGET: API_URL,
  // Two Vite servers must not share one dependency cache.
  VITE_CACHE_DIR: 'node_modules/.vite-e2e',
};

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The stack the browser tests run against: its own database and ports, next to (and never
 * touching) the ones used for playing and developing. Mailpit and LiveKit are shared.
 */
const envFile = resolve(import.meta.dirname, '../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

/**
 * `E2E_STACK=1`, `2`…: another complete stack, so that several spec files can run at the same
 * time (`E2E_STACK=1 pnpm test:e2e round` in one terminal, the rest in another).
 */
export const STACK = Number(process.env.E2E_STACK ?? 0);
const clientPort = Number(process.env.E2E_CLIENT_PORT ?? 5274 + STACK);
const apiPort = Number(process.env.E2E_API_PORT ?? 3102 + STACK);

export const CLIENT_URL = `http://localhost:${clientPort}`;
export const API_URL = `http://127.0.0.1:${apiPort}`;
export const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8125';
/** Marks test emails, so that they can be removed from the shared inbox afterwards. */
export const MAIL_SENDER = `e2e${STACK || ''}@deadair.local`;

function databaseUrl(): string {
  const url = new URL(
    process.env.DATABASE_URL ?? 'postgres://deadair:deadair@localhost:5532/deadair',
  );
  url.pathname = STACK ? `/deadair_${STACK}_e2e` : '/deadair_e2e';
  return url.href;
}

export const SERVER_ENV = {
  NODE_ENV: 'development',
  PORT: String(apiPort),
  APP_URL: CLIENT_URL,
  ALLOWED_ORIGINS: CLIENT_URL,
  // `e2e:reset` refuses any database whose name does not end in _e2e.
  DATABASE_URL: databaseUrl(),
  REDIS_KEY_PREFIX: `deadair-e2e${STACK || ''}:`,
  MAIL_FROM: `DEAD AIR tests <${MAIL_SENDER}>`,
  // Each run registers several accounts from one address.
  RATE_LIMIT_MULTIPLIER: '50',
  // Most tests need two players. `E2E_MIN_PLAYERS=3`: the real rule, for `round` and `practice`.
  MIN_PLAYERS: process.env.E2E_MIN_PLAYERS ?? '1',
  // `E2E_SEED=<number>`: the same round every time, to look into a failure.
  ...(process.env.E2E_SEED ? { ROUND_SEED: process.env.E2E_SEED } : {}),
};

export const CLIENT_ENV = {
  CLIENT_PORT: String(clientPort),
  API_PROXY_TARGET: API_URL,
  // Two Vite servers must not share one dependency cache.
  VITE_CACHE_DIR: `node_modules/.vite-e2e${STACK || ''}`,
};

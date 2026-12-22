import { defineConfig, devices } from '@playwright/test';
import { CHROMIUM_ARGS, E2E_CHANNEL } from './e2e/chromium-args.js';

/**
 * End-to-end tests run against the real stack: PostgreSQL and Mailpit must already be
 * running (`docker compose up -d` or `pnpm services:local`) and migrated. The API and
 * the Vite client are started here unless they are already running.
 */
const CLIENT_URL = process.env.E2E_BASE_URL ?? 'http://localhost:5273';
const API_HEALTH_URL = process.env.E2E_API_HEALTH_URL ?? 'http://127.0.0.1:3101/health';

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: CLIENT_URL,
    // A missing button should fail right there, not when the whole test runs out of time.
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(E2E_CHANNEL ? { channel: E2E_CHANNEL } : {}),
        launchOptions: { args: CHROMIUM_ARGS },
      },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @deadair/server dev',
      // Each run registers several accounts; Redis-backed limits persist across restarts.
      env: { RATE_LIMIT_MULTIPLIER: '50' },
      url: API_HEALTH_URL,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @deadair/client dev',
      url: CLIENT_URL,
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});

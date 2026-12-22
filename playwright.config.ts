import { defineConfig, devices } from '@playwright/test';
import { CHROMIUM_ARGS, E2E_CHANNEL } from './e2e/chromium-args.js';
import { API_URL, CLIENT_ENV, CLIENT_URL, SERVER_ENV, STACK } from './e2e/stack.js';

/**
 * End-to-end tests run against the real stack: PostgreSQL, Mailpit and LiveKit must already
 * be running (`docker compose up -d` or `pnpm services:local`). The API and the client are
 * started here on their own ports with their own database, which every run starts empty.
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: `test-results/${STACK}`,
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
  globalTeardown: './e2e/global-teardown.ts',
  webServer: [
    {
      command:
        'pnpm --filter @deadair/db e2e:reset && pnpm --filter @deadair/server exec tsx --conditions=@deadair/source src/index.ts',
      env: SERVER_ENV,
      url: `${API_URL}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @deadair/client dev',
      env: CLIENT_ENV,
      url: CLIENT_URL,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});

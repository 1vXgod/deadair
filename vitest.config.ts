import { defineConfig } from 'vitest/config';

// Each workspace package has its own vitest.config.ts; this file just collects them
// so `pnpm test` runs every suite in one go. Playwright E2E tests (e2e/) run separately.
export default defineConfig({
  test: {
    projects: ['packages/*', 'apps/*'],
  },
});

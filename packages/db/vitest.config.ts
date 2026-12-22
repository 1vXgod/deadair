import { defineProject } from 'vitest/config';

// Resolve workspace packages to their TypeScript source (see "@deadair/source" exports).
const conditions = ['@deadair/source', 'module', 'node', 'development|production'];

export default defineProject({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    name: 'db',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Starting PostgreSQL can take a few seconds on a cold machine.
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});

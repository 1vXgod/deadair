import { defineProject } from 'vitest/config';

// Resolve workspace packages to their TypeScript source (see "@deadair/source" exports).
const conditions = ['@deadair/source', 'module', 'node', 'development|production'];

export default defineProject({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  // globalSetup runs in Vitest's own "__vitest__" environment, which does not inherit
  // the conditions above; without this, @deadair/db resolves to an unbuilt dist/.
  environments: { __vitest__: { resolve: { conditions } } },
  test: {
    name: 'server',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test/global-setup.ts'],
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});

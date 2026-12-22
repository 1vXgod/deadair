import { startTestPostgres } from '@deadair/db/testing';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    pgAdminUrl: string;
  }
}

/**
 * Starts (or connects to) a real PostgreSQL server once. Each test context creates its
 * own database on it and runs the migrations there (see createTestContext). Cloning a
 * migrated template was faster locally, but on hosted servers such as Neon clones took
 * 0.5–30 s each and blocked one another, while create + migrate takes about 3 s.
 */
export default async function setup(project: TestProject) {
  const server = await startTestPostgres();
  project.provide('pgAdminUrl', server.adminUrl);
  return async () => {
    await server.stop();
  };
}

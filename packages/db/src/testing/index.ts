/**
 * Helpers for integration tests that need a real PostgreSQL server.
 *
 * - If TEST_DATABASE_URL is set (in the environment or the root `.env`; e.g. the
 *   docker-compose Postgres or a Neon branch), it is used as an admin connection; tests
 *   create and drop their own databases on that server. embedded-postgres is not loaded.
 * - Otherwise a throwaway PostgreSQL 16 server (official binaries via the optional
 *   `embedded-postgres` package) is started on a free port in a temp directory. That
 *   needs a platform embedded-postgres supports (not Windows on ARM64).
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { loadEmbeddedPostgres } from '../embedded.js';

export interface TestPostgres {
  /** Connection URL with rights to CREATE/DROP DATABASE. */
  adminUrl: string;
  stop: () => Promise<void>;
}

export async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/**
 * A test-only variable (TEST_DATABASE_URL, TEST_REDIS_URL, ...) from the environment,
 * else from the repo's root `.env`. Only the named variable is read from the file, so
 * the rest of `.env` cannot leak into tests.
 */
export function readTestEnv(name: string, startDir: string = process.cwd()): string | undefined {
  if (process.env[name]) return process.env[name];
  let dir = startDir;
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      const file = join(dir, '.env');
      if (!existsSync(file)) return undefined;
      return parseEnv(readFileSync(file, 'utf8'))[name] || undefined;
    }
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
  return undefined;
}

export function readTestDatabaseUrl(startDir?: string): string | undefined {
  return readTestEnv('TEST_DATABASE_URL', startDir);
}

export async function startTestPostgres(): Promise<TestPostgres> {
  const external = readTestDatabaseUrl();
  if (external) {
    return { adminUrl: external, stop: async () => {} };
  }

  const EmbeddedPostgres = await loadEmbeddedPostgres(
    'Set TEST_DATABASE_URL (in the environment or .env) to a PostgreSQL server the tests may create databases on.',
  );
  const dataDir = await mkdtemp(join(tmpdir(), 'deadair-pg-'));
  const port = await getFreePort();
  const user = 'deadair_test';
  const password = randomBytes(12).toString('hex');
  const server = new EmbeddedPostgres({
    databaseDir: join(dataDir, 'data'),
    user,
    password,
    port,
    persistent: true, // removed below; the library gives up at the first locked file
    onLog: () => {},
    onError: () => {},
  });
  await server.initialise();
  await server.start();

  return {
    adminUrl: `postgres://${user}:${password}@127.0.0.1:${port}/postgres`,
    stop: async () => {
      await server.stop();
      try {
        await rm(dataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
      } catch (error) {
        // Windows sometimes keeps a file locked after the server was stopped.
        console.warn(`Could not remove the test database folder ${dataDir}:`, error);
      }
    },
  };
}

/** Same server, different database name. */
export function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

export function uniqueDatabaseName(prefix = 'deadair_test'): string {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
}

function quoteIdent(name: string): string {
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Unsafe database name: ${name}`);
  return `"${name}"`;
}

async function withAdmin<T>(adminUrl: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Creates a database (optionally cloned from a template) and returns its URL. */
export async function createDatabase(
  adminUrl: string,
  name: string,
  template?: string,
): Promise<string> {
  await withAdmin(adminUrl, (client) =>
    client.query(
      `CREATE DATABASE ${quoteIdent(name)}${template ? ` TEMPLATE ${quoteIdent(template)}` : ''}`,
    ),
  );
  return withDatabase(adminUrl, name);
}

export async function dropDatabase(adminUrl: string, name: string): Promise<void> {
  await withAdmin(adminUrl, (client) =>
    client.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`),
  );
}

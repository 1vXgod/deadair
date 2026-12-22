import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export type Database = NodePgDatabase<typeof schema>;
/** A database handle or an open transaction; both expose the same query API. */
export type DbExecutor = Database | Parameters<Parameters<Database['transaction']>[0]>[0];

export interface DbConnection {
  db: Database;
  pool: pg.Pool;
  close: () => Promise<void>;
}

export interface CreateDbOptions {
  /** Maximum pool size (default 10). */
  max?: number;
}

export function createDb(connectionString: string, options: CreateDbOptions = {}): DbConnection {
  const pool = new pg.Pool({
    connectionString,
    max: options.max ?? 10,
    // Hosted Postgres (e.g. Neon, which suspends idle compute) and NATs drop idle
    // connections: retire them early and keep live ones from going stale.
    idleTimeoutMillis: 30_000,
    keepAlive: true,
  });
  // An idle client that the server dropped emits here; the pool discards it. Without a
  // listener the error would crash the process.
  pool.on('error', (error) => {
    console.warn(`PostgreSQL idle client error (discarded): ${error.message}`);
  });
  const db = drizzle(pool, { schema });
  return { db, pool, close: () => pool.end() };
}

/** PostgreSQL error code for unique_violation. */
export const PG_UNIQUE_VIOLATION = '23505';

/** The PostgreSQL error behind a failed query, if any (drizzle wraps driver errors). */
export function getPgError(error: unknown): { code?: string; constraint?: string } | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current === 'object' && 'code' in current && typeof current.code === 'string') {
      return current as { code?: string; constraint?: string };
    }
    current = typeof current === 'object' && 'cause' in current ? current.cause : undefined;
  }
  return undefined;
}

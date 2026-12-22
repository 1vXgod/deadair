import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { loadEmbeddedPostgres } from './embedded.js';

export interface LocalServerOptions {
  /** Created when it isn't there yet. */
  dataDir: string;
  port: number;
  user: string;
  password: string;
  database: string;
  onLog?: (text: string) => void;
}

export interface LocalServer {
  url: string;
  stop: () => Promise<void>;
}

/** How long PostgreSQL may take to save everything and end. */
const STOP_MS = 15_000;

/** Whether a program on this computer listens there. */
export function portInUse(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => done(false));
  });
}

/**
 * PostgreSQL 16 from `embedded-postgres`. Only this computer can reach it: PostgreSQL listens on
 * localhost unless told otherwise.
 */
export async function startLocalServer(options: LocalServerOptions): Promise<LocalServer> {
  const { dataDir, port, user, password, database, onLog = () => {} } = options;
  const EmbeddedPostgres = await loadEmbeddedPostgres(
    'Use Docker or an external PostgreSQL (e.g. Neon) and set DATABASE_URL instead.',
  );
  let last = '';
  const keep = (text: unknown) => {
    last = String(text).trim() || last;
    onLog(String(text));
  };
  const server = new EmbeddedPostgres({
    ...{ databaseDir: dataDir, port, user, password, persistent: true },
    onLog: keep,
    onError: keep,
  });
  if (!existsSync(join(dataDir, 'PG_VERSION'))) await server.initialise();
  await server.start().catch((error: unknown) => {
    // It gives no reason when PostgreSQL ends right away; the reason is in the output.
    throw new Error(`PostgreSQL did not start. ${last}`, { cause: error });
  });

  // From here on the process is ours. The package would kill it and all its helpers at once. On
  // Windows a helper that is just being created can be left over then, and keep the port.
  const owner = server as unknown as { process: ChildProcess | undefined };
  const main = owner.process!;
  owner.process = undefined;
  const stop = async () => {
    if (main.exitCode !== null || main.signalCode !== null) return;
    const gone = once(main, 'exit');
    const force = setTimeout(() => main.kill(), STOP_MS);
    const tool = join(dirname(main.spawnfile), 'pg_ctl');
    spawn(tool, ['stop', '-D', dataDir, '-m', 'fast', '-W'], {
      stdio: 'ignore',
      windowsHide: true,
    }).on('error', (error) => onLog(String(error)));
    await gone;
    clearTimeout(force);
  };

  const url = (name: string) =>
    `postgres://${user}:${encodeURIComponent(password)}@127.0.0.1:${port}/${name}`;
  const admin = new pg.Client({ connectionString: url('postgres') });
  await admin.connect();
  const exists = await admin.query('select 1 from pg_database where datname = $1', [database]);
  if (exists.rowCount === 0) {
    await admin.query(`create database ${admin.escapeIdentifier(database)}`);
  }
  await admin.end();
  return { url: url(database), stop };
}

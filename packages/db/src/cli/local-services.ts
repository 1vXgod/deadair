/**
 * No-Docker alternative to `docker compose up`: runs PostgreSQL 16 (embedded-postgres,
 * official binaries), Mailpit and LiveKit (if their binaries are available) with the same ports and
 * credentials as docker-compose.yml. Data lives in <repo>/.local/. Ctrl+C stops all.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadEmbeddedPostgres } from '../embedded.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const localDir = join(repoRoot, '.local');
const pgDataDir = join(localDir, 'postgres');
const PG_PORT = 5532;
const PG_USER = 'deadair';
const PG_PASSWORD = 'deadair';
const PG_DATABASE = 'deadair';

function portInUse(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => done(false));
  });
}

/** An optional helper program: from its environment variable, or .local/bin. */
function findBinary(name: string, override: string | undefined): string | undefined {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const candidates = [override, join(localDir, 'bin', exe)].filter(Boolean) as string[];
  return candidates.find((candidate) => existsSync(candidate));
}

await mkdir(localDir, { recursive: true });

if (await portInUse(PG_PORT)) {
  console.error(
    `Port ${PG_PORT} is already in use (is docker compose or another PostgreSQL running?).`,
  );
  process.exit(1);
}

let EmbeddedPostgres;
try {
  EmbeddedPostgres = await loadEmbeddedPostgres(
    'Use Docker or an external PostgreSQL (e.g. Neon) and set DATABASE_URL instead.',
  );
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const postgres = new EmbeddedPostgres({
  databaseDir: pgDataDir,
  user: PG_USER,
  password: PG_PASSWORD,
  port: PG_PORT,
  persistent: true,
  onLog: () => {},
});

if (!existsSync(join(pgDataDir, 'PG_VERSION'))) {
  console.info('Initialising PostgreSQL data directory in .local/postgres ...');
  await postgres.initialise();
}
await postgres.start();

const admin = new pg.Client({
  connectionString: `postgres://${PG_USER}:${PG_PASSWORD}@127.0.0.1:${PG_PORT}/postgres`,
});
await admin.connect();
const exists = await admin.query('select 1 from pg_database where datname = $1', [PG_DATABASE]);
if (exists.rowCount === 0) await admin.query(`create database ${PG_DATABASE}`);
await admin.end();
console.info(
  `PostgreSQL 16 ready: postgres://${PG_USER}:${PG_PASSWORD}@localhost:${PG_PORT}/${PG_DATABASE}`,
);

let mailpit: ChildProcess | undefined;
const mailpitBin = findBinary('mailpit', process.env.MAILPIT_BIN);
if (!mailpitBin) {
  console.warn(
    'Mailpit not found: emails cannot be delivered locally. Download it from\n' +
      '  https://github.com/axllent/mailpit/releases  and put the binary in .local/bin/\n' +
      '  (or set MAILPIT_BIN to its path).',
  );
} else if (await portInUse(1125)) {
  console.warn('Port 1125 is in use; assuming Mailpit is already running.');
} else {
  mailpit = spawn(mailpitBin, ['--smtp', '127.0.0.1:1125', '--listen', '127.0.0.1:8125'], {
    stdio: 'ignore',
  });
  console.info('Mailpit ready: SMTP localhost:1125, inbox http://localhost:8125');
}

let livekit: ChildProcess | undefined;
const livekitBin = findBinary('livekit-server', process.env.LIVEKIT_BIN);
if (!livekitBin) {
  console.warn(
    'LiveKit not found: voice chat is unavailable locally. Download livekit-server from\n' +
      '  https://github.com/livekit/livekit/releases  and put the binary in .local/bin/\n' +
      '  (or set LIVEKIT_BIN to its path).',
  );
} else if (await portInUse(7880)) {
  console.warn('Port 7880 is in use; assuming LiveKit is already running.');
} else {
  // Development mode: fixed local-only credentials (devkey / secret), as in .env.example.
  livekit = spawn(livekitBin, ['--dev', '--bind', '127.0.0.1'], { stdio: 'ignore' });
  console.info('LiveKit ready: ws://127.0.0.1:7880 (voice chat)');
}

console.info('Press Ctrl+C to stop.');

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  console.info('\nStopping services ...');
  mailpit?.kill();
  livekit?.kill();
  await postgres.stop();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
// Keep the process alive.
setInterval(() => {}, 1 << 30);

/**
 * The online playtest itself. It runs in the background, and cli.ts talks to it:
 *
 *   friends → Cloudflare → tunnel → gateway → game server → database
 *
 * Everything listens on this computer only. The tunnel leads to the gateway and nowhere else.
 */
import { randomBytes } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { existsSync, openSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { runMigrations } from '@deadair/db';
import { portInUse, startLocalServer, type LocalServer } from '@deadair/db/local-server';
import type { LiveKitConfig } from '../config.js';
import { checkLiveKit } from '../voice/livekit.js';
import { controlPath, serveControl } from './control.js';
import { createGateway, readSite } from './gateway.js';
import {
  BUILD,
  buildVersion,
  PlaytestError,
  PORTS,
  readOptions,
  readSettings,
} from './settings.js';
import { keepRunning } from './supervisor.js';
import { openTunnel } from './tunnel.js';

const [log = '', ...args] = process.argv.slice(2);
const options = readOptions(args);

/** Goes into the log of this start, never to the terminal. */
function note(text: string) {
  for (const line of text.trimEnd().split('\n')) {
    console.info(`${new Date().toISOString()} ${line.trimEnd()}`);
  }
}

const quit = new AbortController();
const control = await serveControl(
  controlPath(options.home),
  { phase: 'starting', step: 'Reading the settings' },
  () => void shutDown(null),
);

/** What runs so far, in the order in which it has to end: first the way in. */
const parts: Partial<
  Record<'tunnel' | 'gateway' | 'server' | 'database', { stop: () => Promise<void> }>
> = {};

function step(text: string) {
  quit.signal.throwIfAborted();
  note(text);
  control.publish({ phase: 'starting', step: text });
}

async function startDatabase(): Promise<LocalServer> {
  const passwordFile = join(options.home, 'database-password');
  if (!existsSync(passwordFile)) {
    await writeFile(passwordFile, randomBytes(24).toString('base64url'), { mode: 0o600 });
  }
  return startLocalServer({
    dataDir: join(options.home, 'postgres'),
    port: PORTS.database,
    user: 'playtest',
    password: await readFile(passwordFile, 'utf8'),
    database: 'deadair_playtest',
    onLog: (text) => note(`[database] ${text}`),
  });
}

async function checkVoice(livekit: LiveKitConfig) {
  const answer = await checkLiveKit(livekit);
  if (answer === 'ok') return;
  throw new PlaytestError(
    (answer === 'refused'
      ? 'LiveKit Cloud refuses the API key or the secret. Copy both again into\n'
      : `LiveKit Cloud doesn't answer at ${livekit.url}. Is this computer online? If it is, check LIVEKIT_URL in\n`) +
      options.settings,
  );
}

/** Only what the game server needs. Nothing of the settings for development gets in here. */
function serverEnv(
  url: string,
  databaseUrl: string,
  inviteCode: string,
  livekit: LiveKitConfig | null,
) {
  const system = ['PATH', 'SystemRoot', 'windir', 'TEMP', 'TMP', 'TMPDIR', 'HOME'];
  return {
    ...Object.fromEntries(system.map((name) => [name, process.env[name]])),
    NODE_ENV: 'production',
    SINGLE_PROCESS: 'true',
    HOST: '127.0.0.1',
    PORT: String(PORTS.server),
    APP_URL: url,
    ALLOWED_ORIGINS: url,
    TRUST_PROXY: '127.0.0.1',
    DATABASE_URL: databaseUrl,
    INVITE_CODE: inviteCode,
    ...(livekit && {
      LIVEKIT_URL: livekit.url,
      LIVEKIT_API_KEY: livekit.apiKey,
      LIVEKIT_API_SECRET: livekit.apiSecret,
    }),
  };
}

/** Whether the game server answers there before the time is up. */
async function answers(url: string, withinMs: number): Promise<boolean> {
  const end = Date.now() + withinMs;
  while (Date.now() < end) {
    try {
      const signal = AbortSignal.any([quit.signal, AbortSignal.timeout(10_000)]);
      if ((await fetch(`${url}/health`, { signal })).ok) return true;
    } catch {
      quit.signal.throwIfAborted();
    }
    await wait(500, undefined, { signal: quit.signal });
  }
  return false;
}

/**
 * The name of a new address needs some seconds to spread. This computer must not ask for it
 * too early: Windows would remember for minutes that it doesn't exist. So a public name server
 * is asked first, past the memory of Windows.
 */
async function nameSpread(url: string) {
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  resolver.setServers(['1.1.1.1', '8.8.8.8']);
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    try {
      await resolver.resolve4(new URL(url).hostname);
      return;
    } catch {
      await wait(1000, undefined, { signal: quit.signal });
    }
  }
}

async function begin() {
  const { home, settings, cloudflared, voice } = options;
  // Whoever starts it has to hear what happens, even when it ends after a moment.
  await Promise.race([control.heard, wait(10_000)]);
  await mkdir(home, { recursive: true });
  const { inviteCode, livekit } = await readSettings(settings, voice);
  for (const [name, port] of Object.entries(PORTS)) {
    if (await portInUse(port)) {
      throw new PlaytestError(
        `Another program already uses port ${port} (${name}). Close it, or restart this computer.`,
      );
    }
  }
  if (livekit) {
    step('Checking the voice keys');
    await checkVoice(livekit);
  }

  step('Starting the database');
  const database = await startDatabase();
  parts.database = database;
  await runMigrations(database.url);

  step('Opening the public address');
  const gateway = createGateway({
    site: await readSite(join(BUILD, 'apps/client/dist')),
    serverPort: PORTS.server,
    onError: (error) => note(`[gateway] ${error.message}`),
  });
  parts.gateway = gateway;
  await new Promise<void>((done, fail) => {
    gateway.server.once('error', fail);
    gateway.server.listen(PORTS.gateway, '127.0.0.1', done);
  });
  const tunnel = await openTunnel({
    cloudflared,
    port: PORTS.gateway,
    onLog: (text) => note(`[tunnel] ${text}`),
    onLost: () =>
      void shutDown('The connection to Cloudflare ended, and with it the public address.'),
    signal: quit.signal,
  });
  parts.tunnel = tunnel;

  step('Starting the game server');
  parts.server = keepRunning({
    script: join(BUILD, 'apps/server/dist/index.js'),
    // Not the folder of the project: from there the server would read the settings for development.
    cwd: BUILD,
    env: serverEnv(tunnel.url, database.url, inviteCode, livekit),
    output: openSync(`${log}-server.log`, 'a'),
    onNote: (text) => note(`[server] ${text}`),
    onGiveUp: () => void shutDown(`The game server keeps crashing. See ${log}-server.log`),
  });
  if (!(await answers(`http://127.0.0.1:${PORTS.server}`, 60_000))) {
    throw new PlaytestError(`The game server doesn't start. See ${log}-server.log`);
  }

  step('Trying the public address');
  await nameSpread(tunnel.url);
  const reached = await answers(`${tunnel.url}/api`, 30_000);
  quit.signal.throwIfAborted();
  const version = buildVersion();
  note(`ready: ${tunnel.url}, version ${version}, reached from here: ${reached}`);
  control.publish({
    ...{ phase: 'ready', url: tunnel.url, inviteCode, voice: livekit !== null, version, reached },
  });
}

/** Ends everything, whatever is running by now. `problem` is null when the owner stops it. */
async function shutDown(problem: string | null) {
  if (quit.signal.aborted) return;
  quit.abort();
  note(problem ?? 'stopping');
  control.publish({ phase: 'stopping' });
  await started; // so nothing starts after this
  for (const name of ['tunnel', 'gateway', 'server', 'database'] as const) {
    try {
      await parts[name]?.stop();
    } catch (error) {
      note(`${name}: ${String(error)}`);
    }
  }
  note('stopped');
  if (problem) control.publish({ phase: 'failed', message: problem });
  await control.close();
  process.exit(problem ? 1 : 0);
}

function fail(error: unknown) {
  if (quit.signal.aborted) return;
  note(error instanceof Error ? (error.stack ?? error.message) : String(error));
  const known = error instanceof PlaytestError;
  void shutDown(known ? error.message : `Something went wrong. See ${log}-host.log`);
}

const started = begin().catch(fail);
process.on('uncaughtException', fail);
process.on('SIGINT', () => void shutDown(null));
process.on('SIGTERM', () => void shutDown(null));

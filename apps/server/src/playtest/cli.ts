/**
 * The commands of the online playtest, called by scripts/playtest.mjs:
 *
 *   start   starts it in the background and shows the link and the invite code
 *   stop    ends it, and with it the public address
 *   hold    internal, see launch()
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { styleText } from 'node:util';
import { connectControl, controlPath, type ControlClient, type PlaytestState } from './control.js';
import { buildVersion, PlaytestError, readOptions } from './settings.js';

const STOP = 'pnpm playtest:stop';
const LINE = '─'.repeat(74);
const HOST = join(import.meta.dirname, 'host.js');

/**
 * Starts the host so that it stays when this window is closed. On Windows such a process has
 * no console, and each of its programs would open a window of its own. Therefore it is only a
 * holder ("hold"), and the host inside it has a hidden console that all programs share.
 */
async function launch(home: string, args: string[]): Promise<ControlClient> {
  const logs = join(home, 'logs');
  mkdirSync(logs, { recursive: true });
  // Sweden writes local time as 2026-12-31 20:15:00, which also sorts well.
  const log = join(logs, new Date().toLocaleString('sv-SE').replaceAll(':', '-'));
  const output = openSync(`${log}-host.log`, 'a');
  const { NODE_OPTIONS: _debugger, ...env } = process.env;
  const holder = spawn(process.execPath, [import.meta.filename, 'hold', log, ...args], {
    ...{ detached: true, windowsHide: true, cwd: home, env },
    stdio: ['ignore', output, output],
  });
  let ended = false;
  holder.once('exit', () => (ended = true));
  holder.once('error', () => (ended = true));
  while (!ended) {
    const control = await connectControl(controlPath(home));
    if (control) {
      holder.unref();
      return control;
    }
    await wait(100);
  }
  const reason = readFileSync(`${log}-host.log`, 'utf8').trim().split('\n').slice(-5).join('\n');
  throw new PlaytestError(`The playtest didn't start.\n${reason}`);
}

async function hold(args: string[]) {
  const host = spawn(process.execPath, [HOST, ...args], { stdio: 'inherit', windowsHide: true });
  const [code] = (await once(host, 'exit')) as [number | null];
  return code ?? 1;
}

function showReady(state: Extract<PlaytestState, { phase: 'ready' }>) {
  const strong = (text: string) => styleText('bold', text);
  const notes = [
    'Send both to your friends. They open the link, choose "Create an account" and',
    'enter the code. A round needs 3 players.',
    '',
    'The link is new at every start. The accounts stay.',
    'Keep this computer on and awake. You can close this window.',
  ];
  if (state.version !== buildVersion()) {
    notes.push(`A newer build is ready (${buildVersion()}). Stop and start to use it.`);
  }
  if (!state.voice) notes.unshift('Voice is off: nobody can use the radio.', '');
  if (!state.reached) {
    notes.unshift(
      'This computer could not open the link itself yet. Try it before you send it.',
      '',
    );
  }
  console.info(
    [
      ...['', LINE, `  ${strong('DEAD AIR is online')}`, ''],
      `  Link          ${strong(state.url)}`,
      `  Invite code   ${strong(state.inviteCode)}`,
      `  Version       ${state.version}`,
      ...['', ...notes.map((text) => (text ? `  ${text}` : ''))],
      ...['', `  Stop it with  ${strong(STOP)}`, LINE, ''],
    ].join('\n'),
  );
}

async function start(args: string[]): Promise<number> {
  const { home, cloudflared } = readOptions(args);
  if (!existsSync(cloudflared)) throw new PlaytestError(`cloudflared is missing: ${cloudflared}`);
  mkdirSync(home, { recursive: true });
  const running = await connectControl(controlPath(home));
  console.info(running ? 'The playtest is already running.' : 'Starting the online playtest.');
  const control = running ?? (await launch(home, args));

  for await (const state of control.states()) {
    if (state.phase === 'starting') console.info(`  ${state.step} …`);
    if (state.phase === 'stopping' && running)
      console.info('  It is stopping. Try again in a moment.');
    if (state.phase === 'failed') throw new PlaytestError(state.message);
    if (state.phase === 'ready') {
      showReady(state);
      return 0;
    }
  }
  return 1;
}

async function stop(args: string[]): Promise<number> {
  const control = await connectControl(controlPath(readOptions(args).home));
  if (!control) {
    console.info('The playtest is not running.');
    return 0;
  }
  console.info('Stopping the playtest …');
  control.stop();
  let last: PlaytestState | undefined;
  for await (const state of control.states()) last = state;
  if (last?.phase === 'failed') throw new PlaytestError(last.message);
  console.info('It is stopped. The link no longer works. The accounts are kept.');
  return 0;
}

const commands: Record<string, (args: string[]) => Promise<number>> = { start, stop, hold };
const [name = '', ...args] = process.argv.slice(2);
try {
  const command = commands[name];
  if (!command) throw new PlaytestError(`Unknown command "${name}". There are start and stop.`);
  process.exit(await command(args));
} catch (error) {
  if (!(error instanceof PlaytestError)) throw error;
  console.error(`\n${error.message}\n`);
  process.exit(1);
}

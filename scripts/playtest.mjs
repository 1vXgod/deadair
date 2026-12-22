/**
 * An online playtest with friends, hosted from this computer:
 *
 *   pnpm playtest:start   starts it and shows the link and the invite code
 *   pnpm playtest:stop    ends it
 *   pnpm playtest:build   makes a new build of the current commit for the next start
 *                         (or of another one: pnpm playtest:build <commit>)
 *
 * It runs from a finished build of one commit in .local/playtest, so changes to the code can't
 * break it. Its accounts and logs are there too, apart from those for development.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const home = join(root, '.local/playtest');
const builds = join(home, 'builds');
/** Names the build that the next start uses. */
const current = join(home, 'current.json');
const program = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

function run(command, args, cwd) {
  const { status, error } = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (error || status !== 0) fail(`This failed: ${command} ${args.join(' ')}`);
}

function pnpm(args, cwd) {
  // The pnpm that runs this script: a program, or a file for Node.
  const path = process.env.npm_execpath;
  if (!path) fail('Use: pnpm playtest:build');
  if (/\.[cm]?js$/.test(path)) run(process.execPath, [path, ...args], cwd);
  else run(path, args, cwd);
}

/** Every build is as big as the project. One that is running can't be renamed, and stays. */
function removeOthers(commit) {
  for (const name of readdirSync(builds)) {
    if (name === commit) continue;
    const old = join(builds, 'old');
    try {
      if (name !== 'old') renameSync(join(builds, name), old);
    } catch {
      continue;
    }
    rmSync(old, { recursive: true, force: true });
  }
}

/** The committed files only: whatever is half finished in the working copy stays out. */
function build(wanted = 'HEAD') {
  const show = ['show', '--no-patch', '--abbrev=10', '--format=%h %cs', wanted];
  const { status, stdout } = spawnSync('git', show, { cwd: root });
  if (status !== 0) fail(`Git doesn't know the commit "${wanted}".`);
  const [commit, day] = stdout.toString().trim().split(' ');
  const dir = join(builds, commit);
  if (existsSync(join(dir, 'build.json'))) {
    console.info(`Commit ${commit} is already built.`);
  } else {
    console.info(`Building commit ${commit} for the playtest …`);
    rmSync(dir, { recursive: true, force: true }); // what an interrupted build left behind
    mkdirSync(dir, { recursive: true });
    const archive = join(builds, `${commit}.tar`);
    run('git', ['archive', '--format=tar', '-o', archive, commit], root);
    run('tar', ['-xf', `../${commit}.tar`], dir);
    rmSync(archive);
    pnpm(['install', '--frozen-lockfile', '--prefer-offline'], dir);
    pnpm(['build'], dir);
    writeFileSync(join(dir, 'build.json'), JSON.stringify({ commit, day }));
  }
  writeFileSync(current, JSON.stringify({ commit }));
  removeOthers(commit);
}

function readCurrent() {
  if (!existsSync(current)) return null;
  const { commit } = JSON.parse(readFileSync(current, 'utf8'));
  const cli = join(builds, commit, 'apps/server/dist/playtest/cli.js');
  return existsSync(cli) ? cli : null;
}

const [command, ...args] = process.argv.slice(2);
if (command === 'build') {
  build(args[0]);
  console.info('Done. A playtest that is running keeps its version until you stop and start it.');
} else if (command === 'start' || command === 'stop') {
  if (command === 'start' && !readCurrent()) build();
  const cli = readCurrent();
  if (!cli) fail('The playtest is not running.');
  const cloudflared = process.env.CLOUDFLARED_BIN ?? join(root, '.local/bin', program);
  if (command === 'start' && !existsSync(cloudflared)) {
    fail(
      'cloudflared is missing. Download it from\n' +
        'https://github.com/cloudflare/cloudflared/releases and save it as\n' +
        cloudflared,
    );
  }
  const paths = ['--home', home, '--settings', join(root, '.env.playtest')];
  const { status } = spawnSync(
    process.execPath,
    [cli, command, ...paths, '--cloudflared', cloudflared, ...args],
    { stdio: 'inherit' },
  );
  process.exitCode = status ?? 1;
} else {
  fail('Use: pnpm playtest:start, playtest:stop or playtest:build');
}

import { closeSync, openSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, request, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { apiErrorBodySchema } from '@deadair/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import {
  connectControl,
  controlPath,
  serveControl,
  type PlaytestState,
} from '../src/playtest/control.js';
import { createGateway, readSite, type Gateway } from '../src/playtest/gateway.js';
import {
  newInviteCode,
  PlaytestError,
  readOptions,
  readSettings,
} from '../src/playtest/settings.js';
import { keepRunning } from '../src/playtest/supervisor.js';
import { findAddress, tunnelProblem } from '../src/playtest/tunnel.js';

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'deadair-playtest-'));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

const listen = (server: Server) =>
  new Promise<number>((done) => {
    server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port));
  });

describe('the gateway', () => {
  const PAGE = '<!doctype html><title>DEAD AIR</title>';
  const SCRIPT = 'console.info("play");'.repeat(50);
  let gateway: Gateway;
  let port: number;
  /** Stands in for the game server, and says what it was asked. */
  let upstream: Server;
  let sockets: WebSocketServer;
  const errors: Error[] = [];

  /** The path goes out exactly as written, unlike with fetch, which tidies it up first. */
  function ask(path: string, options: { method?: string; headers?: IncomingHttpHeaders } = {}) {
    return new Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }>(
      (done, fail) => {
        const question = request({ host: '127.0.0.1', port, path, ...options }, (answer) => {
          const chunks: Buffer[] = [];
          answer.on('data', (chunk: Buffer) => chunks.push(chunk));
          answer.on('end', () => {
            const { statusCode = 0, headers } = answer;
            done({ status: statusCode, headers, body: Buffer.concat(chunks) });
          });
        });
        question.on('error', fail);
        question.end();
      },
    );
  }

  beforeAll(async () => {
    const site = join(folder, 'site');
    await mkdir(join(site, 'assets'), { recursive: true });
    await writeFile(join(site, 'index.html'), PAGE);
    await writeFile(join(site, 'favicon.svg'), '<svg/>');
    await writeFile(join(site, 'assets/index-abc123.js'), SCRIPT);
    await writeFile(join(site, 'assets/index-abc123.js.map'), 'the source code');
    await writeFile(join(folder, 'secret.txt'), 'not for friends');

    upstream = createServer((incoming, answer) => {
      let body = '';
      incoming.on('data', (chunk: Buffer) => (body += chunk.toString()));
      incoming.on('end', () => {
        const { method, url, headers } = incoming;
        answer.setHeader('set-cookie', ['a=1', 'b=2']);
        answer.setHeader('content-type', 'application/json');
        answer.writeHead(url === '/teapot' ? 418 : 200);
        answer.end(JSON.stringify({ method, url, headers, body }));
      });
    });
    sockets = new WebSocketServer({
      server: upstream,
      verifyClient: ({ origin }: { origin: string }) => origin === 'https://play.example',
    });
    sockets.on('connection', (socket, { url }) => {
      socket.send(`hello ${url}`);
      socket.on('message', (data: Buffer) => socket.send(data));
    });
    gateway = createGateway({
      site: await readSite(site),
      serverPort: await listen(upstream),
      onError: (error) => errors.push(error),
    });
    port = await listen(gateway.server);
  });
  afterAll(async () => {
    await gateway.stop();
    sockets.close();
    upstream.close();
  });

  it.each(['/', '/login', '/register?next=%2Fplay', '/play/5b2f0c1e', '/index.html'])(
    'shows the game at %s',
    async (path) => {
      const { status, headers, body } = await ask(path);
      expect(status).toBe(200);
      expect(body.toString()).toBe(PAGE);
      expect(headers).toMatchObject({
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
        'x-robots-tag': 'noindex, nofollow',
      });
      expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    },
  );

  it('sends files compressed when the browser can read that, and lets it keep them', async () => {
    const path = '/assets/index-abc123.js';
    const plain = await ask(path);
    expect(plain.body.toString()).toBe(SCRIPT);
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.headers['cache-control']).toContain('immutable');

    const br = await ask(path, { headers: { 'accept-encoding': 'gzip, deflate, br' } });
    expect(br.headers['content-encoding']).toBe('br');
    expect(br.body.length).toBeLessThan(SCRIPT.length / 5);
    expect(brotliDecompressSync(br.body).toString()).toBe(SCRIPT);

    const zipped = await ask(path, { headers: { 'accept-encoding': 'gzip' } });
    expect(gunzipSync(zipped.body).toString()).toBe(SCRIPT);

    const head = await ask(path, { method: 'HEAD' });
    expect(head.headers['content-length']).toBe(String(SCRIPT.length));
    expect(head.body).toHaveLength(0);
  });

  it.each([
    ...['/dev', '/dev/tester', '/DEV/tester', '/src/main.tsx', '/api', '/node_modules/ws/index.js'],
    ...['/@vite/client', '/@fs/C:/Windows/win.ini', '/.env', '/.env.playtest', '/.git/config'],
    ...['/assets/index-abc123.js.map', '/assets/', '/assets/nothing.js', '/secret.txt'],
    ...['/../secret.txt', '/assets/../../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt'],
    ...['/..\\secret.txt', '/assets/..%5c..%5csecret.txt', '//secret.txt'],
  ])('gives nothing away at %s', async (path) => {
    const { status, body } = await ask(path);
    if (status === 200) expect(body.toString()).toBe(PAGE);
    else expect(status).toBe(404);
    expect(body.toString()).not.toMatch(/not for friends|source code/);
  });

  it('has no source code, no development pages and no files from outside its folder', async () => {
    const paths = [
      '/dev/tester',
      '/assets/index-abc123.js.map',
      '/.env',
      '/@fs/C:/Windows/win.ini',
    ];
    for (const path of paths) expect((await ask(path)).status, path).toBe(404);
  });

  it('refuses to start with a kind of file it does not know', async () => {
    const site = join(folder, 'odd');
    await mkdir(site);
    await writeFile(join(site, 'index.html'), PAGE);
    await writeFile(join(site, 'backup.sql'), 'insert into users');
    await expect(readSite(site)).rejects.toThrow('/backup.sql');
    await rm(join(site, 'backup.sql'));
    await rm(join(site, 'index.html'));
    await expect(readSite(site)).rejects.toThrow('no finished client');
  });

  it('passes /api on without the prefix, with the real address of the visitor', async () => {
    const { status, headers, body } = await ask('/api/rooms?mine=1', {
      method: 'POST',
      headers: {
        ...{ host: 'play.example', origin: 'https://play.example', cookie: 'c=3' },
        'cf-connecting-ip': '203.0.113.7',
        // What a visitor could make up to look like someone else.
        ...{ 'x-forwarded-for': '10.0.0.1', 'x-real-ip': '10.0.0.2', forwarded: 'for=10.0.0.3' },
      },
    });
    expect(status).toBe(200);
    expect(headers['set-cookie']).toEqual(['a=1', 'b=2']);
    expect(headers['cache-control']).toBe('no-store');
    const seen = JSON.parse(body.toString()) as Record<string, unknown>;
    expect(seen).toMatchObject({ method: 'POST', url: '/rooms?mine=1' });
    expect(seen.headers).toMatchObject({
      ...{ host: 'play.example', origin: 'https://play.example', cookie: 'c=3' },
      ...{ 'x-forwarded-for': '203.0.113.7', 'x-forwarded-proto': 'https' },
    });
    expect(JSON.stringify(seen.headers)).not.toMatch(/10\.0\.0|cf-/);
    expect((await ask('/api/teapot')).status).toBe(418);
  });

  it('changes nothing outside of /api', async () => {
    const { status, headers } = await ask('/login', { method: 'POST' });
    expect(status).toBe(405);
    expect(headers.allow).toBe('GET, HEAD');
  });

  it('sends visitors of http:// to https://', async () => {
    const headers = { host: 'play.example', 'x-forwarded-proto': 'http' };
    const answer = await ask('/join/ABCD?x=1', { headers });
    expect(answer.status).toBe(308);
    expect(answer.headers.location).toBe('https://play.example/join/ABCD?x=1');
  });

  it('carries the game over a WebSocket, and only for its own page', async () => {
    const open = (path: string, origin: string) =>
      new WebSocket(`ws://127.0.0.1:${port}${path}`, { origin });
    const socket = open('/api/process/room?sessionId=1', 'https://play.example');
    const heard: string[] = [];
    socket.on('message', (data: Buffer) => heard.push(data.toString()));
    await vi.waitFor(() => expect(heard).toEqual(['hello /process/room?sessionId=1']));
    socket.send('step');
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    expect(heard[1]).toBe('step');

    const refusal = (path: string, origin: string) =>
      new Promise<string>((done) => {
        const other = open(path, origin);
        other.on('error', (error) => done(error.message));
        other.on('open', () => done('open'));
      });
    expect(await refusal('/process/room', 'https://play.example')).toContain('404');
    expect(await refusal('/api/process/room', 'https://evil.example')).toContain('401');

    // Whoever leaves is gone on both sides.
    socket.close();
    await vi.waitFor(() => expect(sockets.clients.size).toBe(0));
  });

  it('says something the game understands while the game server is down', async () => {
    const lonely = createGateway({ site: await readSite(join(folder, 'site')), serverPort: 9 });
    const lonelyPort = await listen(lonely.server);
    const answer = await fetch(`http://127.0.0.1:${lonelyPort}/api/auth/me`);
    expect(answer.status).toBe(502);
    expect(apiErrorBodySchema.parse(await answer.json()).error.code).toBe('INTERNAL_ERROR');
    const page = await fetch(`http://127.0.0.1:${lonelyPort}/`);
    expect(await page.text()).toBe(PAGE);
    await lonely.stop();
  });

  it('ends open games when it stops', async () => {
    const other = createGateway({
      site: await readSite(join(folder, 'site')),
      serverPort: (upstream.address() as AddressInfo).port,
    });
    const url = `ws://127.0.0.1:${await listen(other.server)}/api/a/b`;
    const socket = new WebSocket(url, { origin: 'https://play.example' });
    await new Promise((done) => socket.once('open', done));
    const closed = new Promise((done) => socket.once('close', done));
    await other.stop();
    await closed;
  });
});

describe('the settings', () => {
  const KEYS = 'LIVEKIT_API_KEY=key\nLIVEKIT_API_SECRET=secret\nINVITE_CODE=K7QM-4XWD\n';
  let file: string;
  beforeEach(() => {
    file = join(folder, `settings-${Math.random()}.env`);
  });

  it('creates the file with an invite code, and says exactly where the keys are missing', async () => {
    const problem = await readSettings(file, true).catch((error: unknown) => error as Error);
    expect(problem).toBeInstanceOf(PlaytestError);
    expect((problem as Error).message).toContain(
      'LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET',
    );
    expect((problem as Error).message).toContain(file);
    const text = await readFile(file, 'utf8');
    expect(text).toMatch(/^LIVEKIT_URL=$/m);
    expect(text).toMatch(/^INVITE_CODE=[A-Z2-9]{4}-[A-Z2-9]{4}$/m);

    // The code stays the same from then on. Without voice the keys may be missing.
    const { inviteCode, livekit } = await readSettings(file, false);
    expect(text).toContain(`INVITE_CODE=${inviteCode}`);
    expect(livekit).toBeNull();
    expect(await readFile(file, 'utf8')).toBe(text);
  });

  it.each([
    ['wss://dead-air.livekit.cloud', 'wss://dead-air.livekit.cloud'],
    ['"wss://dead-air.livekit.cloud/"', 'wss://dead-air.livekit.cloud'],
    ['https://dead-air.livekit.cloud/', 'wss://dead-air.livekit.cloud'],
    ['ws://127.0.0.1:7880', 'ws://127.0.0.1:7880'],
  ])('understands the voice address %s', async (written, url) => {
    await writeFile(file, `LIVEKIT_URL=${written}\n${KEYS}`);
    const { livekit } = await readSettings(file, true);
    expect(livekit).toEqual({ url, apiKey: 'key', apiSecret: 'secret' });
  });

  it('says what is wrong with the voice address or the invite code', async () => {
    await writeFile(file, `LIVEKIT_URL=dead-air\n${KEYS}`);
    await expect(readSettings(file, true)).rejects.toThrow('has to look like wss://');
    await writeFile(file, 'INVITE_CODE=abc-123');
    await expect(readSettings(file, false)).rejects.toThrow('at least 8 letters or digits');
  });

  it('makes up another invite code every time', () => {
    const codes = Array.from({ length: 50 }, newInviteCode);
    expect(new Set(codes).size).toBe(50);
    for (const code of codes) expect(code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  });

  it('needs to know its folders', () => {
    const args = ['--home', 'a', '--settings', 'b', '--cloudflared', 'c'];
    expect(readOptions([...args, '--no-voice']).voice).toBe(false);
    expect(readOptions(args).voice).toBe(true);
    expect(() => readOptions(args.slice(2))).toThrow('--home is missing');
  });
});

describe('the public address', () => {
  const ASKING = '2026-12-22T21:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...\n';
  const CREATED = '2026-12-22T21:00:03Z INF |  https://calm-river-one-two.trycloudflare.com  |\n';
  const CONNECTED = '2026-12-22T21:00:04Z INF Registered tunnel connection connIndex=0\n';

  it('is there once the tunnel carries traffic', () => {
    expect(findAddress(ASKING + CREATED)).toBeNull();
    expect(findAddress(ASKING + CREATED + CONNECTED)).toBe(
      'https://calm-river-one-two.trycloudflare.com',
    );
  });

  it('is never the address of the service itself', () => {
    const failed =
      'ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel"\n';
    expect(findAddress(failed + CONNECTED)).toBeNull();
    expect(tunnelProblem(ASKING + failed)).toContain('Is this computer online?');
    expect(tunnelProblem(ASKING + failed)).toContain('failed to request quick Tunnel');
    expect(tunnelProblem('ERR status_code="429 Too Many Requests"')).toContain('in a few minutes');
  });
});

describe('the control channel', () => {
  it('tells the state now and later, takes the order to stop, and exists only once', async () => {
    const path = controlPath(join(folder, 'home'));
    await mkdir(join(folder, 'home'));
    expect(await connectControl(path)).toBeNull();

    const onStop = vi.fn();
    const server = await serveControl(path, { phase: 'starting', step: 'one' }, onStop);
    const heard = vi.fn();
    void server.heard.then(heard);
    await expect(serveControl(path, { phase: 'stopping' }, onStop)).rejects.toThrow('EADDRINUSE');

    expect(heard).not.toHaveBeenCalled();
    const client = (await connectControl(path))!;
    await vi.waitFor(() => expect(heard).toHaveBeenCalled());
    const states: PlaytestState[] = [];
    const reading = (async () => {
      for await (const state of client.states()) states.push(state);
    })();
    await vi.waitFor(() => expect(states).toHaveLength(1));
    server.publish({ phase: 'starting', step: 'two' });
    client.stop();
    await vi.waitFor(() => expect(onStop).toHaveBeenCalledOnce());
    server.publish({ phase: 'failed', message: 'the last word' });
    await server.close();
    await reading;
    expect(states).toEqual([
      { phase: 'starting', step: 'one' },
      { phase: 'starting', step: 'two' },
      { phase: 'failed', message: 'the last word' },
    ]);
    expect(await connectControl(path)).toBeNull();
  });
});

describe('the supervisor', () => {
  let output: number;
  let script: string;
  const read = () => readFile(join(folder, 'runs.txt'), 'utf8').catch(() => '');
  const start = async (code: string) => {
    script = join(folder, 'program.cjs');
    await rm(join(folder, 'runs.txt'), { force: true });
    await writeFile(script, code);
    output = openSync(join(folder, 'output.txt'), 'w');
    const [onNote, onGiveUp] = [vi.fn(), vi.fn()];
    const env = { ...process.env, RUNS: join(folder, 'runs.txt') };
    const running = keepRunning({
      ...{ script, cwd: folder, env, output, pauseMs: 10 },
      ...{ onNote, onGiveUp },
    });
    return { running, onNote, onGiveUp };
  };
  afterEach(() => closeSync(output));

  it('starts the game server again after a crash, and lets it finish when it stops', async () => {
    const { running, onNote, onGiveUp } = await start(`
      const fs = require('fs');
      fs.appendFileSync(process.env.RUNS, 'start ');
      if (fs.readFileSync(process.env.RUNS, 'utf8') === 'start ') process.exit(7);
      process.once('disconnect', () => {
        fs.appendFileSync(process.env.RUNS, 'saved');
        process.exit(0);
      });
    `);
    await vi.waitFor(async () => expect(await read()).toBe('start start '), 10_000);
    expect(onNote).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('code 7'));
    await new Promise((done) => setTimeout(done, 300)); // until it listens for the end
    await running.stop();
    expect(await read()).toBe('start start saved');
    expect(onGiveUp).not.toHaveBeenCalled();
  });

  it('gives up when starting again does not help', async () => {
    const { running, onGiveUp } = await start(
      `require('fs').appendFileSync(process.env.RUNS, 'x'); process.exit(1);`,
    );
    await vi.waitFor(() => expect(onGiveUp).toHaveBeenCalledOnce(), 20_000);
    expect(await read()).toBe('xxxxxx');
    await running.stop();
  });
});

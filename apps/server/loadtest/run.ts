/* eslint-disable no-console -- a CLI tool that reports to the terminal */
/**
 * `pnpm loadtest`: runs the real server (Fastify + Colyseus) in this process against a
 * throwaway database on TEST_DATABASE_URL (Redis presence when TEST_REDIS_URL or REDIS_URL is set, under its own key prefix,
 * deleted afterwards),
 * then drives it with bots in a child process: 20 bots (one room), then 40 bots (two
 * rooms of 20), each for LOADTEST_SECONDS (default 120) at 20 Hz.
 *
 * Reports per phase: patch (tick) time, event-loop delay, server CPU and memory, and
 * bandwidth per client. Results print as a Markdown table for docs/PROGRESS.md.
 */
import { fork } from 'node:child_process';
import { matchMaker } from '@colyseus/core';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations, users } from '@deadair/db';
import { createDatabase, dropDatabase, readTestEnv, uniqueDatabaseName } from '@deadair/db/testing';
import type { RoomResponse } from '@deadair/shared';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { buildApp } from '../src/app.js';
import { sessionCookieName, type AppConfig } from '../src/config.js';
import { MemoryMailer } from '../src/mail/index.js';
import type { BotJob, BotReport } from './bots.js';

const ORIGIN = 'http://localhost:5273';
const SECONDS = Number(process.env.LOADTEST_SECONDS ?? 120);
const PHASES = [20, 40];
const ROOM_SIZE = 20;

const REDIS_PREFIX = `kos-load:${Date.now().toString(36)}:`;

function config(databaseUrl: string, redisUrl: string | undefined): AppConfig {
  const relaxed = { max: 100_000, timeWindow: 60_000 };
  return {
    env: 'test',
    host: '127.0.0.1',
    port: 0,
    appUrl: ORIGIN,
    allowedOrigins: [ORIGIN],
    cookie: { name: sessionCookieName(false), secure: false },
    trustProxy: false,
    logLevel: 'silent',
    databaseUrl,
    redis: { url: redisUrl, keyPrefix: REDIS_PREFIX },
    livekit: undefined,
    mail: {
      transport: 'smtp',
      from: 'DEAD AIR <load@deadair.local>',
      smtp: { host: 'localhost', port: 1125, secure: false },
    },
    rateLimits: {
      login: relaxed,
      register: relaxed,
      forgotPassword: relaxed,
      resendVerification: relaxed,
      roomJoin: relaxed,
    },
    minPlayers: 1,
    roundSeed: null,
    inviteCode: null,
    argon2: { memoryCost: 4096, timeCost: 2, parallelism: 1 },
  };
}

// --- Patch (tick) timing: wrap each live room's broadcastPatch ---------------------
const patchTimes: number[] = [];
const wrapped = new WeakSet<object>();
function timePatches(roomId: string) {
  const room = matchMaker.getLocalRoomById(roomId) as unknown as
    { broadcastPatch: (...args: unknown[]) => unknown } | undefined;
  if (!room || wrapped.has(room)) return;
  wrapped.add(room);
  const original = room.broadcastPatch.bind(room);
  room.broadcastPatch = (...args: unknown[]) => {
    const started = process.hrtime.bigint();
    const result = original(...args);
    patchTimes.push(Number(process.hrtime.bigint() - started) / 1e6);
    return result;
  };
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}

function runBots(job: BotJob, onSteady: () => void): Promise<BotReport> {
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(new URL('./bots.ts', import.meta.url)), {
      execArgv: ['--conditions=@deadair/source', '--import', 'tsx'],
      stdio: 'inherit',
    });
    child.on('message', (message: { type: string; report?: BotReport }) => {
      if (message.type === 'steady') onSteady();
      if (message.type === 'report' && message.report) resolve(message.report);
    });
    child.on('exit', (code) => {
      if (code !== 0) reject(new Error(`bots exited with ${code}`));
    });
    child.send(job);
  });
}

interface PhaseResult {
  bots: number;
  rooms: number;
  connected: number;
  failed: number;
  corrections: number;
  patchMeanMs: number;
  patchP95Ms: number;
  patchMaxMs: number;
  patchesPerSecond: number;
  loopP99Ms: number;
  cpuPercent: number;
  rssMb: number;
  heapMb: number;
  downKbps: number;
  upKbps: number;
}

async function main() {
  const adminUrl = readTestEnv('TEST_DATABASE_URL');
  if (!adminUrl) throw new Error('Set TEST_DATABASE_URL (see README) to run the load test.');
  const redisUrl = readTestEnv('TEST_REDIS_URL') ?? readTestEnv('REDIS_URL');
  const name = uniqueDatabaseName('deadair_load');
  console.log(`Creating database ${name}…`);
  const url = await createDatabase(adminUrl, name);
  const { db, close: closeDb } = createDb(url, { max: 10 });
  const app = await buildApp({
    config: config(url, redisUrl),
    db,
    mailer: new MemoryMailer(),
    logger: false,
    realtime: true,
  });
  const results: PhaseResult[] = [];
  try {
    await runMigrations(url);
    await app.server.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.server.address();
    if (!address || typeof address === 'string') throw new Error('no address');
    const endpoint = `http://127.0.0.1:${address.port}`;
    console.log(`Server on ${endpoint} (presence: ${redisUrl ? 'Redis' : 'local'})`);

    const post = async (path: string, body: unknown, cookie?: string) => {
      const res = await app.server.inject({
        method: 'POST',
        url: path,
        payload: body as Record<string, unknown>,
        headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
      });
      return res;
    };

    // Accounts: verified, created through the real registration endpoint.
    const total = Math.max(...PHASES);
    console.log(`Registering ${total} bot accounts…`);
    const accounts: { cookie: string; id: string }[] = [];
    for (let i = 0; i < total; i++) {
      const suffix = `${Date.now().toString(36)}${i}`;
      const res = await post('/auth/register', {
        email: `bot${suffix}@load.test`,
        username: `bot${suffix}`.slice(0, 20),
        password: 'load test password 123',
      });
      if (res.statusCode !== 201) throw new Error(`register: ${res.statusCode} ${res.body}`);
      const cookie = res.cookies.find((c) => c.name === sessionCookieName(false));
      const id = res.json<{ user: { id: string } }>().user.id;
      await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, id));
      accounts.push({ cookie: `${cookie!.name}=${cookie!.value}`, id });
    }

    for (const count of PHASES) {
      const roomCount = Math.ceil(count / ROOM_SIZE);
      const codes: string[] = [];
      const roomIds: string[] = [];
      for (let r = 0; r < roomCount; r++) {
        const host = accounts[r * ROOM_SIZE]!;
        const res = await post(
          '/rooms',
          { name: `Load ${count}-${r + 1}`, visibility: 'private', capacity: ROOM_SIZE },
          host.cookie,
        );
        if (res.statusCode !== 201) throw new Error(`create room: ${res.statusCode} ${res.body}`);
        const { room } = res.json<RoomResponse>();
        codes.push(room.code);
        roomIds.push(room.id);
      }
      const job: BotJob = {
        endpoint,
        origin: ORIGIN,
        seconds: SECONDS,
        bots: accounts.slice(0, count).map((a, i) => ({
          cookie: a.cookie,
          code: codes[Math.floor(i / ROOM_SIZE)]!,
        })),
      };

      console.log(`Phase: ${count} bots in ${roomCount} room(s) for ${SECONDS}s…`);
      const loop = monitorEventLoopDelay({ resolution: 10 });
      let cpuStart = process.cpuUsage();
      let wallStart = process.hrtime.bigint();
      let peakRss = 0;
      let peakHeap = 0;
      const memTimer = setInterval(() => {
        const m = process.memoryUsage();
        peakRss = Math.max(peakRss, m.rss);
        peakHeap = Math.max(peakHeap, m.heapUsed);
      }, 1000);
      const report = await runBots(job, () => {
        for (const id of roomIds) timePatches(id);
        patchTimes.length = 0;
        loop.reset();
        loop.enable();
        cpuStart = process.cpuUsage();
        wallStart = process.hrtime.bigint();
        peakRss = 0;
        peakHeap = 0;
      });
      const cpu = process.cpuUsage(cpuStart);
      const wallMs = Number(process.hrtime.bigint() - wallStart) / 1e6;
      loop.disable();
      clearInterval(memTimer);
      const patches = [...patchTimes];
      const perClient = Math.max(1, report.connected);
      results.push({
        bots: count,
        rooms: roomCount,
        connected: report.connected,
        failed: report.failed,
        corrections: report.corrections,
        patchMeanMs: patches.reduce((a, b) => a + b, 0) / Math.max(1, patches.length),
        patchP95Ms: percentile(patches, 95),
        patchMaxMs: Math.max(0, ...patches),
        patchesPerSecond: patches.length / (wallMs / 1000),
        loopP99Ms: loop.percentile(99) / 1e6,
        cpuPercent: ((cpu.user + cpu.system) / 1000 / wallMs) * 100,
        rssMb: peakRss / 1024 / 1024,
        heapMb: peakHeap / 1024 / 1024,
        downKbps: (report.bytesIn * 8) / 1000 / report.seconds / perClient,
        upKbps: (report.bytesOut * 8) / 1000 / report.seconds / perClient,
      });
      if (report.errors.length > 0) console.log('Bot errors:', report.errors.slice(0, 5));
      // Let the rooms empty out before the next phase.
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  } finally {
    await app.server.close();
    await closeDb();
    await dropDatabase(adminUrl, name).catch(() => undefined);
    if (redisUrl) await deleteRedisPrefix(redisUrl, REDIS_PREFIX).catch(() => undefined);
  }

  const f = (n: number, d = 2) => n.toFixed(d);
  console.log(
    `\nLoad test (${SECONDS}s per phase, 20 Hz movement, ${process.platform}/${process.arch}, Node ${process.version})\n`,
  );
  console.log(
    '| Bots | Rooms | Connected | Patch mean / p95 / max (ms) | Patches/s | Event-loop p99 (ms) | Server CPU | Peak RSS / heap (MB) | Per client down / up (kbit/s) | Corrections |',
  );
  console.log('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    console.log(
      `| ${r.bots} | ${r.rooms} | ${r.connected}${r.failed ? ` (${r.failed} failed)` : ''} | ${f(r.patchMeanMs, 3)} / ${f(r.patchP95Ms, 3)} / ${f(r.patchMaxMs)} | ${f(r.patchesPerSecond, 1)} | ${f(r.loopP99Ms)} | ${f(r.cpuPercent, 1)}% | ${f(r.rssMb, 0)} / ${f(r.heapMb, 0)} | ${f(r.downKbps, 1)} / ${f(r.upKbps, 1)} | ${r.corrections} |`,
    );
  }
  const failed = results.some((r) => r.failed > 0 || r.connected < r.bots);
  process.exit(failed ? 1 : 0);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

async function deleteRedisPrefix(url: string, prefix: string) {
  const client = new Redis(url);
  try {
    let cursor = '0';
    do {
      const [next, keys] = await client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 500);
      cursor = next;
      if (keys.length > 0) await client.del(...keys);
    } while (cursor !== '0');
  } finally {
    client.disconnect();
  }
}

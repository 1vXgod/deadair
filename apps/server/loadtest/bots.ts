/**
 * Load-test bots (run as a child process so their CPU does not count as the server's).
 * Each bot joins over HTTP like a browser, consumes the seat over WebSocket and sends a
 * movement update at 20 Hz, walking a circle at walking speed. Reports bytes in/out.
 */
import { Client, type Room } from '@colyseus/sdk';
import {
  NETWORK_TICK_HZ,
  quantizePosition,
  quantizeYaw,
  ROOM_EVENTS,
  ROOM_MESSAGES,
  SPAWN_CENTER,
  WALK_SPEED,
  type JoinRoomResponse,
} from '@deadair/shared';

export interface BotJob {
  endpoint: string;
  origin: string;
  seconds: number;
  bots: { cookie: string; code: string }[];
}

export interface BotReport {
  connected: number;
  failed: number;
  bytesIn: number;
  bytesOut: number;
  messagesOut: number;
  corrections: number;
  seconds: number;
  errors: string[];
}

interface Transport {
  ws: { addEventListener(type: 'message', cb: (event: { data: unknown }) => void): void };
  send(data: Uint8Array): void;
}

function sizeOf(data: unknown): number {
  if (typeof data === 'string') return Buffer.byteLength(data);
  if (data instanceof ArrayBuffer) return data.byteLength;
  if (ArrayBuffer.isView(data)) return data.byteLength;
  return 0;
}

async function runBot(job: BotJob, bot: BotJob['bots'][number], index: number, report: BotReport) {
  const response = await fetch(`${job.endpoint}/rooms/${bot.code}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: bot.cookie, Origin: job.origin },
    body: '{}',
  });
  if (!response.ok) throw new Error(`join ${response.status} ${await response.text()}`);
  const { reservation } = (await response.json()) as JoinRoomResponse;
  const client = new Client(job.endpoint, {
    headers: { Cookie: bot.cookie, Origin: job.origin },
  });
  const room: Room = await client.consumeSeatReservation(reservation as never);
  const transport = (room.connection as unknown as { transport: Transport }).transport;
  transport.ws.addEventListener('message', (event) => {
    report.bytesIn += sizeOf(event.data);
  });
  const send = transport.send.bind(transport);
  transport.send = (data) => {
    report.bytesOut += data.byteLength;
    send(data);
  };
  for (const type of Object.values(ROOM_EVENTS)) {
    if (type !== ROOM_EVENTS.correction) room.onMessage(type, () => {});
  }
  report.connected++;

  room.onMessage(ROOM_EVENTS.correction, () => {
    report.corrections++;
  });
  // Walk a circle that starts at the spawn point (the server would correct a jump),
  // with a per-bot radius and direction, at 80% of walking speed.
  const radius = 3 + (index % 6);
  const heading = (index * 2 * Math.PI) / 20;
  const cx = SPAWN_CENTER.x + Math.cos(heading) * radius;
  const cz = SPAWN_CENTER.z + Math.sin(heading) * radius;
  const omega = (WALK_SPEED * 0.8) / radius;
  let angle = heading + Math.PI;
  const dt = 1 / NETWORK_TICK_HZ;
  const timer = setInterval(() => {
    angle += omega * dt;
    room.send(ROOM_MESSAGES.move, {
      x: quantizePosition(cx + Math.cos(angle) * radius),
      y: quantizePosition(SPAWN_CENTER.y),
      z: quantizePosition(cz + Math.sin(angle) * radius),
      yaw: quantizeYaw(angle + Math.PI / 2),
      state: 'walk',
    });
    report.messagesOut++;
  }, 1000 / NETWORK_TICK_HZ);
  return async () => {
    clearInterval(timer);
    await room.leave(true).catch(() => undefined);
  };
}

async function run(job: BotJob): Promise<BotReport> {
  const report: BotReport = {
    connected: 0,
    failed: 0,
    bytesIn: 0,
    bytesOut: 0,
    messagesOut: 0,
    corrections: 0,
    seconds: job.seconds,
    errors: [],
  };
  const stops: (() => Promise<void>)[] = [];
  // Join in small batches, as players arriving over a few seconds.
  for (let i = 0; i < job.bots.length; i += 5) {
    const batch = job.bots.slice(i, i + 5).map((bot, j) =>
      runBot(job, bot, i + j, report).then(
        (stop) => stops.push(stop),
        (error: unknown) => {
          report.failed++;
          report.errors.push(String(error));
        },
      ),
    );
    await Promise.all(batch);
  }
  // Measure the steady state only.
  report.bytesIn = 0;
  report.bytesOut = 0;
  report.messagesOut = 0;
  report.corrections = 0;
  process.send?.({ type: 'steady' });
  await new Promise((resolve) => setTimeout(resolve, job.seconds * 1000));
  const final = { ...report };
  await Promise.all(stops.map((stop) => stop()));
  return final;
}

process.on('message', (job: BotJob) => {
  run(job).then(
    (report) => {
      process.send?.({ type: 'report', report });
      setTimeout(() => process.exit(0), 200);
    },
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    },
  );
});

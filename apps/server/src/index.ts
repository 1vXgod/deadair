import { createDb, loadRootEnv } from '@deadair/db';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createMailer } from './mail/index.js';
import { startMaintenance } from './maintenance.js';

loadRootEnv();

const config = loadConfig();
const { db, close: closeDb } = createDb(config.databaseUrl);
const mailer = createMailer(config.mail, config.env);

const { server, sessions, rooms, hub } = await buildApp({
  config,
  db,
  mailer,
  realtime: true,
  logger:
    config.env === 'development'
      ? {
          level: config.logLevel,
          transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss' } },
        }
      : undefined,
});

const stopMaintenance = startMaintenance({ db, sessions, log: server.log, rooms, hub });

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  server.log.info({ signal }, 'shutting down');
  stopMaintenance();
  try {
    await server.close();
    await mailer.close?.();
    await closeDb();
    process.exit(0);
  } catch (error) {
    server.log.error({ err: error }, 'error during shutdown');
    process.exit(1);
  }
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
// Windows has no such signals. A parent process with a channel to this one closes that instead
// (the online playtest does), and then it also ends when the parent is gone.
if (process.connected) process.once('disconnect', () => void shutdown('disconnect'));

try {
  await server.listen({ host: config.host, port: config.port });
  server.log.info(
    `mail transport: ${config.mail.transport}; client origin(s): ${config.allowedOrigins.join(', ')}`,
  );
} catch (error) {
  server.log.error({ err: error }, 'failed to start');
  process.exit(1);
}

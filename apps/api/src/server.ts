import { buildApp } from './app';
import { loadConfig } from './config';
import { createPgDb } from './db/client';
import { PresenceHub } from './realtime/hub';
import { attachWs } from './realtime/ws';

const config = loadConfig(process.env);
const { db, close: closeDb } = await createPgDb(config.databaseUrl);
const hub = new PresenceHub({ tickHz: config.tickHz, graceMs: config.seatGraceSeconds * 1000 });
const app = await buildApp(
  { config, db, broadcaster: hub, moderator: hub, onUserUpdated: (u) => hub.onUserUpdated(u) },
  { logger: { level: process.env.LOG_LEVEL || 'info' } },
);
attachWs(app, hub, db);
await app.listen({ port: config.port, host: '0.0.0.0' });
hub.start();

let shuttingDown = false;
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'shutting down');
  hub.stop();
  try {
    // preClose hook in attachWs closes WebSocket clients with 1001 before the HTTP server stops.
    await app.close();
    await closeDb();
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, 'shutdown failed');
    process.exit(1);
  }
}
process.once('SIGTERM', (s) => void shutdown(s));
process.once('SIGINT', (s) => void shutdown(s));

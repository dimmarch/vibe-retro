import { buildApp, type Broadcaster } from './app';
import { loadConfig } from './config';
import { createPgDb } from './db/client';

const config = loadConfig(process.env);
const db = await createPgDb(config.databaseUrl);
// Placeholder until the realtime hub (Task 7) is wired in.
const broadcaster: Broadcaster = { broadcast() {} };
const app = await buildApp({ config, db, broadcaster });
await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`api listening on :${config.port}`);

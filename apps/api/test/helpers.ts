import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ServerMessage } from '@campfire/shared';
import { buildApp, type Broadcaster } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { createMemoryDb, type Db } from '../src/db/client';

export async function buildTestApp() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'campfire-test-'));
  const uploadsDir = path.join(tmp, 'uploads');
  const presetsDir = path.join(tmp, 'presets');
  fs.mkdirSync(uploadsDir);
  fs.mkdirSync(presetsDir);
  const config: Config = { ...loadConfig({}), uploadsDir, presetsDir };
  const db: Db = await createMemoryDb();
  const broadcasts: { roomId: string; msg: ServerMessage }[] = [];
  const broadcaster: Broadcaster = { broadcast: (roomId, msg) => void broadcasts.push({ roomId, msg }) };
  const app = await buildApp({ config, db, broadcaster });
  return { app, db, broadcasts, config };
}

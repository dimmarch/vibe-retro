import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ServerMessage, UserDto } from '@campfire/shared';
import { buildApp, type Broadcaster } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { createMemoryDb, type Db } from '../src/db/client';

export async function buildTestApp(overrides: Partial<Config> = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'campfire-test-'));
  const uploadsDir = path.join(tmp, 'uploads');
  const presetsDir = path.join(tmp, 'presets');
  fs.mkdirSync(uploadsDir);
  fs.mkdirSync(presetsDir);
  const config: Config = { ...loadConfig({}), uploadsDir, presetsDir, ...overrides };
  const db: Db = await createMemoryDb();
  const broadcasts: { roomId: string; msg: ServerMessage }[] = [];
  const broadcaster: Broadcaster = { broadcast: (roomId, msg) => void broadcasts.push({ roomId, msg }) };
  const userUpdates: UserDto[] = [];
  const app = await buildApp({ config, db, broadcaster, onUserUpdated: (u) => void userUpdates.push(u) });
  return { app, db, broadcasts, config, userUpdates };
}

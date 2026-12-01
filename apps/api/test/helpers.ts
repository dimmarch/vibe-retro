import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ServerMessage, UserDto } from '@campfire/shared';
import { buildApp, type AppDeps, type Broadcaster } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { createMemoryDb } from '../src/db/client';

export async function buildTestApp(
  overrides: Partial<Config> = {},
  deps: Partial<Pick<AppDeps, 'broadcaster' | 'onUserUpdated'>> = {},
) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'campfire-test-'));
  const uploadsDir = path.join(tmp, 'uploads');
  const presetsDir = path.join(tmp, 'presets');
  fs.mkdirSync(uploadsDir);
  fs.mkdirSync(presetsDir);
  const config: Config = { ...loadConfig({}), uploadsDir, presetsDir, ...overrides };
  const { db, close: closeDb } = await createMemoryDb();
  const broadcasts: { roomId: string; msg: ServerMessage }[] = [];
  const broadcaster: Broadcaster = deps.broadcaster ?? {
    broadcast: (roomId, msg) => void broadcasts.push({ roomId, msg }),
  };
  const userUpdates: UserDto[] = [];
  const onUserUpdated = deps.onUserUpdated ?? ((u: UserDto) => void userUpdates.push(u));
  const app = await buildApp({ config, db, broadcaster, onUserUpdated });
  app.addHook('onClose', async () => {
    await closeDb();
  });
  return { app, db, broadcasts, config, userUpdates };
}

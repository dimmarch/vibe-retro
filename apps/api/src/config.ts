import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type Config = {
  port: number;
  databaseUrl: string;
  uploadsDir: string;
  presetsDir: string;
  maxUploadMb: number;
  photoSize: number;
  tickHz: number;
  seatGraceSeconds: number;
};

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function intVar(env: NodeJS.ProcessEnv, name: string, def: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`Invalid ${name}: expected a positive integer, got "${raw}"`);
  }
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  return {
    port: intVar(env, 'API_PORT', 3000),
    databaseUrl: env.DATABASE_URL || 'postgres://campfire:campfire@localhost:5432/campfire',
    uploadsDir: env.UPLOADS_DIR || '/data/uploads',
    presetsDir: env.PRESETS_DIR || path.join(apiRoot, 'assets', 'presets'),
    maxUploadMb: intVar(env, 'MAX_UPLOAD_MB', 5),
    photoSize: intVar(env, 'PHOTO_SIZE', 256),
    tickHz: intVar(env, 'TICK_HZ', 15),
    seatGraceSeconds: intVar(env, 'SEAT_GRACE_SECONDS', 10),
  };
}

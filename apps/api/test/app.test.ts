import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config';
import { newRoomId } from '../src/services/ids';
import { buildApp } from '../src/app';
import { createMemoryDb } from '../src/db/client';
import { PresenceHub } from '../src/realtime/hub';
import { buildTestApp } from './helpers';

describe('app', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    ({ app } = await buildTestApp());
  });
  afterAll(() => app.close());

  it('GET /api/health returns ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });
});

describe('unexpected errors', () => {
  it('returns 500 without leaking details and logs the error', async () => {
    const lines: string[] = [];
    const stream = { write: (l: string) => void lines.push(l) };
    const { db, close: closeDb } = await createMemoryDb();
    const app = await buildApp(
      {
        config: loadConfig({}),
        db,
        broadcaster: { broadcast() {}, sendToUser() {} },
        moderator: new PresenceHub({ tickHz: 50, graceMs: 200 }),
      },
      { logger: { level: 'error', stream } },
    );
    app.get('/api/boom', async () => {
      throw new Error('secret db password');
    });
    const res = await app.inject({ method: 'GET', url: '/api/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'internal' });
    expect(res.body).not.toContain('secret');
    expect(lines.some((l) => l.includes('secret db password'))).toBe(true);
    await app.close();
    await closeDb();
  });
});

describe('loadConfig', () => {
  it('provides defaults', () => {
    const c = loadConfig({});
    expect(c).toMatchObject({ maxUploadMb: 5, photoSize: 256, tickHz: 15, seatGraceSeconds: 10 });
  });
  it('throws naming the bad variable', () => {
    expect(() => loadConfig({ TICK_HZ: 'abc' })).toThrow(/TICK_HZ/);
  });
});

describe('newRoomId', () => {
  it('is 6 lowercase base36 chars', () => {
    for (let i = 0; i < 200; i++) expect(newRoomId()).toMatch(/^[0-9a-z]{6}$/);
  });
});

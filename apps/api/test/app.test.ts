import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config';
import { newRoomId } from '../src/services/ids';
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
  it('is 8 base62 chars', () => {
    for (let i = 0; i < 50; i++) expect(newRoomId()).toMatch(/^[0-9A-Za-z]{8}$/);
  });
});

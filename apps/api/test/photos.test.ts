import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { buildTestApp } from './helpers';
import { LEGACY_PRESETS } from '../src/routes/presets';

const realPresets = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'presets');

function multipart(filename: string, contentType: string, data: Buffer) {
  const boundary = '----campfiretest';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, data, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

const png = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 80, b: 40 } } })
    .png()
    .toBuffer();

describe('photos', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    ({ app } = await buildTestApp({ maxUploadMb: 5, presetsDir: realPresets }));
  });
  afterAll(() => app.close());

  const upload = (filename: string, type: string, data: Buffer) =>
    app.inject({ method: 'POST', url: '/api/uploads/photo', ...multipart(filename, type, data) });

  it('stores a 1000x600 png as 256x256 webp', async () => {
    const res = await upload('a.png', 'image/png', await png(1000, 600));
    expect(res.statusCode).toBe(201);
    const { ref } = res.json<{ ref: string }>();
    expect(ref).toMatch(/^[0-9a-f-]{36}\.webp$/);
    const got = await app.inject({ method: 'GET', url: `/api/photos/${ref}` });
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('image/webp');
    expect(got.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const meta = await sharp(got.rawPayload).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 256, height: 256 });
  });

  it('rejects a text file claiming image/png with 400 and stays healthy', async () => {
    const res = await upload('a.png', 'image/png', Buffer.from('definitely not an image'));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'Файл не является изображением' });
    expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
  });

  it('rejects a non-image mime type with 400', async () => {
    const res = await upload('a.gif', 'image/gif', await png(10, 10));
    expect(res.statusCode).toBe(400);
  });

  it('rejects a request without a file with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/uploads/photo',
      headers: { 'content-type': 'multipart/form-data; boundary=x' },
      payload: '--x--\r\n',
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects a 6 MB file with 413 and stays healthy', async () => {
    const res = await upload('big.png', 'image/png', Buffer.alloc(6 * 1024 * 1024, 1));
    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual({ error: 'Файл больше 5 МБ' });
    expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
  });

  it('does not allow path traversal or malformed refs', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/photos/..%2F..%2Fetc%2Fpasswd' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/photos/nope.webp' })).statusCode).toBe(404);
    const missing = '00000000-0000-0000-0000-000000000000.webp';
    expect((await app.inject({ method: 'GET', url: `/api/photos/${missing}` })).statusCode).toBe(404);
  });
});

describe('presets', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    ({ app } = await buildTestApp({ presetsDir: realPresets }));
  });
  afterAll(() => app.close());

  it('ships 26 presets', () => {
    expect(fs.readdirSync(realPresets).filter((f) => f.endsWith('.png'))).toHaveLength(26);
  });

  it('returns 5 unique ids by default, all servable as png', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/presets/photos?count=5' });
    expect(res.statusCode).toBe(200);
    const { ids } = res.json<{ ids: string[] }>();
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    for (const id of ids) {
      const img = await app.inject({ method: 'GET', url: `/api/presets/photos/${id}` });
      expect(img.statusCode).toBe(200);
      expect(img.headers['content-type']).toBe('image/png');
    }
    const def = await app.inject({ method: 'GET', url: '/api/presets/photos' });
    expect(def.json<{ ids: string[] }>().ids).toHaveLength(5);
  });

  it('maps every old DiceBear id to a human face', () => {
    const old = ['fun-emoji', 'bottts', 'thumbs', 'big-smile'].flatMap((s) => [1, 2, 3, 4, 5].map((i) => `${s}-${i}`));
    expect(Object.keys(LEGACY_PRESETS)).toEqual(old);
    expect(Object.values(LEGACY_PRESETS)).toEqual(Array.from({ length: 20 }, (_, i) => `human-${i + 1}`));
  });

  it('serves a legacy preset id as its new face', async () => {
    const legacy = await app.inject({ method: 'GET', url: '/api/presets/photos/bottts-3' });
    expect(legacy.statusCode).toBe(200);
    expect(legacy.headers['content-type']).toBe('image/png');
    const fresh = await app.inject({ method: 'GET', url: `/api/presets/photos/${LEGACY_PRESETS['bottts-3']}` });
    expect(legacy.rawPayload.equals(fresh.rawPayload)).toBe(true);
  });

  it('never lists legacy ids', async () => {
    const { ids } = (await app.inject({ method: 'GET', url: '/api/presets/photos?count=20' })).json<{ ids: string[] }>();
    expect(ids.filter((id) => /^(fun-emoji|bottts|thumbs|big-smile)-/.test(id))).toEqual([]);
  });

  it('validates count and ids', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/presets/photos?count=20' })).json().ids).toHaveLength(20);
    expect((await app.inject({ method: 'GET', url: '/api/presets/photos?count=0' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/presets/photos?count=21' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/presets/photos/nope' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/presets/photos/..%2Fpackage.json' })).statusCode).toBe(404);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { UserDto } from '@campfire/shared';
import type { Config } from '../src/config';
import type { Db } from '../src/db/client';
import { photos, users } from '../src/db/schema';
import { buildTestApp } from './helpers';

const outfit = { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' };
const preset = { kind: 'preset', ref: 'human-1' } as const;

describe('photo gallery publication', () => {
  let app: FastifyInstance;
  let db: Db;
  let config: Config;
  beforeAll(async () => {
    ({ app, db, config } = await buildTestApp());
  });
  afterAll(() => app.close());

  const uploadFile = (): string => {
    const ref = `${randomUUID()}.webp`;
    fs.writeFileSync(path.join(config.uploadsDir, ref), 'webp');
    return ref;
  };
  const upload = (ref: string) => ({ kind: 'upload', ref }) as const;

  const create = (avatar: { kind: 'upload' | 'preset'; ref: string }, name = 'Ваня') =>
    app.inject({ method: 'POST', url: '/api/users', payload: { name, avatar, outfit } });

  const createUser = async (avatar: { kind: 'upload' | 'preset'; ref: string } = preset): Promise<string> => {
    const res = await create(avatar);
    expect(res.statusCode).toBe(201);
    return res.json<UserDto>().id;
  };

  const patch = (id: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'PATCH', url: `/api/users/${id}`, headers: { 'x-user-id': id }, payload });

  const photoRow = async (ref: string) => (await db.select().from(photos).where(eq(photos.ref, ref)))[0];

  it('publishes an uploaded photo when a user is created with it', async () => {
    const ref = uploadFile();
    const id = await createUser(upload(ref));
    const row = await photoRow(ref);
    expect(row).toMatchObject({ ref, authorId: id, deletedAt: null });
  });

  it('publishes on profile update', async () => {
    const id = await createUser();
    const ref = uploadFile();
    const res = await patch(id, { avatar: upload(ref) });
    expect(res.statusCode).toBe(200);
    expect(await photoRow(ref)).toMatchObject({ authorId: id, deletedAt: null });
  });

  it('rejects an upload ref with no file', async () => {
    const ref = `${randomUUID()}.webp`;
    const name = `Нет фото ${randomUUID().slice(0, 8)}`;
    const res = await create(upload(ref), name);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'Фото не найдено' });
    expect(await db.select().from(users).where(eq(users.name, name))).toEqual([]);
    expect(await photoRow(ref)).toBeUndefined();
  });

  it('rejects an upload ref with no file on profile update and keeps the profile', async () => {
    const id = await createUser();
    const res = await patch(id, { name: 'Другое', avatar: upload(`${randomUUID()}.webp`) });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'Фото не найдено' });
    const [row] = await db.select().from(users).where(eq(users.id, id));
    expect(row).toMatchObject({ name: 'Ваня', avatarKind: 'preset' });
  });

  it('keeps the first author when another user saves the same photo', async () => {
    const ref = uploadFile();
    const first = await createUser(upload(ref));
    const second = await createUser(upload(ref));
    const third = await createUser();
    expect((await patch(third, { avatar: upload(ref) })).statusCode).toBe(200);
    expect(second).not.toBe(first);
    expect(await photoRow(ref)).toMatchObject({ authorId: first, deletedAt: null });
  });

  it('does not republish a photo its author removed', async () => {
    const ref = uploadFile();
    const author = await createUser(upload(ref));
    await db.update(photos).set({ deletedAt: new Date() }).where(eq(photos.ref, ref));
    const other = await createUser();
    const res = await patch(other, { avatar: upload(ref) });
    expect(res.statusCode).toBe(200);
    const row = await photoRow(ref);
    expect(row!.deletedAt).not.toBeNull();
    expect(row!.authorId).toBe(author);
  });

  it('saves a name-only change when the photo file is gone but the photo is in the gallery', async () => {
    const ref = uploadFile();
    const id = await createUser(upload(ref));
    fs.unlinkSync(path.join(config.uploadsDir, ref));
    const res = await patch(id, { name: 'Петя', avatar: upload(ref) });
    expect(res.statusCode).toBe(200);
    expect(res.json<UserDto>().name).toBe('Петя');
  });

  it('does not touch the gallery for presets', async () => {
    const before = await db.select().from(photos);
    const id = await createUser({ kind: 'preset', ref: 'animal-2' });
    expect((await patch(id, { avatar: { kind: 'preset', ref: 'human-3' } })).statusCode).toBe(200);
    expect(await db.select().from(photos)).toEqual(before);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { GalleryPhotoDto, UserDto } from '@campfire/shared';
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

  describe('a ref outside the uploads dir', () => {
    const evil = '../package.json';
    // The traversal target exists, so only the ref shape check stands between it and the gallery.
    beforeAll(() => fs.writeFileSync(path.join(config.uploadsDir, evil), '{}'));

    it('is rejected on create with no user and no photo', async () => {
      const name = `Обход ${randomUUID().slice(0, 8)}`;
      const res = await create(upload(evil), name);
      expect(res.statusCode).toBe(400);
      expect(await db.select().from(users).where(eq(users.name, name))).toEqual([]);
      expect(await photoRow(evil)).toBeUndefined();
    });

    it('is rejected on profile update and keeps the profile', async () => {
      const id = await createUser();
      const res = await patch(id, { name: 'Другое', avatar: upload(evil) });
      expect(res.statusCode).toBe(400);
      const [row] = await db.select().from(users).where(eq(users.id, id));
      expect(row).toMatchObject({ name: 'Ваня', avatarKind: 'preset', avatarRef: 'human-1' });
      expect(await photoRow(evil)).toBeUndefined();
    });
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

  describe('list and remove', () => {
    const list = (id?: string) =>
      app.inject({ method: 'GET', url: '/api/photos', headers: id ? { 'x-user-id': id } : {} });
    const del = (ref: string, id?: string) =>
      app.inject({ method: 'DELETE', url: `/api/photos/${ref}`, headers: id ? { 'x-user-id': id } : {} });

    it('lists live photos newest first', async () => {
      const a = uploadFile();
      const b = uploadFile();
      const c = uploadFile();
      const author = await createUser(upload(a));
      await db.update(photos).set({ createdAt: new Date('2100-01-01') }).where(eq(photos.ref, a));
      await patch(author, { avatar: upload(b) });
      await db.update(photos).set({ createdAt: new Date('2100-01-03') }).where(eq(photos.ref, b));
      await patch(author, { avatar: upload(c) });
      await db.update(photos).set({ createdAt: new Date('2100-01-02') }).where(eq(photos.ref, c));
      const res = await list(author);
      expect(res.statusCode).toBe(200);
      const refs = res.json<{ photos: GalleryPhotoDto[] }>().photos;
      expect(refs.slice(0, 3)).toEqual([
        { ref: b, mine: true },
        { ref: c, mine: true },
        { ref: a, mine: true },
      ]);
      await db.update(photos).set({ deletedAt: new Date() }).where(eq(photos.ref, c));
      const after = (await list()).json<{ photos: { ref: string }[] }>().photos.map((p) => p.ref);
      expect(after).not.toContain(c);
    });

    it('recognises the caller by X-Campfire-User', async () => {
      const a = uploadFile();
      const author = await createUser(upload(a));
      const res = await app.inject({ method: 'GET', url: '/api/photos', headers: { 'x-campfire-user': author } });
      const mine = res.json<{ photos: GalleryPhotoDto[] }>().photos.find((p) => p.ref === a);
      expect(mine).toEqual({ ref: a, mine: true });
    });

    it('marks only the caller\'s photos as mine and never exposes author ids', async () => {
      const own = uploadFile();
      const foreign = uploadFile();
      const me = await createUser(upload(own));
      const other = await createUser(upload(foreign));
      const res = await list(me);
      expect(res.statusCode).toBe(200);
      const body = res.json<{ photos: GalleryPhotoDto[] }>();
      expect(res.body).not.toContain(other);
      expect(res.body).not.toContain('authorId');
      for (const p of body.photos) expect(Object.keys(p).sort()).toEqual(['mine', 'ref']);
      expect(body.photos.find((p) => p.ref === own)).toEqual({ ref: own, mine: true });
      expect(body.photos.find((p) => p.ref === foreign)).toEqual({ ref: foreign, mine: false });
      expect(body.photos.filter((p) => p.mine).every((p) => p.ref !== foreign)).toBe(true);
    });

    it('lists every photo as not mine without a valid user', async () => {
      const ref = uploadFile();
      const author = await createUser(upload(ref));
      for (const id of [undefined, 'not-a-uuid', randomUUID()]) {
        const res = await list(id);
        expect(res.statusCode).toBe(200);
        const body = res.json<{ photos: GalleryPhotoDto[] }>();
        expect(body.photos.length).toBeGreaterThan(0);
        expect(body.photos.every((p) => p.mine === false)).toBe(true);
        expect(res.body).not.toContain(author);
      }
    });

    it('lets the author remove a photo; the file is still served', async () => {
      const ref = uploadFile();
      const id = await createUser(upload(ref));
      const res = await del(ref, id);
      expect(res.statusCode).toBe(204);
      const refs = (await list()).json<{ photos: { ref: string }[] }>().photos.map((p) => p.ref);
      expect(refs).not.toContain(ref);
      expect((await app.inject({ method: 'GET', url: `/api/photos/${ref}` })).statusCode).toBe(200);
      expect((await photoRow(ref))!.deletedAt).not.toBeNull();
    });

    it('forbids removing someone else\'s photo', async () => {
      const ref = uploadFile();
      await createUser(upload(ref));
      const other = await createUser();
      const res = await del(ref, other);
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ error: 'Нельзя удалить чужое фото' });
      expect((await photoRow(ref))!.deletedAt).toBeNull();
    });

    it('404s on a repeated or unknown removal', async () => {
      const ref = uploadFile();
      const id = await createUser(upload(ref));
      await del(ref, id);
      const again = await del(ref, id);
      expect(again.statusCode).toBe(404);
      expect(again.json()).toMatchObject({ error: 'Фото не найдено' });
      expect((await del(`${randomUUID()}.webp`, id)).statusCode).toBe(404);
    });

    it('requires a user', async () => {
      const ref = uploadFile();
      await createUser(upload(ref));
      expect((await del(ref)).statusCode).toBe(401);
    });
  });
});

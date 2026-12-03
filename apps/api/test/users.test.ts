import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { UserDto } from '@campfire/shared';
import { buildTestApp } from './helpers';

const body = (over: Record<string, unknown> = {}) => ({
  name: 'Ваня',
  avatar: { kind: 'preset', ref: 'bottts-1' },
  outfit: { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' },
  ...over,
});

describe('users', () => {
  let app: FastifyInstance;
  let userUpdates: UserDto[];
  beforeAll(async () => {
    ({ app, userUpdates } = await buildTestApp());
  });
  afterAll(() => app.close());

  const create = async (over: Record<string, unknown> = {}) => {
    const input = body(over);
    const res = await app.inject({ method: 'POST', url: '/api/users', payload: input });
    const payload = { ...input, id: res.statusCode === 201 ? res.json<UserDto>().id : '' };
    return { res, payload };
  };

  it('creates a user and returns the same one on GET', async () => {
    const { res, payload } = await create();
    expect(res.statusCode).toBe(201);
    const created = res.json<UserDto>();
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created).toEqual({ id: payload.id, name: 'Ваня', avatar: payload.avatar, outfit: payload.outfit });
    const got = await app.inject({ method: 'GET', url: `/api/users/${created.id}` });
    expect(got.statusCode).toBe(200);
    expect(got.json()).toEqual(created);
  });

  it('trims the name', async () => {
    const { res } = await create({ name: '  Ваня ' });
    expect(res.statusCode).toBe(201);
    expect(res.json<UserDto>().name).toBe('Ваня');
  });

  it('rejects an invalid outfit with 400', async () => {
    const { res } = await create({ outfit: { top: 'cape', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' } });
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 for an unknown or malformed id', async () => {
    expect((await app.inject({ method: 'GET', url: `/api/users/${randomUUID()}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/users/not-a-uuid' })).statusCode).toBe(404);
  });

  it('PATCH own profile updates it and notifies onUserUpdated', async () => {
    const { payload } = await create();
    userUpdates.length = 0;
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/users/${payload.id}`,
      headers: { 'x-user-id': payload.id },
      payload: { name: '  Петя ' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<UserDto>()).toMatchObject({ id: payload.id, name: 'Петя', outfit: payload.outfit });
    expect(userUpdates).toHaveLength(1);
    expect(userUpdates[0]!.name).toBe('Петя');
    const got = await app.inject({ method: 'GET', url: `/api/users/${payload.id}` });
    expect(got.json<UserDto>().name).toBe('Петя');
  });

  it('stores and returns the accessory seed on POST, GET and PATCH', async () => {
    const outfit = { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue', gearSeed: 'seed-1' };
    const { res, payload } = await create({ outfit });
    expect(res.statusCode).toBe(201);
    expect(res.json<UserDto>().outfit.gearSeed).toBe('seed-1');
    const got = await app.inject({ method: 'GET', url: `/api/users/${payload.id}` });
    expect(got.json<UserDto>().outfit.gearSeed).toBe('seed-1');
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/users/${payload.id}`,
      headers: { 'x-user-id': payload.id },
      payload: { outfit: { ...outfit, gearSeed: 'seed-2' } },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json<UserDto>().outfit.gearSeed).toBe('seed-2');
  });

  it("PATCH someone else's profile is 403", async () => {
    const a = (await create()).payload;
    const b = (await create()).payload;
    userUpdates.length = 0;
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/users/${a.id}`,
      headers: { 'x-user-id': b.id },
      payload: { name: 'Хакер' },
    });
    expect(res.statusCode).toBe(403);
    expect(userUpdates).toHaveLength(0);
    expect((await app.inject({ method: 'GET', url: `/api/users/${a.id}` })).json<UserDto>().name).toBe('Ваня');
  });

  it('PATCH accepts the caller id in X-Campfire-User', async () => {
    const { payload } = await create();
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/users/${payload.id}`,
      headers: { 'x-campfire-user': payload.id },
      payload: { name: 'Петя' },
    });
    expect(res.statusCode).toBe(200);
  });

  it('PATCH with an unknown X-Campfire-User is 401', async () => {
    const { payload } = await create();
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/users/${payload.id}`,
      headers: { 'x-campfire-user': randomUUID() },
      payload: { name: 'X' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('PATCH without a valid X-User-Id is 401', async () => {
    const { payload } = await create();
    const url = `/api/users/${payload.id}`;
    const patch = (headers: Record<string, string>) =>
      app.inject({ method: 'PATCH', url, headers, payload: { name: 'X' } });
    expect((await patch({})).statusCode).toBe(401);
    expect((await patch({ 'x-user-id': 'not-a-uuid' })).statusCode).toBe(401);
    expect((await patch({ 'x-user-id': randomUUID() })).statusCode).toBe(401);
  });
});

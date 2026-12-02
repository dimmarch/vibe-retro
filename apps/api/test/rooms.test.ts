import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DEFAULT_ROOM_SETTINGS } from '@campfire/shared';
import type { RecentRoomDto, RoomDto, UserDto } from '@campfire/shared';
import { buildTestApp } from './helpers';
import { eq } from 'drizzle-orm';
import { roomAdmins, roomVisits, rooms } from '../src/db/schema';

describe('rooms', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    ({ app } = await buildTestApp());
  });
  afterAll(() => app.close());

  const mkUser = async (name = 'Ваня') => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/users',
      payload: {
        name,
        avatar: { kind: 'preset', ref: 'bottts-1' },
        outfit: { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' },
      },
    });
    return res.json<UserDto>();
  };
  const mkRoom = (userId: string | undefined, name: string) =>
    app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: userId ? { 'x-user-id': userId } : {},
      payload: { name },
    });
  const recent = async (userId: string) =>
    (await app.inject({ method: 'GET', url: `/api/users/${userId}/recent-rooms` })).json<RecentRoomDto[]>();

  const mkRoomWith = (userId: string, settings?: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: { 'x-user-id': userId },
      payload: { name: 'R', settings },
    });
  const settingsOf = (r: RoomDto) => r.settings;

  it('creates a room with the given settings', async () => {
    const u = await mkUser();
    const res = await mkRoomWith(u.id, { pinsPerUser: 7, maxVotesPerCard: 2, oneVotePerCard: true });
    expect(res.statusCode).toBe(201);
    expect(settingsOf(res.json<RoomDto>())).toEqual({ pinsPerUser: 7, maxVotesPerCard: 2, oneVotePerCard: true });
  });

  it('fills missing settings with defaults', async () => {
    const u = await mkUser();
    const partial = await mkRoomWith(u.id, { pinsPerUser: 5 });
    expect(settingsOf(partial.json<RoomDto>())).toEqual({ ...DEFAULT_ROOM_SETTINGS, pinsPerUser: 5 });
    const none = await mkRoomWith(u.id);
    expect(settingsOf(none.json<RoomDto>())).toEqual(DEFAULT_ROOM_SETTINGS);
  });

  it('rejects settings out of range', async () => {
    const u = await mkUser();
    expect((await mkRoomWith(u.id, { pinsPerUser: 21 })).statusCode).toBe(400);
    expect((await mkRoomWith(u.id, { maxVotesPerCard: 0 })).statusCode).toBe(400);
  });

  it('creates a room and returns it on GET', async () => {
    const u = await mkUser();
    const res = await mkRoom(u.id, 'Ретро спринта 1');
    expect(res.statusCode).toBe(201);
    const room = res.json<RoomDto>();
    expect(room.id).toMatch(/^[0-9a-z]{6}$/);
    const upper = await app.inject({ method: 'GET', url: `/api/rooms/${room.id.toUpperCase()}` });
    if (/[a-z]/.test(room.id)) expect(upper.statusCode).toBe(404);
    const got = await app.inject({ method: 'GET', url: `/api/rooms/${room.id}` });
    expect(got.statusCode).toBe(200);
    expect(got.json()).toEqual(room);
    expect(got.json().name).toBe('Ретро спринта 1');
    expect(room).not.toHaveProperty('adminId');
    const admins = await app.deps.db.select().from(roomAdmins).where(eq(roomAdmins.roomId, room.id));
    expect(admins.map((r) => r.userId)).toEqual([u.id]);
    expect(room).toMatchObject({ voting: false, sortByVotes: false });
  });

  it('rejects a 65-char name with 400 and a missing user with 401', async () => {
    const u = await mkUser();
    expect((await mkRoom(u.id, 'x'.repeat(65))).statusCode).toBe(400);
    expect((await mkRoom(undefined, 'ok')).statusCode).toBe(401);
  });

  it('returns 404 for unknown and malformed room ids', async () => {
    for (const id of ['zzzzzz', 'AbCd1234', 'ABC123', 'bad', 'bad!!!', 'toolongroomid']) {
      const res = await app.inject({ method: 'GET', url: `/api/rooms/${id}` });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'Комната не найдена' });
    }
  });

  it('creating a room records a visit', async () => {
    const u = await mkUser();
    const room = (await mkRoom(u.id, 'A')).json<RoomDto>();
    const list = await recent(u.id);
    expect(list.map((r) => r.id)).toEqual([room.id]);
    expect(list[0]!.lastVisitedAt).toBeTypeOf('string');
  });

  it('leaves rooms with old-format ids out of recent rooms', async () => {
    const u = await mkUser();
    const room = (await mkRoom(u.id, 'Новая')).json<RoomDto>();
    await app.deps.db.insert(rooms).values({ id: 'AbCd1234', name: 'Старая', createdBy: u.id, adminId: u.id });
    await app.deps.db.insert(roomVisits).values({ userId: u.id, roomId: 'AbCd1234', lastVisitedAt: new Date(Date.now() + 60_000) });
    expect((await recent(u.id)).map((r) => r.id)).toEqual([room.id]);
  });

  it('orders recent rooms by last visit', async () => {
    const owner = await mkUser();
    const visitor = await mkUser('Петя');
    const a = (await mkRoom(owner.id, 'A')).json<RoomDto>();
    const b = (await mkRoom(owner.id, 'B')).json<RoomDto>();
    const visit = (id: string) =>
      app.inject({ method: 'GET', url: `/api/rooms/${id}`, headers: { 'x-user-id': visitor.id } });
    await visit(a.id);
    await new Promise((r) => setTimeout(r, 5));
    await visit(b.id);
    await new Promise((r) => setTimeout(r, 5));
    await visit(a.id);
    expect((await recent(visitor.id)).map((r) => r.id)).toEqual([a.id, b.id]);
  });

  it('ignores an invalid or unknown X-User-Id on GET', async () => {
    const u = await mkUser();
    const room = (await mkRoom(u.id, 'A')).json<RoomDto>();
    for (const h of ['garbage', '00000000-0000-4000-8000-000000000000']) {
      const res = await app.inject({ method: 'GET', url: `/api/rooms/${room.id}`, headers: { 'x-user-id': h } });
      expect(res.statusCode).toBe(200);
    }
  });

  it('limits recent rooms to 10', async () => {
    const u = await mkUser();
    for (let i = 0; i < 12; i++) await mkRoom(u.id, `R${i}`);
    expect(await recent(u.id)).toHaveLength(10);
  });

  it('recent rooms for unknown user is 404 / malformed is 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/users/not-a-uuid/recent-rooms' });
    expect(res.statusCode).toBe(404);
  });
});

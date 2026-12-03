import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { CardDto, RoomDto, ServerMessage, UserDto } from '@campfire/shared';
import { buildTestApp } from './helpers';

describe('cards', () => {
  let app: FastifyInstance;
  let broadcasts: { roomId: string; msg: ServerMessage }[];
  beforeAll(async () => {
    ({ app, broadcasts } = await buildTestApp());
  });
  afterAll(() => app.close());

  const mkUser = async (name: string) =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/users',
        payload: {
          name,
          avatar: { kind: 'preset', ref: 'bottts-1' },
          outfit: { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' },
        },
      })
    ).json<UserDto>();
  const setup = async () => {
    const a = await mkUser('Аня');
    const b = await mkUser('Боря');
    const room = (
      await app.inject({ method: 'POST', url: '/api/rooms', headers: { 'x-user-id': a.id }, payload: { name: 'R' } })
    ).json<RoomDto>();
    return { a, b, room };
  };
  const addCard = (roomId: string, userId: string, payload: Record<string, unknown> = { type: 'good', text: 'hello' }) =>
    app.inject({ method: 'POST', url: `/api/rooms/${roomId}/cards`, headers: { 'x-user-id': userId }, payload });
  const list = async (roomId: string) =>
    (await app.inject({ method: 'GET', url: `/api/rooms/${roomId}/cards` })).json<CardDto[]>();

  it('creates a card authored by the creator and broadcasts', async () => {
    const { a, room } = await setup();
    const res = await addCard(room.id, a.id);
    expect(res.statusCode).toBe(201);
    const card = res.json<CardDto>();
    expect(card).toMatchObject({ roomId: room.id, type: 'good', text: 'hello', stackId: null, stackPos: null, votes: 0, votesRev: 0 });
    expect(card.author).toEqual({ id: a.id, name: 'Аня', avatar: a.avatar });
    expect(broadcasts).toContainEqual({ roomId: room.id, msg: { t: 'card_created', card } });
    expect(await list(room.id)).toEqual([card]);
  });

  it('lists cards by createdAt ascending', async () => {
    const { a, room } = await setup();
    const c1 = (await addCard(room.id, a.id, { type: 'good', text: '1' })).json<CardDto>();
    await new Promise((r) => setTimeout(r, 5));
    const c2 = (await addCard(room.id, a.id, { type: 'bad', text: '2' })).json<CardDto>();
    expect((await list(room.id)).map((c) => c.id)).toEqual([c1.id, c2.id]);
  });

  it('validates body and auth', async () => {
    const { a, room } = await setup();
    expect((await addCard(room.id, a.id, { type: 'nope', text: 'x' })).statusCode).toBe(400);
    expect((await addCard(room.id, a.id, { type: 'good', text: 'x'.repeat(501) })).statusCode).toBe(400);
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/cards`,
      payload: { type: 'good', text: 'x' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('lets the room admin edit someone else\'s card; author stays the same', async () => {
    const { a, b, room } = await setup();
    const card = (await addCard(room.id, b.id)).json<CardDto>();
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/cards/${card.id}`,
      headers: { 'x-user-id': a.id },
      payload: { text: 'edited', type: 'idea' },
    });
    expect(res.statusCode).toBe(200);
    const updated = res.json<CardDto>();
    expect(updated).toMatchObject({ id: card.id, text: 'edited', type: 'idea' });
    expect(updated.author.id).toBe(b.id);
    expect(broadcasts).toContainEqual({ roomId: room.id, msg: { t: 'card_updated', card: updated } });
    expect((await list(room.id))[0]).toEqual(updated);
  });

  it('rejects an empty PATCH with 400', async () => {
    const { a, room } = await setup();
    const card = (await addCard(room.id, a.id)).json<CardDto>();
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/cards/${card.id}`,
      headers: { 'x-user-id': a.id },
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('lets the author edit their own card', async () => {
    const { b, room } = await setup();
    const card = (await addCard(room.id, b.id)).json<CardDto>();
    const res = await app.inject({ method: 'PATCH', url: `/api/cards/${card.id}`, headers: { 'x-user-id': b.id }, payload: { text: 'mine' } });
    expect(res.statusCode).toBe(200);
    expect(res.json<CardDto>().text).toBe('mine');
  });

  it('rejects editing someone else\'s card with 403', async () => {
    const { a, b, room } = await setup();
    const card = (await addCard(room.id, a.id)).json<CardDto>();
    const res = await app.inject({ method: 'PATCH', url: `/api/cards/${card.id}`, headers: { 'x-user-id': b.id }, payload: { text: 'hacked' } });
    expect(res.statusCode).toBe(403);
    expect(res.body).toContain('Можно менять только свои карточки');
    expect((await list(room.id))[0]!.text).toBe('hello');
  });

  it('rejects changing the type of someone else\'s card', async () => {
    const { a, b, room } = await setup();
    const card = (await addCard(room.id, a.id)).json<CardDto>();
    const res = await app.inject({ method: 'PATCH', url: `/api/cards/${card.id}`, headers: { 'x-user-id': b.id }, payload: { type: 'bad' } });
    expect(res.statusCode).toBe(403);
    expect((await list(room.id))[0]!.type).toBe('good');
  });

  it('rejects deleting someone else\'s card', async () => {
    const { a, b, room } = await setup();
    const card = (await addCard(room.id, a.id)).json<CardDto>();
    const res = await app.inject({ method: 'DELETE', url: `/api/cards/${card.id}`, headers: { 'x-user-id': b.id } });
    expect(res.statusCode).toBe(403);
    expect(await list(room.id)).toHaveLength(1);
  });

  it('lets the author delete their own card', async () => {
    const { b, room } = await setup();
    const card = (await addCard(room.id, b.id)).json<CardDto>();
    const res = await app.inject({ method: 'DELETE', url: `/api/cards/${card.id}`, headers: { 'x-user-id': b.id } });
    expect(res.statusCode).toBe(204);
  });

  it('lets the room admin delete any card and broadcasts', async () => {
    const { a, b, room } = await setup();
    const card = (await addCard(room.id, b.id)).json<CardDto>();
    const res = await app.inject({ method: 'DELETE', url: `/api/cards/${card.id}`, headers: { 'x-user-id': a.id } });
    expect(res.statusCode).toBe(204);
    expect(await list(room.id)).toEqual([]);
    expect(broadcasts).toContainEqual({ roomId: room.id, msg: { t: 'card_deleted', cardId: card.id } });
  });

  it('returns 404 for missing room / card and malformed ids', async () => {
    const { a, room } = await setup();
    expect((await addCard('zzzzzz', a.id)).statusCode).toBe(404);
    expect((await addCard('bad', a.id)).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/rooms/zzzzzz/cards' })).statusCode).toBe(404);
    const h = { 'x-user-id': a.id };
    const missing = randomUUID();
    expect(
      (await app.inject({ method: 'PATCH', url: `/api/cards/${missing}`, headers: h, payload: { text: 'x' } }))
        .statusCode,
    ).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/cards/${missing}`, headers: h })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: '/api/cards/not-a-uuid', headers: h })).statusCode).toBe(404);
    expect(room.id).toBeTruthy();
  });
});

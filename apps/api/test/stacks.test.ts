import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { CardDto, RoomDto, ServerMessage, UserDto } from '@campfire/shared';
import { buildTestApp } from './helpers';

describe('stacks', () => {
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
  const addCard = async (roomId: string, userId: string, text: string, type = 'good') =>
    (
      await app.inject({
        method: 'POST',
        url: `/api/rooms/${roomId}/cards`,
        headers: { 'x-user-id': userId },
        payload: { type, text },
      })
    ).json<CardDto>();
  const merge = (roomId: string, userId: string, sourceId: string, targetId: string, whole = true) =>
    app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/stacks/merge`,
      headers: { 'x-user-id': userId },
      payload: { sourceId, targetId, whole },
    });
  const list = async (roomId: string) =>
    (await app.inject({ method: 'GET', url: `/api/rooms/${roomId}/cards` })).json<CardDto[]>();
  const byId = (cards: CardDto[]) => new Map(cards.map((c) => [c.id, c]));
  /** Ids of one stack, top first. */
  const stackOrder = (cards: CardDto[], stackId: string) =>
    cards
      .filter((c) => c.stackId === stackId)
      .sort((x, y) => x.stackPos! - y.stackPos!)
      .map((c) => c.id);
  const lastBroadcasts = (n: number) => broadcasts.slice(-n).map((b) => b.msg);

  it('merge two singles makes a stack with the target on top', async () => {
    const { a, room } = await setup();
    const t = await addCard(room.id, a.id, 't');
    const s = await addCard(room.id, a.id, 's');
    await new Promise((r) => setTimeout(r, 5));
    const res = await merge(room.id, a.id, s.id, t.id);
    expect(res.statusCode).toBe(200);
    const changed = res.json<CardDto[]>();
    const m = byId(changed);
    expect(m.get(t.id)!.stackPos).toBe(0);
    expect(m.get(s.id)!.stackPos).toBe(1);
    expect(m.get(t.id)!.stackId).toBeTruthy();
    expect(m.get(s.id)!.stackId).toBe(m.get(t.id)!.stackId);
    expect(Date.parse(m.get(s.id)!.updatedAt)).toBeGreaterThan(Date.parse(s.updatedAt));
    expect(Date.parse(m.get(t.id)!.updatedAt)).toBeGreaterThan(Date.parse(t.updatedAt));
    expect(broadcasts.at(-1)).toEqual({ roomId: room.id, msg: { t: 'cards_updated', cards: changed } });
  });

  it('merge whole=true moves the entire source stack under the target', async () => {
    const { a, room } = await setup();
    const t1 = await addCard(room.id, a.id, 't1');
    const t2 = await addCard(room.id, a.id, 't2');
    const s1 = await addCard(room.id, a.id, 's1');
    const s2 = await addCard(room.id, a.id, 's2');
    expect((await merge(room.id, a.id, t2.id, t1.id)).statusCode).toBe(200);
    expect((await merge(room.id, a.id, s2.id, s1.id)).statusCode).toBe(200);
    // drag the source stack by its bottom card: the whole stack moves
    const res = await merge(room.id, a.id, s2.id, t1.id, true);
    expect(res.statusCode).toBe(200);
    const cards = await list(room.id);
    const stackId = byId(cards).get(t1.id)!.stackId!;
    expect(stackOrder(cards, stackId)).toEqual([t1.id, t2.id, s1.id, s2.id]);
    expect(stackOrder(cards, stackId).map((id) => byId(cards).get(id)!.stackPos)).toEqual([0, 1, 2, 3]);
    expect(
      res
        .json<CardDto[]>()
        .map((c) => c.id)
        .sort(),
    ).toEqual([s1.id, s2.id].sort());
  });

  it('merge whole=false moves only that card and collapses the rest', async () => {
    const { a, room } = await setup();
    const t1 = await addCard(room.id, a.id, 't1');
    const t2 = await addCard(room.id, a.id, 't2');
    const x = await addCard(room.id, a.id, 'x');
    const y = await addCard(room.id, a.id, 'y');
    await merge(room.id, a.id, t2.id, t1.id);
    await merge(room.id, a.id, y.id, x.id);
    const res = await merge(room.id, a.id, x.id, t1.id, false);
    expect(res.statusCode).toBe(200);
    const changed = byId(res.json<CardDto[]>());
    expect(changed.get(y.id)).toMatchObject({ stackId: null, stackPos: null });
    const cards = await list(room.id);
    const stackId = byId(cards).get(t1.id)!.stackId!;
    expect(stackOrder(cards, stackId)).toEqual([t1.id, t2.id, x.id]);
    expect(byId(cards).get(y.id)).toMatchObject({ stackId: null, stackPos: null });
  });

  it('merge whole=false of the top card keeps the rest of the stack with the next card on top', async () => {
    const { a, room } = await setup();
    const t = await addCard(room.id, a.id, 't');
    const x = await addCard(room.id, a.id, 'x');
    const y = await addCard(room.id, a.id, 'y');
    const z = await addCard(room.id, a.id, 'z');
    await merge(room.id, a.id, y.id, x.id);
    await merge(room.id, a.id, z.id, x.id);
    const sourceStack = byId(await list(room.id)).get(x.id)!.stackId!;
    const res = await merge(room.id, a.id, x.id, t.id, false);
    expect(res.statusCode).toBe(200);
    const cards = await list(room.id);
    const targetStack = byId(cards).get(t.id)!.stackId!;
    expect(stackOrder(cards, targetStack)).toEqual([t.id, x.id]);
    expect(stackOrder(cards, sourceStack)).toEqual([y.id, z.id]);
    expect(stackOrder(cards, sourceStack).map((id) => byId(cards).get(id)!.stackPos)).toEqual([1, 2]);
  });

  it('merge rejects different types (400) and non-admin (403)', async () => {
    const { a, b, room } = await setup();
    const t = await addCard(room.id, a.id, 't', 'good');
    const s = await addCard(room.id, a.id, 's', 'bad');
    const s2 = await addCard(room.id, a.id, 's2', 'good');
    const wrongType = await merge(room.id, a.id, s.id, t.id);
    expect(wrongType.statusCode).toBe(400);
    expect(wrongType.json()).toEqual({ error: 'Можно объединять только карточки одного типа' });
    const notAdmin = await merge(room.id, b.id, s2.id, t.id);
    expect(notAdmin.statusCode).toBe(403);
    expect(notAdmin.json()).toEqual({ error: 'Только админ комнаты' });
    expect((await merge(room.id, a.id, s2.id, t.id)).statusCode).toBe(200);
    expect((await merge(room.id, a.id, s2.id, t.id)).statusCode).toBe(400); // already in one stack
    expect((await merge(room.id, a.id, t.id, t.id)).statusCode).toBe(400);
    // a card from another room is not found here
    const other = (
      await app.inject({ method: 'POST', url: '/api/rooms', headers: { 'x-user-id': a.id }, payload: { name: 'O' } })
    ).json<RoomDto>();
    const foreign = await addCard(other.id, a.id, 'f');
    expect((await merge(room.id, a.id, foreign.id, t.id)).statusCode).toBe(404);
    expect((await list(room.id)).every((c) => c.type !== 'bad' || c.stackId === null)).toBe(true);
  });

  it('stack-top reorders; unstack collapses a 2-card stack into singles', async () => {
    const { a, b, room } = await setup();
    const c1 = await addCard(room.id, a.id, '1');
    const c2 = await addCard(room.id, a.id, '2');
    const c3 = await addCard(room.id, a.id, '3');
    await merge(room.id, a.id, c2.id, c1.id);
    await merge(room.id, a.id, c3.id, c1.id);
    const stackId = byId(await list(room.id)).get(c1.id)!.stackId!;

    expect((await app.inject({ method: 'POST', url: `/api/cards/${c3.id}/stack-top`, headers: { 'x-user-id': b.id } })).statusCode).toBe(403);
    const top = await app.inject({ method: 'POST', url: `/api/cards/${c3.id}/stack-top`, headers: { 'x-user-id': a.id } });
    expect(top.statusCode).toBe(200);
    expect(broadcasts.at(-1)).toEqual({ roomId: room.id, msg: { t: 'cards_updated', cards: top.json() } });
    let cards = await list(room.id);
    expect(stackOrder(cards, stackId)).toEqual([c3.id, c1.id, c2.id]);
    expect(stackOrder(cards, stackId).map((id) => byId(cards).get(id)!.stackPos)).toEqual([0, 1, 2]);

    const un = await app.inject({ method: 'POST', url: `/api/cards/${c1.id}/unstack`, headers: { 'x-user-id': a.id } });
    expect(un.statusCode).toBe(200);
    expect(un.json<CardDto[]>().map((c) => c.id)).toEqual([c1.id]);
    cards = await list(room.id);
    expect(stackOrder(cards, stackId)).toEqual([c3.id, c2.id]);

    const un2 = await app.inject({ method: 'POST', url: `/api/cards/${c2.id}/unstack`, headers: { 'x-user-id': a.id } });
    expect(un2.statusCode).toBe(200);
    expect(
      un2
        .json<CardDto[]>()
        .map((c) => c.id)
        .sort(),
    ).toEqual([c2.id, c3.id].sort());
    expect(broadcasts.at(-1)).toEqual({ roomId: room.id, msg: { t: 'cards_updated', cards: un2.json() } });
    cards = await list(room.id);
    expect(cards.every((c) => c.stackId === null && c.stackPos === null)).toBe(true);

    const notStacked = await app.inject({ method: 'POST', url: `/api/cards/${c2.id}/unstack`, headers: { 'x-user-id': a.id } });
    expect(notStacked.statusCode).toBe(400);
  });

  it('collapses a 2-card stack on delete', async () => {
    const { a, b, room } = await setup();
    const c1 = await addCard(room.id, a.id, '1');
    const c2 = await addCard(room.id, a.id, '2');
    await merge(room.id, a.id, c2.id, c1.id);
    const res = await app.inject({ method: 'DELETE', url: `/api/cards/${c1.id}`, headers: { 'x-user-id': a.id } });
    expect(res.statusCode).toBe(204);
    const [deleted, updated] = lastBroadcasts(2);
    expect(deleted).toEqual({ t: 'card_deleted', cardId: c1.id });
    expect(updated).toMatchObject({ t: 'cards_updated', cards: [{ id: c2.id, stackId: null, stackPos: null }] });
    expect(await list(room.id)).toEqual([expect.objectContaining({ id: c2.id, stackId: null, stackPos: null })]);
  });

  it('collapses a 2-card stack on type change', async () => {
    const { a, b, room } = await setup();
    const c1 = await addCard(room.id, a.id, '1');
    const c2 = await addCard(room.id, a.id, '2');
    await merge(room.id, a.id, c2.id, c1.id);
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/cards/${c2.id}`,
      headers: { 'x-user-id': a.id },
      payload: { type: 'idea' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: c2.id, type: 'idea', stackId: null, stackPos: null });
    const msg = broadcasts.at(-1)!.msg;
    expect(msg.t).toBe('cards_updated');
    const sent = byId((msg as { cards: CardDto[] }).cards);
    expect(sent.get(c2.id)).toMatchObject({ type: 'idea', stackId: null, stackPos: null });
    expect(sent.get(c1.id)).toMatchObject({ type: 'good', stackId: null, stackPos: null });
    expect((await list(room.id)).every((c) => c.stackId === null)).toBe(true);
  });

  it('keeps card_updated for a text edit of a stacked card', async () => {
    const { a, room } = await setup();
    const c1 = await addCard(room.id, a.id, '1');
    const c2 = await addCard(room.id, a.id, '2');
    await merge(room.id, a.id, c2.id, c1.id);
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/cards/${c2.id}`,
      headers: { 'x-user-id': a.id },
      payload: { text: 'edited', type: 'good' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ text: 'edited', stackPos: 1 });
    expect(broadcasts.at(-1)!.msg.t).toBe('card_updated');
  });

  it('deleting the top of a 3-card stack keeps the stack', async () => {
    const { a, room } = await setup();
    const c1 = await addCard(room.id, a.id, '1');
    const c2 = await addCard(room.id, a.id, '2');
    const c3 = await addCard(room.id, a.id, '3');
    await merge(room.id, a.id, c2.id, c1.id);
    await merge(room.id, a.id, c3.id, c1.id);
    const stackId = byId(await list(room.id)).get(c1.id)!.stackId!;
    const before = broadcasts.length;
    const res = await app.inject({ method: 'DELETE', url: `/api/cards/${c1.id}`, headers: { 'x-user-id': a.id } });
    expect(res.statusCode).toBe(204);
    expect(broadcasts.slice(before).map((b) => b.msg)).toEqual([{ t: 'card_deleted', cardId: c1.id }]);
    const cards = await list(room.id);
    expect(stackOrder(cards, stackId)).toEqual([c2.id, c3.id]);
    const top = cards.reduce((m, c) => (c.stackPos! < m.stackPos! ? c : m));
    expect(top.id).toBe(c2.id);
  });
});

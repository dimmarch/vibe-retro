import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import type { CardDto, RoomDto, ServerMessage, UserDto } from '@campfire/shared';
import type { Db } from '../src/db/client';
import { cards, roomPins } from '../src/db/schema';
import { PresenceHub } from '../src/realtime/hub';
import { buildTestApp } from './helpers';

describe('voting', () => {
  let app: FastifyInstance;
  let db: Db;
  let broadcasts: { roomId: string; msg: ServerMessage }[];
  const banned = new Set<string>();
  beforeAll(async () => {
    const hub = new PresenceHub({ tickHz: 50, graceMs: 200 });
    hub.bannedUntil = (_roomId, userId) => (banned.has(userId) ? Date.now() + 60_000 : null);
    ({ app, db, broadcasts } = await buildTestApp({}, { moderator: hub }));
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
  const addCard = async (roomId: string, userId: string, text = 'hello') =>
    (
      await app.inject({
        method: 'POST',
        url: `/api/rooms/${roomId}/cards`,
        headers: { 'x-user-id': userId },
        payload: { type: 'good', text },
      })
    ).json<CardDto>();
  const merge = (roomId: string, userId: string, sourceId: string, targetId: string) =>
    app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/stacks/merge`,
      headers: { 'x-user-id': userId },
      payload: { sourceId, targetId, whole: true },
    });
  const setVoting = (roomId: string, userId: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'PATCH', url: `/api/rooms/${roomId}/voting`, headers: { 'x-user-id': userId }, payload });
  const takePins = (roomId: string, userId: string) =>
    app.inject({ method: 'POST', url: `/api/rooms/${roomId}/pins`, headers: { 'x-user-id': userId } });
  const vote = (cardId: string, userId: string) =>
    app.inject({ method: 'POST', url: `/api/cards/${cardId}/vote`, headers: { 'x-user-id': userId } });
  /** Room with voting on, `a` is the admin and has taken pins. */
  const votingRoom = async () => {
    const s = await setup();
    expect((await setVoting(s.room.id, s.a.id, { voting: true })).statusCode).toBe(200);
    expect((await takePins(s.room.id, s.a.id)).statusCode).toBe(201);
    return s;
  };
  const setVotes = (cardId: string, votes: number) => db.update(cards).set({ votes }).where(eq(cards.id, cardId));
  const giveExtraVoter = async (roomId: string, pinsLeft = 3) => {
    const u = await mkUser('Гость');
    await db.insert(roomPins).values({ roomId, userId: u.id, pinsLeft });
    return u;
  };
  const cardVotes = async (cardId: string) =>
    (await db.select({ votes: cards.votes }).from(cards).where(eq(cards.id, cardId)))[0]!.votes;
  const pinsOf = async (roomId: string, userId: string) =>
    (await db.select({ p: roomPins.pinsLeft }).from(roomPins).where(and(eq(roomPins.roomId, roomId), eq(roomPins.userId, userId))))[0]?.p;

  it('only admin toggles voting', async () => {
    const { a, b, room } = await setup();
    expect((await setVoting(room.id, b.id, { voting: true })).statusCode).toBe(403);
    const res = await setVoting(room.id, a.id, { voting: true });
    expect(res.statusCode).toBe(200);
    expect(res.json<RoomDto>()).toMatchObject({ id: room.id, voting: true, sortByVotes: false });
    expect(broadcasts.at(-1)).toEqual({
      roomId: room.id,
      msg: { t: 'voting_changed', voting: true, sortByVotes: false },
    });
    const sorted = await setVoting(room.id, a.id, { sortByVotes: true });
    expect(sorted.json<RoomDto>()).toMatchObject({ voting: true, sortByVotes: true });
    expect(broadcasts.at(-1)!.msg).toEqual({ t: 'voting_changed', voting: true, sortByVotes: true });
    expect((await setVoting(room.id, a.id, {})).statusCode).toBe(400);
  });

  it('takes pins once', async () => {
    const { a, b, room } = await setup();
    const res = await takePins(room.id, a.id);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ pins: 3 });
    const again = await takePins(room.id, a.id);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'Булавки уже взяты' });

    const both = await Promise.all([takePins(room.id, b.id), takePins(room.id, b.id)]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await pinsOf(room.id, b.id)).toBe(3);
  });

  it('vote rejected when voting is off', async () => {
    const { a, room } = await setup();
    await takePins(room.id, a.id);
    const card = await addCard(room.id, a.id);
    const res = await vote(card.id, a.id);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'Голосование не идёт' });
  });

  it('vote without pins', async () => {
    const { a, b, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    const res = await vote(card.id, b.id);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'Нет булавок' });
    expect(await cardVotes(card.id)).toBe(0);
  });

  it('no pins on a full card: «Нет булавок» wins over the cap', async () => {
    const { a, b, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await setVotes(card.id, 10);
    const res = await vote(card.id, b.id);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'Нет булавок' });
    expect(await cardVotes(card.id)).toBe(10);
  });

  it('three votes into one card', async () => {
    const { a, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    for (const [votes, pins] of [
      [1, 2],
      [2, 1],
      [3, 0],
    ] as const) {
      const res = await vote(card.id, a.id);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ pins, votes });
      expect(broadcasts.at(-1)).toEqual({ roomId: room.id, msg: { t: 'votes_changed', cards: [{ id: card.id, votes }] } });
    }
    const fourth = await vote(card.id, a.id);
    expect(fourth.statusCode).toBe(409);
    expect(fourth.json()).toEqual({ error: 'Нет булавок' });
    expect(await cardVotes(card.id)).toBe(3);
  });

  it('vote does not touch updatedAt', async () => {
    const { a, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    expect((await vote(card.id, a.id)).statusCode).toBe(200);
    const [row] = await db.select({ updatedAt: cards.updatedAt }).from(cards).where(eq(cards.id, card.id));
    expect(row!.updatedAt.toISOString()).toBe(card.updatedAt);
  });

  it('vote for non-top card of stack', async () => {
    const { a, room } = await votingRoom();
    const top = await addCard(room.id, a.id, 'top');
    const under = await addCard(room.id, a.id, 'under');
    expect((await merge(room.id, a.id, under.id, top.id)).statusCode).toBe(200);
    const res = await vote(under.id, a.id);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'Голосовать можно только за верхнюю карточку стопки' });
    expect(await pinsOf(room.id, a.id)).toBe(3);
  });

  it('vote counts the whole stack', async () => {
    const { a, room } = await votingRoom();
    const top = await addCard(room.id, a.id, 'top');
    const under = await addCard(room.id, a.id, 'under');
    expect((await merge(room.id, a.id, under.id, top.id)).statusCode).toBe(200);
    await setVotes(under.id, 4);
    const voters = await Promise.all(Array.from({ length: 6 }, () => giveExtraVoter(room.id, 1)));
    for (const [i, v] of voters.entries()) {
      const res = await vote(top.id, v.id);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ pins: 0, votes: 5 + i });
    }
    expect(broadcasts.at(-1)!.msg).toEqual({ t: 'votes_changed', cards: [{ id: top.id, votes: 6 }] });
    const eleventh = await vote(top.id, a.id);
    expect(eleventh.statusCode).toBe(409);
    expect(eleventh.json()).toEqual({ error: 'На карточке максимум булавок' });
    expect(await pinsOf(room.id, a.id)).toBe(3);
  });

  it('parallel last pin', async () => {
    const { a, room } = await votingRoom();
    const c1 = await addCard(room.id, a.id, '1');
    const c2 = await addCard(room.id, a.id, '2');
    const v = await giveExtraVoter(room.id, 1);
    const res = await Promise.all([vote(c1.id, v.id), vote(c2.id, v.id)]);
    expect(res.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(res.find((r) => r.statusCode === 409)!.json()).toEqual({ error: 'Нет булавок' });
    expect(await pinsOf(room.id, v.id)).toBe(0);
    expect((await cardVotes(c1.id)) + (await cardVotes(c2.id))).toBe(1);
  });

  it('parallel cap', async () => {
    const { a, room } = await votingRoom();
    const top = await addCard(room.id, a.id, 'top');
    const under = await addCard(room.id, a.id, 'under');
    expect((await merge(room.id, a.id, under.id, top.id)).statusCode).toBe(200);
    await setVotes(top.id, 5);
    await setVotes(under.id, 4);
    const v1 = await giveExtraVoter(room.id);
    const v2 = await giveExtraVoter(room.id);
    const res = await Promise.all([vote(top.id, v1.id), vote(top.id, v2.id)]);
    expect(res.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(res.find((r) => r.statusCode === 409)!.json()).toEqual({ error: 'На карточке максимум булавок' });
    expect((await cardVotes(top.id)) + (await cardVotes(under.id))).toBe(10);
    expect([await pinsOf(room.id, v1.id), await pinsOf(room.id, v2.id)].sort()).toEqual([2, 3]);
  });

  it('merged stack over cap', async () => {
    const { a, room } = await votingRoom();
    const [t1, u1, t2, u2] = [
      await addCard(room.id, a.id, 't1'),
      await addCard(room.id, a.id, 'u1'),
      await addCard(room.id, a.id, 't2'),
      await addCard(room.id, a.id, 'u2'),
    ];
    expect((await merge(room.id, a.id, u1.id, t1.id)).statusCode).toBe(200);
    expect((await merge(room.id, a.id, u2.id, t2.id)).statusCode).toBe(200);
    for (const c of [t1, u1, t2, u2]) await setVotes(c.id, 3);
    expect((await merge(room.id, a.id, t2.id, t1.id)).statusCode).toBe(200);
    const res = await vote(t1.id, a.id);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'На карточке максимум булавок' });
  });

  it('banned user cannot take pins or vote', async () => {
    const { a, b, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await db.insert(roomPins).values({ roomId: room.id, userId: b.id, pinsLeft: 3 });
    banned.add(b.id);
    try {
      expect((await takePins(room.id, b.id)).statusCode).toBe(403);
      expect((await vote(card.id, b.id)).statusCode).toBe(403);
    } finally {
      banned.delete(b.id);
    }
    expect(await cardVotes(card.id)).toBe(0);
    expect(await pinsOf(room.id, b.id)).toBe(3);
  });

  it('vote broadcast has no author', async () => {
    const { a, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    expect((await vote(card.id, a.id)).statusCode).toBe(200);
    const msg = broadcasts.at(-1)!.msg;
    expect(Object.keys(msg).sort()).toEqual(['cards', 't']);
    if (msg.t !== 'votes_changed') throw new Error('expected votes_changed');
    for (const c of msg.cards) expect(Object.keys(c).sort()).toEqual(['id', 'votes']);
  });

  it('vote for a missing card is 404', async () => {
    const { a } = await votingRoom();
    expect((await vote('00000000-0000-4000-8000-000000000000', a.id)).statusCode).toBe(404);
    expect((await vote('nope', a.id)).statusCode).toBe(404);
  });
  const del = (cardId: string, userId: string) =>
    app.inject({ method: 'DELETE', url: `/api/cards/${cardId}`, headers: { 'x-user-id': userId } });
  const patch = (cardId: string, userId: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'PATCH', url: `/api/cards/${cardId}`, headers: { 'x-user-id': userId }, payload });
  const LOCKED = 'Во время голосования карточку с голосами может менять только админ';

  it('non-admin cannot delete a voted card while voting; admin can', async () => {
    const { a, b, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await setVotes(card.id, 1);
    const denied = await del(card.id, b.id);
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toEqual({ error: LOCKED });
    expect((await del(card.id, a.id)).statusCode).toBe(204);
  });

  it('non-admin can delete a voted card when voting is off', async () => {
    const { a, b, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await setVotes(card.id, 2);
    expect((await setVoting(room.id, a.id, { voting: false })).statusCode).toBe(200);
    expect((await del(card.id, b.id)).statusCode).toBe(204);
  });

  it('non-admin can delete a card without votes while voting', async () => {
    const { a, b, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    expect((await del(card.id, b.id)).statusCode).toBe(204);
  });

  it('non-admin cannot change the type of a voted card while voting, but can edit text', async () => {
    const { a, b, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await setVotes(card.id, 1);
    const denied = await patch(card.id, b.id, { type: 'bad' });
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toEqual({ error: LOCKED });
    expect((await patch(card.id, b.id, { text: 'new' })).statusCode).toBe(200);
    expect((await patch(card.id, b.id, { type: 'good' })).statusCode).toBe(200);
    expect((await patch(card.id, a.id, { type: 'bad' })).statusCode).toBe(200);
  });
});

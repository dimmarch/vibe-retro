import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { CardDto, RoomDto, ServerMessage, UserDto } from '@campfire/shared';
import type { Db } from '../src/db/client';
import { cardVotes as voteTable, cards, roomPins, rooms } from '../src/db/schema';
import { getPinsState, grantPins, retractVote, voterIds } from '../src/services/pins';
import { PresenceHub } from '../src/realtime/hub';
import { buildTestApp } from './helpers';

describe('voting', () => {
  let app: FastifyInstance;
  let db: Db;
  let broadcasts: { roomId: string; msg: ServerMessage }[];
  let direct: { roomId: string; userId: string; msg: ServerMessage }[];
  const banned = new Set<string>();
  beforeAll(async () => {
    const hub = new PresenceHub({ tickHz: 50, graceMs: 200 });
    hub.bannedUntil = (_roomId, userId) => (banned.has(userId) ? Date.now() + 60_000 : null);
    ({ app, db, broadcasts, direct } = await buildTestApp({}, { moderator: hub }));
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
  const setRoom = (roomId: string, values: Partial<typeof rooms.$inferInsert>) =>
    db.update(rooms).set(values).where(eq(rooms.id, roomId));
  const giveExtraVoter = async (roomId: string) => {
    const u = await mkUser('Гость');
    await db.insert(roomPins).values({ roomId, userId: u.id });
    return u;
  };
  const cardVotes = async (cardId: string) =>
    (await db.select({ votes: cards.votes }).from(cards).where(eq(cards.id, cardId)))[0]!.votes;
  const pinsOf = async (roomId: string, userId: string) => (await getPinsState(db, roomId, userId)).pins;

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
      expect(res.json()).toEqual({ pins, votes, myVotes: { [card.id]: votes } });
      expect(broadcasts.at(-1)).toEqual({ roomId: room.id, msg: { t: 'votes_changed', cards: [{ id: card.id, votes, votesRev: votes }] } });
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
    const voters = await Promise.all(Array.from({ length: 6 }, () => giveExtraVoter(room.id)));
    for (const [i, v] of voters.entries()) {
      const res = await vote(top.id, v.id);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ pins: 2, votes: 5 + i, myVotes: { [top.id]: 1 } });
    }
    expect(broadcasts.at(-1)!.msg).toEqual({ t: 'votes_changed', cards: [{ id: top.id, votes: 6, votesRev: 6 }] });
    const eleventh = await vote(top.id, a.id);
    expect(eleventh.statusCode).toBe(409);
    expect(eleventh.json()).toEqual({ error: 'На карточке максимум булавок' });
    expect(await pinsOf(room.id, a.id)).toBe(3);
  });

  // PGlite runs on a single connection, so these transactions never overlap and this test cannot
  // catch a race; the same scenario against real Postgres lives in `voting on real Postgres` below.
  it('parallel votes with one pin left: exactly one succeeds', async () => {
    const { a, room } = await votingRoom();
    const c1 = await addCard(room.id, a.id, '1');
    const c2 = await addCard(room.id, a.id, '2');
    await setRoom(room.id, { pinsPerUser: 1 });
    const v = await giveExtraVoter(room.id);
    const res = await Promise.all([vote(c1.id, v.id), vote(c2.id, v.id)]);
    expect(res.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(res.find((r) => r.statusCode === 409)!.json()).toEqual({ error: 'Нет булавок' });
    expect(await pinsOf(room.id, v.id)).toBe(0);
    expect((await cardVotes(c1.id)) + (await cardVotes(c2.id))).toBe(1);
    expect((await getPinsState(db, room.id, v.id)).myVotes).toEqual(
      Object.fromEntries([c1, c2].flatMap((c, i) => (res[i]!.statusCode === 200 ? [[c.id, 1]] : []))),
    );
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
    await db.insert(roomPins).values({ roomId: room.id, userId: b.id });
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
    for (const c of msg.cards) expect(Object.keys(c).sort()).toEqual(['id', 'votes', 'votesRev']);
  });

  it('vote for a missing card is 404', async () => {
    const { a } = await votingRoom();
    expect((await vote('00000000-0000-4000-8000-000000000000', a.id)).statusCode).toBe(404);
    expect((await vote('nope', a.id)).statusCode).toBe(404);
  });
  const voteRows = (cardId: string) =>
    db.select({ userId: voteTable.userId, count: voteTable.count }).from(voteTable).where(eq(voteTable.cardId, cardId));

  it('pins left = pinsPerUser − votes', async () => {
    const { a, room } = await votingRoom();
    expect(await getPinsState(db, room.id, a.id)).toEqual({ pins: 3, myVotes: {} });
    const card = await addCard(room.id, a.id);
    expect((await vote(card.id, a.id)).statusCode).toBe(200);
    const res = await vote(card.id, a.id);
    expect(res.json()).toEqual({ pins: 1, votes: 2, myVotes: { [card.id]: 2 } });
    expect(await getPinsState(db, room.id, a.id)).toEqual({ pins: 1, myVotes: { [card.id]: 2 } });
    expect(await voteRows(card.id)).toEqual([{ userId: a.id, count: 2 }]);
  });

  it('pins state is null before the box is taken', async () => {
    const { b, room } = await votingRoom();
    expect(await getPinsState(db, room.id, b.id)).toEqual({ pins: null, myVotes: {} });
  });

  it('myVotes only lists the caller’s votes in this room', async () => {
    const { a, b, room } = await votingRoom();
    const other = await votingRoom();
    const card = await addCard(room.id, a.id);
    const elsewhere = await addCard(other.room.id, other.a.id);
    await takePins(room.id, b.id);
    await takePins(other.room.id, a.id);
    expect((await vote(card.id, a.id)).statusCode).toBe(200);
    expect((await vote(card.id, b.id)).statusCode).toBe(200);
    expect((await vote(elsewhere.id, a.id)).statusCode).toBe(200);
    expect(await getPinsState(db, room.id, a.id)).toEqual({ pins: 2, myVotes: { [card.id]: 1 } });
  });

  it('oneVotePerCard rejects a second pin on the same unit', async () => {
    const { a, room } = await votingRoom();
    await setRoom(room.id, { oneVotePerCard: true });
    const card = await addCard(room.id, a.id);
    expect((await vote(card.id, a.id)).statusCode).toBe(200);
    const again = await vote(card.id, a.id);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'Вы уже проголосовали' });
    expect(await pinsOf(room.id, a.id)).toBe(2);
    expect(await cardVotes(card.id)).toBe(1);

    // My vote sits on the lower card after a merge: the top card of that stack is still taken.
    const top = await addCard(room.id, a.id, 'top');
    expect((await merge(room.id, a.id, card.id, top.id)).statusCode).toBe(200);
    const onTop = await vote(top.id, a.id);
    expect(onTop.statusCode).toBe(409);
    expect(onTop.json()).toEqual({ error: 'Вы уже проголосовали' });
    expect(await pinsOf(room.id, a.id)).toBe(2);
  });

  it('oneVotePerCard still lets others vote on the unit', async () => {
    const { a, b, room } = await votingRoom();
    await setRoom(room.id, { oneVotePerCard: true });
    await takePins(room.id, b.id);
    const card = await addCard(room.id, a.id);
    expect((await vote(card.id, a.id)).statusCode).toBe(200);
    expect((await vote(card.id, b.id)).statusCode).toBe(200);
    expect(await cardVotes(card.id)).toBe(2);
  });

  it('maxVotesPerCard from room settings', async () => {
    const { a, b, room } = await votingRoom();
    await setRoom(room.id, { maxVotesPerCard: 2 });
    await takePins(room.id, b.id);
    const card = await addCard(room.id, a.id);
    expect((await vote(card.id, a.id)).statusCode).toBe(200);
    expect((await vote(card.id, a.id)).statusCode).toBe(200);
    const third = await vote(card.id, b.id);
    expect(third.statusCode).toBe(409);
    expect(third.json()).toEqual({ error: 'На карточке максимум булавок' });
    expect(await pinsOf(room.id, b.id)).toBe(3);
  });

  it('lowering pinsPerUser below spent gives 0, not negative', async () => {
    const { a, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await setRoom(room.id, { pinsPerUser: 5 });
    for (let i = 0; i < 3; i++) expect((await vote(card.id, a.id)).statusCode).toBe(200);
    await setRoom(room.id, { pinsPerUser: 1 });
    expect(await pinsOf(room.id, a.id)).toBe(0);
    const res = await vote(card.id, a.id);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'Нет булавок' });
    expect(await cardVotes(card.id)).toBe(3);
  });

  it('grantPins adds bonus pins, creating the row if needed', async () => {
    const { a, b, room } = await votingRoom();
    await grantPins(db, room.id, b.id, 2);
    expect(await pinsOf(room.id, b.id)).toBe(5);
    await grantPins(db, room.id, a.id, 1);
    await grantPins(db, room.id, a.id, 4);
    expect(await pinsOf(room.id, a.id)).toBe(8);
    expect((await takePins(room.id, b.id)).statusCode).toBe(409);
  });

  it('POST /pins answers with the computed balance', async () => {
    const { b, room } = await votingRoom();
    await setRoom(room.id, { pinsPerUser: 7 });
    const res = await takePins(room.id, b.id);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ pins: 7 });
  });

  it('retractVote gives the pin back and drops the row at zero', async () => {
    const { a, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await vote(card.id, a.id);
    await vote(card.id, a.id);
    expect(await retractVote(db, a.id, card.id)).toEqual({
      roomId: room.id,
      cardId: card.id,
      cardVotes: 1,
      cardVotesRev: 3,
      unitVotes: 1,
      pins: 2,
      myVotes: { [card.id]: 1 },
    });
    expect(await voteRows(card.id)).toEqual([{ userId: a.id, count: 1 }]);
    const last = await retractVote(db, a.id, card.id);
    expect(last).toMatchObject({ cardVotes: 0, unitVotes: 0, pins: 3, myVotes: {} });
    expect(await voteRows(card.id)).toEqual([]);
    expect(await cardVotes(card.id)).toBe(0);
  });

  it('retractVote through the top card takes my vote from the highest stack card that has one', async () => {
    const { a, b, room } = await votingRoom();
    await takePins(room.id, b.id);
    const [top, mid, low] = [
      await addCard(room.id, a.id, 'top'),
      await addCard(room.id, a.id, 'mid'),
      await addCard(room.id, a.id, 'low'),
    ];
    await vote(mid.id, a.id);
    await vote(low.id, a.id);
    expect((await merge(room.id, a.id, low.id, top.id)).statusCode).toBe(200);
    expect((await merge(room.id, a.id, mid.id, top.id)).statusCode).toBe(200);
    await vote(top.id, b.id);
    // Merged cards go under the target: the stack reads top, low, mid.
    const res = await retractVote(db, a.id, top.id);
    expect(res).toMatchObject({ roomId: room.id, cardId: low.id, cardVotes: 0, unitVotes: 2, pins: 2, myVotes: { [mid.id]: 1 } });
    expect(await voteRows(top.id)).toEqual([{ userId: b.id, count: 1 }]);
    expect(await retractVote(db, a.id, top.id)).toMatchObject({ cardId: mid.id, unitVotes: 1, pins: 3, myVotes: {} });
  });

  it('retractVote prefers the given card when it has my vote', async () => {
    const { a, room } = await votingRoom();
    const top = await addCard(room.id, a.id, 'top');
    const under = await addCard(room.id, a.id, 'under');
    await vote(top.id, a.id);
    await vote(under.id, a.id);
    expect((await merge(room.id, a.id, under.id, top.id)).statusCode).toBe(200);
    expect(await retractVote(db, a.id, under.id)).toMatchObject({ cardId: under.id, cardVotes: 0, unitVotes: 1 });
  });

  it('retractVote without my vote in the unit is 409', async () => {
    const { a, b, room } = await votingRoom();
    await takePins(room.id, b.id);
    const card = await addCard(room.id, a.id);
    await vote(card.id, b.id);
    await expect(retractVote(db, a.id, card.id)).rejects.toMatchObject({ status: 409, message: 'Вашего голоса здесь нет' });
    expect(await cardVotes(card.id)).toBe(1);
  });

  it('retractVote is rejected when voting is off', async () => {
    const { a, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await vote(card.id, a.id);
    await setVoting(room.id, a.id, { voting: false });
    await expect(retractVote(db, a.id, card.id)).rejects.toMatchObject({ status: 409, message: 'Голосование не идёт' });
    expect(await cardVotes(card.id)).toBe(1);
  });

  it('voterIds lists distinct voters of the cards', async () => {
    const { a, b, room } = await votingRoom();
    await takePins(room.id, b.id);
    const c1 = await addCard(room.id, a.id, '1');
    const c2 = await addCard(room.id, a.id, '2');
    const c3 = await addCard(room.id, a.id, '3');
    await vote(c1.id, a.id);
    await vote(c2.id, a.id);
    await vote(c2.id, b.id);
    expect((await db.transaction((tx) => voterIds(tx, [c1.id, c2.id]))).sort()).toEqual([a.id, b.id].sort());
    expect(await db.transaction((tx) => voterIds(tx, [c3.id]))).toEqual([]);
    expect(await db.transaction((tx) => voterIds(tx, []))).toEqual([]);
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

  const patchSettings = (roomId: string, userId: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'PATCH', url: `/api/rooms/${roomId}/settings`, headers: { 'x-user-id': userId }, payload });
  const grant = (roomId: string, userId: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: `/api/rooms/${roomId}/pins/grant`, headers: { 'x-user-id': userId }, payload });
  const retract = (cardId: string, userId: string) =>
    app.inject({ method: 'DELETE', url: `/api/cards/${cardId}/vote`, headers: { 'x-user-id': userId } });

  it('settings: non-admin 403, invalid 400', async () => {
    const { a, b, room } = await votingRoom();
    expect((await patchSettings(room.id, b.id, { pinsPerUser: 5 })).statusCode).toBe(403);
    expect((await patchSettings(room.id, a.id, { pinsPerUser: 0 })).statusCode).toBe(400);
    expect((await patchSettings(room.id, a.id, {})).statusCode).toBe(400);
  });

  it('settings: admin updates, broadcasts settings_changed and sends pins_changed to box holders', async () => {
    const { a, b, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await vote(card.id, a.id);
    await takePins(room.id, b.id);
    direct.length = 0;
    const res = await patchSettings(room.id, a.id, { pinsPerUser: 5, oneVotePerCard: true });
    expect(res.statusCode).toBe(200);
    const settings = { pinsPerUser: 5, maxVotesPerCard: 10, oneVotePerCard: true };
    expect(res.json<RoomDto>().settings).toEqual(settings);
    expect(broadcasts.at(-1)).toEqual({ roomId: room.id, msg: { t: 'settings_changed', settings } });
    expect(direct).toContainEqual({ roomId: room.id, userId: a.id, msg: { t: 'pins_changed', pins: 4, myVotes: { [card.id]: 1 } } });
    expect(direct).toContainEqual({ roomId: room.id, userId: b.id, msg: { t: 'pins_changed', pins: 5, myVotes: {} } });
    expect(direct).toHaveLength(2);
  });

  it('grant: non-admin 403, unknown user 404', async () => {
    const { a, b, room } = await votingRoom();
    expect((await grant(room.id, b.id, { userId: b.id, amount: 2 })).statusCode).toBe(403);
    const res = await grant(room.id, a.id, { userId: '00000000-0000-4000-8000-000000000000', amount: 2 });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'Пользователь не найден' });
    expect((await grant(room.id, a.id, { userId: b.id, amount: 0 })).statusCode).toBe(400);
  });

  it('grant: target without a box gets box plus bonus, then cannot take it again', async () => {
    const { a, b, room } = await votingRoom();
    direct.length = 0;
    const res = await grant(room.id, a.id, { userId: b.id, amount: 2 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ pins: 5 });
    expect(direct).toEqual([{ roomId: room.id, userId: b.id, msg: { t: 'pins_changed', pins: 5, myVotes: {} } }]);
    const again = await takePins(room.id, b.id);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'Булавки уже взяты' });
  });

  it('grant: bonus stacks on an existing box', async () => {
    const { a, room } = await votingRoom();
    expect((await grant(room.id, a.id, { userId: a.id, amount: 2 })).json()).toEqual({ pins: 5 });
    expect((await grant(room.id, a.id, { userId: a.id, amount: 3 })).json()).toEqual({ pins: 8 });
  });

  it('DELETE vote: outside voting is 409', async () => {
    const { a, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await vote(card.id, a.id);
    await setVoting(room.id, a.id, { voting: false });
    const res = await retract(card.id, a.id);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'Голосование не идёт' });
  });

  it('DELETE vote: gives the pin back and broadcasts votes_changed', async () => {
    const { a, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    await vote(card.id, a.id);
    const res = await retract(card.id, a.id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ pins: 3, votes: 0, myVotes: {} });
    expect(broadcasts.at(-1)).toEqual({ roomId: room.id, msg: { t: 'votes_changed', cards: [{ id: card.id, votes: 0, votesRev: 2 }] } });
  });

  it('votesRev grows with every vote and retract', async () => {
    const { a, room } = await votingRoom();
    const card = await addCard(room.id, a.id);
    const seen: [number, number][] = [];
    for (const act of [vote, vote, retract]) {
      expect((await act(card.id, a.id)).statusCode).toBe(200);
      const msg = broadcasts.at(-1)!.msg;
      if (msg.t !== 'votes_changed') throw new Error('expected votes_changed');
      seen.push([msg.cards[0]!.votes, msg.cards[0]!.votesRev]);
    }
    expect(seen).toEqual([
      [1, 1],
      [2, 2],
      [1, 3],
    ]);
  });

  it('DELETE vote on the stack top takes the vote from the lower card', async () => {
    const { a, room } = await votingRoom();
    const top = await addCard(room.id, a.id, 'top');
    const low = await addCard(room.id, a.id, 'low');
    await vote(low.id, a.id);
    expect((await merge(room.id, a.id, low.id, top.id)).statusCode).toBe(200);
    const res = await retract(top.id, a.id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ pins: 3, votes: 0, myVotes: {} });
    expect(broadcasts.at(-1)!.msg).toEqual({ t: 'votes_changed', cards: [{ id: low.id, votes: 0, votesRev: 2 }] });
  });

  it('deleting a voted card returns pins to every voter and tells them', async () => {
    const { a, b, room } = await votingRoom();
    await takePins(room.id, b.id);
    const card = await addCard(room.id, a.id);
    await vote(card.id, a.id);
    await vote(card.id, b.id);
    await vote(card.id, b.id);
    direct.length = 0;
    expect((await del(card.id, a.id)).statusCode).toBe(204);
    expect(direct).toContainEqual({ roomId: room.id, userId: a.id, msg: { t: 'pins_changed', pins: 3, myVotes: {} } });
    expect(direct).toContainEqual({ roomId: room.id, userId: b.id, msg: { t: 'pins_changed', pins: 3, myVotes: {} } });
    expect(direct).toHaveLength(2);
    expect(await getPinsState(db, room.id, b.id)).toEqual({ pins: 3, myVotes: {} });
  });
});

/** Opt-in: set TEST_PG_URL to a disposable Postgres database (migrations run on start). */
describe.skipIf(!process.env.TEST_PG_URL)('voting on real Postgres', () => {
  let app: FastifyInstance;
  let db: Db;
  beforeAll(async () => {
    ({ app, db } = await buildTestApp({}, { pgUrl: process.env.TEST_PG_URL }));
  });
  afterAll(() => app.close());

  const asUser = (userId: string) => ({ 'x-user-id': userId });
  const mkUser = async () =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/users',
        payload: {
          name: 'Пг',
          avatar: { kind: 'preset', ref: 'bottts-1' },
          outfit: { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' },
        },
      })
    ).json<UserDto>();

  it('concurrent votes on two cards with one pin left: exactly one succeeds', async () => {
    const admin = await mkUser();
    const room = (
      await app.inject({ method: 'POST', url: '/api/rooms', headers: asUser(admin.id), payload: { name: 'PG' } })
    ).json<RoomDto>();
    await app.inject({ method: 'PATCH', url: `/api/rooms/${room.id}/voting`, headers: asUser(admin.id), payload: { voting: true } });
    await db.update(rooms).set({ pinsPerUser: 1 }).where(eq(rooms.id, room.id));
    // Several rounds: a single pair may happen not to overlap.
    for (let round = 0; round < 10; round++) {
      const voter = await mkUser();
      expect((await app.inject({ method: 'POST', url: `/api/rooms/${room.id}/pins`, headers: asUser(voter.id) })).statusCode).toBe(201);
      const [c1, c2] = await Promise.all(
        ['1', '2'].map(async (text) =>
          (
            await app.inject({
              method: 'POST',
              url: `/api/rooms/${room.id}/cards`,
              headers: asUser(admin.id),
              payload: { type: 'good', text },
            })
          ).json<CardDto>(),
        ),
      );
      const res = await Promise.all(
        [c1!, c2!].map((c) => app.inject({ method: 'POST', url: `/api/cards/${c.id}/vote`, headers: asUser(voter.id) })),
      );
      expect(res.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      expect(await getPinsState(db, room.id, voter.id)).toMatchObject({ pins: 0 });
    }
  });
});

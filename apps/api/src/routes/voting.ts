import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { GrantPinsBody, ROOM_ID_RE, RoomSettingsBody, VotingBody, type VoteResponse } from '@campfire/shared';
import { requireUserId } from '../app';
import { cards, roomPins, rooms, users } from '../db/schema';
import { HttpError } from '../errors';
import type { Db } from '../db/client';
import { castVote, getPinsState, grantPins, retractVote, takePins } from '../services/pins';
import { assertNotBanned, requireRoomAdmin } from './admin';
import { toRoomDto, toRoomSettings } from './rooms';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_ROOM = 'Комната не найдена';
const NO_CARD = 'Карточка не найдена';

/**
 * While voting is on, nobody (the admin included) may edit or delete a card.
 * Reads the room `FOR SHARE`: the voting switch updates that row, so it waits for an edit in flight, and an edit
 * started after the switch sees the new flag.
 */
export async function assertCardsEditable(db: Pick<Db, 'select'>, roomId: string): Promise<void> {
  const [room] = await db.select({ voting: rooms.voting }).from(rooms).where(eq(rooms.id, roomId)).limit(1).for('share');
  if (room?.voting) throw new HttpError(409, 'Во время голосования карточки менять нельзя');
}

export async function votingRoutes(api: FastifyInstance): Promise<void> {
  const { db, broadcaster, moderator } = api.deps;

  api.patch<{ Params: { id: string } }>('/rooms/:id/voting', async (req) => {
    const roomId = req.params.id;
    const userId = await requireRoomAdmin(req, roomId);
    assertNotBanned(moderator, roomId, userId);
    const body = VotingBody.parse(req.body);
    const [row] = await db
      .update(rooms)
      .set({
        ...(body.voting !== undefined && { voting: body.voting }),
        ...(body.sortByVotes !== undefined && { sortByVotes: body.sortByVotes }),
      })
      .where(eq(rooms.id, roomId))
      .returning();
    if (!row) throw new HttpError(404, NO_ROOM);
    broadcaster.broadcast(roomId, { t: 'voting_changed', voting: row.voting, sortByVotes: row.sortByVotes });
    return toRoomDto(row);
  });

  api.patch<{ Params: { id: string } }>('/rooms/:id/settings', async (req) => {
    const roomId = req.params.id;
    const userId = await requireRoomAdmin(req, roomId);
    assertNotBanned(moderator, roomId, userId);
    const body = RoomSettingsBody.parse(req.body);
    const [row] = await db
      .update(rooms)
      .set({
        ...(body.pinsPerUser !== undefined && { pinsPerUser: body.pinsPerUser }),
        ...(body.maxVotesPerCard !== undefined && { maxVotesPerCard: body.maxVotesPerCard }),
        ...(body.oneVotePerCard !== undefined && { oneVotePerCard: body.oneVotePerCard }),
      })
      .where(eq(rooms.id, roomId))
      .returning();
    if (!row) throw new HttpError(404, NO_ROOM);
    broadcaster.broadcast(roomId, { t: 'settings_changed', settings: toRoomSettings(row) });
    // pinsPerUser moves every box holder's balance, online or not.
    const holders = await db.select({ userId: roomPins.userId }).from(roomPins).where(eq(roomPins.roomId, roomId));
    for (const h of holders) {
      broadcaster.sendToUser(roomId, h.userId, { t: 'pins_changed', ...(await getPinsState(db, roomId, h.userId)) });
    }
    return toRoomDto(row);
  });

  api.post<{ Params: { id: string } }>('/rooms/:id/pins/grant', async (req) => {
    const roomId = req.params.id;
    const userId = await requireRoomAdmin(req, roomId);
    assertNotBanned(moderator, roomId, userId);
    const body = GrantPinsBody.parse(req.body);
    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, body.userId)).limit(1);
    if (!target) throw new HttpError(404, 'Пользователь не найден');
    await grantPins(db, roomId, body.userId, body.amount);
    const state = await getPinsState(db, roomId, body.userId);
    broadcaster.sendToUser(roomId, body.userId, { t: 'pins_changed', ...state });
    return { pins: state.pins };
  });

  api.post<{ Params: { id: string } }>('/rooms/:id/pins', async (req, reply) => {
    const userId = await requireUserId(req);
    const roomId = req.params.id;
    if (!ROOM_ID_RE.test(roomId)) throw new HttpError(404, NO_ROOM);
    const [room] = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, roomId)).limit(1);
    if (!room) throw new HttpError(404, NO_ROOM);
    assertNotBanned(moderator, roomId, userId);
    if (!(await takePins(db, roomId, userId))) throw new HttpError(409, 'Булавки уже взяты');
    const { pins } = await getPinsState(db, roomId, userId);
    return reply.status(201).send({ pins });
  });

  api.post<{ Params: { id: string } }>('/cards/:id/vote', async (req): Promise<VoteResponse> => {
    const userId = await requireUserId(req);
    const { id } = req.params;
    if (!UUID_RE.test(id)) throw new HttpError(404, NO_CARD);
    const [card] = await db.select({ roomId: cards.roomId }).from(cards).where(eq(cards.id, id)).limit(1);
    if (!card) throw new HttpError(404, NO_CARD);
    assertNotBanned(moderator, card.roomId, userId);
    const result = await castVote(db, userId, id);
    broadcaster.broadcast(result.roomId, { t: 'votes_changed', cards: [{ id: result.cardId, votes: result.cardVotes, votesRev: result.cardVotesRev }] });
    return { pins: result.pins, votes: result.unitVotes, myVotes: result.myVotes };
  });

  api.delete<{ Params: { id: string } }>('/cards/:id/vote', async (req): Promise<VoteResponse> => {
    const userId = await requireUserId(req);
    const { id } = req.params;
    if (!UUID_RE.test(id)) throw new HttpError(404, NO_CARD);
    const [card] = await db.select({ roomId: cards.roomId }).from(cards).where(eq(cards.id, id)).limit(1);
    if (!card) throw new HttpError(404, NO_CARD);
    assertNotBanned(moderator, card.roomId, userId);
    const result = await retractVote(db, userId, id);
    broadcaster.broadcast(result.roomId, { t: 'votes_changed', cards: [{ id: result.cardId, votes: result.cardVotes, votesRev: result.cardVotesRev }] });
    return { pins: result.pins, votes: result.unitVotes, myVotes: result.myVotes };
  });
}

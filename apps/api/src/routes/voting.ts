import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { VotingBody, type VoteResponse } from '@campfire/shared';
import { requireUserId } from '../app';
import { cards, rooms } from '../db/schema';
import { HttpError } from '../errors';
import type { Db } from '../db/client';
import { castVote, getPinsState, takePins } from '../services/pins';
import { assertNotBanned, requireRoomAdmin } from './admin';
import { ROOM_ID_RE, toRoomDto } from './rooms';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_ROOM = 'Комната не найдена';
const NO_CARD = 'Карточка не найдена';

/**
 * While voting is on, only the room admin may delete a card with votes or change its type.
 * Takes the already-authenticated caller id (not the request) so it never queries outside a transaction.
 * Call it with the vote count read under the card's row lock so a concurrent vote cannot slip past.
 */
export async function assertVotesEditable(
  db: Pick<Db, 'select'>,
  userId: string,
  card: { roomId: string; votes: number },
): Promise<void> {
  if (card.votes <= 0) return;
  const [room] = await db
    .select({ voting: rooms.voting, adminId: rooms.adminId })
    .from(rooms)
    .where(eq(rooms.id, card.roomId))
    .limit(1);
  if (room?.voting && room.adminId !== userId) {
    throw new HttpError(403, 'Во время голосования карточку с голосами может менять только админ');
  }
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
    broadcaster.broadcast(result.roomId, { t: 'votes_changed', cards: [{ id: result.cardId, votes: result.cardVotes }] });
    return { pins: result.pins, votes: result.unitVotes, myVotes: result.myVotes };
  });
}

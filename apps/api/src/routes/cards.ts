import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { CreateCardBody, MergeStacksBody, ROOM_ID_RE, UpdateCardBody } from '@campfire/shared';
import { requireUserId } from '../app';
import { cards, rooms } from '../db/schema';
import { HttpError } from '../errors';
import { getPinsState, voterIds } from '../services/pins';
import { getCardWithAuthor, getCardsWithAuthor, listRoomCards } from '../services/cards';
import { detachCard, lockStacks, mergeStacks, moveToTop, unstackCard } from '../services/stacks';
import { assertNotBanned, isRoomAdmin, requireRoomAdmin } from './admin';
import { assertCardsEditable } from './voting';

export { toCardDto, listRoomCards } from '../services/cards';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_ROOM = 'Комната не найдена';
const NO_CARD = 'Карточка не найдена';
const NOT_YOURS = 'Можно менять только свои карточки';

export async function cardRoutes(api: FastifyInstance): Promise<void> {
  const { db, broadcaster, moderator } = api.deps;

  const assertRoom = async (id: string) => {
    if (!ROOM_ID_RE.test(id)) throw new HttpError(404, NO_ROOM);
    const [row] = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, id)).limit(1);
    if (!row) throw new HttpError(404, NO_ROOM);
  };

  /** Only the author or a room admin may edit or delete a card. */
  const assertCanChange = async (card: { roomId: string; authorId: string }, userId: string) => {
    if (card.authorId !== userId && !(await isRoomAdmin(db, card.roomId, userId))) throw new HttpError(403, NOT_YOURS);
  };

  api.get<{ Params: { id: string } }>('/rooms/:id/cards', async (req) => {
    await assertRoom(req.params.id);
    return listRoomCards(db, req.params.id);
  });

  api.post<{ Params: { id: string } }>('/rooms/:id/cards', async (req, reply) => {
    const userId = await requireUserId(req);
    const body = CreateCardBody.parse(req.body);
    await assertRoom(req.params.id);
    assertNotBanned(moderator, req.params.id, userId);
    const id = randomUUID();
    await db.insert(cards).values({
      id,
      roomId: req.params.id,
      authorId: userId,
      type: body.type,
      text: body.text,
      updatedBy: userId,
    });
    const card = (await getCardWithAuthor(db, id))!;
    broadcaster.broadcast(card.roomId, { t: 'card_created', card });
    return reply.status(201).send(card);
  });

  api.patch<{ Params: { id: string } }>('/cards/:id', async (req) => {
    const userId = await requireUserId(req);
    const { id } = req.params;
    if (!UUID_RE.test(id)) throw new HttpError(404, NO_CARD);
    const body = UpdateCardBody.parse(req.body);
    const [existing] = await db
      .select({ roomId: cards.roomId, authorId: cards.authorId })
      .from(cards)
      .where(eq(cards.id, id))
      .limit(1);
    if (!existing) throw new HttpError(404, NO_CARD);
    assertNotBanned(moderator, existing.roomId, userId);
    await assertCanChange(existing, userId);
    const detached = await db.transaction(async (tx) => {
      let ids: string[] = [];
      // Decided under the stack lock so a concurrent merge cannot mix types in a stack:
      // a card that changes type leaves its stack (detachCard is a no-op for a single card).
      const card = (await lockStacks(tx, [id])).find((r) => r.id === id);
      if (!card) throw new HttpError(404, NO_CARD);
      await assertCardsEditable(tx, card.roomId);
      if (body.type !== undefined && body.type !== card.type) ids = await detachCard(tx, userId, id);
      const updated = await tx
        .update(cards)
        .set({
          ...(body.text !== undefined && { text: body.text }),
          ...(body.type !== undefined && { type: body.type }),
          updatedAt: new Date(),
          updatedBy: userId,
        })
        .where(eq(cards.id, id))
        .returning({ id: cards.id });
      if (updated.length === 0) throw new HttpError(404, NO_CARD);
      return ids;
    });
    const card = (await getCardWithAuthor(db, id))!;
    if (detached.length > 0) {
      const changed = await getCardsWithAuthor(db, [...new Set([id, ...detached])]);
      broadcaster.broadcast(card.roomId, { t: 'cards_updated', cards: changed });
    } else {
      broadcaster.broadcast(card.roomId, { t: 'card_updated', card });
    }
    return card;
  });

  api.delete<{ Params: { id: string } }>('/cards/:id', async (req, reply) => {
    const userId = await requireUserId(req);
    const { id } = req.params;
    if (!UUID_RE.test(id)) throw new HttpError(404, NO_CARD);
    const [existing] = await db
      .select({ roomId: cards.roomId, authorId: cards.authorId })
      .from(cards)
      .where(eq(cards.id, id))
      .limit(1);
    if (!existing) throw new HttpError(404, NO_CARD);
    assertNotBanned(moderator, existing.roomId, userId);
    await assertCanChange(existing, userId);
    const { roomId, collapsed, voters } = await db.transaction(async (tx) => {
      const card = (await lockStacks(tx, [id])).find((r) => r.id === id);
      if (!card) throw new HttpError(404, NO_CARD);
      await assertCardsEditable(tx, card.roomId);
      // Collected before the delete cascades the votes away.
      const voters = await voterIds(tx, [id]);
      // Detaching first dissolves a stack that would be left with a single card.
      const ids = await detachCard(tx, userId, id);
      const [row] = await tx.delete(cards).where(eq(cards.id, id)).returning({ roomId: cards.roomId });
      if (!row) throw new HttpError(404, NO_CARD);
      return { roomId: row.roomId, collapsed: ids.filter((x) => x !== id), voters };
    });
    broadcaster.broadcast(roomId, { t: 'card_deleted', cardId: id });
    if (collapsed.length > 0) {
      broadcaster.broadcast(roomId, { t: 'cards_updated', cards: await getCardsWithAuthor(db, collapsed) });
    }
    // Votes on the deleted card are gone, so the voters' pins are back.
    for (const voterId of voters) {
      broadcaster.sendToUser(roomId, voterId, { t: 'pins_changed', ...(await getPinsState(db, roomId, voterId)) });
    }
    return reply.status(204).send();
  });

  const sendStackChange = async (roomId: string, ids: string[]) => {
    const changed = await getCardsWithAuthor(db, ids);
    if (changed.length > 0) broadcaster.broadcast(roomId, { t: 'cards_updated', cards: changed });
    return changed;
  };

  /** Resolves the card's room and requires the caller to be its admin and not banned. */
  const requireCardAdmin = async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const { id } = req.params;
    await requireUserId(req);
    if (!UUID_RE.test(id)) throw new HttpError(404, NO_CARD);
    const [card] = await db.select({ roomId: cards.roomId }).from(cards).where(eq(cards.id, id)).limit(1);
    if (!card) throw new HttpError(404, NO_CARD);
    const userId = await requireRoomAdmin(req, card.roomId);
    assertNotBanned(moderator, card.roomId, userId);
    return userId;
  };

  api.post<{ Params: { id: string } }>('/rooms/:id/stacks/merge', async (req) => {
    const roomId = req.params.id;
    const userId = await requireRoomAdmin(req, roomId);
    assertNotBanned(moderator, roomId, userId);
    const body = MergeStacksBody.parse(req.body);
    const ids = await mergeStacks(db, roomId, userId, body);
    return sendStackChange(roomId, ids);
  });

  api.post<{ Params: { id: string } }>('/cards/:id/unstack', async (req) => {
    const userId = await requireCardAdmin(req);
    const { roomId, ids } = await unstackCard(db, userId, req.params.id);
    return sendStackChange(roomId, ids);
  });

  api.post<{ Params: { id: string } }>('/cards/:id/stack-top', async (req) => {
    const userId = await requireCardAdmin(req);
    const { roomId, ids } = await moveToTop(db, userId, req.params.id);
    return sendStackChange(roomId, ids);
  });
}

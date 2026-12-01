import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { CreateCardBody, UpdateCardBody } from '@campfire/shared';
import { requireUserId } from '../app';
import { cards, rooms } from '../db/schema';
import { HttpError } from '../errors';
import { getCardWithAuthor, listRoomCards } from '../services/cards';
import { assertNotBanned } from './admin';
import { ROOM_ID_RE } from './rooms';

export { toCardDto, listRoomCards } from '../services/cards';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_ROOM = 'Комната не найдена';
const NO_CARD = 'Карточка не найдена';

export async function cardRoutes(api: FastifyInstance): Promise<void> {
  const { db, broadcaster, moderator } = api.deps;

  const assertRoom = async (id: string) => {
    if (!ROOM_ID_RE.test(id)) throw new HttpError(404, NO_ROOM);
    const [row] = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, id)).limit(1);
    if (!row) throw new HttpError(404, NO_ROOM);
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
    const [existing] = await db.select({ roomId: cards.roomId }).from(cards).where(eq(cards.id, id)).limit(1);
    if (!existing) throw new HttpError(404, NO_CARD);
    assertNotBanned(moderator, existing.roomId, userId);
    const updated = await db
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
    const card = (await getCardWithAuthor(db, id))!;
    broadcaster.broadcast(card.roomId, { t: 'card_updated', card });
    return card;
  });

  api.delete<{ Params: { id: string } }>('/cards/:id', async (req, reply) => {
    const userId = await requireUserId(req);
    const { id } = req.params;
    if (!UUID_RE.test(id)) throw new HttpError(404, NO_CARD);
    const [existing] = await db.select({ roomId: cards.roomId }).from(cards).where(eq(cards.id, id)).limit(1);
    if (!existing) throw new HttpError(404, NO_CARD);
    assertNotBanned(moderator, existing.roomId, userId);
    const [row] = await db.delete(cards).where(eq(cards.id, id)).returning({ roomId: cards.roomId });
    if (!row) throw new HttpError(404, NO_CARD);
    broadcaster.broadcast(row.roomId, { t: 'card_deleted', cardId: id });
    return reply.status(204).send();
  });
}

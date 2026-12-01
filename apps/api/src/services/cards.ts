import { asc, eq } from 'drizzle-orm';
import type { CardDto } from '@campfire/shared';
import type { Db } from '../db/client';
import { cards, users } from '../db/schema';

export type CardRow = typeof cards.$inferSelect;
export type AuthorRow = Pick<typeof users.$inferSelect, 'id' | 'name' | 'avatarKind' | 'avatarRef'>;

export const toCardDto = (row: CardRow, author: AuthorRow): CardDto => ({
  id: row.id,
  roomId: row.roomId,
  type: row.type,
  text: row.text,
  author: { id: author.id, name: author.name, avatar: { kind: author.avatarKind, ref: author.avatarRef } },
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const authorColumns = {
  id: users.id,
  name: users.name,
  avatarKind: users.avatarKind,
  avatarRef: users.avatarRef,
};

export async function listRoomCards(db: Db, roomId: string): Promise<CardDto[]> {
  const rows = await db
    .select({ card: cards, author: authorColumns })
    .from(cards)
    .innerJoin(users, eq(users.id, cards.authorId))
    .where(eq(cards.roomId, roomId))
    .orderBy(asc(cards.createdAt), asc(cards.id));
  return rows.map((r) => toCardDto(r.card, r.author));
}

export async function getCardWithAuthor(db: Db, cardId: string): Promise<CardDto | null> {
  const [r] = await db
    .select({ card: cards, author: authorColumns })
    .from(cards)
    .innerJoin(users, eq(users.id, cards.authorId))
    .where(eq(cards.id, cardId))
    .limit(1);
  return r ? toCardDto(r.card, r.author) : null;
}

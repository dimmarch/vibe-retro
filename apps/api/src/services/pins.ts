import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { MAX_VOTES_PER_UNIT, PINS_PER_BOX } from '@campfire/shared';
import type { Db } from '../db/client';
import { cards, roomPins, rooms } from '../db/schema';
import { HttpError } from '../errors';
import { lockStacks } from './stacks';

const NO_CARD = 'Карточка не найдена';

/** Pins the user still holds in the room, or null if they have not taken any yet. */
export async function getPins(db: Db, roomId: string, userId: string): Promise<number | null> {
  const [row] = await db
    .select({ pinsLeft: roomPins.pinsLeft })
    .from(roomPins)
    .where(and(eq(roomPins.roomId, roomId), eq(roomPins.userId, userId)))
    .limit(1);
  return row ? row.pinsLeft : null;
}

/** Gives the user a full box once per room; false if they already took it. */
export async function takePins(db: Db, roomId: string, userId: string): Promise<boolean> {
  const inserted = await db
    .insert(roomPins)
    .values({ roomId, userId, pinsLeft: PINS_PER_BOX })
    .onConflictDoNothing()
    .returning({ userId: roomPins.userId });
  return inserted.length > 0;
}

export type VoteResult = { roomId: string; cardId: string; cardVotes: number; unitVotes: number; pins: number };

/**
 * Spends one of the user's pins on the layout unit topped by `cardId`. The cap is checked
 * under the stack lock and the pin is spent with a conditional update, so concurrent votes
 * can neither overfill a unit nor spend more pins than the user has. `updatedAt` is left
 * alone: votes travel separately from card edits. The ban check is the caller's (it lives
 * in memory, not in the database) and must run before this.
 */
export async function castVote(db: Db, userId: string, cardId: string): Promise<VoteResult> {
  return db.transaction(async (tx) => {
    const [card] = await tx
      .select({ roomId: cards.roomId, voting: rooms.voting })
      .from(cards)
      .innerJoin(rooms, eq(rooms.id, cards.roomId))
      .where(eq(cards.id, cardId))
      .limit(1);
    if (!card) throw new HttpError(404, NO_CARD);
    if (!card.voting) throw new HttpError(409, 'Голосование не идёт');

    const locked = await lockStacks(tx, [cardId]);
    const target = locked.find((r) => r.id === cardId);
    if (!target) throw new HttpError(404, NO_CARD);
    const unit = target.stackId === null ? [target] : locked.filter((r) => r.stackId === target.stackId);
    if (unit.some((r) => r.stackPos! < target.stackPos!)) {
      throw new HttpError(400, 'Голосовать можно только за верхнюю карточку стопки');
    }
    const counts = await tx
      .select({ id: cards.id, votes: cards.votes })
      .from(cards)
      .where(inArray(cards.id, unit.map((r) => r.id)));
    const unitVotes = counts.reduce((sum, r) => sum + r.votes, 0);
    const [spent] = await tx
      .update(roomPins)
      .set({ pinsLeft: sql`${roomPins.pinsLeft} - 1` })
      .where(and(eq(roomPins.roomId, card.roomId), eq(roomPins.userId, userId), gt(roomPins.pinsLeft, 0)))
      .returning({ pinsLeft: roomPins.pinsLeft });
    if (!spent) throw new HttpError(409, 'Нет булавок');
    // Thrown after the decrement: the transaction rolls back, so a rejected vote spends no pin.
    if (unitVotes >= MAX_VOTES_PER_UNIT) throw new HttpError(409, 'На карточке максимум булавок');

    const [voted] = await tx
      .update(cards)
      .set({ votes: sql`${cards.votes} + 1` })
      .where(eq(cards.id, cardId))
      .returning({ votes: cards.votes });
    return { roomId: card.roomId, cardId, cardVotes: voted!.votes, unitVotes: unitVotes + 1, pins: spent.pinsLeft };
  });
}

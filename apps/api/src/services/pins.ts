import { and, eq, inArray, sql } from 'drizzle-orm';
import type { MyVotes } from '@campfire/shared';
import type { Db } from '../db/client';
import { cardVotes, cards, roomPins, rooms } from '../db/schema';
import { HttpError } from '../errors';
import { lockStacks, type Tx } from './stacks';

const NO_CARD = 'Карточка не найдена';
const NO_PINS = 'Нет булавок';

/** Pins the user still holds: `pinsPerUser + bonus − pins on this room's cards`, never below zero. */
function pinsLeftSql(roomId: string, userId: string) {
  return sql<number>`greatest(0, ${rooms.pinsPerUser} + ${roomPins.bonus} - coalesce((
    select sum(cv.count) from card_votes cv join cards c on c.id = cv.card_id
    where cv.user_id = ${userId} and c.room_id = ${roomId}
  ), 0))::int`;
}

async function myVotesIn(db: Db | Tx, roomId: string, userId: string): Promise<MyVotes> {
  const rows = await db
    .select({ cardId: cardVotes.cardId, count: cardVotes.count })
    .from(cardVotes)
    .innerJoin(cards, eq(cards.id, cardVotes.cardId))
    .where(and(eq(cardVotes.userId, userId), eq(cards.roomId, roomId)));
  return Object.fromEntries(rows.map((r) => [r.cardId, r.count]));
}

/** The user's pin balance in the room (null if they have not taken the box) and where their pins are. */
export async function getPinsState(
  db: Db | Tx,
  roomId: string,
  userId: string,
): Promise<{ pins: number | null; myVotes: MyVotes }> {
  const [row] = await db
    .select({ pins: pinsLeftSql(roomId, userId) })
    .from(roomPins)
    .innerJoin(rooms, eq(rooms.id, roomPins.roomId))
    .where(and(eq(roomPins.roomId, roomId), eq(roomPins.userId, userId)))
    .limit(1);
  return { pins: row ? row.pins : null, myVotes: await myVotesIn(db, roomId, userId) };
}

/** Gives the user their box once per room; false if they already took it. */
export async function takePins(db: Db, roomId: string, userId: string): Promise<boolean> {
  const inserted = await db
    .insert(roomPins)
    .values({ roomId, userId })
    .onConflictDoNothing()
    .returning({ userId: roomPins.userId });
  return inserted.length > 0;
}

/** Adds bonus pins; a user who never took the box gets it with the bonus already in it. */
export async function grantPins(db: Db | Tx, roomId: string, userId: string, amount: number): Promise<void> {
  await db
    .insert(roomPins)
    .values({ roomId, userId, bonus: amount })
    .onConflictDoUpdate({ target: [roomPins.roomId, roomPins.userId], set: { bonus: sql`${roomPins.bonus} + ${amount}` } });
}

/** Distinct users who have votes on any of the cards. */
export async function voterIds(tx: Db | Tx, cardIds: string[]): Promise<string[]> {
  if (cardIds.length === 0) return [];
  const rows = await tx
    .selectDistinct({ userId: cardVotes.userId })
    .from(cardVotes)
    .where(inArray(cardVotes.cardId, cardIds));
  return rows.map((r) => r.userId);
}

export type VoteResult = {
  roomId: string;
  cardId: string;
  cardVotes: number;
  cardVotesRev: number;
  unitVotes: number;
  pins: number;
  myVotes: MyVotes;
};

type VotingCard = { roomId: string; maxVotesPerCard: number; oneVotePerCard: boolean };

async function votingCard(tx: Tx, cardId: string): Promise<VotingCard> {
  const [card] = await tx
    .select({
      roomId: cards.roomId,
      voting: rooms.voting,
      maxVotesPerCard: rooms.maxVotesPerCard,
      oneVotePerCard: rooms.oneVotePerCard,
    })
    .from(cards)
    .innerJoin(rooms, eq(rooms.id, cards.roomId))
    .where(eq(cards.id, cardId))
    .limit(1);
  if (!card) throw new HttpError(404, NO_CARD);
  if (!card.voting) throw new HttpError(409, 'Голосование не идёт');
  return card;
}

/** Locks the card's stack (or the lone card) and returns the layout unit it belongs to. */
async function lockUnit(tx: Tx, cardId: string) {
  const locked = await lockStacks(tx, [cardId]);
  const target = locked.find((r) => r.id === cardId);
  if (!target) throw new HttpError(404, NO_CARD);
  const unit = target.stackId === null ? [target] : locked.filter((r) => r.stackId === target.stackId);
  return { target, unit };
}

/**
 * Locks the user's `room_pins` row and returns their balance. Every change to the user's votes
 * takes this lock (after `lockStacks`, always in that order), so their votes are serialized and
 * the balance read here cannot be spent twice.
 *
 * The lock and the balance MUST stay two statements. Under READ COMMITTED a statement reads one
 * snapshot taken when it starts: if the balance were computed in the locking SELECT, a statement
 * that waited for a concurrent vote to commit would still sum that user's `card_votes` as they were
 * before it (the other vote never updates the `room_pins` row, so Postgres does not re-evaluate),
 * and both votes would spend the same last pin. The second statement starts after the lock is
 * granted and sees every committed vote.
 */
async function lockPins(tx: Tx, roomId: string, userId: string): Promise<number | null> {
  const [locked] = await tx
    .select({ userId: roomPins.userId })
    .from(roomPins)
    .where(and(eq(roomPins.roomId, roomId), eq(roomPins.userId, userId)))
    .for('update');
  if (!locked) return null;
  return (await getPinsState(tx, roomId, userId)).pins;
}

async function result(
  tx: Tx,
  roomId: string,
  userId: string,
  cardId: string,
  card: { votes: number; votesRev: number },
  unitVotes: number,
) {
  const state = await getPinsState(tx, roomId, userId);
  return { roomId, cardId, cardVotes: card.votes, cardVotesRev: card.votesRev, unitVotes, pins: state.pins ?? 0, myVotes: state.myVotes };
}

/**
 * Spends one of the user's pins on the layout unit topped by `cardId`. Limits come from the
 * room settings and are checked under the stack lock and the user's `room_pins` row lock, so
 * concurrent votes can neither overfill a unit nor spend more pins than the user has.
 * `updatedAt` is left alone: votes travel separately from card edits. The ban check is the
 * caller's (it lives in memory, not in the database) and must run before this.
 */
export async function castVote(db: Db, userId: string, cardId: string): Promise<VoteResult> {
  return db.transaction(async (tx) => {
    const card = await votingCard(tx, cardId);
    const { target, unit } = await lockUnit(tx, cardId);
    if (unit.some((r) => r.stackPos! < target.stackPos!)) {
      throw new HttpError(400, 'Голосовать можно только за верхнюю карточку стопки');
    }
    const pins = await lockPins(tx, card.roomId, userId);
    if (pins === null || pins <= 0) throw new HttpError(409, NO_PINS);
    const unitVotes = unit.reduce((sum, r) => sum + r.votes, 0);
    if (unitVotes >= card.maxVotesPerCard) throw new HttpError(409, 'На карточке максимум булавок');
    if (card.oneVotePerCard) {
      const [mine] = await tx
        .select({ cardId: cardVotes.cardId })
        .from(cardVotes)
        .where(and(eq(cardVotes.userId, userId), inArray(cardVotes.cardId, unit.map((r) => r.id))))
        .limit(1);
      if (mine) throw new HttpError(409, 'Вы уже проголосовали');
    }

    await tx
      .insert(cardVotes)
      .values({ cardId, userId, count: 1 })
      .onConflictDoUpdate({ target: [cardVotes.cardId, cardVotes.userId], set: { count: sql`${cardVotes.count} + 1` } });
    const [voted] = await tx
      .update(cards)
      .set({ votes: sql`${cards.votes} + 1`, votesRev: sql`${cards.votesRev} + 1` })
      .where(eq(cards.id, cardId))
      .returning({ votes: cards.votes, votesRev: cards.votesRev });
    return result(tx, card.roomId, userId, cardId, voted!, unitVotes + 1);
  });
}

/**
 * Takes one of the user's pins back from the layout unit of `cardId`: from `cardId` itself if
 * it holds their vote, otherwise from the highest card of the stack (smallest `stackPos`) that
 * does. The returned `cardId` is the card the pin came from.
 */
export async function retractVote(db: Db, userId: string, cardId: string): Promise<VoteResult> {
  return db.transaction(async (tx) => {
    const card = await votingCard(tx, cardId);
    const { unit } = await lockUnit(tx, cardId);
    await lockPins(tx, card.roomId, userId);
    const mine = await tx
      .select({ cardId: cardVotes.cardId, count: cardVotes.count })
      .from(cardVotes)
      .where(and(eq(cardVotes.userId, userId), inArray(cardVotes.cardId, unit.map((r) => r.id))));
    const voted = new Map(mine.map((r) => [r.cardId, r.count]));
    const from =
      voted.has(cardId)
        ? cardId
        : unit
            .filter((r) => voted.has(r.id))
            .sort((a, b) => a.stackPos! - b.stackPos! || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]?.id;
    if (from === undefined) throw new HttpError(409, 'Вашего голоса здесь нет');

    const own = and(eq(cardVotes.cardId, from), eq(cardVotes.userId, userId));
    if (voted.get(from)! > 1) {
      await tx.update(cardVotes).set({ count: sql`${cardVotes.count} - 1` }).where(own);
    } else {
      await tx.delete(cardVotes).where(own);
    }
    const [left] = await tx
      .update(cards)
      .set({ votes: sql`${cards.votes} - 1`, votesRev: sql`${cards.votesRev} + 1` })
      .where(eq(cards.id, from))
      .returning({ votes: cards.votes, votesRev: cards.votesRev });
    const unitVotes = unit.reduce((sum, r) => sum + r.votes, 0) - 1;
    return result(tx, card.roomId, userId, from, left!, unitVotes);
  });
}

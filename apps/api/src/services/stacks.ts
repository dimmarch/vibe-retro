import { randomUUID } from 'node:crypto';
import { asc, eq, inArray, or } from 'drizzle-orm';
import type { z } from 'zod';
import type { MergeStacksBody } from '@campfire/shared';
import type { Db } from '../db/client';
import { cards } from '../db/schema';
import { HttpError } from '../errors';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const NO_CARD = 'Карточка не найдена';

const stackColumns = {
  id: cards.id,
  roomId: cards.roomId,
  type: cards.type,
  stackId: cards.stackId,
  stackPos: cards.stackPos,
  votes: cards.votes,
};
type StackRow = { id: string; roomId: string; type: string; stackId: string | null; stackPos: number | null; votes: number };

/**
 * Locks the given cards together with every card of their stacks in a single
 * `SELECT ... FOR UPDATE ORDER BY id`, so all stack operations acquire row locks in the
 * same order and cannot deadlock each other. Every stack write goes through this lock,
 * so once it is held no card can join or leave these stacks. If the stacks changed
 * between the unlocked lookup and the lock, the operation fails with 409 instead of
 * taking more locks.
 */
export async function lockStacks(tx: Tx, cardIds: string[]): Promise<StackRow[]> {
  const seen = await tx.select({ id: cards.id, stackId: cards.stackId }).from(cards).where(inArray(cards.id, cardIds));
  const stackIds = [...new Set(seen.flatMap((r) => (r.stackId === null ? [] : [r.stackId])))];
  const scope =
    stackIds.length === 0 ? inArray(cards.id, cardIds) : or(inArray(cards.id, cardIds), inArray(cards.stackId, stackIds));
  const locked = await tx.select(stackColumns).from(cards).where(scope).orderBy(asc(cards.id)).for('update');
  const now = await tx.select({ id: cards.id }).from(cards).where(scope);
  const lockedIds = new Set(locked.map((r) => r.id));
  const stable =
    now.length === locked.length &&
    now.every((r) => lockedIds.has(r.id)) &&
    seen.every((s) => locked.find((r) => r.id === s.id)?.stackId === s.stackId);
  if (!stable) throw new HttpError(409, 'Стопка изменилась, повторите действие');
  return locked;
}

function findCard(locked: StackRow[], cardId: string): StackRow {
  const row = locked.find((r) => r.id === cardId);
  if (!row) throw new HttpError(404, NO_CARD);
  return row;
}

/** Locked cards of a stack, top first. */
function membersOf(locked: StackRow[], stackId: string): StackRow[] {
  return locked
    .filter((r) => r.stackId === stackId)
    .sort((a, b) => a.stackPos! - b.stackPos! || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

async function setStack(tx: Tx, by: string, cardId: string, stackId: string | null, stackPos: number | null) {
  await tx
    .update(cards)
    .set({ stackId, stackPos, updatedAt: new Date(), updatedBy: by })
    .where(eq(cards.id, cardId));
}

/** Writes `order` as one stack with positions 0..n-1; returns ids of cards whose stack fields changed. */
async function writeStack(tx: Tx, by: string, stackId: string, order: StackRow[]): Promise<string[]> {
  const changed: string[] = [];
  for (const [pos, row] of order.entries()) {
    if (row.stackId === stackId && row.stackPos === pos) continue;
    await setStack(tx, by, row.id, stackId, pos);
    changed.push(row.id);
  }
  return changed;
}

/**
 * Takes a card out of its stack; a stack left with a single card dissolves too.
 * Returns ids of every card whose stack fields changed (empty if the card was not stacked).
 * 404 if the card does not exist.
 */
export async function detachCard(tx: Tx, by: string, cardId: string): Promise<string[]> {
  const locked = await lockStacks(tx, [cardId]);
  const card = findCard(locked, cardId);
  if (card.stackId === null) return [];
  await setStack(tx, by, cardId, null, null);
  const rest = membersOf(locked, card.stackId).filter((r) => r.id !== cardId);
  if (rest.length !== 1) return [cardId];
  await setStack(tx, by, rest[0]!.id, null, null);
  return [cardId, rest[0]!.id];
}

export async function mergeStacks(
  db: Db,
  roomId: string,
  by: string,
  { sourceId, targetId, whole }: z.infer<typeof MergeStacksBody>,
): Promise<string[]> {
  return db.transaction(async (tx) => {
    const locked = await lockStacks(tx, [sourceId, targetId]);
    const source = findCard(locked, sourceId);
    const target = findCard(locked, targetId);
    if (source.roomId !== roomId || target.roomId !== roomId) throw new HttpError(404, NO_CARD);
    if (sourceId === targetId || (source.stackId !== null && source.stackId === target.stackId)) {
      throw new HttpError(400, 'Карточки уже в одной стопке');
    }
    if (source.type !== target.type) throw new HttpError(400, 'Можно объединять только карточки одного типа');

    const targetCards = target.stackId === null ? [target] : membersOf(locked, target.stackId);
    const affected = new Set<string>();
    let moving: StackRow[];
    if (source.stackId === null) {
      moving = [source];
    } else if (whole) {
      moving = membersOf(locked, source.stackId);
    } else {
      // Locks are already held by this transaction, so detachCard does not wait.
      for (const id of await detachCard(tx, by, sourceId)) affected.add(id);
      moving = [{ ...source, stackId: null, stackPos: null }];
    }
    const stackId = target.stackId ?? randomUUID();
    for (const id of await writeStack(tx, by, stackId, [...targetCards, ...moving])) affected.add(id);
    return [...affected];
  });
}

async function lockStackedCard(tx: Tx, cardId: string) {
  const locked = await lockStacks(tx, [cardId]);
  const card = findCard(locked, cardId);
  if (card.stackId === null) throw new HttpError(400, 'Карточка не в стопке');
  return { card, stackId: card.stackId, locked };
}

export async function unstackCard(db: Db, by: string, cardId: string): Promise<{ roomId: string; ids: string[] }> {
  return db.transaction(async (tx) => {
    const { card } = await lockStackedCard(tx, cardId);
    return { roomId: card.roomId, ids: await detachCard(tx, by, cardId) };
  });
}

export async function moveToTop(db: Db, by: string, cardId: string): Promise<{ roomId: string; ids: string[] }> {
  return db.transaction(async (tx) => {
    const { card, stackId, locked } = await lockStackedCard(tx, cardId);
    const order = [card, ...membersOf(locked, stackId).filter((m) => m.id !== cardId)];
    return { roomId: card.roomId, ids: await writeStack(tx, by, stackId, order) };
  });
}

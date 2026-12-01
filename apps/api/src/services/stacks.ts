import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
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
};
type StackRow = { id: string; roomId: string; type: string; stackId: string | null; stackPos: number | null };

async function lockCard(tx: Tx, cardId: string): Promise<StackRow> {
  const [row] = await tx.select(stackColumns).from(cards).where(eq(cards.id, cardId)).limit(1).for('update');
  if (!row) throw new HttpError(404, NO_CARD);
  return row;
}

/** Cards of a stack, top first. */
async function stackMembers(tx: Tx, stackId: string): Promise<StackRow[]> {
  return tx
    .select(stackColumns)
    .from(cards)
    .where(eq(cards.stackId, stackId))
    .orderBy(asc(cards.stackPos), asc(cards.id))
    .for('update');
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
 */
export async function detachCard(tx: Tx, by: string, cardId: string): Promise<string[]> {
  const card = await lockCard(tx, cardId);
  if (card.stackId === null) return [];
  await setStack(tx, by, cardId, null, null);
  const rest = await stackMembers(tx, card.stackId);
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
    const source = await lockCard(tx, sourceId);
    const target = await lockCard(tx, targetId);
    if (source.roomId !== roomId || target.roomId !== roomId) throw new HttpError(404, NO_CARD);
    if (sourceId === targetId || (source.stackId !== null && source.stackId === target.stackId)) {
      throw new HttpError(400, 'Карточки уже в одной стопке');
    }
    if (source.type !== target.type) throw new HttpError(400, 'Можно объединять только карточки одного типа');

    const targetCards = target.stackId === null ? [target] : await stackMembers(tx, target.stackId);
    const affected = new Set<string>();
    let moving: StackRow[];
    if (source.stackId === null) {
      moving = [source];
    } else if (whole) {
      moving = await stackMembers(tx, source.stackId);
    } else {
      for (const id of await detachCard(tx, by, sourceId)) affected.add(id);
      moving = [{ ...source, stackId: null, stackPos: null }];
    }
    const stackId = target.stackId ?? randomUUID();
    for (const id of await writeStack(tx, by, stackId, [...targetCards, ...moving])) affected.add(id);
    return [...affected];
  });
}

async function lockStackedCard(tx: Tx, cardId: string): Promise<StackRow & { stackId: string }> {
  const card = await lockCard(tx, cardId);
  if (card.stackId === null) throw new HttpError(400, 'Карточка не в стопке');
  return { ...card, stackId: card.stackId };
}

export async function unstackCard(db: Db, by: string, cardId: string): Promise<{ roomId: string; ids: string[] }> {
  return db.transaction(async (tx) => {
    const card = await lockStackedCard(tx, cardId);
    return { roomId: card.roomId, ids: await detachCard(tx, by, cardId) };
  });
}

export async function moveToTop(db: Db, by: string, cardId: string): Promise<{ roomId: string; ids: string[] }> {
  return db.transaction(async (tx) => {
    const card = await lockStackedCard(tx, cardId);
    const members = await stackMembers(tx, card.stackId);
    const order = [card, ...members.filter((m) => m.id !== cardId)];
    return { roomId: card.roomId, ids: await writeStack(tx, by, card.stackId, order) };
  });
}

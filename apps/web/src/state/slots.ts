import { INVENTORY_SLOTS, type Held, type Inventory } from '@campfire/shared';

export type SlotContent = { item: 'pin' | 'beer'; count: number } | { item: 'log' } | null;

/** What each inventory slot holds: pins in slot 0, a bottle (sips left) in 1, a log in 2; the rest are empty. */
export function slotContents(pins: number | null, inv: Inventory): SlotContent[] {
  const slots: SlotContent[] = Array.from({ length: INVENTORY_SLOTS }, () => null);
  if (pins !== null && pins > 0) slots[0] = { item: 'pin', count: pins };
  if (inv.beerSips !== null) slots[1] = { item: 'beer', count: inv.beerSips };
  if (inv.log) slots[2] = { item: 'log' };
  return slots;
}

/** The item in hand for a held slot (null = empty hands or an empty slot). */
export const heldItemOf = (slot: number | null, contents: SlotContent[]): Held =>
  slot === null ? null : (contents[slot]?.item ?? null);

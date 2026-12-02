import type { CardDto } from './protocol';

export type CardStack = { id: string; top: CardDto; cards: CardDto[] };

const byPos = (a: CardDto, b: CardDto) => (a.stackPos ?? 0) - (b.stackPos ?? 0);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Groups cards into stacks (a single card is a stack of one), ordered by the top card's createdAt, then id. */
export function groupStacks(cards: CardDto[]): CardStack[] {
  const groups = new Map<string, CardDto[]>();
  for (const card of cards) {
    const key = card.stackId ?? card.id;
    const list = groups.get(key);
    if (list) list.push(card);
    else groups.set(key, [card]);
  }
  const stacks: CardStack[] = [];
  for (const [id, list] of groups) {
    const sorted = [...list].sort(byPos);
    stacks.push({ id, top: sorted[0]!, cards: sorted });
  }
  return stacks.sort((a, b) => cmp(a.top.createdAt, b.top.createdAt) || cmp(a.top.id, b.top.id));
}

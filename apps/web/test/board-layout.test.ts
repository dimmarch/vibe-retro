import { describe, expect, it } from 'vitest';
import type { CardDto, CardType } from '@campfire/shared';
import { layoutBoard } from '../src/scene/boardLayout';

const BOARD = { width: 3.84, height: 1.9 };

let seq = 0;
function card(type: CardType, minute = seq): CardDto {
  seq += 1;
  const at = new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();
  return {
    id: `c${seq}`,
    roomId: 'r1',
    type,
    text: `card ${seq}`,
    author: { id: 'u1', name: 'Дима', avatar: { kind: 'preset', ref: 'p1' } },
    createdAt: at,
    updatedAt: at,
    stackId: null,
    stackPos: null,
    votes: 0,
    votesRev: 0,
  };
}

describe('layoutBoard', () => {
  it('stacks a few cards of one type top to bottom in createdAt order at full scale', () => {
    const cards = [card('good', 3), card('good', 1), card('good', 2)];
    const items = layoutBoard(cards, BOARD);
    expect(items.map((i) => i.id)).toEqual([cards[1]!.id, cards[2]!.id, cards[0]!.id]);
    expect(new Set(items.map((i) => i.x)).size).toBe(1); // one column
    expect(items.every((i) => i.scale === 1)).toBe(true);
    expect(items[0]!.y).toBeLessThan(items[1]!.y);
    expect(items[1]!.y).toBeLessThan(items[2]!.y);
    for (const i of items) {
      expect(i.x).toBeGreaterThanOrEqual(0);
      expect(i.x + i.w).toBeLessThanOrEqual(BOARD.width / 3);
    }
  });

  it('shrinks an overfull column so that 60 cards stay inside the board height', () => {
    const cards = Array.from({ length: 60 }, (_, i) => card('bad', i));
    const items = layoutBoard(cards, BOARD);
    expect(items).toHaveLength(60);
    for (const i of items) {
      expect(i.scale).toBeGreaterThanOrEqual(0.25);
      expect(i.y).toBeGreaterThanOrEqual(0);
      expect(i.y + i.h).toBeLessThanOrEqual(BOARD.height + 1e-9);
      expect(i.x).toBeGreaterThanOrEqual(BOARD.width / 3 - 1e-9);
      expect(i.x + i.w).toBeLessThanOrEqual((2 * BOARD.width) / 3 + 1e-9);
    }
    expect(new Set(items.map((i) => i.scale)).size).toBe(1); // one scale per column
  });

  it('keeps the minimum scale and overlaps cards when even that does not fit', () => {
    const cards = Array.from({ length: 400 }, (_, i) => card('idea', i));
    const items = layoutBoard(cards, BOARD);
    for (const i of items) {
      expect(i.scale).toBe(0.25);
      expect(i.y + i.h).toBeLessThanOrEqual(BOARD.height + 1e-9);
    }
  });

  it('places the good / bad / idea columns left to right', () => {
    const items = layoutBoard([card('idea'), card('good'), card('bad')], BOARD);
    const x = (n: number) => items.find((i) => i.id === `c${seq - 3 + n}`)!.x;
    expect(x(2)).toBeLessThan(x(3)); // good < bad
    expect(x(3)).toBeLessThan(x(1)); // bad < idea
  });

  it('a stack takes one slot and reports its size', () => {
    const a = card('good', 1);
    const b = card('good', 2);
    const c = card('good', 3);
    const stacked = [
      { ...a, stackId: 's1', stackPos: 1 },
      { ...b, stackId: 's1', stackPos: 0 },
    ];
    const items = layoutBoard([...stacked, c], BOARD);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ id: b.id, stackSize: 2 });
    expect(items[1]).toMatchObject({ id: c.id, stackSize: 1 });
  });

  it("stack order follows the top card's createdAt", () => {
    const old = card('bad', 1);
    const mid = card('bad', 5);
    const topNew = card('bad', 9);
    const items = layoutBoard(
      [
        { ...old, stackId: 's1', stackPos: 1 },
        { ...topNew, stackId: 's1', stackPos: 0 },
        mid,
      ],
      BOARD,
    );
    expect(items.map((i) => i.id)).toEqual([mid.id, topNew.id]);
  });

  it('sortByVotes puts a unit with more votes above one with fewer in the same column', () => {
    const older = card('good', 1);
    const voted = { ...card('good', 2), votes: 2 };
    expect(layoutBoard([older, voted], BOARD).map((i) => i.id)).toEqual([older.id, voted.id]);
    const items = layoutBoard([older, voted], BOARD, { sortByVotes: true });
    expect(items.map((i) => i.id)).toEqual([voted.id, older.id]);
    expect(items[0]!.y).toBeLessThan(items[1]!.y);
  });

  it("reports a unit's votes as the stack's sum", () => {
    const a = { ...card('idea', 1), stackId: 's1', stackPos: 0, votes: 3 };
    const b = { ...card('idea', 2), stackId: 's1', stackPos: 1, votes: 4 };
    const c = card('idea', 3);
    const items = layoutBoard([a, b, c], BOARD);
    expect(items).toEqual([expect.objectContaining({ id: a.id, votes: 7 }), expect.objectContaining({ id: c.id, votes: 0 })]);
  });
});

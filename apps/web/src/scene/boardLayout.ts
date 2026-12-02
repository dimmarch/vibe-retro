import { CARD_TYPES, groupStacks, orderStacks, type CardDto } from '@campfire/shared';

/** Card size on the 3D board at scale 1, metres (aspect 1.6, same as the card texture). */
export const BOARD_CARD = { w: 0.8, h: 0.5 } as const;
const GAP = 0.05;
const PAD = 0.04;
export const MIN_CARD_SCALE = 0.25;

/**
 * One card placed on the board. Metres from the card area's top-left corner, +x right, +y DOWN;
 * (x, y) is the card's top-left corner and (w, h) its already scaled size.
 */
export type BoardItem = {
  /** Id of the top card (the only one drawn) of the unit. */
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  /** Cards in the unit: 1 for a single card, N for a stack. */
  stackSize: number;
  /** Votes of the unit: the sum over its cards. */
  votes: number;
};

/**
 * Lays the units (a single card or a stack, see `groupStacks`) out in three columns (good | bad | idea, left to right), each read top to bottom in
 * `createdAt` order (of the top card), or with `sortByVotes` by votes first (see `orderStacks`). A column that does not fit shrinks all its cards by one common scale and, when that
 * helps, wraps them into several sub-columns (row by row). Below `MIN_CARD_SCALE` the cards overlap
 * vertically instead of shrinking further, still staying inside the board.
 */
export function layoutBoard(
  cards: CardDto[],
  board: { width: number; height: number },
  opts: { sortByVotes?: boolean } = {},
): BoardItem[] {
  const colW = board.width / CARD_TYPES.length;
  const availW = colW - 2 * PAD;
  const availH = board.height - 2 * PAD;
  const { w, h } = BOARD_CARD;
  const scaleW = (k: number) => availW / (k * w + (k - 1) * GAP);
  const scaleH = (rows: number) => availH / (rows * h + (rows - 1) * GAP);
  const out: BoardItem[] = [];
  const units = orderStacks(groupStacks(cards), opts.sortByVotes ?? false);

  CARD_TYPES.forEach((type, colIndex) => {
    const list = units.filter((u) => u.top.type === type);
    const n = list.length;
    if (n === 0) return;

    // Pick the sub-column count giving the largest scale (fewest sub-columns on ties).
    let k = 1;
    let s = -1;
    for (let kk = 1; kk <= n && scaleW(kk) > s; kk++) {
      const ss = Math.min(1, scaleW(kk), scaleH(Math.ceil(n / kk)));
      if (ss > s + 1e-9) {
        s = ss;
        k = kk;
      }
    }

    let stepY: number;
    if (s >= MIN_CARD_SCALE) {
      stepY = (h + GAP) * s;
    } else {
      s = MIN_CARD_SCALE;
      k = Math.max(1, Math.min(n, Math.floor((availW / s + GAP) / (w + GAP))));
      const rows = Math.ceil(n / k);
      stepY = rows > 1 ? (availH - h * s) / (rows - 1) : 0;
    }

    const gridW = (k * w + (k - 1) * GAP) * s;
    const x0 = colIndex * colW + (colW - gridW) / 2;
    list.forEach((u, j) => {
      out.push({
        id: u.top.id,
        x: x0 + (j % k) * (w + GAP) * s,
        y: PAD + Math.floor(j / k) * stepY,
        w: w * s,
        h: h * s,
        scale: s,
        stackSize: u.cards.length,
        votes: u.votes,
      });
    });
  });
  return out;
}

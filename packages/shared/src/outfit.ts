import { BOTTOM_KINDS, PALETTE, TOP_KINDS, type BottomKind, type ColorId, type TopKind } from './constants';

export type Outfit = { top: TopKind; topColor: ColorId; bottom: BottomKind; bottomColor: ColorId };

export function randomOutfit(rng: () => number = Math.random): Outfit {
  const pick = <T>(items: readonly T[]): T => items[Math.min(items.length - 1, Math.floor(rng() * items.length))]!;
  return {
    top: pick(TOP_KINDS),
    topColor: pick(PALETTE).id,
    bottom: pick(BOTTOM_KINDS),
    bottomColor: pick(PALETTE).id,
  };
}

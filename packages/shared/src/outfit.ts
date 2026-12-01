import { BOTTOM_KINDS, PALETTE, TOP_KINDS, type BottomKind, type ColorId, type TopKind } from './constants';

/** `gearSeed`: seed of the random accessory mix; absent = seeded by the user id. */
export type Outfit = { top: TopKind; topColor: ColorId; bottom: BottomKind; bottomColor: ColorId; gearSeed?: string };

/** A fresh random accessory seed (base36, ≤ 24 chars). */
export function newGearSeed(): string {
  return Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
}

export function randomOutfit(rng: () => number = Math.random): Outfit {
  const pick = <T>(items: readonly T[]): T => items[Math.min(items.length - 1, Math.floor(rng() * items.length))]!;
  return {
    top: pick(TOP_KINDS),
    topColor: pick(PALETTE).id,
    bottom: pick(BOTTOM_KINDS),
    bottomColor: pick(PALETTE).id,
  };
}

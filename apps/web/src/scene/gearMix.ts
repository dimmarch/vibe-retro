/**
 * Hiker accessories: every player gets a random but stable mix generated from a seed (`outfit.gearSeed`, else
 * the user id), so all clients see the same gear while only the seed is stored.
 */

export const HATS = ['panama', 'beanie', 'cap', 'ranger', 'headlamp', 'ushanka', 'bandana'] as const;
export const BACKS = ['hiking', 'day', 'expedition', 'guitar', 'firewood'] as const;
export const HAND_ITEMS = ['mug', 'thermos', 'flashlight', 'marshmallow', 'map', 'lantern', 'notebook'] as const;
export const NECK_ITEMS = ['scarf', 'kerchief', 'binoculars', 'camera'] as const;
export const WAIST_ITEMS = ['pouch', 'canteen'] as const;

type Slot<T extends readonly string[]> = T[number] | 'none';

export type Gear = {
  hat: Slot<typeof HATS>;
  back: Slot<typeof BACKS>;
  hand: Slot<typeof HAND_ITEMS>;
  neck: Slot<typeof NECK_ITEMS>;
  waist: Slot<typeof WAIST_ITEMS>;
  face: 'glasses' | 'none';
  shoulders: 'blanket' | 'none';
  hatColor: string;
  /** Backpack, pouch and notebook colour. */
  gearColor: string;
};

export const NO_GEAR: Gear = {
  hat: 'none',
  back: 'none',
  hand: 'none',
  neck: 'none',
  waist: 'none',
  face: 'none',
  shoulders: 'none',
  hatColor: '#3a3a3a',
  gearColor: '#3a3a3a',
};

const HAT_COLORS = ['#b9a274', '#e6c235', '#d64545', '#3d6fd1', '#4a4a3a', '#7a5a34', '#2fa3a0', '#6b4a30', '#8a55c4'];
const GEAR_COLORS = ['#5f6e3a', '#3d6fd1', '#c8442f', '#e8832a', '#2f6f6a', '#6b4a8a', '#3a3a3a', '#b9a274'];

/** Probability that a slot stays empty: keeps the mixes from looking overloaded. */
const EMPTY = { hat: 0.15, back: 0.3, hand: 0.25, neck: 0.5, waist: 0.6, face: 0.75, shoulders: 0.7 } as const;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic gear for a seed (see gearSeedOf). A plaid blanket never comes with something on the back. */
export function gearFor(seed: string): Gear {
  const r = mulberry32(hash(seed));
  const pick = <T>(items: readonly T[]): T => items[Math.min(items.length - 1, Math.floor(r() * items.length))]!;
  const slot = <T extends string>(items: readonly T[], empty: number): T | 'none' =>
    r() < empty ? 'none' : pick(items);
  const hat = slot(HATS, EMPTY.hat);
  const back = slot(BACKS, EMPTY.back);
  const hand = slot(HAND_ITEMS, EMPTY.hand);
  const neck = slot(NECK_ITEMS, EMPTY.neck);
  const waist = slot(WAIST_ITEMS, EMPTY.waist);
  const face = slot(['glasses'] as const, EMPTY.face);
  const blanket = slot(['blanket'] as const, EMPTY.shoulders);
  return {
    hat,
    back,
    hand,
    neck,
    waist,
    face,
    shoulders: back === 'none' ? blanket : 'none',
    hatColor: pick(HAT_COLORS),
    gearColor: pick(GEAR_COLORS),
  };
}

/** Seed of a player's accessory mix: the one stored in their outfit, else their user id. */
export function gearSeedOf(userId: string, outfit: { gearSeed?: string }): string {
  return outfit.gearSeed ?? userId;
}

/** Right-arm pitch while holding an item: [standing, seated], radians (negative = forward). */
export const HOLD_PITCH: Partial<Record<Gear['hand'], [number, number]>> = {
  mug: [-0.7, -1.05],
  thermos: [-0.7, -1.05],
  map: [-0.8, -1.1],
  notebook: [-0.8, -1.1],
  flashlight: [-1.0, -1.0],
  marshmallow: [-0.9, -0.9],
  lantern: [-0.15, -0.5],
};

/** How far a hat sticks out above the head, metres (lifts the name plate). */
export const HAT_HEIGHT: Record<Gear['hat'], number> = {
  none: 0.02,
  panama: 0.2,
  beanie: 0.24,
  cap: 0.07,
  ranger: 0.3,
  headlamp: 0.02,
  ushanka: 0.12,
  bandana: 0.07,
};

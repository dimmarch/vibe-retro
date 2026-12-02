import { MAX_VOTES_PER_UNIT } from '@campfire/shared';

type Spot = readonly [number, number];

/**
 * Where the pins of a board unit go, as fractions of the card's width / height from its top-left corner
 * (+x right, +y down, like BoardItem). Three hand-scattered patterns, `MAX_VOTES_PER_UNIT` spots each,
 * all clear of the «×N» badge in the top-right corner. A card always uses the same pattern (see pinPatternIndex).
 */
export const PIN_PATTERNS: readonly (readonly Spot[])[] = [
  [
    [0.14, 0.12], [0.47, 0.22], [0.27, 0.58], [0.73, 0.45], [0.58, 0.83],
    [0.09, 0.86], [0.88, 0.71], [0.38, 0.36], [0.66, 0.11], [0.19, 0.39],
  ],
  [
    [0.62, 0.31], [0.21, 0.19], [0.84, 0.58], [0.41, 0.74], [0.11, 0.52],
    [0.53, 0.09], [0.29, 0.91], [0.71, 0.88], [0.36, 0.44], [0.92, 0.33],
  ],
  [
    [0.33, 0.27], [0.76, 0.66], [0.12, 0.71], [0.55, 0.52], [0.24, 0.08],
    [0.89, 0.86], [0.44, 0.89], [0.67, 0.24], [0.08, 0.34], [0.91, 0.43],
  ],
];

/** FNV-1a 32-bit hash of a string. */
const hash = (s: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

/** Index into PIN_PATTERNS for a card id: stable, no shared state needed. */
export const pinPatternIndex = (seed: string): number => hash(seed) % PIN_PATTERNS.length;

/** Spots for a unit with `votes` votes: the first `min(votes, 10)` of the pattern picked by `seed` (its card id). */
export const pinSpots = (votes: number, seed: string): [number, number][] =>
  PIN_PATTERNS[pinPatternIndex(seed)]!
    .slice(0, Math.max(0, Math.min(votes, MAX_VOTES_PER_UNIT)))
    .map(([x, y]) => [x, y]);

const MAX_TILT = 0.15;

/** Extra tilt, radians in [-0.15, 0.15], of pin `i` of card `seed`: a stable per-pin jitter. */
export const pinTilt = (seed: string, i: number): number => ((hash(`${seed}#${i}`) % 1001) / 1000 - 0.5) * 2 * MAX_TILT;

import { MAX_VOTES_PER_UNIT } from '@campfire/shared';

/**
 * Where the pins of a board unit go, as fractions of the card's width / height from its top-left corner
 * (+x right, +y down, like BoardItem): along the top edge, then down the right edge below the «×N» badge.
 * One spot per vote, `MAX_VOTES_PER_UNIT` in all.
 */
export const PIN_SPOTS: readonly [number, number][] = [
  [0.08, 0.05],
  [0.2, 0.05],
  [0.32, 0.05],
  [0.44, 0.05],
  [0.56, 0.05],
  [0.68, 0.05],
  [0.95, 0.32],
  [0.95, 0.48],
  [0.95, 0.64],
  [0.95, 0.8],
];

/** Spots for a unit with `votes` votes: the first `min(votes, 10)` of PIN_SPOTS. */
export const pinSpots = (votes: number): [number, number][] =>
  PIN_SPOTS.slice(0, Math.max(0, Math.min(votes, MAX_VOTES_PER_UNIT))).map(([x, y]) => [x, y]);

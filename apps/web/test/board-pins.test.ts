import { describe, expect, it } from 'vitest';
import { MAX_VOTES_PER_UNIT } from '@campfire/shared';
import { PIN_SPOTS, pinSpots } from '../src/scene/boardPins';

describe('pinSpots', () => {
  it('gives one spot per vote, up to 10', () => {
    expect(pinSpots(0)).toHaveLength(0);
    expect(pinSpots(3)).toHaveLength(3);
    expect(pinSpots(10)).toHaveLength(10);
    expect(pinSpots(14)).toHaveLength(10);
    expect(PIN_SPOTS).toHaveLength(MAX_VOTES_PER_UNIT);
  });
  it('keeps every spot inside the card (fractions strictly between 0 and 1)', () => {
    for (const [x, y] of PIN_SPOTS) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(1);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(1);
    }
  });
  it('uses pairwise different spots', () => {
    expect(new Set(PIN_SPOTS.map(([x, y]) => `${x},${y}`)).size).toBe(PIN_SPOTS.length);
  });
});

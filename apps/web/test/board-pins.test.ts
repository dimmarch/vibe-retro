import { describe, expect, it } from 'vitest';
import { MAX_VOTES_PER_UNIT } from '@campfire/shared';
import { PIN_PATTERNS, pinPatternIndex, pinSpots, pinTilt } from '../src/scene/boardPins';

const key = ([x, y]: readonly [number, number]) => `${x},${y}`;

describe('PIN_PATTERNS', () => {
  it('has three patterns of one spot per possible vote', () => {
    expect(PIN_PATTERNS).toHaveLength(3);
    for (const p of PIN_PATTERNS) expect(p).toHaveLength(MAX_VOTES_PER_UNIT);
  });
  it('keeps every spot inside the card and off the «×N» badge corner', () => {
    for (const p of PIN_PATTERNS)
      for (const [x, y] of p) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(1);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(1);
        expect(x > 0.8 && y < 0.2).toBe(false);
      }
  });
  it('uses pairwise different spots within a pattern, and the patterns differ', () => {
    for (const p of PIN_PATTERNS) expect(new Set(p.map(key)).size).toBe(p.length);
    expect(new Set(PIN_PATTERNS.map((p) => p.map(key).join(';'))).size).toBe(3);
  });
});

describe('pinSpots', () => {
  it('gives one spot per vote, up to 10', () => {
    expect(pinSpots(0, 'a')).toHaveLength(0);
    expect(pinSpots(3, 'a')).toHaveLength(3);
    expect(pinSpots(14, 'a')).toHaveLength(10);
  });
  it("takes the spots from the card's pattern", () => {
    expect(pinSpots(10, 'abc')).toEqual(PIN_PATTERNS[pinPatternIndex('abc')]);
  });
});

describe('pinPatternIndex', () => {
  it('is stable for an id and spreads ids over all three patterns', () => {
    expect(pinPatternIndex('x')).toBe(pinPatternIndex('x'));
    const seen = new Set(Array.from({ length: 60 }, (_, i) => pinPatternIndex(`c${i}`)));
    expect([...seen].sort()).toEqual([0, 1, 2]);
  });
});

describe('pinTilt', () => {
  it('is a small deterministic jitter', () => {
    for (const id of ['a', 'card-1', 'zzz'])
      for (let i = 0; i < 10; i++) {
        expect(pinTilt(id, i)).toBe(pinTilt(id, i));
        expect(Math.abs(pinTilt(id, i))).toBeLessThanOrEqual(0.15);
      }
    expect(new Set(Array.from({ length: 10 }, (_, i) => pinTilt('a', i))).size).toBeGreaterThan(1);
  });
});

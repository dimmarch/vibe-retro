import { describe, expect, it } from 'vitest';
import { INNER_RING_MAX, ringLayout } from '../src/ui/cardViewLayout';

/** Deterministic pseudo-random sequence. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};
const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);
const TAU = Math.PI * 2;
const norm = (a: number) => ((a % TAU) + TAU) % TAU;

describe('ringLayout', () => {
  it('puts up to 8 ids on the inner ring', () => {
    expect(INNER_RING_MAX).toBe(8);
    const slots = ringLayout(ids(8), seeded(1));
    expect(slots.size).toBe(8);
    expect([...slots.values()].every((s) => s.ring === 0)).toBe(true);
  });

  it('moves the rest to the outer ring', () => {
    const slots = [...ringLayout(ids(13), seeded(2)).values()];
    expect(slots.filter((s) => s.ring === 0)).toHaveLength(8);
    expect(slots.filter((s) => s.ring === 1)).toHaveLength(5);
  });

  it('spreads angles evenly within a ring', () => {
    const slots = [...ringLayout(ids(13), seeded(3)).values()];
    for (const [ring, k] of [[0, 8], [1, 5]] as const) {
      const angles = slots.filter((s) => s.ring === ring).map((s) => norm(s.angle)).sort((a, b) => a - b);
      for (let i = 1; i < angles.length; i++) expect(angles[i]! - angles[i - 1]!).toBeCloseTo(TAU / k, 6);
    }
  });

  it('rotation within ±3°', () => {
    const slots = [...ringLayout(ids(20), seeded(4)).values()];
    expect(slots.every((s) => s.rotate >= -3 && s.rotate <= 3)).toBe(true);
  });

  it('shuffles the order but is deterministic for the same rand', () => {
    const a = ringLayout(ids(10), seeded(5));
    const b = ringLayout(ids(10), seeded(5));
    expect([...a.entries()]).toEqual([...b.entries()]);
    const inner = ids(10).filter((id) => a.get(id)!.ring === 0);
    expect(inner).not.toEqual(ids(8)); // seeded(5) moves at least one of the first eight out
  });
});

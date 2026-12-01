import { describe, expect, it } from 'vitest';
import { rng } from '../src/scene/layout';
import { BIRD_GAP_S, birdPosition, CRICKET_POSITIONS, FIRE_POSITION, nextGap, OWL_GAP_S } from '../src/audio/schedule';

describe('sound schedule', () => {
  it('owl gaps stay within 40–90 s and birds within 60–120 s', () => {
    const r = rng(3);
    for (let i = 0; i < 1000; i++) {
      const owl = nextGap(OWL_GAP_S, r);
      expect(owl).toBeGreaterThanOrEqual(40);
      expect(owl).toBeLessThanOrEqual(90);
      const bird = nextGap(BIRD_GAP_S, r);
      expect(bird).toBeGreaterThanOrEqual(60);
      expect(bird).toBeLessThanOrEqual(120);
    }
  });

  it('places birds 18–28 m out, 4–8 m up', () => {
    const r = rng(11);
    for (let i = 0; i < 1000; i++) {
      const [x, y, z] = birdPosition(r);
      const d = Math.hypot(x, z);
      expect(d).toBeGreaterThanOrEqual(18);
      expect(d).toBeLessThanOrEqual(28);
      expect(y).toBeGreaterThanOrEqual(4);
      expect(y).toBeLessThanOrEqual(8);
    }
  });

  it('puts 4 crickets around the clearing at 11.5 m, 90° apart, and the fire at its centre', () => {
    expect(CRICKET_POSITIONS).toHaveLength(4);
    const angles = CRICKET_POSITIONS.map(([x, y, z]) => {
      expect(Math.hypot(x, z)).toBeCloseTo(11.5, 6);
      expect(y).toBeCloseTo(0.2);
      return Math.atan2(z, x);
    });
    for (let i = 1; i < 4; i++) {
      const step = (angles[i]! - angles[i - 1]! + 2 * Math.PI) % (2 * Math.PI);
      expect(step).toBeCloseTo(Math.PI / 2, 6);
    }
    expect(FIRE_POSITION).toEqual([0, 0.3, 0]);
  });
});

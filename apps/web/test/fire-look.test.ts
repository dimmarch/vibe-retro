import { describe, expect, it } from 'vitest';
import { easeToward, fireLook, flareBoost, withFlare } from '../src/scene/fireLook';
import { FIRE_LIGHT } from '../src/scene/Campfire';

describe('fireLook', () => {
  it('v=1 equals the current constants', () => {
    expect(fireLook(1)).toEqual({
      flameHeight: 1.15, flameScale: 1, light: FIRE_LIGHT.base, distance: FIRE_LIGHT.distance, sparkSpeed: 1, halo: 3.2,
    });
  });
  it('v=0 and v=2 anchors', () => {
    expect(fireLook(0)).toEqual({ flameHeight: 0.2, flameScale: 0.35, light: 0.8, distance: 3.5, sparkSpeed: 0.3, halo: 0.9 });
    expect(fireLook(2)).toEqual({ flameHeight: 3, flameScale: 2, light: 18, distance: 20, sparkSpeed: 2.6, halo: 7 });
  });
  it('v=0.5 is the midpoint between anchors 0 and 1', () => {
    const a = fireLook(0), b = fireLook(1), m = fireLook(0.5);
    expect(m.flameHeight).toBeCloseTo((a.flameHeight + b.flameHeight) / 2);
    expect(m.light).toBeCloseTo((a.light + b.light) / 2);
    expect(m.halo).toBeCloseTo((a.halo + b.halo) / 2);
  });
  it('clamps outside [0, 2]', () => {
    expect(fireLook(-1)).toEqual(fireLook(0));
    expect(fireLook(3)).toEqual(fireLook(2));
  });
});

describe('flareBoost', () => {
  it('0.6 at the throw, 0 after 1200 ms', () => {
    expect(flareBoost(0)).toBeCloseTo(0.6);
    expect(flareBoost(600)).toBeCloseTo(0.3);
    expect(flareBoost(1200)).toBe(0);
    expect(flareBoost(5000)).toBe(0);
  });
});

describe('easeToward', () => {
  it('moves strictly between cur and target', () => {
    const v = easeToward(0, 1, 0.1);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(1);
  });
});

describe('withFlare', () => {
  it('no boost leaves the look unchanged', () => {
    expect(withFlare(fireLook(1), 0)).toEqual(fireLook(1));
  });
  it('a flare brightens the light and speeds the sparks, also at full strength (v=2)', () => {
    for (const v of [0.5, 1, 2]) {
      const base = fireLook(v);
      const flared = withFlare(base, 0.6);
      expect(flared.light).toBeGreaterThan(base.light * 1.4);
      expect(flared.sparkSpeed).toBeGreaterThan(base.sparkSpeed * 1.4);
      expect(flared.flameScale).toBeGreaterThan(base.flameScale);
      expect(flared.halo).toBeGreaterThan(base.halo);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { DRUNK, addSip, drunkAt, wobble, type Drunk } from '../src/state/drunk';

describe('drunk', () => {
  it('three sips from zero give 1/3, 2/3, 1 and the fourth stays 1', () => {
    let d: Drunk = { level: 0, lastSipAt: 0 };
    const levels: number[] = [];
    for (let i = 0; i < 4; i++) {
      d = addSip(d, 1000 + i);
      levels.push(d.level);
    }
    expect(levels[0]).toBeCloseTo(1 / 3);
    expect(levels[1]).toBeCloseTo(2 / 3);
    expect(levels[2]).toBeCloseTo(1);
    expect(levels[3]).toBe(1);
  });

  it('holds, then fades with a cosine to zero', () => {
    const d = { level: 2 / 3, lastSipAt: 0 };
    expect(drunkAt(d, 29_999)).toBeCloseTo(2 / 3);
    expect(drunkAt(d, 35_000)).toBeCloseTo(1 / 3);
    expect(drunkAt(d, 40_000)).toBe(0);
    expect(drunkAt(d, 99_000)).toBe(0);
  });

  it('a sip mid-fade adds to the current level', () => {
    expect(addSip({ level: 1, lastSipAt: 0 }, 35_000).level).toBeCloseTo(0.5 + 1 / 3);
  });

  it('blurs up to 10px at full drunkenness', () => {
    expect(DRUNK.maxBlurPx).toBe(10);
  });

  it('staggers up to 1 rad, swaying 1.5x faster than the base noise', () => {
    expect(DRUNK.maxWobble).toBe(1);
    const noise = (t: number) => (Math.sin(t * 1.3) + Math.sin(t * 2.1 + 1.7) + Math.sin(t * 3.7 + 4.2)) / 3;
    for (const t of [0.4, 1.9, 7.3]) expect(wobble(t, 1)).toBeCloseTo(noise(t * 1.5));
  });

  it('wobble is zero when sober and bounded when drunk', () => {
    for (let t = 0; t < 200; t += 0.37) {
      expect(wobble(t, 0)).toBe(0);
      expect(Math.abs(wobble(t, 1))).toBeLessThanOrEqual(DRUNK.maxWobble);
    }
  });
});

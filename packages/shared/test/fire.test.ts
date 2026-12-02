import { describe, expect, it } from 'vitest';
import { feedFire, fireLevelAt, fireVisualAt, freshFire, fromFireDto, inExtra, toFireDto } from '../src/index';

const MIN = 60_000;

describe('campfire strength', () => {
  it('decays 0.2 per minute and never below 0', () => {
    const s = freshFire(0);
    expect(fireLevelAt(s, 1 * MIN)).toBeCloseTo(0.8);
    expect(fireLevelAt(s, 5 * MIN)).toBeCloseTo(0);
    expect(fireLevelAt(s, 20 * MIN)).toBe(0);
  });
  it('a log adds 0.2 to the current level', () => {
    const s = feedFire(freshFire(0), 2 * MIN); // 0.6 + 0.2
    expect(fireLevelAt(s, 2 * MIN)).toBeCloseTo(0.8);
    expect(inExtra(s, 2 * MIN)).toBe(false);
  });
  it('overfeed above 1 is kept and melts, visual capped at 1', () => {
    const s = feedFire(freshFire(0), 0); // 1.2
    expect(fireLevelAt(s, 0)).toBeCloseTo(1.2);
    expect(fireVisualAt(s, 0)).toBe(1);
    expect(fireLevelAt(s, 0.5 * MIN)).toBeCloseTo(1.1);
  });
  it('reaching 1.3 starts a 30 s extra at visual 2, decay paused', () => {
    let s = feedFire(freshFire(0), 0); // 1.2
    s = feedFire(s, 0.25 * MIN); // 1.15 + 0.2 = 1.35 -> extra
    expect(inExtra(s, 0.25 * MIN)).toBe(true);
    expect(fireVisualAt(s, 0.25 * MIN + 29_000)).toBe(2);
    expect(fireLevelAt(s, 0.25 * MIN + 29_000)).toBe(1);
    expect(inExtra(s, 0.25 * MIN + 30_000)).toBe(false);
  });
  it('after the extra the fire is 1.0 and decays from extraUntil', () => {
    const s = feedFire(feedFire(freshFire(0), 0), 0); // 1.4 -> extra 0..30 s
    expect(fireLevelAt(s, 30_000 + MIN)).toBeCloseTo(0.8);
  });
  it('a log during the extra adds 10 s, capped at 60 s from its start', () => {
    let s = feedFire(feedFire(freshFire(0), 0), 0); // extra 0..30 s
    s = feedFire(s, 1_000);
    expect(s.extraUntil).toBe(40_000);
    for (let i = 0; i < 5; i++) s = feedFire(s, 2_000);
    expect(s.extraUntil).toBe(60_000);
  });
  it('dto round trip keeps level and remaining extra', () => {
    const s = feedFire(feedFire(freshFire(0), 0), 0);
    const d = toFireDto(s, 10_000);
    expect(d).toEqual({ level: 1, extraMs: 20_000 });
    const c = fromFireDto(d, 500);
    expect(inExtra(c, 20_499)).toBe(true);
    expect(fireLevelAt(c, 20_500 + MIN)).toBeCloseTo(0.8);
  });
});

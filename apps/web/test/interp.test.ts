import { describe, expect, it } from 'vitest';
import { Interpolator } from '../src/scene/interp';

describe('Interpolator', () => {
  it('samples 100 ms in the past, interpolating position linearly', () => {
    const i = new Interpolator();
    i.push(0, [0, 0], 0, 0);
    i.push(100, [10, 0], 0, 0);
    const s = i.sample(150);
    expect(s.pos[0]).toBeCloseTo(5);
    expect(s.pos[1]).toBeCloseTo(0);
  });

  it('interpolates yaw along the shortest arc, through π', () => {
    const i = new Interpolator();
    i.push(0, [0, 0], 3.1, 0);
    i.push(100, [0, 0], -3.1, 0);
    const mid = i.sample(150).yaw;
    // Halfway between 3.1 and -3.1 the short way is ±π, not 0.
    expect(Math.abs(Math.abs(mid) - Math.PI)).toBeLessThan(0.1);
  });

  it('interpolates pitch', () => {
    const i = new Interpolator();
    i.push(0, [0, 0], 0, 0);
    i.push(100, [0, 0], 0, 1);
    expect(i.sample(150).pitch).toBeCloseTo(0.5);
  });

  it('holds the last snapshot instead of extrapolating', () => {
    const i = new Interpolator();
    i.push(0, [0, 0], 0, 0);
    i.push(100, [10, 2], 1, 0.3);
    const s = i.sample(1000);
    expect(s.pos).toEqual([10, 2]);
    expect(s.yaw).toBeCloseTo(1);
    expect(s.pitch).toBeCloseTo(0.3);
  });

  it('returns the only snapshot when there is just one', () => {
    const i = new Interpolator();
    i.push(0, [3, 4], 0.5, 0);
    expect(i.sample(20).pos).toEqual([3, 4]);
  });

  it('continues from the rendered state when a new snapshot arrives mid-segment', () => {
    const i = new Interpolator();
    i.push(0, [0, 0], 0, 0);
    i.push(100, [10, 0], 0, 0);
    const before = i.sample(166).pos[0];
    i.push(166, [20, 0], 0, 0);
    // No jump at the moment the new snapshot is pushed.
    expect(i.sample(166).pos[0]).toBeCloseTo(before);
    // ...and it arrives 100 ms later.
    expect(i.sample(266).pos[0]).toBeCloseTo(20);
  });
});

import { describe, expect, it } from 'vitest';
import { BODY_TURN_IDLE_LIMIT, HEAD_YAW_LIMIT, stepBodyYaw } from '../src/scene/bodyYaw';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const run = (body: number, view: number, walking: boolean, seconds: number, dt = 1 / 60) => {
  let b = body;
  for (let t = 0; t < seconds; t += dt) b = stepBodyYaw(b, view, walking, dt);
  return b;
};

describe('stepBodyYaw', () => {
  it('standing: the head turns alone within 45°', () => {
    expect(stepBodyYaw(0, 0.7, false, 1 / 60)).toBe(0);
    expect(stepBodyYaw(0, -0.7, false, 1 / 60)).toBe(0);
  });

  it('standing: past 45° the body catches up smoothly, never snapping', () => {
    const first = stepBodyYaw(0, Math.PI / 2, false, 1 / 60);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.2);
    const b = run(0, Math.PI / 2, false, 1);
    expect(Math.abs(wrap(Math.PI / 2 - b))).toBeLessThanOrEqual(BODY_TURN_IDLE_LIMIT + 0.01);
  });

  it('walking: the body eases to the view yaw in about 0.2 s', () => {
    expect(Math.abs(wrap(Math.PI / 2 - run(0, Math.PI / 2, true, 0.25)))).toBeLessThan(0.1);
  });

  it('turns the short way across ±π', () => {
    const b = stepBodyYaw(3.0, -3.0, true, 1 / 60);
    expect(Math.abs(wrap(b - 3.0))).toBeGreaterThan(0);
    expect(wrap(b - 3.0)).toBeGreaterThan(0); // towards +π, not back through 0
  });

  it('a fast spin never leaves the head more than 80° off the body, so it keeps showing where you look', () => {
    let body = 0;
    let view = 0;
    const dt = 1 / 60;
    for (let i = 0; i < 30; i++) {
      view = wrap(view + 10 * dt); // 10 rad/s flick
      body = stepBodyYaw(body, view, false, dt);
      expect(Math.abs(wrap(view - body))).toBeLessThanOrEqual(HEAD_YAW_LIMIT + 1e-9);
    }
  });
});

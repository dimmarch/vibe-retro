import { describe, expect, it } from 'vitest';
import { SCENE, TABLE } from '@campfire/shared';
import { OBSTACLES, resolveMove, type Obstacle } from '../src/scene/collision';
import { bushLayout, rockLayout } from '../src/scene/layout';

const r = ([x, z]: [number, number]) => Math.hypot(x, z);

describe('resolveMove', () => {
  it('stops outside the campfire when walking straight into it', () => {
    const p = resolveMove([0, 3], [0, 0]);
    expect(r(p)).toBeGreaterThanOrEqual(1.3 - 1e-6);
  });

  it('slides along the fire instead of sticking when moving tangentially', () => {
    const p = resolveMove([0, 1.32], [0.3, 1.2]);
    expect(p[0]).toBeGreaterThan(0.1);
    expect(r(p)).toBeGreaterThanOrEqual(1.3 - 1e-6);
  });

  it('clamps to the walk radius', () => {
    const p = resolveMove([11.9, 0], [13, 0]);
    expect(r(p)).toBeLessThanOrEqual(SCENE.walkRadius + 1e-6);
  });

  it('cannot walk through the table', () => {
    const [tx, tz] = TABLE.pos;
    const out: [number, number] = [tx * 0.8, tz * 0.8]; // towards the fire from the table
    const p = resolveMove(out, [tx, tz]);
    expect(Math.hypot(p[0] - tx, p[1] - tz)).toBeGreaterThan(0.6);
  });

  it('cannot walk through a log (rotated box)', () => {
    // Log 0 lies at (0, logRadius) along the X axis, 0.36 m deep.
    const p = resolveMove([0, SCENE.logRadius + 1.5], [0, SCENE.logRadius - 0.6]);
    expect(p[1]).toBeGreaterThanOrEqual(SCENE.logRadius + 0.18 + 0.3 - 1e-6);
  });

  it('moves freely in open space', () => {
    expect(resolveMove([0, 6], [0.05, 6])).toEqual([0.05, 6]);
  });

  it('includes decorative rocks and bushes from the shared layout', () => {
    const near = (x: number, z: number) =>
      OBSTACLES.some((o: Obstacle) => Math.hypot(o.c[0] - x, o.c[1] - z) < 1e-9);
    for (const rock of rockLayout()) expect(near(rock.x, rock.z)).toBe(true);
    const insideBushes = bushLayout().filter((b) => Math.hypot(b.x, b.z) - Math.hypot(b.w, b.d) / 2 < SCENE.walkRadius);
    expect(insideBushes.length).toBeGreaterThan(0);
    for (const b of insideBushes) expect(near(b.x, b.z)).toBe(true);
  });
});

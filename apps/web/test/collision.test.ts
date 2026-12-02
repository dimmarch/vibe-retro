import { describe, expect, it } from 'vitest';
import { CHAIR_SEAT_ID, SCENE, SEATS, TABLE } from '@campfire/shared';
import { OBSTACLES, resolveMove, type Obstacle } from '../src/scene/collision';
import { standUpPoint } from '../src/scene/LocalPlayer';
import { bushLayout, decorLayout, distToBox, rockLayout } from '../src/scene/layout';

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

  it('includes decor solids', () => {
    for (const p of decorLayout())
      for (const b of p.solids)
        expect(OBSTACLES.some((o: Obstacle) => Math.hypot(o.c[0] - b.x, o.c[1] - b.z) < 1e-9)).toBe(true);
  });

  it('cannot walk through the canoe', () => {
    const canoe = decorLayout().find((p) => p.kind === 'canoe')!;
    const k = 1 - 3 / Math.hypot(canoe.x, canoe.z); // start 3 m towards the fire
    const p = resolveMove([canoe.x * k, canoe.z * k], [canoe.x, canoe.z]);
    expect(Math.hypot(p[0] - canoe.x, p[1] - canoe.z)).toBeGreaterThan(0.4);
  });

  it('no rocks within 1.5 m of a decor solid (keeps the corner between kitchen and clothesline clear)', () => {
    for (const rock of rockLayout())
      for (const p of decorLayout()) for (const b of p.solids) expect(distToBox(rock.x, rock.z, b)).toBeGreaterThanOrEqual(1.5);
  });
});

describe('standUpPoint', () => {
  it('lands in clear space near the kitchen chair', () => {
    const chair = SEATS.find((s) => s.id === CHAIR_SEAT_ID)!;
    const out = standUpPoint(chair);
    const p = resolveMove(out, out);
    expect(Math.hypot(p[0] - out[0], p[1] - out[1])).toBeLessThan(0.05);
    expect(Math.hypot(out[0] - chair.pos[0], out[1] - chair.pos[1])).toBeLessThan(1.2);
  });

  it('keeps log seats clear of the campfire', () => {
    for (const s of SEATS.filter((x) => x.kind === 'log')) {
      const out = standUpPoint(s);
      expect(Math.hypot(out[0], out[1])).toBeGreaterThan(Math.hypot(s.pos[0], s.pos[1]));
    }
  });
});

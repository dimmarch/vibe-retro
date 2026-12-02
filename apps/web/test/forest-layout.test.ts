import { describe, expect, it, vi } from 'vitest';
import {
  CREATURE_EYES,
  creatureLayout,
  deepTreeScale,
  distToBox,
  EYE_HEIGHT,
  forestLayout,
  lineOfSightClear,
  OWL_PERCHES,
  owlSpot,
  rng,
  viewerPoints,
  type CreatureSpot,
} from '../src/scene/layout';
import before from './fixtures/trees-before.json';

const angleFromBoard = (s: { x: number; z: number }) => {
  // Polar angle in the scene's convention (x = sin a, z = cos a); the board sits at π.
  const a = Math.atan2(s.x, s.z);
  return Math.abs(Math.abs(a) - Math.PI);
};
const angleBetween = (p: CreatureSpot, q: CreatureSpot) => {
  const d = Math.abs(Math.atan2(p.x, p.z) - Math.atan2(q.x, q.z));
  return Math.min(d, 2 * Math.PI - d);
};

describe('forestLayout trees', () => {
  const { trunks, crowns } = forestLayout();

  it('keeps every tree where it was', () => {
    expect(trunks).toHaveLength(before.trunks.length);
    trunks.forEach((t, i) => {
      expect(t.x).toBeCloseTo(before.trunks[i].x, 9);
      expect(t.z).toBeCloseTo(before.trunks[i].z, 9);
      expect(t.yaw).toBeCloseTo(before.trunks[i].yaw, 9);
    });
    expect(crowns).toHaveLength(before.crownTints.length);
    crowns.forEach((c, i) => expect(c.tint!.k).toBeCloseTo(before.crownTints[i], 9));
  });

  it('never shrinks a tree', () => {
    trunks.forEach((t, i) => {
      expect(t.h).toBeGreaterThanOrEqual(before.trunks[i].h - 1e-9);
      expect(t.w).toBeGreaterThanOrEqual(before.trunks[i].w - 1e-9);
    });
  });

  it('leaves the first rows alone', () => {
    trunks.forEach((t, i) => {
      if (Math.hypot(t.x, t.z) > 16) return;
      expect(t.h).toBeCloseTo(before.trunks[i].h, 9);
      expect(t.w).toBeCloseTo(before.trunks[i].w, 9);
    });
  });
});

describe('deepTreeScale', () => {
  it('stays in bounds and grows with depth', () => {
    const r = rng(1);
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 10000; i++) {
      const d = 13 + r() * 20;
      const { h, t } = deepTreeScale(d, r);
      expect(h).toBeGreaterThanOrEqual(1);
      expect(h).toBeLessThanOrEqual(2);
      expect(t).toBeGreaterThanOrEqual(1);
      expect(t).toBeLessThanOrEqual(1.8);
      if (d >= 28 && d <= 32) {
        sum += h;
        n++;
      }
    }
    expect(sum / n).toBeGreaterThan(1.35);
    expect(sum / n).toBeLessThan(1.65);
  });

  it('leaves the first rows untouched', () => {
    const r = rng(2);
    for (const d of [13, 14.5, 16]) expect(deepTreeScale(d, r)).toEqual({ h: 1, t: 1 });
  });
});

describe('creatureLayout', () => {
  const c = creatureLayout();
  const { trunks, branches, owlPerches } = forestLayout();
  const all = [...c.wolves, ...c.owls, ...c.humanSpots];

  it('has 3 wolves, 4 owl perches and at least 5 human spots at the right depth', () => {
    expect(c.wolves).toHaveLength(3);
    expect(c.owls).toHaveLength(4);
    expect(c.humanSpots.length).toBeGreaterThanOrEqual(5);
    for (const s of c.wolves) {
      expect(Math.hypot(s.x, s.z)).toBeGreaterThanOrEqual(20);
      expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(26);
    }
    for (const s of c.humanSpots) {
      expect(Math.hypot(s.x, s.z)).toBeGreaterThanOrEqual(27);
      expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(32);
    }
    for (const o of c.owls) {
      expect(Math.hypot(o.x, o.z)).toBeGreaterThanOrEqual(20);
      expect(Math.hypot(o.x, o.z)).toBeLessThanOrEqual(28);
    }
  });

  it('eye heights and sizes: wolves[0] has the larger eyes, the rest the original ones', () => {
    expect(c.wolves.map((w) => [w.eyeGap, w.eyeSize])).toEqual([
      [0.2, 0.1],
      [0.16, 0.07],
      [0.16, 0.07],
    ]);
    for (const w of c.wolves) expect(w.eyeY).toBe(EYE_HEIGHT.wolf);
    for (const h of c.humanSpots) expect([h.eyeY, h.eyeGap, h.eyeSize]).toEqual([EYE_HEIGHT.human, 0.1, 0.05]);
    for (const o of c.owls) expect([o.eyeGap, o.eyeSize]).toEqual([CREATURE_EYES.owl.gap, CREATURE_EYES.owl.size]);
  });

  it('faces the clearing and is cached', () => {
    for (const s of all) expect(s.yaw).toBeCloseTo(Math.atan2(-s.x, -s.z), 9);
    expect(creatureLayout()).toBe(c);
  });

  it('keeps every spot clear of other trunks', () => {
    const own = new Set(owlPerches.map((p) => p.trunk));
    for (const s of [...c.wolves, ...c.humanSpots])
      for (const t of trunks) expect(distToBox(s.x, s.z, t)).toBeGreaterThanOrEqual(0.35);
    for (const o of c.owls)
      trunks.forEach((t, i) => {
        if (!own.has(i)) expect(distToBox(o.x, o.z, t)).toBeGreaterThanOrEqual(0.35);
      });
  });

  it('keeps wolves, humans and owls away from the board, wolves apart', () => {
    for (const s of all) expect(angleFromBoard(s)).toBeGreaterThanOrEqual(Math.PI / 6);
    for (let i = 0; i < 3; i++)
      for (let j = i + 1; j < 3; j++) expect(angleBetween(c.wolves[i], c.wolves[j])).toBeGreaterThanOrEqual(Math.PI / 3);
  });

  it('spreads the 4 owl perches around the circle, each on a branch of its own deep oak', () => {
    expect(owlPerches).toHaveLength(OWL_PERCHES.length);
    expect(branches).toHaveLength(4);
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) expect(angleBetween(c.owls[i], c.owls[j])).toBeGreaterThanOrEqual(Math.PI / 4);
    owlPerches.forEach((p, i) => {
      const trunk = trunks[p.trunk];
      const b = branches[i];
      expect(Math.hypot(trunk.x, trunk.z)).toBeGreaterThan(20);
      expect(distToBox(b.x, b.z, trunk)).toBeLessThan(0.6);
      expect(b.y + b.h / 2).toBeCloseTo(p.top, 9);
      expect(trunk.h).toBeGreaterThan(b.y);
      expect(c.owls[i].eyeY).toBeCloseTo(p.top + EYE_HEIGHT.owlAbovePerch, 9);
    });
  });

  it('picks one owl perch per page load', () => {
    const o = owlSpot();
    expect(c.owls).toContain(o);
    expect(owlSpot()).toBe(o);
  });

  it('builds the forest fast', async () => {
    vi.resetModules();
    const m = await import('../src/scene/layout');
    const t = performance.now();
    m.forestLayout();
    m.creatureLayout();
    // Generous bound (typically ~5 ms): only catches a return of the 250 ms perch search.
    expect(performance.now() - t).toBeLessThan(150);
  });
});

describe('lineOfSightClear', () => {
  const box = (o: Partial<{ x: number; y: number; z: number; w: number; h: number; d: number; yaw: number }> = {}) => ({
    x: 0,
    y: 1,
    z: 5,
    w: 1,
    h: 2,
    d: 1,
    yaw: 0,
    ...o,
  });
  it('is blocked by a box in the middle of the segment', () => {
    expect(lineOfSightClear([0, 1, 0], [0, 1, 10], [box()])).toBe(false);
  });
  it('is clear when the box is above, beside or only near the target', () => {
    expect(lineOfSightClear([0, 1, 0], [0, 1, 10], [box({ y: 4 })])).toBe(true);
    expect(lineOfSightClear([0, 1, 0], [0, 1, 10], [box({ x: 3 })])).toBe(true);
    expect(lineOfSightClear([0, 1, 0], [0, 1, 10], [box({ z: 10.6 })])).toBe(true);
  });
  it('respects the box yaw', () => {
    // 3 x 0.2 plank across the path at x = 1.2: a diagonal of a 45-degree box reaches it, an unrotated one does not.
    const plank = { x: 1.2, y: 1, z: 5, w: 3, h: 2, d: 0.2, yaw: 0 };
    expect(lineOfSightClear([0, 1, 0], [0, 1, 10], [plank])).toBe(false);
    expect(lineOfSightClear([0, 1, 0], [0, 1, 10], [{ ...plank, x: 2.2, yaw: Math.PI / 2 }])).toBe(true);
    expect(lineOfSightClear([0, 1, 0], [0, 1, 10], [{ ...plank, x: 0, yaw: Math.PI / 4 }])).toBe(false);
    expect(lineOfSightClear([0, 1, 0], [0, 1, 10], [{ ...plank, x: 2.3, yaw: Math.PI / 4 }])).toBe(true);
  });
});

describe('creature visibility', () => {
  it('both eyes (centre ±5 cm) of every wolf, human spot and owl perch are in sight from the three viewer points', () => {
    const c = creatureLayout();
    const { trunks, crowns, bushes } = forestLayout();
    const boxes = [...trunks, ...crowns, ...bushes];
    for (const s of [...c.wolves, ...c.humanSpots, ...c.owls]) {
      // Eyes sit ±gap/2 across the line to the fire.
      const d = Math.hypot(s.x, s.z);
      const side: [number, number] = [(s.z / d) * (s.eyeGap / 2), (-s.x / d) * (s.eyeGap / 2)];
      for (const v of viewerPoints(Math.atan2(s.x, s.z)))
        for (const k of [-1, 1])
          for (const dy of [-0.05, 0, 0.05])
            expect(lineOfSightClear(v, [s.x + k * side[0], s.eyeY + dy, s.z + k * side[1]], boxes)).toBe(true);
    }
  });
});

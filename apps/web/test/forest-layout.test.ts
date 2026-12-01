import { describe, expect, it } from 'vitest';
import {
  creatureLayout,
  deepTreeScale,
  distToBox,
  forestLayout,
  lineOfSightClear,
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
  const { trunks, branches } = forestLayout();
  const all = [...c.wolves, c.owl, ...c.humanSpots];

  it('has 3 wolves, an owl and at least 5 human spots at the right depth', () => {
    expect(c.wolves).toHaveLength(3);
    expect(c.humanSpots.length).toBeGreaterThanOrEqual(5);
    for (const s of [...c.wolves, ...c.humanSpots]) {
      expect(Math.hypot(s.x, s.z)).toBeGreaterThanOrEqual(20);
      expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(26);
    }
    expect(Math.hypot(c.owl.x, c.owl.z)).toBeGreaterThanOrEqual(20);
    expect(Math.hypot(c.owl.x, c.owl.z)).toBeLessThanOrEqual(28);
    expect(c.owl.eyeY).toBeGreaterThanOrEqual(1.9 + 0.35 - 1e-9);
    expect(c.owl.eyeY).toBeLessThanOrEqual(4.6);
  });

  it('faces the clearing and is cached', () => {
    for (const s of all) expect(s.yaw).toBeCloseTo(Math.atan2(-s.x, -s.z), 9);
    expect(creatureLayout()).toBe(c);
  });

  it('keeps every spot clear of trunks', () => {
    for (const s of all) for (const t of trunks) expect(distToBox(s.x, s.z, t)).toBeGreaterThanOrEqual(0.35);
  });

  it('keeps wolves and humans away from the board, wolves apart', () => {
    for (const s of [...c.wolves, ...c.humanSpots]) expect(angleFromBoard(s)).toBeGreaterThanOrEqual(Math.PI / 6);
    for (let i = 0; i < 3; i++)
      for (let j = i + 1; j < 3; j++) expect(angleBetween(c.wolves[i], c.wolves[j])).toBeGreaterThanOrEqual(Math.PI / 3);
  });

  it('puts the owl on one branch beside its trunk', () => {
    expect(branches).toHaveLength(1);
    const b = branches[0];
    const trunk = trunks.reduce((m, t) => (distToBox(c.owl.x, c.owl.z, t) < distToBox(c.owl.x, c.owl.z, m) ? t : m));
    expect(distToBox(b.x, b.z, trunk)).toBeLessThan(0.6);
    expect(b.y).toBeGreaterThanOrEqual(1.85);
    expect(b.y).toBeLessThanOrEqual(4.0);
    expect(c.owl.eyeY).toBeCloseTo(b.y + b.h / 2 + 0.35, 6);
    expect(trunk.h).toBeGreaterThan(b.y);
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
  it('every wolf, human spot and the owl is visible from the three viewer points', () => {
    const c = creatureLayout();
    const { trunks, crowns, bushes } = forestLayout();
    const boxes = [...trunks, ...crowns, ...bushes];
    for (const s of [...c.wolves, ...c.humanSpots, c.owl]) {
      for (const v of viewerPoints(Math.atan2(s.x, s.z))) {
        expect(lineOfSightClear(v, [s.x, s.eyeY, s.z], boxes)).toBe(true);
      }
    }
  });
});

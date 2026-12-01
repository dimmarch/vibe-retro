import { describe, expect, it } from 'vitest';
import { creatureLayout, deepTreeScale, distToBox, forestLayout, rng, type CreatureSpot } from '../src/scene/layout';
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

  it('has 3 wolves, an owl and 8 human spots at the right depth', () => {
    expect(c.wolves).toHaveLength(3);
    expect(c.humanSpots).toHaveLength(8);
    for (const s of [...c.wolves, ...c.humanSpots]) {
      expect(Math.hypot(s.x, s.z)).toBeGreaterThanOrEqual(20);
      expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(26);
    }
    expect(Math.hypot(c.owl.x, c.owl.z)).toBeGreaterThanOrEqual(20);
    expect(Math.hypot(c.owl.x, c.owl.z)).toBeLessThanOrEqual(28);
    expect(c.owl.eyeY).toBeGreaterThanOrEqual(3.3);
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
    expect(b.y).toBeGreaterThanOrEqual(3.6);
    expect(b.y).toBeLessThanOrEqual(4.0);
    expect(c.owl.eyeY).toBeCloseTo(b.y + b.h / 2 + 0.35, 6);
    expect(trunk.h).toBeGreaterThan(b.y);
  });
});

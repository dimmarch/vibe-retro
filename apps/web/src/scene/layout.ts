import { SEATS } from '@campfire/shared';

/**
 * Deterministic scene layout (pure data, no three.js): the single source of truth for both the
 * rendered world (World.tsx) and the walk collisions (collision.ts).
 */

export const LOG_TOP = 0.26; // seat height: top surface of the logs
export const LOG = { length: 1.8, depth: 0.36 };
/** Table top footprint (local X × Z); also the table's collision box. */
export const TABLE_TOP_SIZE = { w: 1.6, d: 0.8 } as const;
const TREE = { count: 52, inner: 13, outer: 25, seed: 1337 };

/** Axis-aligned box rotated by `yaw` around Y; `tint` = base colour × brightness k. */
export type LayoutBox = {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  yaw: number;
  tint?: { base: string; k: number };
};

export type LogPlacement = { log: number; x: number; z: number; yaw: number };

/** Park–Miller PRNG in [0, 1). */
export function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** One log per pair of seats, centred between them, long axis (local X) along the tangent. */
export function logLayout(): LogPlacement[] {
  return Array.from(new Set(SEATS.map((s) => s.log))).map((log) => {
    const seats = SEATS.filter((s) => s.log === log);
    const x = seats.reduce((a, s) => a + s.pos[0], 0) / seats.length;
    const z = seats.reduce((a, s) => a + s.pos[1], 0) / seats.length;
    return { log, x, z, yaw: Math.atan2(-x, -z) };
  });
}

export type ForestLayout = {
  trunks: LayoutBox[];
  /** Tree crowns (not solid at walking height). */
  crowns: LayoutBox[];
  /** Bushes at the clearing edge, 11.5–13.5 m. */
  bushes: LayoutBox[];
  /** Rocks scattered on the clearing, 6–12 m. */
  rocks: LayoutBox[];
  /** Flat trampled-dirt tiles around the fire. */
  dirt: LayoutBox[];
};

let cached: ForestLayout | null = null;

/** Deterministic forest: trees in a 13–25 m ring, bushes and rocks at the clearing edge, dirt patch. */
export function forestLayout(): ForestLayout {
  if (cached) return cached;
  const r = rng(TREE.seed);
  const trunks: LayoutBox[] = [];
  const crowns: LayoutBox[] = [];
  const bushes: LayoutBox[] = [];
  const rocks: LayoutBox[] = [];
  const tint = (base: string, spread = 0.18) => ({ base, k: 1 - spread / 2 + r() * spread });
  for (let i = 0; i < TREE.count; i++) {
    const a = (i / TREE.count) * Math.PI * 2 + (r() - 0.5) * 0.25;
    const d = TREE.inner + r() * (TREE.outer - TREE.inner);
    const x = Math.sin(a) * d;
    const z = Math.cos(a) * d;
    const yaw = (r() - 0.5) * 0.4;
    if (r() < 0.55) {
      // Pine: thin trunk, stacked shrinking leaf layers.
      const trunkH = 1.4 + r() * 0.8;
      const tw = 0.45 + r() * 0.15;
      trunks.push({ x, y: trunkH / 2, z, w: tw, h: trunkH, d: tw, yaw });
      let y = trunkH;
      const t = tint('#2f6a3c');
      for (const [w, h] of [
        [2.8, 1.0],
        [2.1, 0.9],
        [1.4, 0.9],
        [0.7, 0.7],
      ] as const) {
        const s = 0.85 + r() * 0.3;
        crowns.push({ x, y: y + (h * s) / 2, z, w: w * s, h: h * s, d: w * s, yaw, tint: t });
        y += h * s;
      }
    } else {
      // Oak: taller trunk with a big blocky crown.
      const trunkH = 2.4 + r() * 1.6;
      const tw = 0.55 + r() * 0.2;
      trunks.push({ x, y: trunkH / 2, z, w: tw, h: trunkH, d: tw, yaw });
      const s = 2.4 + r() * 1.0;
      const t = tint('#4a8a3a');
      crowns.push({ x, y: trunkH + s * 0.35, z, w: s, h: s * 0.9, d: s, yaw, tint: t });
      crowns.push({
        x: x + (r() - 0.5) * 0.6,
        y: trunkH + s * 0.95,
        z: z + (r() - 0.5) * 0.6,
        w: s * 0.6,
        h: s * 0.5,
        d: s * 0.6,
        yaw,
        tint: t,
      });
    }
  }
  for (let i = 0; i < 22; i++) {
    const a = r() * Math.PI * 2;
    const d = 11.5 + r() * 2;
    const s = 0.6 + r() * 0.6;
    bushes.push({
      x: Math.sin(a) * d,
      y: s * 0.4,
      z: Math.cos(a) * d,
      w: s * 1.3,
      h: s * 0.8,
      d: s,
      yaw: r() * 3,
      tint: tint('#3d7a35', 0.3),
    });
  }
  for (let i = 0; i < 14; i++) {
    const a = r() * Math.PI * 2;
    const d = 6 + r() * 6;
    const s = 0.2 + r() * 0.35;
    rocks.push({ x: Math.sin(a) * d, y: s * 0.3, z: Math.cos(a) * d, w: s * 1.2, h: s * 0.6, d: s, yaw: r() * 3 });
  }
  // Trampled dirt around the fire: a ragged disc of half-metre tiles.
  const dirt: LayoutBox[] = [];
  const cell = 0.5;
  for (let gx = -6; gx < 6; gx++) {
    for (let gz = -6; gz < 6; gz++) {
      const cx = (gx + 0.5) * cell;
      const cz = (gz + 0.5) * cell;
      if (Math.hypot(cx, cz) > 2.1 + r() * 0.6) continue;
      const k = 0.85 + r() * 0.25;
      dirt.push({ x: cx, y: 0.004, z: cz, w: cell, h: 0.006, d: cell, yaw: 0, tint: { base: '#ffffff', k } });
    }
  }
  cached = { trunks, crowns, bushes, rocks, dirt };
  return cached;
}

export const trunkLayout = (): LayoutBox[] => forestLayout().trunks;
export const bushLayout = (): LayoutBox[] => forestLayout().bushes;
export const rockLayout = (): LayoutBox[] => forestLayout().rocks;

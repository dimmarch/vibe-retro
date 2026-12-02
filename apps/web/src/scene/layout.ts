import { BOARD, SEATS, TABLE } from '@campfire/shared';

/**
 * Deterministic scene layout (pure data, no three.js): the single source of truth for both the
 * rendered world (World.tsx) and the walk collisions (collision.ts).
 */

export const LOG_TOP = 0.26; // seat height: top surface of the logs
/** Round log lying along its local X, sunk into the ground so its top is at LOG_TOP. */
export const LOG = { length: 1.8, radius: 0.18, depth: 2 * 0.18 };
export const LOG_CENTRE_Y = LOG_TOP - LOG.radius;
/** Table top footprint (local X × Z); also the table's collision box. */
export const TABLE_TOP_SIZE = { w: 1.6, d: 0.8 } as const;
// Trees stop short of the backdrop silhouettes (from 34.5 m in): nothing is drawn behind them.
const TREE = { count: 230, inner: 13, outer: 33, seed: 1337 };
/** Minimum trunk-centre spacing (m) enforced in the front tree row (< 18 m). */
const MIN_TREE_GAP = 1.8;
/** Dark backdrop ring behind the forest (fog-coloured): no sky shows through between the far trees. */
export const FOREST_WALL = { radius: 36, height: 9 };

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

/** Distance from a ground point to a box footprint (0 inside); box rotated by `yaw` like three.js rotation.y. */
export function distToBox(px: number, pz: number, b: { x: number; z: number; w: number; d: number; yaw: number }) {
  const dx = px - b.x;
  const dz = pz - b.z;
  const cos = Math.cos(b.yaw);
  const sin = Math.sin(b.yaw);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.hypot(Math.max(Math.abs(lx) - b.w / 2, 0), Math.max(Math.abs(lz) - b.d / 2, 0));
}

/** A box prepared for segment tests: centre, rotation and half extents. */
type SightBox = { x: number; z: number; cos: number; sin: number; hw: number; hd: number; y0: number; y1: number };

/**
 * Boxes whose footprint comes within `pad` of the segment from→to in XZ: the only ones that can block it (or any
 * segment ending within `pad` of `to`), at any heights.
 */
function nearSegment(
  from: [number, number, number],
  to: [number, number, number],
  boxes: LayoutBox[],
  pad = 0,
): SightBox[] {
  const sx = to[0] - from[0];
  const sz = to[2] - from[2];
  const sl = sx * sx + sz * sz;
  const out: SightBox[] = [];
  for (const b of boxes) {
    const bx = b.x - from[0];
    const bz = b.z - from[2];
    const k = sl === 0 ? 0 : Math.max(0, Math.min(1, (bx * sx + bz * sz) / sl));
    const ex = bx - sx * k;
    const ez = bz - sz * k;
    const r = Math.sqrt(b.w * b.w + b.d * b.d) / 2 + pad;
    if (ex * ex + ez * ez > r * r) continue;
    out.push({
      x: b.x,
      z: b.z,
      cos: Math.cos(b.yaw),
      sin: Math.sin(b.yaw),
      hw: b.w / 2,
      hd: b.d / 2,
      y0: b.y - b.h / 2,
      y1: b.y + b.h / 2,
    });
  }
  return out;
}

/** Part of a ground path inside one box footprint: segment parameters [t0, t1] and the box's height range. */
type PathHit = { t0: number; t1: number; y0: number; y1: number };

/** Parameter range [a, b] where p0 + t·dp lies within ±h (empty as a > b). */
function slabT(p0: number, dp: number, h: number): [number, number] {
  if (dp === 0) return Math.abs(p0) <= h ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const a = (-h - p0) / dp;
  const b = (h - p0) / dp;
  return a < b ? [a, b] : [b, a];
}

/** Where the XZ path (fx, fz)→(tx, tz) crosses each box footprint (exact slab clipping in the box's frame). */
function pathHits(fx: number, fz: number, tx: number, tz: number, near: SightBox[]): PathHit[] {
  const dx = tx - fx;
  const dz = tz - fz;
  const hits: PathHit[] = [];
  for (const b of near) {
    const ox = fx - b.x;
    const oz = fz - b.z;
    // Local x, then local z of the box: each p0 + t·dp must stay within ±half extent.
    const [ax, bx] = slabT(ox * b.cos - oz * b.sin, dx * b.cos - dz * b.sin, b.hw);
    const [az, bz] = slabT(ox * b.sin + oz * b.cos, dx * b.sin + dz * b.cos, b.hd);
    const t0 = Math.max(0, ax, az);
    const t1 = Math.min(1, bx, bz);
    if (t0 <= t1) hits.push({ t0, t1, y0: b.y0, y1: b.y1 });
  }
  return hits;
}

/**
 * True when the segment from height `fy` to height `ty` over a ground path of squared length `g2` misses every hit
 * (the last 0.5 m before the target is ignored).
 */
function clearOfHits(fy: number, ty: number, g2: number, hits: PathHit[]): boolean {
  const dy = ty - fy;
  const len = Math.sqrt(g2 + dy * dy);
  if (len <= 0.5) return true;
  const tMax = 1 - 0.5 / len;
  for (const h of hits) {
    const hi = Math.min(h.t1, tMax);
    if (h.t0 > hi) continue;
    const ya = fy + dy * h.t0;
    const yb = fy + dy * hi;
    if (Math.max(ya, yb) >= h.y0 && Math.min(ya, yb) <= h.y1) return false;
  }
  return true;
}

/** True when the segment from→to meets no box (exact; the last 0.5 m before `to` is skipped). */
export function lineOfSightClear(
  from: [number, number, number],
  to: [number, number, number],
  boxes: LayoutBox[],
): boolean {
  const g2 = (to[0] - from[0]) ** 2 + (to[2] - from[2]) ** 2;
  return clearOfHits(from[1], to[1], g2, pathHits(from[0], from[2], to[0], to[2], nearSegment(from, to, boxes)));
}

/** Viewer eye points for a creature at angle `a` (clearing centre, standing, and a seated player 3 m out towards it). */
export function viewerPoints(a: number): [number, number, number][] {
  return [
    [0, 1.15, 0],
    [0, 1.6, 0],
    [Math.sin(a) * 3, 1.15, Math.cos(a) * 3],
  ];
}

/** Vertical margin around each eye centre that must stay in view too. */
export const EYE_MARGIN = 0.05;

/** XZ centres of both eyes of a creature at (x, z) facing the fire: ±gap/2 across the line to the fire. */
export function eyeCentresXZ(x: number, z: number, gap: number): [number, number][] {
  const d = Math.hypot(x, z) || 1;
  const px = (z / d) * (gap / 2);
  const pz = (-x / d) * (gap / 2);
  return [
    [x - px, z - pz],
    [x + px, z + pz],
  ];
}

/**
 * Visibility gate for a creature at (x, z) facing the fire with eyes `gap` apart: true when both eyes, at their centre
 * height `eyeY` and ±EYE_MARGIN, are in sight from all three viewer points.
 */
export function seenFromFire(x: number, z: number, eyeY: number, gap: number, boxes: LayoutBox[]): boolean {
  // Every viewer point lies on the ground segment from the centre to the spot, and each eye within gap/2 of the
  // spot, so one XZ pre-filter covers all six sight lines.
  const near = nearSegment([0, 0, 0], [x, 0, z], boxes, gap / 2);
  for (const [vx, vy, vz] of viewerPoints(Math.atan2(x, z)))
    for (const [ex, ez] of eyeCentresXZ(x, z, gap)) {
      const g2 = (ex - vx) ** 2 + (ez - vz) ** 2;
      const hits = pathHits(vx, vz, ex, ez, near);
      for (const y of [eyeY - EYE_MARGIN, eyeY, eyeY + EYE_MARGIN]) if (!clearOfHits(vy, y, g2, hits)) return false;
    }
  return true;
}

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
  /** Jagged crown silhouettes on top of the backdrop ring. */
  silhouettes: LayoutBox[];
  /** Perch branches (rendered with the trunk material): one per owl perch, all four drawn. */
  branches: LayoutBox[];
  /** The owl's possible perches (one per OWL_PERCHES entry, same order). */
  owlPerches: OwlPerch[];
};

/** Where the owl can sit: the outer end of a branch (`top` = branch top surface) on oak trunk `trunk`. */
export type OwlPerch = { x: number; z: number; top: number; trunk: number };

const OWL_BRANCH = { len: 0.5, thick: 0.12 };
/**
 * The owl's four possible perches, pinned: deep oaks (index into forestLayout().trunks) 20–28 m out, spread around
 * the circle and clear of the board; `side` turns the branch off the clearing direction (radians), `top` is the
 * branch's top surface. Picked offline so both owl eyes are in sight from the fire (checked in forest-layout.test.ts);
 * the crowns hide anything higher, hence the low branches.
 */
export const OWL_PERCHES = [
  { trunk: 221, side: 0.15, top: 1.8 }, // −8°, 28 m
  { trunk: 58, side: -0.9, top: 1.5 }, // 89°, 21 m
  { trunk: 137, side: -0.3, top: 1.4 }, // −149°, 21 m
  { trunk: 192, side: -1.2, top: 1.7 }, // −64°, 20 m
] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Extra size for trees deep in the forest (`d` = distance from the centre): height factor `h` in [1, 2]
 * and trunk-thickness factor `t` in [1, 1.8], both 1 up to 16 m. Always draws twice from `r`.
 */
export function deepTreeScale(d: number, r: () => number): { h: number; t: number } {
  const a = r();
  const b = r();
  if (d <= 16) return { h: 1, t: 1 };
  const k = clamp((d - 16) / 14, 0, 1);
  const mean = 1 + 0.5 * k;
  return { h: clamp(mean + (a - 0.5) * 0.6 * (mean - 1 + 0.3), 1, 2), t: 1 + 0.8 * k * b };
}

/**
 * Creature eyes (centre-to-centre gap and cube size, m). `eyeY` of a CreatureSpot is the rendered eye-centre
 * height; the visibility gate checks both eyes. One wolf (the first) has larger eyes than the rest.
 */
export const CREATURE_EYES = {
  wolf: { gap: 0.16, size: 0.07 },
  bigWolf: { gap: 0.2, size: 0.1 },
  owl: { gap: 0.17, size: 0.1 },
  human: { gap: 0.1, size: 0.05 },
} as const;
/** Eye-centre heights: wolf (above the ground), human (above the ground), owl (above its perch's top). */
export const EYE_HEIGHT = { wolf: 0.64, human: 1.73, owlAbovePerch: 0.47 } as const;

/** Backpacks group in the camp's local frame: beside the tent, set back away from the fire (local −z). */
export const CAMP_PACKS = { x: -1.7, z: -0.5, yaw: 0.5 };

/** Kitchen local layout: the fire with the pot sits in front of the chair, towards the camp's backpacks (+x); the chair faces it. */
export const KITCHEN_FIRE: [number, number] = [0.9, 1.5];
const CHAIR_POS: [number, number] = [0.1, 0.6];
export const KITCHEN_CHAIR = {
  x: CHAIR_POS[0],
  z: CHAIR_POS[1],
  yaw: Math.atan2(KITCHEN_FIRE[0] - CHAIR_POS[0], KITCHEN_FIRE[1] - CHAIR_POS[1]),
};

export type DecorKind = 'camp' | 'woodpile' | 'kitchen' | 'canoe' | 'clothesline';
/** `solids` are in world coordinates. */
export type DecorPlacement = { kind: DecorKind; x: number; z: number; yaw: number; solids: LayoutBox[] };

/** Local footprint box (local coords, `yaw` relative to the prop). Circles are given as squares. */
type LocalBox = { x: number; z: number; w: number; d: number; yaw?: number };

/**
 * Local frame of a decor prop: world = R_y(yaw) · local + (x, z), exactly like a three.js group with
 * `position=[x,0,z] rotation-y={yaw}`. Local +z is the prop's front (towards the fire when yaw faces
 * the fire), local +x is the group's x axis.
 */
const DECOR_DEFS: { kind: DecorKind; deg: number; dist: number; boxes: LocalBox[] }[] = [
  {
    kind: 'camp',
    deg: 40,
    dist: 9.6,
    boxes: [
      { x: 0, z: 0, w: 1.9, d: 2.3 }, // tent
      { x: CAMP_PACKS.x, z: CAMP_PACKS.z, w: 1.6, d: 1.2, yaw: CAMP_PACKS.yaw }, // packs
    ],
  },
  {
    kind: 'woodpile',
    deg: 324,
    dist: 8.8,
    boxes: [
      { x: 0, z: 0, w: 1.8, d: 1.0 }, // pile
      { x: 1.45, z: 0.7, w: 0.64, d: 0.64 }, // chopping block r 0.32
    ],
  },
  {
    // Camp kitchen between the camp's backpacks and the clothesline: cooler with a lantern, folding chair,
    // tripod with a pot over a ring of embers.
    kind: 'kitchen',
    deg: 72,
    dist: 9.8,
    boxes: [
      { x: -1.05, z: 0, w: 0.7, d: 0.42 }, // cooler
      { x: -1.05, z: 0.45, w: 0.42, d: 0.3 }, // beer crate
      { x: KITCHEN_CHAIR.x, z: KITCHEN_CHAIR.z, w: 0.5, d: 0.45, yaw: KITCHEN_CHAIR.yaw }, // chair
      { x: KITCHEN_FIRE[0], z: KITCHEN_FIRE[1], w: 1.0, d: 1.0 }, // tripod ring r 0.5
    ],
  },
  { kind: 'canoe', deg: 288, dist: 9.9, boxes: [{ x: 0, z: 0, w: 3.8, d: 0.9 }] }, // long axis = tangent
  {
    kind: 'clothesline',
    deg: 100,
    dist: 8.5,
    boxes: [
      { x: -1.3, z: 0, w: 0.1, d: 0.1 },
      { x: 1.3, z: 0, w: 0.1, d: 0.1 },
    ], // posts only; the rope runs along the tangent
  },
];

let decorCached: DecorPlacement[] | null = null;

/** Camp props around the clearing, placed polar like SEATS (angle 0 = +z towards +x), facing the fire. */
export function decorLayout(): DecorPlacement[] {
  if (decorCached) return decorCached;
  decorCached = DECOR_DEFS.map(({ kind, deg, dist, boxes }) => {
    const a = (deg * Math.PI) / 180;
    const x = Math.sin(a) * dist;
    const z = Math.cos(a) * dist;
    const yaw = Math.atan2(-x, -z);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const solids = boxes.map(
      (b): LayoutBox => ({
        x: x + b.x * cos + b.z * sin,
        z: z - b.x * sin + b.z * cos,
        y: 0.5,
        h: 1,
        w: b.w,
        d: b.d,
        yaw: yaw + (b.yaw ?? 0),
      }),
    );
    return { kind, x, z, yaw, solids };
  });
  return decorCached;
}

let cached: ForestLayout | null = null;

/**
 * Deterministic forest: trees in a 13–33 m ring (denser inside), backdrop silhouettes at 34.5 m,
 * bushes and rocks at the clearing edge, dirt patch.
 */
export function forestLayout(): ForestLayout {
  if (cached) return cached;
  const r = rng(TREE.seed);
  const trunks: LayoutBox[] = [];
  const crowns: LayoutBox[] = [];
  const bushes: LayoutBox[] = [];
  const rocks: LayoutBox[] = [];
  const rs = rng(4242);
  const branches: LayoutBox[] = [];
  const tint = (base: string, spread = 0.18) => ({ base, k: 1 - spread / 2 + r() * spread });
  for (let i = 0; i < TREE.count; i++) {
    const a = (i / TREE.count) * Math.PI * 2 + (r() - 0.5) * 0.25;
    // Denser near the clearing: the first row reads as a wall of trunks.
    let d = TREE.inner + r() ** 1.6 * (TREE.outer - TREE.inner);
    // Crowded front-row trunks slide deeper along their own ray until they clear their neighbours.
    while (
      d < 18 &&
      trunks.some((t) => Math.hypot(t.x - Math.sin(a) * d, t.z - Math.cos(a) * d) < MIN_TREE_GAP)
    ) {
      d += 0.6;
    }
    const x = Math.sin(a) * d;
    const z = Math.cos(a) * d;
    const yaw = (r() - 0.5) * 0.4;
    const { h: hs, t: ts } = deepTreeScale(d, rs);
    if (r() < 0.55) {
      // Pine: thin trunk, stacked shrinking leaf layers.
      const trunkH = (1.4 + r() * 0.8) * hs;
      const tw = (0.45 + r() * 0.15) * ts;
      trunks.push({ x, y: trunkH / 2, z, w: tw, h: trunkH, d: tw, yaw });
      let y = trunkH;
      const t = tint('#2f6a3c');
      for (const [w, h] of [
        [2.8, 1.0],
        [2.1, 0.9],
        [1.4, 0.9],
        [0.7, 0.7],
      ] as const) {
        const s = (0.85 + r() * 0.3) * hs;
        crowns.push({ x, y: y + (h * s) / 2, z, w: w * s, h: h * s, d: w * s, yaw, tint: t });
        y += h * s;
      }
    } else {
      // Oak: taller trunk with a big blocky crown.
      const trunkH = (2.4 + r() * 1.6) * hs;
      const tw = (0.55 + r() * 0.2) * ts;
      trunks.push({ x, y: trunkH / 2, z, w: tw, h: trunkH, d: tw, yaw });
      const s = (2.4 + r() * 1.0) * hs;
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
  for (let i = 0; i < 40; i++) {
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
    const x = Math.sin(a) * d;
    const z = Math.cos(a) * d;
    const yaw = r() * 3;
    // Keep the table and the board (with room in front of it) clear.
    const nearTable = Math.hypot(x - TABLE.pos[0], z - TABLE.pos[1]) < 2;
    const nearBoard = Math.hypot(x - BOARD.pos[0], z - BOARD.pos[1]) < BOARD.width / 2 + 1;
    const nearDecor = decorLayout().some((p) => p.solids.some((b) => distToBox(x, z, b) < 1.5));
    const nearProp = nearTable || nearBoard || nearDecor;
    if (nearProp) continue;
    rocks.push({ x, y: s * 0.3, z, w: s * 1.2, h: s * 0.6, d: s, yaw });
  }
  // Trampled dirt around the fire: a ragged disc of half-metre tiles.
  const dirt: LayoutBox[] = [];
  const cell = 0.5;
  for (let gx = -8; gx < 8; gx++) {
    for (let gz = -8; gz < 8; gz++) {
      const cx = (gx + 0.5) * cell;
      const cz = (gz + 0.5) * cell;
      if (Math.hypot(cx, cz) > 3.2 + r() * 0.6) continue;
      const k = 0.85 + r() * 0.25;
      dirt.push({ x: cx, y: 0.004, z: cz, w: cell, h: 0.006, d: cell, yaw: 0, tint: { base: '#ffffff', k } });
    }
  }
  const silhouettes: LayoutBox[] = [];
  const n = 90;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const w = 2.5 + r() * 2.5;
    const h = FOREST_WALL.height + 1 + r() * 5;
    const d = FOREST_WALL.radius - 1.5;
    silhouettes.push({ x: Math.sin(a) * d, y: h / 2, z: Math.cos(a) * d, w, h, d: w, yaw: a });
  }
  // Owl perches: a branch on each of OWL_PERCHES' oaks, pointing `side` radians off the clearing direction.
  const owlPerches: OwlPerch[] = [];
  for (const { trunk, side, top } of OWL_PERCHES) {
    const o = trunks[trunk]!;
    const d = Math.hypot(o.x, o.z);
    const u: [number, number] = [
      (-o.x / d) * Math.cos(side) + (o.z / d) * Math.sin(side),
      (-o.x / d) * Math.sin(side) - (o.z / d) * Math.cos(side),
    ];
    const reach = o.w * 0.6 + 0.4; // the owl sits at the branch's outer end
    const mid = o.w * 0.6 + OWL_BRANCH.len / 2 - 0.05;
    branches.push({
      x: o.x + u[0] * mid,
      y: top - OWL_BRANCH.thick / 2,
      z: o.z + u[1] * mid,
      w: OWL_BRANCH.len,
      h: OWL_BRANCH.thick,
      d: OWL_BRANCH.thick,
      yaw: Math.atan2(-u[1], u[0]),
    });
    owlPerches.push({ x: o.x + u[0] * reach, z: o.z + u[1] * reach, top, trunk });
  }
  cached = { trunks, crowns, bushes, rocks, dirt, silhouettes, branches, owlPerches };
  return cached;
}

/** Angular distance of a ground point from the board's direction (π in the x = sin a, z = cos a convention). */
function angleFromBoard(x: number, z: number) {
  return Math.abs(Math.abs(Math.atan2(x, z)) - Math.PI);
}

/** `eyeY` = rendered eye-centre height; `eyeGap`/`eyeSize` = the figure's eyes (see CREATURE_EYES). */
export type CreatureSpot = { x: number; z: number; eyeY: number; yaw: number; eyeGap: number; eyeSize: number };

let creaturesCached: { wolves: CreatureSpot[]; owls: CreatureSpot[]; humanSpots: CreatureSpot[] } | null = null;

/**
 * Where the forest creatures stand: 3 wolves (the first with larger eyes), the owl on each of its 4 perches (one is
 * used, see owlSpot), 8 human silhouette spots. Deterministic.
 */
export function creatureLayout() {
  if (creaturesCached) return creaturesCached;
  const { trunks, crowns, bushes, owlPerches } = forestLayout();
  const blockers = [...trunks, ...crowns, ...bushes];
  const r = rng(9001);
  type Eyes = { gap: number; size: number };
  const spot = (x: number, z: number, eyeY: number, eyes: Eyes): CreatureSpot => ({
    x,
    z,
    eyeY,
    yaw: Math.atan2(-x, -z),
    eyeGap: eyes.gap,
    eyeSize: eyes.size,
  });
  const free = (x: number, z: number) => trunks.every((t) => distToBox(x, z, t) >= 0.35);
  const sample = (n: number, eyeY: number, eyes: Eyes, ok: (a: number) => boolean, near = 20, far = 26) => {
    const out: CreatureSpot[] = [];
    let attempts = 0;
    while (out.length < n && attempts++ < 20000) {
      const a = r() * Math.PI * 2;
      const d = near + r() * (far - near);
      const x = Math.sin(a) * d;
      const z = Math.cos(a) * d;
      if (angleFromBoard(x, z) < Math.PI / 6 || !free(x, z) || !ok(a)) continue;
      if (!seenFromFire(x, z, eyeY, eyes.gap, blockers)) continue;
      out.push(spot(x, z, eyeY, eyes));
    }
    return out;
  };
  const apart = (p: CreatureSpot[], a: number) =>
    p.every((q) => {
      const d = Math.abs(Math.atan2(q.x, q.z) - Math.atan2(Math.sin(a), Math.cos(a)));
      return Math.min(d, 2 * Math.PI - d) >= Math.PI / 3;
    });
  const wolves: CreatureSpot[] = [];
  for (const eyes of [CREATURE_EYES.bigWolf, CREATURE_EYES.wolf, CREATURE_EYES.wolf]) {
    const [w] = sample(1, EYE_HEIGHT.wolf, eyes, (a) => apart(wolves, a));
    if (!w) throw new Error(`creatureLayout: no visible spot for wolf ${wolves.length + 1}`);
    wolves.push(w);
  }
  const humanSpots = sample(8, EYE_HEIGHT.human, CREATURE_EYES.human, () => true, 27, 32);
  if (humanSpots.length < 5) throw new Error(`creatureLayout: only ${humanSpots.length} visible human spots`);
  const owls = owlPerches.map((p) => spot(p.x, p.z, p.top + EYE_HEIGHT.owlAbovePerch, CREATURE_EYES.owl));
  creaturesCached = { wolves, owls, humanSpots };
  return creaturesCached;
}

let owlPick: number | null = null;

/** The owl's spot for this page load: one of creatureLayout().owls, picked at random on first call, then fixed. */
export function owlSpot(): CreatureSpot {
  const { owls } = creatureLayout();
  owlPick ??= Math.floor(Math.random() * owls.length);
  return owls[owlPick]!;
}

export const trunkLayout = (): LayoutBox[] => forestLayout().trunks;
export const bushLayout = (): LayoutBox[] => forestLayout().bushes;
export const rockLayout = (): LayoutBox[] => forestLayout().rocks;

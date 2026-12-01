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

/** True when the segment from→to meets no box (samples ≤ 0.1 m apart; the last 0.5 m before `to` is skipped). */
export function lineOfSightClear(
  from: [number, number, number],
  to: [number, number, number],
  boxes: LayoutBox[],
): boolean {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const reach = len - 0.5;
  if (reach <= 0) return true;
  const steps = Math.ceil(reach / 0.1);
  // Only boxes whose footprint comes near the segment in XZ can matter; filter once, then sample.
  const sx = to[0] - from[0];
  const sz = to[2] - from[2];
  const sl = sx * sx + sz * sz;
  const near = boxes.filter((b) => {
    const k = sl === 0 ? 0 : Math.max(0, Math.min(1, ((b.x - from[0]) * sx + (b.z - from[2]) * sz) / sl));
    return Math.hypot(b.x - (from[0] + sx * k), b.z - (from[2] + sz * k)) <= Math.hypot(b.w, b.d) / 2;
  });
  for (let i = 0; i <= steps; i++) {
    const t = (Math.min(i / steps, 1) * reach) / len;
    const x = from[0] + (to[0] - from[0]) * t;
    const y = from[1] + (to[1] - from[1]) * t;
    const z = from[2] + (to[2] - from[2]) * t;
    for (const b of near) {
      if (Math.abs(y - b.y) > b.h / 2) continue;
      if (distToBox(x, z, b) === 0) return false;
    }
  }
  return true;
}

/** Viewer eye points for a creature at angle `a` (clearing centre, standing, and a seated player 3 m out towards it). */
export function viewerPoints(a: number): [number, number, number][] {
  return [
    [0, 1.15, 0],
    [0, 1.6, 0],
    [Math.sin(a) * 3, 1.15, Math.cos(a) * 3],
  ];
}

export function seenFromFire(x: number, z: number, eyeY: number, boxes: LayoutBox[]) {
  const a = Math.atan2(x, z);
  return viewerPoints(a).every((v) => lineOfSightClear(v, [x, eyeY, z], boxes));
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
  /** Perch branches (rendered with the trunk material); currently the owl's only. */
  branches: LayoutBox[];
};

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

/** Owl perch: the branch's outer end, where the owl sits (set by forestLayout). */
let owlPerch: { x: number; z: number; top: number } | null = null;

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
  const oaks: { x: number; z: number; d: number; tw: number; trunkH: number; index: number }[] = [];
  const branches: LayoutBox[] = [];
  const tint = (base: string, spread = 0.18) => ({ base, k: 1 - spread / 2 + r() * spread });
  for (let i = 0; i < TREE.count; i++) {
    const a = (i / TREE.count) * Math.PI * 2 + (r() - 0.5) * 0.25;
    // Denser near the clearing: the first row reads as a wall of trunks.
    const d = TREE.inner + r() ** 1.6 * (TREE.outer - TREE.inner);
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
      oaks.push({ x, z, d, tw, trunkH, index: trunks.length - 1 });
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
  // Owl perch: a deep oak 21–28 m out (not in front of the board) with a free spot beside its trunk. The branch may
  // point a little off the clearing direction; perch heights run from 4.0 m down to 1.9 m (always under the crown).
  // Take the first oak+side+height the fire can see. Fallback only if nothing passes: the first qualifying oak at 3.8 m.
  const BRANCH = { len: 0.5, thick: 0.12 };
  const blockers = [...trunks, ...crowns, ...bushes];
  const heights = Array.from({ length: 22 }, (_, k) => Math.round((4.0 - k * 0.1) * 10) / 10);
  const sides = [0, ...Array.from({ length: 10 }, (_, k) => (k % 2 ? -1 : 1) * 0.15 * (Math.floor(k / 2) + 1))];
  type Perch = { o: (typeof oaks)[number]; u: [number, number]; spot: { x: number; z: number }; top: number };
  let chosen: Perch | null = null;
  let fallback: Perch | null = null;
  for (const o of oaks) {
    if (o.d < 21 || o.d > 28 || angleFromBoard(o.x, o.z) < Math.PI / 6) continue;
    const reach = o.tw * 0.6 + 0.4; // spot at the branch's outer end
    for (const side of sides) {
      const c = Math.cos(side);
      const s = Math.sin(side);
      const bx = -o.x / o.d;
      const bz = -o.z / o.d;
      const u: [number, number] = [bx * c - bz * s, bx * s + bz * c];
      const spot = { x: o.x + u[0] * reach, z: o.z + u[1] * reach };
      if (Math.hypot(spot.x, spot.z) < 20) continue;
      if (trunks.some((t, idx) => idx !== o.index && distToBox(spot.x, spot.z, t) < 0.35)) continue;
      if (!fallback && side === 0 && o.trunkH >= 4.2) fallback = { o, u, spot, top: 3.8 + BRANCH.thick / 2 };
      const top = heights.find((h) => h <= o.trunkH - 0.3 && seenFromFire(spot.x, spot.z, h + 0.35, blockers));
      if (top !== undefined) {
        chosen = { o, u, spot, top };
        break;
      }
    }
    if (chosen) break;
  }
  chosen ??= fallback;
  if (chosen) {
    const { o, u, spot, top } = chosen;
    const mid = o.tw * 0.6 + BRANCH.len / 2 - 0.05;
    branches.push({
      x: o.x + u[0] * mid,
      y: top - BRANCH.thick / 2,
      z: o.z + u[1] * mid,
      w: BRANCH.len,
      h: BRANCH.thick,
      d: BRANCH.thick,
      yaw: Math.atan2(-u[1], u[0]),
    });
    owlPerch = { ...spot, top };
  }
  cached = { trunks, crowns, bushes, rocks, dirt, silhouettes, branches };
  return cached;
}

/** Angular distance of a ground point from the board's direction (π in the x = sin a, z = cos a convention). */
function angleFromBoard(x: number, z: number) {
  return Math.abs(Math.abs(Math.atan2(x, z)) - Math.PI);
}

export type CreatureSpot = { x: number; z: number; eyeY: number; yaw: number };

let creaturesCached: { wolves: CreatureSpot[]; owl: CreatureSpot; humanSpots: CreatureSpot[] } | null = null;

/** Where the forest creatures stand: 3 wolves, the owl on its perch, 8 human silhouette spots. Deterministic. */
export function creatureLayout() {
  if (creaturesCached) return creaturesCached;
  const { trunks, crowns, bushes } = forestLayout();
  const blockers = [...trunks, ...crowns, ...bushes];
  if (!owlPerch) throw new Error('forestLayout: no owl perch found');
  const r = rng(9001);
  const spot = (x: number, z: number, eyeY: number): CreatureSpot => ({ x, z, eyeY, yaw: Math.atan2(-x, -z) });
  const free = (x: number, z: number) => trunks.every((t) => distToBox(x, z, t) >= 0.35);
  const sample = (n: number, eyeY: number, ok: (a: number) => boolean) => {
    const out: CreatureSpot[] = [];
    let attempts = 0;
    while (out.length < n && attempts++ < 20000) {
      const a = r() * Math.PI * 2;
      const d = 20 + r() * 6;
      const x = Math.sin(a) * d;
      const z = Math.cos(a) * d;
      if (angleFromBoard(x, z) < Math.PI / 6 || !free(x, z) || !ok(a) || !seenFromFire(x, z, eyeY, blockers)) continue;
      out.push(spot(x, z, eyeY));
    }
    return out;
  };
  const apart = (p: CreatureSpot[], a: number) =>
    p.every((q) => {
      const d = Math.abs(Math.atan2(q.x, q.z) - Math.atan2(Math.sin(a), Math.cos(a)));
      return Math.min(d, 2 * Math.PI - d) >= Math.PI / 3;
    });
  const wolves: CreatureSpot[] = [];
  while (wolves.length < 3) wolves.push(...sample(1, 0.6, (a) => apart(wolves, a)));
  const humanSpots = sample(8, 1.7, () => true);
  creaturesCached = { wolves, owl: spot(owlPerch.x, owlPerch.z, owlPerch.top + 0.35), humanSpots };
  return creaturesCached;
}

export const trunkLayout = (): LayoutBox[] => forestLayout().trunks;
export const bushLayout = (): LayoutBox[] => forestLayout().bushes;
export const rockLayout = (): LayoutBox[] => forestLayout().rocks;

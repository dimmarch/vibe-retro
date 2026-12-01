import { BOARD, SCENE, TABLE } from '@campfire/shared';
import { BOARD_FOOTPRINT } from './Board';
import { decorLayout, forestLayout, LOG, logLayout, TABLE_TOP_SIZE, type LayoutBox } from './layout';

type Vec2 = [number, number];

/**
 * Ground-plane obstacle. A box's local X/Z axes are rotated by `yaw` around Y exactly like a three.js
 * `rotation.y` (world = R(yaw) · local).
 */
export type Obstacle =
  | { kind: 'circle'; c: Vec2; r: number }
  | { kind: 'box'; c: Vec2; half: Vec2; yaw: number };

export const PLAYER_RADIUS = 0.3;
const FIRE_RADIUS = 1.0;
const MAX_STEP = 0.1; // sub-step length: well below the thinnest obstacle, so nothing is tunnelled
const PASSES = 3;

const boxOf = (b: LayoutBox): Obstacle => ({ kind: 'box', c: [b.x, b.z], half: [b.w / 2, b.d / 2], yaw: b.yaw });
const reachesWalkArea = (o: Obstacle) =>
  Math.hypot(o.c[0], o.c[1]) - (o.kind === 'circle' ? o.r : Math.hypot(o.half[0], o.half[1])) <
  SCENE.walkRadius + PLAYER_RADIUS;

/** Everything solid that can be reached inside the walk circle. */
export const OBSTACLES: Obstacle[] = (() => {
  const forest = forestLayout();
  const list: Obstacle[] = [
    { kind: 'circle', c: [0, 0], r: FIRE_RADIUS },
    ...logLayout().map(
      (l): Obstacle => ({ kind: 'box', c: [l.x, l.z], half: [LOG.length / 2, LOG.depth / 2], yaw: l.yaw }),
    ),
    { kind: 'box', c: [...TABLE.pos], half: [TABLE_TOP_SIZE.w / 2, TABLE_TOP_SIZE.d / 2], yaw: TABLE.yaw },
    { kind: 'box', c: [...BOARD.pos], half: [BOARD_FOOTPRINT.hx, BOARD_FOOTPRINT.hz], yaw: BOARD.yaw },
    ...decorLayout().flatMap((p) => p.solids.map(boxOf)),
    ...forest.rocks.map(boxOf),
    ...forest.bushes.map(boxOf),
    ...forest.trunks.map(boxOf),
  ];
  return list.filter(reachesWalkArea);
})();

/** Pushes a circle at `p` out of the obstacle; returns `p` unchanged when they do not overlap. */
function pushOut(p: Vec2, o: Obstacle, radius: number): Vec2 {
  if (o.kind === 'circle') {
    const dx = p[0] - o.c[0];
    const dz = p[1] - o.c[1];
    const d = Math.hypot(dx, dz);
    const min = o.r + radius;
    if (d >= min) return p;
    if (d < 1e-9) return [o.c[0], o.c[1] + min];
    return [o.c[0] + (dx / d) * min, o.c[1] + (dz / d) * min];
  }
  const cos = Math.cos(o.yaw);
  const sin = Math.sin(o.yaw);
  const dx = p[0] - o.c[0];
  const dz = p[1] - o.c[1];
  // world → local (inverse rotation)
  let lx = dx * cos - dz * sin;
  let lz = dx * sin + dz * cos;
  const [hx, hz] = o.half;
  const qx = Math.max(-hx, Math.min(hx, lx));
  const qz = Math.max(-hz, Math.min(hz, lz));
  const ex = lx - qx;
  const ez = lz - qz;
  const d = Math.hypot(ex, ez);
  if (d >= radius) return p;
  if (d > 1e-9) {
    lx = qx + (ex / d) * radius;
    lz = qz + (ez / d) * radius;
  } else if (hx - Math.abs(lx) < hz - Math.abs(lz)) {
    // Centre inside the box: leave through the nearest face.
    lx = Math.sign(lx || 1) * (hx + radius);
  } else {
    lz = Math.sign(lz || 1) * (hz + radius);
  }
  // local → world
  return [o.c[0] + lx * cos + lz * sin, o.c[1] - lx * sin + lz * cos];
}

function settle(p: Vec2, radius: number): Vec2 {
  let q = p;
  for (let pass = 0; pass < PASSES; pass++) {
    for (const o of OBSTACLES) q = pushOut(q, o, radius);
    const r = Math.hypot(q[0], q[1]);
    if (r > SCENE.walkRadius) q = [(q[0] / r) * SCENE.walkRadius, (q[1] / r) * SCENE.walkRadius];
  }
  return q;
}

/**
 * Moves a walking player of `radius` from `from` towards `to`: obstacles push the player out along
 * their surface normal (so a blocked move slides along the obstacle), and the result stays inside
 * the walk circle. Long moves are sub-stepped so thin obstacles cannot be skipped.
 */
export function resolveMove(from: Vec2, to: Vec2, radius = PLAYER_RADIUS): Vec2 {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / MAX_STEP));
  let p: Vec2 = [from[0], from[1]];
  for (let i = 0; i < steps; i++) {
    p = settle([p[0] + dx / steps, p[1] + dz / steps], radius);
  }
  return p;
}

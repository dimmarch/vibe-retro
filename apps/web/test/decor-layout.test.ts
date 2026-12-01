import { describe, expect, it } from 'vitest';
import { BOARD, TABLE } from '@campfire/shared';
import { BOARD_FOOTPRINT } from '../src/scene/Board';
import { PLAYER_RADIUS } from '../src/scene/collision';
import { decorLayout, distToBox, LOG, logLayout, TABLE_TOP_SIZE, type LayoutBox } from '../src/scene/layout';

const solids = () => decorLayout().flatMap((p) => p.solids);
const corners = (b: LayoutBox) =>
  [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz): [number, number] => {
      const lx = (sx * b.w) / 2;
      const lz = (sz * b.d) / 2;
      return [b.x + lx * Math.cos(b.yaw) + lz * Math.sin(b.yaw), b.z - lx * Math.sin(b.yaw) + lz * Math.cos(b.yaw)];
    }),
  );

describe('decorLayout', () => {
  it('has exactly the five kinds', () => {
    expect(decorLayout().map((p) => p.kind).sort()).toEqual(['camp', 'canoe', 'clothesline', 'kitchen', 'woodpile']);
  });

  it('keeps every solid corner inside 11.5 m', () => {
    for (const b of solids()) for (const [x, z] of corners(b)) expect(Math.hypot(x, z)).toBeLessThan(11.5);
  });

  it('stays >= 1 m from the board, table, logs and fire', () => {
    const others: { x: number; z: number; w: number; d: number; yaw: number }[] = [
      { x: BOARD.pos[0], z: BOARD.pos[1], w: BOARD_FOOTPRINT.hx * 2, d: BOARD_FOOTPRINT.hz * 2, yaw: BOARD.yaw },
      { x: TABLE.pos[0], z: TABLE.pos[1], w: TABLE_TOP_SIZE.w, d: TABLE_TOP_SIZE.d, yaw: TABLE.yaw },
      ...logLayout().map((l) => ({ x: l.x, z: l.z, w: LOG.length, d: LOG.depth, yaw: l.yaw })),
    ];
    for (const s of solids()) {
      expect(Math.hypot(s.x, s.z) - Math.hypot(s.w, s.d) / 2).toBeGreaterThanOrEqual(2);
      for (const o of others) for (const [cx, cz] of corners(s)) expect(distToBox(cx, cz, o)).toBeGreaterThanOrEqual(1);
      for (const o of others) for (const [cx, cz] of corners(o as LayoutBox)) expect(distToBox(cx, cz, s)).toBeGreaterThanOrEqual(1);
    }
  });

  it('leaves the 6 m spawn ring free', () => {
    for (let i = 0; i < 360; i++) {
      const a = (i * Math.PI) / 180;
      const px = Math.sin(a) * 6;
      const pz = Math.cos(a) * 6;
      for (const s of solids()) expect(distToBox(px, pz, s)).toBeGreaterThan(PLAYER_RADIUS);
    }
  });
});

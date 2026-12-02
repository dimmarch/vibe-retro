import { describe, expect, it } from 'vitest';
import { BOARD, CHAIR_SEAT_ID, SEATS, TABLE } from '@campfire/shared';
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

  it('puts the kitchen (cooler, chair, fire) between the camp and the clothesline, clear of both', () => {
    const angle = (x: number, z: number) => ((Math.atan2(x, z) * 180) / Math.PI + 360) % 360;
    const by = (k: string) => decorLayout().find((p) => p.kind === k)!;
    const rest = by('kitchen');
    const a = angle(rest.x, rest.z);
    const campMax = Math.max(...by('camp').solids.map((b) => angle(b.x, b.z)));
    const lineMin = Math.min(...by('clothesline').solids.map((b) => angle(b.x, b.z)));
    expect(a).toBeGreaterThan(campMax);
    expect(a).toBeLessThan(lineMin);
    for (const k of ['camp', 'clothesline'])
      for (const o of by(k).solids)
        for (const s of rest.solids) for (const [cx, cz] of corners(s)) expect(distToBox(cx, cz, o)).toBeGreaterThanOrEqual(1);
  });

  it('puts the chair seat on the kitchen chair solid', () => {
    const chair = SEATS.find((s) => s.id === CHAIR_SEAT_ID)!;
    const kitchen = decorLayout().find((p) => p.kind === 'kitchen')!;
    const solid = kitchen.solids.find((b) => b.w === 0.5 && b.d === 0.45)!; // chair footprint
    expect(chair.pos[0]).toBeCloseTo(solid.x, 6);
    expect(chair.pos[1]).toBeCloseTo(solid.z, 6);
    expect(chair.yaw).toBeCloseTo(solid.yaw, 6);
  });

  it('keeps the beer crate (turned 0.35 rad, 0.95 m towards the fire) clear of the cooler and chair', () => {
    const kitchen = decorLayout().find((p) => p.kind === 'kitchen')!;
    const crate = kitchen.solids.find((b) => b.w === 0.66 && b.d === 0.45)!;
    expect(crate).toBeDefined();
    const cooler = kitchen.solids.find((b) => b.w === 0.7 && b.d === 0.42)!;
    const chair = kitchen.solids.find((b) => b.w === 0.5 && b.d === 0.45)!;
    for (const o of [cooler, chair]) {
      for (const [cx, cz] of corners(crate)) expect(distToBox(cx, cz, o)).toBeGreaterThan(0);
      for (const [cx, cz] of corners(o)) expect(distToBox(cx, cz, crate)).toBeGreaterThan(0);
    }
  });

  it('hangs the clothesline closer to the fire than the other props (8.5 m)', () => {
    const line = decorLayout().find((p) => p.kind === 'clothesline')!;
    expect(Math.hypot(line.x, line.z)).toBeCloseTo(8.5, 5);
  });

  it('puts the backpacks beside the tent but further from the fire than the tent itself', () => {
    const camp = decorLayout().find((p) => p.kind === 'camp')!;
    const [tent, packs] = camp.solids as [LayoutBox, LayoutBox];
    expect(Math.hypot(packs.x, packs.z)).toBeGreaterThan(Math.hypot(tent.x, tent.z) + 0.3);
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

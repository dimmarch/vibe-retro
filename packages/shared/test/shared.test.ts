import { randomUUID } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import {
  BOARD,
  type CardDto,
  CreateCardBody,
  MergeStacksBody,
  groupStacks,
  orderStacks,
  VotingBody,
  CreateUserBody,
  CHAIR_SEAT_ID,
  ClientMessageSchema,
  KITCHEN,
  KITCHEN_CHAIR,
  KITCHEN_FIRE,
  OutfitSchema,
  SCENE,
  SEATS,
  TABLE,
  UpdateCardBody,
  photoUrl,
  newGearSeed,
  randomOutfit,
  PALETTE,
  heldCode,
  heldFromCode,
} from '../src/index';

const angleDiff = (a: number, b: number) => {
  let d = (a - b) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d);
};
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length]!;
};
const validUser = {
  name: 'Ann',
  avatar: { kind: 'preset', ref: 'a.webp' },
  outfit: { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' },
};

describe('scene', () => {
  test('10 unique seats, all at logRadius from fire, facing fire', () => {
    const logSeats = SEATS.filter((s) => s.kind === 'log');
    expect(logSeats).toHaveLength(10);
    expect(new Set(logSeats.map((s) => s.id)).size).toBe(10);
    expect(logSeats[0]!.id).toBe('L0S0');
    expect(logSeats[9]!.id).toBe('L4S1');
    for (const s of logSeats) {
      expect(s.lift).toBe(0);
      expect(Math.hypot(...s.pos)).toBeCloseTo(SCENE.logRadius, 0);
      const toFire = Math.atan2(-s.pos[0], -s.pos[1]);
      expect(angleDiff(s.yaw, toFire)).toBeLessThan(0.01);
    }
  });

  test('chair seat sits on the kitchen chair, facing its fire', () => {
    const chair = SEATS.find((s) => s.id === CHAIR_SEAT_ID)!;
    expect(CHAIR_SEAT_ID).toBe('CHAIR');
    expect(chair).toBeDefined();
    expect(chair.kind).toBe('chair');
    expect(chair.log).toBe(-1);
    expect(chair.lift).toBe(0.2);
    expect(SEATS[SEATS.length - 1]).toBe(chair);
    // Kitchen frame: world = R_y(yaw) · local + (x, z), yaw facing the fire.
    const a = (KITCHEN.deg * Math.PI) / 180;
    const kx = Math.sin(a) * KITCHEN.dist;
    const kz = Math.cos(a) * KITCHEN.dist;
    const kyaw = Math.atan2(-kx, -kz);
    const toWorld = ([x, z]: [number, number]): [number, number] => [
      kx + x * Math.cos(kyaw) + z * Math.sin(kyaw),
      kz - x * Math.sin(kyaw) + z * Math.cos(kyaw),
    ];
    const [cx, cz] = toWorld([KITCHEN_CHAIR.x, KITCHEN_CHAIR.z]);
    expect(chair.pos[0]).toBeCloseTo(cx, 6);
    expect(chair.pos[1]).toBeCloseTo(cz, 6);
    // Facing the kitchen fire.
    const [fx, fz] = toWorld(KITCHEN_FIRE);
    expect(angleDiff(chair.yaw, Math.atan2(fx - cx, fz - cz))).toBeLessThan(0.01);
  });

  test('table and board are inside walk radius and not overlapping logs', () => {
    for (const obj of [TABLE, BOARD]) {
      const d = Math.hypot(...obj.pos);
      expect(d).toBeGreaterThan(5);
      expect(d).toBeLessThan(SCENE.walkRadius);
      for (const s of SEATS.filter((s) => s.kind === 'log')) {
        expect(Math.hypot(obj.pos[0] - s.pos[0], obj.pos[1] - s.pos[1])).toBeGreaterThan(2);
      }
      expect(angleDiff(obj.yaw, Math.atan2(-obj.pos[0], -obj.pos[1]))).toBeLessThan(0.01);
    }
    expect(Math.hypot(...BOARD.pos)).toBeCloseTo(6, 5); // close to the fire
    expect(BOARD.width).toBe(4);
    expect(BOARD.height).toBe(2.5);
    // The table stands beside the board: 2–3 m from the board's side post to the nearest table corner.
    const toBoardLocal = ([x, z]: [number, number]): [number, number] => {
      const dx = x - BOARD.pos[0];
      const dz = z - BOARD.pos[1];
      return [dx * Math.cos(BOARD.yaw) - dz * Math.sin(BOARD.yaw), dx * Math.sin(BOARD.yaw) + dz * Math.cos(BOARD.yaw)];
    };
    const postOuterX = BOARD.width / 2 + 0.16 + 0.08; // board frame + post (Board.tsx POST_X + POST_W / 2)
    const corners = [-1, 1].flatMap((sx) =>
      [-1, 1].map((sz): [number, number] => [
        TABLE.pos[0] + sx * 0.8 * Math.cos(TABLE.yaw) + sz * 0.4 * Math.sin(TABLE.yaw),
        TABLE.pos[1] - sx * 0.8 * Math.sin(TABLE.yaw) + sz * 0.4 * Math.cos(TABLE.yaw),
      ]),
    );
    const gap = Math.min(...corners.map((c) => toBoardLocal(c)[0])) - postOuterX;
    expect(gap).toBeGreaterThan(2);
    expect(gap).toBeLessThan(3);
  });
});

describe('outfit', () => {
  test('randomOutfit is deterministic for a given rng and always valid', () => {
    const rng = seq(0.1, 0.5, 0.9, 0.3);
    expect(OutfitSchema.parse(randomOutfit(rng))).toEqual(randomOutfit(seq(0.1, 0.5, 0.9, 0.3)));
    for (let i = 0; i < 50; i++) expect(OutfitSchema.safeParse(randomOutfit()).success).toBe(true);
  });

  test('gearSeed is optional, 1..64 chars, and kept by the schema', () => {
    const base = randomOutfit(seq(0.1, 0.5, 0.9, 0.3));
    expect(OutfitSchema.parse(base)).not.toHaveProperty('gearSeed');
    expect(OutfitSchema.parse({ ...base, gearSeed: 'abc' }).gearSeed).toBe('abc');
    expect(OutfitSchema.safeParse({ ...base, gearSeed: '' }).success).toBe(false);
    expect(OutfitSchema.safeParse({ ...base, gearSeed: 'x'.repeat(65) }).success).toBe(false);
  });

  test('newGearSeed gives a fresh valid seed every time', () => {
    const seeds = Array.from({ length: 20 }, () => newGearSeed());
    expect(new Set(seeds).size).toBe(20);
    for (const s of seeds) expect(OutfitSchema.shape.gearSeed.safeParse(s).success).toBe(true);
  });
});

describe('schemas', () => {
  test('CreateCardBody trims and enforces 1..500', () => {
    expect(CreateCardBody.safeParse({ type: 'good', text: '   ' }).success).toBe(false);
    expect(CreateCardBody.safeParse({ type: 'good', text: 'a'.repeat(501) }).success).toBe(false);
    expect(CreateCardBody.parse({ type: 'idea', text: '  hi ' }).text).toBe('hi');
  });

  test('UpdateCardBody needs at least one field', () => {
    expect(UpdateCardBody.safeParse({}).success).toBe(false);
    expect(UpdateCardBody.safeParse({ type: 'bad' }).success).toBe(true);
    expect(UpdateCardBody.safeParse({ text: ' x ' }).success).toBe(true);
  });

  test('CreateUserBody rejects name of 33 chars and unknown top kind', () => {
    expect(CreateUserBody.safeParse(validUser).success).toBe(true);
    expect(CreateUserBody.safeParse({ ...validUser, name: 'a'.repeat(33) }).success).toBe(false);
    expect(
      CreateUserBody.safeParse({ ...validUser, outfit: { ...validUser.outfit, top: 'cape' } }).success,
    ).toBe(false);
  });
});

describe('protocol', () => {
  test('ClientMessageSchema accepts valid and rejects unknown t and NaN yaw', () => {
    expect(ClientMessageSchema.safeParse({ t: 'transform', pos: [1, 2], yaw: 0, pitch: 0 }).success).toBe(true);
    expect(ClientMessageSchema.safeParse({ t: 'sit', seatId: 'L0S0' }).success).toBe(true);
    expect(ClientMessageSchema.safeParse({ t: 'stand' }).success).toBe(true);
    expect(ClientMessageSchema.safeParse({ t: 'fly' }).success).toBe(false);
    expect(ClientMessageSchema.safeParse({ t: 'transform', pos: [1, 2], yaw: NaN, pitch: 0 }).success).toBe(false);
  });

  test('photoUrl maps upload and preset avatars', () => {
    expect(photoUrl({ kind: 'upload', ref: 'x.webp' })).toBe('/api/photos/x.webp');
    expect(photoUrl({ kind: 'preset', ref: 'p1.webp' })).toBe('/api/presets/photos/p1.webp');
  });
});

const c = (id: string, createdAt: string, stackId: string | null = null, stackPos: number | null = null) =>
  ({ id, roomId: 'r', type: 'good', text: id, author: { id: 'u', name: 'U', avatar: { kind: 'preset', ref: 'p' } },
     createdAt, updatedAt: createdAt, stackId, stackPos, votes: 0 }) as CardDto;

test('groupStacks keeps singles and orders stacks by their top card', () => {
  const s = groupStacks([c('a', '2026-01-01T00:00:03Z'), c('b', '2026-01-01T00:00:01Z', 'S', 1), c('d', '2026-01-01T00:00:02Z', 'S', 0)]);
  expect(s.map((x) => [x.id, x.top.id, x.cards.map((k) => k.id)])).toEqual([
    ['S', 'd', ['d', 'b']],
    ['a', 'a', ['a']],
  ]);
});
test('MergeStacksBody requires whole', () => {
  expect(MergeStacksBody.safeParse({ sourceId: randomUUID(), targetId: randomUUID() }).success).toBe(false);
});

const cv = (id: string, createdAt: string, votes: number, stackId: string | null = null, stackPos: number | null = null) =>
  ({ ...c(id, createdAt, stackId, stackPos), votes }) as CardDto;

test('groupStacks sums votes per stack', () => {
  const s = groupStacks([
    cv('A', '2026-01-01T00:00:01Z', 2, 's', 0),
    cv('B', '2026-01-01T00:00:02Z', 3, 's', 1),
    cv('C', '2026-01-01T00:00:03Z', 0),
  ]);
  expect(s.find((x) => x.id === 's')!.votes).toBe(5);
  expect(s.find((x) => x.id === 'C')!.votes).toBe(0);
});
test('orderStacks by votes', () => {
  const stacks = groupStacks([
    cv('early', '2026-01-01T00:00:01Z', 1),
    cv('top', '2026-01-01T00:00:02Z', 4),
    cv('late', '2026-01-01T00:00:03Z', 1),
  ]);
  expect(orderStacks(stacks, true).map((x) => x.id)).toEqual(['top', 'early', 'late']);
  expect(orderStacks(stacks, false).map((x) => x.id)).toEqual(['early', 'top', 'late']);
  expect(orderStacks(stacks, true)).not.toBe(stacks);
});
test('transform accepts held', () => {
  const base = { t: 'transform', pos: [0, 0], yaw: 0, pitch: 0 };
  expect(ClientMessageSchema.safeParse({ ...base, held: 'pin' }).success).toBe(true);
  expect(ClientMessageSchema.safeParse(base).success).toBe(true);
  expect(ClientMessageSchema.safeParse({ ...base, held: 'axe' }).success).toBe(false);
});
test('VotingBody rejects empty', () => {
  expect(VotingBody.safeParse({}).success).toBe(false);
  expect(VotingBody.safeParse({ voting: true }).success).toBe(true);
});

describe('PALETTE', () => {
  test('uses the muted outfit palette', () => {
    expect(Object.fromEntries(PALETTE.map((c) => [c.id, c.hex]))).toEqual({
      red: '#9c4a3c',
      orange: '#b8743a',
      yellow: '#c9a85a',
      green: '#5f6e3a',
      teal: '#3f6b66',
      blue: '#3f5873',
      purple: '#5e4a63',
      pink: '#b07a74',
      brown: '#6b4a33',
      gray: '#6e6e68',
    });
  });
});

describe('items protocol', () => {
  test('heldCode and heldFromCode round trip', () => {
    for (const h of ['pin', 'beer', 'log', 'stick', null] as const) expect(heldFromCode(heldCode(h))).toBe(h);
    expect(heldCode('stick')).toBe(4);
    expect(heldFromCode(9)).toBeNull();
  });
  test('client messages for items', () => {
    expect(ClientMessageSchema.safeParse({ t: 'take', item: 'beer' }).success).toBe(true);
    expect(ClientMessageSchema.safeParse({ t: 'sip' }).success).toBe(true);
    expect(ClientMessageSchema.safeParse({ t: 'feed_fire' }).success).toBe(true);
    expect(ClientMessageSchema.safeParse({ t: 'transform', pos: [0, 0], yaw: 0, pitch: 0, held: 'log' }).success).toBe(true);
    expect(ClientMessageSchema.safeParse({ t: 'take', item: 'pin' }).success).toBe(false);
    expect(ClientMessageSchema.safeParse({ t: 'roast' }).success).toBe(true);
    expect(ClientMessageSchema.safeParse({ t: 'transform', pos: [0, 0], yaw: 0, pitch: 0, held: 'stick' }).success).toBe(true);
  });
});

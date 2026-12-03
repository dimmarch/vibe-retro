import { describe, expect, it } from 'vitest';
import { CHAIR_SEAT_ID, ROAST_ANIM_MS, ROAST_BURN_MS, SCENE, SEATS, type UserDto } from '@campfire/shared';
import { allocateSeat, standingSpawn } from '../src/realtime/seating';
import { RoomPresence } from '../src/realtime/presence';

const user = (id: string, name = id): UserDto => ({
  id,
  name,
  avatar: { kind: 'preset', ref: 'bottts-1' },
  outfit: { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' },
});

const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length]!;
};
const seat = (id: string) => SEATS.find((s) => s.id === id)!;
const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe('seating', () => {
  it('allocateSeat prefers the log with fewest occupied seats', () => {
    const occupied = new Set(['L0S0', 'L1S0', 'L2S0', 'L3S0']);
    const id = allocateSeat(occupied, () => 0)!;
    expect(seat(id).log).toBe(4);
  });

  it('allocateSeat returns null when all seats are taken', () => {
    expect(allocateSeat(new Set(SEATS.map((s) => s.id)), () => 0)).toBeNull();
  });

  it('allocateSeat never picks the kitchen chair', () => {
    const logSeats = SEATS.filter((s) => s.kind === 'log').map((s) => s.id);
    expect(allocateSeat(new Set(logSeats), () => 0)).toBeNull();
  });

  it('standingSpawn lies on a 6 m ring', () => {
    const [x, z] = standingSpawn(seq(0.3, 0.7));
    expect(Math.hypot(x, z)).toBeCloseTo(6, 6);
  });
});

describe('RoomPresence', () => {
  it('seats 5 users on distinct logs, then 10 fill all seats, 11th stands at 6 m', () => {
    const room = new RoomPresence();
    const logs = new Set<number>();
    for (let i = 0; i < 5; i++) {
      const p = room.join(user(`u${i}`), `c${i}`).participant;
      logs.add(seat(p.seatId!).log);
    }
    expect(logs.size).toBe(5);
    for (let i = 5; i < 10; i++) room.join(user(`u${i}`), `c${i}`);
    const { seats } = room.snapshot();
    expect(SEATS.filter((s) => s.kind === 'log').every((s) => seats[s.id] !== null)).toBe(true);
    expect(seats[CHAIR_SEAT_ID]).toBeNull();
    const p = room.join(user('u10'), 'c10').participant;
    expect(p.seatId).toBeNull();
    expect(Math.hypot(p.pos[0], p.pos[1])).toBeCloseTo(6, 6);
  });

  it('is deterministic with a fixed rng', () => {
    const run = () => {
      const room = new RoomPresence({ rng: seq(0.1, 0.9, 0.4, 0.6, 0.2) });
      return ['a', 'b', 'c', 'd'].map((id) => room.join(user(id), id).participant.seatId);
    };
    expect(run()).toEqual(run());
  });

  it('seated join takes seat pos and yaw', () => {
    const room = new RoomPresence();
    const p = room.join(user('A'), 'c1').participant;
    const s = seat(p.seatId!);
    expect(p.pos).toEqual(s.pos);
    expect(p.yaw).toBe(s.yaw);
  });

  const standing = () => {
    const room = new RoomPresence();
    room.join(user('A'), 'a');
    room.stand('A');
    room.setTransform('A', [0, 6], 0, 0);
    return room;
  };

  it('two standing participants near L0S0: A sits, B is taken', () => {
    const room = new RoomPresence();
    for (let i = 0; i < 10; i++) room.join(user(`f${i}`), `f${i}`);
    for (let i = 0; i < 10; i++) room.stand(`f${i}`);
    const [x, z] = seat('L0S0').pos;
    room.setTransform('f0', [x + 1, z], 0, 0);
    room.setTransform('f1', [x, z + 2], 0, 0);
    expect(room.sit('f0', 'L0S0')).toEqual({ ok: true });
    expect(room.sit('f1', 'L0S0')).toEqual({ ok: false, reason: 'taken' });
    expect(room.snapshot().seats.L0S0).toBe('f0');
  });

  it('sit from 5 m is far; from 2.8 m succeeds; unknown seat', () => {
    const room = standing();
    const [x, z] = seat('L0S0').pos;
    room.setTransform('A', [x + 5, z], 0, 0);
    expect(room.sit('A', 'L0S0')).toEqual({ ok: false, reason: 'far' });
    room.setTransform('A', [x + 2.8, z], 0, 0);
    expect(SCENE.interactDistance + 0.5).toBe(3);
    expect(room.sit('A', 'L0S0')).toEqual({ ok: true });
    expect(room.sit('A', 'XX')).toEqual({ ok: false, reason: 'unknown' });
  });

  it('sits in the kitchen chair from within reach', () => {
    const room = standing();
    const [x, z] = seat(CHAIR_SEAT_ID).pos;
    room.setTransform('A', [x + 2, z], 0, 0);
    expect(room.sit('A', CHAIR_SEAT_ID)).toEqual({ ok: true });
    expect(room.snapshot().seats[CHAIR_SEAT_ID]).toBe('A');
  });

  it('stand frees the seat and keeps pos; moving frees the old seat', () => {
    const room = new RoomPresence();
    const p = room.join(user('A'), 'c1').participant;
    const old = p.seatId!;
    expect(room.stand('A')).toBe(old);
    expect(room.snapshot().seats[old]).toBeNull();
    expect(room.snapshot().participants[0]!.pos).toEqual(seat(old).pos);
    expect(room.stand('A')).toBeNull();

  });

  it('sitting on another seat releases the previous one', () => {
    const room = new RoomPresence({ rng: () => 0 });
    room.join(user('A'), 'c');
    expect(room.snapshot().seats.L0S0).toBe('A');
    const [x, z] = seat('L0S0').pos;
    const l1 = seat('L0S1').pos;
    expect(dist([x, z], l1)).toBeLessThan(3);
    expect(room.sit('A', 'L0S1')).toEqual({ ok: true });
    expect(room.snapshot().seats.L0S0).toBeNull();
    expect(room.snapshot().seats.L0S1).toBe('A');
  });

  it('reconnect within grace keeps seat; expire removes after grace', () => {
    let t = 0;
    const room = new RoomPresence({ now: () => t });
    const first = room.join(user('A'), 'c1').participant;
    room.disconnect('A', 'c1');
    t = 5000;
    const again = room.join(user('A'), 'c2');
    expect(again.isNew).toBe(false);
    expect(again.participant.seatId).toBe(first.seatId);
    expect(again.participant.connected).toBe(true);
    expect(again.replacedConnId).toBeNull();
    expect(room.size).toBe(1);

    room.disconnect('A', 'c2');
    t = 5000 + 9000;
    expect(room.expire(10000)).toEqual([]);
    t = 5000 + 11000;
    expect(room.expire(10000)).toEqual(['A']);
    expect(room.has('A')).toBe(false);
    expect(room.snapshot().seats[first.seatId!]).toBeNull();
  });

  it('second connection replaces the first; stale disconnect is ignored', () => {
    const room = new RoomPresence();
    room.join(user('A'), 'c1');
    const r = room.join(user('A'), 'c2');
    expect(r.replacedConnId).toBe('c1');
    room.disconnect('A', 'c1');
    expect(room.snapshot().participants[0]!.connected).toBe(true);
  });

  it('join refreshes the stored user dto; updateUser reports presence', () => {
    const room = new RoomPresence();
    room.join(user('A', 'Old'), 'c1');
    const r = room.join(user('A', 'New'), 'c2');
    expect(r.participant.user.name).toBe('New');
    expect(room.updateUser(user('A', 'Newer'))).toBe(true);
    expect(room.snapshot().participants[0]!.user.name).toBe('Newer');
    expect(room.updateUser(user('Z'))).toBe(false);
  });

  it('setTransform of a seated user ignores pos but takes yaw/pitch; dirty is drained', () => {
    const room = new RoomPresence();
    const p = room.join(user('A'), 'c1').participant;
    room.setTransform('A', [1, 1], 2, 0.5);
    const got = room.snapshot().participants[0]!;
    expect(got.pos).toEqual(p.pos);
    expect(got.yaw).toBe(2);
    expect(got.pitch).toBe(0.5);
    expect(room.takeDirtyTransforms()).toEqual([['A', p.pos[0], p.pos[1], 2, 0.5, 0]]);
    expect(room.takeDirtyTransforms()).toEqual([]);
  });

  it('clamps standing pos into walkRadius', () => {
    const room = standing();
    room.setTransform('A', [100, 0], 0, 0);
    const a = room.snapshot().participants.find((q) => q.user.id === 'A')!;
    expect(Math.hypot(a.pos[0], a.pos[1])).toBeCloseTo(SCENE.walkRadius, 6);
  });
});

describe('RoomPresence sitAuto', () => {
  it('seats a standing user from anywhere, using allocateSeat', () => {
    const room = new RoomPresence({ rng: () => 0 });
    for (let i = 0; i < 10; i++) room.join(user(`u${i}`), `c${i}`);
    const freed = room.stand('u0')!;
    room.setTransform('u0', [0, 11], 0, 0);
    expect(room.sitAuto('u0')).toEqual({ ok: true, seatId: freed, changed: true });
    const me = room.snapshot().participants.find((p) => p.user.id === 'u0')!;
    expect(me.seatId).toBe(freed);
    expect(me.pos).toEqual(seat(freed).pos);
  });

  it('prefers the emptiest log', () => {
    const room = new RoomPresence({ rng: () => 0 });
    for (let i = 0; i < 5; i++) room.join(user(`u${i}`), `c${i}`);
    room.stand('u4');
    room.setTransform('u4', [0, 11], 0, 0);
    const res = room.sitAuto('u4');
    if (!res.ok) throw new Error('expected a seat');
    expect(seat(res.seatId).log).toBe(4);
  });

  it('is a no-op when already seated', () => {
    const room = new RoomPresence();
    const cur = room.join(user('A'), 'a').participant.seatId!;
    expect(room.sitAuto('A')).toEqual({ ok: true, seatId: cur, changed: false });
  });

  it('reports full', () => {
    const room = new RoomPresence();
    for (let i = 0; i < 11; i++) room.join(user(`u${i}`), `c${i}`);
    expect(room.sitAuto('u10')).toEqual({ ok: false, reason: 'full' });
  });

  it('reports unknown users', () => {
    expect(new RoomPresence().sitAuto('nobody')).toEqual({ ok: false, reason: 'unknown' });
  });
});

describe('RoomPresence.remove', () => {
  it('remove frees the seat immediately', () => {
    const p = new RoomPresence({ rng: () => 0 });
    const { participant } = p.join(user('a'), 'c1');
    const seatId = participant.seatId!;
    expect(p.get('a')?.user.id).toBe('a');
    expect(p.remove('a')).toEqual({ seatId });
    expect(p.has('a')).toBe(false);
    expect(p.snapshot().seats[seatId]).toBeNull();
    expect(p.remove('a')).toBeNull();
    expect(p.disconnect('a', 'c1')).toBeNull();
  });
});

describe('RoomPresence held item', () => {
  it('reports the held item in tuples and snapshots', () => {
    const room = new RoomPresence({ rng: () => 0 });
    room.join(user('A'), 'c1');
    room.setTransform('A', [0, 6], 0, 0, 'pin');
    expect(room.takeDirtyTransforms()[0]![5]).toBe(1);
    expect(room.get('A')!.held).toBe('pin');
    room.setTransform('A', [0, 6], 0, 0);
    expect(room.takeDirtyTransforms()[0]![5]).toBe(0);
    expect(room.get('A')!.held).toBeNull();
  });
});

describe('RoomPresence inventory', () => {
  const mk = () => {
    const clock = { t: 0 };
    const room = new RoomPresence({ rng: () => 0, now: () => clock.t });
    room.join(user('A'), 'c1');
    return { room, clock };
  };

  it('takes one bottle and one log, each slot once', () => {
    const { room } = mk();
    expect(room.take('A', 'beer')).toEqual({ beerSips: 3, log: false });
    expect(room.take('A', 'beer')).toBeNull();
    expect(room.take('A', 'log')).toEqual({ beerSips: 3, log: true });
    expect(room.take('A', 'log')).toBeNull();
    expect(room.take('nobody', 'log')).toBeNull();
    expect(room.inventory('A')).toEqual({ beerSips: 3, log: true });
    expect(room.inventory('nobody')).toBeUndefined();
  });

  it('sips down the bottle, at most once per gap', () => {
    const { room, clock } = mk();
    expect(room.sip('A')).toBeNull();
    room.take('A', 'beer');
    clock.t = 1000;
    expect(room.sip('A')!.beerSips).toBe(2);
    clock.t = 1300;
    expect(room.sip('A')).toBeNull();
    expect(room.inventory('A')!.beerSips).toBe(2);
    clock.t = 1700;
    expect(room.sip('A')!.beerSips).toBe(1);
    clock.t = 2400;
    expect(room.sip('A')!.beerSips).toBeNull();
    expect(room.sip('A')).toBeNull();
  });

  it('feeds the fire only with a log and only from within reach', () => {
    const { room } = mk();
    expect(room.feedFire('A')).toBeNull();
    room.take('A', 'log');
    room.stand('A');
    room.setTransform('A', [5, 0], 0, 0);
    expect(room.feedFire('A')).toBeNull();
    expect(room.inventory('A')!.log).toBe(true);
    room.setTransform('A', seat('L0S0').pos, 0, 0);
    expect(room.sit('A', 'L0S0')).toEqual({ ok: true });
    const res = room.feedFire('A')!;
    expect(res.fire.level).toBeCloseTo(1.2, 6);
    expect(res.inventory.log).toBe(false);
    expect(room.feedFire('A')).toBeNull();
  });

  describe('roasting marshmallows', () => {
    /** A, seated by the fire (within reach), with the stick in hand. */
    const roaster = () => {
      const r = mk();
      const p = r.room.get('A')!;
      r.room.setTransform('A', p.pos, 0, 0, 'stick');
      return r;
    };

    it('needs the stick in hand', () => {
      const { room } = mk();
      expect(room.roast('A')).toBeNull();
      room.setTransform('A', room.get('A')!.pos, 0, 0, 'beer');
      expect(room.roast('A')).toBeNull();
      expect(room.get('A')!.roast).toEqual({ level: 0, burnLeftMs: null });
    });

    it('needs to be within reach of the fire', () => {
      const { room } = mk();
      room.stand('A');
      room.setTransform('A', [5, 0], 0, 0, 'stick');
      expect(room.roast('A')).toBeNull();
    });

    it('goes up one level per roast, once the previous roast is over, and burns at the third', () => {
      const { room, clock } = roaster();
      expect(room.roast('A')).toEqual({ level: 1, burnLeftMs: null });
      clock.t = 1000;
      expect(room.roast('A')).toBeNull();
      clock.t = ROAST_ANIM_MS;
      expect(room.roast('A')).toEqual({ level: 2, burnLeftMs: null });
      clock.t = 2 * ROAST_ANIM_MS;
      expect(room.roast('A')).toEqual({ level: 3, burnLeftMs: ROAST_BURN_MS });
      clock.t = 3 * ROAST_ANIM_MS;
      expect(room.roast('A')).toBeNull();
      expect(room.get('A')!.roast.level).toBe(3);
    });

    it('burning marshmallows go out after ROAST_BURN_MS and the stick is fresh again', () => {
      const { room, clock } = roaster();
      room.roast('A');
      clock.t = ROAST_ANIM_MS;
      room.roast('A');
      clock.t = 2 * ROAST_ANIM_MS;
      room.roast('A');
      const lit = clock.t;
      clock.t = lit + 10_000;
      expect(room.snapshot().participants.find((p) => p.user.id === 'A')!.roast).toEqual({ level: 3, burnLeftMs: ROAST_BURN_MS - 10_000 });
      clock.t = lit + ROAST_BURN_MS - 1;
      expect(room.settleRoasts()).toEqual([]);
      clock.t = lit + ROAST_BURN_MS;
      expect(room.settleRoasts()).toEqual(['A']);
      expect(room.settleRoasts()).toEqual([]);
      expect(room.get('A')!.roast).toEqual({ level: 0, burnLeftMs: null });
      expect(room.roast('A')).toEqual({ level: 1, burnLeftMs: null });
    });
  });

  it('starts with a full fire that decays over time', () => {
    const { room, clock } = mk();
    expect(room.fire()).toEqual({ level: 1, extraMs: 0 });
    clock.t = 60_000;
    expect(room.fire().level).toBeCloseTo(0.8, 6);
  });

  it('settles the fire once, after the extra ends', () => {
    const { room, clock } = mk();
    expect(room.settleFire()).toBeNull();
    room.take('A', 'log');
    room.feedFire('A');
    room.take('A', 'log');
    const res = room.feedFire('A')!;
    expect(res.fire.extraMs).toBeGreaterThan(0);
    expect(room.settleFire()).toBeNull();
    clock.t = 30_000;
    expect(room.settleFire()).toEqual({ level: 1, extraMs: 0 });
    expect(room.settleFire()).toBeNull();
  });

  it('encodes held beer and log in transform tuples', () => {
    const { room } = mk();
    room.setTransform('A', [0, 6], 0, 0, 'log');
    expect(room.takeDirtyTransforms()[0]![5]).toBe(3);
    room.setTransform('A', [0, 6], 0, 0, 'beer');
    expect(room.takeDirtyTransforms()[0]![5]).toBe(2);
  });
});

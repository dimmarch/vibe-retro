import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import WebSocket from 'ws';
import { roomAdmins, roomPins, roomVisits } from '../src/db/schema';
import { EMPTY_INVENTORY, ROAST_ANIM_MS, ROAST_BURN_MS, ROAST_MAX, SEATS, type RoomDto, type ServerMessage, type UserDto } from '@campfire/shared';
import { PresenceHub } from '../src/realtime/hub';
import { attachWs } from '../src/realtime/ws';
import { buildTestApp } from './helpers';

type MsgOf<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;

/** WebSocket client that buffers every server message so tests can await them in order. */
class Client {
  readonly messages: ServerMessage[] = [];
  private cursor = 0;
  private waiters: (() => void)[] = [];
  readonly closed: Promise<{ code: number }>;

  constructor(readonly ws: WebSocket) {
    ws.on('message', (data) => {
      this.messages.push(JSON.parse(String(data)) as ServerMessage);
      for (const w of this.waiters.splice(0)) w();
    });
    this.closed = new Promise((resolve) => ws.on('close', (code) => resolve({ code })));
  }

  /** Next message of type `t` (skipping others), optionally matching `pred`. */
  async next<T extends ServerMessage['t']>(t: T, pred: (m: MsgOf<T>) => boolean = () => true, ms = 2000) {
    const deadline = Date.now() + ms;
    for (;;) {
      while (this.cursor < this.messages.length) {
        const m = this.messages[this.cursor++]!;
        if (m.t === t && pred(m as MsgOf<T>)) return m as MsgOf<T>;
      }
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`timed out waiting for "${t}"`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  /** All messages of type `t` received so far (from the start). */
  all<T extends ServerMessage['t']>(t: T): MsgOf<T>[] {
    return this.messages.filter((m): m is MsgOf<T> => m.t === t);
  }

  send(msg: unknown) {
    this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Shifts the hub's clock forward in tests that wait out a timer (reset before each test). */
const clock = { offset: 0 };

describe('websocket hub', () => {
  let app: FastifyInstance;
  let hub: PresenceHub;
  let port: number;
  let clients: Client[];

  beforeEach(async () => {
    clock.offset = 0;
    hub = new PresenceHub({ tickHz: 50, graceMs: 200, now: () => Date.now() + clock.offset });
    ({ app } = await buildTestApp({}, { broadcaster: hub, moderator: hub, onUserUpdated: (u) => hub.onUserUpdated(u) }));
    attachWs(app, hub, app.deps.db);
    await app.listen({ port: 0, host: '127.0.0.1' });
    port = (app.server.address() as AddressInfo).port;
    hub.start();
    clients = [];
  });

  afterEach(async () => {
    hub.stop();
    for (const c of clients) c.ws.terminate();
    await app.close();
  });

  const mkUser = async (name: string) =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/users',
        payload: {
          name,
          avatar: { kind: 'preset', ref: 'bottts-1' },
          outfit: { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' },
        },
      })
    ).json<UserDto>();
  const mkRoom = async (userId: string) =>
    (
      await app.inject({ method: 'POST', url: '/api/rooms', headers: { 'x-user-id': userId }, payload: { name: 'R' } })
    ).json<RoomDto>();

  const open = (roomId: string, userId: string): Client => {
    const c = new Client(new WebSocket(`ws://127.0.0.1:${port}/ws?room=${roomId}&user=${userId}`));
    clients.push(c);
    return c;
  };
  /** Opens a socket and waits for its welcome. */
  const join = async (roomId: string, userId: string) => {
    const c = open(roomId, userId);
    const welcome = await c.next('welcome');
    return { c, welcome };
  };
  const setup = async () => {
    const a = await mkUser('Аня');
    const b = await mkUser('Боря');
    const room = await mkRoom(a.id);
    return { a, b, room };
  };

  it('welcomes with a seat and announces newcomers', async () => {
    const { a, b, room } = await setup();
    const { c: ca, welcome } = await join(room.id, a.id);
    expect(welcome.self.user.id).toBe(a.id);
    expect(welcome.self.seatId).not.toBeNull();
    expect(welcome).toMatchObject({ voting: false, sortByVotes: false, pins: null, myVotes: {} });
    expect(welcome.settings).toEqual({ pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false });
    expect(welcome.self.held).toBeNull();
    expect(welcome.seats[welcome.self.seatId!]).toBe(a.id);

    const { welcome: wb } = await join(room.id, b.id);
    expect(wb.participants.map((p) => p.user.id).sort()).toEqual([a.id, b.id].sort());
    const joined = await ca.next('participant_joined');
    expect(joined.participant.user.id).toBe(b.id);
    const seat = await ca.next('seat_changed', (m) => m.userId === b.id);
    expect(seat.seatId).toBe(wb.self.seatId);
  });

  it('welcomes with the pins the user has left in the room', async () => {
    const { a, room } = await setup();
    await app.deps.db.insert(roomPins).values({ roomId: room.id, userId: a.id, bonus: 2 });
    const { welcome } = await join(room.id, a.id);
    expect(welcome.pins).toBe(5);
  });

  it('relays transforms to others but not back to the author', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    ca.send({ t: 'stand' });
    ca.send({ t: 'transform', pos: [1, 2], yaw: 0.5, pitch: 0.1 });
    const tr = await cb.next('transforms', (m) => m.items.some((i) => i[0] === a.id));
    expect(tr.items.find((i) => i[0] === a.id)).toEqual([a.id, 1, 2, 0.5, 0.1, 0]);
    await sleep(100);
    expect(ca.all('transforms').flatMap((m) => m.items).some((i) => i[0] === a.id)).toBe(false);
  });

  it('relays the held item to others', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    ca.send({ t: 'stand' });
    ca.send({ t: 'transform', pos: [1, 2], yaw: 0.5, pitch: 0.1, held: 'pin' });
    const tr = await cb.next('transforms', (m) => m.items.some((i) => i[0] === a.id && i[5] === 1));
    expect(tr.items.find((i) => i[0] === a.id)).toEqual([a.id, 1, 2, 0.5, 0.1, 1]);
  });

  it('welcome carries an empty inventory and a full fire', async () => {
    const { a, room } = await setup();
    const { welcome } = await join(room.id, a.id);
    expect(welcome.inventory).toEqual(EMPTY_INVENTORY);
    expect(welcome.fire.extraMs).toBe(0);
    expect(welcome.fire.level).toBeCloseTo(1, 2);
  });

  it('take, sip and feed_fire round trip', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    ca.send({ t: 'take', item: 'beer' });
    expect((await ca.next('inventory')).inventory.beerSips).toBe(3);
    ca.send({ t: 'sip' });
    expect((await ca.next('inventory')).inventory.beerSips).toBe(2);
    expect((await cb.next('sip')).userId).toBe(a.id);
    ca.send({ t: 'take', item: 'log' });
    expect((await ca.next('inventory')).inventory.log).toBe(true);
    ca.send({ t: 'feed_fire' });
    expect((await ca.next('inventory')).inventory.log).toBe(false);
    for (const c of [ca, cb]) {
      const f = await c.next('fire');
      expect(f.flare).toBe(true);
      expect(f.fire.level).toBeCloseTo(1.2, 1);
    }
  });

  it('keeps the inventory on a reconnect within grace', async () => {
    const { a, room } = await setup();
    const first = await join(room.id, a.id);
    first.c.send({ t: 'take', item: 'beer' });
    await first.c.next('inventory');
    first.c.send({ t: 'sip' });
    await first.c.next('inventory');
    first.c.ws.terminate();
    await first.c.closed;
    const { welcome } = await join(room.id, a.id);
    expect(welcome.inventory.beerSips).toBe(2);
  });

  /** Takes the stick into hand at the own seat (by the fire) and roasts once; resolves with A's echo. */
  const roastOnce = async (c: Client, pos: [number, number]) => {
    c.send({ t: 'transform', pos, yaw: 0, pitch: 0, held: 'stick' });
    c.send({ t: 'roast' });
    return c.next('roast');
  };

  it('roast round trip: everyone sees the new level', async () => {
    const { a, b, room } = await setup();
    const { c: ca, welcome } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    expect(welcome.self.roast).toEqual({ level: 0, burnLeftMs: null });
    const mine = await roastOnce(ca, welcome.self.pos);
    expect(mine).toEqual({ t: 'roast', userId: a.id, roast: { level: 1, burnLeftMs: null }, anim: true });
    expect(await cb.next('roast')).toEqual(mine);
  });

  it('a roast without the stick in hand is ignored', async () => {
    const { a, b, room } = await setup();
    const { c: ca, welcome } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    ca.send({ t: 'transform', pos: welcome.self.pos, yaw: 0, pitch: 0, held: 'beer' });
    ca.send({ t: 'roast' });
    await sleep(150);
    expect(cb.all('roast')).toHaveLength(0);
  });

  it('burnt marshmallows go out after ROAST_BURN_MS', async () => {
    const { a, b, room } = await setup();
    const { c: ca, welcome } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    for (let level = 1; level <= ROAST_MAX; level++) {
      expect((await roastOnce(ca, welcome.self.pos)).roast.level).toBe(level);
      clock.offset += ROAST_ANIM_MS;
    }
    const { welcome: late } = await join(room.id, (await mkUser('Вера')).id);
    expect(late.participants.find((p) => p.user.id === a.id)!.roast.level).toBe(3);
    clock.offset += ROAST_BURN_MS;
    const out = await cb.next('roast', (m) => !m.anim);
    expect(out).toEqual({ t: 'roast', userId: a.id, roast: { level: 0, burnLeftMs: null }, anim: false });
  });

  it('a second feed_fire without a log changes nothing', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    ca.send({ t: 'take', item: 'log' });
    ca.send({ t: 'feed_fire' });
    ca.send({ t: 'feed_fire' });
    await sleep(150);
    expect(cb.all('fire')).toHaveLength(1);
  });

  it('relays held beer as code 2', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    ca.send({ t: 'stand' });
    ca.send({ t: 'transform', pos: [1, 2], yaw: 0.5, pitch: 0.1, held: 'beer' });
    const tr = await cb.next('transforms', (m) => m.items.some((i) => i[0] === a.id && i[5] === 2));
    expect(tr.items.find((i) => i[0] === a.id)).toEqual([a.id, 1, 2, 0.5, 0.1, 2]);
  });

  it('restores pins and voting flags on reconnect, and refuses a second take', async () => {
    const { a, room } = await setup();
    const h = { 'x-user-id': a.id };
    const first = await join(room.id, a.id);
    expect(first.welcome.pins).toBeNull();
    const take = await app.inject({ method: 'POST', url: `/api/rooms/${room.id}/pins`, headers: h });
    expect(take.statusCode).toBe(201);
    first.c.ws.terminate();
    await first.c.closed;
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/rooms/${room.id}/voting`,
      headers: h,
      payload: { voting: true, sortByVotes: true },
    });
    expect(patch.statusCode).toBe(200);
    const { welcome } = await join(room.id, a.id);
    expect(welcome).toMatchObject({ pins: 3, voting: true, sortByVotes: true });
    const again = await app.inject({ method: 'POST', url: `/api/rooms/${room.id}/pins`, headers: h });
    expect(again.statusCode).toBe(409);
  });

  it('lets only one of two contenders take a seat', async () => {
    const { a, b, room } = await setup();
    const { c: ca, welcome: wa } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    const target = wa.self.seatId!;
    const seat = SEATS.find((s) => s.id === target)!;
    ca.send({ t: 'stand' });
    await cb.next('seat_changed', (m) => m.seatId === target && m.userId === null);
    cb.send({ t: 'stand' });
    cb.send({ t: 'transform', pos: seat.pos, yaw: 0, pitch: 0 });
    await sleep(60);
    ca.send({ t: 'sit', seatId: target });
    cb.send({ t: 'sit', seatId: target });

    const won = await ca.next('seat_changed', (m) => m.seatId === target && m.userId !== null);
    const loser = won.userId === a.id ? cb : ca;
    const rejected = await loser.next('sit_rejected');
    expect(rejected).toEqual({ t: 'sit_rejected', seatId: target, reason: 'taken' });
    await sleep(100);
    for (const c of [ca, cb]) {
      expect(c.all('seat_changed').filter((m) => m.seatId === target && m.userId !== null)).toHaveLength(1);
    }
  });

  it('sit_auto seats a standing user anywhere and reports full', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    ca.send({ t: 'stand' });
    ca.send({ t: 'transform', pos: [0, 11], yaw: 0, pitch: 0 });
    await sleep(60);
    ca.send({ t: 'sit_auto' });
    const seated = await cb.next('seat_changed', (m) => m.userId === a.id);
    expect(SEATS.some((s) => s.id === seated.seatId)).toBe(true);
    await ca.next('seat_changed', (m) => m.userId === a.id);

    // Already seated: no further seat_changed.
    const before = ca.all('seat_changed').length;
    ca.send({ t: 'sit_auto' });
    await sleep(100);
    expect(ca.all('seat_changed')).toHaveLength(before);

    // Fill every seat, then a standing user finds the camp full.
    for (let i = 0; i < SEATS.filter((s) => s.kind === 'log').length - 2; i++) await join(room.id, (await mkUser(`Гость${i}`)).id);
    const late = await join(room.id, (await mkUser('Опоздавший')).id);
    expect(late.welcome.self.seatId).toBeNull();
    late.c.send({ t: 'sit_auto' });
    expect(await late.c.next('sit_rejected')).toEqual({ t: 'sit_rejected', reason: 'full' });
  });

  it('announces a departure after the grace period', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    const { c: cb, welcome: wb } = await join(room.id, b.id);
    cb.ws.close();
    await cb.closed;
    const freed = await ca.next('seat_changed', (m) => m.seatId === wb.self.seatId && m.userId === null, 1000);
    expect(freed.userId).toBeNull();
    const left = await ca.next('participant_left', () => true, 1000);
    expect(left.userId).toBe(b.id);
  });

  it('keeps the seat and refreshes presence when reconnecting within grace', async () => {
    const { a, b, room } = await setup();
    const { c: ca1, welcome: w1 } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    ca1.ws.close();
    await ca1.closed;
    const offline = await cb.next('participant_joined', (m) => m.participant.user.id === a.id);
    expect(offline.participant).toMatchObject({ connected: false, seatId: w1.self.seatId });
    const { welcome: w2 } = await join(room.id, a.id);
    expect(w2.self.seatId).toBe(w1.self.seatId);
    const online = await cb.next('participant_joined', (m) => m.participant.user.id === a.id);
    expect(online.participant).toMatchObject({ connected: true, seatId: w1.self.seatId });
    await sleep(400);
    expect(cb.all('participant_left')).toHaveLength(0);
    // Only presence refreshes for an existing participant: no seat re-announcement.
    expect(cb.all('seat_changed').filter((m) => m.userId === a.id)).toHaveLength(0);
  });

  it('ignores messages from a replaced socket', async () => {
    const { a, b, room } = await setup();
    const { c: first, welcome: w1 } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    // The old tab still sends while its close handshake is in flight.
    first.ws.on('message', (data) => {
      if ((JSON.parse(String(data)) as ServerMessage).t === 'replaced') first.send({ t: 'stand' });
    });
    const { welcome: w2 } = await join(room.id, a.id);
    expect(w2.self.seatId).toBe(w1.self.seatId);
    await first.closed;
    await sleep(150);
    expect(cb.all('seat_changed').filter((m) => m.seatId === w1.self.seatId && m.userId === null)).toHaveLength(0);
    // The replacement is not reported as an offline period either.
    expect(cb.all('participant_joined').filter((m) => m.participant.connected === false)).toHaveLength(0);
  });

  it('closes sockets that send oversized frames', async () => {
    const { a, room } = await setup();
    const { c } = await join(room.id, a.id);
    c.send('x'.repeat(5000));
    expect((await c.closed).code).toBe(1009);
  });

  it('replaces the older tab of the same user', async () => {
    const { a, room } = await setup();
    const { c: first } = await join(room.id, a.id);
    await join(room.id, a.id);
    await first.next('replaced');
    expect((await first.closed).code).toBe(4001);
  });

  it('closes with 4404 for an unknown room, unknown user or malformed ids', async () => {
    const { a, room } = await setup();
    expect((await open('zzzzzz', a.id).closed).code).toBe(4404);
    expect((await open(room.id, '00000000-0000-4000-8000-000000000000').closed).code).toBe(4404);
    expect((await open('bad!', 'nope').closed).code).toBe(4404);
  });

  it('rejects upgrades on other paths', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/other`);
    clients.push(new Client(ws));
    await new Promise<void>((resolve) => ws.on('error', () => resolve()));
  });

  it('records a room visit on connect', async () => {
    const { b, room } = await setup();
    await join(room.id, b.id);
    const recent = (await app.inject({ method: 'GET', url: `/api/users/${b.id}/recent-rooms` })).json<RoomDto[]>();
    expect(recent.map((r) => r.id)).toEqual([room.id]);
  });

  it('delivers REST card events to connected clients', async () => {
    const { a, b, room } = await setup();
    const { c: cb } = await join(room.id, b.id);
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/cards`,
      headers: { 'x-user-id': a.id },
      payload: { type: 'good', text: 'hello' },
    });
    expect(res.statusCode).toBe(201);
    const msg = await cb.next('card_created');
    expect(msg.card.text).toBe('hello');
  });

  it('propagates profile updates to rooms and later welcomes', async () => {
    const { a, b, room } = await setup();
    await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/users/${a.id}`,
      headers: { 'x-user-id': a.id },
      payload: { name: 'Анна' },
    });
    expect(res.statusCode).toBe(200);
    const upd = await cb.next('user_updated');
    expect(upd.user).toMatchObject({ id: a.id, name: 'Анна' });
    const c = await mkUser('Вика');
    const { welcome } = await join(room.id, c.id);
    expect(welcome.participants.find((p) => p.user.id === a.id)?.user.name).toBe('Анна');
  });

  const post = (roomId: string, as: string, path: string, payload?: unknown) =>
    app.inject({ method: 'POST', url: `/api/rooms/${roomId}${path}`, headers: { 'x-user-id': as }, payload: payload as object });
  const del = (roomId: string, as: string, path: string) =>
    app.inject({ method: 'DELETE', url: `/api/rooms/${roomId}${path}`, headers: { 'x-user-id': as } });

  it('welcome carries the current admins', async () => {
    const { a, b, room } = await setup();
    const c = await mkUser('Вика');
    const { welcome: w0 } = await join(room.id, a.id);
    expect(w0.adminIds).toEqual([a.id]);
    await join(room.id, b.id);
    expect((await post(room.id, a.id, '/admin', { userId: b.id })).statusCode).toBe(204);
    const { welcome: wc } = await join(room.id, c.id);
    expect(wc.adminIds).toEqual([a.id, b.id]);
    const { welcome: wa } = await join(room.id, a.id);
    expect(wa.adminIds).toEqual([a.id, b.id]);
  });

  it('granting twice keeps one entry and both stay admins', async () => {
    const { a, b, room } = await setup();
    await join(room.id, a.id);
    await join(room.id, b.id);
    const [r1, r2] = await Promise.all([
      post(room.id, a.id, '/admin', { userId: b.id }),
      post(room.id, a.id, '/admin', { userId: b.id }),
    ]);
    expect([r1.statusCode, r2.statusCode]).toEqual([204, 204]);
    expect(hub.adminsOf(room.id)).toEqual([a.id, b.id]);
    const rows = await app.deps.db.select().from(roomAdmins).where(eq(roomAdmins.roomId, room.id));
    expect(rows.map((r) => r.userId).sort()).toEqual([a.id, b.id].sort());
  });

  it('a join does not overwrite admins already known to the hub', async () => {
    const { a, b, room } = await setup();
    hub.loadAdmins(room.id, [a.id, b.id]); // a grant committed after this join read the DB
    const { welcome } = await join(room.id, b.id);
    expect(welcome.adminIds).toEqual([a.id, b.id]);
  });

  it('a banned join records no room visit', async () => {
    const { a, b, room } = await setup();
    await join(room.id, a.id);
    await join(room.id, b.id);
    await post(room.id, a.id, '/bans', { userId: b.id });
    await app.deps.db.delete(roomVisits).where(eq(roomVisits.userId, b.id));
    const cb2 = open(room.id, b.id);
    expect((await cb2.closed).code).toBe(4403);
    const rows = await app.deps.db.select().from(roomVisits).where(eq(roomVisits.userId, b.id));
    expect(rows).toEqual([]);
  });

  it('only an admin can grant admin rights', async () => {
    const { a, b, room } = await setup();
    const c = await mkUser('Вика');
    await join(room.id, a.id);
    await join(room.id, b.id);
    const res = await post(room.id, b.id, '/admin', { userId: a.id });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'Только админ комнаты' });
    expect((await post(room.id, a.id, '/admin', { userId: c.id })).statusCode).toBe(400);
    expect((await post(room.id, a.id, '/admin', { userId: a.id })).statusCode).toBe(400);
  });

  it('admins_changed is broadcast, the granter stays admin, the new admin gets bans and can ban', async () => {
    const { a, b, room } = await setup();
    const c = await mkUser('Вика');
    const { c: ca } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    await join(room.id, c.id);
    await post(room.id, a.id, '/admin', { userId: b.id });
    expect((await ca.next('admins_changed')).adminIds).toEqual([a.id, b.id]);
    expect((await cb.next('admins_changed')).adminIds).toEqual([a.id, b.id]);
    expect(cb.all('bans_changed')).toEqual([{ t: 'bans_changed', bans: [] }]); // sent just before admins_changed
    expect((await post(room.id, b.id, '/bans', { userId: c.id })).statusCode).toBe(201);
    await ca.next('bans_changed', (m) => m.bans.length === 1);
    await cb.next('bans_changed', (m) => m.bans.length === 1);
    expect((await del(room.id, a.id, `/bans/${c.id}`)).statusCode).toBe(204);
  });

  it('an admin cannot ban another admin', async () => {
    const { a, b, room } = await setup();
    await join(room.id, a.id);
    await join(room.id, b.id);
    await post(room.id, a.id, '/admin', { userId: b.id });
    const res = await post(room.id, a.id, '/bans', { userId: b.id });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'Нельзя удалить админа' });
    expect(hub.bannedUntil(room.id, b.id)).toBeNull();
  });

  it('ban frees the seat at once', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    const { c: cb, welcome } = await join(room.id, b.id);
    const seatId = welcome.self.seatId!;
    const res = await post(room.id, a.id, '/bans', { userId: b.id });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ userId: b.id, name: 'Боря' });
    await ca.next('seat_changed', (m) => m.seatId === seatId && m.userId === null);
    await ca.next('participant_left', (m) => m.userId === b.id);
    expect((await cb.closed).code).toBe(4403);
    const bans = await ca.next('bans_changed');
    expect(bans.bans.map((x) => x.userId)).toEqual([b.id]);
  });

  it('rejects a banned user before welcome, carrying the reason', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    await join(room.id, b.id);
    await ca.next('participant_joined', (m) => m.participant.user.id === b.id);
    await post(room.id, a.id, '/bans', { userId: b.id });
    const joinedBefore = ca.all('participant_joined').length;
    const cb2 = open(room.id, b.id);
    let reason = '';
    cb2.ws.on('close', (_code, r) => (reason = String(r)));
    expect((await cb2.closed).code).toBe(4403);
    expect(reason).toMatch(/^banned:\d{4}-\d{2}-\d{2}T/);
    expect(cb2.all('welcome')).toHaveLength(0);
    await sleep(50);
    expect(ca.all('participant_joined')).toHaveLength(joinedBefore);
  });

  it('unban lets the user back in', async () => {
    const { a, b, room } = await setup();
    await join(room.id, a.id);
    await join(room.id, b.id);
    await post(room.id, a.id, '/bans', { userId: b.id });
    expect((await del(room.id, a.id, `/bans/${b.id}`)).statusCode).toBe(204);
    expect((await del(room.id, a.id, `/bans/${b.id}`)).statusCode).toBe(404);
    const { welcome } = await join(room.id, b.id);
    expect(welcome.self.user.id).toBe(b.id);
  });

  it('welcome lists bans for the admin only', async () => {
    const { a, b, room } = await setup();
    const c = await mkUser('Вика');
    await join(room.id, a.id);
    await join(room.id, b.id);
    await post(room.id, a.id, '/bans', { userId: b.id });
    const { welcome: wc } = await join(room.id, c.id);
    expect(wc.bans).toEqual([]);
    const { welcome: wa } = await join(room.id, a.id);
    expect(wa.bans.map((x) => x.userId)).toEqual([b.id]);
  });

  it('banned user cannot create, edit or delete cards in that room', async () => {
    const { a, b, room } = await setup();
    await join(room.id, a.id);
    await join(room.id, b.id);
    const card = (
      await app.inject({
        method: 'POST',
        url: `/api/rooms/${room.id}/cards`,
        headers: { 'x-user-id': a.id },
        payload: { type: 'good', text: 'x' },
      })
    ).json<{ id: string }>();
    await post(room.id, a.id, '/bans', { userId: b.id });
    const h = { 'x-user-id': b.id };
    const results = await Promise.all([
      app.inject({ method: 'POST', url: `/api/rooms/${room.id}/cards`, headers: h, payload: { type: 'good', text: 'y' } }),
      app.inject({ method: 'PATCH', url: `/api/cards/${card.id}`, headers: h, payload: { text: 'z' } }),
      app.inject({ method: 'DELETE', url: `/api/cards/${card.id}`, headers: h }),
    ]);
    for (const r of results) {
      expect(r.statusCode).toBe(403);
      expect(r.json()).toEqual({ error: 'Вы удалены из комнаты' });
    }
  });

  it('admin cannot ban self; non-admin cannot ban', async () => {
    const { a, b, room } = await setup();
    const c = await mkUser('Вика');
    await join(room.id, a.id);
    await join(room.id, b.id);
    expect((await post(room.id, a.id, '/bans', { userId: a.id })).statusCode).toBe(400);
    expect((await post(room.id, b.id, '/bans', { userId: a.id })).statusCode).toBe(403);
    expect((await post(room.id, a.id, '/bans', { userId: c.id })).statusCode).toBe(404);
  });

  it('ignores garbage messages and keeps the connection alive', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    ca.send('{oops');
    ca.send({ t: 'nope' });
    ca.send({ t: 'stand' });
    ca.send({ t: 'transform', pos: [3, 3], yaw: 0, pitch: 0 });
    const tr = await cb.next('transforms', (m) => m.items.some((i) => i[0] === a.id));
    expect(tr.items.find((i) => i[0] === a.id)?.slice(1, 3)).toEqual([3, 3]);
    expect(ca.ws.readyState).toBe(WebSocket.OPEN);
  });
});

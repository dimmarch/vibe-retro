import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import { SEATS, type RoomDto, type ServerMessage, type UserDto } from '@campfire/shared';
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

describe('websocket hub', () => {
  let app: FastifyInstance;
  let hub: PresenceHub;
  let port: number;
  let clients: Client[];

  beforeEach(async () => {
    hub = new PresenceHub({ tickHz: 50, graceMs: 200 });
    ({ app } = await buildTestApp({}, { broadcaster: hub, onUserUpdated: (u) => hub.onUserUpdated(u) }));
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
    expect(welcome.seats[welcome.self.seatId!]).toBe(a.id);

    const { welcome: wb } = await join(room.id, b.id);
    expect(wb.participants.map((p) => p.user.id).sort()).toEqual([a.id, b.id].sort());
    const joined = await ca.next('participant_joined');
    expect(joined.participant.user.id).toBe(b.id);
    const seat = await ca.next('seat_changed', (m) => m.userId === b.id);
    expect(seat.seatId).toBe(wb.self.seatId);
  });

  it('relays transforms to others but not back to the author', async () => {
    const { a, b, room } = await setup();
    const { c: ca } = await join(room.id, a.id);
    const { c: cb } = await join(room.id, b.id);
    ca.send({ t: 'stand' });
    ca.send({ t: 'transform', pos: [1, 2], yaw: 0.5, pitch: 0.1 });
    const tr = await cb.next('transforms', (m) => m.items.some((i) => i[0] === a.id));
    expect(tr.items.find((i) => i[0] === a.id)).toEqual([a.id, 1, 2, 0.5, 0.1]);
    await sleep(100);
    expect(ca.all('transforms').flatMap((m) => m.items).some((i) => i[0] === a.id)).toBe(false);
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
    for (let i = 0; i < SEATS.length - 2; i++) await join(room.id, (await mkUser(`Гость${i}`)).id);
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
    expect((await open('ZZZZZZZZ', a.id).closed).code).toBe(4404);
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

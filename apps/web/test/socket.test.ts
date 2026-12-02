import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerMessage } from '@campfire/shared';
import { RoomSocket, type SocketStatus } from '../src/net/socket';

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static readonly OPEN = 1;
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number; reason?: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  // test helpers
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(m: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  drop(code: number, reason = '') {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

const last = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;

function make(onBanned?: (until: string | null) => void) {
  const messages: ServerMessage[] = [];
  const statuses: SocketStatus[] = [];
  const socket = new RoomSocket({
    url: 'ws://host/ws?room=r&user=u',
    onMessage: (m) => messages.push(m),
    onStatus: (s) => statuses.push(s),
    onBanned,
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
  });
  return { socket, messages, statuses };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeWebSocket.instances = [];
});
afterEach(() => vi.useRealTimers());

describe('RoomSocket', () => {
  it('connects, reports status and parses messages', () => {
    const { socket, messages, statuses } = make();
    socket.connect();
    expect(last().url).toBe('ws://host/ws?room=r&user=u');
    expect(statuses).toEqual(['connecting']);
    last().open();
    expect(statuses).toEqual(['connecting', 'open']);
    last().receive({ t: 'card_deleted', cardId: 'c1' });
    expect(messages).toEqual([{ t: 'card_deleted', cardId: 'c1' }]);
  });

  it('sends JSON only while open, and says whether it did', () => {
    const { socket } = make();
    socket.connect();
    expect(socket.send({ t: 'stand' })).toBe(false);
    expect(last().sent).toEqual([]);
    last().open();
    expect(socket.send({ t: 'sit', seatId: 'L0S0' })).toBe(true);
    expect(last().sent).toEqual(['{"t":"sit","seatId":"L0S0"}']);
  });

  it('reconnects with backoff 500 ms, then 1000 ms after abnormal closes', () => {
    const { socket, statuses } = make();
    socket.connect();
    last().drop(1006);
    expect(statuses.at(-1)).toBe('connecting');
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(499);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);

    last().drop(1006);
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  it('caps the backoff at 8 s and resets it after a successful open', () => {
    const { socket } = make();
    socket.connect();
    for (const delay of [500, 1000, 2000, 4000, 8000, 8000]) {
      last().drop(1006);
      const n = FakeWebSocket.instances.length;
      vi.advanceTimersByTime(delay - 1);
      expect(FakeWebSocket.instances).toHaveLength(n);
      vi.advanceTimersByTime(1);
      expect(FakeWebSocket.instances).toHaveLength(n + 1);
    }
    last().open();
    last().drop(1006);
    const n = FakeWebSocket.instances.length;
    vi.advanceTimersByTime(500);
    expect(FakeWebSocket.instances).toHaveLength(n + 1);
  });

  it('does not reconnect after close 4001 and reports replaced', () => {
    const { socket, statuses } = make();
    socket.connect();
    last().open();
    last().drop(4001);
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(statuses.at(-1)).toBe('replaced');
  });

  it('does not reconnect after a replaced message, even if the close code is generic', () => {
    const { socket, messages, statuses } = make();
    socket.connect();
    last().open();
    last().receive({ t: 'replaced' });
    expect(messages).toEqual([{ t: 'replaced' }]);
    last().drop(1005);
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(statuses.at(-1)).toBe('replaced');
  });

  it('does not reconnect after close 4404 and reports not_found', () => {
    const { socket, statuses } = make();
    socket.connect();
    last().drop(4404);
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(statuses.at(-1)).toBe('not_found');
  });

  it('close() stops reconnecting', () => {
    const { socket, statuses } = make();
    socket.connect();
    last().drop(1006);
    socket.close();
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(statuses.at(-1)).toBe('closed');
  });

  it('connect() after replaced opens a fresh connection ("return here")', () => {
    const { socket, statuses } = make();
    socket.connect();
    last().open();
    last().drop(4001);
    socket.connect();
    expect(FakeWebSocket.instances).toHaveLength(2);
    last().open();
    expect(statuses.at(-1)).toBe('open');
  });

  it('close 4403 reports banned with the until from the reason and does not reconnect', () => {
    const until = vi.fn();
    const { socket, statuses } = make(until);
    socket.connect();
    last().open();
    last().drop(4403, 'banned:2026-12-01T10:10:00.000Z');
    expect(statuses[statuses.length - 1]).toBe('banned');
    expect(until).toHaveBeenCalledWith('2026-12-01T10:10:00.000Z');
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    socket.connect();
    expect(FakeWebSocket.instances).toHaveLength(2);
  });
});

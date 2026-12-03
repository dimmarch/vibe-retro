import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEATS, type CardDto, type ParticipantDto, type ServerMessage } from '@campfire/shared';
import { RoomSession } from '../src/net/session';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';
import { useDrunk } from '../src/state/drunk';

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(m: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}
const last = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;

const outfit = { top: 'tshirt', topColor: 'red', bottom: 'pants', bottomColor: 'blue' } as const;
const self = (over: Partial<ParticipantDto> = {}): ParticipantDto => ({
  user: { id: 'a', name: 'A', avatar: { kind: 'preset', ref: 'p1' }, outfit },
  seatId: null,
  pos: [7, 7],
  yaw: 0,
  pitch: 0,
  connected: true,
  held: null,
  roast: { level: 0, burnLeftMs: null },
  ...over,
});
const welcome = (p: ParticipantDto): ServerMessage => ({
  t: 'welcome',
  self: p,
  participants: [p],
  seats: p.seatId ? { [p.seatId]: p.user.id } : {},
  adminIds: [p.user.id],
  bans: [],
  voting: false,
  sortByVotes: false,
  pins: null,
  settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false },
  myVotes: {},
  inventory: { beerSips: null, log: false },
  fire: { level: 1, extraMs: 0 },
});
const card = (id: string): CardDto => ({
  id,
  roomId: 'r',
  type: 'good',
  text: id,
  author: { id: 'a', name: 'A', avatar: { kind: 'preset', ref: 'p1' } },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  stackId: null,
  stackPos: null,
  votes: 0,
  votesRev: 0,
});

function make(listCards = vi.fn(async () => [] as CardDto[])) {
  const session = new RoomSession({
    url: 'ws://h/ws',
    roomId: 'r',
    listCards,
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
  });
  session.start();
  last().open();
  return { session, listCards };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeWebSocket.instances = [];
  useRoom.getState().reset();
});
afterEach(() => vi.useRealTimers());

describe('RoomSession', () => {
  it('sends take, sip and feed_fire, and marks our own sip locally', () => {
    const { session } = make();
    last().receive(welcome(self()));
    session.take('log');
    session.sip();
    session.feedFire();
    expect(last().sent).toEqual([{ t: 'take', item: 'log' }, { t: 'sip' }, { t: 'feed_fire' }]);
    expect(useRoom.getState().sipAt['a']).toBeGreaterThan(-Infinity);
  });

  it('sends roast', () => {
    const { session } = make();
    last().receive(welcome(self()));
    session.roast();
    expect(last().sent).toEqual([{ t: 'roast' }]);
  });

  it('take marks a pending take so the item goes straight into the hand', () => {
    const { session } = make();
    last().receive(welcome(self()));
    session.take('beer');
    expect(useRoom.getState().pendingTake).toBe('beer');
    last().receive({ t: 'inventory', inventory: { beerSips: 3, log: false } });
    expect(useUi.getState().heldSlot).toBe(1);
  });

  it('a take while the socket is down leaves nothing pending', () => {
    const { session } = make();
    last().receive(welcome(self()));
    last().drop(1006);
    session.take('beer');
    expect(useRoom.getState().pendingTake).toBeNull();
  });

  it('a sip while the socket is down is neither animated nor drunk (it never reaches the server)', () => {
    const { session } = make();
    last().receive(welcome(self()));
    last().drop(1006);
    session.sip();
    expect(useRoom.getState().sipAt['a']).toBeUndefined();
    expect(useDrunk.getState().drunk.level).toBe(0);
  });

  it('re-sends the last local transform on a welcome after reconnect (standing)', async () => {
    const { session } = make();
    last().receive(welcome(self()));
    expect(last().sent).toEqual([]); // nothing to re-send yet
    session.sendTransform([1, 2], 0.5, 0.1, null);

    last().drop(1006);
    session.sendTransform([3, 4], 0.7, 0.2, null); // dropped: the socket is down
    vi.advanceTimersByTime(500);
    last().open();
    // The server forgot us and spawned us elsewhere.
    last().receive(welcome(self({ pos: [9, 9] })));
    expect(last().sent).toEqual([{ t: 'transform', pos: [3, 4], yaw: 0.7, pitch: 0.2, held: null }]);
  });

  it('re-sends yaw/pitch with the seat position when the welcome has us seated', () => {
    const { session } = make();
    session.sendTransform([1, 2], 0.5, 0.1, null);
    const seat = SEATS[4]!;
    last().receive(welcome(self({ seatId: seat.id, pos: seat.pos })));
    expect(last().sent.at(-1)).toEqual({ t: 'transform', pos: seat.pos, yaw: 0.5, pitch: 0.1, held: null });
  });

  it('re-fetches cards on every welcome and merges them', async () => {
    const listCards = vi.fn(async () => [card('c1')]);
    make(listCards);
    last().receive(welcome(self()));
    await vi.runAllTimersAsync();
    expect(Object.keys(useRoom.getState().cards)).toEqual(['c1']);

    last().drop(1006);
    vi.advanceTimersByTime(500);
    last().open();
    listCards.mockResolvedValueOnce([card('c1'), card('c2')]);
    last().receive(welcome(self()));
    await vi.runAllTimersAsync();
    expect(listCards).toHaveBeenCalledTimes(2);
    expect(Object.keys(useRoom.getState().cards).sort()).toEqual(['c1', 'c2']);
  });

  it('ignores a slower, superseded card fetch', async () => {
    let resolveFirst: (c: CardDto[]) => void = () => {};
    const listCards = vi
      .fn<(roomId: string) => Promise<CardDto[]>>()
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce([card('c2')]);
    make(listCards);
    last().receive(welcome(self()));
    last().receive(welcome(self()));
    await vi.runAllTimersAsync();
    resolveFirst([card('c1')]);
    await vi.runAllTimersAsync();
    expect(Object.keys(useRoom.getState().cards)).toEqual(['c2']);
  });

  it('shows a toast when a sit is rejected', () => {
    make();
    last().receive({ t: 'sit_rejected', seatId: 'L0S0', reason: 'taken' });
    expect(useUi.getState().toast?.text).toBe('Место уже занято');
  });

  it('sends sit_auto', () => {
    const { session } = make();
    session.sitAuto();
    expect(last().sent.at(-1)).toEqual({ t: 'sit_auto' });
  });

  it('shows "Все места заняты" when the room is full', () => {
    make();
    last().receive({ t: 'sit_rejected', reason: 'full' });
    expect(useUi.getState().toast?.text).toBe('Все места заняты');
  });

  it('sendTransform sends held and the reconnect re-send keeps the last held', () => {
    const { session } = make();
    last().receive(welcome(self()));
    session.sendTransform([1, 2], 0.5, 0.1, 'pin');
    expect(last().sent.at(-1)).toEqual({ t: 'transform', pos: [1, 2], yaw: 0.5, pitch: 0.1, held: 'pin' });
    last().drop(1006);
    vi.advanceTimersByTime(500);
    last().open();
    last().receive(welcome(self()));
    expect(last().sent).toEqual([{ t: 'transform', pos: [1, 2], yaw: 0.5, pitch: 0.1, held: 'pin' }]);
  });
});

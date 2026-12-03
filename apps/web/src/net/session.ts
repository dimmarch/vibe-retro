import { SEATS, type CardDto, type Held, type ServerMessage } from '@campfire/shared';
import { useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { useDrunk } from '../state/drunk';
import { RoomSocket } from './socket';

type LocalTransform = { pos: [number, number]; yaw: number; pitch: number; held: Held };

type Options = {
  url: string;
  roomId: string;
  listCards(roomId: string): Promise<CardDto[]>;
  WebSocketImpl?: typeof WebSocket;
};

/**
 * One user's realtime session in a room: the socket feeding `useRoom`, plus what has to happen on every
 * `welcome` (first connect and each reconnect):
 * - re-send the last local transform: sends are dropped while the socket is down, and a server that
 *   lost our presence (restart, grace expired) would otherwise keep its fresh spawn point;
 * - re-fetch the cards (events missed while disconnected) and merge them into the store.
 */
export class RoomSession {
  private readonly socket: RoomSocket;
  private last: LocalTransform | null = null;
  private fetchGen = 0;
  private stopped = false;

  constructor(private readonly opts: Options) {
    this.socket = new RoomSocket({
      url: opts.url,
      onMessage: (m) => this.onMessage(m),
      onStatus: (s) => useRoom.getState().setConnection(s),
      onBanned: (until) => useRoom.getState().setBanned(until),
      WebSocketImpl: opts.WebSocketImpl,
    });
  }

  start(): void {
    this.stopped = false;
    this.socket.connect();
  }

  stop(): void {
    this.stopped = true;
    this.socket.close();
  }

  /** Resume after another tab took the connection over. */
  reconnect(): void {
    this.socket.connect();
  }

  sendTransform(pos: [number, number], yaw: number, pitch: number, held: Held): void {
    this.last = { pos: [pos[0], pos[1]], yaw, pitch, held };
    this.socket.send({ t: 'transform', pos, yaw, pitch, held });
  }

  sitAuto(): void {
    this.socket.send({ t: 'sit_auto' });
  }

  sit(seatId: string): void {
    this.socket.send({ t: 'sit', seatId });
  }

  stand(): void {
    this.socket.send({ t: 'stand' });
  }

  /** The taken item goes straight into the hand once the server's inventory confirms it (see `pendingTake`). */
  take(item: 'beer' | 'log'): void {
    if (this.socket.send({ t: 'take', item })) useRoom.getState().beginTake(item);
  }

  /** Animated and counted locally only when it actually goes out: a sip dropped by a down socket never happened. */
  sip(): void {
    if (!this.socket.send({ t: 'sip' })) return;
    useRoom.setState((s) => ({ sipAt: { ...s.sipAt, ...(s.selfId ? { [s.selfId]: performance.now() } : {}) } }));
    useDrunk.getState().sip();
  }

  feedFire(): void {
    this.socket.send({ t: 'feed_fire' });
  }

  /** The stick goes into the fire once the server's `roast` echo arrives (for everyone alike). */
  roast(): void {
    this.socket.send({ t: 'roast' });
  }

  private onMessage(m: ServerMessage): void {
    useRoom.getState().apply(m);
    if (m.t === 'sit_rejected') {
      const text =
        m.reason === 'taken' ? 'Место уже занято' : m.reason === 'full' ? 'Все места заняты' : 'Подойди ближе к месту';
      useUi.getState().showToast(text);
    }
    if (m.t === 'welcome') {
      this.resendTransform(m.self.seatId);
      void this.refetchCards();
    }
  }

  private resendTransform(seatId: string | null): void {
    const last = this.last;
    if (!last) return;
    // Seated: the server pins us to the seat and only takes yaw/pitch.
    const seat = seatId ? SEATS.find((s) => s.id === seatId) : undefined;
    const pos: [number, number] = seat ? [seat.pos[0], seat.pos[1]] : last.pos;
    this.socket.send({ t: 'transform', pos, yaw: last.yaw, pitch: last.pitch, held: last.held });
  }

  private async refetchCards(): Promise<void> {
    const gen = ++this.fetchGen;
    useRoom.getState().beginCardsFetch();
    try {
      const cards = await this.opts.listCards(this.opts.roomId);
      // A newer fetch (another welcome) supersedes this one.
      if (!this.stopped && gen === this.fetchGen) useRoom.getState().setCards(cards);
    } catch {
      // Keep what we have; the next welcome retries.
    }
  }
}

import type { ServerMessage, UserDto } from '@campfire/shared';
import type { Broadcaster } from '../app';
import { RoomPresence } from './presence';

/** One live socket as the hub sees it; the transport (ws.ts) supplies `send`. */
export type HubConn = {
  connId: string;
  userId: string;
  send(msg: ServerMessage): void;
  close(code: number): void;
};

export type PresenceHubOptions = {
  tickHz: number;
  graceMs: number;
  rng?: () => number;
  now?: () => number;
};

export class PresenceHub implements Broadcaster {
  private readonly rooms = new Map<string, RoomPresence>();
  private readonly conns = new Map<string, Map<string, HubConn>>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly opts: PresenceHubOptions) {}

  /** Presence for a room, created lazily. */
  room(roomId: string): RoomPresence {
    let room = this.rooms.get(roomId);
    if (!room) {
      room = new RoomPresence({ rng: this.opts.rng, now: this.opts.now });
      this.rooms.set(roomId, room);
    }
    return room;
  }

  addConn(roomId: string, conn: HubConn): void {
    let room = this.conns.get(roomId);
    if (!room) {
      room = new Map();
      this.conns.set(roomId, room);
    }
    room.set(conn.connId, conn);
  }

  getConn(roomId: string, connId: string): HubConn | undefined {
    return this.conns.get(roomId)?.get(connId);
  }

  removeConn(roomId: string, connId: string): void {
    const room = this.conns.get(roomId);
    room?.delete(connId);
    if (room?.size === 0) this.conns.delete(roomId);
  }

  broadcast(roomId: string, msg: ServerMessage): void {
    for (const c of this.conns.get(roomId)?.values() ?? []) c.send(msg);
  }

  /** Sends to every connection in the room except those of `exceptUserId`. */
  broadcastOthers(roomId: string, exceptUserId: string, msg: ServerMessage): void {
    for (const c of this.conns.get(roomId)?.values() ?? []) {
      if (c.userId !== exceptUserId) c.send(msg);
    }
  }

  onUserUpdated(user: UserDto): void {
    for (const [roomId, room] of this.rooms) {
      if (room.updateUser(user)) this.broadcast(roomId, { t: 'user_updated', user });
    }
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 1000 / this.opts.tickHz);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  tick(): void {
    for (const [roomId, room] of this.rooms) {
      const items = room.takeDirtyTransforms();
      if (items.length > 0) {
        for (const c of this.conns.get(roomId)?.values() ?? []) {
          const own = items.filter((i) => i[0] !== c.userId);
          if (own.length > 0) c.send({ t: 'transforms', items: own });
        }
      }

      const seatOf = new Map<string, string>();
      for (const [seatId, userId] of Object.entries(room.snapshot().seats)) {
        if (userId) seatOf.set(userId, seatId);
      }
      for (const userId of room.expire(this.opts.graceMs)) {
        const seatId = seatOf.get(userId);
        if (seatId) this.broadcast(roomId, { t: 'seat_changed', seatId, userId: null });
        this.broadcast(roomId, { t: 'participant_left', userId });
      }

      if (room.size === 0 && !this.conns.has(roomId)) this.rooms.delete(roomId);
    }
  }
}

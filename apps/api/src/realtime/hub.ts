import { BAN_MS, CLOSE_BANNED, type BanDto, type ServerMessage, type UserDto } from '@campfire/shared';
import type { Broadcaster, Moderator } from '../app';
import { RoomPresence } from './presence';

/** One live socket as the hub sees it; the transport (ws.ts) supplies `send`. */
export type HubConn = {
  connId: string;
  userId: string;
  send(msg: ServerMessage): void;
  close(code: number, reason?: string): void;
};

export type PresenceHubOptions = {
  tickHz: number;
  graceMs: number;
  rng?: () => number;
  now?: () => number;
};

export class PresenceHub implements Broadcaster, Moderator {
  private readonly rooms = new Map<string, RoomPresence>();
  private readonly conns = new Map<string, Map<string, HubConn>>();
  private readonly admins = new Map<string, string>();
  /** Bans live apart from RoomPresence so they outlive an emptied (and deleted) room. */
  private readonly banned = new Map<string, Map<string, { until: number; name: string }>>();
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

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  sendToUser(roomId: string, userId: string, msg: ServerMessage): void {
    for (const c of this.conns.get(roomId)?.values() ?? []) {
      if (c.userId === userId) c.send(msg);
    }
  }

  private sendBansToAdmin(roomId: string): void {
    const adminId = this.admins.get(roomId);
    if (adminId) this.sendToUser(roomId, adminId, { t: 'bans_changed', bans: this.bans(roomId) });
  }

  adminOf(roomId: string): string | undefined {
    return this.admins.get(roomId);
  }

  setAdmin(roomId: string, adminId: string): void {
    const prev = this.admins.get(roomId);
    this.admins.set(roomId, adminId);
    if (prev === undefined || prev === adminId) return;
    this.sendToUser(roomId, prev, { t: 'bans_changed', bans: [] });
    this.sendBansToAdmin(roomId);
  }

  isOnline(roomId: string, userId: string): boolean {
    return this.rooms.get(roomId)?.get(userId)?.connected ?? false;
  }

  isPresent(roomId: string, userId: string): boolean {
    return this.rooms.get(roomId)?.has(userId) ?? false;
  }

  ban(roomId: string, userId: string): BanDto | null {
    const room = this.rooms.get(roomId);
    const participant = room?.get(userId);
    if (!room || !participant) return null;
    const until = this.now() + BAN_MS;
    const iso = new Date(until).toISOString();
    const name = participant.user.name;
    let roomBans = this.banned.get(roomId);
    if (!roomBans) {
      roomBans = new Map();
      this.banned.set(roomId, roomBans);
    }
    roomBans.set(userId, { until, name });

    const conns = this.conns.get(roomId);
    if (conns) {
      for (const [connId, c] of [...conns]) {
        if (c.userId !== userId) continue;
        conns.delete(connId);
        c.close(CLOSE_BANNED, 'banned:' + iso);
      }
      if (conns.size === 0) this.conns.delete(roomId);
    }

    const removed = room.remove(userId);
    if (removed?.seatId) this.broadcast(roomId, { t: 'seat_changed', seatId: removed.seatId, userId: null });
    this.broadcast(roomId, { t: 'participant_left', userId });
    this.sendBansToAdmin(roomId);
    return { userId, name, until: iso };
  }

  unban(roomId: string, userId: string): boolean {
    const roomBans = this.banned.get(roomId);
    if (!roomBans?.delete(userId)) return false;
    if (roomBans.size === 0) this.banned.delete(roomId);
    this.sendBansToAdmin(roomId);
    return true;
  }

  bannedUntil(roomId: string, userId: string): number | null {
    const b = this.banned.get(roomId)?.get(userId);
    return b && b.until > this.now() ? b.until : null;
  }

  bans(roomId: string): BanDto[] {
    const now = this.now();
    const out: BanDto[] = [];
    for (const [userId, b] of this.banned.get(roomId) ?? []) {
      if (b.until > now) out.push({ userId, name: b.name, until: new Date(b.until).toISOString() });
    }
    return out;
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
    const now = this.now();
    for (const [roomId, roomBans] of this.banned) {
      let dropped = false;
      for (const [userId, b] of roomBans) {
        if (b.until <= now) {
          roomBans.delete(userId);
          dropped = true;
        }
      }
      if (roomBans.size === 0) this.banned.delete(roomId);
      if (dropped) this.sendBansToAdmin(roomId);
    }

    for (const [roomId, room] of this.rooms) {
      const items = room.takeDirtyTransforms();
      if (items.length > 0) {
        for (const c of this.conns.get(roomId)?.values() ?? []) {
          const own = items.filter((i) => i[0] !== c.userId);
          if (own.length > 0) c.send({ t: 'transforms', items: own });
        }
      }

      const settled = room.settleFire();
      if (settled) this.broadcast(roomId, { t: 'fire', fire: settled, flare: false });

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

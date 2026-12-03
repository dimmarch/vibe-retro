import { BAN_MS, CLOSE_BANNED, NO_ROAST, type BanDto, type ServerMessage, type UserDto } from '@campfire/shared';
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
  /** Admins per room, in grant order; loaded from the DB on the first join (see ws.ts). */
  private readonly admins = new Map<string, Set<string>>();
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

  private sendBansToAdmins(roomId: string): void {
    const bans = this.bans(roomId);
    for (const id of this.admins.get(roomId) ?? []) this.sendToUser(roomId, id, { t: 'bans_changed', bans });
  }

  adminsOf(roomId: string): string[] | undefined {
    const set = this.admins.get(roomId);
    return set ? [...set] : undefined;
  }

  isAdmin(roomId: string, userId: string): boolean {
    return this.admins.get(roomId)?.has(userId) ?? false;
  }

  /** Seeds the room's admins from the DB; ignored once loaded (the cache may already hold newer grants). */
  loadAdmins(roomId: string, ids: string[]): void {
    if (!this.admins.has(roomId)) this.admins.set(roomId, new Set(ids));
  }

  addAdmin(roomId: string, userId: string): void {
    const set = this.admins.get(roomId);
    if (!set || set.has(userId)) return;
    set.add(userId);
    this.sendToUser(roomId, userId, { t: 'bans_changed', bans: this.bans(roomId) });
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
    this.sendBansToAdmins(roomId);
    return { userId, name, until: iso };
  }

  unban(roomId: string, userId: string): boolean {
    const roomBans = this.banned.get(roomId);
    if (!roomBans?.delete(userId)) return false;
    if (roomBans.size === 0) this.banned.delete(roomId);
    this.sendBansToAdmins(roomId);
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
      if (dropped) this.sendBansToAdmins(roomId);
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
      for (const userId of room.settleRoasts()) this.broadcast(roomId, { t: 'roast', userId, roast: NO_ROAST, anim: false });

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

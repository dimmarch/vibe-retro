import { SCENE, SEATS, type Held, type ParticipantDto, type UserDto } from '@campfire/shared';
import { allocateSeat, standingSpawn } from './seating';

type Entry = {
  user: UserDto;
  seatId: string | null;
  pos: [number, number];
  yaw: number;
  pitch: number;
  held: Held;
  connId: string;
  connected: boolean;
  disconnectedAt: number | null;
};

export type SitResult = { ok: true } | { ok: false; reason: 'taken' | 'far' | 'unknown' };
export type SitAutoResult =
  | { ok: true; seatId: string; changed: boolean }
  | { ok: false; reason: 'full' | 'unknown' };
export type TransformTuple = [userId: string, x: number, z: number, yaw: number, pitch: number, held: 0 | 1];

const SIT_REACH = SCENE.interactDistance + 0.5;

export class RoomPresence {
  private readonly entries = new Map<string, Entry>();
  private readonly seatOwners = new Map<string, string>();
  private readonly dirty = new Set<string>();
  private readonly rng: () => number;
  private readonly now: () => number;

  constructor(opts: { rng?: () => number; now?: () => number } = {}) {
    this.rng = opts.rng ?? Math.random;
    this.now = opts.now ?? Date.now;
  }

  join(user: UserDto, connId: string) {
    const existing = this.entries.get(user.id);
    if (existing) {
      const replacedConnId = existing.connected ? existing.connId : null;
      existing.user = user;
      existing.connId = connId;
      existing.connected = true;
      existing.disconnectedAt = null;
      return { participant: this.dto(existing), isNew: false, replacedConnId };
    }
    const seatId = allocateSeat(new Set(this.seatOwners.keys()), this.rng);
    const seat = seatId ? SEATS.find((s) => s.id === seatId)! : null;
    const entry: Entry = {
      user,
      seatId,
      pos: seat ? [...seat.pos] : standingSpawn(this.rng),
      yaw: seat ? seat.yaw : 0,
      pitch: 0,
      held: null,
      connId,
      connected: true,
      disconnectedAt: null,
    };
    this.entries.set(user.id, entry);
    if (seatId) this.seatOwners.set(seatId, user.id);
    return { participant: this.dto(entry), isNew: true, replacedConnId: null as string | null };
  }

  /** Marks the participant offline (grace period starts); null if `connId` is no longer theirs. */
  disconnect(userId: string, connId: string): ParticipantDto | null {
    const e = this.entries.get(userId);
    if (!e || e.connId !== connId) return null;
    e.connected = false;
    e.disconnectedAt = this.now();
    return this.dto(e);
  }

  expire(graceMs: number): string[] {
    const removed: string[] = [];
    for (const [id, e] of this.entries) {
      if (!e.connected && e.disconnectedAt !== null && this.now() - e.disconnectedAt > graceMs) {
        if (e.seatId) this.seatOwners.delete(e.seatId);
        this.entries.delete(id);
        this.dirty.delete(id);
        removed.push(id);
      }
    }
    return removed;
  }

  /** Removes the participant immediately (no grace); null if not present. */
  remove(userId: string): { seatId: string | null } | null {
    const e = this.entries.get(userId);
    if (!e) return null;
    if (e.seatId) this.seatOwners.delete(e.seatId);
    this.entries.delete(userId);
    this.dirty.delete(userId);
    return { seatId: e.seatId };
  }

  get(userId: string): ParticipantDto | undefined {
    const e = this.entries.get(userId);
    return e ? this.dto(e) : undefined;
  }

  sit(userId: string, seatId: string): SitResult {
    const e = this.entries.get(userId);
    const seat = SEATS.find((s) => s.id === seatId);
    if (!e || !seat) return { ok: false, reason: 'unknown' };
    if (e.seatId === seatId) return { ok: true };
    if (this.seatOwners.has(seatId)) return { ok: false, reason: 'taken' };
    if (Math.hypot(e.pos[0] - seat.pos[0], e.pos[1] - seat.pos[1]) > SIT_REACH) {
      return { ok: false, reason: 'far' };
    }
    this.assignSeat(e, seat);
    return { ok: true };
  }

  /** Seats a standing user on the best free seat from anywhere (no reach check). */
  sitAuto(userId: string): SitAutoResult {
    const e = this.entries.get(userId);
    if (!e) return { ok: false, reason: 'unknown' };
    if (e.seatId) return { ok: true, seatId: e.seatId, changed: false };
    const seatId = allocateSeat(new Set(this.seatOwners.keys()), this.rng);
    if (!seatId) return { ok: false, reason: 'full' };
    this.assignSeat(e, SEATS.find((s) => s.id === seatId)!);
    return { ok: true, seatId, changed: true };
  }

  /** Frees the seat; pos stays at the seat until the client sends a transform. */
  stand(userId: string): string | null {
    const e = this.entries.get(userId);
    if (!e || !e.seatId) return null;
    const freed = e.seatId;
    this.seatOwners.delete(freed);
    e.seatId = null;
    return freed;
  }

  setTransform(userId: string, pos: [number, number], yaw: number, pitch: number, held: Held = null): void {
    const e = this.entries.get(userId);
    if (!e) return;
    if (!e.seatId) {
      const r = Math.hypot(pos[0], pos[1]);
      const k = r > SCENE.walkRadius ? SCENE.walkRadius / r : 1;
      e.pos = [pos[0] * k, pos[1] * k];
    }
    e.yaw = yaw;
    e.pitch = pitch;
    e.held = held;
    this.dirty.add(userId);
  }

  takeDirtyTransforms(): TransformTuple[] {
    const out: TransformTuple[] = [];
    for (const id of this.dirty) {
      const e = this.entries.get(id);
      if (e) out.push([id, e.pos[0], e.pos[1], e.yaw, e.pitch, e.held ? 1 : 0]);
    }
    this.dirty.clear();
    return out;
  }

  updateUser(user: UserDto): boolean {
    const e = this.entries.get(user.id);
    if (!e) return false;
    e.user = user;
    return true;
  }

  snapshot(): { participants: ParticipantDto[]; seats: Record<string, string | null> } {
    const seats: Record<string, string | null> = {};
    for (const s of SEATS) seats[s.id] = this.seatOwners.get(s.id) ?? null;
    return { participants: [...this.entries.values()].map((e) => this.dto(e)), seats };
  }

  has(userId: string): boolean {
    return this.entries.has(userId);
  }

  get size(): number {
    return this.entries.size;
  }

  private assignSeat(e: Entry, seat: (typeof SEATS)[number]): void {
    if (e.seatId) this.seatOwners.delete(e.seatId);
    e.seatId = seat.id;
    e.pos = [...seat.pos];
    e.yaw = seat.yaw;
    this.seatOwners.set(seat.id, e.user.id);
  }

  private dto(e: Entry): ParticipantDto {
    return {
      user: e.user,
      seatId: e.seatId,
      pos: [e.pos[0], e.pos[1]],
      yaw: e.yaw,
      pitch: e.pitch,
      connected: e.connected,
      held: e.held,
    };
  }
}

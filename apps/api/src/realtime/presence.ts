import {
  BOTTLE_SIPS,
  EMPTY_INVENTORY,
  FIRE,
  SCENE,
  SEATS,
  SIP_MIN_GAP_MS,
  ROAST_ANIM_MS,
  ROAST_BURN_MS,
  ROAST_MAX,
  feedFire,
  freshFire,
  heldCode,
  toFireDto,
  type FireDto,
  type FireState,
  type Held,
  type HeldCode,
  type Inventory,
  type ParticipantDto,
  type RoastDto,
  type RoastLevel,
  type UserDto,
} from '@campfire/shared';
import { allocateSeat, standingSpawn } from './seating';

type Entry = {
  user: UserDto;
  seatId: string | null;
  pos: [number, number];
  yaw: number;
  pitch: number;
  held: Held;
  inventory: Inventory;
  lastSipAt: number;
  roastLevel: RoastLevel;
  lastRoastAt: number;
  burnUntil: number | null;
  connId: string;
  connected: boolean;
  disconnectedAt: number | null;
};

export type SitResult = { ok: true } | { ok: false; reason: 'taken' | 'far' | 'unknown' };
export type SitAutoResult =
  | { ok: true; seatId: string; changed: boolean }
  | { ok: false; reason: 'full' | 'unknown' };
export type TransformTuple = [userId: string, x: number, z: number, yaw: number, pitch: number, held: HeldCode];

const SIT_REACH = SCENE.interactDistance + 0.5;

export class RoomPresence {
  private readonly entries = new Map<string, Entry>();
  private readonly seatOwners = new Map<string, string>();
  private readonly dirty = new Set<string>();
  private readonly rng: () => number;
  private readonly now: () => number;
  private fireState: FireState;

  constructor(opts: { rng?: () => number; now?: () => number } = {}) {
    this.rng = opts.rng ?? Math.random;
    this.now = opts.now ?? Date.now;
    this.fireState = freshFire(this.now());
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
      inventory: { ...EMPTY_INVENTORY },
      lastSipAt: -Infinity,
      roastLevel: 0,
      lastRoastAt: -Infinity,
      burnUntil: null,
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
      if (e) out.push([id, e.pos[0], e.pos[1], e.yaw, e.pitch, heldCode(e.held)]);
    }
    this.dirty.clear();
    return out;
  }

  inventory(userId: string): Inventory | undefined {
    const e = this.entries.get(userId);
    return e ? { ...e.inventory } : undefined;
  }

  /** Picks up a bottle or a log; null when that slot is taken or the user is unknown. */
  take(userId: string, item: 'beer' | 'log'): Inventory | null {
    const e = this.entries.get(userId);
    if (!e) return null;
    if (item === 'beer') {
      if (e.inventory.beerSips !== null) return null;
      e.inventory.beerSips = BOTTLE_SIPS;
    } else {
      if (e.inventory.log) return null;
      e.inventory.log = true;
    }
    return { ...e.inventory };
  }

  /** One sip; null without a bottle or when the previous sip was less than SIP_MIN_GAP_MS ago. */
  sip(userId: string): Inventory | null {
    const e = this.entries.get(userId);
    if (!e || e.inventory.beerSips === null) return null;
    const now = this.now();
    if (now - e.lastSipAt < SIP_MIN_GAP_MS) return null;
    e.lastSipAt = now;
    e.inventory.beerSips = e.inventory.beerSips > 1 ? e.inventory.beerSips - 1 : null;
    return { ...e.inventory };
  }

  /** Throws the carried log on the fire; null without a log or farther than FIRE.reach from the centre. */
  feedFire(userId: string): { inventory: Inventory; fire: FireDto } | null {
    const e = this.entries.get(userId);
    if (!e || !e.inventory.log) return null;
    if (Math.hypot(e.pos[0], e.pos[1]) > FIRE.reach) return null;
    e.inventory.log = false;
    this.fireState = feedFire(this.fireState, this.now());
    return { inventory: { ...e.inventory }, fire: this.fire() };
  }

  /**
   * One roast of the marshmallows on the stick; null unless the stick is in hand, the fire within FIRE.reach, the
   * previous roast over (ROAST_ANIM_MS) and the marshmallows not burning yet. The last level sets them on fire.
   */
  roast(userId: string): RoastDto | null {
    const e = this.entries.get(userId);
    if (!e || e.held !== 'stick' || e.roastLevel >= ROAST_MAX) return null;
    if (Math.hypot(e.pos[0], e.pos[1]) > FIRE.reach) return null;
    const now = this.now();
    if (now - e.lastRoastAt < ROAST_ANIM_MS) return null;
    e.lastRoastAt = now;
    e.roastLevel = (e.roastLevel + 1) as RoastLevel;
    if (e.roastLevel === ROAST_MAX) e.burnUntil = now + ROAST_BURN_MS;
    return this.roastDto(e);
  }

  /** Puts out burnt marshmallows whose time is up (a fresh stick again); returns those users' ids. */
  settleRoasts(): string[] {
    const now = this.now();
    const out: string[] = [];
    for (const [id, e] of this.entries) {
      if (e.burnUntil !== null && now >= e.burnUntil) {
        e.roastLevel = 0;
        e.burnUntil = null;
        out.push(id);
      }
    }
    return out;
  }

  fire(): FireDto {
    return toFireDto(this.fireState, this.now());
  }

  /** Once the extra has run out, folds it into a plain level-1 fire and returns the snapshot; otherwise null. */
  settleFire(): FireDto | null {
    const s = this.fireState;
    const now = this.now();
    if (!(s.extraUntil > 0 && now >= s.extraUntil)) return null;
    this.fireState = { level: 1, at: s.extraUntil, extraStart: 0, extraUntil: 0 };
    return this.fire();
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
      roast: this.roastDto(e),
    };
  }

  private roastDto(e: Entry): RoastDto {
    return { level: e.roastLevel, burnLeftMs: e.burnUntil === null ? null : Math.max(0, e.burnUntil - this.now()) };
  }
}

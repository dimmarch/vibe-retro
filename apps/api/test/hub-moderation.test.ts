import { describe, expect, it, vi } from 'vitest';
import { BAN_MS, CLOSE_BANNED, type ServerMessage, type UserDto } from '@campfire/shared';
import { PresenceHub, type HubConn } from '../src/realtime/hub';

const user = (id: string): UserDto => ({
  id,
  name: `name-${id}`,
  avatar: { kind: 'preset', ref: 'bottts-1' },
  outfit: { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' },
});

const t0 = 1_000_000;

function setup() {
  const clock = { now: t0 };
  const hub = new PresenceHub({ tickHz: 50, graceMs: 200, rng: () => 0, now: () => clock.now });
  const join = (userId: string, connId = `c-${userId}`) => {
    const send = vi.fn();
    const close = vi.fn();
    const conn: HubConn = { connId, userId, send, close };
    hub.addConn('r1', conn);
    hub.room('r1').join(user(userId), connId);
    return { send, close };
  };
  const sent = (c: { send: ReturnType<typeof vi.fn> }): ServerMessage[] => c.send.mock.calls.map((x) => x[0]);
  return { hub, clock, join, sent };
}

describe('PresenceHub moderation', () => {
  it("ban closes the user's conns with 4403 and reason banned:<iso>", () => {
    const { hub, join } = setup();
    const victim = join('v');
    const second = join('v', 'c-v2');
    hub.ban('r1', 'v');
    const reason = 'banned:' + new Date(t0 + BAN_MS).toISOString();
    expect(victim.close).toHaveBeenCalledWith(CLOSE_BANNED, reason);
    expect(second.close).toHaveBeenCalledWith(CLOSE_BANNED, reason);
    expect(hub.getConn('r1', 'c-v')).toBeUndefined();
    // the later ws 'close' handler must be harmless
    hub.removeConn('r1', 'c-v');
    expect(hub.room('r1').disconnect('v', 'c-v')).toBeNull();
  });

  it('ban removes presence and broadcasts seat_changed null + participant_left', () => {
    const { hub, join, sent } = setup();
    join('v');
    const other = join('o');
    const seatId = hub.room('r1').get('v')!.seatId!;
    const dto = hub.ban('r1', 'v');
    expect(dto).toEqual({ userId: 'v', name: 'name-v', until: new Date(t0 + BAN_MS).toISOString() });
    expect(hub.isPresent('r1', 'v')).toBe(false);
    expect(hub.bannedUntil('r1', 'v')).toBe(t0 + BAN_MS);
    expect(sent(other)).toContainEqual({ t: 'seat_changed', seatId, userId: null });
    expect(sent(other)).toContainEqual({ t: 'participant_left', userId: 'v' });
  });

  it('ban sends bans_changed only to the admin', () => {
    const { hub, join, sent } = setup();
    const admin = join('a');
    const other = join('o');
    join('v');
    hub.loadAdmins('r1', ['a']);
    hub.ban('r1', 'v');
    const bans = [{ userId: 'v', name: 'name-v', until: new Date(t0 + BAN_MS).toISOString() }];
    expect(sent(admin)).toContainEqual({ t: 'bans_changed', bans });
    expect(sent(other).some((m) => m.t === 'bans_changed')).toBe(false);
  });

  it('ban of someone not present returns null', () => {
    const { hub, join } = setup();
    join('a');
    expect(hub.ban('r1', 'ghost')).toBeNull();
    expect(hub.ban('nope', 'ghost')).toBeNull();
    expect(hub.bannedUntil('r1', 'ghost')).toBeNull();
  });

  it('expired bans are dropped on tick and the admin is told', () => {
    const { hub, clock, join, sent } = setup();
    const admin = join('a');
    join('v');
    hub.loadAdmins('r1', ['a']);
    hub.ban('r1', 'v');
    admin.send.mockClear();
    clock.now += BAN_MS + 1;
    hub.tick();
    expect(hub.bannedUntil('r1', 'v')).toBeNull();
    expect(sent(admin)).toContainEqual({ t: 'bans_changed', bans: [] });
  });

  it('bans survive tick deleting an emptied room', () => {
    const { hub, join } = setup();
    join('a');
    join('v');
    hub.ban('r1', 'v');
    hub.removeConn('r1', 'c-a');
    hub.room('r1').remove('a');
    hub.tick();
    expect(hub.bannedUntil('r1', 'v')).toBe(t0 + BAN_MS);
  });

  it('unban removes the ban and tells the admin', () => {
    const { hub, join, sent } = setup();
    const admin = join('a');
    join('v');
    hub.loadAdmins('r1', ['a']);
    hub.ban('r1', 'v');
    admin.send.mockClear();
    expect(hub.unban('r1', 'v')).toBe(true);
    expect(hub.unban('r1', 'v')).toBe(false);
    expect(hub.bannedUntil('r1', 'v')).toBeNull();
    expect(sent(admin)).toEqual([{ t: 'bans_changed', bans: [] }]);
  });

  it('loadAdmins seeds once; adminsOf reports the cached admins', () => {
    const { hub } = setup();
    expect(hub.adminsOf('r1')).toBeUndefined();
    hub.loadAdmins('r1', ['a']);
    hub.loadAdmins('r1', ['x']);
    expect(hub.adminsOf('r1')).toEqual(['a']);
  });

  it('addAdmin adds to the loaded set and hands the ban list to the new admin only', () => {
    const { hub, join, sent } = setup();
    const a = join('a');
    const b = join('b');
    join('v');
    hub.loadAdmins('r1', ['a']);
    hub.ban('r1', 'v');
    a.send.mockClear();
    hub.addAdmin('r1', 'b');
    hub.addAdmin('r1', 'b');
    expect(hub.adminsOf('r1')).toEqual(['a', 'b']);
    expect(a.send).not.toHaveBeenCalled();
    expect(sent(b).filter((m) => m.t === 'bans_changed')).toEqual([
      { t: 'bans_changed', bans: [{ userId: 'v', name: 'name-v', until: new Date(t0 + BAN_MS).toISOString() }] },
    ]);
  });

  it('addAdmin on a room the hub has not loaded leaves it unloaded (the next join seeds from the DB)', () => {
    const { hub } = setup();
    hub.addAdmin('r1', 'b');
    expect(hub.adminsOf('r1')).toBeUndefined();
  });

  it('ban sends bans_changed to every admin', () => {
    const { hub, join, sent } = setup();
    const a = join('a');
    const b = join('b');
    join('v');
    hub.loadAdmins('r1', ['a', 'b']);
    hub.ban('r1', 'v');
    expect(sent(a).some((m) => m.t === 'bans_changed' && m.bans.length === 1)).toBe(true);
    expect(sent(b).some((m) => m.t === 'bans_changed' && m.bans.length === 1)).toBe(true);
  });

  it('isOnline is false in grace while isPresent stays true', () => {
    const { hub, join } = setup();
    join('v');
    expect(hub.isOnline('r1', 'v')).toBe(true);
    hub.room('r1').disconnect('v', 'c-v');
    expect(hub.isOnline('r1', 'v')).toBe(false);
    expect(hub.isPresent('r1', 'v')).toBe(true);
  });
});

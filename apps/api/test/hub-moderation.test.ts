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
    hub.setAdmin('r1', 'a');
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
    hub.setAdmin('r1', 'a');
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
    hub.setAdmin('r1', 'a');
    hub.ban('r1', 'v');
    admin.send.mockClear();
    expect(hub.unban('r1', 'v')).toBe(true);
    expect(hub.unban('r1', 'v')).toBe(false);
    expect(hub.bannedUntil('r1', 'v')).toBeNull();
    expect(sent(admin)).toEqual([{ t: 'bans_changed', bans: [] }]);
  });

  it('adminOf reports the recorded admin so a join-time seed can be skipped', () => {
    const { hub } = setup();
    expect(hub.adminOf('r1')).toBeUndefined();
    hub.setAdmin('r1', 'a');
    hub.setAdmin('r1', 'b');
    expect(hub.adminOf('r1')).toBe('b');
  });

  it('setAdmin hands the ban list to the new admin and clears it for the old', () => {
    const { hub, join, sent } = setup();
    const oldAdmin = join('a');
    const newAdmin = join('b');
    join('v');
    hub.setAdmin('r1', 'a');
    hub.ban('r1', 'v');
    oldAdmin.send.mockClear();
    hub.setAdmin('r1', 'a');
    expect(oldAdmin.send).not.toHaveBeenCalled();
    hub.setAdmin('r1', 'b');
    expect(sent(oldAdmin)).toEqual([{ t: 'bans_changed', bans: [] }]);
    expect(sent(newAdmin).filter((m) => m.t === 'bans_changed')).toEqual([
      { t: 'bans_changed', bans: [{ userId: 'v', name: 'name-v', until: new Date(t0 + BAN_MS).toISOString() }] },
    ]);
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

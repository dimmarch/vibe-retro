import { beforeEach, describe, expect, it } from 'vitest';
import { SEATS, type CardDto, type ParticipantDto, type ServerMessage } from '@campfire/shared';
import { nearestFreeSeat, useRoom } from '../src/state/room';

const outfit = { top: 'tshirt', topColor: 'red', bottom: 'pants', bottomColor: 'blue' } as const;
const participant = (id: string, over: Partial<ParticipantDto> = {}): ParticipantDto => ({
  user: { id, name: id.toUpperCase(), avatar: { kind: 'preset', ref: 'p1' }, outfit },
  seatId: null,
  pos: [1, 1],
  yaw: 0,
  pitch: 0,
  connected: true,
  ...over,
});
const card = (id: string, text: string): CardDto => ({
  id,
  roomId: 'room1',
  type: 'good',
  text,
  author: { id: 'a', name: 'A', avatar: { kind: 'preset', ref: 'p1' } },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
});

const A = participant('a', { seatId: 'L0S0', pos: SEATS[0]!.pos });
const welcome: ServerMessage = { t: 'welcome', self: A, participants: [A], seats: { L0S0: 'a' } };
const apply = (m: ServerMessage) => useRoom.getState().apply(m);

beforeEach(() => useRoom.getState().reset());

describe('useRoom.apply', () => {
  it('welcome sets self, participants and seats', () => {
    apply(welcome);
    const s = useRoom.getState();
    expect(s.selfId).toBe('a');
    expect(Object.keys(s.participants)).toEqual(['a']);
    expect(s.seats).toEqual({ L0S0: 'a' });
  });

  it('participant_joined adds and participant_left removes', () => {
    apply(welcome);
    apply({ t: 'participant_joined', participant: participant('b') });
    expect(useRoom.getState().participants.b?.user.name).toBe('B');
    apply({ t: 'participant_left', userId: 'b' });
    expect(useRoom.getState().participants.b).toBeUndefined();
  });

  it('a repeated welcome replaces the state instead of duplicating it', () => {
    apply(welcome);
    apply({ t: 'participant_joined', participant: participant('b') });
    const B = participant('b');
    apply({ t: 'welcome', self: A, participants: [A, B], seats: { L0S0: 'a' } });
    expect(Object.keys(useRoom.getState().participants).sort()).toEqual(['a', 'b']);
  });

  it('welcome drops participants that are no longer there', () => {
    apply(welcome);
    apply({ t: 'participant_joined', participant: participant('b') });
    apply(welcome);
    expect(Object.keys(useRoom.getState().participants)).toEqual(['a']);
  });

  it('seat_changed updates both seats and the participant seatId', () => {
    apply(welcome);
    apply({ t: 'participant_joined', participant: participant('b') });
    apply({ t: 'seat_changed', seatId: 'L1S0', userId: 'b' });
    let s = useRoom.getState();
    expect(s.seats.L1S0).toBe('b');
    expect(s.participants.b?.seatId).toBe('L1S0');
    expect(s.participants.b?.pos).toEqual(SEATS.find((x) => x.id === 'L1S0')!.pos);

    apply({ t: 'seat_changed', seatId: 'L1S0', userId: null });
    s = useRoom.getState();
    expect(s.seats.L1S0).toBeNull();
    expect(s.participants.b?.seatId).toBeNull();
  });

  it('transforms update others and ignore self', () => {
    apply(welcome);
    apply({ t: 'participant_joined', participant: participant('b') });
    apply({
      t: 'transforms',
      items: [
        ['a', 9, 9, 1, 1],
        ['b', 2, 3, 0.5, 0.25],
      ],
    });
    const s = useRoom.getState();
    expect(s.participants.a?.pos).toEqual(A.pos);
    expect(s.participants.a?.yaw).toBe(0);
    expect(s.participants.b?.pos).toEqual([2, 3]);
    expect(s.participants.b?.yaw).toBe(0.5);
    expect(s.participants.b?.pitch).toBe(0.25);
  });

  it('transforms keep the user object identity (no needless re-renders of roster subscribers)', () => {
    apply(welcome);
    apply({ t: 'participant_joined', participant: participant('b') });
    const user = useRoom.getState().participants.b!.user;
    apply({ t: 'transforms', items: [['b', 2, 3, 0, 0]] });
    expect(useRoom.getState().participants.b!.user).toBe(user);
  });

  it('card_created / card_updated / card_deleted maintain cards', () => {
    useRoom.getState().setCards([card('c1', 'old')]);
    apply({ t: 'card_updated', card: card('c1', 'new') });
    expect(useRoom.getState().cards.c1?.text).toBe('new');
    apply({ t: 'card_created', card: card('c2', 'two') });
    expect(Object.keys(useRoom.getState().cards).sort()).toEqual(['c1', 'c2']);
    apply({ t: 'card_deleted', cardId: 'c1' });
    expect(Object.keys(useRoom.getState().cards)).toEqual(['c2']);
  });

  it('user_updated replaces the user, also for self', () => {
    apply(welcome);
    apply({ t: 'user_updated', user: { ...A.user, name: 'Новое имя' } });
    expect(useRoom.getState().participants.a?.user.name).toBe('Новое имя');
  });

  it('replaced sets the connection status', () => {
    apply(welcome);
    apply({ t: 'replaced' });
    expect(useRoom.getState().connection).toBe('replaced');
  });
});

describe('nearestFreeSeat', () => {
  const seat = SEATS[3]!;
  it('finds a free seat within 1.5 m', () => {
    expect(nearestFreeSeat([seat.pos[0] + 1, seat.pos[1]], {})).toBe(seat.id);
  });
  it('ignores taken seats and seats that are too far', () => {
    expect(nearestFreeSeat([seat.pos[0] + 1, seat.pos[1]], { [seat.id]: 'x', L1S0: null })).not.toBe(seat.id);
    expect(nearestFreeSeat([0, 11], {})).toBeNull();
  });
});

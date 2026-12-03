import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ROOM_SETTINGS, fireVisualAt, SEATS, SIP_ANIM_MS, ROAST_ANIM_MS, groupStacks, type CardDto, type ParticipantDto, type ServerMessage } from '@campfire/shared';
import { useUi } from '../src/state/ui';
import { canEditCard, currentSlots, FRESH_ROAST, roastBusy, selectIsAdmin, selectOwnRoast, selectMyUnitVotes, useRoom } from '../src/state/room';
import { heldItemOf } from '../src/state/slots';

const outfit = { top: 'tshirt', topColor: 'red', bottom: 'pants', bottomColor: 'blue' } as const;
const participant = (id: string, over: Partial<ParticipantDto> = {}): ParticipantDto => ({
  user: { id, name: id.toUpperCase(), avatar: { kind: 'preset', ref: 'p1' }, outfit },
  seatId: null,
  pos: [1, 1],
  yaw: 0,
  pitch: 0,
  connected: true,
  held: null,
  roast: { level: 0, burnLeftMs: null },
  ...over,
});
const card = (id: string, text: string, updatedAt = '2026-12-01T10:00:00.000Z'): CardDto => ({
  id,
  roomId: 'room1',
  type: 'good',
  text,
  author: { id: 'a', name: 'A', avatar: { kind: 'preset', ref: 'p1' } },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt,
  stackId: null,
  stackPos: null,
  votes: 0,
  votesRev: 0,
});

const A = participant('a', { seatId: 'L0S0', pos: SEATS[0]!.pos });
const welcome: ServerMessage = { t: 'welcome', self: A, participants: [A], seats: { L0S0: 'a' }, adminIds: ['a'], bans: [], voting: false, sortByVotes: false, pins: null, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false }, myVotes: {}, inventory: { beerSips: null, log: false }, fire: { level: 1, extraMs: 0 } };
const apply = (m: ServerMessage) => useRoom.getState().apply(m);

beforeEach(() => useRoom.getState().reset());

describe('room settings and my votes', () => {
  it('defaults settings and empty myVotes', () => {
    expect(useRoom.getState().settings).toEqual(DEFAULT_ROOM_SETTINGS);
    expect(useRoom.getState().myVotes).toEqual({});
  });

  it('welcome stores settings and myVotes', () => {
    const settings = { pinsPerUser: 5, maxVotesPerCard: 2, oneVotePerCard: true };
    apply({ ...welcome, settings, myVotes: { c1: 1 }, pins: 2 } as ServerMessage);
    expect(useRoom.getState().settings).toEqual(settings);
    expect(useRoom.getState().myVotes).toEqual({ c1: 1 });
  });

  it('settings_changed updates settings', () => {
    const settings = { pinsPerUser: 7, maxVotesPerCard: 4, oneVotePerCard: false };
    apply({ t: 'settings_changed', settings });
    expect(useRoom.getState().settings).toEqual(settings);
  });

  it('pins_changed updates pins and myVotes, and pins 0 clears the held slot', () => {
    useUi.getState().setHeldSlot(0);
    apply({ t: 'pins_changed', pins: 2, myVotes: { c1: 1 } });
    expect(useRoom.getState().pins).toBe(2);
    expect(useRoom.getState().myVotes).toEqual({ c1: 1 });
    expect(useUi.getState().heldSlot).toBe(0);
    apply({ t: 'pins_changed', pins: 0, myVotes: { c1: 3 } });
    expect(useRoom.getState().myVotes).toEqual({ c1: 3 });
    expect(useUi.getState().heldSlot).toBeNull();
  });

  it('applyPins keeps myVotes when omitted and replaces it when given', () => {
    apply({ t: 'pins_changed', pins: 1, myVotes: { c1: 1 } });
    useRoom.getState().applyPins(2);
    expect(useRoom.getState().myVotes).toEqual({ c1: 1 });
    useRoom.getState().applyPins(1, { c2: 2 });
    expect(useRoom.getState().myVotes).toEqual({ c2: 2 });
  });

  it('selectMyUnitVotes sums my votes over the stack cards', () => {
    const [stack] = groupStacks([
      { ...card('c1', 'a'), stackId: 's', stackPos: 0 },
      { ...card('c2', 'b'), stackId: 's', stackPos: 1 },
      { ...card('c3', 'c') },
    ]);
    expect(selectMyUnitVotes({ c1: 2, c2: 1, c3: 5, zz: 9 }, stack!)).toBe(3);
    expect(selectMyUnitVotes({}, stack!)).toBe(0);
  });
});

describe('useRoom.apply', () => {
  it('welcome sets self, participants and seats', () => {
    apply(welcome);
    const s = useRoom.getState();
    expect(s.selfId).toBe('a');
    expect(Object.keys(s.participants)).toEqual(['a']);
    expect(s.seats).toEqual({ L0S0: 'a' });
  });

  it('welcome sets adminIds and bans', () => {
    const bans = [{ userId: 'x', name: 'X', until: '2026-12-01T10:10:00.000Z' }];
    apply({ ...welcome, adminIds: ['a', 'b'], bans } as ServerMessage);
    expect(useRoom.getState().adminIds).toEqual(['a', 'b']);
    expect(useRoom.getState().bans).toEqual(bans);
  });

  it('admins_changed updates adminIds and bans_changed updates bans', () => {
    apply(welcome);
    apply({ t: 'admins_changed', adminIds: ['a', 'b'] });
    expect(useRoom.getState().adminIds).toEqual(['a', 'b']);
    apply({ t: 'bans_changed', bans: [] });
    expect(useRoom.getState().bans).toEqual([]);
  });

  it('cards_updated merges every card and loses to a newer one', () => {
    useRoom.getState().setCards([card('c1', 'one'), card('c2', 'two', '2026-12-01T11:00:00.000Z')]);
    apply({
      t: 'cards_updated',
      cards: [card('c1', 'one2', '2026-12-01T10:30:00.000Z'), card('c2', 'stale', '2026-12-01T10:30:00.000Z')],
    });
    expect(useRoom.getState().cards.c1?.text).toBe('one2');
    expect(useRoom.getState().cards.c2?.text).toBe('two');
  });

  it('selectIsAdmin and setBanned', () => {
    apply(welcome);
    expect(selectIsAdmin(useRoom.getState())).toBe(true);
    apply({ t: 'admins_changed', adminIds: ['b', 'a'] });
    expect(selectIsAdmin(useRoom.getState())).toBe(true);
    apply({ t: 'admins_changed', adminIds: ['b'] });
    expect(selectIsAdmin(useRoom.getState())).toBe(false);
    useRoom.getState().setBanned('2026-12-01T10:10:00.000Z');
    expect(useRoom.getState().bannedUntil).toBe('2026-12-01T10:10:00.000Z');
  });

  it('participant_joined adds and participant_left removes', () => {
    apply(welcome);
    apply({ t: 'participant_joined', participant: participant('b') });
    expect(useRoom.getState().participants.b?.user.name).toBe('B');
    apply({ t: 'participant_left', userId: 'b' });
    expect(useRoom.getState().participants.b).toBeUndefined();
  });

  it('participant_joined for a known participant refreshes presence without duplicating', () => {
    apply({ t: 'welcome', self: A, participants: [A, participant('b', { connected: false })], seats: { L0S0: 'a' }, adminIds: ['a'], bans: [], voting: false, sortByVotes: false, pins: null, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false }, myVotes: {}, inventory: { beerSips: null, log: false }, fire: { level: 1, extraMs: 0 } });
    apply({ t: 'participant_joined', participant: participant('b', { connected: true }) });
    expect(Object.keys(useRoom.getState().participants).sort()).toEqual(['a', 'b']);
    expect(useRoom.getState().participants.b?.connected).toBe(true);
    apply({ t: 'participant_joined', participant: participant('b', { connected: false }) });
    expect(useRoom.getState().participants.b?.connected).toBe(false);
  });

  it('a repeated welcome replaces the state instead of duplicating it', () => {
    apply(welcome);
    apply({ t: 'participant_joined', participant: participant('b') });
    const B = participant('b');
    apply({ t: 'welcome', self: A, participants: [A, B], seats: { L0S0: 'a' }, adminIds: ['a'], bans: [], voting: false, sortByVotes: false, pins: null, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false }, myVotes: {}, inventory: { beerSips: null, log: false }, fire: { level: 1, extraMs: 0 } });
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
        ['a', 9, 9, 1, 1, 0],
        ['b', 2, 3, 0.5, 0.25, 0],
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
    apply({ t: 'transforms', items: [['b', 2, 3, 0, 0, 0]] });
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

  it('moving seats frees the old seat, then occupies the new one', () => {
    apply(welcome);
    apply({ t: 'seat_changed', seatId: 'L0S0', userId: null });
    apply({ t: 'seat_changed', seatId: 'L2S1', userId: 'a' });
    const s = useRoom.getState();
    expect(s.seats.L0S0).toBeNull();
    expect(s.seats.L2S1).toBe('a');
    expect(s.participants.a?.seatId).toBe('L2S1');
  });

  it('participant_left frees their seat', () => {
    apply(welcome);
    apply({ t: 'participant_joined', participant: participant('b', { seatId: 'L3S0' }) });
    apply({ t: 'seat_changed', seatId: 'L3S0', userId: 'b' });
    apply({ t: 'participant_left', userId: 'b' });
    expect(useRoom.getState().seats.L3S0).toBeNull();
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

describe('card fetch merge', () => {
  const { beginCardsFetch, setCards } = useRoom.getState();

  it('keeps a card created while the REST request was in flight', () => {
    beginCardsFetch();
    apply({ t: 'card_created', card: card('c2', 'live') });
    setCards([card('c1', 'fetched')]);
    expect(Object.keys(useRoom.getState().cards).sort()).toEqual(['c1', 'c2']);
  });

  it('does not resurrect a card deleted while the REST request was in flight', () => {
    setCards([card('c1', 'one')]);
    beginCardsFetch();
    apply({ t: 'card_deleted', cardId: 'c1' });
    setCards([card('c1', 'one'), card('c2', 'two')]);
    expect(Object.keys(useRoom.getState().cards)).toEqual(['c2']);
  });

  it('late card_updated / cards_updated / card_created after card_deleted do not resurrect it', () => {
    setCards([card('c1', 'one')]);
    apply({ t: 'card_deleted', cardId: 'c1' });
    apply({ t: 'card_updated', card: card('c1', 'late') });
    apply({ t: 'cards_updated', cards: [card('c1', 'late batch')] });
    apply({ t: 'card_created', card: card('c1', 'late create') });
    expect(useRoom.getState().cards.c1).toBeUndefined();
  });

  it('keeps the version with the newer updatedAt', () => {
    beginCardsFetch();
    apply({ t: 'card_updated', card: card('c1', 'live edit', '2026-12-01T10:05:00.000Z') });
    setCards([card('c1', 'stale', '2026-12-01T10:01:00.000Z')]);
    expect(useRoom.getState().cards.c1?.text).toBe('live edit');

    beginCardsFetch();
    setCards([card('c1', 'fresher', '2026-12-01T10:09:00.000Z')]);
    expect(useRoom.getState().cards.c1?.text).toBe('fresher');

    // A late event older than what we have does not roll back either.
    apply({ t: 'card_updated', card: card('c1', 'old event', '2026-12-01T10:02:00.000Z') });
    expect(useRoom.getState().cards.c1?.text).toBe('fresher');
  });

  it('drops cards deleted while disconnected (absent from the fetch, no event since)', () => {
    setCards([card('c1', 'one'), card('c2', 'two')]);
    beginCardsFetch();
    setCards([card('c2', 'two')]);
    expect(Object.keys(useRoom.getState().cards)).toEqual(['c2']);
  });
  it('welcome sets voting, sortByVotes and pins', () => {
    apply({ ...welcome, voting: true, sortByVotes: true, pins: 2 } as ServerMessage);
    const s = useRoom.getState();
    expect([s.voting, s.sortByVotes, s.pins]).toEqual([true, true, 2]);
  });

  it('voting_changed updates both flags', () => {
    apply({ t: 'voting_changed', voting: true, sortByVotes: true });
    expect([useRoom.getState().voting, useRoom.getState().sortByVotes]).toEqual([true, true]);
  });

  it('votes_changed patches known cards and ignores unknown ids', () => {
    useRoom.getState().setCards([card('c1', 'one')]);
    apply({ t: 'votes_changed', cards: [{ id: 'c1', votes: 3, votesRev: 3 }, { id: 'nope', votes: 9, votesRev: 9 }] });
    const s = useRoom.getState();
    expect(s.cards.c1?.votes).toBe(3);
    expect(Object.keys(s.cards)).toEqual(['c1']);
  });

  it('votes_changed during a cards fetch survives a stale REST list with the same updatedAt', () => {
    useRoom.getState().setCards([card('c', 'x')]);
    useRoom.getState().beginCardsFetch();
    apply({ t: 'votes_changed', cards: [{ id: 'c', votes: 4, votesRev: 4 }] });
    useRoom.getState().setCards([card('c', 'x')]);
    expect(useRoom.getState().cards.c?.votes).toBe(4);
  });

  it('transforms map held 1 to pin and 0 to null', () => {
    apply(welcome);
    apply({ t: 'participant_joined', participant: participant('b') });
    apply({ t: 'transforms', items: [['b', 2, 3, 0, 0, 1]] });
    expect(useRoom.getState().participants.b?.held).toBe('pin');
    apply({ t: 'transforms', items: [['b', 2, 3, 0, 0, 0]] });
    expect(useRoom.getState().participants.b?.held).toBeNull();
  });

  it('a vote for a card not in the store yet is applied when the pending fetch lands', () => {
    useRoom.getState().beginCardsFetch();
    apply({ t: 'votes_changed', cards: [{ id: 'c', votes: 5, votesRev: 5 }] });
    useRoom.getState().setCards([card('c', 'x')]);
    expect(useRoom.getState().cards.c?.votes).toBe(5);
  });

  it('a vote for an unknown card outside a fetch is ignored', () => {
    apply({ t: 'votes_changed', cards: [{ id: 'c', votes: 5, votesRev: 5 }] });
    useRoom.getState().setCards([card('c', 'x')]);
    expect(useRoom.getState().cards.c?.votes).toBe(0);
  });

  it('a late card_updated with an older votesRev keeps votes, takes text', () => {
    useRoom.getState().setCards([card('c', 'x')]);
    apply({ t: 'votes_changed', cards: [{ id: 'c', votes: 4, votesRev: 4 }] });
    apply({ t: 'card_updated', card: { ...card('c', 'edited'), votes: 3, votesRev: 3, updatedAt: '2030-01-01T00:00:00.000Z' } });
    const c = useRoom.getState().cards.c;
    expect([c?.text, c?.votes, c?.votesRev]).toEqual(['edited', 4, 4]);
    apply({ t: 'cards_updated', cards: [{ ...card('c', 'again'), votes: 2, votesRev: 2, updatedAt: '2031-01-01T00:00:00.000Z' }] });
    expect(useRoom.getState().cards.c?.votes).toBe(4);
  });

  it('a card_updated with a newer votesRev takes its votes even when lower', () => {
    useRoom.getState().setCards([{ ...card('c', 'x'), votes: 4, votesRev: 4 }]);
    apply({ t: 'card_updated', card: { ...card('c', 'edited'), votes: 3, votesRev: 5, updatedAt: '2030-01-01T00:00:00.000Z' } });
    expect(useRoom.getState().cards.c?.votes).toBe(3);
  });

  it('votes_changed with a newer rev lowers the count (retract)', () => {
    useRoom.getState().setCards([{ ...card('c', 'x'), votes: 4, votesRev: 4 }]);
    apply({ t: 'votes_changed', cards: [{ id: 'c', votes: 3, votesRev: 5 }] });
    expect(useRoom.getState().cards.c?.votes).toBe(3);
  });

  it('votes_changed with an older rev is ignored', () => {
    useRoom.getState().setCards([{ ...card('c', 'x'), votes: 4, votesRev: 4 }]);
    apply({ t: 'votes_changed', cards: [{ id: 'c', votes: 3, votesRev: 3 }] });
    expect(useRoom.getState().cards.c?.votes).toBe(4);
  });

  it('fetch overlay: the higher rev wins either way', () => {
    useRoom.getState().beginCardsFetch();
    apply({ t: 'votes_changed', cards: [{ id: 'c', votes: 3, votesRev: 3 }] });
    useRoom.getState().setCards([{ ...card('c', 'x'), votes: 5, votesRev: 5 }]);
    expect(useRoom.getState().cards.c?.votes).toBe(5);
    useRoom.getState().beginCardsFetch();
    apply({ t: 'votes_changed', cards: [{ id: 'c', votes: 2, votesRev: 6 }] });
    useRoom.getState().setCards([{ ...card('c', 'x'), votes: 5, votesRev: 5 }]);
    expect(useRoom.getState().cards.c?.votes).toBe(2);
  });

  it('a fetched list with a newer updatedAt but an older votesRev keeps the newer votes', () => {
    useRoom.getState().setCards([{ ...card('c', 'x'), votes: 2, votesRev: 6 }]);
    useRoom.getState().beginCardsFetch();
    useRoom.getState().setCards([{ ...card('c', 'edited', '2030-01-01T00:00:00.000Z'), votes: 3, votesRev: 5 }]);
    const c = useRoom.getState().cards.c;
    expect([c?.text, c?.votes]).toEqual(['edited', 2]);
  });

  describe('items and fire', () => {
    it('welcome stores the inventory', () => {
      apply({ ...welcome, inventory: { beerSips: 2, log: false } } as ServerMessage);
      expect(useRoom.getState().inventory).toEqual({ beerSips: 2, log: false });
    });
    it('an emptied inventory drops the held slot', () => {
      apply({ ...welcome, inventory: { beerSips: 2, log: false } } as ServerMessage);
      useUi.getState().setHeldSlot(1);
      apply({ t: 'inventory', inventory: { beerSips: null, log: false } });
      expect(useUi.getState().heldSlot).toBeNull();
    });
    it('a welcome without the bottle drops a held beer slot (e.g. after a reconnect)', () => {
      apply({ ...welcome, inventory: { beerSips: 2, log: false } } as ServerMessage);
      useUi.getState().setHeldSlot(1);
      apply({ ...welcome, inventory: { beerSips: null, log: false } } as ServerMessage);
      expect(useUi.getState().heldSlot).toBeNull();
    });
    describe('a pending take goes straight into the hand', () => {
      it('selects the bottle slot once the inventory confirms the bottle', () => {
        apply(welcome);
        useRoom.getState().beginTake('beer');
        expect(useRoom.getState().pendingTake).toBe('beer');
        apply({ t: 'inventory', inventory: { beerSips: 3, log: false } });
        expect(useUi.getState().heldSlot).toBe(1);
        expect(useRoom.getState().pendingTake).toBeNull();
      });
      it('selects the log slot once the inventory confirms the log', () => {
        apply(welcome);
        useUi.getState().setHeldSlot(null);
        useRoom.getState().beginTake('log');
        apply({ t: 'inventory', inventory: { beerSips: null, log: true } });
        expect(useUi.getState().heldSlot).toBe(2);
        expect(useRoom.getState().pendingTake).toBeNull();
      });
      it('a rejected take (inventory without the item) clears pending and keeps the hand', () => {
        apply({ ...welcome, inventory: { beerSips: 2, log: false } } as ServerMessage);
        useUi.getState().setHeldSlot(1);
        useRoom.getState().beginTake('log');
        apply({ t: 'inventory', inventory: { beerSips: 2, log: false } });
        expect(useUi.getState().heldSlot).toBe(1);
        expect(useRoom.getState().pendingTake).toBeNull();
      });
      it('an inventory without a pending take does not change the held slot', () => {
        apply(welcome);
        apply({ t: 'inventory', inventory: { beerSips: 3, log: false } });
        expect(useUi.getState().heldSlot).toBeNull();
      });
      it('welcome and reset clear a pending take', () => {
        apply(welcome);
        useRoom.getState().beginTake('beer');
        apply(welcome);
        expect(useRoom.getState().pendingTake).toBeNull();
        useRoom.getState().beginTake('beer');
        useRoom.getState().reset();
        expect(useRoom.getState().pendingTake).toBeNull();
      });
    });

    describe('the last sip', () => {
      beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
      afterEach(() => vi.useRealTimers());
      const held = () => heldItemOf(useUi.getState().heldSlot, currentSlots(useRoom.getState()));
      const holdBeer = (sipAgoMs: number | null) => {
        apply({ ...welcome, inventory: { beerSips: 1, log: false } } as ServerMessage);
        useUi.getState().setHeldSlot(1);
        if (sipAgoMs !== null) useRoom.setState({ sipAt: { a: performance.now() - sipAgoMs } });
      };

      it('keeps the emptied bottle in hand until the sip animation ends', () => {
        holdBeer(100);
        apply({ t: 'inventory', inventory: { beerSips: null, log: false } });
        expect(useUi.getState().heldSlot).toBe(1);
        expect(held()).toBe('beer');
        vi.advanceTimersByTime(SIP_ANIM_MS - 100 - 1);
        expect(held()).toBe('beer');
        vi.advanceTimersByTime(1);
        expect(useUi.getState().heldSlot).toBeNull();
        expect(held()).toBeNull();
      });
      it('drops it at once without a recent sip of mine', () => {
        holdBeer(null);
        apply({ t: 'inventory', inventory: { beerSips: null, log: false } });
        expect(useUi.getState().heldSlot).toBeNull();
        holdBeer(SIP_ANIM_MS + 1);
        apply({ t: 'inventory', inventory: { beerSips: null, log: false } });
        expect(useUi.getState().heldSlot).toBeNull();
      });
      it('a welcome or reset ends the linger', () => {
        holdBeer(100);
        apply({ t: 'inventory', inventory: { beerSips: null, log: false } });
        useRoom.getState().reset();
        expect(held()).toBeNull();
        holdBeer(100);
        apply({ t: 'inventory', inventory: { beerSips: null, log: false } });
        apply(welcome);
        expect(useUi.getState().heldSlot).toBeNull();
      });
      it('a new bottle taken while lingering stays in hand', () => {
        holdBeer(100);
        apply({ t: 'inventory', inventory: { beerSips: null, log: false } });
        apply({ t: 'inventory', inventory: { beerSips: 3, log: false } });
        vi.advanceTimersByTime(SIP_ANIM_MS);
        expect(useUi.getState().heldSlot).toBe(1);
        expect(currentSlots(useRoom.getState())[1]).toEqual({ item: 'beer', count: 3 });
      });
    });
    it('transforms map held codes', () => {
      apply(welcome);
      apply({ t: 'participant_joined', participant: participant('b') });
      apply({ t: 'transforms', items: [['b', 1, 1, 0, 0, 3]] });
      expect(useRoom.getState().participants['b']!.held).toBe('log');
    });
    it('fire with flare stamps fireFlareAt', () => {
      apply({ t: 'fire', fire: { level: 1.2, extraMs: 0 }, flare: false });
      expect(useRoom.getState().fireFlareAt).toBe(-Infinity);
      apply({ t: 'fire', fire: { level: 1.2, extraMs: 0 }, flare: true });
      expect(useRoom.getState().fireFlareAt).toBeGreaterThan(-Infinity);
    });
    it('fire in extra is 2 during it and melts to ~0.8 after extraMs + 60s', () => {
      const now = performance.now();
      apply({ t: 'fire', fire: { level: 1, extraMs: 1000 }, flare: false });
      const f = useRoom.getState().fire;
      expect(fireVisualAt(f, now + 500)).toBe(2);
      expect(fireVisualAt(f, now + 1000 + 60_000)).toBeCloseTo(0.8, 1);
    });
    it('sip from someone else is recorded', () => {
      apply({ t: 'sip', userId: 'b' });
      expect(useRoom.getState().sipAt['b']).toBeGreaterThan(-Infinity);
    });
    it('reset clears the new fields', () => {
      apply({ t: 'sip', userId: 'b' });
      apply({ t: 'inventory', inventory: { beerSips: 1, log: true } });
      useRoom.getState().reset();
      expect(useRoom.getState().sipAt).toEqual({});
      expect(useRoom.getState().inventory).toEqual({ beerSips: null, log: false });
    });
  });
});

describe('canEditCard', () => {
  it('the author and room admins may change a card, others may not', () => {
    expect(canEditCard({ selfId: 'a', adminIds: [] }, 'a')).toBe(true);
    expect(canEditCard({ selfId: 'b', adminIds: [] }, 'a')).toBe(false);
    expect(canEditCard({ selfId: 'b', adminIds: ['b'] }, 'a')).toBe(true);
    expect(canEditCard({ selfId: null, adminIds: [] }, 'a')).toBe(false);
  });
});

describe('marshmallow roast', () => {
  beforeEach(() => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    useUi.getState().setHeldSlot(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('a roast event animates and sets the level of that user', () => {
    apply(welcome);
    apply({ t: 'roast', userId: 'b', roast: { level: 1, burnLeftMs: null }, anim: true });
    expect(useRoom.getState().roast['b']).toEqual({ level: 1, animAt: 1000, burnUntil: null });
  });

  it('welcome and participant_joined carry burning marshmallows with the time left', () => {
    const B = participant('b', { roast: { level: 3, burnLeftMs: 20_000 } });
    apply({ ...welcome, participants: [A, B] } as ServerMessage);
    expect(useRoom.getState().roast['b']).toEqual({ level: 3, animAt: null, burnUntil: 21_000 });
    apply({ t: 'participant_joined', participant: participant('c', { roast: { level: 2, burnLeftMs: null } }) });
    expect(useRoom.getState().roast['c']).toEqual({ level: 2, animAt: null, burnUntil: null });
    apply({ t: 'participant_left', userId: 'c' });
    expect(useRoom.getState().roast['c']).toBeUndefined();
  });

  it('our level colours the stick in our slots', () => {
    apply(welcome);
    apply({ t: 'roast', userId: 'a', roast: { level: 2, burnLeftMs: null }, anim: true });
    expect(currentSlots(useRoom.getState())[3]).toEqual({ item: 'stick', level: 2 });
    expect(selectOwnRoast(useRoom.getState())).toEqual({ level: 2, animAt: 1000, burnUntil: null });
  });

  it('when our marshmallows burn out the stick leaves the hand', () => {
    apply(welcome);
    useUi.getState().setHeldSlot(3);
    apply({ t: 'roast', userId: 'a', roast: { level: 0, burnLeftMs: null }, anim: false });
    expect(useUi.getState().heldSlot).toBeNull();
    expect(useRoom.getState().roast['a']).toEqual({ level: 0, animAt: null, burnUntil: null });
  });

  it('a burn-out does not touch another slot in hand, nor someone else\'s burn-out ours', () => {
    apply({ ...welcome, inventory: { beerSips: 3, log: false } } as ServerMessage);
    useUi.getState().setHeldSlot(1);
    apply({ t: 'roast', userId: 'a', roast: { level: 0, burnLeftMs: null }, anim: false });
    expect(useUi.getState().heldSlot).toBe(1);
    useUi.getState().setHeldSlot(3);
    apply({ t: 'roast', userId: 'b', roast: { level: 0, burnLeftMs: null }, anim: false });
    expect(useUi.getState().heldSlot).toBe(3);
  });
});

describe('roastBusy', () => {
  it('is busy while a roast is animated or the marshmallows burn', () => {
    expect(roastBusy(FRESH_ROAST, 0)).toBe(false);
    expect(roastBusy({ level: 1, animAt: 1000, burnUntil: null }, 1000 + ROAST_ANIM_MS - 1)).toBe(true);
    expect(roastBusy({ level: 1, animAt: 1000, burnUntil: null }, 1000 + ROAST_ANIM_MS)).toBe(false);
    expect(roastBusy({ level: 3, animAt: null, burnUntil: 5000 }, 4999)).toBe(true);
  });
});

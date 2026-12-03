import { create } from 'zustand';
import { useUi } from './ui';
import { useDrunk } from './drunk';
import { heldItemOf, slotContents, STICK_SLOT } from './slots';
import { DEFAULT_ROOM_SETTINGS, EMPTY_INVENTORY, ROAST_ANIM_MS, ROAST_MAX, SEATS, SIP_ANIM_MS, freshFire, fromFireDto, heldFromCode, type FireState, type Inventory, type BanDto, type CardDto, type CardStack, type MyVotes, type ParticipantDto, type RoastDto, type RoastLevel, type RoomDto, type RoomSettings, type ServerMessage } from '@campfire/shared';

/** Someone's marshmallows as the client animates them; times are `performance.now()` clock. */
export type RoastView = { level: RoastLevel; animAt: number | null; burnUntil: number | null };
export const FRESH_ROAST: RoastView = { level: 0, animAt: null, burnUntil: null };

const roastView = (r: RoastDto, now: number, animAt: number | null = null): RoastView => ({
  level: r.level,
  animAt,
  burnUntil: r.burnLeftMs === null ? null : now + r.burnLeftMs,
});

export type Connection = 'idle' | 'connecting' | 'open' | 'closed' | 'replaced' | 'not_found' | 'banned';

type RoomState = {
  room: RoomDto | null;
  selfId: string | null;
  participants: Record<string, ParticipantDto>;
  /** seatId → occupying userId (null = free). */
  seats: Record<string, string | null>;
  cards: Record<string, CardDto>;
  connection: Connection;
  /** Room admins (from welcome / admins_changed); empty until welcome. */
  adminIds: string[];
  bans: BanDto[];
  /** ISO time until which we are banned from this room (set on close 4403). */
  bannedUntil: string | null;
  voting: boolean;
  sortByVotes: boolean;
  /** Pins in our hand (null = the pin box has not been taken yet; unrelated to voting mode). */
  pins: number | null;
  settings: RoomSettings;
  /** Our own votes per card id (only ours: other people's never reach the client). */
  myVotes: MyVotes;
  /** Our bottle and log. */
  inventory: Inventory;
  /** Campfire strength; its times are `performance.now()` clock. */
  fire: FireState;
  /** `performance.now()` of the last flare (a log thrown in); -Infinity = never. */
  fireFlareAt: number;
  /** userId → `performance.now()` of their last sip (ours included). */
  sipAt: Record<string, number>;
  /** userId → their marshmallow stick (ours included; missing = fresh). */
  roast: Record<string, RoastView>;
  /**
   * The bottle ran out on a sip still being animated: it stays in hand (an empty bottle in `currentSlots`, so the
   * held slot keeps rendering and reporting 'beer') until the sip animation ends, then the held slot is dropped.
   */
  finishingBeer: boolean;
  /** An item we asked the server for: once `inventory` confirms it, its slot goes into the hand. */
  pendingTake: 'beer' | 'log' | null;
  /** Remembers a take in flight (see `pendingTake`). */
  beginTake(item: 'beer' | 'log'): void;
  applyInventory(inv: Inventory): void;
  /** Sets the pins in hand (and our votes when given); no pins left drops the held slot. */
  applyPins(pins: number | null, myVotes?: MyVotes): void;
  apply(m: ServerMessage): void;
  /** Marks the start of a REST card fetch: card events from now on win over its (older) result. */
  beginCardsFetch(): void;
  /** Merges a REST card list (see `beginCardsFetch`). */
  setCards(c: CardDto[]): void;
  setRoom(room: RoomDto | null): void;
  setConnection(c: Connection): void;
  setBanned(until: string | null): void;
  reset(): void;
};

const initial = {
  room: null,
  selfId: null,
  participants: {},
  seats: {},
  cards: {},
  connection: 'idle' as Connection,
  adminIds: [] as string[],
  bans: [] as BanDto[],
  bannedUntil: null as string | null,
  voting: false,
  sortByVotes: false,
  pins: null as number | null,
  settings: DEFAULT_ROOM_SETTINGS as RoomSettings,
  myVotes: {} as MyVotes,
  inventory: EMPTY_INVENTORY as Inventory,
  fireFlareAt: -Infinity,
  sipAt: {} as Record<string, number>,
  roast: {} as Record<string, RoastView>,
  finishingBeer: false,
  pendingTake: null as 'beer' | 'log' | null,
};

/** The slot each takeable item lands in (see `slotContents`). */
const TAKE_SLOT = { beer: 1, log: 2 } as const;

/** Slots as the hand sees them (an emptied bottle lingers while its last sip is animated, see `finishingBeer`). */
export const currentSlots = (
  s: Pick<RoomState, 'pins' | 'inventory'> & Partial<Pick<RoomState, 'finishingBeer' | 'roast' | 'selfId'>>,
) =>
  slotContents(
    s.pins,
    s.finishingBeer && s.inventory.beerSips === null ? { ...s.inventory, beerSips: 0 } : s.inventory,
    s.roast?.[s.selfId ?? '']?.level ?? 0,
  );

/** No roasting now: the previous roast is still animated, or the marshmallows burn (until the server puts them out). */
export const roastBusy = (r: RoastView, now: number): boolean =>
  r.level >= ROAST_MAX || (r.animAt !== null && now - r.animAt < ROAST_ANIM_MS);

/** Our own marshmallow stick. */
export const selectOwnRoast = (s: Pick<RoomState, 'roast' | 'selfId'>): RoastView => s.roast[s.selfId ?? ''] ?? FRESH_ROAST;

let finishTimer: ReturnType<typeof setTimeout> | null = null;
const stopFinishing = () => {
  if (finishTimer) clearTimeout(finishTimer);
  finishTimer = null;
};

/** Puts the held slot away once it has nothing in it (pins spent, bottle emptied, log thrown). */
function dropEmptyHeld(): void {
  const ui = useUi.getState();
  if (heldItemOf(ui.heldSlot, currentSlots(useRoom.getState())) === null) ui.setHeldSlot(null);
}

/** Our votes on a board unit: the sum over its cards. */
export const selectMyUnitVotes = (myVotes: MyVotes, stack: CardStack): number =>
  stack.cards.reduce((sum, c) => sum + (myVotes[c.id] ?? 0), 0);

export const selectIsAdmin = (s: Pick<RoomState, 'selfId' | 'adminIds'>): boolean =>
  s.selfId !== null && s.adminIds.includes(s.selfId);

/** Only a card's author or a room admin may change it (the server enforces the same rule). */
export const canEditCard = (s: Pick<RoomState, 'selfId' | 'adminIds'>, authorId: string): boolean =>
  (s.selfId !== null && s.selfId === authorId) || selectIsAdmin(s);

const seatPos = (seatId: string): [number, number] | null => {
  const seat = SEATS.find((s) => s.id === seatId);
  return seat ? [seat.pos[0], seat.pos[1]] : null;
};

// Card events seen since the last beginCardsFetch(); not React state, nothing renders them.
let touchedSinceFetch = new Set<string>();
let deletedSinceFetch = new Set<string>();
// Votes seen while a card fetch is in flight (null = no fetch pending); overlaid onto the fetched list.
let votesSinceFetch: Map<string, Votes> | null = null;

type Votes = Pick<CardDto, 'votes' | 'votesRev'>;

/** `card` with the vote count of whichever of the two has the higher votesRev (a tie keeps `card`'s). */
const withVotes = (card: CardDto, other: Votes | undefined): CardDto =>
  other && other.votesRev > card.votesRev ? { ...card, votes: other.votes, votesRev: other.votesRev } : card;

const newer = (a: CardDto, b: CardDto | undefined): CardDto =>
  b && Date.parse(b.updatedAt) > Date.parse(a.updatedAt) ? b : a;

/** Upserts live card events; ids deleted since the fetch started are skipped so a late event cannot resurrect them. */
const upsertCards = (cards: Record<string, CardDto>, incoming: CardDto[]): Record<string, CardDto> => {
  const next = { ...cards };
  for (const c of incoming) {
    if (deletedSinceFetch.has(c.id)) continue;
    touchedSinceFetch.add(c.id);
    const cur = next[c.id];
    // Text by updatedAt, votes by votesRev: a late broadcast cannot undo a newer vote count.
    const win = newer(c, cur);
    next[c.id] = withVotes(win, win === c ? cur : c);
  }
  return next;
};

const without = <T>(rec: Record<string, T>, key: string): Record<string, T> => {
  const { [key]: _drop, ...rest } = rec;
  return rest;
};

/** Live state of the current room, driven by server messages (`apply`). */
export const useRoom = create<RoomState>((set, get) => ({
  ...initial,
  fire: freshFire(performance.now()),

  apply(m) {
    const s = get();
    switch (m.t) {
      case 'welcome': {
        // Replaces presence wholesale, so a reconnect never leaves duplicates or ghosts behind.
        const participants: Record<string, ParticipantDto> = {};
        for (const p of m.participants) participants[p.user.id] = p;
        participants[m.self.user.id] = m.self;
        const now = performance.now();
        const roast: Record<string, RoastView> = {};
        for (const p of Object.values(participants)) roast[p.user.id] = roastView(p.roast, now);
        set({ roast, selfId: m.self.user.id, participants, seats: { ...m.seats }, adminIds: m.adminIds, bans: m.bans, bannedUntil: null, voting: m.voting, sortByVotes: m.sortByVotes, pins: m.pins, settings: m.settings, myVotes: m.myVotes, inventory: m.inventory, fire: fromFireDto(m.fire, performance.now()), finishingBeer: false, pendingTake: null });
        stopFinishing();
        dropEmptyHeld();
        return;
      }
      case 'participant_joined': {
        const id = m.participant.user.id;
        set({
          participants: { ...s.participants, [id]: m.participant },
          roast: { ...s.roast, [id]: roastView(m.participant.roast, performance.now(), s.roast[id]?.animAt ?? null) },
        });
        return;
      }
      case 'participant_left': {
        const seats = { ...s.seats };
        for (const [seatId, userId] of Object.entries(seats)) if (userId === m.userId) seats[seatId] = null;
        set({ participants: without(s.participants, m.userId), seats, roast: without(s.roast, m.userId) });
        return;
      }
      case 'transforms': {
        let participants: Record<string, ParticipantDto> | null = null;
        for (const [userId, x, z, yaw, pitch, held] of m.items) {
          if (userId === s.selfId) continue; // our own transform is authoritative locally
          const p = (participants ?? s.participants)[userId];
          if (!p) continue;
          participants ??= { ...s.participants };
          participants[userId] = { ...p, pos: [x, z], yaw, pitch, held: heldFromCode(held) };
        }
        if (participants) set({ participants });
        return;
      }
      case 'seat_changed': {
        const participants = { ...s.participants };
        // Whoever held this seat before no longer does.
        for (const p of Object.values(participants)) {
          if (p.seatId === m.seatId && p.user.id !== m.userId) participants[p.user.id] = { ...p, seatId: null };
        }
        const p = m.userId ? participants[m.userId] : undefined;
        if (p) participants[p.user.id] = { ...p, seatId: m.seatId, pos: seatPos(m.seatId) ?? p.pos };
        set({ participants, seats: { ...s.seats, [m.seatId]: m.userId } });
        return;
      }
      case 'user_updated': {
        const p = s.participants[m.user.id];
        if (p) set({ participants: { ...s.participants, [m.user.id]: { ...p, user: m.user } } });
        return;
      }
      case 'card_created':
      case 'card_updated':
        set({ cards: upsertCards(s.cards, [m.card]) });
        return;
      case 'card_deleted':
        touchedSinceFetch.delete(m.cardId);
        deletedSinceFetch.add(m.cardId);
        set({ cards: without(s.cards, m.cardId) });
        return;
      case 'admins_changed':
        set({ adminIds: m.adminIds });
        return;
      case 'bans_changed':
        set({ bans: m.bans });
        return;
      case 'cards_updated': {
        set({ cards: upsertCards(s.cards, m.cards) });
        return;
      }
      case 'voting_changed':
        set({ voting: m.voting, sortByVotes: m.sortByVotes });
        return;
      case 'votes_changed': {
        const cards = { ...s.cards };
        let changed = false;
        for (const { id, votes, votesRev } of m.cards) {
          const prev = votesSinceFetch?.get(id);
          if (!prev || votesRev > prev.votesRev) votesSinceFetch?.set(id, { votes, votesRev });
          const c = cards[id];
          if (!c) continue;
          // Votes never bump updatedAt, so mark the card: a stale REST list must not overwrite them.
          touchedSinceFetch.add(id);
          cards[id] = withVotes(c, { votes, votesRev });
          changed = true;
        }
        if (changed) set({ cards });
        return;
      }
      case 'settings_changed':
        set({ settings: m.settings });
        return;
      case 'pins_changed':
        get().applyPins(m.pins, m.myVotes);
        return;
      case 'inventory':
        get().applyInventory(m.inventory);
        return;
      case 'sip':
        set({ sipAt: { ...s.sipAt, [m.userId]: performance.now() } });
        return;
      case 'roast': {
        const now = performance.now();
        set({ roast: { ...s.roast, [m.userId]: roastView(m.roast, now, m.anim ? now : null) } });
        // Burnt out: the stick leaves our hand (only if it is the stick we hold).
        if (!m.anim && m.userId === s.selfId && useUi.getState().heldSlot === STICK_SLOT) useUi.getState().setHeldSlot(null);
        return;
      }
      case 'fire': {
        const now = performance.now();
        set(m.flare ? { fire: fromFireDto(m.fire, now), fireFlareAt: now } : { fire: fromFireDto(m.fire, now) });
        return;
      }
      case 'replaced':
        set({ connection: 'replaced' });
        return;
      case 'sit_rejected':
        return; // nothing to undo: the local seat only changes on seat_changed
    }
  },

  beginCardsFetch() {
    touchedSinceFetch = new Set();
    deletedSinceFetch = new Set();
    votesSinceFetch = new Map();
  },
  setCards(list) {
    // The fetched list is the truth as of the fetch start; events received since then are newer.
    const cur = get().cards;
    const cards: Record<string, CardDto> = {};
    for (const c of list) {
      if (deletedSinceFetch.has(c.id)) continue;
      const win = newer(c, cur[c.id]);
      cards[c.id] = withVotes(win, win === c ? cur[c.id] : c);
    }
    // Events since the fetch started are newer than the list, even when updatedAt ties (votes never bump it).
    for (const id of touchedSinceFetch) {
      const c = cur[id];
      const fetched = cards[id];
      if (c && !(fetched && Date.parse(fetched.updatedAt) > Date.parse(c.updatedAt))) cards[id] = withVotes(c, fetched);
    }
    if (votesSinceFetch) {
      for (const [id, votes] of votesSinceFetch) {
        const c = cards[id];
        if (c) cards[id] = withVotes(c, votes);
      }
      votesSinceFetch = null;
    }
    set({ cards });
  },
  applyPins(pins, myVotes) {
    set(myVotes ? { pins, myVotes } : { pins });
    dropEmptyHeld();
  },
  beginTake(item) {
    set({ pendingTake: item });
  },
  applyInventory(inventory) {
    const s = get();
    const taken = s.pendingTake;
    if (taken) {
      // The answer to our take: the item now in the inventory goes straight into the hand; a rejection just clears.
      set({ pendingTake: null });
      if (taken === 'beer' ? inventory.beerSips !== null : inventory.log) {
        stopFinishing();
        set({ inventory, finishingBeer: false });
        useUi.getState().setHeldSlot(TAKE_SLOT[taken]);
        return;
      }
    }
    const holdingBeer = heldItemOf(useUi.getState().heldSlot, currentSlots(s)) === 'beer';
    const sinceSip = performance.now() - (s.sipAt[s.selfId ?? ''] ?? -Infinity);
    stopFinishing();
    if (inventory.beerSips === null && holdingBeer && sinceSip < SIP_ANIM_MS) {
      // The last sip: let everyone see it to the end before the bottle leaves the hand.
      set({ inventory, finishingBeer: true });
      finishTimer = setTimeout(() => {
        finishTimer = null;
        set({ finishingBeer: false });
        dropEmptyHeld();
      }, SIP_ANIM_MS - sinceSip);
      return;
    }
    set({ inventory, finishingBeer: false });
    dropEmptyHeld();
  },
  setRoom(room) {
    set({ room });
  },
  setConnection(connection) {
    set({ connection });
  },
  setBanned(bannedUntil) {
    set({ bannedUntil });
  },
  reset() {
    touchedSinceFetch = new Set();
    deletedSinceFetch = new Set();
    votesSinceFetch = null;
    stopFinishing();
    set({ ...initial, fire: freshFire(performance.now()) });
    useUi.getState().setHeldSlot(null);
    useDrunk.getState().reset();
  },
}));

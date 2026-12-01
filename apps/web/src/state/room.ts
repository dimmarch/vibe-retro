import { create } from 'zustand';
import { SCENE, SEATS, type CardDto, type ParticipantDto, type RoomDto, type ServerMessage } from '@campfire/shared';

export type Connection = 'idle' | 'connecting' | 'open' | 'closed' | 'replaced' | 'not_found';

type RoomState = {
  room: RoomDto | null;
  selfId: string | null;
  participants: Record<string, ParticipantDto>;
  /** seatId → occupying userId (null = free). */
  seats: Record<string, string | null>;
  cards: Record<string, CardDto>;
  connection: Connection;
  apply(m: ServerMessage): void;
  /** Marks the start of a REST card fetch: card events from now on win over its (older) result. */
  beginCardsFetch(): void;
  /** Merges a REST card list (see `beginCardsFetch`). */
  setCards(c: CardDto[]): void;
  setRoom(room: RoomDto | null): void;
  setConnection(c: Connection): void;
  reset(): void;
};

const initial = {
  room: null,
  selfId: null,
  participants: {},
  seats: {},
  cards: {},
  connection: 'idle' as Connection,
};

const seatPos = (seatId: string): [number, number] | null => {
  const seat = SEATS.find((s) => s.id === seatId);
  return seat ? [seat.pos[0], seat.pos[1]] : null;
};

// Card events seen since the last beginCardsFetch(); not React state, nothing renders them.
let touchedSinceFetch = new Set<string>();
let deletedSinceFetch = new Set<string>();

const newer = (a: CardDto, b: CardDto | undefined): CardDto =>
  b && Date.parse(b.updatedAt) > Date.parse(a.updatedAt) ? b : a;

const without = <T>(rec: Record<string, T>, key: string): Record<string, T> => {
  const { [key]: _drop, ...rest } = rec;
  return rest;
};

/** Live state of the current room, driven by server messages (`apply`). */
export const useRoom = create<RoomState>((set, get) => ({
  ...initial,

  apply(m) {
    const s = get();
    switch (m.t) {
      case 'welcome': {
        // Replaces presence wholesale, so a reconnect never leaves duplicates or ghosts behind.
        const participants: Record<string, ParticipantDto> = {};
        for (const p of m.participants) participants[p.user.id] = p;
        participants[m.self.user.id] = m.self;
        set({ selfId: m.self.user.id, participants, seats: { ...m.seats } });
        return;
      }
      case 'participant_joined':
        set({ participants: { ...s.participants, [m.participant.user.id]: m.participant } });
        return;
      case 'participant_left': {
        const seats = { ...s.seats };
        for (const [seatId, userId] of Object.entries(seats)) if (userId === m.userId) seats[seatId] = null;
        set({ participants: without(s.participants, m.userId), seats });
        return;
      }
      case 'transforms': {
        let participants: Record<string, ParticipantDto> | null = null;
        for (const [userId, x, z, yaw, pitch] of m.items) {
          if (userId === s.selfId) continue; // our own transform is authoritative locally
          const p = (participants ?? s.participants)[userId];
          if (!p) continue;
          participants ??= { ...s.participants };
          participants[userId] = { ...p, pos: [x, z], yaw, pitch };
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
        touchedSinceFetch.add(m.card.id);
        set({ cards: { ...s.cards, [m.card.id]: newer(m.card, s.cards[m.card.id]) } });
        return;
      case 'card_deleted':
        touchedSinceFetch.delete(m.cardId);
        deletedSinceFetch.add(m.cardId);
        set({ cards: without(s.cards, m.cardId) });
        return;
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
  },
  setCards(list) {
    // The fetched list is the truth as of the fetch start; events received since then are newer.
    const cur = get().cards;
    const cards: Record<string, CardDto> = {};
    for (const c of list) {
      if (!deletedSinceFetch.has(c.id)) cards[c.id] = newer(c, cur[c.id]);
    }
    for (const id of touchedSinceFetch) {
      const c = cur[id];
      if (c && !cards[id]) cards[id] = c;
    }
    set({ cards });
  },
  setRoom(room) {
    set({ room });
  },
  setConnection(connection) {
    set({ connection });
  },
  reset() {
    touchedSinceFetch = new Set();
    deletedSinceFetch = new Set();
    set({ ...initial });
  },
}));

/** Nearest free seat within sitting distance (1.5 m) of `pos`, or null. */
export function nearestFreeSeat(pos: [number, number], seats: Record<string, string | null>): string | null {
  let best: string | null = null;
  let bestDist: number = SCENE.sitDistance;
  for (const seat of SEATS) {
    if (seats[seat.id]) continue;
    const d = Math.hypot(seat.pos[0] - pos[0], seat.pos[1] - pos[1]);
    if (d <= bestDist) {
      best = seat.id;
      bestDist = d;
    }
  }
  return best;
}

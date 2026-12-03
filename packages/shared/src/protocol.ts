import { z } from 'zod';
import type { CardType } from './constants';
import type { Outfit } from './outfit';
import type { Avatar } from './schemas';

export type UserDto = { id: string; name: string; avatar: Avatar; outfit: Outfit };
/** A photo in the shared gallery. `mine`: the caller (X-Campfire-User) authored it; author ids are never sent. */
export type GalleryPhotoDto = { ref: string; mine: boolean };
export type RoomSettings = { pinsPerUser: number; maxVotesPerCard: number; oneVotePerCard: boolean };
/** cardId -> how many pins the current user has put on it. Only ever sent to that user. */
export type MyVotes = Record<string, number>;
export type VoteResponse = { pins: number; votes: number; myVotes: MyVotes };
export type RoomDto = { id: string; name: string; createdAt: string; voting: boolean; sortByVotes: boolean; settings: RoomSettings };
export type RecentRoomDto = RoomDto & { lastVisitedAt: string };
export type CardDto = {
  id: string;
  roomId: string;
  type: CardType;
  text: string;
  author: { id: string; name: string; avatar: Avatar };
  createdAt: string;
  updatedAt: string;
  stackId: string | null;
  stackPos: number | null;
  votes: number;
  /** Grows with every change to `votes`: of two vote counts for a card, the higher rev is the newer. */
  votesRev: number;
};
export type Held = 'pin' | 'beer' | 'log' | 'stick' | null;
export type HeldCode = 0 | 1 | 2 | 3 | 4;
const HELD_BY_CODE: Held[] = [null, 'pin', 'beer', 'log', 'stick'];
export const heldCode = (h: Held): HeldCode => HELD_BY_CODE.indexOf(h) as HeldCode;
export const heldFromCode = (c: number): Held => HELD_BY_CODE[c] ?? null;
/** What the current user carries besides the held item: a bottle with sips left (null = none) and a log. */
export type Inventory = { beerSips: number | null; log: boolean };
export const EMPTY_INVENTORY: Inventory = { beerSips: null, log: false };
export type FireDto = { level: number; extraMs: number };
export const BOTTLE_SIPS = 3;
export const SIP_MIN_GAP_MS = 600;
export const SIP_ANIM_MS = 800;
/** Marshmallows on the stick: 0 white, 1 light beige, 2 almost black, 3 black and burning. */
export type RoastLevel = 0 | 1 | 2 | 3;
/** `burnLeftMs`: time until burning marshmallows go out (null = not burning). */
export type RoastDto = { level: RoastLevel; burnLeftMs: number | null };
export const NO_ROAST: RoastDto = { level: 0, burnLeftMs: null };
export const ROAST_MAX = 3;
/** One roast: the stick goes into the fire and back; the next roast is accepted only after it. */
export const ROAST_ANIM_MS = 2500;
export const ROAST_BURN_MS = 30_000;
export type BanDto = { userId: string; name: string; until: string };
export type ParticipantDto = {
  user: UserDto;
  seatId: string | null;
  pos: [number, number];
  yaw: number;
  pitch: number;
  connected: boolean;
  held: Held;
  roast: RoastDto;
};

const num = z.number().finite();

export const ClientMessageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('transform'), pos: z.tuple([num, num]), yaw: num, pitch: num, held: z.enum(['pin', 'beer', 'log', 'stick']).nullable().optional() }),
  z.object({ t: z.literal('take'), item: z.enum(['beer', 'log']) }),
  z.object({ t: z.literal('sip') }),
  z.object({ t: z.literal('feed_fire') }),
  z.object({ t: z.literal('roast') }),
  z.object({ t: z.literal('sit'), seatId: z.string().min(1) }),
  z.object({ t: z.literal('sit_auto') }),
  z.object({ t: z.literal('stand') }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export type ServerMessage =
  | { t: 'welcome'; self: ParticipantDto; participants: ParticipantDto[]; seats: Record<string, string | null>; adminIds: string[]; bans: BanDto[]; voting: boolean; sortByVotes: boolean; pins: number | null; settings: RoomSettings; myVotes: MyVotes; inventory: Inventory; fire: FireDto }
  /** Upsert: a newcomer, or a presence refresh (went offline within grace / came back) of an existing one. */
  | { t: 'participant_joined'; participant: ParticipantDto }
  | { t: 'participant_left'; userId: string }
  | { t: 'transforms'; items: [userId: string, x: number, z: number, yaw: number, pitch: number, held: HeldCode][] }
  | { t: 'seat_changed'; seatId: string; userId: string | null }
  | { t: 'sit_rejected'; seatId: string; reason: 'taken' | 'far' | 'unknown' }
  | { t: 'sit_rejected'; reason: 'full' }
  | { t: 'card_created'; card: CardDto }
  | { t: 'card_updated'; card: CardDto }
  | { t: 'card_deleted'; cardId: string }
  | { t: 'admins_changed'; adminIds: string[] }
  | { t: 'cards_updated'; cards: CardDto[] }
  | { t: 'bans_changed'; bans: BanDto[] }
  | { t: 'user_updated'; user: UserDto }
  | { t: 'voting_changed'; voting: boolean; sortByVotes: boolean }
  | { t: 'settings_changed'; settings: RoomSettings }
  | { t: 'pins_changed'; pins: number | null; myVotes: MyVotes }
  | { t: 'votes_changed'; cards: { id: string; votes: number; votesRev: number }[] }
  | { t: 'inventory'; inventory: Inventory }
  | { t: 'sip'; userId: string }
  | { t: 'fire'; fire: FireDto; flare: boolean }
  /** `anim`: a new roast (play the stick-in-the-fire move); false: burnt marshmallows went out (fresh stick). */
  | { t: 'roast'; userId: string; roast: RoastDto; anim: boolean }
  | { t: 'replaced' };

export const photoUrl = (avatar: Avatar): string =>
  avatar.kind === 'upload' ? `/api/photos/${avatar.ref}` : `/api/presets/photos/${avatar.ref}`;


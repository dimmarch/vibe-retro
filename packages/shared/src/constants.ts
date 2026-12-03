import type { RoomSettings } from './protocol';

export const LIMITS = { name: 32, roomName: 64, cardText: 500 } as const;

export const TOP_KINDS = ['tshirt', 'hoodie', 'sweater', 'jacket', 'vest'] as const;
export type TopKind = (typeof TOP_KINDS)[number];

export const BOTTOM_KINDS = ['jeans', 'shorts', 'pants'] as const;
export type BottomKind = (typeof BOTTOM_KINDS)[number];

export type ColorId =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'teal'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'brown'
  | 'gray';

export const PALETTE: readonly { id: ColorId; hex: string }[] = [
  { id: 'red', hex: '#9c4a3c' },
  { id: 'orange', hex: '#b8743a' },
  { id: 'yellow', hex: '#c9a85a' },
  { id: 'green', hex: '#5f6e3a' },
  { id: 'teal', hex: '#3f6b66' },
  { id: 'blue', hex: '#3f5873' },
  { id: 'purple', hex: '#5e4a63' },
  { id: 'pink', hex: '#b07a74' },
  { id: 'brown', hex: '#6b4a33' },
  { id: 'gray', hex: '#6e6e68' },
];

export const CARD_TYPES = ['good', 'bad', 'idea'] as const;
export type CardType = (typeof CARD_TYPES)[number];

export const CARD_TYPE_LABELS: Record<CardType, string> = {
  good: 'Хорошо',
  bad: 'Плохо',
  idea: 'Предложения',
};

export const CARD_TYPE_COLORS: Record<CardType, string> = {
  good: '#4fa34f',
  bad: '#d64545',
  idea: '#e6c235',
};

export const SCENE = {
  logRadius: 2.8,
  walkRadius: 12,
  interactDistance: 2.5,
  logCount: 5,
  seatsPerLog: 2,
} as const;

export const DEFAULT_ROOM_SETTINGS: RoomSettings = { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false };
export const SETTINGS_LIMITS = { pinsPerUser: [1, 20], maxVotesPerCard: [1, 50], grant: [1, 20] } as const;

export const BAN_MS = 10 * 60 * 1000;
export const CLOSE_BANNED = 4403;

/** Pin spots drawn per unit on the 3D board (visual only; the vote limit is settings.maxVotesPerCard). */
export const MAX_VOTES_PER_UNIT = 10;
export const INVENTORY_SLOTS = 4;

/** Room ids: short, lowercase and digits only, so links are easy to read and type. */
export const ROOM_ID_LENGTH = 6;
export const ROOM_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
export const ROOM_ID_RE = /^[0-9a-z]{6}$/;

/**
 * Header carrying the caller's user id. Not `X-User-Id`: some hosting proxies strip or overwrite that one.
 * The API still accepts `X-User-Id` from older clients.
 */
export const USER_ID_HEADER = 'X-Campfire-User';

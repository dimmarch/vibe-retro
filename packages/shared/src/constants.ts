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
  { id: 'red', hex: '#d64545' },
  { id: 'orange', hex: '#e8832a' },
  { id: 'yellow', hex: '#e6c235' },
  { id: 'green', hex: '#4fa34f' },
  { id: 'teal', hex: '#2fa3a0' },
  { id: 'blue', hex: '#3d6fd1' },
  { id: 'purple', hex: '#8a55c4' },
  { id: 'pink', hex: '#df7aa8' },
  { id: 'brown', hex: '#8a5a3a' },
  { id: 'gray', hex: '#8a8f98' },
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

export const BAN_MS = 10 * 60 * 1000;
export const CLOSE_BANNED = 4403;

export const PINS_PER_BOX = 3;
export const MAX_VOTES_PER_UNIT = 10;
export const INVENTORY_SLOTS = 4;

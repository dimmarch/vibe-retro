/**
 * Pixel face presets (16×16), drawn as character grids. The front of a cubic head shows the whole grid,
 * so skin (or fur) fills the face and the hair fringe meets the hair-coloured sides of the head.
 * Pixel (0,15) is the skin/fur marker the client reads to colour the neck and hands.
 */

export const SIZE = 16;
export const HAIR = '#4a2f1b';
export const SKIN_TONES: readonly string[] = ['#f1c7a0', '#e0a878', '#c68a5c', '#9c6644', '#6e4630'];

export type Face = { id: string; grid: string[]; colors: Record<string, string>; marker: string };

export type HumanOpts = {
  hair: 'straight' | 'side' | 'short' | 'bangs';
  long?: boolean;
  brow: 'flat' | 'raised';
  eyes: 'block' | 'white' | 'dot';
  mouth: 'smile' | 'flat' | 'open';
  blush?: boolean;
  beard?: boolean;
  glasses?: boolean;
  skin: string;
};

const FRINGES: Record<HumanOpts['hair'], number[]> = {
  straight: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
  side: [5, 5, 4, 4, 4, 3, 3, 2, 2, 2, 2, 2, 2, 3, 3, 4],
  short: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  bangs: [4, 4, 3, 3, 4, 3, 3, 4, 3, 3, 4, 3, 3, 4, 4, 4],
};

/** Linear mix of two #rrggbb colours, t=0 → a, t=1 → b. */
function mix(a: string, b: string, t: number): string {
  const ca = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const cb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${ca.map((v, i) => Math.round(v + (cb[i]! - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

export function humanFace(id: string, o: HumanOpts): Face {
  const g = Array.from({ length: SIZE }, () => Array<string>(SIZE).fill('.'));
  const set = (x: number, y: number, ch: string) => {
    if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) g[y]![x] = ch;
  };

  FRINGES[o.hair].forEach((h, x) => {
    for (let y = 0; y < h; y++) set(x, y, 'H');
  });
  for (let y = 0; y < (o.long ? 12 : 6); y++) {
    set(0, y, 'H');
    set(15, y, 'H');
    if (o.long) {
      set(1, y, 'H');
      set(14, y, 'H');
    }
  }

  const by = o.brow === 'raised' ? 5 : 6;
  for (const x of [3, 4, 5, 10, 11, 12]) set(x, by, 'H');

  if (o.eyes === 'dot') {
    for (const x of [4, 11]) {
      set(x, 8, 'E');
      set(x, 9, 'E');
    }
  } else if (o.eyes === 'white') {
    for (const [a, b] of [[3, 4], [11, 12]] as const) {
      set(a, 8, 'W');
      set(b, 8, 'E');
      set(a, 9, 'W');
      set(b, 9, 'E');
    }
  } else {
    for (const [a, b] of [[4, 5], [10, 11]] as const) {
      set(a, 8, 'E');
      set(b, 8, 'W');
      set(a, 9, 'E');
      set(b, 9, 'E');
    }
  }

  set(7, 10, 'S');
  set(8, 10, 'S');
  set(7, 11, 'S');

  if (o.blush) for (const x of [3, 4, 11, 12]) set(x, 11, 'P');

  // Beard never reaches column 0, so the (0,15) skin marker survives.
  if (o.beard) {
    for (let y = 11; y < SIZE; y++) for (let x = 2; x < 14; x++) if (y > 12 || x < 4 || x > 11) set(x, y, 'H');
  }

  if (o.mouth === 'smile') {
    set(5, 12, 'M');
    set(10, 12, 'M');
    for (const x of [6, 7, 8, 9]) set(x, 13, 'M');
  } else if (o.mouth === 'flat') {
    for (const x of [6, 7, 8, 9]) set(x, 13, 'M');
  } else {
    for (const x of [6, 7, 8, 9]) {
      set(x, 12, 'M');
      set(x, 13, 'M');
    }
    set(7, 13, 'T');
    set(8, 13, 'T');
  }

  if (o.glasses) {
    for (const [a, b] of [[2, 6], [9, 13]] as const) {
      for (let x = a; x <= b; x++) {
        set(x, 7, 'G');
        set(x, 10, 'G');
      }
      for (const y of [8, 9]) {
        set(a, y, 'G');
        set(b, y, 'G');
      }
    }
    set(7, 8, 'G');
    set(8, 8, 'G');
  }

  return {
    id,
    grid: g.map((r) => r.join('')),
    colors: {
      '.': o.skin,
      H: HAIR,
      E: '#2a1b12',
      W: '#f4ece0',
      S: mix(o.skin, '#000000', 0.12),
      P: mix(o.skin, '#d04a4a', 0.35),
      M: mix(o.skin, '#3a1208', 0.6),
      T: '#c45a5a',
      G: '#2b2b2b',
    },
    marker: o.skin,
  };
}

const [T1, T2, T3, T4, T5] = SKIN_TONES as [string, string, string, string, string];

/** Fixed, hand-picked mix: each skin tone four times, no two faces alike. */
export const HUMANS: readonly HumanOpts[] = [
  { skin: T1, hair: 'straight', eyes: 'block', brow: 'flat', mouth: 'smile' },
  { skin: T1, hair: 'bangs', long: true, eyes: 'white', brow: 'raised', mouth: 'smile', blush: true },
  { skin: T1, hair: 'short', eyes: 'dot', brow: 'flat', mouth: 'flat', beard: true },
  { skin: T1, hair: 'side', eyes: 'white', brow: 'flat', mouth: 'open', glasses: true },
  { skin: T2, hair: 'side', eyes: 'white', brow: 'raised', mouth: 'smile', blush: true },
  { skin: T2, hair: 'short', eyes: 'block', brow: 'flat', mouth: 'open', beard: true },
  { skin: T2, hair: 'straight', long: true, eyes: 'dot', brow: 'flat', mouth: 'smile' },
  { skin: T2, hair: 'bangs', eyes: 'block', brow: 'raised', mouth: 'flat', glasses: true },
  { skin: T3, hair: 'bangs', long: true, eyes: 'block', brow: 'flat', mouth: 'open', blush: true },
  { skin: T3, hair: 'straight', eyes: 'white', brow: 'flat', mouth: 'flat', glasses: true },
  { skin: T3, hair: 'side', eyes: 'dot', brow: 'raised', mouth: 'smile', beard: true },
  { skin: T3, hair: 'short', eyes: 'white', brow: 'raised', mouth: 'smile', glasses: true, blush: true },
  { skin: T4, hair: 'short', eyes: 'block', brow: 'flat', mouth: 'smile' },
  { skin: T4, hair: 'side', long: true, eyes: 'white', brow: 'flat', mouth: 'smile', blush: true },
  { skin: T4, hair: 'straight', eyes: 'block', brow: 'raised', mouth: 'flat', beard: true, glasses: true },
  { skin: T4, hair: 'bangs', eyes: 'dot', brow: 'flat', mouth: 'open' },
  { skin: T5, hair: 'straight', eyes: 'white', brow: 'raised', mouth: 'smile' },
  { skin: T5, hair: 'bangs', long: true, eyes: 'dot', brow: 'flat', mouth: 'smile', blush: true },
  { skin: T5, hair: 'side', eyes: 'block', brow: 'raised', mouth: 'open', beard: true },
  { skin: T5, hair: 'short', eyes: 'white', brow: 'flat', mouth: 'flat', glasses: true },
];

function animal(id: string, rows: string[], colors: Record<string, string>): Face {
  const grid = Array.from({ length: SIZE }, (_, y) => (rows[y] ?? '').padEnd(SIZE, '.').slice(0, SIZE));
  return { id, grid, colors, marker: colors['.']! };
}

export const ANIMALS: readonly Face[] = [
  animal(
    'animal-bear',
    ['DDD..........DDD', 'DPD..........DPD', 'DDD..........DDD', '', '', '',
     '...EW......WE...', '...EE......EE...', '',
     '.....LLLLLL.....', '....LLLNNLLL....', '....LLLNNLLL....', '....LLLLMLLL....', '....LLMLLMLL....', '.....LLLLLL.....', ''],
    { '.': '#7a5236', D: '#4e3322', P: '#b0806a', L: '#c9a27a', E: '#1a1410', W: '#f4ece0', N: '#2a1c16', M: '#5a3a26' },
  ),
  animal(
    'animal-fox',
    ['DD............DD', '.DD..........DD.', '', '', '', '',
     '...EW......WE...', '...EE......EE...', 'L..............L', 'LL....LLLL....LL', 'LLL..LLLLLL..LLL',
     'LLLLLLLNNLLLLLLL', 'LLLLLLLNNLLLLLLL', '.LLLLLMLLMLLLLL.', '.LLLLLLLLLLLLLL.', '..LLLLLLLLLLLL..'],
    { '.': '#b0653c', D: '#3a2a22', L: '#e6dccb', E: '#1a1410', W: '#f4ece0', N: '#2a1c16', M: '#7a5a4a' },
  ),
  animal(
    'animal-raccoon',
    ['DD............DD', 'DLD..........DLD', 'DDD..........DDD', '', 'LLLL........LLLL',
     'DDDDDD....DDDDDD', 'DDDWEDD..DDEWDDD', 'DDDEEDD..DDEEDDD', '.DDDDD....DDDDD.',
     '......LLLL......', '.....LLNNLL.....', '.....LLNNLL.....', '......LMML......'],
    { '.': '#86857f', D: '#2e2e2c', L: '#d8d6d0', E: '#0e0e0e', W: '#f4f4f0', N: '#1a1a1a', M: '#555555' },
  ),
  animal(
    'animal-cat',
    ['D..............D', 'DP............PD', 'DDD..........DDD', '.....D.D.D......', '.....D.D.D......', '',
     '...GEG....GEG...', '...GEG....GEG...', '',
     '......LLLL......', '.....LLPPLL.....', 'DD...LLLLLL...DD', '....LLMLLMLL....', 'DD...LLLLLL...DD'],
    { '.': '#b58a5e', D: '#7a5534', P: '#d09080', L: '#ead8c0', E: '#1a1410', G: '#7d9a4a', M: '#6a4a3a' },
  ),
  animal(
    'animal-owl',
    ['DD............DD', '.DD..........DD.', '',
     '..LLLL....LLLL..', '.LLYYLL..LLYYLL.', '.LYEEYL..LYEEYL.', '.LYEEYL..LYEEYL.', '.LLYYLL..LLYYLL.', '..LLLL.BB.LLLL..',
     '.......BB.......', '', '..D..D..D..D..D.', '...D..D..D..D...', '..D..D..D..D..D.'],
    { '.': '#7a6650', D: '#4e3e2e', L: '#d8c8a8', Y: '#d9a441', E: '#1a1410', B: '#a8742e' },
  ),
  animal(
    'animal-frog',
    ['', '', '', '', '',
     '..WWWW....WWWW..', '..WEEW....WEEW..', '..WEEW....WEEW..', '..WWWW....WWWW..', '', '',
     '..M..........M..', '...MMMMMMMMMM...'],
    { '.': '#6f8a4e', W: '#e8e4c8', E: '#1a1a12', M: '#3e5030' },
  ),
];

export const FACES: readonly Face[] = [...HUMANS.map((o, i) => humanFace(`human-${i + 1}`, o)), ...ANIMALS];

/** Raw 16×16 RGBA pixels, fully opaque. */
export function toRgba(face: Face): Buffer {
  const buf = Buffer.alloc(SIZE * SIZE * 4);
  face.grid.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const hex = face.colors[ch]!;
      const o = (y * SIZE + x) * 4;
      buf[o] = parseInt(hex.slice(1, 3), 16);
      buf[o + 1] = parseInt(hex.slice(3, 5), 16);
      buf[o + 2] = parseInt(hex.slice(5, 7), 16);
      buf[o + 3] = 255;
    }),
  );
  return buf;
}

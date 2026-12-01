import { CanvasTexture, LinearFilter, NearestFilter, RepeatWrapping, SRGBColorSpace } from 'three';

export type PixelKind = 'bark' | 'grass' | 'planks' | 'leaves' | 'cloth' | 'denim' | 'skin' | 'hair' | 'stone';

const SIZE = 16;
const NOISE = 0.12;

const cache = new Map<string, CanvasTexture>();

// Deterministic PRNG so the same key always yields the same pixels.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function parseHex(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** Darkens a hex color by `amount` (0..1), e.g. 0.25 → 25% darker. */
export function shadeHex(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  const k = 1 - amount;
  return `#${[r, g, b].map((c) => clamp255(c * k).toString(16).padStart(2, '0')).join('')}`;
}

// Kind-specific structure on top of the base noise (brightness multiplier per pixel).
function pattern(kind: PixelKind, x: number, y: number, columnShade: number[]): number {
  switch (kind) {
    case 'bark':
      return columnShade[x]!;
    case 'planks':
      return y % 4 === 3 ? 0.75 : (x + (y >> 2) * 5) % 16 === 0 ? 0.85 : 1;
    case 'denim':
      return (x + y) % 4 === 0 ? 0.9 : 1;
    case 'cloth':
      return y % 2 === 0 ? 1 : 0.96;
    default:
      return 1;
  }
}

/** Colour of pixel (x, y) of a 16×16 cut log end: growth rings around the centre, bark rim outside. */
export function logEndColor(x: number, y: number): string {
  const d = Math.hypot(x - 7.5, y - 7.5);
  return d > 6.6 ? '#5a3a20' : Math.round(d) % 3 === 0 ? '#9c7244' : '#c49a64';
}

let logEnd: CanvasTexture | null = null;

/** Cut end of a log or stump (pixel growth rings); maps onto a cylinder cap's circular UVs. One shared texture. */
export function makeLogEndTexture(): CanvasTexture {
  if (logEnd) return logEnd;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        ctx.fillStyle = logEndColor(x, y);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  logEnd = new CanvasTexture(canvas);
  logEnd.magFilter = NearestFilter;
  logEnd.minFilter = NearestFilter;
  logEnd.generateMipmaps = false;
  logEnd.colorSpace = SRGBColorSpace;
  return logEnd;
}

/** Decor cut wood (woodpile log ends, stump top): 32 px so the growth rings can be thin. */
export const CUT_WOOD = { size: 32, bark: '#5a3a20', wood: '#c49a64', ring: '#9c7244' } as const;

/** Pixel (x, y) of the decor cut: bark rim, two 1-px growth rings and a small pith on light wood. */
export function cutWoodColor(x: number, y: number): string {
  const c = CUT_WOOD.size / 2 - 0.5;
  const d = Math.hypot(x - c, y - c);
  if (d > 13.4) return CUT_WOOD.bark;
  if (d < 1 || Math.abs(d - 5) < 0.5 || Math.abs(d - 9.5) < 0.5) return CUT_WOOD.ring;
  return CUT_WOOD.wood;
}

let cutWood: CanvasTexture | null = null;

export function makeCutWoodTexture(): CanvasTexture {
  if (cutWood) return cutWood;
  const canvas = document.createElement('canvas');
  canvas.width = CUT_WOOD.size;
  canvas.height = CUT_WOOD.size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (let y = 0; y < CUT_WOOD.size; y++) {
      for (let x = 0; x < CUT_WOOD.size; x++) {
        ctx.fillStyle = cutWoodColor(x, y);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  cutWood = new CanvasTexture(canvas);
  cutWood.magFilter = NearestFilter;
  cutWood.minFilter = NearestFilter;
  cutWood.generateMipmaps = false;
  cutWood.colorSpace = SRGBColorSpace;
  return cutWood;
}

/** 16×16 procedural low-res texture with ±12% brightness noise, nearest filtering, cached by `kind|hex|seed`. */
export function makePixelTexture(kind: PixelKind, baseHex: string, seed = 1): CanvasTexture {
  const key = `${kind}|${baseHex}|${seed}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rand = mulberry32(hashString(key));
    const [r, g, b] = parseHex(baseHex);
    const columnShade = Array.from({ length: SIZE }, () => (rand() < 0.3 ? 0.8 : 1));
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        let k = (1 + (rand() * 2 - 1) * NOISE) * pattern(kind, x, y, columnShade);
        if (kind === 'leaves' && rand() < 0.12) k *= 0.6;
        ctx.fillStyle = `rgb(${clamp255(r * k)},${clamp255(g * k)},${clamp255(b * k)})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  const tex = new CanvasTexture(canvas);
  tex.magFilter = NearestFilter;
  tex.minFilter = NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export const NAME_FONT = 'bold 32px "JetBrains Mono", monospace';

let nameFontLoad: Promise<unknown> | null = null;
/** Resolves once the name-plate web font is usable in canvas (or immediately where the Font Loading API is absent). */
export function nameFontReady(): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  nameFontLoad ??= document.fonts.load(NAME_FONT).catch(() => undefined);
  return nameFontLoad;
}

/** Name plate texture (not cached: owner disposes it). Returns the texture and its aspect ratio. */
export function makeNameTexture(name: string): { texture: CanvasTexture; aspect: number } {
  const font = NAME_FONT;
  const height = 56;
  const pad = 14;
  const canvas = document.createElement('canvas');
  const measure = canvas.getContext('2d');
  let width = 64;
  if (measure) {
    measure.font = font;
    width = Math.max(64, Math.ceil(measure.measureText(name).width) + pad * 2);
  }
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, width, height);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(name, width / 2, height / 2 + 2);
  }
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = SRGBColorSpace;
  return { texture, aspect: width / height };
}

const tiledCache = new Map<string, CanvasTexture>();

/** `makePixelTexture` repeated `rx`×`ry` times across a face (shares the pixel source), cached. */
export function makeTiledTexture(kind: PixelKind, baseHex: string, rx: number, ry: number, seed = 1): CanvasTexture {
  const key = `${kind}|${baseHex}|${seed}|${rx}x${ry}`;
  const hit = tiledCache.get(key);
  if (hit) return hit;
  const tex = makePixelTexture(kind, baseHex, seed).clone();
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.needsUpdate = true;
  tiledCache.set(key, tex);
  return tex;
}

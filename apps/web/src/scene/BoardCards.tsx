import { useEffect, useMemo, useRef, useState } from 'react';
import { CanvasTexture, MeshBasicMaterial, NearestFilter, PlaneGeometry, SRGBColorSpace } from 'three';
import { CARD_TYPE_COLORS, groupStacks, MAX_VOTES_PER_UNIT, photoUrl, type CardDto } from '@campfire/shared';
import { selectMyUnitVotes, useRoom } from '../state/room';
import { BOARD_SURFACE, boardTextMaterial } from './Board';
import { layoutBoard, type BoardItem } from './boardLayout';
import { pinSpots, pinTilt } from './boardPins';
import { PinMesh } from './Pin';
import { getAvatar, onAvatarLoad } from './avatarImages';

export const TEX_W = 256;
export const TEX_H = 160;
const TEXT_FONT = 'bold 18px "JetBrains Mono", monospace';
const AUTHOR_FONT = 'bold 14px "JetBrains Mono", monospace';
const PREVIEW_CHARS = 60;
const MAX_LINES = 5;
const LINE_H = 21;
const PAD = 12;
// Above the column dividers (z = +0.01, see BOARD_SURFACE); later cards slightly in front when overlapping,
// each step several depth-buffer steps wide even from the far seats (near 0.05 m, 24-bit depth).
const CARD_Z = 0.012;
const OVERLAP_DZ = 0.0008;
const MAX_UNDERLAYS = 2;
const UNDERLAY_OFFSET = 0.02;
const BADGE_FONT = 'bold 16px "JetBrains Mono", monospace';
// Invisible raycast target per unit (`card:<topId>`), just in front of its top plate.
const HITBOX_DZ = 0.004;
// Pins: scale per card scale, tilt of the needle away from the board normal (head up), and how deep
// (pin-local metres along the needle) the tip sits behind the card face.
const PIN_SCALE = 0.7;
const PIN_TILT = 0.5;
const PIN_INSERT = 0.05;
const PIN_DIR = [0, Math.sin(PIN_TILT), Math.cos(PIN_TILT)] as const;
// Texture frame: dark, or white on a unit holding my vote (for my eyes only: myVotes is mine alone).
const BORDER = 4;
const BORDER_COLOR = '#1a1008';
const MINE_BORDER_COLOR = '#ffffff';
// Footer: author photo (square, dark frame) and name, bottom-left; the stack's «×N» badge bottom-right.
const AVATAR = 24;
const AVATAR_PLACEHOLDER = '#e0a878';
const BADGE_H = 24;
const BADGE_MARGIN = 8;
const FOOTER_Y = TEX_H - BADGE_MARGIN - AVATAR;
// Vote badge pin head (texture px).
const PIN_HEAD_R = 6;
const PIN_RED = '#c62828';

const plane = new PlaneGeometry(1, 1);
const hitboxMat = new MeshBasicMaterial({ visible: false });
/** The vote count texture badge: only when the unit has more votes than pins can show. */
const starBadge = (votes: number) => (votes > MAX_VOTES_PER_UNIT ? votes : 0);

/** Greedy word wrap; words longer than a line are split by characters. */
export function wrapText(measure: (s: string) => number, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  const push = (s: string) => {
    lines.push(s);
    return lines.length >= maxLines;
  };
  for (const para of text.split('\n')) {
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= maxWidth) {
        line = next;
        continue;
      }
      if (line && push(line)) return lines;
      line = '';
      let rest = word;
      while (measure(rest) > maxWidth) {
        let cut = 1;
        while (cut < rest.length && measure(rest.slice(0, cut + 1)) <= maxWidth) cut++;
        if (push(rest.slice(0, cut))) return lines;
        rest = rest.slice(cut);
      }
      line = rest;
    }
    if (line && push(line)) return lines;
    line = '';
  }
  return lines;
}

/** `text` cut to fit `maxWidth` with a trailing «…» (canvas maxWidth would squeeze it instead). */
function ellipsize(measure: (s: string) => number, text: string, maxWidth: number): string {
  if (measure(text) <= maxWidth) return text;
  let n = text.length;
  while (n > 0 && measure(`${text.slice(0, n).trimEnd()}…`) > maxWidth) n--;
  return n > 0 ? `${text.slice(0, n).trimEnd()}…` : '';
}

/** A dark badge with `label` (and a pin head before it when `pin`), its right edge at `right`; returns its left edge. */
function drawBadge(ctx: CanvasRenderingContext2D, label: string, right: number, top: number, pin = false): number {
  ctx.font = BADGE_FONT;
  const head = pin ? PIN_HEAD_R * 2 + 4 : 0;
  const bw = Math.ceil(ctx.measureText(label).width) + 12 + head;
  const bx = right - bw;
  ctx.fillStyle = BORDER_COLOR;
  ctx.fillRect(bx, top, bw, BADGE_H);
  if (pin) {
    // Pin head like the overlay's: red, dark outline, light highlight up-left.
    const cx = bx + 6 + PIN_HEAD_R;
    const cy = top + BADGE_H / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, PIN_HEAD_R + 1, 0, Math.PI * 2);
    ctx.fillStyle = '#3a0a0a';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, PIN_HEAD_R, 0, Math.PI * 2);
    ctx.fillStyle = PIN_RED;
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.fillRect(cx - 3, cy - 3, 3, 3);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f2e6c9';
  ctx.fillText(label, bx + head + (bw - head) / 2, top + BADGE_H / 2 + 1);
  return bx;
}

export type CardLook = {
  stackSize: number;
  /** Votes for the vote badge, 0 = none (see starBadge). */
  star: number;
  /** The unit holds my vote: white frame. */
  mine: boolean;
  /** The author's loaded photo, or null for a placeholder square. */
  avatar: CanvasImageSource | null;
};

export function drawCard(canvas: HTMLCanvasElement, card: CardDto, { stackSize, star, mine, avatar }: CardLook) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, TEX_W, TEX_H);
  ctx.fillStyle = mine ? MINE_BORDER_COLOR : BORDER_COLOR;
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  ctx.fillStyle = CARD_TYPE_COLORS[card.type];
  ctx.fillRect(BORDER, BORDER, TEX_W - 2 * BORDER, TEX_H - 2 * BORDER);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.fillRect(BORDER, BORDER, TEX_W - 2 * BORDER, 4);

  const preview = card.text.length > PREVIEW_CHARS ? `${card.text.slice(0, PREVIEW_CHARS).trimEnd()}…` : card.text;
  ctx.font = TEXT_FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#140b04';
  const lines = wrapText((s) => ctx.measureText(s).width, preview, TEX_W - 2 * PAD, MAX_LINES);
  lines.forEach((l, i) => ctx.fillText(l, PAD, PAD + i * LINE_H));

  const right = TEX_W - BADGE_MARGIN;
  if (star > 0) drawBadge(ctx, String(star), right, BADGE_MARGIN, true);
  const footerRight = stackSize > 1 ? drawBadge(ctx, `×${stackSize}`, right, FOOTER_Y) - 6 : TEX_W - PAD;

  ctx.fillStyle = BORDER_COLOR;
  ctx.fillRect(PAD, FOOTER_Y, AVATAR, AVATAR);
  if (avatar) ctx.drawImage(avatar, PAD + 2, FOOTER_Y + 2, AVATAR - 4, AVATAR - 4);
  else {
    ctx.fillStyle = AVATAR_PLACEHOLDER;
    ctx.fillRect(PAD + 2, FOOTER_Y + 2, AVATAR - 4, AVATAR - 4);
  }
  const nameX = PAD + AVATAR + 6;
  ctx.font = AUTHOR_FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(20, 11, 4, 0.75)';
  ctx.fillText(ellipsize((t) => ctx.measureText(t).width, card.author.name, footerRight - nameX), nameX, FOOTER_Y + AVATAR / 2 + 1);
}

type Entry = {
  key: string;
  card: CardDto;
  look: CardLook;
  texture: CanvasTexture;
  material: MeshBasicMaterial;
};

const cacheKey = (c: CardDto, l: CardLook) =>
  `${c.id}@${c.updatedAt}#${l.stackSize}*${l.star}${l.mine ? '!' : ''}${l.avatar ? '@a' : ''}`;

function makeEntry(card: CardDto, look: CardLook): Entry {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  drawCard(canvas, card, look);
  const texture = new CanvasTexture(canvas);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = SRGBColorSpace;
  // Slightly dimmed so the cards sit in the night scene instead of glowing.
  const material = boardTextMaterial(texture, '#d9d2c4');
  return { key: cacheKey(card, look), card, look, texture, material };
}

function disposeEntry(e: Entry) {
  e.texture.dispose();
  e.material.dispose();
}

/**
 * One canvas texture per board unit (its top card), cached by id + updatedAt + stack size + vote badge + mine frame +
 * whether the author photo has loaded (votes change only that badge, so other vote changes do not redraw): only new or
 * changed units are redrawn, removed/replaced ones are disposed. Everything is redrawn once when the card font has loaded.
 */
function useCardMaterials(cards: Record<string, CardDto>, items: BoardItem[], mine: Set<string>): Map<string, Entry> {
  const cache = useRef(new Map<string, Entry>());
  const [fontEpoch, setFontEpoch] = useState(0);
  const [avatarEpoch, setAvatarEpoch] = useState(0);
  useEffect(() => onAvatarLoad(() => setAvatarEpoch((n) => n + 1)), []);

  const entries = useMemo(() => {
    const map = cache.current;
    const looks = new Map<string, CardLook>();
    for (const it of items) {
      const c = cards[it.id];
      if (!c) continue;
      looks.set(it.id, {
        stackSize: it.stackSize,
        star: starBadge(it.votes),
        mine: mine.has(it.id),
        avatar: getAvatar(photoUrl(c.author.avatar)),
      });
    }
    for (const [id, e] of map) {
      const c = cards[id];
      const look = looks.get(id);
      if (!c || !look || cacheKey(c, look) !== e.key) {
        disposeEntry(e);
        map.delete(id);
      }
    }
    for (const [id, look] of looks) if (!map.has(id)) map.set(id, makeEntry(cards[id]!, look));
    return new Map(map);
    // avatarEpoch: a photo has loaded, so re-read getAvatar for the units still showing a placeholder.
  }, [cards, items, mine, avatarEpoch]);

  useEffect(() => {
    if (fontEpoch === 0) return;
    for (const e of cache.current.values()) {
      drawCard(e.texture.image as HTMLCanvasElement, e.card, e.look);
      e.texture.needsUpdate = true;
    }
  }, [fontEpoch]);

  useEffect(() => {
    let alive = true;
    // Canvas text does not wait for web fonts: redraw once JetBrains Mono bold is usable.
    if (typeof document !== 'undefined' && document.fonts) {
      void Promise.all([document.fonts.load(TEXT_FONT, 'Аа'), document.fonts.load(AUTHOR_FONT, 'Аа')])
        .catch(() => undefined)
        .then(() => alive && setFontEpoch((n) => n + 1));
    }
    const map = cache.current;
    return () => {
      alive = false;
      // GPU resources only: a remount (StrictMode) re-uploads still-cached textures on first use.
      for (const e of map.values()) disposeEntry(e);
    };
  }, []);

  return entries;
}

/**
 * Pins of a unit: one per vote (up to 10) at `pinSpots` (scattered, per card), needle tilted into the board through
 * the card face, each with its own small tilt / twist jitter.
 * (cx, cy, z): the centre of the unit's top plate.
 */
function CardPins({ it, cx, cy, z }: { it: BoardItem; cx: number; cy: number; z: number }) {
  const s = PIN_SCALE * it.scale;
  const d = PIN_INSERT * s;
  return (
    <>
      {pinSpots(it.votes, it.id).map(([fx, fy], i) => (
        <group
          key={i}
          // Tip `d` behind the face along the needle; the pin's +Y (needle → head) tilted out of the board.
          position={[cx - it.w / 2 + fx * it.w, cy + it.h / 2 - fy * it.h - PIN_DIR[1] * d, z - PIN_DIR[2] * d]}
          rotation={[Math.PI / 2 - PIN_TILT + pinTilt(it.id, i), 0, pinTilt(it.id, i + 100)]}
        >
          <PinMesh scale={s} />
        </group>
      ))}
    </>
  );
}

/** The room's cards as small plates on the 3D board, with their pins and hitboxes; inside the board-surface group. */
export function BoardCards() {
  const cards = useRoom((s) => s.cards);
  const sortByVotes = useRoom((s) => s.sortByVotes);
  const items = useMemo(() => layoutBoard(Object.values(cards), BOARD_SURFACE, { sortByVotes }), [cards, sortByVotes]);
  const myVotes = useRoom((s) => s.myVotes);
  // Units (by top card id) holding at least one of my votes: white-framed, for my eyes only (myVotes is mine alone).
  const mine = useMemo(() => {
    const out = new Set<string>();
    for (const u of groupStacks(Object.values(cards))) if (selectMyUnitVotes(myVotes, u) > 0) out.add(u.top.id);
    return out;
  }, [cards, myVotes]);
  const entries = useCardMaterials(cards, items, mine);
  const { width, height } = BOARD_SURFACE;

  return (
    <group name="board-cards">
      {items.map((it, i) => {
        const e = entries.get(it.id);
        if (!e) return null;
        const cx = -width / 2 + it.x + it.w / 2;
        const cy = height / 2 - it.y - it.h / 2;
        const z = CARD_Z + i * OVERLAP_DZ;
        const underlays = Math.min(it.stackSize - 1, MAX_UNDERLAYS);
        return (
          <group key={it.id}>
            {Array.from({ length: underlays }, (_, u) => {
              const k = underlays - u; // deepest plate first
              const d = UNDERLAY_OFFSET * it.scale * k;
              return (
                <mesh
                  key={k}
                  geometry={plane}
                  material={e.material}
                  position={[cx + d, cy - d, z - OVERLAP_DZ * k]}
                  scale={[it.w, it.h, 1]}
                />
              );
            })}
            <mesh geometry={plane} material={e.material} position={[cx, cy, z]} scale={[it.w, it.h, 1]} />
            <mesh
              geometry={plane}
              material={hitboxMat}
              position={[cx, cy, z + HITBOX_DZ]}
              scale={[it.w, it.h, 1]}
              userData={{ interact: `card:${it.id}` }}
            />
            <CardPins it={it} cx={cx} cy={cy} z={z} />
          </group>
        );
      })}
    </group>
  );
}

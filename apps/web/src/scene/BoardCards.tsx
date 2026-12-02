import { useEffect, useMemo, useRef, useState } from 'react';
import { CanvasTexture, MeshBasicMaterial, NearestFilter, PlaneGeometry, SRGBColorSpace } from 'three';
import { CARD_TYPE_COLORS, groupStacks, MAX_VOTES_PER_UNIT, type CardDto } from '@campfire/shared';
import { selectMyUnitVotes, useRoom } from '../state/room';
import { BOARD_SURFACE, boardTextMaterial } from './Board';
import { layoutBoard, type BoardItem } from './boardLayout';
import { pinSpots, pinTilt } from './boardPins';
import { PinMesh } from './Pin';

const TEX_W = 256;
const TEX_H = 160;
const TEXT_FONT = 'bold 18px "JetBrains Mono", monospace';
const AUTHOR_FONT = 'bold 14px "JetBrains Mono", monospace';
const PREVIEW_CHARS = 60;
const MAX_LINES = 5;
const LINE_H = 21;
const PAD = 12;
// Above the column dividers (z = +0.01, see BOARD_SURFACE); later cards slightly in front when overlapping.
// The step leaves room for the my-vote frame halfway between a top plate and its first underlay, each gap
// several depth-buffer steps wide even from the far seats (near 0.05 m, 24-bit depth).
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
// My-vote frame (`card-mine:<topId>`): a warm plate just behind the top plate, this much wider per side (per card scale).
const MINE_BORDER = 0.02;
const MINE_DZ = OVERLAP_DZ / 2;

const plane = new PlaneGeometry(1, 1);
const hitboxMat = new MeshBasicMaterial({ visible: false });
// Unlit and fog-free like the card text, so the frame reads from the far seats too. The polygon offset pushes it
// back in depth, so it never bleeds through its own top plate even at grazing angles.
const mineMat = new MeshBasicMaterial({
  color: '#ffb83d',
  fog: false,
  toneMapped: false,
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
});

/** The «★ N» texture badge: only when the unit has more votes than pins can show. */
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

function drawBadge(ctx: CanvasRenderingContext2D, label: string, right: number): number {
  ctx.font = BADGE_FONT;
  const bw = Math.ceil(ctx.measureText(label).width) + 12;
  const bh = 24;
  const bx = right - bw;
  const by = 8;
  ctx.fillStyle = '#1a1008';
  ctx.fillRect(bx, by, bw, bh);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f2e6c9';
  ctx.fillText(label, bx + bw / 2, by + bh / 2 + 1);
  return bx;
}

/** `star`: votes for the «★ N» badge, 0 = none (see starBadge). */
function drawCard(canvas: HTMLCanvasElement, card: CardDto, stackSize: number, star: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, TEX_W, TEX_H);
  ctx.fillStyle = '#1a1008';
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  ctx.fillStyle = CARD_TYPE_COLORS[card.type];
  ctx.fillRect(4, 4, TEX_W - 8, TEX_H - 8);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.fillRect(4, 4, TEX_W - 8, 4);

  const preview = card.text.length > PREVIEW_CHARS ? `${card.text.slice(0, PREVIEW_CHARS).trimEnd()}…` : card.text;
  ctx.font = TEXT_FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#140b04';
  const lines = wrapText((s) => ctx.measureText(s).width, preview, TEX_W - 2 * PAD, MAX_LINES);
  lines.forEach((l, i) => ctx.fillText(l, PAD, PAD + i * LINE_H));

  ctx.font = AUTHOR_FONT;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(20, 11, 4, 0.75)';
  ctx.fillText(`— ${card.author.name}`, TEX_W - PAD, TEX_H - 8, TEX_W - 2 * PAD);

  let right = TEX_W - 8;
  if (stackSize > 1) right = drawBadge(ctx, `×${stackSize}`, right) - 4;
  if (star > 0) drawBadge(ctx, `★ ${star}`, right);
}

type Entry = {
  key: string;
  card: CardDto;
  stackSize: number;
  star: number;
  texture: CanvasTexture;
  material: MeshBasicMaterial;
};

const cacheKey = (c: CardDto, stackSize: number, star: number) => `${c.id}@${c.updatedAt}#${stackSize}*${star}`;

function makeEntry(card: CardDto, stackSize: number, star: number): Entry {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  drawCard(canvas, card, stackSize, star);
  const texture = new CanvasTexture(canvas);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = SRGBColorSpace;
  // Slightly dimmed so the cards sit in the night scene instead of glowing.
  const material = boardTextMaterial(texture, '#d9d2c4');
  return { key: cacheKey(card, stackSize, star), card, stackSize, star, texture, material };
}

function disposeEntry(e: Entry) {
  e.texture.dispose();
  e.material.dispose();
}

/**
 * One canvas texture per board unit (its top card), cached by id + updatedAt + stack size + «★ N» badge
 * (votes change only that badge, so other vote changes do not redraw): only new or
 * changed units are redrawn, removed/replaced ones are disposed. Everything is redrawn once when the card font has loaded.
 */
function useCardMaterials(cards: Record<string, CardDto>, items: BoardItem[]): Map<string, Entry> {
  const cache = useRef(new Map<string, Entry>());
  const [fontEpoch, setFontEpoch] = useState(0);

  const entries = useMemo(() => {
    const map = cache.current;
    const byId = new Map(items.map((it) => [it.id, it]));
    for (const [id, e] of map) {
      const c = cards[id];
      const it = byId.get(id);
      if (!c || !it || cacheKey(c, it.stackSize, starBadge(it.votes)) !== e.key) {
        disposeEntry(e);
        map.delete(id);
      }
    }
    for (const [id, it] of byId) {
      const c = cards[id];
      if (c && !map.has(id)) map.set(id, makeEntry(c, it.stackSize, starBadge(it.votes)));
    }
    return new Map(map);
  }, [cards, items]);

  useEffect(() => {
    if (fontEpoch === 0) return;
    for (const e of cache.current.values()) {
      drawCard(e.texture.image as HTMLCanvasElement, e.card, e.stackSize, e.star);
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
  const entries = useCardMaterials(cards, items);
  const myVotes = useRoom((s) => s.myVotes);
  // Units (by top card id) holding at least one of my votes: framed, for my eyes only (myVotes is mine alone).
  const mine = useMemo(() => {
    const out = new Set<string>();
    for (const u of groupStacks(Object.values(cards))) if (selectMyUnitVotes(myVotes, u) > 0) out.add(u.top.id);
    return out;
  }, [cards, myVotes]);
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
            {mine.has(it.id) && (
              <mesh
                name={`card-mine:${it.id}`}
                geometry={plane}
                material={mineMat}
                position={[cx, cy, z - MINE_DZ]}
                scale={[it.w + 2 * MINE_BORDER * it.scale, it.h + 2 * MINE_BORDER * it.scale, 1]}
              />
            )}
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

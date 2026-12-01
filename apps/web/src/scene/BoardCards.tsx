import { useEffect, useMemo, useRef, useState } from 'react';
import { CanvasTexture, MeshBasicMaterial, NearestFilter, PlaneGeometry, SRGBColorSpace } from 'three';
import { CARD_TYPE_COLORS, type CardDto } from '@campfire/shared';
import { useRoom } from '../state/room';
import { BOARD_SURFACE, boardTextMaterial } from './Board';
import { layoutBoard, type BoardItem } from './boardLayout';

const TEX_W = 256;
const TEX_H = 160;
const TEXT_FONT = 'bold 18px "JetBrains Mono", monospace';
const AUTHOR_FONT = 'bold 14px "JetBrains Mono", monospace';
const PREVIEW_CHARS = 60;
const MAX_LINES = 5;
const LINE_H = 21;
const PAD = 12;
// Above the column dividers (z = +0.01, see BOARD_SURFACE); later cards slightly in front when overlapping.
const CARD_Z = 0.012;
const OVERLAP_DZ = 0.0004;
const MAX_UNDERLAYS = 2;
const UNDERLAY_OFFSET = 0.02;
const BADGE_FONT = 'bold 16px "JetBrains Mono", monospace';

const plane = new PlaneGeometry(1, 1);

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

function drawCard(canvas: HTMLCanvasElement, card: CardDto, stackSize: number) {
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

  if (stackSize > 1) {
    const label = `×${stackSize}`;
    ctx.font = BADGE_FONT;
    const bw = Math.ceil(ctx.measureText(label).width) + 12;
    const bh = 24;
    const bx = TEX_W - 8 - bw;
    const by = 8;
    ctx.fillStyle = '#1a1008';
    ctx.fillRect(bx, by, bw, bh);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f2e6c9';
    ctx.fillText(label, bx + bw / 2, by + bh / 2 + 1);
  }
}

type Entry = { key: string; card: CardDto; stackSize: number; texture: CanvasTexture; material: MeshBasicMaterial };

const cacheKey = (c: CardDto, stackSize: number) => `${c.id}@${c.updatedAt}#${stackSize}`;

function makeEntry(card: CardDto, stackSize: number): Entry {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  drawCard(canvas, card, stackSize);
  const texture = new CanvasTexture(canvas);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = SRGBColorSpace;
  // Slightly dimmed so the cards sit in the night scene instead of glowing.
  const material = boardTextMaterial(texture, '#d9d2c4');
  return { key: cacheKey(card, stackSize), card, stackSize, texture, material };
}

function disposeEntry(e: Entry) {
  e.texture.dispose();
  e.material.dispose();
}

/**
 * One canvas texture per board unit (its top card), cached by id + updatedAt + stack size: only new or
 * changed units are redrawn, removed/replaced ones are disposed. Everything is redrawn once when the card font has loaded.
 */
function useCardMaterials(cards: Record<string, CardDto>, items: BoardItem[]): Map<string, Entry> {
  const cache = useRef(new Map<string, Entry>());
  const [fontEpoch, setFontEpoch] = useState(0);

  const entries = useMemo(() => {
    const map = cache.current;
    const sizes = new Map(items.map((it) => [it.id, it.stackSize]));
    for (const [id, e] of map) {
      const c = cards[id];
      const size = sizes.get(id);
      if (!c || size === undefined || cacheKey(c, size) !== e.key) {
        disposeEntry(e);
        map.delete(id);
      }
    }
    for (const [id, size] of sizes) {
      const c = cards[id];
      if (c && !map.has(id)) map.set(id, makeEntry(c, size));
    }
    return new Map(map);
  }, [cards, items]);

  useEffect(() => {
    if (fontEpoch === 0) return;
    for (const e of cache.current.values()) {
      drawCard(e.texture.image as HTMLCanvasElement, e.card, e.stackSize);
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

/** The room's cards as small plates on the 3D board; rendered inside the board-surface group. */
export function BoardCards() {
  const cards = useRoom((s) => s.cards);
  const items = useMemo(() => layoutBoard(Object.values(cards), BOARD_SURFACE), [cards]);
  const entries = useCardMaterials(cards, items);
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
          </group>
        );
      })}
    </group>
  );
}

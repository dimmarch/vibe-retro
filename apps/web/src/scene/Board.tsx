import { useEffect, useMemo, type ReactNode } from 'react';
import {
  BoxGeometry,
  CanvasTexture,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { BOARD, CARD_TYPES, CARD_TYPE_COLORS, CARD_TYPE_LABELS } from '@campfire/shared';
import { glowSpriteMaterial } from './Campfire';
import { makePixelTexture, makeTiledTexture } from './textures';

const W = BOARD.width;
const H = BOARD.height;
const THICK = 0.1;
const LIFT = 0.6; // panel bottom above the ground
const FRAME = 0.12;
const HEADER_H = 0.36;
const MARGIN = 0.08;
const FRONT_Z = THICK / 2;

/**
 * Card area on the board, in the board group's local frame.
 *
 * Board group: origin on the ground at `BOARD.pos`, rotated by `BOARD.yaw` so local +Z points at the
 * fire (the front face looks at the campfire). For a viewer facing the board: +X is right, +Y is up.
 *
 * `<Board>` children (World's `boardContent`) live in the "board-surface" group: origin at the centre of
 * the card area, 1 cm in front of the planks' front face; +X right, +Y up, +Z towards the viewer; metres.
 * Usable area: `width` × `height` (≈3.84 × 1.90 m) below the coloured headers, split into three equal
 * columns (`columnWidth`) whose centres are `columnX[type]` (good | bad | idea, left to right).
 * Column dividers protrude to z = +0.01, so keep cards inside their column (or at z ≥ 0.012).
 */
/**
 * Unlit material for the board's text (header, cards): no fog, so the cards stay readable from the far seats
 * now that the night fog starts at 4 m.
 */
export const boardTextMaterial = (map: Texture, color = '#ffffff') =>
  new MeshBasicMaterial({ map, color, toneMapped: false, fog: false });

export const BOARD_SURFACE = (() => {
  const width = W - 2 * MARGIN;
  const height = H - HEADER_H - 3 * MARGIN;
  const columnWidth = width / CARD_TYPES.length;
  const columnX = Object.fromEntries(CARD_TYPES.map((t, i) => [t, -width / 2 + columnWidth * (i + 0.5)])) as Record<
    (typeof CARD_TYPES)[number],
    number
  >;
  return {
    width,
    height,
    columnWidth,
    columnX,
    /** Card-area centre in board-group coordinates. */
    origin: [0, LIFT + MARGIN + height / 2, FRONT_Z + 0.01] as [number, number, number],
  };
})();

const HEADER_Y = LIFT + H - MARGIN - HEADER_H / 2;
const POST_H = LIFT + H + 0.25;
const POST_X = W / 2 + FRAME + 0.08;
const POST_W = 0.16;

/** Ground footprint (half extents in the board's local X/Z) covering the posts, frame and planks. */
export const BOARD_FOOTPRINT = { hx: POST_X + POST_W / 2, hz: POST_W / 2 };

const geo = {
  panel: new BoxGeometry(W, H, THICK),
  frameH: new BoxGeometry(W + 2 * FRAME, FRAME, THICK + 0.06),
  frameV: new BoxGeometry(FRAME, H, THICK + 0.06),
  post: new BoxGeometry(POST_W, POST_H, POST_W),
  roof: new BoxGeometry(W + 0.7, 0.1, 0.5),
  divider: new BoxGeometry(0.03, BOARD_SURFACE.height, 0.02),
  header: new PlaneGeometry(W - 2 * MARGIN, HEADER_H),
  lantern: new BoxGeometry(0.14, 0.18, 0.14),
};

const mat = {
  panel: new MeshLambertMaterial({ map: makeTiledTexture('planks', '#9a6a3c', W, H) }),
  frame: new MeshLambertMaterial({ map: makeTiledTexture('planks', '#5c3a1e', W, 0.25, 3) }),
  post: new MeshLambertMaterial({ map: makePixelTexture('bark', '#4a3220', 5) }),
  divider: new MeshLambertMaterial({ color: '#3b2412' }),
  lantern: new MeshBasicMaterial({ color: '#ffd27a', toneMapped: false }),
};
const lanternGlow = glowSpriteMaterial('#ffc27a', 0.6);

const HEADER_FONT_PX = 26;
const HEADER_FONT = `${HEADER_FONT_PX}px "Press Start 2P", monospace`;

function drawHeaders(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const colW = canvas.width / CARD_TYPES.length;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  CARD_TYPES.forEach((t, i) => {
    const x = i * colW;
    ctx.fillStyle = '#2a190b';
    ctx.fillRect(x + 6, 6, colW - 12, canvas.height - 12);
    ctx.fillStyle = CARD_TYPE_COLORS[t];
    ctx.fillRect(x + 12, 12, colW - 24, canvas.height - 24);
    ctx.font = HEADER_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#000000';
    ctx.fillText(CARD_TYPE_LABELS[t], x + colW / 2 + 3, canvas.height / 2 + 5);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(CARD_TYPE_LABELS[t], x + colW / 2, canvas.height / 2 + 2);
  });
}

function useHeaderTexture(): CanvasTexture {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    // Canvas aspect = header plane aspect, so the labels are not stretched.
    canvas.height = 96;
    canvas.width = Math.round((canvas.height * (W - 2 * MARGIN)) / HEADER_H);
    drawHeaders(canvas);
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }, []);
  useEffect(() => {
    let alive = true;
    // Canvas text does not wait for web fonts: redraw once Press Start 2P is usable.
    if (typeof document !== 'undefined' && document.fonts) {
      void document.fonts
        .load(HEADER_FONT, 'ХорошоПлохоПредложения')
        .catch(() => undefined)
        .then(() => {
          if (!alive) return;
          drawHeaders(texture.image as HTMLCanvasElement);
          texture.needsUpdate = true;
        });
    }
    return () => {
      alive = false;
      texture.dispose();
    };
  }, [texture]);
  return texture;
}

type BoardProps = {
  /** userData.interact tag for the board panel. */
  interact: string;
  /** Content of the card area (Task 13: card meshes), see BOARD_SURFACE for the frame. */
  children?: ReactNode;
};

/** Vertical wooden board on two posts at `BOARD`, facing the fire. */
export function Board({ interact, children }: BoardProps) {
  const headerTex = useHeaderTexture();
  const headerMat = useMemo(() => boardTextMaterial(headerTex), [headerTex]);
  useEffect(() => () => headerMat.dispose(), [headerMat]);

  const panelY = LIFT + H / 2;
  return (
    <group name="board" position={[BOARD.pos[0], 0, BOARD.pos[1]]} rotation-y={BOARD.yaw}>
      <mesh geometry={geo.panel} material={mat.panel} position-y={panelY} userData={{ interact }} />
      <mesh geometry={geo.frameH} material={mat.frame} position-y={LIFT - FRAME / 2} />
      <mesh geometry={geo.frameH} material={mat.frame} position-y={LIFT + H + FRAME / 2} />
      <mesh geometry={geo.frameV} material={mat.frame} position={[-(W + FRAME) / 2, panelY, 0]} />
      <mesh geometry={geo.frameV} material={mat.frame} position={[(W + FRAME) / 2, panelY, 0]} />
      <mesh geometry={geo.post} material={mat.post} position={[-POST_X, POST_H / 2, 0]} />
      <mesh geometry={geo.post} material={mat.post} position={[POST_X, POST_H / 2, 0]} />
      <mesh geometry={geo.roof} material={mat.frame} position={[0, POST_H + 0.05, 0.05]} />

      {/* Lanterns hanging under the roof ends keep the board readable at night. */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * (W / 2 - 0.2), POST_H - 0.2, 0.3]}>
          <mesh geometry={geo.lantern} material={mat.lantern} />
          <sprite material={lanternGlow} scale={[1.1, 1.1, 1]} />
        </group>
      ))}
      <pointLight position={[0, POST_H - 0.3, 1.2]} color="#ffc27a" intensity={1.2} distance={5} decay={1} />

      <mesh geometry={geo.header} material={headerMat} position={[0, HEADER_Y, FRONT_Z + 0.005]} />
      {[1, 2].map((i) => (
        <mesh
          key={i}
          geometry={geo.divider}
          material={mat.divider}
          position={[-BOARD_SURFACE.width / 2 + BOARD_SURFACE.columnWidth * i, BOARD_SURFACE.origin[1], FRONT_Z + 0.01]}
        />
      ))}

      <group name="board-surface" position={BOARD_SURFACE.origin}>
        {children}
      </group>
    </group>
  );
}

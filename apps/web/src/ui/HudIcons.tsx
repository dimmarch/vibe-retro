/** Pixel-art HUD icons: 16×16 grids of filled cells in `currentColor`, drawn with crisp edges. */

type Rect = readonly [x: number, y: number, w: number, h: number];

function PixelIcon({ rects }: { rects: readonly Rect[] }) {
  return (
    <svg
      className="pixel-icon"
      viewBox="0 0 16 16"
      width={20}
      height={20}
      shapeRendering="crispEdges"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {rects.map(([x, y, w, h], i) => (
        <rect key={i} x={x} y={y} width={w} height={h} />
      ))}
    </svg>
  );
}

const SPEAKER: Rect[] = [
  [1, 6, 3, 4],
  [4, 5, 1, 6],
  [5, 4, 1, 8],
  [6, 3, 1, 10],
  [7, 2, 1, 12],
];

const SOUND_ON: Rect[] = [
  ...SPEAKER,
  [9, 6, 1, 4],
  [11, 4, 1, 2],
  [12, 6, 1, 4],
  [11, 10, 1, 2],
  [13, 2, 1, 2],
  [14, 4, 1, 8],
  [13, 12, 1, 2],
];

const SOUND_OFF: Rect[] = [
  ...SPEAKER,
  [9, 5, 2, 2],
  [11, 7, 2, 2],
  [13, 9, 2, 2],
  [13, 5, 2, 2],
  [9, 9, 2, 2],
];

/** Head and shoulders with a small pencil: "edit yourself". */
const EDIT_SELF: Rect[] = [
  [3, 1, 5, 1],
  [2, 2, 7, 4],
  [3, 6, 5, 1],
  [1, 9, 9, 1],
  [0, 10, 11, 5],
  [14, 6, 2, 2],
  [13, 7, 2, 2],
  [12, 8, 2, 2],
  [11, 9, 2, 2],
  [10, 10, 2, 2],
  [9, 12, 2, 1],
];

/** Three linked nodes: "share". */
const SHARE: Rect[] = [
  [11, 1, 4, 4],
  [1, 6, 4, 4],
  [11, 11, 4, 4],
  [5, 6, 2, 1],
  [7, 5, 2, 1],
  [9, 4, 2, 1],
  [5, 9, 2, 1],
  [7, 10, 2, 1],
  [9, 11, 2, 1],
];

export const SoundOnIcon = () => <PixelIcon rects={SOUND_ON} />;
export const SoundOffIcon = () => <PixelIcon rects={SOUND_OFF} />;
export const EditSelfIcon = () => <PixelIcon rects={EDIT_SELF} />;
export const ShareIcon = () => <PixelIcon rects={SHARE} />;

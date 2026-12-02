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

/** Gear: an octagonal ring with eight teeth — "settings" (edit yourself). */
const GEAR: Rect[] = [
  [4, 3, 8, 3],
  [4, 10, 8, 3],
  [3, 4, 3, 8],
  [10, 4, 3, 8],
  [7, 1, 2, 2],
  [7, 13, 2, 2],
  [1, 7, 2, 2],
  [13, 7, 2, 2],
  [2, 2, 2, 2],
  [12, 2, 2, 2],
  [2, 12, 2, 2],
  [12, 12, 2, 2],
];

/** Sliders: three bars with knobs — "room settings". */
const SETTINGS: Rect[] = [
  [1, 3, 14, 2],
  [10, 1, 3, 6],
  [1, 7, 14, 2],
  [3, 5, 3, 6],
  [1, 11, 14, 2],
  [8, 9, 3, 6],
];

/** Two overlapping sheets: "copy". */
const COPY: Rect[] = [
  [1, 1, 9, 2],
  [1, 1, 2, 10],
  [8, 1, 2, 4],
  [1, 9, 5, 2],
  [6, 5, 9, 2],
  [6, 13, 9, 2],
  [6, 5, 2, 10],
  [13, 5, 2, 10],
];

/** Door frame open on the right, with an arrow walking out of it. */
const EXIT: Rect[] = [
  [2, 1, 7, 1],
  [2, 1, 1, 14],
  [2, 14, 7, 1],
  [8, 1, 1, 4],
  [8, 11, 1, 4],
  [5, 7, 6, 2],
  [11, 5, 1, 6],
  [12, 6, 1, 4],
  [13, 7, 1, 2],
];

export const SoundOnIcon = () => <PixelIcon rects={SOUND_ON} />;
export const SoundOffIcon = () => <PixelIcon rects={SOUND_OFF} />;
export const GearIcon = () => <PixelIcon rects={GEAR} />;
export const SettingsIcon = () => <PixelIcon rects={SETTINGS} />;
export const CopyIcon = () => <PixelIcon rects={COPY} />;
export const ExitIcon = () => <PixelIcon rects={EXIT} />;

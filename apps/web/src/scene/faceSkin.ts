import { SKIN_HEX } from './body';

/** Preset faces (not uploaded photos) carry their skin/fur colour in the bottom-left pixel. */
export const isPresetUrl = (url: string | null): boolean => !!url && url.includes('/api/presets/photos/');

export const rgbToHex = (r: number, g: number, b: number): string =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** Skin colour for the body: the preset's marker pixel, else the default skin. */
export function markerSkin(url: string | null, readPixel: () => [number, number, number] | null): string {
  if (!isPresetUrl(url)) return SKIN_HEX;
  const px = readPixel();
  return px ? rgbToHex(...px) : SKIN_HEX;
}

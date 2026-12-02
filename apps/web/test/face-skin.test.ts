import { describe, expect, it, vi } from 'vitest';
import { isPresetUrl, markerSkin, rgbToHex } from '../src/scene/faceSkin';
import { SKIN_HEX } from '../src/scene/body';

describe('isPresetUrl', () => {
  it('recognises preset photo urls only', () => {
    expect(isPresetUrl('/api/presets/photos/human-3')).toBe(true);
    expect(isPresetUrl('/api/photos/abc.webp')).toBe(false);
    expect(isPresetUrl(null)).toBe(false);
  });
});

describe('rgbToHex', () => {
  it('formats lowercase #rrggbb', () => {
    expect(rgbToHex(198, 138, 92)).toBe('#c68a5c');
    expect(rgbToHex(0, 10, 255)).toBe('#000aff');
  });
});

describe('markerSkin', () => {
  it('takes the marker pixel of a preset', () => {
    expect(markerSkin('/api/presets/photos/human-3', () => [198, 138, 92])).toBe('#c68a5c');
  });

  it('keeps the default skin for an uploaded photo without reading it', () => {
    const read = vi.fn(() => [1, 2, 3] as [number, number, number]);
    expect(markerSkin('/api/photos/x.webp', read)).toBe(SKIN_HEX);
    expect(read).not.toHaveBeenCalled();
  });

  it('keeps the default skin when the pixel cannot be read', () => {
    expect(markerSkin('/api/presets/photos/human-3', () => null)).toBe(SKIN_HEX);
  });
});

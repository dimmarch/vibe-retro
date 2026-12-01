import { describe, expect, it } from 'vitest';
import { NearestFilter, SRGBColorSpace } from 'three';
import { logEndColor, makeLogEndTexture, makePixelTexture } from '../src/scene/textures';

describe('makePixelTexture', () => {
  it('builds a 16x16 nearest-filtered sRGB texture', () => {
    const tex = makePixelTexture('bark', '#6b4f2a');
    const image = tex.image as HTMLCanvasElement;
    expect(image.width).toBe(16);
    expect(image.height).toBe(16);
    expect(tex.magFilter).toBe(NearestFilter);
    expect(tex.minFilter).toBe(NearestFilter);
    expect(tex.generateMipmaps).toBe(false);
    expect(tex.colorSpace).toBe(SRGBColorSpace);
  });

  it('caches by kind, color and seed', () => {
    const a = makePixelTexture('bark', '#6b4f2a');
    expect(makePixelTexture('bark', '#6b4f2a')).toBe(a);
    expect(makePixelTexture('bark', '#6b4f2a', 2)).not.toBe(a);
    expect(makePixelTexture('planks', '#6b4f2a')).not.toBe(a);
    expect(makePixelTexture('bark', '#123456')).not.toBe(a);
  });
});

describe('log end (cut wood) texture', () => {
  it('has two 1-px rings at radius ~2 and ~5 px (one pixel in from the old 3 and 6)', () => {
    const darkXs = Array.from({ length: 8 }, (_, i) => 8 + i).filter((x) => logEndColor(x, 7) === '#9c7244');
    expect(darkXs).toEqual([9, 12]);
  });

  it('draws growth rings: alternating ring colours from the centre, bark at the edge', () => {
    const row = Array.from({ length: 16 }, (_, x) => logEndColor(x, 7));
    expect(new Set(row.slice(8, 15)).size).toBeGreaterThanOrEqual(2); // rings alternate outwards
    expect(logEndColor(0, 0)).toBe(logEndColor(15, 15)); // corners: bark rim
    expect(logEndColor(0, 0)).not.toBe(logEndColor(8, 8));
  });

  it('is a single cached nearest-filtered texture', () => {
    const tex = makeLogEndTexture();
    expect(makeLogEndTexture()).toBe(tex);
    expect(tex.magFilter).toBe(NearestFilter);
  });
});


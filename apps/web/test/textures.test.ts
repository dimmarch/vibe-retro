import { describe, expect, it } from 'vitest';
import { NearestFilter, SRGBColorSpace } from 'three';
import { CUT_WOOD, cutWoodColor, logEndColor, makeCutWoodTexture, makeLogEndTexture, makePixelTexture } from '../src/scene/textures';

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

describe('cut wood (decor log ends, stump top)', () => {
  it('has thin dark rings: two 1-px rings and a pith, under a quarter of the cut', () => {
    const n = CUT_WOOD.size;
    let dark = 0;
    let cut = 0;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const c = cutWoodColor(x, y);
        if (c === CUT_WOOD.bark) continue;
        cut++;
        if (c === CUT_WOOD.ring) dark++;
      }
    expect(dark / cut).toBeLessThan(0.25);
    const row = Array.from({ length: n / 2 }, (_, i) => cutWoodColor(n / 2 + i, n / 2));
    const ringRuns = row.filter((c, i) => c === CUT_WOOD.ring && row[i - 1] !== CUT_WOOD.ring).length;
    expect(ringRuns).toBe(3); // pith + two rings, each a single pixel wide on the axis
  });

  it('is a single cached nearest-filtered texture', () => {
    expect(makeCutWoodTexture()).toBe(makeCutWoodTexture());
    expect(makeCutWoodTexture().magFilter).toBe(NearestFilter);
  });
});

import { describe, expect, it } from 'vitest';
import { NearestFilter, SRGBColorSpace } from 'three';
import { makePixelTexture } from '../src/scene/textures';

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

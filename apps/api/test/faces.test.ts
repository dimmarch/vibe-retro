import { describe, expect, it } from 'vitest';
import { FACES, SKIN_TONES, toRgba } from '../scripts/faces';

const humans = FACES.filter((f) => f.id.startsWith('human-'));
const animals = FACES.filter((f) => f.id.startsWith('animal-'));

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

describe('FACES', () => {
  it('has 26 faces with the spec ids', () => {
    expect(FACES.map((f) => f.id)).toEqual([
      ...Array.from({ length: 20 }, (_, i) => `human-${i + 1}`),
      'animal-bear',
      'animal-fox',
      'animal-raccoon',
      'animal-cat',
      'animal-owl',
      'animal-frog',
    ]);
  });

  it('every grid is 16x16 and every symbol has a color', () => {
    for (const f of FACES) {
      expect(f.grid, f.id).toHaveLength(16);
      for (const row of f.grid) {
        expect(row, f.id).toHaveLength(16);
        for (const ch of row) expect(f.colors[ch], `${f.id} '${ch}'`).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it('marker pixel (0,15) is the skin/fur color', () => {
    for (const f of FACES) expect(f.colors[f.grid[15]![0]!], f.id).toBe(f.marker);
    for (const f of humans) expect(SKIN_TONES, f.id).toContain(f.marker);
    for (const f of animals) expect(f.marker, f.id).toBe(f.colors['.']);
  });

  it('uses every skin tone', () => {
    expect(new Set(humans.map((f) => f.marker))).toEqual(new Set(SKIN_TONES));
  });

  it('humans are pairwise distinct', () => {
    expect(new Set(humans.map((f) => f.grid.join('|') + f.marker)).size).toBe(20);
  });
});

describe('toRgba', () => {
  it('encodes pixel (0,15) as the marker', () => {
    const f = FACES[0]!;
    const buf = toRgba(f);
    expect(buf).toHaveLength(16 * 16 * 4);
    const o = (15 * 16 + 0) * 4;
    expect([buf[o], buf[o + 1], buf[o + 2]]).toEqual(rgb(f.marker));
    expect(buf[o + 3]).toBe(255);
  });
});

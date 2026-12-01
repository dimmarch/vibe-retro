import { describe, expect, it } from 'vitest';
import { BACKS, gearFor, gearSeedOf, HAND_ITEMS, HATS, NECK_ITEMS, WAIST_ITEMS } from '../src/scene/gearMix';

const ids = Array.from({ length: 400 }, (_, i) => `user-${i}`);

describe('gearFor', () => {
  it('is stable for the same user id', () => {
    expect(gearFor('7f3a')).toEqual(gearFor('7f3a'));
  });

  it('never puts a blanket over something carried on the back', () => {
    for (const id of ids) {
      const g = gearFor(id);
      if (g.shoulders === 'blanket') expect(g.back).toBe('none');
    }
  });

  it('uses every catalog item, and sometimes leaves slots empty', () => {
    const all = ids.map(gearFor);
    for (const h of HATS) expect(all.some((g) => g.hat === h)).toBe(true);
    for (const b of BACKS) expect(all.some((g) => g.back === b)).toBe(true);
    for (const h of HAND_ITEMS) expect(all.some((g) => g.hand === h)).toBe(true);
    for (const n of NECK_ITEMS) expect(all.some((g) => g.neck === n)).toBe(true);
    for (const w of WAIST_ITEMS) expect(all.some((g) => g.waist === w)).toBe(true);
    expect(all.some((g) => g.back === 'none')).toBe(true);
    expect(all.some((g) => g.shoulders === 'blanket')).toBe(true);
    expect(all.some((g) => g.face === 'glasses')).toBe(true);
  });
});

describe('gearSeedOf', () => {
  it('uses the stored seed, else the user id', () => {
    expect(gearSeedOf('u1', { gearSeed: 's9' })).toBe('s9');
    expect(gearSeedOf('u1', {})).toBe('u1');
  });
});

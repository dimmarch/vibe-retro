import { describe, expect, it } from 'vitest';
import { BACKS, gearFor, gearPreview, gearSeedOf, HATS, NECK_ITEMS, NO_GEAR, WAIST_ITEMS } from '../src/scene/gearMix';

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
    for (const n of NECK_ITEMS) expect(all.some((g) => g.neck === n)).toBe(true);
    for (const w of WAIST_ITEMS) expect(all.some((g) => g.waist === w)).toBe(true);
    expect(all.some((g) => g.back === 'none')).toBe(true);
    expect(all.some((g) => g.shoulders === 'blanket')).toBe(true);
    expect(all.some((g) => g.face === 'glasses')).toBe(true);
  });
});

describe('hand slot removal', () => {
  it('has no hand slot', () => {
    expect('hand' in gearFor('x')).toBe(false);
  });

  it('removing the hand slot keeps every other slot for existing seeds', () => {
    const golden: Record<string, object> = {
      '7f3a': { hat: 'bandana', back: 'guitar', neck: 'scarf', waist: 'pouch', face: 'none', shoulders: 'none', hatColor: '#8a55c4', gearColor: '#6b4a8a' },
      'user-1': { hat: 'headlamp', back: 'hiking', neck: 'none', waist: 'canteen', face: 'glasses', shoulders: 'none', hatColor: '#b9a274', gearColor: '#e8832a' },
      'user-42': { hat: 'ranger', back: 'day', neck: 'none', waist: 'pouch', face: 'none', shoulders: 'none', hatColor: '#b9a274', gearColor: '#3d6fd1' },
      a1b2c3: { hat: 'ranger', back: 'day', neck: 'kerchief', waist: 'none', face: 'none', shoulders: 'none', hatColor: '#8a55c4', gearColor: '#e8832a' },
    };
    for (const [seed, g] of Object.entries(golden)) expect(gearFor(seed)).toEqual(g);
  });
});

describe('gearSeedOf', () => {
  it('uses the stored seed, else the user id', () => {
    expect(gearSeedOf('u1', { gearSeed: 's9' })).toBe('s9');
    expect(gearSeedOf('u1', {})).toBe('u1');
  });
});

describe('gearPreview', () => {
  it('fills the slots it is not given with NO_GEAR', () => {
    expect(gearPreview({ back: 'guitar', hatColor: '#d64545' })).toEqual({ ...NO_GEAR, back: 'guitar', hatColor: '#d64545' });
  });
});

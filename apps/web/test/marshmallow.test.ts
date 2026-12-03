import { describe, expect, it } from 'vitest';
import { ROAST_ANIM_MS } from '@campfire/shared';
import { marshmallowColor, roastPhase } from '../src/scene/marshmallow';

describe('roastPhase', () => {
  it('is 0 without a roast, 1 mid-way, 0 once the roast is over', () => {
    expect(roastPhase(null, 1000)).toBe(0);
    expect(roastPhase(1000, 1000 + ROAST_ANIM_MS / 2)).toBeCloseTo(1, 6);
    expect(roastPhase(1000, 1000 + ROAST_ANIM_MS + 1)).toBe(0);
    expect(roastPhase(1000, 999)).toBe(0);
  });
});

describe('marshmallowColor', () => {
  it('white, golden brown, almost black, black', () => {
    expect([0, 1, 2, 3].map((l) => marshmallowColor(l as 0 | 1 | 2 | 3))).toEqual(['#f4efe6', '#b98552', '#3a2a1e', '#1a1410']);
  });
});

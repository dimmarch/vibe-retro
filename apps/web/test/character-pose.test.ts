import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { createElement } from 'react';
import { randomOutfit } from '@campfire/shared';
import { SIP_ANIM_MS } from '@campfire/shared';
import { Character, rightArmPitch, sipPhase } from '../src/scene/Character';

describe('rightArmPitch', () => {
  it('raises the arm forward while holding a pin', () => {
    expect(rightArmPitch('pin', false, 0.4)).toBe(-1.05);
  });
  it('keeps the seated pose without a pin', () => {
    expect(rightArmPitch(null, true, 0.4)).toBe(-0.35);
  });
  it('swings while walking without a pin', () => {
    expect(rightArmPitch(null, false, 0.4)).toBe(0.4);
  });
});

describe('sipPhase and item arm poses', () => {
  it('is 0 without a sip, peaks mid-window, 0 after', () => {
    expect(sipPhase(undefined, 5)).toBe(0);
    expect(sipPhase(0, SIP_ANIM_MS / 2)).toBeCloseTo(1);
    expect(sipPhase(0, SIP_ANIM_MS + 1)).toBe(0);
  });
  it('brings the beer to the face on a sip', () => {
    expect(rightArmPitch('beer', false, 0, 1)).toBeCloseTo(-2.6);
    expect(rightArmPitch('beer', false, 0)).toBeCloseTo(-0.6);
    expect(rightArmPitch('log', false, 0)).toBeCloseTo(-0.4);
  });
  it('keeps pin and empty-hand poses', () => {
    expect(rightArmPitch('pin', false, 0.3)).toBe(-1.05);
    expect(rightArmPitch(null, false, 0.3)).toBe(0.3);
  });
  it('renders beer and log in the hand', async () => {
    const props = { outfit: randomOutfit(), avatarUrl: null, showName: false };
    for (const [h, n] of [['beer', 'held-beer'], ['log', 'held-log']] as const) {
      const r = await ReactThreeTestRenderer.create(createElement(Character, { ...props, held: h }));
      expect(r.scene.findAll((o) => o.instance.name === n).length).toBe(1);
    }
  });
});

describe('Character held item', () => {
  it('renders a pin in the hand only when held', async () => {
    const props = { outfit: randomOutfit(), avatarUrl: null, showName: false };
    const held = await ReactThreeTestRenderer.create(createElement(Character, { ...props, held: 'pin' }));
    expect(held.scene.findAll((o) => o.instance.name === 'held-pin').length).toBe(1);
    const empty = await ReactThreeTestRenderer.create(createElement(Character, props));
    expect(empty.scene.findAll((o) => o.instance.name === 'held-pin').length).toBe(0);
  });
});

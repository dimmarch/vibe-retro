import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { createElement } from 'react';
import { randomOutfit } from '@campfire/shared';
import { Character, rightArmPitch } from '../src/scene/Character';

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

describe('Character held item', () => {
  it('renders a pin in the hand only when held', async () => {
    const props = { outfit: randomOutfit(), avatarUrl: null, showName: false };
    const held = await ReactThreeTestRenderer.create(createElement(Character, { ...props, held: 'pin' }));
    expect(held.scene.findAll((o) => o.instance.name === 'held-pin').length).toBe(1);
    const empty = await ReactThreeTestRenderer.create(createElement(Character, props));
    expect(empty.scene.findAll((o) => o.instance.name === 'held-pin').length).toBe(0);
  });
});

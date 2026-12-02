import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { createElement } from 'react';
import { randomOutfit, SIP_ANIM_MS } from '@campfire/shared';
import { Euler, Vector3 } from 'three';
import { Character, LOG_WRIST_PITCH, bottleWristPitch, rightArmPitch, sipPhase } from '../src/scene/Character';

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
    expect(rightArmPitch('beer', false, 0, 1)).toBeCloseTo(-2.15); // to the mouth, not the top of the head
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

describe('held item orientation in torso space', () => {
  const axis = (v: Vector3, wrist: number, arm: number) =>
    v.clone().applyEuler(new Euler(wrist, 0, 0)).applyEuler(new Euler(arm, 0, 0));
  it('bottle stands upright at rest', () => {
    const a = axis(new Vector3(0, 1, 0), bottleWristPitch(0), rightArmPitch('beer', false, 0, 0));
    expect(a.y).toBeGreaterThan(0.95);
  });
  it('bottle neck points up and toward the face on a sip', () => {
    const a = axis(new Vector3(0, 1, 0), bottleWristPitch(1), rightArmPitch('beer', false, 0, 1));
    expect(a.y).toBeGreaterThan(0.3);
    expect(a.z).toBeGreaterThan(0.3);
    // Same tilt as before the arm was lowered: the neck at 0.9 rad from vertical, toward the face.
    expect(a.y).toBeCloseTo(Math.cos(0.9));
    expect(a.z).toBeCloseTo(Math.sin(0.9));
  });
  it('log stays horizontal along the facing direction', () => {
    const a = axis(new Vector3(0, 0, 1), LOG_WRIST_PITCH, rightArmPitch('log', false, 0));
    expect(Math.abs(a.y)).toBeLessThan(0.01);
    expect(a.z).toBeGreaterThan(0.99);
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

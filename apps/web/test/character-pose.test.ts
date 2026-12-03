import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { createElement } from 'react';
import { randomOutfit, ROAST_ANIM_MS, SIP_ANIM_MS } from '@campfire/shared';
import { Euler, Vector3, type Object3D } from 'three';
import { BEER_BOTTLE_LEN, Character, LOG_WRIST_PITCH, beerArmPose, rightArmPitch, sipPhase, stickArmPose } from '../src/scene/Character';
import { STICK_LEN } from '../src/scene/HeldModels';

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
  it('raises the beer arm on a sip and keeps the log arm', () => {
    expect(rightArmPitch('beer', false, 0, 0)).toBeCloseTo(beerArmPose(0).shoulderPitch);
    expect(rightArmPitch('beer', false, 0, 1)).toBeCloseTo(beerArmPose(1).shoulderPitch);
    expect(beerArmPose(1).shoulderPitch).toBeLessThan(beerArmPose(0).shoulderPitch);
    expect(rightArmPitch('log', false, 0)).toBeCloseTo(-0.4);
  });
  it('holds the beer with a bent elbow: upper arm slightly forward, forearm level at rest, bent more on a sip', () => {
    const rest = beerArmPose(0);
    expect(rest.shoulderPitch).toBeCloseTo(-0.3);
    expect(rest.shoulderPitch - rest.elbowBend).toBeCloseTo(-Math.PI / 2); // forearm horizontal, forward
    expect(beerArmPose(1).elbowBend).toBeGreaterThan(rest.elbowBend);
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

describe('beer in the hand (rendered skeleton)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['performance'] }));
  afterEach(() => vi.useRealTimers());

  const props = { outfit: randomOutfit(), avatarUrl: null, showName: false };
  const named = (root: Object3D, name: string): Object3D => {
    const o = root.getObjectByName(name);
    if (!o) throw new Error(`no ${name}`);
    return o;
  };
  /** Bottle cap, neck axis and the mouth (head-mesh front, 0.12 below its centre) in character space. */
  async function bottleAt(sip: 'rest' | 'peak', seated: boolean) {
    const sipAt = sip === 'peak' ? performance.now() - SIP_ANIM_MS / 2 : undefined;
    const r = await ReactThreeTestRenderer.create(createElement(Character, { ...props, held: 'beer', seated, sipAt }));
    await r.advanceFrames(1, 0.016);
    const root = r.scene.instance as Object3D;
    root.updateMatrixWorld(true);
    const bottle = named(root, 'held-beer-bottle');
    const base = new Vector3().applyMatrix4(bottle.matrixWorld);
    const cap = new Vector3(0, BEER_BOTTLE_LEN, 0).applyMatrix4(bottle.matrixWorld);
    const mouth = new Vector3(0, -0.12, 0.26).applyMatrix4(named(root, 'head').matrixWorld);
    return { cap, mouth, neck: cap.clone().sub(base).normalize() };
  }

  for (const seated of [false, true]) {
    const where = seated ? 'seated' : 'standing';
    it(`stands upright at rest (${where})`, async () => {
      const { neck } = await bottleAt('rest', seated);
      expect(neck.y).toBeGreaterThan(0.9);
    });
    it(`puts the cap at the mouth, base up, neck toward the face at the peak of a sip (${where})`, async () => {
      const { cap, mouth, neck } = await bottleAt('peak', seated);
      expect(cap.distanceTo(mouth)).toBeLessThan(0.12);
      expect(neck.z).toBeLessThan(-0.3); // toward the face, not away like a raised torch
      expect(neck.y).toBeLessThan(0.1); // the base is above the cap (or the bottle is about level)
    });
  }

  it('keeps a straight arm (no elbow bend) for the pin, the log and empty hands', async () => {
    for (const held of ['pin', 'log', null] as const) {
      const r = await ReactThreeTestRenderer.create(createElement(Character, { ...props, held }));
      await r.advanceFrames(1, 0.016);
      expect(named(r.scene.instance as Object3D, 'elbowR').rotation.x).toBe(0);
    }
  });
});

describe('marshmallow stick in the hand (rendered skeleton)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['performance'] }));
  afterEach(() => vi.useRealTimers());

  const props = { outfit: randomOutfit(), avatarUrl: null, showName: false };
  /** Grip→tip direction of the stick in character space; mid-roast when `peak`. */
  async function stickDir(peak: boolean, seated: boolean) {
    const roast = { level: 1 as const, animAt: peak ? performance.now() - ROAST_ANIM_MS / 2 : null, burnUntil: null };
    const r = await ReactThreeTestRenderer.create(createElement(Character, { ...props, held: 'stick', seated, roast }));
    await r.advanceFrames(1, 0.016);
    const root = r.scene.instance as Object3D;
    root.updateMatrixWorld(true);
    const stick = root.getObjectByName('held-stick')!;
    const grip = new Vector3().applyMatrix4(stick.matrixWorld);
    const tip = new Vector3(0, 0, STICK_LEN).applyMatrix4(stick.matrixWorld);
    return tip.sub(grip).normalize();
  }

  for (const seated of [false, true]) {
    const where = seated ? 'seated' : 'standing';
    it(`holds the stick forward and a little up at rest (${where})`, async () => {
      const d = await stickDir(false, seated);
      expect(d.z).toBeGreaterThan(0.7);
      expect(d.y).toBeGreaterThan(0);
    });
    it(`points it forward and down into the fire mid-roast (${where})`, async () => {
      const d = await stickDir(true, seated);
      expect(d.z).toBeGreaterThan(0.6);
      expect(d.y).toBeLessThan(-0.2);
    });
  }

  it('raises the arm forward while roasting', () => {
    expect(stickArmPose(1).shoulderPitch).toBeLessThan(stickArmPose(0).shoulderPitch);
  });

  it('shows flames only on burning marshmallows', async () => {
    const at = (level: 0 | 1 | 2 | 3, burnUntil: number | null) =>
      ReactThreeTestRenderer.create(createElement(Character, { ...props, held: 'stick', roast: { level, animAt: null, burnUntil } }));
    const flames = (r: Awaited<ReturnType<typeof at>>) => r.scene.findAll((o) => o.instance.name === 'marshmallow-flame').length;
    expect(flames(await at(2, null))).toBe(0);
    expect(flames(await at(3, performance.now() + 10_000))).toBeGreaterThan(0);
  });
});

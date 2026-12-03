import { describe, expect, it } from 'vitest';
import { Euler, Vector3 } from 'three';
import { FP_BOTTLE_LEN, FP_STICK_LEN, firstPersonBottlePose, firstPersonStickPose } from '../src/scene/HeldItem';

// Camera space: the camera looks down -Z, vertical fov 70 deg, near plane 0.05.
const TAN = Math.tan((35 * Math.PI) / 180);
/** A point `f` of the way from the cap (0) to the base (1) along the bottle, at sip progress `k`. */
const along = (k: number, f: number) => {
  const { pos, rot } = firstPersonBottlePose(k);
  return new Vector3(0, -FP_BOTTLE_LEN * f, 0).applyEuler(new Euler(...rot)).add(new Vector3(...pos));
};
/** Vertical screen position, -1 = bottom edge, 0 = the crosshair. */
const ndcY = (p: Vector3) => p.y / -p.z / TAN;

describe('first-person bottle', () => {
  it('rests low in the lower right: only the neck and shoulder show, the label and base are below the frame', () => {
    const cap = along(0, 0);
    expect(cap.x).toBeGreaterThan(0.15);
    expect(ndcY(cap)).toBeLessThan(-0.3);
    expect(ndcY(cap)).toBeGreaterThan(-0.7);
    expect(ndcY(along(0, 0.55))).toBeLessThan(-1); // label middle
    expect(ndcY(along(0, 1))).toBeLessThan(-1); // base
  });

  it('never reaches the crosshair or the near plane during a sip', () => {
    for (let k = 0; k <= 1.0001; k += 0.05) {
      for (let f = 0; f <= 1.0001; f += 0.1) {
        const p = along(k, f);
        expect(-p.z).toBeGreaterThan(0.12);
        expect(ndcY(p)).toBeLessThan(-0.12);
      }
    }
  });

  it('tips base-up at the peak, the neck coming toward the camera from below', () => {
    const cap = along(1, 0);
    const base = along(1, 1);
    expect(base.y).toBeGreaterThan(cap.y);
    expect(cap.z).toBeGreaterThan(base.z);
    expect(ndcY(cap)).toBeLessThan(-1); // the cap goes in under the view, at the mouth
  });
});

describe('first-person marshmallow stick', () => {
  /** A point `f` of the way from the grip (0) to the tip (1), at roast progress `k`. */
  const onStick = (k: number, f: number) => {
    const { pos, rot } = firstPersonStickPose(k);
    return new Vector3(0, 0, -FP_STICK_LEN * f).applyEuler(new Euler(...rot)).add(new Vector3(...pos));
  };
  it('rests in the lower right, tip up and forward, in view', () => {
    const grip = onStick(0, 0);
    const tip = onStick(0, 1);
    expect(grip.x).toBeGreaterThan(0.1);
    expect(tip.y).toBeGreaterThan(grip.y);
    expect(tip.z).toBeLessThan(grip.z);
    expect(ndcY(tip)).toBeGreaterThan(-0.9);
    expect(ndcY(tip)).toBeLessThan(0);
  });
  it('goes forward and down into the fire at the peak of a roast', () => {
    const tip0 = onStick(0, 1);
    const tip1 = onStick(1, 1);
    expect(tip1.z).toBeLessThan(tip0.z);
    expect(tip1.y).toBeLessThan(tip0.y);
    expect(tip1.y).toBeLessThan(onStick(1, 0).y); // pointing down
  });
  it('never comes closer than the near plane', () => {
    for (let k = 0; k <= 1.0001; k += 0.1) for (let f = 0; f <= 1.0001; f += 0.2) expect(-onStick(k, f).z).toBeGreaterThan(0.12);
  });
});

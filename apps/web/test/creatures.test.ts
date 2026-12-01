import { describe, expect, it } from "vitest";
import { angleBetween, blinkOpen, pickRespawn, stepHuman, type HumanState } from "../src/scene/creatures";
import { rng } from "../src/scene/layout";
import type { CreatureSpot } from "../src/scene/layout";

const spotAt = (deg: number): CreatureSpot => {
  const a = (deg * Math.PI) / 180;
  return { x: Math.sin(a) * 20, z: Math.cos(a) * 20, eyeY: 1.7, yaw: 0, eyeGap: 0.12, eyeSize: 0.07 };
};
const spots = [0, 45, 90, 135, 180, 225, 270, 315].map(spotAt);
const base = { camForward: [0, 1] as [number, number], camPos: [0, 0] as [number, number] };
const start: HumanState = { spot: 0, visible: true, stareS: 0, hiddenS: 0 };

function run(s: HumanState, steps: number, dt: number, gazeActive: boolean, angleToEyes: number, rand = rng(7)) {
  let cur = s;
  for (let i = 0; i < steps; i++) cur = stepHuman(cur, dt, { gazeActive, angleToEyes, ...base }, spots, rand);
  return cur;
}

describe("stepHuman", () => {
  it("banishes after 1.5 s of continuous stare", () => {
    expect(run(start, 14, 0.1, true, 0.02).visible).toBe(true);
    expect(run(start, 15, 0.1, true, 0.02).visible).toBe(false);
  });
  it("looking away resets the stare", () => {
    let s = run(start, 14, 0.1, true, 0.02);
    s = run(s, 1, 0.1, true, 0.2);
    s = run(s, 14, 0.1, true, 0.02);
    expect(s.visible).toBe(true);
  });
  it("no banish while gaze is inactive", () => {
    const s = run(start, 30, 0.1, false, 0);
    expect(s.visible).toBe(true);
    expect(s.stareS).toBe(0);
  });
  it("returns after 15 s at another spot", () => {
    const hidden = run(start, 15, 0.1, true, 0.02);
    expect(hidden.visible).toBe(false);
    expect(run(hidden, 149, 0.1, true, 0.02).visible).toBe(false);
    const back = run(hidden, 150, 0.1, true, 0.02);
    expect(back.visible).toBe(true);
    expect(back.spot).not.toBe(start.spot);
  });
});

describe("pickRespawn", () => {
  it("prefers out-of-view spots", () => {
    const three = [0, 20, 180].map(spotAt);
    for (let seed = 1; seed <= 20; seed++) {
      expect(pickRespawn(three, 0, [0, 0], [0, 1], rng(seed))).toBe(2);
    }
  });
  it("treats a spot 60 deg to the side as still in view", () => {
    const three = [0, 60, 180].map(spotAt);
    for (let seed = 1; seed <= 20; seed++) {
      expect(pickRespawn(three, 0, [0, 0], [0, 1], rng(seed))).toBe(2);
    }
  });
  it("when everything else is in view, never returns prev", () => {
    const three = [0, 10, 20].map(spotAt);
    for (let seed = 1; seed <= 20; seed++) {
      expect([1, 2]).toContain(pickRespawn(three, 0, [0, 0], [0, 1], rng(seed)));
    }
  });
});

describe("angleBetween", () => {
  it("measures radians between directions", () => {
    expect(angleBetween([0, 0, 1], [0, 0, 5])).toBeCloseTo(0);
    expect(angleBetween([0, 0, 1], [3, 0, 0])).toBeCloseTo(Math.PI / 2);
    expect(angleBetween([0, 0, 1], [0, 0, -2])).toBeCloseTo(Math.PI);
  });
});

describe("blinkOpen", () => {
  it("closes ~0.15 s every 3-8 s", () => {
    for (const seed of [1, 2, 3]) {
      let closed = 0;
      let n = 0;
      const gaps: number[] = [];
      let lastEnd: number | null = null;
      let prevOpen = true;
      for (let i = 0; i < 6000; i++) {
        const t = i * 0.01;
        const open = blinkOpen(t, seed);
        n++;
        if (!open) closed++;
        if (prevOpen && !open && lastEnd !== null) gaps.push(t - lastEnd);
        if (!prevOpen && open) lastEnd = t;
        prevOpen = open;
      }
      expect(closed / n).toBeGreaterThanOrEqual(0.01);
      expect(closed / n).toBeLessThanOrEqual(0.08);
      expect(gaps.length).toBeGreaterThan(5);
      for (const g of gaps) {
        expect(g).toBeGreaterThanOrEqual(3 - 1e-9);
        expect(g).toBeLessThanOrEqual(8 + 1e-9);
      }
    }
  });
});

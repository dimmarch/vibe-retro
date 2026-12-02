import { describe, expect, it } from "vitest";
import { angleBetween, blinkOpen, humanAt, pickRespawn, stepHuman, type HumanState } from "../src/scene/creatures";
import { rng } from "../src/scene/layout";
import type { CreatureSpot } from "../src/scene/layout";

const spotAt = (deg: number): CreatureSpot => {
  const a = (deg * Math.PI) / 180;
  return { x: Math.sin(a) * 20, z: Math.cos(a) * 20, eyeY: 1.7, yaw: 0, eyeGap: 0.12, eyeSize: 0.07 };
};
const spots = [0, 45, 90, 135, 180, 225, 270, 315].map(spotAt);
const camForward: [number, number] = [0, 1];
const start: HumanState = humanAt(spots, 0);

function run(
  s: HumanState,
  steps: number,
  dt: number,
  gazeActive: boolean,
  angleToEyes: number,
  rand: () => number = rng(7),
  camPos: [number, number] = [0, 0],
) {
  let cur = s;
  for (let i = 0; i < steps; i++) cur = stepHuman(cur, dt, { gazeActive, angleToEyes, camForward, camPos }, spots, rand);
  return cur;
}

describe("stepHuman", () => {
  const fadeRand = () => 0.5; // >= 0.2 -> fade
  const chargeRand = () => 0.1; // < 0.2 -> charge
  it("idle without gaze or outside the cone stays idle", () => {
    expect(run(start, 30, 0.1, false, 0, fadeRand).phase).toBe("idle");
    expect(run(start, 30, 0.1, true, 0.2, fadeRand).phase).toBe("idle");
  });
  it("one aimed frame starts the fade; looking away does not stop it; gone after 2 s", () => {
    let s = run(start, 1, 0.1, true, 0.02, fadeRand);
    expect(s.phase).toBe("fading");
    s = run(s, 19, 0.1, false, 1, fadeRand);
    expect(s.phase).toBe("fading");
    s = run(s, 1, 0.1, false, 1, fadeRand);
    expect(s.phase).toBe("hidden");
  });
  it("20 % roll starts a charge", () => {
    expect(run(start, 1, 0.1, true, 0.02, chargeRand).phase).toBe("charging");
  });
  it("charge runs at 9 m/s toward the player and faces them", () => {
    let s = run(start, 1, 0.1, true, 0.02, chargeRand); // spot 0 is at (0, 20)
    s = run(s, 1, 0.1, false, 1, chargeRand); // player at origin
    expect(s.pos[0]).toBeCloseTo(0);
    expect(s.pos[1]).toBeCloseTo(20 - 0.9);
    expect(s.yaw).toBeCloseTo(Math.PI);
  });
  it("vanishes on contact (<= 0.6 m) after ~2.2 s from 20 m", () => {
    let s = run(start, 1, 0.1, true, 0.02, chargeRand);
    s = run(s, 21, 0.1, false, 1, chargeRand);
    expect(s.phase).toBe("charging");
    s = run(s, 1, 0.1, false, 1, chargeRand);
    expect(s.phase).toBe("hidden");
  });
  it("big dt does not overshoot the player", () => {
    let s: HumanState = { ...run(start, 1, 0.1, true, 0.02, chargeRand), pos: [0, 0.65] };
    s = run(s, 1, 0.1, false, 1, chargeRand);
    expect(s.phase).toBe("hidden");
  });
  it("player on top of the human: hidden, no NaN", () => {
    const s = run({ ...start, phase: "charging", pos: [0, 0] }, 1, 0.1, false, 1, chargeRand);
    expect(s.phase).toBe("hidden");
    expect(Number.isNaN(s.yaw)).toBe(false);
  });
  it("charge times out after 8 s", () => {
    let s = run(start, 1, 0.1, true, 0.02, chargeRand);
    s = run(s, 79, 0.1, false, 1, chargeRand, [0, 1000]);
    expect(s.phase).toBe("charging");
    s = run(s, 1, 0.1, false, 1, chargeRand, [0, 1000]);
    expect(s.phase).toBe("hidden");
  });
  it("hidden ignores gaze and returns after 15 s at another spot, idle at its position", () => {
    let s = run(run(start, 1, 0.1, true, 0.02, fadeRand), 20, 0.1, true, 0.02, fadeRand);
    expect(s.phase).toBe("hidden");
    s = run(s, 149, 0.1, true, 0.02, fadeRand);
    expect(s.phase).toBe("hidden");
    s = run(s, 1, 0.1, true, 0.02, fadeRand);
    expect(s.phase).toBe("idle");
    expect(s.spot).not.toBe(0);
    expect(s.pos).toEqual([spots[s.spot]!.x, spots[s.spot]!.z]);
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

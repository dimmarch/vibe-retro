import type { CreatureSpot } from "./layout";

/** Stare-to-banish tuning: cone half-angle (rad), seconds of unbroken stare, seconds until the human returns. */
export const STARE = { angle: (4 * Math.PI) / 180, holdS: 1.5, respawnS: 15 };

/** Spots further than this from the camera forward (spec: ~90 deg) count as out of view when respawning. */
const VIEW_HALF = Math.PI / 2;
const EPS = 1e-9;

export type HumanState = { spot: number; visible: boolean; stareS: number; hiddenS: number };

/** Angle of a spot relative to the camera's forward direction (radians, 0..PI). */
function spotAngle(spot: CreatureSpot, camPos: [number, number], camForward: [number, number]): number {
  const dx = spot.x - camPos[0];
  const dz = spot.z - camPos[1];
  const len = Math.hypot(dx, dz) || 1;
  const cos = (dx * camForward[0] + dz * camForward[1]) / len;
  return Math.acos(Math.max(-1, Math.min(1, cos)));
}

/** Choose the next spot: never `prev`; prefer spots outside the camera's view. */
export function pickRespawn(
  spots: CreatureSpot[],
  prev: number,
  camPos: [number, number],
  camForward: [number, number],
  rand: () => number,
): number {
  const others = spots.map((_, i) => i).filter((i) => i !== prev);
  if (others.length === 0) return prev;
  const hidden = others.filter((i) => spotAngle(spots[i], camPos, camForward) > VIEW_HALF);
  const pool = hidden.length > 0 ? hidden : others;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

export function stepHuman(
  s: HumanState,
  dt: number,
  input: { gazeActive: boolean; angleToEyes: number; camForward: [number, number]; camPos: [number, number] },
  spots: CreatureSpot[],
  rand: () => number,
): HumanState {
  if (s.visible) {
    if (!input.gazeActive || input.angleToEyes >= STARE.angle) return { ...s, stareS: 0 };
    const stareS = s.stareS + dt;
    if (stareS >= STARE.holdS - EPS) return { ...s, visible: false, stareS: 0, hiddenS: 0 };
    return { ...s, stareS };
  }
  const hiddenS = s.hiddenS + dt;
  if (hiddenS >= STARE.respawnS - EPS) {
    const spot = pickRespawn(spots, s.spot, input.camPos, input.camForward, rand);
    return { spot, visible: true, stareS: 0, hiddenS: 0 };
  }
  return { ...s, hiddenS };
}

/** Angle in radians between two 3D directions (need not be normalised). */
export function angleBetween(dir: [number, number, number], to: [number, number, number]): number {
  const dot = dir[0] * to[0] + dir[1] * to[1] + dir[2] * to[2];
  const len = Math.hypot(...dir) * Math.hypot(...to);
  if (len === 0) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot / len)));
}

const BLINK_S = 0.15;

/** Deterministic pseudo-random in [0,1) from (seed, index). */
function hash01(seed: number, i: number): number {
  const x = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Eyes are closed for ~0.15 s at the end of each cycle; open gap between blinks is 3..7.85 s, derived from `seed`. */
export function blinkOpen(t: number, seed: number): boolean {
  let start = 0;
  for (let i = 0; ; i++) {
    const open = 3 + hash01(seed, i) * 4.85;
    const end = start + open + BLINK_S;
    if (t < end) return t < start + open;
    start = end;
  }
}

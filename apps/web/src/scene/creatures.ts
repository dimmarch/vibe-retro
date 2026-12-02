import { FOREST_WALL, type CreatureSpot } from "./layout";

/**
 * Stranger tuning: aim cone half-angle (rad); seconds to turn his back once aimed at; walk-off speed (m/s);
 * chance he charges instead; charge speed (m/s); contact distance (human + player radius, m); charge give-up time (s);
 * seconds until he returns.
 */
export const HUMAN = {
  angle: (4 * Math.PI) / 180,
  turnS: 0.4,
  leaveSpeed: 6,
  chargeP: 0.2,
  chargeSpeed: 9,
  hitDist: 0.6,
  chargeMaxS: 8,
  respawnS: 15,
};

/** Spots further than this from the camera forward (spec: ~90 deg) count as out of view when respawning. */
const VIEW_HALF = Math.PI / 2;
const EPS = 1e-9;

export type HumanPhase = "idle" | "leaving" | "charging" | "hidden";
/** `pos` is the ground x/z (moves while leaving or charging); `t` is seconds spent in the current phase. */
export type HumanState = {
  phase: HumanPhase;
  spot: number;
  pos: [number, number];
  yaw: number;
  t: number;
  /** The charge ended on contact with the player, not on a timeout (kept while hidden, gone on respawn). */
  caught?: true;
};

/** A stranger standing idle at `spots[spot]`. */
export function humanAt(spots: CreatureSpot[], spot: number): HumanState {
  const sp = spots[spot]!;
  return { phase: "idle", spot, pos: [sp.x, sp.z], yaw: sp.yaw, t: 0 };
}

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

/**
 * One frame of the stranger: a single aimed frame seals his fate — he turns his back over HUMAN.turnS and walks
 * straight out from the centre at HUMAN.leaveSpeed (through trees), vanishing at the forest wall, or (HUMAN.chargeP)
 * charges straight at the player and vanishes on contact; HUMAN.respawnS later he returns elsewhere.
 */
export function stepHuman(
  s: HumanState,
  dt: number,
  input: { gazeActive: boolean; angleToEyes: number; camForward: [number, number]; camPos: [number, number] },
  spots: CreatureSpot[],
  rand: () => number,
): HumanState {
  const hidden: HumanState = { ...s, phase: "hidden", t: 0 };
  switch (s.phase) {
    case "idle":
      if (!input.gazeActive || input.angleToEyes >= HUMAN.angle) return s;
      return { ...s, phase: rand() < HUMAN.chargeP ? "charging" : "leaving", t: 0 };
    case "leaving": {
      const t = s.t + dt;
      const r = Math.hypot(s.pos[0], s.pos[1]);
      // Outward from the centre; at the very centre, keep walking the way he faces.
      const u: [number, number] = r > EPS ? [s.pos[0] / r, s.pos[1] / r] : [Math.sin(s.yaw), Math.cos(s.yaw)];
      const outYaw = Math.atan2(u[0], u[1]);
      if (t < HUMAN.turnS - EPS) return { ...s, yaw: outYaw - Math.PI + (Math.PI * t) / HUMAN.turnS, t };
      const step = HUMAN.leaveSpeed * Math.min(dt, t - HUMAN.turnS);
      const pos: [number, number] = [s.pos[0] + u[0] * step, s.pos[1] + u[1] * step];
      if (Math.hypot(pos[0], pos[1]) >= FOREST_WALL.radius - EPS) return { ...hidden, pos, yaw: outYaw };
      return { ...s, pos, yaw: outYaw, t };
    }
    case "charging": {
      const dx = input.camPos[0] - s.pos[0];
      const dz = input.camPos[1] - s.pos[1];
      const dist = Math.hypot(dx, dz);
      const step = Math.min(HUMAN.chargeSpeed * dt, dist);
      const k = dist > 0 ? step / dist : 0;
      const pos: [number, number] = [s.pos[0] + dx * k, s.pos[1] + dz * k];
      const yaw = dist > 0 ? Math.atan2(dx, dz) : s.yaw;
      const t = s.t + dt;
      if (dist - step <= HUMAN.hitDist + EPS) return { ...hidden, pos, yaw, caught: true };
      if (t >= HUMAN.chargeMaxS - EPS) return { ...hidden, pos, yaw };
      return { ...s, pos, yaw, t };
    }
    case "hidden": {
      const t = s.t + dt;
      if (t < HUMAN.respawnS - EPS) return { ...s, t };
      return humanAt(spots, pickRespawn(spots, s.spot, input.camPos, input.camForward, rand));
    }
  }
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

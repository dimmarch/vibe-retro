// Campfire look as a function of fire strength v (0 = embers, 1 = normal, 2 = extra-strong).

// Light: warm, flickering 6 ± 1.6, steep falloff (decay 2) and gone by 10 m: the fire lights the log circle,
// the camp props around the clearing stay in the dark.
export const FIRE_LIGHT = { color: '#ff9440', base: 6, flicker: 1.6, distance: 10, decay: 2, y: 1.1 };

export type FireLook = {
  flameHeight: number;
  flameScale: number;
  light: number;
  distance: number;
  sparkSpeed: number;
  halo: number;
};

const LOW: FireLook = { flameHeight: 0.2, flameScale: 0.35, light: 0.8, distance: 3.5, sparkSpeed: 0.3, halo: 0.9 };
const MID: FireLook = {
  flameHeight: 1.15,
  flameScale: 1,
  light: FIRE_LIGHT.base,
  distance: FIRE_LIGHT.distance,
  sparkSpeed: 1,
  halo: 3.2,
};
const HIGH: FireLook = { flameHeight: 3, flameScale: 2, light: 18, distance: 20, sparkSpeed: 2.6, halo: 7 };

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export function fireLook(v: number): FireLook {
  const c = Math.min(2, Math.max(0, v));
  const [a, b, k] = c <= 1 ? [LOW, MID, c] : [MID, HIGH, c - 1];
  return {
    flameHeight: mix(a.flameHeight, b.flameHeight, k),
    flameScale: mix(a.flameScale, b.flameScale, k),
    light: mix(a.light, b.light, k),
    distance: mix(a.distance, b.distance, k),
    sparkSpeed: mix(a.sparkSpeed, b.sparkSpeed, k),
    halo: mix(a.halo, b.halo, k),
  };
}

/** Exponential approach: no jumps when a new fire state arrives. */
export const easeToward = (cur: number, target: number, dt: number, rate = 2): number =>
  target + (cur - target) * Math.exp(-rate * dt);

export const FLARE_MS = 1200;
/** +0.6 at the moment a log is thrown, linearly down to 0 over 1200 ms. */
export const flareBoost = (sinceMs: number): number =>
  sinceMs < 0 || sinceMs >= FLARE_MS ? 0 : 0.6 * (1 - sinceMs / FLARE_MS);

/**
 * A thrown log's burst on top of the (eased) look, outside fireLook's [0, 2] clamp so it shows at full strength
 * too: light and spark speed ×(1 + boost), flames and halo ×(1 + boost / 2). boost 0 = unchanged.
 */
export function withFlare(look: FireLook, boost: number): FireLook {
  if (boost <= 0) return look;
  const strong = 1 + boost;
  const soft = 1 + boost / 2;
  return {
    flameHeight: look.flameHeight * soft,
    flameScale: look.flameScale * soft,
    light: look.light * strong,
    distance: look.distance * soft,
    sparkSpeed: look.sparkSpeed * strong,
    halo: look.halo * soft,
  };
}

/** Pure timing/placement for the night ambience (seeded `rand` in tests, Math.random in the app). */

export type Vec3 = [number, number, number];

/** Seconds between owl hoots. */
export const OWL_GAP_S: [number, number] = [40, 90];
/** Seconds between bird calls. */
export const BIRD_GAP_S: [number, number] = [60, 120];

export const FIRE_POSITION: Vec3 = [0, 0.3, 0];

const CRICKET_R = 11.5;
/** Four crickets around the clearing edge, 90° apart, offset 45° from the axes. */
export const CRICKET_POSITIONS: Vec3[] = [0, 1, 2, 3].map((i) => {
  const a = Math.PI / 4 + (i * Math.PI) / 2;
  return [CRICKET_R * Math.cos(a), 0.2, CRICKET_R * Math.sin(a)];
});

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A random gap within `[min, max]` seconds. */
export function nextGap([min, max]: [number, number], rand: () => number): number {
  return lerp(min, max, rand());
}

/** A random point in the forest for a bird call: 18–28 m out, any angle, 4–8 m up. */
export function birdPosition(rand: () => number): Vec3 {
  const a = rand() * Math.PI * 2;
  const d = lerp(18, 28, rand());
  return [d * Math.cos(a), lerp(4, 8, rand()), d * Math.sin(a)];
}

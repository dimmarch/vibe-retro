import { SCENE, SEATS } from '@campfire/shared';

export const SPAWN_RADIUS = 6;

const pick = <T>(items: readonly T[], rng: () => number): T =>
  items[Math.min(items.length - 1, Math.floor(rng() * items.length))]!;

/** Seat on the log with the fewest occupied seats (random among ties), random free seat on it. */
export function allocateSeat(occupied: ReadonlySet<string>, rng: () => number): string | null {
  const logs = Array.from({ length: SCENE.logCount }, (_, log) => {
    const seats = SEATS.filter((s) => s.log === log);
    return {
      free: seats.filter((s) => !occupied.has(s.id)),
      taken: seats.filter((s) => occupied.has(s.id)).length,
    };
  }).filter((l) => l.free.length > 0);
  if (logs.length === 0) return null;
  const min = Math.min(...logs.map((l) => l.taken));
  const best = logs.filter((l) => l.taken === min);
  return pick(pick(best, rng).free, rng).id;
}

/** Random point on a ring of SPAWN_RADIUS metres around the fire. */
export function standingSpawn(rng: () => number): [number, number] {
  const angle = rng() * 2 * Math.PI;
  return [SPAWN_RADIUS * Math.sin(angle), SPAWN_RADIUS * Math.cos(angle)];
}

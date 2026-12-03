import { ROAST_ANIM_MS, type RoastLevel } from '@campfire/shared';

/** Marshmallow colours by roast level: white, golden brown, almost black, black (burning). */
export const MARSHMALLOW_COLORS = ['#f4efe6', '#b98552', '#3a2a1e', '#1a1410'] as const;

export const marshmallowColor = (level: RoastLevel): string => MARSHMALLOW_COLORS[level];

/** 0..1..0 over ROAST_ANIM_MS after a roast started at `animAt` (performance.now clock); 0 outside the window. */
export const roastPhase = (animAt: number | null, now: number): number => {
  if (animAt === null) return 0;
  const t = (now - animAt) / ROAST_ANIM_MS;
  return t < 0 || t > 1 ? 0 : Math.sin(t * Math.PI);
};

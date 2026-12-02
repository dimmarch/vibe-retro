import { create } from 'zustand';

export const DRUNK = { step: 1 / 3, holdMs: 30_000, fadeMs: 10_000, maxBlurPx: 10, maxWobble: 1.0, wobbleRate: 1.5 } as const;

/** `lastSipAt` is in `performance.now()` milliseconds. */
export type Drunk = { level: number; lastSipAt: number };

/** Held at `level` for `holdMs` after the last sip, then a cosine fade to 0 over `fadeMs`. */
export function drunkAt(d: Drunk, now: number): number {
  const since = now - d.lastSipAt;
  if (since <= DRUNK.holdMs) return d.level;
  const f = (since - DRUNK.holdMs) / DRUNK.fadeMs;
  if (f >= 1) return 0;
  return d.level * 0.5 * (1 + Math.cos(Math.PI * f));
}

export function addSip(d: Drunk, now: number): Drunk {
  return { level: Math.min(1, drunkAt(d, now) + DRUNK.step), lastSipAt: now };
}

/** Rotation of the walking direction in radians: a sum of incommensurable sines in [-1, 1], scaled. */
export function wobble(time: number, drunk: number): number {
  const t = time * DRUNK.wobbleRate;
  const noise = (Math.sin(t * 1.3) + Math.sin(t * 2.1 + 1.7) + Math.sin(t * 3.7 + 4.2)) / 3;
  return drunk === 0 ? 0 : drunk * DRUNK.maxWobble * noise;
}

const SOBER: Drunk = { level: 0, lastSipAt: 0 };

type DrunkStore = { drunk: Drunk; sip(): void; reset(): void };

export const useDrunk = create<DrunkStore>((set) => ({
  drunk: SOBER,
  sip: () => set((s) => ({ drunk: addSip(s.drunk, performance.now()) })),
  reset: () => set({ drunk: SOBER }),
}));

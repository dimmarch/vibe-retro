import type { FireDto } from './protocol';
import { SCENE } from './constants';

/** Campfire strength. All times in ms; `extraUntil = 0` means no extra. */
export type FireState = { level: number; at: number; extraStart: number; extraUntil: number };

export const FIRE = {
  decayPerMs: 0.2 / 60_000,
  log: 0.2,
  extraAt: 1.3,
  extraMs: 30_000,
  extraBonusMs: 10_000,
  extraMaxMs: 60_000,
  reach: SCENE.interactDistance + 0.5,
} as const;

export const freshFire = (now: number): FireState => ({ level: 1, at: now, extraStart: 0, extraUntil: 0 });

export const inExtra = (s: FireState, now: number): boolean => s.extraUntil > 0 && now < s.extraUntil;

/** Strength ignoring the extra: 1.0 during it, then melting from 1.0 since `extraUntil`. Never below 0. */
export const fireLevelAt = (s: FireState, now: number): number => {
  if (s.extraUntil > 0) {
    if (now < s.extraUntil) return 1;
    return Math.max(0, 1 - FIRE.decayPerMs * (now - s.extraUntil));
  }
  return Math.max(0, s.level - FIRE.decayPerMs * (now - s.at));
};

/** What the flame looks like: 2 during the extra, otherwise the level capped at 1. */
export const fireVisualAt = (s: FireState, now: number): number => (inExtra(s, now) ? 2 : Math.min(1, fireLevelAt(s, now)));

export const feedFire = (s: FireState, now: number): FireState => {
  if (inExtra(s, now)) {
    return { ...s, extraUntil: Math.min(s.extraUntil + FIRE.extraBonusMs, s.extraStart + FIRE.extraMaxMs) };
  }
  const level = fireLevelAt(s, now) + FIRE.log;
  if (level >= FIRE.extraAt - 1e-9) return { level: 1, at: now, extraStart: now, extraUntil: now + FIRE.extraMs };
  return { level, at: now, extraStart: 0, extraUntil: 0 };
};

export const toFireDto = (s: FireState, now: number): FireDto => ({
  level: fireLevelAt(s, now),
  extraMs: inExtra(s, now) ? Math.max(0, s.extraUntil - now) : 0,
});

export const fromFireDto = (d: FireDto, now: number): FireState =>
  d.extraMs > 0
    ? { level: 1, at: now, extraStart: now, extraUntil: now + d.extraMs }
    : { level: d.level, at: now, extraStart: 0, extraUntil: 0 };

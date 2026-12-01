/** Remote players are drawn this far in the past so there is always a snapshot to move towards. */
export const INTERP_DELAY_MS = 100;

export type Pose = { pos: [number, number]; yaw: number; pitch: number };
type Snapshot = Pose & { t: number };

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * Two-snapshot interpolation buffer for one remote participant (pure, no three.js).
 *
 * `sample(now)` renders the state at `now - 100 ms`: linear in position and pitch, shortest arc in yaw,
 * and it holds the newest snapshot instead of extrapolating past it. On `push` the older snapshot becomes
 * what is rendered at that moment (re-timed to `t - 100 ms`), so a snapshot that arrives while the
 * previous segment is still playing never makes the avatar jump; the new pose is reached 100 ms later.
 */
export class Interpolator {
  private from: Snapshot | null = null;
  private to: Snapshot | null = null;

  push(t: number, pos: [number, number], yaw: number, pitch: number): void {
    const next: Snapshot = { t, pos: [pos[0], pos[1]], yaw, pitch };
    if (!this.to) {
      this.from = next;
      this.to = next;
      return;
    }
    this.from = { ...this.sample(t), t: t - INTERP_DELAY_MS };
    this.to = next;
  }

  sample(now: number): Pose {
    const a = this.from;
    const b = this.to;
    if (!a || !b) return { pos: [0, 0], yaw: 0, pitch: 0 };
    const span = b.t - a.t;
    const k = span > 0 ? Math.min(1, Math.max(0, (now - INTERP_DELAY_MS - a.t) / span)) : 1;
    return {
      pos: [lerp(a.pos[0], b.pos[0], k), lerp(a.pos[1], b.pos[1], k)],
      yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * k),
      pitch: lerp(a.pitch, b.pitch, k),
    };
  }
}

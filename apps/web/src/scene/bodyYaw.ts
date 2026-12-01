/** The head never turns more than ±80° from the body. */
export const HEAD_YAW_LIMIT = 1.396;
/** Standing: how far the head turns alone before the body follows (45°). */
export const BODY_TURN_IDLE_LIMIT = 0.785;
/** Walking: the body eases to the view yaw at this rate, 1/s (~95% in 0.2 s). */
export const BODY_WALK_RATE = 15;
/** Standing: catch-up rate once the head is past the limit, 1/s. */
export const BODY_IDLE_RATE = 8;

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Next body yaw of a remote avatar. Walking: eases towards the view yaw. Standing: stays put while the head
 * is within ±45°, beyond that eases until the head is back at 45° — smooth, never a snap. Either way the
 * body is never more than ±80° off the view, so the clamped head keeps showing the real view direction.
 */
export function stepBodyYaw(body: number, view: number, walking: boolean, dt: number): number {
  const diff = wrapAngle(view - body);
  const k = (rate: number) => 1 - Math.exp(-rate * dt);
  let next = diff;
  if (walking) next = diff * (1 - k(BODY_WALK_RATE));
  else if (Math.abs(diff) > BODY_TURN_IDLE_LIMIT) {
    const excess = diff - Math.sign(diff) * BODY_TURN_IDLE_LIMIT;
    next = diff - excess * k(BODY_IDLE_RATE);
  }
  // Fast spins: the body is dragged along so the head (clamped to ±80°) still points where the player looks.
  next = Math.max(-HEAD_YAW_LIMIT, Math.min(HEAD_YAW_LIMIT, next));
  return wrapAngle(view - next);
}

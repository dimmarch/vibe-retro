/** Cards around the centre of a stack view: this many on the inner ring, the rest on the outer one. */
export const INNER_RING_MAX = 8;

/** A satellite's place: ring (0 inner, 1 outer), angle on it (radians), tilt (degrees, ±3). */
export type RingSlot = { ring: 0 | 1; angle: number; rotate: number };

/** Shuffled slots for `ids`: angles spaced evenly within each ring, starting from a random phase. */
export function ringLayout(ids: string[], rand: () => number): Map<string, RingSlot> {
  const order = ids.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const rings = [order.slice(0, INNER_RING_MAX), order.slice(INNER_RING_MAX)];
  const slots = new Map<string, RingSlot>();
  rings.forEach((members, ring) => {
    const phase = rand() * Math.PI * 2;
    members.forEach((id, i) => {
      slots.set(id, {
        ring: ring as 0 | 1,
        angle: phase + (i / members.length) * Math.PI * 2,
        rotate: rand() * 6 - 3,
      });
    });
  });
  return slots;
}

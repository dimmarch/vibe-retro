import { SCENE } from './constants';

export type Seat = { id: string; log: number; pos: [number, number]; yaw: number };

// Position on a circle around the fire: angle 0 is +z, increasing towards +x.
const polar = (radius: number, angle: number): [number, number] => [
  radius * Math.sin(angle),
  radius * Math.cos(angle),
];
const facingFire = ([x, z]: [number, number]) => Math.atan2(-x, -z);

const SEAT_OFFSET = 0.5; // metres along the log from its centre
const LOG_STEP = (2 * Math.PI) / SCENE.logCount;

export const SEATS: Seat[] = Array.from({ length: SCENE.logCount }, (_, log) => {
  const angle = log * LOG_STEP;
  const centre = polar(SCENE.logRadius, angle);
  const tangent: [number, number] = [Math.cos(angle), -Math.sin(angle)];
  return Array.from({ length: SCENE.seatsPerLog }, (_, i): Seat => {
    const sign = i === 0 ? -1 : 1;
    const pos: [number, number] = [
      centre[0] + tangent[0] * SEAT_OFFSET * sign,
      centre[1] + tangent[1] * SEAT_OFFSET * sign,
    ];
    return { id: `L${log}S${i}`, log, pos, yaw: facingFire(pos) };
  });
}).flat();

// Props stand on an 8 m circle, in the gaps between logs (half a step off a log).
const PROP_RADIUS = 8;
const propAt = (gap: number) => {
  const pos = polar(PROP_RADIUS, (gap + 0.5) * LOG_STEP);
  return { pos, yaw: facingFire(pos) };
};

export const TABLE = propAt(0);
export const BOARD = { ...propAt(2), width: 4, height: 2.5 };

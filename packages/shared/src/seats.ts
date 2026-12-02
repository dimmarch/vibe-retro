import { SCENE } from './constants';

/** `lift`: seat height above a log's top (0 for logs); `log` is -1 for the chair. */
export type Seat = { id: string; log: number; pos: [number, number]; yaw: number; lift: number; kind: 'log' | 'chair' };

export const CHAIR_SEAT_ID = 'CHAIR';

// Position on a circle around the fire: angle 0 is +z, increasing towards +x.
const polar = (radius: number, angle: number): [number, number] => [
  radius * Math.sin(angle),
  radius * Math.cos(angle),
];
const facingFire = ([x, z]: [number, number]) => Math.atan2(-x, -z);

const SEAT_OFFSET = 0.5; // metres along the log from its centre
const LOG_STEP = (2 * Math.PI) / SCENE.logCount;

const LOG_SEATS: Seat[] = Array.from({ length: SCENE.logCount }, (_, log) => {
  const angle = log * LOG_STEP;
  const centre = polar(SCENE.logRadius, angle);
  const tangent: [number, number] = [Math.cos(angle), -Math.sin(angle)];
  return Array.from({ length: SCENE.seatsPerLog }, (_, i): Seat => {
    const sign = i === 0 ? -1 : 1;
    const pos: [number, number] = [
      centre[0] + tangent[0] * SEAT_OFFSET * sign,
      centre[1] + tangent[1] * SEAT_OFFSET * sign,
    ];
    return { id: `L${log}S${i}`, log, pos, yaw: facingFire(pos), lift: 0, kind: 'log' };
  });
}).flat();

/** Camp kitchen placement around the clearing (degrees, angle 0 = +z towards +x; metres from the fire). */
export const KITCHEN = { deg: 72, dist: 9.8 };
/** Kitchen local layout: the fire with the pot sits in front of the chair, towards the camp's backpacks (+x); the chair faces it. */
export const KITCHEN_FIRE: [number, number] = [0.9, 1.5];
const CHAIR_POS: [number, number] = [0.1, 0.6];
export const KITCHEN_CHAIR = {
  x: CHAIR_POS[0],
  z: CHAIR_POS[1],
  yaw: Math.atan2(KITCHEN_FIRE[0] - CHAIR_POS[0], KITCHEN_FIRE[1] - CHAIR_POS[1]),
};

// The kitchen's frame: world = R_y(yaw) · local + (x, z), facing the fire (as web decorLayout places props).
const chairSeat = (): Seat => {
  const a = (KITCHEN.deg * Math.PI) / 180;
  const [kx, kz] = polar(KITCHEN.dist, a);
  const yaw = facingFire([kx, kz]);
  const pos: [number, number] = [
    kx + KITCHEN_CHAIR.x * Math.cos(yaw) + KITCHEN_CHAIR.z * Math.sin(yaw),
    kz - KITCHEN_CHAIR.x * Math.sin(yaw) + KITCHEN_CHAIR.z * Math.cos(yaw),
  ];
  return { id: CHAIR_SEAT_ID, log: -1, pos, yaw: yaw + KITCHEN_CHAIR.yaw, lift: 0.2, kind: 'chair' };
};

/** Log seats (two per log), then the kitchen folding chair (never auto-allocated). */
export const SEATS: Seat[] = [...LOG_SEATS, chairSeat()];

// The board stands on a 6 m circle, in a gap between logs (half a step off a log); the table is placed from it.
const PROP_RADIUS = 6;
const propAt = (gap: number) => {
  const pos = polar(PROP_RADIUS, (gap + 0.5) * LOG_STEP);
  return { pos, yaw: facingFire(pos) };
};

export const BOARD = { ...propAt(2), width: 4, height: 2.5 };

// The card table stands beside the board, to its right for a viewer facing the board: ~2.2 m from the
// board's post to the nearest table corner, pulled 1 m towards the fire, turned to face the fire.
const TABLE_SIDE = BOARD.width / 2 + 0.16 + 2.2 + 0.8;
const TABLE_FORWARD = 1;
const tablePos: [number, number] = [
  BOARD.pos[0] + Math.cos(BOARD.yaw) * TABLE_SIDE + Math.sin(BOARD.yaw) * TABLE_FORWARD,
  BOARD.pos[1] - Math.sin(BOARD.yaw) * TABLE_SIDE + Math.cos(BOARD.yaw) * TABLE_FORWARD,
];
export const TABLE = { pos: tablePos, yaw: facingFire(tablePos) };

/**
 * Character body proportions (metres, origin at the feet, facing +Z; total height 1.8 m). Shared by the
 * body (Character.tsx) and the accessories (Gear.tsx), so gear stays fitted when proportions change.
 */
export const SKIN_HEX = '#e0a878';
export const HAIR_HEX = '#4a2f1b';
export const LEG = { w: 0.24, seg: 0.35, hipY: 0.7, x: 0.125 };
export const TORSO = { w: 0.5, h: 0.6, d: 0.26, y: 1.0 };
export const ARM = { w: 0.2, upper: 0.3, fore: 0.2, hand: 0.1, shoulderY: 1.3, x: 0.35 };
export const HEAD = 0.5;
export const NECK_Y = 1.3;
/** Bottom of the hand in the arm group (shoulder pivot). */
export const HAND_Y = -ARM.upper - ARM.fore - ARM.hand;

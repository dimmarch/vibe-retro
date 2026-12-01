import { CARD_TYPES, SCENE, SEATS, type CardType } from '@campfire/shared';

export type Interaction = { kind: 'seat'; seatId: string } | { kind: 'table'; cardType: CardType } | { kind: 'board' };

/** Minimal shape of a raycast hit object (a three.js Object3D satisfies it). */
export type HitObject = { userData: { interact?: unknown }; parent: HitObject | null };

export type InteractionContext = {
  /** seatId → occupying userId (null / missing = free). */
  seats: Record<string, string | null>;
  seated: boolean;
};

const LABELS: Record<Interaction['kind'], string> = {
  seat: 'F — сесть',
  table: 'F — взять карточку',
  board: 'F — открыть доску',
};

export const interactionLabel = (i: Interaction): string => LABELS[i.kind];

function tagOf(object: HitObject | null): string | null {
  for (let o = object; o; o = o.parent) {
    if (typeof o.userData.interact === 'string') return o.userData.interact;
  }
  return null;
}

/** What F would do for the object under the crosshair (see World's INTERACTABLE_NAMES tags). */
export function pickInteraction(
  hit: { object: HitObject; distance: number } | null,
  ctx: InteractionContext,
): Interaction | null {
  if (!hit || hit.distance > SCENE.interactDistance) return null;
  const tag = tagOf(hit.object);
  if (!tag) return null;
  if (tag === 'board') return { kind: 'board' };
  const [kind, arg = ''] = tag.split(':');
  if (kind === 'table') {
    return (CARD_TYPES as readonly string[]).includes(arg) ? { kind: 'table', cardType: arg as CardType } : null;
  }
  if (kind === 'seat') {
    if (ctx.seated || ctx.seats[arg] || !SEATS.some((s) => s.id === arg)) return null;
    return { kind: 'seat', seatId: arg };
  }
  return null;
}

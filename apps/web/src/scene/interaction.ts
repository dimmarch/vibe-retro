import { CARD_TYPES, SCENE, SEATS, type CardType } from '@campfire/shared';

export type Interaction =
  | { kind: 'seat'; seatId: string }
  | { kind: 'table'; cardType: CardType }
  | { kind: 'board' }
  /** `taken`: this participant already took their pins (the server gives them out once). */
  | { kind: 'pinbox'; taken: boolean };

/** Minimal shape of a raycast hit object (a three.js Object3D satisfies it). */
export type HitObject = { userData: { interact?: unknown }; parent: HitObject | null };

export type InteractionContext = {
  /** seatId → occupying userId (null / missing = free). */
  seats: Record<string, string | null>;
  seated: boolean;
  /** Own pin count; null = pins not taken yet. */
  pins: number | null;
};

const LABELS: Record<Exclude<Interaction['kind'], 'pinbox'>, string> = {
  seat: 'F — сесть',
  table: 'F — взять карточку',
  board: 'F — открыть доску',
};

export const interactionLabel = (i: Interaction): string =>
  i.kind === 'pinbox' ? (i.taken ? 'Булавки уже взяты' : 'F — взять булавки') : LABELS[i.kind];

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
  if (tag === 'pinbox') return { kind: 'pinbox', taken: ctx.pins !== null };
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

export type InteractionHandlers = { sit(seatId: string): void; openCard(type: CardType): void; openBoard(): void; takePins(): void };

/**
 * F pressed with `target` under the crosshair. Ignored while the cursor is visible (Shift held, menu
 * open): the prompt is hidden then, so F must not act on an invisible target. Returns whether anything
 * happened, so the caller can swallow the keystroke.
 */
export function runInteraction(target: Interaction | null, cursorShown: boolean, h: InteractionHandlers): boolean {
  if (!target || cursorShown) return false;
  if (target.kind === 'pinbox' && target.taken) return false;
  if (target.kind === 'seat') h.sit(target.seatId);
  else if (target.kind === 'table') h.openCard(target.cardType);
  else if (target.kind === 'pinbox') h.takePins();
  else h.openBoard();
  return true;
}

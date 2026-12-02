import { CARD_TYPES, SCENE, SEATS, type CardType } from '@campfire/shared';

export type Interaction =
  | { kind: 'seat'; seatId: string }
  | { kind: 'table'; cardType: CardType }
  | { kind: 'board' }
  /** `taken`: this participant already took their pins (the server gives them out once). */
  | { kind: 'pinbox'; taken: boolean }
  /**
   * Pin a vote into a board unit (`cardId` = its top card); `full`: the unit already has the room's maximum;
   * `already`: one vote per card is on and I already voted in this unit.
   */
  | { kind: 'vote'; cardId: string; full: boolean; already: boolean };

/** Minimal shape of a raycast hit object (a three.js Object3D satisfies it). */
export type HitObject = { userData: { interact?: unknown }; parent: HitObject | null };

export type InteractionContext = {
  /** seatId → occupying userId (null / missing = free). */
  seats: Record<string, string | null>;
  seated: boolean;
  /** Own pin count; null = pins not taken yet. */
  pins: number | null;
  /** The room is in voting mode. */
  voting: boolean;
  /** A pin is in hand (a hotbar slot is selected). */
  holdingPin: boolean;
  /** Votes per board unit, by the id of its top card. */
  unitVotes: Record<string, number>;
  /** The room's maximum of votes per unit (settings.maxVotesPerCard). */
  maxVotes: number;
  /** My own votes per board unit, by the id of its top card. */
  myUnitVotes: Record<string, number>;
  /** The room allows one vote per unit per person (settings.oneVotePerCard). */
  oneVotePerCard: boolean;
};

const ALREADY_VOTED = 'Вы уже проголосовали';

const LABELS: Record<Exclude<Interaction['kind'], 'pinbox' | 'vote'>, string> = {
  seat: 'F — сесть',
  table: 'F — взять карточку',
  board: 'F — открыть доску',
};

export function interactionLabel(i: Interaction): string {
  if (i.kind === 'pinbox') return i.taken ? 'Булавки уже взяты' : 'F — взять булавки';
  if (i.kind === 'vote') return i.full ? 'Максимум булавок' : i.already ? ALREADY_VOTED : 'F — проголосовать';
  return LABELS[i.kind];
}

function tagOf(object: HitObject | null): string | null {
  for (let o = object; o; o = o.parent) {
    if (typeof o.userData.interact === 'string') return o.userData.interact;
  }
  return null;
}

/** Raycast candidates: card hitboxes are aim targets only in vote mode (voting with a pin in hand). */
export function aimTargets<T extends { userData: { interact?: unknown } }>(list: T[], voteMode: boolean): T[] {
  if (voteMode) return list;
  return list.filter((o) => !(typeof o.userData.interact === 'string' && o.userData.interact.startsWith('card:')));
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
  if (kind === 'card') {
    // F on a card opens the board, as on the board itself, unless voting with a pin in hand.
    if (!arg || !ctx.voting || !ctx.holdingPin) return { kind: 'board' };
    return {
      kind: 'vote',
      cardId: arg,
      full: (ctx.unitVotes[arg] ?? 0) >= ctx.maxVotes,
      already: ctx.oneVotePerCard && (ctx.myUnitVotes[arg] ?? 0) > 0,
    };
  }
  if (kind === 'table') {
    return (CARD_TYPES as readonly string[]).includes(arg) ? { kind: 'table', cardType: arg as CardType } : null;
  }
  if (kind === 'seat') {
    if (ctx.seated || ctx.seats[arg] || !SEATS.some((s) => s.id === arg)) return null;
    return { kind: 'seat', seatId: arg };
  }
  return null;
}

export type InteractionHandlers = {
  sit(seatId: string): void;
  openCard(type: CardType): void;
  openBoard(): void;
  takePins(): void;
  vote(cardId: string): void;
  toast(text: string): void;
};

/**
 * F pressed with `target` under the crosshair. Ignored while the cursor is visible (Shift held, menu
 * open): the prompt is hidden then, so F must not act on an invisible target. Returns whether anything
 * happened, so the caller can swallow the keystroke.
 */
export function runInteraction(target: Interaction | null, cursorShown: boolean, h: InteractionHandlers): boolean {
  if (!target || cursorShown) return false;
  if (target.kind === 'pinbox' && target.taken) return false;
  if (target.kind === 'vote' && target.full) return false;
  if (target.kind === 'vote' && target.already) {
    h.toast(ALREADY_VOTED);
    return true;
  }
  if (target.kind === 'seat') h.sit(target.seatId);
  else if (target.kind === 'table') h.openCard(target.cardType);
  else if (target.kind === 'pinbox') h.takePins();
  else if (target.kind === 'vote') h.vote(target.cardId);
  else h.openBoard();
  return true;
}

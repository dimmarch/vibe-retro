import { CARD_TYPES, FIRE, SCENE, SEATS, type CardType, type Held, type Inventory } from '@campfire/shared';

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
  | { kind: 'vote'; cardId: string; full: boolean; already: boolean }
  /** `has`: that item is already in my inventory. */
  | { kind: 'woodpile'; has: boolean }
  | { kind: 'crate'; has: boolean }
  | { kind: 'fire' }
  /** The marshmallow stick in hand, aimed at the fire. */
  | { kind: 'roast' }
  /** Beer in hand and nothing else aimed at: take a sip. */
  | { kind: 'sip' };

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
  /** The item in hand (the selected hotbar slot). */
  held: Held;
  inventory: Inventory;
  /** Votes per board unit, by the id of its top card. */
  unitVotes: Record<string, number>;
  /** The room's maximum of votes per unit (settings.maxVotesPerCard). */
  maxVotes: number;
  /** My own votes per board unit, by the id of its top card. */
  myUnitVotes: Record<string, number>;
  /** The room allows one vote per unit per person (settings.oneVotePerCard). */
  oneVotePerCard: boolean;
  /** My horizontal position (x, z): the fire takes a log only within FIRE.reach of its centre, as on the server. */
  pos: [number, number];
  /** The previous roast is still animated or our marshmallows burn: no roasting now. */
  roastBusy?: boolean;
};

const ALREADY_VOTED = 'Вы уже проголосовали';

const LABELS: Record<Exclude<Interaction['kind'], 'pinbox' | 'vote' | 'woodpile' | 'crate'>, string> = {
  seat: 'F — сесть',
  table: 'F — взять карточку',
  board: 'F — открыть доску',
  fire: 'F — подбросить в костёр',
  roast: 'F — погреть маршмеллоу',
  sip: 'F — глоток',
};

export function interactionLabel(i: Interaction): string {
  if (i.kind === 'pinbox') return i.taken ? 'Булавки уже взяты' : 'F — взять булавки';
  if (i.kind === 'vote') return i.full ? 'Максимум булавок' : i.already ? ALREADY_VOTED : 'F — проголосовать';
  if (i.kind === 'woodpile') return i.has ? 'Полено уже есть' : 'F — взять полено';
  if (i.kind === 'crate') return i.has ? 'Пиво уже есть' : 'F — взять пиво';
  return LABELS[i.kind];
}

function tagOf(object: HitObject | null): string | null {
  for (let o = object; o; o = o.parent) {
    if (typeof o.userData.interact === 'string') return o.userData.interact;
  }
  return null;
}

/** Raycast candidates: card hitboxes are aim targets only in vote mode, the fire only with a log or the stick in hand. */
export function aimTargets<T extends { userData: { interact?: unknown } }>(
  list: T[],
  opts: { voteMode: boolean; fireTarget: boolean },
): T[] {
  return list.filter((o) => {
    const t = o.userData.interact;
    if (typeof t !== 'string') return true;
    if (t.startsWith('card:')) return opts.voteMode;
    if (t === 'fire') return opts.fireTarget;
    return true;
  });
}

/** What F would do for the object under the crosshair (see World's INTERACTABLE_NAMES tags). */
export function pickInteraction(
  hit: { object: HitObject; distance: number } | null,
  ctx: InteractionContext,
): Interaction | null {
  const aimed = hit && hit.distance <= SCENE.interactDistance ? pickAimed(hit.object, ctx) : null;
  if (aimed) return aimed;
  return ctx.held === 'beer' ? { kind: 'sip' } : null;
}

function pickAimed(object: HitObject, ctx: InteractionContext): Interaction | null {
  const tag = tagOf(object);
  if (!tag) return null;
  if (tag === 'woodpile') return { kind: 'woodpile', has: ctx.inventory.log };
  if (tag === 'crate') return { kind: 'crate', has: ctx.inventory.beerSips !== null };
  if (tag === 'fire') {
    if (Math.hypot(ctx.pos[0], ctx.pos[1]) > FIRE.reach) return null;
    if (ctx.held === 'log') return { kind: 'fire' };
    if (ctx.held === 'stick' && !ctx.roastBusy) return { kind: 'roast' };
    return null;
  }
  if (tag === 'board') return { kind: 'board' };
  if (tag === 'pinbox') return { kind: 'pinbox', taken: ctx.pins !== null };
  const [kind, arg = ''] = tag.split(':');
  if (kind === 'card') {
    // F on a card opens the board, as on the board itself, unless voting with a pin in hand.
    if (!arg || !ctx.voting || ctx.held !== 'pin') return { kind: 'board' };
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
  take(item: 'beer' | 'log'): void;
  sip(): void;
  feedFire(): void;
  roast(): void;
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
  if ((target.kind === 'woodpile' || target.kind === 'crate') && target.has) return false;
  if (target.kind === 'vote' && target.already) {
    h.toast(ALREADY_VOTED);
    return true;
  }
  if (target.kind === 'seat') h.sit(target.seatId);
  else if (target.kind === 'table') h.openCard(target.cardType);
  else if (target.kind === 'pinbox') h.takePins();
  else if (target.kind === 'vote') h.vote(target.cardId);
  else if (target.kind === 'woodpile') h.take('log');
  else if (target.kind === 'crate') h.take('beer');
  else if (target.kind === 'sip') h.sip();
  else if (target.kind === 'fire') h.feedFire();
  else if (target.kind === 'roast') h.roast();
  else h.openBoard();
  return true;
}

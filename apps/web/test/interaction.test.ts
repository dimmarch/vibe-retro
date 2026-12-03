import { describe, expect, it, vi } from 'vitest';
import { FIRE, type Held, type Inventory } from '@campfire/shared';
import { aimTargets, interactionLabel, pickInteraction, runInteraction } from '../src/scene/interaction';

const NO_ITEMS: Inventory = { beerSips: null, log: false };
const hit = (interact: string, distance: number) => ({ object: { userData: { interact }, parent: null }, distance });

describe('pickInteraction', () => {
  const free = { seats: {}, seated: false, pins: null, voting: false, held: null as Held, inventory: NO_ITEMS, unitVotes: {}, maxVotes: 10, myUnitVotes: {}, oneVotePerCard: false, pos: [0, 0] as [number, number] };

  it('offers a free seat in reach while standing', () => {
    expect(pickInteraction(hit('seat:L0S0', 2.0), free)).toEqual({ kind: 'seat', seatId: 'L0S0' });
  });
  it('offers the kitchen chair, unless it is taken', () => {
    expect(pickInteraction(hit('seat:CHAIR', 2.0), free)).toEqual({ kind: 'seat', seatId: 'CHAIR' });
    expect(pickInteraction(hit('seat:CHAIR', 2.0), { ...free, seats: { CHAIR: 'u1' } })).toBeNull();
  });
  it('ignores a taken seat', () => {
    expect(pickInteraction(hit('seat:L0S0', 2.0), { ...free, seats: { L0S0: 'u1' } })).toBeNull();
  });
  it('ignores targets beyond the interaction distance', () => {
    expect(pickInteraction(hit('seat:L0S0', 3), free)).toBeNull();
    expect(pickInteraction(hit('board', 3), free)).toBeNull();
  });
  it('ignores seats while seated', () => {
    expect(pickInteraction(hit('seat:L0S1', 1.0), { ...free, seated: true })).toBeNull();
  });
  it('maps table stacks and the board', () => {
    expect(pickInteraction(hit('table:bad', 1.5), free)).toEqual({ kind: 'table', cardType: 'bad' });
    expect(pickInteraction(hit('board', 2), free)).toEqual({ kind: 'board' });
  });
  it('finds the tag on a parent and returns null for no hit / unknown tags', () => {
    const child = { userData: {}, parent: { userData: { interact: 'board' }, parent: null } };
    expect(pickInteraction({ object: child, distance: 1 }, free)).toEqual({ kind: 'board' });
    expect(pickInteraction(null, free)).toBeNull();
    expect(pickInteraction(hit('table:meh', 1), free)).toBeNull();
    expect(pickInteraction(hit('seat:nope', 1), free)).toBeNull();
  });
});

describe('pinbox', () => {
  const ctx = (pins: number | null) => ({
    seats: {},
    seated: false,
    pins,
    voting: false,
    held: null as Held,
    inventory: NO_ITEMS,
    unitVotes: {},
    maxVotes: 10,
    myUnitVotes: {},
    oneVotePerCard: false,
    pos: [0, 0] as [number, number],
  });
  it('is available while pins are not taken (null) and taken once pins is a number', () => {
    expect(pickInteraction(hit('pinbox', 1.5), ctx(null))).toEqual({ kind: 'pinbox', taken: false });
    expect(pickInteraction(hit('pinbox', 1.5), ctx(0))).toEqual({ kind: 'pinbox', taken: true });
    expect(pickInteraction(hit('pinbox', 1.5), ctx(3))).toEqual({ kind: 'pinbox', taken: true });
  });
  it('respects the interaction distance', () => {
    expect(pickInteraction(hit('pinbox', 3), ctx(null))).toBeNull();
  });
});

describe('interactionLabel', () => {
  it('labels each action', () => {
    expect(interactionLabel({ kind: 'seat', seatId: 'L0S0' })).toBe('F — сесть');
    expect(interactionLabel({ kind: 'table', cardType: 'good' })).toBe('F — взять карточку');
    expect(interactionLabel({ kind: 'board' })).toBe('F — открыть доску');
    expect(interactionLabel({ kind: 'pinbox', taken: false })).toBe('F — взять булавки');
    expect(interactionLabel({ kind: 'pinbox', taken: true })).toBe('Булавки уже взяты');
    expect(interactionLabel({ kind: 'vote', cardId: 'x', full: false, already: false })).toBe('F — проголосовать');
    expect(interactionLabel({ kind: 'vote', cardId: 'x', full: true, already: false })).toBe('Максимум булавок');
  });
});

describe('runInteraction (F)', () => {
  const handlers = () => ({ sit: vi.fn(), openCard: vi.fn(), openBoard: vi.fn(), takePins: vi.fn(), vote: vi.fn(), toast: vi.fn(), take: vi.fn(), sip: vi.fn(), feedFire: vi.fn(), roast: vi.fn() });

  it('dispatches the aimed interaction', () => {
    const h = handlers();
    runInteraction({ kind: 'seat', seatId: 'L0S0' }, false, h);
    runInteraction({ kind: 'table', cardType: 'idea' }, false, h);
    runInteraction({ kind: 'board' }, false, h);
    expect(runInteraction({ kind: 'pinbox', taken: false }, false, h)).toBe(true);
    expect(h.takePins).toHaveBeenCalledOnce();
    expect(h.sit).toHaveBeenCalledWith('L0S0');
    expect(h.openCard).toHaveBeenCalledWith('idea');
    expect(h.openBoard).toHaveBeenCalledOnce();
  });

  it('does nothing while the cursor is visible (Shift held, menu open): the prompt is hidden then', () => {
    const h = handlers();
    runInteraction({ kind: 'seat', seatId: 'L0S0' }, true, h);
    runInteraction({ kind: 'board' }, true, h);
    runInteraction(null, false, h);
    expect(h.sit).not.toHaveBeenCalled();
    expect(h.openBoard).not.toHaveBeenCalled();
  });
});

describe('runInteraction result', () => {
  const h = () => ({ sit: vi.fn(), openCard: vi.fn(), openBoard: vi.fn(), takePins: vi.fn(), vote: vi.fn(), toast: vi.fn(), take: vi.fn(), sip: vi.fn(), feedFire: vi.fn(), roast: vi.fn() });
  it('reports whether F did something (so its keystroke can be swallowed)', () => {
    expect(runInteraction({ kind: 'table', cardType: 'good' }, false, h())).toBe(true);
    expect(runInteraction({ kind: 'board' }, true, h())).toBe(false);
    expect(runInteraction(null, false, h())).toBe(false);
  });

  it('ignores a taken pin box without calling takePins', () => {
    const hs = h();
    expect(runInteraction({ kind: 'pinbox', taken: true }, false, hs)).toBe(false);
    expect(hs.takePins).not.toHaveBeenCalled();
  });
});

describe('card (vote)', () => {
  const ctx = (
    voting: boolean,
    holdingPin: boolean,
    unitVotes: Record<string, number> = {},
    extra: { maxVotes?: number; myUnitVotes?: Record<string, number>; oneVotePerCard?: boolean } = {},
  ) => ({
    seats: {},
    seated: false,
    pins: 3,
    voting,
    held: (holdingPin ? 'pin' : null) as Held,
    inventory: NO_ITEMS,
    unitVotes,
    maxVotes: 10,
    myUnitVotes: {},
    oneVotePerCard: false,
    pos: [0, 0] as [number, number],
    ...extra,
  });

  it('opens the board unless voting with a pin in hand', () => {
    expect(pickInteraction(hit('card:x', 2), ctx(false, false))).toEqual({ kind: 'board' });
    expect(pickInteraction(hit('card:x', 2), ctx(false, true))).toEqual({ kind: 'board' });
    expect(pickInteraction(hit('card:x', 2), ctx(true, false))).toEqual({ kind: 'board' });
  });
  it('votes while voting with a pin in hand; full at 10 pins', () => {
    expect(pickInteraction(hit('card:x', 2), ctx(true, true))).toEqual({ kind: 'vote', cardId: 'x', full: false, already: false });
    expect(pickInteraction(hit('card:x', 2), ctx(true, true, { x: 9 }))).toEqual({ kind: 'vote', cardId: 'x', full: false, already: false });
    expect(pickInteraction(hit('card:x', 2), ctx(true, true, { x: 10 }))).toEqual({ kind: 'vote', cardId: 'x', full: true, already: false });
  });
  it('full follows the room\'s maxVotes', () => {
    const v = (votes: number) => pickInteraction(hit('card:x', 2), ctx(true, true, { x: votes }, { maxVotes: 3 }));
    expect(v(2)).toEqual({ kind: 'vote', cardId: 'x', full: false, already: false });
    expect(v(3)).toEqual({ kind: 'vote', cardId: 'x', full: true, already: false });
  });
  it('already: only with oneVotePerCard and my vote in the unit', () => {
    const mine = { myUnitVotes: { x: 1 } };
    expect(pickInteraction(hit('card:x', 2), ctx(true, true, {}, { ...mine, oneVotePerCard: true }))).toEqual({
      kind: 'vote',
      cardId: 'x',
      full: false,
      already: true,
    });
    expect(pickInteraction(hit('card:x', 2), ctx(true, true, {}, mine))).toEqual({
      kind: 'vote',
      cardId: 'x',
      full: false,
      already: false,
    });
    expect(
      pickInteraction(hit('card:x', 2), ctx(true, true, {}, { myUnitVotes: { y: 1 }, oneVotePerCard: true })),
    ).toEqual({ kind: 'vote', cardId: 'x', full: false, already: false });
  });
  it('runInteraction: already → toast «Вы уже проголосовали», no vote request', () => {
    const hs = { sit: vi.fn(), openCard: vi.fn(), openBoard: vi.fn(), takePins: vi.fn(), vote: vi.fn(), toast: vi.fn(), take: vi.fn(), sip: vi.fn(), feedFire: vi.fn(), roast: vi.fn() };
    expect(runInteraction({ kind: 'vote', cardId: 'x', full: false, already: true }, false, hs)).toBe(true);
    expect(hs.toast).toHaveBeenCalledWith('Вы уже проголосовали');
    expect(hs.vote).not.toHaveBeenCalled();
  });
  it('labels an already-voted unit', () => {
    expect(interactionLabel({ kind: 'vote', cardId: 'x', full: false, already: true })).toBe('Вы уже проголосовали');
  });
  it('respects the interaction distance', () => {
    expect(pickInteraction(hit('card:x', 3), ctx(true, true))).toBeNull();
  });
  it('runInteraction votes, but not on a full unit', () => {
    const hs = { sit: vi.fn(), openCard: vi.fn(), openBoard: vi.fn(), takePins: vi.fn(), vote: vi.fn(), toast: vi.fn(), take: vi.fn(), sip: vi.fn(), feedFire: vi.fn(), roast: vi.fn() };
    expect(runInteraction({ kind: 'vote', cardId: 'x', full: false, already: false }, false, hs)).toBe(true);
    expect(hs.vote).toHaveBeenCalledWith('x');
    hs.vote.mockClear();
    expect(runInteraction({ kind: 'vote', cardId: 'x', full: true, already: false }, false, hs)).toBe(false);
    expect(runInteraction({ kind: 'vote', cardId: 'x', full: false, already: false }, true, hs)).toBe(false);
    expect(hs.vote).not.toHaveBeenCalled();
    expect(hs.openBoard).not.toHaveBeenCalled();
  });
});

describe('aimTargets', () => {
  const mk = (interact: string) => ({ userData: { interact } });
  const list = [mk('board'), mk('card:a'), mk('table:bad'), mk('seat:L0S0')];
  const tags = (l: { userData: { interact: string } }[]) => l.map((o) => o.userData.interact);

  it('drops card hitboxes unless voting with a pin in hand', () => {
    expect(tags(aimTargets(list, { voteMode: false, fireTarget: false }))).toEqual(['board', 'table:bad', 'seat:L0S0']);
  });
  it('keeps card hitboxes in vote mode', () => {
    expect(tags(aimTargets(list, { voteMode: true, fireTarget: false }))).toEqual(['board', 'card:a', 'table:bad', 'seat:L0S0']);
  });
});

describe('items and fire', () => {
  const base = { seats: {}, seated: false, pins: null, voting: false, held: null as Held, inventory: NO_ITEMS, unitVotes: {}, maxVotes: 10, myUnitVotes: {}, oneVotePerCard: false, pos: [0, 0] as [number, number] };
  const hs = () => ({ sit: vi.fn(), openCard: vi.fn(), openBoard: vi.fn(), takePins: vi.fn(), vote: vi.fn(), toast: vi.fn(), take: vi.fn(), sip: vi.fn(), feedFire: vi.fn(), roast: vi.fn() });

  it('woodpile and crate carry has from the inventory', () => {
    expect(pickInteraction(hit('woodpile', 2), base)).toEqual({ kind: 'woodpile', has: false });
    expect(pickInteraction(hit('woodpile', 2), { ...base, inventory: { beerSips: null, log: true } })).toEqual({ kind: 'woodpile', has: true });
    expect(pickInteraction(hit('crate', 2), base)).toEqual({ kind: 'crate', has: false });
    expect(pickInteraction(hit('crate', 2), { ...base, inventory: { beerSips: 0, log: false } })).toEqual({ kind: 'crate', has: true });
    expect(pickInteraction(hit('crate', 3), base)).toBeNull();
  });
  it('labels', () => {
    expect(interactionLabel({ kind: 'woodpile', has: false })).toBe('F — взять полено');
    expect(interactionLabel({ kind: 'woodpile', has: true })).toBe('Полено уже есть');
    expect(interactionLabel({ kind: 'crate', has: false })).toBe('F — взять пиво');
    expect(interactionLabel({ kind: 'crate', has: true })).toBe('Пиво уже есть');
    expect(interactionLabel({ kind: 'fire' })).toBe('F — подбросить в костёр');
    expect(interactionLabel({ kind: 'sip' })).toBe('F — глоток');
  });
  it('fire only with a log in hand', () => {
    expect(pickInteraction(hit('fire', 2.4), { ...base, held: 'log' })).toEqual({ kind: 'fire' });
    expect(pickInteraction(hit('fire', 2.4), { ...base, held: 'beer' })).toEqual({ kind: 'sip' });
    expect(pickInteraction(hit('fire', 2.4), base)).toBeNull();
  });
  it('fire only within the server\'s FIRE.reach of the centre (by player position)', () => {
    const log = { ...base, held: 'log' as Held };
    // A seated player (~2.84 m) can throw; one standing behind a log (~3.3 m) cannot, though the hitbox is in reach.
    expect(pickInteraction(hit('fire', 1.2), { ...log, pos: [2.84, 0] })).toEqual({ kind: 'fire' });
    expect(pickInteraction(hit('fire', 1.2), { ...log, pos: [0, -FIRE.reach] })).toEqual({ kind: 'fire' });
    expect(pickInteraction(hit('fire', 1.2), { ...log, pos: [3.3, 0] })).toBeNull();
    expect(pickInteraction(hit('fire', 1.2), { ...log, pos: [2.4, 2.4] })).toBeNull();
  });
  it('sip fallback with beer in hand', () => {
    const b = { ...base, held: 'beer' as Held };
    expect(pickInteraction(null, b)).toEqual({ kind: 'sip' });
    expect(pickInteraction(hit('seat:L0S0', 2), b)).toEqual({ kind: 'seat', seatId: 'L0S0' });
    expect(pickInteraction(hit('board', 3), b)).toEqual({ kind: 'sip' });
    expect(pickInteraction(null, base)).toBeNull();
  });
  it('beer in hand while voting: a card opens the board', () => {
    expect(pickInteraction(hit('card:x', 2), { ...base, held: 'beer', voting: true })).toEqual({ kind: 'board' });
  });
  it('roast at the fire with the stick in hand, within FIRE.reach', () => {
    const stick = { ...base, held: 'stick' as Held, pos: [2.84, 0] as [number, number] };
    expect(pickInteraction(hit('fire', 1.2), stick)).toEqual({ kind: 'roast' });
    expect(pickInteraction(hit('fire', 1.2), { ...stick, pos: [3.3, 0] })).toBeNull();
    expect(pickInteraction(null, stick)).toBeNull();
    expect(interactionLabel({ kind: 'roast' })).toBe('F — погреть маршмеллоу');
  });
  it('no roast while the previous one is animated or the marshmallows burn', () => {
    const stick = { ...base, held: 'stick' as Held, pos: [2.84, 0] as [number, number], roastBusy: true };
    expect(pickInteraction(hit('fire', 1.2), stick)).toBeNull();
  });
  it('runInteraction roasts', () => {
    const h = hs();
    expect(runInteraction({ kind: 'roast' }, false, h)).toBe(true);
    expect(h.roast).toHaveBeenCalledOnce();
  });
  it('aimTargets keeps fire only with a log', () => {
    const l = [{ userData: { interact: 'fire' } }, { userData: { interact: 'board' } }];
    expect(aimTargets(l, { voteMode: false, fireTarget: false }).map((o) => o.userData.interact)).toEqual(['board']);
    expect(aimTargets(l, { voteMode: false, fireTarget: true })).toHaveLength(2);
  });
  it('runInteraction dispatches take / sip / feedFire and ignores has', () => {
    const h = hs();
    expect(runInteraction({ kind: 'crate', has: false }, false, h)).toBe(true);
    expect(h.take).toHaveBeenCalledWith('beer');
    expect(runInteraction({ kind: 'woodpile', has: false }, false, h)).toBe(true);
    expect(h.take).toHaveBeenCalledWith('log');
    expect(runInteraction({ kind: 'sip' }, false, h)).toBe(true);
    expect(h.sip).toHaveBeenCalledOnce();
    expect(runInteraction({ kind: 'fire' }, false, h)).toBe(true);
    expect(h.feedFire).toHaveBeenCalledOnce();
    const h2 = hs();
    expect(runInteraction({ kind: 'crate', has: true }, false, h2)).toBe(false);
    expect(runInteraction({ kind: 'woodpile', has: true }, false, h2)).toBe(false);
    expect(h2.take).not.toHaveBeenCalled();
  });
});

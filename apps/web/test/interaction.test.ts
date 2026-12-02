import { describe, expect, it, vi } from 'vitest';
import { aimTargets, interactionLabel, pickInteraction, runInteraction } from '../src/scene/interaction';

const hit = (interact: string, distance: number) => ({ object: { userData: { interact }, parent: null }, distance });

describe('pickInteraction', () => {
  const free = { seats: {}, seated: false, pins: null, voting: false, holdingPin: false, unitVotes: {} };

  it('offers a free seat in reach while standing', () => {
    expect(pickInteraction(hit('seat:L0S0', 2.0), free)).toEqual({ kind: 'seat', seatId: 'L0S0' });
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
  const ctx = (pins: number | null) => ({ seats: {}, seated: false, pins, voting: false, holdingPin: false, unitVotes: {} });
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
    expect(interactionLabel({ kind: 'vote', cardId: 'x', full: false })).toBe('F — проголосовать');
    expect(interactionLabel({ kind: 'vote', cardId: 'x', full: true })).toBe('Максимум булавок');
  });
});

describe('runInteraction (F)', () => {
  const handlers = () => ({ sit: vi.fn(), openCard: vi.fn(), openBoard: vi.fn(), takePins: vi.fn(), vote: vi.fn() });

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
  const h = () => ({ sit: vi.fn(), openCard: vi.fn(), openBoard: vi.fn(), takePins: vi.fn(), vote: vi.fn() });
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
  const ctx = (voting: boolean, holdingPin: boolean, unitVotes: Record<string, number> = {}) => ({
    seats: {},
    seated: false,
    pins: 3,
    voting,
    holdingPin,
    unitVotes,
  });

  it('opens the board unless voting with a pin in hand', () => {
    expect(pickInteraction(hit('card:x', 2), ctx(false, false))).toEqual({ kind: 'board' });
    expect(pickInteraction(hit('card:x', 2), ctx(false, true))).toEqual({ kind: 'board' });
    expect(pickInteraction(hit('card:x', 2), ctx(true, false))).toEqual({ kind: 'board' });
  });
  it('votes while voting with a pin in hand; full at 10 pins', () => {
    expect(pickInteraction(hit('card:x', 2), ctx(true, true))).toEqual({ kind: 'vote', cardId: 'x', full: false });
    expect(pickInteraction(hit('card:x', 2), ctx(true, true, { x: 9 }))).toEqual({ kind: 'vote', cardId: 'x', full: false });
    expect(pickInteraction(hit('card:x', 2), ctx(true, true, { x: 10 }))).toEqual({ kind: 'vote', cardId: 'x', full: true });
  });
  it('respects the interaction distance', () => {
    expect(pickInteraction(hit('card:x', 3), ctx(true, true))).toBeNull();
  });
  it('runInteraction votes, but not on a full unit', () => {
    const hs = { sit: vi.fn(), openCard: vi.fn(), openBoard: vi.fn(), takePins: vi.fn(), vote: vi.fn() };
    expect(runInteraction({ kind: 'vote', cardId: 'x', full: false }, false, hs)).toBe(true);
    expect(hs.vote).toHaveBeenCalledWith('x');
    hs.vote.mockClear();
    expect(runInteraction({ kind: 'vote', cardId: 'x', full: true }, false, hs)).toBe(false);
    expect(runInteraction({ kind: 'vote', cardId: 'x', full: false }, true, hs)).toBe(false);
    expect(hs.vote).not.toHaveBeenCalled();
    expect(hs.openBoard).not.toHaveBeenCalled();
  });
});

describe('aimTargets', () => {
  const mk = (interact: string) => ({ userData: { interact } });
  const list = [mk('board'), mk('card:a'), mk('table:bad'), mk('seat:L0S0')];
  const tags = (l: { userData: { interact: string } }[]) => l.map((o) => o.userData.interact);

  it('drops card hitboxes unless voting with a pin in hand', () => {
    expect(tags(aimTargets(list, false))).toEqual(['board', 'table:bad', 'seat:L0S0']);
  });
  it('keeps card hitboxes in vote mode', () => {
    expect(aimTargets(list, true)).toBe(list);
  });
});

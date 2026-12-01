import { describe, expect, it, vi } from 'vitest';
import { interactionLabel, pickInteraction, runInteraction } from '../src/scene/interaction';

const hit = (interact: string, distance: number) => ({ object: { userData: { interact }, parent: null }, distance });

describe('pickInteraction', () => {
  const free = { seats: {}, seated: false };

  it('offers a free seat in reach while standing', () => {
    expect(pickInteraction(hit('seat:L0S0', 2.0), free)).toEqual({ kind: 'seat', seatId: 'L0S0' });
  });
  it('ignores a taken seat', () => {
    expect(pickInteraction(hit('seat:L0S0', 2.0), { seats: { L0S0: 'u1' }, seated: false })).toBeNull();
  });
  it('ignores targets beyond the interaction distance', () => {
    expect(pickInteraction(hit('seat:L0S0', 3), free)).toBeNull();
    expect(pickInteraction(hit('board', 3), free)).toBeNull();
  });
  it('ignores seats while seated', () => {
    expect(pickInteraction(hit('seat:L0S1', 1.0), { seats: {}, seated: true })).toBeNull();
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

describe('interactionLabel', () => {
  it('labels each action', () => {
    expect(interactionLabel({ kind: 'seat', seatId: 'L0S0' })).toBe('F — сесть');
    expect(interactionLabel({ kind: 'table', cardType: 'good' })).toBe('F — взять карточку');
    expect(interactionLabel({ kind: 'board' })).toBe('F — открыть доску');
  });
});

describe('runInteraction (F)', () => {
  const handlers = () => ({ sit: vi.fn(), openCard: vi.fn(), openBoard: vi.fn() });

  it('dispatches the aimed interaction', () => {
    const h = handlers();
    runInteraction({ kind: 'seat', seatId: 'L0S0' }, false, h);
    runInteraction({ kind: 'table', cardType: 'idea' }, false, h);
    runInteraction({ kind: 'board' }, false, h);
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
  const h = () => ({ sit: vi.fn(), openCard: vi.fn(), openBoard: vi.fn() });
  it('reports whether F did something (so its keystroke can be swallowed)', () => {
    expect(runInteraction({ kind: 'table', cardType: 'good' }, false, h())).toBe(true);
    expect(runInteraction({ kind: 'board' }, true, h())).toBe(false);
    expect(runInteraction(null, false, h())).toBe(false);
  });
});

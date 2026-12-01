import { describe, expect, it } from 'vitest';
import { interactionLabel, pickInteraction } from '../src/scene/interaction';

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

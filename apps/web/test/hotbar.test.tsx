import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EMPTY_INVENTORY } from '@campfire/shared';
import { Hotbar } from '../src/ui/Hotbar';
import { slotContents, heldItemOf } from '../src/state/slots';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';

const initialUi = useUi.getState();
beforeEach(() => {
  useUi.setState(initialUi, true);
  useRoom.getState().reset();
});

describe('slotContents', () => {
  it('is three empty slots and the stick without pins', () => {
    expect(slotContents(null, EMPTY_INVENTORY)).toEqual([null, null, null, { item: 'stick', level: 0 }]);
    expect(slotContents(0, EMPTY_INVENTORY)[0]).toBeNull();
  });
  it('puts pins, beer and a log into slots 0-2', () => {
    expect(slotContents(2, { beerSips: 3, log: true })).toEqual([
      { item: 'pin', count: 2 },
      { item: 'beer', count: 3 },
      { item: 'log' },
      { item: 'stick', level: 0 },
    ]);
  });
  it('the stick in slot 3 carries the roast level', () => {
    expect(slotContents(null, EMPTY_INVENTORY, 2)[3]).toEqual({ item: 'stick', level: 2 });
  });
  it('heldItemOf names the held item', () => {
    const slots = slotContents(2, { beerSips: 3, log: true });
    expect(heldItemOf(null, slots)).toBeNull();
    expect(heldItemOf(1, slots)).toBe('beer');
    expect(heldItemOf(2, slots)).toBe('log');
    expect(heldItemOf(3, slots)).toBe('stick');
  });
});

describe('toggleSlot', () => {
  it('takes a non-empty slot, then puts it away', () => {
    const slots = slotContents(3, { beerSips: 2, log: false });
    useUi.getState().toggleSlot(0, slots);
    expect(useUi.getState().heldSlot).toBe(0);
    useUi.getState().toggleSlot(0, slots);
    expect(useUi.getState().heldSlot).toBeNull();
  });
  it('takes beer from slot 1', () => {
    const slots = slotContents(null, { beerSips: 2, log: false });
    useUi.getState().toggleSlot(1, slots);
    expect(useUi.getState().heldSlot).toBe(1);
    useUi.getState().toggleSlot(1, slots);
    expect(useUi.getState().heldSlot).toBeNull();
  });
  it('ignores empty slots', () => {
    useUi.getState().toggleSlot(1, slotContents(3, EMPTY_INVENTORY));
    expect(useUi.getState().heldSlot).toBeNull();
    useUi.getState().toggleSlot(0, slotContents(0, EMPTY_INVENTORY));
    expect(useUi.getState().heldSlot).toBeNull();
  });
});

describe('Hotbar', () => {
  it('renders four numbered slots with the pin count', () => {
    act(() => useRoom.getState().applyPins(3));
    render(<Hotbar />);
    const slots = screen.getAllByRole('button');
    expect(slots).toHaveLength(4);
    expect(slots[0]).toHaveTextContent('1');
    expect(slots[0]).toHaveTextContent('3');
    expect(slots[3]).toHaveTextContent('4');
  });
  it('shows the sip count of the beer in slot 2', () => {
    act(() => useRoom.getState().applyInventory({ beerSips: 3, log: false }));
    render(<Hotbar />);
    expect(screen.getAllByRole('button')[1]).toHaveTextContent('3');
  });
  it('draws beer with its sip count in slot 2 and a log without a count in slot 3', () => {
    act(() => useRoom.getState().applyInventory({ beerSips: 3, log: true }));
    const { container } = render(<Hotbar />);
    const slots = screen.getAllByRole('button');
    const beer = slots[1]!.querySelector('svg');
    expect(beer).toHaveAttribute('data-item', 'beer');
    expect(slots[1]!.querySelector('.slot-count')).toHaveTextContent('3');
    const log = slots[2]!.querySelector('svg');
    expect(log).toHaveAttribute('data-item', 'log');
    expect(slots[2]!.querySelector('.slot-count')).toBeNull();
    expect(container.querySelectorAll('svg[data-item="pin"]')).toHaveLength(0);
  });
  it('draws the pin icon with data-item="pin" in slot 1', () => {
    act(() => useRoom.getState().applyPins(3));
    render(<Hotbar />);
    expect(screen.getAllByRole('button')[0]!.querySelector('svg')).toHaveAttribute('data-item', 'pin');
  });
  it('always has the marshmallow stick in slot 4, coloured by our roast level', async () => {
    render(<Hotbar />);
    const stick = screen.getAllByRole('button')[3]!;
    expect(stick.querySelector('svg')).toHaveAttribute('data-item', 'stick');
    expect(stick.querySelector('svg')).toHaveAttribute('data-level', '0');
    await userEvent.click(stick);
    expect(useUi.getState().heldSlot).toBe(3);
    act(() => {
      useRoom.setState({ selfId: 'me' });
      useRoom.getState().apply({ t: 'roast', userId: 'me', roast: { level: 2, burnLeftMs: null }, anim: true });
    });
    expect(stick.querySelector('svg')).toHaveAttribute('data-level', '2');
  });
  it('always renders four empty slots and ignores clicks on an empty one', async () => {
    render(<Hotbar />);
    const slots = screen.getAllByRole('button');
    expect(slots).toHaveLength(4);
    await userEvent.click(slots[0]!);
    expect(slots[0]).toHaveAttribute('aria-pressed', 'false');
  });
  it('marks the held slot and toggles on click', async () => {
    act(() => useRoom.getState().applyPins(3));
    render(<Hotbar />);
    const first = screen.getAllByRole('button')[0]!;
    expect(first).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(first);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(first);
    expect(first).toHaveAttribute('aria-pressed', 'false');
  });
});

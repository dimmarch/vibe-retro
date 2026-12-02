import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Hotbar, slotContents } from '../src/ui/Hotbar';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';

const initialUi = useUi.getState();
beforeEach(() => {
  useUi.setState(initialUi, true);
  useRoom.getState().reset();
});

describe('slotContents', () => {
  it('is four empty slots without pins', () => {
    expect(slotContents(null)).toEqual([null, null, null, null]);
    expect(slotContents(0)[0]).toBeNull();
  });
  it('puts pins into slot 0', () => {
    expect(slotContents(3)[0]).toEqual({ item: 'pin', count: 3 });
  });
});

describe('toggleSlot', () => {
  it('takes a non-empty slot, then puts it away', () => {
    useUi.getState().toggleSlot(0, 3);
    expect(useUi.getState().heldSlot).toBe(0);
    useUi.getState().toggleSlot(0, 3);
    expect(useUi.getState().heldSlot).toBeNull();
  });
  it('ignores empty slots', () => {
    useUi.getState().toggleSlot(1, 3);
    expect(useUi.getState().heldSlot).toBeNull();
    useUi.getState().toggleSlot(0, 0);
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

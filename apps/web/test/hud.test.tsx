import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SEATS } from '@campfire/shared';
import { Hud } from '../src/ui/Hud';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';

vi.mock('../src/ui/ExportMenu', () => ({ ExportMenu: () => null }));

const initialUi = useUi.getState();
const outfit = { top: 'tshirt', topColor: 'red', bottom: 'pants', bottomColor: 'blue' } as const;
const me = (seatId: string | null) => ({
  user: { id: 'me', name: 'Me', avatar: { kind: 'preset' as const, ref: 'p1' }, outfit },
  seatId,
  pos: [7, 7] as [number, number],
  yaw: 0,
  pitch: 0,
  connected: true,
});

function setup(seats: Record<string, string | null>, seatId: string | null = null) {
  useRoom.setState({ room: { id: 'r', name: 'R', createdAt: '' }, selfId: 'me', participants: { me: me(seatId) }, seats });
  const props = { onSitAuto: vi.fn(), onStand: vi.fn(), onReconnect: vi.fn() };
  render(<Hud {...props} />);
  return props;
}

beforeEach(() => {
  useUi.setState(initialUi, true);
  useRoom.getState().reset();
});

describe('Hud seat button', () => {
  it('"Сесть" is enabled while any seat is free and calls onSitAuto', async () => {
    const seats = Object.fromEntries(SEATS.map((s) => [s.id, 'x' as string | null]));
    seats[SEATS[4]!.id] = null;
    const props = setup(seats);
    const btn = screen.getByRole('button', { name: 'Сесть' });
    expect(btn).toBeEnabled();
    await userEvent.setup().click(btn);
    expect(props.onSitAuto).toHaveBeenCalledTimes(1);
  });

  it('"Сесть" is disabled with a title when all seats are taken', () => {
    setup(Object.fromEntries(SEATS.map((s) => [s.id, 'x'])));
    const btn = screen.getByRole('button', { name: 'Сесть' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('title', 'Все места заняты');
  });

  it('"Сесть" is enabled with no title before seats are known (empty map)', () => {
    setup({});
    const btn = screen.getByRole('button', { name: 'Сесть' });
    expect(btn).toBeEnabled();
    expect(btn).not.toHaveAttribute('title');
  });

  it('shows "Встать" when seated', () => {
    setup({ [SEATS[0]!.id]: 'me' }, SEATS[0]!.id);
    expect(screen.getByRole('button', { name: 'Встать' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Сесть' })).not.toBeInTheDocument();
  });
});

describe('Hud sound toggle', () => {
  it('"Звук" reflects soundOn via aria-pressed and toggles the store', async () => {
    setup({});
    const btn = screen.getByRole('button', { name: 'Звук' });
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(btn).toHaveAttribute('title', 'Выключить звук');
    act(() => btn.click());
    expect(useUi.getState().soundOn).toBe(false);
    expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(btn).toHaveAttribute('title', 'Включить звук');
  });
});

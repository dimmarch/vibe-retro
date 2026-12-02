import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardDto } from '@campfire/shared';

vi.mock('../src/api/client', () => ({
  api: { createCard: vi.fn(), updateCard: vi.fn(), deleteCard: vi.fn() },
}));

import { api } from '../src/api/client';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';
import { CardModal } from '../src/ui/CardModal';

const created: CardDto = {
  id: 'c1',
  roomId: 'r1',
  type: 'bad',
  text: 'Долгие стендапы',
  author: { id: 'u1', name: 'Дима', avatar: { kind: 'preset', ref: 'p1' } },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  stackId: null,
  stackPos: null,
  votes: 0,
  votesRev: 0,
};

beforeEach(() => {
  vi.mocked(api.createCard).mockReset();
  useRoom.getState().reset();
  useRoom.getState().setRoom({ id: 'r1', name: 'Ретро', createdAt: '2026-12-01T09:00:00.000Z', adminId: 'me', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
  act(() => useUi.getState().openModal('card'));
});

afterEach(() => {
  act(() => useUi.getState().closeModal());
});

describe('CardModal', () => {
  it('opens with the type taken from the table stack', () => {
    act(() => useUi.getState().openModal('card', { type: 'idea' }));
    render(<CardModal />);
    expect(screen.getByRole('button', { name: 'Предложения' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('disables ОК for empty text and for text over 500 characters', async () => {
    render(<CardModal />);
    const ok = screen.getByRole('button', { name: 'ОК' });
    expect(ok).toBeDisabled();
    expect(screen.getByText('0/500')).toBeInTheDocument();

    const area = screen.getByLabelText('Текст карточки');
    fireEvent.change(area, { target: { value: '   ' } });
    expect(ok).toBeDisabled();

    fireEvent.change(area, { target: { value: 'x'.repeat(501) } });
    expect(screen.getByText('501/500')).toBeInTheDocument();
    expect(ok).toBeDisabled();

    fireEvent.change(area, { target: { value: 'x'.repeat(500) } });
    expect(ok).toBeEnabled();
  });

  it('submits on Ctrl+Enter with the selected type, adds the card to the room and closes', async () => {
    vi.mocked(api.createCard).mockResolvedValue(created);
    const user = userEvent.setup();
    render(<CardModal />);
    await user.click(screen.getByRole('button', { name: 'Плохо' }));
    await user.type(screen.getByLabelText('Текст карточки'), 'Долгие стендапы');
    await user.keyboard('{Control>}{Enter}{/Control}');

    expect(api.createCard).toHaveBeenCalledWith('r1', { type: 'bad', text: 'Долгие стендапы' });
    await waitFor(() => expect(useUi.getState().modal).toBeNull());
    expect(useRoom.getState().cards.c1).toEqual(created);

    // The echoed card_created is idempotent.
    useRoom.getState().apply({ t: 'card_created', card: created });
    expect(Object.keys(useRoom.getState().cards)).toEqual(['c1']);
  });

  it('keeps the text and shows an error when the API call fails', async () => {
    vi.mocked(api.createCard).mockRejectedValue(new Error('network down'));
    const user = userEvent.setup();
    render(<CardModal />);
    await user.type(screen.getByLabelText('Текст карточки'), 'Не потеряй меня');
    await user.click(screen.getByRole('button', { name: 'ОК' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось сохранить карточку');
    expect(screen.getByLabelText('Текст карточки')).toHaveValue('Не потеряй меня');
    expect(useUi.getState().modal).toBe('card');
  });
});

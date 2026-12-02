import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardDto, CardType } from '@campfire/shared';

vi.mock('../src/api/client', () => ({
  api: { updateCard: vi.fn(), deleteCard: vi.fn() },
}));

import { api } from '../src/api/client';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';
import { CardEditModal } from '../src/ui/CardEditModal';

const mk = (id: string, type: CardType, text: string): CardDto => ({
  id,
  roomId: 'r1',
  type,
  text,
  author: { id: 'u1', name: 'Дима', avatar: { kind: 'preset', ref: 'p1' } },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  stackId: null,
  stackPos: null,
  votes: 0,
  votesRev: 0,
});

const onClose = vi.fn();
const onDeleting = vi.fn();

beforeEach(() => {
  vi.mocked(api.updateCard).mockReset();
  vi.mocked(api.deleteCard).mockReset();
  onClose.mockReset();
  onDeleting.mockReset();
  useRoom.getState().reset();
  useRoom.getState().setRoom({ id: 'r1', name: 'Ретро', createdAt: '2026-12-01T09:00:00.000Z', adminId: 'me', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
  useRoom.getState().setCards([mk('c2', 'bad', 'Долгие стендапы'), mk('c3', 'idea', 'Пицца')]);
  useUi.setState({ toast: null });
});

describe('CardEditModal', () => {
  it('saves text and type with updateCard and closes', async () => {
    vi.mocked(api.updateCard).mockResolvedValue({ ...mk('c2', 'good', 'Короткие стендапы'), updatedAt: '2026-12-01T11:00:00.000Z' });
    const user = userEvent.setup();
    render(<CardEditModal cardId="c2" onClose={onClose} />);
    expect(screen.getByRole('dialog', { name: 'Карточка' })).toBeInTheDocument();
    const area = screen.getByLabelText('Текст карточки');
    expect(area).toHaveValue('Долгие стендапы');
    await user.clear(area);
    await user.type(area, 'Короткие стендапы');
    await user.click(within(screen.getByRole('group', { name: 'Тип карточки' })).getByRole('button', { name: 'Хорошо' }));
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(api.updateCard).toHaveBeenCalledWith('c2', { text: 'Короткие стендапы', type: 'good' });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(useRoom.getState().cards.c2?.text).toBe('Короткие стендапы');
  });

  it('Удалить sits in the header and deletes after confirmation', async () => {
    vi.mocked(api.deleteCard).mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<CardEditModal cardId="c3" onClose={onClose} onDeleting={onDeleting} />);
    const head = document.querySelector('.modal-head') as HTMLElement;
    await user.click(within(head).getByRole('button', { name: 'Удалить' }));
    const confirm = screen.getByRole('dialog', { name: 'Удалить карточку?' });
    expect(api.deleteCard).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Удалить' }));
    expect(api.deleteCard).toHaveBeenCalledWith('c3');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onDeleting).toHaveBeenCalledWith('c3');
    expect(useRoom.getState().cards.c3).toBeUndefined();
    expect(useUi.getState().toast).toBeNull();
  });

  it('closes with a toast when someone else deletes the card', () => {
    render(<CardEditModal cardId="c3" onClose={onClose} />);
    act(() => useRoom.getState().apply({ t: 'card_deleted', cardId: 'c3' }));
    expect(onClose).toHaveBeenCalled();
    expect(useUi.getState().toast?.text).toBe('Карточку удалили');
  });

  it('closes with a toast when voting starts', () => {
    render(<CardEditModal cardId="c3" onClose={onClose} />);
    act(() => useRoom.getState().apply({ t: 'voting_changed', voting: true, sortByVotes: false }));
    expect(onClose).toHaveBeenCalled();
    expect(useUi.getState().toast?.text).toBe('Началось голосование — правка закрыта');
  });

  it('save failure shows an error and keeps the modal', async () => {
    vi.mocked(api.updateCard).mockRejectedValue(new Error('boom'));
    const user = userEvent.setup();
    render(<CardEditModal cardId="c3" onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось сохранить. Попробуй ещё раз.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('404 on save drops the card locally', async () => {
    vi.mocked(api.updateCard).mockRejectedValue(Object.assign(new Error('nf'), { status: 404 }));
    const user = userEvent.setup();
    render(<CardEditModal cardId="c3" onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(useRoom.getState().cards.c3).toBeUndefined());
    expect(onClose).toHaveBeenCalled();
  });

  it('Esc closes only the modal', async () => {
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    const user = userEvent.setup();
    render(<CardEditModal cardId="c3" onClose={onClose} />);
    await user.keyboard('{Escape}');
    window.removeEventListener('keydown', outer);
    expect(onClose).toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
  });
});

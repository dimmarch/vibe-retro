import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardDto, CardType } from '@campfire/shared';

vi.mock('../src/api/client', () => ({
  api: { createCard: vi.fn(), updateCard: vi.fn(), deleteCard: vi.fn() },
}));

import { api } from '../src/api/client';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';
import { BoardOverlay } from '../src/ui/BoardOverlay';

const mk = (id: string, type: CardType, text: string, minute: number): CardDto => {
  const at = new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();
  return {
    id,
    roomId: 'r1',
    type,
    text,
    author: { id: 'u1', name: 'Дима', avatar: { kind: 'preset', ref: 'p1' } },
    createdAt: at,
    updatedAt: at,
  };
};

const cards = [mk('c1', 'good', 'Классный релиз', 1), mk('c2', 'bad', 'Долгие стендапы', 2), mk('c3', 'idea', 'Пицца', 3)];

beforeEach(() => {
  vi.mocked(api.updateCard).mockReset();
  vi.mocked(api.deleteCard).mockReset();
  useRoom.getState().reset();
  useRoom.getState().setRoom({ id: 'r1', name: 'Ретро', createdAt: '2026-12-01T09:00:00.000Z' });
  useRoom.getState().setCards(cards);
  useUi.setState({ toast: null });
  act(() => useUi.getState().openModal('board'));
});

afterEach(() => {
  act(() => useUi.getState().closeModal());
});

const column = (title: string) => screen.getByRole('region', { name: title });

describe('BoardOverlay', () => {
  it('shows three titled columns with their cards and counters', () => {
    render(<BoardOverlay />);
    for (const [title, text] of [
      ['Хорошо', 'Классный релиз'],
      ['Плохо', 'Долгие стендапы'],
      ['Предложения', 'Пицца'],
    ] as const) {
      const col = column(title);
      expect(within(col).getByRole('heading', { name: /Хорошо|Плохо|Предложения/ })).toHaveTextContent(title);
      expect(within(col).getByText(text)).toBeInTheDocument();
      expect(within(col).getByText('1')).toBeInTheDocument();
    }
  });

  it('enlarges a hovered card', async () => {
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.hover(screen.getByText('Пицца'));
    const zoom = screen.getByTestId('card-zoom');
    expect(zoom).toHaveTextContent('Пицца');
    expect(zoom.style.transform).toBe('scale(1.6)');
    expect(zoom.style.transformOrigin).toMatch(/^right/); // right column grows to the left
  });

  it('edits a card in place and saves it with updateCard', async () => {
    const updated = { ...cards[1]!, text: 'Короткие стендапы', type: 'good' as const, updatedAt: '2026-12-01T11:00:00.000Z' };
    vi.mocked(api.updateCard).mockResolvedValue(updated);
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Долгие стендапы'));
    const area = screen.getByLabelText('Текст карточки');
    await user.clear(area);
    await user.type(area, 'Короткие стендапы');
    await user.click(within(screen.getByRole('group', { name: 'Тип карточки' })).getByRole('button', { name: 'Хорошо' }));
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(api.updateCard).toHaveBeenCalledWith('c2', { text: 'Короткие стендапы', type: 'good' });
    await waitFor(() => expect(screen.queryByLabelText('Текст карточки')).not.toBeInTheDocument());
    expect(within(column('Хорошо')).getByText('Короткие стендапы')).toBeInTheDocument();
  });

  it('deletes a card after confirmation', async () => {
    vi.mocked(api.deleteCard).mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Пицца'));
    await user.click(screen.getByRole('button', { name: 'Удалить' }));
    const dialog = screen.getByRole('dialog', { name: 'Удалить карточку?' });
    expect(api.deleteCard).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Удалить' }));

    expect(api.deleteCard).toHaveBeenCalledWith('c3');
    await waitFor(() => expect(screen.queryByText('Пицца')).not.toBeInTheDocument());
    expect(useUi.getState().toast).toBeNull();
  });

  it('closes the editor with a toast when someone else deletes the card', async () => {
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Классный релиз'));
    expect(screen.getByLabelText('Текст карточки')).toBeInTheDocument();

    act(() => useRoom.getState().apply({ t: 'card_deleted', cardId: 'c1' }));
    expect(screen.queryByLabelText('Текст карточки')).not.toBeInTheDocument();
    expect(useUi.getState().toast?.text).toBe('Карточку удалили');
  });

  it('closes on F unless typing in the editor, and on Escape', async () => {
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Пицца'));
    await user.type(screen.getByLabelText('Текст карточки'), 'f');
    expect(useUi.getState().modal).toBe('board');
    await user.click(screen.getByRole('button', { name: 'Отмена' }));

    await user.keyboard('f');
    expect(useUi.getState().modal).toBeNull();

    act(() => useUi.getState().openModal('board'));
    await user.keyboard('{Escape}');
    expect(useUi.getState().modal).toBeNull();
  });

  it('keeps key presses away from window (scene) listeners', async () => {
    const onWindowKey = vi.fn();
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Пицца'));
    window.addEventListener('keydown', onWindowKey);
    await user.type(screen.getByLabelText('Текст карточки'), 'wasd');
    window.removeEventListener('keydown', onWindowKey);
    expect(onWindowKey).not.toHaveBeenCalled();
  });
});

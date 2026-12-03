import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardDto, CardType } from '@campfire/shared';

vi.mock('../src/api/client', () => ({
  api: {
    createCard: vi.fn(),
    updateCard: vi.fn(),
    deleteCard: vi.fn(),
    mergeStacks: vi.fn(),
    unstackCard: vi.fn(),
    stackTop: vi.fn(),
    setVoting: vi.fn(),
    vote: vi.fn(),
    retractVote: vi.fn(),
  },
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
    stackId: null,
    stackPos: null,
    votes: 0,
    votesRev: 0,
  };
};

const cards = [mk('c1', 'good', 'Классный релиз', 1), mk('c2', 'bad', 'Долгие стендапы', 2), mk('c3', 'idea', 'Пицца', 3)];

beforeEach(() => {
  vi.mocked(api.updateCard).mockReset();
  vi.mocked(api.deleteCard).mockReset();
  vi.mocked(api.mergeStacks).mockReset();
  vi.mocked(api.unstackCard).mockReset();
  vi.mocked(api.stackTop).mockReset();
  vi.mocked(api.setVoting).mockReset();
  vi.mocked(api.vote).mockReset();
  vi.mocked(api.retractVote).mockReset();
  useRoom.getState().reset();
  useRoom.getState().setRoom({ id: 'r1', name: 'Ретро', createdAt: '2026-12-01T09:00:00.000Z', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
  useRoom.getState().setCards(cards);
  // The cards are authored by u1: act as their author unless a test says otherwise.
  useRoom.setState({ selfId: 'u1' });
  useUi.setState({ toast: null });
  act(() => useUi.getState().openModal('board'));
});

afterEach(() => {
  act(() => useUi.getState().closeModal());
});

const column = (title: string) => screen.getByRole('region', { name: title });
/** ✎ of the board card (or stack) showing `text`. */
const editOf = (text: string) =>
  within(screen.getByText(text).closest('.board-viewable') as HTMLElement).getByRole('button', { name: 'Править' });

describe('BoardOverlay', () => {
  it('hides ✎ on someone else\'s card from a non-admin', () => {
    useRoom.setState({ selfId: 'u2' });
    render(<BoardOverlay />);
    expect(screen.queryAllByRole('button', { name: 'Править' })).toHaveLength(0);
  });

  it('shows ✎ on someone else\'s card to an admin', () => {
    useRoom.setState({ selfId: 'u2', adminIds: ['u2'] });
    render(<BoardOverlay />);
    expect(screen.queryAllByRole('button', { name: 'Править' })).toHaveLength(3);
  });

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


  it('✎ opens the edit modal; saving updates the card', async () => {
    const updated = { ...cards[1]!, text: 'Короткие стендапы', type: 'good' as const, updatedAt: '2026-12-01T11:00:00.000Z' };
    vi.mocked(api.updateCard).mockResolvedValue(updated);
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(editOf('Долгие стендапы'));
    expect(screen.getByRole('dialog', { name: 'Карточка' })).toBeInTheDocument();
    expect(document.querySelector('.card-view')).toBeNull(); // ✎ does not open the view
    const area = screen.getByLabelText('Текст карточки');
    await user.clear(area);
    await user.type(area, 'Короткие стендапы');
    await user.click(within(screen.getByRole('group', { name: 'Тип карточки' })).getByRole('button', { name: 'Хорошо' }));
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(api.updateCard).toHaveBeenCalledWith('c2', { text: 'Короткие стендапы', type: 'good' });
    await waitFor(() => expect(screen.queryByLabelText('Текст карточки')).not.toBeInTheDocument());
    expect(within(column('Хорошо')).getByText('Короткие стендапы')).toBeInTheDocument();
  });

  it('deletes a card from the edit modal after confirmation', async () => {
    vi.mocked(api.deleteCard).mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(editOf('Пицца'));
    await user.click(screen.getByRole('button', { name: 'Удалить' }));
    const dialog = screen.getByRole('dialog', { name: 'Удалить карточку?' });
    await user.click(within(dialog).getByRole('button', { name: 'Удалить' }));

    expect(api.deleteCard).toHaveBeenCalledWith('c3');
    await waitFor(() => expect(screen.queryByText('Пицца')).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog', { name: 'Карточка' })).not.toBeInTheDocument();
    expect(useUi.getState().toast).toBeNull();
  });

  it('closes the edit modal with a toast when someone else deletes the card', async () => {
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(editOf('Классный релиз'));
    expect(screen.getByLabelText('Текст карточки')).toBeInTheDocument();

    act(() => useRoom.getState().apply({ t: 'card_deleted', cardId: 'c1' }));
    expect(screen.queryByLabelText('Текст карточки')).not.toBeInTheDocument();
    expect(useUi.getState().toast?.text).toBe('Карточку удалили');
  });

  it('closes on F unless the edit modal is open, and on Escape', async () => {
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(editOf('Пицца'));
    await user.type(screen.getByLabelText('Текст карточки'), 'f');
    expect(useUi.getState().modal).toBe('board');
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('f');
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
    await user.click(editOf('Пицца'));
    window.addEventListener('keydown', onWindowKey);
    await user.type(screen.getByLabelText('Текст карточки'), 'wasd');
    window.removeEventListener('keydown', onWindowKey);
    expect(onWindowKey).not.toHaveBeenCalled();
  });

  it('keeps the unsaved draft when someone else moves the card to another column', async () => {
    vi.mocked(api.updateCard).mockImplementation(async (id, body) => ({ ...cards[0]!, id, ...body }) as CardDto);
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(editOf('Классный релиз'));
    await user.type(screen.getByLabelText('Текст карточки'), ' и быстрый');

    const moved = { ...cards[0]!, type: 'bad' as const, updatedAt: '2026-12-01T11:00:00.000Z' };
    act(() => useRoom.getState().apply({ t: 'card_updated', card: moved }));

    expect(screen.getByLabelText('Текст карточки')).toHaveValue('Классный релиз и быстрый');
    // The type was not touched locally, so the modal follows the remote change.
    const types = within(screen.getByRole('group', { name: 'Тип карточки' }));
    expect(types.getByRole('button', { name: 'Плохо' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(api.updateCard).toHaveBeenCalledWith('c1', { text: 'Классный релиз и быстрый', type: 'bad' });
  });

  it('hover neither scales nor opens anything', async () => {
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.hover(screen.getByText('Пицца'));
    expect(document.querySelector('[data-testid=card-zoom]')).toBeNull();
    expect(document.querySelector('.board-stack-fan')).toBeNull();
    expect(document.querySelector('.card-view')).toBeNull();
    expect(screen.getByText('Пицца').closest('.board-card')).toHaveClass('board-viewable');
  });

  it('click opens the view; Enter on a focused card too', async () => {
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Пицца'));
    expect(document.querySelector('.card-view-main')).toHaveTextContent('Пицца');
    await user.click(screen.getByRole('button', { name: 'Закрыть просмотр' }));
    expect(document.querySelector('.card-view')).toBeNull();

    (screen.getByText('Долгие стендапы').closest('.board-card') as HTMLElement).focus();
    await user.keyboard('{Enter}');
    expect(document.querySelector('.card-view-main')).toHaveTextContent('Долгие стендапы');
  });

  it('✎ in the view opens the edit modal over it', async () => {
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Пицца'));
    await user.click(within(document.querySelector('.card-view-main') as HTMLElement).getByRole('button', { name: 'Править' }));
    expect(screen.getByLabelText('Текст карточки')).toHaveValue('Пицца');
    await user.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(document.querySelector('.card-view')).not.toBeNull();
  });

  it('Esc: modal → view → board', async () => {
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Пицца'));
    await user.click(within(document.querySelector('.card-view-main') as HTMLElement).getByRole('button', { name: 'Править' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Карточка' })).not.toBeInTheDocument();
    expect(document.querySelector('.card-view')).not.toBeNull();
    await user.keyboard('{Escape}');
    expect(document.querySelector('.card-view')).toBeNull();
    expect(useUi.getState().modal).toBe('board');
    await user.keyboard('{Escape}');
    expect(useUi.getState().modal).toBeNull();
  });

  it('own delete shows no toast even when the broadcast beats the HTTP response', async () => {
    vi.mocked(api.deleteCard).mockImplementation(async (id) => {
      act(() => useRoom.getState().apply({ t: 'card_deleted', cardId: id }));
    });
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Пицца'));
    await user.click(within(document.querySelector('.card-view-main') as HTMLElement).getByRole('button', { name: 'Править' }));
    await user.click(screen.getByRole('button', { name: 'Удалить' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Удалить карточку?' })).getByRole('button', { name: 'Удалить' }));
    await waitFor(() => expect(document.querySelector('.card-view')).toBeNull());
    expect(useUi.getState().toast).toBeNull();
  });

  it('deleting the viewed card yourself closes the view without a toast', async () => {
    vi.mocked(api.deleteCard).mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Пицца'));
    await user.click(within(document.querySelector('.card-view-main') as HTMLElement).getByRole('button', { name: 'Править' }));
    await user.click(screen.getByRole('button', { name: 'Удалить' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Удалить карточку?' })).getByRole('button', { name: 'Удалить' }));
    await waitFor(() => expect(document.querySelector('.card-view')).toBeNull());
    expect(useUi.getState().toast).toBeNull();
  });

  it('the view closes with a toast when its last card is deleted', async () => {
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Пицца'));
    act(() => useRoom.getState().apply({ t: 'card_deleted', cardId: 'c3' }));
    expect(document.querySelector('.card-view')).toBeNull();
    expect(useUi.getState().toast?.text).toBe('Карточку удалили');
  });

  it('handles F before scene listeners on window, so the board does not reopen', () => {
    // Stands in for the scene's F handler (registered after the overlay): F at the board opens it.
    const scene = (e: KeyboardEvent) => {
      if (e.code === 'KeyF' && useUi.getState().modal === null) useUi.getState().openModal('board');
    };
    render(<BoardOverlay />);
    window.addEventListener('keydown', scene);
    try {
      act(() => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', bubbles: true }));
      });
    } finally {
      window.removeEventListener('keydown', scene);
    }
    expect(useUi.getState().modal).toBeNull();
  });

  describe('stacks', () => {
    const MIME = 'application/x-campfire-card';
    const inStack = (c: CardDto, stackId: string, stackPos: number): CardDto => ({ ...c, stackId, stackPos });
    // s1 (good): «Релиз» on top of «Тесты»; c4 (good) single; c2 (bad) single.
    const stacked = [
      inStack(mk('c1', 'good', 'Релиз', 1), 's1', 0),
      inStack(mk('c5', 'good', 'Тесты', 5), 's1', 1),
      mk('c4', 'good', 'Кофе', 4),
      mk('c2', 'bad', 'Долгие стендапы', 2),
    ];
    const fakeTransfer = () => {
      const data: Record<string, string> = {};
      return {
        data,
        types: [] as string[],
        effectAllowed: 'none',
        dropEffect: 'none',
        setData(k: string, v: string) {
          data[k] = v;
          if (!this.types.includes(k)) this.types.push(k);
        },
        getData: (k: string) => data[k] ?? '',
        setDragImage() {},
      };
    };
    const asAdmin = () => act(() => useRoom.setState({ selfId: 'me', adminIds: ['me'] }));
    const stackEl = () => document.querySelector('.board-stack') as HTMLElement; // the only stack in the fixture

    beforeEach(() => {
      useRoom.getState().reset();
      useRoom.getState().setRoom({ id: 'r1', name: 'Ретро', createdAt: '2026-12-01T09:00:00.000Z', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
      useRoom.getState().setCards(stacked);
      // Not the author of the fixture cards (u1): ✎ comes only with asAdmin or as u1.
      useRoom.setState({ selfId: 'me' });
    });

    it('renders a stack as its top card with ×N', () => {
      render(<BoardOverlay />);
      const stack = stackEl();
      expect(within(stack).getByText('×2')).toBeInTheDocument();
      expect(stack.querySelectorAll('.board-stack-edge')).toHaveLength(1);
      expect(screen.queryByText('Тесты')).not.toBeInTheDocument();
      // The column counter still counts cards, not stacks.
      expect(within(column('Хорошо')).getByText('3')).toBeInTheDocument();
    });

    it('clicking a stack opens its view: top in the centre, the rest around', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.click(screen.getByText('Релиз'));
      expect(document.querySelector('.card-view-main')).toHaveTextContent('Релиз');
      expect(document.querySelector('.card-view-sat')).toHaveTextContent('Тесты');
    });

    it('✎ on a stack edits its top card', async () => {
      useRoom.setState({ selfId: 'u1' });
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.click(within(stackEl()).getByRole('button', { name: 'Править' }));
      expect(screen.getByLabelText('Текст карточки')).toHaveValue('Релиз');
    });

    const dissolve = (card: CardDto) =>
      act(() => useRoom.getState().apply({ t: 'cards_updated', cards: [{ ...card, stackId: null, stackPos: null, updatedAt: '2026-12-01T11:00:00.000Z' }] }));

    it('someone deletes the opened top card of a 2-card stack → the view shows the remaining card', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.click(screen.getByText('Релиз'));
      act(() => useRoom.getState().apply({ t: 'card_deleted', cardId: 'c1' }));
      dissolve(stacked[1]!);
      expect(document.querySelector('.card-view-main')).toHaveTextContent('Тесты');
      expect(useUi.getState().toast).toBeNull();
    });

    it('the opened card pulled out while another is in the centre → the view keeps the centre card', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.click(screen.getByText('Релиз'));
      await user.click(document.querySelector('.card-view-sat') as HTMLElement); // «Тесты» to the centre
      dissolve(stacked[0]!);
      dissolve(stacked[1]!);
      expect(document.querySelector('.card-view-main')).toHaveTextContent('Тесты');
    });

    it('own delete of the opened card in a 2-card stack: the view stays on the rest, no toast', async () => {
      vi.mocked(api.deleteCard).mockImplementation(async (id) => {
        act(() => useRoom.getState().apply({ t: 'card_deleted', cardId: id }));
        dissolve(stacked[1]!);
      });
      useRoom.setState({ selfId: 'u1' });
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.click(screen.getByText('Релиз'));
      await user.click(within(document.querySelector('.card-view-main') as HTMLElement).getByRole('button', { name: 'Править' }));
      await user.click(screen.getByRole('button', { name: 'Удалить' }));
      await user.click(within(screen.getByRole('dialog', { name: 'Удалить карточку?' })).getByRole('button', { name: 'Удалить' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Карточка' })).not.toBeInTheDocument());
      expect(document.querySelector('.card-view-main')).toHaveTextContent('Тесты');
      expect(useUi.getState().toast).toBeNull();
    });

    it('view follows live changes: the centre card deleted → the top takes it; stack dissolved → the view stays on the card', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.click(screen.getByText('Релиз'));
      await user.click(document.querySelector('.card-view-sat') as HTMLElement); // «Тесты» to the centre
      expect(document.querySelector('.card-view-main')).toHaveTextContent('Тесты');
      act(() => useRoom.getState().apply({ t: 'card_deleted', cardId: 'c5' }));
      // s1 is now just «Релиз»: a single card, still shown.
      act(() => useRoom.getState().apply({ t: 'cards_updated', cards: [{ ...stacked[0]!, stackId: null, stackPos: null, updatedAt: '2026-12-01T11:00:00.000Z' }] }));
      expect(document.querySelector('.card-view-main')).toHaveTextContent('Релиз');
      expect(document.querySelector('.card-view-sat')).toBeNull();
    });

    it('Вынуть in the view calls unstackCard and applies the result', async () => {
      asAdmin();
      const later = '2026-12-01T11:00:00.000Z';
      vi.mocked(api.unstackCard).mockResolvedValue([
        { ...stacked[0]!, stackId: null, stackPos: null, updatedAt: later },
        { ...stacked[1]!, stackId: null, stackPos: null, updatedAt: later },
      ]);
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.click(screen.getByText('Релиз'));
      const sat = document.querySelector('.card-view-sat') as HTMLElement;
      await user.click(within(sat).getByRole('button', { name: 'Вынуть' }));
      expect(api.unstackCard).toHaveBeenCalledWith('c5');
      await waitFor(() => expect(document.querySelector('.board-stack')).toBeNull());
      expect(document.querySelector('.card-view-main')).toHaveTextContent('Релиз');
    });

    it('Наверх in the view calls stackTop; failures show a toast', async () => {
      asAdmin();
      vi.mocked(api.stackTop).mockRejectedValue(new Error('boom'));
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.click(screen.getByText('Релиз'));
      await user.click(screen.getByRole('button', { name: 'Наверх' }));
      expect(api.stackTop).toHaveBeenCalledWith('c5');
      await waitFor(() => expect(useUi.getState().toast?.text).toBe('Не удалось выполнить действие'));
    });


    const rect = (top: number, bottom: number) =>
      ({ left: 20, right: 260, width: 240, top, bottom, height: bottom - top, x: 20, y: top }) as DOMRect;







    it('admin drops a single onto a card of the same column → mergeStacks whole=true', async () => {
      asAdmin();
      vi.mocked(api.mergeStacks).mockResolvedValue([inStack(stacked[2]!, 's1', 2)]);
      render(<BoardOverlay />);
      const single = screen.getByText('Кофе').closest('.board-card') as HTMLElement;
      expect(single).toHaveAttribute('draggable', 'true');
      const dt = fakeTransfer();
      fireEvent.dragStart(single, { dataTransfer: dt });
      expect(JSON.parse(dt.data[MIME]!)).toEqual({ cardId: 'c4', type: 'good', whole: true });

      const target = stackEl();
      fireEvent.dragOver(target, { dataTransfer: dt });
      expect(target).toHaveClass('drop-target');
      fireEvent.drop(target, { dataTransfer: dt });

      expect(api.mergeStacks).toHaveBeenCalledWith('r1', { sourceId: 'c4', targetId: 'c1', whole: true });
      await waitFor(() => expect(useRoom.getState().cards.c4?.stackId).toBe('s1'));
      expect(target).not.toHaveClass('drop-target');
    });


    it('dragging the closed stack pile sends whole=true with the top card', () => {
      asAdmin();
      render(<BoardOverlay />);
      const pile = stackEl().querySelector('.board-card') as HTMLElement;
      const dt = fakeTransfer();
      fireEvent.dragStart(pile, { dataTransfer: dt });
      expect(JSON.parse(dt.data[MIME]!)).toEqual({ cardId: 'c1', type: 'good', whole: true });
    });


    it('drop onto another column does nothing', () => {
      asAdmin();
      render(<BoardOverlay />);
      const dt = fakeTransfer();
      fireEvent.dragStart(screen.getByText('Кофе').closest('.board-card')!, { dataTransfer: dt });
      const other = screen.getByText('Долгие стендапы').closest('.board-card') as HTMLElement;
      const over = fireEvent.dragOver(other, { dataTransfer: dt });
      expect(over).toBe(true); // not prevented → the browser refuses the drop
      expect(other).not.toHaveClass('drop-target');
      fireEvent.drop(other, { dataTransfer: dt });
      expect(api.mergeStacks).not.toHaveBeenCalled();
    });

    it('shows a toast when merging fails', async () => {
      asAdmin();
      vi.mocked(api.mergeStacks).mockRejectedValue(Object.assign(new Error('conflict'), { status: 409 }));
      render(<BoardOverlay />);
      const dt = fakeTransfer();
      fireEvent.dragStart(screen.getByText('Кофе').closest('.board-card')!, { dataTransfer: dt });
      fireEvent.dragOver(stackEl(), { dataTransfer: dt });
      fireEvent.drop(stackEl(), { dataTransfer: dt });
      await waitFor(() => expect(useUi.getState().toast?.text).toBe('Не удалось объединить карточки'));
    });

    it('non-admin cards are not draggable and the view has no Вынуть/Наверх', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      expect(screen.getByText('Кофе').closest('.board-card')).not.toHaveAttribute('draggable', 'true');
      expect(screen.getByText('Релиз').closest('.board-card')).not.toHaveAttribute('draggable', 'true');
      await user.click(screen.getByText('Релиз'));
      expect(screen.queryByRole('button', { name: 'Вынуть' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Наверх' })).not.toBeInTheDocument();
    });


  });

  describe('voting', () => {
    const setup = (patch: Partial<ReturnType<typeof useRoom.getState>>, list: CardDto[] = cards) => {
      useRoom.getState().reset();
      useRoom.getState().setRoom({ id: 'r1', name: 'Ретро', createdAt: '2026-12-01T09:00:00.000Z', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
      useRoom.getState().setCards(list);
      useRoom.setState({ selfId: 'me', adminIds: ['boss'], ...patch });
    };

    it('non-admin has no toggles', () => {
      setup({});
      render(<BoardOverlay />);
      expect(screen.queryByRole('button', { name: 'Голосование' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Сортировать по голосам' })).not.toBeInTheDocument();
    });

    it('admin toggles voting and sorting via api.setVoting', async () => {
      setup({ adminIds: ['me'], voting: false, sortByVotes: true });
      vi.mocked(api.setVoting).mockResolvedValue({} as never);
      const user = userEvent.setup();
      render(<BoardOverlay />);
      const v = screen.getByRole('button', { name: 'Голосование' });
      expect(v).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('button', { name: 'Сортировать по голосам' })).toHaveAttribute('aria-pressed', 'true');
      await user.click(v);
      expect(api.setVoting).toHaveBeenCalledWith('r1', { voting: true });
      await user.click(screen.getByRole('button', { name: 'Сортировать по голосам' }));
      expect(api.setVoting).toHaveBeenCalledWith('r1', { sortByVotes: false });
    });

    it('shows pins and votes for the top card of a unit; the stepper does not open the view', async () => {
      setup({ voting: true, pins: 2 });
      vi.mocked(api.vote).mockResolvedValue({ pins: 1, votes: 1, myVotes: {} });
      const user = userEvent.setup();
      render(<BoardOverlay />);
      expect(screen.getByText('Булавок: 2')).toBeInTheDocument();
      const btns = within(column('Хорошо')).getByRole('button', { name: 'Проголосовать' });
      await user.click(btns);
      expect(api.vote).toHaveBeenCalledWith('c1');
      await waitFor(() => expect(screen.getByText('Булавок: 1')).toBeInTheDocument());
      expect(document.querySelector('.card-view')).toBeNull();
    });

    it('no ✎ while voting, on the board and in the view', async () => {
      setup({ voting: true, pins: 2 });
      const user = userEvent.setup();
      render(<BoardOverlay />);
      expect(screen.queryAllByRole('button', { name: 'Править' })).toHaveLength(0);
      await user.click(screen.getByText('Пицца'));
      expect(screen.queryAllByRole('button', { name: 'Править' })).toHaveLength(0);
    });




    it('before the box is taken the card shows a hint instead of the vote button', () => {
      setup({ voting: true, pins: null });
      render(<BoardOverlay />);
      expect(screen.queryByRole('button', { name: 'Проголосовать' })).not.toBeInTheDocument();
      expect(screen.getAllByText('Возьми булавки на столе').length).toBeGreaterThan(1);
    });

    it('with 0 pins the vote button stays but is disabled', () => {
      setup({ voting: true, pins: 0 });
      render(<BoardOverlay />);
      const btns = screen.getAllByRole('button', { name: 'Проголосовать' });
      expect(btns.length).toBeGreaterThan(0);
      for (const b of btns) expect(b).toBeDisabled();
    });

    it('vote button is disabled at the stack limit; pins on top show the stack sum', () => {
      const list = [
        { ...mk('a', 'good', 'A', 1), stackId: 's', stackPos: 0, votes: 6 },
        { ...mk('b', 'good', 'B', 2), stackId: 's', stackPos: 1, votes: 4 },
      ];
      setup({ voting: true, pins: 3 }, list);
      render(<BoardOverlay />);
      const pins = screen.getByLabelText('Голосов: 10');
      expect(pins.querySelectorAll('.board-pin')).toHaveLength(10);
      expect(screen.getByRole('button', { name: 'Проголосовать' })).toBeDisabled();
    });

    describe('my votes', () => {
      const stacked = () => [
        { ...mk('a', 'good', 'A', 1), stackId: 's', stackPos: 0, votes: 2 },
        { ...mk('b', 'good', 'B', 2), stackId: 's', stackPos: 1, votes: 1 },
        { ...mk('c', 'bad', 'C', 3), votes: 1 },
      ];

      it('marks a unit with my vote (on any of its cards), no «моих: N» text', () => {
        setup({ voting: false, myVotes: { b: 1, a: 1 } }, stacked());
        render(<BoardOverlay />);
        const top = screen.getByText('A').closest('.board-card')!;
        expect(top).toHaveClass('board-card--mine');
        const other = screen.getByText('C').closest('.board-card')!;
        expect(other).not.toHaveClass('board-card--mine');
        expect(screen.queryByText(/моих: /)).not.toBeInTheDocument();
      });

      it('stepper shows my pins in the unit while voting', () => {
        setup({ voting: true, pins: 1, myVotes: { a: 1, b: 1 } }, stacked());
        render(<BoardOverlay />);
        const top = screen.getByText('A').closest('.board-card') as HTMLElement;
        expect(within(top).getByLabelText('Моих булавок: 2')).toBeInTheDocument();
        expect(within(top).getByRole('button', { name: 'Забрать булавку' })).toBeEnabled();
        const other = screen.getByText('C').closest('.board-card') as HTMLElement;
        expect(within(other).getByLabelText('Моих булавок: 0')).toBeInTheDocument();
        expect(within(other).getByRole('button', { name: 'Забрать булавку' })).toBeDisabled();
      });


      it('«Забрать булавку» retracts on the top card', async () => {
        setup({ voting: true, pins: 1, myVotes: { b: 1 } }, stacked());
        vi.mocked(api.retractVote).mockResolvedValue({ pins: 2, votes: 0, myVotes: {} });
        const user = userEvent.setup();
        render(<BoardOverlay />);
        const top = screen.getByText('A').closest('.board-card') as HTMLElement;
        await user.click(within(top).getByRole('button', { name: 'Забрать булавку' }));
        expect(api.retractVote).toHaveBeenCalledWith('a');
        await waitFor(() => expect(screen.getByText('Булавок: 2')).toBeInTheDocument());
        expect(useRoom.getState().myVotes).toEqual({});
        expect(document.querySelector('.card-view')).toBeNull();
      });

      it('no «Забрать булавку» outside voting', () => {
        setup({ voting: false, pins: 1, myVotes: { b: 1 } }, stacked());
        render(<BoardOverlay />);
        expect(screen.queryByRole('button', { name: 'Забрать булавку' })).not.toBeInTheDocument();
      });

      it('retract failure shows the server text or a fallback', async () => {
        setup({ voting: true, pins: 1, myVotes: { c: 1 } }, stacked());
        vi.mocked(api.retractVote).mockRejectedValueOnce(new Error('Голосование не идёт'));
        const user = userEvent.setup();
        render(<BoardOverlay />);
        const retractC = () =>
          within(screen.getAllByText('C')[0]!.closest('.board-card') as HTMLElement).getByRole('button', { name: 'Забрать булавку' });
        await user.click(retractC());
        await waitFor(() => expect(useUi.getState().toast?.text).toBe('Голосование не идёт'));
        vi.mocked(api.retractVote).mockRejectedValueOnce(new Error(''));
        await user.click(retractC());
        await waitFor(() => expect(useUi.getState().toast?.text).toBe('Не удалось забрать булавку'));
      });


      it('oneVotePerCard: vote button disabled with «Вы уже проголосовали» on my units only', () => {
        setup(
          { voting: true, pins: 2, myVotes: { b: 1 }, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: true } },
          stacked(),
        );
        render(<BoardOverlay />);
        const mine = within(screen.getByText('A').closest('.board-card') as HTMLElement).getByRole('button', {
          name: 'Проголосовать',
        });
        expect(mine).toBeDisabled();
        expect(mine).toHaveAttribute('title', 'Вы уже проголосовали');
        const other = within(screen.getByText('C').closest('.board-card') as HTMLElement).getByRole('button', {
          name: 'Проголосовать',
        });
        expect(other).toBeEnabled();
        expect(other).not.toHaveAttribute('title');
      });

      it('without oneVotePerCard I can vote again on my unit', () => {
        setup({ voting: true, pins: 2, myVotes: { b: 1 } }, stacked());
        render(<BoardOverlay />);
        const mine = within(screen.getByText('A').closest('.board-card') as HTMLElement).getByRole('button', {
          name: 'Проголосовать',
        });
        expect(mine).toBeEnabled();
      });

      it('vote button is disabled at the room\'s maxVotesPerCard', () => {
        setup(
          { voting: true, pins: 2, settings: { pinsPerUser: 3, maxVotesPerCard: 3, oneVotePerCard: false } },
          stacked(),
        );
        render(<BoardOverlay />);
        const full = within(screen.getByText('A').closest('.board-card') as HTMLElement).getByRole('button', {
          name: 'Проголосовать',
        });
        expect(full).toBeDisabled();
        const other = within(screen.getByText('C').closest('.board-card') as HTMLElement).getByRole('button', {
          name: 'Проголосовать',
        });
        expect(other).toBeEnabled();
      });
    });

    it('shows one pin per vote on top with voting off, no stepper', () => {
      setup({ voting: false }, [{ ...mk('a', 'good', 'A', 1), votes: 3 }, mk('b', 'bad', 'B', 2)]);
      render(<BoardOverlay />);
      expect(screen.getByLabelText('Голосов: 3').querySelectorAll('.board-pin')).toHaveLength(3);
      expect(screen.queryByLabelText(/Голосов: 0/)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Моих булавок/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Проголосовать' })).not.toBeInTheDocument();
      expect(screen.queryByText(/Булавок/)).not.toBeInTheDocument();
    });

    it('caps the pins on top at 10 with +N', () => {
      setup({ voting: false }, [{ ...mk('a', 'good', 'A', 1), votes: 12 }]);
      render(<BoardOverlay />);
      const pins = screen.getByLabelText('Голосов: 12');
      expect(pins.querySelectorAll('.board-pin')).toHaveLength(10);
      expect(pins).toHaveTextContent('+2');
    });

    it('no time on the card', () => {
      setup({ voting: false });
      const { container } = render(<BoardOverlay />);
      expect(container.querySelector('.board-columns time')).toBeNull();
    });

    it('sortByVotes orders a column by votes', () => {
      const list = [
        { ...mk('a', 'good', 'Первая', 1), votes: 1 },
        { ...mk('b', 'good', 'Вторая', 2), votes: 5 },
      ];
      setup({ sortByVotes: true }, list);
      render(<BoardOverlay />);
      const texts = Array.from(column('Хорошо').querySelectorAll('.board-card-text')).map((e) => e.textContent);
      expect(texts).toEqual(['Вторая', 'Первая']);
    });


  });
});

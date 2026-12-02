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
  useRoom.getState().setRoom({ id: 'r1', name: 'Ретро', createdAt: '2026-12-01T09:00:00.000Z', adminId: 'me', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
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

  it('keeps the unsaved draft when someone else moves the card to another column', async () => {
    vi.mocked(api.updateCard).mockImplementation(async (id, body) => ({ ...cards[0]!, id, ...body }) as CardDto);
    const user = userEvent.setup();
    render(<BoardOverlay />);
    await user.click(screen.getByText('Классный релиз'));
    await user.type(screen.getByLabelText('Текст карточки'), ' и быстрый');

    const moved = { ...cards[0]!, type: 'bad' as const, updatedAt: '2026-12-01T11:00:00.000Z' };
    act(() => useRoom.getState().apply({ t: 'card_updated', card: moved }));

    const area = within(column('Плохо')).getByLabelText('Текст карточки');
    expect(area).toHaveValue('Классный релиз и быстрый');
    // The type was not touched locally, so the editor follows the remote change.
    const types = within(screen.getByRole('group', { name: 'Тип карточки' }));
    expect(types.getByRole('button', { name: 'Плохо' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(api.updateCard).toHaveBeenCalledWith('c1', { text: 'Классный релиз и быстрый', type: 'bad' });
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
    const asAdmin = () => act(() => useRoom.setState({ selfId: 'me', adminId: 'me' }));
    const stackEl = () => document.querySelector('.board-stack') as HTMLElement; // the only stack in the fixture

    beforeEach(() => {
      useRoom.getState().reset();
      useRoom.getState().setRoom({ id: 'r1', name: 'Ретро', createdAt: '2026-12-01T09:00:00.000Z', adminId: 'boss', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
      useRoom.getState().setCards(stacked);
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

    it('hovering a stack shows all its cards', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.hover(screen.getByText('Релиз'));
      const fan = stackEl().querySelector('.board-stack-fan') as HTMLElement;
      expect(fan).not.toBeNull();
      expect(within(fan).getByText('Тесты')).toBeInTheDocument();
      expect(within(fan).getByText('Релиз')).toBeInTheDocument();
      expect(screen.queryByTestId('card-zoom')).not.toBeInTheDocument();

      await user.click(within(fan).getByText('Тесты'));
      expect(screen.getByLabelText('Текст карточки')).toHaveValue('Тесты');
    });

    const rect = (top: number, bottom: number) =>
      ({ left: 20, right: 260, width: 240, top, bottom, height: bottom - top, x: 20, y: top }) as DOMRect;

    it('hovering a stack does not change the column layout: the fan is a fixed overlay under the stack', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      const list = column('Хорошо').querySelector('.board-column-list') as HTMLElement;
      const flow = () => Array.from(list.children);
      const before = flow();
      vi.spyOn(stackEl(), 'getBoundingClientRect').mockReturnValue(rect(100, 180));
      await user.hover(screen.getByText('Релиз'));

      const fan = stackEl().querySelector('.board-stack-fan') as HTMLElement;
      expect(fan.style.position).toBe('fixed');
      expect([fan.style.left, fan.style.top, fan.style.width]).toEqual(['20px', '180px', '240px']);
      expect(fan.style.bottom).toBe('');
      expect(flow()).toEqual(before);
      // The pointer moving from the stack onto its fan stays inside the stack: the fan stays open.
      await user.hover(within(fan).getByText('Тесты'));
      expect(stackEl().querySelector('.board-stack-fan')).not.toBeNull();
      await user.unhover(stackEl());
      expect(stackEl().querySelector('.board-stack-fan')).toBeNull();
    });

    it('a stack in the lower half opens its fan upwards', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      vi.spyOn(stackEl(), 'getBoundingClientRect').mockReturnValue(rect(600, 680));
      await user.hover(screen.getByText('Релиз'));
      const fan = stackEl().querySelector('.board-stack-fan') as HTMLElement;
      expect(fan.style.top).toBe('');
      expect(fan.style.bottom).toBe(`${window.innerHeight - 600}px`);
    });

    it('opens the stack fan enlarged, anchored like the card zoom', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      vi.spyOn(stackEl(), 'getBoundingClientRect').mockReturnValue(rect(100, 180));
      await user.hover(screen.getByText('Релиз'));
      const fan = stackEl().querySelector('.board-stack-fan') as HTMLElement;
      expect(fan.style.transform).toBe('scale(1.6)');
      expect(fan.style.transformOrigin.startsWith('left')).toBe(true);
      expect(fan.style.transformOrigin.endsWith('top')).toBe(true);
    });

    it('anchors the enlarged fan of a last-column stack to the right', async () => {
      const user = userEvent.setup();
      useRoom.getState().setCards([
        inStack(mk('i1', 'idea', 'Идея А', 1), 's9', 0),
        inStack(mk('i2', 'idea', 'Идея Б', 2), 's9', 1),
      ]);
      render(<BoardOverlay />);
      vi.spyOn(stackEl(), 'getBoundingClientRect').mockReturnValue(rect(100, 180));
      await user.hover(screen.getByText('Идея А'));
      const fan = stackEl().querySelector('.board-stack-fan') as HTMLElement;
      expect(fan.style.transform).toBe('scale(1.6)');
      expect(fan.style.transformOrigin.startsWith('right')).toBe(true);
    });

    it('focusing a stack opens its fan for the keyboard', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      act(() => (screen.getByText('Релиз').closest('.board-card') as HTMLElement).focus());
      const fan = stackEl().querySelector('.board-stack-fan') as HTMLElement;
      expect(fan).not.toBeNull();
      await user.tab(); // Tab goes into the fan, which keeps it open
      expect(within(fan).getByText('Релиз').closest('.board-card')).toHaveFocus();
      expect(stackEl().querySelector('.board-stack-fan')).not.toBeNull();
    });

    it('a drag lets pointer events through the fan and closes it when it ends', async () => {
      asAdmin();
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.hover(screen.getByText('Релиз'));
      const fanCard = screen.getByText('Тесты').closest('.board-card') as HTMLElement;
      fireEvent.dragStart(fanCard, { dataTransfer: fakeTransfer() });
      await waitFor(() => expect(stackEl().querySelector('.board-stack-fan')).toHaveClass('dragging'));
      fireEvent.dragEnd(fanCard);
      expect(stackEl().querySelector('.board-stack-fan')).toBeNull();
    });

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

    it('admin drags a single card by its enlarged copy; the copy hides during the drag and closes at its end', async () => {
      asAdmin();
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.hover(screen.getByText('Кофе'));
      const zoom = screen.getByTestId('card-zoom');
      expect(zoom).toHaveAttribute('draggable', 'true');
      const dt = fakeTransfer();
      fireEvent.dragStart(zoom, { dataTransfer: dt });
      expect(JSON.parse(dt.data[MIME]!)).toEqual({ cardId: 'c4', type: 'good', whole: true });
      await waitFor(() => expect(screen.getByTestId('card-zoom')).toHaveClass('dragging'));
      fireEvent.dragEnd(screen.getByTestId('card-zoom'));
      expect(screen.queryByTestId('card-zoom')).not.toBeInTheDocument();
    });

    it('dragging the closed stack pile sends whole=true with the top card', () => {
      asAdmin();
      render(<BoardOverlay />);
      const pile = stackEl().querySelector('.board-card') as HTMLElement;
      const dt = fakeTransfer();
      fireEvent.dragStart(pile, { dataTransfer: dt });
      expect(JSON.parse(dt.data[MIME]!)).toEqual({ cardId: 'c1', type: 'good', whole: true });
    });

    it('dragging a card out of the fan sends whole=false', async () => {
      asAdmin();
      vi.mocked(api.mergeStacks).mockResolvedValue([]);
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.hover(screen.getByText('Релиз'));
      const fanCard = screen.getByText('Тесты').closest('.board-card') as HTMLElement;
      expect(fanCard).toHaveAttribute('draggable', 'true');
      const dt = fakeTransfer();
      fireEvent.dragStart(fanCard, { dataTransfer: dt });
      expect(JSON.parse(dt.data[MIME]!)).toEqual({ cardId: 'c5', type: 'good', whole: false });

      // Not onto its own stack…
      fireEvent.dragOver(stackEl(), { dataTransfer: dt });
      expect(stackEl()).not.toHaveClass('drop-target');
      fireEvent.drop(stackEl(), { dataTransfer: dt });
      expect(api.mergeStacks).not.toHaveBeenCalled();

      // …but onto a single of the same column.
      const single = screen.getByText('Кофе').closest('.board-card') as HTMLElement;
      fireEvent.dragOver(single, { dataTransfer: dt });
      expect(single).toHaveClass('drop-target');
      fireEvent.drop(single, { dataTransfer: dt });
      expect(api.mergeStacks).toHaveBeenCalledWith('r1', { sourceId: 'c5', targetId: 'c4', whole: false });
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

    it('non-admin cards are not draggable and the fan has no Вынуть/Наверх', async () => {
      const user = userEvent.setup();
      render(<BoardOverlay />);
      expect(screen.getByText('Кофе').closest('.board-card')).not.toHaveAttribute('draggable', 'true');
      expect(screen.getByText('Релиз').closest('.board-card')).not.toHaveAttribute('draggable', 'true');
      await user.hover(screen.getByText('Релиз'));
      const fan = stackEl().querySelector('.board-stack-fan') as HTMLElement;
      for (const el of fan.querySelectorAll('.board-card')) expect(el).not.toHaveAttribute('draggable', 'true');
      expect(within(fan).queryByRole('button', { name: 'Вынуть' })).not.toBeInTheDocument();
      expect(within(fan).queryByRole('button', { name: 'Наверх' })).not.toBeInTheDocument();
    });

    it('Вынуть calls unstackCard and applies the result', async () => {
      asAdmin();
      const later = '2026-12-01T11:00:00.000Z';
      vi.mocked(api.unstackCard).mockResolvedValue([
        { ...stacked[0]!, stackId: null, stackPos: null, updatedAt: later },
        { ...stacked[1]!, stackId: null, stackPos: null, updatedAt: later },
      ]);
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.hover(screen.getByText('Релиз'));
      const fan = stackEl().querySelector('.board-stack-fan') as HTMLElement;
      // The top card has no «Наверх».
      expect(within(fan).getAllByRole('button', { name: 'Наверх' })).toHaveLength(1);
      const tests = screen.getByText('Тесты').closest('.board-card') as HTMLElement;
      await user.click(within(tests).getByRole('button', { name: 'Вынуть' }));

      expect(api.unstackCard).toHaveBeenCalledWith('c5');
      await waitFor(() => expect(document.querySelector('.board-stack')).toBeNull());
      expect(screen.getByText('Тесты')).toBeInTheDocument();
      expect(screen.queryByLabelText('Текст карточки')).not.toBeInTheDocument(); // the button does not open the editor
    });

    it('Наверх calls stackTop; failures show a toast', async () => {
      asAdmin();
      vi.mocked(api.stackTop).mockRejectedValue(new Error('boom'));
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.hover(screen.getByText('Релиз'));
      await user.click(screen.getByRole('button', { name: 'Наверх' }));
      expect(api.stackTop).toHaveBeenCalledWith('c5');
      await waitFor(() => expect(useUi.getState().toast?.text).toBe('Не удалось выполнить действие'));
    });
  });

  describe('voting', () => {
    const LOCK = 'Во время голосования карточку с голосами может менять только админ';
    const setup = (patch: Partial<ReturnType<typeof useRoom.getState>>, list: CardDto[] = cards) => {
      useRoom.getState().reset();
      useRoom.getState().setRoom({ id: 'r1', name: 'Ретро', createdAt: '2026-12-01T09:00:00.000Z', adminId: 'boss', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
      useRoom.getState().setCards(list);
      useRoom.setState({ selfId: 'me', adminId: 'boss', ...patch });
    };

    it('non-admin has no toggles', () => {
      setup({});
      render(<BoardOverlay />);
      expect(screen.queryByRole('button', { name: 'Голосование' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Сортировать по голосам' })).not.toBeInTheDocument();
    });

    it('admin toggles voting and sorting via api.setVoting', async () => {
      setup({ adminId: 'me', voting: false, sortByVotes: true });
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

    it('shows pins and votes for the top card of a unit', async () => {
      setup({ voting: true, pins: 2 });
      vi.mocked(api.vote).mockResolvedValue({ pins: 1, votes: 1, myVotes: {} });
      const user = userEvent.setup();
      render(<BoardOverlay />);
      expect(screen.getByText('Булавок: 2')).toBeInTheDocument();
      const btns = within(column('Хорошо')).getByRole('button', { name: 'Проголосовать' });
      await user.click(btns);
      expect(api.vote).toHaveBeenCalledWith('c1');
      await waitFor(() => expect(screen.getByText('Булавок: 1')).toBeInTheDocument());
      expect(screen.queryByLabelText('Текст карточки')).not.toBeInTheDocument();
    });

    it('votes from the enlarged card without opening the editor', async () => {
      setup({ voting: true, pins: 2 });
      vi.mocked(api.vote).mockResolvedValue({ pins: 1, votes: 1, myVotes: {} });
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.hover(screen.getByText('Пицца'));
      const zoom = screen.getByTestId('card-zoom');
      // A visual duplicate for the pointer: hidden from assistive tech, its button out of the tab order.
      expect(zoom).toHaveAttribute('aria-hidden', 'true');
      const btn = within(zoom).getByRole('button', { name: 'Проголосовать', hidden: true });
      expect(btn).toHaveAttribute('tabindex', '-1');
      await user.click(btn);
      expect(api.vote).toHaveBeenCalledWith('c3');
      expect(screen.queryByLabelText('Текст карточки')).not.toBeInTheDocument();
    });

    it('keeps the enlarged card while the pointer is on it, closes it when the pointer leaves', async () => {
      setup({ voting: true, pins: 2 });
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.hover(screen.getByText('Пицца'));
      const zoom = screen.getByTestId('card-zoom');
      await user.hover(zoom);
      expect(screen.getByTestId('card-zoom')).toBeInTheDocument();
      await user.unhover(zoom);
      await waitFor(() => expect(screen.queryByTestId('card-zoom')).not.toBeInTheDocument());
    });

    it('clicking the enlarged card opens its editor', async () => {
      setup({ voting: true, pins: 2 });
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.hover(screen.getByText('Пицца'));
      await user.click(within(screen.getByTestId('card-zoom')).getByText('Пицца'));
      expect(screen.getByLabelText('Текст карточки')).toHaveValue('Пицца');
      expect(screen.queryByTestId('card-zoom')).not.toBeInTheDocument();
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

      it('fan marks only the cards holding my vote and shows their own pins', async () => {
        setup({ voting: true, pins: 1, myVotes: { b: 1 } }, stacked());
        const user = userEvent.setup();
        render(<BoardOverlay />);
        await user.hover(screen.getByText('A'));
        const fan = document.querySelector('.board-stack-fan') as HTMLElement;
        const fa = within(fan).getByText('A').closest('.board-card')!;
        const fb = within(fan).getByText('B').closest('.board-card')!;
        expect(fb).toHaveClass('board-card--mine');
        expect(fa).not.toHaveClass('board-card--mine');
        expect(within(fa as HTMLElement).getByLabelText('Голосов: 2')).toBeInTheDocument();
        expect(within(fb as HTMLElement).getByLabelText('Голосов: 1')).toBeInTheDocument();
        expect(within(fan).queryByLabelText(/Моих булавок/)).not.toBeInTheDocument();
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
        expect(screen.queryByLabelText('Текст карточки')).not.toBeInTheDocument();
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
          // The card itself (the pointer on it also opens its aria-hidden enlarged copy).
          within(screen.getAllByText('C')[0]!.closest('.board-card') as HTMLElement).getByRole('button', { name: 'Забрать булавку' });
        await user.click(retractC());
        await waitFor(() => expect(useUi.getState().toast?.text).toBe('Голосование не идёт'));
        vi.mocked(api.retractVote).mockRejectedValueOnce(new Error(''));
        await user.click(retractC());
        await waitFor(() => expect(useUi.getState().toast?.text).toBe('Не удалось забрать булавку'));
      });

      it('the enlarged copy has the mark and «Забрать булавку» too', async () => {
        setup({ voting: true, pins: 1, myVotes: { c: 1 } }, stacked());
        vi.mocked(api.retractVote).mockResolvedValue({ pins: 2, votes: 0, myVotes: {} });
        const user = userEvent.setup();
        render(<BoardOverlay />);
        await user.hover(screen.getByText('C'));
        const zoom = screen.getByTestId('card-zoom');
        expect(zoom).toHaveClass('board-card--mine');
        expect(within(zoom).getByLabelText('Моих булавок: 1')).toBeInTheDocument();
        const btn = within(zoom).getByRole('button', { name: 'Забрать булавку', hidden: true });
        expect(btn).toHaveAttribute('tabindex', '-1');
        await user.click(btn);
        expect(api.retractVote).toHaveBeenCalledWith('c');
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

    it('non-admin cannot delete or retype a voted card while voting', async () => {
      setup({ voting: true, pins: 1 }, [{ ...mk('a', 'good', 'A', 1), votes: 2 }, mk('b', 'good', 'B', 2)]);
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.click(screen.getByText('A'));
      const del = screen.getByRole('button', { name: 'Удалить' });
      expect(del).toBeDisabled();
      expect(del).toHaveAttribute('title', LOCK);
      const types = within(screen.getByRole('group', { name: 'Тип карточки' }));
      expect(types.getByRole('button', { name: 'Плохо' })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Отмена' }));
      await user.click(screen.getByText('B'));
      expect(screen.getByRole('button', { name: 'Удалить' })).toBeEnabled();
    });

    it('admin can still delete a voted card while voting', async () => {
      setup({ adminId: 'me', voting: true, pins: 1 }, [{ ...mk('a', 'good', 'A', 1), votes: 2 }]);
      const user = userEvent.setup();
      render(<BoardOverlay />);
      await user.click(screen.getByText('A'));
      expect(screen.getByRole('button', { name: 'Удалить' })).toBeEnabled();
    });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { groupStacks, type CardDto, type CardType } from '@campfire/shared';

vi.mock('../src/api/client', () => ({
  api: { unstackCard: vi.fn(), stackTop: vi.fn(), vote: vi.fn(), retractVote: vi.fn() },
}));

import { api } from '../src/api/client';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';
import { CardView } from '../src/ui/CardView';

const mk = (id: string, type: CardType, text: string, stackPos: number | null = null): CardDto => ({
  id,
  roomId: 'r1',
  type,
  text,
  author: { id: 'u1', name: 'Дима', avatar: { kind: 'preset', ref: 'p1' } },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  stackId: stackPos === null ? null : 's1',
  stackPos,
  votes: 0,
  votesRev: 0,
});

// s1: «Релиз» on top, then «Тесты», «Кофе».
const stacked = [mk('c1', 'good', 'Релиз', 0), mk('c2', 'good', 'Тесты', 1), mk('c3', 'good', 'Кофе', 2)];

const onClose = vi.fn();
const onEdit = vi.fn();

/** Feeds CardView the live stack, like the board does. */
function Harness({ stackId, initialId }: { stackId: string; initialId: string }) {
  const cards = useRoom((s) => s.cards);
  const stack = groupStacks(Object.values(cards)).find((st) => st.id === stackId);
  return stack ? <CardView stack={stack} initialId={initialId} onClose={onClose} onEdit={onEdit} /> : null;
}

const main = () => document.querySelector('.card-view-main') as HTMLElement;
const sats = () => Array.from(document.querySelectorAll<HTMLElement>('.card-view-sat'));

beforeEach(() => {
  onClose.mockReset();
  onEdit.mockReset();
  vi.mocked(api.unstackCard).mockReset();
  vi.mocked(api.stackTop).mockReset();
  useRoom.getState().reset();
  useRoom.getState().setRoom({ id: 'r1', name: 'Ретро', createdAt: '2026-12-01T09:00:00.000Z', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
  useRoom.getState().setCards(stacked);
  // The cards are authored by u1: act as their author unless a test says otherwise.
  useRoom.setState({ selfId: 'u1' });
  useUi.setState({ toast: null });
});

describe('CardView', () => {
  it('shows a single card large in the centre with no satellites', () => {
    useRoom.getState().setCards([mk('x', 'bad', 'Один')]);
    render(<Harness stackId="x" initialId="x" />);
    expect(main()).toHaveTextContent('Один');
    expect(sats()).toHaveLength(0);
  });

  it('shows the main card large and the others around', () => {
    render(<Harness stackId="s1" initialId="c1" />);
    expect(main()).toHaveTextContent('Релиз');
    expect(within(main()).getByText('×3')).toBeInTheDocument();
    expect(sats().map((e) => e.querySelector('.board-card-text')?.textContent).sort()).toEqual(['Кофе', 'Тесты']);
  });

  it('clicking a satellite swaps it into the centre', async () => {
    const user = userEvent.setup();
    render(<Harness stackId="s1" initialId="c1" />);
    const tests = sats().find((e) => e.textContent?.includes('Тесты'))!;
    const slot = tests.style.transform;
    await user.click(tests);
    expect(main()).toHaveTextContent('Тесты');
    const release = sats().find((e) => e.textContent?.includes('Релиз'))!;
    expect(release.style.transform).toBe(slot);
  });

  it('✎ calls onEdit with that card id', async () => {
    const user = userEvent.setup();
    render(<Harness stackId="s1" initialId="c1" />);
    await user.click(within(main()).getByRole('button', { name: 'Править' }));
    expect(onEdit).toHaveBeenCalledWith('c1');
    const coffee = sats().find((e) => e.textContent?.includes('Кофе'))!;
    await user.click(within(coffee).getByRole('button', { name: 'Править' }));
    expect(onEdit).toHaveBeenCalledWith('c3');
    expect(main()).toHaveTextContent('Релиз'); // ✎ does not swap
  });

  it('no ✎ on someone else\'s cards for a non-admin', () => {
    useRoom.setState({ selfId: 'me' });
    render(<Harness stackId="s1" initialId="c1" />);
    expect(screen.queryAllByRole('button', { name: 'Править' })).toHaveLength(0);
  });

  it('an admin gets ✎ on someone else\'s cards', () => {
    useRoom.setState({ selfId: 'me', adminIds: ['me'] });
    render(<Harness stackId="s1" initialId="c1" />);
    expect(screen.queryAllByRole('button', { name: 'Править' })).toHaveLength(3);
  });

  it('no ✎ while voting', () => {
    useRoom.setState({ voting: true, pins: 2 });
    render(<Harness stackId="s1" initialId="c1" />);
    expect(screen.queryAllByRole('button', { name: 'Править' })).toHaveLength(0);
    expect(within(main()).getByRole('button', { name: 'Проголосовать' })).toBeInTheDocument();
  });

  it('non-admin has no Вынуть/Наверх', () => {
    render(<Harness stackId="s1" initialId="c1" />);
    expect(screen.queryByRole('button', { name: 'Вынуть' })).not.toBeInTheDocument();
  });

  it('admin sees Вынуть/Наверх on satellites, not Наверх on the top card', async () => {
    useRoom.setState({ adminIds: ['u1'] });
    const user = userEvent.setup();
    render(<Harness stackId="s1" initialId="c2" />);
    const release = sats().find((e) => e.textContent?.includes('Релиз'))!;
    expect(within(release).getByRole('button', { name: 'Вынуть' })).toBeInTheDocument();
    expect(within(release).queryByRole('button', { name: 'Наверх' })).not.toBeInTheDocument();
    const coffee = sats().find((e) => e.textContent?.includes('Кофе'))!;
    vi.mocked(api.stackTop).mockResolvedValue([]);
    await user.click(within(coffee).getByRole('button', { name: 'Наверх' }));
    expect(api.stackTop).toHaveBeenCalledWith('c3');
    expect(main()).toHaveTextContent('Тесты'); // the button does not swap either
  });

  it('Вынуть calls unstackCard and applies the result', async () => {
    useRoom.setState({ adminIds: ['u1'] });
    vi.mocked(api.unstackCard).mockResolvedValue([{ ...stacked[2]!, stackId: null, stackPos: null, updatedAt: '2026-12-01T11:00:00.000Z' }]);
    const user = userEvent.setup();
    render(<Harness stackId="s1" initialId="c1" />);
    const coffee = sats().find((e) => e.textContent?.includes('Кофе'))!;
    await user.click(within(coffee).getByRole('button', { name: 'Вынуть' }));
    expect(api.unstackCard).toHaveBeenCalledWith('c3');
    await waitFor(() => expect(sats()).toHaveLength(1));
  });

  it('a failed stack action shows a toast', async () => {
    useRoom.setState({ adminIds: ['u1'] });
    vi.mocked(api.unstackCard).mockRejectedValue(new Error('x'));
    const user = userEvent.setup();
    render(<Harness stackId="s1" initialId="c1" />);
    await user.click(within(sats()[0]!).getByRole('button', { name: 'Вынуть' }));
    await waitFor(() => expect(useUi.getState().toast?.text).toBe('Не удалось выполнить действие'));
  });

  it('re-render keeps satellite slots', () => {
    render(<Harness stackId="s1" initialId="c1" />);
    const before = Object.fromEntries(sats().map((e) => [e.textContent, e.style.transform]));
    act(() => useRoom.getState().apply({ t: 'votes_changed', cards: [{ id: 'c2', votes: 1, votesRev: 1 }] }));
    const after = Object.fromEntries(sats().map((e) => [e.textContent?.replace(/Голосов: 1/, ''), e.style.transform]));
    expect(Object.values(after).sort()).toEqual(Object.values(before).sort());
  });

  it('main card removed → top takes the centre', () => {
    render(<Harness stackId="s1" initialId="c2" />);
    act(() => useRoom.getState().apply({ t: 'card_deleted', cardId: 'c2' }));
    expect(main()).toHaveTextContent('Релиз');
    expect(sats()).toHaveLength(1);
  });

  it('closes on a backdrop click and on ✕, not on a card click', async () => {
    const user = userEvent.setup();
    render(<Harness stackId="s1" initialId="c1" />);
    await user.click(main());
    expect(onClose).not.toHaveBeenCalled();
    await user.click(document.querySelector('.card-view') as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Закрыть просмотр' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

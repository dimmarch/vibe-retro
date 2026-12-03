import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CHAIR_SEAT_ID, NO_ROAST, SEATS } from '@campfire/shared';
import { Hud } from '../src/ui/Hud';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';
import { api } from '../src/api/client';

vi.mock('../src/ui/ExportMenu', () => ({ ExportMenu: () => <div data-testid="export-menu" /> }));

const initialUi = useUi.getState();
const outfit = { top: 'tshirt', topColor: 'red', bottom: 'pants', bottomColor: 'blue' } as const;
const me = (seatId: string | null) => ({
  user: { id: 'me', name: 'Me', avatar: { kind: 'preset' as const, ref: 'p1' }, outfit },
  seatId,
  pos: [7, 7] as [number, number],
  yaw: 0,
  pitch: 0,
  connected: true,
  held: null,
  roast: NO_ROAST,
});

function setup(seats: Record<string, string | null>, seatId: string | null = null) {
  useRoom.setState({ room: { id: 'r', name: 'R', createdAt: '', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } }, selfId: 'me', participants: { me: me(seatId) }, seats });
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

  it('"Сесть" is disabled when all log seats are taken and only the kitchen chair is free', () => {
    const seats = Object.fromEntries(SEATS.map((s) => [s.id, 'x' as string | null]));
    seats[CHAIR_SEAT_ID] = null;
    setup(seats);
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

describe('Hud title icon buttons', () => {
  it('sound icon reflects soundOn via aria-pressed and its label, and toggles the store', () => {
    setup({});
    const btn = screen.getByRole('button', { name: 'Выключить звук' });
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    act(() => btn.click());
    expect(useUi.getState().soundOn).toBe(false);
    expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(btn).toHaveAccessibleName('Включить звук');
  });

  it('"Изменить себя" opens the intro modal', async () => {
    setup({});
    await userEvent.setup().click(screen.getByRole('button', { name: 'Изменить себя' }));
    expect(useUi.getState().modal).toBe('intro');
  });

  it('share icon copies the room link', async () => {
    setup({});
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await user.click(screen.getByRole('button', { name: 'Скопировать ссылку' }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(useUi.getState().toast?.text).toBe('Ссылка скопирована');
  });

  it('share icon copies the link on an insecure page without navigator.clipboard', async () => {
    setup({});
    const user = userEvent.setup();
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    Object.defineProperty(document, 'execCommand', { value: vi.fn(() => true), configurable: true });
    try {
      await user.click(screen.getByRole('button', { name: 'Скопировать ссылку' }));
      expect(document.execCommand).toHaveBeenCalledWith('copy');
      expect(useUi.getState().toast?.text).toBe('Ссылка скопирована');
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
    }
  });

  it('orders the icons: copy link, edit yourself, sound, exit', () => {
    setup({});
    const icons = [...document.querySelectorAll('.hud-top-left .hud-icon-btn')].map((b) => b.getAttribute('aria-label'));
    expect(icons).toEqual(['Скопировать ссылку', 'Изменить себя', 'Выключить звук', 'Выйти из комнаты']);
  });

  it('the icon buttons show no text, only icons', () => {
    setup({});
    for (const name of ['Выключить звук', 'Изменить себя', 'Скопировать ссылку'])
      expect(screen.getByRole('button', { name }).textContent?.trim()).toBe('');
  });
});

describe('Hud export', () => {
  const setupAs = (adminId: string) => {
    useRoom.setState({ room: { id: 'r', name: 'R', createdAt: '', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } }, selfId: 'me', adminIds: [adminId], participants: { me: me(null) }, seats: {} });
    render(<Hud onSitAuto={vi.fn()} onStand={vi.fn()} onReconnect={vi.fn()} />);
  };
  it('is shown to the admin', () => {
    setupAs('me');
    expect(screen.getByTestId('export-menu')).toBeInTheDocument();
  });
  it('is hidden from everyone else', () => {
    setupAs('other');
    expect(screen.queryByTestId('export-menu')).toBeNull();
  });
});

describe('Hud room admin', () => {
  const other = { ...me(null), user: { ...me(null).user, id: 'b', name: 'Боря' } };
  const setupAdmin = (adminId: string | string[], extra: Record<string, unknown> = {}) => {
    useRoom.setState({
      room: { id: 'r', name: 'R', createdAt: '', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } },
      selfId: 'me',
      adminIds: Array.isArray(adminId) ? adminId : [adminId],
      participants: { me: me(null), b: other },
      seats: {},
      ...extra,
    });
    render(<Hud onSitAuto={vi.fn()} onStand={vi.fn()} onReconnect={vi.fn()} />);
  };
  const openBanConfirm = async () => {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Боря' }));
    await user.click(screen.getByRole('menuitem', { name: 'Удалить на 10 мин' }));
    return user;
  };

  it('marks the admin with a crown for everyone', () => {
    setupAdmin('b');
    expect(screen.getByLabelText('Админ')).toBeInTheDocument();
  });

  it('opens the menu outside the scrolling participants panel, so it is never clipped', async () => {
    setupAdmin('me');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Боря' }));
    const menu = screen.getByRole('menu');
    expect(within(screen.getByLabelText('Участники')).queryByRole('menu')).toBeNull();
    expect(menu.parentElement).toBe(document.body);
  });

  it('closes the menu on a pointerdown outside it', async () => {
    setupAdmin('me');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Боря' }));
    act(() => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('non-admin sees no admin menu', () => {
    setupAdmin('b');
    expect(screen.queryByRole('button', { name: /Боря/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Удалить на 10 мин/ })).toBeNull();
  });

  it('admin bans after confirmation', async () => {
    const ban = vi.spyOn(api, 'banUser').mockResolvedValue({ userId: 'b', name: 'Боря', until: '' });
    setupAdmin('me');
    const user = await openBanConfirm();
    expect(screen.getByText('Удалить Боря из комнаты на 10 минут?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Да' }));
    expect(ban).toHaveBeenCalledWith('r', 'b');
  });

  it('admin grants admin rights after confirmation and stays admin', async () => {
    const set = vi.spyOn(api, 'setAdmin').mockResolvedValue(undefined as never);
    setupAdmin('me');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Боря' }));
    await user.click(screen.getByRole('menuitem', { name: 'Выдать админ-права' }));
    expect(screen.getByText('Выдать Боря админ-права?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Да' }));
    expect(set).toHaveBeenCalledWith('r', 'b');
    act(() => useRoom.getState().apply({ t: 'admins_changed', adminIds: ['me', 'b'] }));
    expect(screen.getAllByLabelText('Админ')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Боря' })).toBeInTheDocument();
  });

  it('does not offer admin rights or a ban to someone who already is admin', async () => {
    setupAdmin(['me', 'b']);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Боря' }));
    expect(screen.queryByRole('menuitem', { name: 'Выдать админ-права' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Удалить на 10 мин' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Выдать булавки…' })).toBeInTheDocument();
  });

  it('does not offer admin rights to an offline participant', async () => {
    setupAdmin('me', { participants: { me: me(null), b: { ...other, connected: false } } });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Боря' }));
    expect(screen.queryByRole('menuitem', { name: 'Выдать админ-права' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Удалить на 10 мин' })).toBeInTheDocument();
  });

  it('shows a toast when the action fails', async () => {
    vi.spyOn(api, 'banUser').mockRejectedValue(new Error('x'));
    setupAdmin('me');
    const user = await openBanConfirm();
    await user.click(screen.getByRole('button', { name: 'Да' }));
    await vi.waitFor(() => expect(useUi.getState().toast?.text).toBe('Не удалось выполнить действие'));
  });

  it('lists bans with time left and unbans', async () => {
    const unban = vi.spyOn(api, 'unbanUser').mockResolvedValue(undefined as never);
    setupAdmin('me', { bans: [{ userId: 'b', name: 'Боря', until: new Date(Date.now() + 5 * 60000 - 500).toISOString() }] });
    expect(screen.getByText('Удалённые')).toBeInTheDocument();
    expect(screen.getByText('осталось 5 мин')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Разбанить' }));
    expect(unban).toHaveBeenCalledWith('r', 'b');
  });

  it('hides expired bans', () => {
    setupAdmin('me', { bans: [{ userId: 'b', name: 'Боря', until: new Date(Date.now() - 1000).toISOString() }] });
    expect(screen.queryByText('Удалённые')).toBeNull();
  });

  it('drops the open menu and releases the cursor when admin rights are lost', async () => {
    setupAdmin('me');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Боря' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(useUi.getState().menuOpen).toBe(true);
    act(() => useRoom.getState().apply({ t: 'admins_changed', adminIds: ['b'] }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(useUi.getState().menuOpen).toBe(false);
  });

  it('banned status opens the ban modal; retry is disabled until the ban ends', () => {
    vi.useFakeTimers();
    try {
      const until = new Date(Date.now() + 3000).toISOString();
      setupAdmin('b', { connection: 'banned', bannedUntil: until });
      expect(screen.getByRole('dialog', { name: 'Вас удалили из комнаты' })).toBeInTheDocument();
      expect(screen.getByText('Вернуться можно через 1 мин.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'На главную' })).toHaveAttribute('href', '/');
      expect(screen.getByRole('button', { name: 'Попробовать снова' })).toBeDisabled();
      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(screen.getByRole('button', { name: 'Попробовать снова' })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Hud hotbar', () => {
  it('always shows the four-slot inventory, empty without pins', () => {
    render(<Hud onSitAuto={vi.fn()} onStand={vi.fn()} onReconnect={vi.fn()} />);
    const bar = screen.getByLabelText('Инвентарь');
    expect(within(bar).getAllByRole('button')).toHaveLength(4);
    expect(bar).toHaveTextContent('1234');
  });
});

describe('Hud admin settings and pin grants', () => {
  const other = { ...me(null), user: { ...me(null).user, id: 'b', name: 'Боря' } };
  const setupAdmin = (adminId: string, extra: Record<string, unknown> = {}) => {
    useRoom.setState({
      room: { id: 'r', name: 'R', createdAt: '', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } },
      selfId: 'me',
      adminIds: [adminId],
      participants: { me: me(null), b: other },
      seats: {},
      ...extra,
    });
    render(<Hud onSitAuto={vi.fn()} onStand={vi.fn()} onReconnect={vi.fn()} />);
  };

  it('shows the room settings gear only to the admin and opens the settings modal', async () => {
    setupAdmin('me');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Настройки комнаты' }));
    expect(useUi.getState().modal).toBe('settings');
  });

  it('hides the gear from non-admins', () => {
    setupAdmin('b');
    expect(screen.queryByRole('button', { name: 'Настройки комнаты' })).toBeNull();
  });

  it('grants pins from the participant menu, also for an offline participant', async () => {
    const grant = vi.spyOn(api, 'grantPins').mockResolvedValue({ pins: 5 });
    setupAdmin('me', { participants: { me: me(null), b: { ...other, connected: false } } });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Боря' }));
    await user.click(screen.getByRole('menuitem', { name: 'Выдать булавки…' }));
    const input = screen.getByRole('spinbutton');
    expect(input).toHaveValue(1);
    await user.clear(input);
    await user.type(input, '2');
    await user.click(screen.getByRole('button', { name: 'Выдать' }));
    expect(grant).toHaveBeenCalledWith('r', 'b', 2);
    await vi.waitFor(() => expect(useUi.getState().toast?.text).toBe('Выдано Боря: +2'));
  });

  it('shows the server message when the grant fails', async () => {
    const { ApiError } = await import('../src/api/client');
    vi.spyOn(api, 'grantPins').mockRejectedValue(new ApiError(400, 'Слишком много'));
    setupAdmin('me');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Боря' }));
    await user.click(screen.getByRole('menuitem', { name: 'Выдать булавки…' }));
    await user.click(screen.getByRole('button', { name: 'Выдать' }));
    await vi.waitFor(() => expect(useUi.getState().toast?.text).toBe('Слишком много'));
  });

  it('drops the grant dialog when the target leaves', async () => {
    setupAdmin('me');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Боря' }));
    await user.click(screen.getByRole('menuitem', { name: 'Выдать булавки…' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => useRoom.setState({ participants: { me: me(null) } }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Hud stand hint', () => {
  it('shows the hint after pokeStandHint and hides it on timeout; repeated pokes extend it', () => {
    vi.useFakeTimers();
    try {
      setup({}, 'seat-1');
      expect(screen.queryByText('Нажмите пробел, чтобы встать')).toBeNull();
      act(() => useUi.getState().pokeStandHint());
      expect(screen.getByText('Нажмите пробел, чтобы встать')).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      act(() => useUi.getState().pokeStandHint());
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByText('Нажмите пробел, чтобы встать')).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(screen.queryByText('Нажмите пробел, чтобы встать')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Hud exit button', () => {
  it('is a red link to the home page right after the sound toggle', () => {
    setup({});
    const exit = screen.getByRole('link', { name: 'Выйти из комнаты' });
    expect(exit).toHaveAttribute('href', '/');
    expect(exit).toHaveClass('hud-exit');
    const row = exit.closest('.hud-top-left')!;
    const items = Array.from(row.children);
    const sound = screen.getByRole('button', { name: /звук/ });
    expect(items.indexOf(exit)).toBe(items.indexOf(sound) + 1);
  });
});

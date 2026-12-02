import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const navigate = vi.fn();
vi.mock('react-router-dom', async (orig) => ({
  ...(await orig<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
}));
vi.mock('../src/api/client', () => ({
  api: { recentRooms: vi.fn(), createRoom: vi.fn(), createUser: vi.fn(), presetPhotos: vi.fn(), getUser: vi.fn() },
  ApiError: class extends Error {},
  USER_ID_KEY: 'campfire.userId',
}));

// The WebGL scene is a background: keep it out of jsdom.
vi.mock('../src/scene/SceneCanvas', () => ({ SceneCanvas: () => null }));
vi.mock('../src/scene/World', () => ({ World: () => null }));

vi.mock('../src/ui/IntroModal', () => ({
  IntroModal: ({ open, onDone }: { open: boolean; onDone: (u: unknown) => void }) =>
    open ? (
      <button
        onClick={() => {
          useIdentity.getState().setUser({ id: 'u9', name: 'Дима', avatar: { kind: 'preset', ref: 'p1' }, outfit: {} as never });
          onDone({ id: 'u9' });
        }}
      >
        intro-done
      </button>
    ) : null,
}));

import { api } from '../src/api/client';
import { FADE_OUT_MS, Home, parseRoomId } from '../src/pages/Home';
import { useIdentity } from '../src/state/identity';

const renderHome = () =>
  render(
    <MemoryRouter>
      <Home />
    </MemoryRouter>,
  );

beforeEach(() => {
  navigate.mockReset();
  vi.mocked(api.recentRooms).mockReset().mockResolvedValue([]);
  vi.mocked(api.createRoom).mockReset();
  useIdentity.setState({ userId: null, user: null, status: 'anonymous' });
});

describe('Home', () => {
  it('shows menu buttons and no recent rooms for anonymous', () => {
    renderHome();
    expect(screen.getByRole('button', { name: 'Создать комнату' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Войти в комнату' })).toBeInTheDocument();
    expect(screen.queryByText('Последние комнаты')).not.toBeInTheDocument();
  });

  it('lists recent rooms for a ready user', async () => {
    vi.mocked(api.recentRooms).mockResolvedValue([
      { id: 'abc123', name: 'Ретро 42', createdAt: '2026-01-01T00:00:00Z', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false }, lastVisitedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() },
    ]);
    useIdentity.setState({ userId: 'u1', status: 'ready', user: null });
    renderHome();
    expect(await screen.findByText('Ретро 42')).toBeInTheDocument();
    expect(screen.getByText('Последние комнаты')).toBeInTheDocument();
    expect(screen.getByText('2 дня назад')).toBeInTheDocument();
  });

  it('shows "Пока пусто" for an empty list', async () => {
    vi.mocked(api.recentRooms).mockResolvedValue([]);
    useIdentity.setState({ userId: 'u1', status: 'ready', user: null });
    renderHome();
    expect(await screen.findByText('Пока пусто')).toBeInTheDocument();
  });

  it('disables creation with an empty room name', async () => {
    const user = userEvent.setup();
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Создать комнату' }));
    const go = screen.getByRole('button', { name: 'К костру' });
    expect(go).toBeDisabled();
    await user.type(screen.getByLabelText('Название комнаты'), 'Ретро');
    expect(go).toBeEnabled();
  });

  it('shows room settings with defaults in the create form', async () => {
    const user = userEvent.setup();
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Создать комнату' }));
    expect(screen.getByLabelText('Булавок на человека')).toHaveValue(3);
    expect(screen.getByLabelText('Максимум голосов на карточку')).toHaveValue(10);
    expect(screen.getByLabelText('Один голос на карточку')).not.toBeChecked();
  });

  it('creates the room with the chosen settings', async () => {
    const user = userEvent.setup();
    vi.mocked(api.createRoom).mockResolvedValue({ id: 'Room0004', name: 'Ретро' } as never);
    useIdentity.setState({ userId: 'u1', status: 'ready', user: null });
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Создать комнату' }));
    await user.type(screen.getByLabelText('Название комнаты'), 'Ретро');
    await user.clear(screen.getByLabelText('Булавок на человека'));
    await user.type(screen.getByLabelText('Булавок на человека'), '5');
    await user.clear(screen.getByLabelText('Максимум голосов на карточку'));
    await user.type(screen.getByLabelText('Максимум голосов на карточку'), '2');
    await user.click(screen.getByLabelText('Один голос на карточку'));
    await user.click(screen.getByRole('button', { name: 'К костру' }));
    expect(api.createRoom).toHaveBeenCalledWith('Ретро', { pinsPerUser: 5, maxVotesPerCard: 2, oneVotePerCard: true });
  });

  it('disables "К костру" for out-of-range settings', async () => {
    const user = userEvent.setup();
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Создать комнату' }));
    await user.type(screen.getByLabelText('Название комнаты'), 'Ретро');
    const go = screen.getByRole('button', { name: 'К костру' });
    expect(go).toBeEnabled();
    await user.clear(screen.getByLabelText('Булавок на человека'));
    await user.type(screen.getByLabelText('Булавок на человека'), '0');
    expect(go).toBeDisabled();
  });

  /** Fake timers for the fade before navigation; userEvent's own delays advance them. */
  const fakeTimers = () => {
    vi.useFakeTimers();
    return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  };
  afterEach(() => vi.useRealTimers());
  const finishFade = () => act(() => vi.advanceTimersByTime(FADE_OUT_MS));

  it('asks an anonymous user to introduce themselves before creating a room', async () => {
    const user = fakeTimers();
    vi.mocked(api.createRoom).mockResolvedValue({ id: 'Room0001', name: 'Ретро' } as never);
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Создать комнату' }));
    await user.type(screen.getByLabelText('Название комнаты'), ' Ретро ');
    await user.click(screen.getByRole('button', { name: 'К костру' }));
    expect(api.createRoom).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'intro-done' }));
    expect(api.createRoom).toHaveBeenCalledWith('Ретро', { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false });
    finishFade();
    expect(navigate).toHaveBeenCalledWith('/r/Room0001');
    expect(api.createUser).not.toHaveBeenCalled();
  });

  it('creates the room directly for a known user', async () => {
    const user = fakeTimers();
    vi.mocked(api.createRoom).mockResolvedValue({ id: 'Room0002', name: 'Ретро' } as never);
    useIdentity.setState({ userId: 'u1', status: 'ready', user: null });
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Создать комнату' }));
    await user.type(screen.getByLabelText('Название комнаты'), 'Ретро');
    await user.click(screen.getByRole('button', { name: 'К костру' }));
    expect(screen.queryByRole('button', { name: 'intro-done' })).not.toBeInTheDocument();
    expect(api.createRoom).toHaveBeenCalledWith('Ретро', { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false });
    finishFade();
    expect(navigate).toHaveBeenCalledWith('/r/Room0002');
  });

  it('fades to black before entering the new room, navigating once', async () => {
    const user = fakeTimers();
    vi.mocked(api.createRoom).mockResolvedValue({ id: 'Room0003', name: 'Ретро' } as never);
    useIdentity.setState({ userId: 'u1', status: 'ready', user: null });
    const { container } = renderHome();
    await user.click(screen.getByRole('button', { name: 'Создать комнату' }));
    await user.type(screen.getByLabelText('Название комнаты'), 'Ретро');
    await user.click(screen.getByRole('button', { name: 'К костру' }));
    expect(container.querySelector('.fade-to-black')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
    // The form stays locked during the fade: no second room.
    expect(screen.getByRole('button', { name: 'К костру' })).toBeDisabled();
    act(() => vi.advanceTimersByTime(FADE_OUT_MS - 1));
    expect(navigate).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('/r/Room0003');
    act(() => vi.advanceTimersByTime(FADE_OUT_MS * 3));
    expect(navigate).toHaveBeenCalledOnce();
  });

  it.each(['http://host/r/AbC123', 'AbC123'])('joins by %s', async (value) => {
    const user = fakeTimers();
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Войти в комнату' }));
    await user.type(screen.getByLabelText('Ссылка или код комнаты'), value);
    await user.click(screen.getByRole('button', { name: 'Войти' }));
    finishFade();
    expect(navigate).toHaveBeenCalledWith('/r/abc123');
  });

  it('fades out before joining by link or code', async () => {
    const user = fakeTimers();
    const { container } = renderHome();
    await user.click(screen.getByRole('button', { name: 'Войти в комнату' }));
    await user.type(screen.getByLabelText('Ссылка или код комнаты'), 'AbC123');
    await user.click(screen.getByRole('button', { name: 'Войти' }));
    expect(container.querySelector('.fade-to-black')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
    // A second submit during the fade does not add a navigation.
    await user.click(screen.getByRole('button', { name: 'Войти' }));
    finishFade();
    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('/r/abc123');
    act(() => vi.advanceTimersByTime(FADE_OUT_MS * 3));
    expect(navigate).toHaveBeenCalledOnce();
  });

  it('fades out before opening a recent room', async () => {
    vi.mocked(api.recentRooms).mockResolvedValue([
      { id: 'Room0005', name: 'Ретро 5', createdAt: '2026-01-01T00:00:00Z', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false }, lastVisitedAt: new Date().toISOString() },
      { id: 'Room0006', name: 'Ретро 6', createdAt: '2026-01-01T00:00:00Z', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false }, lastVisitedAt: new Date().toISOString() },
    ]);
    useIdentity.setState({ userId: 'u1', status: 'ready', user: null });
    const { container } = renderHome();
    // The list loads on real timers; the fade runs on fake ones.
    const link = await screen.findByRole('link', { name: /Ретро 5/ });
    const user = fakeTimers();
    // Still a real link: it can be opened in a new tab.
    expect(link).toHaveAttribute('href', '/r/Room0005');
    await user.click(link);
    expect(container.querySelector('.fade-to-black')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
    // Another room clicked during the fade is ignored.
    await user.click(screen.getByRole('link', { name: /Ретро 6/ }));
    finishFade();
    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('/r/Room0005');
  });

  it('does not fade when creation fails', async () => {
    const user = userEvent.setup();
    vi.mocked(api.createRoom).mockRejectedValue(new Error('boom'));
    useIdentity.setState({ userId: 'u1', status: 'ready', user: null });
    const { container } = renderHome();
    await user.click(screen.getByRole('button', { name: 'Создать комнату' }));
    await user.type(screen.getByLabelText('Название комнаты'), 'Ретро');
    await user.click(screen.getByRole('button', { name: 'К костру' }));
    expect(await screen.findByText('Не удалось создать комнату')).toBeInTheDocument();
    expect(container.querySelector('.fade-to-black')).not.toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not open the intro or create while the identity is still loading', async () => {
    const user = userEvent.setup();
    localStorage.setItem('campfire.userId', 'u1');
    useIdentity.setState({ userId: null, user: null, status: 'loading' });
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Создать комнату' }));
    await user.type(screen.getByLabelText('Название комнаты'), 'Ретро{Enter}');
    expect(screen.getByRole('button', { name: 'К костру' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'intro-done' })).not.toBeInTheDocument();
    expect(api.createRoom).not.toHaveBeenCalled();
    expect(localStorage.getItem('campfire.userId')).toBe('u1');
    localStorage.clear();
  });
});

describe('parseRoomId', () => {
  it('accepts a bare 6-char id or a link, normalized to lowercase', () => {
    expect(parseRoomId('abc123')).toBe('abc123');
    expect(parseRoomId('  ABC123 ')).toBe('abc123');
    expect(parseRoomId('https://x.dev/r/AbC123')).toBe('abc123');
    expect(parseRoomId('https://x.dev/r/abc123/?a=1#b')).toBe('abc123');
  });

  it('rejects old 8-char links and malformed ids', () => {
    expect(parseRoomId('https://x.dev/r/AbCd1234')).toBeNull();
    expect(parseRoomId('AbCd1234')).toBeNull();
    expect(parseRoomId('abc12')).toBeNull();
    expect(parseRoomId('abc12!')).toBeNull();
  });
});

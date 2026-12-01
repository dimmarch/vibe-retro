import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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

import { api } from '../src/api/client';
import { Home } from '../src/pages/Home';
import { useIdentity } from '../src/state/identity';

const renderHome = () =>
  render(
    <MemoryRouter>
      <Home />
    </MemoryRouter>,
  );

beforeEach(() => {
  navigate.mockReset();
  vi.mocked(api.recentRooms).mockReset();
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
      { id: 'AbCd1234', name: 'Ретро 42', createdAt: '2026-01-01T00:00:00Z', lastVisitedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() },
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

  it.each(['http://host/r/AbCd1234', 'AbCd1234'])('joins by %s', async (value) => {
    const user = userEvent.setup();
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Войти в комнату' }));
    await user.type(screen.getByLabelText('Ссылка или код комнаты'), value);
    await user.click(screen.getByRole('button', { name: 'Войти' }));
    expect(navigate).toHaveBeenCalledWith('/r/AbCd1234');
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
});

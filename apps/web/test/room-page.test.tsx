import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('../src/api/client', () => ({
  api: { getRoom: vi.fn(), getUser: vi.fn(), listCards: vi.fn() },
  ApiError: class extends Error {},
  USER_ID_KEY: 'campfire.userId',
}));
// The 3D scene and HUD are covered elsewhere; here only the page states matter.
vi.mock('../src/scene/SceneCanvas', () => ({ SceneCanvas: () => null }));
vi.mock('../src/scene/World', () => ({ World: () => null }));
vi.mock('../src/ui/Hud', () => ({ Hud: () => null }));
vi.mock('../src/ui/IntroModal', () => ({ IntroModal: () => null }));
vi.mock('../src/ui/ControlsHint', () => ({ ControlsHint: () => null }));

import { api } from '../src/api/client';
import { Room } from '../src/pages/Room';
import { useIdentity } from '../src/state/identity';

const getRoom = vi.mocked(api.getRoom);

const renderRoom = () =>
  render(
    <MemoryRouter initialEntries={['/r/AbCd1234']}>
      <Routes>
        <Route path="/r/:roomId" element={<Room />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  getRoom.mockReset();
  useIdentity.setState({ userId: null, user: null, status: 'loading' });
});

describe('Room page', () => {
  it('shows "not found" only for a missing room', async () => {
    getRoom.mockResolvedValue(null);
    renderRoom();
    expect(await screen.findByText('Комната не найдена')).toBeInTheDocument();
  });

  it('offers a retry when the room cannot be loaded', async () => {
    const user = userEvent.setup();
    getRoom.mockRejectedValueOnce(new Error('503')).mockResolvedValue({ id: 'AbCd1234', name: 'Ретро 42', createdAt: '' });
    renderRoom();
    expect(await screen.findByText('Не удалось загрузить комнату')).toBeInTheDocument();
    expect(screen.queryByText('Комната не найдена')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByText('Ретро 42')).toBeInTheDocument();
    expect(getRoom).toHaveBeenCalledTimes(2);
  });
});

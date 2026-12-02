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
const sessions = vi.hoisted(() => [] as { reconnect: ReturnType<typeof import('vitest').vi.fn>; stopped: boolean }[]);
vi.mock('../src/net/session', async () => {
  const { vi } = await import('vitest');
  return {
    RoomSession: class {
      reconnect = vi.fn();
      stopped = false;
      constructor() {
        sessions.push(this);
      }
      start() {}
      stop() {
        this.stopped = true;
      }
    },
  };
});

import { act, waitFor } from '@testing-library/react';
import { api } from '../src/api/client';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';
import { Room } from '../src/pages/Room';
import { useIdentity } from '../src/state/identity';

const getRoom = vi.mocked(api.getRoom);
const getUser = vi.mocked(api.getUser);
const ROOM = { id: 'AbCd1234', name: 'Ретро 42', createdAt: '', adminId: 'me', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } };
const USER = { id: 'u1', name: 'Аня', avatar: { kind: 'preset' as const, ref: 'p1' }, outfit: {} as never };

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
  getUser.mockReset();
  sessions.length = 0;
  localStorage.clear();
  useUi.getState().closeModal();
  useIdentity.setState({ userId: null, user: null, status: 'loading' });
});

/** Renders the room for a ready user with a live (fake) session. */
const enterRoom = async () => {
  localStorage.setItem('campfire.userId', 'u1');
  useIdentity.setState({ userId: 'u1', user: USER, status: 'ready' });
  getRoom.mockResolvedValue(ROOM);
  renderRoom();
  await waitFor(() => expect(sessions).toHaveLength(1));
};
const dropNotFound = () => act(() => useRoom.getState().setConnection('not_found'));

describe('Room page', () => {
  it('shows "not found" only for a missing room', async () => {
    getRoom.mockResolvedValue(null);
    renderRoom();
    expect(await screen.findByText('Комната не найдена')).toBeInTheDocument();
  });

  it('offers a retry when the room cannot be loaded', async () => {
    const user = userEvent.setup();
    getRoom.mockRejectedValueOnce(new Error('503')).mockResolvedValue({ id: 'AbCd1234', name: 'Ретро 42', createdAt: '', adminId: 'me', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
    renderRoom();
    expect(await screen.findByText('Не удалось загрузить комнату')).toBeInTheDocument();
    expect(screen.queryByText('Комната не найдена')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByText('Ретро 42')).toBeInTheDocument();
    expect(getRoom).toHaveBeenCalledTimes(2);
  });

  describe('after close 4404 mid-session', () => {
    it('shows "not found" when the room is gone', async () => {
      await enterRoom();
      getRoom.mockResolvedValue(null);
      getUser.mockResolvedValue(USER);
      dropNotFound();
      expect(await screen.findByText('Комната не найдена')).toBeInTheDocument();
    });

    it('asks to introduce again when the user is gone', async () => {
      await enterRoom();
      getUser.mockResolvedValue(null);
      dropNotFound();
      await waitFor(() => expect(useIdentity.getState().status).toBe('anonymous'));
      expect(useUi.getState().modal).toBe('intro');
      expect(sessions[0]!.stopped).toBe(true);
    });

    it('reconnects when both still exist', async () => {
      await enterRoom();
      getUser.mockResolvedValue(USER);
      dropNotFound();
      await waitFor(() => expect(sessions[0]!.reconnect).toHaveBeenCalledOnce(), { timeout: 3000 });
    });
  });
});

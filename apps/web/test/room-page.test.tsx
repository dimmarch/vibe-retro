import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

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

import { act, fireEvent, waitFor } from '@testing-library/react';
import { api } from '../src/api/client';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';
import { ENTRANCE_MAX_WAIT_MS, Room } from '../src/pages/Room';
import { useIdentity } from '../src/state/identity';

const getRoom = vi.mocked(api.getRoom);
const getUser = vi.mocked(api.getUser);
const ROOM = { id: 'AbCd1234', name: 'Ретро 42', createdAt: '', adminId: 'me', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } };
const USER = { id: 'u1', name: 'Аня', avatar: { kind: 'preset' as const, ref: 'p1' }, outfit: {} as never };

/** Exposes the router location (its state is cleared once the entrance starts). */
let location: ReturnType<typeof useLocation> | null = null;
function LocationProbe() {
  location = useLocation();
  return null;
}

const renderRoom = (state?: unknown) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: '/r/AbCd1234', state }]}>
      <Routes>
        <Route
          path="/r/:roomId"
          element={
            <>
              <Room />
              <LocationProbe />
            </>
          }
        />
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
const enterRoom = async (state?: unknown) => {
  localStorage.setItem('campfire.userId', 'u1');
  useIdentity.setState({ userId: 'u1', user: USER, status: 'ready' });
  getRoom.mockResolvedValue(ROOM);
  const r = renderRoom(state);
  await waitFor(() => expect(sessions).toHaveLength(1));
  return r;
};
/** What the socket's welcome does for the entrance: we are in the room. */
const welcome = () => act(() => useRoom.setState({ selfId: 'u1' }));
const dropNotFound = () => act(() => useRoom.getState().setConnection('not_found'));

describe('Room page', () => {
  it('shows "not found" only for a missing room', async () => {
    getRoom.mockResolvedValue(null);
    renderRoom();
    expect(await screen.findByText('Комната не найдена')).toBeInTheDocument();
  });

  it('stays black (no loading panel) while a just-created room loads, and still reports a missing one', async () => {
    let resolve!: (r: null) => void;
    getRoom.mockReturnValue(new Promise((r) => (resolve = r)));
    const { container } = renderRoom({ entrance: true });
    expect(container.querySelector('.entrance')).toBeInTheDocument();
    expect(screen.queryByText('Загрузка…')).not.toBeInTheDocument();
    await act(async () => resolve(null));
    expect(await screen.findByText('Комната не найдена')).toBeInTheDocument();
    expect(container.querySelector('.entrance')).not.toBeInTheDocument();
  });

  it('shows the loading panel on a plain visit', () => {
    getRoom.mockReturnValue(new Promise(() => {}));
    const { container } = renderRoom();
    expect(screen.getByText('Загрузка…')).toBeInTheDocument();
    expect(container.querySelector('.entrance')).not.toBeInTheDocument();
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

  describe('entrance into a new room', () => {
    it('stays black until joined, then opens the eyes and clears the router state', async () => {
      const { container } = await enterRoom({ entrance: true });
      const entrance = () => container.querySelector('.entrance');
      expect(entrance()).toBeInTheDocument();
      expect(entrance()).not.toHaveClass('entrance--playing');
      expect(location?.state).toEqual({ entrance: true });
      welcome();
      expect(entrance()).toHaveClass('entrance--playing');
      await waitFor(() => expect(location?.state).toBeNull());
      expect(location?.pathname).toBe('/r/AbCd1234');
      // Clearing the state does not cut the effect short; it ends on its own animation.
      expect(entrance()).toHaveClass('entrance--playing');
      fireEvent.animationEnd(entrance()!);
      expect(entrance()).not.toBeInTheDocument();
    });

    it('gives up on a black screen when the welcome never comes', async () => {
      // shouldAdvanceTime keeps waitFor polling; the 8 s cap is reached only by advancing the clock.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const { container } = await enterRoom({ entrance: true });
        act(() => vi.advanceTimersByTime(ENTRANCE_MAX_WAIT_MS - 100));
        expect(container.querySelector('.entrance')).toBeInTheDocument();
        expect(location?.state).toEqual({ entrance: true });
        act(() => vi.advanceTimersByTime(100));
        expect(container.querySelector('.entrance')).not.toBeInTheDocument();
        expect(location?.state).toBeNull();
        // A late welcome does not bring it back.
        welcome();
        expect(container.querySelector('.entrance')).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it('is not cut short by the cap when the welcome comes late but in time', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const { container } = await enterRoom({ entrance: true });
        act(() => vi.advanceTimersByTime(ENTRANCE_MAX_WAIT_MS - 1000));
        welcome();
        // Past the cap, still well within the 2.2 s effect.
        act(() => vi.advanceTimersByTime(1500));
        expect(container.querySelector('.entrance')).toHaveClass('entrance--playing');
      } finally {
        vi.useRealTimers();
      }
    });

    it('has no entrance on a plain visit (link, reload)', async () => {
      const { container } = await enterRoom();
      welcome();
      expect(container.querySelector('.entrance')).not.toBeInTheDocument();
    });
  });
});

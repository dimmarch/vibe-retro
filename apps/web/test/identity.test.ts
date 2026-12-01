import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/api/client', () => ({
  api: { getUser: vi.fn() },
  ApiError: class ApiError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  },
  USER_ID_KEY: 'campfire.userId',
}));

import { api, ApiError } from '../src/api/client';
import { useIdentity } from '../src/state/identity';

const getUser = vi.mocked(api.getUser);

const user = {
  id: 'u1',
  name: 'Аня',
  avatar: { kind: 'preset' as const, ref: 'bottts-1' },
  outfit: { top: 'tshirt', topColor: 'red', bottom: 'pants', bottomColor: 'blue' } as never,
};

beforeEach(() => {
  getUser.mockReset();
  localStorage.clear();
  useIdentity.setState({ userId: null, user: null, status: 'loading' });
});
afterEach(() => {
  useIdentity.getState().cancelRetry();
  vi.useRealTimers();
});

describe('useIdentity.load', () => {
  it('goes anonymous and clears the key when the backend does not know the user', async () => {
    localStorage.setItem('campfire.userId', 'u1');
    getUser.mockResolvedValue(null);
    await useIdentity.getState().load();
    expect(useIdentity.getState().status).toBe('anonymous');
    expect(localStorage.getItem('campfire.userId')).toBeNull();
  });

  it('becomes ready with an existing user', async () => {
    localStorage.setItem('campfire.userId', 'u1');
    getUser.mockResolvedValue({
      id: 'u1',
      name: 'Аня',
      avatar: { kind: 'preset', ref: 'bottts-1' },
      outfit: { top: 'tshirt', topColor: 'red', bottom: 'pants', bottomColor: 'blue' } as never,
    });
    await useIdentity.getState().load();
    const s = useIdentity.getState();
    expect(s.status).toBe('ready');
    expect(s.user?.name).toBe('Аня');
    expect(localStorage.getItem('campfire.userId')).toBe('u1');
  });

  it('is anonymous without a stored id', async () => {
    await useIdentity.getState().load();
    expect(useIdentity.getState().status).toBe('anonymous');
    expect(getUser).not.toHaveBeenCalled();
  });

  it('keeps the stored id and retries with backoff on server or network errors', async () => {
    vi.useFakeTimers();
    localStorage.setItem('campfire.userId', 'u1');
    getUser
      .mockRejectedValueOnce(new ApiError(503, 'unavailable'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(user);
    await useIdentity.getState().load();
    expect(useIdentity.getState().status).toBe('loading');
    expect(localStorage.getItem('campfire.userId')).toBe('u1');
    expect(getUser).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(999);
    expect(getUser).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); // 1 s
    expect(getUser).toHaveBeenCalledTimes(2);
    expect(useIdentity.getState().status).toBe('loading');
    await vi.advanceTimersByTimeAsync(2000); // then 2 s
    expect(getUser).toHaveBeenCalledTimes(3);
    expect(useIdentity.getState()).toMatchObject({ status: 'ready', userId: 'u1' });
    expect(localStorage.getItem('campfire.userId')).toBe('u1');
  });

  it('caps the retry delay at 8 s', async () => {
    vi.useFakeTimers();
    localStorage.setItem('campfire.userId', 'u1');
    getUser.mockRejectedValue(new ApiError(500, 'boom'));
    await useIdentity.getState().load();
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000);
    expect(getUser).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(7999);
    expect(getUser).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(getUser).toHaveBeenCalledTimes(6);
    expect(localStorage.getItem('campfire.userId')).toBe('u1');
  });
});

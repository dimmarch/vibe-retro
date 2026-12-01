import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/api/client', () => ({
  api: { getUser: vi.fn() },
  USER_ID_KEY: 'campfire.userId',
}));

import { api } from '../src/api/client';
import { useIdentity } from '../src/state/identity';

const getUser = vi.mocked(api.getUser);

beforeEach(() => {
  getUser.mockReset();
  useIdentity.setState({ userId: null, user: null, status: 'loading' });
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
});

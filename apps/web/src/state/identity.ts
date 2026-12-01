import { create } from 'zustand';
import type { UserDto } from '@campfire/shared';
import { api, USER_ID_KEY } from '../api/client';

type IdentityState = {
  userId: string | null;
  user: UserDto | null;
  status: 'loading' | 'anonymous' | 'ready';
  load(): Promise<void>;
  setUser(u: UserDto): void;
};

export const useIdentity = create<IdentityState>((set) => ({
  userId: null,
  user: null,
  status: 'loading',
  async load() {
    const id = localStorage.getItem(USER_ID_KEY);
    if (!id) {
      set({ userId: null, user: null, status: 'anonymous' });
      return;
    }
    const user = await api.getUser(id);
    if (!user) {
      localStorage.removeItem(USER_ID_KEY);
      set({ userId: null, user: null, status: 'anonymous' });
      return;
    }
    set({ userId: user.id, user, status: 'ready' });
  },
  setUser(user) {
    localStorage.setItem(USER_ID_KEY, user.id);
    set({ userId: user.id, user, status: 'ready' });
  },
}));

import { create } from 'zustand';
import type { UserDto } from '@campfire/shared';
import { api, USER_ID_KEY } from '../api/client';

/** Backoff for re-checking the stored user after a server/network error (last value repeats). */
export const IDENTITY_RETRY_MS = [1000, 2000, 4000, 8000] as const;

export type IdentityStatus = 'loading' | 'anonymous' | 'ready';

type IdentityState = {
  userId: string | null;
  user: UserDto | null;
  status: IdentityStatus;
  /**
   * Resolves the stored user id. Only a 404 forgets it (→ anonymous); any other failure keeps the id and
   * the current status and retries with backoff, so a flaky backend never costs the user their identity.
   */
  load(): Promise<void>;
  setUser(u: UserDto): void;
  /** Stops a pending retry (tests, teardown). */
  cancelRetry(): void;
};

let retryTimer: ReturnType<typeof setTimeout> | null = null;
let attempt = 0;

export const useIdentity = create<IdentityState>((set, get) => ({
  userId: null,
  user: null,
  status: 'loading',
  async load() {
    get().cancelRetry();
    const id = localStorage.getItem(USER_ID_KEY);
    if (!id) {
      attempt = 0;
      set({ userId: null, user: null, status: 'anonymous' });
      return;
    }
    let user: UserDto | null;
    try {
      user = await api.getUser(id);
    } catch {
      const delay = IDENTITY_RETRY_MS[Math.min(attempt, IDENTITY_RETRY_MS.length - 1)]!;
      attempt++;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void get().load();
      }, delay);
      return;
    }
    attempt = 0;
    // setUser() may have stored a different user while we were waiting.
    if (localStorage.getItem(USER_ID_KEY) !== id) return;
    if (!user) {
      localStorage.removeItem(USER_ID_KEY);
      set({ userId: null, user: null, status: 'anonymous' });
      return;
    }
    set({ userId: user.id, user, status: 'ready' });
  },
  setUser(user) {
    get().cancelRetry();
    attempt = 0;
    localStorage.setItem(USER_ID_KEY, user.id);
    set({ userId: user.id, user, status: 'ready' });
  },
  cancelRetry() {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
  },
}));

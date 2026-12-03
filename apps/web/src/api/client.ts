import type {
  BanDto,
  CardDto,
  CardType,
  GalleryPhotoDto,
  RecentRoomDto,
  RoomDto,
  RoomSettings,
  VoteResponse,
  UserDto,
} from '@campfire/shared';
import { USER_ID_HEADER, type Avatar, type Outfit } from '@campfire/shared';

export const USER_ID_KEY = 'campfire.userId';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type CreateUserInput = { name: string; avatar: Avatar; outfit: Outfit };

function currentUserId(): string | null {
  try {
    return localStorage.getItem(USER_ID_KEY);
  } catch {
    return null;
  }
}

async function request<T>(path: string, init: RequestInit & { json?: unknown; mutation?: boolean } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(init.json);
  }
  const uid = currentUserId();
  if (uid && !headers.has(USER_ID_HEADER)) headers.set(USER_ID_HEADER, uid);
  const res = await fetch(path, { ...init, headers, body });
  if (!res.ok) {
    let message = res.statusText || `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

async function orNull<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export const api = {
  createUser: (body: CreateUserInput) =>
    request<UserDto>('/api/users', { method: 'POST', json: body }),
  getUser: (id: string) => orNull(request<UserDto>(`/api/users/${id}`)),
  updateUser: (id: string, body: Partial<CreateUserInput>) =>
    request<UserDto>(`/api/users/${id}`, { method: 'PATCH', json: body, headers: { [USER_ID_HEADER]: id } }),
  uploadPhoto: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ ref: string }>('/api/uploads/photo', { method: 'POST', body: form });
  },
  galleryPhotos: () => request<{ photos: GalleryPhotoDto[] }>('/api/photos'),
  deletePhoto: (ref: string) => request<void>(`/api/photos/${encodeURIComponent(ref)}`, { method: 'DELETE' }),
  presetPhotos: () => request<{ ids: string[] }>('/api/presets/photos'),
  createRoom: (name: string, settings?: Partial<RoomSettings>) =>
    request<RoomDto>('/api/rooms', { method: 'POST', json: { name, settings } }),
  getRoom: (id: string) => orNull(request<RoomDto>(`/api/rooms/${id}`)),
  recentRooms: (userId: string) => request<RecentRoomDto[]>(`/api/users/${userId}/recent-rooms`),
  listCards: (roomId: string) => request<CardDto[]>(`/api/rooms/${roomId}/cards`),
  createCard: (roomId: string, body: { type: CardType; text: string }) =>
    request<CardDto>(`/api/rooms/${roomId}/cards`, { method: 'POST', json: body }),
  updateCard: (id: string, body: { type?: CardType; text?: string }) =>
    request<CardDto>(`/api/cards/${id}`, { method: 'PATCH', json: body }),
  deleteCard: (id: string) => request<void>(`/api/cards/${id}`, { method: 'DELETE' }),
  setAdmin: (roomId: string, userId: string) =>
    request<void>(`/api/rooms/${roomId}/admin`, { method: 'POST', json: { userId } }),
  banUser: (roomId: string, userId: string) =>
    request<BanDto>(`/api/rooms/${roomId}/bans`, { method: 'POST', json: { userId } }),
  unbanUser: (roomId: string, userId: string) =>
    request<void>(`/api/rooms/${roomId}/bans/${userId}`, { method: 'DELETE' }),
  mergeStacks: (roomId: string, body: { sourceId: string; targetId: string; whole: boolean }) =>
    request<CardDto[]>(`/api/rooms/${roomId}/stacks/merge`, { method: 'POST', json: body }),
  unstackCard: (id: string) => request<CardDto[]>(`/api/cards/${id}/unstack`, { method: 'POST' }),
  stackTop: (id: string) => request<CardDto[]>(`/api/cards/${id}/stack-top`, { method: 'POST' }),
  setVoting: (roomId: string, body: { voting?: boolean; sortByVotes?: boolean }) =>
    request<RoomDto>(`/api/rooms/${roomId}/voting`, { method: 'PATCH', json: body }),
  takePins: (roomId: string) => request<{ pins: number }>(`/api/rooms/${roomId}/pins`, { method: 'POST' }),
  setSettings: (roomId: string, body: Partial<RoomSettings>) =>
    request<RoomDto>(`/api/rooms/${roomId}/settings`, { method: 'PATCH', json: body }),
  grantPins: (roomId: string, userId: string, amount: number) =>
    request<{ pins: number }>(`/api/rooms/${roomId}/pins/grant`, { method: 'POST', json: { userId, amount } }),
  vote: (cardId: string) => request<VoteResponse>(`/api/cards/${cardId}/vote`, { method: 'POST' }),
  retractVote: (cardId: string) => request<VoteResponse>(`/api/cards/${cardId}/vote`, { method: 'DELETE' }),
  exportUrl: (roomId: string, format: 'md' | 'html', tz: string) =>
    `/api/rooms/${roomId}/export?format=${format}&tz=${encodeURIComponent(tz)}`,
};

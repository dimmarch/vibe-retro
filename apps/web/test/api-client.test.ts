import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, USER_ID_KEY } from '../src/api/client';

const UID = '11111111-2222-4333-8444-555555555555';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ photos: [] }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  localStorage.setItem(USER_ID_KEY, UID);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  localStorage.clear();
});

const sentHeaders = () => new Headers((fetchMock.mock.calls[0]![1] as RequestInit).headers);

// Some hosting proxies strip or overwrite X-User-Id, so the caller id travels in an app-specific header.
describe('api client identity header', () => {
  it('sends the stored user id as X-Campfire-User', async () => {
    await api.galleryPhotos();
    expect(sentHeaders().get('X-Campfire-User')).toBe(UID);
    expect(sentHeaders().has('X-User-Id')).toBe(false);
  });

  it('sends the edited user id as X-Campfire-User on profile update', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({}), { status: 200 }));
    await api.updateUser(UID, { name: 'Аня' });
    expect(sentHeaders().get('X-Campfire-User')).toBe(UID);
  });
});

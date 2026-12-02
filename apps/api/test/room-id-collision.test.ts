import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { RoomDto, UserDto } from '@campfire/shared';
import { buildTestApp } from './helpers';
import { newRoomId } from '../src/services/ids';

vi.mock('../src/services/ids', () => ({ newRoomId: vi.fn() }));
const ids = vi.mocked(newRoomId);

describe('room id collisions', () => {
  let app: FastifyInstance;
  let userId: string;
  beforeAll(async () => {
    ({ app } = await buildTestApp());
    const res = await app.inject({
      method: 'POST',
      url: '/api/users',
      payload: {
        name: 'Ваня',
        avatar: { kind: 'preset', ref: 'bottts-1' },
        outfit: { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' },
      },
    });
    userId = res.json<UserDto>().id;
  });
  afterAll(() => app.close());
  beforeEach(() => ids.mockReset());

  const mkRoom = (name: string) =>
    app.inject({ method: 'POST', url: '/api/rooms', headers: { 'x-user-id': userId }, payload: { name } });

  it('retries with a fresh id when the generated one is taken', async () => {
    ids.mockReturnValueOnce('aaaaaa').mockReturnValueOnce('aaaaaa').mockReturnValueOnce('bbbbbb');
    expect((await mkRoom('Первая')).statusCode).toBe(201);
    const second = await mkRoom('Вторая');
    expect(second.statusCode).toBe(201);
    expect(second.json<RoomDto>().id).toBe('bbbbbb');
    const first = await app.inject({ method: 'GET', url: '/api/rooms/aaaaaa' });
    expect(first.json<RoomDto>().name).toBe('Первая');
  });

  it('gives up after 5 collisions', async () => {
    ids.mockReturnValue('cccccc');
    expect((await mkRoom('Первая')).statusCode).toBe(201);
    ids.mockClear();
    const res = await mkRoom('Вторая');
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'internal' });
    expect(ids).toHaveBeenCalledTimes(5);
  });

  it('does not retry errors other than a taken id', async () => {
    // A NUL byte is rejected by Postgres with an error that is not a unique violation.
    ids.mockReturnValue('bad\u0000id');
    expect((await mkRoom('Любая')).statusCode).toBe(500);
    expect(ids).toHaveBeenCalledTimes(1);
  });
});

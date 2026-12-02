import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { BanBody, SetAdminBody } from '@campfire/shared';
import { requireUserId, type Moderator } from '../app';
import { rooms } from '../db/schema';
import { HttpError } from '../errors';
import { ROOM_ID_RE } from './rooms';

const NO_ROOM = 'Комната не найдена';

/** Resolves the caller and requires them to be the room admin: 404 no room, 403 not admin. */
export async function requireRoomAdmin(req: FastifyRequest, roomId: string): Promise<string> {
  const userId = await requireUserId(req);
  if (!ROOM_ID_RE.test(roomId)) throw new HttpError(404, NO_ROOM);
  const [row] = await req.server.deps.db
    .select({ adminId: rooms.adminId })
    .from(rooms)
    .where(eq(rooms.id, roomId))
    .limit(1);
  if (!row) throw new HttpError(404, NO_ROOM);
  if (row.adminId !== userId) throw new HttpError(403, 'Только админ комнаты');
  return userId;
}

export function assertNotBanned(moderator: Moderator, roomId: string, userId: string): void {
  if (moderator.bannedUntil(roomId, userId) !== null) throw new HttpError(403, 'Вы удалены из комнаты');
}

export async function adminRoutes(api: FastifyInstance): Promise<void> {
  const { db, broadcaster, moderator } = api.deps;

  api.post<{ Params: { id: string } }>('/rooms/:id/admin', async (req, reply) => {
    const callerId = await requireRoomAdmin(req, req.params.id);
    const { userId } = SetAdminBody.parse(req.body);
    if (userId === callerId || !moderator.isOnline(req.params.id, userId)) {
      throw new HttpError(400, 'Нельзя передать роль этому участнику');
    }
    // Compare-and-swap: a concurrent transfer by the same caller loses.
    const swapped = await db
      .update(rooms)
      .set({ adminId: userId })
      .where(and(eq(rooms.id, req.params.id), eq(rooms.adminId, callerId)))
      .returning({ id: rooms.id });
    if (swapped.length === 0) throw new HttpError(409, 'Админ уже сменился');
    broadcaster.broadcast(req.params.id, { t: 'admin_changed', adminId: userId });
    moderator.setAdmin(req.params.id, userId);
    return reply.status(204).send();
  });

  api.post<{ Params: { id: string } }>('/rooms/:id/bans', async (req, reply) => {
    const callerId = await requireRoomAdmin(req, req.params.id);
    const { userId } = BanBody.parse(req.body);
    if (userId === callerId) throw new HttpError(400, 'Нельзя забанить себя');
    const ban = moderator.ban(req.params.id, userId);
    if (!ban) throw new HttpError(404, 'Участник не найден');
    return reply.status(201).send(ban);
  });

  api.delete<{ Params: { id: string; userId: string } }>('/rooms/:id/bans/:userId', async (req, reply) => {
    await requireRoomAdmin(req, req.params.id);
    if (!moderator.unban(req.params.id, req.params.userId)) throw new HttpError(404, 'Бан не найден');
    return reply.status(204).send();
  });
}

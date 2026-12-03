import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { BanBody, ROOM_ID_RE, SetAdminBody } from '@campfire/shared';
import { requireUserId, type Moderator } from '../app';
import { roomAdmins, rooms } from '../db/schema';
import type { Db } from '../db/client';
import { HttpError } from '../errors';

const NO_ROOM = 'Комната не найдена';

/** Resolves the caller and requires them to be one of the room admins: 404 no room, 403 not admin. */
export async function requireRoomAdmin(req: FastifyRequest, roomId: string): Promise<string> {
  const userId = await requireUserId(req);
  if (!ROOM_ID_RE.test(roomId)) throw new HttpError(404, NO_ROOM);
  const { db } = req.server.deps;
  const [row] = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, roomId)).limit(1);
  if (!row) throw new HttpError(404, NO_ROOM);
  if (!(await isRoomAdmin(db, roomId, userId))) throw new HttpError(403, 'Только админ комнаты');
  return userId;
}

export async function isRoomAdmin(db: Db, roomId: string, userId: string): Promise<boolean> {
  const [admin] = await db
    .select({ userId: roomAdmins.userId })
    .from(roomAdmins)
    .where(and(eq(roomAdmins.roomId, roomId), eq(roomAdmins.userId, userId)))
    .limit(1);
  return !!admin;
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
      throw new HttpError(400, 'Нельзя выдать права этому участнику');
    }
    // Idempotent: granting rights someone already has changes nothing.
    await db.insert(roomAdmins).values({ roomId: req.params.id, userId }).onConflictDoNothing();
    moderator.addAdmin(req.params.id, userId);
    const adminIds = moderator.adminsOf(req.params.id);
    if (adminIds) broadcaster.broadcast(req.params.id, { t: 'admins_changed', adminIds });
    return reply.status(204).send();
  });

  api.post<{ Params: { id: string } }>('/rooms/:id/bans', async (req, reply) => {
    const callerId = await requireRoomAdmin(req, req.params.id);
    const { userId } = BanBody.parse(req.body);
    if (userId === callerId) throw new HttpError(400, 'Нельзя забанить себя');
    // Admins are never banned: a banned admin could still unban themselves over HTTP.
    if (moderator.isAdmin(req.params.id, userId)) throw new HttpError(400, 'Нельзя удалить админа');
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

import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { CreateUserBody, UpdateUserBody, type UserDto } from '@campfire/shared';
import { requireUserId } from '../app';
import { users } from '../db/schema';
import { HttpError } from '../errors';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type UserRow = typeof users.$inferSelect;

export const toUserDto = (row: UserRow): UserDto => ({
  id: row.id,
  name: row.name,
  avatar: { kind: row.avatarKind, ref: row.avatarRef },
  outfit: row.outfit,
});

export async function userRoutes(api: FastifyInstance): Promise<void> {
  const { db } = api.deps;

  api.post('/users', async (req, reply) => {
    const body = CreateUserBody.parse(req.body);
    const [row] = await db
      .insert(users)
      .values({
        id: randomUUID(),
        name: body.name,
        avatarKind: body.avatar.kind,
        avatarRef: body.avatar.ref,
        outfit: body.outfit,
      })
      .returning();
    return reply.status(201).send(toUserDto(row!));
  });

  api.get<{ Params: { id: string } }>('/users/:id', async (req) => {
    const { id } = req.params;
    if (!UUID_RE.test(id)) throw new HttpError(404, 'Пользователь не найден');
    const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!row) throw new HttpError(404, 'Пользователь не найден');
    return toUserDto(row);
  });

  api.patch<{ Params: { id: string } }>('/users/:id', async (req) => {
    const callerId = await requireUserId(req);
    const { id } = req.params;
    if (callerId !== id) throw new HttpError(403, 'Нельзя менять чужой профиль');
    const body = UpdateUserBody.parse(req.body);
    const [row] = await db
      .update(users)
      .set({
        ...(body.name !== undefined && { name: body.name }),
        ...(body.avatar !== undefined && { avatarKind: body.avatar.kind, avatarRef: body.avatar.ref }),
        ...(body.outfit !== undefined && { outfit: body.outfit }),
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning();
    const dto = toUserDto(row!);
    api.deps.onUserUpdated?.(dto);
    return dto;
  });
}

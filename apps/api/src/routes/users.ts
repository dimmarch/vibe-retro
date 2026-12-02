import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { CreateUserBody, UpdateUserBody, type UserDto } from '@campfire/shared';
import { requireUserId } from '../app';
import { users } from '../db/schema';
import { HttpError } from '../errors';
import { needsPublish, publishUpload } from '../services/gallery';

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
  const { uploadsDir } = api.deps.config;

  api.post('/users', async (req, reply) => {
    const body = CreateUserBody.parse(req.body);
    const { avatar } = body;
    // Checked before any write: a missing photo must not leave a user behind. The photo row needs the user (FK),
    // so both are inserted in one transaction.
    if (avatar.kind === 'upload') await needsPublish(db, uploadsDir, avatar.ref);
    const row = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({ id: randomUUID(), name: body.name, avatarKind: avatar.kind, avatarRef: avatar.ref, outfit: body.outfit })
        .returning();
      if (avatar.kind === 'upload') await publishUpload(tx, uploadsDir, avatar.ref, created!.id);
      return created!;
    });
    return reply.status(201).send(toUserDto(row));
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
    const { avatar } = body;
    const row = await db.transaction(async (tx) => {
      if (avatar?.kind === 'upload') await publishUpload(tx, uploadsDir, avatar.ref, id);
      const [updated] = await tx
        .update(users)
        .set({
          ...(body.name !== undefined && { name: body.name }),
          ...(avatar !== undefined && { avatarKind: avatar.kind, avatarRef: avatar.ref }),
          ...(body.outfit !== undefined && { outfit: body.outfit }),
          updatedAt: new Date(),
        })
        .where(eq(users.id, id))
        .returning();
      return updated!;
    });
    const dto = toUserDto(row);
    api.deps.onUserUpdated?.(dto);
    return dto;
  });
}

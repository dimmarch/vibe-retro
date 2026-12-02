import type { FastifyInstance } from 'fastify';
import { and, desc, eq, sql } from 'drizzle-orm';
import { CreateRoomBody, ROOM_ID_RE, type RecentRoomDto, type RoomDto, type RoomSettings } from '@campfire/shared';
import { requireUserId } from '../app';
import { roomAdmins, roomVisits, rooms, users } from '../db/schema';
import { HttpError } from '../errors';
import { newRoomId } from '../services/ids';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RECENT_LIMIT = 10;
const CREATE_ATTEMPTS = 5;

const isUniqueViolation = (err: unknown): boolean => {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
};

export const toRoomSettings = (row: typeof rooms.$inferSelect): RoomSettings => ({
  pinsPerUser: row.pinsPerUser,
  maxVotesPerCard: row.maxVotesPerCard,
  oneVotePerCard: row.oneVotePerCard,
});

export const toRoomDto = (row: typeof rooms.$inferSelect): RoomDto => ({
  id: row.id,
  name: row.name,
  voting: row.voting,
  sortByVotes: row.sortByVotes,
  settings: toRoomSettings(row),
  createdAt: row.createdAt.toISOString(),
});

export async function roomRoutes(api: FastifyInstance): Promise<void> {
  const { db } = api.deps;

  const upsertVisit = (userId: string, roomId: string) =>
    db
      .insert(roomVisits)
      .values({ userId, roomId, lastVisitedAt: new Date() })
      .onConflictDoUpdate({
        target: [roomVisits.userId, roomVisits.roomId],
        set: { lastVisitedAt: new Date() },
      });

  api.post('/rooms', async (req, reply) => {
    const userId = await requireUserId(req);
    const body = CreateRoomBody.parse(req.body);
    const create = () =>
      db.transaction(async (tx) => {
        const [created] = await tx.insert(rooms).values({ id: newRoomId(), name: body.name, createdBy: userId, adminId: userId, ...body.settings }).returning();
        await tx.insert(roomAdmins).values({ roomId: created!.id, userId });
        return created;
      });
    // Short ids collide rarely; a collision aborts the transaction, so each attempt opens a new one.
    let row: Awaited<ReturnType<typeof create>>;
    for (let attempt = 1; ; attempt++) {
      try {
        row = await create();
        break;
      } catch (err) {
        if (attempt >= CREATE_ATTEMPTS || !isUniqueViolation(err)) throw err;
      }
    }
    await upsertVisit(userId, row!.id);
    return reply.status(201).send(toRoomDto(row!));
  });

  api.get<{ Params: { id: string } }>('/rooms/:id', async (req) => {
    const { id } = req.params;
    if (!ROOM_ID_RE.test(id)) throw new HttpError(404, 'Комната не найдена');
    const [row] = await db.select().from(rooms).where(eq(rooms.id, id)).limit(1);
    if (!row) throw new HttpError(404, 'Комната не найдена');
    const header = req.headers['x-user-id'];
    const userId = Array.isArray(header) ? header[0] : header;
    if (userId && UUID_RE.test(userId)) {
      const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
      if (u) await upsertVisit(userId, id);
    }
    return toRoomDto(row);
  });

  api.get<{ Params: { id: string } }>('/users/:id/recent-rooms', async (req): Promise<RecentRoomDto[]> => {
    const { id } = req.params;
    if (!UUID_RE.test(id)) throw new HttpError(404, 'Пользователь не найден');
    const rows = await db
      .select({ room: rooms, lastVisitedAt: roomVisits.lastVisitedAt })
      .from(roomVisits)
      .innerJoin(rooms, eq(rooms.id, roomVisits.roomId))
      // Rooms from before the short-id format can no longer be opened; don't offer them.
      .where(and(eq(roomVisits.userId, id), sql`${rooms.id} ~ ${ROOM_ID_RE.source}`))
      .orderBy(desc(roomVisits.lastVisitedAt))
      .limit(RECENT_LIMIT);
    return rows.map((r) => ({ ...toRoomDto(r.room), lastVisitedAt: r.lastVisitedAt.toISOString() }));
  });
}

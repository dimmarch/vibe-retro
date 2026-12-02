import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { RoomDto } from '@campfire/shared';
import { rooms } from '../db/schema';
import { HttpError } from '../errors';
import { listRoomCards } from '../services/cards';
import { contentDisposition, formatIsoDate, renderHtml, renderMarkdown } from '../services/export';
import { ROOM_ID_RE } from './rooms';

const FORMATS = {
  md: { ext: 'md', type: 'text/markdown; charset=utf-8', render: renderMarkdown },
  html: { ext: 'html', type: 'text/html; charset=utf-8', render: renderHtml },
} as const;

export async function exportRoutes(api: FastifyInstance): Promise<void> {
  const { db } = api.deps;

  api.get<{ Params: { id: string }; Querystring: { format?: string; tz?: string } }>(
    '/rooms/:id/export',
    async (req, reply) => {
      const { id } = req.params;
      if (!ROOM_ID_RE.test(id)) throw new HttpError(404, 'Комната не найдена');
      const { format, tz = 'UTC' } = req.query;
      if (format !== 'md' && format !== 'html') throw new HttpError(400, 'Неверный формат экспорта');
      const [row] = await db.select().from(rooms).where(eq(rooms.id, id)).limit(1);
      if (!row) throw new HttpError(404, 'Комната не найдена');
      const room: RoomDto = { id: row.id, name: row.name, adminId: row.adminId, voting: row.voting, sortByVotes: row.sortByVotes, createdAt: row.createdAt.toISOString() };
      const cards = await listRoomCards(db, id);
      const exportedAt = new Date();
      const f = FORMATS[format];
      return reply
        .header('content-type', f.type)
        .header('content-disposition', contentDisposition(room.name, formatIsoDate(exportedAt, tz), f.ext))
        .send(f.render({ room, cards, exportedAt, tz }));
    },
  );
}

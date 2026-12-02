import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, isNull } from 'drizzle-orm';
import multipart from '@fastify/multipart';
import { requireUserId } from '../app';
import { photos } from '../db/schema';
import type { GalleryPhotoDto } from '@campfire/shared';
import { HttpError } from '../errors';
import { UPLOAD_REF_RE } from '../services/gallery';
import { processPhoto } from '../services/photo';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

export async function photoRoutes(api: FastifyInstance): Promise<void> {
  const { uploadsDir, maxUploadMb, photoSize } = api.deps.config;
  const tooLarge = () => new HttpError(413, `Файл больше ${maxUploadMb} МБ`);

  await api.register(multipart, { limits: { fileSize: maxUploadMb * 1024 * 1024, files: 1 } });

  api.post('/uploads/photo', async (req, reply) => {
    let file;
    try {
      file = await req.file();
    } catch (err) {
      if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') throw tooLarge();
      throw new HttpError(400, 'Ожидается multipart-запрос с полем file');
    }
    if (!file || file.fieldname !== 'file') throw new HttpError(400, 'Файл не передан');
    if (!ALLOWED_MIME.has(file.mimetype)) throw new HttpError(400, 'Допустимы только jpeg, png и webp');

    let buf: Buffer;
    try {
      buf = await file.toBuffer();
    } catch (err) {
      if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') throw tooLarge();
      throw err;
    }
    if (file.file.truncated) throw tooLarge();

    const out = await processPhoto(buf, photoSize);
    const ref = `${randomUUID()}.webp`;
    await fs.mkdir(uploadsDir, { recursive: true });
    await fs.writeFile(path.join(uploadsDir, ref), out);
    return reply.status(201).send({ ref });
  });

  api.get('/photos', async (req) => {
    const header = req.headers['x-user-id'];
    const raw = Array.isArray(header) ? header[0] : header;
    const callerId = raw && UUID_RE.test(raw) ? raw.toLowerCase() : null;
    const rows = await api.deps.db
      .select({ ref: photos.ref, authorId: photos.authorId })
      .from(photos)
      .where(isNull(photos.deletedAt))
      .orderBy(desc(photos.createdAt), desc(photos.ref));
    // Author ids never leave the server: a user id is the login credential.
    const list: GalleryPhotoDto[] = rows.map((r) => ({ ref: r.ref, mine: r.authorId === callerId }));
    return { photos: list };
  });

  api.delete<{ Params: { ref: string } }>('/photos/:ref', async (req, reply) => {
    const userId = await requireUserId(req);
    const { db } = api.deps;
    const [row] = await db.select().from(photos).where(eq(photos.ref, req.params.ref)).limit(1);
    if (!row || row.deletedAt) throw new HttpError(404, 'Фото не найдено');
    if (row.authorId !== userId) throw new HttpError(403, 'Нельзя удалить чужое фото');
    await db
      .update(photos)
      .set({ deletedAt: new Date() })
      .where(and(eq(photos.ref, row.ref), isNull(photos.deletedAt)));
    return reply.status(204).send();
  });

  api.get<{ Params: { ref: string } }>('/photos/:ref', async (req, reply) => {
    const { ref } = req.params;
    if (!UPLOAD_REF_RE.test(ref)) throw new HttpError(404, 'Фото не найдено');
    let data: Buffer;
    try {
      data = await fs.readFile(path.join(uploadsDir, ref));
    } catch {
      throw new HttpError(404, 'Фото не найдено');
    }
    return reply
      .header('Content-Type', 'image/webp')
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .send(data);
  });
}

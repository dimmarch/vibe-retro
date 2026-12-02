import fs from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { photos } from '../db/schema';
import { HttpError } from '../errors';

/** Shape of a ref issued by POST /uploads/photo. */
export const UPLOAD_REF_RE = /^[0-9a-f-]{36}\.webp$/;

const notFound = () => new HttpError(400, 'Фото не найдено');

/**
 * Whether `ref` still has to be added to the gallery. A ref already there (even deleted) needs nothing and is not
 * checked against the disk; an unknown one must have its file in `uploadsDir`, else 400 «Фото не найдено».
 */
export async function needsPublish(db: Db, uploadsDir: string, ref: string): Promise<boolean> {
  const [row] = await db.select({ ref: photos.ref }).from(photos).where(eq(photos.ref, ref)).limit(1);
  if (row) return false;
  if (!UPLOAD_REF_RE.test(ref)) throw notFound();
  try {
    await fs.access(path.join(uploadsDir, ref));
  } catch {
    throw notFound();
  }
  return true;
}

/**
 * Adds an uploaded photo to the shared gallery, authored by `authorId`. A photo already in the gallery keeps its
 * author and `deletedAt`: saving someone else's photo, or re-saving a removed one, changes nothing.
 */
export async function publishUpload(db: Db, uploadsDir: string, ref: string, authorId: string): Promise<void> {
  if (!(await needsPublish(db, uploadsDir, ref))) return;
  await db.insert(photos).values({ ref, authorId }).onConflictDoNothing();
}

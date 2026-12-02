import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../errors';

/** Old DiceBear preset ids still stored on users: each now shows a pixel face (fun-emoji-1 → human-1 … big-smile-5 → human-20). */
export const LEGACY_PRESETS: Readonly<Record<string, string>> = Object.fromEntries(
  ['fun-emoji', 'bottts', 'thumbs', 'big-smile']
    .flatMap((style) => [1, 2, 3, 4, 5].map((i) => `${style}-${i}`))
    .map((old, i) => [old, `human-${i + 1}`]),
);

const Query = z.object({ count: z.coerce.number().int().min(1).max(20).default(5) });

export async function presetRoutes(api: FastifyInstance): Promise<void> {
  const { presetsDir } = api.deps.config;

  const listIds = async (): Promise<string[]> => {
    const files = await fs.readdir(presetsDir).catch(() => [] as string[]);
    return files.filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4));
  };

  api.get('/presets/photos', async (req) => {
    const { count } = Query.parse(req.query);
    const ids = await listIds();
    // Partial Fisher-Yates: `count` distinct random ids.
    for (let i = 0; i < Math.min(count, ids.length); i++) {
      const j = i + Math.floor(Math.random() * (ids.length - i));
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    }
    return { ids: ids.slice(0, count) };
  });

  api.get<{ Params: { id: string } }>('/presets/photos/:id', async (req, reply) => {
    const id = LEGACY_PRESETS[req.params.id] ?? req.params.id;
    if (!(await listIds()).includes(id)) throw new HttpError(404, 'Аватар не найден');
    const data = await fs.readFile(path.join(presetsDir, `${id}.png`));
    return reply.header('Content-Type', 'image/png').header('Cache-Control', 'public, max-age=86400').send(data);
  });
}

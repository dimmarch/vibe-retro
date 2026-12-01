import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../errors';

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
    const { id } = req.params;
    if (!(await listIds()).includes(id)) throw new HttpError(404, 'Аватар не найден');
    const data = await fs.readFile(path.join(presetsDir, `${id}.png`));
    return reply.header('Content-Type', 'image/png').header('Cache-Control', 'public, max-age=86400').send(data);
  });
}

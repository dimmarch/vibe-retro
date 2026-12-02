import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { HttpError } from '../errors';

/** Old DiceBear preset ids still stored on users: each now shows a pixel face (fun-emoji-1 → human-1 … big-smile-5 → human-20). */
export const LEGACY_PRESETS: Readonly<Record<string, string>> = Object.fromEntries(
  ['fun-emoji', 'bottts', 'thumbs', 'big-smile']
    .flatMap((style) => [1, 2, 3, 4, 5].map((i) => `${style}-${i}`))
    .map((old, i) => [old, `human-${i + 1}`]),
);

const HUMAN = /^human-(\d+)$/;

/** `human-N` by ascending N first, then everything else alphabetically. */
const compareIds = (a: string, b: string): number => {
  const ha = HUMAN.exec(a);
  const hb = HUMAN.exec(b);
  if (ha && hb) return Number(ha[1]) - Number(hb[1]);
  if (ha) return -1;
  if (hb) return 1;
  return a.localeCompare(b);
};

export async function presetRoutes(api: FastifyInstance): Promise<void> {
  const { presetsDir } = api.deps.config;

  const listIds = async (): Promise<string[]> => {
    const files = await fs.readdir(presetsDir).catch(() => [] as string[]);
    return files.filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4));
  };

  api.get('/presets/photos', async () => ({ ids: (await listIds()).sort(compareIds) }));

  api.get<{ Params: { id: string } }>('/presets/photos/:id', async (req, reply) => {
    const id = LEGACY_PRESETS[req.params.id] ?? req.params.id;
    if (!(await listIds()).includes(id)) throw new HttpError(404, 'Аватар не найден');
    const data = await fs.readFile(path.join(presetsDir, `${id}.png`));
    return reply.header('Content-Type', 'image/png').header('Cache-Control', 'public, max-age=86400').send(data);
  });
}

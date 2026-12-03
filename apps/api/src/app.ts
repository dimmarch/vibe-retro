import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import { ZodError } from 'zod';
import { eq } from 'drizzle-orm';
import { USER_ID_HEADER, type BanDto, type ServerMessage, type UserDto } from '@campfire/shared';
import type { Config } from './config';
import type { Db } from './db/client';
import { users } from './db/schema';
import { HttpError } from './errors';
import { adminRoutes } from './routes/admin';
import { cardRoutes } from './routes/cards';
import { exportRoutes } from './routes/export';
import { photoRoutes } from './routes/photos';
import { presetRoutes } from './routes/presets';
import { roomRoutes } from './routes/rooms';
import { userRoutes } from './routes/users';
import { votingRoutes } from './routes/voting';

export interface Broadcaster {
  broadcast(roomId: string, msg: ServerMessage): void;
  /** Direct message to one user's connections in the room; a no-op if they are not connected. */
  sendToUser(roomId: string, userId: string, msg: ServerMessage): void;
}

export interface Moderator {
  /** Adds an admin to the cached set (no-op while the room is not loaded); a new admin gets the ban list. */
  addAdmin(roomId: string, userId: string): void;
  /** Cached admins of the room, in grant order; undefined until loaded. */
  adminsOf(roomId: string): string[] | undefined;
  isAdmin(roomId: string, userId: string): boolean;
  isOnline(roomId: string, userId: string): boolean;
  /** Online or within the grace period. */
  isPresent(roomId: string, userId: string): boolean;
  /** Null if the user is not present. */
  ban(roomId: string, userId: string): BanDto | null;
  unban(roomId: string, userId: string): boolean;
  /** Ms timestamp of an active ban only. */
  bannedUntil(roomId: string, userId: string): number | null;
  bans(roomId: string): BanDto[];
}

export type AppDeps = {
  config: Config;
  db: Db;
  broadcaster: Broadcaster;
  moderator: Moderator;
  onUserUpdated?: (user: UserDto) => void;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The caller id as sent by the client (unvalidated): `X-Campfire-User`, or legacy `X-User-Id`. */
export function headerUserId(req: FastifyRequest): string | undefined {
  const header = req.headers[USER_ID_HEADER.toLowerCase()] ?? req.headers['x-user-id'];
  return Array.isArray(header) ? header[0] : header;
}

export async function requireUserId(req: FastifyRequest): Promise<string> {
  const id = headerUserId(req);
  if (!id || !UUID_RE.test(id)) throw new HttpError(401, 'unauthorized');
  const rows = await req.server.deps.db.select({ id: users.id }).from(users).where(eq(users.id, id)).limit(1);
  if (rows.length === 0) throw new HttpError(401, 'unauthorized');
  return id;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: AppDeps;
  }
}

export type BuildAppOptions = { logger?: FastifyServerOptions['logger'] };

export async function buildApp(deps: AppDeps, opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false });
  app.decorate('deps', deps);

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: 'validation', details: err.issues });
    }
    if (err instanceof HttpError) {
      return reply.status(err.status).send({ error: err.message });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.status(status).send({ error: (err as Error).message });
    }
    app.log.error(err);
    return reply.status(500).send({ error: 'internal' });
  });

  await app.register(
    async (api) => {
      api.get('/health', async () => ({ ok: true }));
      await api.register(userRoutes);
      await api.register(photoRoutes);
      await api.register(presetRoutes);
      await api.register(roomRoutes);
      await api.register(cardRoutes);
      await api.register(adminRoutes);
      await api.register(votingRoutes);
      await api.register(exportRoutes);
    },
    { prefix: '/api' },
  );

  return app;
}

import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { asc, eq } from 'drizzle-orm';
import { WebSocket, WebSocketServer } from 'ws';
import { CLOSE_BANNED, ClientMessageSchema, EMPTY_INVENTORY, ROOM_ID_RE, type ServerMessage } from '@campfire/shared';
import type { Db } from '../db/client';
import { roomAdmins, roomVisits, rooms, users } from '../db/schema';
import { toRoomSettings } from '../routes/rooms';
import { toUserDto } from '../routes/users';
import { getPinsState } from '../services/pins';
import type { PresenceHub } from './hub';

const PING_INTERVAL_MS = 15_000;
const SHUTDOWN_CLOSE_TIMEOUT_MS = 1_000;
/** Client messages are tiny JSON objects; anything bigger is closed with 1009. */
const MAX_PAYLOAD_BYTES = 4096;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CLOSE_NOT_FOUND = 4404;
export const CLOSE_REPLACED = 4001;

/** Serves `/ws?room=&user=` on the app's HTTP server and bridges sockets to the hub. */
export function attachWs(app: FastifyInstance, hub: PresenceHub, db: Db): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });
  const alive = new WeakSet<WebSocket>();

  app.server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      alive.add(ws);
      ws.on('pong', () => alive.add(ws));
      ws.on('error', (err) => app.log.warn({ err }, 'ws error'));
      onConnection(ws, url.searchParams.get('room') ?? '', url.searchParams.get('user') ?? '').catch((err) => {
        app.log.error({ err }, 'ws connection setup failed');
        ws.close(1011);
      });
    });
  });

  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, PING_INTERVAL_MS);

  app.addHook('preClose', async () => {
    clearInterval(ping);
    await Promise.all(
      [...wss.clients].map(
        (ws) =>
          new Promise<void>((resolve) => {
            const timer = setTimeout(() => ws.terminate(), SHUTDOWN_CLOSE_TIMEOUT_MS);
            ws.once('close', () => {
              clearTimeout(timer);
              resolve();
            });
            ws.close(1001, 'server shutting down');
          }),
      ),
    );
    wss.close();
  });

  async function onConnection(ws: WebSocket, roomId: string, userId: string): Promise<void> {
    if (!ROOM_ID_RE.test(roomId) || !UUID_RE.test(userId)) {
      ws.close(CLOSE_NOT_FOUND, 'not found');
      return;
    }
    const [[roomRow], [userRow]] = await Promise.all([
      db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1),
      db.select().from(users).where(eq(users.id, userId)).limit(1),
    ]);
    if (!roomRow || !userRow) {
      ws.close(CLOSE_NOT_FOUND, 'not found');
      return;
    }
    const send = (msg: ServerMessage) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    };
    // Checked before the visit upsert (a banned user records no visit) and again after the awaits (a ban may land meanwhile).
    const rejectIfBanned = (): boolean => {
      const bannedUntil = hub.bannedUntil(roomId, userId);
      if (bannedUntil === null) return false;
      ws.close(CLOSE_BANNED, 'banned:' + new Date(bannedUntil).toISOString());
      return true;
    };
    if (rejectIfBanned()) return;
    await db
      .insert(roomVisits)
      .values({ userId, roomId, lastVisitedAt: new Date() })
      .onConflictDoUpdate({ target: [roomVisits.userId, roomVisits.roomId], set: { lastVisitedAt: new Date() } });
    // The client may have gone away while we were querying.
    if (ws.readyState !== WebSocket.OPEN) return;
    if (rejectIfBanned()) return;
    // Fetched before join: join → addConn → welcome → listener registration must stay synchronous.
    const [{ pins, myVotes }, adminRows] = await Promise.all([
      getPinsState(db, roomId, userId),
      db
        .select({ userId: roomAdmins.userId })
        .from(roomAdmins)
        .where(eq(roomAdmins.roomId, roomId))
        .orderBy(asc(roomAdmins.createdAt), asc(roomAdmins.userId)),
    ]);
    if (ws.readyState !== WebSocket.OPEN) return;
    if (rejectIfBanned()) return;

    // Once the hub knows the admins it is the truth: a grant may have committed since adminRows were read.
    hub.loadAdmins(roomId, adminRows.map((r) => r.userId));
    const adminIds = hub.adminsOf(roomId)!;
    const presence = hub.room(roomId);
    const connId = randomUUID();
    const { participant, isNew, replacedConnId } = presence.join(toUserDto(userRow), connId);

    if (replacedConnId) {
      const old = hub.getConn(roomId, replacedConnId);
      old?.send({ t: 'replaced' });
      old?.close(CLOSE_REPLACED);
      hub.removeConn(roomId, replacedConnId);
    }
    hub.addConn(roomId, { connId, userId, send, close: (code, reason) => ws.close(code, reason) });

    send({
      t: 'welcome',
      self: participant,
      adminIds,
      bans: adminIds.includes(userId) ? hub.bans(roomId) : [],
      voting: roomRow.voting,
      sortByVotes: roomRow.sortByVotes,
      pins,
      myVotes,
      settings: toRoomSettings(roomRow),
      inventory: presence.inventory(userId) ?? EMPTY_INVENTORY,
      fire: presence.fire(),
      ...presence.snapshot(),
    });
    // participant_joined is an upsert on the client: on a rejoin within grace it flips the user back online.
    hub.broadcastOthers(roomId, userId, { t: 'participant_joined', participant });
    if (isNew && participant.seatId) {
      hub.broadcastOthers(roomId, userId, { t: 'seat_changed', seatId: participant.seatId, userId });
    }

    ws.on('message', (data, isBinary) => {
      // A socket replaced by a newer tab may still deliver in-flight messages while it closes.
      if (!hub.getConn(roomId, connId)) return;
      if (isBinary) return;
      let raw: unknown;
      try {
        raw = JSON.parse(String(data));
      } catch {
        return;
      }
      const parsed = ClientMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const msg = parsed.data;
      switch (msg.t) {
        case 'transform':
          presence.setTransform(userId, msg.pos, msg.yaw, msg.pitch, msg.held ?? null);
          break;
        case 'take': {
          presence.take(userId, msg.item);
          send({ t: 'inventory', inventory: presence.inventory(userId) ?? EMPTY_INVENTORY });
          break;
        }
        case 'sip': {
          const inv = presence.sip(userId);
          send({ t: 'inventory', inventory: inv ?? presence.inventory(userId) ?? EMPTY_INVENTORY });
          if (inv) hub.broadcastOthers(roomId, userId, { t: 'sip', userId });
          break;
        }
        case 'feed_fire': {
          const res = presence.feedFire(userId);
          send({ t: 'inventory', inventory: res?.inventory ?? presence.inventory(userId) ?? EMPTY_INVENTORY });
          if (res) hub.broadcast(roomId, { t: 'fire', fire: res.fire, flare: true });
          break;
        }
        case 'roast': {
          const roast = presence.roast(userId);
          if (roast) hub.broadcast(roomId, { t: 'roast', userId, roast, anim: true });
          break;
        }
        case 'sit': {
          const prev = presence.snapshot().participants.find((p) => p.user.id === userId)?.seatId ?? null;
          const res = presence.sit(userId, msg.seatId);
          if (!res.ok) {
            send({ t: 'sit_rejected', seatId: msg.seatId, reason: res.reason });
            break;
          }
          if (prev && prev !== msg.seatId) hub.broadcast(roomId, { t: 'seat_changed', seatId: prev, userId: null });
          hub.broadcast(roomId, { t: 'seat_changed', seatId: msg.seatId, userId });
          break;
        }
        case 'sit_auto': {
          const res = presence.sitAuto(userId);
          if (res.ok) {
            if (res.changed) hub.broadcast(roomId, { t: 'seat_changed', seatId: res.seatId, userId });
          } else if (res.reason === 'full') {
            send({ t: 'sit_rejected', reason: 'full' });
          }
          break;
        }
        case 'stand': {
          const freed = presence.stand(userId);
          if (freed) hub.broadcast(roomId, { t: 'seat_changed', seatId: freed, userId: null });
          break;
        }
      }
    });

    ws.on('close', () => {
      hub.removeConn(roomId, connId);
      // Null when a newer socket already took over this participant: nothing changed for the others.
      const offline = presence.disconnect(userId, connId);
      if (offline) hub.broadcastOthers(roomId, userId, { t: 'participant_joined', participant: offline });
    });
  }
}

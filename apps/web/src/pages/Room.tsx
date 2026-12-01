import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RoomDto } from '@campfire/shared';
import { api } from '../api/client';
import { usePointerLockSync } from '../input/pointerLock';
import { RoomSession } from '../net/session';
import { LocalPlayer, type LocalSelf } from '../scene/LocalPlayer';
import { RemotePlayers } from '../scene/RemotePlayers';
import { SceneCanvas } from '../scene/SceneCanvas';
import { BoardCards } from '../scene/BoardCards';
import { World } from '../scene/World';
import { useIdentity } from '../state/identity';
import { nearestFreeSeat, useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { BoardOverlay } from '../ui/BoardOverlay';
import { Button } from '../ui/Button';
import { CardModal } from '../ui/CardModal';
import { ControlsHint } from '../ui/ControlsHint';
import { Hud } from '../ui/Hud';
import { IntroModal } from '../ui/IntroModal';
import { Panel } from '../ui/Panel';

/** Pause before reconnecting when a 4404 turned out to be transient (room and user both still exist). */
const NOT_FOUND_RECONNECT_MS = 1000;

const wsUrl = (roomId: string, userId: string) => {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const q = new URLSearchParams({ room: roomId, user: userId });
  return `${proto}://${window.location.host}/ws?${q}`;
};

/**
 * Realtime presence for a ready user (see RoomSession for what happens on each welcome).
 * The local seat changes only when the server confirms it (`seat_changed`).
 */
function useRealtime(room: RoomDto, userId: string | null, onRoomGone: () => void) {
  const session = useRef<RoomSession | null>(null);
  const localPos = useRef<[number, number] | null>(null);
  const [nearSeatId, setNearSeatId] = useState<string | null>(null);
  const seats = useRoom((s) => s.seats);
  const self = useRoom((s) => (s.selfId ? s.participants[s.selfId] : undefined));

  useEffect(() => {
    if (!userId) return;
    const s = new RoomSession({ url: wsUrl(room.id, userId), roomId: room.id, listCards: api.listCards });
    session.current = s;
    s.start();
    return () => {
      s.stop();
      session.current = null;
    };
  }, [room.id, userId]);

  // The HUD "Сесть" button needs the nearest free seat; recompute when we move or seats change.
  const refreshNearSeat = useCallback(() => {
    const pos = localPos.current;
    setNearSeatId(pos ? nearestFreeSeat(pos, useRoom.getState().seats) : null);
  }, []);
  useEffect(refreshNearSeat, [seats, refreshNearSeat]);

  const onTransform = useCallback(
    (pos: [number, number], yaw: number, pitch: number) => {
      localPos.current = pos;
      refreshNearSeat();
      session.current?.transform(pos, yaw, pitch);
    },
    [refreshNearSeat],
  );
  const onSit = useCallback((seatId: string) => session.current?.sit(seatId), []);
  const onStand = useCallback(() => session.current?.stand(), []);
  const onReconnect = useCallback(() => session.current?.reconnect(), []);

  // Close 4404 mid-session: the room or our user disappeared. Re-check both: a missing room → "not found"
  // screen; a missing user → identity goes anonymous (the session stops, the intro opens); else reconnect.
  const notFound = useRoom((s) => s.connection === 'not_found');
  useEffect(() => {
    if (!notFound) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void Promise.all([api.getRoom(room.id).catch(() => undefined), useIdentity.getState().load()]).then(([r]) => {
      if (!alive) return;
      if (r === null) onRoomGone();
      else if (useIdentity.getState().status === 'ready') timer = setTimeout(onReconnect, NOT_FOUND_RECONNECT_MS);
    });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [notFound, room.id, onRoomGone, onReconnect]);

  const localSelf = useMemo<LocalSelf | null>(
    () => (self ? { seatId: self.seatId, pos: self.pos, yaw: self.yaw, pitch: self.pitch } : null),
    // Only the seat matters after mount: LocalPlayer owns its pose and reads pos/yaw/pitch once.
    [self?.user.id, self?.seatId],
  );

  return { localSelf, seats, nearSeatId, onTransform, onSit, onStand, onReconnect };
}

function RoomScene({ room, onRoomGone }: { room: RoomDto; onRoomGone(): void }) {
  const status = useIdentity((s) => s.status);
  const userId = useIdentity((s) => s.userId);
  const modal = useUi((s) => s.modal);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const ready = status === 'ready';
  const { lockFailed } = usePointerLockSync(ready ? canvas : null);
  const rt = useRealtime(room, ready ? userId : null, onRoomGone);

  useEffect(() => {
    useRoom.getState().setRoom(room);
    return () => useRoom.getState().reset();
  }, [room]);
  useEffect(() => {
    if (status === 'anonymous') useUi.getState().openModal('intro');
  }, [status]);
  useEffect(() => () => useUi.getState().closeModal(), []);

  // IntroModal stores the user in useIdentity itself (and the server broadcasts user_updated on edit).
  const closeModal = useCallback(() => useUi.getState().closeModal(), []);

  return (
    <>
      <SceneCanvas onCanvas={setCanvas}>
        <World idle={!ready} boardContent={ready ? <BoardCards /> : undefined} />
        {ready && rt.localSelf && (
          <LocalPlayer
            self={rt.localSelf}
            seats={rt.seats}
            onSit={rt.onSit}
            onStand={rt.onStand}
            onTransform={rt.onTransform}
          />
        )}
        {ready && <RemotePlayers />}
      </SceneCanvas>
      {ready ? (
        <Hud nearSeatId={rt.nearSeatId} onSit={rt.onSit} onStand={rt.onStand} onReconnect={rt.onReconnect} />
      ) : (
        <main className="room-overlay">
          <Panel className="room-title">
            <h1>{room.name}</h1>
          </Panel>
        </main>
      )}
      {ready && <ControlsHint lockFailed={lockFailed} />}
      <IntroModal
        open={modal === 'intro'}
        mode={ready ? 'edit' : 'create'}
        onDone={closeModal}
        onClose={ready ? closeModal : undefined}
      />
      {ready && <CardModal />}
      {ready && <BoardOverlay />}
    </>
  );
}

export function Room() {
  const { roomId = '' } = useParams();
  // undefined = loading, null = 404, 'error' = anything else (offer a retry).
  const [room, setRoom] = useState<RoomDto | null | 'error' | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const onRoomGone = useCallback(() => setRoom(null), []);

  useEffect(() => {
    let alive = true;
    setRoom(undefined);
    api
      .getRoom(roomId)
      .then((r) => alive && setRoom(r))
      .catch(() => alive && setRoom('error'));
    return () => {
      alive = false;
    };
  }, [roomId, attempt]);

  if (room && room !== 'error') return <RoomScene room={room} onRoomGone={onRoomGone} />;

  return (
    <main className="screen night">
      <Panel className="menu">
        {room === undefined && <p>Загрузка…</p>}
        {room === null && (
          <>
            <h1>Комната не найдена</h1>
            <Link to="/">
              <Button>На главную</Button>
            </Link>
          </>
        )}
        {room === 'error' && (
          <>
            <h1>Не удалось загрузить комнату</h1>
            <div className="row">
              <Button onClick={() => setAttempt((n) => n + 1)}>Повторить</Button>
              <Link to="/">
                <Button>На главную</Button>
              </Link>
            </div>
          </>
        )}
      </Panel>
    </main>
  );
}

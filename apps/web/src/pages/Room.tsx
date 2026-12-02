import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { Held, RoomDto } from '@campfire/shared';
import { api } from '../api/client';
import { Ambience } from '../audio/Ambience';
import { usePointerLockSync } from '../input/pointerLock';
import { RoomSession } from '../net/session';
import { LocalPlayer, type LocalSelf } from '../scene/LocalPlayer';
import { HeldItem } from '../scene/HeldItem';
import { RemotePlayers } from '../scene/RemotePlayers';
import { SceneCanvas } from '../scene/SceneCanvas';
import { BoardCards } from '../scene/BoardCards';
import { World } from '../scene/World';
import { useIdentity } from '../state/identity';
import { useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { BoardOverlay } from '../ui/BoardOverlay';
import { Button } from '../ui/Button';
import { CardModal } from '../ui/CardModal';
import { Entrance } from '../ui/Entrance';
import { ControlsHint } from '../ui/ControlsHint';
import { Hud } from '../ui/Hud';
import { IntroModal } from '../ui/IntroModal';
import { RoomSettingsModal } from '../ui/RoomSettingsModal';
import { Panel } from '../ui/Panel';

/** Pause before reconnecting when a 4404 turned out to be transient (room and user both still exist). */
const NOT_FOUND_RECONNECT_MS = 1000;
/** The entrance gives up (shows the plain room and its HUD) if the socket's welcome has not come by then. */
export const ENTRANCE_MAX_WAIT_MS = 8000;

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

  const onTransform = useCallback((pos: [number, number], yaw: number, pitch: number, held: Held) => {
    session.current?.sendTransform(pos, yaw, pitch, held);
  }, []);
  const onSit = useCallback((seatId: string) => session.current?.sit(seatId), []);
  const onSitAuto = useCallback(() => session.current?.sitAuto(), []);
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

  return { localSelf, seats, onTransform, onSit, onSitAuto, onStand, onReconnect };
}

/**
 * The eye-opening entrance after creating a room on Home (router state `{ entrance: true }`).
 * Black until we are in the room (identity ready — after the intro for a new user — and the socket's
 * welcome received), then it plays once; the router state is cleared so a reload does not replay it.
 */
function useEntrance(ready: boolean) {
  const location = useLocation();
  const navigate = useNavigate();
  const [show, setShow] = useState(() => (location.state as { entrance?: unknown } | null)?.entrance === true);
  const [gaveUp, setGaveUp] = useState(false);
  const joined = useRoom((s) => s.selfId !== null);
  const active = show && ready && joined;

  // No welcome for too long (server down, connection errors): don't hold a black screen with no
  // feedback — drop the entrance so the room and its connection indicator show.
  useEffect(() => {
    if (!show || joined) return;
    const timer = setTimeout(() => {
      setShow(false);
      setGaveUp(true);
    }, ENTRANCE_MAX_WAIT_MS);
    return () => clearTimeout(timer);
  }, [show, joined]);

  // Clear the router state once, when the effect starts or is given up (navigate's identity changes
  // with the location it replaces), so a reload does not replay it.
  const cleared = useRef(false);
  useEffect(() => {
    if (!(active || gaveUp) || cleared.current) return;
    cleared.current = true;
    navigate(location.pathname, { replace: true, state: null });
  }, [active, gaveUp, navigate, location.pathname]);

  const onDone = useCallback(() => setShow(false), []);
  return { show, active, onDone };
}

function RoomScene({ room, onRoomGone }: { room: RoomDto; onRoomGone(): void }) {
  const status = useIdentity((s) => s.status);
  const userId = useIdentity((s) => s.userId);
  const modal = useUi((s) => s.modal);
  const soundOn = useUi((s) => s.soundOn);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const ready = status === 'ready';
  const { lockFailed } = usePointerLockSync(ready ? canvas : null);
  const rt = useRealtime(room, ready ? userId : null, onRoomGone);
  const entrance = useEntrance(ready);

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
        {ready && <HeldItem />}
        {ready && <RemotePlayers />}
        {ready && <Ambience enabled={soundOn} />}
      </SceneCanvas>
      {ready ? (
        <Hud onSitAuto={rt.onSitAuto} onStand={rt.onStand} onReconnect={rt.onReconnect} />
      ) : (
        <main className="room-overlay">
          <Panel className="room-title">
            <h1>{room.name}</h1>
          </Panel>
        </main>
      )}
      {ready && <ControlsHint lockFailed={lockFailed} />}
      {entrance.show && <Entrance active={entrance.active} onDone={entrance.onDone} />}
      <IntroModal
        open={modal === 'intro'}
        mode={ready ? 'edit' : 'create'}
        onDone={closeModal}
        onClose={ready ? closeModal : undefined}
      />
      {ready && <CardModal />}
      {ready && <RoomSettingsModal roomId={room.id} />}
      {ready && <BoardOverlay />}
    </>
  );
}

export function Room() {
  const { roomId = '' } = useParams();
  const location = useLocation();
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
  // Coming from «Создать комнату» the screen is already black: keep it so until RoomScene's Entrance takes over.
  if (room === undefined && (location.state as { entrance?: unknown } | null)?.entrance === true) {
    return <div className="entrance" aria-hidden="true" />;
  }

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

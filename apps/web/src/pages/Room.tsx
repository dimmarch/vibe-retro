import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RoomDto, ServerMessage } from '@campfire/shared';
import { api } from '../api/client';
import { usePointerLockSync } from '../input/pointerLock';
import { RoomSocket } from '../net/socket';
import { LocalPlayer, type LocalSelf } from '../scene/LocalPlayer';
import { RemotePlayers } from '../scene/RemotePlayers';
import { SceneCanvas } from '../scene/SceneCanvas';
import { World } from '../scene/World';
import { useIdentity } from '../state/identity';
import { nearestFreeSeat, useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from '../ui/Button';
import { ControlsHint } from '../ui/ControlsHint';
import { Hud } from '../ui/Hud';
import { IntroModal } from '../ui/IntroModal';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';

const wsUrl = (roomId: string, userId: string) => {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const q = new URLSearchParams({ room: roomId, user: userId });
  return `${proto}://${window.location.host}/ws?${q}`;
};

function onServerMessage(m: ServerMessage) {
  useRoom.getState().apply(m);
  if (m.t === 'sit_rejected') {
    useUi.getState().showToast(m.reason === 'taken' ? 'Место уже занято' : 'Подойди ближе к месту');
  }
}

/**
 * Realtime presence for a ready user: cards via REST, then the room socket feeding `useRoom`.
 * The local seat changes only when the server confirms it (`seat_changed`).
 */
function useRealtime(room: RoomDto, userId: string | null) {
  const socket = useRef<RoomSocket | null>(null);
  const localPos = useRef<[number, number] | null>(null);
  const [nearSeatId, setNearSeatId] = useState<string | null>(null);
  const seats = useRoom((s) => s.seats);
  const self = useRoom((s) => (s.selfId ? s.participants[s.selfId] : undefined));

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    api
      .listCards(room.id)
      .then((cards) => alive && useRoom.getState().setCards(cards))
      .catch(() => {});
    const s = new RoomSocket({
      url: wsUrl(room.id, userId),
      onMessage: onServerMessage,
      onStatus: (st) => useRoom.getState().setConnection(st),
    });
    socket.current = s;
    s.connect();
    return () => {
      alive = false;
      s.close();
      socket.current = null;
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
      socket.current?.send({ t: 'transform', pos, yaw, pitch });
    },
    [refreshNearSeat],
  );
  const onSit = useCallback((seatId: string) => socket.current?.send({ t: 'sit', seatId }), []);
  const onStand = useCallback(() => socket.current?.send({ t: 'stand' }), []);
  const onReconnect = useCallback(() => socket.current?.connect(), []);

  const localSelf = useMemo<LocalSelf | null>(
    () => (self ? { seatId: self.seatId, pos: self.pos, yaw: self.yaw, pitch: self.pitch } : null),
    // Only the seat matters after mount: LocalPlayer owns its pose and reads pos/yaw/pitch once.
    [self?.user.id, self?.seatId],
  );

  return { localSelf, seats, nearSeatId, onTransform, onSit, onStand, onReconnect };
}

/** Stand-in for the card / board modals until Task 13. */
function PlaceholderOverlay() {
  const modal = useUi((s) => s.modal);
  const closeModal = useUi((s) => s.closeModal);
  const what = modal === 'card' ? 'карточка' : modal === 'board' ? 'доска' : null;
  return (
    <Modal
      open={what !== null}
      onClose={closeModal}
      title={modal === 'card' ? 'Карточка' : 'Доска'}
      className="placeholder-modal"
    >
      <p>Скоро здесь будет {what}.</p>
      <Button onClick={closeModal}>Закрыть</Button>
    </Modal>
  );
}

function RoomScene({ room }: { room: RoomDto }) {
  const status = useIdentity((s) => s.status);
  const userId = useIdentity((s) => s.userId);
  const modal = useUi((s) => s.modal);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const ready = status === 'ready';
  const { lockFailed } = usePointerLockSync(ready ? canvas : null);
  const rt = useRealtime(room, ready ? userId : null);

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
        <World idle={!ready} />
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
      <PlaceholderOverlay />
    </>
  );
}

export function Room() {
  const { roomId = '' } = useParams();
  const [room, setRoom] = useState<RoomDto | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    api
      .getRoom(roomId)
      .then((r) => alive && setRoom(r))
      .catch(() => alive && setRoom(null));
    return () => {
      alive = false;
    };
  }, [roomId]);

  if (room) return <RoomScene room={room} />;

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
      </Panel>
    </main>
  );
}

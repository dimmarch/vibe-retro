import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SEATS, type RoomDto } from '@campfire/shared';
import { api } from '../api/client';
import { usePointerLockSync } from '../input/pointerLock';
import { LocalPlayer, type LocalSelf } from '../scene/LocalPlayer';
import { SceneCanvas } from '../scene/SceneCanvas';
import { World } from '../scene/World';
import { useIdentity } from '../state/identity';
import { useUi } from '../state/ui';
import { Button } from '../ui/Button';
import { ControlsHint } from '../ui/ControlsHint';
import { IntroModal } from '../ui/IntroModal';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';

const SEATED_PITCH = -0.15; // glance down at the fire

/**
 * Temporary local-only self (no network): starts seated at SEATS[0], sit/stand only change local state.
 * Task 12 replaces this hook with the realtime room store.
 */
function useLocalSelf() {
  const [self, setSelf] = useState<LocalSelf>(() => {
    const seat = SEATS[0]!;
    return { seatId: seat.id, pos: [...seat.pos], yaw: seat.yaw, pitch: SEATED_PITCH };
  });
  const userId = useIdentity((s) => s.userId);
  const seats = useMemo<Record<string, string | null>>(
    () => (self.seatId && userId ? { [self.seatId]: userId } : {}),
    [self.seatId, userId],
  );
  const onSit = useCallback((seatId: string) => setSelf((s) => ({ ...s, seatId })), []);
  const onStand = useCallback(() => setSelf((s) => ({ ...s, seatId: null })), []);
  const onTransform = useCallback(() => {}, []); // nothing to sync without a network
  return { self, seats, onSit, onStand, onTransform };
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
  const modal = useUi((s) => s.modal);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const ready = status === 'ready';
  const { lockFailed } = usePointerLockSync(ready ? canvas : null);
  const local = useLocalSelf();

  useEffect(() => {
    if (status === 'anonymous') useUi.getState().openModal('intro');
  }, [status]);
  useEffect(() => () => useUi.getState().closeModal(), []);

  // IntroModal stores the new user in useIdentity itself; status 'ready' then mounts the player.
  const onIntroDone = useCallback(() => useUi.getState().closeModal(), []);

  return (
    <>
      <SceneCanvas onCanvas={setCanvas}>
        <World idle={!ready} />
        {ready && <LocalPlayer {...local} />}
      </SceneCanvas>
      <main className="room-overlay">
        <Panel className="room-title">
          <h1>{room.name}</h1>
        </Panel>
      </main>
      {ready && <ControlsHint lockFailed={lockFailed} />}
      <IntroModal open={modal === 'intro'} mode="create" onDone={onIntroDone} />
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

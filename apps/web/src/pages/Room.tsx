import { useEffect, useLayoutEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useThree } from '@react-three/fiber';
import { SEATS, type RoomDto } from '@campfire/shared';
import { api } from '../api/client';
import { SceneCanvas } from '../scene/SceneCanvas';
import { World } from '../scene/World';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';

const EYE_HEIGHT = 1.15;

// Temporary fixed view from a seat towards the fire; Task 11 replaces it with the player controller.
function SeatViewCamera() {
  const camera = useThree((s) => s.camera);
  useLayoutEffect(() => {
    const [x, z] = SEATS[0]!.pos;
    camera.position.set(x, EYE_HEIGHT, z);
    camera.lookAt(0, 0.7, 0);
  }, [camera]);
  return null;
}

// The HUD, IntroModal and player controller arrive in later tasks.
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

  if (room) {
    return (
      <>
        <SceneCanvas>
          <SeatViewCamera />
          <World />
        </SceneCanvas>
        <main className="room-overlay">
          <Panel className="room-title">
            <h1>{room.name}</h1>
          </Panel>
        </main>
      </>
    );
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
      </Panel>
    </main>
  );
}

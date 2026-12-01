import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RoomDto } from '@campfire/shared';
import { api } from '../api/client';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';

// Placeholder: the 3D scene, HUD and IntroModal arrive in later tasks.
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
        {room && (
          <>
            <h1>{room.name}</h1>
            <p>Сцена будет здесь</p>
          </>
        )}
      </Panel>
    </main>
  );
}

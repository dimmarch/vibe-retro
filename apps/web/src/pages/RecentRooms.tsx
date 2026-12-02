import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { RecentRoomDto } from '@campfire/shared';
import { api } from '../api/client';
import { Panel } from '../ui/Panel';

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

export function relativeTime(iso: string, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat('ru', { numeric: 'always' });
  const diff = Math.round((new Date(iso).getTime() - now) / 1000);
  for (const [unit, secs] of UNITS) {
    if (Math.abs(diff) >= secs) return rtf.format(Math.round(diff / secs), unit);
  }
  return 'только что';
}

/** Rooms stay real links (open in a new tab); a plain click goes through `onOpen` (Home fades out first). */
export function RecentRooms({ userId, onOpen }: { userId: string; onOpen(roomId: string): void }) {
  const [rooms, setRooms] = useState<RecentRoomDto[] | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .recentRooms(userId)
      .then((r) => alive && setRooms(r))
      .catch(() => alive && setRooms([]));
    return () => {
      alive = false;
    };
  }, [userId]);

  return (
    <Panel className="menu recent">
      <h2>Последние комнаты</h2>
      {rooms === null ? null : rooms.length === 0 ? (
        <p>Пока пусто</p>
      ) : (
        <ul className="recent-list">
          {rooms.map((r) => (
            <li key={r.id}>
              <Link
                to={`/r/${r.id}`}
                onClick={(e) => {
                  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  onOpen(r.id);
                }}
              >
                <span>{r.name}</span> <small>{relativeTime(r.lastVisitedAt)}</small>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

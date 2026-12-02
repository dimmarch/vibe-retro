import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_ROOM_SETTINGS, LIMITS, ROOM_ID_LENGTH } from '@campfire/shared';
import { api, ApiError } from '../api/client';
import { useIdentity } from '../state/identity';
import { Button } from '../ui/Button';
import { IntroModal } from '../ui/IntroModal';
import { Panel } from '../ui/Panel';
import { RoomSettingsFields, draftOf, parseDraft, type SettingsDraft } from '../ui/RoomSettingsFields';
import { RecentRooms } from './RecentRooms';
import { SceneCanvas } from '../scene/SceneCanvas';
import { World } from '../scene/World';

// A bare id or the last path segment of a room link; case-insensitive so a hand-typed id still works.
const ROOM_LINK_RE = new RegExp(`(?:^|/)([0-9a-z]{${ROOM_ID_LENGTH}})/?(?:[?#].*)?$`, 'i');

/** The world fades to black over this long before a room opens (matches `.fade-to-black` in styles.css). */
export const FADE_OUT_MS = 600;

export function parseRoomId(input: string): string | null {
  const m = ROOM_LINK_RE.exec(input.trim());
  return m ? m[1]!.toLowerCase() : null;
}

export function Home() {
  const navigate = useNavigate();
  const { status, userId } = useIdentity();
  const [mode, setMode] = useState<'menu' | 'create' | 'join'>('menu');
  const [roomName, setRoomName] = useState('');
  const [settings, setSettings] = useState<SettingsDraft>(() => draftOf(DEFAULT_ROOM_SETTINGS));
  const [joinValue, setJoinValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [introOpen, setIntroOpen] = useState(false);
  // The room being entered: the screen fades to black, then the room opens with its entrance effect.
  const [leavingTo, setLeavingTo] = useState<string | null>(null);
  const leaving = useRef(false);
  const navigated = useRef(false);

  /** The one way into a room from Home («Создать», «Войти», «Последние комнаты»); later calls during the fade are ignored. */
  const leaveTo = useCallback((roomId: string) => {
    if (leaving.current) return;
    leaving.current = true;
    setLeavingTo(roomId);
  }, []);

  useEffect(() => {
    if (!leavingTo) return;
    const timer = setTimeout(() => {
      if (navigated.current) return;
      navigated.current = true;
      navigate(`/r/${leavingTo}`);
    }, FADE_OUT_MS);
    return () => clearTimeout(timer);
  }, [leavingTo, navigate]);

  const create = async () => {
    const identity = useIdentity.getState().status;
    // Still resolving the stored id: the intro would overwrite it (and lose the recent rooms).
    if (identity === 'loading') return;
    // Anonymous users introduce themselves first; creation continues from the intro's onDone.
    if (identity === 'anonymous') {
      setIntroOpen(true);
      return;
    }
    const parsed = parseDraft(settings);
    if (!parsed) return;
    setBusy(true);
    setError(null);
    try {
      const room = await api.createRoom(roomName.trim(), parsed);
      // Stays busy through the fade: the form must not create a second room.
      leaveTo(room.id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Не удалось создать комнату');
      setBusy(false);
    }
  };

  const settingsValid = parseDraft(settings) !== null;
  const joinId = parseRoomId(joinValue);
  const join = () => {
    if (joinId) leaveTo(joinId);
  };

  return (
    <>
      <SceneCanvas>
        <World idle />
      </SceneCanvas>
      <main className="screen over-scene">
        <Panel className="menu">
          <h1>Campfire Retro</h1>
          {mode === 'menu' && (
            <div className="stack">
              <Button onClick={() => setMode('create')}>Создать комнату</Button>
              <Button onClick={() => setMode('join')}>Войти в комнату</Button>
            </div>
          )}
          {mode === 'create' && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (roomName.trim() && settingsValid && !busy && status !== 'loading') void create();
              }}
            >
              <label htmlFor="room-name">Название комнаты</label>
              <input
                id="room-name"
                className="input"
                autoFocus
                maxLength={LIMITS.roomName}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
              />
              <RoomSettingsFields value={settings} onChange={setSettings} />
              <div className="row">
                <Button type="submit" disabled={!roomName.trim() || !settingsValid || busy || status === 'loading'}>
                  К костру
                </Button>
                <Button onClick={() => setMode('menu')}>Назад</Button>
              </div>
            </form>
          )}
          {mode === 'join' && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                join();
              }}
            >
              <label htmlFor="join-input">Ссылка или код комнаты</label>
              <input
                id="join-input"
                className="input"
                autoFocus
                value={joinValue}
                onChange={(e) => setJoinValue(e.target.value)}
              />
              <div className="row">
                <Button type="submit" disabled={!joinId}>
                  Войти
                </Button>
                <Button onClick={() => setMode('menu')}>Назад</Button>
              </div>
            </form>
          )}
          {error && <p className="error">{error}</p>}
        </Panel>
        {status === 'ready' && userId && <RecentRooms userId={userId} onOpen={leaveTo} />}
        <IntroModal
          open={introOpen}
          mode="create"
          onDone={() => {
            setIntroOpen(false);
            void create();
          }}
          onClose={() => setIntroOpen(false)}
        />
      </main>
      {leavingTo && <div className="fade-to-black" aria-hidden="true" />}
    </>
  );
}

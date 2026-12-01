import { useEffect, type MouseEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { photoUrl } from '@campfire/shared';
import { useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from './Button';
import { ExportMenu } from './ExportMenu';
import { Modal } from './Modal';
import { Panel } from './Panel';
import { shareUrl } from '../runtimeConfig';

const TOAST_MS = 2500;

type Props = {
  onSitAuto(): void;
  onStand(): void;
  /** Re-open the connection after another tab took it over. */
  onReconnect(): void;
};

// HUD buttons must not keep focus: Space (stand up) would otherwise also "click" the focused button.
const noFocus = (e: MouseEvent) => e.preventDefault();

/** Room HUD: title and link, participants, action buttons, connection status, toasts. */
export function Hud({ onSitAuto, onStand, onReconnect }: Props) {
  const roomName = useRoom((s) => s.room?.name ?? '');
  const seated = useRoom((s) => (s.selfId ? s.participants[s.selfId]?.seatId != null : false));
  const anyFree = useRoom((s) => {
    const v = Object.values(s.seats);
    return v.length === 0 || v.some((x) => !x); // empty map: welcome not received yet
  });
  const reconnecting = useRoom((s) => s.connection === 'connecting' && s.selfId !== null);
  const replaced = useRoom((s) => s.connection === 'replaced');
  const modal = useUi((s) => s.modal);
  const openModal = useUi((s) => s.openModal);
  const soundOn = useUi((s) => s.soundOn);

  useEffect(() => {
    if (replaced) useUi.getState().openModal('replaced');
  }, [replaced]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl());
      useUi.getState().showToast('Ссылка скопирована');
    } catch {
      useUi.getState().showToast('Не удалось скопировать ссылку');
    }
  };

  const returnHere = () => {
    useUi.getState().closeModal();
    onReconnect();
  };

  return (
    <>
      <div className="hud-top-left">
        <Panel className="room-title">
          <h1>{roomName}</h1>
          <Button className="btn-small" onMouseDown={noFocus} onClick={() => void copyLink()}>
            Скопировать ссылку
          </Button>
        </Panel>
      </div>

      <Participants />

      <div className="hud-actions">
        <Button onMouseDown={noFocus} onClick={() => openModal('card')}>
          + Карточка
        </Button>
        <Button onMouseDown={noFocus} onClick={() => openModal('board')}>
          Доска
        </Button>
        {seated ? (
          <Button onMouseDown={noFocus} onClick={onStand}>
            Встать
          </Button>
        ) : (
          <Button
            onMouseDown={noFocus}
            disabled={!anyFree}
            title={anyFree ? undefined : 'Все места заняты'}
            onClick={onSitAuto}
          >
            Сесть
          </Button>
        )}
        <ExportMenu />
        <Button onMouseDown={noFocus} onClick={() => openModal('intro')}>
          Изменить себя
        </Button>
        <Button
          onMouseDown={noFocus}
          aria-pressed={soundOn}
          title={soundOn ? 'Выключить звук' : 'Включить звук'}
          onClick={() => useUi.getState().toggleSound()}
        >
          Звук
        </Button>
      </div>

      {reconnecting && <div className="hud-status">Переподключение…</div>}
      <Toast />

      <Modal open={modal === 'replaced'} onClose={() => {}} title="Вы открыли комнату в другой вкладке">
        <p>Здесь соединение закрыто, чтобы вы не появились у костра дважды.</p>
        <Button onClick={returnHere}>Вернуться сюда</Button>
      </Modal>
    </>
  );
}

function Participants() {
  const users = useRoom(useShallow((s) => Object.values(s.participants).map((p) => p.user)));
  const offline = useRoom(
    useShallow((s) =>
      Object.values(s.participants)
        .filter((p) => !p.connected)
        .map((p) => p.user.id),
    ),
  );
  if (users.length === 0) return null;
  return (
    <Panel className="hud-participants" aria-label="Участники">
      <ul>
        {users.map((u) => (
          <li key={u.id} className={offline.includes(u.id) ? 'offline' : undefined}>
            <img src={photoUrl(u.avatar)} alt="" width={24} height={24} />
            <span>{u.name}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Toast() {
  const toast = useUi((s) => s.toast);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => useUi.getState().hideToast(), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast) return null;
  return (
    <div className="toast" role="status">
      {toast.text}
    </div>
  );
}

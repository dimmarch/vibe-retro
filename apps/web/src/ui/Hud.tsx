import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { photoUrl, SEATS } from '@campfire/shared';
import { api } from '../api/client';
import { useRoom, selectIsAdmin } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from './Button';
import { Hotbar } from './Hotbar';
import { ConfirmDialog } from './ConfirmDialog';
import { ExportMenu } from './ExportMenu';
import { Modal } from './Modal';
import { Panel } from './Panel';
import { shareUrl } from '../runtimeConfig';
import { copyText } from './clipboard';
import { GrantPinsDialog } from './GrantPinsDialog';
import { CopyIcon, ExitIcon, GearIcon, SettingsIcon, SoundOffIcon, SoundOnIcon } from './HudIcons';

const TOAST_MS = 2500;

type Props = {
  onSitAuto(): void;
  onStand(): void;
  /** Re-open the connection after another tab took it over, or after a ban ended. */
  onReconnect(): void;
};

/** Seats "Сесть" can auto-allocate: log seats only, like the server's allocateSeat (never the kitchen chair). */
const LOG_SEAT_IDS = SEATS.filter((s) => s.kind === 'log').map((s) => s.id);

// HUD buttons must not keep focus: Space (stand up) would otherwise also "click" the focused button.
const noFocus = (e: MouseEvent) => e.preventDefault();

/** Room HUD: title with copy-link / settings / sound icons, participants, action buttons, connection status, toasts. */
export function Hud({ onSitAuto, onStand, onReconnect }: Props) {
  const roomName = useRoom((s) => s.room?.name ?? '');
  const seated = useRoom((s) => (s.selfId ? s.participants[s.selfId]?.seatId != null : false));
  const anyFree = useRoom((s) => {
    if (Object.keys(s.seats).length === 0) return true; // empty map: welcome not received yet
    return LOG_SEAT_IDS.some((id) => !s.seats[id]);
  });
  const reconnecting = useRoom((s) => s.connection === 'connecting' && s.selfId !== null);
  const replaced = useRoom((s) => s.connection === 'replaced');
  const banned = useRoom((s) => s.connection === 'banned');
  const bannedUntil = useRoom((s) => s.bannedUntil);
  const modal = useUi((s) => s.modal);
  const openModal = useUi((s) => s.openModal);
  const soundOn = useUi((s) => s.soundOn);
  const isAdmin = useRoom(selectIsAdmin);

  useEffect(() => {
    if (replaced) useUi.getState().openModal('replaced');
  }, [replaced]);

  useEffect(() => {
    if (banned) useUi.getState().openModal('banned');
    else if (bannedUntil === null && useUi.getState().modal === 'banned') useUi.getState().closeModal();
  }, [banned, bannedUntil]);

  const copyLink = async () => {
    try {
      await copyText(shareUrl());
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
        </Panel>
        <Button
          className="hud-icon-btn"
          onMouseDown={noFocus}
          aria-label="Скопировать ссылку"
          title="Скопировать ссылку"
          onClick={() => void copyLink()}
        >
          <CopyIcon />
        </Button>
        <Button
          className="hud-icon-btn"
          onMouseDown={noFocus}
          aria-label="Изменить себя"
          title="Изменить себя"
          onClick={() => openModal('intro')}
        >
          <GearIcon />
        </Button>
        {isAdmin && (
          <Button
            className="hud-icon-btn"
            onMouseDown={noFocus}
            aria-label="Настройки комнаты"
            title="Настройки комнаты"
            onClick={() => openModal('settings')}
          >
            <SettingsIcon />
          </Button>
        )}
        <Button
          className="hud-icon-btn"
          onMouseDown={noFocus}
          aria-pressed={soundOn}
          aria-label={soundOn ? 'Выключить звук' : 'Включить звук'}
          title={soundOn ? 'Выключить звук' : 'Включить звук'}
          onClick={() => useUi.getState().toggleSound()}
        >
          {soundOn ? <SoundOnIcon /> : <SoundOffIcon />}
        </Button>
        <a className="btn hud-icon-btn hud-exit" href="/" aria-label="Выйти из комнаты" title="Выйти из комнаты">
          <ExitIcon />
        </a>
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
        {isAdmin && <ExportMenu />}
      </div>

      <Hotbar />

      {reconnecting && <div className="hud-status">Переподключение…</div>}
      <Toast />
      <StandHint />

      <Modal open={modal === 'replaced'} onClose={() => {}} title="Вы открыли комнату в другой вкладке">
        <p>Здесь соединение закрыто, чтобы вы не появились у костра дважды.</p>
        <Button onClick={returnHere}>Вернуться сюда</Button>
      </Modal>
      <BanModal open={modal === 'banned'} until={bannedUntil} onRetry={onReconnect} />
    </>
  );
}

const minutesLeft = (until: string | null, now: number): number =>
  until ? Math.max(0, Math.ceil((Date.parse(until) - now) / 60000)) : 0;

/** Current time, refreshed every second while `active`, so countdowns stay current. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function BanModal({ open, until, onRetry }: { open: boolean; until: string | null; onRetry(): void }) {
  const now = useNow(open);
  const left = minutesLeft(until, now);
  const waiting = until !== null && Date.parse(until) > now;
  return (
    <Modal open={open} onClose={() => {}} title="Вас удалили из комнаты">
      <p>Вернуться можно через {left} мин.</p>
      <div className="card-actions">
        <a className="btn" href="/">
          На главную
        </a>
        <Button disabled={waiting} onClick={onRetry}>
          Попробовать снова
        </Button>
      </div>
    </Modal>
  );
}

type Pending = { kind: 'ban' | 'admin' | 'grant'; userId: string; name: string };

const failed = () => useUi.getState().showToast('Не удалось выполнить действие');

const MENU_ITEMS: { kind: Pending['kind']; label: string }[] = [
  { kind: 'admin', label: 'Выдать админ-права' },
  { kind: 'grant', label: 'Выдать булавки…' },
  { kind: 'ban', label: 'Удалить на 10 мин' },
];

function Participants() {
  const users = useRoom(useShallow((s) => Object.values(s.participants).map((p) => p.user)));
  const offline = useRoom(
    useShallow((s) =>
      Object.values(s.participants)
        .filter((p) => !p.connected)
        .map((p) => p.user.id),
    ),
  );
  const selfId = useRoom((s) => s.selfId);
  const adminIds = useRoom((s) => s.adminIds);
  const isAdmin = useRoom(selectIsAdmin);
  const bans = useRoom((s) => s.bans);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  /** Viewport placement of the open menu: left of the clicked name, top-aligned with it. */
  const [menuAt, setMenuAt] = useState<{ top: number; right: number }>({ top: 0, right: 0 });
  const menuRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const now = useNow(bans.length > 0);
  const liveBans = bans.filter((b) => Date.parse(b.until) > now);

  // An open menu or dialog keeps the cursor visible; the menu owns Esc and closes on an outside click.
  const active = menuFor !== null || pending !== null;
  useEffect(() => {
    if (!active) return;
    useUi.getState().setMenuOpen(true);
    return () => useUi.getState().setMenuOpen(false);
  }, [active]);
  useEffect(() => {
    if (menuFor === null) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!root.current?.contains(t) && !menuRef.current?.contains(t)) setMenuFor(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setMenuFor(null);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menuFor]);

  // Drop a stale menu/dialog when admin rights are lost or its target leaves the room.
  const targetGone = (id: string | undefined) => id !== undefined && !users.some((u) => u.id === id);
  const stale = !isAdmin || targetGone(menuFor ?? undefined) || targetGone(pending?.userId);
  useEffect(() => {
    if (!stale) return;
    setMenuFor(null);
    setPending(null);
  }, [stale]);

  if (users.length === 0) return null;
  const showMenuFor = stale ? null : menuFor;
  const showPending = stale ? null : pending;
  const confirm = () => {
    const p = pending;
    setPending(null);
    const roomId = useRoom.getState().room?.id;
    if (!p || !roomId || p.kind === 'grant') return;
    (p.kind === 'ban' ? api.banUser(roomId, p.userId) : api.setAdmin(roomId, p.userId)).catch(failed);
  };
  const unban = (userId: string) => {
    const roomId = useRoom.getState().room?.id;
    if (roomId) api.unbanUser(roomId, userId).catch(failed);
  };
  return (
    <Panel className="hud-participants" aria-label="Участники">
      <div ref={root}>
        <ul>
          {users.map((u) => (
            <li key={u.id} className={offline.includes(u.id) ? 'offline' : undefined}>
              <img src={photoUrl(u.avatar)} alt="" width={24} height={24} />
              {isAdmin && u.id !== selfId ? (
                <button
                  type="button"
                  className="participant-name"
                  aria-haspopup="menu"
                  aria-expanded={menuFor === u.id}
                  onMouseDown={noFocus}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setMenuAt({ top: r.top, right: window.innerWidth - r.left + 6 });
                    setMenuFor(menuFor === u.id ? null : u.id);
                  }}
                >
                  {u.name}
                </button>
              ) : (
                <span>{u.name}</span>
              )}
              {adminIds.includes(u.id) && (
                <span role="img" aria-label="Админ">
                  👑
                </span>
              )}
              {showMenuFor === u.id &&
                // Portalled and fixed: inside the panel (overflow: auto) the menu would be clipped.
                createPortal(
                  <div
                    ref={menuRef}
                    className="participant-menu"
                    role="menu"
                    style={{ top: menuAt.top, right: menuAt.right }}
                  >
                    {MENU_ITEMS.filter(
                      ({ kind }) =>
                        kind === 'grant' ||
                        (!adminIds.includes(u.id) && (kind === 'ban' || !offline.includes(u.id))),
                    ).map(
                      ({ kind, label }) => (
                        <button
                          key={kind}
                          type="button"
                          role="menuitem"
                          className="btn btn-small"
                          onMouseDown={noFocus}
                          onClick={() => {
                            setMenuFor(null);
                            setPending({ kind, userId: u.id, name: u.name });
                          }}
                        >
                          {label}
                        </button>
                      ),
                    )}
                  </div>,
                  document.body,
                )}
            </li>
          ))}
        </ul>
        {isAdmin && liveBans.length > 0 && (
          <section className="hud-bans" aria-label="Удалённые">
            <h3>Удалённые</h3>
            <ul>
              {liveBans.map((b) => (
                <li key={b.userId}>
                  <span>{b.name}</span>
                  <small>осталось {minutesLeft(b.until, now)} мин</small>
                  <button type="button" className="btn btn-small" onMouseDown={noFocus} onClick={() => unban(b.userId)}>
                    Разбанить
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {showPending?.kind === 'grant' && (
        <GrantPinsDialog
          roomId={useRoom.getState().room?.id ?? ''}
          userId={showPending.userId}
          name={showPending.name}
          onClose={() => setPending(null)}
        />
      )}
      <ConfirmDialog
        open={showPending !== null && showPending.kind !== 'grant'}
        title={
          showPending?.kind === 'admin'
            ? `Выдать ${showPending.name} админ-права?`
            : `Удалить ${showPending?.name ?? ''} из комнаты на 10 минут?`
        }
        onConfirm={confirm}
        onCancel={() => setPending(null)}
      />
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

function StandHint() {
  const until = useUi((s) => s.standHintUntil);
  const [, tick] = useState(0);
  useEffect(() => {
    const left = until - Date.now();
    if (left <= 0) return;
    const t = setTimeout(() => tick((n) => n + 1), left);
    return () => clearTimeout(t);
  }, [until]);
  if (Date.now() >= until) return null;
  return (
    <div className="stand-hint" role="status">
      Нажмите пробел, чтобы встать
    </div>
  );
}

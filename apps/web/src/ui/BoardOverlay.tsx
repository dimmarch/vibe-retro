import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { CARD_TYPES, CARD_TYPE_COLORS, CARD_TYPE_LABELS, photoUrl, type CardDto, type CardType } from '@campfire/shared';
import { api } from '../api/client';
import { useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from './Button';
import { CardModalView, CardTextArea, cardTextValid, TypeSwitch } from './CardModal';
import { ConfirmDialog } from './ConfirmDialog';

const ZOOM = 1.6;

const pad2 = (n: number) => String(n).padStart(2, '0');
/** HH:MM in the browser's time zone. */
export const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const byCreated = (a: CardDto, b: CardDto) =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable);

const status = (e: unknown) => (e as { status?: unknown } | null)?.status;

const colorStyle = (t: CardType) => ({ '--card-color': CARD_TYPE_COLORS[t] }) as CSSProperties;

function CardFace({ card }: { card: CardDto }) {
  return (
    <>
      <div className="board-card-text">{card.text}</div>
      <div className="board-card-meta">
        <img src={photoUrl(card.author.avatar)} alt="" width={20} height={20} />
        <span className="board-card-author">{card.author.name}</span>
        <time dateTime={card.createdAt}>{hhmm(card.createdAt)}</time>
      </div>
    </>
  );
}

type Zoom = { id: string; left: number; top: number; width: number; origin: string };

/** Unsaved edits of one card; `type: null` = not changed locally (follows the card's current type). */
type Draft = { text: string; type: CardType | null };

function CardEditor({
  card,
  draft,
  onDraft,
  onCancel,
  onDelete,
}: {
  card: CardDto;
  draft: Draft;
  onDraft(d: Draft): void;
  onCancel(): void;
  onDelete(): void;
}) {
  const { text } = draft;
  const type = draft.type ?? card.type;
  const setText = (t: string) => onDraft({ ...draft, text: t });
  const setType = (t: CardType) => onDraft({ ...draft, type: t });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSave = cardTextValid(text) && !busy;

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.updateCard(card.id, { text: text.trim(), type });
      useRoom.getState().apply({ t: 'card_updated', card: updated });
      onCancel();
    } catch (e) {
      // 404: someone deleted it meanwhile — drop it locally, the overlay closes the editor with a toast.
      if (status(e) === 404) useRoom.getState().apply({ t: 'card_deleted', cardId: card.id });
      else {
        setError('Не удалось сохранить. Попробуй ещё раз.');
        setBusy(false);
      }
    }
  };

  return (
    <div className="board-card editing" style={colorStyle(type)}>
      <TypeSwitch value={type} onChange={setType} />
      <CardTextArea value={text} onChange={setText} onSubmit={() => void save()} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="card-actions">
        <Button className="btn-small btn-danger" onClick={onDelete}>
          Удалить
        </Button>
        <Button className="btn-small" onClick={onCancel}>
          Отмена
        </Button>
        <Button className="btn-small" disabled={!canSave} onClick={() => void save()}>
          Сохранить
        </Button>
      </div>
    </div>
  );
}

/** Fullscreen wooden board: open while `useUi.modal === 'board'`. */
export function BoardOverlay() {
  const open = useUi((s) => s.modal === 'board');
  return open ? <BoardOverlayView /> : null;
}

function BoardOverlayView() {
  const cards = useRoom((s) => s.cards);
  const closeModal = useUi((s) => s.closeModal);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Lives here, not in CardEditor: a remote type change moves the card (and its editor) to another column,
  // which remounts the editor.
  const [draft, setDraft] = useState<Draft>({ text: '', type: null });
  const [confirming, setConfirming] = useState(false);
  const [adding, setAdding] = useState(false);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const selfDeleting = useRef<string | null>(null);

  const columns = useMemo(() => {
    const all = Object.values(cards).sort(byCreated);
    return CARD_TYPES.map((t) => ({ type: t, cards: all.filter((c) => c.type === t) }));
  }, [cards]);

  // The card being edited disappeared: our own delete, or someone else's.
  useEffect(() => {
    if (!editingId || cards[editingId]) return;
    if (selfDeleting.current !== editingId) useUi.getState().showToast('Карточку удалили');
    selfDeleting.current = null;
    setEditingId(null);
    setConfirming(false);
  }, [cards, editingId]);

  const startEdit = (id: string) => {
    setZoom(null);
    setDeleteError(null);
    setDraft({ text: cards[id]?.text ?? '', type: null });
    setEditingId(id);
  };
  const stopEdit = () => {
    setEditingId(null);
    setDeleteError(null);
  };

  const confirmDelete = async () => {
    const id = editingId;
    setConfirming(false);
    if (!id) return;
    selfDeleting.current = id;
    try {
      await api.deleteCard(id);
      useRoom.getState().apply({ t: 'card_deleted', cardId: id });
    } catch (e) {
      if (status(e) === 404) useRoom.getState().apply({ t: 'card_deleted', cardId: id });
      else {
        selfDeleting.current = null;
        setDeleteError('Не удалось удалить карточку.');
      }
    }
  };

  // Esc: leave the editor first, then the board. F closes unless the user is typing. Returns true if handled.
  const onKey = (e: { key: string; code: string; repeat: boolean; target: EventTarget | null } & ModifierKeys) => {
    if (adding || confirming) return false; // the nested dialog owns the keyboard
    if (e.key === 'Escape') {
      if (editingId) stopEdit();
      else closeModal();
      return true;
    }
    if (e.code === 'KeyF' && !e.repeat && !isTyping(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      closeModal();
      return true;
    }
    return false;
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;

  // Capture phase on window: runs before any scene listener (whatever their registration order), and
  // a handled key goes no further — otherwise the scene could see F after the board closed and reopen it.
  useEffect(() => {
    const h = (e: globalThis.KeyboardEvent) => {
      if (onKeyRef.current(e)) e.stopPropagation();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);

  // Keys handled above never get here; the rest (typing, Tab…) must not reach the scene's window listeners.
  const stop = (e: KeyboardEvent) => e.stopPropagation();

  const hover = (card: CardDto, col: number) => (e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = col === 0 ? 'left' : col === CARD_TYPES.length - 1 ? 'right' : 'center';
    const y = r.top + r.height / 2 > window.innerHeight / 2 ? 'bottom' : 'top';
    setZoom({ id: card.id, left: r.left, top: r.top, width: r.width, origin: `${x} ${y}` });
  };
  const zoomed = zoom && zoom.id !== editingId ? cards[zoom.id] : undefined;
  const editing = editingId ? cards[editingId] : undefined;

  return (
    <div
      className="board-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Доска"
      onKeyDown={stop}
      onKeyUp={stop}
    >
      <div className="board-overlay-head">
        <h2>Доска</h2>
        <span className="board-overlay-hint">Esc / F — закрыть · клик по карточке — править</span>
        <Button className="btn-small" onClick={() => setAdding(true)}>
          + Карточка
        </Button>
        <Button className="btn-small" onClick={closeModal}>
          Закрыть
        </Button>
      </div>
      {deleteError && (
        <p className="error board-overlay-error" role="alert">
          {deleteError}
        </p>
      )}
      <div className="board-columns">
        {columns.map(({ type, cards: list }, col) => {
          return (
            <section key={type} className="board-column" aria-label={CARD_TYPE_LABELS[type]} style={colorStyle(type)}>
              <h3 className="board-column-title">
                {CARD_TYPE_LABELS[type]} <span className="board-column-count">{list.length}</span>
              </h3>
              <div className="board-column-list" onScroll={() => setZoom(null)}>
                {list.map((card) =>
                  card.id === editingId ? (
                    <CardEditor
                      key={card.id}
                      card={card}
                      draft={draft}
                      onDraft={setDraft}
                      onCancel={stopEdit}
                      onDelete={() => setConfirming(true)}
                    />
                  ) : (
                    <div
                      key={card.id}
                      className="board-card"
                      role="button"
                      tabIndex={0}
                      style={colorStyle(card.type)}
                      onMouseEnter={hover(card, col)}
                      onMouseLeave={() => setZoom((z) => (z?.id === card.id ? null : z))}
                      onClick={() => startEdit(card.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.target === e.currentTarget) startEdit(card.id);
                      }}
                    >
                      <CardFace card={card} />
                    </div>
                  ),
                )}
                {list.length === 0 && <p className="board-column-empty">Пока пусто</p>}
              </div>
            </section>
          );
        })}
      </div>

      {zoomed && zoom && (
        <div
          className="board-card board-card-zoom"
          data-testid="card-zoom"
          aria-hidden="true"
          style={{
            ...colorStyle(zoomed.type),
            left: zoom.left,
            top: zoom.top,
            width: zoom.width,
            transform: `scale(${ZOOM})`,
            transformOrigin: zoom.origin,
          }}
        >
          <CardFace card={zoomed} />
        </div>
      )}

      <ConfirmDialog
        open={confirming && !!editing}
        title="Удалить карточку?"
        confirmLabel="Удалить"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setConfirming(false)}
      />
      {adding && <CardModalView initialType="good" onClose={() => setAdding(false)} />}
    </div>
  );
}

type ModifierKeys = { ctrlKey: boolean; metaKey: boolean; altKey: boolean };

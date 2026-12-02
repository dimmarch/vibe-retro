import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  CARD_TYPES,
  CARD_TYPE_COLORS,
  CARD_TYPE_LABELS,
  groupStacks,
  orderStacks,
  photoUrl,
  type CardDto,
  type CardStack,
  type CardType,
} from '@campfire/shared';
import { api } from '../api/client';
import { selectIsAdmin, selectMyUnitVotes, useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from './Button';
import { CardModalView, CardTextArea, cardTextValid, TypeSwitch } from './CardModal';
import { ConfirmDialog } from './ConfirmDialog';

const ZOOM = 1.6;
/** Grace period, ms, for the pointer to move between a card and its enlarged copy. */
const ZOOM_LEAVE_MS = 80;

/** DnD payload type: `{ cardId, type, whole }` as JSON. */
const DRAG_MIME = 'application/x-campfire-card';
/** `whole`: the card's whole stack moves (closed stack or single); otherwise only the card (dragged out of the fan). */
type DragPayload = { cardId: string; type: CardType; whole: boolean };

const parsePayload = (raw: string): DragPayload | null => {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<DragPayload>;
    return typeof p.cardId === 'string' && CARD_TYPES.includes(p.type as CardType) && typeof p.whole === 'boolean'
      ? (p as DragPayload)
      : null;
  } catch {
    return null;
  }
};

/** Max number of card edges peeking out from under a stack's top card. */
const MAX_EDGES = 2;
/** Min gap, px, between an open fan and the viewport edge. */
const FAN_MARGIN = 8;

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable);

const status = (e: unknown) => (e as { status?: unknown } | null)?.status;

const VOTE_LOCK_HINT = 'Во время голосования карточку с голосами может менять только админ';

const colorStyle = (t: CardType) => ({ '--card-color': CARD_TYPE_COLORS[t] }) as CSSProperties;

/** Pin icons drawn one per vote; more than this become «+N». */
const MAX_PIN_ICONS = 10;

/** All votes of a unit (or of one card in a fan) as pins stuck into the card's top edge. */
function VotePins({ votes }: { votes: number }) {
  if (votes <= 0) return null;
  const shown = Math.min(votes, MAX_PIN_ICONS);
  return (
    <span className="board-card-pins" aria-label={`Голосов: ${votes}`}>
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className="board-pin" />
      ))}
      {votes > shown && <span className="board-card-pins-more">+{votes - shown}</span>}
    </span>
  );
}

/** Pins on top, the text, and a footer row: author, then `footer` (the vote stepper) on the right. */
function CardFace({ card, votes, footer }: { card: CardDto; votes: number; footer?: ReactNode }) {
  return (
    <>
      <VotePins votes={votes} />
      <div className="board-card-text">{card.text}</div>
      <div className="board-card-meta">
        <img src={photoUrl(card.author.avatar)} alt="" width={20} height={20} />
        <span className="board-card-author">{card.author.name}</span>
        {footer}
      </div>
    </>
  );
}

const ALREADY_VOTED = 'Вы уже проголосовали';

/** My votes in a unit (on any of its cards); > 0 marks the unit as mine (`board-card--mine`). */
const useMyUnitVotes = (stack: CardStack) => useRoom((s) => selectMyUnitVotes(s.myVotes, stack));

/** `board-card--mine` for a unit (or a fan card) holding my vote. */
const mineClass = (mine: number) => (mine > 0 ? ' board-card--mine' : '');

/**
 * While voting: «− N +», N = my pins in the unit; «−» takes one of mine back (the server picks which card of the unit
 * loses it), «+» pins a vote on the stack's top card. Before the pins are taken, a hint instead.
 * `tabIndex`: -1 for the enlarged copy's duplicate controls (keyboard users vote on the card itself).
 */
function VoteStepper({ stack, tabIndex }: { stack: CardStack; tabIndex?: number }) {
  const voting = useRoom((s) => s.voting);
  const pins = useRoom((s) => s.pins);
  const settings = useRoom((s) => s.settings);
  const mine = useMyUnitVotes(stack);
  const [busy, setBusy] = useState(false);
  if (!voting) return null;
  if (pins === null) return <span className="board-overlay-hint board-vote-hint">Возьми булавки на столе</span>;

  const act = async (call: () => ReturnType<typeof api.vote>, fallback: string) => {
    setBusy(true);
    try {
      const res = await call();
      useRoom.getState().applyPins(res.pins, res.myVotes);
    } catch (e) {
      useUi.getState().showToast(e instanceof Error && e.message ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  };
  const already = settings.oneVotePerCard && mine > 0;

  // Clicks and keys act on the vote, not on the card (which would open its editor).
  return (
    <span className="board-vote" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Button
        className="btn-small board-vote-btn"
        tabIndex={tabIndex}
        aria-label="Забрать булавку"
        disabled={mine <= 0 || busy}
        onClick={() => void act(() => api.retractVote(stack.top.id), 'Не удалось забрать булавку')}
      >
        −
      </Button>
      <span className="board-vote-mine" aria-label={`Моих булавок: ${mine}`}>
        <span className="board-pin" aria-hidden="true" />
        {mine}
      </span>
      <Button
        className="btn-small board-vote-btn"
        tabIndex={tabIndex}
        aria-label="Проголосовать"
        title={already ? ALREADY_VOTED : undefined}
        disabled={pins <= 0 || stack.votes >= settings.maxVotesPerCard || already || busy}
        onClick={() => void act(() => api.vote(stack.top.id), 'Не удалось проголосовать')}
      >
        +
      </Button>
    </span>
  );
}

/** Voting state for the head: pins in hand, plus the admin's two switches. */
function VotingHead({ roomId }: { roomId: string | undefined }) {
  const voting = useRoom((s) => s.voting);
  const sortByVotes = useRoom((s) => s.sortByVotes);
  const pins = useRoom((s) => s.pins);
  const isAdmin = useRoom(selectIsAdmin);

  // The new flags arrive with the `voting_changed` broadcast.
  const toggle = async (body: { voting?: boolean; sortByVotes?: boolean }) => {
    if (!roomId) return;
    try {
      await api.setVoting(roomId, body);
    } catch {
      useUi.getState().showToast('Не удалось изменить голосование');
    }
  };

  return (
    <>
      {voting && <span className="board-overlay-hint">{pins === null ? 'Возьми булавки на столе' : `Булавок: ${pins}`}</span>}
      {isAdmin && (
        <>
          <Button className="btn-small btn-toggle" aria-pressed={voting} onClick={() => void toggle({ voting: !voting })}>
            Голосование
          </Button>
          <Button
            className="btn-small btn-toggle"
            aria-pressed={sortByVotes}
            onClick={() => void toggle({ sortByVotes: !sortByVotes })}
          >
            Сортировать по голосам
          </Button>
        </>
      )}
    </>
  );
}

type Zoom = { id: string; left: number; top: number; width: number; origin: string };

/** Open fan of stack `id` (scaled by ZOOM around `origin`, like a zoomed card), in viewport px: hangs from `top` (below the stack) or rises from `bottom` (above it). */
type Fan = {
  id: string;
  left: number;
  width: number;
  maxHeight: number;
  origin: string;
  top?: number;
  bottom?: number;
};

/** Unsaved edits of one card; `type: null` = not changed locally (follows the card's current type). */
type Draft = { text: string; type: CardType | null };

function CardEditor({
  card,
  draft,
  onDraft,
  onCancel,
  onDelete,
  locked,
}: {
  card: CardDto;
  draft: Draft;
  onDraft(d: Draft): void;
  onCancel(): void;
  onDelete(): void;
  /** Voted card during voting: only the admin may delete it or change its type. */
  locked: boolean;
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
      <TypeSwitch value={type} onChange={setType} disabled={locked} title={locked ? VOTE_LOCK_HINT : undefined} />
      <CardTextArea value={text} onChange={setText} onSubmit={() => void save()} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="card-actions">
        <Button
          className="btn-small btn-danger"
          disabled={locked}
          title={locked ? VOTE_LOCK_HINT : undefined}
          onClick={onDelete}
        >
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
  // Leaving the card or its enlarged copy closes the zoom a moment later; entering either cancels that, so the
  // pointer can pass from the card onto the copy's vote row (and back) without the zoom closing.
  const zoomTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(zoomTimer.current), []);
  const keepZoom = () => clearTimeout(zoomTimer.current);
  const leaveZoom = (id: string) => {
    clearTimeout(zoomTimer.current);
    zoomTimer.current = setTimeout(() => setZoom((z) => (z?.id === id ? null : z)), ZOOM_LEAVE_MS);
  };
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const selfDeleting = useRef<string | null>(null);
  const isAdmin = useRoom(selectIsAdmin);
  const roomId = useRoom((s) => s.room?.id);
  const voting = useRoom((s) => s.voting);
  const sortByVotes = useRoom((s) => s.sortByVotes);
  const myVotes = useRoom((s) => s.myVotes);
  /** Open fan (hovered/focused stack), placed like the zoom popup so the column layout never shifts. */
  const [fan, setFan] = useState<Fan | null>(null);
  const closeFan = (id?: string) => setFan((f) => (id === undefined || f?.id === id ? null : f));
  /** A drag is in progress: open fans let it through to the cards they cover. */
  const [dragActive, setDragActive] = useState(false);
  const dragTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(dragTimer.current), []);
  /** Stack highlighted as a valid drop target. */
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  // dataTransfer is unreadable during dragover in browsers, so the payload of our own drag is kept here too.
  const dragging = useRef<DragPayload | null>(null);

  const columns = useMemo(() => {
    const all = Object.values(cards);
    return CARD_TYPES.map((t) => {
      const list = all.filter((c) => c.type === t);
      return { type: t, count: list.length, stacks: orderStacks(groupStacks(list), sortByVotes) };
    });
  }, [cards, sortByVotes]);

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
    closeFan();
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
  // The fan hangs right under the stack (or right above it in the lower half of the screen), touching it, so
  // the pointer can move from the stack onto the fan without leaving the stack's element (the fan is its child).
  // Enlarged like a single card: scaled around the edge touching the stack, so it still touches it. The layout box
  // is ZOOM times shorter than the room it needs on screen, hence the divided maxHeight.
  const openFan = (id: string, el: HTMLElement, col: number) => {
    const r = el.getBoundingClientRect();
    const up = r.top + r.height / 2 > window.innerHeight / 2;
    const x = col === 0 ? 'left' : col === CARD_TYPES.length - 1 ? 'right' : 'center';
    const origin = `${x} ${up ? 'bottom' : 'top'}`;
    const next: Fan = up
      ? { id, left: r.left, width: r.width, maxHeight: (r.top - FAN_MARGIN) / ZOOM, origin, bottom: window.innerHeight - r.top }
      : {
          id,
          left: r.left,
          width: r.width,
          maxHeight: (window.innerHeight - r.bottom - FAN_MARGIN) / ZOOM,
          origin,
          top: r.bottom,
        };
    setZoom(null);
    // Functional: a leave+enter pair may be batched into one render, so the rendered `fan` can be stale here.
    setFan((f) => (f?.id === id ? f : next));
  };
  const stackKeyOf = (cardId: string) => {
    const c = cards[cardId];
    return c ? (c.stackId ?? c.id) : null;
  };
  /** Same type (= same column) and not the stack the dragged card is in. */
  const accepts = (p: DragPayload | null, target: CardStack): p is DragPayload => {
    if (!p || p.type !== target.top.type) return false;
    const key = stackKeyOf(p.cardId);
    return key !== null && key !== target.id;
  };

  /** `fromZoom`: the source is the enlarged copy, which must stay mounted (hidden) until the drag ends. */
  const dragSource = (card: CardDto, whole: boolean, fromZoom = false) =>
    isAdmin
      ? {
          draggable: true,
          onDragStart: (e: DragEvent<HTMLElement>) => {
            e.stopPropagation(); // a fan card sits inside its stack
            const payload: DragPayload = { cardId: card.id, type: card.type, whole };
            dragging.current = payload;
            e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
            e.dataTransfer.effectAllowed = 'move';
            if (!fromZoom) setZoom(null);
            // After the browser took the drag image: changing the dragged element during dragstart can cancel the drag.
            clearTimeout(dragTimer.current);
            dragTimer.current = setTimeout(() => setDragActive(true));
          },
          onDragEnd: () => {
            clearTimeout(dragTimer.current);
            dragging.current = null;
            setDragActive(false);
            setDropTargetId(null);
            closeFan(); // no mouse events fire during a drag, so the fan's mouseleave never came
            setZoom(null);
          },
        }
      : {};

  /** Runs a stack operation and applies its result; true on success. */
  const stackAction = async (call: () => Promise<CardDto[]>, failure: string) => {
    try {
      const updated = await call();
      if (updated.length) useRoom.getState().apply({ t: 'cards_updated', cards: updated });
      return true;
    } catch {
      useUi.getState().showToast(failure);
      return false;
    }
  };

  const merge = async (p: DragPayload, target: CardStack) => {
    if (!roomId) return;
    const body = { sourceId: p.cardId, targetId: target.top.id, whole: p.whole };
    if (await stackAction(() => api.mergeStacks(roomId, body), 'Не удалось объединить карточки')) closeFan();
  };

  const dropTarget = (target: CardStack) =>
    isAdmin
      ? {
          onDragOver: (e: DragEvent<HTMLElement>) => {
            if (!Array.from(e.dataTransfer.types).includes(DRAG_MIME) || !accepts(dragging.current, target)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDropTargetId(target.id);
          },
          onDragLeave: (e: DragEvent<HTMLElement>) => {
            if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
            setDropTargetId((id) => (id === target.id ? null : id));
          },
          onDrop: (e: DragEvent<HTMLElement>) => {
            e.preventDefault();
            setDropTargetId(null);
            const p = parsePayload(e.dataTransfer.getData(DRAG_MIME)) ?? dragging.current;
            if (!accepts(p, target)) return;
            dragging.current = null;
            void merge(p, target);
          },
        }
      : {};

  const editOnEnter = (id: string) => (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' && e.target === e.currentTarget) startEdit(id);
  };

  const zoomed = zoom && zoom.id !== editingId ? cards[zoom.id] : undefined;
  const zoomedStack = zoomed && columns.flatMap((c) => c.stacks).find((st) => st.top.id === zoomed.id);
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
        <VotingHead roomId={roomId} />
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
        {columns.map(({ type, count, stacks }, col) => {
          return (
            <section key={type} className="board-column" aria-label={CARD_TYPE_LABELS[type]} style={colorStyle(type)}>
              <h3 className="board-column-title">
                {CARD_TYPE_LABELS[type]} <span className="board-column-count">{count}</span>
              </h3>
              <div
                className="board-column-list"
                onScroll={() => {
                  setZoom(null);
                  closeFan(); // it is placed in screen coordinates
                }}
              >
                {stacks.map((stack) => {
                  // A card being edited takes its stack's place until the editor closes.
                  const edited = stack.cards.find((c) => c.id === editingId);
                  if (edited)
                    return (
                      <CardEditor
                        key={edited.id}
                        card={edited}
                        draft={draft}
                        onDraft={setDraft}
                        onCancel={stopEdit}
                        onDelete={() => setConfirming(true)}
                        locked={voting && !isAdmin && edited.votes > 0}
                      />
                    );
                  const { top } = stack;
                  const dropClass = dropTargetId === stack.id ? ' drop-target' : '';
                  const mine = mineClass(selectMyUnitVotes(myVotes, stack));
                  if (stack.cards.length === 1)
                    return (
                      <div
                        key={stack.id}
                        className={`board-card${mine}${dropClass}`}
                        role="button"
                        tabIndex={0}
                        style={colorStyle(top.type)}
                        onMouseEnter={(e) => {
                          keepZoom();
                          hover(top, col)(e);
                        }}
                        onMouseLeave={() => leaveZoom(top.id)}
                        onClick={() => startEdit(top.id)}
                        onKeyDown={editOnEnter(top.id)}
                        {...dragSource(top, true)}
                        {...dropTarget(stack)}
                      >
                        <CardFace card={top} votes={stack.votes} footer={<VoteStepper stack={stack} />} />
                      </div>
                    );
                  const edges = Math.min(stack.cards.length - 1, MAX_EDGES);
                  return (
                    <div
                      key={stack.id}
                      className={`board-stack${dropClass}`}
                      style={colorStyle(top.type)}
                      onMouseEnter={(e) => openFan(stack.id, e.currentTarget, col)}
                      onMouseLeave={() => closeFan(stack.id)}
                      onFocus={(e) => openFan(stack.id, e.currentTarget, col)}
                      onBlur={(e) => {
                        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
                          closeFan(stack.id);
                      }}
                      {...dropTarget(stack)}
                    >
                      <div className="board-stack-pile" style={{ '--edges': edges } as CSSProperties}>
                        {Array.from({ length: edges }, (_, i) => (
                          <div
                            key={i}
                            className="board-stack-edge"
                            aria-hidden="true"
                            style={{ '--edge': edges - i } as CSSProperties}
                          />
                        ))}
                        <div
                          className={`board-card board-stack-top${mine}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => startEdit(top.id)}
                          onKeyDown={editOnEnter(top.id)}
                          {...dragSource(top, true)}
                        >
                          <CardFace card={top} votes={stack.votes} footer={<VoteStepper stack={stack} />} />
                          <span className="board-stack-badge" title={`Карточек в стопке: ${stack.cards.length}`}>
                            ×{stack.cards.length}
                          </span>
                        </div>
                      </div>
                      {fan?.id === stack.id && (
                        // Fixed, out of the column's flow (and its scroll clipping), yet still the stack's child: hover
                        // and focus inside it count as inside the stack, and Tab reaches it right after the stack.
                        <div
                          className={`board-stack-fan${dragActive ? ' dragging' : ''}`}
                          style={{
                            position: 'fixed',
                            left: fan.left,
                            width: fan.width,
                            maxHeight: fan.maxHeight,
                            top: fan.top,
                            bottom: fan.bottom,
                            transform: `scale(${ZOOM})`,
                            transformOrigin: fan.origin,
                          }}
                        >
                          {stack.cards.map((card) => (
                            <div
                              key={card.id}
                              className={`board-card board-stack-fan-card${mineClass(myVotes[card.id] ?? 0)}`}
                              role="button"
                              tabIndex={0}
                              onClick={() => startEdit(card.id)}
                              onKeyDown={editOnEnter(card.id)}
                              {...dragSource(card, false)}
                            >
                              <CardFace card={card} votes={card.votes} />
                              {isAdmin && (
                                // Buttons act on the card; their clicks must not open its editor.
                                <div className="board-stack-actions" onClick={(e) => e.stopPropagation()}>
                                  <Button
                                    className="btn-small"
                                    onClick={() =>
                                      void stackAction(() => api.unstackCard(card.id), 'Не удалось выполнить действие')
                                    }
                                  >
                                    Вынуть
                                  </Button>
                                  {card.id !== top.id && (
                                    <Button
                                      className="btn-small"
                                      onClick={() =>
                                        void stackAction(() => api.stackTop(card.id), 'Не удалось выполнить действие')
                                      }
                                    >
                                      Наверх
                                    </Button>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {count === 0 && <p className="board-column-empty">Пока пусто</p>}
              </div>
            </section>
          );
        })}
      </div>

      {zoomed && zoom && (
        // Stands in for the card while it covers it: click opens the editor, the admin drags it, its vote row votes.
        // A duplicate for the pointer only: hidden from assistive tech, which uses the card itself.
        <div
          className={`board-card board-card-zoom${mineClass(zoomedStack ? selectMyUnitVotes(myVotes, zoomedStack) : 0)}${dragActive ? ' dragging' : ''}`}
          data-testid="card-zoom"
          aria-hidden="true"
          {...dragSource(zoomed, true, true)}
          onClick={() => startEdit(zoomed.id)}
          onMouseEnter={keepZoom}
          onMouseLeave={() => leaveZoom(zoomed.id)}
          style={{
            ...colorStyle(zoomed.type),
            left: zoom.left,
            top: zoom.top,
            width: zoom.width,
            transform: `scale(${ZOOM})`,
            transformOrigin: zoom.origin,
          }}
        >
          <CardFace
            card={zoomed}
            votes={zoomedStack?.votes ?? zoomed.votes}
            footer={zoomedStack && <VoteStepper stack={zoomedStack} tabIndex={-1} />}
          />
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

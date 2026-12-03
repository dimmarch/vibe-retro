import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent } from 'react';
import { CARD_TYPES, CARD_TYPE_LABELS, groupStacks, orderStacks, type CardDto, type CardStack, type CardType } from '@campfire/shared';
import { api } from '../api/client';
import { selectIsAdmin, selectMyUnitVotes, useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from './Button';
import { CardFace, colorStyle, EditButton, mineClass, stackAction, VoteStepper } from './BoardCardFace';
import { CardEditModal } from './CardEditModal';
import { CardModalView } from './CardModal';
import { CardView } from './CardView';

/** DnD payload type: `{ cardId, type, whole }` as JSON. */
const DRAG_MIME = 'application/x-campfire-card';
/** `whole`: the card's whole stack moves (a single card or a closed stack — the only drags the board offers). */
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

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable);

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

/** The open view: the stack it shows, its centre card and the cards it last showed (followed if the stack dissolves). */
type Viewing = { stackId: string; centreId: string; ids: string[] };

/** Fullscreen wooden board: open while `useUi.modal === 'board'`. */
export function BoardOverlay() {
  const open = useUi((s) => s.modal === 'board');
  return open ? <BoardOverlayView /> : null;
}

function BoardOverlayView() {
  const cards = useRoom((s) => s.cards);
  const closeModal = useUi((s) => s.closeModal);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  /** Card the user deleted from the edit modal: its view closes without the «deleted» toast. */
  const selfDeleted = useRef<string | null>(null);
  const [adding, setAdding] = useState(false);
  const isAdmin = useRoom(selectIsAdmin);
  const selfId = useRoom((s) => s.selfId);
  const roomId = useRoom((s) => s.room?.id);
  const voting = useRoom((s) => s.voting);
  const sortByVotes = useRoom((s) => s.sortByVotes);
  const myVotes = useRoom((s) => s.myVotes);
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

  // The viewed stack, live: by its id; once it dissolved — the stack now holding the centre card, else any card the
  // view showed.
  const viewedStack = useMemo(() => {
    if (!viewing) return null;
    const all = columns.flatMap((c) => c.stacks);
    const holding = (id: string) => all.find((st) => st.cards.some((c) => c.id === id));
    return (
      all.find((st) => st.id === viewing.stackId) ??
      holding(viewing.centreId) ??
      viewing.ids.map(holding).find((st) => st !== undefined) ??
      null
    );
  }, [columns, viewing]);

  // Follow the stack (its id and cards) so the next change is looked up from where the view is now.
  useEffect(() => {
    if (!viewing || !viewedStack) return;
    const ids = viewedStack.cards.map((c) => c.id);
    if (viewedStack.id === viewing.stackId && ids.join() === viewing.ids.join()) return;
    setViewing({ ...viewing, stackId: viewedStack.id, ids });
  }, [viewing, viewedStack]);

  useEffect(() => {
    if (!viewing || viewedStack) return;
    const mine = selfDeleted.current !== null && viewing.ids.includes(selfDeleted.current);
    if (!mine) useUi.getState().showToast('Карточку удалили');
    selfDeleted.current = null;
    setViewing(null);
  }, [viewing, viewedStack]);

  const openView = (stack: CardStack) =>
    setViewing({ stackId: stack.id, centreId: stack.top.id, ids: stack.cards.map((c) => c.id) });
  const onCentreChange = (id: string) => setViewing((v) => (v && v.centreId !== id ? { ...v, centreId: id } : v));

  // Esc: the view first, then the board. F closes the board unless the user is typing. Returns true if handled.
  const onKey = (e: { key: string; code: string; repeat: boolean; target: EventTarget | null } & ModifierKeys) => {
    if (adding || editingId) return false; // the dialog owns the keyboard
    if (e.key === 'Escape') {
      if (viewing) setViewing(null);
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

  const dragSource = (card: CardDto) =>
    isAdmin
      ? {
          draggable: true,
          onDragStart: (e: DragEvent<HTMLElement>) => {
            e.stopPropagation(); // a stack's top card sits inside the stack
            const payload: DragPayload = { cardId: card.id, type: card.type, whole: true };
            dragging.current = payload;
            e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
            e.dataTransfer.effectAllowed = 'move';
          },
          onDragEnd: () => {
            dragging.current = null;
            setDropTargetId(null);
          },
        }
      : {};

  const merge = async (p: DragPayload, target: CardStack) => {
    if (!roomId) return;
    const body = { sourceId: p.cardId, targetId: target.top.id, whole: p.whole };
    await stackAction(() => api.mergeStacks(roomId, body), 'Не удалось объединить карточки');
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

  /** Click / Enter / Space on a card or a stack opens its view. */
  const viewable = (stack: CardStack) => ({
    role: 'button',
    tabIndex: 0,
    onClick: () => openView(stack),
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
        e.preventDefault();
        openView(stack);
      }
    },
  });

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
        <span className="board-overlay-hint">Esc / F — закрыть · клик — посмотреть · ✎ — править</span>
        <VotingHead roomId={roomId} />
        <Button className="btn-small" onClick={() => setAdding(true)}>
          + Карточка
        </Button>
        <Button className="btn-small" onClick={closeModal}>
          Закрыть
        </Button>
      </div>
      <div className="board-columns">
        {columns.map(({ type, count, stacks }) => (
          <section key={type} className="board-column" aria-label={CARD_TYPE_LABELS[type]} style={colorStyle(type)}>
            <h3 className="board-column-title">
              {CARD_TYPE_LABELS[type]} <span className="board-column-count">{count}</span>
            </h3>
            <div className="board-column-list">
              {stacks.map((stack) => {
                const { top } = stack;
                const dropClass = dropTargetId === stack.id ? ' drop-target' : '';
                const mine = mineClass(selectMyUnitVotes(myVotes, stack));
                const edit = !voting && (isAdmin || top.author.id === selfId) && <EditButton onEdit={() => setEditingId(top.id)} />;
                if (stack.cards.length === 1)
                  return (
                    <div
                      key={stack.id}
                      className={`board-card board-viewable${mine}${dropClass}`}
                      style={colorStyle(top.type)}
                      {...viewable(stack)}
                      {...dragSource(top)}
                      {...dropTarget(stack)}
                    >
                      <CardFace card={top} votes={stack.votes} footer={<VoteStepper stack={stack} />} />
                      {edit}
                    </div>
                  );
                const edges = Math.min(stack.cards.length - 1, MAX_EDGES);
                return (
                  <div
                    key={stack.id}
                    className={`board-stack board-viewable${dropClass}`}
                    style={colorStyle(top.type)}
                    {...viewable(stack)}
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
                      <div className={`board-card board-stack-top${mine}`} {...dragSource(top)}>
                        <CardFace card={top} votes={stack.votes} footer={<VoteStepper stack={stack} />} />
                        <span className="board-stack-badge" title={`Карточек в стопке: ${stack.cards.length}`}>
                          ×{stack.cards.length}
                        </span>
                        {edit}
                      </div>
                    </div>
                  </div>
                );
              })}
              {count === 0 && <p className="board-column-empty">Пока пусто</p>}
            </div>
          </section>
        ))}
      </div>

      {viewing && viewedStack && (
        <CardView
          stack={viewedStack}
          initialId={viewing.centreId}
          onCentreChange={onCentreChange}
          onClose={() => setViewing(null)}
          onEdit={setEditingId}
        />
      )}
      {editingId && (
        <CardEditModal
          cardId={editingId}
          onClose={() => setEditingId(null)}
          onDeleting={(id) => {
            selfDeleted.current = id;
          }}
        />
      )}
      {adding && <CardModalView initialType="good" onClose={() => setAdding(false)} />}
    </div>
  );
}

type ModifierKeys = { ctrlKey: boolean; metaKey: boolean; altKey: boolean };

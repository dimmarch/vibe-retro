import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { CardDto, CardStack } from '@campfire/shared';
import { api } from '../api/client';
import { selectIsAdmin, useRoom } from '../state/room';
import { Button } from './Button';
import { CardFace, colorStyle, EditButton, mineClass, stackAction, VoteStepper } from './BoardCardFace';
import { ringLayout, type RingSlot } from './cardViewLayout';

/** Board size used before (or without) a layout measurement, px. */
const FALLBACK = { w: 1350, h: 680 };

/**
 * Ellipse radii, px, of the rings for a board of `w`×`h`. The outer ring hugs the board's edge (half a satellite
 * in from it); the inner one sits between it and the main card with room for a satellite on either side.
 */
function radii(w: number, h: number, outer: boolean) {
  if (!outer) return [{ rx: Math.min(0.3 * w, w / 2 - 110), ry: Math.min(0.3 * h, h / 2 - 70) }];
  return [
    { rx: 0.28 * w, ry: 0.27 * h },
    { rx: w / 2 - 90, ry: h / 2 - 55 },
  ];
}

/**
 * Full-board view of one card, or of a stack: `initialId` large in the centre, the rest around it (≤ 8 on the inner
 * ring, the rest on the outer one), in a random order fixed for the view's lifetime. Clicking a satellite brings it
 * to the centre (the view only; the stack's order stays). `stack` is always the live one.
 */
export function CardView({
  stack,
  initialId,
  onClose,
  onEdit,
  onCentreChange,
}: {
  stack: CardStack;
  initialId: string;
  onClose(): void;
  onEdit(cardId: string): void;
  /** The card in the centre changed (picked, or the previous one left the stack). */
  onCentreChange?(cardId: string): void;
}) {
  const voting = useRoom((s) => s.voting);
  const isAdmin = useRoom(selectIsAdmin);
  const selfId = useRoom((s) => s.selfId);
  const mayEdit = (card: CardDto) => !voting && (isAdmin || card.author.id === selfId);
  const myVotes = useRoom((s) => s.myVotes);
  const [mainPick, setMainPick] = useState(initialId);
  const mainId = stack.cards.some((c) => c.id === mainPick) ? mainPick : stack.top.id;
  const main = stack.cards.find((c) => c.id === mainId)!;
  const satellites = stack.cards.filter((c) => c.id !== mainId);
  const centreChanged = useRef(onCentreChange);
  centreChanged.current = onCentreChange;
  useEffect(() => {
    centreChanged.current?.(mainId);
  }, [mainId]);

  // Slots are handed out once per card and kept across re-renders; only cards new to the view get fresh ones.
  const slots = useRef<Map<string, RingSlot> | null>(null);
  if (slots.current === null) slots.current = ringLayout(satellites.map((c) => c.id), Math.random);
  const fresh = satellites.filter((c) => !slots.current!.has(c.id)).map((c) => c.id);
  if (fresh.length) for (const [id, slot] of ringLayout(fresh, Math.random)) slots.current.set(id, slot);

  const rootRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(FALLBACK);
  useLayoutEffect(() => {
    const measure = () => {
      const el = rootRef.current;
      if (el && el.clientWidth > 0 && el.clientHeight > 0) setSize({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const swap = (id: string) => {
    const map = slots.current!;
    const slot = map.get(id);
    if (slot) map.set(mainId, slot);
    map.delete(id);
    setMainPick(id);
  };

  const hasOuter = satellites.some((c) => slots.current!.get(c.id)?.ring === 1);
  const rings = radii(size.w, size.h, hasOuter);

  return (
    <div className="card-view" ref={rootRef} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <Button className="btn-small card-view-close" aria-label="Закрыть просмотр" onClick={onClose}>
        ✕
      </Button>
      <div
        className={`board-card card-view-main${mineClass(myVotes[main.id] ?? 0)}`}
        style={colorStyle(main.type)}
        onClick={(e) => e.stopPropagation()}
      >
        <CardFace card={main} votes={main.votes} footer={<VoteStepper stack={stack} />} />
        {stack.cards.length > 1 && (
          <span className="board-stack-badge" title={`Карточек в стопке: ${stack.cards.length}`}>
            ×{stack.cards.length}
          </span>
        )}
        {mayEdit(main) && <EditButton onEdit={() => onEdit(main.id)} />}
      </div>
      {satellites.map((card) => {
        const slot = slots.current!.get(card.id)!;
        const { rx, ry } = rings[slot.ring] ?? rings[0]!;
        const x = Math.cos(slot.angle) * rx;
        const y = Math.sin(slot.angle) * ry;
        return (
          <div
            key={card.id}
            className={`board-card card-view-sat card-view-sat--${slot.ring}${mineClass(myVotes[card.id] ?? 0)}`}
            role="button"
            tabIndex={0}
            style={
              {
                ...colorStyle(card.type),
                transform: `translate(calc(-50% + ${x.toFixed(1)}px), calc(-50% + ${y.toFixed(1)}px)) rotate(${slot.rotate.toFixed(1)}deg)`,
              } as CSSProperties
            }
            onClick={(e) => {
              e.stopPropagation();
              swap(card.id);
            }}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                e.preventDefault();
                swap(card.id);
              }
            }}
          >
            <CardFace card={card} votes={card.votes} />
            {mayEdit(card) && <EditButton onEdit={() => onEdit(card.id)} />}
            {isAdmin && (
              // Buttons act on the card; their clicks must not bring it to the centre.
              <div className="board-stack-actions" onClick={(e) => e.stopPropagation()}>
                <Button
                  className="btn-small"
                  onClick={() => void stackAction(() => api.unstackCard(card.id), 'Не удалось выполнить действие')}
                >
                  Вынуть
                </Button>
                {card.id !== stack.top.id && (
                  <Button
                    className="btn-small"
                    onClick={() => void stackAction(() => api.stackTop(card.id), 'Не удалось выполнить действие')}
                  >
                    Наверх
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })}
      <div className="card-view-hint">клик мимо / Esc — назад к доске</div>
    </div>
  );
}

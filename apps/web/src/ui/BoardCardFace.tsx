import { useState, type CSSProperties, type ReactNode } from 'react';
import { CARD_TYPE_COLORS, photoUrl, type CardDto, type CardStack, type CardType } from '@campfire/shared';
import { api } from '../api/client';
import { selectMyUnitVotes, useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from './Button';

/** Card face parts shared by the board and the card view. */

export const colorStyle = (t: CardType) => ({ '--card-color': CARD_TYPE_COLORS[t] }) as CSSProperties;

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
export function CardFace({ card, votes, footer }: { card: CardDto; votes: number; footer?: ReactNode }) {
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
export const useMyUnitVotes = (stack: CardStack) => useRoom((s) => selectMyUnitVotes(s.myVotes, stack));

/** `board-card--mine` for a unit (or a fan card) holding my vote. */
export const mineClass = (mine: number) => (mine > 0 ? ' board-card--mine' : '');

/**
 * While voting: «− N +», N = my pins in the unit; «−» takes one of mine back (the server picks which card of the unit
 * loses it), «+» pins a vote on the stack's top card. Before the pins are taken, a hint instead.
 * `tabIndex`: -1 for the enlarged copy's duplicate controls (keyboard users vote on the card itself).
 */
export function VoteStepper({ stack, tabIndex }: { stack: CardStack; tabIndex?: number }) {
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

/** Runs a stack operation and applies its result; true on success, a toast on failure. */
export async function stackAction(call: () => Promise<CardDto[]>, failure: string): Promise<boolean> {
  try {
    const updated = await call();
    if (updated.length) useRoom.getState().apply({ t: 'cards_updated', cards: updated });
    return true;
  } catch {
    useUi.getState().showToast(failure);
    return false;
  }
}

/** ✎ in a card's top-right corner; its click never reaches the card (which opens the view). */
export function EditButton({ onEdit }: { onEdit(): void }) {
  return (
    <button
      type="button"
      className="board-edit-btn"
      aria-label="Править"
      title="Править"
      onClick={(e) => {
        e.stopPropagation();
        onEdit();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <svg width="16" height="16" viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
        <rect x="5" y="0" width="2" height="1" fill="#ff8fa0" />
        <rect x="6" y="1" width="2" height="1" fill="#ff8fa0" />
        <rect x="4" y="1" width="2" height="1" fill="#ffd36b" />
        <rect x="3" y="2" width="4" height="1" fill="#ffd36b" />
        <rect x="2" y="3" width="4" height="1" fill="#ffd36b" />
        <rect x="1" y="4" width="4" height="1" fill="#ffd36b" />
        <rect x="1" y="5" width="3" height="1" fill="#ffd36b" />
        <rect x="0" y="6" width="2" height="2" fill="#140b04" />
      </svg>
    </button>
  );
}

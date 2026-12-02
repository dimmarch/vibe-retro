import { useState, type CSSProperties, type KeyboardEvent } from 'react';
import { CARD_TYPES, CARD_TYPE_COLORS, CARD_TYPE_LABELS, LIMITS, type CardType } from '@campfire/shared';
import { api } from '../api/client';
import { useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from './Button';
import { Modal } from './Modal';

/** Three coloured toggle buttons choosing the card type. */
export function TypeSwitch({
  value,
  onChange,
  disabled,
  title,
}: {
  value: CardType;
  onChange(t: CardType): void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <div className="type-switch" role="group" aria-label="Тип карточки" title={title}>
      {CARD_TYPES.map((t) => (
        <button
          key={t}
          type="button"
          className={`type-btn${t === value ? ' active' : ''}`}
          style={{ '--card-color': CARD_TYPE_COLORS[t] } as CSSProperties}
          aria-pressed={t === value}
          disabled={disabled}
          onClick={() => onChange(t)}
        >
          {CARD_TYPE_LABELS[t]}
        </button>
      ))}
    </div>
  );
}

/** Textarea with the `N/500` counter; Ctrl/Cmd+Enter calls `onSubmit`. */
export function CardTextArea({
  value,
  onChange,
  onSubmit,
}: {
  value: string;
  onChange(v: string): void;
  onSubmit(): void;
}) {
  const over = value.length > LIMITS.cardText;
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      onSubmit();
    }
  };
  return (
    <>
      <textarea
        className="card-text input"
        aria-label="Текст карточки"
        value={value}
        autoFocus
        rows={6}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className={`card-counter${over ? ' over' : ''}`}>
        {value.length}/{LIMITS.cardText}
      </div>
    </>
  );
}

export const cardTextValid = (text: string) => text.trim().length > 0 && text.length <= LIMITS.cardText;

type ViewProps = { initialType: CardType; onClose(): void };

/** New-card dialog (rendered only while open, so every opening starts blank). */
export function CardModalView({ initialType, onClose }: ViewProps) {
  const roomId = useRoom((s) => s.room?.id);
  const [type, setType] = useState<CardType>(initialType);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSubmit = cardTextValid(text) && !busy && !!roomId;

  const submit = async () => {
    if (!canSubmit || !roomId) return;
    setBusy(true);
    setError(null);
    try {
      const card = await api.createCard(roomId, { type, text: text.trim() });
      // Show it right away; the echoed card_created merges by id + updatedAt.
      useRoom.getState().apply({ t: 'card_created', card });
      onClose();
    } catch {
      setError('Не удалось сохранить карточку. Попробуй ещё раз.');
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Новая карточка" className="card-modal">
      <div className="card-sheet" style={{ '--card-color': CARD_TYPE_COLORS[type] } as CSSProperties}>
        <TypeSwitch value={type} onChange={setType} />
        <CardTextArea value={text} onChange={setText} onSubmit={() => void submit()} />
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="card-actions">
        <span className="card-hint">Ctrl+Enter — ОК</span>
        <Button onClick={onClose}>Отмена</Button>
        <Button disabled={!canSubmit} onClick={() => void submit()}>
          ОК
        </Button>
      </div>
    </Modal>
  );
}

/** The card modal of the room: open while `useUi.modal === 'card'`. */
export function CardModal() {
  const open = useUi((s) => s.modal === 'card');
  const draftType = useUi((s) => s.cardDraftType);
  const closeModal = useUi((s) => s.closeModal);
  if (!open) return null;
  return <CardModalView initialType={draftType ?? 'good'} onClose={closeModal} />;
}

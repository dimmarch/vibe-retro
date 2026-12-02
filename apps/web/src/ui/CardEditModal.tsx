import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { CARD_TYPE_COLORS, type CardType } from '@campfire/shared';
import { api } from '../api/client';
import { useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from './Button';
import { CardTextArea, cardTextValid, TypeSwitch } from './CardModal';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';

const status = (e: unknown) => (e as { status?: unknown } | null)?.status;

/**
 * Edit dialog of one card: text, type, delete. Closes itself (via `onClose`) once saved or deleted, when someone
 * else deletes the card, and when voting starts (no edits while voting).
 */
export function CardEditModal({
  cardId,
  onClose,
  onDeleting,
}: {
  cardId: string;
  onClose(): void;
  /** The user confirmed deleting the card here; called before the request is sent. */
  onDeleting?(cardId: string): void;
}) {
  const card = useRoom((s) => s.cards[cardId]);
  const voting = useRoom((s) => s.voting);
  const [text, setText] = useState(() => card?.text ?? '');
  /** null: not changed here, follows the card's current type. */
  const [localType, setLocalType] = useState<CardType | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const selfDeleting = useRef(false);
  const closed = useRef(false);
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    onClose();
  };

  const gone = !card;
  useEffect(() => {
    if (!gone) return;
    if (!selfDeleting.current) useUi.getState().showToast('Карточку удалили');
    close();
  });
  useEffect(() => {
    if (!voting) return;
    useUi.getState().showToast('Началось голосование — правка закрыта');
    close();
  });

  if (!card) return null;
  const type = localType ?? card.type;
  const canSave = cardTextValid(text) && !busy;

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.updateCard(card.id, { text: text.trim(), type });
      useRoom.getState().apply({ t: 'card_updated', card: updated });
      close();
    } catch (e) {
      // 404: someone deleted it meanwhile — dropping it locally closes the dialog with a toast.
      if (status(e) === 404) useRoom.getState().apply({ t: 'card_deleted', cardId: card.id });
      else {
        setError('Не удалось сохранить. Попробуй ещё раз.');
        setBusy(false);
      }
    }
  };

  const remove = async () => {
    setConfirming(false);
    selfDeleting.current = true;
    // Before the request: the server's broadcast can arrive before its response.
    onDeleting?.(card.id);
    try {
      await api.deleteCard(card.id);
      useRoom.getState().apply({ t: 'card_deleted', cardId: card.id });
    } catch (e) {
      if (status(e) === 404) useRoom.getState().apply({ t: 'card_deleted', cardId: card.id });
      else {
        selfDeleting.current = false;
        setError('Не удалось удалить карточку.');
      }
    }
  };

  return (
    <>
      <Modal
        open
        onClose={close}
        title="Карточка"
        className="card-modal"
        headerAction={
          <Button className="btn-small btn-danger" onClick={() => setConfirming(true)}>
            Удалить
          </Button>
        }
      >
        <div className="card-sheet" style={{ '--card-color': CARD_TYPE_COLORS[type] } as CSSProperties}>
          <TypeSwitch value={type} onChange={setLocalType} />
          <CardTextArea value={text} onChange={setText} onSubmit={() => void save()} />
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="card-actions">
          <span className="card-hint">Ctrl+Enter — сохранить</span>
          <Button onClick={close}>Отмена</Button>
          <Button disabled={!canSave} onClick={() => void save()}>
            Сохранить
          </Button>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirming}
        title="Удалить карточку?"
        confirmLabel="Удалить"
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

import { Button } from './Button';
import { Modal } from './Modal';

type Props = {
  open: boolean;
  title: string;
  confirmLabel?: string;
  onConfirm(): void;
  onCancel(): void;
};

/** Small in-game yes/no dialog (never window.confirm). Esc cancels. */
export function ConfirmDialog({ open, title, confirmLabel = 'Да', onConfirm, onCancel }: Props) {
  return (
    <Modal open={open} onClose={onCancel} title={title} className="confirm-modal">
      <div className="card-actions">
        <Button autoFocus onClick={onCancel}>
          Отмена
        </Button>
        <Button className="btn-danger" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

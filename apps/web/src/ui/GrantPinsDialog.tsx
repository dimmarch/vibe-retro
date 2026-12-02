import { useState } from 'react';
import { SETTINGS_LIMITS } from '@campfire/shared';
import { ApiError, api } from '../api/client';
import { useUi } from '../state/ui';
import { Button } from './Button';
import { Modal } from './Modal';

type Props = { roomId: string; userId: string; name: string; onClose(): void };

/** Admin dialog: give `name` extra pins (1..20). Render only while open, so it starts at 1 each time. */
export function GrantPinsDialog({ roomId, userId, name, onClose }: Props) {
  const [raw, setRaw] = useState('1');
  const [busy, setBusy] = useState(false);
  const [min, max] = SETTINGS_LIMITS.grant;
  const n = Number(raw);
  const valid = raw.trim() !== '' && Number.isInteger(n) && n >= min && n <= max;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await api.grantPins(roomId, userId, n);
      useUi.getState().showToast(`Выдано ${name}: +${n}`);
      onClose();
    } catch (e) {
      useUi.getState().showToast(e instanceof ApiError ? e.message : 'Не удалось выдать булавки');
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Выдать булавки: ${name}`} className="confirm-modal">
      <form
        className="settings-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input
          className="input"
          type="number"
          aria-label="Сколько булавок"
          min={min}
          max={max}
          value={raw}
          autoFocus
          onChange={(e) => setRaw(e.target.value)}
        />
        <div className="card-actions">
          <Button type="button" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={!valid || busy}>
            Выдать
          </Button>
        </div>
      </form>
    </Modal>
  );
}

import { useState } from 'react';
import { SETTINGS_LIMITS, type RoomSettings } from '@campfire/shared';
import { ApiError, api } from '../api/client';
import { useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from './Button';
import { Modal } from './Modal';

const inRange = (raw: string, [min, max]: readonly [number, number]): boolean => {
  const n = Number(raw);
  return raw.trim() !== '' && Number.isInteger(n) && n >= min && n <= max;
};

/** Admin-only room settings dialog (opened via the HUD gear). Mounted only while open, so it always starts from the current values. */
export function RoomSettingsModal({ roomId }: { roomId: string }) {
  const open = useUi((s) => s.modal === 'settings');
  const close = () => useUi.getState().closeModal();
  return (
    <Modal open={open} onClose={close} title="Настройки комнаты">
      <SettingsForm roomId={roomId} onClose={close} />
    </Modal>
  );
}

function SettingsForm({ roomId, onClose }: { roomId: string; onClose(): void }) {
  const current = useRoom((s) => s.settings);
  const [pins, setPins] = useState(String(current.pinsPerUser));
  const [maxVotes, setMaxVotes] = useState(String(current.maxVotesPerCard));
  const [one, setOne] = useState(current.oneVotePerCard);
  const [busy, setBusy] = useState(false);

  const valid = inRange(pins, SETTINGS_LIMITS.pinsPerUser) && inRange(maxVotes, SETTINGS_LIMITS.maxVotesPerCard);
  const patch: Partial<RoomSettings> = {};
  if (valid && Number(pins) !== current.pinsPerUser) patch.pinsPerUser = Number(pins);
  if (valid && Number(maxVotes) !== current.maxVotesPerCard) patch.maxVotesPerCard = Number(maxVotes);
  if (one !== current.oneVotePerCard) patch.oneVotePerCard = one;
  const changed = Object.keys(patch).length > 0;

  const save = async () => {
    setBusy(true);
    try {
      await api.setSettings(roomId, patch);
      onClose();
    } catch (e) {
      useUi.getState().showToast(e instanceof ApiError ? e.message : 'Не удалось сохранить настройки');
      setBusy(false);
    }
  };

  return (
    <form
      className="settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && changed && !busy) void save();
      }}
    >
      <label className="settings-row">
        <span className="field-label">Булавок на человека</span>
        <input
          className="input"
          type="number"
          min={SETTINGS_LIMITS.pinsPerUser[0]}
          max={SETTINGS_LIMITS.pinsPerUser[1]}
          value={pins}
          onChange={(e) => setPins(e.target.value)}
        />
      </label>
      <label className="settings-row">
        <span className="field-label">Максимум голосов на карточку</span>
        <input
          className="input"
          type="number"
          min={SETTINGS_LIMITS.maxVotesPerCard[0]}
          max={SETTINGS_LIMITS.maxVotesPerCard[1]}
          value={maxVotes}
          onChange={(e) => setMaxVotes(e.target.value)}
        />
      </label>
      <label className="settings-row settings-check">
        <input type="checkbox" checked={one} onChange={(e) => setOne(e.target.checked)} />
        <span className="field-label">Один голос на карточку</span>
      </label>
      <div className="card-actions">
        <Button type="button" onClick={onClose}>
          Отмена
        </Button>
        <Button type="submit" disabled={!valid || !changed || busy}>
          Сохранить
        </Button>
      </div>
    </form>
  );
}

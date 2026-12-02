import { useState } from 'react';
import type { RoomSettings } from '@campfire/shared';
import { ApiError, api } from '../api/client';
import { useRoom } from '../state/room';
import { useUi } from '../state/ui';
import { Button } from './Button';
import { Modal } from './Modal';
import { RoomSettingsFields, draftOf, parseDraft } from './RoomSettingsFields';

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
  const [draft, setDraft] = useState(() => draftOf(current));
  const [busy, setBusy] = useState(false);

  const parsed = parseDraft(draft);
  const valid = parsed !== null;
  const patch: Partial<RoomSettings> = {};
  if (parsed) {
    if (parsed.pinsPerUser !== current.pinsPerUser) patch.pinsPerUser = parsed.pinsPerUser;
    if (parsed.maxVotesPerCard !== current.maxVotesPerCard) patch.maxVotesPerCard = parsed.maxVotesPerCard;
  }
  if (draft.one !== current.oneVotePerCard) patch.oneVotePerCard = draft.one;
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
      <RoomSettingsFields value={draft} onChange={setDraft} />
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

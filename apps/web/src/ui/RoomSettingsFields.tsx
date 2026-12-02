import { SETTINGS_LIMITS, type RoomSettings } from '@campfire/shared';

/** Form state for the room settings: numbers stay strings while the user types. */
export type SettingsDraft = { pins: string; maxVotes: string; one: boolean };

export const draftOf = (s: RoomSettings): SettingsDraft => ({
  pins: String(s.pinsPerUser),
  maxVotes: String(s.maxVotesPerCard),
  one: s.oneVotePerCard,
});

const inRange = (raw: string, [min, max]: readonly [number, number]): boolean => {
  const n = Number(raw);
  return raw.trim() !== '' && Number.isInteger(n) && n >= min && n <= max;
};

/** The settings the draft describes, or null when a value is outside SETTINGS_LIMITS. */
export const parseDraft = (d: SettingsDraft): RoomSettings | null =>
  inRange(d.pins, SETTINGS_LIMITS.pinsPerUser) && inRange(d.maxVotes, SETTINGS_LIMITS.maxVotesPerCard)
    ? { pinsPerUser: Number(d.pins), maxVotesPerCard: Number(d.maxVotes), oneVotePerCard: d.one }
    : null;

export function RoomSettingsFields({ value, onChange }: { value: SettingsDraft; onChange(d: SettingsDraft): void }) {
  return (
    <>
      <label className="settings-row">
        <span className="field-label">Булавок на человека</span>
        <input
          className="input"
          type="number"
          min={SETTINGS_LIMITS.pinsPerUser[0]}
          max={SETTINGS_LIMITS.pinsPerUser[1]}
          value={value.pins}
          onChange={(e) => onChange({ ...value, pins: e.target.value })}
        />
      </label>
      <label className="settings-row">
        <span className="field-label">Максимум голосов на карточку</span>
        <input
          className="input"
          type="number"
          min={SETTINGS_LIMITS.maxVotesPerCard[0]}
          max={SETTINGS_LIMITS.maxVotesPerCard[1]}
          value={value.maxVotes}
          onChange={(e) => onChange({ ...value, maxVotes: e.target.value })}
        />
      </label>
      <label className="settings-row settings-check">
        <input className="checkbox" type="checkbox" checked={value.one} onChange={(e) => onChange({ ...value, one: e.target.checked })} />
        <span className="field-label">Один голос на карточку</span>
      </label>
    </>
  );
}

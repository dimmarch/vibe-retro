import { photoUrl, type Avatar } from '@campfire/shared';
import { Button } from './Button';

type Props = {
  presets: string[];
  selected: Avatar | null;
  uploading: boolean;
  uploadError: string | null;
  onSelectPreset(ref: string): void;
  onMore(): void;
  onUpload(file: File): void;
};

export function PhotoPicker({ presets, selected, uploading, uploadError, onSelectPreset, onMore, onUpload }: Props) {
  return (
    <div className="stack photo-picker">
      <span className="field-label">Фото</span>
      <div>
        <label className="btn upload-btn" htmlFor="intro-upload">
          {uploading ? 'Загрузка…' : 'Загрузить своё'}
        </label>
        <input
          id="intro-upload"
          className="visually-hidden"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={uploading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onUpload(file);
          }}
        />
        {uploadError && <p className="error">{uploadError}</p>}
      </div>
      <div className="preset-grid">
        {presets.map((ref, i) => {
          const active = selected?.kind === 'preset' && selected.ref === ref;
          return (
            <button
              key={ref}
              type="button"
              className={`preset${active ? ' active' : ''}`}
              aria-label={`Фото ${i + 1}`}
              aria-pressed={active}
              onClick={() => onSelectPreset(ref)}
            >
              <img src={photoUrl({ kind: 'preset', ref })} alt="" />
            </button>
          );
        })}
      </div>
      <Button onClick={onMore}>Другие 5</Button>
    </div>
  );
}

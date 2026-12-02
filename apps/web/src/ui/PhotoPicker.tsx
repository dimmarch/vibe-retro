import { photoUrl, type Avatar, type GalleryPhotoDto } from '@campfire/shared';

type Props = {
  presets: string[];
  gallery: GalleryPhotoDto[];
  /** An upload outside the gallery (fresh or worn), shown first and never deletable here. */
  extraUpload: string | null;
  myId: string | null;
  selected: Avatar | null;
  uploading: boolean;
  uploadError: string | null;
  onSelect(avatar: Avatar): void;
  onDelete(ref: string): void;
  onUpload(file: File): void;
};

type Cell = { avatar: Avatar; deletable: boolean };

export function PhotoPicker({
  presets,
  gallery,
  extraUpload,
  myId,
  selected,
  uploading,
  uploadError,
  onSelect,
  onDelete,
  onUpload,
}: Props) {
  const cells: Cell[] = [
    ...(extraUpload ? [{ avatar: { kind: 'upload' as const, ref: extraUpload }, deletable: false }] : []),
    ...gallery.map((p) => ({
      avatar: { kind: 'upload' as const, ref: p.ref },
      deletable: myId !== null && p.authorId === myId,
    })),
    ...presets.map((ref) => ({ avatar: { kind: 'preset' as const, ref }, deletable: false })),
  ];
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
        {cells.map(({ avatar, deletable }, i) => {
          const active = selected?.kind === avatar.kind && selected.ref === avatar.ref;
          return (
            <div key={`${avatar.kind}:${avatar.ref}`} className="preset-cell">
              <button
                type="button"
                className={`preset${active ? ' active' : ''}`}
                aria-label={`Фото ${i + 1}`}
                aria-pressed={active}
                onClick={() => onSelect(avatar)}
              >
                <img src={photoUrl(avatar)} alt="" />
              </button>
              {deletable && (
                <button
                  type="button"
                  className="preset-delete"
                  aria-label="Удалить фото"
                  onClick={() => onDelete(avatar.ref)}
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

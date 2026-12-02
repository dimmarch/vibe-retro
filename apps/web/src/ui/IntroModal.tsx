import { useEffect, useRef, useState } from 'react';
import { LIMITS, newGearSeed, photoUrl, randomOutfit, type Avatar, type GalleryPhotoDto, type Outfit, type UserDto } from '@campfire/shared';
import { api, ApiError } from '../api/client';
import { useIdentity } from '../state/identity';
import { Button } from './Button';
import { CharacterPreview } from './CharacterPreview';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';
import { OutfitPicker } from './OutfitPicker';
import { PhotoPicker } from './PhotoPicker';

type Mode = 'create' | 'edit';
type Props = { open: boolean; mode: Mode; onDone(user: UserDto): void; onClose?(): void };

const noop = () => {};
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export function IntroModal({ open, mode, onDone, onClose }: Props) {
  return (
    <Modal
      open={open}
      onClose={onClose ?? noop}
      title={mode === 'create' ? 'Представьтесь' : 'Изменить себя'}
      className="intro-modal"
    >
      {/* Mounted only while open so every opening starts from fresh state. */}
      <IntroForm mode={mode} onDone={onDone} />
    </Modal>
  );
}

function IntroForm({ mode, onDone }: { mode: Mode; onDone(user: UserDto): void }) {
  const current = mode === 'edit' ? useIdentity.getState().user : null;
  const [name, setName] = useState(current?.name ?? '');
  const [avatar, setAvatar] = useState<Avatar | null>(current?.avatar ?? null);
  // The accessory seed lives apart from the outfit, so "Случайно" (a fresh outfit) keeps the accessories.
  const [outfit, setOutfit] = useState<Outfit>(() => {
    if (!current) return randomOutfit();
    const { gearSeed: _seed, ...clothes } = current.outfit;
    return clothes;
  });
  const [gearSeed, setGearSeed] = useState<string | null>(() =>
    current ? (current.outfit.gearSeed ?? null) : newGearSeed(),
  );
  const myId = useIdentity.getState().userId;
  const [presets, setPresets] = useState<string[]>([]);
  const [gallery, setGallery] = useState<GalleryPhotoDto[]>([]);
  // An upload to keep in the grid even when the gallery lacks it: the fresh one, or the worn one removed from the gallery.
  const [extra, setExtra] = useState<string | null>(current?.avatar.kind === 'upload' ? current.avatar.ref : null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previewRef = useRef<string | null>(null);

  const replacePreview = (url: string | null) => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = url;
    setLocalPreview(url);
  };
  useEffect(() => () => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
  }, []);

  useEffect(() => {
    let alive = true;
    const fail = (e: unknown) => {
      if (alive) setError(errorText(e, 'Не удалось загрузить фото'));
    };
    api.presetPhotos().then(({ ids }) => alive && setPresets(ids), fail);
    api.galleryPhotos().then(({ photos }) => alive && setGallery(photos), fail);
    return () => {
      alive = false;
    };
  }, []);

  const select = (next: Avatar) => {
    replacePreview(null);
    setUploadError(null);
    setAvatar(next);
  };

  const deletePhoto = async (ref: string) => {
    setConfirmDelete(null);
    setUploadError(null);
    const drop = () => setGallery((g) => g.filter((p) => p.ref !== ref));
    try {
      await api.deletePhoto(ref);
      drop();
    } catch (e) {
      // Already gone from the gallery: nothing left to remove.
      if (e instanceof ApiError && e.status === 404) drop();
      else setUploadError(errorText(e, 'Не удалось удалить фото'));
    }
  };

  const upload = async (file: File) => {
    setUploadError(null);
    replacePreview(URL.createObjectURL(file));
    setUploading(true);
    try {
      const { ref } = await api.uploadPhoto(file);
      // Show the server's cropped 256×256 photo, as everyone else will see it.
      replacePreview(null);
      setExtra(ref);
      setAvatar({ kind: 'upload', ref });
    } catch (e) {
      replacePreview(null);
      setUploadError(errorText(e, 'Не удалось загрузить фото'));
    } finally {
      setUploading(false);
    }
  };

  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0 && avatar !== null && !uploading && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const body = { name: trimmed, avatar, outfit: gearSeed ? { ...outfit, gearSeed } : outfit };
      const userId = useIdentity.getState().userId;
      const user = mode === 'edit' && userId ? await api.updateUser(userId, body) : await api.createUser(body);
      useIdentity.getState().setUser(user);
      onDone(user);
    } catch (e) {
      setError(errorText(e, 'Не удалось сохранить'));
      setBusy(false);
    }
  };

  const extraUpload = extra && !gallery.some((p) => p.ref === extra) ? extra : null;
  const faceUrl = localPreview ?? (avatar ? photoUrl(avatar) : null);

  return (
    <form
      className="intro"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="stack">
        <label htmlFor="intro-name" className="field-label">
          Имя
        </label>
        <input
          id="intro-name"
          className="input"
          autoFocus
          maxLength={LIMITS.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <PhotoPicker
          presets={presets}
          gallery={gallery}
          extraUpload={extraUpload}
          myId={myId}
          selected={avatar}
          uploading={uploading}
          uploadError={uploadError}
          onSelect={select}
          onDelete={setConfirmDelete}
          onUpload={(file) => void upload(file)}
        />
      </div>
      <div className="stack">
        {/* Without a stored seed the accessories are seeded by the user id, as everyone else sees them. */}
        <CharacterPreview outfit={outfit} avatarUrl={faceUrl} gearSeed={gearSeed ?? current?.id ?? null} />
        <Button onClick={() => setGearSeed(newGearSeed())}>Обновить аксессуары</Button>
        <OutfitPicker outfit={outfit} onChange={setOutfit} />
      </div>
      <div className="intro-footer">
        {error && <p className="error">{error}</p>}
        <Button type="submit" disabled={!canSubmit}>
          {mode === 'create' ? 'К костру' : 'Сохранить'}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmDelete !== null}
        title="Убрать фото из общей галереи? У тех, кто его уже выбрал, оно останется."
        onConfirm={() => confirmDelete && void deletePhoto(confirmDelete)}
        onCancel={() => setConfirmDelete(null)}
      />
    </form>
  );
}

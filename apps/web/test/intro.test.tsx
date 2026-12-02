import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Outfit } from '@campfire/shared';

vi.mock('../src/api/client', () => {
  class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  }
  return {
    api: {
      createUser: vi.fn(),
      updateUser: vi.fn(),
      uploadPhoto: vi.fn(),
      presetPhotos: vi.fn(),
      galleryPhotos: vi.fn(),
      deletePhoto: vi.fn(),
      getUser: vi.fn(),
    },
    ApiError,
    USER_ID_KEY: 'campfire.userId',
  };
});

// WebGL is not available in jsdom: replace the 3D preview with a probe exposing its props.
vi.mock('../src/ui/CharacterPreview', () => ({
  CharacterPreview: ({ outfit, avatarUrl, gearSeed }: { outfit: Outfit; avatarUrl: string | null; gearSeed?: string | null }) => (
    <div
      data-testid="preview"
      data-outfit={JSON.stringify(outfit)}
      data-avatar={avatarUrl ?? ''}
      data-gear={gearSeed ?? ''}
    />
  ),
}));

import { api, ApiError } from '../src/api/client';
import { IntroModal } from '../src/ui/IntroModal';
import { useIdentity } from '../src/state/identity';

const previewGear = () => screen.getByTestId('preview').dataset.gear!;
const previewOutfit = () => JSON.parse(screen.getByTestId('preview').dataset.outfit!) as Outfit;

beforeEach(() => {
  vi.mocked(api.presetPhotos).mockReset().mockResolvedValue({ ids: ['p1', 'p2', 'p3', 'p4', 'p5'] });
  vi.mocked(api.galleryPhotos).mockReset().mockResolvedValue({ photos: [] });
  vi.mocked(api.deletePhoto).mockReset().mockResolvedValue(undefined);
  vi.mocked(api.createUser).mockReset();
  vi.mocked(api.updateUser).mockReset();
  vi.mocked(api.uploadPhoto).mockReset();
  useIdentity.setState({ userId: null, user: null, status: 'anonymous' });
  URL.createObjectURL = vi.fn(() => 'blob:local-preview');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('IntroModal', () => {
  it('enables "К костру" only with a name and a photo', async () => {
    const user = userEvent.setup();
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    const go = screen.getByRole('button', { name: 'К костру' });
    expect(go).toBeDisabled();

    await user.type(screen.getByLabelText('Имя'), 'Дима');
    expect(go).toBeDisabled();

    await user.click(await screen.findByRole('button', { name: 'Фото 2' }));
    expect(screen.getByRole('button', { name: 'Фото 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('preview').dataset.avatar).toBe('/api/presets/photos/p2');
    expect(go).toBeEnabled();

    await user.clear(screen.getByLabelText('Имя'));
    await user.type(screen.getByLabelText('Имя'), '   ');
    expect(go).toBeDisabled();
  });

  it('"Случайно" changes the outfit', async () => {
    const user = userEvent.setup();
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    expect(previewOutfit()).toEqual({ top: 'vest', topColor: 'gray', bottom: 'pants', bottomColor: 'gray' });
    expect(screen.getByText('Жилетка')).toBeInTheDocument();

    vi.mocked(Math.random).mockReturnValue(0);
    await user.click(screen.getByRole('button', { name: 'Случайно' }));
    expect(previewOutfit()).toEqual({ top: 'tshirt', topColor: 'red', bottom: 'jeans', bottomColor: 'red' });
    expect(screen.getByText('Футболка')).toBeInTheDocument();
    expect(screen.getByText('Джинсы')).toBeInTheDocument();
  });

  it('arrows cycle kinds and palette squares set colors', async () => {
    const user = userEvent.setup();
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Верх: следующий' }));
    expect(screen.getByText('Футболка')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Низ: предыдущий' }));
    expect(screen.getByText('Шорты')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Цвет верха: синий' }));
    expect(previewOutfit()).toEqual({ top: 'tshirt', topColor: 'blue', bottom: 'shorts', bottomColor: 'gray' });
  });

  it('shows every face in one grid, uploads first', async () => {
    vi.mocked(api.galleryPhotos).mockResolvedValue({ photos: [{ ref: 'g1.webp', authorId: 'x' }] });
    vi.mocked(api.presetPhotos).mockResolvedValue({ ids: ['p1', 'p2'] });
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    const first = await screen.findByRole('button', { name: 'Фото 1' });
    await screen.findByRole('button', { name: 'Фото 3' });
    expect(screen.queryByRole('button', { name: 'Фото 4' })).not.toBeInTheDocument();
    expect(first.querySelector('img')).toHaveAttribute('src', '/api/photos/g1.webp');
    expect(screen.getByRole('button', { name: 'Фото 2' }).querySelector('img')).toHaveAttribute(
      'src',
      '/api/presets/photos/p1',
    );
    expect(screen.queryByRole('button', { name: 'Другие 5' })).not.toBeInTheDocument();
    expect(api.presetPhotos).toHaveBeenCalledWith();
  });

  it('shows a delete cross only on my own uploads', async () => {
    useIdentity.setState({ userId: 'me', user: null, status: 'anonymous' });
    vi.mocked(api.galleryPhotos).mockResolvedValue({
      photos: [
        { ref: 'g1.webp', authorId: 'me' },
        { ref: 'g2.webp', authorId: 'other' },
      ],
    });
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    await screen.findByRole('button', { name: 'Фото 2' });
    expect(screen.getAllByRole('button', { name: 'Удалить фото' })).toHaveLength(1);
  });

  it('removes my photo after confirming', async () => {
    const user = userEvent.setup();
    useIdentity.setState({ userId: 'me', user: null, status: 'anonymous' });
    vi.mocked(api.galleryPhotos).mockResolvedValue({ photos: [{ ref: 'g1.webp', authorId: 'me' }] });
    vi.mocked(api.presetPhotos).mockResolvedValue({ ids: ['p1'] });
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Удалить фото' }));
    const confirm = screen.getByRole('dialog', {
      name: 'Убрать фото из общей галереи? У тех, кто его уже выбрал, оно останется.',
    });
    await user.click(within(confirm).getByRole('button', { name: 'Да' }));
    await waitFor(() => expect(api.deletePhoto).toHaveBeenCalledWith('g1.webp'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Фото 2' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Фото 1' }).querySelector('img')).toHaveAttribute(
      'src',
      '/api/presets/photos/p1',
    );
    expect(screen.queryByRole('dialog', { name: /Убрать фото/ })).not.toBeInTheDocument();
  });

  it('shows the error when deleting a photo fails', async () => {
    const user = userEvent.setup();
    useIdentity.setState({ userId: 'me', user: null, status: 'anonymous' });
    vi.mocked(api.galleryPhotos).mockResolvedValue({ photos: [{ ref: 'g1.webp', authorId: 'me' }] });
    vi.mocked(api.deletePhoto).mockRejectedValue(new ApiError(403, 'Нельзя удалить чужое фото'));
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Удалить фото' }));
    await user.click(screen.getByRole('button', { name: 'Да' }));
    expect(await screen.findByText('Нельзя удалить чужое фото')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Удалить фото' })).toBeInTheDocument();
  });

  it('Esc in the confirm closes only the confirm', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    useIdentity.setState({ userId: 'me', user: null, status: 'anonymous' });
    vi.mocked(api.galleryPhotos).mockResolvedValue({ photos: [{ ref: 'g1.webp', authorId: 'me' }] });
    render(<IntroModal open mode="create" onDone={vi.fn()} onClose={onClose} />);
    await user.click(await screen.findByRole('button', { name: 'Удалить фото' }));
    expect(screen.getByRole('dialog', { name: /Убрать фото/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /Убрать фото/ })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Представьтесь' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(api.deletePhoto).not.toHaveBeenCalled();
  });

  it('keeps the worn photo selectable when it is not in the gallery', async () => {
    const user = userEvent.setup();
    const me = {
      id: 'u7',
      name: 'Аня',
      avatar: { kind: 'upload' as const, ref: 'gone.webp' },
      outfit: { top: 'hoodie', topColor: 'teal', bottom: 'shorts', bottomColor: 'pink' } as Outfit,
    };
    useIdentity.setState({ userId: 'u7', user: me, status: 'ready' });
    render(<IntroModal open mode="edit" onDone={vi.fn()} />);
    await screen.findByRole('button', { name: 'Фото 6' });
    const worn = screen.getByRole('button', { name: 'Фото 1' });
    expect(worn.querySelector('img')).toHaveAttribute('src', '/api/photos/gone.webp');
    expect(worn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Удалить фото' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Фото 2' }));
    expect(screen.getByRole('button', { name: 'Фото 1' })).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: 'Фото 1' }));
    expect(screen.getByRole('button', { name: 'Фото 1' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('preview').dataset.avatar).toBe('/api/photos/gone.webp');
  });

  it('a fresh upload is the first, selected cell', async () => {
    const user = userEvent.setup();
    vi.mocked(api.uploadPhoto).mockResolvedValue({ ref: 'up1.webp' });
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    await screen.findByRole('button', { name: 'Фото 5' });
    await user.upload(screen.getByLabelText('Загрузить своё'), new File(['x'], 'me.png', { type: 'image/png' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Фото 1' }).querySelector('img')).toHaveAttribute(
        'src',
        '/api/photos/up1.webp',
      ),
    );
    expect(screen.getByRole('button', { name: 'Фото 1' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Фото 6' })).toBeInTheDocument();
  });

  it('shows an upload error under the upload button', async () => {
    const user = userEvent.setup();
    vi.mocked(api.uploadPhoto).mockRejectedValue(new ApiError(413, 'Файл больше 5 МБ'));
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    const file = new File(['x'], 'me.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Загрузить своё'), file);
    expect(await screen.findByText('Файл больше 5 МБ')).toBeInTheDocument();
    expect(api.uploadPhoto).toHaveBeenCalledWith(file);
  });

  it('previews the local file while uploading, then the server photo', async () => {
    const user = userEvent.setup();
    let resolveUpload!: (v: { ref: string }) => void;
    vi.mocked(api.uploadPhoto).mockReturnValue(new Promise((r) => (resolveUpload = r)));
    const created = { id: 'u1', name: 'Дима', avatar: { kind: 'upload' as const, ref: 'up1' }, outfit: {} as Outfit };
    vi.mocked(api.createUser).mockResolvedValue(created);
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    await user.type(screen.getByLabelText('Имя'), 'Дима');
    await user.upload(screen.getByLabelText('Загрузить своё'), new File(['x'], 'me.png', { type: 'image/png' }));
    expect(screen.getByTestId('preview').dataset.avatar).toBe('blob:local-preview');
    expect(screen.getByRole('button', { name: 'К костру' })).toBeDisabled();

    resolveUpload({ ref: 'up1' });
    await waitFor(() => expect(screen.getByTestId('preview').dataset.avatar).toBe('/api/photos/up1'));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-preview');
    expect(screen.getByRole('button', { name: 'К костру' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'К костру' }));
    await waitFor(() => expect(api.createUser).toHaveBeenCalled());
    expect(vi.mocked(api.createUser).mock.calls[0]![0].avatar).toEqual({ kind: 'upload', ref: 'up1' });
  });

  it('submit creates a user with a trimmed name and stores the id', async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    const created = { id: 'u42', name: 'Дима', avatar: { kind: 'preset' as const, ref: 'p1' }, outfit: {} as Outfit };
    vi.mocked(api.createUser).mockResolvedValue(created);
    render(<IntroModal open mode="create" onDone={onDone} />);
    await user.type(screen.getByLabelText('Имя'), '  Дима  ');
    await user.click(await screen.findByRole('button', { name: 'Фото 1' }));
    await user.click(screen.getByRole('button', { name: 'К костру' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(created));
    expect(api.createUser).toHaveBeenCalledWith({
      name: 'Дима',
      avatar: { kind: 'preset', ref: 'p1' },
      outfit: { ...previewOutfit(), gearSeed: previewGear() },
    });
    expect(localStorage.getItem('campfire.userId')).toBe('u42');
    expect(useIdentity.getState().userId).toBe('u42');
  });

  it('edit mode prefills current user and calls updateUser', async () => {
    const user = userEvent.setup();
    const me = {
      id: 'u7',
      name: 'Аня',
      avatar: { kind: 'upload' as const, ref: 'ph7' },
      outfit: { top: 'hoodie', topColor: 'teal', bottom: 'shorts', bottomColor: 'pink' } as Outfit,
    };
    useIdentity.setState({ userId: 'u7', user: me, status: 'ready' });
    vi.mocked(api.updateUser).mockResolvedValue({ ...me, name: 'Анна' });
    const onDone = vi.fn();
    render(<IntroModal open mode="edit" onDone={onDone} />);
    expect(screen.getByLabelText('Имя')).toHaveValue('Аня');
    expect(previewOutfit()).toEqual(me.outfit);
    expect(screen.getByTestId('preview').dataset.avatar).toBe('/api/photos/ph7');
    await user.clear(screen.getByLabelText('Имя'));
    await user.type(screen.getByLabelText('Имя'), 'Анна');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(api.updateUser).toHaveBeenCalledWith('u7', { name: 'Анна', avatar: me.avatar, outfit: me.outfit });
    expect(api.createUser).not.toHaveBeenCalled();
  });

  it('a new character shows accessories at once and «Обновить аксессуары» re-rolls them', async () => {
    const user = userEvent.setup();
    vi.mocked(api.createUser).mockResolvedValue({ id: 'u1', name: 'A', avatar: { kind: 'preset', ref: 'p1' }, outfit: {} as Outfit });
    render(<IntroModal open mode="create" onDone={vi.fn()} />);
    const first = previewGear();
    expect(first).not.toBe('');
    await user.click(screen.getByRole('button', { name: 'Обновить аксессуары' }));
    const second = previewGear();
    expect(second).not.toBe('');
    expect(second).not.toBe(first);
    await user.type(screen.getByLabelText('Имя'), 'A');
    await user.click(await screen.findByRole('button', { name: 'Фото 1' }));
    await user.click(screen.getByRole('button', { name: 'К костру' }));
    await waitFor(() => expect(api.createUser).toHaveBeenCalled());
    expect(vi.mocked(api.createUser).mock.calls[0]![0].outfit.gearSeed).toBe(second);
  });

  it('edit mode: a user without a gear seed keeps the id-seeded accessories until re-rolled', async () => {
    const user = userEvent.setup();
    const me = {
      id: 'u7',
      name: 'Аня',
      avatar: { kind: 'upload' as const, ref: 'ph7' },
      outfit: { top: 'hoodie', topColor: 'teal', bottom: 'shorts', bottomColor: 'pink' } as Outfit,
    };
    useIdentity.setState({ userId: 'u7', user: me, status: 'ready' });
    vi.mocked(api.updateUser).mockResolvedValue(me);
    render(<IntroModal open mode="edit" onDone={vi.fn()} />);
    expect(previewGear()).toBe('u7');
    await user.click(screen.getByRole('button', { name: 'Обновить аксессуары' }));
    const seed = previewGear();
    expect(seed).not.toBe('u7');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(api.updateUser).toHaveBeenCalled());
    expect(vi.mocked(api.updateUser).mock.calls[0]![1].outfit).toEqual({ ...me.outfit, gearSeed: seed });
  });

  it('edit mode keeps a stored gear seed', async () => {
    const user = userEvent.setup();
    const me = {
      id: 'u7',
      name: 'Аня',
      avatar: { kind: 'upload' as const, ref: 'ph7' },
      outfit: { top: 'hoodie', topColor: 'teal', bottom: 'shorts', bottomColor: 'pink', gearSeed: 's1' } as Outfit,
    };
    useIdentity.setState({ userId: 'u7', user: me, status: 'ready' });
    vi.mocked(api.updateUser).mockResolvedValue(me);
    render(<IntroModal open mode="edit" onDone={vi.fn()} />);
    expect(previewGear()).toBe('s1');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(api.updateUser).toHaveBeenCalled());
    expect(vi.mocked(api.updateUser).mock.calls[0]![1].outfit).toEqual(me.outfit);
  });
});

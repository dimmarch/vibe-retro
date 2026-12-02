import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RoomSettingsModal } from '../src/ui/RoomSettingsModal';
import { useRoom } from '../src/state/room';
import { useUi } from '../src/state/ui';
import { api, ApiError } from '../src/api/client';

const initialUi = useUi.getState();

beforeEach(() => {
  vi.restoreAllMocks();
  useUi.setState(initialUi, true);
  useUi.getState().openModal('settings');
  useRoom.getState().reset();
  useRoom.setState({ settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
});

const save = () => screen.getByRole('button', { name: 'Сохранить' });

describe('RoomSettingsModal', () => {
  it('shows current values and disables save while nothing changed', () => {
    render(<RoomSettingsModal roomId="r" />);
    expect(screen.getByLabelText('Булавок на человека')).toHaveValue(3);
    expect(screen.getByLabelText('Максимум голосов на карточку')).toHaveValue(10);
    expect(screen.getByLabelText('Один голос на карточку')).not.toBeChecked();
    expect(save()).toBeDisabled();
  });

  it('sends only the changed field and closes on success', async () => {
    const set = vi.spyOn(api, 'setSettings').mockResolvedValue({} as never);
    render(<RoomSettingsModal roomId="r" />);
    const user = userEvent.setup();
    const input = screen.getByLabelText('Булавок на человека');
    await user.clear(input);
    await user.type(input, '5');
    await user.click(save());
    expect(set).toHaveBeenCalledWith('r', { pinsPerUser: 5 });
    await vi.waitFor(() => expect(useUi.getState().modal).toBeNull());
  });

  it('sends the checkbox change', async () => {
    const set = vi.spyOn(api, 'setSettings').mockResolvedValue({} as never);
    render(<RoomSettingsModal roomId="r" />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText('Один голос на карточку'));
    await user.click(save());
    expect(set).toHaveBeenCalledWith('r', { oneVotePerCard: true });
  });

  it.each([['Булавок на человека', '0'], ['Булавок на человека', '21'], ['Максимум голосов на карточку', '51'], ['Максимум голосов на карточку', '']])(
    'blocks save when %s = "%s"',
    async (label, value) => {
      render(<RoomSettingsModal roomId="r" />);
      const user = userEvent.setup();
      const input = screen.getByLabelText(label);
      await user.clear(input);
      if (value) await user.type(input, value);
      expect(save()).toBeDisabled();
    },
  );

  it('toasts the server message on error and stays open', async () => {
    vi.spyOn(api, 'setSettings').mockRejectedValue(new ApiError(403, 'Только админ'));
    render(<RoomSettingsModal roomId="r" />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText('Один голос на карточку'));
    await user.click(save());
    await vi.waitFor(() => expect(useUi.getState().toast?.text).toBe('Только админ'));
    expect(useUi.getState().modal).toBe('settings');
  });

  it('falls back to a generic toast for non-API errors', async () => {
    vi.spyOn(api, 'setSettings').mockRejectedValue(new Error('x'));
    render(<RoomSettingsModal roomId="r" />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText('Один голос на карточку'));
    await user.click(save());
    await vi.waitFor(() => expect(useUi.getState().toast?.text).toBe('Не удалось сохранить настройки'));
  });
});

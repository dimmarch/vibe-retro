import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExportMenu } from '../src/ui/ExportMenu';
import { useRoom } from '../src/state/room';
import { cursorVisible, useUi } from '../src/state/ui';

const initialUi = useUi.getState();
let clicked: { href: string; download: string; attached: boolean }[];

beforeEach(() => {
  useUi.setState(initialUi, true);
  useRoom.getState().reset();
  useRoom.getState().setRoom({ id: 'AbCd1234', name: 'R', createdAt: '', adminId: 'me', voting: false, sortByVotes: false, settings: { pinsPerUser: 3, maxVotesPerCard: 10, oneVotePerCard: false } });
  clicked = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.getAttribute('href') ?? '', download: this.getAttribute('download') ?? '', attached: this.isConnected });
  });
  vi.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => vi.restoreAllMocks());

describe('ExportMenu', () => {
  it('downloads the chosen format without opening a window', async () => {
    const user = userEvent.setup();
    render(<ExportMenu />);
    await user.click(screen.getByRole('button', { name: 'Экспорт ▾' }));
    await user.click(screen.getByRole('menuitem', { name: 'HTML (.html)' }));
    expect(clicked).toHaveLength(1);
    expect(clicked[0]!.href).toMatch(/^\/api\/rooms\/AbCd1234\/export\?format=html&tz=/);
    expect(clicked[0]!.download).toBe('');
    expect(clicked[0]!.attached).toBe(true);
    expect(document.querySelectorAll('a[download]')).toHaveLength(0); // temporary anchor removed
    expect(window.open).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('keeps the cursor visible while open, even after Shift is released', async () => {
    const user = userEvent.setup();
    act(() => useUi.getState().setShift(true));
    render(<ExportMenu />);
    await user.click(screen.getByRole('button', { name: 'Экспорт ▾' }));
    act(() => useUi.getState().setShift(false));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(cursorVisible(useUi.getState())).toBe(true);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(cursorVisible(useUi.getState())).toBe(false);
  });

  it('closes on an outside click', async () => {
    const user = userEvent.setup();
    render(
      <>
        <ExportMenu />
        <p>outside</p>
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Экспорт ▾' }));
    await user.click(screen.getByText('outside'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(useUi.getState().menuOpen).toBe(false);
  });
});

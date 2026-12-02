import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from '../src/ui/Modal';

describe('Modal', () => {
  it('closes on Escape while an input inside has focus', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(
      <Modal open onClose={onClose} title="Тест">
        <input aria-label="поле" />
      </Modal>,
    );
    await user.type(screen.getByLabelText('поле'), 'abc');
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not leak keydown from inside to window listeners', async () => {
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    const user = userEvent.setup();
    render(
      <Modal open onClose={() => {}} title="Тест">
        <input aria-label="поле" />
      </Modal>,
    );
    await user.type(screen.getByLabelText('поле'), 'wasd');
    window.removeEventListener('keydown', onWindowKey);
    expect(onWindowKey).not.toHaveBeenCalled();
  });

  it('Esc with focus outside closes only the topmost of nested modals', async () => {
    const outer = vi.fn();
    const inner = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <Modal open onClose={outer} title="Внешнее">
        <Modal open={false} onClose={inner} title="Внутреннее">
          <p>да?</p>
        </Modal>
      </Modal>,
    );
    rerender(
      <Modal open onClose={outer} title="Внешнее">
        <Modal open onClose={inner} title="Внутреннее">
          <p>да?</p>
        </Modal>
      </Modal>,
    );
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard('{Escape}');
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });
});

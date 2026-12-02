import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { usePointerLockSync } from '../src/input/pointerLock';
import { useUi } from '../src/state/ui';

let lockFailed = false;
function Probe({ canvas }: { canvas: HTMLElement }) {
  lockFailed = usePointerLockSync(canvas).lockFailed;
  return null;
}

let lockedEl: Element | null = null;
const setLocked = (el: Element | null) => {
  lockedEl = el;
  document.dispatchEvent(new Event('pointerlockchange'));
};

beforeEach(() => {
  lockedEl = null;
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => lockedEl });
  document.exitPointerLock = () => setLocked(null);
  useUi.setState({ modal: null, shiftHeld: false, menuOpen: false });
});

afterEach(() => {
  useUi.setState({ modal: null });
});

const click = () => window.dispatchEvent(new PointerEvent('pointerdown'));

describe('usePointerLockSync', () => {
  it('re-requests the lock on the first click after an Esc-closed modal whose request the browser never answered', async () => {
    const canvas = document.createElement('canvas');
    // First request grants the lock; the one made on Esc hangs (no promise settle, no event); later ones grant.
    const request = vi
      .fn()
      .mockImplementationOnce(() => {
        setLocked(canvas);
        return Promise.resolve();
      })
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockImplementation(() => {
        setLocked(canvas);
        return Promise.resolve();
      });
    canvas.requestPointerLock = request as unknown as typeof canvas.requestPointerLock;
    render(<Probe canvas={canvas} />);

    act(() => click());
    expect(document.pointerLockElement).toBe(canvas);

    act(() => useUi.getState().openModal('card')); // modal: lock released
    expect(document.pointerLockElement).toBeNull();
    act(() => useUi.getState().closeModal()); // Esc closed it: auto re-request hangs
    expect(request).toHaveBeenCalledTimes(2);

    act(() => click());
    expect(request).toHaveBeenCalledTimes(3);
    expect(document.pointerLockElement).toBe(canvas);
    expect(lockFailed).toBe(false);
  });

  it('shows the click hint when the browser leaves the re-request after an Esc-closed modal unanswered', () => {
    vi.useFakeTimers();
    try {
      const canvas = document.createElement('canvas');
      const request = vi
        .fn()
        .mockImplementationOnce(() => {
          setLocked(canvas);
          return Promise.resolve();
        })
        .mockImplementation(() => new Promise(() => {}));
      canvas.requestPointerLock = request as unknown as typeof canvas.requestPointerLock;
      const { rerender } = render(<Probe canvas={canvas} />);
      act(() => click());
      act(() => useUi.getState().openModal('card'));
      act(() => useUi.getState().closeModal());
      act(() => vi.advanceTimersByTime(1500));
      rerender(<Probe canvas={canvas} />);
      expect(lockFailed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the click hint when the re-request after an Esc-closed modal is refused, and the next click locks', async () => {
    const canvas = document.createElement('canvas');
    const request = vi
      .fn()
      .mockImplementationOnce(() => {
        setLocked(canvas);
        return Promise.resolve();
      })
      .mockImplementationOnce(() => Promise.reject(new DOMException('no activation', 'NotAllowedError')))
      .mockImplementation(() => {
        setLocked(canvas);
        return Promise.resolve();
      });
    canvas.requestPointerLock = request as unknown as typeof canvas.requestPointerLock;
    const { rerender } = render(<Probe canvas={canvas} />);

    act(() => click());
    act(() => useUi.getState().openModal('card'));
    await act(async () => useUi.getState().closeModal());
    rerender(<Probe canvas={canvas} />);
    expect(lockFailed).toBe(true);

    act(() => click());
    expect(request).toHaveBeenCalledTimes(3);
    expect(document.pointerLockElement).toBe(canvas);
  });
});

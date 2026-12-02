import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { ESC_RELOCK_DELAY_MS, usePointerLockSync } from '../src/input/pointerLock';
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

const key = (type: 'keydown' | 'keyup', k: string) => window.dispatchEvent(new KeyboardEvent(type, { key: k, code: k }));

describe('usePointerLockSync', () => {
  it('re-locks after an Esc-closed modal only a moment after Esc is released (Chrome drops a lock taken around the Esc press)', () => {
    vi.useFakeTimers();
    try {
      const canvas = document.createElement('canvas');
      const request = vi.fn(() => {
        setLocked(canvas);
        return Promise.resolve();
      });
      canvas.requestPointerLock = request as unknown as typeof canvas.requestPointerLock;
      render(<Probe canvas={canvas} />);
      act(() => click());
      act(() => useUi.getState().openModal('card'));
      act(() => {
        key('keydown', 'Escape');
        useUi.getState().closeModal(); // the modal's Esc handler
      });
      act(() => key('keyup', 'Escape'));
      expect(request).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(ESC_RELOCK_DELAY_MS));
      expect(request).toHaveBeenCalledTimes(2);
      expect(document.pointerLockElement).toBe(canvas);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a lost Esc keyup (window blurred) does not hold back later re-locks', () => {
    const canvas = document.createElement('canvas');
    const request = vi.fn(() => {
      setLocked(canvas);
      return Promise.resolve();
    });
    canvas.requestPointerLock = request as unknown as typeof canvas.requestPointerLock;
    render(<Probe canvas={canvas} />);
    act(() => click());
    act(() => key('keydown', 'Escape'));
    act(() => window.dispatchEvent(new Event('blur')));
    act(() => useUi.getState().openModal('card'));
    act(() => useUi.getState().closeModal());
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('re-locks at once when the modal is closed without Esc', () => {
    const canvas = document.createElement('canvas');
    const request = vi.fn(() => {
      setLocked(canvas);
      return Promise.resolve();
    });
    canvas.requestPointerLock = request as unknown as typeof canvas.requestPointerLock;
    render(<Probe canvas={canvas} />);
    act(() => click());
    act(() => useUi.getState().openModal('card'));
    act(() => useUi.getState().closeModal());
    expect(request).toHaveBeenCalledTimes(2);
  });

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

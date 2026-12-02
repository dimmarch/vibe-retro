import { useEffect, useRef, useState } from 'react';
import { cursorVisible, useUi } from '../state/ui';

const wantLock = () => !cursorVisible(useUi.getState());

/**
 * A request the browser has not answered by then counts as refused. Chrome can leave a request made without
 * user activation (e.g. right after Esc closed a modal) unanswered: no promise settle, no event.
 */
export const LOCK_ANSWER_MS = 1000;

/**
 * Keeps pointer lock on `canvas` in sync with the UI: while the cursor should be hidden the lock is
 * requested on the first user gesture (pointerdown / keydown / keyup) and right after the cursor is
 * hidden again (modal closed, Shift released); while it should be visible the lock is released.
 * `lockFailed` is set when the browser refused or the user dropped the lock (Esc) — the caller shows
 * a "click the scene" hint; the next gesture retries (Chrome refuses re-lock for ~1 s after Esc). A request the
 * browser leaves unanswered for LOCK_ANSWER_MS also counts as failed, and never blocks a gesture's retry.
 */
export function usePointerLockSync(canvas: HTMLElement | null): { lockFailed: boolean } {
  const [lockFailed, setLockFailed] = useState(false);
  const want = useUi((s) => !cursorVisible(s));
  const requestRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!canvas) return;
    let pending = false;
    let answerTimer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      pending = false;
      clearTimeout(answerTimer);
    };
    const locked = () => document.pointerLockElement === canvas;
    const fail = () => {
      settle();
      if (wantLock()) setLockFailed(true);
    };
    /** `gesture`: a user gesture always retries, even over an unanswered earlier request. */
    const request = (want = wantLock(), gesture = false) => {
      if (!want || locked() || (pending && !gesture)) return;
      pending = true;
      clearTimeout(answerTimer);
      answerTimer = setTimeout(() => {
        if (pending && !locked()) fail();
      }, LOCK_ANSWER_MS);
      try {
        // Promise in modern browsers, undefined in older ones (errors then arrive as `pointerlockerror`).
        const r = canvas.requestPointerLock() as unknown;
        if (r instanceof Promise) r.catch(fail);
      } catch {
        fail();
      }
    };
    requestRef.current = () => request();

    const onChange = () => {
      settle();
      if (locked()) setLockFailed(false);
      else if (wantLock()) setLockFailed(true); // dropped by the user (Esc) or the browser
    };
    const onGesture = (e: KeyboardEvent | PointerEvent) => {
      if (e instanceof KeyboardEvent && e.key === 'Escape') return; // Esc never grants a lock
      // The event carries the up-to-date Shift state even if the store has not caught up yet.
      const ui = useUi.getState();
      if (e.shiftKey || ui.modal !== null || ui.menuOpen) return;
      request(true, true);
    };

    document.addEventListener('pointerlockchange', onChange);
    document.addEventListener('pointerlockerror', fail);
    window.addEventListener('pointerdown', onGesture);
    window.addEventListener('keydown', onGesture);
    window.addEventListener('keyup', onGesture);
    return () => {
      requestRef.current = () => {};
      clearTimeout(answerTimer);
      document.removeEventListener('pointerlockchange', onChange);
      document.removeEventListener('pointerlockerror', fail);
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
      window.removeEventListener('keyup', onGesture);
      if (locked()) document.exitPointerLock();
    };
  }, [canvas]);

  useEffect(() => {
    if (!canvas) return;
    if (want) {
      // Often still inside the activation window of the click/key that closed the modal.
      requestRef.current();
    } else {
      setLockFailed(false);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    }
  }, [want, canvas]);

  return { lockFailed: lockFailed && want };
}

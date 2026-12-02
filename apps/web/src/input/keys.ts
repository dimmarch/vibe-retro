import { useEffect, useRef, type MutableRefObject } from 'react';
import { useUi } from '../state/ui';

const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
}

/**
 * Scene keyboard: returns a ref to the set of held movement keys (KeyW/A/S/D). Shift updates
 * `useUi.shiftHeld`, H toggles the hints; any other non-repeated key goes to `onPress(code)`.
 * Ignored while a modal is open, focus is in a text field, or with Ctrl/Alt/Meta (browser shortcuts).
 * When `onPress` returns true the key is consumed: its default action (typing the character) is prevented,
 * and so are its auto-repeats until keyup — otherwise the text field the key just opened (the card editor on
 * F) would receive "f" / "а".
 */
export function useKeys(onPress?: (code: string) => boolean | void): MutableRefObject<Set<string>> {
  const held = useRef(new Set<string>());
  /** Keys whose press the scene consumed: their auto-repeats are swallowed too until keyup. */
  const consumed = useRef(new Set<string>());
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  useEffect(() => {
    const ui = useUi.getState;
    const ignored = (e: KeyboardEvent) =>
      ui().modal !== null || isTypingTarget(e.target) || e.ctrlKey || e.altKey || e.metaKey;

    const onKeyDown = (e: KeyboardEvent) => {
      // Re-sync Shift from the modifier state: its keyup may have been swallowed by a modal.
      ui().setShift(e.key === 'Shift' || e.shiftKey);
      if (ignored(e)) return;
      if (MOVE_CODES.has(e.code)) {
        held.current.add(e.code);
        // Movement is read from `held`; onPress only gets a notification (result ignored, key never consumed).
        if (!e.repeat) onPressRef.current?.(e.code);
        return;
      }
      if (e.code === 'Space') e.preventDefault(); // no page scroll / focused-button click
      if (e.repeat || e.key === 'Shift') return;
      if (e.code === 'KeyH') ui().toggleHints();
      else if (onPressRef.current?.(e.code) === true) {
        e.preventDefault();
        consumed.current.add(e.code);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      ui().setShift(e.key === 'Shift' ? false : e.shiftKey);
      held.current.delete(e.code);
    };
    // Capture phase: a modal the key just opened stops key events from bubbling to the window.
    // Only repeats are swallowed: a fresh press means the key was released, even if its keyup was lost
    // (macOS drops it while Cmd is held).
    const swallowHeld = (e: KeyboardEvent) => {
      if (!consumed.current.has(e.code)) return;
      if (e.repeat) e.preventDefault();
      else consumed.current.delete(e.code);
    };
    const releaseHeld = (e: KeyboardEvent) => consumed.current.delete(e.code);
    const onPointerDown = (e: PointerEvent) => ui().setShift(e.shiftKey);
    const reset = () => {
      held.current.clear();
      consumed.current.clear();
      ui().setShift(false);
    };
    // A modal steals the keyboard: drop held keys so the player does not keep walking behind it.
    const unsubscribe = useUi.subscribe((s, prev) => {
      if (s.modal !== null && prev.modal === null) held.current.clear();
    });

    window.addEventListener('keydown', swallowHeld, true);
    window.addEventListener('keyup', releaseHeld, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('blur', reset);
    return () => {
      unsubscribe();
      window.removeEventListener('keydown', swallowHeld, true);
      window.removeEventListener('keyup', releaseHeld, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('blur', reset);
    };
  }, []);

  return held;
}

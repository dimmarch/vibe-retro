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
 */
export function useKeys(onPress?: (code: string) => void): MutableRefObject<Set<string>> {
  const held = useRef(new Set<string>());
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
        return;
      }
      if (e.code === 'Space') e.preventDefault(); // no page scroll / focused-button click
      if (e.repeat || e.key === 'Shift') return;
      if (e.code === 'KeyH') ui().toggleHints();
      else onPressRef.current?.(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      ui().setShift(e.key === 'Shift' ? false : e.shiftKey);
      held.current.delete(e.code);
    };
    const onPointerDown = (e: PointerEvent) => ui().setShift(e.shiftKey);
    const reset = () => {
      held.current.clear();
      ui().setShift(false);
    };
    // A modal steals the keyboard: drop held keys so the player does not keep walking behind it.
    const unsubscribe = useUi.subscribe((s, prev) => {
      if (s.modal !== null && prev.modal === null) held.current.clear();
    });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('blur', reset);
    return () => {
      unsubscribe();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('blur', reset);
    };
  }, []);

  return held;
}

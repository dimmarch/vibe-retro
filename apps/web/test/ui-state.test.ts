import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cursorVisible, HINTS_KEY, useUi } from '../src/state/ui';

const initial = useUi.getState();
beforeEach(() => useUi.setState(initial, true));
afterEach(() => vi.restoreAllMocks());

describe('useUi', () => {
  it('shows the cursor while a modal is open', () => {
    expect(cursorVisible(useUi.getState())).toBe(false);
    useUi.getState().openModal('card', { type: 'idea' });
    expect(useUi.getState().modal).toBe('card');
    expect(useUi.getState().cardDraftType).toBe('idea');
    expect(cursorVisible(useUi.getState())).toBe(true);
    useUi.getState().closeModal();
    expect(cursorVisible(useUi.getState())).toBe(false);
    expect(useUi.getState().cardDraftType).toBeNull();
  });

  it('shows the cursor while Shift is held without a modal', () => {
    useUi.getState().setShift(true);
    expect(cursorVisible(useUi.getState())).toBe(true);
    useUi.getState().setShift(false);
    expect(cursorVisible(useUi.getState())).toBe(false);
  });

  it('shows the cursor while a HUD menu is open', () => {
    useUi.getState().setMenuOpen(true);
    expect(cursorVisible(useUi.getState())).toBe(true);
    useUi.getState().setMenuOpen(false);
    expect(cursorVisible(useUi.getState())).toBe(false);
  });

  it('persists the hints toggle in localStorage', () => {
    useUi.getState().toggleHints();
    expect(useUi.getState().hintsHidden).toBe(true);
    expect(localStorage.getItem(HINTS_KEY)).toBe('1');
    useUi.getState().toggleHints();
    expect(useUi.getState().hintsHidden).toBe(false);
    expect(localStorage.getItem(HINTS_KEY)).toBe('0');
  });

  it('does not crash when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => useUi.getState().toggleHints()).not.toThrow();
    expect(useUi.getState().hintsHidden).toBe(true);
  });
});

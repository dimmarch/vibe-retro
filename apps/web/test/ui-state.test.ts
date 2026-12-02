import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRoom } from '../src/state/room';
import { cursorVisible, HINTS_KEY, SOUND_KEY, useUi } from '../src/state/ui';

const initial = useUi.getState();
beforeEach(() => useUi.setState(initial, true));
afterEach(() => vi.restoreAllMocks());

describe('useUi', () => {
  it('blackout counts the times the player was knocked out', () => {
    expect(useUi.getState().blackouts).toBe(0);
    useUi.getState().blackout();
    useUi.getState().blackout();
    expect(useUi.getState().blackouts).toBe(2);
  });

  it('pokeStandHint sets the hint deadline 2.5s ahead', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(10_000);
      expect(useUi.getState().standHintUntil).toBe(0);
      useUi.getState().pokeStandHint();
      expect(useUi.getState().standHintUntil).toBe(12_500);
    } finally {
      vi.useRealTimers();
    }
  });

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

  it('sound is on by default and the toggle persists in localStorage', () => {
    expect(useUi.getState().soundOn).toBe(true);
    useUi.getState().toggleSound();
    expect(useUi.getState().soundOn).toBe(false);
    expect(localStorage.getItem(SOUND_KEY)).toBe('0');
    useUi.getState().toggleSound();
    expect(useUi.getState().soundOn).toBe(true);
    expect(localStorage.getItem(SOUND_KEY)).toBe('1');
  });

  it('reads a stored "off", and keeps sound on (toggling in memory) when storage throws', async () => {
    localStorage.setItem(SOUND_KEY, '0');
    vi.resetModules();
    expect((await import('../src/state/ui')).useUi.getState().soundOn).toBe(false);

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.resetModules();
    const fresh = (await import('../src/state/ui')).useUi;
    expect(fresh.getState().soundOn).toBe(true);
    expect(() => fresh.getState().toggleSound()).not.toThrow();
    expect(fresh.getState().soundOn).toBe(false);
  });

  it('drops the held pin when pins run out', () => {
    useRoom.getState().applyPins(2);
    useUi.getState().setHeldSlot(1);
    useRoom.getState().applyPins(0);
    expect(useUi.getState().heldSlot).toBeNull();
  });

  it('drops the held pin on applyPins(null) and on room reset', () => {
    useUi.getState().setHeldSlot(0);
    useRoom.getState().applyPins(null);
    expect(useUi.getState().heldSlot).toBeNull();
    useUi.getState().setHeldSlot(0);
    useRoom.getState().reset();
    expect(useUi.getState().heldSlot).toBeNull();
  });
});

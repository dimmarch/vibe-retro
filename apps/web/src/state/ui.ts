import { create } from 'zustand';
import type { CardType } from '@campfire/shared';
import type { Interaction } from '../scene/interaction';
import type { SlotContent } from './slots';

export type ModalKind = 'intro' | 'card' | 'board' | 'confirm' | 'replaced' | 'banned' | 'settings';

export const HINTS_KEY = 'campfire.hintsHidden';

function readHintsHidden(): boolean {
  try {
    return localStorage.getItem(HINTS_KEY) === '1';
  } catch {
    return false;
  }
}

export const SOUND_KEY = 'campfire.soundOn';

function readSoundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== '0';
  } catch {
    return true;
  }
}

type UiState = {
  modal: ModalKind | null;
  cardDraftType: CardType | null;
  shiftHeld: boolean;
  /** A HUD dropdown (export) is open: it needs the cursor until it closes, without holding Shift. */
  menuOpen: boolean;
  hintsHidden: boolean;
  /** Night ambience in the Room (HUD toggle, remembered; default on). */
  soundOn: boolean;
  /** Current F target under the crosshair (set by LocalPlayer). */
  aim: Interaction | null;
  /** Short message at the bottom of the screen; `id` changes on every show to restart its timer. */
  toast: { id: number; text: string } | null;
  /** Epoch ms until which the "press Space to stand" hint shows (0 = never). */
  standHintUntil: number;
  /** Inventory slot in hand (0-based), null = empty hands. */
  heldSlot: number | null;
  /** How many times the stranger has caught us (each one blacks the screen out and replays the entrance). */
  blackouts: number;
  openModal(m: ModalKind, opts?: { type?: CardType }): void;
  closeModal(): void;
  setShift(held: boolean): void;
  setMenuOpen(open: boolean): void;
  toggleHints(): void;
  toggleSound(): void;
  setAim(aim: Interaction | null): void;
  showToast(text: string): void;
  hideToast(): void;
  pokeStandHint(): void;
  setHeldSlot(n: number | null): void;
  /** The stranger reached us: black out, then the eyes open again (see useBlackout). */
  blackout(): void;
  /** Take a non-empty slot into hand, or put it away if it is already held (empty slot → empty hands). See `slotContents`. */
  toggleSlot(slot: number, contents: SlotContent[]): void;
};

export const useUi = create<UiState>((set, get) => ({
  modal: null,
  cardDraftType: null,
  shiftHeld: false,
  menuOpen: false,
  hintsHidden: readHintsHidden(),
  soundOn: readSoundOn(),
  aim: null,
  toast: null,
  standHintUntil: 0,
  heldSlot: null,
  blackouts: 0,
  openModal(modal, opts) {
    set({ modal, cardDraftType: opts?.type ?? null });
  },
  closeModal() {
    set({ modal: null, cardDraftType: null });
  },
  setShift(shiftHeld) {
    if (get().shiftHeld !== shiftHeld) set({ shiftHeld });
  },
  setMenuOpen(menuOpen) {
    if (get().menuOpen !== menuOpen) set({ menuOpen });
  },
  toggleHints() {
    const hintsHidden = !get().hintsHidden;
    set({ hintsHidden });
    try {
      localStorage.setItem(HINTS_KEY, hintsHidden ? '1' : '0');
    } catch {
      // Storage blocked (private mode, quota): the toggle still works for this session.
    }
  },
  toggleSound() {
    const soundOn = !get().soundOn;
    set({ soundOn });
    try {
      localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0');
    } catch {
      // Storage blocked: the toggle still works for this session.
    }
  },
  setAim(aim) {
    const cur = get().aim;
    if (JSON.stringify(cur) !== JSON.stringify(aim)) set({ aim });
  },
  showToast(text) {
    set({ toast: { id: (get().toast?.id ?? 0) + 1, text } });
  },
  hideToast() {
    set({ toast: null });
  },
  pokeStandHint() {
    set({ standHintUntil: Date.now() + 2500 });
  },
  blackout() {
    set((s) => ({ blackouts: s.blackouts + 1 }));
  },
  setHeldSlot(heldSlot) {
    if (get().heldSlot !== heldSlot) set({ heldSlot });
  },
  toggleSlot(slot, contents) {
    get().setHeldSlot(contents[slot] && get().heldSlot !== slot ? slot : null);
  },
}));

/** The OS cursor is shown (and pointer lock released) while a modal or HUD menu is open or Shift is held. */
export const cursorVisible = (s: Pick<UiState, 'modal' | 'shiftHeld' | 'menuOpen'>): boolean =>
  s.modal !== null || s.shiftHeld || s.menuOpen;

import type { MouseEvent } from 'react';
import { INVENTORY_SLOTS } from '@campfire/shared';
import { useRoom } from '../state/room';
import { useUi } from '../state/ui';

export type SlotContent = { item: 'pin'; count: number } | null;

/** What each inventory slot holds: pins (when there are any) go to slot 0, the rest are empty. */
export function slotContents(pins: number | null): SlotContent[] {
  return Array.from({ length: INVENTORY_SLOTS }, (_, i) =>
    i === 0 && pins !== null && pins > 0 ? { item: 'pin', count: pins } : null,
  );
}

const noFocus = (e: MouseEvent) => e.preventDefault();

function PinIcon() {
  return (
    <svg className="slot-icon" viewBox="0 0 8 8" width="28" height="28" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="2" y="0" width="4" height="3" fill="#d9442b" />
      <rect x="3" y="3" width="2" height="1" fill="#a52f1c" />
      <rect x="3" y="4" width="2" height="1" fill="#c9c9c9" />
      <rect x="3" y="5" width="1" height="3" fill="#c9c9c9" />
    </svg>
  );
}

/** Four inventory slots at the bottom centre; keys 1–4 or a click take the item in hand. Hidden when voting is off. */
export function Hotbar() {
  const pins = useRoom((s) => s.pins);
  const heldSlot = useUi((s) => s.heldSlot);
  if (pins === null) return null;
  return (
    <div className="hotbar" role="group" aria-label="Инвентарь">
      {slotContents(pins).map((content, i) => (
        <button
          key={i}
          type="button"
          className="hotbar-slot"
          aria-pressed={heldSlot === i}
          onMouseDown={noFocus}
          onClick={() => useUi.getState().toggleSlot(i, useRoom.getState().pins)}
        >
          <kbd>{i + 1}</kbd>
          {content && (
            <>
              <PinIcon />
              <span className="slot-count">{content.count}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

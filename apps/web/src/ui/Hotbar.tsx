import type { MouseEvent } from 'react';
import { currentSlots, useRoom } from '../state/room';
import { slotContents } from '../state/slots';
import { useUi } from '../state/ui';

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

/** Four inventory slots at the bottom centre; keys 1–4 or a click take the item in hand. Always visible; empty until pins are taken. */
export function Hotbar() {
  const pins = useRoom((s) => s.pins);
  const inventory = useRoom((s) => s.inventory);
  const heldSlot = useUi((s) => s.heldSlot);
  return (
    <div className="hotbar" role="group" aria-label="Инвентарь">
      {slotContents(pins, inventory).map((content, i) => (
        <button
          key={i}
          type="button"
          className="hotbar-slot"
          aria-pressed={heldSlot === i}
          onMouseDown={noFocus}
          onClick={() => useUi.getState().toggleSlot(i, currentSlots(useRoom.getState()))}
        >
          <kbd>{i + 1}</kbd>
          {content && (
            <>
              {content.item === 'pin' && <PinIcon />}
              {'count' in content && <span className="slot-count">{content.count}</span>}
            </>
          )}
        </button>
      ))}
    </div>
  );
}

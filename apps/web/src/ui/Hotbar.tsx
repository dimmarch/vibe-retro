import type { MouseEvent } from 'react';
import type { RoastLevel } from '@campfire/shared';
import { currentSlots, selectOwnRoast, useRoom } from '../state/room';
import { slotContents, type SlotContent } from '../state/slots';
import { useUi } from '../state/ui';

const noFocus = (e: MouseEvent) => e.preventDefault();

function PinIcon() {
  return (
    <svg className="slot-icon" data-item="pin" viewBox="0 0 8 8" width="28" height="28" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="2" y="0" width="4" height="3" fill="#d9442b" />
      <rect x="3" y="3" width="2" height="1" fill="#a52f1c" />
      <rect x="3" y="4" width="2" height="1" fill="#c9c9c9" />
      <rect x="3" y="5" width="1" height="3" fill="#c9c9c9" />
    </svg>
  );
}

/** A bottle of beer: dark glass, cream label, no cap. */
function BeerIcon() {
  return (
    <svg className="slot-icon" data-item="beer" viewBox="0 0 8 8" width="28" height="28" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="3" y="0" width="2" height="3" fill="#5a3412" />
      <rect x="2" y="3" width="4" height="5" fill="#5a3412" />
      <rect x="2" y="4" width="4" height="2" fill="#e8d9a8" />
    </svg>
  );
}

/** A short log seen end-on at the right, bark on the side. */
function LogIcon() {
  return (
    <svg className="slot-icon" data-item="log" viewBox="0 0 8 8" width="28" height="28" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="0" y="2" width="6" height="4" fill="#8a5a3a" />
      <rect x="6" y="1" width="2" height="6" fill="#c89a60" />
      <rect x="6" y="3" width="2" height="2" fill="#8a5a3a" />
    </svg>
  );
}

/** Marshmallow colours by roast level: white, light beige, almost black, black (burning). */
export const MARSHMALLOW_COLORS = ['#f4efe6', '#d9b98a', '#3a2a1e', '#1a1410'] as const;

/** A stick going up to the right with two marshmallows near its tip. */
function StickIcon({ level }: { level: RoastLevel }) {
  const m = MARSHMALLOW_COLORS[level];
  return (
    <svg className="slot-icon" data-item="stick" data-level={level} viewBox="0 0 8 8" width="28" height="28" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="0" y="7" width="1" height="1" fill="#8a5a3a" />
      <rect x="1" y="6" width="1" height="1" fill="#8a5a3a" />
      <rect x="2" y="5" width="1" height="1" fill="#8a5a3a" />
      <rect x="3" y="3" width="2" height="2" fill={m} />
      <rect x="5" y="1" width="2" height="2" fill={m} />
      <rect x="7" y="0" width="1" height="1" fill="#8a5a3a" />
      {level === 3 && <rect x="5" y="0" width="1" height="1" fill="#ff9a2e" />}
      {level === 3 && <rect x="3" y="2" width="1" height="1" fill="#ffd36b" />}
    </svg>
  );
}

function ItemIcon({ content }: { content: NonNullable<SlotContent> }) {
  switch (content.item) {
    case 'pin':
      return <PinIcon />;
    case 'beer':
      return <BeerIcon />;
    case 'log':
      return <LogIcon />;
    case 'stick':
      return <StickIcon level={content.level} />;
  }
}

/** Four inventory slots at the bottom centre; keys 1–4 or a click take the item in hand. Always visible; empty until pins are taken. */
export function Hotbar() {
  const pins = useRoom((s) => s.pins);
  const inventory = useRoom((s) => s.inventory);
  const roastLevel = useRoom((s) => selectOwnRoast(s).level);
  const heldSlot = useUi((s) => s.heldSlot);
  return (
    <div className="hotbar" role="group" aria-label="Инвентарь">
      {slotContents(pins, inventory, roastLevel).map((content, i) => (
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
              <ItemIcon content={content} />
              {'count' in content && <span className="slot-count">{content.count}</span>}
            </>
          )}
        </button>
      ))}
    </div>
  );
}

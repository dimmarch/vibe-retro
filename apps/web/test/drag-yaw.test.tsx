import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DRAG_SENSITIVITY, useDragYaw } from '../src/ui/useDragYaw';

function Pad() {
  const { yaw, dragging, bind } = useDragYaw();
  return (
    <div data-testid="pad" data-dragging={String(dragging)} {...bind}>
      {String(Number(yaw.toFixed(4)))}
    </div>
  );
}

function setup() {
  render(<Pad />);
  const pad = screen.getByTestId('pad');
  (pad as unknown as Record<string, unknown>).setPointerCapture = () => {};
  (pad as unknown as Record<string, unknown>).releasePointerCapture = () => {};
  return pad;
}

describe('useDragYaw', () => {
  it('uses 0.01 rad per px', () => expect(DRAG_SENSITIVITY).toBe(0.01));

  it('rotates only while dragging, no inertia', () => {
    const pad = setup();
    expect(pad).toHaveTextContent('0');
    fireEvent.pointerDown(pad, { clientX: 100, pointerId: 1 });
    expect(pad.dataset.dragging).toBe('true');
    fireEvent.pointerMove(pad, { clientX: 150, pointerId: 1 });
    expect(pad).toHaveTextContent('0.5');
    fireEvent.pointerMove(pad, { clientX: 130, pointerId: 1 });
    expect(pad).toHaveTextContent('0.3');
    fireEvent.pointerUp(pad, { clientX: 130, pointerId: 1 });
    expect(pad.dataset.dragging).toBe('false');
    fireEvent.pointerMove(pad, { clientX: 300, pointerId: 1 });
    expect(pad).toHaveTextContent('0.3');
    fireEvent.pointerDown(pad, { clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(pad, { clientX: -20, pointerId: 1 });
    expect(pad).toHaveTextContent('0.1');
  });

  it('pointercancel ends a drag', () => {
    const pad = setup();
    fireEvent.pointerDown(pad, { clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(pad, { clientX: 10, pointerId: 1 });
    fireEvent.pointerCancel(pad, { pointerId: 1 });
    fireEvent.pointerMove(pad, { clientX: 500, pointerId: 1 });
    expect(pad).toHaveTextContent('0.1');
    expect(pad.dataset.dragging).toBe('false');
  });
});

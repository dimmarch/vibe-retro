import { useRef, useState, type PointerEvent } from 'react';

/** Radians of rotation per horizontal pixel dragged. */
export const DRAG_SENSITIVITY = 0.01;

/** Yaw driven by horizontal pointer drag (mouse or touch); no inertia. */
export function useDragYaw() {
  const [yaw, setYaw] = useState(0);
  const [dragging, setDragging] = useState(false);
  const lastX = useRef<number | null>(null);
  const activeId = useRef<number | null>(null);

  const end = (e: PointerEvent<HTMLElement>) => {
    if (lastX.current === null) return;
    lastX.current = null;
    activeId.current = null;
    setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const endOwn = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerId !== activeId.current) return;
    end(e);
  };

  const bind = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      activeId.current = e.pointerId;
      lastX.current = e.clientX;
      setDragging(true);
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (lastX.current === null || e.pointerId !== activeId.current) return;
      if (e.buttons === 0) return end(e);
      const dx = e.clientX - lastX.current;
      lastX.current = e.clientX;
      setYaw((y) => y + dx * DRAG_SENSITIVITY);
    },
    onPointerUp: endOwn,
    onPointerCancel: endOwn,
    onLostPointerCapture: endOwn,
  };

  return { yaw, dragging, bind };
}

import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Panel } from './Panel';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
  /** Shown on the right of the title row (e.g. a delete button). */
  headerAction?: ReactNode;
};

/** Open modals, most recently opened last: Esc from outside any modal closes only the topmost one. */
const openStack: object[] = [];

export function Modal({ open, onClose, title, children, className = '', headerAction }: Props) {
  const [token] = useState(() => ({}));
  useEffect(() => {
    if (!open) return;
    openStack.push(token);
    return () => {
      const i = openStack.indexOf(token);
      if (i >= 0) openStack.splice(i, 1);
    };
  }, [open, token]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && openStack[openStack.length - 1] === token) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, token]);

  if (!open) return null;
  // Keyboard events must not reach the 3D scene listeners behind the modal.
  // Esc is handled here too: stopPropagation below keeps it from reaching the window listener.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    e.stopPropagation();
  };
  const stop = (e: KeyboardEvent) => e.stopPropagation();
  return (
    <div className="modal-backdrop" onKeyDown={onKeyDown} onKeyUp={stop}>
      <Panel className={`modal ${className}`.trim()} role="dialog" aria-modal="true" aria-label={title}>
        {headerAction ? (
          <div className="modal-head">
            <h2 className="modal-title">{title}</h2>
            {headerAction}
          </div>
        ) : (
          <h2 className="modal-title">{title}</h2>
        )}
        {children}
      </Panel>
    </div>
  );
}

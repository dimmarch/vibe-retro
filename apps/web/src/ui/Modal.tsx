import { useEffect, type KeyboardEvent, type ReactNode } from 'react';
import { Panel } from './Panel';

type Props = { open: boolean; onClose: () => void; title: string; children: ReactNode; className?: string };

export function Modal({ open, onClose, title, children, className = '' }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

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
        <h2 className="modal-title">{title}</h2>
        {children}
      </Panel>
    </div>
  );
}

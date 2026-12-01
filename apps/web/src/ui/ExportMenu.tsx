import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { api } from '../api/client';
import { useRoom } from '../state/room';
import { cursorVisible, useUi } from '../state/ui';
import { Button } from './Button';
import { Panel } from './Panel';

const FORMATS = [
  { format: 'md', label: 'Markdown (.md)' },
  { format: 'html', label: 'HTML (.html)' },
] as const;

const browserTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

// HUD buttons must not keep focus: Space (stand up) would otherwise also "click" the focused button.
const noFocus = (e: MouseEvent) => e.preventDefault();

/** «Экспорт ▾» dropdown with download links for the room's Markdown / HTML export. */
export function ExportMenu() {
  const roomId = useRoom((s) => s.room?.id);
  const cursor = useUi(cursorVisible);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // Closes on an outside click and when the cursor is captured again (nothing could click it then).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open]);
  useEffect(() => {
    if (!cursor) setOpen(false);
  }, [cursor]);

  if (!roomId) return null;
  const tz = browserTz();
  return (
    <div className="export-menu" ref={root}>
      <Button onMouseDown={noFocus} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Экспорт ▾
      </Button>
      {open && (
        <Panel className="export-dropdown" role="menu">
          {FORMATS.map(({ format, label }) => (
            <a
              key={format}
              role="menuitem"
              className="btn btn-small"
              href={api.exportUrl(roomId, format, tz)}
              download
              onMouseDown={noFocus}
              onClick={() => setOpen(false)}
            >
              {label}
            </a>
          ))}
        </Panel>
      )}
    </div>
  );
}

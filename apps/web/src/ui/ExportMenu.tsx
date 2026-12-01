import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { api } from '../api/client';
import { useRoom } from '../state/room';
import { useUi } from '../state/ui';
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

/**
 * Starts a download through a temporary `<a download>`. A real link in the menu would be Shift+clicked
 * (Shift shows the cursor), and Shift+click on a link opens a new window instead of downloading.
 */
export function download(url: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  a.style.display = 'none';
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
  }
}

/** «Экспорт ▾» dropdown that downloads the room's Markdown / HTML export. */
export function ExportMenu() {
  const roomId = useRoom((s) => s.room?.id);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // While open the menu keeps the cursor visible (Shift may be released) and owns Esc.
  useEffect(() => {
    if (!open) return;
    useUi.getState().setMenuOpen(true);
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
      useUi.getState().setMenuOpen(false);
    };
  }, [open]);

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
            <button
              key={format}
              type="button"
              role="menuitem"
              className="btn btn-small"
              onMouseDown={noFocus}
              onClick={(e) => {
                e.preventDefault();
                setOpen(false);
                download(api.exportUrl(roomId, format, tz));
              }}
            >
              {label}
            </button>
          ))}
        </Panel>
      )}
    </div>
  );
}

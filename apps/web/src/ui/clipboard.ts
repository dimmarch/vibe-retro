/**
 * Copies text to the clipboard. `navigator.clipboard` exists only in secure contexts (HTTPS, localhost),
 * so on plain http — e.g. the dev server opened by LAN IP — fall back to the legacy copy command.
 */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Permission denied or not focused: try the legacy path below.
    }
  }
  legacyCopy(text);
}

function legacyCopy(text: string): void {
  const prevFocus = document.activeElement as HTMLElement | null;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  // Off-screen but still selectable; fixed so the page doesn't scroll.
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '-9999px';
  document.body.append(area);
  try {
    area.focus();
    area.select();
    if (!document.execCommand('copy')) throw new Error('copy command failed');
  } finally {
    area.remove();
    prevFocus?.focus?.();
  }
}

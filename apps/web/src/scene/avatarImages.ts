/**
 * Author photos for canvas-drawn board cards: one <img> per URL, loaded once and shared.
 * Same-origin URLs (`photoUrl`), so drawing them never taints a canvas.
 */
const images = new Map<string, { img: HTMLImageElement; loaded: boolean }>();
const listeners = new Set<() => void>();

/** The loaded photo, or null while it loads (or if it failed to): the first call starts loading it. */
export function getAvatar(url: string): HTMLImageElement | null {
  let entry = images.get(url);
  if (!entry) {
    const img = new Image();
    const e = { img, loaded: false };
    entry = e;
    images.set(url, e);
    img.onload = () => {
      e.loaded = true;
      for (const cb of listeners) cb();
    };
    img.src = url;
  }
  return entry.loaded ? entry.img : null;
}

/** Called after any photo has loaded; returns the unsubscribe. */
export function onAvatarLoad(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

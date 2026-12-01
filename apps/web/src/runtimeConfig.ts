/** Runtime config injected by `/config.js` (generated from env in the web container). */
export type CampfireRuntimeConfig = { publicUrl?: string };

declare global {
  interface Window {
    __CAMPFIRE__?: CampfireRuntimeConfig;
  }
}

type LocationLike = Pick<Location, 'origin' | 'pathname' | 'search' | 'hash'>;

/** Link to the current page for sharing: PUBLIC_URL as the base if set, otherwise the browser origin. */
export function shareUrl(loc: LocationLike = window.location): string {
  const base = (window.__CAMPFIRE__?.publicUrl ?? '').trim().replace(/\/+$/, '');
  return `${base || loc.origin}${loc.pathname}${loc.search}${loc.hash}`;
}

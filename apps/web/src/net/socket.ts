import type { ClientMessage, ServerMessage } from '@campfire/shared';

/** `not_found`: the server closed with 4404 (room or user unknown) — the owner re-checks both. */
export type SocketStatus = 'connecting' | 'open' | 'closed' | 'replaced' | 'not_found' | 'banned';

export const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 8000] as const;
export const CLOSE_REPLACED = 4001;
export const CLOSE_NOT_FOUND = 4404;
export const CLOSE_BANNED = 4403;
const OPEN = 1; // WebSocket.OPEN, spelled out so fake implementations need not define it

type Options = {
  url: string;
  onMessage(m: ServerMessage): void;
  onStatus(s: SocketStatus): void;
  /** Close 4403: `until` is the ISO time from the `banned:<until>` reason (null if unparsable). */
  onBanned?(until: string | null): void;
  WebSocketImpl?: typeof WebSocket;
};

/**
 * Room WebSocket with automatic reconnect (backoff 0.5 → 8 s, reset after a successful open).
 * It stays down after being replaced by another tab (`replaced` message or close 4001), after
 * close 4404 (unknown room/user), after close 4403 (banned), and after `close()`. `connect()` may be called again to resume.
 */
export class RoomSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private replaced = false;
  private stopped = false;

  constructor(private readonly opts: Options) {}

  connect(): void {
    this.clearTimer();
    this.detach();
    this.replaced = false;
    this.stopped = false;
    this.open();
  }

  /** Sends `m` if the socket is open (dropped otherwise); returns whether it was sent. */
  send(m: ClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== OPEN) return false;
    this.ws.send(JSON.stringify(m));
    return true;
  }

  close(): void {
    this.stopped = true;
    this.clearTimer();
    this.detach();
    this.opts.onStatus('closed');
  }

  private open(): void {
    const Impl = this.opts.WebSocketImpl ?? WebSocket;
    const ws = new Impl(this.opts.url);
    this.ws = ws;
    this.opts.onStatus('connecting');
    ws.onopen = () => {
      this.attempt = 0;
      this.opts.onStatus('open');
    };
    ws.onmessage = (e: MessageEvent) => {
      let m: ServerMessage;
      try {
        m = JSON.parse(String(e.data)) as ServerMessage;
      } catch {
        return;
      }
      if (m.t === 'replaced') this.replaced = true;
      this.opts.onMessage(m);
    };
    ws.onclose = (e: CloseEvent) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.stopped) return;
      if (this.replaced || e.code === CLOSE_REPLACED) {
        this.replaced = true;
        this.opts.onStatus('replaced');
        return;
      }
      if (e.code === CLOSE_BANNED) {
        const reason = e.reason ?? '';
        this.opts.onStatus('banned');
        this.opts.onBanned?.(reason.startsWith('banned:') ? reason.slice('banned:'.length) : null);
        return;
      }
      if (e.code === CLOSE_NOT_FOUND) {
        this.opts.onStatus('not_found');
        return;
      }
      this.opts.onStatus('connecting');
      const delay = RECONNECT_DELAYS_MS[Math.min(this.attempt, RECONNECT_DELAYS_MS.length - 1)]!;
      this.attempt++;
      this.timer = setTimeout(() => {
        this.timer = null;
        this.open();
      }, delay);
    };
  }

  /** Drops the current socket without triggering the reconnect logic. */
  private detach(): void {
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.close();
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

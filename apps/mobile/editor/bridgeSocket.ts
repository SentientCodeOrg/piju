/**
 * `BridgeSocket`: the `WebSocketPolyfill` the prose page hands Hocuspocus (plan
 * M1, §4.3 of `dev-docs/2026-10-06-phone-live-editing-plan.md`). The page runs
 * the room's protocol; its socket is native's, so every frame crosses the
 * bridge as base64 and the page opens nothing (the CSP stays `connect-src
 * 'none'`).
 *
 * It imitates what `@hocuspocus/provider` uses and nothing more:
 * `addEventListener`/`removeEventListener` for `open`, `message`, `close` and
 * `error` (the provider never sets `on*`), `readyState` 0 → 1 on the relay's
 * `open` → 2 on `close()` → 3 on the relay's `close` (the provider sends only
 * at 1 and queues otherwise), `binaryType` and `identifier` as plain fields,
 * and a `message` event whose `data` is an ArrayBuffer — only while OPEN, as a
 * native socket's (a CLOSING one drops what arrives; the reconnect's sync
 * step brings it back).
 */
import type { FromPage, ToPage } from '../src/ui/editor/bridge';

type Listener = (event: unknown) => void;

export function toB64(bytes: Uint8Array): string {
  let binary = '';

  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));

  return btoa(binary);
}

export function fromB64(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);

  return bytes.buffer;
}

/**
 * One page's sockets: `Socket` is the polyfill, `heard` takes the relay's `sock` messages, `closing` says whether
 * one is CLOSING (M12: the provider queues an edit there and sends nothing), and `changed` is told when that may
 * have changed — after the close's listeners ran, so `data-rich-unsent` is already set.
 */
export function bridgeSockets(post: (message: FromPage) => void, changed: () => void = () => {}) {
  const sockets = new Map<number, Socket>();
  let next = 0;

  class Socket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readyState = 0;
    binaryType = 'arraybuffer';
    identifier = 0;
    readonly id: number;
    readonly url: string;
    private closing = false;
    private listeners = new Map<string, Set<Listener>>();

    constructor(url: string) {
      this.url = url;
      this.id = next += 1;
      sockets.set(this.id, this);
      post({ type: 'sockOpen', id: this.id, url });
    }

    addEventListener(type: string, listener: Listener): void {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(listener);
    }

    removeEventListener(type: string, listener: Listener): void {
      this.listeners.get(type)?.delete(listener);
    }

    /** ⚠️ AT ONCE, NEVER BATCHED behind an `input`: M12's `sent` rests on a frame being in native before its edit's `input`. */
    send(data: Uint8Array | ArrayBuffer): void {
      if (this.readyState !== 1) return;
      post({ type: 'sockSend', id: this.id, b64: toB64(data instanceof Uint8Array ? data : new Uint8Array(data)) });
    }

    /** May be called after the listeners are gone (the provider's `destroy`), and says `sockClose` once. */
    close(): void {
      if (this.closing) return;
      this.closing = true;
      if (this.readyState < 2) this.readyState = 2;
      post({ type: 'sockClose', id: this.id });
      changed();
    }

    heard(message: Extract<ToPage, { type: 'sock' }>): void {
      const emit = (type: string, event: unknown): void => this.listeners.get(type)?.forEach((listener) => listener(event));

      if (message.ev === 'open') {
        this.readyState = 1;
        emit('open', {});
      } else if (message.ev === 'message') {
        if (this.readyState !== 1) return;
        // In arrival order, one event per frame: the provider resolves a connection on the first message.
        for (const frame of message.b64) emit('message', { data: fromB64(frame) });
      } else {
        this.readyState = 3;
        sockets.delete(this.id);
        emit('close', { code: message.code, reason: message.reason, wasClean: message.code === 1000 });
        changed();
      }
    }
  }

  return {
    Socket,
    heard: (message: Extract<ToPage, { type: 'sock' }>): void => sockets.get(message.id)?.heard(message),
    closing: (): boolean => [...sockets.values()].some((socket) => socket.readyState === 2),
  };
}

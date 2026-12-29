/**
 * The room relay — M1, M11, M12 and §4.3 of `dev-docs/2026-10-06-phone-live-editing-plan.md`.
 * The prose page runs the room's protocol; its sockets are these. The page's
 * `BridgeSocket` posts `sockOpen`/`sockSend`/`sockClose`; this holds the real
 * socket, with an explicit `Origin`, and answers `sock{open|message|close}`.
 * One relay per WebView life. No React Native here: it is handed a `WebSocket`
 * constructor (RN's, or Node `ws` in the tests).
 *
 * ⚠️ FIFO BOTH WAYS, NOTHING HELD. A frame goes out the moment it is posted;
 * incoming frames are batched per {@link BATCH} ms into one page message, in
 * arrival order. The IME hold is the page's (M8).
 *
 * ⚠️ THE TICKET IS THE KEY. A socket opens only to the `url` of a ticket this
 * relay fetched in this life; one ticket ask in flight; at most two live
 * sockets (a reconnect overlaps one old and one new). Anything else is
 * answered `close{4003, 'refused'}`. The URL is matched by regex, never
 * `new URL()`: Hermes's `URL` has no origin (`ui/live/socket.ts`).
 *
 * ⚠️ THE RECEIPT (M12) says whether a dead page's draft is news. The life is
 * `lossy` once a frame could not go (a `sockSend` to a socket not OPEN, or one
 * that failed the bridge's check), or a socket that carried frames failed (an
 * `error`, 1006, or Node's 1009) or was closed by Node, not by the relay; `acked` clears it. At the page's death every
 * socket is closed with 1000 and each close waited for, {@link SETTLE_WAIT}
 * at most: delivered = no draft, or a `sent` draft in a life not `lossy` whose
 * every close came back clean. OkHttp and SocketRocket send our close after
 * the frames already queued, and Node applies each frame as it reads it (P0
 * item 8, exact on both OSes).
 */
import type { FromPage, TicketAnswer, ToPage } from './bridge';
import { base64, unbase64 } from './images';

/** `collab.ts`'s `SETTLE_WAIT`: how long a dead page's sockets get to close. */
export const SETTLE_WAIT = 3_000;
/** Incoming frames go to the page at most once per this many ms. */
export const BATCH = 16;
/** A ticket's socket address: `ws(s)://host[:port][/…]`. */
const SOCKET_URL = /^wss?:\/\/[^/?#\s]+(\/|$)/i;
/** The provider opens the ticket's URL without its trailing slashes (esm `serverUrl`). */
const bare = (url: string): string => url.replace(/\/+$/, '');

/** The slice of RN's (and Node `ws`'s) `WebSocket` the relay uses. */
export interface Wire {
  binaryType: string;
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: ArrayBuffer): void;
  close(code?: number, reason?: string): void;
}

/** RN's constructor, with the headers argument `ui/live/socket.ts` already uses for `Origin` (none when there is no origin). */
export type WireConstructor = new (url: string, protocols: undefined, options?: { headers: Record<string, string> }) => Wire;

export interface RelayOptions {
  WebSocket: WireConstructor;
  /** `originOf(serverUrl)`: `APP_URL`, already on Node's allow-list. */
  origin: string;
  /** Hand the page one message (RN: `injectJavaScript`). Never called once the life is dead. */
  post(message: Extract<ToPage, { type: 'sock' }>): void;
  /** Defaults to {@link SETTLE_WAIT}; the tests shorten it. */
  settle?: number;
}

/** What M11's `ticket{seq}` handler needs from the host, in its order. */
export interface Join {
  /** This life was seeded with a surviving draft. */
  draft: boolean;
  /** The dead lives' receipt not yet read (true: delivered), or null. Called only by step 1: the host marks it read. */
  dead(): Promise<boolean> | null;
  /** Queue the draft as a based save on its own base (M12); resolves once it is in the outbox. */
  keep(): Promise<unknown>;
  /** Nothing of this document waits in the outbox (`outboxDrained`), within `wait` ms (0: asked once). */
  drained(wait?: number): Promise<boolean>;
  /** A full drain and pull (`app.syncAfter()`). */
  syncAfter(): Promise<void>;
  /** The POST, naming the document's id as the host holds it now. */
  ask(): Promise<TicketAnswer | null>;
}

interface Held {
  id: number;
  url: string;
  /** Null while the app is in the background: it opens on `active`. */
  wire: Wire | null;
  /** Frames sent on it, and heard from it. */
  out: number;
  in: number;
  errored: boolean;
  /** The relay closed it (the page's `sockClose`, `away`, the receipt): a close Node made is no proof its frames landed. */
  ours: boolean;
  closed: boolean;
  /** Clean: closed with no `error`, no 1006 and no 1009. */
  clean: boolean;
  frames: string[];
  timer: ReturnType<typeof setTimeout> | null;
  /** Called on every frame heard and on the close. */
  nudge: () => void;
}

export type Relay = ReturnType<typeof createRelay>;

export function createRelay(o: RelayOptions) {
  const held = new Map<number, Held>();
  const allowed = new Set<string>();
  let asking = false;
  let asked = false;
  let paused = false;
  let dead = false;
  let lossy = false;
  /** A bound local edit Node may lack (an `input` with `sent` since the last `acked`), and its `sent`. */
  let dirty = false;
  let sent = true;
  /** The page answered `leave`: the host has acted, and the draft is no news. */
  let left = false;
  let ending: Promise<boolean> | null = null;

  const tell = (message: Extract<ToPage, { type: 'sock' }>): void => {
    if (!dead) o.post(message);
  };

  function flush(h: Held): void {
    if (h.timer !== null) clearTimeout(h.timer);
    h.timer = null;
    if (h.frames.length > 0) tell({ type: 'sock', id: h.id, ev: 'message', b64: h.frames.splice(0) });
  }

  function connect(h: Held): void {
    const wire = new o.WebSocket(h.url, undefined, o.origin === '' ? undefined : { headers: { Origin: o.origin } });

    h.wire = wire;
    wire.binaryType = 'arraybuffer';
    // ⚠️ RN'S `send()` THROWS WHILE CONNECTING: the page hears `open` only on RN's own.
    wire.onopen = () => tell({ type: 'sock', id: h.id, ev: 'open' });
    wire.onmessage = (event) => {
      h.in += 1;
      // `binaryType = 'arraybuffer'`; not `instanceof`, which a buffer from another realm fails (Node `ws` under jsdom).
      h.frames.push(base64(new Uint8Array(event.data as ArrayBuffer)));
      h.timer ??= setTimeout(() => flush(h), BATCH);
      h.nudge();
    };
    wire.onerror = () => { h.errored = true; };
    wire.onclose = (event) => {
      flush(h);
      h.closed = true;
      h.clean = !h.errored && event.code !== 1006 && event.code !== 1009;
      if (h.out > 0 && (!h.clean || !h.ours)) lossy = true;
      held.delete(h.id);
      tell({ type: 'sock', id: h.id, ev: 'close', code: event.code, reason: event.reason ?? '' });
      h.nudge();
    };
  }

  function open(id: number, url: string): void {
    const live = [...held.values()].filter((h) => h.wire === null || h.wire.readyState <= 1).length;

    if (!allowed.has(bare(url)) || held.has(id) || live >= 2) {
      tell({ type: 'sock', id, ev: 'close', code: 4003, reason: 'refused' });

      return;
    }
    const h: Held = { id, url, wire: null, out: 0, in: 0, errored: false, ours: false, closed: false, clean: true, frames: [], timer: null, nudge: () => {} };

    held.set(id, h);
    if (!paused) connect(h);
  }

  function send(id: number, b64: string): void {
    const h = held.get(id);

    if (!h?.wire || h.wire.readyState !== 1) {
      lossy = true;

      return;
    }
    const bytes = unbase64(b64);

    h.wire.send(bytes.buffer as ArrayBuffer);
    h.out += 1;
  }

  /** `sockClose`: an unknown or already-closed id is ignored (the provider closes again after a `close`). */
  function close(id: number): void {
    const h = held.get(id);

    if (!h) return;
    if (h.wire === null) {
      held.delete(id);
      tell({ type: 'sock', id, ev: 'close', code: 1000, reason: '' });
    } else if (h.wire.readyState <= 1) {
      h.ours = true;
      h.wire.close(1000);
    }
  }

  /** Resolves once `ok()` holds (re-checked on each frame and the close), or at `end`. */
  function until(h: Held, ok: () => boolean, end: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, Math.max(end - Date.now(), 0));

      function done(): void {
        clearTimeout(timer);
        h.nudge = () => {};
        resolve();
      }
      h.nudge = () => { if (ok()) done(); };
      h.nudge();
    });
  }

  /**
   * M12's receipt: true when the dead page's draft is no news.
   *
   * ⚠️ NEVER MID-(RE)AUTHENTICATION: Node queues what arrives before a socket's room is set up and drops the
   * queue at a close (`ClientConnection.ts` `close()`), yet the close is clean. A socket that carried frames is
   * closed only once it has heard two: `Authenticated`, then what Node sends as it sets the room up and drains
   * that queue (the awareness or the answer to the step 1). Not two by the deadline: the close is mid-authentication,
   * and fails however fast and clean Node answers it.
   */
  async function settle(): Promise<boolean> {
    dead = true;
    const end = Date.now() + (o.settle ?? SETTLE_WAIT);
    const waits = [...held.values()].map(async (h) => {
      if (h.wire === null) return true;
      if (h.wire.readyState === 1 && h.out > 0) await until(h, () => h.closed || h.in >= 2, end);
      const early = !h.closed && h.in < 2;

      if (h.wire.readyState <= 1) {
        h.ours = true;
        h.wire.close(1000);
      }
      if (h.out === 0) return true;
      await until(h, () => h.closed, end);

      return !early && h.closed && h.clean;
    });
    const closes = await Promise.all(waits);

    held.forEach((h) => { if (h.timer !== null) clearTimeout(h.timer); });

    return left || !dirty || (sent && !lossy && closes.every(Boolean));
  }

  return {
    /** One message from the page (already through `fromPage()`): the sockets', and what M12 reads off the rest. */
    heard(message: FromPage): void {
      if (dead) return;
      switch (message.type) {
        case 'sockOpen': open(message.id, message.url); return;
        case 'sockSend': send(message.id, message.b64); return;
        case 'sockClose': close(message.id); return;
        case 'input':
          // Unbound, `input` carries no `sent`: a classic box, the host's own saves.
          if (message.sent !== undefined) [dirty, sent] = [true, message.sent];
          return;
        case 'sent': sent = message.sent; return;
        case 'acked': [dirty, lossy] = [false, false]; return;
        // Left the room: the host acts on `room{stored, keep}` (M4).
        case 'room': if (!message.bound) dirty = false; return;
        case 'left': left = true; return;
        default:
      }
    },

    /** A `sockSend` that failed `fromPage()` (the b64 cap): a frame that never went. */
    dropped(): void {
      lossy = true;
    },

    /**
     * M11's `ticket{seq}` handler: outbox first, then join, once per ask and one ask in flight. Any failure
     * answers null, so the box stays today's editor.
     */
    async ticket(join: Join): Promise<TicketAnswer | null> {
      if (asking || dead) return null;
      asking = true;
      const first = !asked;

      asked = true;
      try {
        // 1. Only the first ask of a life seeded with a surviving draft: the dead life's receipt decides
        // whether that draft is news. No dead life (a first mount) has none, so it is.
        let queued = false;

        if (first && join.draft && !await (join.dead() ?? Promise.resolve(false))) {
          await join.keep();
          queued = true;
        }
        // 2. A full drain and pull, only if 1 queued something or the outbox holds this document.
        if (queued || !await join.drained(0)) await join.syncAfter();
        // 3. Then nothing of it may be left.
        if (!await join.drained()) return null;
        // 4.
        const answer = await join.ask();

        if (answer !== null && answer.collab !== false && SOCKET_URL.test(answer.url)) allowed.add(bare(answer.url));

        return dead ? null : answer;
      } catch {
        return null;
      } finally {
        asking = false;
      }
    },

    /** `background`: every socket closes, as the network would (`collab.ts` keeps the doc and reconnects). */
    pause(): void {
      paused = true;
      held.forEach((h) => {
        if (h.wire !== null && h.wire.readyState <= 1) {
          h.ours = true;
          h.wire.close(1000, 'away');
        }
      });
    },

    /** `active`: the opens asked while away go now. */
    resume(): void {
      paused = false;
      held.forEach((h) => { if (h.wire === null && !dead) connect(h); });
    },

    /** The page is gone (replaced, unmounted): M12's receipt, once. Nothing reaches the page from here on. */
    receipt(): Promise<boolean> {
      ending ??= settle();

      return ending;
    },
  };
}

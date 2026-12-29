/**
 * "Marta is writing…" off the web's own socket: the two whispers, the two calls
 * that open the door, and a small Pusher-protocol (v7) client both apps share.
 *
 * ⚠️ IN-HOUSE, NOT `pusher-js`. Its React Native build needs a native module
 * (netinfo), which would take the phone off OTA; this file needs only a
 * `WebSocket` constructor, which each app passes in — the phone's adds an
 * `Origin` header, the desktop's is the webview's own. See
 * piju:dev-docs/2026-10-02-live-presence-on-phone-and-desktop.md §7.1.
 *
 * ⚠️ A WHISPER IS UNTRUSTED. Any member of the board can send any payload, so
 * only two numbers are ever read out of one, and a name is never taken off the
 * wire — the receiver resolves `by` against its own people (`view/presence`).
 */

import { keepEditor } from './collab';
import { type Transport } from './types';

/** The two whispers; `client-` is the protocol's prefix, added on the wire. */
export const TYPING = 'typing';
export const EDITING = 'editing';
export type Doing = typeof TYPING | typeof EDITING;

/** `routes/channels.php`'s channel — the web's, unchanged. */
export function channelFor(spaceId: number): string {
  return `private-task-space.${spaceId}`;
}

export interface Whisper {
  task_id: number;
  by: number;
}

/** `ReverbClientConfig::forBrowser()`, less the web-only `authEndpoint`. */
export interface LiveConfig {
  key: string;
  wsHost: string;
  wsPort: number;
  wssPort: number;
  forceTLS: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function positive(value: unknown): number | null {
  const n = Number(value);

  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Numbers only, or null. A string is parsed first — a socket frame nests its data as JSON text. */
export function parseWhisper(data: unknown): Whisper | null {
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }

  if (!isRecord(data)) return null;

  const taskId = positive(data.task_id);
  const by = positive(data.by);

  return taskId === null || by === null ? null : { task_id: taskId, by };
}

export function whisperPayload(taskId: number, by: number): Whisper {
  return { task_id: Number(taskId) || 0, by: Number(by) || 0 };
}

/**
 * The socket's address and key; null when the server says live is off (a 200
 * with no usable config); undefined when it could not be asked — not an
 * answer, so not one to keep. Either way no notices, silently.
 */
export async function liveConfig(transport: Transport): Promise<LiveConfig | null | undefined> {
  try {
    const response = await transport({ method: 'GET', path: '/api/v1/live', headers: { Accept: 'application/json' } });

    if (response.status !== 200 || !isRecord(response.body)) return undefined;
    // The same answer names the phone's editor (M6): an open that follows needs no fetch of its own.
    keepEditor(transport, response.body);

    const live = response.body.live;

    if (!isRecord(live) || typeof live.key !== 'string' || live.key === '' || typeof live.wsHost !== 'string' || live.wsHost === '') {
      return null;
    }

    const wsPort = positive(live.wsPort);
    const wssPort = positive(live.wssPort);

    if (wsPort === null || wssPort === null) return null;

    return { key: live.key, wsHost: live.wsHost, wsPort, wssPort, forceTLS: live.forceTLS === true };
  } catch {
    return undefined;
  }
}

/** The channel signature (`key:signature`) for this socket, or null when refused or unreachable. */
export async function authorise(transport: Transport, socketId: string, channel: string): Promise<string | null> {
  try {
    const response = await transport({
      method: 'POST',
      path: '/api/v1/broadcasting/auth',
      headers: { Accept: 'application/json' },
      body: { socket_id: socketId, channel_name: channel },
    });
    const auth = response.status === 200 && isRecord(response.body) ? response.body.auth : null;

    return typeof auth === 'string' && auth !== '' ? auth : null;
  } catch {
    return null;
  }
}

/** The slice of a `WebSocket` this needs. */
export interface LiveWebSocket {
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(): void;
}

export type LiveWebSocketConstructor = new (url: string) => LiveWebSocket;

export interface LiveSocketOptions {
  config: LiveConfig;
  /** Usually `(id, channel) => authorise(transport, id, channel)`. Null = refused. */
  authorise: (socketId: string, channel: string) => Promise<string | null>;
  WebSocket: LiveWebSocketConstructor;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  onWhisper: (kind: Doing, spaceId: number, payload: Whisper) => void;
}

export interface LiveSocket {
  join(spaceId: number): void;
  leave(spaceId: number): void;
  /** False when the channel is not subscribed (yet): nothing was sent. */
  whisper(spaceId: number, kind: Doing, payload: Whisper): boolean;
  close(): void;
}

/** No word from the server for this long after a ping (or after connecting): the socket is dead. */
export const PONG_WAIT = 30_000;
const RECONNECT_BASE = 1000;
const RECONNECT_MAX = 30_000;

/** Pusher's 4000–4099 close codes say never come back; every other close backs off and retries. */
const fatal = (code: number): boolean => code >= 4000 && code < 4100;

/**
 * A minimal Pusher v7 client: private channels, client events, ping/pong,
 * reconnect with capped backoff. Connects on the first join, closes when the
 * last channel is left — nothing keeps running once nothing is joined.
 */
export function createLiveSocket(options: LiveSocketOptions): LiveSocket {
  const { config, setTimer, clearTimer } = options;
  const url = `${config.forceTLS ? 'wss' : 'ws'}://${config.wsHost}:${config.forceTLS ? config.wssPort : config.wsPort}`
    + `/app/${config.key}?protocol=7&client=js&version=8.4.0&flash=false`;

  /** What the caller wants; survives a reconnect. */
  const joined = new Set<number>();
  /** `pusher:subscribe` sent on this connection. */
  const requested = new Set<number>();
  /** Confirmed by the server on this connection: the only channels a whisper goes out on. */
  const subscribed = new Set<number>();

  let socket: LiveWebSocket | null = null;
  let socketId: string | null = null;
  /** Bumped per connection, so a late callback from an old one does nothing. */
  let epoch = 0;
  let attempts = 0;
  let activity = 120_000;
  let idleTimer: unknown = null;
  let deadTimer: unknown = null;
  let reconnectTimer: unknown = null;

  const send = (message: Record<string, unknown>): void => {
    try {
      socket?.send(JSON.stringify(message));
    } catch {
      // A dying socket; its close event does the rest.
    }
  };

  const stopTimers = (): void => {
    if (idleTimer !== null) clearTimer(idleTimer);
    if (deadTimer !== null) clearTimer(deadTimer);
    idleTimer = deadTimer = null;
  };

  const waitForWord = (): void => {
    deadTimer = setTimer(() => {
      deadTimer = null;
      drop(true);
    }, PONG_WAIT);
  };

  /** Any frame proves the line alive: ping only after `activity_timeout` of silence. */
  const arm = (): void => {
    stopTimers();
    idleTimer = setTimer(() => {
      idleTimer = null;
      send({ event: 'pusher:ping', data: {} });
      waitForWord();
    }, activity);
  };

  const scheduleReconnect = (): void => {
    if (reconnectTimer !== null || joined.size === 0) return;

    const wait = Math.min(RECONNECT_BASE * 2 ** attempts, RECONNECT_MAX);
    attempts += 1;
    reconnectTimer = setTimer(() => {
      reconnectTimer = null;
      if (socket === null && joined.size > 0) connect();
    }, wait);
  };

  /** `reconnect` false: closed for good (a fatal code, or nothing left joined). */
  function drop(reconnect: boolean): void {
    const old = socket;

    epoch += 1;
    socket = null;
    socketId = null;
    requested.clear();
    subscribed.clear();
    stopTimers();

    if (old !== null) {
      try {
        old.close();
      } catch {
        // Already gone.
      }
    }

    if (reconnect) scheduleReconnect();
  }

  /**
   * Refused (no signature, or the server's 4009 to its subscribe): unjoined, so
   * the caller's next `join` asks again — never a retry loop of our own.
   */
  const refuse = (spaceId: number): void => {
    joined.delete(spaceId);
    requested.delete(spaceId);
    subscribed.delete(spaceId);
    if (joined.size === 0) shutdown();
  };

  const subscribe = (spaceId: number): void => {
    const mine = epoch;
    const id = socketId;

    if (id === null) return;

    Promise.resolve()
      .then(() => options.authorise(id, channelFor(spaceId)))
      .then((auth) => {
        if (mine !== epoch || !joined.has(spaceId) || requested.has(spaceId)) return;
        if (!auth) {
          refuse(spaceId);

          return;
        }
        requested.add(spaceId);
        send({ event: 'pusher:subscribe', data: { channel: channelFor(spaceId), auth } });
      })
      .catch(() => undefined);
  };

  const spaceOf = (channel: unknown): number | null => {
    const prefix = channelFor(0).slice(0, -1);

    return typeof channel === 'string' && channel.startsWith(prefix) ? positive(channel.slice(prefix.length)) : null;
  };

  const receive = (raw: unknown): void => {
    let message: unknown;

    try {
      message = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      return;
    }

    if (!isRecord(message)) return;

    arm();

    let data: unknown = message.data;

    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch {
        // Left as the string; only a whisper's payload is read further, and it re-checks.
      }
    }

    const spaceId = spaceOf(message.channel);

    switch (message.event) {
      case 'pusher:connection_established': {
        if (!isRecord(data) || typeof data.socket_id !== 'string') return;
        socketId = data.socket_id;
        activity = (positive(data.activity_timeout) ?? 120) * 1000;
        arm();
        joined.forEach(subscribe);

        return;
      }
      case 'pusher:ping':
        send({ event: 'pusher:pong', data: {} });

        return;
      case 'pusher:error': {
        // Information, as in pusher-js: a close that matters comes as a close.
        // Reverb answers a refused subscribe with a channel-less 4009, in order —
        // so it is the oldest subscribe still waiting.
        if (!isRecord(data) || Number(data.code) !== 4009) return;

        const refused = spaceId ?? [...requested].find((id) => !subscribed.has(id));

        if (refused !== undefined && !subscribed.has(refused)) refuse(refused);

        return;
      }
      case 'pusher_internal:subscription_succeeded':
        if (spaceId !== null && requested.has(spaceId)) subscribed.add(spaceId);
        // Backoff resets only on a connection that proved useful, so one the server keeps closing never loops at 1 s.
        attempts = 0;

        return;
      case `client-${TYPING}`:
      case `client-${EDITING}`: {
        if (spaceId === null || !subscribed.has(spaceId)) return;

        const payload = parseWhisper(data);

        if (payload === null) return;

        try {
          options.onWhisper(message.event === `client-${EDITING}` ? EDITING : TYPING, spaceId, payload);
        } catch {
          // A listener's bug is not the socket's.
        }
      }
    }
  };

  function connect(): void {
    epoch += 1;
    const mine = epoch;

    let ws: LiveWebSocket;

    try {
      ws = new options.WebSocket(url);
    } catch {
      scheduleReconnect();

      return;
    }

    socket = ws;
    ws.onerror = () => undefined;
    ws.onmessage = (event) => {
      if (mine === epoch) receive(event?.data);
    };
    ws.onclose = (event) => {
      if (mine === epoch) drop(!fatal(Number(event?.code)));
    };
    waitForWord();
  }

  function shutdown(): void {
    drop(false);

    if (reconnectTimer !== null) clearTimer(reconnectTimer);
    reconnectTimer = null;
    attempts = 0;
  }

  return {
    join(spaceId) {
      const id = positive(spaceId);

      if (id === null || joined.has(id)) return;

      joined.add(id);

      if (socket === null) {
        if (reconnectTimer === null) connect();
      } else if (socketId !== null) {
        subscribe(id);
      }
    },

    leave(spaceId) {
      const id = positive(spaceId);

      if (id === null || !joined.delete(id)) return;

      if (requested.delete(id)) send({ event: 'pusher:unsubscribe', data: { channel: channelFor(id) } });
      subscribed.delete(id);

      if (joined.size === 0) shutdown();
    },

    whisper(spaceId, kind, payload) {
      const id = positive(spaceId);

      if (id === null || !subscribed.has(id) || socket === null || (kind !== TYPING && kind !== EDITING)) return false;

      send({ event: `client-${kind}`, channel: channelFor(id), data: whisperPayload(payload.task_id, payload.by) });

      return true;
    },

    close() {
      joined.clear();
      shutdown();
    },
  };
}

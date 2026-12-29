/**
 * One open task's notices over a port to the app's one live socket — shared by
 * the desktop and the phone, which differ only in the `WebSocket` they hand the
 * hub (the phone's names an `Origin`), in the phone's foreground (`pause`) and
 * in how a sentence is composed (each app's own reader).
 *
 * ⚠️ NAMES COME FROM `resolve` — the screen's own board people — never from the
 * wire; an id it does not know is dropped (`./presence`).
 *
 * ⚠️ A SPACE IS JOINED WHILE ANYONE WATCHES IT, plus `LEAVE_GRACE` after the
 * last one stops, so flicking between two tasks of one board does not
 * resubscribe; the core socket closes itself when nothing is joined. Live being
 * off (no config, no transport) is silence, never an error.
 */

import { authorise, createLiveSocket, liveConfig, whisperPayload, type Doing, type LiveConfig, type LiveSocket, type LiveWebSocketConstructor, type Whisper } from '../wire/live';
import type { Transport } from '../wire/types';
import { createPresence } from './presence';

export const LEAVE_GRACE = 10_000;

export type WhisperListener = (kind: Doing, payload: Whisper) => void;

/** What a task panel needs of a socket — the app's own, or a window's bridge to it. */
export interface LivePort {
  /** Listens to one space's whispers; the returned function stops. */
  watch(spaceId: number, listener: WhisperListener): () => void;
  /** False when nothing was sent. */
  whisper(spaceId: number, kind: Doing, payload: Whisper): boolean;
}

export interface LiveTask {
  spaceId: number;
  taskId: number;
  viewerId: number;
  resolve(by: number): string | undefined;
}

export interface TaskLive {
  names(kind: Doing): string[];
  onChange(listener: () => void): () => void;
  say(kind: Doing): void;
  close(): void;
}

export type OpenLive = (task: LiveTask) => TaskLive;

export function openerOver(port: LivePort): OpenLive {
  return task => {
    const presence = createPresence({ setTimer: (run, ms) => setTimeout(run, ms), clearTimer: timer => clearTimeout(timer as ReturnType<typeof setTimeout>) });
    presence.forTask(task.taskId, task.viewerId, task.resolve);
    const unwatch = port.watch(task.spaceId, (kind, payload) => presence.arrive(kind, payload));
    return {
      names: presence.names,
      onChange: presence.onChange,
      say(kind) { if (presence.shouldSay(kind) && port.whisper(task.spaceId, kind, whisperPayload(task.taskId, task.viewerId))) presence.said(kind); },
      close() { unwatch(); presence.clear(); },
    };
  };
}

export interface LiveHub {
  port: LivePort;
  /** The session's transport, or null on sign-out. Who watches is kept, and re-joined over the new one. */
  configure(transport: Transport | null): void;
  /** Closes the socket at once, keeping who still watches; `resume` re-joins them. The phone's background. */
  pause(): void;
  resume(): void;
}

interface Room { listeners: Set<WhisperListener>; grace: unknown }

/** The app's one socket behind a `LivePort`. `WebSocket` is read each time a socket is made. */
export function createLiveHub(options: {
  WebSocket: () => LiveWebSocketConstructor;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}): LiveHub {
  const setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = options.clearTimer ?? (timer => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const rooms = new Map<number, Room>();
  let transport: Transport | null = null;
  let paused = false;
  /** Only a real answer — a config, or null for live off. A failed ask is asked again by the next join. */
  let known: LiveConfig | null | undefined;
  let opening: Promise<LiveSocket | null> | null = null;
  let ready: LiveSocket | null = null;

  const drop = (): void => {
    const old = opening;
    opening = null;
    ready = null;
    void old?.then(socket => socket?.close());
  };

  const socket = (): Promise<LiveSocket | null> => {
    const at = transport;
    if (at === null || paused) return Promise.resolve(null);
    if (opening !== null) return opening;
    const mine: Promise<LiveSocket | null> = (known !== undefined ? Promise.resolve(known) : liveConfig(at)).then(found => {
      if (opening !== mine) return null;
      if (found === undefined) { opening = null; return null; }
      known = found;
      if (found === null) return null;
      const made = ready = createLiveSocket({
        config: found,
        authorise: (id, channel) => authorise(at, id, channel),
        WebSocket: options.WebSocket(),
        setTimer,
        clearTimer,
        onWhisper: (kind, spaceId, payload) => rooms.get(spaceId)?.listeners.forEach(listener => listener(kind, payload)),
      });
      // Every room, including one whose join met a failed ask earlier.
      rooms.forEach((_room, id) => made.join(id));
      return made;
    });
    opening = mine;
    return mine;
  };

  /** Idempotent on a joined space; a refused one asks again. */
  const join = (spaceId: number): void => {
    void socket().then(open => { if (open !== null && open === ready && rooms.has(spaceId)) open.join(spaceId); });
  };

  return {
    configure(next) {
      transport = next;
      known = undefined;
      drop();
      // A room only in its leave grace is nobody's now: a new session does not re-join it.
      rooms.forEach((room, id) => {
        if (room.listeners.size > 0) { join(id); return; }
        if (room.grace !== null) clearTimer(room.grace);
        rooms.delete(id);
      });
    },

    pause() {
      paused = true;
      drop();
      rooms.forEach((room, id) => {
        if (room.grace !== null) clearTimer(room.grace);
        room.grace = null;
        if (room.listeners.size === 0) rooms.delete(id);
      });
    },

    resume() {
      paused = false;
      rooms.forEach((_room, id) => join(id));
    },

    port: {
      watch(spaceId, listener) {
        let room = rooms.get(spaceId);
        if (room === undefined) rooms.set(spaceId, room = { listeners: new Set(), grace: null });
        if (room.grace !== null) { clearTimer(room.grace); room.grace = null; }
        room.listeners.add(listener);
        join(spaceId);
        const mine = room;
        return () => {
          mine.listeners.delete(listener);
          if (mine.listeners.size > 0 || mine.grace !== null || rooms.get(spaceId) !== mine) return;
          mine.grace = setTimer(() => {
            if (rooms.get(spaceId) !== mine) return;
            rooms.delete(spaceId);
            ready?.leave(spaceId);
          }, LEAVE_GRACE);
        };
      },
      whisper: (spaceId, kind, payload) => ready?.whisper(spaceId, kind, payload) ?? false,
    },
  };
}

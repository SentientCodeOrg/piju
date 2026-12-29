/**
 * The phone's one live socket — "Marta is writing…" while a task is open.
 *
 * ⚠️ JOINED ONLY WHILE A TASK IS WATCHED AND THE APP IS NOT IN THE BACKGROUND.
 * `background` closes the socket at once (no grace: a backgrounded app's timers
 * are not to be trusted, and a pocketed phone has nothing to show); iOS's
 * `inactive` (a call banner, Control Centre, the app switcher) keeps it; coming
 * back re-joins whatever is still watched. Rooms, the leave grace and the
 * config's caching are core's (`createLiveHub`).
 *
 * ⚠️ AN EXPLICIT `Origin`. React Native's `WebSocket` sends none, and a Reverb
 * with `allowed_origins` set refuses that; `new WebSocket(url, protocols,
 * { headers })` is RN's own extension, so the socket says it is the pairing's
 * server. JS-only on purpose (OTA): no native module, no `pusher-js`.
 * piju:dev-docs/2026-10-02-live-presence-on-phone-and-desktop.md §5.3, §7.
 */

import { AppState } from 'react-native';
import { createLiveHub, LEAVE_GRACE, type LivePort } from '@piju/core/view/liveTask';
import { editorOf } from '@piju/core/wire/collab';
import type { LiveWebSocketConstructor } from '@piju/core/wire/live';
import type { Transport } from '@piju/core/wire/types';

export { LEAVE_GRACE };

let current: Transport | null = null;
let origin = '';
let watching: { remove(): void } | null = null;

/** `scheme://host[:port]` of a base URL — not `new URL().origin`, which Hermes does not implement. */
export function originOf(baseUrl: string): string {
  return /^(https?:\/\/[^/?#]+)/i.exec(baseUrl)?.[1] ?? '';
}

/** RN's `WebSocket` with the `Origin` header its constructor's third argument allows. */
function withOrigin(sent: string): LiveWebSocketConstructor {
  const Native = globalThis.WebSocket as unknown as new (url: string, protocols?: undefined, options?: { headers: Record<string, string> }) => object;

  return class {
    constructor(url: string) {
      return new Native(url, undefined, sent === '' ? undefined : { headers: { Origin: sent } });
    }
  } as unknown as LiveWebSocketConstructor;
}

const hub = createLiveHub({ WebSocket: () => withOrigin(origin) });

function onAppState(next: string): void {
  if (next === 'background') hub.pause();
  else if (next === 'active') hub.resume();
}

/** The paired session's transport and server, or null on sign-out: the socket closes and the config is read afresh next time. */
export function configureLive(transport: Transport | null, baseUrl = ''): void {
  if (transport === current && originOf(baseUrl) === origin) return;
  current = transport;
  origin = originOf(baseUrl);
  watching?.remove();
  watching = null;
  const away = AppState.currentState === 'background';
  if (away) hub.pause();
  hub.configure(transport);
  if (!away) hub.resume();
  if (transport !== null) watching = AppState.addEventListener('change', onAppState);
  // The editor switch (plan M6) in memory before the first note opens: an open never waits for it.
  if (transport !== null) void editorOf(transport);
}

export const livePort: LivePort = hub.port;

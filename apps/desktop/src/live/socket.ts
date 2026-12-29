/**
 * The desktop's one live socket — main's alone. Task windows are separate
 * webviews that reach it through `chrome/taskWindows.ts` (`liveWatch`,
 * `liveSay`, `task:whisper`), so there is one connection per app. Rooms, the
 * leave grace and the config's caching are core's (`createLiveHub`); this
 * file only hands it the webview's own `WebSocket`. Plan §6.
 */

import { createLiveHub, LEAVE_GRACE, type LivePort, type WhisperListener } from '@piju/core/view/liveTask';
import type { LiveWebSocketConstructor } from '@piju/core/wire/live';
import type { Transport } from '@piju/core/wire/types';

export { LEAVE_GRACE };
export type { LivePort, WhisperListener };

const hub = createLiveHub({ WebSocket: () => globalThis.WebSocket as unknown as LiveWebSocketConstructor });
let current: Transport | null = null;

/** The signed-in session's transport, or null on sign-out: the socket closes and the config is read afresh next time. */
export function configureLive(transport: Transport | null): void {
  if (transport === current) return;
  current = transport;
  hub.configure(transport);
}

export const livePort: LivePort = hub.port;

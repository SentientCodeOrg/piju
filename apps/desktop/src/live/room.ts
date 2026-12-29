/**
 * The desktop's ticket port for a live room (collaborative-editing plan §4.5,
 * §5.2, P5): `POST /api/v1/{notes|tasks}/{id}/collab-ticket`, Sanctum. The
 * request and the outbox wait are core's (`@piju/core/wire/collab`), one port
 * for the desktop and the phone (phone live editing plan M11).
 *
 * ⚠️ OUTBOX FIRST, THEN JOIN (A§6.6): the ticket is asked only once no queued
 * write of the document is left on this device (`outboxDrained`).
 *
 * ⚠️ ASKED WHENEVER THE ENGINE IS PROSE (P4 review): the ticket decides, never
 * the `editor` field's `collab` word. Offline, or any failed request: null.
 */
import { collabTicket, outboxDrained } from '@piju/core/wire/collab';
import type { Transport } from '@piju/core/wire/types';
import type { NoTicket, RoomPort, Ticket } from '../../../../resources/js/web/proseEditor/types';
import { editorSwitches } from '../../../../resources/js/web/editorBox';
import { DESKTOP_BASE_URL } from '../session/session';

/**
 * The host a ticket's socket address must be on (`proseEditor/mount.ts` `onAppHost`): the API's,
 * since this page's own is `tauri://localhost`. A local collab server (loopback) passes too.
 */
export const APP_HOST = new URL(DESKTOP_BASE_URL).hostname;

/** D9: does this device run live rooms — the engine is prose and a ticket may be granted? A reader who cannot write then watches one. */
export const watchesRooms = (): boolean => {
  const { engine, collab } = editorSwitches();
  return engine === 'prose' && collab === 'on';
};

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

export const ROOMS_WAIT_MS = 3_000;

/**
 * A closing window first lets its live boxes' last keystrokes reach Node (collab P8 review S3), for
 * `collab.ts`'s `SETTLE_WAIT` at most: acknowledged, a box clears its draft (`prose:acked`), so the
 * draft handed to main holds only edits Node never had — never a false conflict at the next open.
 */
export async function roomsSettled(wait = ROOMS_WAIT_MS): Promise<void> {
  for (const end = Date.now() + wait; document.querySelector('[data-rich-room][data-rich-unsynced]') !== null && Date.now() < end;) await sleep(50);
}

export { outboxDrained };

/**
 * `drained`: {@link outboxDrained} on main's own store; a note or task window,
 * which holds no store, asks main for it.
 */
export function desktopRoom(transport: Transport, drained: () => Promise<boolean>, doc: 'note' | 'task', id: number): RoomPort {
  return {
    doc,
    id,
    host: APP_HOST,
    ticket: async (): Promise<Ticket | NoTicket | null> =>
      (await drained().catch(() => false) ? await collabTicket(transport, doc, id) as Ticket | NoTicket | null : null),
  };
}

/**
 * A live room's ticket port, shared by the desktop and the phone (phone live
 * editing plan M11, `dev-docs/2026-10-06-phone-live-editing-plan.md`; the
 * desktop's own was collaborative-editing plan §4.5, §5.2):
 * `POST /api/v1/{notes|tasks}/{id}/collab-ticket`, Sanctum, and the outbox it
 * waits for, and the phone's switch off `GET /api/v1/live`.
 *
 * ⚠️ OUTBOX FIRST, THEN JOIN (A§6.6). A ticket is asked only once no queued
 * write of the document is left on this device: a room joined while one waits
 * would race it, and the queued write would then land as a classic writer
 * under the room. A queue that does not drain in {@link OUTBOX_WAIT} answers
 * null, so the box stays today's editor and the write goes out as it always did.
 */
import type { Db } from '../store/db';
import type { Transport } from './types';

/** `CollabTicketController`'s answer: a grant, or a refusal (`off`, `too_large`, `binned`, `cohort`). */
export type CollabTicket =
  | { collab?: true; ticket: string; schema: number; doc: string; role?: 'rw' | 'ro'; url: string }
  | { collab: false; reason: string };

/** How long a join waits for this device's queued writes of the document to go out. */
export const OUTBOX_WAIT = 10_000;

const QUEUED = {
  note: `select 1 as one from queue where tenant_id = ? and type = 'note.update' and json_extract(args, '$.note_id') = ?`,
  task: `select 1 as one from queue where tenant_id = ? and type = 'task.update' and json_extract(args, '$.task_id') = ?`,
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** True once nothing of this document waits in the outbox; false if it is still there after `wait` (0: asked once). */
export async function outboxDrained(db: Db, tenantId: number, doc: 'note' | 'task', id: number, wait = OUTBOX_WAIT): Promise<boolean> {
  for (const end = Date.now() + wait; ; await sleep(200)) {
    if (await db.get(QUEUED[doc], [tenantId, id]) === null) return true;
    if (Date.now() >= end) return false;
  }
}

/** The ticket, a refusal, or null: offline, any failed request, a body that is neither. */
export async function collabTicket(transport: Transport, doc: 'note' | 'task', id: number): Promise<CollabTicket | null> {
  try {
    const response = await transport({
      method: 'POST',
      path: `/api/v1/${doc === 'note' ? 'notes' : 'tasks'}/${id}/collab-ticket`,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: {},
    });
    const body = response.body as Record<string, unknown> | null;

    return response.status === 200 && body !== null && (typeof body.ticket === 'string' || body.collab === false)
      ? body as unknown as CollabTicket
      : null;
  } catch {
    return null;
  }
}

/** `"{engine} {collab}"`, split: which page the phone mounts, and whether its box may join a room. */
export interface Editor {
  engine: 'rich' | 'prose';
  collab: 'on' | 'off';
}

/** Never answered, or unusable: the old page (plan M6). */
export const RICH_OFF: Editor = { engine: 'rich', collab: 'off' };

let held: { transport: Transport; editor: Editor } | null = null;

/** The answer this process holds for `transport`, or null: an open with none mounts the old page (M6). */
export function editorHeld(transport: Transport | null): Editor | null {
  return held !== null && held.transport === transport ? held.editor : null;
}

/** A 200 from `/api/v1/live` read for its `phone` word, kept for `transport`; unusable: {@link RICH_OFF}, nothing kept. `liveConfig` hands its own fetch here too. */
export function keepEditor(transport: Transport, body: unknown): Editor {
  const said = (body as { phone?: unknown } | null)?.phone;
  const words = typeof said === 'string' ? /^(rich|prose) (on|off)$/.exec(said) : null;

  if (words === null) return RICH_OFF;
  const editor = { engine: words[1], collab: words[2] } as Editor;

  held = { transport, editor };

  return editor;
}

/** One `/api/v1/live` ask per transport in this long: every open and the sign-in share it, in flight or answered. */
export const ASK_AGAIN = 30_000;

let asking: { transport: Transport; at: number; answer: Promise<Editor> } | null = null;

/**
 * The phone's switch (M6): `/api/v1/live`'s `phone`. ⚠️ THE ANSWER IN MEMORY FIRST: with one held, this answers
 * it at once and refreshes it in the background; with none, it waits, never longer than a second and a half.
 * Offline, an old server, an unknown word: {@link RICH_OFF}, and nothing is kept. At most one GET per
 * {@link ASK_AGAIN}: a call inside it reuses the last ask.
 */
export function editorOf(transport: Transport | null): Promise<Editor> {
  if (transport === null) return Promise.resolve(RICH_OFF);
  const now = editorHeld(transport);

  if (asking === null || asking.transport !== transport || Date.now() - asking.at >= ASK_AGAIN) {
    asking = {
      transport,
      at: Date.now(),
      answer: transport({ method: 'GET', path: '/api/v1/live', headers: { Accept: 'application/json' } })
        .then((response) => (response.status === 200 ? keepEditor(transport, response.body) : RICH_OFF))
        .catch(() => RICH_OFF),
    };
  }
  const asked = asking.answer;

  return now !== null ? Promise.resolve(now) : Promise.race([asked, sleep(1_500).then(() => RICH_OFF)]);
}

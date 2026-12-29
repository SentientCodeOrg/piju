/**
 * Presence's fresh text (D5 of dev-docs/2026-10-02-notes-bigger-items.md) into
 * the store — shared by the desktop and the phone, which both take the ONE
 * row the ping answered rather than running a sync.
 */

import type { Db } from './db';

/**
 * The open note as somebody else last saved it — the presence answer's one row (D5).
 * `updatedBy` absent keeps the row's own: a live room's store says what the
 * column holds, not who wrote it (collab plan §5.6).
 */
export interface FreshNote { tenantId: number; id: number; title: string; body: string; updatedAt: string | null; updatedBy?: number | null }

/** D5's ping: every 10 s while a note is open and the window visible. */
export const PRESENCE_EVERY = 10000;

/** The later of two ISO instants; null counts as never. */
export function later(a: string | null, b: string | null): string | null {
  return a === null || (b !== null && Date.parse(b) > Date.parse(a)) ? b : a;
}

/**
 * {@link FreshNote} into the store, as a pull writes it — ONE statement, so no
 * edit can be queued between the check and the write: only over an older row,
 * and never while this note's own `note.update` waits. True when it wrote.
 */
export async function writeFreshNote(db: Db, note: FreshNote): Promise<boolean> {
  const wrote = await db.get<{ id: number }>(
    `update notes set title = ?, body = ?, updated_at = ?, updated_by = case when ? then updated_by else ? end
      where tenant_id = ? and id = ?
        and (updated_at is null or julianday(updated_at) < julianday(?))
        and not exists (select 1 from queue where tenant_id = ? and type = 'note.update' and json_extract(args, '$.note_id') = ?)
      returning id`,
    [note.title, note.body, note.updatedAt, note.updatedBy === undefined ? 1 : 0, note.updatedBy ?? null, note.tenantId, note.id, note.updatedAt, note.tenantId, note.id]);
  return wrote !== null;
}

/** A task description as a live room last stored it (collab plan P6): the column now says `description`. */
export interface FreshTask { tenantId: number; id: number; description: string; updatedAt: string | null }

/**
 * {@link FreshTask} into the store, as a pull writes it — {@link writeFreshNote}'s guard: only over
 * an older row, never while this task's own `task.update` waits. Without it the panel's stored
 * text stays at the last pull while the room moves, and a box that leaves reads the old text as news.
 */
export async function writeFreshTask(db: Db, task: FreshTask): Promise<boolean> {
  const wrote = await db.get<{ id: number }>(
    `update tasks set description = ?, updated_at = ?
      where tenant_id = ? and id = ?
        and (updated_at is null or julianday(updated_at) < julianday(?))
        and not exists (select 1 from queue where tenant_id = ? and type = 'task.update' and json_extract(args, '$.task_id') = ?)
      returning id`,
    [task.description || null, task.updatedAt, task.tenantId, task.id, task.updatedAt, task.tenantId, task.id]);
  return wrote !== null;
}

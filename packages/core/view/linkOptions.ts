/**
 * The `/` picker's task and note groups, mirroring
 * `NoteController::linkOptions()` (`app/Http/Controllers/NoteController.php:1193`)
 * over this device's own mirror — for a native host with no server to ask
 * (`dev-docs/2026-09-23-rich-editor-on-every-client.md`, D3's `links` port).
 *
 * ⚠️ THE SAME ANSWER, MINUS ONE THING THE SERVER CANNOT SEE. Same space
 * scope, the same case- and accent-blind CONTAINS match (`fold()`, the
 * twin of the server's `piju_fold`, applied in JS before the cap because
 * SQLite's `like` folds ASCII alone), the same eight-row cap per group
 * (`PICKER_LIMIT`), open tasks before done ones then id descending, notes by
 * `updated_at` descending, the writing note excluded, an empty group dropped
 * rather than drawn with nothing under it, and the same two url shapes.
 * `wikiTargets.ts`'s own reason applies here too: a `/items/-3/open` or
 * `/notes/-3/open` written into prose would outlive the create that
 * renumbers it, so a negative (unsynced) id is never offered.
 *
 * ⚠️ NO `label` HERE. The server resolves `app.note_link_tasks`/
 * `app.note_link_notes` per request; a native host reads the same two words
 * from `packages/ui/generated/rich-editor.ts`'s `linkGroups` and attaches
 * them itself, so this stays a plain read of the store.
 */

import type { Db } from '../store/db';
import { fold } from '../prose/fold';

const PICKER_LIMIT = 8;

export interface LinkOption {
  title: string;
  url: string;
  done: boolean;
}

export interface LinkGroup {
  key: 'tasks' | 'notes';
  items: LinkOption[];
}

export interface LinkOptionsQuery {
  tenantId: number;
  spaceId: number;
  query: string;
  /** The note being written, excluded from its own `notes` group. */
  exclude?: number;
}

async function taskOptions(db: Db, tenantId: number, spaceId: number, query: string): Promise<LinkOption[]> {
  // ⚠️ JOINED THROUGH `links`, NOT `tasks.space_id` — the server's own
  // `Task::scopeInSpace()` (`app/Models/Task.php:566-578`) joins
  // `space_links` on `space_id` and `is_listed = true`; it never reads the
  // task's own home space. A task linked onto this board from elsewhere is
  // offered here, and a sub-task with an unlisted home link on this same
  // board is not (phase-2 review, finding 1).
  const where = ['t.tenant_id = ?', 'l.space_id = ?', "coalesce(l.is_listed, 1) = 1", 't.id > 0'];
  const params: (string | number)[] = [tenantId, spaceId];

  const rows = await db.all<{ id: number; title: string; completed_at: string | null }>(
    `select t.id, t.title, t.completed_at
       from tasks t
       join links l on l.tenant_id = t.tenant_id and l.task_id = t.id
      where ${where.join(' and ')}
      order by case when t.completed_at is null then 0 else 1 end, t.id desc
      ${query === '' ? `limit ${PICKER_LIMIT}` : ''}`,
    params
  );

  return matching(rows, query).map((row) => ({
    title: row.title,
    done: row.completed_at !== null,
    // ⚠️ THE LINK IS BUILT HERE, not by a caller — `NoteController::taskOptions()`'s
    // own reason: one spelling of what a link to each kind looks like.
    url: `/items/${Number(row.id)}/open`,
  }));
}

async function noteOptions(
  db: Db,
  tenantId: number,
  spaceId: number,
  query: string,
  exclude?: number
): Promise<LinkOption[]> {
  const where = ['tenant_id = ?', 'space_id = ?', 'id > 0'];
  const params: (string | number)[] = [tenantId, spaceId];

  if (exclude !== undefined && exclude > 0) {
    where.push('id != ?');
    params.push(exclude);
  }

  const rows = await db.all<{ id: number; title: string }>(
    `select id, title
       from notes
      where ${where.join(' and ')}
      -- NULLS FIRST, EXPLICITLY — matching the server's own orderByDesc
      -- ('updated_at'), where PostgreSQL puts a NULL first on a desc sort.
      -- SQLite's bare desc puts it LAST; without this, a note never yet
      -- touched would sort to the wrong end of its group here.
      order by (updated_at is null) desc, updated_at desc
      ${query === '' ? `limit ${PICKER_LIMIT}` : ''}`,
    params
  );

  return matching(rows, query).map((row) => ({
    title: row.title,
    done: false,
    url: `/notes/${Number(row.id)}/open`,
  }));
}

/** The first {@link PICKER_LIMIT} rows whose folded title contains the query. */
function matching<T extends { title: string }>(rows: T[], query: string): T[] {
  // ponytail: a board's titles are folded per keystroke; fine at board scale.
  const needle = fold(query);

  return (query === '' ? rows : rows.filter((row) => fold(row.title).includes(needle))).slice(0, PICKER_LIMIT);
}

export async function linkOptions(db: Db, opts: LinkOptionsQuery): Promise<LinkGroup[]> {
  const query = opts.query.trim();

  const groups: LinkGroup[] = [
    { key: 'tasks', items: await taskOptions(db, opts.tenantId, opts.spaceId, query) },
    { key: 'notes', items: await noteOptions(db, opts.tenantId, opts.spaceId, query, opts.exclude) },
  ];

  // ⚠️ EMPTY GROUPS ARE DROPPED HERE, matching the server: a heading with
  // nothing under it reads as broken rather than as "nothing matched".
  return groups.filter((group) => group.items.length > 0);
}

/**
 * What points AT one note — `NoteLinkIndex::backlinksFor()`, answered off the
 * synced bodies instead of `note_links`, which no device holds. Every note
 * body and task description the reader may see is already here.
 *
 * ⚠️ THE INDEX'S OWN PATTERNS (`NoteLinkIndex::NOTE_HREF` / `WIKI`), over the
 * Markdown. `[x](/notes/N/open)` counts from any body; `[[Title]]` only from
 * the note's own board (a task's HOME board, `NoteWikiLinks::boardOf()`), and
 * resolves as the server resolves it: the oldest note of that title, never the
 * body's own note (`forIndex($space, $exclude)`), so a namesake wins instead.
 * `TASK_HREF` names tasks, never a note, so it adds no backlink.
 *
 * ⚠️ POSITIVE IDS ONLY, `wikiTargets.ts`' rule: an unsent note or task has no
 * `/open` path yet. Notes first, then tasks, each by title — `backlinksFor()`'s
 * order (ponytail: code-unit order, not Postgres' collation).
 */

import type { Db } from '../store/db';
import { foldTitle } from './wikiTargets';

export interface NoteBacklink {
  kind: 'note' | 'task';
  title: string;
  /** `/notes/N/open` or `/items/N/open`, as the web's pane links it. */
  url: string;
  id: number;
  tenantId: number;
  /** The note's board, or the task's home board. */
  spaceId: number;
}

/** PCRE's `\s` without `/u`: ASCII whitespace. */
const NOTE_HREF = /\]\([ \t\n\v\f\r]*\/notes\/(\d+)\/open[ \t\n\v\f\r]*\)/g;
/** `u`: the server counts characters on any body that is not ASCII, and ASCII is the same count. */
const WIKI = /\[\[([^[\]\n]{1,160})\]\]/gu;

interface Source { tenant_id: number; id: number; space_id: number; title: string; body: string | null }

/** Whether `body` links `noteId` — by href, or by a `[[Title]]` the board resolves to it. */
export function linksTo(body: string, noteId: number, resolve: ((title: string) => number | null) | null): boolean {
  for (const m of body.matchAll(NOTE_HREF)) {
    if (Number(m[1]) === noteId) return true;
  }

  if (resolve === null) return false;

  for (const m of body.matchAll(WIKI)) {
    if (foldTitle(m[1]) !== '' && resolve(m[1]) === noteId) return true;
  }

  return false;
}

const byTitle = (a: NoteBacklink, b: NoteBacklink): number => (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id - b.id);

export async function backlinks(db: Db, tenantId: number, noteId: number): Promise<NoteBacklink[]> {
  const target = await db.get<{ space_id: number }>('select space_id from notes where tenant_id = ? and id = ?', [tenantId, noteId]);

  if (!target) return [];

  const href = `/notes/${noteId}/open`;
  const spaceId = Number(target.space_id);
  // A body that holds neither the path nor, on this board, a `[[` cannot link it.
  const where = `id > 0 and (instr(body, ?) > 0 or (tenant_id = ? and space_id = ? and instr(body, '[[') > 0))`;
  const args = [href, tenantId, spaceId];
  const [notes, tasks, board] = await Promise.all([
    db.all<Source>(`select tenant_id, id, space_id, title, body from notes where ${where}`, args),
    db.all<Source>(`select tenant_id, id, space_id, title, description as body from tasks where ${where.replace(/body/g, 'description')}`, args),
    db.all<{ id: number; title: string }>(
      'select id, title from notes where tenant_id = ? and space_id = ? and id > 0 order by id', [tenantId, spaceId]
    ),
  ]);

  // `NoteWikiLinks::board()`: folded title → ids, oldest first.
  const titles = new Map<string, number[]>();
  for (const row of board) {
    const key = foldTitle(row.title);
    if (key !== '') titles.set(key, [...(titles.get(key) ?? []), Number(row.id)]);
  }
  const resolver = (exclude: number | null) => (title: string): number | null =>
    (titles.get(foldTitle(title)) ?? []).find((id) => id !== exclude) ?? null;
  const onBoard = (row: Source): boolean => row.tenant_id === tenantId && Number(row.space_id) === spaceId;

  const found = (rows: Source[], kind: 'note' | 'task'): NoteBacklink[] => rows
    .filter((row) => linksTo(row.body ?? '', noteId, onBoard(row) ? resolver(kind === 'note' ? Number(row.id) : null) : null))
    .map((row) => ({
      kind,
      title: row.title,
      url: `/${kind === 'note' ? 'notes' : 'items'}/${row.id}/open`,
      id: Number(row.id),
      tenantId: row.tenant_id,
      spaceId: Number(row.space_id),
    }))
    .sort(byTitle);

  return [...found(notes, 'note'), ...found(tasks, 'task')];
}

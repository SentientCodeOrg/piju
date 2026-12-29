/**
 * What a board's notes look like, and what a task carries.
 *
 * ⚠️ NOTES ARE PROSE AND TASKS ARE WORK, WHICH IS WHY THEY ARE NOT ONE LIST.
 * The web keeps them on a tab of their own for the same reason: a note has no
 * deadline, no assignee and no done, so every column that makes a card legible
 * says nothing about one. Folding them into `cards.ts` would mean a Card whose
 * half the fields are always null.
 *
 * ⚠️ FOLDERS NEST, THREE LEVELS (notes plan D4). The list is still a list of
 * headings — depth-first, each shelf followed by its subtree, with a `depth`
 * to indent by — so a screen that draws it flat (the phone before phase P)
 * still reads in order. Expand state is the screen's own.
 */

import type { Db } from '../store/db';
import { fold, markRange } from '../prose/fold';

export interface NoteCard {
  tenantId: number;
  id: number;
  title: string;
  /** The first line or so, for a list. The whole thing is read on the note itself. */
  preview: string | null;
  pinned: boolean;
  updatedAt: string | null;
  folderId: number | null;
  folderName: string | null;
  /** Who last saved it — the bare name; null for a departed account, absent where the reader never joined `people`. */
  editorName?: string | null;
}

/** `TaskNoteSort::OPTIONS`: '' is the order the team arranged, every other key a view of it. */
export const NOTE_SORTS = ['', 'name', 'name_desc', 'added', 'oldest', 'edited', 'author'] as const;
export type NoteSort = typeof NOTE_SORTS[number];

/** A note's place in time: the server's id is minted at creation, and one this device made (`-seq`, seq rising) is newer than any of them. */
const madeAt = (note: NoteCard): number => (note.id < 0 ? 2 ** 52 - note.id : note.id);
const editedAt = (note: NoteCard): number => { const at = Date.parse(note.updatedAt ?? ''); return Number.isNaN(at) ? -Infinity : at; };

/**
 * A list of notes in one of {@link NOTE_SORTS} — `TaskNoteSort::apply()`'s
 * orders over rows already in memory, pinned notes first in the order given.
 *
 * ⚠️ MANUAL IS NOT AN ORDERING: '' hands the list back untouched, because the
 * rank it arrived in IS the arrangement. The ADDED/OLDEST pair reads the id,
 * which the store has, instead of `created_at`, which it does not sync; the
 * two agree because both are minted at the insert.
 */
export function orderNotes<T extends NoteCard>(notes: readonly T[], sort: NoteSort): T[] {
  if (sort === '') return [...notes];

  const byName = (a: T, b: T): number => fold(a.title).localeCompare(fold(b.title)) || madeAt(a) - madeAt(b);
  const compare: Record<Exclude<NoteSort, ''>, (a: T, b: T) => number> = {
    name: byName,
    name_desc: (a, b) => fold(b.title).localeCompare(fold(a.title)) || madeAt(a) - madeAt(b),
    added: (a, b) => madeAt(b) - madeAt(a),
    oldest: (a, b) => madeAt(a) - madeAt(b),
    edited: (a, b) => editedAt(b) - editedAt(a) || madeAt(b) - madeAt(a),
    // Nobody sorts last: a departed editor is not somebody called "".
    author: (a, b) => (a.editorName == null ? 1 : 0) - (b.editorName == null ? 1 : 0)
      || fold(a.editorName ?? '').localeCompare(fold(b.editorName ?? '')) || madeAt(a) - madeAt(b),
  };

  return [...notes.filter((one) => one.pinned), ...notes.filter((one) => !one.pinned).sort(compare[sort])];
}

export interface NoteGroup {
  /** null is the notes that sit directly on the board — every board has some. */
  folderId: number | null;
  name: string | null;
  /** 0 at the top; a subfolder's heading indents by it (D4). */
  depth: number;
  parentId: number | null;
  notes: NoteCard[];
}

/**
 * Shelves in reading order: each followed by its subtree, siblings kept in the
 * order given (rank). A parent not in the list reads as top level — the
 * server's own `NoteFolder::depthFirst()`.
 */
export function depthFirst<T extends { id: number; parentId: number | null }>(rows: readonly T[]): Array<T & { depth: number }> {
  const ids = new Set(rows.map((one) => one.id));
  const children = new Map<number, T[]>();
  const roots: T[] = [];

  for (const one of rows) {
    if (one.parentId !== null && one.parentId !== one.id && ids.has(one.parentId)) {
      const list = children.get(one.parentId) ?? [];
      list.push(one);
      children.set(one.parentId, list);
    } else {
      roots.push(one);
    }
  }

  const out: Array<T & { depth: number }> = [];
  const seen = new Set<number>();
  const walk = (one: T, depth: number): void => {
    if (seen.has(one.id)) return;
    seen.add(one.id);
    out.push({ ...one, depth });
    for (const child of children.get(one.id) ?? []) walk(child, depth + 1);
  };

  for (const root of roots) walk(root, 0);
  // A cycle written by hand has no root: draw what is left at the top, never drop it.
  for (const one of rows) walk(one, 0);

  return out;
}

export interface BoardNotes {
  tenantId: number;
  spaceId: number;
  groups: NoteGroup[];
  count: number;
  /** Every shelf on the board, empty ones too, depth-first — what a note can be moved to. */
  folders?: { id: number; name: string; published: boolean; parentId: number | null; depth: number }[];
}

/**
 * ⚠️ A PREVIEW IS CUT ON A CHARACTER COUNT AND NOT ON A LINE, because a note
 * written on a phone is often one long line and one written on a laptop is
 * often forty short ones — cutting on the first newline would show everything
 * for the first and nothing for the second.
 */
const PREVIEW = 120;

export function previewOf(body: string | null): string | null {
  if (!body) {
    return null;
  }

  const flat = body.replace(/\s+/g, ' ').trim();

  if (flat === '') {
    return null;
  }

  return flat.length > PREVIEW ? `${flat.slice(0, PREVIEW).trimEnd()}…` : flat;
}

/**
 * A note's prose flattened and cut to `length` characters, starting a short
 * lead-in before the first folded match of `around` when the head would not show it — `…` at
 * each cut end. The twin of PHP's `Note::snippet()`/`Note::excerpt()`; both
 * pass `fixtures/snippets.json`. Counts code points, as PHP's `mb_*` does.
 *
 * ⚠️ MENTIONS ARE NOT RESOLVED HERE — PHP's `TaskMentions::plain()` needs the
 * people, which this side does not have.
 */
export function snippetAround(body: string | null, length: number, around?: string | null): string {
  const text = (body ?? '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1') // an image reads as its alt text, as Note::snippet()
    .replace(/^\s{0,3}(#{1,6}|>|(?:[-*+]|\d+\.)(?:\s+\[[ xX]\])?)\s+/gmu, '') // a task item's box goes with its bullet, as Note::snippet()
    .replace(/[*_`~]+/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  const chars = Array.from(text);
  const size = chars.length;

  if (size <= length) {
    return text;
  }

  const range = around ? markRange(text, around) : null;
  const at = range ? Array.from(text.slice(0, range[0])).length : 0;
  const width = range ? Array.from(text.slice(range[0], range[1])).length : 0;

  if (!range || at + width <= length - 1 || width >= length - 2) {
    return `${chars.slice(0, length - 1).join('')}…`;
  }

  const room = length - 2;
  // A short lead-in, snapped forward to a word start, so a one- or two-line
  // row still shows the match. PHP's Note::excerpt() is the twin.
  let start = at - Math.min(24, Math.floor((room - width) / 2));
  const space = chars.indexOf(' ', start);

  if (space !== -1 && space < at) {
    start = space + 1;
  }

  // Near the end: keep the lead-in and stop at the end (the PHP twin's rule).
  if (start + length - 1 >= size) {
    return `…${chars.slice(start).join('')}`;
  }

  return `…${chars.slice(start, start + room).join('')}…`;
}

/**
 * One board's notes, grouped by folder.
 *
 * ⚠️ PINNED FIRST, THEN THE READER'S OWN RANK — never `updated_at`. `rank` is
 * the arrangement somebody dragged the list into, and sorting by recency would
 * throw it away every time anybody typed. `pinned_at` is an instant rather than
 * a flag precisely so two pinned notes have an order between them.
 */
export async function boardNotes(db: Db, tenantId: number, spaceId: number): Promise<BoardNotes> {
  const rows = await db.all<{
    id: number; title: string; body: string | null; pinned_at: string | null;
    updated_at: string | null; folder_id: number | null; folder_name: string | null; rank: string; editor_name: string | null;
  }>(
    `select n.id, n.title, n.body, n.pinned_at, n.updated_at, n.folder_id, n.rank,
            f.name as folder_name, p.name as editor_name
       from notes n
       left join note_folders f on f.tenant_id = n.tenant_id and f.id = n.folder_id
       left join people p on p.tenant_id = n.tenant_id and p.id = n.updated_by
      where n.tenant_id = ? and n.space_id = ?
      order by n.pinned_at is null, n.pinned_at desc, n.rank, n.id`,
    [tenantId, spaceId]
  );

  const folders = depthFirst((await db.all<{ id: number; name: string; published: number; parent_id: number | null }>(
    'select id, name, published, parent_id from note_folders where tenant_id = ? and space_id = ? order by rank, name, id', [tenantId, spaceId]
  )).map(one => ({ id: Number(one.id), name: one.name, published: Number(one.published) === 1, parentId: one.parent_id === null ? null : Number(one.parent_id) })));

  // ⚠️ THE BOARD'S OWN NOTES FIRST, THEN EVERY FOLDER IN ITS RANK, EMPTY ONES
  // TOO. A folder is a choice somebody made and a note filed nowhere is the
  // default; an empty shelf is still a place a note can be dropped. A note on a
  // folder this device has never heard of falls to the unfiled group, as the
  // server's own grouping does.
  const groups = new Map<string, NoteGroup>();

  if (folders.length > 0 || rows.length > 0) {
    groups.set('none', { folderId: null, name: null, depth: 0, parentId: null, notes: [] });
  }

  for (const folder of folders) {
    groups.set(String(folder.id), { folderId: folder.id, name: folder.name, depth: folder.depth, parentId: folder.parentId, notes: [] });
  }

  for (const row of rows) {
    const known = row.folder_id !== null && groups.has(String(row.folder_id));
    const folderId = known ? Number(row.folder_id) : null;
    const key = folderId === null ? 'none' : String(folderId);

    groups.get(key)?.notes.push({
      tenantId,
      id: Number(row.id),
      title: row.title,
      preview: previewOf(row.body),
      pinned: row.pinned_at !== null,
      updatedAt: row.updated_at,
      folderId,
      folderName: known ? row.folder_name : null,
      editorName: row.editor_name ?? null,
    });
  }

  return { tenantId, spaceId, groups: [...groups.values()], count: rows.length, folders };
}

export interface AttachedFile {
  id: number;
  name: string;
  mimeType: string | null;
  sizeBytes: number;
  /**
   * Whether this reader may take the file off the task.
   *
   * ⚠️ THE SERVER'S ANSWER, NOT A RULE RE-DERIVED HERE. It is the uploader or
   * an editor of the task's space — `TaskController`'s own expression — and
   * this store holds neither the uploader's id nor the reader's role, so the
   * feed states the boolean and the client draws it.
   *
   * ⚠️ OPTIONAL BECAUSE A SERVER THAT HAS NEVER HEARD OF IT SENDS NOTHING, and
   * a phone talks to whichever deployment it is paired with. `undefined` is
   * "this server has never said", which the control reads as no.
   */
  canDelete?: boolean;
  /** `1.2 MB`, decided here so every screen says it the same way. */
  size: string;
  createdAt: string | null;
  /** The comment that carried it in, or null — the task's own list still shows it, as the web's does. */
  commentId?: number | null;
}

/**
 * ⚠️ 1000 AND NOT 1024, WHICH IS WHAT A PHONE'S OWN FILE LISTS USE. iOS and
 * Android both report a 1,500,000-byte file as 1.5 MB; showing 1.43 MB beside
 * them is technically defensible and reads as a different file.
 */
export function fileSize(bytes: number): string {
  if (bytes < 1000) {
    return `${bytes} B`;
  }

  const units = ['kB', 'MB', 'GB'];
  let size = bytes / 1000;
  let at = 0;

  while (size >= 1000 && at < units.length - 1) {
    size /= 1000;
    at += 1;
  }

  return `${size < 10 ? size.toFixed(1) : Math.round(size)} ${units[at]}`;
}

/**
 * Which of the cabinet's two layouts a stored (or absent) choice means — the
 * port of `space-files.js`'s own `layoutOf()`.
 *
 * ⚠️ ANYTHING BUT THE LITERAL STRING `'list'` IS THE GRID, including a value
 * nobody would call a mistake — `null`, `undefined`, `''`, and a wrong-case
 * `'List'` all answer `'grid'`, which is what the markup ships before any
 * stored choice is read. The storage key itself (`app.files.layout`) is not
 * this function's business — it lives in the Tier B hook that reads
 * `localStorage`, never in `@piju/core`.
 */
export function fileLayout(value: unknown): 'grid' | 'list' {
  return value === 'list' ? 'list' : 'grid';
}

/**
 * What is attached to one task.
 *
 * ⚠️ THE LIST IS COMPLETE OR IT IS NOTHING, which is why this reads the store
 * rather than remembering what this device uploaded. The feed sends the whole
 * set for every task the reader can see, so absence really is absence — a list
 * built from one phone's own uploads would read as the whole set and teach
 * somebody that a colleague's four files do not exist.
 *
 * ⚠️ AND THE BYTES ARE SOMEBODY ELSE'S JOB. This answers metadata, which is
 * all the store holds; a client fetches the file itself over
 * `GET /api/v1/attachments/{id}` when a reader asks for it. Nothing here is
 * cached, so a row is a promise about the server rather than about the device.
 *
 * ⚠️ A REMOVAL THIS DEVICE HAS QUEUED IS ALREADY GONE FROM HERE, and the queue
 * is what says so rather than a write into the mirror. The pull replaces the
 * whole attachment set for a workspace every time — that table has no
 * `updated_at`, so absence IS removal — and a row deleted locally would
 * therefore come back on the next pull, in front of somebody who had watched it
 * go. The queue outlives the pull and is emptied only once the server has
 * agreed, which makes it the honest source of "on its way out". The same shape
 * `pendingKeys()` gives a held card.
 */
/**
 * The attachments this device has queued a removal for.
 *
 * ⚠️ READ OUT OF `args`, WHICH IS WHERE THE ID IS. The queue's own
 * `target_task_id` names the TASK a command acts on, not an attachment, and
 * two workspaces can both hold an attachment 4 — so this is scoped by tenant
 * like every other read here, and matched on the id inside the command.
 */
async function queuedRemovals(db: Db, tenantId: number): Promise<Set<number>> {
  const rows = await db.all<{ args: string }>(
    "select args from queue where tenant_id = ? and type = 'attachment.delete'",
    [tenantId]
  );

  const going = new Set<number>();

  for (const row of rows) {
    try {
      const id = (JSON.parse(row.args) as { attachment_id?: unknown }).attachment_id;

      if (typeof id === 'number') {
        going.add(id);
      }
    } catch {
      // A queue row this client cannot read is a row it must not act on: the
      // file stays listed, the command still goes, and the next pull settles it.
    }
  }

  return going;
}

export async function attachedTo(db: Db, tenantId: number, taskId: number): Promise<AttachedFile[]> {
  return filesOf(db, tenantId, 'task_id', taskId);
}

/** A note's own files (A1 of the notes bigger-items plan) — the phone lists them so one can be removed. */
export async function noteFiles(db: Db, tenantId: number, noteId: number): Promise<AttachedFile[]> {
  return filesOf(db, tenantId, 'note_id', noteId);
}

async function filesOf(db: Db, tenantId: number, owner: 'task_id' | 'note_id', ownerId: number): Promise<AttachedFile[]> {
  const rows = await db.all<{
    id: number; original_name: string; filename: string;
    mime_type: string | null; size_bytes: number; created_at: string | null;
    viewer_can_delete: number | null; comment_id: number | null;
  }>(
    `select id, original_name, filename, mime_type, size_bytes, created_at, viewer_can_delete, comment_id
       from attachments
      where tenant_id = ? and ${owner} = ?
      order by created_at, id`,
    [tenantId, ownerId]
  );

  const going = await queuedRemovals(db, tenantId);

  return rows.filter((row) => !going.has(Number(row.id))).map((row) => ({
    id: Number(row.id),
    // The name somebody uploaded, never the one on disk — `filename` is
    // uniquified by the server and reads as machinery.
    name: row.original_name || row.filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    size: fileSize(Number(row.size_bytes)),
    createdAt: row.created_at,
    // NULL is a server that has never said — read as no, drawn as no control.
    canDelete: row.viewer_can_delete === null ? undefined : row.viewer_can_delete === 1,
    commentId: row.comment_id === null ? null : Number(row.comment_id),
  }));
}

/** A workspace's note template (D3), as "From template" lists it. */
export interface NoteTemplate {
  tenantId: number;
  id: number;
  name: string;
  title: string;
  body: string;
  canManage: boolean;
}

/** Every workspace's templates this device holds, by name — the offline half of "From template". */
export async function noteTemplates(db: Db): Promise<NoteTemplate[]> {
  const rows = await db.all<{ tenant_id: number; id: number; name: string; title: string; body: string; viewer_can_manage: number }>(
    'select tenant_id, id, name, title, body, viewer_can_manage from note_templates order by name collate nocase, id'
  );

  return rows.map((row) => ({
    tenantId: Number(row.tenant_id), id: Number(row.id), name: row.name, title: row.title, body: row.body, canManage: Number(row.viewer_can_manage) === 1,
  }));
}

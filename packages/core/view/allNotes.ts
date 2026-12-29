/**
 * Every note the reader can see, across every visible board in every
 * workspace — the offline read for the web's `/notes`
 * ({@see \App\Services\NotesScreen::for}, `App\Http\Controllers\NoteController::index`)
 * and this device's own per-board {@link boardNotes} read side by side.
 *
 * ⚠️ REUSES `notes.ts`'s ROW SHAPE RATHER THAN COPYING IT: `previewOf` is the
 * same cut, and `NoteCard`'s fields ride here unchanged — only the board
 * identity and the two facts a spanning screen needs (a label to tell boards
 * apart, and whether a write on this particular row is allowed) are added.
 *
 * ⚠️ A BOARD LABEL ON EVERY ROW, ALWAYS — never empty, unlike the web's
 * `boardLabelsOf()` (empty under a span of one board). This store is read by
 * a screen that spans by definition, and "Workspace · Space" collapses to the
 * bare space name only when the reader belongs to a single workspace, not
 * when they happen to have one board in it right now.
 *
 * ⚠️ THE PINNED CEILING IS `TaskNoteService::PINNED_CEILING` (20) TIMES THE
 * SPAN'S OWN BOARD COUNT, applied to the WHOLE POOL of pinned notes across
 * every board — `pinnedFor()`'s own `limit(20 * count($space))` over one
 * query ordered by `pinned_at desc, id desc`, never 20 per board individually.
 * A board that pins more than its even share can still show every one of
 * them if other boards have pinned less; what a note past the pool's own cut
 * loses is the same the web's does — it is dropped from this read entirely,
 * exactly as `TaskNoteService::page()` never shows a pinned note either (the
 * strip is the only place a pin is read back), and reaching the cap is a
 * filing problem the strip already states.
 *
 * ⚠️ `editableFromRole` IS THE ONE RULE, SHARED — a tenant that has never
 * sent `space_roles` at all is "cannot say", read as ALLOW here (never a
 * refusal drawn from silence — `drawer.ts`'s own `canEdit: roles === null ?
 * null : ...` and `store.ts`'s `applyPull` state the same "absent is an
 * older server" rule, though the drawer answers `null` rather than `true`
 * since it has a "cannot say" state to draw and this screen's `canEdit` does
 * not). A tenant that HAS sent roles but says nothing about one particular
 * board is a real answer — no role, not "unknown" — and stays refused.
 * {@link canEditBoard} is the same rule for a caller reading one board at a
 * time (the per-board Notes screen, a search hit) rather than a whole span;
 * neither copies the other's SQL.
 */

import type { Db } from '../store/db';
import { compareRanks } from '../wire/rank';
import { storedWorkspaces } from '../store/store';
import { depthFirst, previewOf, type NoteCard } from './notes';

const PINNED_CEILING = 20;

export interface AllNotesRow extends NoteCard {
  spaceId: number;
  /** "Workspace · Space", or the bare space name — see this file's own docblock. */
  boardLabel: string;
  /** Whether a write on THIS row is allowed — the row's own board's role, never the anchor's. */
  canEdit: boolean;
  /**
   * `null` off a pin. Additive — every existing reader of `AllNotesRow`
   * (the phone's own) keeps working unchanged; a caller drawing the pinned
   * strip ACROSS the whole span, not board-major, is what asked for it
   * (item 15 of the adversarial review — `TaskNoteService::pinnedFor}`'s own
   * `orderByDesc(pinned_at), orderByDesc(id)`, over the span, not per board).
   */
  pinnedAt: string | null;
  /** Who last saved it — the bare name, see {@link NoteFacts}. */
  editorName: string | null;
  /** Its labels, as the web's rows and pane draw them — see {@link NoteFacts}. */
  labels: NoteLabelChip[];
  /**
   * The whole Markdown body — additive, for a list search that must find a
   * word past the 120-character `preview` (D6) and centre on it with
   * `snippetAround()`.
   */
  body: string | null;
  /** `Y-m-d` on a day note — the move to another space refuses one, so the menu does not offer it. */
  journalDay: string | null;
}

/** `NotesScreen::labelChip()`: a colour that is not `#rrggbb` is null. */
export interface NoteLabelChip {
  id: number;
  name: string;
  color: string | null;
}

/**
 * What the web's row and pane say about a note that this store reads off two
 * whole sets rather than the note row: who last edited it and what it wears.
 *
 * ⚠️ `editorName` IS THE BARE NAME, `NotesScreen::noteRow()`'s `editedBy`. The
 * pane's sentence is `app.note_edited_by` ("Last edited by :name") around it,
 * which the caller formats. Resolved from `people`, the task cards' own rule:
 * this workspace's directory first, then any (ids are global); null when
 * nobody here answers to it.
 */
export interface NoteFacts {
  editorName: string | null;
  labels: NoteLabelChip[];
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Every note's {@link NoteFacts} in a span (or one note), keyed `tenant:id`. */
async function noteFactsFor(db: Db, tenantId: number | null, noteId?: number): Promise<Map<string, NoteFacts>> {
  const where = [tenantId === null ? '' : 'and n.tenant_id = ?', noteId === undefined ? '' : 'and n.id = ?'].join(' ');
  const args = [...(tenantId === null ? [] : [tenantId]), ...(noteId === undefined ? [] : [noteId])];
  const [editors, chips] = await Promise.all([
    db.all<{ tenant_id: number; id: number; name: string | null }>(
      `select n.tenant_id, n.id,
              coalesce(p.name, (select name from people where id = n.updated_by limit 1)) as name
         from notes n
         left join people p on p.tenant_id = n.tenant_id and p.id = n.updated_by
        where n.updated_by is not null ${where}`,
      args
    ),
    db.all<{ tenant_id: number; id: number; label_id: number; name: string; color: string | null }>(
      `select n.tenant_id, n.note_id as id, l.id as label_id, l.name, l.color
         from note_labels n
         join labels l on l.tenant_id = n.tenant_id and l.id = n.label_id
        where 1 = 1 ${where.replace(/n\.id/g, 'n.note_id')}
        order by l.name collate nocase, l.id`,
      args
    ),
  ]);

  const facts = new Map<string, NoteFacts>();
  const of = (tenant: number, id: number): NoteFacts => {
    const key = `${tenant}:${id}`;
    const found = facts.get(key) ?? { editorName: null, labels: [] };
    facts.set(key, found);
    return found;
  };

  for (const row of editors) of(row.tenant_id, Number(row.id)).editorName = row.name;
  for (const row of chips) {
    of(row.tenant_id, Number(row.id)).labels.push({
      id: Number(row.label_id), name: row.name, color: row.color !== null && HEX.test(row.color) ? row.color : null,
    });
  }

  return facts;
}

/** One note's {@link NoteFacts} — for a pane that reads its note by id. */
export async function noteFacts(db: Db, tenantId: number, noteId: number): Promise<NoteFacts> {
  return (await noteFactsFor(db, tenantId, noteId)).get(`${tenantId}:${noteId}`) ?? { editorName: null, labels: [] };
}

export interface EditableBoard {
  tenantId: number;
  spaceId: number;
  boardLabel: string;
  /** The bare board name — never "Workspace · Space" — for a grouped picker's own row. */
  name: string;
  /** The heading a grouped picker draws this board under, or `null` for the ungrouped top group (the personal board, or a span of one workspace). */
  workspace: string | null;
  /** Whether this is the reader's own personal board — drawn first, under no heading, the same rule `quick-add/boards` answers with. */
  personal: boolean;
}

export interface AllNotes {
  rows: AllNotesRow[];
  /** The rows actually drawn — never counts a pin dropped past its board's ceiling. */
  count: number;
  /**
   * Every board the reader may write a new note on — the compose "+"'s
   * picker. The anchor board is first, when it is one of these — the same
   * `composeBoardsForIndex()` rule — then the rest by label, case-insensitive.
   */
  editableBoards: EditableBoard[];
  /** The personal board, else the first editable one, else the first visible one — {@see NotesScreen::for}. */
  anchor: { tenantId: number; spaceId: number } | null;
}

interface SpaceRow {
  tenant_id: number;
  id: number;
  name: string;
  is_personal_mine: number | null;
}

interface NoteRawRow {
  tenant_id: number;
  space_id: number;
  id: number;
  title: string;
  body: string | null;
  pinned_at: string | null;
  updated_at: string | null;
  folder_id: number | null;
  folder_name: string | null;
  rank: string;
  journal_day: string | null;
}

/**
 * The one access rule this file applies, wherever it reads `space_roles`:
 * a tenant that has never sent a role for ANY board is "cannot say", read
 * as allowed; one that has, but says nothing about this particular board,
 * really means no role — {@see canEditBoard}, {@see allNotes}'s own bulk
 * pass, and this file's own docblock.
 */
export function editableFromRole(role: string | undefined, tenantHasRoles: boolean): boolean {
  if (!tenantHasRoles) {
    return true;
  }

  return role === 'owner' || role === 'editor';
}

/**
 * One board's own `canEdit`, off `space_roles` — {@link editableFromRole}'s
 * rule, read for a single board rather than {@link allNotes}'s whole span.
 * For the per-board Notes screen and a search hit's note, so a note opened
 * from either carries the same fact a spanning read would have given it.
 */
export async function canEditBoard(db: Db, tenantId: number, spaceId: number): Promise<boolean> {
  const [role, any] = await Promise.all([
    db.get<{ role: string }>('select role from space_roles where tenant_id = ? and space_id = ?', [tenantId, spaceId]),
    db.get<{ n: number }>('select count(*) as n from space_roles where tenant_id = ?', [tenantId]),
  ]);

  return editableFromRole(role?.role, Number(any?.n ?? 0) > 0);
}

/**
 * Which pinned notes survive the span-wide ceiling — {@see
 * TaskNoteService::pinnedFor}'s own `orderByDesc(pinned_at), orderByDesc(id)`
 * then `limit(20 * count($space))`, over every board's pins pooled together.
 * A note not in the returned set is dropped from this read entirely, the
 * same as a note past the cap is from the web's own reading.
 */
function keptPinned(rows: readonly NoteRawRow[], boardCount: number): Set<string> {
  const ceiling = PINNED_CEILING * Math.max(1, boardCount);
  const ranked = rows
    .filter((row) => row.pinned_at !== null)
    .sort((a, b) => (a.pinned_at! < b.pinned_at! ? 1 : a.pinned_at! > b.pinned_at! ? -1 : b.id - a.id))
    .slice(0, ceiling);

  return new Set(ranked.map((row) => `${row.tenant_id}:${row.id}`));
}

/**
 * One board's notes, the kept pinned ones (already chosen span-wide) first,
 * then the rest in the arranged order — {@link boardNotes}'s own ordering,
 * minus the folder grouping this spanning read has no room for.
 */
function orderedRowsOf(group: NoteRawRow[], kept: Set<string>): NoteRawRow[] {
  const pinned = group
    .filter((row) => row.pinned_at !== null && kept.has(`${row.tenant_id}:${row.id}`))
    .sort((a, b) => (a.pinned_at! < b.pinned_at! ? 1 : a.pinned_at! > b.pinned_at! ? -1 : b.id - a.id));

  const rest = group
    .filter((row) => row.pinned_at === null)
    .sort((a, b) => compareRanks(a.rank, b.rank) || a.id - b.id);

  return [...pinned, ...rest];
}

/** `strcasecmp`'s own ASCII-adjacent rule, not `localeCompare` — {@see composeBoardsForIndex}'s tie-break, and `rank.ts`'s own warning against a collation the engine gets to pick. */
function labelCompare(a: string, b: string): number {
  const left = a.toLowerCase();
  const right = b.toLowerCase();

  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Every note on every visible, non-archived board — narrowed to one
 * workspace when `tenantId` is a number, or every workspace this device
 * holds when it is `null`.
 *
 * @param db
 * @param opts.tenantId A workspace lens, or `null` for every workspace.
 */
/**
 * The span's boards and how to label each one — "Workspace · Space" once more
 * than one workspace owns a board here, the bare space name otherwise. Shared
 * by {@link allNotes} and {@link noteFoldersFor}: a shelf's own heading needs
 * the same label a note's row does, and a second copy of this would be a
 * second place the two could disagree about which reader is in one workspace.
 */
async function boardLabelsFor(db: Db, tenantId: number | null): Promise<{
  spaceRows: SpaceRow[];
  boardLabel: (space: SpaceRow) => string;
  /** The bare workspace name a heading would group this board under, or `null` when there is only one workspace to tell apart. */
  workspaceOf: (space: SpaceRow) => string | null;
  workspaces: Awaited<ReturnType<typeof storedWorkspaces>>;
}> {
  const spaceRows = await db.all<SpaceRow>(
    `select tenant_id, id, name, is_personal_mine
       from spaces
      where archived_at is null ${tenantId === null ? '' : 'and tenant_id = ?'}
      order by tenant_id, name, id`,
    tenantId === null ? [] : [tenantId]
  );

  const workspaces = await storedWorkspaces(db);
  // ⚠️ EITHER COUNT, NOT JUST `workspaces`'S: a workspace this device has
  // rows for but has not yet reconciled into the `workspaces` directory
  // (the window `defaultWorkspaceOf`'s own docblock names) still has more
  // than one board owner among `spaceRows`, and a label that dropped the
  // workspace name there would make two same-named boards in two workspaces
  // read as one.
  const manyWorkspaces = workspaces.length > 1 || new Set(spaceRows.map((space) => space.tenant_id)).size > 1;
  const workspaceNames = new Map(workspaces.map((one) => [one.tenantId, one.name]));
  const boardLabel = (space: SpaceRow): string => {
    if (!manyWorkspaces) {
      return space.name;
    }

    const workspaceName = workspaceNames.get(space.tenant_id) ?? '';
    return workspaceName === '' ? space.name : `${workspaceName} · ${space.name}`;
  };

  const workspaceOf = (space: SpaceRow): string | null => {
    if (!manyWorkspaces) {
      return null;
    }

    const workspaceName = workspaceNames.get(space.tenant_id) ?? '';
    return workspaceName === '' ? null : workspaceName;
  };

  return { spaceRows, boardLabel, workspaceOf, workspaces };
}

export async function allNotes(db: Db, opts: { tenantId: number | null; spaceId?: number }): Promise<AllNotes> {
  const tenantId = opts.tenantId;

  const { spaceRows: everySpace, boardLabel, workspaceOf, workspaces } = await boardLabelsFor(db, tenantId);
  // ⚠️ `spaceId` NARROWS TO ONE BOARD — a board's own Notes tab
  // (`NoteController::forSpace()`'s span, never `/notes`' own), item 10 of
  // the adversarial review. Post-filtered rather than a second query: the
  // board list this device holds is small, and `boardLabelsFor()` already
  // read every candidate for the label map above.
  const spaceRows = opts.spaceId === undefined ? everySpace : everySpace.filter((space) => space.id === opts.spaceId);

  if (spaceRows.length === 0) {
    return { rows: [], count: 0, editableBoards: [], anchor: null };
  }

  const roleRows = await db.all<{ tenant_id: number; space_id: number; role: string }>(
    `select tenant_id, space_id, role from space_roles ${tenantId === null ? '' : 'where tenant_id = ?'}`,
    tenantId === null ? [] : [tenantId]
  );
  const roles = new Map(roleRows.map((row) => [`${row.tenant_id}:${row.space_id}`, row.role]));
  const tenantsWithRoles = new Set(roleRows.map((row) => row.tenant_id));
  const canEdit = (space: SpaceRow): boolean =>
    editableFromRole(roles.get(`${space.tenant_id}:${space.id}`), tenantsWithRoles.has(space.tenant_id));

  const noteRows = await db.all<NoteRawRow>(
    `select n.tenant_id, n.space_id, n.id, n.title, n.body, n.pinned_at, n.updated_at, n.folder_id, n.rank, n.journal_day,
            f.name as folder_name
       from notes n
       join spaces s on s.tenant_id = n.tenant_id and s.id = n.space_id and s.archived_at is null
       left join note_folders f on f.tenant_id = n.tenant_id and f.id = n.folder_id
      where 1 = 1 ${tenantId === null ? '' : 'and n.tenant_id = ?'}`,
    tenantId === null ? [] : [tenantId]
  );

  const bySpace = new Map<string, NoteRawRow[]>();
  for (const row of noteRows) {
    const key = `${row.tenant_id}:${row.space_id}`;
    const group = bySpace.get(key);
    if (group) {
      group.push(row);
    } else {
      bySpace.set(key, [row]);
    }
  }

  const facts = await noteFactsFor(db, tenantId);
  const kept = keptPinned(noteRows, spaceRows.length);
  const rows: AllNotesRow[] = [];

  // ⚠️ BY `space_id`, NOT `boardLabelsFor`'s OWN NAME ORDER — item 15 of the
  // adversarial review. `boardLabelsFor()`'s `order by tenant_id, name, id`
  // is right for a SHELF heading's own grouping (`noteFoldersFor`'s test:
  // "Design" before "Marketing"), but the span's own board order — what
  // "manual"/arranged draws a reader as they scroll — is `Space::active()`'s
  // bare Eloquent order in `NoteController::index()`, no `orderBy` at all,
  // which is primary-key order. A second sort, local to this loop, rather
  // than reordering `boardLabelsFor()` itself and breaking that shared
  // helper's other, already-tested, caller.
  const rowOrder = [...spaceRows].sort((a, b) => (a.tenant_id !== b.tenant_id ? a.tenant_id - b.tenant_id : a.id - b.id));
  for (const space of rowOrder) {
    const key = `${space.tenant_id}:${space.id}`;
    const label = boardLabel(space);
    const editable = canEdit(space);

    for (const row of orderedRowsOf(bySpace.get(key) ?? [], kept)) {
      rows.push({
        tenantId: row.tenant_id,
        spaceId: row.space_id,
        id: Number(row.id),
        title: row.title,
        preview: previewOf(row.body),
        body: row.body,
        journalDay: row.journal_day,
        pinned: row.pinned_at !== null,
        pinnedAt: row.pinned_at,
        updatedAt: row.updated_at,
        folderId: row.folder_id === null ? null : Number(row.folder_id),
        folderName: row.folder_name,
        boardLabel: label,
        canEdit: editable,
        editorName: facts.get(`${row.tenant_id}:${row.id}`)?.editorName ?? null,
        labels: facts.get(`${row.tenant_id}:${row.id}`)?.labels ?? [],
      });
    }
  }

  // ⚠️ THE LENS'S TENANT FIRST, THEN THE DEFAULT WORKSPACE — `homeNotes()`'s
  // own tie-break for "the reader's personal board" (`s.tenant_id = ? desc,
  // coalesce(w.is_default, 0) desc, s.tenant_id, s.id`), restated over
  // `spaceRows` rather than a second query, since this function has already
  // read every candidate board. NOT the lowest tenant id outright: an
  // unlensed reader's default workspace is the one that answers "your
  // notes", never whichever workspace happens to sort first.
  const defaultTenantId = workspaces.find((one) => one.isDefault)?.tenantId;
  const personal = spaceRows
    .filter((space) => space.is_personal_mine === 1)
    .sort((a, b) => {
      const aLens = tenantId !== null && a.tenant_id === tenantId ? 1 : 0;
      const bLens = tenantId !== null && b.tenant_id === tenantId ? 1 : 0;
      if (aLens !== bLens) return bLens - aLens;

      const aDefault = a.tenant_id === defaultTenantId ? 1 : 0;
      const bDefault = b.tenant_id === defaultTenantId ? 1 : 0;
      if (aDefault !== bDefault) return bDefault - aDefault;

      return a.tenant_id !== b.tenant_id ? a.tenant_id - b.tenant_id : a.id - b.id;
    })[0];

  const firstEditable = spaceRows.find((space) => canEdit(space));
  const anchorSpace = personal ?? firstEditable ?? spaceRows[0] ?? null;
  const anchor = anchorSpace === null ? null : { tenantId: anchorSpace.tenant_id, spaceId: anchorSpace.id };

  // ⚠️ THE ANCHOR FIRST, THEN THE REST BY LABEL — `composeBoardsForIndex()`'s
  // own `usort`: the anchor board offered without scrolling for it, because
  // it is where a new note lands by default; everything else in a
  // predictable, alphabetic order rather than however `spaceRows`' own
  // tenant/name/id sort happened to place it.
  const editableBoards: EditableBoard[] = spaceRows
    .filter((space) => canEdit(space))
    .map((space) => ({
      tenantId: space.tenant_id,
      spaceId: space.id,
      boardLabel: boardLabel(space),
      name: space.name,
      // ⚠️ NEVER A HEADING FOR THE PERSONAL BOARD — the same rule
      // `quick-add/boards` answers with: it is drawn first, under no
      // workspace heading, whatever workspace it actually sits in.
      workspace: space.is_personal_mine === 1 ? null : workspaceOf(space),
      personal: space.is_personal_mine === 1,
    }))
    .sort((a, b) => {
      const aAnchor = anchor !== null && a.tenantId === anchor.tenantId && a.spaceId === anchor.spaceId;
      const bAnchor = anchor !== null && b.tenantId === anchor.tenantId && b.spaceId === anchor.spaceId;
      if (aAnchor || bAnchor) return aAnchor ? -1 : 1;

      return labelCompare(a.boardLabel, b.boardLabel);
    });

  return { rows, count: rows.length, editableBoards, anchor };
}

/** One shelf, spanning read — {@see noteFoldersFor}'s own docblock. */
export interface NotesScreenFolder {
  id: number;
  tenantId: number;
  spaceId: number;
  name: string;
  /** Shared as a public page — filing a note here publishes it. */
  published: boolean;
  /** '' when the span is a single board — {@see noteFoldersFor}'s own note, matching `boardLabelsOf()`. */
  boardLabel: string;
  /** The shelf it sits in (D4), null at the top. */
  parentId: number | null;
  /** 0 at the top — the list is depth-first, a heading indents by it. */
  depth: number;
}

interface FolderRawRow {
  id: number;
  tenant_id: number;
  space_id: number;
  parent_id: number | null;
  name: string;
  rank: string;
  published: number;
}

/**
 * Every shelf across the span, a board's own kept together —
 * {@see \App\Services\TaskNoteService::folders()}'s own read, off the store: a
 * span keeps each board's shelves together (`space_id` leads the order), each
 * board's own by its arranged rank. Shared with {@link allNotes} through
 * {@link boardLabelsFor} so a shelf's heading and its rows' own board caption
 * never disagree about what this reader's workspaces are called.
 *
 * ⚠️ A BOARD WITH NO NOTES STILL LISTS ITS SHELVES — this read does not join
 * `notes` at all. The spanning notes screen never draws an EMPTY shelf
 * (`NotesScreen.php`'s own rule, never under `/notes`), so the caller filters
 * by whatever page of rows it is actually drawing; this function only answers
 * what shelves exist to filter against.
 *
 * ⚠️ `boardLabel` IS `''` WHEN THE SPAN IS ONE BOARD — unlike a row's own
 * (always said, this file's own docblock), a SHELF heading matches the web's
 * `boardLabelsOf($span)` exactly: empty under a span of one board, because
 * the board is already named once, by the mast, and repeating it on every
 * heading would say nothing a reader does not already know.
 */
export async function noteFoldersFor(db: Db, opts: { tenantId: number | null; spaceId?: number }): Promise<NotesScreenFolder[]> {
  const tenantId = opts.tenantId;
  const { spaceRows: everySpace, boardLabel } = await boardLabelsFor(db, tenantId);
  const spaceRows = opts.spaceId === undefined ? everySpace : everySpace.filter((space) => space.id === opts.spaceId);

  if (spaceRows.length === 0) {
    return [];
  }

  const oneBoard = spaceRows.length === 1;

  const boards = new Map(spaceRows.map((space) => [`${space.tenant_id}:${space.id}`, space]));

  const rows = await db.all<FolderRawRow>(
    `select f.id, f.tenant_id, f.space_id, f.parent_id, f.name, f.rank, f.published
       from note_folders f
       join spaces s on s.tenant_id = f.tenant_id and s.id = f.space_id and s.archived_at is null
      where 1 = 1 ${tenantId === null ? '' : 'and f.tenant_id = ?'}
      order by f.tenant_id, s.name, s.id`,
    tenantId === null ? [] : [tenantId]
  );

  // ⚠️ RANK WITHIN EACH BOARD, THE PLAIN SORT'S OWN LIMIT — `RankOrder::of()`'s
  // tie-break (position, then name, then id) is a server-side migration
  // concern this store was never given a `position` column for; `rank` then
  // `id` is close enough for a locally-created device to order shelves it can
  // see, and every shelf here already arrived from a pull that put it in
  // server order to begin with.
  const bySpace = new Map<string, FolderRawRow[]>();
  for (const row of rows) {
    const key = `${row.tenant_id}:${row.space_id}`;
    const group = bySpace.get(key);
    if (group) group.push(row);
    else bySpace.set(key, [row]);
  }

  const ordered: NotesScreenFolder[] = [];
  for (const space of spaceRows) {
    const key = `${space.tenant_id}:${space.id}`;
    const owner = boards.get(key);
    if (!owner) continue;
    // ⚠️ DEPTH-FIRST (D4): rank orders siblings, so each shelf is followed by its subtree.
    const shelves = (bySpace.get(key) ?? []).slice().sort((a, b) => compareRanks(a.rank, b.rank) || a.id - b.id)
      .map((shelf) => ({ ...shelf, id: Number(shelf.id), parentId: shelf.parent_id === null ? null : Number(shelf.parent_id) }));
    for (const shelf of depthFirst(shelves)) {
      ordered.push({ id: shelf.id, tenantId: shelf.tenant_id, spaceId: shelf.space_id, name: shelf.name, published: Number(shelf.published) === 1, boardLabel: oneBoard ? '' : boardLabel(owner), parentId: shelf.parentId, depth: shelf.depth });
    }
  }

  return ordered;
}

/** Offline metadata search. No file bytes or transport belong in these projections. */
import type { Db } from '../store/db';
import { cardsWhere, pendingKeys, type Card } from './cards';
import { fileSize, previewOf, snippetAround, type AttachedFile, type NoteCard } from './notes';
import { fold } from '../prose/fold';
import { literalSubstring, MAX_RESULTS, MIN_QUERY, narrowed, taskFilterSql, type Filters } from './search';
import { editableFromRole } from './allNotes';

export interface NoteSearchHit extends NoteCard {
  spaceId: number;
  spaceName: string | null;
  workspaceName: string | null;
  /**
   * The row's own board — {@link editableFromRole}'s rule, shared with
   * `allNotes()` and `canEditBoard()` rather than re-derived here.
   *
   * ⚠️ OPTIONAL FOR THE SAME REASON `AttachedFile.canDelete` IS: a fixture
   * or an older caller that never set it is "cannot say", read by
   * `NoteSheet` as allowed — never a hit this function actually answers
   * without an opinion, which is always determinate.
   */
  canEdit?: boolean;
}

export interface FileSearchHit extends AttachedFile {
  card: Card;
}

export interface ContentSearch<T> {
  query: string;
  waiting: boolean;
  results: T[];
  capped: boolean;
}

export async function searchNotes(
  db: Db, query: string, spaceId?: number | null, spaceTenantId?: number | null,
): Promise<ContentSearch<NoteSearchHit>> {
  const wanted = query.trim();
  if (wanted.length < MIN_QUERY && spaceId == null) {
    return { query: wanted, waiting: true, results: [], capped: false };
  }
  const where: string[] = [];
  const params: (string | number)[] = [];
  // ⚠️ THE TEXT IS MATCHED IN JS, NOT BY SQLite's `like` (ASCII folding
  // only): "cafe" must find "Café" as the server's `piju_fold` does (D6). The
  // scope still narrows in SQL; only a text search reads every scoped row.
  // ponytail: every scoped body is folded per keystroke; a folded column
  // filled at upsert is the upgrade if a store outgrows it.
  const searching = wanted.length >= MIN_QUERY;
  const needle = fold(wanted);
  if (spaceId != null) {
    where.push('n.space_id = ?');
    params.push(spaceId);
    if (spaceTenantId != null) {
      where.push('n.tenant_id = ?');
      params.push(spaceTenantId);
    }
  }
  // Require the board to exist, but include archived boards just as task
  // search does. Workspace names may not yet have arrived after restoration.
  const rows = await db.all<{
    tenant_id: number; id: number; title: string; body: string | null;
    pinned_at: string | null; updated_at: string | null;
    folder_id: number | null; folder_name: string | null;
    space_id: number; space_name: string | null; workspace_name: string | null;
    role: string | null; tenant_role_count: number;
  }>(`
    select n.tenant_id, n.id, n.title, n.body, n.pinned_at, n.updated_at, n.folder_id, n.space_id,
           s.name as space_name, w.name as workspace_name, f.name as folder_name, r.role as role,
           coalesce(rc.n, 0) as tenant_role_count
      from notes n
      join spaces s on s.tenant_id = n.tenant_id and s.id = n.space_id
      left join workspaces w on w.tenant_id = n.tenant_id
      left join note_folders f on f.tenant_id = n.tenant_id and f.id = n.folder_id and f.space_id = n.space_id
      left join space_roles r on r.tenant_id = n.tenant_id and r.space_id = n.space_id
      -- Counted once per tenant, not once per row: a text search reads every
      -- scoped note now (D6), and a correlated count per row cost more than
      -- the fold.
      left join (select tenant_id, count(*) as n from space_roles group by tenant_id) rc on rc.tenant_id = n.tenant_id
     where ${where.join(' and ') || '1 = 1'}
     order by n.title collate nocase, n.tenant_id, n.id
     ${searching ? '' : 'limit ?'}`, searching ? params : [...params, MAX_RESULTS + 1]);
  const hits = searching
    ? rows.filter((row) => fold(row.title).includes(needle) || fold(row.body ?? '').includes(needle))
    : rows;
  return {
    query: wanted, waiting: false, capped: hits.length > MAX_RESULTS,
    results: hits.slice(0, MAX_RESULTS).map((row) => ({
      tenantId: Number(row.tenant_id), id: Number(row.id), title: row.title,
      // Centred on the match, as the web's search page is (D6).
      preview: searching ? (snippetAround(row.body, 120, wanted) || null) : previewOf(row.body),
      pinned: row.pinned_at !== null, updatedAt: row.updated_at,
      folderId: row.folder_id === null ? null : Number(row.folder_id), folderName: row.folder_name,
      spaceId: Number(row.space_id), spaceName: row.space_name, workspaceName: row.workspace_name,
      canEdit: editableFromRole(row.role ?? undefined, Number(row.tenant_role_count) > 0),
    })),
  };
}

export async function searchFiles(
  db: Db, query: string, today: string, filters: Filters = {},
): Promise<ContentSearch<FileSearchHit>> {
  const wanted = query.trim();
  if (wanted.length < MIN_QUERY && !narrowed(filters)) {
    return { query: wanted, waiting: true, results: [], capped: false };
  }
  const { where, params } = taskFilterSql(filters, today);
  const name = "coalesce(nullif(a.original_name, ''), a.filename)";
  if (wanted.length >= MIN_QUERY) {
    where.push(`${name} like ? escape '\\'`);
    params.push(literalSubstring(wanted));
  }
  // A shared task can be visible through a linked board while its private home
  // board is absent from the feed. Require either route, scoped to the tenant.
  where.push(`(exists (
    select 1 from spaces home where home.tenant_id = t.tenant_id and home.id = t.space_id
  ) or exists (
    select 1 from links visible
      join spaces board on board.tenant_id = visible.tenant_id and board.id = visible.space_id
     where visible.tenant_id = t.tenant_id and visible.task_id = t.id
  ))`);
  // Cap FILES after matching all live parents, never the first forty tasks.
  // All identity joins include the tenant, including an attachment's parent.
  const rows = await db.all<{
    tenant_id: number; id: number; task_id: number; name: string;
    mime_type: string | null; size_bytes: number; created_at: string | null;
  }>(`
    select a.*, ${name} as name
      from attachments a
      join tasks t on t.tenant_id = a.tenant_id and t.id = a.task_id
     where ${where.join(' and ') || '1 = 1'}
     order by name collate nocase, a.tenant_id, a.id
     limit ?`, [...params, MAX_RESULTS + 1]);
  if (!rows.length) return { query: wanted, waiting: false, results: [], capped: false };

  const parents = [...new Map(rows.map((row) => [`${row.tenant_id}:${row.task_id}`, row])).values()];
  const cards = await cardsWhere(db,
    parents.map(() => '(t.tenant_id = ? and t.id = ?)').join(' or '),
    parents.flatMap((row) => [row.tenant_id, row.task_id]), today, await pendingKeys(db));
  const byParent = new Map(cards.map((card) => [`${card.tenantId}:${card.id}`, card]));
  const results: FileSearchHit[] = [];
  for (const row of rows) {
    const card = byParent.get(`${row.tenant_id}:${row.task_id}`);
    if (!card) continue;
    results.push({
      id: Number(row.id), name: row.name, mimeType: row.mime_type,
      sizeBytes: Number(row.size_bytes), size: fileSize(Number(row.size_bytes)),
      createdAt: row.created_at, card,
    });
  }
  return { query: wanted, waiting: false, results: results.slice(0, MAX_RESULTS), capped: results.length > MAX_RESULTS };
}

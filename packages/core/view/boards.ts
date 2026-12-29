/**
 * The boards, and one board at a time.
 *
 * ⚠️ SECTIONS BECOME A SWITCHER, NOT COLUMNS. Asana's mobile board is
 * horizontal-scrolling columns, which needs two hands and a lot of patience on
 * a phone; the same information is one section at a time behind a row of pills,
 * and the composer at the bottom then knows which section it is adding to —
 * which is the whole reason to be looking at a section rather than at a list.
 */

import type { Db } from '../store/db';
import type { SpaceRow } from '../wire/types';
import { compareRanks } from '../wire/rank';
import { editableIds, pendingKeys, toCard, withBlocked, withLabels, withOpenSubtasks, type Card, type CardRow } from './cards';
import {
  defaultWorkspaceOf, sections as storedSections, spaces as storedSpaces, storedWorkspaces,
  type StoredWorkspace,
} from '../store/store';

export interface BoardSummary {
  tenantId: number;
  spaceId: number;
  name: string;
  color: string | null;
  icon?: string | null;
  emoji: string | null;
  image?: string | null;
  /** Cards on this board that are not done. */
  open: number;
  /** This reader's own shortcut, and where in their order it sits. */
  pinned: boolean;
  pinRank: string | null;
  /** The reader's own personal board — My tasks. The web's Spaces list leaves it out (`personal_user_id` null). */
  personal?: boolean;
}

export interface BoardsList {
  workspaces: { tenantId: number; name: string; boards: BoardSummary[] }[];
}

/**
 * How the board list is ordered.
 *
 * ⚠️ THE WEB'S OWN VOCABULARY, MINUS THE ONE THAT MEANS NOTHING HERE.
 * `SpaceController::SPACE_SORTS` is `team`, `name`, `recent`; `team` groups the
 * grid by the team that owns each board, which is a desktop grid's answer to a
 * question a phone's flat list does not ask. So the phone offers the other two.
 *
 * ⚠️ `pinned` IS THE READER'S OWN RAIL, IN THEIR OWN ORDER. `space_pins` is per
 * person on the server, capped at twelve, and ranked with the same base-36
 * fractional ranks a board's cards use — so pinned boards are ordered by those
 * bytes and never by name. It is a filter as much as an order: a list of pins
 * is the pins, not everything with the pinned ones first.
 *
 * ⚠️ AND THE PHONE CAN READ A PIN BUT NOT MAKE ONE. Pinning is a `POST` on the
 * web, and this protocol's nine commands are all `task.*` — there is no
 * `space.pin`, so an offline pin has nothing to queue itself as. Reading is the
 * half that matters for a filter; writing wants a tenth command and a place in
 * `TaskCommandRegistry`, which is a server change.
 */
export type BoardOrder = 'recent' | 'name' | 'pinned';

/**
 * The raw material {@link shapeBoards} needs, with no shaping done to it yet.
 *
 * ⚠️ FOUR PIECES, NOT ONE FLAT ARRAY — unlike `home.ts`'s split, where a
 * single `Card[]` was already the whole answer to "what does the query know".
 * A board's open count and its pin both come from a table this fixture has no
 * other reason to touch, so a bare `SpaceRow[]` would leave `shapeBoards` with
 * nothing to read them from. `openCounts` and `pins` are deliberately still
 * the ROWS a `group by`/a bare `select` would hand back — turning them into
 * maps is `shapeBoards`'s own work, not the query's, exactly as `boards()` did
 * before this split.
 */
export interface BoardsRows {
  /** A workspace whose first pull has not landed yet is still in here — see the note below. */
  workspaces: StoredWorkspace[];
  spaces: (SpaceRow & { tenant_id: number })[];
  openCounts: { tenant_id: number; space_id: number; n: number }[];
  pins: { tenant_id: number; space_id: number; rank: string }[];
}

/** The query half of {@link boards} — one read each, no rule applied to any of them yet. */
export async function boardsRows(db: Db): Promise<BoardsRows> {
  const [workspaces, spaces, openCounts, pins] = await Promise.all([
    storedWorkspaces(db),
    storedSpaces(db),
    db.all<{ tenant_id: number; space_id: number; n: number }>(
      `select l.tenant_id, l.space_id, count(*) as n
         from links l
         join tasks t on t.tenant_id = l.tenant_id and t.id = l.task_id
        where t.completed_at is null
        group by l.tenant_id, l.space_id`
    ),
    db.all<{ tenant_id: number; space_id: number; rank: string }>(
      'select tenant_id, space_id, rank from pins'
    ),
  ]);

  return { workspaces, spaces, openCounts, pins };
}

/** Every board this device holds, under the workspace that owns it. */
export async function boards(db: Db, order: BoardOrder = 'name', archived = false): Promise<BoardsList> {
  return shapeBoards(await boardsRows(db), order, archived);
}

/**
 * The shaping half of {@link boards}.
 *
 * ⚠️ THE WHOLE OF `boards()` EXCEPT ITS FOUR READS, AND THAT IS THE POINT —
 * `home()`'s own docblock states the same rule: the query is the only half
 * that needs the phone's local store, and the rules — which order wins ties,
 * whether an archived board is drawn, what "pinned" filters as well as
 * orders — are the product's and belong to both clients. The web reaches this
 * with rows out of Postgres and draws the same list from the same decisions.
 * `shapeHome`/`shapeMyTasks`/`shapeSearch` (`home.ts`, `mine.ts`, `search.ts`)
 * were split before this crossing began; this page's own checkpoint names
 * `shapeBoards` as the FIRST of §16's four DEFERRED splits — the ones the
 * work-surfaces plan chose not to do up front — to actually land, with
 * `view/drawer.ts`'s the last, at a later page.
 *
 * @param rows {@link BoardsRows} — a query's own answer, unshaped.
 * @param order Which of {@link BoardOrder} to draw.
 * @param archived Draw the archived boards instead of the live ones.
 */
export function shapeBoards(rows: BoardsRows, order: BoardOrder = 'name', archived = false): BoardsList {
  const { workspaces: directory, spaces: all, openCounts: counts, pins: pinRows } = rows;

  const open = new Map<string, number>();

  for (const row of counts) {
    open.set(`${Number(row.tenant_id)}:${Number(row.space_id)}`, Number(row.n));
  }

  const pinned = new Map<string, string>();

  for (const row of pinRows) {
    pinned.set(`${Number(row.tenant_id)}:${Number(row.space_id)}`, row.rank ?? '');
  }

  // ⚠️ THE DIRECTORY LEADS AND THE SPACES FOLLOW, so a workspace whose first
  // pull has not landed still appears — with no boards under it, which is the
  // truth — rather than vanishing until the sync finishes.
  const named = new Map(directory.map((one) => [one.tenantId, one.name]));

  for (const space of all) {
    if (!named.has(Number(space.tenant_id))) {
      named.set(Number(space.tenant_id), `Workspace ${space.tenant_id}`);
    }
  }

  // ⚠️ NAME IS THE TIE-BREAK UNDER EVERY ORDER, WHICH IS THE RULE THE WEB
  // STATES TOO: `updated_at` has a granularity of a second and a board that has
  // never been touched has none at all, so without a second term the list is
  // free to come back differently every time it is drawn.
  const rankOf = (space: SpaceRow & { tenant_id: number }): string | null =>
    pinned.get(`${Number(space.tenant_id)}:${Number(space.id)}`) ?? null;

  const ranked = (rows: (SpaceRow & { tenant_id: number })[]) =>
    rows.slice().sort((a, b) => {
      if (order === 'pinned') {
        // ⚠️ COMPARED AS BYTES, WHICH IS WHAT A BASE-36 FRACTIONAL RANK WANTS
        // and what `compareRanks` does. Anything case-insensitive breaks the
        // agreement silently: these ranks are lower-case, so it looks identical
        // until the day one is not.
        const mine = compareRanks(rankOf(a), rankOf(b));

        if (mine !== 0) {
          return mine;
        }
      }

      if (order === 'recent') {
        const moved = (b.updated_at ?? '').localeCompare(a.updated_at ?? '');

        if (moved !== 0) {
          return moved;
        }
      }

      return a.name.localeCompare(b.name) || Number(a.id) - Number(b.id);
    });

  const workspaces = [...named.entries()].map(([tenantId, name]) => ({
    tenantId,
    name,
    boards: ranked(all)
      // ⚠️ AN ARCHIVED BOARD IS NOT DRAWN, unless `archived` asks for exactly
      // those. The feed always sends both, so absence from the list has to be
      // decided here rather than assumed from the feed.
      // ⚠️ `pinned` IS A FILTER AS WELL AS AN ORDER. "My pinned boards" that
      // listed every board with the pinned ones first would be a control that
      // did not do what it says.
      .filter((space) => Number(space.tenant_id) === tenantId
        && (archived ? space.archived_at !== null : space.archived_at === null)
        && (order !== 'pinned' || rankOf(space) !== null))
      .map((space) => ({
        tenantId,
        spaceId: Number(space.id),
        name: space.name,
        color: space.color,
        icon: space.icon,
        emoji: space.icon_emoji,
        image: space.icon_url,
        open: open.get(`${tenantId}:${Number(space.id)}`) ?? 0,
        pinned: rankOf(space) !== null,
        pinRank: rankOf(space),
        personal: (space as { is_personal_mine?: number | null }).is_personal_mine === 1,
      })),
  }));

  return { workspaces };
}

export interface CaptureTarget {
  tenantId: number;
  spaceId: number;
  name: string;
  /**
   * The workspace it is in.
   *
   * ⚠️ NAMED, BECAUSE "LANDS ON MARKETING" IS AMBIGUOUS THE MOMENT THERE ARE
   * TWO. This is the one place the app writes into a board the reader did not
   * pick — the default workspace's first live board — so it is exactly where
   * saying which workspace matters most.
   */
  workspaceName: string | null;
}

/**
 * Where a capture with no board of its own lands.
 *
 * ⚠️ THE DEFAULT WORKSPACE, AND ITS FIRST LIVE BOARD. `is_default` is the
 * server's own answer to where a headerless write goes — the same call
 * `SetApiTenantContext` resolves through — so a task typed on Home lands where
 * one typed on the web with no board chosen lands. Picking the lowest id
 * instead would be right for most accounts and silently wrong for anybody who
 * ever chose a workspace in Settings.
 *
 * ⚠️ AND IT IS ANSWERED BEFORE THE TAP, NOT AFTER. The composer says "Lands on
 * …" while somebody is still typing, which is the difference between a place
 * they chose and a place they discover a task went.
 */
export async function captureTarget(db: Db): Promise<CaptureTarget | null> {
  const workspace = await defaultWorkspaceOf(db);

  if (!workspace) {
    return null;
  }

  const board = await db.get<{ id: number; name: string }>(
    'select id, name from spaces where tenant_id = ? and archived_at is null order by id limit 1',
    [workspace.tenantId]
  );

  return board
    ? {
      tenantId: workspace.tenantId,
      spaceId: Number(board.id),
      name: board.name,
      workspaceName: workspace.name,
    }
    : null;
}

export interface BoardSection {
  /** null is the section-less column every board has whether it wants one or not. */
  id: number | null;
  name: string;
  isDone: boolean;
  count: number;
}

export interface BoardCard extends Card {
  sectionId: number | null;
  rank: string;
  isHome: boolean;
  /** The other boards this task is on, by name. Multi-homing, in one chip. */
  alsoOn: string[];
  subtasks: { done: number; total: number } | null;
}

export interface Board {
  tenantId: number;
  spaceId: number;
  name: string;
  /** Which workspace it is in — drawn under the title for a reader in more than one. */
  workspaceName: string | null;
  /** Whether this reader keeps it in their rail. The pin control reads it. */
  pinned: boolean;
  sections: BoardSection[];
  /** Which pill is on. null is the unsectioned column. */
  sectionId: number | null;
  cards: BoardCard[];
}

/**
 * One board, one section.
 *
 * ⚠️ THE CARDS COME BACK IN THE RANK'S OWN BYTE ORDER, which is what
 * `store.board()` guarantees and why it says so at length: base-36 fractional
 * ranks compared as bytes are the only reason a board drawn here matches one
 * drawn on the web.
 */
export async function board(
  db: Db,
  tenantId: number,
  spaceId: number,
  today: string,
  sectionId?: number | null,
  /** `24h`/`12h` (plan D9) — defaults to `24h`, which reproduces every existing caller's output unchanged. */
  clock: '24h' | '12h' = '24h'
): Promise<Board> {
  const pending = await pendingKeys(db, tenantId);
  const space = await db.get<{ name: string; workspace_name: string | null }>(
    `select s.name, w.name as workspace_name
       from spaces s
       left join workspaces w on w.tenant_id = s.tenant_id
      where s.tenant_id = ? and s.id = ?`,
    [tenantId, spaceId]
  );

  // ⚠️ THE OVERLAY IS ALREADY IN `pins`, so this is one read and not a read
  // plus a queue scan: `apply.ts` writes an unsent pin into the same table the
  // feed fills, which is the rule the whole store is built on.
  const pin = await db.get<{ space_id: number }>(
    'select space_id from pins where tenant_id = ? and space_id = ?',
    [tenantId, spaceId]
  );

  const rows = await db.all<CardRow & { section_id: number | null; rank: string; is_home: number }>(
    `select t.tenant_id, t.id, t.title, t.type, t.priority, t.due_date, t.due_time,
            t.duration_minutes, t.completed_at, t.parent_task_id, t.space_id,
            t.assigned_to, t.client_token,
            s.name as space_name, w.name as workspace_name,
            p.name as assignee_name, p.initials as assignee_initials,
            l.section_id, l.rank, l.is_home
       from links l
       join tasks t on t.tenant_id = l.tenant_id and t.id = l.task_id
       left join spaces s on s.tenant_id = t.tenant_id and s.id = t.space_id
       left join workspaces w on w.tenant_id = t.tenant_id
       left join people p on p.tenant_id = t.tenant_id and p.id = t.assigned_to
      where l.tenant_id = ? and l.space_id = ?
      order by l.section_id is null, l.section_id, l.rank, t.id`,
    [tenantId, spaceId]
  );

  const defined = await storedSections(db, tenantId, spaceId);
  const counts = new Map<string, number>();

  for (const row of rows) {
    const key = row.section_id === null ? 'none' : String(row.section_id);

    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const sections: BoardSection[] = defined.map((one) => ({
    id: Number(one.id),
    name: one.name,
    isDone: !!one.is_done_section,
    count: counts.get(String(one.id)) ?? 0,
  }));

  // ⚠️ THE UNSECTIONED COLUMN IS OFFERED ONLY WHEN SOMETHING IS IN IT. Every
  // board has one — a card can carry a null `section_id` — and a permanently
  // empty first pill on every board is a control that means nothing until the
  // day it does.
  if ((counts.get('none') ?? 0) > 0) {
    sections.unshift({ id: null, name: 'No section', isDone: false, count: counts.get('none') ?? 0 });
  }

  // A sync may remove the selected section while this screen is open. Keep a
  // real pill selected and keep capture aimed at a live section instead of
  // returning an empty, stale selection that no switcher item can represent.
  const chosen = sectionId === undefined || !sections.some((one) => one.id === sectionId)
    ? (sections[0]?.id ?? null)
    : sectionId;

  const drawn = rows.filter((row) => {
    const of = row.section_id === null ? null : Number(row.section_id);

    return of === chosen;
  });

  const labelled = await withOpenSubtasks(db, await withBlocked(db, await withLabels(db, drawn.map(row => toCard(row, today, pending, clock)))));
  const alsoOn = await elsewhere(db, tenantId, spaceId, drawn.map((row) => Number(row.id)));
  const subtasks = await subtaskCounts(db, tenantId, drawn.map((row) => Number(row.id)));

  return {
    tenantId,
    spaceId,
    name: space?.name ?? `Board ${spaceId}`,
    workspaceName: space?.workspace_name ?? null,
    pinned: pin !== null && pin !== undefined,
    sections,
    sectionId: chosen,
    cards: drawn.map((row, index) => ({
      ...labelled[index],
      sectionId: row.section_id === null ? null : Number(row.section_id),
      rank: String(row.rank ?? ''),
      isHome: !!row.is_home,
      alsoOn: alsoOn.get(Number(row.id)) ?? [],
      subtasks: subtasks.get(Number(row.id)) ?? null,
    })),
  };
}

/** The face a board's header draws beside its name: the local `spaces` row, so it shows offline. */
export async function spaceFace(
  db: Db, tenantId: number, spaceId: number
): Promise<{ icon: string | null; emoji: string | null; color: string | null }> {
  const row = await db.get<{ icon: string | null; icon_emoji: string | null; color: string | null }>(
    'select icon, icon_emoji, color from spaces where tenant_id = ? and id = ?', [tenantId, spaceId]
  );

  return { icon: row?.icon ?? null, emoji: row?.icon_emoji ?? null, color: row?.color ?? null };
}

/** What a space page draws around `myTasks(…, space)`'s rows — see {@link spaceMarks}. */
export interface SpaceMarks {
  name: string;
  workspaceName: string | null;
  pinned: boolean;
  /** By task id: the other boards it is on, its `1 of 2`, and whether the reader may edit it. */
  alsoOn: Map<number, string[]>;
  subtasks: Map<number, { done: number; total: number }>;
  editable: Set<number>;
}

/** {@link board}'s header and row facts, for the rows `myTasks(…, space)` drew. */
export async function spaceMarks(db: Db, tenantId: number, spaceId: number, taskIds: readonly number[]): Promise<SpaceMarks> {
  const ids = [...taskIds];
  const [space, pin, alsoOn, subtasks, editable] = await Promise.all([
    db.get<{ name: string; workspace_name: string | null }>(
      'select s.name, w.name as workspace_name from spaces s left join workspaces w on w.tenant_id = s.tenant_id where s.tenant_id = ? and s.id = ?',
      [tenantId, spaceId]
    ),
    db.get<{ space_id: number }>('select space_id from pins where tenant_id = ? and space_id = ?', [tenantId, spaceId]),
    elsewhere(db, tenantId, spaceId, ids),
    subtaskCounts(db, tenantId, ids),
    editableIds(db, tenantId, ids),
  ]);

  return {
    name: space?.name ?? `Board ${spaceId}`, workspaceName: space?.workspace_name ?? null, pinned: pin != null,
    alsoOn, subtasks, editable,
  };
}

/**
 * Whether the reader may change this board's sections: editor or owner in `space_roles`.
 * A board with no role row (or a server that never sent them) says no — hidden, never guessed.
 */
export async function canEditBoard(db: Db, tenantId: number, spaceId: number): Promise<boolean> {
  const row = await db.get<{ n: number }>(
    "select count(*) as n from space_roles where tenant_id = ? and space_id = ? and role in ('owner', 'editor')", [tenantId, spaceId]
  );

  return Number(row?.n ?? 0) > 0;
}

/** Whether the reader manages this board — owner in `space_roles`, the web mast's `canManage` (`SpaceMast.php:162`), which offers Settings. */
export async function canManageBoard(db: Db, tenantId: number, spaceId: number): Promise<boolean> {
  const row = await db.get<{ n: number }>(
    "select count(*) as n from space_roles where tenant_id = ? and space_id = ? and role = 'owner'", [tenantId, spaceId]
  );

  return Number(row?.n ?? 0) > 0;
}

/**
 * The other boards each of these tasks is on.
 *
 * ⚠️ MULTI-HOMING COSTS ONE CHIP HERE AND THREE TAPS IN ASANA. A task can live
 * on several boards with exactly one home, which is what `links.is_home` says;
 * a card that did not mention the others would make the commonest way to lose
 * track of a task invisible.
 */
async function elsewhere(
  db: Db,
  tenantId: number,
  spaceId: number,
  taskIds: number[]
): Promise<Map<number, string[]>> {
  const found = new Map<number, string[]>();

  if (taskIds.length === 0) {
    return found;
  }

  const rows = await db.all<{ task_id: number; name: string | null }>(
    `select l.task_id, s.name
       from links l
       left join spaces s on s.tenant_id = l.tenant_id and s.id = l.space_id
      where l.tenant_id = ? and l.space_id <> ? and l.task_id in (${taskIds.map(() => '?').join(',')})
      order by s.name`,
    [tenantId, spaceId, ...taskIds]
  );

  for (const row of rows) {
    if (row.name) {
      found.set(Number(row.task_id), [...(found.get(Number(row.task_id)) ?? []), row.name]);
    }
  }

  return found;
}

/** `1 of 2`, for a card whose children are the reason somebody opens it. */
async function subtaskCounts(
  db: Db,
  tenantId: number,
  taskIds: number[]
): Promise<Map<number, { done: number; total: number }>> {
  const found = new Map<number, { done: number; total: number }>();

  if (taskIds.length === 0) {
    return found;
  }

  const rows = await db.all<{ parent_task_id: number; total: number; done: number }>(
    `select parent_task_id, count(*) as total,
            sum(case when completed_at is null then 0 else 1 end) as done
       from tasks
      where tenant_id = ? and parent_task_id in (${taskIds.map(() => '?').join(',')})
      group by parent_task_id`,
    [tenantId, ...taskIds]
  );

  for (const row of rows) {
    found.set(Number(row.parent_task_id), { done: Number(row.done), total: Number(row.total) });
  }

  return found;
}

/** Shared with the drawer, which asks the same two questions about one task. */
export { elsewhere as boardsHolding, subtaskCounts as childCounts };

import { recentlyOpenedBoards } from '@piju/core/view/spaceNavigation';
import type { Db, SqlValue } from '@piju/core/store/db';
import {
  knownHistoryRanges, knownWorkspaces, pulledEveryWorkspace, realIdFor,
  defaultWorkspaceOf, HOME_LATEST_MARK, readMark, storedHomeCards, storedHomeFolds, storedWorkspaces, type HistoryRange,
} from '@piju/core/store/store';
import type { BoardsList } from '@piju/core/view/boards';
import { boards, byWhen, cardsWhere, drawer, facets, myTasks, pendingKeys, search, shapeHome, type Facets, type Filters } from '@piju/core/view/index';
import { allNotes, canEditBoard, noteFacts, noteFoldersFor } from '@piju/core/view/allNotes';
import { backlinks, type NoteBacklink } from '@piju/core/view/backlinks';
import {
  homeApprovals, homeAssigned, homeBlocked, homeCreated, homeDoneThisWeek, homeFiles, homeMentions, homeNotes, homeOverdueDates, homeSpaceCards, homeSpaceFigures, parentTitles,
} from '@piju/core/view/homeCards';
import { searchFiles, searchNotes } from '@piju/core/view/searchContent';
import { heldDays, pinnedCards } from '@piju/core/view/flags';
import { dayFocus } from '@piju/core/view/dayFocus';
import type { MineGroupBy, MineNarrow, MineScope, MineSortEntry } from '@piju/core/view/mine';
import { addDays } from '@piju/core/when/day';
import { clockTime } from '@piju/core/when/format';
import type { SyncRetentionWindow } from '@piju/core/wire/types';

/** The reader's week start and clock — plan `dev-docs/2026-09-25-week-start-and-time-format.md` §6, defaulted for a caller that has not read the region yet. */
export interface RegionArg { first?: 1 | 6 | 7; clock?: '24h' | '12h' }
import { calendarRange, calendarStep, type CalendarWindow } from '../views/mineCalendarPlan';
import type { DesktopNote } from '../views/Notes';
import type { ActionChoices, TaskRef } from '../views/shared';
import { attachedTo } from '@piju/core/view/notes';
import { deletePreview, linkTargets, subtaskOrder, taskFields } from '@piju/core/view/drawer';
import { storedMe, storedPeople } from '@piju/core/store/store';
import { dependencyWalk } from '@piju/core/store/apply';
import { syncScreen } from '@piju/core/view/sync';
import type { ActivityKind } from '@piju/core/view/activity';
import type { Card } from '@piju/core/view/cards';
import { canEditFrom, mayEdit } from '../views/mineRowRules';
import { mineWhere, narrowCards, narrows } from '@piju/core/view/mine';
import type { SpacePage } from '../views/Mine';
import type { MineRowFacts } from '../views/mineList';
import type { NeedsYouSlice } from '../views/homeCardModels';
import type { WorkspaceTab } from './workspaceWire';

/** The toolbar's own state, over `MyTasks` — absent on every field means
 * the web's defaults (scope `all`, no sorts = manual order, group
 * {@link DEFAULT_MINE_GROUP}). The workspace is not here: it is the rail's
 * lens, `readLocal()`'s own argument. */
export interface MineToolbarRoute {
  scope?: MineScope;
  narrow?: MineNarrow;
  /** The sort stack, asked in sequence — `MineSortStack`. */
  sorts?: MineSortEntry[];
  group?: MineGroupBy;
}

/** My tasks' grouping until a reader says otherwise — `TaskGrouping`'s default, sections. */
export const DEFAULT_MINE_GROUP: MineGroupBy = 'section';

/** Local-only narrowing for the search route — see `WorkRoute`'s own docblock. */
export interface SearchRouteFilters {
  spaceId?: number | null;
  assigneeId?: number | null;
  labelId?: number | null;
  /** `tasks.type` — `Filters.kind`, spelled `taskType` here so it cannot be
   * mistaken for `WorkRoute['kind']`, the route's own discriminant. */
  taskType?: string | null;
  /**
   * "Hide completed", the web's own switch semantics — `true` narrows to open
   * work, `null`/`false` draws both. NOT the three-state Any/Open/Completed a
   * `<select>` would suggest: `filters.blade.php:647-653`'s own pair is a
   * caption ("Completion status") and a switch ("Hide completed"), and
   * `SearchFilters.tsx` (web) draws exactly one control for it.
   */
  done?: boolean | null;
  /** `Filters.priority` — one of `Task::PRIORITIES`. */
  priority?: string | null;
  /** `Filters.due` — the same two quick windows `MineNarrow.due` offers. */
  due?: 'overdue' | 'week' | null;
}

/**
 * The task drawn BESIDE a list — the web's split panel (`TaskPanelHost.tsx`).
 * Optional on the routes a reader opens tasks from; the list keeps its
 * own projection, and the panel reads {@link taskProjection} on the side.
 */
export interface Panelled { panel?: TaskRef }

/**
 * The calendar's window (3d) — present only while the list is drawn as its
 * calendar, which is what tells {@link readLocal} to read the window's
 * history and to draw every kept task as its own chip.
 */
export interface MineCalendarRoute { cal?: CalendarWindow }

/**
 * The timeline (3f) — set only while the list is drawn as its chart, which
 * tells {@link readLocal} to read the chart's own facts ({@link timelineFacts})
 * and to group by section whatever the toolbar says: the chart's bands are
 * the sections (`timeline.blade.php`'s own grouping, which ignores `group`).
 */
export interface MineTimelineRoute { tl?: boolean }

export type WorkRoute =
  | ({ kind: 'home' } & Panelled)
  | ({ kind: 'mine' } & MineToolbarRoute & MineCalendarRoute & MineTimelineRoute & Panelled)
  | { kind: 'boards' }
  // A space page is My tasks' list scoped to the board, with its own toolbar state (3a).
  | ({ kind: 'board'; tenantId: number; spaceId: number } & Omit<MineToolbarRoute, 'scope'> & MineCalendarRoute & MineTimelineRoute & Panelled)
  // ⚠️ THE FILTER FIELDS ARE THE ONE ROUTE STATE THE MODAL AND THE PAGE
  // SHARE (`dev-docs/2026-09-23-desktop-quick-add-and-search.md`, S1/S2).
  // `spaceId`/`assigneeId` are set from either surface; `labelId`/`taskType`/
  // `done` are the page-only dimensions the modal has no pill for.
  | ({ kind: 'search'; query: string; find?: 'tasks' | 'notes' | 'files' } & SearchRouteFilters & Panelled)
  // ⚠️ SPANNING BY DEFAULT — every note the reader can see, in every
  // workspace the rail's lens allows (`allNotes()`'s own span), matching the
  // web's `/notes` (dev-docs/2026-09-23-notes-page.md). `board` narrows it to
  // one — a board's own Notes tab, the web's `/spaces/{space}?view=notes`
  // (`NoteController::forSpace()`), never the rail's `/notes` row.
  //
  // ⚠️ `note` IS INDEPENDENT OF THE (POSSIBLY NARROWED) LIST — a note opened
  // from Home, a search hit or the ⋯ names its OWN board directly, the same
  // way `openNote()` always has; it is read by id (`readNote()`), never by
  // scanning `data.rows` for a match, so a lens or a `board` narrowing that
  // would hide the row from the LIST cannot also hide the note it names.
  | { kind: 'notes'; mine?: boolean; board?: { tenantId: number; spaceId: number }; note?: { tenantId: number; spaceId: number; id: number } }
  // ⚠️ SELF-FETCHING (F of the desktop Focus/Habits/Stats/Activity plan,
  // D1) — `views/Focus.tsx` reads `focusScreen()` itself through the shared
  // `useFocusController`, the same hook the phone's screen hosts, rather
  // than through `readLocal`'s usual one-read-per-projection shape. `task`
  // is the entry point named when this route was opened — an "Open in
  // focus" press; absent, the screen picks automatically.
  | ({ kind: 'focus'; task?: { tenantId: number; taskId: number } } & Panelled)
  | ({ kind: 'plan'; day?: string } & Panelled)
  // ⚠️ SELF-FETCHING, LIKE `focus` ABOVE (St of the desktop Focus/Habits/
  // Stats/Activity plan, D8) — `views/Stats.tsx` reads `stats`/`account/goals`
  // itself through `read()`/`writeGoals()` (`packages/core/wire/online.ts`),
  // online-only. No lens: `StatsController` answers the account and its
  // default workspace, never the rail's narrowing (see `lensFor()`).
  | { kind: 'stats' }
  // ⚠️ SELF-FETCHING, LIKE `focus`/`stats` ABOVE (H of the desktop Focus/
  // Habits/Stats/Activity plan) — `views/Habits.tsx` reads `habitsScreen()`
  // itself, the same view-model the phone's `HabitsScreen.tsx` reads. No
  // lens: `habitsScreen()` takes none, the same as `stats` above.
  | { kind: 'habits' }
  // ⚠️ SELF-FETCHING, LIKE `focus`/`stats`/`habits` ABOVE (A of the desktop
  // Focus/Habits/Stats/Activity plan, D2/D5) — `views/Activity.tsx` reads
  // `activityScreen()` (7/30 days) or the online read (90/365 days) itself.
  // `space` is set only on a board's own tab (`ActivityController::forSpace()`'s
  // desktop counterpart): forces the filter to that board, draws no divider
  // and never queues the seen mark, matching the web's own rule. Absent, this
  // is the app-bar bell's own `/activity`, narrowed by the rail's lens.
  | ({ kind: 'activity'; space?: { tenantId: number; spaceId: number } } & ActivityRouteFilters)
  // ⚠️ SELF-FETCHING, LIKE `activity`/`stats`/`habits`/`focus` ABOVE (T of the
  // desktop Focus/Habits/Stats/Activity plan) — `views/Trash.tsx` reads the
  // bin itself, online-only (`packages/core/wire/online.ts`'s `bin()`/
  // `binAct()`). `space` is set only on a board's own tab
  // (`TrashController::forSpace()`'s desktop counterpart): narrows the read
  // to that board, the way the web's `?view=trash` does. Absent, this is the
  // rail's own foot-row entry — every workspace the reader is in.
  | { kind: 'trash'; space?: { tenantId: number; spaceId: number }; filter?: 'note' }
  | { kind: 'task'; tenantId: number; taskId: number; clientToken?: string | null }
  // Workspace settings (S0): a section whose column replaces the rail — the web's
  // `/workspace/*`. Self-fetching: `SettingsWorkspace.tsx` reads the server itself.
  | { kind: 'workspace'; tenantId: number; tab: WorkspaceTab };

/** `views/Activity.tsx`'s own filter state, carried on the route so a navigation back to Activity keeps it. */
export interface ActivityRouteFilters {
  spaceId?: number | null;
  actorId?: number | null;
  activityKind?: ActivityKind | null;
  days?: 7 | 30 | 90 | 365;
}

/** Whether a route draws its tasks in a panel beside it rather than on a page of their own. */
export function panelsTasks(route: WorkRoute): route is Extract<WorkRoute, Panelled> {
  return route.kind === 'focus' || route.kind === 'home' || route.kind === 'mine' || route.kind === 'board' || route.kind === 'search' || route.kind === 'plan';
}

/** The same route with `panel` set — or shut, with `undefined`. Any other route is returned as is. */
export function withPanel(route: WorkRoute, panel: TaskRef | undefined): WorkRoute {
  return panelsTasks(route) ? { ...route, panel } : route;
}

/** One task, whichever handle names it — a create's token outlives its local id. */
export function sameTask(a: TaskRef, b: TaskRef): boolean {
  return a.tenantId === b.tenantId && (a.clientToken ? a.clientToken === b.clientToken : a.taskId === b.taskId);
}

/** Coverage comes from committed feed evidence, never from the presence of a task. */
function covers(range: HistoryRange, known: HistoryRange[]): boolean {
  let next = range.from;
  for (const part of known.slice().sort((a, b) => a.from.localeCompare(b.from))) {
    if (part.to < next) continue;
    if (part.from > next) return false;
    if (part.to >= range.to) return true;
    next = addDays(part.to, 1);
  }
  return false;
}

/**
 * The workspaces whose history for `range` this device has not got — the
 * calendar's "load history" question. Coverage comes from committed feed
 * evidence, never from the presence of a task.
 */
async function historyMissing(db: Db, range: HistoryRange, retained: SyncRetentionWindow, tenantIds: number[] | null): Promise<number[]> {
  const [workspaces, pulled] = await Promise.all([storedWorkspaces(db), knownWorkspaces(db)]);
  // Completed work older than the history floor is not guaranteed merely
  // because its due date sits inside the broader calendar window.
  const baseline = { from: [retained.calendarFrom, retained.retainCompletedSince].sort().at(-1)!, to: retained.calendarTo };
  const missing: number[] = [];
  for (const workspace of workspaces.filter(one => tenantIds === null || tenantIds.includes(one.tenantId))) {
    const known = await knownHistoryRanges(db, workspace.tenantId);
    if (pulled.includes(workspace.tenantId)) known.push(baseline);
    if (!covers(range, known)) missing.push(workspace.tenantId);
  }
  return missing;
}

/**
 * A time block as the agenda draws it — `time_blocks`, the workspace the row
 * is stored under (what a write to it names), and the task it is planned for,
 * resolved wherever that task lives: `TimeBlockReader`'s title and door.
 */
export interface AgendaBlock {
  tenantId: number; id: number; taskId: number | null; title: string | null;
  blockDate: string; startTime: string; durationMinutes: number; completedAt: string | null;
  /** The linked task on this device, or null when it is not here (`TimeBlockReader::titleFor()`'s unavailable case). */
  task: { tenantId: number; title: string; done: boolean } | null;
}

/**
 * The calendar's own reads over a drawn list: the window's missing history,
 * each card's start date, and — on My tasks' agenda — the reader's time blocks.
 *
 * ⚠️ NONE ON A SPACE. `SpaceController` hands its agenda `timeBlocks=false`:
 * a block is the reader's own plan, never a board's.
 *
 * ⚠️ THE DEFAULT WORKSPACE'S, AND ANY OTHER WORKSPACE'S NOT YET SETTLED.
 * Blocks ride the default workspace's feed alone (`TaskSyncFeed`), so that is
 * where the settled ones are. A block planned for a task in another workspace
 * is written under that workspace — the only place the server can see the
 * task — and drawn from there under its local (negative) id until it settles;
 * settling drops that copy (`adoptBlockWithin()`) for the default feed's.
 */
async function calendarFacts(db: Db, cal: CalendarWindow, cards: Card[], retained: SyncRetentionWindow, tenantIds: number[] | null, withBlocks: boolean, first: 1 | 6 | 7 = 1) {
  const drawn = new Set(cards.map(card => `${card.tenantId}:${card.id}`));
  const ids = [...new Set(cards.map(card => card.id))];
  // ponytail: one bound parameter per drawn card, as `mineRowFacts()` binds them.
  const [missing, rows] = await Promise.all([
    historyMissing(db, calendarRange(cal, first), retained, tenantIds),
    ids.length === 0 ? [] : db.all<{ tenant_id: number; id: number; start_date: string }>(
      `select tenant_id, id, start_date from tasks where start_date is not null and id in (${ids.map(() => '?').join(',')})`, ids),
  ]);
  const starts: Record<string, string> = {};
  for (const row of rows) if (drawn.has(`${row.tenant_id}:${row.id}`)) starts[`${row.tenant_id}:${row.id}`] = row.start_date;
  const range = calendarRange(cal, first);
  // Five mounted agenda pages plus one arriving at either edge, before the route re-read lands.
  const neighbour = (by: -1 | 1) => calendarStep(calendarStep(calendarStep(cal, by), by), by);
  const blockFrom = calendarRange(neighbour(-1), first).from;
  const blockTo = calendarRange(neighbour(1), first).to;
  const home = withBlocks && (cal.mode === 'day' || cal.mode === 'days' || cal.mode === 'schedule') ? (await defaultWorkspaceOf(db))?.tenantId ?? null : null;
  const blocks: AgendaBlock[] = home === null ? [] : (await db.all<{
    tenant_id: number; id: number; task_id: number | null; title: string | null; block_date: string; start_time: string; duration_minutes: number;
    completed_at: string | null; task_tenant_id: number | null; task_title: string | null; task_completed_at: string | null;
  }>(
    // A server task id is one task in any workspace; a local one is its own workspace's.
    `select b.tenant_id, b.id, b.task_id, b.title, b.block_date, b.start_time, b.duration_minutes, b.completed_at,
            t.tenant_id as task_tenant_id, t.title as task_title, t.completed_at as task_completed_at
       from time_blocks b
       left join tasks t on t.id = b.task_id and (t.tenant_id = b.tenant_id or b.task_id > 0)
      where (b.tenant_id = ? or b.id < 0) and b.block_date >= ? and b.block_date <= ?
      order by b.block_date, b.start_time, b.id`,
    [home, blockFrom, blockTo]
  )).map(row => ({
    tenantId: Number(row.tenant_id), id: Number(row.id), taskId: row.task_id === null ? null : Number(row.task_id), title: row.title,
    blockDate: row.block_date, startTime: clockTime(row.start_time) ?? row.start_time, durationMinutes: Number(row.duration_minutes), completedAt: row.completed_at,
    task: row.task_tenant_id === null ? null : { tenantId: Number(row.task_tenant_id), title: row.task_title ?? '', done: row.task_completed_at !== null },
  }));
  return { window: cal, range, missing, starts, blocks, blockTenantId: home };
}

/** One `dependencies` row as the chart reads it — `TaskDependencyService::linksAmong()`'s pair. */
export interface TimelineLink { blocker: number; blocked: number }

/** `TaskTree::MAX_DEPTH` — how far below the top-level rows `MyTasksController::descendantsOf()` walks. */
const TREE_MAX_DEPTH = 5;

/**
 * The timeline's own reads over a drawn list and its drawn sub-tasks —
 * `MyTasksController`'s timeline props, off the store:
 *  - `starts`: `tasks.start_date`, the one date a card does not carry;
 *  - `links`: `linksAmong()` — every link with EITHER end drawn, in stored order;
 *  - `deeper`: the dates below the drawn sub-tasks, which the web's window is
 *    fed too (`TimelineWindow::from()` over the whole `$subtasksByParent`) —
 *    walked from the DRAWN children, level by level to `TaskTree::MAX_DEPTH`,
 *    each row kept by the list's own filter (`SpaceFilters::keep()`). On a
 *    space, only the board's own branches (`inSpace($board)`).
 */
async function timelineFacts(db: Db, drawnRows: Card[], children: Card[], today: string, narrow: MineNarrow, space?: { tenantId: number; spaceId: number }, clock: '24h' | '12h' = '24h') {
  const cards = [...drawnRows, ...children];
  const drawn = new Set(cards.map(card => `${card.tenantId}:${card.id}`));
  const ids = [...new Set(cards.map(card => card.id))];
  if (ids.length === 0) return { starts: {} as Record<string, string>, links: [] as TimelineLink[], deeper: [] as { start: string | null; due: string | null }[] };
  const marks = ids.map(() => '?').join(',');
  const [starts, links] = await Promise.all([
    db.all<{ tenant_id: number; id: number; start_date: string }>(
      `select tenant_id, id, start_date from tasks where start_date is not null and id in (${marks})`, ids),
    db.all<{ tenant_id: number; blocker_task_id: number; blocked_task_id: number }>(
      `select tenant_id, blocker_task_id, blocked_task_id from dependencies
        where blocker_task_id in (${marks}) or blocked_task_id in (${marks}) order by rowid`, [...ids, ...ids]),
  ]);
  // Children are depth 1; the walk goes on from them to depth `TREE_MAX_DEPTH`, unfiltered, and keeps what the filter keeps.
  const kept: Card[] = [];
  let frontier = children;
  for (let depth = 2; depth <= TREE_MAX_DEPTH && frontier.length > 0; depth += 1) {
    frontier = await cardsWhere(db,
      `(${frontier.map(() => '(t.tenant_id = ? and t.parent_task_id = ?)').join(' or ')})`
        + (space ? ' and exists (select 1 from links l where l.tenant_id = t.tenant_id and l.task_id = t.id and l.space_id = ?)' : ''),
      [...frontier.flatMap(card => [card.tenantId, card.id]), ...(space ? [space.spaceId] : [])], today, new Set(), clock);
    kept.push(...narrowCards(frontier, narrow, today));
  }
  const below = kept.length === 0 ? [] : await db.all<{ tenant_id: number; id: number; start_date: string }>(
    `select tenant_id, id, start_date from tasks where start_date is not null and (${kept.map(() => '(tenant_id = ? and id = ?)').join(' or ')})`,
    kept.flatMap(card => [card.tenantId, card.id]));
  const belowStart = new Map(below.map(row => [`${row.tenant_id}:${row.id}`, row.start_date]));
  return {
    starts: Object.fromEntries(starts.filter(row => drawn.has(`${row.tenant_id}:${row.id}`)).map(row => [`${row.tenant_id}:${row.id}`, row.start_date])),
    links: links
      .filter(row => drawn.has(`${row.tenant_id}:${row.blocker_task_id}`) || drawn.has(`${row.tenant_id}:${row.blocked_task_id}`))
      .map(row => ({ blocker: Number(row.blocker_task_id), blocked: Number(row.blocked_task_id) })),
    deeper: kept.map(card => ({ start: belowStart.get(`${card.tenantId}:${card.id}`) ?? null, due: card.dueDate }))
      .filter(dates => dates.start !== null || dates.due !== null),
  };
}

const UNDER = Symbol('the Db under a whileLive() gate');

/**
 * `db`, refusing every read once `live()` turns false. ⚠️ ONE CONNECTION,
 * FIRST COME FIRST SERVED: a projection the reader has already left kept
 * issuing its queries ahead of the next screen's — `active = false` only
 * drops its answer. Gated, it stops at its next query instead.
 */
export function whileLive(db: Db, live: () => boolean): Db {
  const left = () => Promise.reject(new Error('The reader has moved on; this read is no longer wanted.'));
  return Object.assign({}, db, {
    all: <T>(sql: string, params?: SqlValue[]) => live() ? db.all<T>(sql, params) : left(),
    get: <T>(sql: string, params?: SqlValue[]) => live() ? db.get<T>(sql, params) : left(),
    [UNDER]: (db as { [UNDER]?: Db })[UNDER] ?? db,
  });
}

// ponytail: one remembered answer — an autosave rereads the open note on every keystroke-debounce, and its
// backlinks cannot change by that; a pull (`pulled`) or another note re-asks. A local edit to ANOTHER note's
// link shows once the reader opens this one again or the next pull lands.
let linkedCache: { db: Db; key: string; pulled: number; list: NoteBacklink[] } | null = null;
async function cachedBacklinks(db: Db, tenantId: number, noteId: number, pulled: number): Promise<NoteBacklink[]> {
  const key = `${tenantId}:${noteId}`;
  db = (db as { [UNDER]?: Db })[UNDER] ?? db;
  if (linkedCache && linkedCache.db === db && linkedCache.key === key && linkedCache.pulled === pulled) return linkedCache.list;
  const list = await backlinks(db, tenantId, noteId);
  linkedCache = { db, key, pulled, list };
  return list;
}

export async function readNote(db: Db, tenantId: number, spaceId: number, noteId: number, pulled = 0): Promise<DesktopNote | null> {
  const [row, canEdit, facts, linked] = await Promise.all([
    db.get<{
      id: number; title: string; body: string | null; folder_id: number | null; folder_name: string | null;
      pinned_at: string | null; updated_at: string | null; journal_day: string | null;
    }>(
      `select n.id, n.title, n.body, n.folder_id, f.name as folder_name, n.pinned_at, n.updated_at, n.journal_day
         from notes n
         left join note_folders f on f.tenant_id = n.tenant_id and f.id = n.folder_id
        where n.tenant_id = ? and n.space_id = ? and n.id = ?`,
      [tenantId, spaceId, noteId],
    ),
    canEditBoard(db, tenantId, spaceId),
    noteFacts(db, tenantId, noteId),
    cachedBacklinks(db, tenantId, noteId, pulled),
  ]);
  return row
    ? {
      tenantId, spaceId, id: Number(row.id), title: row.title, body: row.body,
      folderId: row.folder_id === null ? null : Number(row.folder_id), folderName: row.folder_name,
      pinned: row.pinned_at !== null, updatedAt: row.updated_at, canEdit,
      editorName: facts.editorName, labels: facts.labels, backlinks: linked, journalDay: row.journal_day,
    }
    : null;
}

/**
 * @param lens The rail's workspace lens (`chrome/Rail.tsx`): the one workspace
 *   Home, My tasks and Spaces are narrowed to, or `null` for every one — the
 *   three pages whose web routes wear `workspace.lens`.
 */
export async function readLocal(db: Db, route: WorkRoute, today: string, retained: SyncRetentionWindow, lens: number | null = null, region: RegionArg = {}, pulled = 0) {
  const inLens = (list: BoardsList): BoardsList =>
    lens === null ? list : { workspaces: list.workspaces.filter(workspace => workspace.tenantId === lens) };
  const first = region.first ?? 1;
  const clock = region.clock ?? '24h';
  switch (route.kind) {
    case 'home': {
      // ⚠️ `homeApprovals`, NOT `front.waiting` — same assignee filter the phone
      // draws. Files/mentions match the phone's cards; `pulledEveryWorkspace`
      // keeps empty cards off the page before the first feed lands.
      //
      // ⚠️ TWO CARD READS, ONE SHAPING RULE: every card (the desktop's own
      // Today card) and the reader's ASSIGNED cards (`OverviewDigest::
      // mineOpen()`'s "mine" — "Needs you now", "Next 7 days", the Today chip),
      // both through the pure `shapeHome()`.
      const narrowed = lens === null ? { sql: '1 = 1', params: [] as number[] } : { sql: 't.tenant_id = ?', params: [lens] };
      // The recent tiles' open / late / done, counted for the six Home draws (`strip()`'s own cut); who carries it is skipped (`members` 0).
      const recentTiles = async () => {
        const list = inLens(await recentlyOpenedBoards(db));
        const refs = list.workspaces.flatMap(workspace => workspace.boards).slice(0, 6).map(board => ({ tenantId: board.tenantId, spaceId: board.spaceId }));
        const counted = await homeSpaceFigures(db, today, refs, 0);
        return [list, Object.fromEntries(counted.map(one => [`${one.tenantId}:${one.spaceId}`, { open: one.open, late: one.late, done: one.doneWeek }]))] as const;
      };
      const [pending, me] = await Promise.all([pendingKeys(db), storedMe(db)]);
      const assigned = mineWhere(me?.id ?? null, 'assigned');
      const [all, mineCards, [recent, recentFigures], pinned, approvals, files, mentions, folds, readEverything, workspaces, homeCards, blocked, notes, doneThisWeek, overdueDates, latestAssigned, latestAdded, spaceCards, latestMark, pinnedTasks, focus] = await Promise.all([
        cardsWhere(db, narrowed.sql, narrowed.params, today, pending, clock),
        cardsWhere(db, `(${assigned.sql}) and ${narrowed.sql}`, [...assigned.params, ...narrowed.params], today, pending, clock),
        recentTiles(), boards(db, 'pinned').then(inLens), homeApprovals(db, today, null, lens),
        homeFiles(db, today, undefined, lens), homeMentions(db, today, undefined, lens), storedHomeFolds(db), pulledEveryWorkspace(db), storedWorkspaces(db),
        storedHomeCards(db), homeBlocked(db, today, undefined, lens), homeNotes(db, undefined, lens), homeDoneThisWeek(db, today, lens),
        homeOverdueDates(db, today, lens),
        homeAssigned(db, today, lens), homeCreated(db, today, undefined, lens), homeSpaceCards(db, today, lens), readMark(db, HOME_LATEST_MARK),
        pinnedCards(db, today, pending, clock, lens),
        // Unlensed: the person's own sentence and week, whatever workspace the lens narrows to (`HomeScreen::intentions()`).
        dayFocus(db, today),
      ]);
      // `first`: the "Needs you now"/"Next 7 days" shift options only — done-this-week and the
      // week close stay ISO Monday (D13), read straight off `homeDoneThisWeek` above.
      const front = shapeHome(all, today, undefined, undefined, first);
      const work = shapeHome(all, today, mineCards, undefined, first);
      // Who may change which row — My tasks' own reading of `space_roles`.
      const [rowFacts, parents] = await Promise.all([
        mineRowFacts(db, [...mineCards, ...pinnedTasks, ...approvals.approvals, ...blocked, ...[...latestAssigned, ...latestAdded].map(row => row.card)]),
        parentTitles(db, [...work.needsYou.cards, ...work.dueSoon.cards, ...pinnedTasks, ...approvals.approvals, ...blocked]),
      ]);
      // "Needs you now"/"Next 7 days" are core's slices; the chips are
      // `HomeScreen::masthead()`'s — every overdue and due-today task of the
      // reader's, blocked ones included.
      // `lateOldest`: the unfiltered set's first row (the read is due-ordered) — the late bar counts what the headline counts.
      const needsYou: NeedsYouSlice = { cards: work.needsYou.cards, seeAll: work.needsYou.seeAll, overdue: overdueDates.length, today: work.today.length, lateOldest: overdueDates[0]?.dueDate.slice(0, 10) ?? null };
      return {
        kind: 'home' as const,
        data: {
          ...front, recent, recentFigures, pinned, approvals, files, mentions, folds, readEverything, homeCards,
          manyWorkspaces: workspaces.length > 1,
          dayFocus: focus, pinnedTasks, needsYouSlice: needsYou, dueSoon: work.dueSoon, comingUp: work.comingUp, blocked, notes, doneThisWeek, parents, latestAssigned, latestAdded, spaceCards, latestKnown: latestMark !== null,
          editable: rowFacts.canEdit,
          // `HomeController::shiftOverdue()` moves only what the reader may edit; the preview says the same.
          overdueDates: overdueDates.filter(row => mayEdit(rowFacts.canEdit.get(`${row.tenantId}:${row.id}`))),
        },
      };
    }
    case 'mine': {
      const data = await myTasks(
        db, today, lens, route.scope ?? 'all', route.narrow ?? {},
        route.sorts ?? [], route.tl ? 'section' : route.group ?? DEFAULT_MINE_GROUP, 'asc',
        // The bulk bar's "Section" picker needs the personal board's
        // sections whatever the list is grouped by — see `myTasks()`'s own
        // `includeSections` docblock.
        true,
        // Sub-tasks under their parents, as the web list draws them (B3) —
        // never on the calendar, where every kept task is a chip of its own.
        route.cal === undefined,
        // The templated field columns, and their filter, order and grouping (B6b).
        true,
        // The collaborators column — each drawn card's followers.
        true,
        // No space page here — My tasks is the reader's own.
        undefined,
        clock
      );
      const drawn = data.groups.flatMap(group => group.cards);
      // The list's "Pinned" band: not on a pinned/held list, which is the pins (or the holds) already.
      // A narrowed list keeps the pins it matched itself, so its empty state can still show.
      // ponytail: a pin off the plate (a colleague's card) drops out under a filter; send pins through myTasks' matcher if that matters.
      const drawnKeys = narrows({ ...route.narrow, hideDone: false }) ? new Set([...drawn, ...Object.values(data.children).flat()].map(card => `${card.tenantId}:${card.id}`)) : null;
      // ⚠️ IN PARALLEL, NOT ONE AFTER ANOTHER: on the desktop every read is
      // its own IPC round trip, so a chain of awaits here was paid in full on
      // every visit to My tasks.
      const pinnedTasks = route.cal === undefined && !route.tl && !route.narrow?.pinned && !route.narrow?.held
        ? (await pinnedCards(db, today, await pendingKeys(db), clock, lens)).filter(card => drawnKeys === null || drawnKeys.has(`${card.tenantId}:${card.id}`)) : [];
      const [filesBoard, facts, parents, held, calendar, timeline] = await Promise.all([
        lens === null ? data.personalBoard : db.get<{ tenantId: number; spaceId: number }>(
          'select tenant_id as tenantId, id as spaceId from spaces where tenant_id = ? and is_personal_mine = 1 order by id limit 1', [lens]),
        mineRowFacts(db, [...drawn, ...pinnedTasks, ...Object.values(data.children).flat()]),
        parentTitles(db, pinnedTasks),
        route.narrow?.held ? heldDays(db, today) : undefined,
        route.cal && calendarFacts(db, route.cal, drawn, retained, lens === null ? null : [lens], true, first),
        route.tl ? timelineFacts(db, drawn, Object.values(data.children).flat(), today, route.narrow ?? {}, undefined, clock) : undefined,
      ]);
      return { kind: 'mine' as const, data, pinnedTasks, filesBoard, rows: { ...facts, parents, held }, calendar, timeline };
    }
    case 'boards': return { kind: 'boards' as const, data: inLens(await boards(db)) };
    case 'board': {
      const space = { tenantId: route.tenantId, spaceId: route.spaceId };
      const data = await myTasks(db, today, null, 'all', route.narrow ?? {}, route.sorts ?? [], route.tl ? 'section' : route.group ?? DEFAULT_MINE_GROUP, 'asc', true, route.cal === undefined, true, true, space, clock, !route.tl);
      const drawn = data.groups.flatMap(group => group.cards);
      const [rows, page, calendar, timeline] = await Promise.all([
        mineRowFacts(db, [...drawn, ...Object.values(data.children).flat()]), spacePage(db, space),
        route.cal && calendarFacts(db, route.cal, drawn, retained, [route.tenantId], false, first),
        route.tl ? timelineFacts(db, drawn, Object.values(data.children).flat(), today, route.narrow ?? {}, space, clock) : undefined,
      ]);
      return { kind: 'board' as const, data, rows, space: page, calendar, timeline };
    }
    case 'search': {
      // Both pickers narrow every kind supported here — `searchNotes` only
      // ever takes a space, `search`/`searchFiles` share `taskFilterSql`
      // (core/view/search.ts) and so take the full `Filters` bag.
      //
      // ⚠️ `done: route.done ? false : null`, NOT `route.done ?? null` — the
      // route field is "hide completed" (a switch), `Filters.done` is
      // tri-state (`true` draws ONLY completed, `false` draws only open,
      // `null`/absent draws both). The route can never ask for
      // completed-only, so `true` on the switch is `false` on the filter.
      const filters: Filters = {
        spaceId: route.spaceId ?? null,
        assigneeId: route.assigneeId ?? null,
        labelId: route.labelId ?? null,
        kind: route.taskType ?? null,
        done: route.done ? false : null,
        priority: route.priority ?? null,
        due: route.due ?? null,
      };
      const offered: Promise<Facets> = facets(db, filters.spaceId);
      if (route.find === 'notes') {
        const [data, facetsData] = await Promise.all([searchNotes(db, route.query, filters.spaceId), offered]);
        return { kind: 'search' as const, find: 'notes' as const, data, facets: facetsData };
      }
      if (route.find === 'files') {
        const [data, facetsData] = await Promise.all([searchFiles(db, route.query, today, filters), offered]);
        return { kind: 'search' as const, find: 'files' as const, data, facets: facetsData };
      }
      const [data, facetsData] = await Promise.all([search(db, route.query, today, filters, clock), offered]);
      return { kind: 'search' as const, find: 'tasks' as const, data, facets: facetsData };
    }
    case 'notes': {
      // ⚠️ `board` NARROWS THE SPAN — a board's own Notes tab
      // (`NoteController::forSpace()`'s span). `lens` still applies under
      // it (a board is inside exactly one workspace, so this is never a
      // conflict, only ever redundant with the lens).
      const spaceId = route.board?.spaceId;
      const [data, folders, labels] = await Promise.all([
        allNotes(db, { tenantId: lens, spaceId }),
        noteFoldersFor(db, { tenantId: lens, spaceId }),
        // Every board's vocabulary — `Notes.tsx` narrows it to the boards it draws and to a note's own.
        db.all<{ tenant_id: number; space_id: number | null; id: number; name: string; color: string | null }>(
          'select tenant_id, space_id, id, name, color from labels order by name collate nocase, id'),
      ]);
      // ⚠️ READ BY ID, INDEPENDENT OF THE LIST — `route.note` already names
      // its own board (the caller's own handle: `openNote()`, a search hit,
      // Home), so this no longer scans `data.rows` for a match. That scan
      // was items 4/5 of the adversarial review: a note past the pinned
      // ceiling, on an archived board, in another workspace than the lens,
      // or simply on a page other than the one open would not be IN `rows`
      // and the note would read as "not here any more" though it plainly is.
      const selected = route.note ? await readNote(db, route.note.tenantId, route.note.spaceId, route.note.id, pulled) : null;
      return { kind: 'notes' as const, data, folders, labels, selected };
    }
    // Nothing to pre-read: `views/Focus.tsx` fetches its own projection
    // through `useFocusController` (this file's own docblock on `WorkRoute`).
    case 'focus': return { kind: 'focus' as const };
    case 'plan': return { kind: 'plan' as const };
    // Nothing to pre-read either: `views/Stats.tsx` reads its own online
    // projection (this file's own docblock on `WorkRoute`).
    case 'stats': return { kind: 'stats' as const };
    // Nothing to pre-read either: `views/Habits.tsx` reads its own
    // `habitsScreen()` projection (this file's own docblock on `WorkRoute`).
    case 'habits': return { kind: 'habits' as const };
    // Nothing to pre-read either: `views/Activity.tsx` reads its own local
    // (`activityScreen()`) or online projection itself (this file's own
    // docblock on `WorkRoute`).
    case 'activity': return { kind: 'activity' as const };
    // Nothing to pre-read either: `views/Trash.tsx` reads its own online bin
    // (this file's own docblock on `WorkRoute`).
    case 'trash': return { kind: 'trash' as const };
    case 'workspace': return { kind: 'workspace' as const };
    case 'task': return { kind: 'task' as const, ...await taskProjection(db, route, today, clock) };
  }
}
export type LocalProjection = Awaited<ReturnType<typeof readLocal>>;

/** One task's drawer and everything drawn beside it — the task route's page, and the panel a list opens (2c). */
export async function taskProjection(db: Db, ref: TaskRef, today: string, clock: '24h' | '12h' = '24h') {
  const id = ref.taskId < 0 && ref.clientToken ? (await realIdFor(db, ref.tenantId, ref.clientToken)) ?? ref.taskId : ref.taskId;
  const data = await drawer(db, ref.tenantId, id, today, clock);
  // The drawer reads labels only; people and boards come from its own reads below.
  const choices: ActionChoices = { people: [], labels: [], boards: [] };
  if (data) {
    choices.labels = await db.all('select id, name from labels where tenant_id = ? and (space_id = ? or space_id is null) order by name', [ref.tenantId, data.card.spaceId]);
  }
  // The drawer's own reads (`DesktopTaskPanel`): fields, sibling order, the
  // boards it could go on, the tasks a dependency could name, who may be put on it.
  const panel = data && await (async () => {
    const [fields, order, targets, me, team, home, blockers, unlinkAsk] = await Promise.all([
      taskFields(db, ref.tenantId, id), subtaskOrder(db, ref.tenantId, id), linkTargets(db, ref.tenantId, id),
      storedMe(db), storedPeople(db, ref.tenantId, data.card.spaceId),
      db.get<{ is_personal_mine: number | null }>('select is_personal_mine from spaces where tenant_id = ? and id = ?', [ref.tenantId, data.card.spaceId]),
      dependencyOptions(db, ref.tenantId, id, data.card.spaceId, (data.waitingFor ?? []).map(one => one.id)),
      // A board removal the server sent back as a question (`needs_confirm`) — the web's confirm, asked here.
      syncScreen(db, today).then(sync => sync.news.find(one => one.confirm && one.tenantId === ref.tenantId && one.taskId === id) ?? null),
    ]);
    return {
      fields, order, targets: targets ?? [], me: me?.id ?? null, team, personal: Number(home?.is_personal_mine) === 1, blockers,
      unlinkAsk: unlinkAsk && { deadId: unlinkAsk.id, names: unlinkAsk.confirm!.atRisk.map(one => one.name) },
    };
  })();
  return { data, choices, panel, attachments: data ? await attachedTo(db, ref.tenantId, id) : [], deletion: data ? await deletePreview(db, ref.tenantId, id) : null };
}
export type TaskProjection = Awaited<ReturnType<typeof taskProjection>>;

/**
 * `TaskController::dependencyOptions()`, off the store: every task on the
 * task's HOME board (done ones too), never itself, anything already waiting on
 * it however indirectly (a ring), or a blocker it already has — in the board's
 * order (sections, then cards), sub-tasks last, each with its section as the
 * hint (`''` for none, no hint for a sub-task). No cut: the picker's search
 * filters. A walk that cannot finish offers nothing, as the server does.
 */
async function dependencyOptions(db: Db, tenantId: number, taskId: number, spaceId: number, blockers: number[]) {
  const downstream = await dependencyWalk(db, tenantId, taskId, 'dependents');
  if (downstream === null) return [];
  const forbidden = new Set([taskId, ...downstream, ...blockers]);
  const rows = await db.all<{ id: number; title: string; completed_at: string | null; parent_task_id: number | null; section: string | null }>(
    `select t.id, t.title, t.completed_at, t.parent_task_id, s.name as section
       from links l
       join tasks t on t.tenant_id = l.tenant_id and t.id = l.task_id
       left join sections s on s.tenant_id = l.tenant_id and s.id = l.section_id
      where l.tenant_id = ? and l.space_id = ?
      order by case when t.parent_task_id is not null then 2 when s.id is null then 1 else 0 end, s.rank, l.rank, t.title, t.id`,
    [tenantId, spaceId]
  );
  return rows.filter(row => !forbidden.has(Number(row.id))).map(row => ({
    id: Number(row.id), title: row.title, open: row.completed_at === null,
    section: row.parent_task_id !== null ? null : row.section ?? '',
  }));
}

/**
 * {@link MineRowFacts}, read once per projection: roles over the home board and
 * every link (`taskRoles()`'s rule), the inline editors' people and labels,
 * and the board the visibility cell names —
 * `Task::visibilitySpace()`: the first LISTED board, home first, that is not
 * personal; none is "Only me".
 */
/** The space page's mast — `SpaceMast::for()` off the store — and whether the reader may write to the board (`space_roles`, "cannot say" keeps it). */
async function spacePage(db: Db, { tenantId, spaceId }: { tenantId: number; spaceId: number }): Promise<SpacePage> {
  const [row, pin, roles, workspaces] = await Promise.all([
    db.get<{ name: string; color: string | null; icon: string | null; icon_emoji: string | null; icon_url: string | null; is_personal_mine: number | null }>(
      'select name, color, icon, icon_emoji, icon_url, is_personal_mine from spaces where tenant_id = ? and id = ?', [tenantId, spaceId]),
    db.get('select 1 as n from pins where tenant_id = ? and space_id = ?', [tenantId, spaceId]),
    db.all<{ space_id: number; role: string }>('select space_id, role from space_roles where tenant_id = ?', [tenantId]),
    storedWorkspaces(db),
  ]);
  const role = roles.find(one => Number(one.space_id) === spaceId)?.role;
  return {
    tenantId, spaceId,
    name: row?.name ?? `Board ${spaceId}`,
    // `SpaceGlyph::of()`: a picture, else an emoji, else the icon class.
    face: { kind: row?.icon_url ? 'image' : row?.icon_emoji ? 'emoji' : 'class', class: row?.icon || 'fas fa-table-columns', emoji: row?.icon_emoji ?? null, url: row?.icon_url ?? null },
    color: row?.color && /^#[0-9a-fA-F]{6}$/.test(row.color) ? row.color : null,
    personal: Number(row?.is_personal_mine) === 1,
    pinned: pin != null,
    workspaceName: workspaces.length > 1 ? workspaces.find(one => one.tenantId === tenantId)?.name ?? null : null,
    // No role for this board on the device is "cannot say", which keeps it (`mayEdit()`).
    canEdit: role === undefined || canEditFrom([role]) === true,
  };
}

async function mineRowFacts(db: Db, cards: Card[]): Promise<MineRowFacts> {
  const ids = [...new Set(cards.map(card => card.id))];
  // ponytail: one bound parameter per drawn row; chunk past SQLite's 32,766 if a list ever gets there.
  const [roles, links, spaces, people, labels] = await Promise.all([
    db.all<{ tenant_id: number; space_id: number; role: string }>('select tenant_id, space_id, role from space_roles'),
    ids.length === 0 ? [] : db.all<{ tenant_id: number; task_id: number; space_id: number; is_home: number | null; is_listed: number | null }>(
      `select tenant_id, task_id, space_id, is_home, is_listed from links where task_id in (${ids.map(() => '?').join(',')})
        order by is_home desc, space_id`, ids),
    db.all<{ tenant_id: number; id: number; name: string; is_personal_mine: number | null }>('select tenant_id, id, name, is_personal_mine from spaces'),
    db.all<{ tenant_id: number; id: number; name: string; initials: string; spaces: string | null }>('select tenant_id, id, name, initials, spaces from people order by name, id'),
    db.all<{ tenant_id: number; space_id: number | null; id: number; name: string; color: string | null }>('select tenant_id, space_id, id, name, color from labels order by name, id'),
  ]);
  const roleOf = new Map(roles.map(row => [`${row.tenant_id}:${row.space_id}`, row.role]));
  const ruled = new Set(roles.map(row => row.tenant_id));
  const spaceOf = new Map(spaces.map(row => [`${row.tenant_id}:${row.id}`, row]));
  const facts: MineRowFacts = {
    canEdit: new Map(), boards: new Map(), visibility: new Map(), people: new Map(),
    labels: labels.map(row => ({ tenantId: row.tenant_id, spaceId: row.space_id, id: row.id, name: row.name, color: row.color })),
    personal: new Set(spaces.filter(space => space.is_personal_mine === 1).map(space => `${space.tenant_id}:${space.id}`)),
  };
  for (const row of people) facts.people.set(row.tenant_id, [...(facts.people.get(row.tenant_id) ?? []), { id: row.id, name: row.name, initials: row.initials, spaces: row.spaces === null ? null : JSON.parse(row.spaces) as number[] }]);
  const linked = new Map<string, Set<number>>();
  const listed = new Map<string, number[]>();
  for (const row of links) {
    const key = `${row.tenant_id}:${row.task_id}`;
    linked.set(key, (linked.get(key) ?? new Set()).add(row.space_id));
    // A NULL `is_listed` is a server from before the column: listed.
    if (row.is_listed !== 0) listed.set(key, [...(listed.get(key) ?? []), row.space_id]);
  }
  for (const card of cards) {
    const key = `${card.tenantId}:${card.id}`;
    const onBoards = listed.get(key) ?? [card.spaceId];
    const shared = onBoards.map(space => spaceOf.get(`${card.tenantId}:${space}`)).find(space => space !== undefined && space.is_personal_mine !== 1);
    facts.visibility.set(key, shared ? shared.name : onBoards.some(space => spaceOf.get(`${card.tenantId}:${space}`)?.is_personal_mine === 1) ? null : card.spaceName ?? '');
    const spacesOf = new Set(linked.get(key));
    facts.boards.set(key, spacesOf.size);
    if (!ruled.has(card.tenantId)) continue;
    spacesOf.add(card.spaceId);
    const held = [...spacesOf].map(space => roleOf.get(`${card.tenantId}:${space}`)).filter((role): role is string => role !== undefined);
    facts.canEdit.set(key, canEditFrom(held) === true);
  }
  return facts;
}

/**
 * My tasks: one list across every workspace, grouped by when.
 *
 * ⚠️ ONE LIST, NARROWED BY A FILTER — NEVER ONE LIST PER WORKSPACE WITH A
 * SWITCH. That is the product's own rule, written in `piju:AGENTS.md`: "A
 * person has ONE list of tasks across every workspace, and narrows it with
 * filters." The chip row narrows what is DRAWN and never what is pulled; every
 * workspace keeps its own cursor either way, which is §3 of the client plan.
 *
 * ⚠️ AND THE GROUPS ARE COMPUTED, NOT MAINTAINED. There is no bucket anybody
 * has to file into and nothing to keep tidy: a task's group is a fact about its
 * due date and the reader's own today. TickTick asks people to maintain lists;
 * this asks them to set a date, which they were going to do anyway.
 *
 * ⚠️ AND WHAT IS ON THE LIST IS `MyTaskQuery`'S ANSWER, NOT "EVERY CACHED
 * TASK". This projection used to select `1 = 1` — every task the device held,
 * in every workspace, minus the ones done before today. On a real account that
 * was 248 rows against the web's own answer for the same person, and the two
 * screens called My tasks were answering different questions. The question is
 * the server's, spelled out in `app/Services/MyTaskQuery.php`, and it is
 * reproduced clause for clause below.
 */

import type { Db, SqlValue } from '../store/db';
import { depth } from '../store/queue';
import { PRIORITY_ORDER, byWhen, cardsWhereEditable, pendingKeys, type Card, type CardPerson } from './cards';
import { UNASSIGNED } from './search';
import { visibleTaskClause } from './homeCards';
import { notHeldWhere } from './flags';
import { deviceClock } from '../when/clock';
import { sections as storedSections, storedMe, storedWorkspaces, type StoredWorkspace } from '../store/store';
import { daysBetween } from '../when/day';
import { localMoment } from '../when/format';
import { compareRanks } from '../wire/rank';
import { fold as foldSearch } from '../prose/fold';

export type GroupKey = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'someday';

/**
 * The two ways the list can be grouped — the web's My tasks board view
 * (`packages/ui/components/app/mine/MineBoardView.tsx`, composed by
 * `resources/js/web/app/mine/BoardHost.tsx`'s `byArea`/`laneOrder`/
 * `sections`) is the model for `'section'`; `'date'` is this screen's own
 * long-standing default and unchanged by any of it.
 */
export type MineGroupBy = 'date' | 'due' | 'section' | 'priority' | 'assignee' | 'creator' | 'created' | 'modified' | 'label' | 'space' | 'completed' | MineFieldKey;

/**
 * One of the reader's own board's TEMPLATED fields as a sort or group key —
 * `TaskSort::fieldKey()`'s `field.<id>`. See {@link MineField}.
 */
export type MineFieldKey = `field.${number}`;

/** The field a `field.<id>` key names, or null — `TaskSort::fieldIdOf()`. */
export function fieldIdOf(key: string): number | null {
  const match = /^field\.([1-9]\d*)$/.exec(key);

  return match === null ? null : Number(match[1]);
}

/**
 * A field My tasks draws, sorts, groups and filters by — `MyTasksController`'s
 * `$canonicalFields`: the reader's OWN personal board's templated fields, in
 * that board's order. Every other board's answer to the same `template_key`
 * is folded onto its id ({@link MyTasks.fieldValues}).
 */
export interface MineField {
  id: number;
  name: string;
  type: 'text' | 'number' | 'date' | 'select' | 'checkbox';
  /** `FieldDefinition::choicePairs()` — a select's choices, colours checked; empty otherwise. */
  choices: { label: string; color: string | null }[];
}

/** In the order a picker draws them. Kept narrow — every caller that had
 * this today (the phone's own menu) keeps offering only these two. */
export const MINE_GROUP_BYS: readonly MineGroupBy[] = ['date', 'section'];

/**
 * `TaskGrouping::MINE_OPTIONS`, IN ITS OWN ORDER: SECTION, DUE, ASSIGNEE,
 * PRIORITY, CREATOR, CREATED, MODIFIED, COMPLETED, LABEL, SPACE — with this
 * screen's own `'date'` standing where DUE does. The web's `'due'` (its five
 * `DueBucket` buckets, no Tomorrow) is a key too, held to the PHP by
 * `fixtures/mine-vocabulary.json`, but a caller offers it itself: a list
 * drawing both would print "Due date" twice on the desktop. Since V27 the
 * device holds the raiser and `created_at` (D10).
 */
export const MINE_GROUP_OPTIONS: readonly MineGroupBy[] = ['section', 'date', 'assignee', 'priority', 'creator', 'created', 'modified', 'completed', 'label', 'space'];

/**
 * Which of the reader's workload the list answers with.
 *
 * ⚠️ THE THREE ARE QUESTIONS, NOT A PARTITION, and `MyTaskQuery`'s own
 * docblock says so: a personal task you assigned to yourself is in `personal`
 * AND in `assigned`, and counted once in `all`. The two halves overlap on
 * purpose.
 *
 *  - `all`      — everything on your plate: your own board, plus what is
 *                 assigned to you wherever it lives
 *  - `assigned` — assigned to you, wherever it lives, including your own board
 *  - `personal` — everything listed on your own board, assigned or not
 */
export type MineScope = 'all' | 'assigned' | 'personal';

/** One board, as a space page scopes the list to it — see {@link MyTasks.space}. */
export interface SpaceScope { tenantId: number; spaceId: number }

/** In the order the chips draw them — `MyTaskQuery::SCOPES`. */
export const MINE_SCOPES: readonly MineScope[] = ['all', 'assigned', 'personal'];

export interface Group {
  key: GroupKey;
  label: string;
  cards: Card[];
  /** A field grouping's heading colour — the select choice's own (`MineWire::groupColorsFor()`). */
  color?: string | null;
}

/**
 * One real section of a reader's personal board — see
 * {@link MyTasksAround.sections}.
 */
export interface MineSection {
  tenantId: number;
  id: number;
  name: string;
  /** `sections.is_done_section` — placing a task here completes it (`task.place`). */
  isDone: boolean;
  /** The column's WIP limit, colour and description (V25) — null when none. */
  wipLimit?: number | null;
  color?: string | null;
  description?: string | null;
}

/**
 * Which section (if any) one personal-board task sits in — see
 * {@link MyTasksAround.taskSections}.
 */
export interface MineTaskSection {
  tenantId: number;
  id: number;
  /** null is the board's own "No section" bucket. */
  sectionId: number | null;
  /**
   * `links.is_home` — whether the personal board is this task's OWN board,
   * not merely one it has been cross-listed onto. A caller gating a bulk
   * "this row's home board is the personal one" check (the desktop bulk
   * bar's `ownsPickers`) reads this rather than mere membership in this
   * list: {@link personalSections}'s own query already includes a
   * cross-listed row (`is_listed = 1`), which `is_home` is what tells apart.
   */
  isHome: boolean;
  /**
   * Whether the task is listed on a personal board at all. False for a row
   * that is here only because the reader PLACED it (`mine_links`) — a task
   * from a team board put in a personal section.
   */
  onBoard: boolean;
}

/** The reader's own labels on one task — `mine_label_task`, resolved against the personal board's labels. */
export interface MineTaskLabels {
  tenantId: number;
  id: number;
  labels: { id: number; name: string; color: string | null }[];
}

/**
 * A half of the question this device cannot put.
 *
 * ⚠️ "NOT KNOWN" IS NOT "NONE", AND DRAWING IT AS NONE IS THE BUG. Each half
 * of My tasks rests on a fact that arrives from the server and can be absent:
 *
 *  - `personal` — which board is the reader's own. It is the feed's
 *    whole-set `personal_space_id`, written across the workspace as
 *    `spaces.is_personal_mine`; a server from before that field sends nothing
 *    and the column stays NULL. An empty personal list would then be this
 *    client asserting that the reader's own board is empty, which it has no
 *    way to know.
 *  - `assigned` — who the reader IS. `tasks.assigned_to` is a user id and the
 *    device learns its own from `GET /api/v1/people`; `sync()` swallows that
 *    endpoint's failure, so the identity may never land and the state is
 *    permanent rather than momentary. `homeApprovals()` meets the same wall.
 *
 * Either way the list narrows and the screen SAYS SO. It does not widen back
 * to every cached task, which is the behaviour this batch removed.
 */
export interface MineUnknown {
  personal: boolean;
  assigned: boolean;
}

/**
 * The other four ways to narrow the list, beyond the workspace and the scope.
 *
 * ⚠️ EVERY ONE OF THEM IS ANSWERED FROM A CARD THIS DEVICE ALREADY HOLDS, so
 * none of them costs a query, a sync field or a trip. `Card` carries the
 * priority, the labels, the assignee and the board; narrowing is a filter over
 * the set the projection already built. ponytail: filtered in memory, push
 * into the `where` the day somebody holds enough tasks for it to show.
 *
 * ⚠️ `null` AND ABSENT BOTH MEAN "DO NOT NARROW BY THIS", which is what lets a
 * host clear one field without rebuilding the object.
 */
export interface MineNarrow {
  /** One of `Task::PRIORITIES`. */
  priority?: string | null;
  /** One of `Task::TYPES` — `SpaceFilters::$kind`, matched on the card's `type`. */
  kind?: string | null;
  /**
   * A label id, or {@link UNASSIGNED} for "Unlabelled" — `SpaceFilters::
   * UNLABELLED`. Matched by id, as the web's `whereHas('labels.id')` does:
   * two boards' "Urgent" are two rows and two choices.
   */
  labelId?: number | null;
  /** A person's id, or {@link UNASSIGNED} for the ones nobody is holding. */
  assigneeId?: number | null;
  /** Who raised it — `SpaceFilters::$creator`: an id, or {@link UNASSIGNED} for raised-by-nobody. */
  creatorId?: number | null;
  /** `assignee=others` — assigned, and not to this person (`SpaceFilters::OTHERS`); the reader's id. */
  notAssigneeId?: number | null;
  /** `pinned=only` — only the tasks the reader pinned. My tasks only. */
  pinned?: boolean | null;
  /** `held=only` — only the tasks the reader snoozed or parked; absent hides them (`mineWhere`). My tasks only. */
  held?: boolean | null;
  spaceId?: number | null;
  /**
   * ⚠️ FIX ROUND #6 — THE PICKED BOARD'S OWN TENANT, AND WHY IT HAS TO RIDE
   * ALONGSIDE `spaceId` RATHER THAN REPLACE IT. Board ids restart per tenant
   * (an auto-increment key scoped to `spaces.tenant_id`), so a reader who
   * belongs to two workspaces can have BOTH of them holding a "Board 5" —
   * the real collision this fix answers, not merely a foreign tenant's stale
   * row (the previous round's fix). `spaceId` alone cannot tell the two
   * apart; every caller that lets a reader PICK a board already has that
   * board's own `tenantId` on hand (`offered.spaces`/`view.workspaces` both
   * carry it) and should pass it here.
   *
   * ⚠️ OPTIONAL, ON PURPOSE — A MIGRATION, NOT A BREAK. A caller that has not
   * been updated yet (grep `spaceId:` against a `MineNarrow` — several still
   * exist, listed in this batch's own report) omits this and gets exactly
   * the PREVIOUS round's behaviour: every one of the reader's own workspaces
   * is searched for a matching raw id (`workspaces`-scoped, cross-tenant
   * collisions still possible). Passing this closes that gap outright, and
   * — because the SQL below then never touches `spaces`/`workspaces` at all
   * — also fixes the empty-workspaces regression: a board filter picked
   * before this device's first pull (`workspaces` still empty) still works,
   * since the tenant it needs is named right here rather than looked up.
   */
  spaceTenantId?: number | null;
  /**
   * `SpaceFilters::hideDone` — `true` drops every done card, absent or `false`
   * draws one same as an open one. The phone sets `true` as its own screen
   * default. The web's LIST hides done cards unless `done=show`; on the desktop
   * {@link withListDefault} turns that into `'default'` — drops them like
   * `true`, but is not a filter the reader set, so {@link countNarrowed}
   * leaves it out — and `false` is the reader's "show them".
   */
  hideDone?: boolean | 'default' | null;
  /**
   * `tenant:id` keys of tasks the reader completed on this list since opening
   * it: `'default'` spares them, so a tick strikes the row through instead of
   * taking it away — the web's `?kept=` (`SpaceFilters::$keptDone`). Never a
   * filter, never saved.
   */
  keptDone?: readonly string[] | null;
  /** The deadline window — `TaskDateWindow::FUTURE`, looking forward from today. */
  due?: MineDueWindow | null;
  /** When the task last changed — `TaskDateWindow::PAST`, over `tasks.updated_at`. */
  modified?: MinePastWindow | null;
  /** When it was raised — `TaskDateWindow::PAST`, over `tasks.created_at`. */
  created?: MinePastWindow | null;
  /**
   * When it was finished — `TaskDateWindow::PAST_OPTIONAL`. `'set'` is the
   * quick "Completed" chip (`MineScreen`'s `$doneWindow`).
   */
  completed?: MineCompletedWindow | null;
  /**
   * The custom-field trio — `SpaceFilters`' `field`/`fvop`/`fv`: one of
   * {@link MyTasks.fields}, and EITHER an operator ('set' answered, 'none'
   * not) OR a value (a text field matches a substring, case folded; any other
   * type the stored answer exactly). A field with neither narrows nothing.
   */
  fieldId?: number | null;
  fieldOp?: 'set' | 'none' | null;
  fieldValue?: string | null;
  /**
   * The toolbar's search — `SpaceFilters`' `?q=`: the title or the description
   * holds it ({@link searchTerm}). Not a filter the count or Clear touch —
   * `SpaceFilters::isActive()` leaves it out, and so does {@link countNarrowed}.
   */
  q?: string | null;
}

/** `TaskDateWindow::FUTURE`. */
export type MineDueWindow = 'overdue' | 'today' | 'week' | 'month' | 'set' | 'none';
/** `TaskDateWindow::PAST`. */
export type MinePastWindow = 'today' | 'week' | 'month';
/** `TaskDateWindow::PAST_OPTIONAL`. */
export type MineCompletedWindow = MinePastWindow | 'set' | 'none';

/**
 * What the rows are ordered by INSIDE each group.
 *
 * ⚠️ THE GROUPS ARE THE SPINE AND A SORT DOES NOT REPLACE THEM. Overdue,
 * Today, Tomorrow, This week, Later, No date is what the screen is for; a sort
 * that flattened them would be a second, contradictory answer to "when".
 * Sorting by `when` inside a group built from due dates is nearly a no-op,
 * which is honest — it is the default, and the other three are the point.
 */
export type MineSort = 'when' | 'title' | 'priority' | 'assignee' | 'creator' | 'label' | 'created' | 'completed' | 'space' | 'workspace' | 'modified' | MineFieldKey;

/** In the order a picker draws them. Kept narrow — the phone's own menu
 * (which drops `assignee` itself, see its own comment) keeps offering only
 * these four. */
export const MINE_SORTS: readonly MineSort[] = ['when', 'title', 'priority', 'assignee'];

/**
 * `TaskSort::MINE_OPTIONS`, in its own order, less `manual` (the EMPTY
 * stack — see {@link MineSortStack}). `creator`/`created` arrived with V27
 * (D10). `modified` is kept current by a local edit too (`apply.ts` stamps
 * it). `assignee` is dropped for the reason the PHP class drops it from this
 * list too: every row here is the reader's own or nobody's.
 */
export const MINE_SORT_OPTIONS: readonly MineSort[] = ['title', 'when', 'priority', 'creator', 'label', 'created', 'modified', 'completed', 'space', 'workspace'];

/** Which way a sort runs — `TaskSort::ASC`/`DESC`. The natural direction
 * differs per key (urgent-first for priority, soonest-first for due) exactly
 * as `TaskSort::ARIA_SORT`'s own docblock explains; a picker names it with
 * its own words, same as the web's `sort_dir_<key>_asc`/`_desc` pair. */
export type MineDirection = 'asc' | 'desc';

/** In the order a picker draws them. */
export const MINE_DIRECTIONS: readonly MineDirection[] = ['asc', 'desc'];

/** One order in a stack — `TaskSort`'s `{key, direction}` entry. */
export interface MineSortEntry {
  key: MineSort;
  direction: MineDirection;
}

/**
 * Orders asked in sequence — `TaskSort::$sorts`. The first that tells two
 * cards apart decides; EMPTY IS MANUAL ORDER, the web's "no rows" sort
 * panel ({@link orderBy}). The phone passes one {@link MineSort} and a
 * direction, which is a one-entry stack.
 */
export type MineSortStack = readonly MineSortEntry[];

/** A caller's sort, a single key or a whole stack, as a stack. */
function sortStack(sort: MineSort | MineSortStack, direction: MineDirection): MineSortStack {
  return typeof sort === 'string' ? [{ key: sort, direction }] : sort;
}

/** What a picker can offer, given the work actually in front of the reader. */
export interface MineOffer {
  /** Distinct boards across everything in scope, named. */
  spaces: { tenantId: number; id: number; name: string }[];
  /** Only ever one board's — see {@link MineNarrow.labelId}. */
  labels: { id: number; name: string; color: string | null }[];
  people: { id: number; name: string; initials: string }[];
  /** Who raised something in scope — the "Created by" filter's choices, `people`' shape. */
  creators: { id: number; name: string; initials: string }[];
  /** Strongest first, and only the ones something actually wears. */
  priorities: string[];
}

export interface MyTasks {
  /** The chip row. Empty for somebody in one workspace, who has nothing to narrow. */
  workspaces: StoredWorkspace[];
  /** Which chip is on, or null for All. */
  filter: number | null;
  /** Which question the list answered. */
  scope: MineScope;
  /** Which halves of it this device could not put — see {@link MineUnknown}. */
  unknown: MineUnknown;
  groups: Group[];
  /** Not done, in whatever is being drawn. */
  open: number;
  /** Every row being drawn, done included — the web's `tChoice('task_count',
   * total)`, over the whole set rather than {@link open}. */
  count: number;
  /** Writes the server has not confirmed — the words for this live on Sync. */
  held: number;
  /** What else is narrowing the list. */
  narrow: MineNarrow;
  /** What the rows are ordered by inside each group — the first of {@link sorts}, `when` when that is empty. */
  sort: MineSort;
  /** Which way {@link sort} runs. */
  direction: MineDirection;
  /** Every order asked, in sequence — see {@link MineSortStack}. */
  sorts: MineSortStack;
  /** Which of {@link MineGroupBy} the groups above answer. */
  group: MineGroupBy;
  /** What a picker can offer for this list. */
  offered: MineOffer;
  /**
   * The reader, when this device has been told who that is.
   *
   * ⚠️ REPORTED RATHER THAN LOOKED UP AGAIN BY THE SCREEN. The projection has
   * already asked — the assigned half of the question cannot be put without it
   * — and a host that fetched its own copy would be a second reader of a fact
   * that can be absent, with its own opinion about what to do when it is.
   */
  me: number | null;
  /**
   * {@link me}'s own name — the personal board is private (the reader's
   * alone), so a caller offering "assign to me" (the desktop bulk bar's
   * assignee picker, `MyTasksController::personalAssignable`'s own web
   * answer) needs the name and not only the id; {@link offered}.people is
   * built from cards' own assignees and says nothing when nobody has been
   * assigned yet.
   */
  meName: string | null;
  /**
   * How many narrowings are on — the FILTERS only, never the workspace chip
   * or the scope. See {@link countNarrowed}: Clear touches only what this
   * counts, `MineScreen::filtersClearHref`'s own rule.
   */
  narrowed: number;
  /** Completed tasks the list's default (`hideDone: 'default'`) is hiding — an empty list offers "Show completed". The web's `hiddenDone`. */
  hiddenDone?: boolean;
  /**
   * THE personal board's sections ({@link personalBoard}), whatever the
   * workspace filter — {@link MyTasksAround.sections}, always populated now (see
   * {@link myTasks}'s `includeSections`), not only under `group === 'section'`.
   * A caller offering the bulk bar's "Section" picker reads this rather than
   * re-deriving it; empty when `myTasks()` was called without asking for it
   * (every caller before the desktop bulk bar).
   */
  sections: MineSection[];
  /** Which section each personal-board task sits in — {@link MyTasksAround.taskSections}, same availability rule as {@link sections}. */
  taskSections: MineTaskSection[];
  /** The reader's own labels per task — same availability rule as {@link sections}. */
  mineLabels: MineTaskLabels[];
  /**
   * THE personal board — the one `task.place` may name a section of, and the
   * one {@link sections} lists. See {@link PERSONAL_BOARD}. Null when this
   * device has not been told (or was not asked, as {@link sections}).
   */
  personalBoard: { tenantId: number; spaceId: number } | null;
  /**
   * The board this list is — a space page (`/spaces/{space}`, the web's
   * `App/Mine` with a board mast) — or absent for My tasks. On a space,
   * {@link personalBoard} names that board too: the web's `pickerSpaceId`,
   * the board every placement on the page is written to.
   */
  space?: SpaceScope;
  /**
   * Each drawn card's direct sub-tasks, keyed `tenantId:id` of the parent —
   * `MyTasksController`'s filtered, sorted `$subtasksByParent`. Empty unless
   * `myTasks()` was asked for them (the desktop's list; the phone does not).
   */
  children: Record<string, Card[]>;
  /** A drawn child's own filtered children, keyed `tenantId:id` — `nestedSubtaskCounts`. */
  nested: Record<string, { done: number; total: number }>;
  /** A drawn sub-task standing on its own, keyed `tenantId:id`: the parent it came out of, when the reader can see it — `promotedParents`. */
  promotedFrom: Record<string, { id: number; title: string }>;
  /** The field columns — {@link MineField}. Empty unless `myTasks()` was asked for them (the desktop's list). */
  fields: MineField[];
  /**
   * Each task's answers keyed `tenantId:id`, then by {@link MineField} id —
   * `TaskFieldService::valuesAcrossSpaces()`: any board's answer to the same
   * `template_key`, a hidden board's (`space_id` 0) included.
   */
  fieldValues: Record<string, Record<number, string>>;
  /**
   * Who else is on each drawn card, keyed `tenantId:id` — the collaborators
   * column. Absent unless `myTasks()` was asked for it (the desktop's list).
   */
  collaborators?: Record<string, CardPerson[]>;
}

const LABELS: Record<GroupKey, string> = {
  overdue: 'Overdue',
  today: 'Today',
  tomorrow: 'Tomorrow',
  week: 'This week',
  later: 'Later',
  someday: 'No date',
};

const ORDER: GroupKey[] = ['overdue', 'today', 'tomorrow', 'week', 'later', 'someday'];

/**
 * Which group a card belongs to.
 *
 * ⚠️ "THIS WEEK" IS THE NEXT SEVEN DAYS, NOT THE CALENDAR WEEK. A list that
 * emptied on a Sunday night and refilled on Monday would tell somebody on a
 * Friday afternoon that they have two days of work when they have nine. The
 * calendar week is right for a planner; a rolling window is right for a queue.
 */
export function groupOf(card: Card, today: string): GroupKey {
  if (!card.dueDate) {
    return 'someday';
  }

  const away = daysBetween(today, card.dueDate);

  if (away < 0) {
    return 'overdue';
  }

  if (away === 0) {
    return 'today';
  }

  if (away === 1) {
    return 'tomorrow';
  }

  return away < 7 ? 'week' : 'later';
}

/**
 * The personal half, as SQL over `tasks t`.
 *
 * ⚠️ FOUR CLAUSES, AND EVERY ONE OF THEM IS `MyTaskQuery::tasks()`'s:
 *
 *  1. A MEMBERSHIP, NOT `tasks.space_id`. "Put this on my list" adds a task to
 *     the personal board without moving it there, so the home column would
 *     draw only the ones created on it.
 *  2. `is_listed`, BECAUSE THIS LANE IS A LIST. A sub-task carried onto the
 *     board with its parent has a row here at 0 and draws under that parent.
 *  3. `parent_task_id is null` BESIDE IT, saying the same thing from the other
 *     side — the server's comment is that "both have to agree".
 *  4. THE READER'S OWN BOARD, AND ONLY THEIRS. `is_personal_mine` is this
 *     device's note of the feed's reader-scoped `personal_space_id`, written
 *     whole on every pull and never carried on a space row — see `store.ts`.
 *     A NULL is "never told" and matches nothing, which is why
 *     {@link MineUnknown} exists rather than a silent empty list.
 *
 * ⚠️ AND IT IS ONE BOARD PER WORKSPACE, NOT ONE BOARD. A personal board is per
 * workspace, so the reader has as many as they have memberships and this walks
 * all of them — which is the `array $personalSpaceId` the server's query takes.
 * Nothing here names an id, so nothing here can get that wrong.
 */
const PERSONAL = `(
  t.parent_task_id is null
  and exists (
    select 1
      from links mine
      join spaces board on board.tenant_id = mine.tenant_id and board.id = mine.space_id
     where mine.tenant_id = t.tenant_id
       and mine.task_id = t.id
       and mine.is_listed = 1
       and board.is_personal_mine = 1
  )
)`;

/**
 * Whether this device has been told enough to put each half of the question.
 *
 * ⚠️ PROBED, NOT ASSUMED FROM THE SERVER VERSION, because there is nothing to
 * ask. The client has no version handshake: it knows what an answer carried,
 * and a workspace pulled before the server was upgraded holds rows that carry
 * nothing. A reader in two workspaces can therefore be half-told, which is why
 * this reports unknown when ANY row in scope is silent rather than when all of
 * them are — the conservative direction, because the other one draws a short
 * list with no explanation.
 *
 * ⚠️ BOTH TABLES, NOT JUST `spaces`. They are filled by the same answer today,
 * so one probe would be right today and silently wrong the day a server sends
 * one key and not the other — and the failure would be an empty personal list,
 * which is the exact thing this function exists to prevent.
 *
 * ⚠️ AN EMPTY STORE IS NOT "UNKNOWN". A device with no spaces at all has
 * nothing to be told about; the list is empty because it is empty, and saying
 * "this device has not been told" on a fresh install is noise over a screen
 * that is about to fill.
 */
async function unknownHalves(db: Db, me: number | null, tenantId?: number): Promise<MineUnknown> {
  const scoped = tenantId === undefined ? '' : 'and tenant_id = ?';
  const params: SqlValue[] = tenantId === undefined ? [] : [tenantId];

  const row = await db.get<{ spaces_silent: number; links_silent: number }>(
    `select
       (select count(*) from spaces where is_personal_mine is null ${scoped}) as spaces_silent,
       (select count(*) from links  where is_listed        is null ${scoped}) as links_silent`,
    [...params, ...params]
  );

  return {
    personal: Number(row?.spaces_silent ?? 0) > 0 || Number(row?.links_silent ?? 0) > 0,
    assigned: me === null,
  };
}

/**
 * Which halves the scope on screen depends on and this device cannot put.
 *
 * ⚠️ IT IS THE PRODUCT'S RULE, SO IT IS HERE RATHER THAN ON THE SCREEN. Both
 * clients that ever draw these chips have to agree about when the list is
 * short for a reason worth saying — and `all` depending on BOTH halves is the
 * part a screen would get wrong, because the chip is the default and reads as
 * "nothing is being left out".
 */
export function missingHalves(scope: MineScope, unknown: MineUnknown): (keyof MineUnknown)[] {
  const halves: (keyof MineUnknown)[] = [];

  if (scope !== 'assigned' && unknown.personal) {
    halves.push('personal');
  }

  if (scope !== 'personal' && unknown.assigned) {
    halves.push('assigned');
  }

  return halves;
}

/**
 * The list.
 *
 * ⚠️ A DONE CARD DRAWS UNLESS `narrow.hideDone` — `SpaceFilters::hideDone`'s
 * own rule, ported clause for clause: `whereNull('completed_at')` and nothing
 * about the due date. Restricting a done card to the day it fell due was this
 * client's own invention and disagreed with the web by every done task not
 * due today; {@link matches} is the one place that drops a done card now, and
 * it drops it either every time (`hideDone: true`) or never.
 *
 * ⚠️ A HALF THIS DEVICE CANNOT PUT CONTRIBUTES NOTHING — IT DOES NOT WIDEN.
 * With no identity the assigned half is dropped from the clause rather than
 * matched loosely; with both halves unavailable the selection is `1 = 0` and
 * the answer is an empty list with {@link MyTasks.unknown} saying why. The one
 * thing it must never do is fall back to every cached task, which is what it
 * did before this batch and what made the two clients disagree by 248 rows.
 */
export async function myTasks(
  db: Db,
  today: string,
  filter: number | null = null,
  scope: MineScope = 'all',
  narrow: MineNarrow = {},
  /** One key (with `direction`), or a whole stack — {@link MineSortStack}. */
  sort: MineSort | MineSortStack = 'when',
  group: MineGroupBy = 'date',
  direction: MineDirection = 'asc',
  /**
   * Fetch `sections`/`taskSections` even when `group !== 'section'` — a
   * caller building a bulk "move to section" picker needs the personal
   * board's sections whatever the list is grouped by right now. Defaults to
   * `false` so every caller before the desktop bulk bar pays no extra query.
   */
  includeSections = false,
  /** Fill {@link MyTasks.children}, `nested` and `promotedFrom`, and fold a sub-task whose parent is drawn under it. */
  includeSubtasks = false,
  /** Fill {@link MyTasks.fields}/`fieldValues`, which a field sort, grouping or filter reads. */
  includeFields = false,
  /** Fill {@link MyTasks.collaborators}. */
  includeCollaborators = false,
  /**
   * A space page: the board's own listed top-level cards in its sections, at
   * its `links.rank` — `BoardTaskQuery::tasks()` — instead of the reader's.
   * `filter` and `scope` are then the board's, and ignored.
   */
  space: SpaceScope | null = null,
  /** `24h`/`12h` (plan D9) — defaults to `24h`, which reproduces every existing caller's output unchanged. */
  clock: '24h' | '12h' = '24h',
  /** A space page's layout is the list — the one that promotes (`PromotedSubtasks`); the timeline passes false. Needs `includeSubtasks`. */
  list = true
): Promise<MyTasks> {
  const tenantId = space !== null ? space.tenantId : filter === null ? undefined : filter;
  // One round trip, not three: on the desktop every read is its own IPC call.
  const [stored, pending, me] = await Promise.all([storedWorkspaces(db), pendingKeys(db, tenantId), storedMe(db)]);
  const workspaces = stored.filter((one) => space === null || one.tenantId === space.tenantId);
  const unknown = space !== null ? { personal: false, assigned: false } : await unknownHalves(db, me === null ? null : me.id, tenantId);

  const where: string[] = [];
  const params: SqlValue[] = [];

  if (tenantId !== undefined) {
    where.push('t.tenant_id = ?');
    params.push(tenantId);
  }

  // `inSpace()`: listed on the board. A listed sub-task comes too, for the list
  // to promote while the filters narrow — {@link shapeMyTasks} drops it otherwise.
  // `pinned=only` is the reader's pins wherever they sit (a colleague's card too), not the plate.
  const membership = space !== null
    ? { sql: `(exists (select 1 from links l where l.tenant_id = t.tenant_id and l.task_id = t.id and l.space_id = ? and coalesce(l.is_listed, 1) = 1))`, params: [space.spaceId] }
    : narrow.pinned
      ? { sql: visibleTaskClause('t'), params: [] as SqlValue[] }
      : mineWhere(me === null ? null : me.id, scope, today, narrow.held ? 'only' : 'hide');

  where.push(membership.sql);
  params.push(...membership.params);

  // `pinned=only` (My tasks): a flag row with a pin, the reader's own — the table holds no one else's.
  if (space === null && narrow.pinned) {
    where.push('exists (select 1 from mine_flags pin where pin.tenant_id = t.tenant_id and pin.task_id = t.id and pin.pinned_at is not null)');
  }

  // `canEdit` on every card, so a phone's swipe and row writes can gate on it.
  const cards = await cardsWhereEditable(db, where.join(' and '), params, today, pending, clock);

  // ⚠️ READ UNDER `group === 'section'` OR `includeSections`. Every caller
  // before the desktop bulk bar asks for neither, and the two queries below
  // cost nothing to them.
  // A field grouping may fall back to sections — see `shapeMyTasks()`.
  const { sections, taskSections, mineLabels, personalBoard } = group === 'section' || includeSections || fieldIdOf(group) !== null
    ? await personalSections(db, tenantId, space)
    : { sections: [], taskSections: [], mineLabels: [], personalBoard: null };

  const { places, boardPlaces } = await placesOf(db, space);
  // Only the chosen board's links — the one question the space filter asks.
  // Unnarrowed, nothing reads them (every screen, the phone's too, calls this).
  let boardsOf: Record<string, number[]> | undefined;

  if (narrow.spaceId != null) {
    boardsOf = {};

    if (narrow.spaceTenantId != null) {
      // ⚠️ FIX ROUND #6 — THE EXACT TENANT, NO `spaces` SUBQUERY AT ALL. The
      // caller already named which tenant this board is in, so there is no
      // "which tenant holds raw id N" question left to ask — straight to
      // `links`, scoped to (tenant, board) together. This is also what fixes
      // the empty-workspaces regression: nothing here reads `workspaces`, so
      // a board filter picked before this device's first pull (`workspaces`
      // still empty, `tenantId` possibly `undefined`) works exactly the same
      // as any other time.
      for (const row of await db.all<{ tenant_id: number; task_id: number }>(
        `select tenant_id, task_id from links where tenant_id = ? and space_id = ? and coalesce(is_listed, 1) = 1`,
        [narrow.spaceTenantId, narrow.spaceId]
      )) {
        boardsOf[`${row.tenant_id}:${row.task_id}`] = [narrow.spaceId];
      }
    } else {
      // ⚠️ THE PRE-#6 FALLBACK — A CALLER THAT HAS NOT PASSED `spaceTenantId`
      // YET. Scoped to the reader's own tenant(s), never every tenant
      // `spaces` happens to hold: this query used to answer `tenant_id in
      // (select tenant_id from spaces where id = ?)` with no further tenant
      // filter at all, so filtering to "Board 5" pulled in ANY tenant's
      // board 5, including one this device is not even a member of (a stale
      // local row left over from a workspace the reader has since left).
      // `scopeTenantIds` is the single filtered tenant when one is chosen
      // (`tenantId`), or every tenant this device belongs to otherwise —
      // never the whole `spaces` table. Still cannot tell apart two of the
      // READER'S OWN tenants sharing the same raw id — that collision is
      // exactly what `spaceTenantId` above exists to close.
      const scopeTenantIds = tenantId !== undefined ? [tenantId] : workspaces.map((one) => one.tenantId);

      if (scopeTenantIds.length > 0) {
        const tenantPlaceholders = scopeTenantIds.map(() => '?').join(', ');

        for (const row of await db.all<{ tenant_id: number; task_id: number }>(
          // The tenant from `spaces` so `idx_links_board` (tenant first) answers it.
          `select tenant_id, task_id from links
            where tenant_id in (select tenant_id from spaces where id = ? and tenant_id in (${tenantPlaceholders})) and space_id = ? and coalesce(is_listed, 1) = 1`,
          [narrow.spaceId, ...scopeTenantIds, narrow.spaceId]
        )) {
          boardsOf[`${row.tenant_id}:${row.task_id}`] = [narrow.spaceId];
        }
      }
    }
  }

  // A board offers no space filter — `TaskSort::OPTIONS` and `SpaceFilters` on one board.
  const boards = space !== null ? [] : (await db.all<{ tenant_id: number; id: number; name: string }>('select tenant_id, id, name from spaces'))
    .map((row) => ({ tenantId: Number(row.tenant_id), id: Number(row.id), name: row.name }));
  const fields: Pick<MyTasksAround, 'fields' | 'fieldValues' | 'fieldAnswers'> = includeFields ? await mineFields(db, cards, space) : {};
  const facts = fieldFacts(fields);
  const term = searchTerm(narrow.q);
  const searchHits = term === null ? undefined : await searchHitsOf(db, cards, term);
  const tree: Pick<MyTasksAround, 'subtasks' | 'parents'> = includeSubtasks
    ? await subtasksOf(db, cards.filter((card) => matches(card, narrow, today, boardsOf, facts, searchHits)), today, pending, clock) : {};

  // A board's branches are its own: `inSpace($board)->whereNotNull('parent_task_id')`.
  if (space !== null && tree.subtasks !== undefined) {
    tree.subtasks = tree.subtasks.filter((card) => places[`${card.tenantId}:${card.id}`] !== undefined);
  }

  // ⚠️ A LISTED SUB-TASK THE LIST PROMOTES stands in its root ancestor's
  // section, unplaced — `PromotedSubtasks::sectionsOn()` and the cleared
  // `link_rank` (`SpaceController`). Whether it is drawn is {@link shapeMyTasks}'.
  const promotes = space !== null && includeSubtasks && list;
  const loose = promotes ? cards.filter((card) => card.parentTaskId !== null) : [];

  if (space !== null && loose.length > 0) {
    const roots = await rootsOf(db, space.tenantId, loose.map((card) => card.id));
    const home = new Map(taskSections.map((row) => [row.id, row.sectionId]));

    for (const card of loose) {
      delete places[`${card.tenantId}:${card.id}`];
      const root = roots.get(card.id);
      taskSections.push({ tenantId: card.tenantId, id: card.id, sectionId: root === undefined ? null : home.get(root) ?? null, isHome: false, onBoard: true });
    }
  }

  // The branches answer the search too — `SpaceFilters::keep()` counts it.
  if (term !== null && searchHits !== undefined) {
    for (const key of await searchHitsOf(db, tree.subtasks ?? [], term)) searchHits.add(key);
  }

  // The branches' own answers, read once the branches are known.
  if (includeFields && (tree.subtasks ?? []).length > 0) {
    const more = await mineFields(db, tree.subtasks ?? [], space);

    fields.fieldValues = { ...more.fieldValues, ...fields.fieldValues };
    fields.fieldAnswers = { ...more.fieldAnswers, ...fields.fieldAnswers };
  }

  const shaped = shapeMyTasks(cards, today, {
    ...tree,
    ...fields,
    places,
    boardPlaces,
    boardsOf,
    searchHits,
    boards,
    filter,
    scope,
    unknown,
    workspaces,
    narrow,
    sort,
    direction,
    group,
    sections,
    taskSections,
    mineLabels,
    personalBoard,
    ...(space !== null ? { space, promotes } : {}),
    me: me === null ? null : me.id,
    meName: me === null ? null : me.name,
    held: await depth(db, tenantId),
  });

  if (includeCollaborators) {
    shaped.collaborators = await collaboratorsOf(
      db, [...shaped.groups.flatMap((one) => one.cards), ...Object.values(shaped.children).flat()], me === null ? null : me.id
    );
  }

  return shaped;
}

/** `SpaceFilters::readSearch()`: trimmed, cut to `MAX_SEARCH` (120) characters, and nothing when empty. */
export function searchTerm(q: string | null | undefined): string | null {
  const value = (q ?? '').trim();

  return value === '' ? null : [...value].slice(0, 120).join('');
}

/**
 * Each task's top-level ancestor — `TaskTree::rootIn()`, capped at its
 * `MAX_DEPTH` (5); a ring or a chain past the cap has none.
 */
async function rootsOf(db: Db, tenantId: number, ids: number[]): Promise<Map<number, number>> {
  const rows = await db.all<{ start: number; id: number }>(
    `with recursive up(start, id, parent, depth) as (
       select id, id, parent_task_id, 0 from tasks where tenant_id = ? and id in (select value from json_each(?))
       union all
       select up.start, t.id, t.parent_task_id, up.depth + 1 from up join tasks t on t.tenant_id = ? and t.id = up.parent where up.depth < 5
     ) select start, id from up where parent is null and depth > 0`,
    [tenantId, JSON.stringify(ids), tenantId]
  );

  return new Map(rows.map((row) => [Number(row.start), Number(row.id)]));
}

/** `tenantId:id` pairs as ONE bound JSON array — {@link subtasksOf}'s shape. */
const PAIRS_IN = `(select json_extract(value, '$[0]'), json_extract(value, '$[1]') from json_each(?))`;

/**
 * Which of `cards` the search finds — `SpaceFilters::apply()`'s `title ILIKE
 * %q% OR description ILIKE %q%`, now `piju_fold` (D6): a substring of either,
 * case and accents folded, `%` and `_` literal. Folded here rather than in
 * SQLite, whose `like` folds ASCII alone ("è" would miss "È").
 */
async function searchHitsOf(db: Db, cards: Card[], term: string): Promise<Set<string>> {
  if (cards.length === 0) return new Set();

  const wanted = foldSearch(term);
  const rows = await db.all<{ tenant_id: number; id: number; title: string | null; description: string | null }>(
    `select tenant_id, id, title, description from tasks where (tenant_id, id) in ${PAIRS_IN}`,
    [JSON.stringify(cards.map((card) => [card.tenantId, card.id]))]
  );

  return new Set(rows
    .filter((row) => foldSearch(row.title ?? '').includes(wanted) || foldSearch(row.description ?? '').includes(wanted))
    .map((row) => `${row.tenant_id}:${row.id}`));
}

/**
 * {@link MyTasks.collaborators}: `TaskWireRow::collaboratorIdsFor()` on
 * `/mine` — each card's followers less its assignee and the reader, in the
 * feed's order — named as `ListHost.tsx`'s `resolveCollaborators()` names
 * them, skipping anybody this device cannot. One query for every card.
 */
async function collaboratorsOf(db: Db, cards: Card[], me: number | null): Promise<Record<string, CardPerson[]>> {
  if (cards.length === 0) return {};

  const assignee = new Map(cards.map((card) => [`${card.tenantId}:${card.id}`, card.assignedTo]));
  const rows = await db.all<{ tenant_id: number; task_id: number; id: number; name: string; initials: string }>(
    `select f.tenant_id, f.task_id, f.user_id as id, p.name, p.initials
       from followers f
       join people p on p.tenant_id = f.tenant_id and p.id = f.user_id
      where (f.tenant_id, f.task_id) in ${PAIRS_IN}
      order by f.rowid`,
    [JSON.stringify(cards.map((card) => [card.tenantId, card.id]))]
  );
  const out: Record<string, CardPerson[]> = {};

  for (const row of rows) {
    const key = `${row.tenant_id}:${row.task_id}`;
    const id = Number(row.id);

    if (id === me || id === assignee.get(key)) continue;

    (out[key] ??= []).push({ id, name: row.name, initials: row.initials });
  }

  return out;
}

/**
 * The two levels under every card the list can draw, in ONE `cardsWhere`
 * call, and the titles of the parents a sub-task on the list came out of —
 * `MyTasksController::descendantsOf()` (visible, like the page's own query)
 * and `PromotedSubtasks::parentsOf()`.
 *
 * `kept` is the list AFTER {@link matches} — a narrowed-away card (every done
 * one under `hideDone`) draws no branch, so its children are never read.
 * Each list travels as ONE bound JSON array of `[tenantId, id]` pairs, so no
 * list length can reach SQLite's bound-variable limit and a pair never
 * matches another workspace's same id.
 *
 * ponytail: `tasks.parent_task_id` has no index, so each read scans `tasks`
 * (twice for the branches: the grandchild join and the outer match). Add
 * `(tenant_id, parent_task_id)` in `store/schema.ts` if a cache ever makes
 * that scan show.
 */
async function subtasksOf(
  db: Db, kept: Card[], today: string, pending: Set<string>, clock: '24h' | '12h' = '24h'
): Promise<{ subtasks: Card[]; parents: { tenantId: number; id: number; title: string }[] }> {
  const pairs = JSON.stringify(kept.map((card) => [card.tenantId, card.id]));
  const parentPairs = JSON.stringify(kept.flatMap((card) => (card.parentTaskId === null ? [] : [[card.tenantId, card.parentTaskId]])));
  const PAIRS = `select json_extract(value, '$[0]') as tenant_id, json_extract(value, '$[1]') as id from json_each(?)`;
  const subtasks = kept.length === 0 ? [] : await cardsWhereEditable(
    db,
    `${visibleTaskClause('t')}
      and (t.tenant_id, t.parent_task_id) in (
        with c as (${PAIRS})
        select tenant_id, id from c
        union all
        select up.tenant_id, up.id from tasks up join c on up.tenant_id = c.tenant_id and up.parent_task_id = c.id
      )`,
    [pairs], today, pending, clock
  );
  const parents = parentPairs === '[]' ? [] : await db.all<{ tenant_id: number; id: number; title: string }>(
    `select t.tenant_id, t.id, t.title from tasks t where ${visibleTaskClause('t')} and (t.tenant_id, t.id) in (${PAIRS})`,
    [parentPairs]
  );

  return {
    subtasks,
    parents: parents.map((row) => ({ tenantId: Number(row.tenant_id), id: Number(row.id), title: row.title })),
  };
}

/**
 * `FieldDefinition::choicePairs()`: blanks and repeats dropped, a colour kept
 * only as `#rrggbb`. `options` is a JSON list of labels or `{label, color}`.
 */
export function choicePairs(options: string | null): MineField['choices'] {
  let decoded: unknown;

  try {
    decoded = JSON.parse(options ?? 'null');
  } catch {
    return [];
  }

  const pairs: MineField['choices'] = [];

  for (const choice of Array.isArray(decoded) ? decoded : []) {
    const object = choice !== null && typeof choice === 'object' ? choice as Record<string, unknown> : null;
    const rawLabel = object ? object.label : choice;
    const label = ['string', 'number', 'boolean'].includes(typeof rawLabel) ? String(rawLabel).trim() : '';
    const color = typeof object?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(object.color) ? object.color : null;

    if (label !== '' && !pairs.some((pair) => pair.label === label)) pairs.push({ label, color });
  }

  return pairs;
}

/**
 * {@link MyTasksAround.fields}, `fieldValues` and `fieldAnswers` — the web's
 * `$canonicalFields`, `valuesAcrossSpaces()` and `templateSiblingIds()`.
 *
 * ⚠️ THE FOLD AND THE FILTER READ DIFFERENT SETS, as on the web: the column,
 * the order and the grouping take any board's answer (a hidden board's too,
 * `space_id` 0), the filter only the boards the reader can see
 * (`templateSiblingIds()` is scoped to `Space::visibleTo()`). The reader's
 * own board's answer wins the fold, so an edit here shows as made.
 *
 * Only `cards`' answers are read — one bound JSON array of `[tenantId, id]`
 * pairs, {@link subtasksOf}'s shape; `myTasks()` asks again for the branches.
 */
async function mineFields(db: Db, cards: Card[], space: SpaceScope | null = null): Promise<Pick<MyTasksAround, 'fields' | 'fieldValues' | 'fieldAnswers'>> {
  const board = space !== null ? { tenant_id: space.tenantId, id: space.spaceId }
    : await db.get<{ tenant_id: number; id: number }>(`select tenant_id, id from spaces where id = ${PERSONAL_BOARD}`);
  // A board's columns are its own fields, templated or not — each is its own
  // key, so the fold below reads that field's answer alone.
  const definitions = board == null ? [] : (await db.all<{ id: number; name: string; type: MineField['type']; options: string | null; template_key: string | null }>(
    `select id, name, type, options, template_key from field_definitions
      where tenant_id = ? and space_id = ? and (? or (template_key is not null and template_key != ''))
      order by rank, id`,
    [board.tenant_id, board.id, space !== null ? 1 : 0]
  )).map((row) => (space !== null ? { ...row, template_key: `#${row.id}` } : row as typeof row & { template_key: string }));

  if (board == null || definitions.length === 0) return { fields: [], fieldValues: {}, fieldAnswers: {} };

  const canonical = new Map(definitions.map((row) => [row.template_key, Number(row.id)]));
  const rows = await db.all<{ tenant_id: number; task_id: number; value: string; template_key: string; hidden: number }>(
    `select v.tenant_id, v.task_id, v.value, ${space !== null ? "'#' || d.id" : 'd.template_key'} as template_key, d.space_id = 0 as hidden
       from field_values v
       join field_definitions d on d.tenant_id = v.tenant_id and d.id = v.field_id
      where (v.tenant_id, v.task_id) in (select json_extract(value, '$[0]'), json_extract(value, '$[1]') from json_each(?))
        and ${space !== null ? "'#' || d.id" : 'd.template_key'} in (select value from json_each(?)) and v.value is not null and v.value != ''
      order by d.tenant_id = ? and d.space_id = ?`,
    [JSON.stringify(cards.map((card) => [card.tenantId, card.id])), JSON.stringify([...canonical.keys()]), board.tenant_id, board.id]
  );
  const fieldValues: Record<string, Record<number, string>> = {};
  const fieldAnswers: Record<string, Record<number, string[]>> = {};

  for (const row of rows) {
    const key = `${row.tenant_id}:${row.task_id}`;
    const id = canonical.get(row.template_key) as number;

    (fieldValues[key] ??= {})[id] = row.value;

    if (Number(row.hidden) !== 1) ((fieldAnswers[key] ??= {})[id] ??= []).push(row.value);
  }

  return {
    fields: definitions.map((row) => ({ id: Number(row.id), name: row.name, type: row.type, choices: row.type === 'select' ? choicePairs(row.options) : [] })),
    fieldValues,
    fieldAnswers,
  };
}

/**
 * {@link MyTasksAround.places}: the reader's own placement wins over the
 * personal board's link, whatever its rank — `coalesce(ml.rank, sl.rank)`,
 * and `mine_links.rank` is never null. Both sets are the reader's own, so
 * small; read whole rather than per card. `boardPlaces` is the link alone —
 * a branch's order (`descendantsOf()`'s `withPlaceOn()` with no reader).
 */
async function placesOf(db: Db, space: SpaceScope | null = null): Promise<{ places: Record<string, string>; boardPlaces: Record<string, string> }> {
  // A board's place is its own `link_rank` — no reader, so no `mine_links`.
  const rows = space !== null
    ? await db.all<{ tenant_id: number; task_id: number; rank: string; placed: number }>(
      `select tenant_id, task_id, rank, 0 as placed from links
        where tenant_id = ? and space_id = ? and coalesce(is_listed, 1) = 1`,
      [space.tenantId, space.spaceId]
    )
    : await db.all<{ tenant_id: number; task_id: number; rank: string; placed: number }>(
    `select l.tenant_id, l.task_id, l.rank, 0 as placed
       from links l
       join spaces board on board.tenant_id = l.tenant_id and board.id = l.space_id
      where board.is_personal_mine = 1
     union all
     select tenant_id, task_id, rank, 1 as placed from mine_links
     order by placed`
  );
  const places: Record<string, string> = {};
  const boardPlaces: Record<string, string> = {};

  // The placements come last, so they overwrite the board's rank.
  for (const row of rows) {
    places[`${row.tenant_id}:${row.task_id}`] = row.rank ?? '';
    if (Number(row.placed) === 0) boardPlaces[`${row.tenant_id}:${row.task_id}`] = row.rank ?? '';
  }

  return { places, boardPlaces };
}

/**
 * THE reader's personal board — `TaskSpaceService::personalFor()`, the only
 * board whose sections `MineVocabulary::place()` accepts. Since the one-board
 * reconciliation (`LegacyPersonalBoards`) a reader has exactly one, in their
 * personal workspace, and it is the only space the feed marks
 * `is_personal_mine`.
 *
 * ⚠️ NOT THE WORKSPACE FILTER'S. A team workspace has no personal board of
 * the reader's, so scoping this to the chip dropped every section — a placed
 * team task lost its chip the moment its own workspace was picked.
 *
 * ponytail: a device still holding two marked boards (pulled before the
 * reconciliation) takes the lowest id — `findPersonal()`'s own `orderBy('id')`;
 * the personal tenant itself is not on the feed.
 */
const PERSONAL_BOARD = '(select min(id) from spaces where is_personal_mine = 1)';

/**
 * Section mode's own two reads, both scoped exactly like {@link PERSONAL}:
 * every real section of a personal board in scope, rank order, and which
 * section each personal-board task (`is_listed`, `parent_task_id is null`)
 * sits in. Kept out of {@link shapeMyTasks} so that function stays a plain
 * array-in, array-out rule, like every other shaping function in this file.
 */
async function personalSections(
  db: Db,
  tenantId?: number,
  /** A space page: that board's sections and links, and no reader's placement or labels. */
  space: SpaceScope | null = null
): Promise<{
  sections: MineSection[]; taskSections: MineTaskSection[]; mineLabels: MineTaskLabels[];
  personalBoard: { tenantId: number; spaceId: number } | null;
}> {
  const params: SqlValue[] = tenantId === undefined ? [] : [tenantId];
  const linkScope = tenantId === undefined ? '' : 'and l.tenant_id = ?';
  const mineScope = tenantId === undefined ? '' : 'where m.tenant_id = ?';

  const board = space !== null ? { tenant_id: space.tenantId, id: space.spaceId } : await db.get<{ tenant_id: number; id: number }>(
    `select tenant_id, id from spaces where id = ${PERSONAL_BOARD}`
  );
  const sectionRows = board == null ? [] : await storedSections(db, board.tenant_id, board.id);

  const linkRows = await db.all<{ tenant_id: number; task_id: number; section_id: number | null; is_home: number | null }>(
    `select l.tenant_id, l.task_id, l.section_id, l.is_home
       from links l
       join tasks t on t.tenant_id = l.tenant_id and t.id = l.task_id
       join spaces board on board.tenant_id = l.tenant_id and board.id = l.space_id
      where ${space !== null ? 'coalesce(l.is_listed, 1) = 1 and l.tenant_id = ? and l.space_id = ?' : 'l.is_listed = 1 and board.is_personal_mine = 1'}
        and t.parent_task_id is null
        ${space !== null ? '' : linkScope}`,
    space !== null ? [space.tenantId, space.spaceId] : params
  );

  // ⚠️ THE READER'S PLACEMENT WINS, THEN THE BOARD'S SECTION — the web's
  // `Task::scopeWithPlaceOn()` (`CASE WHEN ml.id IS NOT NULL THEN
  // ml.mine_section_id ELSE <space_links section> END`). A placement on a
  // task that is not on a personal board adds a row of its own.
  const placed = space !== null ? [] : await db.all<{ tenant_id: number; task_id: number; section_id: number | null }>(
    `select m.tenant_id, m.task_id, m.section_id from mine_links m ${mineScope}`,
    params
  );

  const labelRows = space !== null ? [] : await db.all<{ tenant_id: number; task_id: number; id: number; name: string; color: string | null }>(
    `select m.tenant_id, m.task_id, l.id, l.name, l.color
       from mine_label_task m
       join labels l on l.id = m.label_id
       join spaces board on board.tenant_id = l.tenant_id and board.id = l.space_id
      where board.is_personal_mine = 1 ${tenantId === undefined ? '' : 'and m.tenant_id = ?'}
      order by l.name, l.id`,
    params
  );

  const taskSections = new Map<string, MineTaskSection>();

  for (const row of linkRows) {
    taskSections.set(`${row.tenant_id}:${row.task_id}`, {
      tenantId: Number(row.tenant_id),
      id: Number(row.task_id),
      sectionId: row.section_id === null ? null : Number(row.section_id),
      isHome: Number(row.is_home) === 1,
      onBoard: true,
    });
  }

  for (const row of placed) {
    const key = `${row.tenant_id}:${row.task_id}`;
    const sectionId = row.section_id === null ? null : Number(row.section_id);
    const held = taskSections.get(key);

    taskSections.set(key, held
      ? { ...held, sectionId }
      : { tenantId: Number(row.tenant_id), id: Number(row.task_id), sectionId, isHome: false, onBoard: false });
  }

  const mineLabels = new Map<string, MineTaskLabels>();

  for (const row of labelRows) {
    const key = `${row.tenant_id}:${row.task_id}`;
    const held = mineLabels.get(key) ?? { tenantId: Number(row.tenant_id), id: Number(row.task_id), labels: [] };

    held.labels.push({ id: Number(row.id), name: row.name, color: row.color });
    mineLabels.set(key, held);
  }

  return {
    sections: sectionRows.map((row) => ({
      tenantId: Number(row.tenant_id), id: Number(row.id), name: row.name, isDone: Number(row.is_done_section) === 1,
      wipLimit: row.wip_limit == null ? null : Number(row.wip_limit), color: row.color ?? null, description: row.description ?? null,
    })),
    taskSections: [...taskSections.values()],
    mineLabels: [...mineLabels.values()],
    personalBoard: board == null ? null : { tenantId: Number(board.tenant_id), spaceId: Number(board.id) },
  };
}

/**
 * Which tasks are the reader's: on their personal board, or assigned to them
 * on a board they can still see. Home's Today card reads the same answer.
 */
export function mineWhere(
  me: number | null,
  scope: MineScope = 'all',
  /** The reader's day: a snooze ending today is already back. The device's, unless the caller holds a better one. */
  today: string = deviceClock().today(),
  /** `hide` the tasks the reader snoozed or parked (`Task::scopeNotHeldBy`), `only` them (`held=only`), or `show` both. */
  held: 'hide' | 'only' | 'show' = 'hide'
): { sql: string; params: SqlValue[] } {
  const halves: string[] = [];
  const params: SqlValue[] = [];

  if (scope !== 'assigned') {
    halves.push(PERSONAL);
  }

  // ⚠️ DROPPED RATHER THAN WIDENED WHEN NOBODY HAS NAMED THE READER. The
  // tempting repair for a missing id is a clause that is always true, and
  // inside an OR that draws every cached task — the bug this batch removed,
  // reintroduced by the branch that was supposed to handle its absence.
  //
  // ⚠️ AND IT CARRIES A VISIBILITY CLAUSE, WHICH THE SERVER'S ARM HAS AS
  // `Task::visibleTo()`. `MyTaskQuery`'s docblock says why: an assignment
  // outlives the membership that allowed it, and this list must not keep
  // showing a task on a board somebody was removed from. The feed says so
  // with `tombstones.space`, which drops the board and its links and KEEPS
  // the task — a card can live on several boards — so without this the row
  // stayed, drawn with no board name under it. The clause is the one
  // `homeApprovals()`, `homeMentions()` and `homeFiles()` already use; the
  // personal half needs none, because its `exists` over `links` is stricter.
  if (scope !== 'personal' && me !== null) {
    halves.push(`(t.assigned_to = ? and ${visibleTaskClause('t')})`);
    params.push(me);
  }

  if (halves.length === 0) {
    return { sql: '1 = 0', params };
  }

  if (held === 'show') {
    return { sql: `(${halves.join(' or ')})`, params };
  }

  const hold = notHeldWhere('t', today, held === 'only');

  return { sql: `(${halves.join(' or ')}) and ${hold.sql}`, params: [...params, ...hold.params] };
}

/** What `shapeMyTasks` needs that is not a card. */
export interface MyTasksAround {
  filter: number | null;
  workspaces: StoredWorkspace[];
  /** How many writes are still queued — a phone number; the web passes 0. */
  held: number;
  /** Which question was asked. `all` where a caller has only ever asked one. */
  scope?: MineScope;
  /**
   * What the caller could not be told.
   *
   * ⚠️ OPTIONAL, AND THE DEFAULT IS "KNOWN BOTH WAYS", because the web's
   * caller reads Postgres through `MyTaskQuery` and is never in the dark about
   * either half — the phone is the only client that can be.
   */
  unknown?: MineUnknown;
  /** Absent narrows nothing, which is what the web passes. */
  narrow?: MineNarrow;
  /** Absent is `'when'`, which is what every caller had before. A stack is
   * asked in sequence — {@link MineSortStack}; an empty one is manual order. */
  sort?: MineSort | MineSortStack;
  /**
   * The reader's place per task, keyed `tenantId:id` — `mine_links.rank`,
   * else the personal board's `links.rank` (`MyTaskQuery::placeSql()`'s
   * coalesce). A task absent here is unplaced and goes last. Absent: none
   * placed, and ties fall to the id.
   */
  places?: Record<string, string>;
  /**
   * The personal board's link rank alone, keyed as {@link places} — what a
   * branch is ordered by (`MyTasksController::descendantsOf()`'s
   * `withPlaceOn($personalSpaceId)`, no reader, so no `mine_links`). Absent:
   * {@link places}.
   */
  boardPlaces?: Record<string, string>;
  /** Absent is `'asc'` — every caller before this batch. Read only when
   * {@link sort} is a single key; a stack carries its own. */
  direction?: MineDirection;
  /** Absent is "this caller has no identity to offer" — the web's case. */
  me?: number | null;
  /** {@link MyTasks.meName} — absent alongside {@link me}. */
  meName?: string | null;
  /** Absent is `'date'` — every caller before this batch. */
  group?: MineGroupBy;
  /**
   * Section mode's own material — {@link myTasks}'s `personalSections()`.
   * Absent or empty when `group !== 'section'`, including on the web, which
   * has never called this with a database.
   */
  sections?: MineSection[];
  /** See {@link MineTaskSection}. A task absent here was never on a
   * personal board and falls into "Assigned to me" instead. */
  taskSections?: MineTaskSection[];
  /** See {@link MineTaskLabels}. Absent draws no personal chips. */
  mineLabels?: MineTaskLabels[];
  /** {@link MyTasks.personalBoard}. */
  personalBoard?: { tenantId: number; spaceId: number } | null;
  /** {@link MyTasks.space}. */
  space?: SpaceScope;
  /** A space page's list: a listed sub-task a filter finds may stand as a row — {@link shapeMyTasks}. */
  promotes?: boolean;
  /**
   * Every card one or two levels under a candidate card. Absent: no tree at
   * all — no children, and a sub-task whose parent is drawn stays a row of
   * its own (the phone's list).
   */
  subtasks?: Card[];
  /** The titles {@link MyTasks.promotedFrom} names. */
  parents?: { tenantId: number; id: number; title: string }[];
  /**
   * Every board each task is listed on, keyed `tenantId:id` — the space
   * filter is "on that board", not "homed there" (`SpaceFilters`' `exists`
   * over `space_links`). Absent: the home board only.
   */
  boardsOf?: Record<string, number[]>;
  /** The space filter's choices: every board this device holds (`Space::visibleTo()`). Absent: the cards' own. */
  boards?: MineOffer['spaces'];
  /** {@link MyTasks.fields}. Absent: no field column, and a field key sorts, groups and filters by nothing. */
  fields?: MineField[];
  /** {@link MyTasks.fieldValues} — what the column, the order and the grouping read. */
  fieldValues?: Record<string, Record<number, string>>;
  /** The cards the search finds, keyed `tenantId:id` — `searchHitsOf()`. Absent: the search narrows nothing. */
  searchHits?: Set<string>;
  /** Each task's answers the FILTER reads — every visible board's, unfolded; see `mineFields()`. */
  fieldAnswers?: Record<string, Record<number, string[]>>;
}

/** The field half of {@link MyTasksAround}, as the sort, grouping and filter read it. */
interface FieldFacts {
  types: Map<number, MineField['type']>;
  values: Record<string, Record<number, string>>;
  answers: Record<string, Record<number, string[]>>;
}

function fieldFacts(around: Pick<MyTasksAround, 'fields' | 'fieldValues' | 'fieldAnswers'>): FieldFacts {
  return {
    types: new Map((around.fields ?? []).map((field) => [field.id, field.type])),
    values: around.fieldValues ?? {},
    answers: around.fieldAnswers ?? {},
  };
}

/** A card's folded answer to one field, or null — `TaskSort::fieldValueOf()`. */
function fieldValueOf(card: Card, fieldId: number, facts: FieldFacts): string | null {
  const value = facts.values[`${card.tenantId}:${card.id}`]?.[fieldId];

  return value !== undefined && value.trim() !== '' ? value : null;
}

/**
 * Two answers to one field, by its type — `TaskSort::compareField()` and
 * `TaskGrouping::byField()`: a number by value, a checkbox checked first,
 * anything else case-folded (a date is `Y-m-d`, so that is its order too).
 */
function compareAnswers(type: MineField['type'] | undefined, a: string, b: string): number {
  if (type === 'number') return Math.sign((parseFloat(a) || 0) - (parseFloat(b) || 0));
  if (type === 'checkbox') return (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0);

  // ponytail: `toLowerCase()`, not `TextFold::fold()` (PostgreSQL `lower()`) —
  // core has no port of it. They differ on U+0130 İ, a final sigma and a few
  // codepoints newer than the cluster's tables; port TextFold if one bites.

  const x = a.toLowerCase();
  const y = b.toLowerCase();

  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * The custom-field trio — `SpaceFilters::applyField()` over
 * {@link FieldFacts.answers}. A field that is not one of the list's, or a trio
 * with nothing asked of it, narrows nothing (`readField()` drops it).
 */
function fieldMatches(card: Card, narrow: MineNarrow, facts: FieldFacts): boolean {
  const id = narrow.fieldId;
  const type = id == null ? undefined : facts.types.get(id);
  const wanted = Array.from((narrow.fieldValue ?? '').trim()).slice(0, 190).join('');

  if (id == null || type === undefined || (narrow.fieldOp == null && wanted === '')) return true;

  const answers = facts.answers[`${card.tenantId}:${card.id}`]?.[id] ?? [];

  if (narrow.fieldOp === 'none') return answers.length === 0;
  if (narrow.fieldOp === 'set') return answers.length > 0;

  return type === 'text'
    ? answers.some((answer) => answer.toLowerCase().includes(wanted.toLowerCase()))
    : answers.includes(wanted);
}

/**
 * The grouped list, over cards that came from anywhere.
 *
 * ⚠️ THE GROUPING IS THE PRODUCT'S RULE, NOT THE PHONE'S. Which bucket a card
 * falls in, what the buckets are called, the order they are read in and the
 * fact that a completed task is drawn only under Today — all of that decides
 * what a person sees on both clients, and none of it needs a database. The
 * query does. See piju:dev-docs/2026-09-05-pijuapp-react-frontend.md §16.
 */
/**
 * `TaskDateWindow::apply()` over one local day: the deadline looks forward
 * from today, a stamp looks back. `week`/`month` are 7/30 days counting
 * today — `0 <= away < 7` is also `groupOf`'s "This week".
 *
 * ponytail: a stamp's day is the DEVICE's zone (`localMoment`), where the
 * server asks `HostClock` for the reader's; they differ only for a reader
 * whose device and account zones disagree.
 */
function inWindow(day: string | null, window: string, today: string, future: boolean): boolean {
  if (window === 'none') return day === null;
  if (day === null) return false;
  if (window === 'set') return true;
  if (window === 'overdue') return day < today;

  const away = future ? daysBetween(today, day) : daysBetween(day, today);

  return window === 'today' ? away === 0 : away >= 0 && away < (window === 'week' ? 7 : 30);
}

/** Whether a card survives everything the reader has narrowed by. */
function matches(card: Card, narrow: MineNarrow, today: string, boardsOf?: Record<string, number[]>, fields?: FieldFacts, searchHits?: Set<string>): boolean {
  if (searchHits !== undefined && !searchHits.has(`${card.tenantId}:${card.id}`)) {
    return false;
  }

  if (fields !== undefined && !fieldMatches(card, narrow, fields)) {
    return false;
  }

  // ⚠️ ONLY `true` DROPS A DONE CARD HERE. Absent/false leaves every done
  // card in `kept` — `hideDone`'s own docblock.
  if (narrow.hideDone && card.done && !(narrow.hideDone === 'default' && narrow.keptDone?.includes(`${card.tenantId}:${card.id}`))) {
    return false;
  }

  if (narrow.due != null && !inWindow(card.dueDate, narrow.due, today, true)) {
    return false;
  }

  if (narrow.modified != null && !inWindow(localMoment(card.updatedAt ?? null)?.day ?? null, narrow.modified, today, false)) {
    return false;
  }

  if (narrow.completed != null && !inWindow(localMoment(card.completedAt)?.day ?? null, narrow.completed, today, false)) {
    return false;
  }

  if (narrow.created != null && !inWindow(localMoment(card.createdAt ?? null)?.day ?? null, narrow.created, today, false)) {
    return false;
  }

  if (narrow.creatorId != null && (card.createdBy ?? null) !== (narrow.creatorId === UNASSIGNED ? null : narrow.creatorId)) {
    return false;
  }

  if (narrow.priority != null && card.priority !== narrow.priority) {
    return false;
  }

  if (narrow.kind != null && card.type !== narrow.kind) {
    return false;
  }

  // ⚠️ WITH `boardsOf`, ONLY ITS LISTED LINKS — no home-board fallback: a card
  // unlisted on its own board is not "on that board" (`SpaceFilters`' `exists`
  // over `space_links` with `is_listed`).
  //
  // ⚠️ FIX ROUND #6 — THE `boardsOf === undefined` FALLBACK COMPARES THE
  // TENANT TOO, when the narrow names one. That branch answers for a caller
  // that passed `narrow.spaceId` but no `boardsOf` map at all (a filter
  // applied outside `myTasks()`'s own build, over cards it already holds) —
  // `[card.spaceId]` alone said nothing about WHICH tenant's board 5 this
  // card sits on, which is the same collision `boardsOf`'s own construction
  // above just closed; a card whose own tenant disagrees with `spaceTenantId`
  // must not survive here either.
  if (narrow.spaceId != null) {
    const ownTenantBoard = narrow.spaceTenantId == null || card.tenantId === narrow.spaceTenantId;
    const listedOn = boardsOf === undefined
      ? (ownTenantBoard ? [card.spaceId] : [])
      : boardsOf[`${card.tenantId}:${card.id}`] ?? [];

    if (!listedOn.includes(narrow.spaceId)) {
      return false;
    }
  }

  if (narrow.labelId != null && (narrow.labelId === UNASSIGNED
    ? card.labels.length > 0
    : !card.labels.some((label) => label.id === narrow.labelId))) {
    return false;
  }

  if (narrow.notAssigneeId != null && (card.assignedTo === null || card.assignedTo === narrow.notAssigneeId)) {
    return false;
  }

  if (narrow.assigneeId != null) {
    // ⚠️ `UNASSIGNED` IS A QUESTION `null` CANNOT SPELL — "only the ones nobody
    // is holding", which `view/search.ts` needed for the same reason. `null`
    // here is "do not narrow by who".
    return narrow.assigneeId === UNASSIGNED
      ? card.assignedTo === null
      : card.assignedTo === narrow.assigneeId;
  }

  return true;
}

/**
 * How many narrowings a reader has turned on, for the button.
 *
 * ⚠️ NEVER THE WORKSPACE OR THE SCOPE — `MineScreen::filtersClearHref`'s own
 * behaviour (~1420-1508): clearing narrows the FILTERS only, and leaves the
 * chip row, the scope, the sort and the group exactly where the reader put
 * them. A count that included them would put a number on the button for
 * somebody who has only ever picked a workspace chip, and Clear would then
 * undo a choice it says nothing about.
 */
/** `SpaceFilters::narrows()`: a filter counted, or a search. */
export function narrows(narrow: MineNarrow, columns?: readonly MineField[]): boolean {
  return countNarrowed(narrow, columns) > 0 || searchTerm(narrow.q) !== null;
}

/**
 * The list's default (`SpaceController`/`MyTasksController` pass
 * `hideDoneByDefault` for `view=list`): completed tasks hidden unless the reader
 * said `hideDone: false`, or a `completed` window asks for done tasks.
 */
export function withListDefault(narrow: MineNarrow = {}, keptDone: readonly string[] = []): MineNarrow {
  return narrow.hideDone === false || narrow.completed != null ? narrow
    // `keptDone` only under the default: the reader's own "hide" spares nothing, as `done=hide` on the web.
    : { ...narrow, hideDone: 'default', ...(narrow.hideDone == null && keptDone.length > 0 ? { keptDone } : {}) };
}

export function countNarrowed(narrow: MineNarrow, columns?: readonly MineField[]): number {
  const fields = [
    narrow.priority, narrow.kind, narrow.labelId, narrow.assigneeId, narrow.notAssigneeId, narrow.creatorId, narrow.spaceId, narrow.due, narrow.created, narrow.modified, narrow.completed,
  ];
  // The field and what is asked of it count ONCE — `SpaceFilters::set()` —
  // and only while it is still one of the columns (`readField()` drops it).
  const field = narrow.fieldId != null && (narrow.fieldOp != null || (narrow.fieldValue ?? '').trim() !== '')
    && (columns === undefined || columns.some((one) => one.id === narrow.fieldId));

  return fields.filter((one) => one != null).length + (narrow.hideDone === true ? 1 : 0) + (narrow.pinned ? 1 : 0) + (narrow.held ? 1 : 0) + (field ? 1 : 0);
}

/**
 * `TextFold::fold()` then `strcmp()` — how every text key on the web is
 * ordered. ⚠️ NOT `localeCompare`: that breaks a tie the PHP keeps ("Alpha"
 * and "alpha" are one key there, and the next entry decides), which
 * `fixtures/mine-vocabulary.json` caught. ponytail: `toLowerCase()` misses
 * `TextFold`'s İ/Σ special cases; port them if a title needs them.
 */
const fold = (text: string): string => text.trim().toLowerCase();
const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const compareFolded = (a: string, b: string): number => byCodeUnit(fold(a), fold(b));

/** The alphabetically-first label a card wears, case-folded — `TaskSort::
 * labelKey`'s own rule, not the leftmost chip. Null when the card carries
 * none. */
function firstLabel(card: Card): { id: number; name: string } | null {
  if (card.labels.length === 0) return null;

  return card.labels.slice().sort((a, b) => compareFolded(a.name, b.name))[0];
}

/** Only ever called on a card that HAS one — see {@link nullnessOf}. */
function firstLabelName(card: Card): string {
  return firstLabel(card)?.name ?? '';
}

/**
 * Which cards have no answer for a sort, when it has an answer to be
 * missing. `title` and `priority` do not: a title is required on write, and a
 * local card's priority is always one of the four real values.
 *
 * ⚠️ SPLIT OUT OF THE COMPARATOR ON PURPOSE. `TaskSort`'s own docblock is the
 * rule: "NO ANSWER GOES LAST IN BOTH DIRECTIONS" — undated work is not "far
 * away" and reversing an order must not float it to the top. A comparator
 * that encoded "no answer" as a sentinel value (`'￿'`, `9999-12-31`) and
 * then had its SIGN flipped for `desc` would float every unanswered row to
 * the front — which is the exact bug a first pass at this function had.
 * {@link orderBy} asks this BEFORE it asks the comparator, and only flips the
 * comparator's own sign when both cards have a real answer.
 */
function nullnessOf(sort: MineSort, facts: FieldFacts): ((card: Card) => boolean) | undefined {
  const fieldId = fieldIdOf(sort);

  if (fieldId !== null) return (card) => fieldValueOf(card, fieldId, facts) === null;
  if (sort === 'when') return (card) => card.dueDate === null;
  if (sort === 'assignee') return (card) => card.assignedTo === null;
  if (sort === 'creator') return (card) => (card.creator ?? null) === null;
  if (sort === 'created') return (card) => (card.createdAt ?? null) === null;
  if (sort === 'label') return (card) => card.labels.length === 0;
  if (sort === 'space') return (card) => card.spaceName === null;
  if (sort === 'workspace') return (card) => card.workspaceName === null;
  if (sort === 'completed') return (card) => card.completedAt === null;
  if (sort === 'modified') return (card) => (card.updatedAt ?? null) === null;

  return undefined;
}

/**
 * The NATURAL comparator for one sort — called only between two cards that
 * both have an answer, per {@link nullnessOf}. "Natural" is `TaskSort::
 * ARIA_SORT`'s own word: ascending priority is urgent-first because urgent is
 * what the order is FOR, and ascending deadline is soonest-first — the
 * opposite arithmetic on the same word, which is why each key states its own
 * comparator rather than one generic `localeCompare`.
 */
function baseCompare(sort: MineSort, facts: FieldFacts): (a: Card, b: Card) => number {
  const fieldId = fieldIdOf(sort);

  if (fieldId !== null) {
    const type = facts.types.get(fieldId);

    return (a, b) => compareAnswers(type, fieldValueOf(a, fieldId, facts) ?? '', fieldValueOf(b, fieldId, facts) ?? '');
  }

  if (sort === 'title') {
    return (a, b) => compareFolded(a.title, b.title);
  }

  if (sort === 'priority') {
    // Strongest first, which is PRIORITY_ORDER reversed — its own comment says so.
    return (a, b) => (PRIORITY_ORDER[b.priority] ?? 0) - (PRIORITY_ORDER[a.priority] ?? 0);
  }

  if (sort === 'assignee') {
    return (a, b) => compareFolded(a.assignee?.name ?? '', b.assignee?.name ?? '');
  }

  if (sort === 'creator') {
    return (a, b) => compareFolded(a.creator?.name ?? '', b.creator?.name ?? '');
  }

  if (sort === 'label') {
    return (a, b) => compareFolded(firstLabelName(a), firstLabelName(b));
  }

  if (sort === 'space') {
    return (a, b) => compareFolded(a.spaceName ?? '', b.spaceName ?? '');
  }

  if (sort === 'workspace') {
    return (a, b) => compareFolded(a.workspaceName ?? '', b.workspaceName ?? '');
  }

  if (sort === 'created') {
    // Newest raised first under `asc` — `TaskSort::ARIA_SORT`'s `CREATED`.
    return (a, b) => byCodeUnit(b.createdAt ?? '', a.createdAt ?? '');
  }

  if (sort === 'completed') {
    // Newest finished first is the natural direction — the same inversion
    // `TaskSort::ARIA_SORT` states for every timestamp key.
    return (a, b) => byCodeUnit(b.completedAt ?? '', a.completedAt ?? '');
  }

  if (sort === 'modified') {
    // Newest edited first under `asc`, `completed`'s own inversion —
    // `TaskSort::ARIA_SORT`'s `MODIFIED` entry states the same reading.
    return (a, b) => byCodeUnit(b.updatedAt ?? '', a.updatedAt ?? '');
  }

  if (sort === 'when') {
    // ⚠️ THE DATE ONLY — `TaskSort::compareDue`'s own shape (`dueKey` is
    // the first ten characters): the time is not a sort key on the web.
    return (a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '');
  }

  return byWhen;
}

/** How two cards compare — {@link orderBy}'s answer, handed to every grouping. */
type CardOrder = (a: Card, b: Card) => number;

/**
 * The comparator for a stack of sorts — `TaskSort::compare()`'s own chain:
 * each entry in turn, the first that tells two cards apart decides, and a
 * card with no answer for an entry goes after one that has it in BOTH
 * directions ({@link nullnessOf}). Two cards with no answer both are a tie on
 * that entry and the next one is asked.
 *
 * ⚠️ THEN THE WEB'S OWN TIE-BREAKS, NEVER REVERSED: the deadline (date only,
 * undated last) when the stack did not name it, then the reader's place
 * (`MyTaskQuery::placeSql()`: {@link MyTasksAround.places}, unplaced last,
 * `compareRanks`), then the id. An EMPTY stack is manual order — place, then
 * id, with no deadline (`MyTaskQuery::orderTerms()`'s `isManual()` gate).
 */
function orderBy(sorts: MineSortStack, places: Record<string, string>, facts: FieldFacts): CardOrder {
  const steps = sorts.map((entry) => ({
    compare: baseCompare(entry.key, facts),
    nullness: nullnessOf(entry.key, facts),
    flip: entry.direction === 'desc' ? -1 : 1,
  }));

  if (sorts.length > 0 && !sorts.some((entry) => entry.key === 'when')) {
    steps.push({ compare: baseCompare('when', facts), nullness: nullnessOf('when', facts), flip: 1 });
  }

  return (a, b) => {
    for (const step of steps) {
      if (step.nullness) {
        const aMissing = step.nullness(a);
        const bMissing = step.nullness(b);

        if (aMissing !== bMissing) return aMissing ? 1 : -1;
        if (aMissing) continue;
      }

      const answer = step.flip * step.compare(a, b);

      if (answer !== 0) return answer;
    }

    const aPlace = places[`${a.tenantId}:${a.id}`];
    const bPlace = places[`${b.tenantId}:${b.id}`];

    if ((aPlace === undefined) !== (bPlace === undefined)) return aPlace === undefined ? 1 : -1;

    return compareRanks(aPlace, bPlace) || a.id - b.id;
  };
}

/**
 * What a picker can offer, read off the work itself.
 *
 * ⚠️ FROM THE CARDS BEFORE NARROWING, so turning a filter off is always
 * reachable. Offering only what survives the current narrowing is how a picker
 * strands somebody on a choice they cannot undo from inside it.
 *
 * ⚠️ AND THE LABELS ARE ONE BOARD'S OR NONE — see {@link MineNarrow.labelId}.
 */
function offersFrom(cards: Card[], narrow: MineNarrow, boards?: MineOffer['spaces']): MineOffer {
  const spaces = new Map<string, { tenantId: number; id: number; name: string }>();
  const people = new Map<number, { id: number; name: string; initials: string }>();
  const creators = new Map<number, { id: number; name: string; initials: string }>();
  const labels = new Map<number, { id: number; name: string; color: string | null }>();
  const priorities = new Set<string>();

  for (const card of cards) {
    priorities.add(card.priority);

    if (card.spaceName !== null) {
      spaces.set(`${card.tenantId}:${card.spaceId}`, {
        tenantId: card.tenantId, id: card.spaceId, name: card.spaceName,
      });
    }

    if (card.assignee !== null) {
      people.set(card.assignee.id, card.assignee);
    }

    if (card.creator) {
      creators.set(card.creator.id, card.creator);
    }

    // Fix round #6: the tenant too, when the narrow names one — the same
    // collision `matches()` closes above, here for which board's labels get
    // offered rather than which cards survive.
    if (narrow.spaceId != null && card.spaceId === narrow.spaceId && (narrow.spaceTenantId == null || card.tenantId === narrow.spaceTenantId)) {
      for (const label of card.labels) {
        labels.set(label.id, label);
      }
    }
  }

  return {
    spaces: (boards ?? [...spaces.values()]).slice().sort((a, b) => a.name.localeCompare(b.name)),
    labels: [...labels.values()].sort((a, b) => a.name.localeCompare(b.name)),
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)),
    creators: [...creators.values()].sort((a, b) => a.name.localeCompare(b.name)),
    priorities: [...priorities].sort((a, b) => (PRIORITY_ORDER[b] ?? 0) - (PRIORITY_ORDER[a] ?? 0)),
  };
}

/** English placeholders — a screen re-localizes them, same as {@link LABELS}. */
const NO_SECTION_LABEL = 'No section';
const ASSIGNED_TO_ME_LABEL = 'Assigned to me';

/** The `'date'` grouping — the original body of {@link shapeMyTasks}, unchanged. */
function dateGroupsOf(drawn: Card[], today: string, order: CardOrder): Group[] {
  const grouped = new Map<GroupKey, Card[]>();

  for (const card of drawn) {
    const key = groupOf(card, today);

    grouped.set(key, [...(grouped.get(key) ?? []), card]);
  }

  const groups: Group[] = [];

  for (const key of ORDER) {
    const held = grouped.get(key);

    if (held && held.length > 0) {
      groups.push({ key, label: LABELS[key], cards: held.slice().sort(order) });
    }
  }

  return groups;
}

/** English placeholders for the four card-derived groupings below — a
 * screen re-localizes them, same as {@link LABELS} and {@link
 * NO_SECTION_LABEL}. */
const PRIORITY_GROUP_LABELS: Record<string, string> = { urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low' };
const PRIORITY_GROUP_ORDER = ['urgent', 'high', 'medium', 'low'];
const UNASSIGNED_GROUP_LABEL = 'Unassigned';
const NO_LABEL_GROUP_LABEL = 'No label';
const NO_SPACE_GROUP_LABEL = 'No space';

/** The `'priority'` grouping — strongest first, `TaskGrouping::PRIORITY_ORDER`. */
function priorityGroupsOf(drawn: Card[], order: CardOrder): Group[] {
  const byPriority = new Map<string, Card[]>();

  for (const card of drawn) {
    byPriority.set(card.priority, [...(byPriority.get(card.priority) ?? []), card]);
  }

  const groups: Group[] = [];

  for (const key of PRIORITY_GROUP_ORDER) {
    const held = byPriority.get(key);

    if (held && held.length > 0) {
      groups.push({ key: `priority:${key}` as GroupKey, label: PRIORITY_GROUP_LABELS[key] ?? key, cards: held.slice().sort(order) });
    }
  }

  return groups;
}

/**
 * Buckets named off the data, folded A→Z, nameless last — `TaskGrouping::
 * byName`'s own rule (`TaskGrouping::byPerson`/`byLabel`/`bySpace` all
 * delegate to it), shared by the three groupings below.
 *
 * ⚠️ KEYED BY THE FOLDED NAME, NEVER BY AN ID. Two boards may each answer
 * "who is this on" with a different row that happens to be called the same
 * thing, and the web merges them under one heading rather than drawing two
 * — the same reason a department's own name, not its id, is the key. And a
 * card whose id resolved to no name (an assignee who left, a board this
 * device has not synced) is nameless, not a bucket of its own: two
 * different "unassigned" headings is the bug this exists to prevent.
 */
function nameGroupsOf(
  drawn: Card[],
  order: CardOrder,
  prefix: string,
  nameOf: (card: Card) => string | null,
  noneLabel: string,
): Group[] {
  const buckets = new Map<string, { label: string; cards: Card[] }>();
  const nameless: Card[] = [];

  for (const card of drawn) {
    const name = nameOf(card);

    if (name === null) {
      nameless.push(card);
      continue;
    }

    const key = fold(name);
    const bucket = buckets.get(key) ?? { label: name, cards: [] };

    bucket.cards.push(card);
    buckets.set(key, bucket);
  }

  const keys = [...buckets.keys()].sort(byCodeUnit);

  const groups: Group[] = keys.map((key) => ({
    key: `${prefix}:${key}` as GroupKey,
    label: buckets.get(key)!.label,
    cards: buckets.get(key)!.cards.slice().sort(order),
  }));

  if (nameless.length > 0) {
    groups.push({ key: `${prefix}:none` as GroupKey, label: noneLabel, cards: nameless.slice().sort(order) });
  }

  return groups;
}

/** A→Z by name, unassigned last — `TaskGrouping::ASSIGNEE`'s own rule. */
function assigneeGroupsOf(drawn: Card[], order: CardOrder): Group[] {
  return nameGroupsOf(drawn, order, 'assignee', (card) => card.assignee?.name ?? null, UNASSIGNED_GROUP_LABEL);
}

/** A→Z by who raised it, raised-by-nobody last — `TaskGrouping::CREATOR`. */
function creatorGroupsOf(drawn: Card[], order: CardOrder): Group[] {
  return nameGroupsOf(drawn, order, 'creator', (card) => card.creator?.name ?? null, NO_CREATOR_GROUP_LABEL);
}

/**
 * The web's `'due'` grouping — `DueBucket::for()`: overdue, today, the next
 * seven days (today+7 included), later, undated. Not {@link groupOf}, whose
 * Tomorrow and six-day week are this screen's own `'date'`.
 */
function dueGroupsOf(drawn: Card[], today: string, order: CardOrder): Group[] {
  return bucketGroupsOf(drawn, order, 'due', DUE_GROUP_ORDER, DUE_GROUP_LABELS, (card) => {
    if (!card.dueDate) return 'undated';

    const away = daysBetween(today, card.dueDate);

    return away < 0 ? 'overdue' : away === 0 ? 'today' : away <= 7 ? 'soon' : 'later';
  });
}

/** English placeholders for {@link dueGroupsOf} — `TaskGrouping::DUE_NAMES`' words; a screen re-localizes them. */
const DUE_GROUP_LABELS: Record<string, string> = {
  overdue: 'Overdue', today: 'Today', soon: 'Next 7 days', later: 'Later', undated: 'No due date',
};
const DUE_GROUP_ORDER = ['overdue', 'today', 'soon', 'later', 'undated'];
const NO_CREATOR_GROUP_LABEL = 'Unknown';

/** Buckets in a fixed order, empty ones skipped — `TaskGrouping::inOrder()`. Keys are `<prefix>:<bucket>`. */
function bucketGroupsOf(
  drawn: Card[], order: CardOrder, prefix: string, keys: readonly string[], labels: Record<string, string>, bucketOf: (card: Card) => string,
): Group[] {
  const buckets = new Map<string, Card[]>();

  for (const card of drawn) {
    const key = bucketOf(card);

    buckets.set(key, [...(buckets.get(key) ?? []), card]);
  }

  return keys.filter((key) => (buckets.get(key)?.length ?? 0) > 0).map((key) => ({
    key: `${prefix}:${key}` as GroupKey,
    label: labels[key] ?? key,
    cards: (buckets.get(key) as Card[]).slice().sort(order),
  }));
}

/** A→Z by the alphabetically-first label, unlabelled last — {@link firstLabel}'s own rule. */
function labelGroupsOf(drawn: Card[], order: CardOrder): Group[] {
  return nameGroupsOf(drawn, order, 'label', (card) => firstLabel(card)?.name ?? null, NO_LABEL_GROUP_LABEL);
}

/** A→Z by board name, no-space last — a card whose space has not synced yet. */
function spaceGroupsOf(drawn: Card[], order: CardOrder): Group[] {
  return nameGroupsOf(drawn, order, 'space', (card) => card.spaceName, NO_SPACE_GROUP_LABEL);
}

/** English placeholders for the completed grouping — `TaskGrouping::
 * PAST_NAMES`'s own words (`window_today`/`group_yesterday`/
 * `window_last_week`/`window_last_month`/`group_older`/`window_unfinished`).
 * A screen re-localizes them, same as {@link LABELS}. */
const COMPLETED_GROUP_LABELS: Record<string, string> = {
  today: 'Today', yesterday: 'Yesterday', week: 'Last 7 days', month: 'Last 30 days', older: 'Older', none: 'Not finished',
};
const COMPLETED_GROUP_ORDER = ['today', 'yesterday', 'week', 'month', 'older', 'none'];

/**
 * The three stamp groupings — `TaskGrouping::byStamp` over `completed_at`,
 * `created_at` or `updated_at`: today, yesterday, the rest of the last seven
 * days, of the last thirty, older, and none (only ever `completed`).
 *
 * ⚠️ THE DEVICE'S DAY, `matches()`' own rule (`localMoment`), so a filter
 * and a grouping over the same stamp never disagree near midnight. The server
 * asks the reader's zone (`TaskGrouping::stampDayOf`); the device's zone is
 * this client's stand-in for it.
 */
function stampGroupsOf(drawn: Card[], today: string, order: CardOrder, prefix: string, stampOf: (card: Card) => string | null | undefined): Group[] {
  return bucketGroupsOf(drawn, order, prefix, COMPLETED_GROUP_ORDER, COMPLETED_GROUP_LABELS, (card) => {
    const stamp = stampOf(card);
    const day = localMoment(stamp ?? null)?.day ?? null;
    const age = day === null ? null : daysBetween(day, today);

    return age === null ? 'none'
      : age <= 0 ? 'today'
      : age === 1 ? 'yesterday'
      : age <= 6 ? 'week'
      : age <= 29 ? 'month'
      : 'older';
  });
}

/** English placeholders for a field grouping — `app.field_yes`/`field_no`/`field_no_answer`; a screen re-localizes them. */
const FIELD_GROUP_LABELS = { yes: 'Yes', no: 'No', none: 'No answer' };

/**
 * A `field.<id>` grouping — `TaskGrouping::byField()`: one bucket per answer
 * in the field's own order ({@link compareAnswers}), headed by the answer
 * itself (a checkbox by Yes/No), unanswered last. Keys are `field=<answer>`
 * and `field:none`, so an answer spelled "none" is not the unanswered bucket.
 */
function fieldGroupsOf(drawn: Card[], order: CardOrder, field: MineField, facts: FieldFacts): Group[] {
  const buckets = new Map<string, Card[]>();
  const unanswered: Card[] = [];

  for (const card of drawn) {
    const answer = fieldValueOf(card, field.id, facts);

    if (answer === null) unanswered.push(card);
    else buckets.set(answer, [...(buckets.get(answer) ?? []), card]);
  }

  const colors = new Map(field.choices.map((choice) => [choice.label, choice.color]));
  const groups: Group[] = [...buckets.keys()].sort((a, b) => compareAnswers(field.type, a, b)).map((answer) => ({
    key: `field=${answer}` as GroupKey,
    label: field.type === 'checkbox' ? (answer === '1' ? FIELD_GROUP_LABELS.yes : FIELD_GROUP_LABELS.no) : answer,
    cards: (buckets.get(answer) as Card[]).slice().sort(order),
    color: colors.get(answer) ?? null,
  }));

  if (unanswered.length > 0) {
    groups.push({ key: 'field:none' as GroupKey, label: FIELD_GROUP_LABELS.none, cards: unanswered.slice().sort(order) });
  }

  return groups;
}

/**
 * The `'section'` grouping — the board's own "No section" bucket first
 * (always on THE personal board, elsewhere only when a task sits there),
 * then one group per section of the reader's personal board(s), rank order
 * (an EMPTY section still drawn, matching the web board's own rule —
 * `BoardHost.tsx`'s `buildMineBoardColumns()`: "a key with no `byArea`
 * entry is an EMPTY lane, not a missing one"), then a final
 * "Assigned to me" group for whatever is left — the non-`PERSONAL` arm of
 * {@link mineWhere}.
 *
 * ⚠️ CLASSIFIED FROM `around.taskSections`, NEVER BY RE-DERIVING `PERSONAL`
 * HERE. That SQL clause is a per-request `exists`, not a fact a `Card`
 * carries; `myTasks()` reads it once, alongside the section list, so this
 * function stays a plain array-in, array-out rule like every other shaping
 * function in this file.
 *
 * ⚠️ MULTIPLE PERSONAL BOARDS (one per workspace) ARE WALKED IN THE CHIP
 * ROW'S OWN ORDER, `around.workspaces` — ponytail: a tenant with sections
 * but no entry there (should not happen outside a hand-built fixture) is
 * appended after the rest rather than dropped.
 */
function sectionGroupsOf(drawn: Card[], order: CardOrder, around: MyTasksAround): Group[] {
  const taskSection = new Map<string, MineTaskSection>();

  for (const row of around.taskSections ?? []) {
    taskSection.set(`${row.tenantId}:${row.id}`, row);
  }

  const sectionsByTenant = new Map<number, MineSection[]>();
  // A section's own workspace: a placed task can sit in a personal section
  // of ANOTHER workspace's board, so the bucket is the section's, not the card's.
  const sectionTenant = new Map<number, number>();

  for (const section of around.sections ?? []) {
    sectionsByTenant.set(section.tenantId, [...(sectionsByTenant.get(section.tenantId) ?? []), section]);
    sectionTenant.set(section.id, section.tenantId);
  }

  const cardsBySection = new Map<string, Card[]>();
  const assigned: Card[] = [];

  for (const card of drawn) {
    const row = taskSection.get(`${card.tenantId}:${card.id}`);
    // ponytail: a section this list does not draw (another workspace's board
    // under a workspace filter) reads as no section, so the card never vanishes.
    const sectionId = row?.sectionId != null && sectionTenant.has(row.sectionId) ? row.sectionId : null;

    // ⚠️ NOT ON A PERSONAL BOARD IS "ASSIGNED TO ME", PLACED OR NOT — the
    // web's own split (`MyTasksController`'s `$onOwnBoard`, then
    // `MineWire::listGroupsBySection()` over `$own` alone). A team-board task
    // the reader placed in a personal section keeps its group; only the row's
    // section chip says where it is placed.
    if (row === undefined || !row.onBoard) {
      assigned.push(card);
      continue;
    }

    const bucket = sectionId === null ? `nosection:${card.tenantId}` : `section:${sectionTenant.get(sectionId)}:${sectionId}`;

    cardsBySection.set(bucket, [...(cardsBySection.get(bucket) ?? []), card]);
  }

  const tenantOrder = around.workspaces.map((one) => one.tenantId);

  for (const tenantId of [...sectionsByTenant.keys(), ...(around.personalBoard ? [around.personalBoard.tenantId] : [])]) {
    if (!tenantOrder.includes(tenantId)) {
      tenantOrder.push(tenantId);
    }
  }

  const groups: Group[] = [];

  for (const tenantId of tenantOrder) {
    const noSection = cardsBySection.get(`nosection:${tenantId}`) ?? [];

    // ⚠️ FIRST, AND ALWAYS ON THE PERSONAL BOARD — `MineWire::
    // listGroupsBySection()` opens with the unsectioned bucket, rows or none.
    if (noSection.length > 0 || tenantId === around.personalBoard?.tenantId) {
      groups.push({ key: `nosection:${tenantId}` as GroupKey, label: NO_SECTION_LABEL, cards: noSection.slice().sort(order) });
    }

    for (const section of sectionsByTenant.get(tenantId) ?? []) {
      const held = cardsBySection.get(`section:${tenantId}:${section.id}`) ?? [];

      // ⚠️ CAST: `GroupKey` stays the narrow, date-only union so a caller
      // (the web's `Mine.tsx`) that indexes a locale table by it still
      // typechecks — it never asks for `'section'` grouping. Distinguish a
      // section-mode key by its own shape (`'section:'`/`'nosection:'`
      // prefix, or `'assigned'`), never by widening this type.
      groups.push({ key: `section:${tenantId}:${section.id}` as GroupKey, label: section.name, cards: held.slice().sort(order) });
    }

  }

  if (assigned.length > 0) {
    groups.push({ key: 'assigned' as GroupKey, label: ASSIGNED_TO_ME_LABEL, cards: assigned.slice().sort(order) });
  }

  return groups;
}

export function shapeMyTasks(cards: Card[], today: string, around: MyTasksAround): MyTasks {
  const narrow = around.narrow ?? {};
  // ⚠️ A FIELD THAT IS NO LONGER A COLUMN SORTS AND GROUPS BY NOTHING — the
  // web's `TaskSort`/`TaskGrouping::from()` drop the key, and a grouping falls
  // back to sections. `group` is reported as the one actually drawn.
  const isColumn = (key: string): boolean => {
    const id = fieldIdOf(key);

    return id === null || (around.fields ?? []).some((field) => field.id === id);
  };
  const sorts = sortStack(around.sort ?? 'when', around.direction ?? 'asc').filter((entry) => isColumn(entry.key));
  const sort = sorts[0]?.key ?? 'when';
  const direction = sorts[0]?.direction ?? 'asc';
  const facts = fieldFacts(around);
  const order = orderBy(sorts, around.places ?? {}, facts);
  const branchOrder = orderBy(sorts, around.boardPlaces ?? around.places ?? {}, facts);
  const group = isColumn(around.group ?? 'date') ? around.group ?? 'date' : 'section';
  // A board offers what its own top-level cards hold, as before its listed sub-tasks came along.
  const offered = offersFrom(around.space !== undefined ? cards.filter((card) => card.parentTaskId === null) : cards, narrow, around.boards);
  const kept = cards.filter((card) => matches(card, narrow, today, around.boardsOf, facts, around.searchHits));
  // ⚠️ EVERY DONE CARD DRAWS UNLESS `hideDone` — `SpaceFilters::hideDone`'s
  // own rule (`whereNull('completed_at')`, nothing about the due date). A
  // done card that survived `matches()` above already passed that gate, so
  // there is nothing further to drop here. `matches()` is where hiding
  // happens now.
  //
  // ⚠️ WITH A TREE, A SUB-TASK WHOSE PARENT IS ON THE LIST IS DRAWN ONCE,
  // UNDER IT — `MyTasksController`'s reject-nested step over `$onPage`, the
  // filtered list. One whose parent is not stands on its own, promoted.
  const keyOf = (tenantId: number, id: number): string => `${tenantId}:${id}`;
  const onPage = new Set(kept.map((card) => keyOf(card.tenantId, card.id)));
  const byParent = new Map<string, Card[]>();
  const branches = new Set<string>();

  // The same narrowing reaches the branches, and the same order — `SpaceFilters::keep()` and `sortTree()`.
  for (const card of (around.subtasks ?? []).filter((one) => one.parentTaskId !== null && matches(one, narrow, today, around.boardsOf, facts, around.searchHits))) {
    const parent = keyOf(card.tenantId, card.parentTaskId as number);

    byParent.set(parent, [...(byParent.get(parent) ?? []), card]);
    branches.add(keyOf(card.tenantId, card.id));
  }

  let drawn = around.subtasks === undefined
    ? kept
    : kept.filter((card) => card.parentTaskId === null || !onPage.has(keyOf(card.tenantId, card.parentTaskId)));

  // ⚠️ A BOARD PROMOTES A LISTED SUB-TASK ONLY IN THE LIST, ONLY WHILE
  // SOMETHING NARROWS, AND ONLY WHEN ITS PARENT IS IN NEITHER MATCHED PILE —
  // `PromotedSubtasks::among()`. Unfiltered, a sub-task is never a row of its own.
  //
  // ⚠️ THE LIST'S DEFAULT HIDE ALONE (`'default'`) is no filter the reader set,
  // yet it drops done parents: only a sub-task whose parent is a hidden DONE card
  // here is promoted — `SpaceController`'s `$hiddenParents` step.
  if (around.space !== undefined) {
    const filtered = narrows(narrow, around.fields);
    const hiddenParents = filtered || narrow.hideDone !== 'default' ? null
      : new Set([...cards, ...(around.subtasks ?? [])].filter((card) => card.done && !onPage.has(keyOf(card.tenantId, card.id))).map((card) => keyOf(card.tenantId, card.id)));
    drawn = around.promotes !== true || around.subtasks === undefined || (!filtered && hiddenParents === null)
      ? drawn.filter((card) => card.parentTaskId === null)
      : drawn.filter((card) => card.parentTaskId === null || (!branches.has(keyOf(card.tenantId, card.parentTaskId))
        && (hiddenParents === null || hiddenParents.has(keyOf(card.tenantId, card.parentTaskId)))));
  }

  const children: Record<string, Card[]> = {};
  const nested: Record<string, { done: number; total: number }> = {};
  const promotedFrom: Record<string, { id: number; title: string }> = {};
  const parentTitles = new Map((around.parents ?? []).map((row) => [keyOf(row.tenantId, row.id), row.title]));

  for (const card of drawn) {
    const key = keyOf(card.tenantId, card.id);
    const kids = byParent.get(key);

    if (kids !== undefined) {
      children[key] = kids.slice().sort(branchOrder);

      for (const kid of kids) {
        const grand = byParent.get(keyOf(kid.tenantId, kid.id));

        if (grand !== undefined) {
          nested[keyOf(kid.tenantId, kid.id)] = { done: grand.filter((one) => one.done).length, total: grand.length };
        }
      }
    }

    const title = card.parentTaskId === null ? undefined : parentTitles.get(keyOf(card.tenantId, card.parentTaskId));

    if (title !== undefined) {
      promotedFrom[key] = { id: card.parentTaskId as number, title };
    }
  }

  const counted = around.space !== undefined ? drawn.filter((card) => card.parentTaskId === null) : drawn;
  const groupField = (around.fields ?? []).find((field) => field.id === fieldIdOf(group));
  const groups = groupField !== undefined ? fieldGroupsOf(drawn, order, groupField, facts)
    : group === 'section' ? sectionGroupsOf(drawn, order, around)
    : group === 'priority' ? priorityGroupsOf(drawn, order)
    : group === 'assignee' ? assigneeGroupsOf(drawn, order)
    : group === 'label' ? labelGroupsOf(drawn, order)
    : group === 'space' ? spaceGroupsOf(drawn, order)
    : group === 'completed' ? stampGroupsOf(drawn, today, order, 'completed', (card) => card.completedAt)
    : group === 'created' ? stampGroupsOf(drawn, today, order, 'created', (card) => card.createdAt)
    : group === 'modified' ? stampGroupsOf(drawn, today, order, 'modified', (card) => card.updatedAt)
    : group === 'creator' ? creatorGroupsOf(drawn, order)
    : group === 'due' ? dueGroupsOf(drawn, today, order)
    : dateGroupsOf(drawn, today, order);

  return {
    // ⚠️ NO CHIP ROW FOR SOMEBODY IN ONE WORKSPACE. A filter that can only ever
    // be "All" is a control that costs a line of the screen to do nothing, and
    // the tenancy model says one workspace is the common case.
    workspaces: around.workspaces.length > 1 ? around.workspaces : [],
    filter: around.filter,
    scope: around.scope ?? 'all',
    unknown: around.unknown ?? { personal: false, assigned: false },
    groups,
    // A board's count is its own top-level rows — `SpaceController`'s masthead reads `$tasks`, never the promoted ones.
    open: counted.filter((card) => !card.done).length,
    count: counted.length,
    held: around.held,
    narrow,
    sort,
    direction,
    sorts,
    group,
    offered,
    narrowed: countNarrowed(narrow, around.fields),
    hiddenDone: narrow.hideDone === 'default' && cards.some((card) => card.done && card.parentTaskId === null),
    me: around.me ?? null,
    meName: around.meName ?? null,
    sections: around.sections ?? [],
    taskSections: around.taskSections ?? [],
    mineLabels: around.mineLabels ?? [],
    personalBoard: around.personalBoard ?? null,
    ...(around.space !== undefined ? { space: around.space } : {}),
    children,
    nested,
    promotedFrom,
    fields: around.fields ?? [],
    fieldValues: around.fieldValues ?? {},
  };
}

/**
 * Cards in a sort stack's order — {@link orderBy}, for a list that is not My
 * tasks (a board). `places` is the tie-break before the id; a board passes
 * its own order. Custom-field keys order nothing here.
 */
export function orderCards<T extends Card>(cards: readonly T[], sorts: MineSortStack, places: Record<string, string> = {}): T[] {
  return cards.slice().sort(orderBy(sorts, places, fieldFacts({})));
}

/** The cards that survive a narrowing — {@link matches}, for a list that is not My tasks. */
export function narrowCards<T extends Card>(cards: readonly T[], narrow: MineNarrow, today: string): T[] {
  return cards.filter((card) => matches(card, narrow, today));
}

/** What a saved view asks for, in this file's vocabulary — {@link readViewState}. */
export interface MineViewState {
  /** Empty is manual order, as on the web. */
  sort: MineSortEntry[];
  group: MineGroupBy;
  narrow: MineNarrow;
  /** The workspace chip — `?workspace=`, a tenant id. */
  filter: number | null;
}

const VIEW_SORTS = new Set<string>(['title', 'when', 'priority', 'assignee', 'creator', 'label', 'created', 'modified', 'completed', 'space', 'workspace']);
const VIEW_GROUPS = new Set<string>(['section', 'due', 'assignee', 'priority', 'creator', 'created', 'modified', 'completed', 'label', 'space']);
const FUTURE_WINDOWS = new Set<string>(['overdue', 'today', 'week', 'month', 'set', 'none']);
const PAST_WINDOWS = new Set<string>(['today', 'week', 'month']);
const PAST_OPTIONAL_WINDOWS = new Set<string>([...PAST_WINDOWS, 'set', 'none']);

/** `urlencode()`, which `http_build_query()` uses: only `-_.` and alphanumerics survive, a space is `+`. */
const phpEncode = (value: string): string => encodeURIComponent(value)
  .replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  .replace(/%20/g, '+');

/**
 * The screen as a saved view's `state` — `ViewState::canonical()` of the
 * web's own parameters: {@link readViewState}'s inverse on canonical input
 * (that read is lossy, so nothing more is promised). Takes the phone's own
 * state too: a bare `sort` is one ascending key, `date` groups by `due` (the
 * web has no `date`), `section` is no `group`, `me`'s id is `me` and
 * {@link UNASSIGNED} is `none`. `narrow.spaceTenantId` has no web key and is
 * lost, as the web loses it.
 */
export function writeViewState(
  state: Omit<MineViewState, 'sort'> & { sort: MineSort | MineSortStack },
  me: number | null,
): string {
  const { narrow } = state;
  const person = (id: number | null | undefined): string | null =>
    id == null ? null : id === UNASSIGNED ? 'none' : id === me ? 'me' : String(id);
  const stack = typeof state.sort === 'string' ? [{ key: state.sort, direction: 'asc' as const }] : state.sort;
  const q = narrow.q?.trim() ?? '';
  const fieldOp = narrow.fieldOp === 'set' || narrow.fieldOp === 'none' ? narrow.fieldOp : null;
  const params: Record<string, string | number | null | undefined> = {
    assignee: narrow.notAssigneeId != null ? 'others' : person(narrow.assigneeId),
    creator: person(narrow.creatorId),
    pinned: narrow.pinned ? 'only' : null,
    held: narrow.held ? 'only' : null,
    priority: narrow.priority,
    kind: narrow.kind,
    label: narrow.labelId == null ? null : narrow.labelId === UNASSIGNED ? 'none' : narrow.labelId,
    q,
    done: narrow.hideDone === true ? 'hide' : narrow.hideDone === false ? 'show' : null,
    due: narrow.due,
    created: narrow.created,
    modified: narrow.modified,
    completed: narrow.completed,
    space: narrow.spaceId,
    workspace: state.filter,
    field: narrow.fieldId,
    fvop: narrow.fieldId == null ? null : fieldOp,
    fv: narrow.fieldId == null || fieldOp !== null ? null : narrow.fieldValue,
    // `TaskSort::toParam()`: the natural (ascending) direction is written as nothing.
    sort: stack.map((one) => (one.key === 'when' ? 'due' : one.key) + (one.direction === 'desc' ? ':desc' : '')).join(','),
    group: state.group === 'section' ? null : state.group === 'date' ? 'due' : state.group,
  };

  return Object.keys(params).sort()
    .filter((key) => params[key] != null && String(params[key]) !== '')
    .map((key) => `${key}=${phpEncode(String(params[key]))}`)
    .join('&');
}

/**
 * A saved view's `state` — `ViewState::canonical()`'s query string — read the
 * way `TaskSort::from()`, `TaskGrouping::from()` and `SpaceFilters::from()`
 * read it on the web (D11): an unknown key or value narrows nothing, a
 * missing `group` is sections, a missing `sort` manual order. The web's
 * `due` sort is this file's `when`; `me` resolves to `me`, and with no
 * identity to resolve against narrows nothing rather than everything.
 */
export function readViewState(state: string, me: number | null): MineViewState {
  const params = new URLSearchParams(state);
  const get = (key: string): string | null => {
    const value = params.get(key)?.trim() ?? '';

    return value === '' ? null : value;
  };
  const id = (value: string | null): number | null => (value !== null && /^[1-9]\d*$/.test(value) ? Number(value) : null);
  const person = (value: string | null): number | null =>
    value === 'me' ? me : value === 'none' ? UNASSIGNED : id(value);
  const inSet = <T extends string>(set: Set<string>, value: string | null): T | null => (value !== null && set.has(value) ? value as T : null);

  const sort: MineSortEntry[] = [];

  for (const token of (get('sort') ?? '').split(',')) {
    const [raw, dir] = token.trim().split(':', 2);
    const key = raw === 'due' ? 'when' : raw;

    if ((VIEW_SORTS.has(key) || fieldIdOf(key) !== null) && !sort.some((one) => one.key === key)) {
      sort.push({ key: key as MineSort, direction: dir === 'desc' ? 'desc' : 'asc' });
    }
  }

  const group = get('group');
  const label = get('label');
  const fieldOp = get('fvop');

  return {
    sort,
    group: group !== null && (VIEW_GROUPS.has(group) || fieldIdOf(group) !== null) ? group as MineGroupBy : 'section',
    filter: id(get('workspace')),
    narrow: {
      assigneeId: person(get('assignee')),
      notAssigneeId: get('assignee') === 'others' ? me : null,
      creatorId: person(get('creator')),
      pinned: get('pinned') === 'only',
      held: get('held') === 'only',
      priority: inSet(new Set(['urgent', 'high', 'medium', 'low']), get('priority')),
      kind: inSet(new Set(['task', 'milestone', 'approval']), get('kind')),
      labelId: label === 'none' ? UNASSIGNED : id(label),
      q: get('q'),
      hideDone: get('done') === 'hide' ? true : get('done') === 'show' ? false : null,
      due: inSet<MineDueWindow>(FUTURE_WINDOWS, get('due')),
      created: inSet<MinePastWindow>(PAST_WINDOWS, get('created')),
      modified: inSet<MinePastWindow>(PAST_WINDOWS, get('modified')),
      completed: inSet<MineCompletedWindow>(PAST_OPTIONAL_WINDOWS, get('completed')),
      spaceId: id(get('space')),
      fieldId: id(get('field')),
      fieldOp: fieldOp === 'set' || fieldOp === 'none' ? fieldOp : null,
      fieldValue: fieldOp === 'set' || fieldOp === 'none' ? null : get('fv'),
    },
  };
}

/**
 * The props a `/mine` ("My tasks", work surfaces page 11) container reads —
 * stage 1's TypeScript half. Stage 0's first draft of this file typed what
 * `App\Http\Controllers\MyTasksController::mine()` hands `view('app.my-
 * tasks', [...])` — a 64-key Blade array, full Eloquent models, chips
 * repeated once per day they cross, `byArea` re-shipping the rows `tasks`
 * already carried. Stages 0b/0c replaced that payload outright with
 * `App\Services\MineWire::forView()`'s own, per-view, wire-shaped response,
 * and this file was rewritten to match. Stage 1 is what wires
 * `MyTasksController::mine()` to answer `Inertia::render()` and builds the
 * container itself — a separate piece of work from this one, tracked on its
 * own. This file's job is unchanged by whichever half of stage 1 lands
 * first: type exactly what `MineWire` sends, so that container has
 * something correct to import the moment it exists.
 *
 * ⚠️ THIS IS `App\Services\MineWire`'s WIRE FORMAT, NOT THE BLADE ARRAY —
 * NOR A GUESS AT WHAT A COMPONENT WANTS. None of the 64-key array's shape
 * survives: `MineWire::forView($view, $data, $adminId, $window)` is the
 * thing between the controller and Inertia, and it decides both WHICH keys a
 * response carries (a different set per view — see `MineWire::PROPS_BY_VIEW`)
 * and WHAT SHAPE each one is in. Every type below is read off that class and
 * the two it delegates rows and lanes to, `App\Services\Mine\TaskWireRow` and
 * `App\Services\Mine\MineArea` — when this file and `MineWire` disagree,
 * `MineWire` is right and this file has a bug.
 *
 * ⚠️ THERE IS NO ONE `MineProps`. `list` and `board` share 35 common keys and
 * then disagree (`columnOrder`/`subtasks` against `byArea`/`hiddenLanes`);
 * `calendar` carries no `tasks` at all, only chips; `timeline` carries no
 * sections-as-columns. `MineProps` below is the DISCRIMINATED UNION of the
 * four, keyed on `view` — narrow on it before reading a per-view key.
 *
 * ⚠️ HALF THE KEYS ARE OMITTED ON THEIR ORDINARY VALUE, not sent as null.
 * `TaskWireRow::toArray()` and `MineWire::slimCalendarChip()` both drop a key
 * whose value is the one a reader assumes anyway (`priority: 'medium'`,
 * `done: false`, no due date, nobody assigned). That is why so much of this
 * file is `?:` rather than `| null`, and why `canEdit?: true` — the one field
 * gating a WRITE — is omitted on FALSE, so a client that misreads a stripped
 * key fails closed. Read each `?` as "absent means the default", never as
 * "may be missing".
 *
 * ⚠️ AND IT IS CHECKED, NOT TRUSTED. `Tests\Tasks\MineWirePropsContractTest`
 * JSON-encodes a real `forView()` response for each of the four views and
 * asserts its key set against the interfaces here, both directions, plus the
 * row and lane shapes against a real row and a real lane. A shape here that
 * disagrees with that test is THIS FILE's bug — fix the type to match what
 * the test proves the wire sends, never loosen the test to match a type that
 * is wrong. That test is also what makes this file safe to read at all:
 * `npm run test:web` is vitest, which does not typecheck, so before the test
 * existed a rename in PHP left this file wrong and green, and nothing would
 * have caught it before a container shipped it to a reader.
 *
 * ⚠️ TIER B (`resources/js/web/`): no React, no DOM. `TaskKind` is imported as
 * a TYPE ONLY from the Tier A row vocabulary at `resources/js/ui/app/TaskRow.tsx`
 * — it is exactly `Task::TYPES` and is worth sharing. `TaskRowTask` is NOT
 * imported any more: it is a PRESENTATION shape (`kindLabel`, a `due` chip, an
 * `assignee` person, a `spaceChip` with an href) and the wire ships ids
 * (`labelIds`, `assignedTo`, `spaceId`, `dueDate`) for a container to resolve
 * against `people`/`labels`/`spaces`. Turning a `MineTaskRow` into a
 * `TaskRowTask` is that container's job, and the two must not be conflated.
 */

import type { TaskKind } from '@piju/ui/components/app/index';

// ─────────────────────────────────────────────────────────────────────────
// Small enums the controller narrows to a closed set before the wire ever
// sees them.
// ─────────────────────────────────────────────────────────────────────────

/** `MyTaskQuery::SCOPES` (app/Services/MyTaskQuery.php:35-40). */
export type MineScope = 'all' | 'assigned' | 'personal';

/**
 * `MineWire::VIEWS` (app/Services/MineWire.php:218), `ViewPreference::VIEWS`'
 * sibling. `notes` and `files` are handled by early `return` statements in
 * `mine()` before any of this is built, so they never reach this type. A saved
 * view's own `view` column is a bare `string` in the database and is not
 * re-validated against this list on read.
 */
export type MineView = 'board' | 'list' | 'calendar' | 'timeline' | 'matrix';

/** `Task::PRIORITIES` (app/Models/Task.php:114-117). */
export type MinePriority = 'urgent' | 'high' | 'medium' | 'low';

// ─────────────────────────────────────────────────────────────────────────
// Plain-object service value types. None of `TaskSort`, `TaskGrouping` or
// `SpaceFilters` implements `Arrayable`/`JsonSerializable`, and `MineWire`
// passes all three through untouched (`commonProps()`'s `COMMON_KEYS` loop is
// `$data[$key] ?? null`), so PHP's default `json_encode` ships exactly their
// PUBLIC (here: `public readonly`) properties. Methods do not survive.
// ─────────────────────────────────────────────────────────────────────────

/**
 * `App\Services\TaskSort` (app/Services/TaskSort.php:331-341). `key`/
 * `direction` mirror `sorts[0]`, or `'manual'`/`'asc'` when `sorts` is empty.
 */
export interface MineSort {
  key: string;
  direction: 'asc' | 'desc';
  sorts: Array<{ key: string; direction: 'asc' | 'desc' }>;
}

/**
 * `App\Services\TaskGrouping` (app/Services/TaskGrouping.php:250) — a single
 * readonly `$key`, nothing else. `'section'` is the board's own sections;
 * every other value is a derived, undraggable bucket, and decides which of
 * `MineArea`'s two shapes `byArea` is built by.
 */
export interface MineGrouping {
  key: string;
}

/**
 * `App\Services\SpaceFilters`'s full constructor property list
 * (app/Services/SpaceFilters.php:185-203) — every one of its 17 parameters is
 * `public readonly`, so all 17 cross the wire.
 */
export interface MineFilters {
  /** `'me'`, `SpaceFilters::OTHERS` (`'others'`), `SpaceFilters::UNASSIGNED` (`'none'`), or a positive admin id as a string. */
  assignee: string | null;
  /** `'me'`, `SpaceFilters::UNKNOWN_CREATOR` (`'none'`), or a positive admin id as a string. */
  creator: string | null;
  priority: MinePriority | null;
  /** `Task::TYPES` — `SpaceFilters::$kind`. */
  kind: 'task' | 'milestone' | 'approval' | null;
  /** `SpaceFilters::UNLABELLED` (`'none'`), or a positive label id as a string. */
  label: string | null;
  /** Free text, already trimmed and bounded to `SpaceFilters::MAX_SEARCH`. */
  search: string | null;
  hideDone: boolean;
  /** `done` absent hides completed tasks (the list's default); `done=show` shows them. Not a filter: never counted. Absent: false. */
  hideDoneByDefault?: boolean;
  /** `?kept=`: tasks ticked done on this list since it opened, which the default hide spares (`SpaceFilters::$keptDone`). Read by nothing here; the address carries it. */
  keptDone?: number[];
  /** `pinned=only`: only the reader's pins. */
  pinned: boolean;
  /** `held=only`: only what the reader snoozed or parked. */
  held: boolean;
  /** `TaskDateWindow::FUTURE` (app/Services/TaskDateWindow.php:83). */
  due: 'overdue' | 'today' | 'week' | 'month' | 'set' | 'none' | null;
  /** `TaskDateWindow::PAST` (…:91). */
  created: 'today' | 'week' | 'month' | null;
  /** `TaskDateWindow::PAST` (…:91). */
  modified: 'today' | 'week' | 'month' | null;
  /** `TaskDateWindow::PAST_OPTIONAL` (…:97). */
  completed: 'today' | 'week' | 'month' | 'set' | 'none' | null;
  space: number | null;
  /** A tenant id — RLS narrows a workspace the reader is not in to nothing rather than refusing it. */
  workspace: number | null;
  field: number | null;
  fieldOp: 'set' | 'none' | null;
  fieldValue: string | null;
  /** One of `FieldDefinition::TYPE_*`; decides whether `fieldValue` matches exactly or as a substring. */
  fieldType: string | null;
  /** Every field definition answering the same templated question as `field` — one per board on this page. */
  fieldIds: number[];
}

/**
 * `TaskSort::queryExtra()` (app/Services/TaskSort.php:909-921). `{ sort:
 * string }` when the order differs from the page's own default; PHP's `[]`
 * (an empty array, never `{}`) when it does not.
 *
 * ⚠️ DEAD ON `/mine` TODAY. No partial in this page's own scope ever reads a
 * `$sortQuery` local — My tasks' view switcher only ever carries `scope`,
 * because each of this page's views keeps its own sort and group instead of
 * carrying them across a switch. `MineWire` still lists it in `COMMON_KEYS`
 * and so still ships it; nothing reads it. Worth settling with whoever owns
 * this page before either wiring it up or dropping it from `COMMON_KEYS`.
 */
export type MineSortQuery = { sort: string } | [];

// ─────────────────────────────────────────────────────────────────────────
// The row. `App\Services\Mine\TaskWireRow` — the whole reason the wire
// format exists, and the shape `tasks`, `assignedGroup.tasks` and the
// `subtasks` dictionary are all built from.
// ─────────────────────────────────────────────────────────────────────────

/**
 * One task, as `TaskWireRow::toArray()` writes it.
 *
 * ⚠️ IDS, NOT RENDERED VALUES. A row names its labels, assignee, creator,
 * board and workspace by id (or, for the workspace, by the one name the list
 * column needs); the dictionaries they resolve against — `people`, `labels`,
 * `spaces`, `colourMap` — are separate props sized by how many DISTINCT
 * values a page holds rather than by how many rows share them.
 *
 * ⚠️ AND EVERY OPTIONAL KEY BELOW IS OMITTED ON ITS ORDINARY VALUE, not sent
 * as null: an ordinary, medium-priority, not-yet-done task with no dates, no
 * section, no labels, nobody assigned, on one board, with no sub-tasks, not an
 * approval and no pasted link ships three keys — `id`, `title`, `spaceId`.
 */
export interface MineTaskRow {
  /** Board only: cascade ancestors, closest first; stops at independently listed branches. */
  deletionAncestorIds?: number[];
  id: number;
  title: string;
  spaceId: number;
  /**
   * `Task::kind()`. ABSENT for an ordinary task, which is why `'task'` is not
   * in the union — a reader treats absence as `'task'`.
   */
  kind?: Exclude<TaskKind, 'task'>;
  /** Absent means not done. `completed_at !== null`. */
  done?: true;
  /**
   * Absent means not overdue. `Task::isOverdue()`'s own three-part test taken
   * against `readerNow`'s START OF DAY (`MineWire::rowContext()`) rather than
   * `Carbon::today()`, per AGENTS.md's `HostClock` rule — which is why the
   * server answers this rather than shipping `dueDate` and letting a browser
   * compare it against its own clock.
   */
  overdue?: true;
  /** Absent means `'medium'`. */
  priority?: Exclude<MinePriority, 'medium'>;
  /** `Y-m-d`. */
  dueDate?: string;
  /** `H:i`. */
  dueTime?: string;
  /** `Y-m-d`. */
  startDate?: string;
  /** `task_space_links.section_id` on the board this row was read from. */
  sectionId?: number;
  /** Absent means none. Resolve against the `labels` catalogue. */
  labelIds?: number[];
  /**
   * The reader's OWN labels on this row — `mine_label_task`, resolved against
   * the `mineLabels` catalogue. Absent means none.
   *
   * ⚠️ BESIDE `labelIds`, NEVER INSTEAD OF IT. A row wears the union: its
   * board's labels, which every member of that board sees, and the reader's
   * personal ones, which nobody else does — dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md
   * §8. The two write to two different endpoints (`/items/{id}/labels` and
   * `/mine/items/{id}/labels`), and splitting one menu press between them is
   * `useMineRowEdit.ts`'s job, not a Tier A component's.
   */
  mineLabelIds?: number[];
  /** The "Snoozed & someday" list alone: the day it comes back (`Y-m-d`), `null` for someday. */
  held?: { until: string | null };
  /** Absent means unassigned. Resolve against `people`. */
  assignedTo?: number;
  /** Absent means none. Resolve against `people`. */
  collaboratorIds?: number[];
  /** `on_boards`. Absent means 1 — the only board is `spaceId`. */
  boardCount?: number;
  /**
   * Board the Task visibility column names when it differs from `spaceId`
   * (homed on personal, also listed on a shared board). Absent means ask
   * `spaceId` — {@see Task::visibilitySpace()}.
   */
  visibilitySpaceId?: number;
  /** Absent means 0. */
  subtasksCount?: number;
  /** Absent means 0. */
  completedSubtasksCount?: number;
  /**
   * `Task::APPROVAL_OUTCOMES`, and only on a task whose `kind` is
   * `'approval'` — an approval still waiting carries a null `approval_status`
   * and so ships nothing here. The column is a bare nullable string in the
   * database and is not re-validated on read.
   */
  approvalStatus?: 'approved' | 'changes_requested' | 'rejected';
  /** `Task::sourceLink()` — an `http(s)` URL only; anything else is dropped there, not here. */
  sourceLink?: string;
  /**
   * ⚠️ OMITTED ON FALSE, NOT ON TRUE — the one field here that gates a WRITE.
   * Every other omission defaults to "the unremarkable case"; this one
   * defaults to "refused", so a client that misreads a stripped key draws no
   * edit control rather than one the server will 403 on. Per row, because
   * this page spans boards the reader may hold different roles on.
   */
  canEdit?: true;
  /**
   * The row's workspace name, already resolved — absent when the reader is in
   * one workspace (`workspaceColumn` false) or the name is empty.
   */
  workspaceName?: string;
  /**
   * `d/m/Y`, for the due chip's `title` — **BOARD ROWS ONLY**, and absent when
   * the row has no deadline.
   *
   * ⚠️ THE CHIP SAYS A WEEKDAY AND THE TOOLTIP SAYS THE DATE.
   * `card.blade.php:330-332`: "The exact date is on the title attribute, which
   * is where you look when the weekday is not enough." React shipped the raw
   * `dueDate` there, so a chip reading "Tomorrow" offered `2026-09-11` where
   * Blade offers `11/09/2026`.
   *
   * ⚠️ AND IT IS FORMATTED ON THE SERVER, never here — `AGENTS.md`'s rule that
   * a person's day is the server's to state. `card.blade.php:335` hardcodes
   * `d/m/Y` rather than reading the reader's `system_date_format`, and this
   * matches the partial rather than improving on it; see `TaskWireRow`'s own
   * note for why that is parity and not an oversight carried forward.
   *
   * ⚠️ NOT ON A LIST ROW. The list's due chip is `date-field.blade.php`, whose
   * title really is the raw `Y-m-d` — Blade and React agree there exactly,
   * checked on both running hosts, and reformatting it would invent a tooltip
   * Blade does not draw.
   */
  dueDateDisplay?: string;
  /**
   * `Space::contextLabel($adminId)` — what this card says it came from, and
   * **BOARD ROWS ONLY**: `MineWire::rowFor()` resolves it behind a
   * `$withContext` flag that only `boardProps()` passes. A list row has its own
   * different rule (`list-row.blade.php` draws no such badge at all) and the
   * list clears the 163 kB budget by the narrowest margin of any view, so it
   * does not pay for a key it would not draw.
   *
   * ⚠️ IT IS NOT THE SPACE'S NAME, AND THAT IS THE WHOLE POINT. The reader's
   * own board answers `__('app.personal_task')` — "Personal task" — where every
   * other board answers its own name. A first port wrote
   * `otherBoard?.name ?? null` and so labelled every card EXCEPT the reader's
   * own, which `board.blade.php:88-95` records as the failure to avoid: *"a
   * board where some cards are labelled and some are not reads as 'these came
   * from somewhere, those came from nowhere'."* The model is the one place that
   * decides this sentence; never rebuild it in TypeScript.
   *
   * Absent means the row genuinely has no space to name.
   */
  context?: string;
  /** `Task::rankOnBoard()`. Absent means no rank: this row predates the rank migration or has never been dragged into an order. */
  rank?: string;
  /** ISO 8601. */
  createdAt?: string;
  /** ISO 8601. */
  updatedAt?: string;
  /** ISO 8601. Present exactly when `done`. */
  completedAt?: string;
  /** Resolve against `people`, which carries creators as well as assignees. */
  createdBy?: number;
}

/**
 * `assignedGroup` — work assigned to the reader on boards they do not arrange
 * from here.
 *
 * ⚠️ NO `label`. Every view's own `assignedGroup` carries `tasks` alone
 * (`MineWire::listProps()` and its three siblings); the heading lives once, on
 * the common `assignedSummary`, rather than in four copies that could drift.
 */
export interface MineAssignedGroup {
  tasks: MineTaskRow[];
}

// ─────────────────────────────────────────────────────────────────────────
// The dictionaries a row's ids resolve against.
// ─────────────────────────────────────────────────────────────────────────

/**
 * One entry of `people` — `MineWire::peopleFor()`, keyed by admin id.
 * ASSIGNEES AND CREATORS BOTH: `TaskSort::MINE_OPTIONS` offers a Creator
 * order and `MineTaskRow.createdBy` exists for it, so the dictionary carries
 * every task's creator too.
 */
export interface MinePerson {
  name: string;
  initials: string;
  /** Absent when this person has no avatar — `AvatarService::urlFor()` returned null. */
  avatarUrl?: string;
}

/**
 * The reader's own personal board — `MineWire::commonProps()`'s slimmed
 * `space`, `{id, name}` and nothing else rather than a full `Space` model.
 *
 * ⚠️ IT IS *NOT* THE ANSWER TO "IS THIS ROW ON A PERSONAL BOARD" — CORRECTED,
 * AND IT SHIPPED WRONG. This said a row whose `spaceId` equals this id "is the
 * reader's own", and a container built the visibility cell on that comparison.
 * It answers a NARROWER question: `commonProps()` slims
 * `MyTasksController`'s own `$personal`, which is
 * `TaskSpaceService::personalFor()` — the ACTIVE workspace's personal board
 * alone. A reader belonging to several workspaces has one personal board in
 * each (`personalSpaceIds()`), so every row from any of the others failed the
 * comparison and drew `fa-users` plus that board's name where
 * `list-row.blade.php:751` draws `fa-lock` and "Only me".
 *
 * `MineSpaceListItem.personal` below is the real answer, and it is per space.
 * This key remains what it always was — the board this page ARRANGES, which is
 * what `pickerSpaceId` and the section headings hang off.
 */
export interface MineSpaceRef {
  id: number;
  name: string;
}

/**
 * One entry of `spaces` — `MineWire::completeSpaces()`.
 *
 * ⚠️ COMPLETED, NOT the controller's `Space::visibleTo($adminId)` catalogue
 * alone: `Task::visibleTo()` admits a task whose HOME board the reader was
 * never granted (the "add this to my list" flow), so every kept row's own
 * `spaceId` is added here from the Task models the request already
 * eager-loaded. Every `MineTaskRow.spaceId` on a response resolves.
 *
 * ⚠️ `tenant_id` IS NULLABLE, and the first draft of this file said it was
 * not. `completeSpaces()` maps it `null`-preserving; the reader's own personal
 * board is exactly where that shows up.
 */
export interface MineSpaceListItem {
  id: number;
  name: string;
  tenant_id: number | null;
  /**
   * `Space::isPersonal()` — `personal_user_id !== null`. **Omitted, never
   * `false`**, like every other boolean on this wire.
   *
   * ⚠️ THIS IS WHAT DECIDES A ROW'S VISIBILITY CELL, AND COMPARING IDS DOES
   * NOT. `list-row.blade.php:751` asks `$task->space?->isPersonal()`; a client
   * that instead compared `spaceId` against the common `space` key was asking
   * "is this the ACTIVE workspace's personal board", which is a different
   * question — a reader in more than one workspace has one personal board per
   * workspace (`TaskSpaceService::personalSpaceIds()`), so every row from any
   * of the others drew `fa-users` and that board's name ("My tasks") where
   * Blade draws `fa-lock` and "Only me".
   */
  personal?: true;
}

/**
 * One entry of `labels` — the filter panel's label vocabulary AND what a row's
 * `labelIds` resolve against.
 *
 * ⚠️ THE WHOLE `Label` MODEL, not the two columns a `<select>` reads.
 * `MineWire` passes `labels` through untouched, so every column crosses the
 * wire — `tenant_id` and `client_token` included. Slimming it is a decision
 * for `MineWire`, not for this file to describe wishfully.
 *
 * ⚠️ NOT the labels on the rows currently listed (MyTasksController.php:729-731):
 * that would let choosing a label filter remove its own option from the list.
 */
export interface MineLabelOption {
  id: number;
  name: string;
  /** `null` for an org-wide label; a board id for one that belongs to a board. */
  space_id: number | null;
  color: string | null;
  tenant_id: number;
  client_token: string | null;
  created_at: string | null;
  created_by: number | null;
}

/**
 * One row of `sections` — `MineWire::slimSections()`, NOT the `Section` model.
 *
 * ⚠️ camelCase AND OMITTED ON THE ORDINARY VALUE, which is where the Blade
 * array's `is_done_section` / `wip_limit` went. `position` and the four
 * timestamp/actor columns are dropped entirely.
 */
export interface MineSection {
  id: number;
  name: string;
  /** Absent when empty. */
  description?: string;
  /** Absent when empty. */
  color?: string;
  /** Absent when the section has no limit. */
  wipLimit?: number;
  /** Absent means "not the done column". */
  isDone?: true;
}

/**
 * One row of `columnOrder` — `ColumnPreference::resolve()`'s own documented
 * return shape (app/Services/ColumnPreference.php:80), a plain sequential
 * list. `list` and `timeline` only.
 */
export interface MineColumnOrderItem {
  key: string;
  hidden: boolean;
}

/**
 * One entry of `savedViews` / `savedViewCurrent` — the FULL `SavedView` model
 * (app/Models/SavedView.php:21-30 plus timestamps). `MineWire` passes both
 * keys through untouched, so unlike `sections` nothing is trimmed here.
 *
 * ⚠️ `scope` IS NEVER NULL HERE, though the model allows it (`null` = a board
 * view). `TaskSavedViewService::forMine()`'s own docblock and the controller's
 * comment beside it both say every row this page ever sees is a My Tasks view.
 */
export interface MineSavedView {
  id: number;
  tenant_id: number;
  space_id: number;
  user_id: number | null;
  created_by: number | null;
  visibility: string;
  name: string;
  view: MineView;
  scope: MineScope;
  /** `ViewState::canonical()`'s own shape — a sorted, possibly-empty query string. */
  state: string;
  is_default: boolean;
  /** The calendar mode (`?cal=`) a calendar view opens in; null for every other view. */
  mode: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/**
 * One entry of `fields` — the reader's own board's TEMPLATED field
 * definitions, standing for the same question on every board on this page.
 * `MineWire` passes the Eloquent collection through, so the full model
 * crosses the wire (app/Models/FieldDefinition.php:28-38).
 */
export interface MineFieldDefinition {
  id: number;
  tenant_id: number;
  space_id: number;
  name: string;
  client_token: string | null;
  /** One of `FieldDefinition::TYPES`. */
  type: 'text' | 'number' | 'date' | 'select' | 'checkbox';
  /** Non-null is what makes a field TEMPLATED, which is the only kind this page carries. */
  template_key: string | null;
  /** Raw JSON, not decoded — `FieldDefinition` casts neither this nor its choice colours. */
  options: string | null;
  /** The lexicographic rank the definitions are ordered by, NOT an integer position. */
  rank: string;
  created_by: number | null;
  created_at: string | null;
  updated_at: string | null;
}

/**
 * One entry of `colourMap` — `TaskFieldService::colourMap()`, keyed by field
 * id, and only for the fields whose choices carry a colour at all.
 */
export interface MineColourMapEntry {
  name: string;
  /** Choice value to colour. */
  colors: Record<string, string>;
}

/**
 * One entry of `assignable` — `MyTasksController::personalAssignable()`.
 * Exactly one entry, the reader themselves: the reader's own board is
 * private, and assigning something to yourself is how a personal task becomes
 * one of "mine" everywhere else. `[]` only when the directory cannot answer.
 */
export interface MineAssignableOption {
  id: number;
  name: string;
  initials: string;
  avatar: string | null;
}

/**
 * One entry of `promotedParents` — `PromotedSubtasks::parentsOf()`, keyed by
 * the SUB-TASK's id (app/Services/PromotedSubtasks.php:113-116): which task a
 * flat sub-task row came out of, for the chip on its right. `list` only.
 */
export interface MinePromotedParent {
  id: number;
  title: string;
}

// ─────────────────────────────────────────────────────────────────────────
// Calendar. `CalendarWindow` and `TimelineWindow` are two different shapes
// wearing similar names — one an object with properties, one a plain array.
// ─────────────────────────────────────────────────────────────────────────

/**
 * `App\Services\CalendarWindow` (app/Services/CalendarWindow.php:108-114) — a
 * `final class` with no `Arrayable`/`JsonSerializable`, and `MineWire`'s own
 * `slimCalendarStructure()` returns a non-array untouched, so only its six
 * `public readonly` properties survive `json_encode`.
 *
 * ⚠️ EVERY CONVENIENCE METHOD IS GONE ON THE WIRE. The Blade partials call
 * `isDay()`, `isWeek()`, `isYear()`, `isDays()`, `isMonth()`, `today()`,
 * `isOutside()`, `isCurrent()`, `switchTo()` and `days()` on this object —
 * none is a property, so none reaches React. `mode` alone answers every
 * `is*()` check; `today()` is `readerNow` formatted `Y-m-d`; `switchTo()`
 * built a URL from the reader's other choices and has no data-only
 * equivalent — a container has to rebuild it rather than call it.
 */
export interface MineCalendarWindow {
  mode: 'year' | 'month' | 'week' | 'days' | 'day' | 'schedule';
  /** Carbon — an ISO datetime string, never a nested object. */
  anchor: string;
  gridStart: string;
  gridEnd: string;
  /** How many days `MODE_DAYS` covers; carried in every mode. */
  span: number;
  /** The reader's own instant this window was built against, or null with no reader in scope (never null on this page). */
  now: string | null;
  /**
   * Carbon's day-of-week constant the grid starts on (0 = Sunday, 1 = Monday,
   * 6 = Saturday) — the server's half of the reader's week start. The client
   * draws from `reader.region.weekStart` (ISO); this is here because the
   * window crosses the wire whole.
   */
  firstDay: number;
}

/**
 * One calendar chip, AFTER `MineWire::slimCalendarChip()`.
 *
 * ⚠️ THIS IS NOT `CalendarChip::fromTask()`'s SHAPE ANY MORE. `facts` and
 * `url` are dropped outright; `labels`, `assignee` and `context` are replaced
 * on a TASK chip by `labelIds`/`assignedTo`/`spaceId` resolving against
 * `people`, `labels` and `spaces`; and every remaining key is omitted on its
 * ordinary value. A plain undated-in-a-month task chip ships `id`, `title`,
 * `due` and `spaceId`.
 *
 * ⚠️ TASK CHIP OR EVENT CHIP IS `id`. A Google (`GoogleEventChip::from()`) or
 * subscribed (`SubscribedEventChip::from()`) event has `id: null` — that IS
 * the read-only marker — and, having no facts to resolve against, keeps its
 * own `context` string and its `color`. A task chip has a numeric `id`, always
 * carries `spaceId`, and never carries `color` (its colour is a function of
 * `priority`, which is why `slimCalendarChip()` drops one whenever the other
 * is set).
 */
export interface MineCalendarChip {
  /** Null for a Google/subscribed event. */
  id: number | null;
  title: string;
  /** `Y-m-d`, or null for a chip with no due date (the `undated` list). */
  due: string | null;
  /**
   * Absent means an ordinary task. `Task::kind()` for a task; a fixed literal
   * for an event or a block.
   *
   * ⚠️ `'time_block'` IS `TimeBlockChip::TYPE` (app/Services/TimeBlockChip.php:44)
   * and it is NOT a `TaskKind` — a block is not a kind of task, it is a
   * personal claim on a stretch of one day. It survives `slimCalendarChip()`
   * because the "omit on default" rule there fires only for `'task'`
   * (app/Services/MineWire.php:2943-2945).
   */
  type?: Exclude<TaskKind, 'task'> | 'gcal' | 'ics' | 'time_block';
  /** Absent means not done. */
  done?: true;
  /**
   * Absent means `'medium'`. `''` on an event chip, which has no priority and
   * must not wear the medium default.
   */
  priority?: Exclude<MinePriority, 'medium'> | '';
  /**
   * A checked hex on an event chip. A task chip's colour is
   * `CalendarChip::PRIORITY_COLOUR`'s `var(--token)` for its `priority`, so
   * `slimCalendarChip()` drops one whenever the other is set and this is
   * absent — except on the one task whose `priority` column is null, which
   * ships `''` and keeps its colour, exactly as an event does.
   */
  color?: string;
  /** TASK CHIPS ONLY, and absent when the row has no rank. */
  rank?: string;
  /**
   * Absent means "read-only". Narrowed for `/mine`: every call site on this
   * page passes a real boolean (`in_array(...)`), never
   * `CalendarChip::fromTask()`'s page-wide `null`; an event hard-codes false.
   */
  can_edit?: true;
  /** `Y-m-d`. Absent on a one-day chip with only a due date. */
  start?: string;
  /** `H:i`. Absent means "all day". */
  time?: string;
  /** Absent whenever `time` is. */
  minutes?: number;
  /** Absent means it does not repeat. */
  repeats?: true;
  /** Coloured custom-field answers only — `TaskFieldService::colouredAnswers()`. Absent when there are none, and on every event. */
  fields?: Array<{ id?: number; name: string; value: string; color: string | null }>;
  /** TASK CHIPS ONLY — the board this task's row lives on. Resolve against `spaces`, or compare with the common `space.id`. */
  spaceId?: number;
  /**
   * PANEL CHIPS ONLY (`undated`/`overdue`) — the task's own `parent_task_id`,
   * absent on a top-level task and absent on every grid chip (`byDate`,
   * `spanRows`/`spanChips`/`barChips`, `agenda`/`daysAgenda`). The Arrange
   * panel's hierarchy flatten reads it; nothing else does, so the grid pays
   * nothing for it.
   */
  parentId?: number;
  /** TASK CHIPS ONLY, absent when the task has none. Resolve against `labels`. */
  labelIds?: number[];
  /** TASK CHIPS ONLY, absent when unassigned. Resolve against `people`. */
  assignedTo?: number;
  /**
   * EVENT CHIPS ONLY — the calendar's or subscription's own name. A task
   * chip's board name is `spaceId` resolved against `spaces` instead.
   */
  context?: string;
  /**
   * ⚠️ ALL BUT UNREACHABLE. `slimCalendarChip()` keeps these two only when it
   * was handed no facts, which on this page means an EVENT chip — and both
   * event builders leave them null/empty, so they are dropped anyway. They
   * survive here for the defensive case the method itself documents: a task
   * chip whose task really is missing from the facts map.
   */
  labels?: Array<{ name: string; color: string }>;
  assignee?: { name: string; initials: string };
  /** Google chips only. */
  event_id?: string;
  /** Google chips only. */
  event_hidden?: boolean;

  // ── TIME BLOCKS — `type: 'time_block'` only ─────────────────────────
  //
  // ⚠️ A BLOCK IS THE THIRD KIND OF NULL-`id` CHIP, beside the Google and
  // subscribed events, and `slimCalendarChip()` (app/Services/MineWire.php:2872)
  // never touches any key below — they pass through exactly as
  // `TimeBlockChip::from()` (app/Services/TimeBlockChip.php:111-289) wrote
  // them, nulls included. So `recurrence` is PRESENT AND NULL on a block that
  // repeats nothing, where every `?:` above means "the server dropped it".
  //
  // ⚠️ AND A BLOCK NEVER CARRIES `can_edit`. `TimeBlockChip` states it FALSE,
  // so the slimmer drops it — yet a block IS draggable. The gate is
  // `block_id`, never `can_edit`: `agenda.js:1466-1474` short-circuits on it
  // first and says why ("a time block is its owner's own, and there is no
  // other reader"). A port that reuses `chipDrag.ts`'s fail-closed
  // `data-can-edit === '1'` rule refuses every block its own gesture.

  /** THE BLOCK'S OWN IDENTITY, and the fork between `/blocks/{id}/…` and `/items/{id}/schedule`. Absent on every chip that is not a block. */
  block_id?: number;
  /** Where the block's task can be opened, or null when this reader has lost sight of it. Null and absent are the same answer. */
  open_url?: string | null;
  /** The same visibility answer said again, for Focus. */
  focus_url?: string | null;
  /** WHICH task this block names, or null for a bare block. */
  block_task?: number | null;
  /** Whether the ⋯ may offer to finish that task from here. */
  block_task_do?: boolean;
  /** Whether a clock may be started on that task — the weaker right of the two. */
  block_task_time?: boolean;
  /**
   * THE SERIES THIS BLOCK IS AN OCCURRENCE OF, or null.
   *
   * ⚠️ PRESENT EVEN WHEN NULL — see the note above. And it is the RULE ROW,
   * never the block's own `recurrence_id`: a block pointing at a rule this
   * reader cannot read draws no badge at all, rather than a badge with no
   * series behind it (`TimeBlockChip`'s own `$recurrence` note).
   */
  recurrence?: MineBlockRecurrence | null;
}

/**
 * A time block's repeat rule — `TimeBlockChip::from()`'s `$recurrence`
 * argument, whose own docblock types it
 * (app/Services/TimeBlockChip.php:72-73).
 *
 * ⚠️ THE PARTIAL SPLITS THIS IN TWO and a port must keep the split: `id`
 * becomes `data-block-recurrence` — the identity the ⋯ gates its rows on and
 * posts to, a bare integer that never depends on a parse — and the other four
 * become `data-block-repeat`, the payload the repeat editor opens on
 * (`calendar-chip.blade.php:412-415`). A rule whose shape failed to travel
 * still stops and still edits; it just opens on the defaults.
 */
export interface MineBlockRecurrence {
  id: number;
  frequency: string;
  interval: number;
  weekdays: string | null;
  ends_on: string | null;
}

/**
 * A bar's chip, referenced rather than repeated — `MineWire::dedupedSpanRows()`
 * and `dedupedSpanChips()` replace every task chip inside `spanRows`/
 * `spanChips` with this and seed the one copy into `barChips`, because a bar
 * crossing a fortnight otherwise serialises its chip fourteen times.
 *
 * ⚠️ `id` IS ALWAYS A NUMBER HERE. An EVENT bar (whose chip id is null) has
 * nothing to key a dictionary by and stays inline as a whole
 * `MineCalendarChip`, so `entry.id !== null` is what tells a reference from an
 * inline event.
 */
export interface MineChipRef {
  id: number;
}

// ─────────────────────────────────────────────────────────────────────────
// Day / multi-day agenda. `DayAgenda::forDay()` is `from()`'s own shape
// (app/Services/DayAgenda.php:125-138) plus `isToday`/`nowMinutes`;
// `MultiDayAgenda::forDays()` has its own return docblock. `MineWire` slims
// the chips inside them and re-runs `DayAgenda::recount()` /
// `MultiDayAgenda::recountDays()` afterwards, so `count`, `earlyCount` and
// `lateCount` describe the chips that actually shipped.
// ─────────────────────────────────────────────────────────────────────────

export interface MineAgendaHour {
  hour: number;
  label: string;
  /** `DayAgenda::BAND_EARLY`/`BAND_OPEN`/`BAND_LATE`. */
  band: 'early' | 'open' | 'late';
}

/** A timed chip once `DayAgenda`/`MultiDayAgenda` have laid it into a lane. */
export interface MineAgendaTimedChip extends MineCalendarChip {
  startMinutes: number;
  endMinutes: number;
  lane: number;
  lanes: number;
}

/** `agenda` — `DayAgenda::forWindow()`; null on every window but a single day. */
export interface MineDayAgenda {
  allDay: MineCalendarChip[];
  timed: MineAgendaTimedChip[];
  /** Always 24 entries, hour 0 to 23. */
  hours: MineAgendaHour[];
  earlyOpen: boolean;
  lateOpen: boolean;
  earlyCount: number;
  lateCount: number;
  /** Minutes from midnight the drawn grid begins at — 0 once the early band is unfolded. */
  windowStart: number;
  earlyMinutes: number;
  lateMinutes: number;
  firstHour: number;
  lastHour: number;
  /** How many chips this day holds in total. */
  count: number;
  isToday: boolean;
  /**
   * ⚠️ ALWAYS A REAL NUMBER, ON EVERY DAY — REVISED, this used to say "Null
   * on every day but today", which is backwards. `DayAgenda::forDay()`
   * (app/Services/DayAgenda.php:349-365) computes `$nowMinutes = ($now->hour
   * * 60) + $now->minute` unconditionally and layers it over whatever
   * `self::from()` returned on EVERY call, today or not, and says why in its
   * own comment: "the template draws the 'now' line only inside `isToday`,
   * and a null here would make it decide the same thing twice." `isToday` is
   * the only gate; this is never a second one.
   */
  nowMinutes: number;
}

export interface MineDaysAgendaColumn {
  key: string;
  /** Carbon — an ISO datetime string on the wire. */
  date: string;
  isToday: boolean;
  allDay: MineCalendarChip[];
  timed: MineAgendaTimedChip[];
  count: number;
}

/** `daysAgenda` — `MultiDayAgenda::forWindow()`; null on every window but the multi-day one. */
export interface MineDaysAgenda {
  days: MineDaysAgendaColumn[];
  /** One ruler for every column — taken from the last day laid out, per the method's own docblock. Always 24 entries. */
  hours: MineAgendaHour[];
  earlyOpen: boolean;
  lateOpen: boolean;
  earlyCount: number;
  lateCount: number;
  windowStart: number;
  earlyMinutes: number;
  lateMinutes: number;
  firstHour: number;
  lastHour: number;
  count: number;
  /**
   * The reader's own clock, in minutes from midnight — unconditional here
   * too (`MultiDayAgenda::forDays()`, app/Services/MultiDayAgenda.php:195),
   * for the identical reason `MineDayAgenda.nowMinutes` states: which column
   * gets the "now" line is `isToday`'s question alone, never this one's.
   */
  nowMinutes: number;
  bandRows: number;
}

// ─────────────────────────────────────────────────────────────────────────
// Multi-day bars. `CalendarSpans::plan()`'s three keys become `byDate`,
// `spanRows` and `spanChips`, and `MineWire` adds a fourth, `barChips`.
// ─────────────────────────────────────────────────────────────────────────

/**
 * How wide a bar is drawn in one cell — `CalendarSpans`'s private `segment()`
 * (app/Services/CalendarSpans.php:230-244). THE GEOMETRY IS UNTOUCHED by the
 * wire format; only the chip beside it became a reference.
 */
export interface MineSpanGeometry {
  /** How many grid cells wide this segment is drawn. */
  cells: number;
  /** Whether the task's own start date is this cell — a bar clipped by the window or a week boundary has no grip here. */
  starts: boolean;
  ends: boolean;
}

/** A lane a bar merely passes through — a spacer on a wide screen, the only copy of the chip stacked on a phone. */
export interface MineSpanContinuationFlag {
  continues: true;
}

/**
 * One lane of `spanRows[day]`. `null` for a lane nothing crosses below an
 * occupied one — AND for a bar dropped past the page's ceiling, which becomes
 * `null` IN PLACE rather than a removed index, because two bars crossing the
 * same week must keep the same vertical position in every cell.
 */
export type MineSpanLane =
  | ((MineChipRef | { chip: MineCalendarChip }) & MineSpanGeometry)
  | ((MineChipRef | { chip: MineCalendarChip }) & MineSpanContinuationFlag)
  | null;

/**
 * One entry of `spanChips[day]` — a reference for a task bar, the whole chip
 * inline for an event bar. See `MineChipRef` for the discriminant.
 */
export type MineSpanChipEntry = MineChipRef | MineCalendarChip;

// ─────────────────────────────────────────────────────────────────────────
// The year grid. `CalendarYear::build()`'s own documented return shape
// (app/Services/CalendarYear.php:59-69) — no chips inside it, so the wire
// format leaves it exactly as the service built it.
// ─────────────────────────────────────────────────────────────────────────

export interface MineYearCell {
  day: number;
  /** `Y-m-d`. */
  key: string;
  /** `d/m/Y`, built once here rather than 365 times in a template. */
  label: string;
  count: number;
  /** 0-3, `CalendarYear::level()`. */
  level: number;
  today: boolean;
}

export interface MineYearMonth {
  /** `Y-m`. */
  key: string;
  name: string;
  /** Reading order; `null` pads the days before the 1st. */
  cells: Array<MineYearCell | null>;
}

/** `year` — `CalendarYear::build()`; null on every window but a full year. */
export interface MineYear {
  /** The seven weekday initials, Monday first. */
  headers: string[];
  months: MineYearMonth[];
  total: number;
  busiest: number;
  /** `Y-m-d` — where the grid's one roving tab stop starts. */
  focus: string;
}

// ─────────────────────────────────────────────────────────────────────────
// The running clock. `TaskTimeService::openRunFacts()`'s own documented
// return shape (app/Services/TaskTimeService.php:1005-1011), passed through
// untouched.
// ─────────────────────────────────────────────────────────────────────────

/** `openRun`; null when nothing is running, or on an instance whose runs table does not exist yet. */
export interface MineOpenRun {
  task_id: number;
  /** Already a formatted string, not a bare Carbon — read runChip.ts's `runFrom()` before assuming a format. */
  started_at: string;
  elapsed_seconds: number;
  elapsed_minutes: number;
  unattended: boolean;
  proposed_minutes: number | null;
  /** The redacted placeholder sentence when the task is no longer readable by this reader — never absent. */
  title: string;
  /** Null exactly when `title` is the redacted placeholder. */
  url: string | null;
  /** The server's own words ("1h20"), which runChip.ts replaces with a ticking clock on first paint. */
  elapsed_said: string;
  can_stop: boolean;
  can_discard: boolean;
  /** `TaskTimeService::runPayload()`'s tenth key, unchanged through `openRunFacts()` — see that method's own docblock. Whether the clock is held; `elapsed_seconds` above already stops advancing while this is `true`. */
  paused: boolean;
}

// ─────────────────────────────────────────────────────────────────────────
// Timeline.
// ─────────────────────────────────────────────────────────────────────────

/**
 * `TimelineWindow::from()`'s own documented shape
 * (app/Services/TimelineWindow.php:108-109, built at :297-303) — a plain
 * array, so (unlike `MineCalendarWindow` above) every key really does cross
 * the wire. `start`/`end` are Carbon INSTANTS, so ISO datetime strings rather
 * than the `Y-m-d` the tasks were measured with.
 */
export interface MineTimelineWindow {
  start: string;
  end: string;
  days: number;
  unit: 'day' | 'week';
  columns: number;
}

/**
 * One entry of `dependencyLinks` — `TaskDependencyService::linksAmong()`,
 * filtered by `MineWire::linksAmongKept()` to the links with AT LEAST ONE end
 * this response carries. Which of them become arrows and which become a
 * number on a bar is `GanttLinks::plan()`'s decision, not the wire's.
 */
export interface MineDependencyLink {
  blocker: number;
  blocked: number;
}

// ─────────────────────────────────────────────────────────────────────────
// Board lanes.
// ─────────────────────────────────────────────────────────────────────────

/**
 * A board lane — `App\Services\Mine\MineArea`, not rows.
 *
 * ⚠️ IDS, NOT TASKS, AND A `total` THAT CAN BE NULL. `byArea` used to re-ship
 * the very rows `tasks` already carries (measured two bytes apart at 500
 * cards); it is an ordered list of task ids resolved against `tasks` on the
 * client now. `total` is the lane's TRUE size where the response held the
 * whole matching set, and `null` on a paged response, where a `GROUP BY` over
 * everything matching is a query nobody ran — `ids` is what you have, and the
 * page-level `hasMore`/`cursor` say whether there is more. Never read it as a
 * count of `ids`: the two are the same number only when it is not null.
 *
 * The extra three fields arrive for the six DERIVED groupings
 * (`MineArea::fromBuckets()` — assignee, label, priority, deadline, workspace,
 * `field.<id>`), which carry their own heading because no `sections` row can
 * resolve one; a SECTION lane (`MineArea::fromSections()`) has none of them.
 */
export interface MineLane {
  /** Ordered task ids, every one resolvable against this response's `tasks`. */
  ids: number[];
  /** The lane's real size, or `null` where this response cannot know it. */
  total: number | null;
  /** Derived lanes only — the bucket's own answer, what its colour is keyed by. */
  key?: string;
  /** Derived lanes only — a heading read off the data, or null. */
  name?: string | null;
  /**
   * Derived lanes only — the `lang/` key the heading was built from, or null.
   *
   * ⚠️ `name` AND `nameKey` ARE NOW BOTH SET ON A BOARD RESPONSE, and the
   * "exactly one of the two" this comment used to promise is true only of raw
   * `MineArea::fromBuckets()` output. `MineWire::resolveLaneNames()` resolves
   * the sentence server-side before it ships and leaves the key beside it,
   * because a board on `?group=due` drew columns headed `APP.WINDOW_OVERDUE`:
   * the browser's translator is the `js` group with BARE keys, `TaskGrouping`
   * emits FULL Laravel keys (`app.window_overdue`), and 14 of the 17 keys
   * involved exist only in the root group, which no browser can reach.
   *
   * ⚠️ AND THE KEY STAYS BECAUSE IT IS STILL LOAD-BEARING — it is the
   * discriminator that keeps the unanswered bucket, whose `key` is the literal
   * word `none`, from being painted in the colour of a real choice spelled the
   * same way (`board.blade.php:243-248`). Read `name`; branch on `nameKey`.
   */
  nameKey?: string | null;
  /**
   * Where this entry sits in its grouping's CANONICAL order — stage 5c, and
   * read by nothing on screen: the hosts draw `listGroups` and `laneOrder` in
   * the order the wire hands them (`ListHost.tsx`: "never re-sorted,
   * re-filtered or re-bucketed here: the wire's own order is the reading
   * order"). This exists for ONE reader, `useMineFetchMore.ts`, which has to
   * place an entry a later page introduces.
   *
   * ⚠️ WITHOUT IT A PAGE-2 BUCKET LANDS AT THE BOTTOM. A response carries only
   * the NON-EMPTY buckets of the rows it holds, so
   * `/mine?view=list&group=priority&sort=label` whose first alphabetical page
   * happens to contain no urgent task ships `[High, Medium, Low, No priority]`
   * — and an `Urgent` heading arriving on page 2 was appended after "No
   * priority", below every bucket it outranks.
   *
   * ⚠️ AND IT IS A VALUE, NOT AN INDEX INTO A COMPLETE LIST, because for five
   * of the nine derived groupings the complete list is not knowable from one
   * page: `assignee`, `creator`, `label`, `space` and `field.<id>` are named BY
   * THE DATA and ordered among whichever names a response happened to hold.
   * `MineWire::canonicalOrderFor()` restates the value `TaskGrouping`'s own
   * comparators already sort by, so the two cannot drift.
   *
   * Absent under SECTION grouping, whose order is the reader's own arrangement
   * and must never be re-derived.
   */
  order?: number | string;
  /**
   * This entry sorts after every other, whatever its `order` — the nameless
   * "unanswered" sentinel every derived grouping appends last.
   */
  orderLast?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────
// "Shaped like a map, ships as an array when empty."
//
// ⚠️ EVERY ONE OF THESE IS A PHP ARRAY KEYED BY SOMETHING THAT IS NOT A
// ZERO-BASED SEQUENCE — a task id, a tenant id, a `Y-m-d`, a lane key — so it
// serialises to a JSON OBJECT with string keys whenever it holds anything, and
// to `[]` (never `{}`) when it is empty, because an empty PHP array always
// serialises to a JSON array regardless of what it "means". Narrow with
// `Array.isArray()` before indexing.
// ─────────────────────────────────────────────────────────────────────────

/** `people`, keyed by admin id. */
export type MinePeople = Record<string, MinePerson> | [];

/**
 * Board columns, keyed the way `board.blade.php`'s own `hideKey` keys them —
 * a section id as a string, `""` for unsectioned (`MineArea::fromSections()`),
 * or a bucket's `nameKey ?? key` (`MineArea::fromBuckets()`).
 */
export type MineByArea = Record<string, MineLane> | [];

/** `CalendarSpans::plan()['byDate']` — non-bar chips keyed by `Y-m-d`. */
export type MineByDate = Record<string, MineCalendarChip[]> | [];

/** `CalendarSpans::plan()['rows']` — one lane strip per `Y-m-d` this window's bars cross. */
export type MineSpanRows = Record<string, MineSpanLane[]> | [];

/** `CalendarSpans::plan()['covering']` — every bar, against every `Y-m-d` day it crosses. */
export type MineSpanChips = Record<string, MineSpanChipEntry[]> | [];

/** `barChips` — the one full copy of each task bar's chip, keyed by task id. `MineWire`'s own key, not one of the controller's. */
export type MineBarChips = Record<string, MineCalendarChip> | [];

/** `fieldValues`, keyed by task id then by CANONICAL field id — `TaskFieldService::valuesAcrossSpaces()`. */
export type MineFieldValues = Record<string, Record<string, string>> | [];

/** `colourMap`, keyed by field id, and only for fields whose choices carry a colour. */
export type MineColourMap = Record<string, MineColourMapEntry> | [];

/** `blocked` — OPEN BLOCKER COUNTS, keyed by task id, sparse: a task with none is absent, never `0`. */
export type MineBlocked = Record<string, number> | [];

/** `subtasks` — the row dictionary `subtasksByParent`/`allSubtasksByParent` reference into, keyed by task id. */
export type MineSubtasks = Record<string, MineTaskRow> | [];

/** `subtasksByParent` / `allSubtasksByParent` — ordered child ids, keyed by PARENT id, and only for parents this response carries a row for. */
export type MineSubtasksByParent = Record<string, number[]> | [];

/**
 * `subtasksDeeper` — how many children of its own each DRAWN CHILD has, keyed
 * by that child's id. Timeline only; a child with none has no entry.
 *
 * ⚠️ `| []` FOR THE SAME REASON `MineSubtasksByParent` CARRIES IT: PHP encodes
 * an empty associative array as `[]`, not `{}`, and a chart with nothing
 * folded anywhere ships exactly that.
 */
export type MineSubtasksDeeper = Record<string, number> | [];

/**
 * `subtreeHeights` — how deep the branch under a task runs, keyed by task
 * id, sparse: a leaf (height 0) is absent, never `0`. `list` only.
 *
 * ⚠️ A LIST-ONLY KEY ADDED ALONGSIDE `MineWire::listProps()`, IN PARALLEL
 * WITH THIS FILE — typed ahead of that change landing, not after, so a
 * container has the shape the moment it does. `MineWire::PROPS_BY_VIEW['list']`
 * is what actually admits it onto the wire; this type does not wait for that
 * commit to exist to be correct about what the key will hold.
 *
 * ⚠️ THE SAME NUMBER `data-subtree-height` PUTS ON A ROW TODAY, MOVED SERVER
 * SIDE. `list.blade.php:288-320` computes it by walking the tree recursively,
 * once per row on every render, and says why a client cannot get away with
 * doing less: `list-dnd.js`'s own `heightOnScreen()`
 * (resources/js/app/list-dnd.js:1839-1856) used to walk the rows already on
 * SCREEN instead — sound while the list drew every level, wrong once it
 * draws two and folds the rest, where a branch four deep on screen reports 0
 * and the indent button stays live on a move the server refuses with a 422.
 * Shipping the number itself is what lets a React list skip both the DOM
 * walk and the recursion.
 *
 * ⚠️ OVER THE UNFILTERED TREE, LIKE `allSubtasksByParent` — AND FOR THE
 * IDENTICAL REASON. `list.blade.php`'s own `$subtreeTree` prefers
 * `$allSubtasksByParent` over the FILTERED `$subtasksByParent` precisely
 * because a height read off a branch `SpaceFilters` narrowed would light the
 * indent button on a row whose real branch is already `TaskTree::MAX_DEPTH`
 * deep — the same 422 `MineListProps.allSubtasksByParent`'s own comment
 * names. Resolve a drag-and-drop indent decision against THIS map, never by
 * walking the filtered `subtasksByParent`.
 */
export type MineSubtreeHeights = Record<string, number> | [];

/** `promotedParents`, keyed by the promoted SUB-TASK's id. */
export type MinePromotedParents = Record<string, MinePromotedParent> | [];

/** `promotedIds` — a set: `{ [taskId]: true }`, keyed by the promoted sub-task's id. */
export type MinePromotedIds = Record<string, true> | [];

/** `workspaces` — `Workspaces::names()`, keyed by tenant id. Realistically never empty: reaching this page needs a membership. */
export type MineWorkspaces = Record<string, string> | [];

// ─────────────────────────────────────────────────────────────────────────
// The page.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Each arm's own count, for the app bar and for list/board/timeline's
 * "Assigned to me" heading.
 *
 * ⚠️ `count` IS WHAT SHIPPED, `total` IS WHAT EXISTS. `assignedSummary.count`
 * used to be taken from the UNCAPPED controller array, so a truncated
 * response reported 750 over a page carrying 450. And `total` follows the same
 * rule as every other `total` on this wire (`MineWire::wholeSetInHand()`): an
 * integer only where the whole matching set was in hand, `null` on a windowed
 * page, where the arm's true size is a `COUNT` nobody ran.
 */
export interface MineArmSummary {
  count: number;
  total: number | null;
}

/** `assignedSummary` — the arm summary plus the one heading, common to every view rather than four copies that could drift. */
export interface MineAssignedSummary extends MineArmSummary {
  label: string;
}

/**
 * The 35 keys every `/mine` response carries, whatever the view —
 * `MineWire::COMMON_KEYS` (app/Services/MineWire.php:448-475) plus the ten
 * `commonProps()` computes rather than copies.
 */
export interface MineCommonProps {
  // ── Which question this page is answering ────────────────────────────
  /** Which of the four board-shaped screens is on. Narrowed to a literal by each view's own props below — narrow on this. */
  view: MineView;
  /** Which of the reader's workload this page is narrowed to. `MyTaskQuery::scopeFrom()`. */
  scope: MineScope;
  /** The order the list/board draw in. */
  sort: MineSort;
  /** Which tasks are on screen at all — a different question from `sort`. */
  filters: MineFilters;
  /** The list is empty only because its default hides completed tasks, and there are some — the empty state offers "Show completed". */
  hiddenDone?: boolean;
  /** Which orders this screen offers, custom-field keys included — `TaskSort::withFields()`. */
  sortOptions: string[];
  /** Which heading a row sits under. `'section'` is the board's own sections. */
  grouping: MineGrouping;
  /** Which groupings this screen offers, custom-field keys included — `TaskGrouping::withFields()`. */
  groupOptions: string[];
  /** See `MineSortQuery` — sent, and (on this page) never read. */
  sortQuery: MineSortQuery;

  // ── Saved views ──────────────────────────────────────────────────────
  /** This reader's named arrangements for the workload on screen, matched on scope as well as state. `TaskSavedViewService::forMine()`. */
  savedViews: MineSavedView[];
  /** The one saved view that matches what is currently on screen, if any. */
  savedViewCurrent: MineSavedView | null;
  /** The canonical state a "Save" from here would write — `ViewState::canonical()`, possibly `''`. */
  savedViewState: string;
  /** Whether the Board tab must name itself explicitly rather than link to a bare `/mine`. `ViewPreference::claimsBareUrl()`. */
  bareUrlClaimed: boolean;

  // ── Workspaces ───────────────────────────────────────────────────────
  /** Whether the list/board draw a Workspace column at all — `Workspaces::several()`. Also what decides whether a row carries `workspaceName`. */
  workspaceColumn: boolean;
  /** Every workspace name this reader belongs to, keyed by tenant id. */
  workspaces: MineWorkspaces;
  /**
   * Which workspace pill is lit, or null for "all". `NarrowsToWorkspace`.
   *
   * ⚠️ THE BLADE PARTIAL NAMED FOR THIS PROP DOES NOT READ IT.
   * `workspace-lens.blade.php` re-derives the same fact from
   * `request()->query('workspace')` and `Workspaces::names()`. That has no
   * equivalent once there is no `request()` to read: a container needs this
   * prop together with `workspaces` to reconstruct what that partial does
   * inline.
   */
  workspaceLens: number | null;

  // ── View state the browser writes back ───────────────────────────────
  /** What `view-state.js` should POST back on this reader's next write, or null when this load was itself answered from stored state. `ViewState::isExplicit()`. */
  rememberState: string | null;
  /** The board `rememberState` is keyed on — always the reader's personal space id. */
  rememberSpaceId: number;
  /**
   * Every space this reader may see, for the live channel subscription — not
   * the spaces currently drawn, because a task can be assigned to them a
   * minute from now from a board that is not on the page yet.
   * `TaskAccessService::visibleSpaceIds()`.
   */
  liveSpaceIds: number[];

  // ── Permissions and chrome ───────────────────────────────────────────
  /**
   * ⚠️ ALWAYS `true` ON `/mine`, BUT NOT ON A BOARD, WHICH IS WHY THIS IS NOW
   * A PLAIN BOOLEAN. `MyTasksController.php:832`: "Their own board, always:
   * the personal space cannot exist without module edit rights in the first
   * place." That guarantee still holds for `/mine` — it is the reader's own
   * space — and it is exactly what the literal type used to record, with its
   * own "widen if this is ever reused elsewhere". Page 12 is that reuse: a
   * shared board has readers who may not write to it, so the literal would
   * have refused the only payload a viewer can be sent.
   *
   * ⚠️ AND IT IS THE PAGE-WIDE FALLBACK, NOT A ROW'S ANSWER. A row carries its
   * own `canEdit`; read THAT for anything tied to a task, and this only for a
   * board-level affordance no row can answer (a section rename, an "add task
   * here"). `editableSpaceIds` is the per-board version.
   */
  canEdit: boolean;
  /** Which boards on this page the reader may write to — per space, because this page spans boards held under different roles. */
  editableSpaceIds: number[];
  /** `'tasks-page'`. No `tasks-wide`: the width of the page is not the view's to choose. */
  bodyClass: string;
  // No `translations`: `PijuT` reads the `resources/js/lang/{locale}.js` entry.

  // ── Vocabularies ─────────────────────────────────────────────────────
  /** The filter panel's label vocabulary, and what a row's `labelIds` resolve against. */
  labels: MineLabelOption[];
  /**
   * The reader's OWN label vocabulary — the `labels` rows on their personal
   * board, which is what a row's `mineLabelIds` resolve against and the only
   * set `/mine/items/{id}/labels` accepts.
   *
   * ⚠️ ADDITIVE. `labels` above keeps its whole meaning: the row's board
   * labels stay visible and editable exactly as they are today, and this is
   * the second group in the same menu — not a replacement for the first.
   */
  mineLabels: MineLabelOption[];
  /** Every board a row on this response could name, plus the filter panel's board vocabulary. See `MineSpaceListItem`. */
  spaces: MineSpaceListItem[];
  /** The reader's own personal board. `null` only if the controller had none, which cannot happen on `/mine`. */
  space: MineSpaceRef | null;

  // ── The reader's clock ───────────────────────────────────────────────
  /**
   * The reader's own instant, read once for the whole page from
   * `HostClock::nowFor()` — AGENTS.md's rule, and what every row's `overdue`
   * was already decided against server-side. A raw `Carbon`, so a plain ISO
   * datetime string on the wire.
   */
  readerNow: string;

  // ── The page's own facts ─────────────────────────────────────────────
  /**
   * `MyTaskQuery`'s keyset cursor over the order it actually ran, reported
   * verbatim. Null on `calendar`/`timeline` (never handed a window at all),
   * on a last page, and on a page the display cap withheld one from.
   */
  cursor: string | null;
  /** Whether rows exist past this response — the window's own answer OR rows `MineWire` itself dropped. */
  hasMore: boolean;
  /** `hasMore && cursor === null`: more exists and no cursor can reach it. What the display cap looks like on the wire. */
  truncated: boolean;
  /**
   * ⚠️ THE WINDOW'S OWN SIZE, NOT `MineWire::PAGE_SIZE`. They are the same
   * number for a container asking for an ordinary page, and they are NOT for
   * the last page of a sequence, which `MyTaskQuery::bounded()` clamps onto
   * `displayCap`. A container that kept page 1's number would describe the
   * final page as bigger than it is — re-read it from every response.
   */
  ceiling: number;
  /** `MineWire::DISPLAY_CAP` — how far paging can go at all. Read together with `ceiling`. */
  displayCap: number;
  /**
   * How many rows exist, or `null` when this response cannot know —
   * `MineWire::wholeSetInHand()`, the one test every `total` on this wire is
   * decided by (this one, both arm summaries', and every `MineLane`'s). An
   * integer exactly when the whole matching set was in hand: no window at all,
   * or a FIRST page the database had nothing past. `hasMore` false on page 3
   * of 3 is not enough — the size across all three is a number that response
   * never saw.
   */
  total: number | null;
  /**
   * The container contract's own `only:` list for a fetch-more request —
   * `MineWire::fetchMoreOnly($view)`, shipped rather than retyped in
   * TypeScript. Pass it straight to Inertia's `only`.
   */
  fetchMoreOnly: string[];
  /** The reader's own arm: what shipped, and what exists. */
  ownSummary: MineArmSummary;
  /** The other arm, plus its heading. */
  assignedSummary: MineAssignedSummary;
}

/**
 * `list` — `MineWire::PROPS_BY_VIEW['list']`, 17 keys plus `subtreeHeights`
 * (a parallel, in-flight addition to `MineWire::listProps()` — see that
 * field's own docblock on `MineSubtreeHeights`), over the common 35.
 */
export interface MineListProps extends MineCommonProps {
  view: 'list';
  /** The reader's own board's rows. Sub-tasks folded under an on-page parent are excluded on THIS view only. */
  tasks: MineTaskRow[];
  /** One more column: work assigned to the reader on boards they do not arrange from here. */
  assignedGroup: MineAssignedGroup;
  /** Assignees AND creators for every row on this response, keyed by admin id. */
  people: MinePeople;
  /** The reader's pins, newest first, whole rows. The band draws them; `tasks` still names them, so the list skips their ids. */
  pinned: MineTaskRow[];
  /** The reader's own board's sections — this view's headings. */
  sections: MineSection[];
  /** Which columns the list draws, and in what order. */
  columnOrder: MineColumnOrderItem[];
  /** The reader's own board's TEMPLATED field definitions. */
  fields: MineFieldDefinition[];
  /** Every kept row's answers, keyed by task id then canonical field id. */
  fieldValues: MineFieldValues;
  /** Which of those fields colour a choice, and what each choice's colour is. */
  colourMap: MineColourMap;
  /** The list's people picker — one entry, the reader. See `MineAssignableOption`. */
  assignable: MineAssignableOption[];
  /** The board the two option-driven cells (sections, people) belong to: the reader's own. A row from any other board draws them read-only. */
  pickerSpaceId: number | null;
  /**
   * Whether the reader belongs in the collaborators column of this surface —
   * `MineWire::rowContext()`, and the SAME fact the discs on every row were
   * built from.
   *
   * `false` on `/mine`: every row there is already the reader's own work, so
   * `TaskSort::COLLABORATORS` means "other people" and their own disc would
   * sit on every row of the assigned arm. `true` on a board, whose column
   * answers "who is on this card" — `BoardWireData::for()` sets it, and the
   * drawer has always listed the reader.
   *
   * ⚠️ READ BY THE ADD MENU, NOT BY THE DISCS. The discs are already resolved
   * server-side (`MineTaskRow.collaboratorIds`); what this decides in the
   * browser is whether `collaboratorOptionsFor()` offers the reader — see its
   * own note on why `assignable[0]` cannot answer that on a board.
   */
  collaboratorsIncludeReader: boolean;
  /** Every sub-task row the two maps below reference, keyed by task id. */
  subtasks: MineSubtasks;
  /** The reader's FILTERED tree — which children to draw under each kept parent. */
  subtasksByParent: MineSubtasksByParent;
  /**
   * ⚠️ THE TREE AS IT REALLY IS, filters and all — the one map that must not
   * be narrowed by `SpaceFilters`, because `data-subtree-height` decides
   * whether a row may be indented and the endpoint answers a wrong guess with
   * a 422. Both maps ARE narrowed to parents this response carries a row for.
   * `subtreeHeights` below is that same height, precomputed — read THAT for
   * a drag-and-drop decision rather than walking this map by hand.
   */
  allSubtasksByParent: MineSubtasksByParent;
  /** Every kept row's own branch depth, over the SAME unfiltered tree as `allSubtasksByParent`. See `MineSubtreeHeights`. */
  subtreeHeights: MineSubtreeHeights;
  /**
   * `TaskTree::MAX_DEPTH` — how deep a branch may nest at all, list-only like
   * `subtreeHeights` beside it (board's card drag has no nest gesture).
   *
   * ⚠️ THE PROP `rowDrag.ts`'s OWN `maxDepth()` DOCBLOCK NAMED AND DID NOT
   * YET HAVE. It used to read `window.TASKS_MAX_DEPTH`, a bare global
   * `my-tasks.blade.php:628-631` wrote before round 5 (`b2aced05`) deleted
   * that file — nothing writes the global any more, so the client-side
   * refusal it drove never fires and a reader learns of an over-deep nest
   * only from the server's own 422.
   *
   * ⚠️ IT REACHES `rowDrag.ts` AS A HANDLER, NOT AS A READ OF THE DOCUMENT.
   * `ListHost.tsx` reads this key off its own props and answers
   * `MineRowDragHandlers.maxDepth()` with it; the engine asks on the frame. It
   * briefly parsed `<script data-page>` instead, which does not work on an SPA:
   * Blade writes that tag ONCE and Inertia's runtime only ever reads it
   * (`getInitialPageFromDOM`), so it holds the FIRST document's props for the
   * whole session. Since this key is list-only while `/`, `/plan` and `/mine`
   * are all `Chrome::REACT_EXACT`, the reader who lands anywhere else and walks
   * to the list is the COMMON case, not the edge — and the miss is permissive,
   * so the over-deep nest was offered and then refused with a 422. Found by
   * review, 2026-09-18; see `MineRowDragHandlers.maxDepth`'s own docblock.
   *
   * ⚠️ OPTIONAL ON PURPOSE, THOUGH `MineWire::listProps()` ALWAYS SENDS IT.
   * `ListHost.tsx` passes `?? 0` and `rowDrag.ts` treats `0` as "no stated
   * maximum, the server decides" — the identical safety fallback
   * `window.TASKS_MAX_DEPTH` answered with before this prop existed. Typed to
   * match that tolerance rather than promise a guarantee a fixture built
   * before this key existed cannot keep.
   */
  maxDepth?: number;
  /** Filtered grandchildren counts; their rows are deliberately omitted from subtasks. */
  nestedSubtaskCounts?: Record<string, { done: number; total: number }>;
  /**
   * Each kept CHILD row's own UNFILTERED open-child count, for the tick's
   * glyph — `MineWire::openSubtaskCountsFor()`. Zero is omitted, like
   * `nestedSubtaskCounts` above. See
   * dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md's table
   * entry for `MineListRow` child.
   */
  openSubtaskCounts?: Record<string, number>;
  /** Which task each flat sub-task row came out of, for the chip on its right. */
  promotedParents: MinePromotedParents;
  /** Which rows on this page are sub-tasks standing on their own. */
  promotedIds: MinePromotedIds;
  /** Which task ids repeat — a plain list, because the value was always `true`. */
  repeats: number[];
  /** Open-blocker counts, sparse. Sub-tasks are in it: a branch's rows can be blocked like any other. */
  blocked: MineBlocked;
  /** This view's own headings, in reading order. See `MineListGroup`. */
  listGroups: MineListGroup[];
  /** Every section a kept row names, by id. See `MineSectionNames`. */
  sectionNames: MineSectionNames;
}

/**
 * `sectionNames` — section id → the section's own name, for every section a
 * row on this response names.
 *
 * ⚠️ A SUPERSET OF `sections`, AND THE SINGLE SOURCE — never read `sections`
 * first and fall back to this. `sections` is the READER'S OWN board's
 * sections, which is what the list's headings are made of; this dictionary is
 * seeded whole from those and then completed for any `sectionId` they do not
 * cover, so a row from a board the reader does not arrange can still say which
 * section it sits in.
 *
 * ⚠️ WHICH IS THE ONLY PLACE THAT FACT IS WRITTEN ON THIS PAGE.
 * `list-row.blade.php:423-429` draws a static `fa-layer-group` chip whose
 * tooltip and `aria-label` are this name, for every row the reader does not
 * arrange, and says why: "on a My tasks row, drawn outside the heading of the
 * board it came from, this is the only place the section is written at all —
 * a FACT, and a fact does not live in a group that appears on hover."
 */
export type MineSectionNames = Record<string, string> | [];

/**
 * One entry of `listGroups` — `App\Services\MineWire::listGroups()`, the
 * list's own section headings and derived buckets.
 *
 * ⚠️ AN ORDERED LIST, WHERE `byArea` IS A MAP, and the difference is not
 * cosmetic. A board resolves a lane by id, so a map is the right shape there;
 * here the order IS the reading order — a section's own `task_sections` order,
 * or `TaskGrouping`'s reading order for anything derived — and a JSON object
 * promises none.
 *
 * ⚠️ THE CLIENT MUST NOT COMPUTE THIS ITSELF, and could not if it tried. Two
 * separate reasons, both worth stating because each alone would be enough:
 * `TaskGrouping::group()` (`app/Services/TaskGrouping.php:505-527`) is nine
 * bucketing strategies with `DueBucket`'s own reading order and unanswered
 * buckets carrying a translation key rather than a name; and the cross-arm
 * ORDER is unreconstructable here — `MyTasksController` sorts the merged set
 * (`:411`) and only then splits it into `tasks`/`assignedGroup.tasks` by
 * membership (`:439-450`), so each arm is a subsequence of one order with the
 * interleaving lost. `list.blade.php:186-206` re-merges and re-sorts in PHP;
 * a browser has neither the comparator nor the facts to. (`resort.js` is the
 * twin of `TaskSort`, but it reads `data-*` attributes off DOM nodes that a
 * React row deliberately does not carry.)
 *
 * ⚠️ `name` ARRIVES TRANSLATED, unlike `MineLane`'s `name`/`nameKey` pair —
 * `listGroups()` calls `__()` server-side, so there is no key to look up.
 *
 * The optional fields split by which branch built the entry: `description`,
 * `color` and `wipLimit` reach a REAL SECTION only; `key` and `color` reach a
 * DERIVED bucket only. The unsectioned bucket (`id: ''`) and a derived bucket
 * are both `isReal: false` — `id`'s own shape is what tells them apart.
 */
export interface MineListGroup {
  /**
   * `''` for unsectioned, a section id as a string, or `g:` + the bucket's own
   * `nameKey ?? key`. ⚠️ The `g:` namespace is load-bearing: `list-sections.js`
   * remembers folded headings by this id, so a derived bucket sharing a real
   * section's numeric id would fold a heading the reader never touched.
   */
  id: string;
  /** Already in this reader's locale. */
  name: string;
  /** A row in `task_sections` — only a real section may be renamed, reordered or dropped into. */
  isReal: boolean;
  /** The board's done column. Always stated, even when false. */
  isDone: boolean;
  /** Section only, and omitted when it has none. */
  description?: string;
  /** A section's own colour, or a derived bucket's — omitted when neither has one. */
  color?: string;
  /** Section only, omitted when the section has no limit. */
  wipLimit?: number;
  /** Derived bucket only — the bucket's own answer, which is what `color` is keyed by. */
  key?: string;
  /**
   * Ordered task ids. Resolvable against `tasks` alone under section grouping;
   * against `tasks` AND `assignedGroup.tasks` under any other, because those
   * two are merged before the buckets are cut.
   */
  ids: number[];
  /**
   * Where this entry sits in its grouping's CANONICAL order — stage 5c, and
   * read by nothing on screen: the hosts draw `listGroups` and `laneOrder` in
   * the order the wire hands them (`ListHost.tsx`: "never re-sorted,
   * re-filtered or re-bucketed here: the wire's own order is the reading
   * order"). This exists for ONE reader, `useMineFetchMore.ts`, which has to
   * place an entry a later page introduces.
   *
   * ⚠️ WITHOUT IT A PAGE-2 BUCKET LANDS AT THE BOTTOM. A response carries only
   * the NON-EMPTY buckets of the rows it holds, so
   * `/mine?view=list&group=priority&sort=label` whose first alphabetical page
   * happens to contain no urgent task ships `[High, Medium, Low, No priority]`
   * — and an `Urgent` heading arriving on page 2 was appended after "No
   * priority", below every bucket it outranks.
   *
   * ⚠️ AND IT IS A VALUE, NOT AN INDEX INTO A COMPLETE LIST, because for five
   * of the nine derived groupings the complete list is not knowable from one
   * page: `assignee`, `creator`, `label`, `space` and `field.<id>` are named BY
   * THE DATA and ordered among whichever names a response happened to hold.
   * `MineWire::canonicalOrderFor()` restates the value `TaskGrouping`'s own
   * comparators already sort by, so the two cannot drift.
   *
   * Absent under SECTION grouping, whose order is the reader's own arrangement
   * and must never be re-derived.
   */
  order?: number | string;
  /**
   * This entry sorts after every other, whatever its `order` — the nameless
   * "unanswered" sentinel every derived grouping appends last.
   */
  orderLast?: boolean;
  /** The group's real size, or `null` where this response cannot know it — `MineWire::wholeSetInHand()`, the same test every other total on this wire takes. */
  total: number | null;
}

/**
 * `board` — `MineWire::PROPS_BY_VIEW['board']` (17 keys) over the common 35.
 */
export interface MineBoardProps extends MineCommonProps {
  view: 'board';
  /** The reader's own board's rows — NOT folded, unlike the list: a sub-task assigned to the reader still gets a card of its own. */
  tasks: MineTaskRow[];
  assignedGroup: MineAssignedGroup;
  people: MinePeople;
  /** The board's columns when `grouping.key === 'section'`. */
  sections: MineSection[];
  /** The board's columns, as ordered task ids plus each lane's size. See `MineByArea`/`MineLane`. */
  byArea: MineByArea;
  /**
   * The order `byArea`'s lanes are drawn in — and it cannot be derived from
   * `byArea` itself. Added 2026-09-10, stage 3.
   *
   * ⚠️ `Object.keys()` REORDERS. JavaScript enumerates integer-like own keys
   * first, in ascending numeric order, whatever order the object was built in.
   * `byArea` is keyed by `hideKey` (`MineArea::fromBuckets()`), and four of the
   * six derived groupings key their buckets by something that can be all
   * digits: `byLabel`/`bySpace`/`byPerson` key by the NAME — PHP already had to
   * `strval` them because "a label or a board called '2026' is an INTEGER key
   * by the time `array_keys()` answers" (`TaskGrouping.php:845`) — and
   * `byField` on a checkbox keys them `'1'` and `'0'`, deliberately putting
   * `'1'` first ("Checked first: 'is it done' is what a checkbox column is read
   * for", `TaskGrouping.php:769-781`). `Object.keys` hands that board back as
   * `['0','1']`: the chosen order, reversed. PHP guarded its own side of this;
   * the browser's side was unguarded until this key existed.
   *
   * ⚠️ IT IS THE COMPLETE ORDER, FOR BOTH ARMS, AND IT IS THE ONLY ONE — a
   * board reads THIS and resolves each key against `byArea`, and never branches
   * on the grouping to decide where its order comes from. Corrected 2026-09-10
   * after shipping as `array_keys(byArea)` for an hour, which named only the
   * lanes that happen to hold a card: a board with three sections and cards in
   * one of them answered `["25"]` while `board.blade.php:150-166` draws four
   * columns — the unsectioned bucket unconditionally, then EVERY section, with
   * `$bySection[id] ?? []`. So under section grouping this is `''` followed by
   * every section in `sections` order whether or not it holds a card, and under
   * any other grouping it is the lanes the grouping produced, in
   * `TaskGrouping::inOrder()`'s order.
   *
   * **A key with no `byArea` entry is an EMPTY lane**, not a missing one —
   * a real and ordinary state, and the one Blade draws with `?? []`.
   *
   * ⚠️ AND EVERY ELEMENT IS A STRING, which took a `strval` on the PHP side to
   * be true: `array_keys()` answers INTEGERS for numeric-string keys, so this
   * arrived as the mixed `["", 25, 26]` and every `=== hideKey` comparison
   * against `hiddenLanes` (strings) failed for exactly the section lanes.
   */
  laneOrder: string[];
  fields: MineFieldDefinition[];
  fieldValues: MineFieldValues;
  colourMap: MineColourMap;
  assignable: MineAssignableOption[];
  pickerSpaceId: number | null;
  repeats: number[];
  /** Open-blocker counts, sparse — TOP-LEVEL ROWS ONLY here; the board draws no sub-task rows to mark. */
  blocked: MineBlocked;
  /**
   * Which lanes this reader has put away under the current grouping —
   * `HiddenLanes::forGrouping()`, keyed the same way `byArea` is. A plain
   * sequential list, so no empty-array-vs-object ambiguity.
   */
  hiddenLanes: string[];
  /** Which details the cross-space board can offer — `BoardPreference::DETAILS_ACROSS_SPACES` (no assignee: every card here is the reader's own or assigned to them). */
  cardDetailChoices: string[];
  /** What a card says besides its title, resolved from this reader's stored preference. */
  cardDetails: string[];
  /** Same invariant as `everyone` on the calendar, for the identical reason (`MyTasksController.php:853`). */
  cardEveryone: readonly never[];
  /**
   * ⚠️ ALWAYS `false` ON `/mine`, A REAL BOOLEAN ON A BOARD.
   * `MyTasksController.php:481-484`: "NOBODY, ON THIS SCREEN — this is the
   * reader's own board; what everybody who has never chosen gets is a fact
   * about a SPACE." A space board IS that space, so it can offer the choice.
   * `MineWire` already casts this to a real boolean; only the type was narrow,
   * and `useMineCardDetails.ts:158` had already widened its own copy "so this
   * hook is reusable, unchanged, by a real board's chrome".
   */
  canSetDefault: boolean;
}

/**
 * This reader's own Arrange panel state — `CalendarPreference::ARRANGE_FALLBACK`
 * / `canonicalArrange()`. Stored and read back as one JSON document. A save
 * that omits `space` keeps the stored one rather than clearing it
 * (`rememberArrange()`'s own note); every other field is replaced whole.
 */
export interface MineArrangeState {
  /**
   * Whether the panel is open. `null` means "never chosen" — the client then
   * applies its own default (docked open at ≥760px, overlay closed below).
   */
  open: boolean | null;
  /** Which "no date" filters are on — either or both of `'none'` (the undated pile) and `'overdue'`; can be `['overdue']` alone. */
  due: Array<'none' | 'overdue'>;
  group: 'list' | 'priority';
  /** Narrowed to one space (`/mine` only), or `null` for every space. Dropped server-side unless it is still one this reader can see. */
  space: number | null;
  /** `false` flattens the hierarchy — the funnel's "Hide task hierarchy". */
  hierarchy: boolean;
  hideCompleted?: boolean;
}

/**
 * `calendar` — `MineWire::PROPS_BY_VIEW['calendar']` (20 keys) over the common
 * 35.
 *
 * ⚠️ NO `tasks`, NO `sections`, NO `byArea`. This view ships CHIPS, and the
 * only row-shaped thing on it is the `people` dictionary the chips'
 * `assignedTo` ids resolve against — which is why `people` is in this view's
 * allow-list at all despite never having been one of the controller's keys.
 */
export interface MineCalendarProps extends MineCommonProps {
  view: 'calendar';
  /** The window this view is drawn against. See `MineCalendarWindow` for what is lost off the wire. */
  calendar: MineCalendarWindow;
  /**
   * Single-day chips, bucketed by due date.
   *
   * ⚠️ THE FOUR GRID KEYS ARE ABSENT ON `day` AND `days`, the same way
   * `agenda`/`daysAgenda` are null on every window but their own. Only
   * `CalendarHost` reads them, and `Mine.tsx` renders `CalendarHost` for
   * `year|month|week` only — so an agenda window paying for them was paying
   * 64 kB at `days&span=14` for four objects nothing on the page opens.
   * `MyTasksScaleTest` is what noticed.
   */
  byDate?: MineByDate;
  /** One lane strip per day this window's bars cross. Absent on `day`/`days`. */
  spanRows?: MineSpanRows;
  /** Every bar, against every day it crosses — what a month/week cell counts. Absent on `day`/`days`. */
  spanChips?: MineSpanChips;
  /** The one full copy of each task bar's chip, keyed by task id. `spanRows` and `spanChips` reference into this. Absent on `day`/`days`. */
  barChips?: MineBarChips;
  /**
   * The Agenda list's days — `CalendarSpans::listed()`: `Y-m-d` to that day's
   * chips, non-empty days only, a bar on the first day this page shows of it.
   * PRESENT ON A `schedule` WINDOW ONLY (zero bytes on the other five), and
   * `[]` when the month is empty, like every dictionary on this wire.
   */
  scheduleByDate?: MineByDate;
  /** The day view's own layout, `readerNow`'s blocks folded in. Null on every window but a single day. */
  agenda: MineDayAgenda | null;
  /** The multi-day window's own layout. Null on every window but that one. */
  daysAgenda: MineDaysAgenda | null;
  /** Twelve month grids and a day-by-day count. Null on every window but a full year. */
  year: MineYear | null;
  /** Every kept task with no due date, as chips of their own list under the grid. */
  undated: MineCalendarChip[];
  /**
   * Overdue, open, kept tasks — `DueBucket`'s own rule against the reader's
   * today. Present only when this reader's Arrange asks for it
   * (`arrange.due` includes `'overdue'`); absent otherwise, not `null` and not
   * `[]` — a reader who has never ticked "Overdue" pays nothing for it on the
   * wire. A task whose due date is drawn as a chip on THIS window (`byDate`,
   * inside `gridStart`..`gridEnd`) is left out server-side — never year,
   * whose grid draws no per-task chip to duplicate against — so the client
   * never needs to de-duplicate the two lists itself.
   */
  overdue?: MineCalendarChip[];
  /** This reader's own Arrange panel — the "no date" filter, grouping, the space narrowed to, whether it is open, and hierarchy. */
  arrange: MineArrangeState;
  /** Which details the cross-space calendar can offer at all — `[]` on a year, which draws no chips. */
  detailChoices: string[];
  /** What a chip says besides its title, resolved from this reader's stored preference. */
  details: string[];
  /** Same invariant, and same reason, as the board's own. */
  canSetDefault: boolean;
  /**
   * `CalendarPreference::forEveryone()`'s own shape is `{mode, span, details}`
   * — but the controller only ever calls it behind `canSetDefault ? … : []`,
   * and `canSetDefault` is the literal `false` above, so this is provably
   * always `[]` on `/mine`. Widen to the object shape if `canSetDefault` is
   * ever made conditional here.
   */
  everyone: readonly never[];
  /** How long this reader's new tasks default to, for the day view's composer. Null off the day view. */
  newTaskMinutes: number | null;
  /** Whether this is a screen the reader's own time-block plan lives on — both calendar clock modes. Gates the composer's task/block toggle and a chip menu's "Plan time…" row. */
  timeBlocks: boolean;
  /** The clock this reader has running, if any — drawn only on the day view. */
  openRun: MineOpenRun | null;
  /**
   * Whether the run's stop/discard controls may be drawn at all — belt and
   * braces on top of `openRun`'s own `can_stop`/`can_discard`. An answer about
   * the READER (module edit + `Settings › Focus`'s own toggle), not the view.
   */
  blockLogTime: boolean;
  /** The reader's own board's templated field definitions — the chips' coloured answers were resolved against these. */
  fields: MineFieldDefinition[];
  /** One entry, the reader. */
  assignable: MineAssignableOption[];
  /** What a chip's `assignedTo` resolves against. */
  people: MinePeople;
  /**
   * The page store's own `only:` list for a single-window fetch —
   * `MineWire::calendarPageOnly($calendar)`, the `fetchMoreOnly` precedent
   * over one window instead of the whole container. Narrower than
   * `fetchMoreOnly`: no `undated`/`details`/`fields`/`assignable`/`arrange`,
   * none of which vary by window; `overdue` stays in, because since plan
   * step 4 it excludes whatever the CURRENT window already draws, so it is
   * no longer window-independent.
   */
  calendarPageOnly?: string[];
}

/**
 * `timeline` — `MineWire::PROPS_BY_VIEW['timeline']` (13 keys) over the common
 * 35. No `byArea`, no `hiddenLanes`, no `blocked`, no `repeats`,
 * no `allSubtasksByParent`: the Gantt draws bars and arrows, not lanes and
 * twisties.
 */
export interface MineTimelineProps extends MineCommonProps {
  view: 'timeline';
  tasks: MineTaskRow[];
  assignedGroup: MineAssignedGroup;
  people: MinePeople;
  /** The label column's headings. */
  sections: MineSection[];
  /** Which label columns the chart draws before the calendar starts. */
  columnOrder: MineColumnOrderItem[];
  fields: MineFieldDefinition[];
  fieldValues: MineFieldValues;
  colourMap: MineColourMap;
  assignable: MineAssignableOption[];
  /** The chart's own date range and column plan. `TimelineWindow::from()`. */
  window: MineTimelineWindow;
  /** Every link with at least one end on this response. */
  dependencyLinks: MineDependencyLink[];
  /** Every sub-task row `subtasksByParent` references. */
  subtasks: MineSubtasks;
  /** Which children hang under each kept parent's bar. */
  subtasksByParent: MineSubtasksByParent;
  /**
   * `MineWire::subtasksDeeperFor()` — how many children of its OWN each drawn
   * CHILD row has, keyed by that child's task id. The "N deeper" badge beside
   * a child's name (`timeline.blade.php:512`) counts exactly this.
   *
   * ⚠️ IT CANNOT BE DERIVED FROM `subtasksByParent`, which is pruned to one
   * level below a kept parent — count that and every child answers 0, which
   * is what a browser found the React chart drawing. A child with no children
   * has no entry at all rather than a `0`.
   */
  subtasksDeeper: MineSubtasksDeeper;
}

// ─────────────────────────────────────────────────────────────────────────
// The board's page chrome — `App\Services\Mine\MineScreen::boardChrome()`.
//
// ⚠️ CHROME, NOT WIRE, for the reason the schedule bundle gives on the list:
// these are PAGE facts that cannot change between one page of a scroll and the
// next, so they are merged onto the response by the controller and never enter
// `MineWire::COMMON_KEYS`. A fetch-more does not re-send them.
//
// ⚠️ AND SENTENCES, NOT `js` KEYS. `AGENTS.md`: a screen whose sentences cannot
// change before the server speaks again gets them from its controller as props.
// The two WIP tooltips are the exception and are NOT here — `wip_within` and
// `wip_over` take `:count` and `:limit`, and the count changes as cards move,
// so the board formats those in the browser from the `js` group.
// ─────────────────────────────────────────────────────────────────────────

/** One switch in the Board-details panel — `detail-choices.blade.php:78-85`. */
export interface MineCardDetailChoice {
  /** The raw catalogue key, verbatim: `due`, `assignee`, `labels`, `priority`, `fields`. It is what `data-detail` carries and what the write posts. */
  key: string;
  /** `__('app.detail_' . $choice)` — the switch's own word, sentence-cased. */
  label: string;
}

/**
 * The workspace admin's half of the panel — `detail-choices.blade.php:87-114`.
 *
 * ⚠️ `null` ON `/mine`, ALWAYS. `MyTasksController.php:481-484` guarantees
 * `canSetDefault === false` on this page ("this is the reader's own board; what
 * everybody who has never chosen gets is a fact about a SPACE"), so the branch
 * a board draws for it is unreachable here and page 12 is what exercises it.
 * Built and gated all the same — a control that only appears on the screen it
 * was never tested on is how the `assignee` default leaks.
 */
export interface MineCardDetailEveryone {
  /** `__('app.everyone_gets')` with `:what` still in it — the panel says this sentence again after the button is pressed, so it needs the template, not one rendering of it. */
  template: string;
  /** The sentence as it reads right now. */
  sentence: string;
  /** `__('app.detail_none')`, for when nobody has chosen anything. */
  none: string;
  /** Every detail's lowercased name, keyed by catalogue key — the WHOLE catalogue, not this screen's switches: a detail this screen does not offer still belongs in the sentence. */
  names: Record<string, string>;
  /** `__('app.save_for_everyone')`. */
  button: string;
  /** The board whose workspace the default is for — posted back as `space_id`. */
  spaceId: number | null;
}

/** The `?` beside the search box — `board-hint.blade.php:35-44` and `hint.blade.php:46-71`. */
export interface MineBoardHint {
  /** `__('app.board_drag_hint')`. */
  text: string;
  /** `__('app.hint_show')` — the closed label, on `aria-label`, `title` and `data-hint-show`. */
  show: string;
  /** `__('app.hint_hide')` — `data-hint-hide`. */
  hide: string;
}

/**
 * `MineScreen::boardChrome()`. Merged onto the board response beside the eight
 * chrome keys the list already gets; `null` on every other view.
 */
/**
 * `MineScreen::calendarChrome()` — the calendar's own bundle, the tenth chrome
 * key, travelling on the wire as `calendarChrome`.
 *
 * ⚠️ `calendarChrome`, NEVER `chrome` — stage 3 lost a render to exactly that
 * name: `chrome` is already taken on every Inertia screen by
 * `App\Services\Chrome`'s shared prop (the rail and its lights), and a board
 * that read `page.chrome` type-checked against something it never received and
 * drew nothing. The board's key was renamed `boardChrome` for that reason and
 * this one follows it.
 *
 * ⚠️ EVERY `href` HERE IS BUILT SERVER-SIDE, and that is not a style choice:
 * `CalendarWindow`'s `switchTo()` / `previous()` / `next()` / `current()` /
 * `label()` are methods, and no method survives `json_encode()`. A client that
 * tried to assemble these would be re-deriving month, week and multi-day
 * arithmetic the server already owns.
 *
 * ⚠️ ONLY EVER SENT FOR `year`, `month` and `week`. `cal=day` and `cal=days`
 * are the hour grid and still answer Blade until stage 4b, so the fields below
 * that speak of an agenda are ported-but-unread — deliberately, on
 * `MineScreen`'s own "a missing arm is a hard error, a wrong one is silent"
 * argument.
 */
export interface MineCalendarChrome {
  /** The Board-details twin: the toolbar trigger and the panel behind it. */
  details: {
    /**
     * The trigger's word and its tooltip. ⚠️ UNLIKE THE BOARD'S, which is the
     * constant "Board details", this names the mode IN FORCE — "Month",
     * "Week", "Year" (`calendar-menu.blade.php:82-98`).
     */
    label: string;
    /** The trigger's glyph, a full Font Awesome pair, matching `label`'s mode. */
    icon: string;
    /** `__('app.calendar_window')` — the VIEW half's caption. */
    windowTitle: string;
    /** `__('app.calendar_details')` — the DETAILS half's caption. */
    title: string;
    /**
     * All five windows, in `CalendarWindow::MODES` order, never reordered.
     *
     * ⚠️ EVERY ENTRY IS A LINK, INCLUDING THE ONE IN FORCE — `switchTo()`
     * answers the same mode with the reader's own place in it, so the lit
     * entry keeps somebody three weeks ahead three weeks ahead.
     */
    modes: { key: string; icon: string; label: string; href: string; current: boolean }[];
    /** One per detail choice, in the server's order. The calendar's set includes Fields, which the board's does not. */
    choices: MineCardDetailChoice[];
    /** `null` unless `canSetDefault` — which `/mine` guarantees it is not. */
    everyone: MineCardDetailEveryone | null;
  };
  /** `calendar-nav.blade.php`'s own bar, drawn ABOVE the grid — not in the toolbar slot. */
  nav: {
    /** The window's finished name: "September 2026", "2026", a week's span. */
    label: string;
    previous: { href: string; label: string };
    next: { href: string; label: string };
    /**
     * ⚠️ ALWAYS PRESENT NOW (calendar-scroll plan, decision D, §7 T) — Apple
     * Calendar's own "Today" pill never disappears. `label` is always
     * `app.today`, in every mode. See `here` below for whether it is inert.
     */
    today: { href: string; label: string };
    /**
     * `calendar->isCurrent()` — true when the window on screen already holds
     * today, which draws `today` inert (a `View`, not a link) rather than
     * hiding it.
     */
    here: boolean;
    /**
     * The drag disclosure's `?`, in the window bar rather than the picker —
     * `calendar.blade.php:125-149`. `null` on a year or an Agenda list, which
     * have nothing to drag, and `null` for a reader who may not edit.
     */
    hint: { text: string; show: string; hide: string } | null;
    /**
     * The `days` window's own `− 3 +`, and `null` on the other four — a span
     * is the one window property no other mode has. `label` arrives already
     * resolved against the count (`app.calendar_days_of`), because it is one
     * string per response rather than one per cell; `more`/`fewer` are the two
     * buttons' labels, and the three numbers are what the stepper clamps
     * against so it can disable an end rather than answer a refusal.
     *
     * ⚠️ ROOT-GROUP STRINGS, RESOLVED SERVER-SIDE — the same route the nine
     * `agenda` words take. They are not in the `js` group and must not be
     * added to it just to be reachable from here.
     */
    span: { label: string; more: string; fewer: string; value: number; min: number; max: number } | null;
  };
  /**
   * The grid's own five words, which no `js` lang key carries — see
   * `MineScreen::calendarChrome()`'s note on why they ride here rather than
   * being added to that group.
   *
   * ⚠️ `openDay` AND `addTaskOn` STILL HOLD THEIR `:date` PLACEHOLDER. A month
   * draws 35 cells and a year 365, and resolving these server-side would put
   * 35 nearly-identical sentences on the wire to say a thing the client
   * already knows the date for. Substitute at the cell.
   */
  /**
   * The hour grid's own furniture — `MineScreen::calendarChrome()`'s `agenda`
   * bundle (app/Services/Mine/MineScreen.php:1232-1243).
   *
   * ⚠️ PRESENT ONLY ON `cal=day` AND `cal=days`, and ABSENT — not null — on
   * the other three. `calendarChrome()` spreads the key in conditionally so a
   * month response does not carry nine strings it will never draw, and so
   * `MineChromeContractTest`'s shape check (which fails on any undeclared key)
   * keeps passing for the modes that had no agenda.
   *
   * ⚠️ AND THESE ARE SERVER-RESOLVED `__()` STRINGS, NOT `js`-GROUP ONES. The
   * fold's labels are the clear case: Blade bakes them onto the button as
   * `data-show-label`/`data-hide-label` and swaps the text itself, because
   * nothing re-renders the strip on a press. They cannot change before the
   * server speaks again, which is exactly AGENTS.md's rule for a controller
   * prop over a browser string.
   */
  agenda?: {
    /** `'All day'` — the band's own label. */
    allDay: string;
    /** The early fold's two faces. Blade keeps both on the button at once. */
    showEarlierHours: string;
    hideEarlierHours: string;
    /** The late fold's two faces. */
    showLaterHours: string;
    hideLaterHours: string;
    /** `'Nothing due on this day.'` — the band's empty state, drawn as furniture. */
    nothingDue: string;
    /** The zoom pair: the control's own name, then each button. */
    agendaZoom: string;
    agendaZoomIn: string;
    agendaZoomOut: string;
    /** The active timer group's accessible name. */
    runPresence: string;
  };

  grid: {
    /** `'Open :date'` — the day number's link. */
    openDay: string;
    /** `'Add a task on :date'` — the per-day `+`. */
    addTaskOn: string;
    /** `'No due date'` — the undated pile's heading. */
    noDueDate: string;
    /** `'Drop a task here to remove its due date'` — visible only mid-drag. */
    undatedDropHint: string;
    /** `'Google Calendar event'`. */
    googleEvent: string;
    /**
     * The year grid's legend and its keyboard sentence.
     *
     * ⚠️ SENT ON A YEAR WINDOW ONLY (`year?:`), like `agenda` on the two
     * clocks: on every other mode it was 320 bytes nothing draws, and the
     * days@14 wire budget has no room for them. Its one reader is the year
     * branch of `CalendarHost`.
     *
     * ⚠️ `nothing` KEEPS ITS `:year` PLACEHOLDER, like `openDay`'s `:date`.
     */
    year?: {
      /** The roving keyboard's help sentence. */
      keys: string;
      /** `'How much is due'` — the legend's caption. */
      scale: string;
      /** `'Nothing is due in :year.'` — the empty state. */
      nothing: string;
      /** One per band, level 0…3, in that order. */
      steps: { level: number; label: string }[];
    };
  };
  /**
   * The Agenda list's three words — `MineScreen::calendarChrome()`, on a
   * `schedule` window only (server-fixed sentences ship as props: this host's
   * `t()` reaches the `js` group, not these root keys).
   */
  scheduleWords?: {
    /** `'Nothing scheduled this month.'` — under a month heading with no rows. */
    empty: string;
    /** `'Nothing for three months'` — the row where an edge stops loading. */
    quiet: string;
    /** `'All day'` — where a timed row shows its time. */
    allDay: string;
  };
  /**
   * `my-tasks.blade.php:412-418`'s "Plan my day" link, drawn on every
   * calendar mode — but only on `/mine`'s own personal calendar.
   *
   * ⚠️ OPTIONAL, NOT NULLABLE — absent on a board. `/plan` is a personal,
   * single-reader surface a shared board's calendar has no business opening;
   * `MineScreen::calendarChrome()` omits this key entirely when `$space` is
   * not null (`MineScreen.php`'s own gate on the fact
   * {@see App\Services\SpaceMast::for()} gates `pin`/`audience`/`personalNote`
   * on), the same "?:" idiom `agenda` above already uses for "not on this
   * surface". `CalendarHost.tsx` skips the whole toolbar portal item when
   * this is absent.
   */
  plan?: { href: string; label: string; glyph: string };
}

export interface MineBoardChrome {
  /** `__('app.unsectioned')` — the first column's heading, and the one column that is not a section. */
  unsectioned: string;
  /** `__('app.add_section')` — the last column. */
  addSection: string;
  /** `__('app.add_task')` — the column FOOT. */
  addTask: string;
  /** `__('app.js.section_add_task')` — the `+` in the column HEAD. A different sentence from `addTask`; Blade draws both. */
  sectionAddTask: string;
  /** `__('app.js.column_actions')` — the `⋯` trigger's tooltip and `aria-label`. */
  columnActions: string;
  /** `__('app.drag_hint')` — the grip's plain `title`. The grip itself is `aria-hidden`; Move left/right is the keyboard path. */
  dragHint: string;
  /** `__('app.section_name')` — the rename input's `aria-label`. */
  sectionName: string;
  /** `__('app.done_section')` — the `fa-circle-check` flag's tooltip. */
  doneSection: string;
  /** `__('app.move_column')` — the menu group's caption. */
  moveColumn: string;
  /** `__('app.move_column_left')`. */
  moveLeft: string;
  /** `__('app.move_column_right')`. */
  moveRight: string;
  /** `__('app.js.hide_lane')`. */
  hideLane: string;
  /** `__('app.js.hide_lane_last')` — the `title` on the DISABLED hide button. Blade never draws this; `board-lanes.js:80-82` sets it, because the count changes without a reload. */
  hideLaneLast: string;
  /** `__('app.js.hidden_lanes')` — the restore group's caption. */
  hiddenLanes: string;
  /** The Board-details panel. */
  details: {
    /** `__('app.board_details')` — the toolbar trigger's word and tooltip. */
    label: string;
    /** `__('app.card_details')` — the panel's own heading. */
    title: string;
    /** One per `cardDetailChoices`, in that order. */
    choices: MineCardDetailChoice[];
    /** `null` unless `canSetDefault` — which `/mine` guarantees it is not. */
    everyone: MineCardDetailEveryone | null;
  };
  /**
   * `null` unless ALL FOUR of `board-hint.blade.php:35-44` hold: the view is
   * the board, the reader may edit, the order is absent or manual, and the
   * grouping is section. Exactly one of the sort notice, the group notice and
   * this is ever on screen (`board.blade.php:270-279`).
   */
  hint: MineBoardHint | null;
}

/**
 * `MineScreen::timelineChrome()`'s own nine keys — the eleventh chrome key,
 * travelling as `timelineChrome` and `null` on every other view.
 *
 * ⚠️ ALL NINE ARE CHROME BECAUSE EIGHT OF THEM CANNOT BE REACHED ANY OTHER
 * WAY. Re-checked 2026-09-11 by loading `lang/{locale}/app.php` in all three
 * locales and asking their `js` arrays directly: `space`, `gantt_detail`,
 * `gantt_critical`, `gantt_critical_short`, `timeline_zoom`,
 * `timeline_zoom_in`, `timeline_zoom_out` and `no_due_date` are absent from
 * the `js` group in en, es and it alike, so `t()` would render each of them as
 * its own key name and pass every guard test (`AGENTS.md`'s own warning).
 * `gantt_summary_of` IS in the group — it rides here anyway, because §6.5 put
 * it among the nine static, page-level strings a controller states.
 */
export interface MineTimelineChrome {
  /** `app.space` — the fifth frozen column's heading. */
  space: string;
  /** `app.timeline_zoom` — the zoom pair's own `role="group"` label. */
  timelineZoom: string;
  timelineZoomIn: string;
  timelineZoomOut: string;
  ganttDetail: string;
  ganttCritical: string;
  ganttCriticalShort: string;
  /** `app.gantt_summary_of` — appended to a summary bar's title after an em dash. */
  ganttSummaryOf: string;
  /** `app.no_due_date` — the heading over the undated pile below the chart. */
  noDueDate: string;
}

/**
 * One of `toolbarChrome.savedViews.presets` — the five stock arrangements
 * every picker opens on, `App\Services\TaskSavedViewService::PRESETS`
 * (app/Services/TaskSavedViewService.php:86-92). Sent because nothing else on
 * the wire carries them: `saved-views.blade.php:210-223` reads the PHP
 * constant directly, which a browser cannot do.
 */
export interface MineSavedViewPreset {
  key: string;
  /** Already the FULL class — `saved-views.blade.php:219` draws it bare, with no `fas ` prepended (unlike `MineToolbarQuickChip.icon`). */
  icon: string;
  /** Already translated — `__($preset['nameKey'])`, never the key itself. */
  name: string;
  /** `ViewState::canonical()`'s own shape — the same string matched, not stored, against `savedViewState` to decide `isOn`. */
  state: string;
  /** Built through `ViewState::query()`, exactly as `$presetHref` builds it — never `http_build_query()`. */
  href: string;
  isOn: boolean;
}

/**
 * One of `toolbarChrome.savedViews.rows` — the two facts `saved-views.blade.php`
 * draws about one of the reader's OWN rows that the bare `MineSavedView`
 * model (below) does not carry, keyed by `id` so a consumer merges it onto
 * that row rather than this file duplicating `MineSavedView`'s own dozen
 * columns.
 *
 * ⚠️ NOT MERGED INTO `MineSavedView` ITSELF. `MineWire::COMMON_KEYS` ships
 * `savedViews` as the bare `SavedView` model, untouched, and
 * `MineWirePropsContractTest` pins that shape byte for byte — an `href` or
 * `unavailable` field grafted onto it here would be a key the wire never
 * actually sends under `savedViews`.
 *
 * ⚠️ `unavailable` IS ALWAYS `false` ON `/mine` TODAY — `MineScreen::toolbarChrome()`'s
 * own docblock says why (this page spans every personal board the reader
 * has, so there is no single board's tab settings to ask, the identical
 * reasoning `MineScreen::tabs()` already applies to the view switcher). The
 * field still rides the wire, both because `saved-views.blade.php` itself
 * carries the mechanism for a future page that DOES have one board to ask,
 * and so a consumer never has to special-case "this key might not exist".
 */
export interface MineSavedViewRowChrome {
  id: number;
  /** `null` exactly when `unavailable` — `saved-views.blade.php:255-256`'s `<a>` with no `href`, `aria-disabled` instead. */
  href: string | null;
  unavailable: boolean;
}

/** One glyph+label pair of `toolbarChrome.savedViews.kinds` — `SpaceTabs::CATALOGUE`'s own shape. */
export interface MineSavedViewKind {
  icon: string;
  label: string;
}

/**
 * `toolbarChrome.savedViews` — the saved-views picker's whole chrome: the
 * five stock presets, the reader's own rows' hrefs and availability, the
 * server's own name cap, the four view-kind glyphs, and nineteen finished
 * sentences — `saved-views.blade.php`'s own `data-saved-*` attributes,
 * resolved server-side rather than left to `window.translations`
 * (dev-docs/vanilla-maps/stage6-build-plan.md §4: "the server ships the
 * finished sentence, React does the one substitution"). `:name` is still IN
 * `deleteTitle`/`overwriteTitle` — the one substitution the saved-views host
 * makes at the press, exactly as `saved-views.js` does today.
 */
export interface MineSavedViewChrome {
  /**
   * ⚠️ THE ENDPOINT IS THE SURFACE, AND THE SERVER STATES IT — the React twin
   * of `saved-views.blade.php:160`'s own `data-saved-endpoint`, whose comment
   * is the rule in one line: "The board family and /tasks/mine/views are
   * separate route families — see SavedViewController — so the page states
   * which one it posts to, and the script never infers it."
   *
   *     /mine                        /mine/views
   *     /spaces/13-marketing-site    /spaces/13-marketing-site/views
   *
   * The five writes hang off it: `POST {endpoint}` (create), `POST
   * {endpoint}/{id}` (rename, star, overwrite), `POST {endpoint}/{id}/delete`.
   *
   * ⚠️ IT IS THE PAGE'S OWN ADDRESS PLUS `/views`, SLUG AND ALL — `MineScreen
   * ::savedViewsChrome()` builds it as `$base . '/views'`, where Blade's
   * `saved-views.blade.php:160` rebuilds a BARE id. Both reach the same
   * `SavedViewController` action: every board route is constrained by
   * `where('space', SpacePath::PATTERN)` (`routes/app.php:2030,2037,2042`),
   * which accepts `13` and `13-marketing-site` alike. Nothing here parses it —
   * this client uses the string it is handed, verbatim.
   *
   * ⚠️ OPTIONAL, AND ABSENT IS `/mine/views` — the literal `useSavedViews.ts`
   * hard-coded before work-surfaces page 12, kept as the fallback so this half
   * and `MineScreen`'s can land in either order without a broken release in
   * between. The board cannot reach this picker until the flip, so the fallback
   * is never the wrong answer for a surface that is actually rendering.
   */
  endpoint?: string;
  presets: MineSavedViewPreset[];
  /** One entry per `savedViews` row, same order, matched by `id`. */
  rows: MineSavedViewRowChrome[];
  /** `SavedView::NAME_MAX` (120) — the rename/create box's own `maxlength`. */
  nameMax: number;
  kinds: {
    board: MineSavedViewKind;
    list: MineSavedViewKind;
    calendar: MineSavedViewKind;
    timeline: MineSavedViewKind;
    /** `/mine`'s picker only — a board's has no matrix. */
    matrix?: MineSavedViewKind;
  };
  /** `__('app.saved_views')` — the trigger's tooltip when nothing is named, and the panel's own heading. */
  title: string;
  /** `__('app.saved_view_save_this')` — the name box's label. */
  saveThis: string;
  /** `__('app.saved_view_name_hint')` — the name box's placeholder. */
  nameHint: string;
  /** `__('app.saved_view_how')` — shown on an untouched, unnamed screen. */
  how: string;
  /** `__('app.saved_view_stock_how')` — shown when the screen already matches a stock preset. */
  stockHow: string;
  /** `__('app.saved_view_rename')` — the pencil's `aria-label`/tooltip. */
  rename: string;
  /** `__('app.saved_view_update')` — the ⟳'s `aria-label`/tooltip. */
  update: string;
  /** `__('app.saved_view_delete')` — the ✕'s `aria-label`/tooltip. */
  delete: string;
  /** `__('app.saved_view_set_default')`. */
  setDefault: string;
  /** `__('app.saved_view_unset_default')`. */
  unsetDefault: string;
  /** `__('app.saved_view_unavailable')` — an unavailable row's own tooltip. */
  unavailable: string;
  /** `__('Save')` — the name box's own button word. */
  save: string;
  /** `__('app.js.saved_view_failed')`. */
  failed: string;
  /** `__('app.saved_view_delete_title')` — `:name` still in it. */
  deleteTitle: string;
  /** `__('app.saved_view_delete_body')`. */
  deleteBody: string;
  /** `__('app.saved_view_delete')` — the confirm dialog's own button word (a second, deliberate reader of the same key). */
  deleteConfirm: string;
  /** `__('app.saved_view_overwrite_title')` — `:name` still in it. */
  overwriteTitle: string;
  /** `__('app.saved_view_overwrite_body')`. */
  overwriteBody: string;
  /** `__('app.saved_view_overwrite_confirm')`. */
  overwriteConfirm: string;
}

/** One row of `toolbarChrome.sortRows` — one order already in the stack. */
export interface MineToolbarSortRow {
  key: string;
  name: string;
  /** A full Font Awesome class string, `fas` prefix included — `MineScreen::columns()`'s own precedent for shipping one composed string rather than a bare `fa-*` name. */
  icon: string;
  /** The word for the direction this row is currently running — `sort_dir_*`/`sort_dir_field_*`. */
  dirLabel: string;
  /** Flips this row's own direction. */
  dirHref: string;
  /** Absent at the top of the stack. */
  upHref?: string;
  /** Absent at the bottom of the stack. */
  downHref?: string;
  /** Removes this row from the stack. */
  dropHref: string;
}

/** One row of `toolbarChrome.sortAdd` — an order not yet in the stack. */
export interface MineToolbarSortAddOption {
  key: string;
  name: string;
  icon: string;
  /** Appends this order to the end of the stack. */
  href: string;
}

/** One row of `toolbarChrome.groupOptions`. */
export interface MineToolbarGroupOption {
  key: string;
  name: string;
  icon: string;
  /** Absent on the row already in force — `group-menu.blade.php:118-119` draws that one as a `<span>`, not a link. */
  href?: string;
  isCurrent: boolean;
}

/** One of `toolbarChrome.quickChips` — the five one-press questions. */
export interface MineToolbarQuickChip {
  key: string;
  /** Already the FULL class, `fas ` prepended unconditionally — `MineScreen::toolbarChrome()`'s own docblock on why `'incomplete'` doubles into `'fas far fa-circle'` and that is correct, not a typo. */
  icon: string;
  label: string;
  href: string;
  isOn: boolean;
}

/**
 * `toolbarChrome.labels` — the forty-eight caption/option words
 * `FilterPicker.tsx`, `SortPicker.tsx` and `GroupPicker.tsx` each named,
 * independently, as ROOT-scope `lang/{en,it,es}/app.php` keys their own
 * `t()`/`tChoice()` calls cannot reach (those read the `js` group only,
 * `resources/js/web/t.ts`'s own docblock). `MineScreen::toolbarChrome()`
 * resolves every one server-side, the same call `savedViewsChrome()`'s own
 * nineteen sentences already make, so the field named below is always the
 * FINISHED word, never a key a miss would show unresolved on screen.
 *
 * ⚠️ EVERY FIELD IS REQUIRED AND STATIC — unlike `sortsCountLabel` beside it
 * on `MineToolbarChrome`, nothing here varies with a count or a choice the
 * CURRENT response happens to carry; the same forty-eight words are correct
 * on every `/mine` load, which is exactly why they belong in one flat
 * dictionary rather than forty-eight separate chrome keys.
 *
 * ⚠️ NAMED CAMELCASE, ONE FIELD PER SNAKE_CASE LANG KEY — `addFilter` is
 * `app.add_filter`, `windowLastWeek` is `app.window_last_week`, and so on;
 * see each field's own `@` reference below for the exact key and which
 * picker's bare-string constant it replaces. `set`/`none`
 * (`FilterPicker.tsx`'s own `FIELD_ANSWERED`/`FIELD_EMPTY`, `fvop` VALUES,
 * never lang keys) and `'fas fa-layer-group'` (`GroupPicker.tsx`'s own
 * `FALLBACK_ICON`, a glyph) are deliberately absent — all three sit in the
 * same constant blocks as the real keys but name neither a translation.
 *
 * ⚠️ THIS BATCH TYPES THE OBJECT; IT DOES NOT REWIRE A CONSUMER. Each
 * picker's own bare-string constants (e.g. `FilterPicker.tsx`'s
 * `CLEAR_FILTERS = 'clear_filters'`) stay exactly where they are until the
 * batch that owns that file replaces them with a read off this object —
 * file ownership, not an oversight.
 */
export interface MineToolbarLabels {
  /** `app.add_filter` — `FilterPicker.tsx`'s own `ADD_FILTER`, the "+ Add filter" button. */
  addFilter: string;
  /** `app.add_sort` — `SortPicker.tsx`'s own `ADD_SORT`. */
  addSort: string;
  /** `app.any_assignee` — `FilterPicker.tsx`'s own `ANY_ASSIGNEE`. */
  anyAssignee: string;
  /** `app.any_creator` — `FilterPicker.tsx`'s own `ANY_CREATOR`. */
  anyCreator: string;
  /** `app.any_due` — `FilterPicker.tsx`'s own `ANY_DUE`. */
  anyDue: string;
  /** `app.any_field` — `FilterPicker.tsx`'s own `ANY_FIELD`. */
  anyField: string;
  /** `app.any_label` — `FilterPicker.tsx`'s own `ANY_LABEL`. */
  anyLabel: string;
  /** `app.any_priority` — `FilterPicker.tsx`'s own `ANY_PRIORITY`. */
  anyPriority: string;
  /** `app.any_space` — `FilterPicker.tsx`'s own `ANY_SPACE`. */
  anySpace: string;
  /** `app.any_time` — `FilterPicker.tsx`'s own `ANY_TIME`. */
  anyTime: string;
  /** `app.clear_filters` — `FilterPicker.tsx`'s own `CLEAR_FILTERS`. */
  clearFilters: string;
  /** `app.clear_grouping` — `GroupPicker.tsx`'s own `CLEAR_GROUPING`. */
  clearGrouping: string;
  /** `app.clear_sorts` — `SortPicker.tsx`'s own `CLEAR_SORTS`. */
  clearSorts: string;
  /** `app.completed_on` — `FilterPicker.tsx`'s own `COMPLETED_ON`. */
  completedOn: string;
  /** `app.completion_status` — `FilterPicker.tsx`'s own `COMPLETION_STATUS`. */
  completionStatus: string;
  /** `app.created_by` — `FilterPicker.tsx`'s own `CREATED_BY`. */
  createdBy: string;
  /** `app.created_by_me` — `FilterPicker.tsx`'s own `CREATED_BY_ME`. */
  createdByMe: string;
  /** `app.created_on` — `FilterPicker.tsx`'s own `CREATED_ON`. */
  createdOn: string;
  /** `app.creator_unknown` — `FilterPicker.tsx`'s own `CREATOR_UNKNOWN`. */
  creatorUnknown: string;
  /** `app.custom_field` — `FilterPicker.tsx`'s own `CUSTOM_FIELD`. */
  customField: string;
  /** `app.field_any_answer` — `FilterPicker.tsx`'s own `FIELD_ANY_ANSWER`. */
  fieldAnyAnswer: string;
  /** `app.field_condition` — `FilterPicker.tsx`'s own `FIELD_CONDITION`. */
  fieldCondition: string;
  /** `app.field_matches` — `FilterPicker.tsx`'s own `FIELD_MATCHES`. */
  fieldMatches: string;
  /** `app.field_no_answer` — `FilterPicker.tsx`'s own `FIELD_NO_ANSWER`. */
  fieldNoAnswer: string;
  /** `app.field_value` — `FilterPicker.tsx`'s own `FIELD_VALUE`. */
  fieldValue: string;
  /** `app.field_value_placeholder` — `FilterPicker.tsx`'s own `FIELD_VALUE_PLACEHOLDER`. */
  fieldValuePlaceholder: string;
  /** `app.filter_due` — `FilterPicker.tsx`'s own `FILTER_DUE`. */
  filterDue: string;
  /** `app.group` — `GroupPicker.tsx`'s own `GROUP`. */
  group: string;
  /** `app.modified_on` — `FilterPicker.tsx`'s own `MODIFIED_ON`. */
  modifiedOn: string;
  /** `app.move_sort_down` — `SortPicker.tsx`'s own `MOVE_SORT_DOWN`. */
  moveSortDown: string;
  /** `app.move_sort_up` — `SortPicker.tsx`'s own `MOVE_SORT_UP`. */
  moveSortUp: string;
  /** `app.no_more_filters` — `FilterPicker.tsx`'s own `NO_MORE_FILTERS`. */
  noMoreFilters: string;
  /** `app.quick_filters` — `FilterPicker.tsx`'s own `QUICK_FILTERS`. */
  quickFilters: string;
  /** `app.remove_filter` — `FilterPicker.tsx`'s own `REMOVE_FILTER`. */
  removeFilter: string;
  /** `app.remove_sort` — `SortPicker.tsx`'s own `REMOVE_SORT`. */
  removeSort: string;
  /** `app.reorder_sort` — each sort grip's accessible instruction. */
  reorderSort: string;
  /** `app.space` — `FilterPicker.tsx`'s own `SPACE`. */
  space: string;
  /** `app.unlabelled` — `FilterPicker.tsx`'s own `UNLABELLED`. */
  unlabelled: string;
  /** `app.window_dated` — `FilterPicker.tsx`'s own `WINDOW_DATED`. */
  windowDated: string;
  /** `app.window_finished` — `FilterPicker.tsx`'s own `WINDOW_FINISHED`. */
  windowFinished: string;
  /** `app.window_last_month` — `FilterPicker.tsx`'s own `WINDOW_LAST_MONTH`. */
  windowLastMonth: string;
  /** `app.window_last_week` — `FilterPicker.tsx`'s own `WINDOW_LAST_WEEK`. */
  windowLastWeek: string;
  /** `app.window_next_month` — `FilterPicker.tsx`'s own `WINDOW_NEXT_MONTH`. */
  windowNextMonth: string;
  /** `app.window_next_week` — `FilterPicker.tsx`'s own `WINDOW_NEXT_WEEK`. */
  windowNextWeek: string;
  /** `app.window_overdue` — `FilterPicker.tsx`'s own `WINDOW_OVERDUE`. */
  windowOverdue: string;
  /** `app.window_today` — `FilterPicker.tsx`'s own `WINDOW_TODAY`. */
  windowToday: string;
  /** `app.window_undated` — `FilterPicker.tsx`'s own `WINDOW_UNDATED`. */
  windowUndated: string;
  /** `app.window_unfinished` — `FilterPicker.tsx`'s own `WINDOW_UNFINISHED`. */
  windowUnfinished: string;
  /**
   * `app.quick_on` — said inside a LIT quick chip so its state is announced,
   * not only coloured (`filters.blade.php:381-383`). The forty-eighth word:
   * found beside the other forty-seven, but read by the quick chips
   * (`toolbarChrome.quickChips`), never by `FilterPicker.tsx`/`SortPicker
   * .tsx`/`GroupPicker.tsx` themselves.
   */
  quickOn: string;
}

/**
 * `toolbarChrome` — the twelfth chrome key, `MineScreen::toolbarChrome()`,
 * merged onto every response regardless of view. Unlike `boardChrome`/
 * `calendarChrome`/`timelineChrome`, this is never `null`: the toolbar draws
 * on all four. Closes dev-docs/vanilla-maps/stage6-build-plan.md §4's wire
 * gaps — the saved-view presets and their nineteen sentences, the sort and
 * group pickers' own hrefs (absent from the wire until now — `MineScreen`
 * only ever ported `$sortHref`, for the list's column headings), the five
 * quick-filter chips, and the filter panel's own Clear href.
 */
export interface MineToolbarChrome {
  sortRows: MineToolbarSortRow[];
  sortAdd: MineToolbarSortAddOption[];
  /** Absent when nothing is sorted — `sort-menu.blade.php:123`'s own gate on the clear control. */
  sortClearHref?: string;
  /** `[]` off list/board — `my-tasks.blade.php:338`'s own `@if`. */
  groupOptions: MineToolbarGroupOption[];
  /** Absent when the grouping is already the sections — `group-menu.blade.php:94`'s own `@unless`. */
  groupClearHref?: string;
  quickChips: MineToolbarQuickChip[];
  filtersClearHref: string;
  savedViews: MineSavedViewChrome;
  /** The stage 6 fix round's labels object — see `MineToolbarLabels`'s own docblock. */
  labels: MineToolbarLabels;
  /**
   * `trans_choice('app.sorts_count', $sortCount)` — the sort trigger's own
   * word once something is stacked (`sort-menu.blade.php:103-106`'s own
   * `$sortLabel`, the non-empty branch). `SortPicker.tsx:106` reads this
   * TODAY through `tChoice('sorts_count', count)`, which silently falls back
   * to the bare `'sorts_count'` key — `sorts_count` is root-scope, never in
   * the `js` group `tChoice` reads. Resolved here because the server already
   * has `$sortCount`; a client-side `trans_choice` re-implementation is not
   * needed to fix it, only a read off this field. Not part of `labels`
   * above: unlike every field there, this one is not the same word on every
   * response — it varies with the CURRENT stack's own count.
   */
  sortsCountLabel: string;
  /**
   * `filters.blade.php:178-180`'s own `$filterLabel`, the non-empty branch —
   * the filter trigger's visible label and its tooltip both (`:290`, `:284`).
   *
   * ⚠️ RESOLVED ON THE SERVER FOR THE SAME REASON AS `sortsCountLabel`, and
   * this one was rendering as its own key on a live toolbar: `filters_count`
   * is root-scope only, so `tChoice('filters_count', count)` answered the
   * bare string `filters_count` the moment anything was filtered.
   *
   * ⚠️ THE COUNT BEHIND IT AGREES WITH `FilterPicker.tsx`'S OWN, WHICH STILL
   * DECIDES `isOn`. Both subtract the workspace when one is set;
   * `my-tasks.blade.php:316` passes `filterWorkspaceField => false`, which is
   * the condition Blade's own subtraction tests. See `MineScreen
   * ::toolbarChrome()`'s note on why it is written narrowly.
   */
  filtersCountLabel: string;
}

/**
 * One row of `duplicateSpaces` — a board "Duplicate section" may copy INTO,
 * `App\Http\Controllers\SpaceController::writableSpaces()`'s own return
 * narrowed by `MineScreen::duplicateDestinations()`.
 *
 * ⚠️ IT IS A BOARD THE READER MAY **WRITE**, NOT ONE THEY CAN SEE. The
 * picker offers only destinations `POST /sections/{id}/duplicate` would
 * accept, so a reader never chooses a board and then meets a refusal —
 * `section-duplicate.blade.php:42-46`'s own words. Nothing in the browser
 * may widen this list.
 */
export interface MineDuplicateSpace {
  id: number;
  name: string;
}

/**
 * The one link at the FOOT of the column-arrange panel —
 * `list.blade.php:781-793`'s `<a class="tasks-col-action tasks-col-add-manage">`.
 *
 * ⚠️ THE LABEL IS THE SERVER'S AND CANNOT BE ANYTHING ELSE. `app.manage_fields`
 * lives in the ROOT group, not the `js` one (checked against all three
 * locales, not assumed), so a browser lookup of that key would print the key
 * itself on screen — the exact failure `handbook/frontend/react.md` records for
 * `place_where`. (Spelled out rather than written as a call, because
 * `BrowserTranslationsTest`'s scan reads comments and cannot tell them from
 * code — its own docblock states that house rule.) It arrives translated, the same way every `/system` sentence
 * does.
 *
 * ⚠️ AND THE GLYPH TOO, because that view names one (`fas fa-sliders`) and
 * `handbook/frontend/react.md`'s first porting trap is a glyph chosen on
 * MEANING rather than read off the Blade.
 */
export interface MineManageFieldsLink {
  /** `space_path($space, '/settings#tasks-field-list')` — a board's settings, on the field list. */
  href: string;
  /** `__('app.manage_fields')`, already translated. */
  label: string;
  /** The full Font Awesome class string, as every glyph on this wire travels. */
  glyph: string;
}

/**
 * `MineScreen::columnsChrome()` — chrome belonging to the list's HEADING ROW
 * rather than to its rows.
 *
 * ⚠️ `manageFields` IS `null` UNLESS THE READER MAY MANAGE THE BOARD, and
 * therefore ALWAYS `null` on `/mine`: `list.blade.php:781` gates that footer on
 * `!empty($canManage) && isset($space)` and `MyTasksController` sets neither.
 * A column is not a field — "everything above shows a column the board already
 * has, and a board grows a new field in its settings" — so the row is offered
 * only to somebody who can actually get there.
 */
export interface MineColumnsChrome {
  manageFields: MineManageFieldsLink | null;
}

/**
 * `matrix` — `MineWire::PROPS_BY_VIEW['matrix']`, the list's row facts and none
 * of its tree, groups or column plan. Never paged: the whole open plate is in
 * hand, so `cursor` is null and `total` is real.
 */
export interface MineMatrixProps extends MineCommonProps {
  view: 'matrix';
  /** The reader's own board's open rows (done is hidden in SQL on this view). */
  tasks: MineTaskRow[];
  /** Work assigned to the reader on boards they do not arrange from here. */
  assignedGroup: MineAssignedGroup;
  people: MinePeople;
  sections: MineSection[];
  fields: MineFieldDefinition[];
  fieldValues: MineFieldValues;
  colourMap: MineColourMap;
  assignable: MineAssignableOption[];
  pickerSpaceId: number | null;
  collaboratorsIncludeReader: boolean;
  /** Which task ids repeat. */
  repeats: number[];
  blocked: MineBlocked;
}

/**
 * What `MineWire::forView()` returns, discriminated on `view`.
 *
 * ```ts
 * if (props.view === 'board') {
 *   //          ↓ MineByArea, and a type error on any other view
 *   const lanes = props.byArea;
 * }
 * ```
 */
export type MineProps =
  | MineListProps
  | MineBoardProps
  | MineCalendarProps
  | MineTimelineProps
  | MineMatrixProps;

/** The props for one named view — `MinePropsFor<'calendar'>`. */
export type MinePropsFor<V extends MineView> = Extract<MineProps, { view: V }>;

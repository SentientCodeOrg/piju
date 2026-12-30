import { TaskCompletion as CompletePill } from '@piju/ui/components/app/task/TaskCompletion';
import { TaskTitle, TaskTitleInput } from '@piju/ui/components/app/task/TaskTitle';
import { TaskMetadata } from '@piju/ui/components/app/task/TaskMetadata';
import { SubtaskList } from '@piju/ui/components/app/task/SubtaskList';
/**
 * The task drawer, assembled — batch 10c's own file. Every section
 * `scratchpad/p10-explorer-module.md` §2 names, in the same order, reusing
 * batch 10b's five families (`AttachmentList`, `CommentThread`,
 * `CustomFieldList`, `DependencyList`, `TaskDialogs`) and the page's older
 * neighbours (`Avatar`, `LabelChip`, the whole `schedule/` family) rather than
 * rebuilding any of them. See this batch's own report for what §2 names that
 * this file deliberately did NOT draw, and why.
 *
 * ⚠️ TIER A. Props and callbacks only; no `fetch`, no Inertia, no `window.*`,
 * no DOM. `resources/js/web/` mounts this twice — as the page at `/t/{task}`
 * and, later, as a panel over a board — and supplies every write, every
 * translated string and the two real popovers' calculator/composer holes.
 *
 * ⚠️ NO `frame` PROP. A page/panel difference would only ever be about
 * CHROME — a close button, an outer scroll boundary, how tall the view is
 * allowed to be — and none of that is this file's business: it draws content
 * and nothing about its own edges. The absolutely-positioned popovers this
 * file DOES draw (the per-board section picker in `BoardsRow`, the
 * move-to-space picker) anchor to their own trigger row, not to the
 * viewport, so they need no signal about which frame they are in either. If
 * a real difference turns up later (say, a panel wants the description
 * collapsed by default) it is a plain prop next to the others, not a mode
 * switch — see the report.
 *
 * ⚠️ THIS HAZARD SHOWS UP THREE TIMES ON THIS PAGE, AND `ColourDot.tsx`
 * NAMES IT FIRST. react-native-web's base `View` is `position: relative;
 * z-index: 0`, so every section in this file's one long column is its own
 * stacking context and a LATER section paints over an EARLIER section's
 * absolutely-positioned popover regardless of the popover's own `zIndex`.
 * `PopoverField` (this directory's own `Popover.tsx` — extracted from this
 * file once `CustomFieldList.tsx` needed the identical idiom too, see that
 * file's own top docblock) carries the exact fix `ColourDot`/`FieldsPane`/
 * `SectionsPane`/`ChoiceEditor` already use: the open row's own wrapper gets
 * `zIndex: 30` (0 otherwise) and the popover itself repeats `zIndex: 30`, so
 * an open popover always paints over every section under it. `BoardsRow`
 * needs the SAME fix a second time, one level deeper: its own chips sit in
 * ONE flex-wrapped row, each a stacking context of its own, so the chip
 * whose section picker is open gets the identical `zIndex: 30` lift over its
 * sibling chips (`styles.chipAbove`) — never mind that a chip is not a
 * "section" in this file's own sense. `CustomFieldList`'s own grid needs it
 * a THIRD time, two levels deeper again (a field's own cell, then the pair
 * of cells it shares a row with) — see that file's own docblock. The
 * schedule panel, `SchedulePicker`, is a further instance — already built
 * (batch 10a's own neighbour), already carrying this exact fix via its own
 * `dataSet={{ schedulePanelReact: '' }}` marker — so it is reused wholesale
 * rather than rebuilt, and its trigger row gets the same wrapper treatment.
 *
 * ⚠️ ONLY ONE POPOVER IS OPEN AT ONCE. `openPopover` is one piece of local
 * state naming which one of schedule / a per-board section picker (keyed
 * `` `section:${board.id}` `` — one row, any number of boards, never more
 * than one open) / the `⋯` menu / the "who can see this" eye is showing —
 * opening a second closes the first, the same "one thing open" discipline
 * `SchedulePicker`'s own `layer` state keeps for its rows. The move-to-space
 * picker is a DIFFERENT, unrelated flag (`ActsMenu`'s own local `moveOpen`)
 * — it never competes with this one, because the `⋯` menu that hosts it is
 * already the thing `openPopover === 'more'` names. This is ordinary,
 * non-async UI state (which panel is open), the same kind `ActivityRow`'s
 * own `expanded` and `FacePicker`'s own `activeTab` already hold locally
 * rather than as a prop.
 */

import { DetailSectionHeading as FoldHeader } from '@piju/ui/components/app/task/DetailSectionHeading';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { useTokens } from '@piju/ui/tokens';
import { historyFeed, type HistoryChange } from '@piju/core/view/historyFeed';
import { Avatar } from '@piju/ui/components/app/Avatar';
import { LabelChip, type LabelChipShape } from '@piju/ui/components/app/LabelChip';
import { Button } from '@piju/ui/components/system/Button';
// ⚠️ FIX BATCH V6. The sub-tasks filter menu's three switches — the same
// "fires immediately, no separate apply" control the settings screens
// already use, rather than a new one invented for this file. See its own
// docblock for why the label is a second `Pressable` beside the switch.
import { Toggle } from '@piju/ui/components/settings/Toggle';
// ⚠️ THE TYPE ONLY. `Choice` itself is no longer drawn on this page — the
// approval outcomes were the last caller and they are a dropdown now (see
// `DecisionField`) — but `ChoiceOption` stays the shape a container hands
// those outcomes over in, unchanged, so no caller had to be rewritten for a
// change of control.
import { type ChoiceOption } from '@piju/ui/components/system/Choice';
import type { TaskKind } from '@piju/ui/components/app/TaskRow';
import {
  AttachmentList,
  type AttachmentItem,
  type AttachmentListLabels,
} from '@piju/ui/components/app/task/AttachmentList';
import {
  CommentThread,
  type CommentItem,
  type CommentThreadLabels,
  type PersonRef,
} from '@piju/ui/components/app/task/CommentThread';
import { CustomFieldList, type CustomFieldDatePicker, type CustomFieldItem } from '@piju/ui/components/app/task/CustomFieldList';
import {
  DependencyList,
  type DependencyDirection,
  type DependencyLinkItem,
  type DependencyListLabels,
} from '@piju/ui/components/app/task/DependencyList';
import { PopoverField, PopoverList, type PopoverListOption } from '@piju/ui/components/app/task/Popover';
import {
  DeleteTaskDialog,
  type DeleteTaskDialogProps,
  MergeDialog,
  type MergeDialogProps,
} from '@piju/ui/components/app/task/TaskDialogs';
import { DateCell } from '@piju/ui/components/app/schedule/DateCell';
import { ReminderCell, ReminderPanel, type ReminderSpec } from '@piju/ui/components/app/schedule/ReminderCell';
import { SchedulePicker, type SchedulePickerProps, type ScheduleCalc } from '@piju/ui/components/app/schedule/SchedulePicker';
import { ScheduleCalendar } from '@piju/ui/components/app/schedule/ScheduleCalendar';

// ── Shared small shapes ──────────────────────────────────────────────────

/**
 * The frozen vocabulary's own `Person` — a `PersonRef` plus whether it is
 * THIS task's assignee.
 *
 * ⚠️ `removeLabel` IS FINISHED, PER PERSON — `app.js.people_remove` is
 * `'Take :name off'`, the one label in this row that carries a `:name`
 * (`labels_remove`/`board_remove`/`dependency_remove` all read as plain
 * words, which is why `BoardsRow`/`DependencyList` are right to build their
 * own accessible label by concatenating a generic word with the row's name).
 * Tier A has no translator to fill that placeholder in, so the CONTAINER
 * composes the whole sentence once per person and hands it down finished —
 * the same discipline `TimelineRow.text`/`CustomField.display` already keep.
 * Meaningless for the assignee entry, which this row never draws a remove
 * control for at all — see `PeopleRow`'s own docblock.
 */
export interface TaskDetailPerson extends PersonRef {
  assignee: boolean;
  removeLabel: string;
}

/** One row of `task.sections` / a `TaskSpace`'s own `sections` — a column on a board. */
export interface TaskDetailSection {
  id: number;
  name: string;
  done: boolean;
}

/** One of `task.spaces` — a board this task also sits on. */
export interface TaskDetailBoardMembership {
  id: number;
  name: string;
  color: string | null;
  isHome: boolean;
  /**
   * ⚠️ FIX BATCH V5. NOW GATES SOMETHING — the per-board section picker
   * `BoardsRow` draws below, `boardSectionControl()`'s own `!board.can_edit`
   * (`task-drawer.js:4153`). Still meaningless to "make home"/"remove",
   * which read `TaskDetailBoardsProps`'s own `viewerCanEdit` (the TASK's
   * right) alone — see that fixer-round note, unchanged, on `BoardsRow`
   * itself.
   */
  canEdit: boolean;
  /** This board's own columns — `WireTaskSpace.sections`. Empty draws no picker at all, editable or not. */
  sections: TaskDetailSection[];
  /**
   * `space.section_id` — which of `sections` (above) this task sits in on
   * THIS board, or `null` for the unsectioned bucket. May name an id
   * `sections` does not carry (a column since deleted, or moved off this
   * list) — `BoardsRow` draws that as a disabled, selected option rather
   * than silently falling back to "none".
   */
  sectionId: number | null;
}

/**
 * One row of `task.subtasks`. ⚠️ NARROWER THAN `TaskRowTask`, ON PURPOSE — see
 * this file's own report. The frozen `Subtask` shape carries no `labels` and
 * no `kind`, so `TaskRow` (built for exactly those fields, among others)
 * cannot draw a subtask row without inventing values the wire never sends.
 * This shape draws only what the wire actually carries.
 *
 * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 9. Revision 1 of the frozen vocabulary
 * listed only the three computed extras and so implied a sub-task row could
 * not show completion or a due date. It can: a sub-task IS a `Task`,
 * serialized whole with no `$hidden`, so every `tasks` column — including
 * `completed_at` and `due_date` — is already on the wire (vocabulary
 * revision 3). The TYPE was wrong, not the payload.
 */
export interface TaskDetailSubtask {
  id: number;
  title: string;
  subtasksCount: number;
  /** `completed_at` — the done state a row must draw. `renderSubtasks()`'s own `li.className … + (sub.completed_at ? ' is-done' : '')` and its tick, `task-drawer.js:5047-5062`. */
  completedAt: string | null;
  /**
   * `due_date`, RAW. Still raw, and still the sort key (`subtaskSortKey()`
   * below) and the native tooltip — `subtaskDateControl()` sets `open.title =
   * value` on the ISO deliberately (`task-drawer.js:4654`). What a row DRAWS
   * is `dueSaid` below.
   */
  dueDate: string | null;
  /**
   * ⚠️ THE WORDS, FINISHED — `subtaskDateControl()`'s own `var said =
   * window.TasksDateField.labelFor(value, '', t)` (`task-drawer.js:4614`).
   * A row said "2026-09-15" where vanilla says "15 Sep"/"Tomorrow", because
   * this shape carried only the ISO and Tier A has no `TasksDueLabel` to ask
   * — `web/seams.ts:1482`'s `dueLabel()` is Tier B's, and `DateCell`'s own
   * docblock states the settled rule this follows: *"`said` arrives
   * finished"*.
   *
   * ⚠️ OPTIONAL, AND THE FALLBACK IS VANILLA'S OWN. `labelFor()` answers
   * `String(value || '')` when `TasksDueLabel` is not on the document yet
   * (`date-field.js:78-83`) — so an absent `dueSaid` draws `dueDate`, which
   * is the same ISO the vanilla shows in the same window.
   */
  dueSaid?: string;
  /**
   * ⚠️ LATE, AND ONLY LATE — `TasksDateField.overdue(value, !!sub.
   * completed_at)` (`task-drawer.js:4615-4617`), which is what puts
   * `.is-overdue` on the wrapper and `color: var(--brick)` on the label
   * (`app-drawer.css:2832`). The row's OWN completion is half the answer: a
   * sub-task finished last week is finished, not owed (`date-field.js:41-45`).
   * `undefined` is "not late", the same as `false`.
   */
  dueOverdue?: boolean;
  assignee: { name: string; initials: string; avatar: string | null } | null;
  /**
   * ⚠️ FIX BATCH V6 — NEW. `assigned_to`, RAW — the sub-task's own row is a
   * `Task` with no `$hidden`, so this was already on the wire; only the
   * narrowed shape here did not carry it. Needed for the "Assigned to me"
   * filter (`viewedSubtasks()`'s own `mine` rule below), which compares an
   * ID, never a name — two people can share a first name, and the viewer's
   * own name is not otherwise known to this file at all.
   */
  assignedTo: number | null;
  /**
   * ⚠️ SUB-TASK PARITY ROUND — NEW, AND IT IS FOR THE ROW MENU ALONE.
   * `renderSubtasks()` writes `data-task-type` on every `<li>`
   * (`task-drawer.js:4986`) because "Sub-tasks are tasks, so one can be a
   * milestone or an approval — and 'Convert to' ticks the kind it already
   * is." `web/menu/row.ts`'s own `stateOf()` reads it off the element
   * (`:1936`), falling back to `'task'`.
   */
  type: string;
  /**
   * ⚠️ SUB-TASK PARITY ROUND — NEW, AND FOR THE SAME MENU.
   * `task-drawer.js:4993`'s own `data-priority`: "A row that declares none
   * reads as 'nobody has ranked this', so the panel would state the opposite
   * of the truth about a sub-task that IS ranked, and then write a change
   * that changes nothing. Empty is the honest answer for a null."
   */
  priority: string | null;
}

/** `subtaskSortKey()`'s own `sort` argument — `task-drawer.js:298`. */
export type SubtaskSortKind = 'manual' | 'assignee' | 'due';

/** Which way a sort other than `'manual'` reads. Meaningless for `'manual'` itself. */
export type SubtaskSortDirection = 'asc' | 'desc';

/**
 * The sub-tasks filter/sort menu's own state — `task-drawer.js`'s own
 * module-level `subtaskView`/`PLAIN_SUBTASK_VIEW` (`:274-284`). Pure view
 * state: nothing here is ever sent to the server, and it starts fresh every
 * time a task is opened, the same as `PLAIN_SUBTASK_VIEW` itself.
 */
export interface SubtaskView {
  hideDone: boolean;
  doneLast: boolean;
  mine: boolean;
  sort: SubtaskSortKind;
  direction: SubtaskSortDirection;
}

/** `PLAIN_SUBTASK_VIEW` — `task-drawer.js:274-284`. The menu's own resting state, and `subtaskViewIsPlain()`'s own "nothing chosen" answer. */
export const PLAIN_SUBTASK_VIEW: SubtaskView = {
  hideDone: false,
  doneLast: false,
  mine: false,
  sort: 'manual',
  direction: 'asc',
};

/**
 * What one row sorts by, as a string that compares correctly —
 * `task-drawer.js:298-304`'s own `subtaskSortKey()`.
 *
 * ⚠️ THE DATE IS CUT TO TEN CHARACTERS. `dueDate` arrives ISO, so lexical
 * order IS date order — and dropping the time half makes two sub-tasks due
 * the same day TIE, which keeps them in the order somebody dragged them into
 * rather than ordering them by an hour no row displays.
 *
 * @returns `''` where the row has nothing to sort by.
 */
export function subtaskSortKey(sub: TaskDetailSubtask, sort: SubtaskSortKind): string {
  if (sort === 'due') {
    return (sub.dueDate ?? '').slice(0, 10);
  }

  return (sub.assignee?.name ?? '').toLowerCase();
}

/**
 * Finished sub-tasks to the foot of the list, still in their own order —
 * `task-drawer.js:386-395`'s own `completedLast()`.
 *
 * ⚠️ AFTER THE SORT, NEVER INSIDE IT — a partition of whatever order was
 * chosen, not a tie-break inside it.
 *
 * ⚠️ AND STABLE ON BOTH SIDES: two passes over the array in the order it
 * arrived, which keeps rows in a manually-dragged arrangement in that
 * arrangement.
 */
function completedLast(rows: TaskDetailSubtask[], view: SubtaskView): TaskDetailSubtask[] {
  if (!view.doneLast) return rows;

  const open = rows.filter((sub) => sub.completedAt === null);
  const done = rows.filter((sub) => sub.completedAt !== null);

  return [...open, ...done];
}

/**
 * The sub-tasks to draw, out of the ones the server sent —
 * `task-drawer.js:306-366`'s own `viewedSubtasks()`.
 *
 * ⚠️ A NEW ARRAY, NEVER THE ONE IT WAS GIVEN. The on-screen (possibly
 * filtered/sorted) order must not corrupt the real stored order, which only
 * changes via an explicit drag/reorder producing a `position` write.
 *
 * @param viewerId Who is reading, for "assigned to me" — `null` when this
 *        screen genuinely does not know (never compared equal to an
 *        absent assignee; see the guard below).
 */
export function viewedSubtasks(
  subtasks: TaskDetailSubtask[],
  view: SubtaskView,
  viewerId: number | null
): TaskDetailSubtask[] {
  const rows = subtasks.filter((sub) => {
    if (view.hideDone && sub.completedAt !== null) return false;

    // ⚠️ NOBODY SIGNED IN MATCHES NOBODY. Without this guard an absent
    // viewer id would compare equal to an absent assignee (`null === null`),
    // and "Assigned to me" would answer with every UNassigned row.
    if (view.mine && (viewerId === null || sub.assignedTo !== viewerId)) return false;

    return true;
  });

  if (view.sort !== 'assignee' && view.sort !== 'due') {
    return completedLast(rows, view);
  }

  const descending = view.direction === 'desc';
  const sorted = [...rows].sort((a, b) => {
    const left = subtaskSortKey(a, view.sort);
    const right = subtaskSortKey(b, view.sort);

    // ⚠️ A ROW WITH NOTHING TO SORT BY GOES LAST IN BOTH DIRECTIONS. No
    // assignee is not "before A" and no deadline is not "the oldest":
    // sorting those to the top answers "who is this on?" with a column of
    // nobody, which is the one thing the reader did not ask to see first.
    if (left === '' || right === '') {
      return left === right ? 0 : left === '' ? 1 : -1;
    }

    if (left === right) return 0;

    return (left < right ? -1 : 1) * (descending ? -1 : 1);
  });

  return completedLast(sorted, view);
}

/**
 * Whether what is drawn IS the stored list, in the stored order —
 * `task-drawer.js:410-420`'s own `subtaskViewIsPlain()`.
 *
 * ⚠️ WHAT DECIDES IF SUB-TASKS CAN BE DRAGGED. A drop is written as a
 * `position` among siblings, computed from the row's index on screen — so
 * under a filter, or under any order but the manual one, that index is an
 * index into a different list and the move would land somewhere nobody
 * pointed at.
 *
 * ⚠️ "Completed at the bottom" COUNTS, however permanent it feels. Nothing
 * is hidden by it, but the rows are not in stored order any more, so a
 * drop's index is still an index into a different list.
 */
export function subtaskViewIsPlain(view: SubtaskView): boolean {
  return view.sort === 'manual' && !view.hideDone && !view.doneLast && !view.mine;
}

/** One row of `task.time_entries`. */
export interface TaskDetailTimeEntry {
  id: number;
  minutes: number;
  /** Raw — see this file's own report: unlike every other date on this page, the wire sends no finished label for it. */
  entryDate: string;
  note: string | null;
  who: string;
  viewerCanDelete: boolean;
}

/** One row of `timeline` — the Activity list. Far narrower than `ActivityBundle`; see this file's own report. */
export interface TaskDetailTimelineRow {
  /** The event's id, the cursor for the next older page. Absent from an older server. */
  id?: number | null;
  icon: string;
  text: string;
  actor: string;
  /** `Y-m-d H:i`, the reader's own zone — kept for anything that still needs the raw stamp; never rendered directly (plan D9/§4: `label` is the reader's clock). */
  at: string | null;
  /**
   * `Formatter::clockOf()` — the reader's own clock label (`1:05 PM`/`13:05`),
   * drawn instead of `at`. Optional/absent falls back to `at` — desktop's own
   * caller (`DesktopTaskPanel.tsx`) has not wired this yet (plan §6); a
   * required field here would have broken its build rather than its display.
   */
  label?: string | null;
  /** ISO 8601 instant, what the feed orders by. Absent or unparsable sorts as the oldest. */
  stamp?: string | null;
  /** The event type; `commented` rows repeat a comment card and are not drawn. */
  type?: string | null;
}

/** `task.recurrence`'s own finished summary — the schedule trigger draws no rule maths itself. */
export interface TaskDetailScheduleTrigger {
  /** `due_date`, `Y-m-d`, or `null`. */
  value: string | null;
  /** FINISHED — a summary a la `DueLabel::forDate()`, but for the whole schedule (date, time, repeat) at once. */
  said: string;
  overdue: boolean;
}

// ── Section prop bags ────────────────────────────────────────────────────

/**
 * One row an inline "+" popover can offer — the four pickers this batch
 * converts off `AddPicker`'s own centred overlay (people, labels, boards,
 * dependencies). Structurally the same shape `AddPicker.tsx`'s own
 * `AddPickerOption` already carries (Tier B, `web/app/task/AddPicker.tsx`) —
 * duplicated rather than imported, since Tier A may depend on nothing in
 * `web/` (the wrong direction: `web/` already depends on `ui/`).
 */
export interface TaskDetailPickerOption {
  id: number | string;
  label: string;
  hint?: string;
  /**
   * ⚠️ SUB-TASK PARITY ROUND — NEW. The person's own disc, for a picker whose
   * rows are PEOPLE. `fillAssignMenu()` (`task-drawer.js:4434-4449`) draws one
   * on every row of the sub-task assignee menu and says why: "no photo, and
   * the letters in the wrong place for the fallback the stylesheet expects …
   * assignee-pick.js owns what a person looks like; this asks it."
   * `/spaces/{id}/assignable` has carried `initials` and `avatar` per person
   * all along (`SpaceController::assignableAdmins()`), so nothing new is asked
   * of the server. `undefined` on a label, a board or a dependency — those
   * rows are not people and draw no disc.
   */
  face?: { initials: string; avatar?: string | null; team?: boolean };
  /**
   * ⚠️ EVERY TEAM THAT GRANTS THIS SPACE — the "add to space" picker's own,
   * and nothing else's. `TaskController::spaceOptions()` sends it per space
   * (`teams: [{id, name}]`, `:2020-2028`) precisely so this list can group the
   * way `/spaces` does; `undefined` on a person, a label, a dependency or a
   * parent, whose rows are not spaces and have no teams to group by.
   *
   * ⚠️ AN EMPTY ARRAY IS NOT `undefined`. `[]` is "granted by no team", which
   * `SpacesScreen::groupByTeam()` (`:683-725`) puts in a real bucket of its
   * own; `undefined` is "this list does not group at all".
   */
  teams?: Array<{ id: number; name: string }>;
  /**
   * ⚠️ A COMPANY BOARD REACHED FROM "MY TASKS" — stage 3 of One My tasks.
   * Picking it posts `/items/{id}/transfer`, not `/spaces`: the task leaves
   * the personal workspace for good. `undefined`/`false` is an ordinary
   * same-tenant link. The container sets this from `transfer_spaces` on
   * `/spaces/options`; Tier A only uses it to group and label the row.
   */
  transfer?: boolean;
  /**
   * Workspace name for a transfer row — drawn as the hint, and as the
   * group heading when several company workspaces are offered.
   */
  workspace?: string | null;
  /** Workspace id for a transfer row — the group key when grouping by workspace. */
  workspaceId?: number | null;
}

export interface TaskDetailPeopleProps {
  people: TaskDetailPerson[];
  unassignedLabel: string;
  /**
   * Opens the picker that adds a FOLLOWER. Never the assignee — see
   * `onOpenAssigneePicker`. `null` withholds the whole add/remove-follower
   * affordance — same convention as `TaskDetailAccessProps.addLabel` — for a
   * personal-only task, where there is no follower to add or remove.
   */
  addLabel: string | null;
  /**
   * ⚠️ A PLAIN WORD, NOT A SENTENCE — `app.js.assignee_change`.
   * `PeopleRow` concatenates it with the assignee's own name the same way
   * `BoardsRow`/`DependencyList` already build their accessible labels —
   * `people[].removeLabel` below is the one label that arrives pre-composed.
   */
  reassignLabel: string;
  /** Adds a FOLLOWER — never routes to the assignee. See `PeopleRow`'s own docblock: "NO ✕ ON THE ASSIGNEE, EVER." */
  onOpenPicker: () => void;
  /** Opens the picker that ASSIGNS or REASSIGNS — including to "Unassigned". The only door onto `assigned_to`. */
  onOpenAssigneePicker: () => void;
  /** Removes a FOLLOWER. Never called for the assignee — `PeopleRow` draws no control that would call it for one. */
  onRemove: (id: number) => void;
  /**
   * ⚠️ NEW. The inline "add a follower" popover this batch converts off
   * `AddPicker`'s own centred overlay — `task-detail.blade.php:283-300`'s
   * `tasks-drawer-people-add`/`tasks-drawer-people-pop`. The candidates
   * `onOpenPicker` already fetches. Every field below is optional so a
   * caller from before this batch (none draw the popover open) keeps
   * working with nothing supplied — `TaskDetailView`'s own render treats a
   * missing `pickerOptions` as `[]`, never a crash.
   */
  pickerOptions?: TaskDetailPickerOption[];
  pickerLoading?: boolean;
  pickerSearchPlaceholder?: string;
  /** `app.js.people_no_match` — the same text whether nobody is left to add or a search narrowed the list to nothing; vanilla draws no second wording for the two cases here. */
  pickerEmptyLabel?: string;
  /** Notice displayed in the popover (e.g. when collaborators cannot be added because task is only in personal space). */
  pickerNotice?: string;
  /** Whether the search input should be disabled/omitted. */
  pickerSearchDisabled?: boolean;
  onPick?: (option: TaskDetailPickerOption) => void;
  /**
   * ⚠️ NEW — THE ASSIGNEE PICKER'S OWN PICK, AND IT IS NOT `onPick`.
   * `onPick` above adds a FOLLOWER (`/followers` with `admin_id`,
   * `task-drawer.js:10857-10900`); this one REPLACES the assignee
   * (`/assign` with `assigned_to`, `:10041-10088`) and is the only route to
   * `'unassigned'`. Two controls, two writes — the split `AssigneeRow`'s own
   * docblock sets out, now that both draw an inline popover off the same
   * `pickerOptions` and could otherwise be mistaken for one.
   *
   * ⚠️ THE FIVE FIELDS ABOVE ARE SHARED BY BOTH. `TaskSurface` keeps one
   * `pickerOptions` for every picker on the page and only one popover is
   * open at a time, so the list belongs to whichever door was pressed last.
   */
  onPickAssignee?: (option: TaskDetailPickerOption) => void;
}

export interface TaskDetailBoardsProps {
  openRequest?: object;
  memberships: TaskDetailBoardMembership[];
  addLabel: string;
  homeLabel: string;
  removeLabel: string;
  homeBadgeLabel: string;
  /** `t('unsectioned')` — "No section". The empty option, and what a read-only row says with no section. */
  sectionNoneLabel: string;
  /** `t('section_unknown')` — the DISABLED option for a section this space's list does not hold. */
  sectionUnknownLabel: string;
  /** `t('section')` — the picker's accessible name. */
  sectionLabel: string;
  onSetHome: (id: number) => void;
  onRemove: (id: number) => void;
  onAdd: () => void;
  /**
   * ⚠️ THE MOVE ENDPOINT, NOT THE UPDATE ONE, and the payload NAMES THE
   * SPACE — `task-drawer.js:9533-9598`. The container posts it; this file
   * only says which row and which column.
   */
  onPickSection: (boardId: number, sectionId: number | null) => void;
  /**
   * `boardSectionHidden()`'s own `!!task.parent` — a sub-task is drawn under
   * its parent in every view, so no row draws a picker at all.
   */
  isSubtask: boolean;
  /**
   * ⚠️ NEW. The inline "add to space" popover — `task-detail.blade.php:
   * 600-660`'s own `tasks-drawer-board-add-button`/`tasks-boards-pop`.
   * Optional, the same "nothing supplied, nothing crashes" rule as
   * `TaskDetailPeopleProps.pickerOptions`.
   */
  pickerOptions?: TaskDetailPickerOption[];
  pickerLoading?: boolean;
  pickerSearchPlaceholder?: string;
  /** `app.js.board_no_match` — a search narrowed the list to nothing. */
  pickerEmptyLabel?: string;
  /** `app.js.board_none_left` — there was nothing to search AT ALL; `drawBoardOptions()`'s own two-message split, `task-drawer.js:9684-9689`. */
  pickerEmptyLabelNoOptions?: string;
  /**
   * ⚠️ `app.js.no_team` — "Not tied to a team", the SAME words `/spaces`
   * puts on the bucket `SpacesScreen::groupByTeam()` builds for a space no
   * team grants (`:718-724`, `title => __('app.no_team')`).
   *
   * ⚠️ AND SUPPLYING IT IS WHAT TURNS THE GROUPING ON. Tier A cannot read a
   * lang key, so the word arriving is the container saying "group this list";
   * `undefined` leaves the picker the flat list it was, which is what every
   * test fixture and every non-space picker gets.
   */
  pickerNoTeamLabel?: string;
  /**
   * ⚠️ `app.js.join_workspace` — heading over the transfer destinations when
   * the task is in My tasks and every company board is one workspace away.
   * Supplying it (with transfer rows in `pickerOptions`) is what turns that
   * section on; `undefined` leaves the picker the same-tenant list it was.
   */
  pickerJoinWorkspaceLabel?: string;
  onPick?: (option: TaskDetailPickerOption) => void;
  /**
   * ⚠️ NEW. Ticked, drawn only when the task has sub-tasks —
   * `task-detail.blade.php:642-646`, `task-drawer.js:9641-9642,9751`: "the
   * question is only worth asking when there is something to ask it
   * about." `null` hides the row outright; the checked value is the
   * container's because it rides straight into the write payload.
   */
  includeSubtasks?: { checked: boolean; onChange: (checked: boolean) => void; label: string } | null;
}

export interface TaskDetailSourceProps {
  /** The stored address. `null` hides the line outright — no input, no Attach button, ever; see `renderSource()`'s own guard, `task-drawer.js:8790`. */
  url: string | null;
  /**
   * ⚠️ THE HOST, NOT THE WHOLE ADDRESS — `renderSource()`'s own reason: "a
   * tracking-tagged URL is two lines of unreadable characters, and what a
   * reader needs to decide whether to click is which site it goes to." The
   * full address is the `title` and the href. FINISHED by the container
   * (`TasksLinkTitle.hostOf`) — Tier A parses no URLs.
   */
  host: string | null;
  removeLabel: string;
  onRemove: () => void;
  /**
   * ⚠️ IT IS A LINK, AND IT WAS DRAWN AS PROSE. `task-detail.blade.php:475`
   * is an `<a href target="_blank" rel="noopener noreferrer">` — the whole
   * point of a source is opening it. Tier A cannot emit an `href`, so the
   * container opens it; `role="link"` below is what makes this announce and
   * query as one.
   */
  onOpen: () => void;
}

export type TaskDetailCompletion =
  | { kind: 'complete'; done: boolean; label: string; onToggle: () => void }
  | { kind: 'approval'; status: string; outcomes: ChoiceOption[]; onDecide: (value: string) => void };

export interface TaskDetailMoveProps {
  targets: Array<{ id: number; name: string }>;
  triggerLabel: string;
  onMove: (id: number) => void;
  /**
   * ⚠️ POPOVER FIX PASS — NEW. `app.js.search` — every board in the
   * workspace can move here, the same "grows with the workspace, not with
   * this one task" shape the four converted pickers already needed search
   * for. `undefined` draws no search box.
   */
  searchPlaceholder?: string;
}

/**
 * ⚠️ FIX BATCH V4. "Merge duplicate…" — `task-detail.blade.php:209-225`'s own
 * `tasks-drawer-merge-open`: a DRAWER-ONLY row, like `move` above it, never
 * one of `web/menu/row.ts`'s `itemsFor()` rows (that file has no `'merge'`
 * action at all — the right-click menu does not offer it). `null` when the
 * task's own `viewer_can_edit` is false, matching that button's own
 * `hidden = !canEdit`.
 */
export interface TaskDetailMergeProps {
  label: string;
  onPress: () => void;
}

/**
 * ⚠️ FIX BATCH V4. The DRAWER'S OWN delete trigger —
 * `task-detail.blade.php:257-267`'s own comment: "deliberately not generated
 * with the rest" of the acts list, because deleting the task the panel is
 * ABOUT has to shut the panel, which the shared dispatcher does not do.
 * `null` when `viewer_can_edit` is false — the same gate `itemsFor()` puts
 * on its own `delete` row (`web/menu/row.ts`).
 */
export interface TaskDetailDeleteActProps {
  label: string;
  onPress: () => void;
}

/**
 * ⚠️ FIX BATCH V4. One row of the "Convert to" flyout that is a VERB AMONG
 * STATES — `web/menu/row.ts`'s own `convertItems()` comment: "'Subtask' asks
 * which task to hang this one under; 'Note' takes the work off the space...
 * Neither can carry a tick — the task is never already one." The other three
 * rows (Task/Milestone/Approval) are NOT here — they are `props.kind`,
 * reused rather than duplicated (see `ActsMenu`'s own docblock).
 */
export interface TaskDetailConvertTarget {
  key: string;
  label: string;
  /**
   * ⚠️ NEW. `convertItems()`'s own glyph for this row —
   * `fa-diagram-project`/`fa-note-sticky`/`fa-folder-tree` (`web/menu/row.ts:
   * 1506-1513`). The three KIND rows above these are `props.kind`, whose
   * options carry no icon of their own, so their glyphs are read from
   * `CONVERT_KIND_GLYPHS` below — the same fixed table `convertItems()` is.
   */
  icon: string;
  onPress: () => void;
}

/**
 * ⚠️ THE THREE KIND ROWS' GLYPHS, from `web/menu/row.ts`'s own `convertItems()`
 * (`:1503-1505`). A table here rather than a field on `ChoiceOption` because
 * `kind.options` is shared with the kind picker in the props block, which
 * draws no glyph at all and would then be carrying one for nobody; and
 * because vanilla's own answer is a table too, in the same order, three rows
 * long. A kind with no entry draws no glyph rather than a wrong one.
 */
const CONVERT_KIND_GLYPHS: Record<string, string> = {
  task: 'fas fa-circle-check',
  milestone: 'fas fa-diamond',
  approval: 'fas fa-stamp',
};

/**
 * ⚠️ FIX BATCH V4 — REDEFINED. A prior round's `{label, onPress}` (a single
 * ghost button, never wired — `TaskSurface.tsx` always passed `convert:
 * null`) is gone. The flyout `task-detail.blade.php:227-248`'s own
 * `tasks-drawer-convert-wrap` draws six rows from ONE list
 * (`web/menu/row.ts`'s own `convertItems()`): Task/Milestone/Approval carry a
 * tick and are `props.kind` (already fully wired); Subtask/Note/Space never
 * carry one and are `targets` below. `null` hides the WHOLE flyout —
 * `renderConvert()`'s own `wrap.hidden = !task.viewer_can_edit || …`.
 */
export interface TaskDetailConvertProps {
  /** The trigger row's own label — `t('convert_to')`, "Convert to". */
  label: string;
  targets: TaskDetailConvertTarget[];
}

/**
 * ⚠️ FIX BATCH V4. `web/menu/row.ts`'s own four rows — pushed with NO
 * `state.canEdit` guard at all, unlike everything else in this menu, so a
 * viewer sees them too (`renderActs()`'s own `links` bucket:
 * `item.action === 'copy-link' || item.action === 'open-focus' ||
 * item.action.indexOf('new-') === 0`). Never nullable for that reason — the
 * gate this whole group carries is "the reader may see the task at all",
 * which is true of anyone this screen is drawn for.
 */
/**
 * ⚠️ NEW. Which space the task is on, said under its name —
 * `task-detail.blade.php:444`'s own `#tasks-drawer-space`, written by
 * `renderSpace()` (`task-drawer.js:3975-4010`). This port drew nothing there
 * at all, so a task opened from Home, the calendar or search was a title with
 * nowhere to put it.
 *
 * ⚠️ `null` DRAWS NOTHING, AND THAT IS TWO DIFFERENT CASES AT ONCE: a task on
 * no space, and a task whose space the PAGE has already named. Both are the
 * container's to decide — `renderSpace()` hides the line when
 * `window.TASKS_SPACE_ID` matches the task's own space, *"where the heading
 * has already said it"*, and Tier A cannot read a global.
 */
export interface TaskDetailSpaceLinkProps {
  /**
   * The space's name — or the finished words "Personal task" for the reader's
   * own space, `renderSpace()`'s own substitution and its own reason: *"The
   * space is called 'My tasks' everywhere else, which under a title reads as a
   * heading rather than as an answer to 'whose space is this on'."*
   */
  label: string;
  /** `fas fa-user` for the personal space, `fas fa-table-columns` for a board. */
  glyph: string;
  /**
   * ⚠️ A LINK, AND THE HREF IS THE CONTAINER'S. *"the next question after
   * 'which board' is usually 'show me that board'"* — and the personal space
   * lives at `/mine` rather than at its own id, which is a routing fact Tier A
   * has no business knowing.
   */
  onPress: () => void;
}

export interface TaskDetailLinksProps {
  copyLabel: string;
  onCopyLink: () => void;
  openFocusLabel: string;
  onOpenFocus: () => void;
  newTabLabel: string;
  onOpenNewTab: () => void;
  newWindowLabel: string;
  onOpenNewWindow: () => void;
}

export interface TaskDetailActsProps {
  /**
   * ⚠️ POPOVER FIX PASS — `icon` NEW. `web/menu/row.ts`'s own
   * `itemsFor()` rows carry an icon for every entry it pushes
   * (`{action:'duplicate', label:t('duplicate_task'), icon:'fa-clone'}`,
   * `{action:'follow-up', ..., icon:'fa-diagram-next'}`) — this array
   * dropped the field entirely, so the menu's first two rows rendered
   * label-only beside five siblings (Follow/Move/Merge/Convert/links) that
   * all carry a glyph. `undefined` draws no glyph (reserving the same
   * column width every other row's icon sits in, so the labels still line
   * up) — every caller before this fix pass.
   */
  acts: Array<{ key: string; label: string; tone?: 'primary' | 'danger' | 'ghost'; icon?: string }>;
  onAct: (key: string) => void;
}

/**
 * ⚠️ FIX BATCH V4. One space this task is readable through —
 * `TaskController::accessPanel()`'s own JSON, read fresh every time the eye
 * opens (never carried with the task — see `TaskDetailAccessProps.onOpen`).
 */
export interface TaskDetailAccessSpace {
  id: number;
  name: string;
  /** `space_id === task.space_id` — the SAME flag `TaskDetailBoardMembership.isHome` already carries for the boards block; this is the access panel's own copy because it answers a different fetch (`accessPanel()`, not `detailPayload()`). */
  isHome: boolean;
  /**
   * FINISHED by the container — `t('access_readers', {count})`, e.g. "4 who
   * can read". Tier A has no placeholder substitution (the same discipline
   * `TaskDetailHistoryProps.timelineCappedLabel` already follows) — this is
   * `readers.length`, worded, never a bare number this file formats itself.
   *
   * ⚠️ IT IS THE ROW'S ACCESSIBLE NAME, NOT THE PILL. The pill shows the bare
   * number, as `.tasks-drawer-access-count` does; this sentence goes into the
   * head's `accessibilityLabel` beside the space's name, because
   * `accessSpaceRow()` builds exactly that — *"Read out, the row is
   * 'Fundraising 2026, six' — a pill is a shape, and a shape says nothing."*
   */
  memberCountLabel: string;
  /**
   * ⚠️ NEW. `accessPanel()`'s own `color` — the space's colour, `null` for one
   * that has none, which draws `--faint`: `.tasks-board-dot`
   * (`app-drawer.css:4021-4027`) ships that default and `accessSpaceRow()`
   * overwrites it only `if (space.color)`.
   */
  color: string | null;
  /**
   * ⚠️ NEW, AND IT IS WHAT MAKES THE ROW OPEN. `accessPanel()` sends `readers`
   * (admin ids) beside a `people` map — *"A MAP, NOT A LIST PER SPACE. Most
   * people can read most spaces"* — and `accessSpaceRow()` joins the two to
   * fill the list each row unfolds (`task-drawer.js:3094-3104`). The CONTAINER
   * does that join: Tier A takes finished rows, never two halves and the
   * instruction to put them together.
   *
   * A reader the map does not name is dropped rather than drawn blank, which
   * is `accessSpaceRow()`'s own `if (!person) { return; }` — so this can be
   * SHORTER than `readerCount`, and that is why the count is its own field.
   */
  readers: Array<{ id: number; name: string; initials: string; avatar: string | null }>;
  /**
   * ⚠️ WHAT THE PILL SAYS, AND IT IS THE ID COUNT, NOT `readers.length`.
   * `accessSpaceRow()` writes `String(readers.length)` off the ids the
   * endpoint sent, BEFORE the join drops anyone the `people` map does not
   * name. Reading the pill off the drawn list instead would quietly under-
   * report who can see the task — the one number on this panel that must not
   * be too small. Same source as `memberCountLabel`'s own sentence.
   */
  readerCount: number;
}

/**
 * ⚠️ FIX BATCH V4 — NEW. "Who can see this task" — `task-detail.blade.php:
 * 322-418`'s own `tasks-drawer-access-pop`. Belongs to BOTH frames (page and
 * panel), unlike the place menu and Close beside it in the vanilla's
 * top-right corner — those are chrome `TaskPanelHost.tsx` already draws; see
 * this file's own head docblock.
 *
 * ⚠️ NEVER `null`. The eye itself carries no permission gate at all in the
 * vanilla — `#tasks-drawer-access` is never `.hidden`ed — because reading
 * who can see a task needs no edit right, only the right to see the task,
 * which is true of anyone this screen is drawn for.
 */
export interface TaskDetailAccessProps {
  /**
   * ⚠️ ASKED AGAIN EVERY TIME, never cached with the task —
   * `setAccessOpen()`'s own comment: "Spaces are added and people are given
   * roles while a panel is open, and a cached answer … is the one answer in
   * the drawer that must not be stale." `status` starts `'loading'` the
   * moment the panel opens; `onOpen` is what the container answers with a
   * fresh fetch.
   */
  status: 'loading' | 'ready' | 'failed';
  /**
   * `access_title` — "Who can see this task". `task-detail.blade.php:356-373`'s
   * own dual use: the eye's `aria-label` AND the popover's own heading are
   * the SAME string there, never two.
   */
  titleLabel: string;
  spaces: TaskDetailAccessSpace[];
  homeBadgeLabel: string;
  loadingLabel: string;
  failedLabel: string;
  /** `access_none` — drawn when `status === 'ready'` and `spaces` is empty. */
  emptyLabel: string;
  /** `access_partial` — "Spaces you cannot see are not listed here." ALWAYS drawn, whether or not anything is actually hidden — see this file's own report on why a conditional caveat would itself be the disclosure. */
  noteLabel: string;
  copyLabel: string;
  onCopyLink: () => void;
  /**
   * `null` hides "Add to space" — `setAccessOpen()`'s own rule: "THE
   * EXISTING CONTROL'S OWN ANSWER, not a second opinion about who may add a
   * space" (`el('tasks-drawer-access-add').hidden = boards block's own add
   * control being hidden`). The container decides from the SAME facts
   * `boards.onAdd` already reads, never a second permission check here.
   */
  addLabel: string | null;
  onAdd: () => void;
  onOpen: () => void;
}

export interface TaskDetailAiStepsProps {
  label: string;
  onPress: () => void;
}

/**
 * The filter/sort menu's static, translated furniture — `task-detail.blade.php:
 * 1153-1270`'s own drop. The menu's own STATE (which filters/sort are chosen)
 * is `SubtasksList`'s own local state, never a prop — pure view state with no
 * server round trip, the same as a fold's own `open` flag on this page.
 */
export interface TaskDetailSubtaskViewLabels {
  /** `app.js.subtask_view` — the `fas fa-sliders` button's own aria-label. */
  menuLabel: string;
  filterHeading: string;
  hideCompleted: string;
  completedLast: string;
  assignedToMe: string;
  sortHeading: string;
  manualOrder: string;
  byAssignee: string;
  aToZ: string;
  zToA: string;
  byDeadline: string;
  oldest: string;
  newest: string;
  /** `app.js.subtask_sorted_no_drag` — shown above the list whenever `subtaskViewIsPlain()` answers false. */
  noDragNotice: string;
  /** `app.js.no_subtasks_match` — a DIFFERENT sentence from `emptyLabel`, drawn when a filter hides every row of a non-empty list. */
  noMatchLabel: string;
}

/**
 * ⚠️ DRAW THIS ANCHORED PANEL THROUGH THE CONTAINER INSTEAD OF IN THE FLOW —
 * the frame's own answer to "my scroller would cut this off".
 *
 * The task panel's body is a scroll container (`.piju-task-panel-scroll`), and a
 * scroll container clips what overflows it: in `centre`, where the sheet is
 * `height: auto` under a 90vh cap, the schedule panel opened from a row near
 * the bottom was cut mid-calendar. The vanilla never had that problem because
 * `web/schedule/picker.ts` hangs its panel off `<body>` in viewport coordinates,
 * and this product's own `SchedulePickerHost` already does the same for the
 * page's date cells.
 *
 * Tier A cannot: `position: 'fixed'` is refused by `@piju/ui`'s
 * `StyleSheet.create` and a portal is `react-dom`. So the anchor stays here,
 * exactly as it was, and its CHILD is handed to this function — the web
 * container's `HoistedPanel`, or nothing at all. `undefined` (the task's own
 * page, and every test that mounts this file alone) draws in the flow, which
 * is what a frame with no scroller of its own wants.
 */
export type HoistPanel = (node: React.ReactNode) => React.ReactNode;

/** The identity `HoistPanel` — what a frame that hoists nothing gets. */
const inFlow: HoistPanel = (node) => node;

/** The small italic note under a box — `typingLine` and `editingLine` both. */
const noticeStyle = (tokens: ReturnType<typeof useTokens>) =>
  ({
    marginTop: 5.6,
    fontFamily: tokens['font-sans'],
    fontSize: 11.84,
    lineHeight: 16.576,
    fontStyle: 'italic',
    color: tokens.faint,
  }) as const;

/**
 * The composer — the next line of the list, never a form under it —
 * `task-detail.blade.php:1352-1420`. The date and the assignee "hold their
 * answer in the page until submit" (the vanilla's own words), which the
 * container is what resets, together, once the create lands.
 */
export interface TaskDetailSubtaskComposerProps {
  /** See `HoistPanel` — the composer's own date panel, out of the panel's scroller. */
  hoistPanel?: HoistPanel;
  /** `app.js.add_subtask` — the title field's own placeholder. */
  titlePlaceholder: string;
  /** Every keystroke — this file holds no draft of its own to read back at submit; the container does. */
  onTitleChange: (title: string) => void;
  onSubmit: () => void;
  /** `app.js.subtask_add` — the button that appears once the line has text, for readers who never press Enter. */
  addLabel: string;
  busy: boolean;
  /**
   * ⚠️ BUMPED AFTER EVERY SUCCESSFUL CREATE — `TimeSection`'s own `gen`
   * idiom. `@piju/ui`'s `TextInput` takes no controlled `value` (only
   * `defaultValue`), so clearing the title/date fields once a sub-task is
   * made means remounting them with a fresh `key`, not re-rendering with a
   * new prop.
   */
  resetKey: number;
  /** `YYYY-MM-DD`, or `null` for no date chosen — read back to seed the date field whenever its popover (re)opens. */
  dueDate: string | null;
  /**
   * ⚠️ THE WORDS FOR `dueDate` ABOVE, FINISHED — the composer's own control is
   * `subtaskDateControl()` too, and the vanilla relabels it through
   * `TasksDateField.relabel()` on every change (`date-field.js:110-130`), so
   * the composer says "Tomorrow" for the same reason a row does. Absent falls
   * back to the ISO, `labelFor()`'s own answer with no module loaded — see
   * `TaskDetailSubtask.dueSaid`.
   */
  dueSaid?: string;
  onDueDateChange: (date: string | null) => void;
  /**
   * ⚠️ THE PRODUCT'S OWN "when" PANEL FOR THE LINE BEING TYPED, exactly as
   * every sub-task ROW already gets one (`TaskDetailSubtasksProps.
   * rowSchedulePicker`). `undefined` falls back to `datePicker`'s
   * calendar-only popover, which is what this field drew until now — a month
   * grid and nothing else: no Today/Tomorrow/Next week/Tonight, no time, no
   * length, no reminder.
   *
   * ⚠️ AND THIS IS DELIBERATELY MORE THAN THE VANILLA'S OWN COMPOSER, which
   * reveals a native `<input type="date">` here (`task-detail.blade.php:1386-
   * 1396`). The vanilla says why the ROWS stopped doing that
   * (`task-drawer.js:10344-10361`): *"THE PRODUCT'S PANEL, NOT THE BROWSER'S.
   * The disc used to reveal a native `<input type="date">`, which can say a
   * day and nothing else — the hour, the length and the reminder were
   * reachable only by opening the sub-task and pressing its chip."* Every word
   * of that is as true of the line that MAKES the sub-task, and the create
   * endpoint has always accepted the same five columns
   * (`TaskRequest::baseRules()`), so the panel here writes nothing the server
   * would have to drop.
   *
   * ⚠️ NOTHING IS SAVED FROM IT EITHER — the container holds the answer until
   * the form is submitted, the same rule the date and the assignee already
   * follow here. OK on this panel commits to the DRAFT, never to a task that
   * does not exist yet; see `TaskSurface`'s own `composerScheduleHook`.
   */
  schedulePicker?: Omit<SchedulePickerProps, 'testID'>;
  /** `app.js.subtask_set_due` — the `far fa-calendar` button's own aria-label. */
  dateOpenLabel: string;
  clearDateLabel: string;
  /** The picked assignee's name, or `null` for nobody chosen. */
  assigneeLabel: string | null;
  /** `app.js.subtask_assign` — the `far fa-user` button's own aria-label. */
  assigneeOpenLabel: string;
  /**
   * ⚠️ FIX ROUND — REDEFINED. Used to open the shared `AddPicker` MODAL; now
   * fired only on the transition INTO the inline popover below (the
   * "fetch, never on close, never twice for one open" rule
   * `openInlinePicker()` already keeps for the four converted pickers) —
   * `assignOptions`/`assignOptionsLoading` (siblings on
   * `TaskDetailSubtasksProps`, injected here by `SubtasksList`) are what the
   * popover actually draws.
   */
  onOpenAssigneePicker: () => void;
  /** ⚠️ NEW. A name pressed in the inline popover — sets the DRAFT, never `/items/{id}/assign` (that write waits for submit). */
  onPickAssignee: (option: TaskDetailPickerOption) => void;
}

/**
 * ⚠️ FIX ROUND — NEW. The real calendar the composer's date field and each
 * row's own now open, instead of a hand-typed `YYYY-MM-DD` popover —
 * exactly the `ScheduleCalc`/today/glyphs bag `props.schedule.picker`
 * already carries for the task's OWN due date, handed down again rather
 * than a second calculator (`SchedulePicker.tsx`'s own "ONE CALCULATOR, TWO
 * RENDERERS" rule — this makes three). `labels` are `previous_month`/
 * `this_month`/`next_month`, the SAME three every calendar on this page
 * already carries.
 */
export interface TaskDetailSubtaskDatePicker {
  calc: ScheduleCalc;
  /** Today, as `Y-m-d`. The server's day, never the browser's. */
  today: string;
  labels: { previousMonth: string; thisMonth: string; nextMonth: string };
  glyphs: { previousMonth: React.ReactNode; thisMonth: React.ReactNode; nextMonth: React.ReactNode };
}

/**
 * ⚠️ SUB-TASK PARITY ROUND — REPLACES `TaskDetailSubtaskActsProps`, WHICH IS
 * GONE ALONG WITH THE HAND-ROLLED MENU IT DESCRIBED. A prior round drew its
 * own reduced popover here — complete/duplicate/follow-up/priority/delete —
 * while vanilla's ⋯ opens `web/menu/row.ts`'s REAL row menu: Duplicate task `D`,
 * Create follow-up task `F`, Mark complete `Space`, Convert to `C` (with its
 * own flyout), Add to space `S`, Open task details `O`, Open in focus, Open in
 * new tab `T`, Open in new window `W`, Copy task link `L`, Delete task `⌫`,
 * each with its keyboard chip. `task-drawer.js:5164-5186`'s own comment on why
 * that button exists at all — "Sending delete to the menu only works if the
 * menu can be found" — is an argument for the module's menu, not for a second
 * one beside it.
 *
 * ⚠️ THE ID GOES UP, NEVER A RECT. `TaskRow.tsx`'s own `onRowMenu` split,
 * repeated verbatim: a Tier A component has no portable way to measure itself
 * in VIEWPORT coordinates, so the container finds
 * `[data-row-menu-for="{id}"]`, measures it, and calls `web/seams.ts`'s own
 * `openRowMenu()`. `undefined` draws no ⋯ at all.
 */

/** One suggested step, editable and ticked/unticked before it becomes a real sub-task — `task-steps.js`'s own `.tasks-steps-row`. */
export interface TaskDetailSubtaskStep {
  id: number;
  title: string;
  kept: boolean;
}

/**
 * "Break into steps" — a review panel, never instant creation. `items`
 * `null` draws no panel at all (closed); an empty array is a real, if
 * unlikely, answer ("nothing is missing") and still draws the panel frame.
 * `triggerLabel`/`onAsk` gate the WHOLE feature: `undefined` draws no
 * trigger — `task-steps.js`'s own "hidden where it could not work" (a
 * reader who may not edit, or an instance with the tasks AI surface off).
 */
export interface TaskDetailSubtaskStepsProps {
  /** `app.js.break_into_steps` — the `fas fa-wand-magic-sparkles` trigger. */
  triggerLabel: string;
  onAsk: () => void;
  busy: boolean;
  reviewHeading: string;
  note: string;
  keepLabel: string;
  editLabel: string;
  items: TaskDetailSubtaskStep[] | null;
  onToggleKeep: (id: number) => void;
  onEditTitle: (id: number, title: string) => void;
  /** The base label — `steps_add`; the ticked count is THIS file's own `relabel()`, appended when it is more than zero. */
  addLabel: string;
  onAccept: () => void;
  discardLabel: string;
  onDiscard: () => void;
  /** "Suggest more", never "try again" — re-asks, appending to `items` rather than replacing it. */
  moreLabel: string;
  onAskMore: () => void;
}

export interface TaskDetailSubtasksProps {
  /** See `HoistPanel` — a ROW's own date panel, out of the panel's scroller. */
  hoistPanel?: HoistPanel;
  /**
   * ⚠️ FIXER ROUND precedent — `TaskDetailTimeProps.taskId`'s own reason,
   * restated here: `Task.tsx`'s container instance persists across an
   * Inertia visit to a DIFFERENT task, so the filter/sort menu's local
   * state needs to know when it must reset rather than carry task A's
   * chosen filters onto task B — `task-drawer.js`'s own module-level
   * `subtaskView` starts fresh every time the drawer opens a task.
   */
  taskId: number;
  subtasks: TaskDetailSubtask[];
  unassignedLabel: string;
  emptyLabel: string;
  /**
   * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 9. The PARENT task's own complete
   * right, never a per-subtask edit right — `task-drawer.js`'s own
   * `box.disabled = !task.viewer_can_complete;` ("A commenter may close
   * what is theirs, so this follows the parent's complete right rather
   * than its edit right.").
   */
  viewerCanComplete: boolean;
  /** Who is reading — see `TaskDetailSubtask.assignedTo`'s own docblock on why this is an id and never a name. */
  viewerId: number | null;
  onOpen: (id: number) => void;
  /** Ticks or reopens one sub-task — `POST /items/{id}/complete` or `/reopen`, `task-drawer.js`'s own `renderSubtasks()` tick handler. */
  onToggleComplete: (id: number, done: boolean) => void;
  view: TaskDetailSubtaskViewLabels;
  /**
   * ⚠️ FIX BATCH V6 — REPLACES THE OLD `addLabel?`/`onAdd?` PAIR. The
   * FIXER ROUND note that pair's own docblock carried ("no honest URL …
   * `task.space` carries no slug") no longer holds: the create call needs
   * `task.space.id`, not a slug, and that id is already on this wire (see
   * `TaskSurface.tsx`'s own `/spaces/${spaceId}/assignable` fetches).
   * `undefined` still draws no composer at all, for a reader who may not
   * edit.
   */
  composer?: TaskDetailSubtaskComposerProps;
  /** `undefined` draws no "Break into steps" trigger — see that prop's own docblock. */
  steps?: TaskDetailSubtaskStepsProps;
  /**
   * ⚠️ FIX ROUND — NEW. Shared by the composer's own date field and every
   * row's own "set a deadline" control — see `TaskDetailSubtaskDatePicker`'s
   * own docblock. `undefined` alongside `composer` being `undefined`: a
   * reader who may not edit gets neither.
   */
  datePicker?: TaskDetailSubtaskDatePicker;
  /**
   * ⚠️ FIX ROUND — NEW. The people this task's space may assign work to —
   * the SAME candidates the composer's assignee popover already asked for
   * (`/spaces/{id}/assignable`), reused for every row's own inline popover
   * rather than a fetch per row. `onNeedAssignOptions` asks the container to
   * load them (a no-op once cached) — fired on the transition into open,
   * the composer's own `onOpenAssigneePicker` and each row's own trigger
   * alike.
   */
  assignOptions?: TaskDetailPickerOption[];
  assignOptionsLoading?: boolean;
  onNeedAssignOptions?: () => void;
  /**
   * ⚠️ FIX ROUND — NEW. A row's own "set a deadline"/"assign" controls —
   * `task-drawer.js`'s own `subtaskDateControl()`/`subtaskAssignControl()`,
   * `POST /items/{id}/update {due_date}` and `POST /items/{id}/assign
   * {assigned_to}`. `undefined` draws the same flat, non-interactive disc
   * `!canEdit` already draws in vanilla — a reader who may not edit gets
   * neither this nor the composer.
   */
  onSetSubtaskDue?: (id: number, date: string | null) => void;
  onSetSubtaskAssignee?: (id: number, personId: number | null) => void;
  /**
   * ⚠️ FIX ROUND — NEW. The SAME three words the composer's own controls
   * carry (`TaskDetailSubtaskComposerProps.dateOpenLabel`/`clearDateLabel`/
   * `assigneeOpenLabel`), repeated here for every row rather than one
   * sentence composed per row — Tier A has no translator to build "Set a
   * deadline — {title}" the way vanilla's own `subtaskDateControl()` does
   * (`t('subtask_set_due') + ' — ' + sub.title`); reported rather than
   * built, since a per-row finished sentence for a list that can run to
   * dozens of rows was more than this fix round's own brief asked for.
   */
  dateOpenLabel?: string;
  clearDateLabel?: string;
  assigneeOpenLabel?: string;
  /**
   * ⚠️ POPOVER FIX PASS — NEW. `app.js.search` ("Search") — the SAME generic
   * placeholder `TaskDetailPeopleProps.pickerSearchPlaceholder`/
   * `TaskDetailBoardsProps.pickerSearchPlaceholder` already use, shared by
   * every row's own assignee popover AND the composer's (`assignOptions` is
   * one cached list behind all of them — see that prop's own docblock).
   * `undefined` draws no search box, matching every picker on this page
   * before this fix pass: a caller that has not wired this through yet still
   * compiles, with the SAME "endless list" gap the four converted pickers
   * had until `PopoverList` grew a `search` prop for them.
   */
  assigneeSearchPlaceholder?: string;
  /**
   * ⚠️ SUB-TASK PARITY ROUND — NEW. Vanilla's `canEdit` for this whole list
   * (`renderSubtasks()`'s own `var canEdit = !!task.viewer_can_edit`,
   * `task-drawer.js:4925`), which decides THREE things a prior round inferred
   * from other props instead: whether the grip is drawn at all
   * (`:5005`), whether the title is a rename box or a button that opens
   * (`:5062`), and what `data-can-edit` declares to the row menu (`:4983` —
   * "the PARENT's right, not the sub-task's own"). Required: every caller
   * already has `task.viewer_can_edit` in hand.
   */
  viewerCanEdit: boolean;
  /** `app.js.subtask_open` — `task-drawer.js:5148`'s own `open.title = t('subtask_open')` on the `fas fa-chevron-right`. */
  openLabel: string;
  /**
   * The chevron's accessible name for ONE row, when a host names each row's
   * way in after its task (the desktop's "Open task: …", which every other
   * list there says). Absent: {@link openLabel}. The tooltip stays `openLabel`.
   */
  openLabelFor?: (subtask: TaskDetailSubtask) => string;
  /** `app.js.nested_subtasks` — `task-drawer.js:5106`'s own title on the `fas fa-diagram-next` + count badge. */
  nestedLabel: string;
  /** `app.js.drag_hint` — `task-drawer.js:5009`'s own `grip.title = t('drag_hint')`. */
  dragHintLabel: string;
  /** `app.js.subtask_rename` — `task-drawer.js:5074`'s own `aria-label` on the in-place rename box. */
  renameLabel: string;
  /**
   * ⚠️ SUB-TASK PARITY ROUND — NEW. The name corrected where it is read —
   * `saveSubtaskTitle()` (`task-drawer.js:10436`), `POST /items/{id}/update
   * {title}` and nothing else in the body. Called on commit only (blur or
   * Enter), never per keystroke, and never with an empty or unchanged name:
   * both of those are put back in silence, which is that function's own rule
   * ("AN EMPTY NAME IS NOT A RENAME"). `undefined` alongside
   * `viewerCanEdit: false`.
   */
  onRename?: (id: number, title: string) => void;
  /** `app.js.row_menu` — `task-drawer.js:5177`'s own `more.title = t('row_menu')` for this exact button. */
  rowMenuLabel?: string;
  /**
   * ⚠️ SUB-TASK PARITY ROUND — REPLACES `rowActs`. The ⋯ press: this file
   * hands UP the sub-task's id and the container measures the button and calls
   * `openRowMenu()` — see the docblock above `TaskDetailSubtasksProps`'s own
   * removed `TaskDetailSubtaskActsProps`. `undefined` draws no ⋯.
   */
  onRowMenu?: (id: number) => void;
  /**
   * ⚠️ SUB-TASK PARITY ROUND — NEW. The PRODUCT'S OWN "when" panel for the
   * row whose deadline is being set, not a bare month grid.
   * `task-drawer.js:10344-10361` is the receipt: "THE PRODUCT'S PANEL, NOT THE
   * BROWSER'S. The disc used to reveal a native `<input type="date">`, which
   * can say a day and nothing else — the hour, the length and the reminder
   * were reachable only by opening the sub-task and pressing its chip.
   * schedule-cell.js fetches the row's task and hands the panel to it."
   *
   * ⚠️ ONE PANEL, FOR ONE ROW AT A TIME — which is what `schedule-cell.js`
   * does too (it borrows the single mounted picker and hoists it). The
   * container seeds it from whichever row `onOpenRowSchedule` last named;
   * `undefined` falls back to `datePicker`'s calendar-only popover.
   */
  rowSchedulePicker?: Omit<SchedulePickerProps, 'testID'>;
  /** Which row the panel above is currently about — `null` when it closes. */
  onOpenRowSchedule?: (id: number | null) => void;
}

export interface TaskDetailLabelsWallProps {
  labels: LabelChipShape[];
  addLabel: string;
  removeLabel: string;
  emptyLabel: string | null;
  onOpenPicker: () => void;
  onRemove: (id: number) => void;
  /**
   * ⚠️ NEW. The inline label picker — `task-detail.blade.php:908-950`'s own
   * `tasks-drawer-label-open`/`tasks-drawer-label-pick`: a "+" that opens in
   * place and folds back after a label lands. `pickerOptions` are the
   * labels this task does not already carry. Optional, the same
   * "nothing supplied, nothing crashes" rule as `TaskDetailPeopleProps`.
   */
  pickerOptions?: TaskDetailPickerOption[];
  pickerLoading?: boolean;
  pickerSearchPlaceholder?: string;
  pickerEmptyLabel?: string;
  pickerEmptyNoOptionsLabel?: string;
  onPick?: (option: TaskDetailPickerOption) => void;
  /**
   * ⚠️ NEW. "Under it, a create-a-label form": a name (60 chars), a colour
   * defaulting to `#667eea`, and Add — ONE endpoint creates the label AND
   * attaches it (`POST /items/{id}/labels/create`, `task-drawer.js:11031`).
   * `undefined` withholds the whole form (no create door, or a caller from
   * before this batch).
   */
  newLabel?: {
    namePlaceholder: string;
    onNameChange: (name: string) => void;
    /**
     * ⚠️ TIER A MAY NOT RENDER `<input type="color">`
     * (`TierAStaysPortableTest`'s HTML-element check) — `ColourDot.tsx`'s
     * own `renderCustom` idiom, reused minimally rather than that whole
     * component: vanilla's own control here is a single native swatch, no
     * app-drawn palette (`task-detail.blade.php:945-946`), so the ten-swatch
     * `ColourDot` would over-deliver. The container hands back a real
     * `<input type="color">`, defaulting to `#667eea` on its own.
     */
    renderColorInput: () => React.ReactNode;
    submitLabel: string;
    onSubmit: () => void;
    busy: boolean;
    /** Bumped after every successful create — `SubtaskComposer`'s own `resetKey` idiom; `@piju/ui`'s `TextInput` takes no controlled `value`. */
    resetKey: number;
  };
}

/** Which half of the feed is drawn: everything, or only the comments. */
export type TaskDetailHistoryFilter = 'all' | 'comments';

export interface TaskDetailHistoryProps {
  /** The feed's caption — `t('activity_tab')`. */
  activityLabel: string;
  filter: TaskDetailHistoryFilter;
  onFilterChange: (filter: TaskDetailHistoryFilter) => void;
  filterLabels: { all: string; comments: string };
  /** `false` reads oldest first, with the composer under the newest. The view orders the feed; containers pass it raw. */
  newestFirst: boolean;
  /** The sort button's word, the state not the act — `t('newest_first')` / `t('oldest_first')`, FINISHED. */
  sortLabel: string;
  /** The sort button's name — `t('sort_order', {order})`, FINISHED. */
  sortAccessibilityLabel: string;
  onToggleSort: () => void;
  /** Comments in any order; the view sorts them by `created_at` and hoists the pinned. */
  comments: CommentItem[];
  commentLabels: CommentThreadLabels;
  /** The server's rows, newest first. */
  timeline: TaskDetailTimelineRow[];
  /**
   * Drawn at the oldest end when the filter is All and `timeline` is empty:
   * always when there are no comments, otherwise only with `timelineNotice`.
   */
  timelineEmptyLabel: string;
  /** The empty label is a status, not a statement about the task (desktop's "Needs a connection" / "Loading…"): it also draws beside comments, quietly. */
  timelineNotice?: boolean;
  /**
   * ⚠️ FIXER ROUND — DEFECT 6. `timeline_limit`/`timeline_more` were in
   * `Props` and ferried through `reask()`'s own `only` list, never drawn —
   * `task-drawer.js:2194-2198`'s own `t('timeline_capped', {count})`,
   * FINISHED by the container (never composed here — `:count` is a
   * placeholder no Tier A translator exists to fill). `null` when the list
   * did not actually hit the cap.
   */
  timelineCappedLabel: string | null;
  /**
   * Pages in the next older changes. Present only where the container can read them (online);
   * absent, a capped timeline keeps its `timelineCappedLabel` notice and nothing more can be read.
   */
  onLoadOlder?: () => void;
  /** The "Load older" button's word, FINISHED. */
  loadOlderLabel: string;
  /** A page is in flight: the button stays, disabled. */
  loadingOlder: boolean;
  /** "Show N more" for the oldest entries the feed folds away, FINISHED — `:count` again. */
  earlierLabel: (count: number) => string;
  /** "N more changes" under a folded run of changes, FINISHED. */
  moreChangesLabel: (count: number) => string;
  onEditComment: (id: number) => void;
  onDeleteComment: (id: number) => void;
  /** Absent draws no Report on any comment. */
  onReportComment?: (id: number) => void;
  onToggleCommentPin: (id: number, pinned: boolean) => void;
  onToggleReaction: (commentId: number, emoji: string, mine: boolean) => void;
  onAddReaction: (commentId: number) => void;
  onOpenCommentAttachment: (commentId: number, attachment: AttachmentItem) => void;
  onDeleteCommentAttachment: (commentId: number, attachment: AttachmentItem) => void;
  /** A composer slot — a rich editor is a DOM hole this file cannot dig; see `CommentThread.tsx`'s own note. */
  composer?: React.ReactNode;
  /**
   * ⚠️ FIX BATCH V5 — ITEM 4. The comment whose row is showing
   * `commentEditor` instead of its body, or `null` — forwarded verbatim to
   * `CommentThread`'s own `editingId` (batch V5c). Never optional: a
   * container with no editing story of its own still has to say "nobody",
   * the same way `history.comments` is always a list, even an empty one.
   */
  commentEditingId: number | null;
  /**
   * Forwarded verbatim to `CommentThread`'s own `editor` — see that prop's
   * docblock (batch V5c). This file digs no DOM hole itself; `undefined`
   * draws nothing extra, matching `commentEditingId === null`.
   */
  commentEditor?: React.ReactNode;
}

/**
 * ⚠️ FIXER ROUND — DEFECT 4. The one running clock a reader may have, in the
 * THREE states `task-drawer.js:8338`'s own `renderTimer()` draws: no run at
 * all, a run on THIS task, or — because there is one clock per reader and
 * not per task — a run on some OTHER one. Replaces the plain
 * `{label, onStop, onDiscard} | null` this batch invented, which could not
 * tell the second state from the third and so drew the same clock (or the
 * same missing one) regardless of which task the run was actually on.
 */
export type TaskDetailTimeRun =
  | { kind: 'none' }
  | {
      // ⚠️ FIXER ROUND — DEFECT 5. CARRIES A CLOCK TOO, NOW — `renderTimer()`
      // (`task-drawer.js:8377-8387`) draws the SAME ticking clock and the
      // SAME `unattended` note whether the one run a reader may have is
      // here or elsewhere; only the Stop button and the "where" caption
      // differ. A bare `{ kind: 'elsewhere' }` (this batch's own first cut)
      // could carry neither, so `TimeSection` drew a label and nothing that
      // ticked.
      kind: 'elsewhere';
      clockText: string;
      unattended: boolean;
    }
  | {
      kind: 'here';
      /**
       * ⚠️ FINISHED, NOT RAW — `RunChip.tsx`'s own rule for this exact
       * shape of clock: "the arithmetic … belongs to the Tier B host", never
       * to this file, which only ever prints a string it is handed. The
       * container ticks a `setInterval` and re-asks `TaskTimeAmount.ts`'s
       * own `clockText(runSeconds(...))` once a second; this file
       * carries no `Date.now()`, no timer, nothing that only a live wall
       * clock could answer.
       */
      clockText: string;
      unattended: boolean;
      /** `TaskTimeService::proposedMinutes()` — `null` past the runaway ceiling, where the server proposes nothing rather than a plausible lie. */
      proposedMinutes: number | null;
      /** The day the run began, in the reader's own zone — `startedOn()`, already resolved by the container. Seeds Stop's own date field. */
      startedOnDate: string;
    };

export interface TaskDetailTimeProps {
  /**
   * ⚠️ FIXER ROUND — `task-drawer.js:8338`'s own comment on `wrap.hidden =
   * !canLog`: "A READER WHO MAY NOT LOG GETS NO CONTROL AT ALL." The whole
   * section draws nothing — not even the entries — when this is false; see
   * `TimeSection`'s own note on why the entries stay visible only when there
   * is at least one already, unlike the vanilla's "always drawn" rule.
   */
  viewerCanLog: boolean;
  /**
   * ⚠️ FIXER ROUND — DEFECT 6. `defaultDateFor()`'s own OTHER argument
   * (`time-amount.js:165`, `shownTaskId`) — which task's log form this is,
   * so a re-render of the SAME one never claws back a date the reader
   * already chose, while a genuinely DIFFERENT task does. `Task.tsx`'s
   * container instance persists across an Inertia visit to another task
   * (see `titleBase`'s own re-seeding effect for the same fact proven
   * elsewhere on this page) — without this, the date field would carry a
   * task's own choice onto the NEXT task's page as its silent default.
   */
  taskId: number;
  entries: TaskDetailTimeEntry[];
  totalMinutes: number;
  /**
   * ⚠️ FIXER ROUND — DEFECT 4. `window.TasksTimeAmount.format()`
   * (`time-amount.js:101-111`), READ NOT REWRITTEN — same door `parseAmount`
   * already uses, since the arithmetic lives in `TaskTimeAmount.ts` (Tier
   * B) and this file cannot import it (`TierAStaysPortableTest`). Replaces
   * the plain `{minutes} {minutesSuffix}` a prior round invented, which
   * printed "180 min" for what the vanilla has always printed "3h" —
   * `minutesSuffix` carried no unit grammar at all, only a bare word.
   */
  formatMinutes: (minutes: number) => string;
  emptyLabel: string;
  deleteLabel: string;
  notePlaceholder: string;
  minutesPlaceholder: string;
  /** `YYYY-MM-DD` placeholder for the plain-text date field — the fallback drawn when `renderDateInput` is absent. */
  datePlaceholder: string;
  /**
   * ⚠️ THE THREE FIELDS' OWN NAMES, WHICH ARE NOT THEIR PLACEHOLDERS.
   * `task-detail.blade.php:860-868` gives each input an `aria-label` of its
   * own — `app.time_amount` ("How long"), `app.time_date` ("Day the work
   * happened"), `app.time_note` — beside a placeholder that teaches the field
   * its grammar (`app.time_placeholder`, `90, 1h30, 1.5h`). This port reused
   * the placeholder as the accessible name for all three, so the amount field
   * announced itself as "Minutes" — one of the seven forms
   * `parseTimeAmount()` accepts, and the one that reads as the only one.
   *
   * Optional so the fallback stays what it was for any caller that has not
   * been given them yet: the placeholder, as the name.
   */
  minutesLabel?: string;
  dateLabel?: string;
  noteLabel?: string;
  /**
   * ⚠️ A REAL `<input type="date">`, HANDED IN BY THE CONTAINER. Vanilla's day
   * field is a native picker (`task-detail.blade.php:864-865`); this port drew
   * a plain text box whose placeholder said "Date", so logging an hour against
   * last Thursday meant hand-typing `2026-09-04` and a typo posted quietly.
   * `@piju/ui`'s `TextInput` exposes no `type` (`packages/ui/primitives.tsx`'s
   * own closed allow-list) and Tier A may not reach the DOM, so the container
   * supplies the element — the SAME render-prop hole
   * `labelsWall.newLabel.renderColorInput` above already uses for
   * `<input type="color">`, and for the same reason.
   *
   * ⚠️ THE DRAFT STAYS HERE, WHICH IS WHY THIS TAKES ARGUMENTS WHERE
   * `renderColorInput` TAKES NONE. That one's value belongs to the container
   * (it is POSTed by the container's own create); the day a time entry is
   * logged against belongs to `TimeSection`'s `dateDraft` ref, which
   * `onPressLog` reads and which a Stop press reseeds from the run's own start
   * day. So this hands the container the three things a controlled-enough
   * `<input>` needs — the value to start at, where to put each keystroke, and
   * the counter that remounts the field after a successful log — and keeps
   * ownership where it already was.
   *
   * `undefined` draws the plain `TextInput` below unchanged, which is what
   * every caller written before this prop gets.
   */
  renderDateInput?: (field: {
    defaultValue: string;
    onChange: (value: string) => void;
    resetKey: number;
    label: string;
  }) => React.ReactNode;
  logLabel: string;
  startLabel: string;
  stopLabel: string;
  discardLabel: string;
  unattendedLabel: string;
  /** `app.js.timer_elsewhere`. */
  elsewhereLabel: string;
  /** `app.js.time_not_understood` — what `parseAmount` could not make sense of. */
  amountInvalidLabel: string;
  run: TaskDetailTimeRun;
  /** Today, in the reader's own day — `defaultDateFor()`'s fallback. Seeded into the date field for a fresh manual entry; a Stop press reseeds it from the run's own start day instead. */
  defaultEntryDate: string;
  /**
   * `window.TasksTimeAmount.parse` — READ, NOT REWRITTEN — this file's own
   * report. `null` for anything that is not a real amount of time; the
   * caller is `TaskTimeAmount.ts`'s own port.
   */
  parseAmount: (raw: string) => number | null;
  onDeleteEntry: (id: number) => void;
  onStartTimer: () => void;
  /** A manual entry, unrelated to any run. */
  onLogTime: (minutes: number, note: string, entryDate: string) => void;
  /** `POST /timer/stop` — the SAME form as `onLogTime`, submitted while `run.kind === 'here'` and the reader pressed Stop first. Never called unless a run is here. */
  onStopTimer: (minutes: number, note: string, entryDate: string) => void;
  onDiscardTimer: () => void;
}

export interface TaskDetailLabels {
  titleLabel: string;
  descriptionHeading: string;
  /**
   * ⚠️ NO LONGER DRAWN ANYWHERE, and deliberately left on the contract rather
   * than removed. The grid's first row is the vanilla's single-value ASSIGNEE
   * control now (`task-detail.blade.php:530-548`), labelled from
   * `assigneeShortLabel`; the followers moved to the head's own popover, which
   * carries no heading at all. Kept because this contract is frozen for the
   * container that fills it — a later round can drop it from
   * `TaskSurface.tsx`'s own labels object and from here together.
   */
  peopleHeading: string;
  scheduleHeading: string;
  scheduleClearDate: string;
  priorityHeading: string;
  boardsHeading: string;
  kindHeading: string;
  followLabel: string;
  followingLabel: string;
  moveHeading: string;
  completionHeading: string;
  actsHeading: string;
  /**
   * ⚠️ NEW. The property grid's own first label — `task-detail.blade.php:532`'s
   * `<label class="tasks-drawer-label" for="tasks-drawer-assignee">
   * {{ __('app.assignee') }}</label>`.
   *
   * ⚠️ AND IT IS NOT `assigneeShortLabel`, WHICH WOULD HAVE BEEN FREE. The two
   * keys agree in English and Spanish and DISAGREE in Italian —
   * `app.assignee` is "Assegnatario", `app.js.assignee_short` is
   * "Responsabile" — so borrowing the short one would have printed a word the
   * Blade page never uses on this row, in one locale, silently. `app.js.assignee`
   * was added for this in all three.
   */
  assigneeHeading: string;
  /**
   * ⚠️ FIX BATCH V4. The tooltip/accessible-name suffix on the head's own
   * face stack — `task-drawer.js:2533-2534`'s own
   * `person.name + ' · ' + t('assignee_short')`. `app.js.assignee_short`,
   * "Assignee" — used nowhere else on this page (the grid's `PeopleRow`
   * already prints the word plain, never in a composed tooltip).
   */
  assigneeShortLabel: string;
  customFieldsHeading: string;
  customFieldsEmpty: string | null;
  attachmentsHeading: string;
  subtasksHeading: string;
  labelsHeading: string;
  dependenciesHeading: string;
  timeHeading: string;
}

/** See `TaskDetailViewProps.reminders`. The offsets, calendar and clock faces are the schedule panel's own. */
export interface TaskDetailRemindersProps {
  list: ReminderSpec[];
  /** `reminder_on_time`…`reminder_1_week` — the schedule panel's seven names. */
  offsetName: (offset: number) => string;
  /** `past` is `reminder_past`, the old picker's own hint; `back` is `menu_back`. */
  labels: { heading: string; add: string; remove: string; atTime: string; needsDue: string; back: string; past: string };
  onChange: (next: ReminderSpec[]) => void;
}

/** Every render prop this file needs to draw a glyph it does not own. */
export interface TaskDetailGlyphs {
  dateEmpty: React.ReactNode;
  datePlus: React.ReactNode;
  dateClear: React.ReactNode;
  chevron: React.ReactNode;
  add: React.ReactNode;
  remove: React.ReactNode;
}

export interface TaskDetailViewProps {
  /** See `HoistPanel` — the property grid's own schedule panel, out of the panel's scroller. */
  hoistPanel?: HoistPanel;
  title: string;
  viewerCanEdit: boolean;
  onTitleChange: (title: string) => void;
  /**
   * The field lost focus. `task-drawer.js`'s own title save is on `change`
   * (blur), never on a timer — the container debounces its own save on
   * every keystroke besides, but a reader who blurs (a click on a sub-task,
   * a tab away) must not lose an edit still waiting out that debounce.
   * Optional so a caller with nothing to flush need not wire a no-op.
   */
  onTitleBlur?: () => void;
  /**
   * ⚠️ FIXER ROUND — DEFECT 7. `watchPastedLinkIn()` (`task-drawer.js:9149`):
   * a pasted address in the name box becomes the page's title once the
   * server has one, and the address itself is filed to `source_url`
   * immediately. `@piju/ui`'s `TextInput` carries the real `ClipboardEvent`
   * through its own new `onPaste` — see that prop's own docblock on why it
   * cannot be the usual zero-argument callback. Optional: a caller with no
   * such door to open (this view drawn read-only) need wire nothing.
   */
  onTitlePaste?: (event: ClipboardEvent) => void;
  /**
   * ⚠️ FIXER ROUND — DEFECT 2. The mounted field's own handle, typed by the
   * ONE member (`value`) a refusal needs to restore — never by the DOM's
   * own name, which Tier A cannot say (`TierAStaysPortableTest`). `@piju/ui`'s
   * `TextInput` forwards the web renderer's real node; `SettingsRail.tsx`'s
   * own `ClearableInput` is the same idiom, forced by the same rule.
   * Optional: a caller drawing this view read-only has no field to hand back.
   */
  titleFieldRef?: (field: { value: string } | null) => void;

  parent: { id: number; title: string } | null;
  onOpenParent: (id: number) => void;

  people: TaskDetailPeopleProps;
  /**
   * The description drawn to HTML, wrapped by the container's own `RenderedProse` — see
   * the precedent in `CommentThread.tsx`. Drawn UNCONDITIONALLY
   * — see this file's own §3 docblock — never swapped out for
   * `descriptionEditor`: an editor still needs the rendered prose to tick a
   * checkbox in.
   */
  description: React.ReactNode;
  /**
   * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 1. An ADDITIONAL editing affordance
   * drawn ALONGSIDE `description`, never in place of it. `undefined` draws
   * no editor at all (a viewer, who gets `description` only).
   */
  descriptionEditor?: React.ReactNode;
  /**
   * ⚠️ FIXER ROUND — DEFECT 1, THE OVERDRAWN `/` MENU. THIS FILE'S OWN
   * TOP DOCBLOCK NAMES THIS HAZARD A FOURTH TIME: `descriptionEditor`
   * above is `TaskRichBox` (Tier B, `resources/js/web/app/task/
   * TaskRichBox.tsx`), whose `/` menu and emoji grid are opened by
   * `web/rich/editor.ts` straight in the DOM — this file cannot listen for
   * that itself (Tier A, no DOM). `TaskSurface.tsx` hears the box's own
   * `tasks:rich-popout` event and passes what it heard down as this prop,
   * which is applied to the description band's own wrapper exactly the way
   * `openPopover === 'labels'`/`subtasksPopoverOpen`/`customFieldsPopoverOpen`
   * already raise THEIR sections below.
   *
   * ⚠️ ONLY THIS ONE BOX. `TaskRichBox` is also what draws the comment
   * composer and the comment being edited, in sections of their own further
   * down this column — raising THEM for a description-only signal would be
   * wrong, and this prop only ever answers for the description's box
   * because that is the only one `TaskSurface.tsx` wires to it.
   */
  descriptionPopoverOpen?: boolean;

  schedule: {
    trigger: TaskDetailScheduleTrigger;
    onClearDue: () => void;
    picker: Omit<SchedulePickerProps, 'testID'>;
  };

  /**
   * The READER'S OWN reminders, drawn beside Due — R2 of
   * dev-docs/2026-09-25-multiple-task-reminders.md. Absent/`null` draws no
   * cell (a host that cannot save them). Editable whatever `viewerCanEdit`
   * says: nobody's reminders but the reader's are here.
   */
  reminders?: TaskDetailRemindersProps | null;

  priority: { value: string; options: ChoiceOption[]; onChange: (value: string) => void } | null;
  boards: TaskDetailBoardsProps;
  kind: { value: TaskKind; options: ChoiceOption[]; onChange: (value: string) => void };
  source: TaskDetailSourceProps;
  completion: TaskDetailCompletion | null;
  /** ⚠️ `null` WITHHOLDS THE ROW ENTIRELY — same gate as `move`/`merge`. A
   * personal-only task (every board it is on is the reader's own) has no
   * audience to be notified about, so the container passes `null` rather
   * than a `following` this view would otherwise always draw. */
  following: boolean | null;
  onToggleFollow: () => void;
  move: TaskDetailMoveProps | null;
  /** ⚠️ FIX BATCH V4 — NEW. `null` withholds it — same gate as `move`. */
  merge: TaskDetailMergeProps | null;
  convert: TaskDetailConvertProps | null;
  acts: TaskDetailActsProps;
  /** ⚠️ FIX BATCH V4 — NEW. `null` withholds it — the drawer's own delete trigger, kept out of `acts` on purpose; see `TaskDetailDeleteActProps`'s own docblock. */
  deleteAct: TaskDetailDeleteActProps | null;
  /** ⚠️ FIX BATCH V4 — NEW. Never `null` — see `TaskDetailLinksProps`'s own docblock. */
  links: TaskDetailLinksProps;
  /** ⚠️ FIX BATCH V4 — NEW. The head's own face stack, "+" and "who can see this" panel — `task-detail.blade.php:40-419`'s own top row, absent from every prior batch (`TaskDetailView`'s own head docblock used to say so explicitly). Never `null` — see `TaskDetailAccessProps`'s own docblock. */
  access: TaskDetailAccessProps;
  aiSteps: TaskDetailAiStepsProps | null;
  /**
   * ⚠️ NOW A BAG, NOT A BARE ARRAY — `CustomFieldList.tsx`'s own top
   * docblock: the section closes the earlier "read-only, no callbacks"
   * scope cut, so this carries the write door and its chrome the same way
   * `dependencies`/`labelsWall` already bundle theirs alongside their own
   * data, rather than a loose top-level prop per field.
   */
  customFields: {
    fields: CustomFieldItem[];
    onSetField: (fieldId: number, value: string) => void;
    datePicker?: CustomFieldDatePicker;
    fieldSearchPlaceholder: string;
    fieldNoMatchLabel: string;
    choiceSearchPlaceholder: string;
    clearDateLabel: string;
  };
  attachments: {
    items: AttachmentItem[];
    labels: AttachmentListLabels;
    onOpen: (attachment: AttachmentItem) => void;
    onDelete: (attachment: AttachmentItem) => void;
    /**
     * `AttachmentList`'s own pass-through, unchanged: undefined keeps the
     * web's session-cookie `/attachments/{id}/preview` default; a host with
     * no such cookie (the desktop's Tauri webview) supplies its own.
     */
    previewUri?: (attachment: AttachmentItem) => string | null;
    /**
     * ⚠️ FIXER ROUND — DEFECT 3. A DOM hole, the same shape
     * `history.composer` already uses for the comment box: a real
     * `<input type="file">` and a drop zone are Tier B's alone
     * (`ImagePicker.tsx`'s own docblock: "the one control … that needs a
     * real `<input type=\"file\">`. Tier A has none"). `undefined` where the
     * container decides the reader may not attach anything at all —
     * `task-detail.blade.php:459`'s own `viewer_can_comment` gate, not
     * `viewer_can_edit`.
     */
    uploader?: React.ReactNode;
  };
  subtasks: TaskDetailSubtasksProps;
  labelsWall: TaskDetailLabelsWallProps;
  dependencies: {
    blockedBy: DependencyLinkItem[];
    blocking: DependencyLinkItem[];
    labels: DependencyListLabels;
    onOpen: (id: number) => void;
    onRemove: (id: number, direction: DependencyDirection) => void;
    onAdd: (direction: DependencyDirection) => void;
    /**
     * ⚠️ NEW. The inline add-popover shared by both directions —
     * `task-detail.blade.php:1044-1066`'s own `tasks-drawer-depends-open`/
     * `tasks-drawer-depends-pick`; "blocked_by / blocking share one
     * candidate list" — see this file's own top docblock. Optional, the
     * same "nothing supplied, nothing crashes" rule as `people`/`boards`.
     */
    pickerOptions?: TaskDetailPickerOption[];
    pickerLoading?: boolean;
    pickerSearchPlaceholder?: string;
    onPick?: (direction: DependencyDirection, option: TaskDetailPickerOption) => void;
  };
  history: TaskDetailHistoryProps;
  time: TaskDetailTimeProps;

  deleteDialog: DeleteTaskDialogProps;
  mergeDialog: MergeDialogProps;
  /**
   * ⚠️ DRAW THE TWO DIALOGS AS A REAL MODAL INSTEAD OF AS A SCRIM INSIDE
   * THIS COLUMN — `HoistPanel`'s own contract, reused verbatim for the one
   * other thing on this page that has to escape the panel's box.
   *
   * `styles.dialogOverlay` below is `position: 'absolute'`, because Tier A
   * has no other choice (`packages/ui/style.ts` refuses `'fixed'`), so it
   * covers THIS FILE'S OWN ROOT and nothing else. Inside the task panel
   * that root is the scroller's content, so the scrim read as a second,
   * inner overlay laid over the drawer — dimming the drawer's own body,
   * stopping at its edges, leaving the page behind it undimmed and the
   * panel's header and action row (absolute against the BOX, outside this
   * root) bright on top of it. The reported defect, in the reader's own
   * words: *"the delete modal adds an inner overlay"*.
   *
   * A frame that supplies this gets the dialogs handed up as a bare node
   * and draws its own viewport-wide backdrop around them
   * (`web/app/task/TaskDialogHost.tsx`); `undefined` — every test that
   * mounts this file alone — keeps the in-flow scrim, which is still the
   * honest best a Tier A tree can do on its own.
   */
  hoistDialog?: HoistPanel;

  labels: TaskDetailLabels;
  glyphs: TaskDetailGlyphs;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
  /**
   * ⚠️ FIXER ROUND (BATCH V2b) — the container's own read, handed down. Tier A
   * may not call `matchMedia` itself (this file's own top docblock), so the
   * five width-conditional folds below (`FoldKey`'s own docblock) cannot read
   * the vanilla's `window.matchMedia('(max-width: 640px)')`
   * (`task-drawer.js:3895-3910`) directly. `Host.tsx:76-108` is the house
   * pattern for exactly this: *"`narrow` IS READ HERE, ONCE, AND HANDED
   * DOWN — `Dialog.tsx` and the Tier A `SettingsDialog` never touch
   * `matchMedia` themselves."* Same breakpoint, `(max-width: 640px)`.
   *
   * Optional, defaulting to `false` (wide) — matching `Host.tsx`'s own
   * `readNarrow()`, which reads an environment with no `matchMedia` at all as
   * wide rather than throwing. The default alone must already give the
   * correct desktop behaviour, because wiring an actual container to supply
   * this prop is a later step, not this one.
   */
  /** Which space the task is on, drawn under the title — see `TaskDetailSpaceLinkProps`. */
  spaceLink: TaskDetailSpaceLinkProps | null;
  /**
   * ⚠️ HOW FAR THE TWO TINTED BANDS REACH PAST THE CONTENT — the gutter the
   * CONTAINER puts between this tree and the panel's own edge, in pixels.
   *
   * `app-drawer.css:648-661` sets out three tones down the panel, deepest at
   * the top, and its own note says why they exist: *"The whole thing was white
   * on white with hairlines, so nothing said where a task's identity stopped
   * and its detail began."* `--paper-deep` is the action row (what you DO with
   * this task), `--surface-2` is the band under it (what it IS and what it
   * SAYS — the title, the properties, the description), `--surface` is
   * everything folded below. This port drew all three white.
   *
   * Both bands are *"BLED TO BOTH EDGES"* there, with negative side margins
   * undoing the head's own padding, *"inset, it would read as a box floating in
   * the head rather than as the top of the panel."* Tier A cannot read the
   * gutter it is sitting in — it is the container's padding, in the
   * container's own stylesheet — so the container states it here and this file
   * spends it as `-bleed` margin plus `+bleed` padding. `0` (the default)
   * draws the tones inset, which is what a frame with no gutter of its own
   * wants.
   */
  bandBleed?: number;
  /**
   * ⚠️ AND HOW FAR THE TOP BAND REACHES *UP* — the gutter the CONTAINER puts
   * ABOVE this tree, in pixels, which is a separate number from `bandBleed`
   * because the frame's own top and side paddings are not the same.
   *
   * `app-drawer.css:706-707` is the rule: the deepest band pays
   * `margin-top: calc(-1 * var(--drawer-head-top))` and hands the same value
   * straight back as `padding-top`, so the ROW's controls sit on the head's
   * own line while the TONE behind them runs to the panel's top edge. Without
   * it the frame's padding shows as a strip of the sheet's own white above the
   * band — reported on the centred panel, where the box floats with a radius
   * and that strip reads as the band having come loose from the corner.
   *
   * Tier A cannot read that padding any more than it can read the side
   * gutter (see `bandBleed` above), so the container states it here. `0` (the
   * default) is a frame that pays nothing above this tree.
   */
  bandBleedTop?: number;
  /**
   * ⚠️ HOW MUCH OF THE ACTION ROW'S RIGHT END THE FRAME'S OWN CONTROLS
   * OCCUPY, in pixels — where this panel sits and how to shut it, which are
   * acts on the WINDOW and never on the task.
   *
   * This file's own docblock still holds: *"A page/panel difference would only
   * ever be about CHROME — a close button, an outer scroll boundary, how tall
   * the view is allowed to be — and none of that is this file's business."*
   * Nothing here draws those controls, positions them or knows what they are:
   * `TaskPanelHost.tsx` paints them over its own top-right corner, in its own
   * stylesheet, under its own `.piju-task-panel-*` names. All this file is
   * told is how much of the corner is spoken for, so the row's own controls
   * stay out from under them. `0` (the default, and every frame that draws no
   * chrome — the task's own page) reserves nothing.
   *
   * ⚠️ THIS IS `.tasks-drawer-toprow`'s OWN `padding-right`, AND THE VANILLA
   * STATES BOTH HALVES OF WHY IT EXISTS (`app-drawer.css:682-700`): *"NOTHING
   * MAY REACH THE CORNER THE TWO BUTTONS OCCUPY, and this is the ONLY thing
   * keeping it clear: the chrome group is absolutely positioned and paints
   * over whatever the row put there."* Its own comments then record the number
   * being too small TWICE, each time drawing the group's left-hand rule
   * through the face stack and swallowing a button's right edge — so the
   * container states its own measure here rather than this file guessing at
   * one, and a few pixels of slack cost nothing but empty row.
   *
   * ⚠️ AND THE POINT OF THE RESERVE IS ONE LINE. `task-drawer.blade.php:
   * 107-127` puts the place menu and the ✕ on the SAME strip as "Mark
   * complete", the `⋯`, the faces, the `+` and the eye, ruled off from them by
   * a border rather than sitting on a row of their own — *"five small buttons
   * across one strip"*. This port drew them above the panel, which is the
   * arrangement that comment describes replacing.
   */
  headReserve?: number;
  narrow?: boolean;
  /**
   * ⚠️ THE POINTER, NOT THE WIDTH — `@media (hover: none)`, read by the
   * container the same way `narrow` above is and for the same reason. It
   * reaches `CommentThread`, which hides a comment's controls behind a hover
   * this device may never produce; see that file's own `pointerIsCoarse`
   * docblock for the phone it exists for. `undefined` reads as a fine
   * pointer, which is what every caller written before it meant.
   */
  pointerIsCoarse?: boolean;
  /**
   * ⚠️ FIX ROUND — "X is writing…" restored. `task-drawer.js:12045-12154`
   * (`sayTyping()`/`paintTyping()`/the `tasks:typing` listener) is the
   * feature's whole shape; only the wording and the placement travel here —
   * the timers (`TYPING_GOOD_FOR`/`TYPING_EVERY`) and the whisper itself are
   * the web container's job (`TaskSurface.tsx`), which is also what turns an
   * admin id off the wire into a NAME, checked against the space's own
   * `assignable` list, and drops it once it ages out. What arrives here is
   * already resolved to display names and already expiry-filtered —
   * `[]` is "nobody, right now" and draws nothing at all, matching
   * `.tasks-drawer-typing[hidden] { display: none }`.
   *
   * ⚠️ A FINISHED SENTENCE, NOT A NAME LIST, AND THE CONTRACT WAS CORRECTED
   * MID-ROUND TO MAKE IT ONE. It first arrived here as `typingNames: string[]`,
   * which left this file composing the English by hand — comma-joining the
   * names and picking `is`/`are` by count — because Tier A has no translator
   * (`TaskDetailPerson.removeLabel`'s own docblock states the rule, and
   * `TierAStaysPortableTest` refuses `PijuT` outright). That shipped English to
   * Italian and Spanish readers for a string ALREADY translated in all three
   * locales, which is a regression rather than a deferral: `someone_typing`
   * (`en:4914`, `es:3998`, `it:4029`) is a two-branch plural whose COUNT picks
   * the verb even though it never appears in either form.
   *
   * So the container composes it — `TaskSurface.tsx` through `tChoice()`, with
   * the vanilla's own fallback to a bare comma-joined list when the key
   * resolves to itself — and hands the line over finished. `''` is "nobody,
   * right now" and draws nothing at all, matching
   * `.tasks-drawer-typing[hidden] { display: none }`.
   */
  typingLine: string;
  /**
   * "Marta is editing the description…" — a finished, translated sentence,
   * composed by the container for the reason `typingLine`'s docblock gives.
   * Drawn under the description box; `''` or absent draws nothing.
   */
  editingLine?: string;
  /**
   * ⚠️ ESCAPE AND AN OUTSIDE CLICK — THE CONTAINER'S TWO DOORS INTO THIS
   * FILE'S POPOVER STATE, AND THE REASON THEY ARE A REF RATHER THAN A PROP.
   *
   * Vanilla shuts a popover on Escape and puts focus back on its trigger —
   * `task-drawer.js:10843-10855`, *"Escape shuts the POPOVER rather than the
   * drawer behind it — the same reason the actions menu takes the key, and the
   * same reason a sub-task rename does"* — and stops the event (`:10851-10852`)
   * so the drawer behind it does not close with it (the same `preventDefault`/
   * `stopPropagation` pair `:10527-10535` and `:11054-11064` use, for the same
   * reason). Neither event can be seen from inside a `Pressable`:
   * react-native-web calls `stopPropagation()` on `click` and `keydown` before
   * anything of ours runs, so it takes a `document`-level, CAPTURE-phase
   * listener — which is Tier B's, always (`ColourDot.tsx:12-21` states the
   * contract; `SpaceSettings.tsx:307-336` is the working implementation).
   *
   * ⚠️ A REF, NOT A `dismissKey` COUNTER, BECAUSE THE DISMISSAL AND THE PRESS
   * LAND IN THE SAME EVENT. A counter can only be acted on in an EFFECT, i.e.
   * AFTER the commit — so pressing a CLOSED popover's trigger while another is
   * open (dismiss + open, one click) would have the effect close the one just
   * opened. Calling in is synchronous, so both `setState`s land in the same
   * React batch and the press wins, which is what a reader means by it. The
   * two toggles this file and `SubtasksList` own were changed to read the
   * render-time state rather than the updater's `was` for the same reason:
   * pressing the OPEN popover's own trigger must close it exactly once, never
   * dismiss-then-reopen.
   *
   * The callback answers `true` when something WAS open, so the container knows
   * whether the key was actually consumed and only then stops it.
   *
   * ⚠️ IT IS A PLAIN OBJECT, NOT A DOM HANDLE. Nothing about this reaches the
   * document from here — see `titleFieldRef` above for the same discipline.
   */
  popoverDismiss?: { current: (() => boolean) | null };
  /**
   * Whether any popover this file can dismiss is open right now, so the
   * container installs its two document listeners only while there is
   * something to close — `SpaceSettings.tsx:309-310`'s own `if (openColour ===
   * null) return undefined`.
   *
   * ⚠️ THIS NOW COUNTS THE CUSTOM-FIELD GRID'S OWN POPOVERS TOO — POPOVER
   * FIX PASS, ROUND 2. `CustomFieldList` used to keep them fully local with
   * no way to close them from outside; it now exposes a `dismissRef` the
   * identical shape `SubtasksList` already used (`customFieldsDismiss`
   * below), so a field's `select`/`date` popover answers Escape and an
   * outside click exactly like every other picker on this page, and this
   * flag has to count them or the container would never install its
   * listeners while only one of THOSE was open.
   */
  onPopoverOpenChange?: (open: boolean) => void;
}

// ⚠️ FIX BATCH V5. `'section'` (one bare literal, one top-level picker)
// became `` `section:${board.id}` `` — the picker moved onto each board's
// own row (`BoardsRow`), so the state has to name WHICH board's popover is
// open, not just that "a" section picker is.
//
// ⚠️ NEW — `'people'` / `'labels'` / `'boardsAdd'` / `` `depends:${direction}` ``.
// The four "+" pickers this batch converts off `AddPicker`'s own centred
// overlay join the SAME "only one popover open at once" state every other
// popover on this page already shares — see this file's own top docblock.
// `'boardsAdd'` is deliberately its own name, not `'boards'`: the per-board
// SECTION picker (`` `section:${id}` ``) already answers to a name close
// enough to invite confusion with a literal `'boards'`.
//
// ⚠️ NEW — `'priority'`. The vanilla's own `<select>`
// (`task-detail.blade.php:691-698`) is drawn here as a `PopoverField`, so it
// joins the same "only one popover open at once" state as every other picker
// on this page rather than keeping a flag of its own.
//
// ⚠️ NEW — `'assignee'`. The FIFTH door off `AddPicker`'s centred overlay, and
// the last one on this page: the property grid's ASSIGNEE row. The other four
// (people, labels, boards, dependencies) went inline in the popover fix pass
// and this one was left behind; it is deliberately its own name and not
// `'people'`, which is the head's FOLLOWERS "+" — two controls, two writes
// (`/assign` with `assigned_to`, `task-drawer.js:10041-10088`; `/followers`
// with `admin_id`, `:10857-10900`), as `AssigneeRow`'s own docblock sets out.
// ⚠️ NEW — `'decision'`. An approval's three outcomes were a `Choice` (radio
// dots) filling the action row; the user's own call, 2026-09-09, looking at
// them on the panel: *"for decisions, I'd use a dropdown."* It is the same
// `PopoverField` the priority row already is — see that control's own
// docblock for why neither `Choice` nor a restyled shared component is the
// door — so it joins the one "only one popover open at once" state rather
// than keeping a flag of its own.
type OpenPopover =
  | 'schedule'
  | 'reminders'
  | 'more'
  | 'access'
  | 'people'
  | 'assignee'
  | 'labels'
  | 'boardsAdd'
  | 'priority'
  | 'decision'
  | `section:${number}`
  | `depends:${DependencyDirection}`
  | null;

/**
 * The six blocks `task-detail.blade.php` can fold — `task-drawer.js:3895-
 * 3910`'s own `collapseFolds()`. ⚠️ FIXER ROUND (BATCH V2b) — CORRECTED. A
 * prior round read the brief as "all six start closed" and built that; the
 * vanilla itself does not: only "Time logged" (no `--foldable-sm` class) is
 * shut UNCONDITIONALLY. The other five (`--foldable-sm` — labels, fields,
 * dependencies, sub-tasks, attachments) shut only under the vanilla's own
 * `window.matchMedia('(max-width: 640px)')`; on a desktop they open by
 * default, because — `task-drawer.js`'s own comment — "Labels, fields,
 * sub-tasks and attachments are things a reader often IS looking for; they
 * fold because one task is 1857px of scrolling at 375px, not because they
 * are rarely wanted."
 *
 * Tier A cannot call `matchMedia` itself (this file's own top docblock), so
 * the width arrives as the `narrow` prop the container reads once and hands
 * down — `Host.tsx:76-108`'s own pattern, the same 640px breakpoint. It is a
 * plain prop and not a `matchMedia` call for that one reason: this file must
 * stay portable. `narrow` is read only to SEED this initial state, once, on
 * mount — never watched afterwards — matching the vanilla's own "the width
 * is read here, on each open, rather than watched" rule (a resize after open
 * must not re-collapse a section the reader is working in).
 */
type FoldKey = 'time' | 'labels' | 'fields' | 'dependencies' | 'subtasks' | 'attachments';

export function TaskDetailView(props: TaskDetailViewProps): React.ReactElement {
  const tokens = useTokens();
  const narrow = props.narrow ?? false;
  /** See `TaskDetailViewProps.bandBleed`. `0` draws the two tinted bands inset. */
  const bleed = props.bandBleed ?? 0;
  /** See `TaskDetailViewProps.bandBleedTop`. `0` starts the deepest band where the row does. */
  const bleedTop = props.bandBleedTop ?? 0;
  /**
   * ⚠️ THE TITLE'S UNDERLINE — `.tasks-drawer-title` (`app-drawer.css:
   * 1451-1490`) carries `border-bottom: 1px solid transparent` and turns it
   * `--accent` on `:hover, :focus`. Its own comment says what the line is
   * for: *"UNDERLINED, NOT BOXED, like every value in the panel below it …
   * The name is the field a reader edits most"* — with no line at all, the
   * one field a reader edits most is the one field with no affordance.
   *
   * Two flags rather than one because they come from two places: `:hover` is
   * the wrapper's own pointer (a `TextInput` has no hover callback, and a
   * `Pressable` around a text field would eat the click and the keys — see
   * `packages/ui/primitives.tsx`'s own `onPointerEnter` note), `:focus` is
   * the field's.
   */
  const [titleHovered, setTitleHovered] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  /** `.tasks-drawer-space:hover { color: var(--accent) }` (`app-drawer.css:1023-1026`). */
  /**
   * The head row's own two controls, which had no hover state at all until
   * 2026-09-09 — reported as *"small gap between vanilla and react: hover on
   * those elements"*.
   *
   * `.tasks-drawer-people-add:hover { border-color: var(--accent); color:
   * var(--accent-deep) }` (`app-drawer.css:486`) and
   * `.tasks-drawer-access-btn:hover { background: var(--surface-2); color:
   * var(--ink) }` (`:4255`). Held as state rather than read from `Pressable`'s
   * own `hovered` argument for `SubtaskDateControl`'s stated reason: each rule
   * changes a COLOUR the glyph inherits as well as the box, and the glyph is a
   * child that the style function cannot reach.
   */
  const [peopleAddHovered, setPeopleAddHovered] = useState(false);
  const [eyeHovered, setEyeHovered] = useState(false);
  const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
  /**
   * ⚠️ POPOVER FIX PASS — NEW. `SubtasksList` keeps FOUR popover flags of its
   * own (the filter/sort menu, and a row's date/assignee/⋯ trigger) fully
   * LOCAL — see that function's own docblock on why lifting all four into
   * this file's `openPopover` union would go against how the rest of that
   * list already works. None of that local state escapes `SubtasksList`
   * ever having a `zIndex` reason to know it exists — except here: the
   * §17 "Subtasks" wrapper a few sections down is a SIBLING of "Labels" /
   * "Dependencies" / "History" / "Time", each its own stacking context by
   * react-native-web's own base `View` style, so ANY of those four popovers,
   * if tall enough to reach past the subtasks fold's own boundary, painted
   * UNDER whichever of those sections came after it — the "sub-task row
   * popovers" gap named alongside the boards one. This is the one piece of
   * state that bridges the two: `SubtasksList` reports "something of mine is
   * open" up through `onPopoverOpenChange`, and the wrapper raises itself
   * the same way `${at}-labels`/`${at}-dependencies` already do, without
   * this file ever learning WHICH of the four it was.
   */
  const [subtasksPopoverOpen, setSubtasksPopoverOpen] = useState(false);
  /**
   * ⚠️ NEW. The SAME bridge as `subtasksPopoverOpen` above, one section
   * earlier — `CustomFieldList`'s own grid keeps which field's popover (a
   * `select`'s choices, a `date`'s calendar) is open fully LOCAL, and
   * reports only "something of mine is open" up through its own
   * `onPopoverOpenChange`, so this file never learns which field it was —
   * `customFieldsDismiss` below is the door back in for CLOSING it, not for
   * learning which one.
   */
  const [customFieldsPopoverOpen, setCustomFieldsPopoverOpen] = useState(false);
  /**
   * ⚠️ THE SUB-TASK LIST'S OWN DISMISSAL, REACHED THE SAME WAY THE CONTAINER
   * REACHES THIS FILE'S — see `TaskDetailViewProps.popoverDismiss`. Its four
   * flags stay LOCAL to `SubtasksList` (`subtasksPopoverOpen`'s own docblock
   * above says why lifting them would go against how that list works); this
   * ref is the one door back in, and it is synchronous for the same reason
   * the container's is.
   */
  const subtasksDismiss = useRef<(() => boolean) | null>(null);
  /**
   * ⚠️ NEW — POPOVER FIX PASS, ROUND 2. The identical door into
   * `CustomFieldList`'s own `openFieldId`, which used to have no way to
   * close from outside at all — see `customFieldsPopoverOpen`'s own
   * docblock above. Same shape as `subtasksDismiss`, for the same reason;
   * `CustomFieldList` fills it in exactly as `SubtasksList` fills in its
   * own.
   */
  const customFieldsDismiss = useRef<(() => boolean) | null>(null);
  // ⚠️ LAZY INITIALIZER — `narrow` seeds this ONCE, on mount, never again.
  // See `FoldKey`'s own docblock: a later change to the `narrow` prop must
  // not re-collapse a section the reader is already working in.
  const [openFolds, setOpenFolds] = useState<Record<FoldKey, boolean>>(() => ({
    time: false,
    labels: !narrow,
    fields: !narrow,
    dependencies: !narrow,
    subtasks: !narrow,
    attachments: !narrow,
  }));
  const at = props.testID ?? 'task-detail';

  /**
   * ⚠️ RE-ASSIGNED ON EVERY RENDER, WITH NO DEPENDENCY LIST, ON PURPOSE. The
   * closure has to see the CURRENT `openPopover` — a `[]` effect would hand
   * the container a callback that forever believed nothing was open and
   * answered `false` to every Escape. Cleared on unmount so a container that
   * outlives this view (the docked panel, which keeps its host mounted across
   * tasks) never calls into a dead tree.
   */
  useEffect(() => {
    const handle = props.popoverDismiss;

    if (handle === undefined) return undefined;

    handle.current = (): boolean => {
      const had = openPopover !== null;

      // ⚠️ FIXER ROUND — DEFECT 2. A DISMISSED SCHEDULE PANEL IS A CANCEL, NOT
      // A CLOSE. Vanilla names the difference and reaches the cancel from both
      // of the dismissals this ref serves: `cancel()`
      // (`web/schedule/picker.ts:2291-2320`), *"⚠️ NO NETWORK, EVER. Outside-click
      // and Escape both land here, and a dismissal that saved would make 'I
      // did not mean that' impossible to say."* Its body puts the draft back
      // (`draft = copy(baseline)`) BEFORE `close()`; without that half, the
      // popover goes and the trigger keeps stating the abandoned edit, which
      // is `chipSummary(draft, …)` and nothing to do with the task.
      if (openPopover === 'schedule') props.schedule.picker.onCancel?.();

      setOpenPopover(null);

      // ⚠️ CALLED EVEN WHEN `had`, never short-circuited — but NOT because
      // several can be open at once. FIXER ROUND, DEFECT 5: this note used to
      // claim they "can legitimately be open at the same time", and the
      // container's own `triggerOfOpenPopover()` — `document.querySelector(
      // '[data-popover-open]')`, the FIRST marked wrap — was read as a bug
      // against it. The claim is what was wrong. Every trigger press that is
      // not inside the OPEN popover's marked wrap reaches the container's
      // `onDocClick` first, which calls in HERE and shuts all three before
      // the pressed toggle opens its own; every open is shut-then-open. This
      // file's own test — *"only ONE popover is open at a time"* — pins it,
      // counted in `[data-popover-panel]`s, since the schedule row marks two
      // ELEMENTS for its one popover (a bare wrapper around the shared
      // `DateCell`, plus the panel's anchor).
      //
      // The reason to ask all three anyway is cheaper than the invariant:
      // this ref is the container's ONE door, `had` is only this file's own
      // state, and a door that decided which of the three to try would have
      // to go on being right about the invariant for ever. Two null checks
      // are right by construction.
      const hadRow = subtasksDismiss.current?.() ?? false;
      const hadField = customFieldsDismiss.current?.() ?? false;

      return had || hadRow || hadField;
    };

    return () => {
      handle.current = null;
    };
  });

  /**
   * ⚠️ AN EFFECT, NOT A CALL DURING RENDER — `SubtasksList`'s own
   * `onPopoverOpenChange` note: the container's `setState` may not run while
   * this component is still rendering. `customFieldsPopoverOpen` NOW COUNTS
   * TOO — see `TaskDetailViewProps.onPopoverOpenChange`'s own docblock on
   * why that flag used to be left out and why the gap is closed.
   */
  const anyPopoverOpen = openPopover !== null || subtasksPopoverOpen || customFieldsPopoverOpen;

  useEffect(() => {
    props.onPopoverOpenChange?.(anyPopoverOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyPopoverOpen]);

  function toggleFold(key: FoldKey): void {
    setOpenFolds((was) => ({ ...was, [key]: !was[key] }));
  }

  // ⚠️ DERIVED, NEVER A NEW PROP — every count below is computed from a shape
  // this file already receives, matching `task-drawer.js`'s own `countOn()`
  // rule: the badge is the empty string (drawn as nothing, `app-drawer.css:
  // 1391`'s own `:empty{display:none}`) rather than "0" when there is
  // nothing to show.
  const timeCount = props.time.entries.length > 0 ? props.time.formatMinutes(props.time.totalMinutes) : '';
  const labelsCount = props.labelsWall.labels.length > 0 ? String(props.labelsWall.labels.length) : '';
  // ⚠️ "ANSWERED" READ FROM `display`, NEVER `value` — `CustomFieldList.tsx`'s
  // own top docblock: `display` is carried on the frozen wire for exactly
  // this count (the controls THEMSELVES now read `value`, the scope this
  // batch closed), matching `task-drawer.js:8908`'s own filter — an
  // unanswered field's `display` is the empty string the same way
  // `task.value` is null/undefined/'' there.
  const fieldsAnsweredCount = props.customFields.fields.filter((field) => field.display !== '').length;
  const fieldsCount = fieldsAnsweredCount > 0 ? String(fieldsAnsweredCount) : '';
  const blockedCount = props.dependencies.blockedBy.filter((link) => link.open).length;
  const dependenciesCount = blockedCount > 0 ? String(blockedCount) : '';
  const subtasksDoneCount = props.subtasks.subtasks.filter((subtask) => subtask.completedAt !== null).length;
  const subtasksCount = props.subtasks.subtasks.length > 0 ? `${subtasksDoneCount}/${props.subtasks.subtasks.length}` : '';
  const attachmentsCount = props.attachments.items.length > 0 ? String(props.attachments.items.length) : '';

  const styles = StyleSheet.create({
    /**
     * ⚠️ NO GAP ANY MORE — THE BLOCKS CARRY THEIR OWN SPACE, AND THEIR OWN
     * RULE. A flat `gap: 24` was this port's own invention: the vanilla
     * separates its sections with `.tasks-drawer-block`
     * (`app-drawer.css:1062-1065`), *"padding: 1.35rem 0 1rem; border-top:
     * 1px solid var(--line)"* — a hairline plus 21.6px above and 16px below,
     * never an even gap and never nothing. Keeping both would double the
     * space between every pair of sections, so the gap goes and `block`
     * below is what stands between them.
     */
    root: {
      gap: 0,
    },
    /** `editingLine` — the same small italic note as `HistorySection`'s `typing`. */
    editing: noticeStyle(tokens),
    /**
     * One top-level section — `.tasks-drawer-block` (`app-drawer.css:
     * 1062-1065`). 1.35rem = 21.6 above, 1rem = 16 below, a 1px `--line`
     * rule on top.
     */
    block: {
      paddingTop: 21.6,
      paddingBottom: 16,
      borderTopWidth: 1,
      borderTopStyle: 'solid',
      borderTopColor: tokens.line,
      // See this file's own docblock on the stacking-context hazard.
      position: 'relative',
      zIndex: 0,
    },
    /**
     * ⚠️ THE TWO BLOCKS THE VANILLA DRAWS NO RULE ABOVE, and each has its own
     * rule saying so:
     *   - `.tasks-drawer-block:first-child` (`app-drawer.css:1244`) — the
     *     head/properties, which this file folds into `header` below;
     *   - `.tasks-drawer-block:first-child + .tasks-drawer-block` (`:1252`) —
     *     the description, *"the one boundary in this panel a reader does not
     *     need drawn, because the two read as one opening."*
     *
     * ⚠️ AND A THIRD EXEMPTION IS DELIBERATELY *NOT* PORTED.
     * `.tasks-drawer-block--lead + .tasks-drawer-block:not(--lead)`
     * (`:1240-1242`) drops the rule after the lead band, and its own comment
     * says why: *"the tone change IS the boundary, and it is a stronger one
     * than a hairline."* That tone change is `.tasks-drawer-block--lead`'s
     * `background: var(--surface-2)` (`:1227-1233`), bled to the panel's edges
     * with `margin-left/right: calc(-1 * var(--drawer-gutter))` — a gutter
     * Tier A does not know and may not read, so this port draws no band. The
     * boundary the vanilla draws there in TONE is therefore drawn here as the
     * hairline every other block already gets: honouring the exemption without
     * its cause would leave Description running into Labels with nothing
     * between them at all. See this batch's report.
     */
    blockNoRule: {
      borderTopWidth: 0,
    },
    /** A captioned block's own caption-to-body gap — `.tasks-drawer-section { margin: 0 0 .55rem }` (`app-drawer.css:1270-1280`). */
    section: {
      gap: 8.8,
    },
    sectionAbove: {
      zIndex: 30,
    },
    /**
     * `.tasks-drawer-section--tooled` (`app-drawer.css:2598-2604`) — the word
     * and the control on one line, `gap: .35rem`, the tool pushed to the far
     * end by `.tasks-drawer-section-tool { margin-left: auto }`.
     */
    tooledCaption: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
    },
    /**
     * `.tasks-drawer-tool` (`app-drawer.css:2606-2630`). 1.75rem = 28px, and
     * that rule carries its own reason: "a hair under the 40px a menu row
     * gets: this sits INSIDE a heading, and a control as tall as the heading's
     * own line makes the heading look like a toolbar." `.8rem` = 12.8px glyph,
     * `--faint`, an 8px radius, and on hover `background: var(--surface-2);
     * color: var(--ink)`.
     */
    tool: {
      marginLeft: 'auto',
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    toolOn: { backgroundColor: tokens['surface-2'] },
    toolGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.faint,
    },
    // ⚠️ POPOVER FIX PASS — `position`/`zIndex` NEW. `header` had never
    // declared its own resting stacking value — it relied on
    // react-native-web's own base `View` style for `position: relative;
    // z-index: 0`, which works but leaves this the one raised ancestor on
    // the page NOT following the "0 otherwise" convention every sibling in
    // this file's own raise chain uses (`section`/`actionRow`/`propRow`
    // above). Declared explicitly here to match.
    // ⚠️ THE BAND — `--surface-2`, `app-drawer.css:648-661`'s middle tone:
    // *"what it IS and what it SAYS"*. See `bandBleed`'s own docblock for the
    // negative margins, and `descriptionBand` below for the other half of the
    // same band (`.tasks-drawer-block--lead`, `:1218-1232`, which carries the
    // identical tone *"so identity and detail read as one region"*).
    header: {
      backgroundColor: tokens['surface-2'],
      marginLeft: -bleed,
      marginRight: -bleed,
      paddingLeft: bleed,
      paddingRight: bleed,
      gap: 6,
      // `.tasks-drawer-block`'s own 1rem foot (`app-drawer.css:1062-1065`).
      // No rule and no 21.6 top: this stands in for the panel's FIRST block,
      // which `:1244` exempts from both (`border-top: 0; padding-top: .25rem`
      // — the 4px `propsGrid.marginTop` below already carries).
      paddingBottom: 16,
      position: 'relative',
      zIndex: 0,
    },
    // ⚠️ THE OTHER HALF OF THE BAND — `.tasks-drawer-block--lead`
    // (`app-drawer.css:1218-1232`): the description carries on the tone the
    // head is painted in, *"so identity and detail read as one region and the
    // folded blocks below start the panel's plain white."* Bled by the same
    // gutter, for the same reason. There is deliberately NO rule where the
    // band stops (`:1234-1240`) — `blockNoRule` beside this already sees to
    // that: *"The tone change IS the boundary."*
    descriptionBand: {
      backgroundColor: tokens['surface-2'],
      marginLeft: -bleed,
      marginRight: -bleed,
      paddingLeft: bleed,
      paddingRight: bleed,
    },
    parentLink: {
      alignSelf: 'flex-start',
    },
    // `.tasks-drawer-kind` (`app-drawer.css:670-675`, the newer of the two —
    // `app.css:14201-14206` is the same rule with a `.35rem` top): a wrapping
    // row of chips, `gap: .3rem` = 4.8, `margin: .4rem 0 0` = 6.4 above.
    kindLine: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4.8,
      marginTop: 6.4,
    },
    parentText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
    },
    // ⚠️ FIXER ROUND (BATCH V2) — `.tasks-drawer-title`, `app-drawer.css:
    // 1451-1478`: 1.15rem/800/-.015em/1.3 line-height, not the 22px/700/normal
    // this batch measured against the vanilla (`visual-comparison.md`'s own
    // "Title" row) — a prior round's guess, never read off the stylesheet.
    // `.tasks-drawer-title`'s own `border-bottom: 1px solid transparent`
    // (`app-drawer.css:1467`), turned `--accent` on hover and focus (`:1484-
    // 1487`). It lives on a wrapper rather than on the field because the
    // field cannot report a hover — see `titleHovered`'s own docblock. The
    // `.35rem` right padding is `.tasks-drawer-head .tasks-drawer-title`
    // (`:668`); there is deliberately none on the left, so *"the line starts
    // under the first letter"*.
    // `.tasks-drawer-space` (`app-drawer.css:1008-1031`): an inline row,
    // `.35rem` gap, `.72rem`/700 in `--muted`, `--accent` under the pointer,
    // truncating rather than wrapping; the glyph is `.66rem` at 80% opacity.
    spaceLink: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 5.6,
      maxWidth: '100%',
      // ⚠️ NEGATIVE, AND THE NUMBER IS ARITHMETIC RATHER THAN TASTE. Vanilla
      // puts 5.6px between the title's last line and this one: the title's own
      // `padding-bottom: .2rem` (3.2) plus this line's `margin: .15rem 0 .1rem`
      // (2.4). `header` here is a flex column with `gap: 6` between EVERY
      // child, which vanilla has no equivalent of — 6 + 2.4 on top of the same
      // 3.2 put the line 6px further from the name than it belongs, and it read
      // as a stray line rather than as part of the heading. -3.6 spends the gap
      // back down to the 2.4 the vanilla margin is.
      marginTop: -3.6,
      marginBottom: 1.6,
    },
    spaceLinkGlyph: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      lineHeight: 15.84,
      opacity: 0.8,
      color: tokens.muted,
    },
    spaceLinkText: {
      flexGrow: 0,
      flexShrink: 1,
      flexBasis: 'auto',
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 17.28,
      fontWeight: 700,
      color: tokens.muted,
    },
    titleWrap: {
      paddingRight: 5.6,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: 'transparent',
      // ⚠️ IT FADES IN AND OUT — the user's own ask, 2026-09-09: *"can we add
      // a soft animation"*. The `transition` SHORTHAND is refused by
      // `@piju/ui`'s allow-list (`packages/ui/style.ts`); the three longhands
      // are not, and are already used elsewhere in this file for the sub-task
      // grip. Colour only: a border that animated its WIDTH would move the
      // title as it drew.
      transitionProperty: 'border-bottom-color',
      transitionDuration: '150ms',
      transitionTimingFunction: 'ease-out',
    },
    titleWrapOn: {
      borderBottomColor: tokens.accent,
    },
    titleInput: {
      borderWidth: 0,
      // `.2rem` — `.tasks-drawer-title`'s own vertical padding (`:1459`).
      paddingTop: 3.2,
      // ⚠️ AND NOTHING UNDER IT, WHICH IS A DELIBERATE DEVIATION FROM THE
      // VANILLA. `.tasks-drawer-title` pays `.2rem` at the bottom too, and the
      // underline sits below that plus the half-leading `line-height: 1.3`
      // leaves under an 18.4px face — the user, reading the drawn rule:
      // *"the border below the task name feels too detached"*. Zeroing this is
      // the only px available without touching the line height, which would
      // change where a two-line name wraps. Everything below the title moves
      // up with the border, so the space line keeps the gap it was given.
      paddingBottom: 0,
      outlineStyle: 'none',
    },
    // The head's action row — the complete pill (or approval outcomes)
    // beside the `⋯` menu, `task-detail.blade.php:59-270`'s own
    // `tasks-drawer-toprow`/`tasks-drawer-actions`. Carries the same
    // stacking-context fix as every popover row on this page — see the
    // file's own top docblock — because the property grid follows it in
    // the same `header`.
    // ⚠️ AND IT IS THE FIRST THING IN THE HEAD NOW, ABOVE THE TITLE.
    // `task-detail.blade.php:53-58` is explicit about why, and it is not
    // cosmetic: *"ONE ROW ACROSS THE TOP: what you DO with the task on the
    // left, who is ON it on the right… The acts used to sit under the title,
    // which put the two most-pressed controls in the panel — complete and
    // follow — below the fold on a phone as soon as a task had a long name."*
    // `gap: .35rem` and `min-height: 2.05rem` are `.tasks-drawer-actions`'s
    // own (`app-drawer.css:717-732`, `--drawer-act-line` at `:60`); the
    // 3.6 foot brings `header`'s own 6px gap up to the `.6rem` the toprow
    // carries below itself (`app-drawer.css:682-711`).
    // ⚠️ THE DEEPEST TONE, BLED TO BOTH EDGES — `.tasks-drawer-toprow`
    // (`app-drawer.css:682-711`) and its own reason: *"The row is a set of
    // controls and the title below is the task itself; a tone says that better
    // than the hairline that used to, which needed the reader to notice a 1px
    // line to learn it."* It paints OVER the band `header` above carries, so
    // it bleeds by the same gutter and pays its own padding back.
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      // ⚠️ WRAPS, AS `.tasks-drawer-toprow` DOES (`app-drawer.css:682-686`),
      // and it started mattering when the corner was reserved for the frame's
      // own two controls (see `headReserve`). On a 375px phone the acts, the
      // face stack and that reserve together measure past the panel; wrapping
      // drops the people cluster onto a second line — still right-aligned,
      // since `headPeopleWrap` keeps its `marginLeft: 'auto'` — rather than
      // running the last face off the edge. Vanilla's own row wraps for the
      // same reason at the same width.
      flexWrap: 'wrap',
      gap: 5.6,
      minHeight: 32.8,
      backgroundColor: tokens['paper-deep'],
      // ⚠️ AND UP OVER THE FRAME'S OWN TOP PADDING — `app-drawer.css:706-707`'s
      // own `margin-top: calc(-1 * var(--drawer-head-top))` paid back as
      // `padding-top`. See `bandBleedTop`: the row's controls keep the head's
      // line, the tone behind them reaches the sheet's top edge.
      marginTop: -bleedTop,
      paddingTop: bleedTop,
      marginLeft: -bleed,
      marginRight: -bleed,
      paddingLeft: bleed,
      // ⚠️ AND THE CORNER THE FRAME PAINTS OVER IS PAID FOR HERE — see
      // `headReserve`. `bleed` alone is what every other band pays back.
      paddingRight: bleed + (props.headReserve ?? 0),
      // `.55rem` under the row, `.6rem` before the title — `:706-709`.
      paddingBottom: 8.8,
      marginBottom: 9.6,
      position: 'relative',
      // ⚠️ 6 AT REST, NOT 0, BECAUSE THE PANEL FRAME PINS THIS ROW. Held at
      // the top of the panel's scroller, every section below it passes
      // UNDERNEATH — and a sibling resting at the same 0, later in document
      // order, paints straight through the band. 6 clears them all.
      //
      // ⚠️ INLINE, NOT IN THE SHEET, BECAUSE IT MUST STAY OVERRIDABLE.
      // react-native-web writes these styles as an inline `style` attribute,
      // so a stylesheet could only win here with `!important` — which also
      // clamped `sectionAbove`'s 30 below, and this row hosts FOUR popovers
      // (the completion outcomes, `⋯`, the people "+", the access eye). At 6
      // they lost to a `header` lifted to 30 and were cut off where the band
      // ends: the user, on three of them at once, *"the three dots menu
      // dropdown, add person and visibility are cropped below the content"*.
      zIndex: 6,
    },
    // ⚠️ FIX BATCH V4. `task-detail.blade.php:271-284`'s own
    // `tasks-drawer-people-wrap`: "the stack … carries `margin-left: auto`
    // and [is] therefore the rightmost thing on whichever line [it] lands
    // on." The complete pill and the `⋯` menu stay flush left; this cluster
    // (face stack, `+`, eye) is pushed to the right end of the SAME row.
    headPeopleWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginLeft: 'auto',
      position: 'relative',
      zIndex: 0,
    },
    // `task-detail.blade.php:40-52`'s own `tasks-drawer-people`: who is on
    // the task, as faces — assignee first, then whoever follows. Read-only
    // here (no add/remove/reassign — those stay on the grid's own
    // `PeopleRow`, which this cluster does not replace); see this file's
    // report on the two controls the vanilla itself keeps apart.
    headFaceStack: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    headFace: {
      marginLeft: -6,
      borderRadius: 999,
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens.surface,
    },
    // `tasks-drawer-people-add` — dashed, unlike the grid's own solid `+`
    // (`PeopleRow`'s own `add` style): the vanilla stylesheet draws this one
    // with a dashed border, the shape this product uses for "make a new
    // one" rather than "act on what's here".
    headAddButton: {
      width: 26,
      height: 26,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 13,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
    },
    /** `.tasks-drawer-people-add:hover` — `app-drawer.css:486`. */
    headAddButtonOn: {
      borderColor: tokens.accent,
    },
    headAddGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16.5,
      color: tokens.faint,
    },
    headAddGlyphOn: {
      color: tokens['accent-deep'],
    },
    /**
     * `.tasks-drawer-access-btn` — the eye. The same 26px circle as the add
     * button beside it and, at rest, NOTHING ELSE: `border: 0; background:
     * none; color: var(--faint)` (`app-drawer.css:4240-4253`).
     *
     * ⚠️ IT USED TO CARRY A 1px RING AND A WHITE FILL, which this port
     * invented — *"solid rather than dashed"* — and which the vanilla's own
     * comment above that rule argues against by implication: the dashed ring
     * beside it means *"there could be one more here"*, and this button, which
     * only reads an answer back, is drawn with no ring at all. It also left the
     * hover with nothing to do: `--surface-2` under a disc that was already
     * white is a change nobody can see, which is the reported gap.
     */
    eyeButton: {
      width: 26,
      height: 26,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 13,
    },
    /**
     * `.tasks-drawer-access-btn:hover` AND `[aria-expanded="true"]` —
     * `app-drawer.css:4255-4257`, which give the two states one look: the
     * button is lit while the panel it opened is on screen, so a reader whose
     * pointer has wandered off can still see which control the panel belongs
     * to.
     */
    eyeButtonOn: {
      backgroundColor: tokens['surface-2'],
    },
    eyeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.faint,
    },
    eyeGlyphOn: {
      color: tokens.ink,
    },
    // `task-detail.blade.php:509-517`'s own uncaptioned grid — "the only
    // block without a heading". A vertical stack rather than an actual CSS
    // grid: `.tasks-drawer-props` is `repeat(6, 1fr)` for a row that could
    // claim a THIRD or a HALF, but every property in this specific block is
    // `--wide` (`grid-column: 1/-1`) per `task-detail.blade.php:530-699`, so
    // there is nothing here that ever shares a row.
    propsGrid: {
      gap: 8.8,
      marginTop: 4,
    },
    // `.tasks-drawer-prop--wide`, `app-drawer.css:1426-1434`: a fixed label
    // column beside a flexible value, not label-above-control.
    propRow: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: 9.6,
      position: 'relative',
      zIndex: 0,
    },
    // `minmax(0, 5.25rem)` — a fixed measure, not `auto`, so a board's own
    // activity picker appearing beside it never reflows every label in the
    // grid by a pixel. See that rule's own comment.
    propLabelCol: {
      width: 84,
    },
    propValueCol: {
      flex: 1,
      minWidth: 0,
    },
    // Due, then the reader's reminders — `flexDirection` said, since a View
    // stacks by default; wraps below the width both fit in.
    dueRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: 12,
      rowGap: 4,
      minWidth: 0,
    },
    // The six foldable blocks' own body — `app-drawer.css:1289`'s
    // `.tasks-drawer-block--foldable.is-collapsed .tasks-drawer-folded {
    // display: none; }`. Mounted at all times, like `NoteGroup.tsx`'s own
    // folded body ("hidden, not unmounted") — never `FoldCard.tsx`'s
    // unmount-when-closed, which exists there for a different reason (a
    // closed home card should not fetch/tick/bind).
    foldBody: {
      gap: 8,
      // `.tasks-drawer-section { margin: 0 0 .55rem }` — the fold summary IS
      // that heading (`app-drawer.css:1270-1280`), so its body starts 8.8
      // below it, not 8.
      marginTop: 8.8,
    },
    foldBodyClosed: {
      display: 'none',
    },
    // ⚠️ FIXER ROUND — what a plain VALUE (priority, kind) draws for a reader
    // who may not change it, in place of the select `task-drawer.js` disables
    // (`accessibilityState.disabled` is inert here — see this batch's report).
    // Read-only rather than absent, so a viewer still learns the fact the
    // control would otherwise have carried alone.
    //
    // ⚠️ .84rem = 13.44 IS THE PANEL'S BODY STEP, and the priority trigger
    // wears it too rather than UIkit's own `.uk-form-small` 14px (which
    // `person-select.css:151` recorded until round 6 deleted that file — see
    // the note on `minHeight` below). `app-drawer.css:1090-1115` strips the select
    // back to a bare underline shared with `.tasks-assign-btn`, which is
    // `font-size: .84rem` (`app.css:6104-6119`) — the same size
    // `.tasks-markdown` gives this panel's prose. Following the ONE tone the
    // rest of the row family uses beats inheriting a framework default through
    // a rule that was written to undo that framework. See this batch's report.
    readOnlyValue: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.ink,
    },
    /**
     * ⚠️ THE PRIORITY DROPDOWN'S OWN TRIGGER — AN UNDERLINE, NOT A BOX.
     * `#tasks-drawer-priority` is a real `<select>` in the vanilla
     * (`task-detail.blade.php:691-698`, four options: low/medium/high/urgent)
     * and `app-drawer.css:1090-1115` strips UIkit's box off it: *"background-
     * color: transparent; border: 0; border-bottom: 1px solid transparent;
     * border-radius: 0; padding-left: 0"* — one rule shared by the assignee
     * button, the activity picker, every board-section picker and the custom
     * fields, so these are ONE visual system rather than five. `:1117-1131`
     * turns that hairline `--accent` on hover and focus; `:1146-1160` sizes
     * it `fit-content`; `.tasks-drawer-prop--priority > .uk-select`
     * (`:3967`) caps it at 11rem = 176.
     *
     * ⚠️ NOT `PopoverField`'s OWN ROW, and not `Choice` either. `Choice` is
     * shared with `/system` and `/account` (this file's own `SectionCaption`
     * docblock states the same rule for captions) and draws radio dots — the
     * shape this control never had. `PopoverField` takes a `trigger`, which
     * is the door the four inline "+" pickers already use, so the popover's
     * positioning and its half of the stacking fix are reused verbatim and
     * only the trigger is this control's own.
     */
    priorityTrigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      // `width: fit-content` (`app-drawer.css:1146-1160`) — the control is as
      // wide as its own longest word, never the column.
      alignSelf: 'flex-start',
      // `.tasks-drawer-prop--priority > .uk-select { max-width: 11rem }`
      // (`app-drawer.css:3967`).
      maxWidth: 176,
      // `min-height: 30px` — what a UIkit `uk-form-small` control measures.
      // ⚠️ THE CITATION FOR THIS NUMBER IS GONE AND THE NUMBER IS NOT.
      // `person-select.css:147-152` was this repo's own written record of it;
      // round 6 (2026-09-18) deleted that file with Tom Select, whose skin it
      // was. The measurement stands on UIkit itself, which still ships
      // (`public/assets/css/uikit.min.css`) — it is quoted here rather than
      // re-derived so that the next reader is not sent to a file that has no
      // line 147 any more.
      minHeight: 30,
      paddingLeft: 0,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: 'transparent',
    },
    priorityTriggerOn: {
      borderBottomColor: tokens.accent,
    },
    // `PopoverField`'s own chevron metrics, restated here because this
    // trigger is the caller's rather than that component's own row.
    priorityChevron: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 15,
      color: tokens.faint,
    },
    // The schedule popover anchors under its trigger row, the same as
    // `ScheduleRowShell`'s own `layer` does inside `SchedulePicker` itself.
    popoverAnchorSchedule: {
      position: 'absolute',
      top: '100%',
      left: 0,
      marginTop: 4,
      zIndex: 30,
    },
    /**
     * ⚠️ ON A PHONE IT CENTRES ON THE ROW INSTEAD OF HANGING OFF THE TRIGGER.
     * The picker is a fixed 20rem (`SchedulePicker`'s own width, and the
     * vanilla's `.tasks-schedule-pop { width: 20rem }`), and the trigger it
     * hangs from starts one label column in — so at 375px it ran from 112 to
     * 432 and lost 57px off the right edge of the panel. Measured.
     *
     * The vanilla never has this problem because its anchored picker is
     * `position: fixed` and placed by `panelSpot()`, which clamps to the
     * viewport (`web/schedule/picker.ts:1073-1093`) — neither of which Tier A can
     * reach: `@piju/ui`'s `StyleSheet.create` refuses `position: 'fixed'`
     * (`packages/ui/style.ts`) and measuring the window is a Tier B question.
     *
     * So it stretches back across the whole property row and centres its own
     * child. `-93.6` is not a magic number: it is `propLabelCol`'s 84 plus
     * `propRow`'s 9.6 `columnGap`, the two constants directly above, which is
     * exactly how far the trigger starts in from the row's left edge.
     */
    popoverAnchorScheduleNarrow: {
      left: -93.6,
      right: 0,
      alignItems: 'center',
    },
    // ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 8. `ConfirmPanel`'s own docblock:
    // "the web container decides whether that reads as an overlay, an
    // inline reveal, or a sheet, by where it mounts this component." A
    // prior round mounted both dialogs raw, right after §21, with nothing
    // around them — indistinguishable from inline content, so pressing
    // Delete in §13 looked like it did nothing unless the reader happened
    // to already be scrolled to the very bottom of a 21-section column.
    //
    // ⚠️ `position: 'absolute'`, NEVER `'fixed'` — `packages/ui/style.ts`'s
    // own `REFUSED_VALUES.position` throws on `'fixed'` at module scope
    // (Tier A has `relative`/`absolute` only, the same ceiling `DateCell`'s
    // own docblock already hit for "no coordinates"). This covers `root`'s
    // own box — every section this file draws, not the viewport — which is
    // the closest a Tier A component can get to a true overlay; a reader
    // scrolled well past where they pressed Delete still has to scroll to
    // reach it, a gap this batch reports rather than silently papers over
    // (fixing it for real needs a DOM portal, which is `web/chrome`'s door,
    // not this file's).
    //
    // ⚠️ AND THAT DOOR IS NOW OPEN — `TaskDetailViewProps.hoistDialog` and
    // `web/app/task/TaskDialogHost.tsx`. Every frame with a box of its own
    // to escape supplies it, and this style is then never drawn at all; what
    // remains here is the fallback for a bare mount (the Tier A tests, and
    // any future native frame with no portal to reach for).
    dialogOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      paddingTop: 48,
      paddingHorizontal: 16,
      // No token for a scrim exists (`tokens.ts` is generated from
      // `config/theme.php`'s own palette, which has no alpha colour at
      // all) — `AddPicker.tsx`'s own centred-overlay backdrop is the same
      // literal, for the same reason.
      backgroundColor: 'rgba(0, 0, 0, 0.35)',
      zIndex: 50,
    },
    dialogOverlayInner: {
      width: '100%',
      maxWidth: 420,
    },
  });

  /**
   * ⚠️ THE RENDER-TIME `openPopover`, NEVER THE UPDATER'S `was` — see
   * `TaskDetailViewProps.popoverDismiss`. A press on the OPEN popover's own
   * trigger arrives in the same event as the container's own outside-click
   * dismissal; read through `was`, this would see the `null` that dismissal
   * has just written and re-OPEN the popover the reader just shut. Read from
   * render, the decision is the one the reader could actually see when they
   * pressed, which is what makes the toggle fire exactly once.
   *
   * ⚠️ FIXER ROUND — DEFECT 2. LEAVING THE SCHEDULE POPOVER IS A CANCEL,
   * WHICHEVER POPOVER IS ARRIVING. Every other popover on this page states
   * the task; that one states a DRAFT `useTaskSchedule` is holding, and the
   * trigger beside it is drawn from the same draft (`TaskSchedule.ts`'s own
   * `chipSummary(draft, …)`). Close it without putting the draft back and the
   * row goes on saying "20 Sep → 15 Sep" for a task that has neither.
   *
   * Vanilla has one function for this and reaches it from all three
   * dismissals — Escape, an outside click, and a second press on the control
   * that opened the panel: `cancel()` (`web/schedule/picker.ts:2291-2320`), *"Give
   * up: put the draft back the way the task had it, and say so."* This is the
   * third of those three; `popoverDismiss` above is the other two.
   *
   * ⚠️ AND IT IS PUT HERE RATHER THAN ON THE SCHEDULE'S OWN TRIGGER, so that
   * the fourth way out is covered by construction too: pressing SOME OTHER
   * trigger while the schedule panel is up replaces it through this same
   * function. In a browser the container's outside-click dismissal would have
   * cancelled it a moment earlier anyway (`TaskSurface.tsx`'s `onDocClick`),
   * but that is a second mechanism agreeing, not this one's licence to be
   * wrong on its own.
   */
  /** An offset whose moment has gone — the old picker's own greying, over the draft it shows. */
  const reminderPast = (offset: number): boolean =>
    props.schedule.picker.calc.reminderPast(props.schedule.picker.draft, offset, undefined, props.schedule.picker.chrome.allDayHour);

  function togglePopover(which: Exclude<OpenPopover, null>): void {
    if (openPopover === 'schedule') props.schedule.picker.onCancel?.();

    setOpenPopover(openPopover === which ? null : which);
  }

  /**
   * ⚠️ NEW — the four inline "+" pickers' own toggle, the exact idiom the
   * head's own "who can see this" eye already uses (`const opening =
   * openPopover !== 'access'; togglePopover('access'); if (opening) props.
   * access.onOpen();`, a few sections down): fetch only on the transition
   * INTO open, never on close, never twice for one open. `fetchIfOpening`
   * is always the container's own already-existing fetch trigger
   * (`people.onOpenPicker`, `labelsWall.onOpenPicker`, `boards.onAdd`, or
   * `() => dependencies.onAdd(direction)`) — nothing about ITS OWN
   * behaviour changes; this file is the only new thing between a press and
   * that call.
   */
  function openInlinePicker(which: Exclude<OpenPopover, null>, fetchIfOpening: () => void): void {
    const opening = openPopover !== which;

    togglePopover(which);

    if (opening) fetchIfOpening();
  }

  const onTogglePeoplePicker = (): void => openInlinePicker('people', props.people.onOpenPicker);
  // ⚠️ NEW — the fifth door, and the same idiom as the four above it: the
  // container's own `onOpenAssigneePicker` (which is still `openPicker(
  // 'assignee')`, unrenamed and unchanged) fires only on the transition INTO
  // open, never on close and never twice for one open.
  const onToggleAssigneePicker = (): void =>
    openInlinePicker('assignee', props.people.onOpenAssigneePicker);
  const onToggleLabelsPicker = (): void => openInlinePicker('labels', props.labelsWall.onOpenPicker);
  useEffect(() => {
    if (props.boards.openRequest === undefined || !props.viewerCanEdit) return;
    setOpenPopover('boardsAdd');
    props.boards.onAdd();
  }, [props.boards.openRequest]);

  const onToggleBoardsAddPicker = (): void => openInlinePicker('boardsAdd', props.boards.onAdd);
  const onToggleDependsPicker = (direction: DependencyDirection): void =>
    openInlinePicker(`depends:${direction}`, () => props.dependencies.onAdd(direction));
  /**
   * ⚠️ A SECOND DOOR ONTO THE SAME `'boardsAdd'` STATE, NOT A SECOND
   * ENDPOINT — the "who can see this" eye's own "Add to space" button
   * (`AccessPanel`, `access.onAdd`) is a THIRD trigger into the boards
   * picker, alongside `BoardsRow`'s own "+" (`onToggleBoardsAddPicker`
   * above). Kept as its OWN wrapper, fetching through `props.access.onAdd`
   * rather than `props.boards.onAdd`, because the two are separate props on
   * the frozen contract (`TaskSurface.tsx` happens to wire both to the same
   * fetch today, but this file must not assume that) — pressing it closes
   * the eye panel and opens the SAME popover at `BoardsRow`'s own anchor,
   * `openPopover`'s usual "one at a time" rule.
   */
  const onToggleBoardsAddFromAccess = (): void => openInlinePicker('boardsAdd', props.access.onAdd);

  return (
    <View style={styles.root} testID={at}>
      {/* ── Head — title, the complete pill, the `⋯` menu, the head's own
          face stack/add/eye, and one uncaptioned property grid.
          `task-detail.blade.php:40-488`'s own `<header class="tasks-drawer-
          head">`.
          ⚠️ FIX BATCH V4 — CLOSES THE GAP THIS DOCBLOCK USED TO NAME. The
          right-aligned face stack and the "who can see this" eye panel are
          drawn now, in `styles.headPeopleWrap` below — see `TaskDetailAccessProps`'s
          own docblock. The place menu and Close beside them in the vanilla's
          top-right corner stay OUT of this file: `task-place.js`'s own
          docblock says the place menu is not offered on the task's own page,
          and `TaskPanelHost.tsx` already draws both for the panel — drawing
          them here too would be two screens disagreeing about where the
          drawer is shown. */}
      {/* ⚠️ OUTSIDE `header`, AS A ROOT SIBLING — sticky is confined to its
          PARENT's box (`app.css`'s own agenda sticky note). Nested inside
          `header` it only stayed put until the head scrolled off, then left
          with it; content also painted over it because `header`'s own
          stacking context trapped the row's z-index. As a sibling of the
          long body it sticks for the whole scroll, and `task-panel.css`
          pins it in the panel frame. */}
      {/* The action row — Complete (or the approval outcomes) beside the
          `⋯` menu. `task-detail.blade.php:59-270`'s own
          `tasks-drawer-actions`; Follow, Move-to-space and the ACTIONS
          list moved OUT of the body and into the menu (batch V2 item 2),
          and Complete stays a pill beside it, never inside the menu —
          `:163`'s own comment: "Complete has a button of its own at the
          top … a second way to do them two inches away is two controls
          that can disagree." */}
      {/* ⚠️ POPOVER FIX PASS — 'access'/'people' JOINED THIS LIST, ALONGSIDE
          'more'. `headPeopleWrap` below (a CHILD of this row) already
          raises itself for those two, but that only wins against ITS OWN
          siblings — the face stack and the eye button beside it — never
          against `source`/`propsGrid`, which are siblings of THIS row, one
          level up, inside `header`. Without this, the "who can see this"
          panel and the people "+" popover painted under the boards/
          schedule/priority rows the moment either was tall enough to reach
          them — the same missing link `more` already had a fix for. */}
      <View
        style={[
          styles.actionRow,
          (openPopover === 'more' ||
            openPopover === 'access' ||
            openPopover === 'people' ||
            openPopover === 'decision') &&
            styles.sectionAbove,
        ]}
        // ⚠️ THE HOOK THE PANEL FRAME PINS THIS ROW BY — `task-panel.css`'s
        // own `[data-task-action-row]`. Tier A can express neither
        // `position: sticky` nor a class name, so the frame that HAS a
        // scroller does it in CSS, the same way `[data-task-row]` and
        // `[data-mine-agenda-scope]` are styled from the sheet. A
        // `data-testid` would have worked in the browser too, but styling a
        // test hook makes a rename a silent visual regression.
        dataSet={{ taskActionRow: '' }}
        testID={`${at}-action-row`}
      >
        {props.completion !== null && (
          <View testID={`${at}-completion`}>
            <CompletionRow
              completion={props.completion}
              heading={props.labels.completionHeading}
              open={openPopover === 'decision'}
              onToggle={() => togglePopover('decision')}
              icon={props.icon}
              testID={`${at}-completion`}
            />
          </View>
        )}

        <ActsMenu
          open={openPopover === 'more'}
          onToggleOpen={() => togglePopover('more')}
          moreLabel={props.labels.actsHeading}
          icon={props.icon}
          following={props.following}
          followLabel={props.labels.followLabel}
          followingLabel={props.labels.followingLabel}
          onToggleFollow={props.onToggleFollow}
          move={props.move}
          merge={props.merge}
          kind={props.kind}
          convert={props.convert}
          links={props.links}
          deleteAct={props.deleteAct}
          acts={props.acts}
          actsHeading={props.labels.actsHeading}
          testID={`${at}-more`}
        />

        {/* ⚠️ FIX BATCH V4 — NEW. `task-detail.blade.php:271-419`'s own
            `tasks-drawer-people-wrap`, pushed to the right end of this row
            by `headPeopleWrap`'s own `marginLeft: 'auto'`. */}
        <View
          style={[
            styles.headPeopleWrap,
            (openPopover === 'access' || openPopover === 'people') && styles.sectionAbove,
          ]}
          testID={`${at}-head-people`}
        >
          <View style={styles.headFaceStack} testID={`${at}-head-people-faces`}>
            {props.people.people.map((who) => (
              <View
                key={who.id}
                style={styles.headFace}
                accessibilityLabel={who.assignee ? `${who.name} · ${props.labels.assigneeShortLabel}` : who.name}
                // ⚠️ THE NAME ON HOVER, AS A UIkit BUBBLE — `task-drawer.js:
                // 2553-2568`'s own pair, and its own reason: *"Two letters
                // are an abbreviation, not a name, so the name is one hover
                // away."* Vanilla writes the bare `uk-tooltip="pos: bottom"`
                // and lets UIkit read the `title` attribute, because
                // `uk-tooltip="title: …"` would parse a surname with a colon
                // in it as an option; the shared driver's `data-tip` carries
                // any string through as plain `textContent`, needing no such
                // protection — see `resources/js/web/tooltip.ts`.
                // ⚠️ `pos: bottom`, KEPT: a bubble above a 22px face lands on
                // the acts row beside it.
                dataSet={{
                  tip: who.assignee ? `${who.name} · ${props.labels.assigneeShortLabel}` : who.name,
                  tipPos: 'bottom',
                }}
                testID={`${at}-head-people-face-${who.id}`}
              >
                <Avatar initials={who.initials} avatar={who.avatar} size={22} />
              </View>
            ))}
          </View>

          {/* ⚠️ NOW INLINE — `task-detail.blade.php:283-300`'s own
              `tasks-drawer-people-add`/`tasks-drawer-people-pop`.
              ⚠️ AND IT DOES CARRY A TOOLTIP NOW (2026-09-09, asked for),
              against vanilla's own rule that a control opening something
              under itself does without one (`task-detail.blade.php:601-609`
              states it in full on the board add button). Two icon-only
              rings side by side, one of which answers a hover with words
              and one of which does not, is the inconsistency that rule was
              meant to prevent; `accessibilityLabel` names it either way.
              The grid's OWN `PeopleRow`
              draws a second, solid "+" into this SAME picker — see this
              function's own `onOpenPicker={onTogglePeoplePicker}` a few
              lines below; pressing either opens the SAME popover, which
              renders here, beside the trigger the vanilla itself carries. */}
          {props.viewerCanEdit && props.people.addLabel !== null && (
            <PopoverField
              trigger={
                <Pressable
                  role="button"
                  accessibilityLabel={props.people.addLabel}
                  accessibilityState={{ expanded: openPopover === 'people' }}
                  aria-haspopup="true"
                  dataSet={{ tip: props.people.addLabel }}
                  onPress={onTogglePeoplePicker}
                  onHoverIn={() => setPeopleAddHovered(true)}
                  onHoverOut={() => setPeopleAddHovered(false)}
                  style={
                    peopleAddHovered ? [styles.headAddButton, styles.headAddButtonOn] : styles.headAddButton
                  }
                  testID={`${at}-head-people-add`}
                >
                  <Text style={peopleAddHovered ? [styles.headAddGlyph, styles.headAddGlyphOn] : styles.headAddGlyph}>
                    {props.icon('fas fa-plus')}
                  </Text>
                </Pressable>
              }
              open={openPopover === 'people'}
              onToggle={onTogglePeoplePicker}
              align="right"
              testID={`${at}-head-people-picker`}
            >
              {/* ⚠️ NEW — WHO IS ALREADY ON THE TASK, WITH THE ✕ THAT TAKES
                  THEM OFF. `task-detail.blade.php:311` is
                  `#tasks-drawer-people-list`, a list the vanilla keeps in
                  this same popover ABOVE `#tasks-drawer-people-options`. It
                  is what carries the follower-removal door now that the
                  grid's merged People row is gone (see `AssigneeRow`), so
                  the split restores the vanilla's two controls without
                  losing the act that lived on the one it replaced. */}
              <PeopleOnList
                people={props.people.people}
                assigneeShortLabel={props.labels.assigneeShortLabel}
                icon={props.icon}
                onRemove={props.people.onRemove}
                canEdit={props.viewerCanEdit}
                testID={`${at}-head-people-on`}
              />
              <PopoverList
                options={props.people.pickerOptions ?? []}
                onPick={(id) => {
                  const option = (props.people.pickerOptions ?? []).find((o) => o.id === id);

                  if (option !== undefined) props.people.onPick?.(option);

                  onTogglePeoplePicker();
                }}
                notice={props.people.pickerNotice}
                search={
                  props.people.pickerSearchDisabled === true
                    ? undefined
                    : {
                        placeholder: props.people.pickerSearchPlaceholder ?? '',
                        loading: props.people.pickerLoading === true,
                        emptyLabel: props.people.pickerEmptyLabel,
                      }
                }
                testID={`${at}-head-people-picker-options`}
              />
            </PopoverField>
          )}

          <Pressable
            role="button"
            accessibilityLabel={props.access.titleLabel}
            aria-haspopup="dialog"
            accessibilityState={{ expanded: openPopover === 'access' }}
            // ⚠️ THE TRIGGER'S OWN HALF OF `AccessPanel`'s MARKER — that
            // panel is this button's SIBLING rather than its child, so
            // there is no single wrap to put `data-popover-open` on and
            // the two halves wear it separately. It is also what the
            // container focuses on Escape (the first focusable inside a
            // `[data-popover-open]` that is not in a panel).
            // ⚠️ AND THE TOOLTIP TRAVELS WITH THAT MARKER, in one object:
            // `dataSet` is written whole, so a second prop would replace the
            // first. The words are the panel's own title, which is what this
            // button opens.
            dataSet={
              openPopover === 'access'
                ? { popoverOpen: '', tip: props.access.titleLabel }
                : { tip: props.access.titleLabel }
            }
            onPress={() => {
              const opening = openPopover !== 'access';

              togglePopover('access');

              if (opening) props.access.onOpen();
            }}
            onHoverIn={() => setEyeHovered(true)}
            onHoverOut={() => setEyeHovered(false)}
            style={
              eyeHovered || openPopover === 'access' ? [styles.eyeButton, styles.eyeButtonOn] : styles.eyeButton
            }
            testID={`${at}-head-access-trigger`}
          >
            <Text
              style={
                eyeHovered || openPopover === 'access' ? [styles.eyeGlyph, styles.eyeGlyphOn] : styles.eyeGlyph
              }
              aria-hidden
            >
              {props.icon('fas fa-eye')}
            </Text>
          </Pressable>

          {openPopover === 'access' && (
            <AccessPanel
              access={{ ...props.access, onAdd: onToggleBoardsAddFromAccess }}
              icon={props.icon}
              testID={`${at}-head-access`}
            />
          )}
        </View>
      </View>

      <View
        style={[
          styles.header,
          // ⚠️ FIX BATCH V5 — the per-board section picker now nests inside
          // THIS header too (in the property grid, below), so opening one
          // has to lift the whole header the same way schedule/more/access
          // already do — see this file's own top docblock.
          // ⚠️ POPOVER FIX PASS — 'boardsAdd' JOINED THIS LIST. Its popover
          // mounts inside this SAME header (the boards row's own "+" in
          // `propsGrid`), so escaping the header's own boundary — to paint
          // over Description and everything after it — needs the identical
          // lift every other header-hosted popover already gets. Before this
          // fix, `header` stayed at its resting `zIndex: 0` while it was
          // open, and the Description section (a later sibling at the
          // SAME z) painted over it — the concretely reported "SPACES
          // picker painted over by the description block" bug.
          //
          // ⚠️ AND 'more'/'access'/'people'/'decision' CAME BACK OFF IT, FOR
          // THE MIRROR-IMAGE REASON. All four mount in `actionRow`, which
          // used to be a child of this header and is now its EARLIER sibling
          // (the panel frame pins it, and sticky is confined to its parent's
          // box). Lifting the header for a popover it no longer contains
          // raises a LATER sibling to the same 30 the open row is at, and a
          // tie goes to document order: the header, with the title, the
          // source line and the whole property grid, painted over all three
          // of the ones the user could open — *"the three dots menu dropdown,
          // add person and visibility are cropped below the content"*. The
          // row lifts itself; nothing out here may match it. 'labels' and
          // `depends:*` do NOT belong here: those popovers mount OUTSIDE
          // this header, in their own later sections, which already carry
          // their own lift (see `${at}-labels`/`${at}-dependencies` below).
          // ⚠️ 'priority' JOINED THIS LIST, AND IT IS THE LINK THAT WOULD HAVE
          // BEEN MISSED. The priority popover mounts in the property grid's
          // LAST row, so it opens downward past the grid's own bottom edge and
          // has to paint over Description — a later sibling of `header` at the
          // same resting z. Lifting `prop-priority` alone (which this file also
          // does) only wins inside `propsGrid`; `propsGrid` and `header` are
          // each their own stacking context by react-native-web's base `View`
          // style, so the popover stays trapped under Description until the
          // OUTERMOST of them is raised too. Same chain 'schedule'/'boardsAdd'/
          // `section:*` already walk.
          // ⚠️ 'assignee' JOINS THE SAME CHAIN, AND IT IS THE WORST-PLACED OF
          // THEM. Its popover mounts in the property grid's FIRST row, so
          // every later row of the grid AND every later section of the page
          // is a sibling that paints over it at the same resting z. Lifting
          // `prop-assignee` alone only wins inside `propsGrid`; `propsGrid`
          // and `header` are each their own stacking context, so the
          // outermost has to rise too — the identical walk 'priority' spells
          // out just above.
          // 'reminders' mounts beside Due in the same grid row as 'schedule'.
          (openPopover === 'schedule' ||
            openPopover === 'reminders' ||
            openPopover === 'assignee' ||
            openPopover === 'boardsAdd' ||
            openPopover === 'priority' ||
            (openPopover !== null && openPopover.startsWith('section:'))) &&
            styles.sectionAbove,
        ]}
        testID={`${at}-header`}
      >
        {/* ⚠️ AND EVERYTHING BELOW THIS LINE COMES AFTER THE TOP ROW, NOT
            BEFORE IT — `task-detail.blade.php`'s own order inside
            `<header class="tasks-drawer-head">`: the toprow closes at `:420`,
            then the parent link (`:422`), then the title (`:433`), then the
            kind chip (`:461`), then the source line (`:473`). This port drew
            the acts UNDER the title until now, which is the exact arrangement
            `:53-58` records replacing and says why: *"The acts used to sit
            under the title, which put the two most-pressed controls in the
            panel — complete and follow — below the fold on a phone as soon as
            a task had a long name."* */}
        {props.parent !== null && (
          <Pressable
            role="link"
            onPress={() => props.onOpenParent(props.parent!.id)}
            style={styles.parentLink}
            testID={`${at}-parent`}
          >
            <Text style={styles.parentText}>{props.parent.title}</Text>
          </Pressable>
        )}

        {props.viewerCanEdit ? (
          <View
            style={
              titleHovered || titleFocused ? [styles.titleWrap, styles.titleWrapOn] : styles.titleWrap
            }
            onPointerEnter={() => setTitleHovered(true)}
            onPointerLeave={() => setTitleHovered(false)}
            // ⚠️ ITS OWN NAME, BECAUSE IT IS ITS OWN ELEMENT. `${at}-title`
            // stays on the FIELD — every test that types into the title reads
            // it there — so the wrapper this underline lives on needs one of
            // its own, or the head's children read as though the title were
            // not among them.
            testID={`${at}-title-field`}
          >
          <TaskTitleInput
            ref={(instance) => {
              // `@piju/ui`'s `TextInput` is typed to the web renderer's own
              // handle; `as unknown` keeps the DOM's own name out of Tier A
              // while still handing the container the one member it needs.
              // See `SettingsRail.tsx`'s own `ClearableInput` for the same idiom.
              props.titleFieldRef?.(instance as unknown as { value: string } | null);
            }}
            defaultValue={props.title}
            onChangeText={props.onTitleChange}
            onFocus={() => setTitleFocused(true)}
            onBlur={() => {
              setTitleFocused(false);
              props.onTitleBlur?.();
            }}
            onPaste={props.onTitlePaste}
            accessibilityLabel={props.labels.titleLabel}
            multiline
            // ⚠️ ONE ROW TO START, AND THE CONTAINER GROWS IT FROM THERE —
            // `TaskSurface`'s own `growTitle()`, which is `task-drawer.js:
            // 14356-14369` restored. Without this the field is a bare
            // `<textarea>`, which every browser draws TWO rows tall, so a
            // one-line name reserved an empty second line and the hover rule
            // was drawn under THAT — the gap a reader kept reporting as the
            // underline being too far from the name. Tier A cannot measure a
            // box to size it (this file's own top docblock); all it can do is
            // ask for the honest starting height.
            numberOfLines={1}
            style={styles.titleInput}
            testID={`${at}-title`}
          />
          </View>
        ) : (
          <TaskTitle title={props.title} testID={`${at}-title`} />
        )}

        {/* ⚠️ WHICH SPACE THIS IS ON — `task-detail.blade.php:436-444`'s own
            line, and its own reason for existing: it is drawn on *"Home, the
            calendar and search — pages that span every space the reader
            belongs to — where a title on its own is a task with nowhere to
            put it."* `null` where the page has already said it. */}
        {props.spaceLink !== null && (
          <TaskMetadata items={[{ label: props.spaceLink.label, onPress: props.spaceLink.onPress, icon: props.icon(props.spaceLink.glyph) }]} style={styles.spaceLink} textStyle={styles.spaceLinkText} iconStyle={styles.spaceLinkGlyph} testID={`${at}-space-link`} />
        )}

        {/* §7 — Task kind, as a READ-ONLY fact — `task-drawer.js:8832`'s own
            `renderKind()`, ALWAYS drawn (editor or viewer alike) and hidden
            only for a plain task with nothing to say: "a chip reading 'Task'
            on every task is a chip nobody reads."
            ⚠️ FIX BATCH V4 — RELOCATED. A prior round drew an EDITABLE
            `Choice` here for every editor, which is not where the vanilla
            puts the write: `renderKind()`'s own chip carries no control at
            all, editable or not — changing what a task IS is `web/menu/row.ts`'s
            "Convert to" flyout alone, now `ActsMenu`'s own `kind`/`convert`
            props (see that function's docblock). This block only ever READS
            `props.kind.value`; `props.kind.onChange` is called from the
            flyout, never from here.
            ⚠️ AND NOW IT IS IN THE HEAD, NOT A SECTION OF ITS OWN. The
            vanilla's `<p id="tasks-drawer-kind" class="tasks-drawer-kind"
            hidden>` (`task-detail.blade.php:458-461`) sits INSIDE
            `<header>`, between the title and the source line — never as a
            captioned block down the page. Drawn as a block, it also broke
            the agreed section order by standing between Description and
            Labels; here it breaks nothing and matches the vanilla's own
            place. `kindHeading` goes unused as a visible caption for the
            same reason the vanilla prints none — it survives as the line's
            accessible name. */}
        {props.kind.value !== 'task' && (
          <View style={styles.kindLine} accessibilityLabel={props.labels.kindHeading} testID={`${at}-kind`}>
            <Text style={styles.readOnlyValue} testID={`${at}-kind-value`}>
              {props.kind.options.find((o) => o.value === props.kind.value)?.label ?? props.kind.value}
            </Text>
          </View>
        )}

        {/* §1 — the task's own linked URL, IN THE HEAD, not a section of its
            own. `renderSource()` (`task-drawer.js:8784-8808`) draws no
            heading, no input and no Attach button at all — a URL gets here
            by being pasted into the title (`onTitlePaste`, above), never
            typed into a field this file owns. `task-detail.blade.php:473-
            487`'s own `<p id="tasks-drawer-source">` sits at the very foot
            of `<header>`, immediately before the grid this file's own
            `${at}-props` becomes — this line keeps that place.
            ⚠️ FIX BATCH V5 — REPLACES §8 (the old bottom-of-page section
            with its manual attach form, which had no vanilla twin at all;
            see this batch's report). */}
        {props.source.url !== null && (
          <SourceRow {...props.source} viewerCanEdit={props.viewerCanEdit} icon={props.icon} testID={`${at}-source`} />
        )}

        {/* The uncaptioned property grid — assignee, spaces → section, due,
            priority, in that order. `task-detail.blade.php:509-517`'s own
            comment: "NO HEADING ON THIS ONE, and it is the only block
            without one."
            ⚠️ FIX BATCH V6 — `scheduleHeading` NOW RESOLVES TO "Due"
            (`t('due')`), matching the vanilla's own `task-detail.blade.php:672`
            exactly — it used to resolve to "Schedule", which this same
            docblock once excused as a known gap.
            ⚠️ AND THE FIRST ROW IS THE ASSIGNEE ALONE NOW — see
            `AssigneeRow`'s own docblock. It used to be one merged "People"
            control drawing the assignee AND every follower with an add "+"
            beside them, which is a shape the vanilla does not have anywhere:
            `task-detail.blade.php:530-548` is a single-value ASSIGNEE row in
            this grid, and the followers are the face stack and the "+" in the
            head's own top row (`:284-320`), two controls with two different
            writes (`/assign` with `assigned_to`, `task-drawer.js:10041-10088`;
            `/followers` with `admin_id`, `:10857-10900`). */}
        <View style={styles.propsGrid} testID={`${at}-props`}>
          {/* ⚠️ LIFTED WHILE ITS OWN POPOVER IS OPEN — this is the FIRST row
              of the grid, so every later row is a sibling that paints over it
              at the same resting z. The header carries the other half of the
              same walk; see its own note. */}
          <View
            style={[styles.propRow, openPopover === 'assignee' && styles.sectionAbove]}
            testID={`${at}-prop-assignee`}
          >
            <View style={styles.propLabelCol}>
              <PropLabel label={props.labels.assigneeHeading} />
            </View>
            <View style={styles.propValueCol}>
              <AssigneeRow
                people={props.people.people}
                unassignedLabel={props.people.unassignedLabel}
                reassignLabel={props.people.reassignLabel}
                icon={props.icon}
                onOpenAssigneePicker={onToggleAssigneePicker}
                open={openPopover === 'assignee'}
                options={props.people.pickerOptions ?? []}
                loading={props.people.pickerLoading === true}
                searchPlaceholder={props.people.pickerSearchPlaceholder}
                // ⚠️ THE FOLLOWERS PICKER'S OWN "nobody matched" SENTENCE,
                // REUSED RATHER THAN A SECOND KEY INVENTED. `app.js.
                // people_no_match` says a search over PEOPLE found nobody,
                // and this list is the same people from the same endpoint
                // (`/spaces/{id}/assignable`).
                emptyLabel={props.people.pickerEmptyLabel}
                onPick={(option) => props.people.onPickAssignee?.(option)}
                canEdit={props.viewerCanEdit}
                testID={`${at}-assignee-row`}
              />
            </View>
          </View>

          <View
            style={[
              styles.propRow,
              // ⚠️ FIX BATCH V5 — same stacking-context lift `prop-schedule`
              // already carries: the section popover this row can now open
              // must paint over `prop-schedule`/`prop-priority` below it.
              // ⚠️ NEW — `'boardsAdd'` joins the same lift: the inline "add
              // to space" popover paints over the very same neighbours.
              (openPopover === 'boardsAdd' || (openPopover !== null && openPopover.startsWith('section:'))) &&
                styles.sectionAbove,
            ]}
            testID={`${at}-prop-boards`}
          >
            <View style={styles.propLabelCol}>
              <PropLabel label={props.labels.boardsHeading} />
            </View>
            <View style={styles.propValueCol}>
              <BoardsRow
                {...props.boards}
                viewerCanEdit={props.viewerCanEdit}
                icon={props.icon}
                chevron={props.glyphs.chevron}
                openSectionBoardId={
                  openPopover !== null && openPopover.startsWith('section:') ? Number(openPopover.slice(8)) : null
                }
                onToggleSection={(boardId) => togglePopover(`section:${boardId}`)}
                onAdd={onToggleBoardsAddPicker}
                addPopoverOpen={openPopover === 'boardsAdd'}
                testID={`${at}-boards-row`}
              />
            </View>
          </View>

          {/* Schedule (unified popover, reused wholesale).
              ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 2. `TaskDetailView` used to
              draw `DateCell` — the trigger AND its clear ✕ — unconditionally,
              with no permission gate at all: `TaskSchedule.ts`'s own
              `canRepeat` fix (see that file) only reaches the repeat ROW
              inside the popover, and the popover itself was one press away
              for any reader regardless. `task-drawer.js`'s own
              `viewer_can_edit` chip/read-only-twin split
              (`schedule-picker.blade.php:43-46`, read via `DateCell.tsx`'s
              own docblock: "A cell the reader may not edit is not drawn by
              this file at all") is followed the same way Priority and Kind
              already do on this page: the control only for an editor, a
              plain value otherwise — no popover, no clear ✕, no way to open
              one. */}
          <View
            style={[styles.propRow, (openPopover === 'schedule' || openPopover === 'reminders') && styles.sectionAbove]}
            testID={`${at}-prop-schedule`}
          >
            <View style={styles.propLabelCol}>
              <PropLabel label={props.labels.scheduleHeading} />
            </View>
            <View style={styles.propValueCol}>
              {/* ⚠️ DUE AND THE READER'S REMINDERS SIDE BY SIDE, wrapping when
                  narrow (plan D7). The schedule popover's anchor below stays a
                  direct child of `propValueCol`, so it measures from the
                  same box it always did. */}
              <View style={styles.dueRow}>
                {props.viewerCanEdit ? (
                  <>
                    {/* ⚠️ A BARE WRAPPER, AND IT EXISTS FOR THE MARKER ALONE.
                        `DateCell` is shared with Home's own rows and carries no
                        popover of its own, so it cannot wear
                        `data-popover-open`; this holds it instead, which is what
                        keeps a press on the trigger from counting as an OUTSIDE
                        click and what the container focuses on Escape. It wraps
                        the TRIGGER only, never the anchor below — that stays a
                        direct child of `propValueCol`, so its `position:
                        absolute; top: 100%` still measures from the same box it
                        always did. See `Popover.tsx`'s top docblock. */}
                    <View dataSet={openPopover === 'schedule' ? { popoverOpen: '' } : undefined}>
                      <DateCell
                        due={{
                          kind: 'edit',
                          value: props.schedule.trigger.value,
                          said: props.schedule.trigger.said,
                          overdue: props.schedule.trigger.overdue,
                        }}
                        labels={{ due: props.labels.scheduleHeading, clearDate: props.labels.scheduleClearDate }}
                        emptyGlyph={props.glyphs.dateEmpty}
                        plusGlyph={props.glyphs.datePlus}
                        clearGlyph={props.glyphs.dateClear}
                        onOpen={() => togglePopover('schedule')}
                        onClear={props.schedule.onClearDue}
                        testID={`${at}-schedule-trigger`}
                      />
                    </View>
                  </>
                ) : (
                  <Text style={styles.readOnlyValue} testID={`${at}-schedule-value`}>
                    {props.schedule.trigger.said}
                  </Text>
                )}
                {props.reminders != null && (
                  <ReminderCell
                    reminders={props.reminders.list}
                    offsetName={props.reminders.offsetName}
                    dated={props.schedule.trigger.value !== null}
                    past={reminderPast}
                    onChange={props.reminders.onChange}
                    calc={props.schedule.picker.calc}
                    open={openPopover === 'reminders'}
                    onToggle={() => togglePopover('reminders')}
                    labels={props.reminders.labels}
                    glyphs={{ add: props.glyphs.add, remove: props.glyphs.remove }}
                    testID={`${at}-reminders`}
                  />
                )}
              </View>
              {/* The reminders' panel hangs where the schedule picker's does,
                  through the same hoist — under the "+" it clipped on the
                  drawer's edge. */}
              {props.reminders != null && openPopover === 'reminders' && (
                <View
                  style={
                    narrow
                      ? [styles.popoverAnchorSchedule, styles.popoverAnchorScheduleNarrow]
                      : styles.popoverAnchorSchedule
                  }
                  dataSet={{ popoverOpen: '', popoverPanel: '' }}
                  testID={`${at}-reminders-popover`}
                >
                  {(props.hoistPanel ?? inFlow)(
                    <ReminderPanel
                      reminders={props.reminders.list}
                      offsets={props.schedule.picker.calc.REMINDER_OFFSETS}
                      offsetName={props.reminders.offsetName}
                      dated={props.schedule.trigger.value !== null}
                      past={reminderPast}
                      onChange={props.reminders.onChange}
                      onDone={() => setOpenPopover(null)}
                      calc={props.schedule.picker.calc}
                      today={props.schedule.picker.today}
                      labels={{
                        ...props.reminders.labels,
                        time: props.schedule.picker.chrome.labels.dueTime,
                        noTime: props.schedule.picker.words.noTime,
                        notUnderstood: props.schedule.picker.words.timeNotUnderstood,
                        previousMonth: props.schedule.picker.chrome.labels.previousMonth,
                        thisMonth: props.schedule.picker.chrome.labels.thisMonth,
                        nextMonth: props.schedule.picker.chrome.labels.nextMonth,
                      }}
                      glyphs={{
                        tick: props.schedule.picker.glyphs.tick,
                        previousMonth: props.schedule.picker.glyphs.previousMonth,
                        thisMonth: props.schedule.picker.glyphs.thisMonth,
                        nextMonth: props.schedule.picker.glyphs.nextMonth,
                      }}
                      focusTypedField={props.schedule.picker.focusTypedField}
                      testID={`${at}-reminders-panel`}
                    />
                  )}
                </View>
              )}
              {props.viewerCanEdit && openPopover === 'schedule' && (
                <View
                  style={
                    narrow
                      ? [styles.popoverAnchorSchedule, styles.popoverAnchorScheduleNarrow]
                      : styles.popoverAnchorSchedule
                  }
                  dataSet={{ popoverOpen: '', popoverPanel: '' }}
                  testID={`${at}-schedule-popover`}
                >
                  {/* ⚠️ OK SHUTS THE PANEL, AND TIER A IS THE ONLY PLACE THAT
                      CAN. `props.schedule.picker.onOk` is `useTaskSchedule`'s
                      own `commit()` — it writes and nothing else, because the
                      open/close state is `openPopover`, held here. Vanilla's
                      `commit()` (`web/schedule/picker.ts:2465-2522`) calls
                      `close()` at `:2490` BEFORE it hands the draft to
                      whoever mounted the panel, so pressing OK has always put
                      the panel away; this port kept the write and dropped the
                      shut, and the popover stayed on screen after a 200.
                      ⚠️ BUT ONLY IF IT COMMITTED — FIXER ROUND, DEFECT 1. An
                      earlier round closed unconditionally and read vanilla's
                      ordering as licence for it. It is not: `close()` at
                      `:2490` is reached PAST two returns, `:2466-2468` (a
                      save already in flight) and `:2470-2474` (a start after
                      its due date, which `refuse()`s and stops) — and those
                      are precisely the two guards `commit()` still has here.
                      Closing over the second one hid the refusal
                      (`SchedulePicker.tsx:994-1000` draws it INSIDE this
                      panel, right above OK), wrote nothing, and left the DUE
                      row stating "20 Sep → 15 Sep" — a range the task does
                      not have and cannot be given. Measured in a browser on
                      task 4, 2026-09-08.
                      ⚠️ WHAT VANILLA REALLY DOES CLOSE OVER IS "NOTHING
                      MOVED", the one guard it has no equivalent of in front
                      of `close()`: it computes `moved` and shuts regardless.
                      `commit()` answers `true` for that case for exactly this
                      reason — see its own `@returns`.
                      ⚠️ THE DRAFT IS NOT LOST BY THE UNMOUNT, which is what
                      `:2209`'s "ALL FOUR READ BEFORE close()" guards against
                      in the vanilla: here the draft lives in `useTaskSchedule`
                      (Tier B, mounted by `TaskSurface`), not in the component
                      this closes, and both calls land in one React batch. A
                      QUICK PICK is deliberately NOT wired to close or to
                      write: `applyQuick()` (`web/schedule/picker.ts:3944-3959`)
                      only moves the draft and repaints — `changed(note)` — so
                      "Tomorrow" then OK is one write, as it is today. */}
                  {/* ⚠️ THROUGH THE FRAME, WHICH MAY MOVE IT — see
                      `HoistPanel`. The anchor around it is unchanged and
                      still carries both popover markers; in the panel the
                      picker itself is drawn on `<body>` so the sheet's
                      own scroller cannot cut it off. */}
                  {(props.hoistPanel ?? inFlow)(
                    <SchedulePicker
                      {...props.schedule.picker}
                      onOk={() => {
                        if (props.schedule.picker.onOk() === true) setOpenPopover(null);
                      }}
                      testID={`${at}-schedule-picker`}
                    />
                  )}
                </View>
              )}
            </View>
          </View>

          {/* Priority — A DROPDOWN, NOT FOUR RADIO DOTS.
              `task-detail.blade.php:691-698` is a real `<select
              id="tasks-drawer-priority">` with four options (`low`/`medium`/
              `high`/`urgent`), saved on `change` through
              `watchField('tasks-drawer-priority', 'priority')`
              (`task-drawer.js:9275`). A prior round drew the shared `Choice`
              here, which is a radio group — a shape this control has never
              had, and one that spends four lines of the panel on a value the
              vanilla states in one.
              ⚠️ AND IT IS BUILT LOCALLY, NOT BY RESTYLING `Choice`. That
              component is shared with `/system` and `/account`; changing it
              to look like a `<select>` would change eight other screens. The
              popover is `PopoverField`/`PopoverList` — the same pair the four
              inline "+" pickers and every board's own section picker already
              use, so this control inherits their ten-row cap, their scroll
              and their half of the stacking fix for free.
              ⚠️ `viewer_can_edit`-gated, unchanged: a viewer never gets the
              select `task-drawer.js:5304` merely disables, only the plain
              value it still leaves on screen. */}
          {props.priority !== null && (
            <View
              style={[styles.propRow, openPopover === 'priority' && styles.sectionAbove]}
              testID={`${at}-prop-priority`}
            >
              <View style={styles.propLabelCol}>
                <PropLabel label={props.labels.priorityHeading} />
              </View>
              <View style={styles.propValueCol}>
                {props.viewerCanEdit ? (
                  <PopoverField
                    open={openPopover === 'priority'}
                    onToggle={() => togglePopover('priority')}
                    trigger={
                      <Pressable
                        role="button"
                        accessibilityLabel={props.labels.priorityHeading}
                        accessibilityState={{ expanded: openPopover === 'priority' }}
                        aria-haspopup="listbox"
                        onPress={() => togglePopover('priority')}
                        style={({ hovered, focused }) =>
                          hovered || focused || openPopover === 'priority'
                            ? [styles.priorityTrigger, styles.priorityTriggerOn]
                            : styles.priorityTrigger
                        }
                        testID={`${at}-priority-open`}
                      >
                        <Text style={styles.readOnlyValue} numberOfLines={1} testID={`${at}-priority-value`}>
                          {props.priority.options.find((o) => o.value === props.priority!.value)?.label ??
                            props.priority.value}
                        </Text>
                        {/* The same chevron every other picker in this grid
                            draws (`BoardsRow`'s own section control takes
                            `props.chevron` from the identical prop) — the
                            vanilla's own arrow is UIkit's background-image on
                            the `<select>`, which Tier A has no way to name. */}
                        <Text style={styles.priorityChevron} aria-hidden>
                          {props.glyphs.chevron}
                        </Text>
                      </Pressable>
                    }
                    testID={`${at}-priority`}
                  >
                    <PopoverList
                      options={props.priority.options.map((option) => ({
                        id: option.value,
                        label: option.label,
                        current: option.value === props.priority!.value,
                      }))}
                      onPick={(id) => {
                        props.priority?.onChange(String(id));
                        togglePopover('priority');
                      }}
                      testID={`${at}-priority-options`}
                    />
                  </PopoverField>
                ) : (
                  <Text style={styles.readOnlyValue} testID={`${at}-priority-value`}>
                    {props.priority.options.find((o) => o.value === props.priority!.value)?.label ??
                      props.priority.value}
                  </Text>
                )}
              </View>
            </View>
          )}
        </View>
      </View>

      {/* §3 — Description.
          ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 1, THE MOST SEVERE ONE. A prior
          round drew `descriptionEditor ?? description` — an EITHER/OR that
          replaced the rendered prose with a raw-Markdown textarea for every
          editor, which also stranded `onDescriptionTick`
          (`POST /items/{task}/description/box`) unreachable and left a
          viewer-only reader with the only working checkbox. `task-drawer.js`
          has ONE box: `TasksRichEditor.fill()` (`:5273`) always renders the
          server's HTML, and `:5294`'s own `readOnly = !canEdit` only ever
          toggles whether THAT SAME box may be typed into — editing is an
          affordance ON the rendered prose, never a replacement for it. This
          port cannot mount the same contenteditable box (`descriptionEditor`'s
          own docblock below, and `Task.tsx`'s top-of-file report, explain the
          DOM hole), so the closest honest match is to draw BOTH: the
          rendered `description` (with its own tick handler) stays on screen
          unconditionally, and `descriptionEditor` — a plain textarea — is an
          ADDITIONAL affordance drawn alongside it, never in its place.

          ⚠️ FIXER ROUND — DEFECT 1. `styles.sectionAbove` under
          `descriptionPopoverOpen` — see that prop's own docblock — is the
          SAME fix `${at}-labels`/`${at}-custom-fields`/`${at}-dependencies`/
          `${at}-subtasks` below already carry, for the same reason: a later
          section at this column's shared resting `zIndex: 0` paints over
          this band's `/` menu (or emoji grid, or link panel/popover) the
          moment either grows past the band's own bottom edge. */}
      <View
        style={[
          styles.block,
          styles.blockNoRule,
          styles.descriptionBand,
          styles.section,
          props.descriptionPopoverOpen === true && styles.sectionAbove,
        ]}
        testID={`${at}-description`}
      >
        {/* ⚠️ SUB-TASK PARITY ROUND — THE WAND IS BACK BESIDE THE HEADING,
            which is where `task-detail.blade.php:1130-1137` puts it:
            `<h3 class="tasks-drawer-section tasks-drawer-section--tooled">`
            holding the word and `#tasks-drawer-steps-desc`, a
            `.tasks-drawer-tool` carrying `fas fa-wand-magic-sparkles` and
            `__('app.break_into_steps')` as both tooltip and aria-label. That
            partial's own comment is the reason it is here rather than in a
            block of its own: "THE SAME ACT AS THE ONE IN THE SUB-TASKS HEADER,
            and the same panel: this is where the context is WRITTEN, so it is
            where the thought 'I have explained this and still cannot start it'
            happens. Asking the reader to scroll past the properties to a
            header they were not looking at is the distance the feature loses
            people over."

            ⚠️ AND ITS ANSWER STILL APPEARS IN THE SUB-TASKS BLOCK, not here —
            the same partial: "a second panel under the description would be a
            second thing to keep in step with the first — task-steps.js scrolls
            it into view instead." This has no scroller of its own to drive, so
            it OPENS the sub-tasks fold, which is the same act's local form:
            `ask(false, true)` (`task-steps.js:414`). */}
        <View style={styles.tooledCaption}>
          <SectionCaption label={props.labels.descriptionHeading} />
          {props.aiSteps !== null && (
            <Pressable
              role="button"
              accessibilityLabel={props.aiSteps.label}
              // ⚠️ UIkit's TOOLTIP, NOT `title`. `#tasks-drawer-steps-desc`
              // — this exact button, in the Description heading — is
              // `uk-tooltip="{{ __('app.break_into_steps') }}"` with the
              // `aria-label` alongside it (`task-detail.blade.php:728-732`).
              // `boardButton()` states the product-wide rule this follows
              // (`task-drawer.js:4233-4242`): "the browser's own bubble is a
              // different shape, a different delay and a different place on
              // the screen. Two kinds of tooltip on one page reads as two
              // kinds of control." The shared driver reads `data-tip` — see
              // `resources/js/web/tooltip.ts`.
              dataSet={{ tip: props.aiSteps.label }}
              onPress={() => {
                setOpenFolds((folds) => ({ ...folds, subtasks: true }));
                props.aiSteps?.onPress();
              }}
              style={({ hovered }) => [styles.tool, hovered && styles.toolOn]}
              testID={`${at}-ai-steps-button`}
            >
              <Text style={[styles.toolGlyph]} aria-hidden>
                {props.icon('fas fa-wand-magic-sparkles')}
              </Text>
            </Pressable>
          )}
        </View>
        {props.description}
        {props.descriptionEditor}
        {props.editingLine !== undefined && props.editingLine !== '' && (
          <Text style={styles.editing} testID={`${at}-editing`}>
            {props.editingLine}
          </Text>
        )}
      </View>

      {/* ── THE SECTION ORDER, AND THE ONE PLACE IT LEAVES THE VANILLA ──
          `task-detail.blade.php` runs its blocks in this order: the property
          grid, Description (`:712`), Time logged (`:798`), Labels (`:891`),
          Fields (`:960`), Dependencies (`:1017`), Sub-tasks (`:1095`),
          Attachments (`:1426`), then Comments/Activity (`:1481`). This file
          used to draw Fields → Attachments → Sub-tasks → Labels →
          Dependencies → History → Time, which matched none of it.

          ⚠️ ONE DELIBERATE DEVIATION, AGREED WITH THE USER AND KEPT: TIME
          LOGGED SITS AFTER LABELS, not before them. Everything else below is
          the vanilla's own sequence. */}

      {/* ⚠️ §14 — AI "steps" — MOVED INTO THE DESCRIPTION'S OWN HEADING
          ABOVE. This drew a full-width ghost BUTTON in a block of its own,
          which is not a shape the vanilla has anywhere: both copies of this
          act are icon-only `.tasks-drawer-tool`s inside a heading
          (`task-detail.blade.php:728-731` in the sub-tasks header,
          `:1133-1136` beside the description), and `task-drawer.js:5395-5397`
          is explicit that they are ONE decision — "two answers to 'may this
          reader be offered it' is how one of them comes to be drawn where the
          other is refused." */}

      {/* §18 — Labels. Foldable, one of the five width-conditional
          blocks — closed only when `narrow`, open by default.
          `task-detail.blade.php:891`, `task-drawer.js:3895-3910`,
          `app-drawer.css:1289`. */}
      <View
        style={[styles.block, openPopover === 'labels' && styles.sectionAbove]}
        testID={`${at}-labels`}
      >
        <FoldHeader
          label={props.labels.labelsHeading}
          count={labelsCount}
          open={openFolds.labels}
          onToggle={() => toggleFold('labels')}
          icon={props.icon}
          testID={`${at}-labels-fold`}
        />
        <View id={`${at}-labels-fold-body`} testID={`${at}-labels-fold-body`} style={[styles.foldBody, !openFolds.labels && styles.foldBodyClosed]}>
          <LabelsWall
            {...props.labelsWall}
            viewerCanEdit={props.viewerCanEdit}
            icon={props.icon}
            popoverOpen={openPopover === 'labels'}
            onTogglePopover={onToggleLabelsPicker}
            testID={`${at}-labels-wall`}
          />
        </View>
      </View>

      {/* §21 — Time tracking. Foldable, and UNLIKE the five above, closed
          on open ALWAYS — not width-conditional, regardless of `narrow`.
          `task-drawer.js:3895-3910`'s own `collapseFolds()`: this is the
          one block with no `--foldable-sm` class, so `shut` is
          unconditionally true. `task-detail.blade.php:798`,
          `app-drawer.css:1289`. `task-drawer.js:8489`'s own
          `block.hidden = entries.length === 0 && !canLog` visibility gate
          is unchanged — folding is inside it, not instead of it: "THE BLOCK
          IS ALSO SHOWN FOR A RUNNING CLOCK WITH NO ENTRIES YET." */}
      {(props.time.entries.length > 0 || props.time.viewerCanLog) && (
        <View style={styles.block} testID={`${at}-time`}>
          <FoldHeader
            label={props.labels.timeHeading}
            count={timeCount}
            open={openFolds.time}
            onToggle={() => toggleFold('time')}
            icon={props.icon}
            testID={`${at}-time-fold`}
          />
          <View id={`${at}-time-fold-body`} testID={`${at}-time-fold-body`} style={[styles.foldBody, !openFolds.time && styles.foldBodyClosed]}>
            <TimeSection {...props.time} testID={`${at}-time-section`} />
          </View>
        </View>
      )}

      {/* §15 — Custom fields ("Fields"). Foldable, one of the five
          width-conditional blocks — closed only when `narrow`, open by
          default. `task-detail.blade.php:960`, `task-drawer.js:3895-3910`,
          `app-drawer.css:1289`.
          ⚠️ `styles.sectionAbove` — see `customFieldsPopoverOpen`'s own
          docblock above: raised over "Attachments"/"Sub-tasks"/… below it
          whenever one of THIS section's own field popovers (a `select`'s
          choices, a `date`'s calendar) is open. */}
      <View style={[styles.block, customFieldsPopoverOpen && styles.sectionAbove]} testID={`${at}-custom-fields`}>
        <FoldHeader
          label={props.labels.customFieldsHeading}
          count={fieldsCount}
          open={openFolds.fields}
          onToggle={() => toggleFold('fields')}
          icon={props.icon}
          testID={`${at}-custom-fields-fold`}
        />
        <View id={`${at}-custom-fields-fold-body`} testID={`${at}-custom-fields-fold-body`} style={[styles.foldBody, !openFolds.fields && styles.foldBodyClosed]}>
          <CustomFieldList
            fields={props.customFields.fields}
            empty={props.labels.customFieldsEmpty}
            viewerCanEdit={props.viewerCanEdit}
            onSetField={props.customFields.onSetField}
            datePicker={props.customFields.datePicker}
            fieldSearchPlaceholder={props.customFields.fieldSearchPlaceholder}
            fieldNoMatchLabel={props.customFields.fieldNoMatchLabel}
            choiceSearchPlaceholder={props.customFields.choiceSearchPlaceholder}
            clearDateLabel={props.customFields.clearDateLabel}
            narrow={narrow}
            icon={props.icon}
            onPopoverOpenChange={setCustomFieldsPopoverOpen}
            dismissRef={customFieldsDismiss}
            testID={`${at}-custom-fields-list`}
          />
        </View>
      </View>

      {/* §19 — Dependencies ("Blocked by"). Foldable, one of the five
          width-conditional blocks — closed only when `narrow`, open by
          default. `task-detail.blade.php:1017`, `task-drawer.js:3895-3910`,
          `app-drawer.css:1289`. Previously drawn with no outer caption at
          all — `dependenciesHeading` sat unused on the labels contract;
          this is the first thing to read it. */}
      <View
        style={[
          styles.block,
          openPopover !== null && openPopover.startsWith('depends:') && styles.sectionAbove,
        ]}
        testID={`${at}-dependencies`}
      >
        <FoldHeader
          label={props.labels.dependenciesHeading}
          count={dependenciesCount}
          // The one section whose badge counts obstacles — see `countTone`.
          countTone="warning"
          open={openFolds.dependencies}
          onToggle={() => toggleFold('dependencies')}
          icon={props.icon}
          testID={`${at}-dependencies-fold`}
        />
        <View id={`${at}-dependencies-fold-body`} testID={`${at}-dependencies-fold-body`} style={[styles.foldBody, !openFolds.dependencies && styles.foldBodyClosed]}>
          <DependencyList
            blocked_by={props.dependencies.blockedBy}
            blocking={props.dependencies.blocking}
            labels={props.dependencies.labels}
            icon={props.icon}
            onOpen={props.dependencies.onOpen}
            onRemove={props.dependencies.onRemove}
            onAdd={onToggleDependsPicker}
            openAddDirection={
              openPopover !== null && openPopover.startsWith('depends:')
                ? (openPopover.slice('depends:'.length) as DependencyDirection)
                : null
            }
            renderAdd={(direction) => (
              <PopoverField
                trigger={null}
                open={openPopover === `depends:${direction}`}
                onToggle={() => onToggleDependsPicker(direction)}
                align="right"
                testID={`${at}-dependencies-list-${direction}-picker`}
              >
                <PopoverList
                  options={props.dependencies.pickerOptions ?? []}
                  onPick={(id) => {
                    const option = (props.dependencies.pickerOptions ?? []).find((o) => o.id === id);

                    if (option !== undefined) props.dependencies.onPick?.(direction, option);

                    onToggleDependsPicker(direction);
                  }}
                  search={{
                    placeholder: props.dependencies.pickerSearchPlaceholder ?? '',
                    loading: props.dependencies.pickerLoading === true,
                  }}
                  testID={`${at}-dependencies-list-${direction}-picker-options`}
                />
              </PopoverField>
            )}
            viewerCanEdit={props.viewerCanEdit}
            testID={`${at}-dependencies-list`}
          />
        </View>
      </View>

      {/* §17 — Sub-tasks. Foldable, one of the five width-conditional
          blocks — closed only when `narrow`, open by default.
          `task-detail.blade.php:1095`, `task-drawer.js:3895-3910`,
          `app-drawer.css:1289`.
          ⚠️ POPOVER FIX PASS — see `subtasksPopoverOpen`'s own docblock
          above: this wrapper raises itself the same way `${at}-labels`/
          `${at}-dependencies` below already do, driven by `SubtasksList`'s
          own report of whether any of its four local popovers is open. */}
      <View style={[styles.block, subtasksPopoverOpen && styles.sectionAbove]} testID={`${at}-subtasks`}>
        <FoldHeader
          label={props.labels.subtasksHeading}
          count={subtasksCount}
          open={openFolds.subtasks}
          onToggle={() => toggleFold('subtasks')}
          icon={props.icon}
          testID={`${at}-subtasks-fold`}
        />
        {/* ⚠️ THE FOLD BODY IS LIFTED TOO, AND THE SECTION ABOVE IS NOT ENOUGH
            ON ITS OWN. `foldBody` is a plain `View`, so react-native-web gives
            it `z-index: 0` — not `auto` — which opens a stacking context and
            traps everything the list raises inside it: measured on `/t/4`, the
            row read 30 and the popover was still painted over by the composer
            and the rows beneath it. Every link from the popover up to the
            common stacking parent has to be raised, which here is this body,
            the list's own root and its rows box (both in `SubtasksList`). */}
        <View
          id={`${at}-subtasks-fold-body`}
          testID={`${at}-subtasks-fold-body`}
          style={[styles.foldBody, !openFolds.subtasks && styles.foldBodyClosed, subtasksPopoverOpen && styles.sectionAbove]}
        >
          <SubtasksList
            {...props.subtasks}
            icon={props.icon}
            pointerIsCoarse={props.pointerIsCoarse}
            testID={`${at}-subtasks-list`}
            onPopoverOpenChange={setSubtasksPopoverOpen}
            dismissRef={subtasksDismiss}
          />
        </View>
      </View>

      {/* §16 — Attachments. Foldable, one of the five width-conditional
          blocks — closed only when `narrow`, open by default.
          `task-detail.blade.php:1426`, `task-drawer.js:3895-3910`,
          `app-drawer.css:1289`. */}
      <View style={styles.block} testID={`${at}-attachments`}>
        <FoldHeader
          label={props.labels.attachmentsHeading}
          count={attachmentsCount}
          open={openFolds.attachments}
          onToggle={() => toggleFold('attachments')}
          icon={props.icon}
          testID={`${at}-attachments-fold`}
        />
        <View id={`${at}-attachments-fold-body`} testID={`${at}-attachments-fold-body`} style={[styles.foldBody, !openFolds.attachments && styles.foldBodyClosed]}>
          <AttachmentList
            attachments={props.attachments.items}
            labels={props.attachments.labels}
            icon={props.icon}
            onOpen={props.attachments.onOpen}
            onDelete={props.attachments.onDelete}
            previewUri={props.attachments.previewUri}
            testID={`${at}-attachments-list`}
          />
          {props.attachments.uploader}
        </View>
      </View>

      {/* §20 — one feed of comments and changes. NOT
          one of the six foldables — `task-detail.blade.php:1468-1481`'s own
          history block carries no `tasks-drawer-block--foldable` class. */}
      <View style={[styles.block, styles.section]} testID={`${at}-history`}>
        <HistorySection
          {...props.history}
          taskId={props.subtasks.taskId}
          icon={props.icon}
          pointerIsCoarse={props.pointerIsCoarse}
          typingLine={props.typingLine}
          testID={`${at}-history-section`}
        />
      </View>

      {/* ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 8. See `styles.dialogOverlay`'s
          own docblock above. Guarded on whether either dialog is actually
          open, so a closed pair draws no backdrop at all — `ConfirmPanel`
          itself already returns `null` when `!open`, but the WRAPPER'S OWN
          `backgroundColor`/`zIndex` would otherwise sit over the whole
          panel regardless, catching presses meant for the content below
          it. */}
      {(props.deleteDialog.open || props.mergeDialog.open) &&
        ((): React.ReactNode => {
          const dialogs = (
            <>
              <DeleteTaskDialog {...props.deleteDialog} testID={props.deleteDialog.testID ?? `${at}-delete-dialog`} />
              <MergeDialog {...props.mergeDialog} testID={props.mergeDialog.testID ?? `${at}-merge-dialog`} />
            </>
          );

          // ⚠️ THE SCRIM IS THE FALLBACK, NOT THE DEFAULT — see
          // `TaskDetailViewProps.hoistDialog`. A frame that hoists draws its
          // own viewport backdrop, so drawing one here too would be the
          // inner overlay the reader reported.
          if (props.hoistDialog !== undefined) return props.hoistDialog(dialogs);

          return (
            <View style={styles.dialogOverlay} testID={`${at}-dialog-overlay`}>
              <View style={styles.dialogOverlayInner}>{dialogs}</View>
            </View>
          );
        })()}
    </View>
  );
}

/**
 * ⚠️ THE ASSIGNEE, ALONE — the property grid's own first row, and HALF of a
 * split this port had collapsed. `task-detail.blade.php:530-548` is one
 * single-value control under the label `__('app.assignee')`:
 *
 *     <label class="tasks-drawer-label" for="tasks-drawer-assignee">
 *     <span class="tasks-assign tasks-assign--wide" data-assign>
 *         <select id="tasks-drawer-assignee" …>
 *             <option value="">{{ __('app.unassigned') }}</option>
 *
 * and its write is `POST /items/{id}/assign` with `{ assigned_to }`
 * (`task-drawer.js:10041-10088`). The FOLLOWERS are a different control in a
 * different place — the head's own top row (`task-detail.blade.php:284-320`)
 * — with a different write, `POST /items/{id}/followers` (and
 * `/followers/remove`) carrying `{ admin_id }`, `task-drawer.js:10857-10900`.
 * A prior round drew both as one "People" row here: every face, a ✕ on the
 * followers, a "+" that added one, all under a heading reading "People".
 *
 * ⚠️ NO ✕ ON THE ASSIGNEE, EVER — `task-drawer.js:2629-2635` is explicit
 * about it: a cross drawn over the assignee's own chip would UNASSIGN, and
 * the service refuses to read "take this person off" as a request to leave
 * the task with nobody on it — `TaskService`'s assign act is a REPLACE, not
 * a toggle. So the chip draws a "change" trigger instead
 * (`onOpenAssigneePicker`, which offers every candidate AND "Unassigned"),
 * and when nobody is assigned at all the `unassignedLabel` text itself
 * becomes that same trigger — there is always exactly one way to reach the
 * assignee picker, never zero and never a reused ✕.
 */
function AssigneeRow(props: {
  /** The whole cast; this row draws only the one flagged `assignee`. */
  people: TaskDetailPerson[];
  unassignedLabel: string;
  reassignLabel: string;
  icon: (glyph: string) => React.ReactNode;
  /**
   * ⚠️ NOW A TOGGLE FOR AN INLINE POPOVER, NOT A DOOR ONTO A CENTRED MODAL.
   * The name and the container's own callback behind it are unchanged — this
   * still calls `people.onOpenAssigneePicker` on the way IN, and only on the
   * way in (`openInlinePicker`) — but what opens is a `PopoverField` under
   * this row rather than `AddPicker`'s overlay. It is the fifth and last of
   * this page's pickers to move; the other four (people, labels, boards,
   * dependencies) went in the popover fix pass.
   */
  onOpenAssigneePicker: () => void;
  /** Whether THIS row's popover is the one open — `TaskDetailView`'s own single `openPopover`, narrowed. */
  open: boolean;
  /**
   * ⚠️ THE SAME `pickerOptions` EVERY OTHER INLINE PICKER ON THIS PAGE
   * READS. `TaskSurface` keeps one list for all of them and only one popover
   * is ever open, so whichever door was pressed last owns it — the shape
   * `'people'`/`'labels'`/`'boardsAdd'`/`depends:*` already share. "Unassigned"
   * arrives FIRST from the container, not composed here: `task-drawer.js`'s
   * own `<select>` keeps it first, and `SubtaskAssignControl` (which has no
   * container list to take it from) is the one place this file builds it.
   */
  options: TaskDetailPickerOption[];
  loading: boolean;
  searchPlaceholder?: string;
  emptyLabel?: string;
  onPick: (option: TaskDetailPickerOption) => void;
  /**
   * ⚠️ Reassigning needs task-level edit rights, exactly as
   * `task-drawer.js:2638`'s own `canEdit` gates it in the vanilla. A reader
   * who may not edit sees the same face with nothing left to press — never a
   * control the service would 403, per this file's own note on
   * `accessibilityState.disabled` being inert here.
   */
  canEdit: boolean;
  testID: string;
}): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    person: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 3.2,
      paddingHorizontal: 6.4,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 700,
      color: tokens.ink,
    },
    change: {
      marginLeft: 2,
    },
    changeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 15,
      color: tokens.faint,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
  });

  const assignee = props.people.find((person) => person.assignee) ?? null;

  // A reader who may not reassign gets the same face and word with nothing to
  // press — no trigger, and so no popover to wrap it in either.
  if (!props.canEdit) {
    return (
      <View style={styles.row} testID={props.testID}>
        {assignee === null ? (
          <View style={styles.person} testID={`${props.testID}-empty`}>
            <Text style={styles.empty}>{props.unassignedLabel}</Text>
          </View>
        ) : (
          <View style={styles.person} testID={`${props.testID}-${assignee.id}`}>
            <Avatar initials={assignee.initials} avatar={assignee.avatar} size={20} />
            <Text style={styles.name}>{assignee.name}</Text>
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={styles.row} testID={props.testID}>
      {/* ⚠️ INLINE, UNDER THE ROW — not `AddPicker`'s centred overlay. The
          same `PopoverField`/`PopoverList` pair the other four "+" pickers
          and every board's section control already use, so this one inherits
          their ten-row cap, their search and their half of the stacking fix
          for free rather than growing a second list.
          ⚠️ THE TRIGGER IS THIS ROW'S OWN, WHICHEVER OF THE TWO IT IS —
          `AssigneeRow`'s docblock above: with nobody assigned the
          "Unassigned" word IS the trigger, and with somebody assigned it is
          the pencil beside their name, "never zero and never a reused ✕". */}
      <PopoverField
        trigger={
          assignee === null ? (
            <Pressable
              role="button"
              accessibilityLabel={props.reassignLabel}
              accessibilityState={{ expanded: props.open }}
              aria-haspopup="listbox"
              title={props.reassignLabel}
              onPress={props.onOpenAssigneePicker}
              style={styles.person}
              testID={`${props.testID}-empty`}
            >
              <Text style={styles.empty}>{props.unassignedLabel}</Text>
            </Pressable>
          ) : (
            <View style={styles.person} testID={`${props.testID}-${assignee.id}`}>
              <Avatar initials={assignee.initials} avatar={assignee.avatar} size={20} />
              <Text style={styles.name}>{assignee.name}</Text>
              {/* ⚠️ A "CHANGE" TRIGGER, NEVER A ✕ — see this function's own docblock. */}
              <Pressable
                role="button"
                accessibilityLabel={`${props.reassignLabel} ${assignee.name}`}
                accessibilityState={{ expanded: props.open }}
                aria-haspopup="listbox"
                title={props.reassignLabel}
                onPress={props.onOpenAssigneePicker}
                style={styles.change}
                testID={`${props.testID}-${assignee.id}-reassign`}
              >
                <Text style={styles.changeGlyph}>{props.icon('fas fa-pen')}</Text>
              </Pressable>
            </View>
          )
        }
        open={props.open}
        onToggle={props.onOpenAssigneePicker}
        testID={`${props.testID}-picker`}
      >
        <PopoverList
          // ⚠️ FACES, THE SAME ONES THE SUB-TASK ROWS' OWN ASSIGNEE MENU
          // DRAWS. `fillAssignMenu()` (`task-drawer.js:4434-4449`) puts a
          // disc in front of every name through `TasksAssignPick.discFor()`
          // — "assignee-pick.js owns what a person looks like; this asks it"
          // — and this list is the same people from the same endpoint. The
          // container supplies `face` per person; "Unassigned" carries none,
          // for `SubtaskAssignControl`'s own stated reason: it is not a
          // person.
          // ⚠️ AND `current` IS MARKED HERE, from the row this component
          // already knows the assignee of. `markSubtaskView()`'s rule
          // (`task-drawer.js:4257-4260`) — "A PICKER THAT DOES NOT SHOW
          // WHICH CHOICE IS IN FORCE IS A PICKER THAT LIES" — is what the
          // vanilla `<select>` got for free by being a select.
          options={props.options.map((option) => ({
            ...option,
            current:
              assignee === null
                ? String(option.id) === 'unassigned'
                : String(option.id) === String(assignee.id),
          }))}
          onPick={(id) => {
            const option = props.options.find((candidate) => String(candidate.id) === String(id));

            if (option !== undefined) props.onPick(option);

            // Closes — the same toggle-as-close every other picker on this
            // page uses after a pick: this list only ever renders while THIS
            // popover is open, so the flip always lands on closed.
            props.onOpenAssigneePicker();
          }}
          // ⚠️ THE TICK `fill()` APPENDS TO THE ROW IN FORCE —
          // `assignee-pick.js:278-284`, `'fas fa-check tasks-assign-mark'`.
          // The rows already carried `current` just above (and therefore
          // `accessibilityState.checked` and `PopoverList`'s own bold, which
          // is `fill()`'s OTHER mark — `.tasks-assign-item.is-on { font-
          // weight: 700 }`, `app.css:6298` — both kept), but vanilla's own
          // SECOND mark is this glyph, the identical one
          // `SubtaskAssignControl` already draws for the sub-task assignee
          // menu, and it was missing here.
          currentMark={props.icon('fas fa-check')}
          search={{
            placeholder: props.searchPlaceholder ?? '',
            loading: props.loading,
            emptyLabel: props.emptyLabel,
          }}
          testID={`${props.testID}-picker-options`}
        />
      </PopoverField>
    </View>
  );
}

/**
 * ⚠️ THE OTHER HALF OF THAT SPLIT — who is ON the task, inside the head's own
 * people popover. `task-detail.blade.php:300-320`'s `tasks-drawer-people-pop`
 * holds TWO lists, not one: `#tasks-drawer-people-list` — everybody already on
 * the task, each with the ✕ that takes them off — and
 * `#tasks-drawer-people-options`, the search matches to add. `PopoverList`
 * draws the second; this draws the first, so the ✕ that used to live on the
 * grid's merged People row survives the split rather than being lost with it.
 *
 * ⚠️ NO ✕ ON THE ASSIGNEE HERE EITHER — `renderPeople()`'s own rule
 * (`task-drawer.js:2629-2635`, quoted in `AssigneeRow` above): the assignee's
 * row draws the "OWNER" mark (`.tasks-drawer-people-mark`,
 * `app-drawer.css:614-621`) where a follower's draws
 * `.tasks-drawer-people-drop`.
 *
 * ⚠️ AND IT SITS ABOVE THE SEARCH, NOT BETWEEN IT AND THE OPTIONS. The
 * vanilla's order inside that popover is search → this list → options;
 * `PopoverList` owns its search box and its options as one unit (deliberately
 * — see `Popover.tsx`'s own `optionsScroll` docblock on why only the OPTIONS
 * scroll), so the two orders reachable without forking that component are
 * "list, search, options" and "search, options, list". The first keeps the
 * vanilla's list-before-options sequence and shows who is already on the task
 * the moment the popover opens; see this batch's report.
 */
function PeopleOnList(props: {
  people: TaskDetailPerson[];
  /** `app.js.assignee_short` — the word beside the assignee's own row, where a follower has a ✕. */
  assigneeShortLabel: string;
  icon: (glyph: string) => React.ReactNode;
  onRemove: (id: number) => void;
  /**
   * ⚠️ NOT THE SAME AS `mine` — the vanilla ALSO lets a follower remove
   * THEMSELVES without edit rights (`fillPeoplePop`'s own `canEdit || mine`).
   * `TaskDetailPerson` carries no flag saying which row is the viewer's own,
   * so that exception cannot be drawn honestly from here; hiding every
   * follower's ✕ for a non-editor is the safe direction to be wrong in.
   */
  canEdit: boolean;
  testID: string;
}): React.ReactElement | null {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    // `.tasks-drawer-people-row` (`app-drawer.css:569-585`): `display: flex;
    // align-items: center; gap: .45rem; min-height: 34px; padding: 0 .3rem;
    // border-radius: 8px; color: var(--ink-soft); font-size: .82rem;
    // font-weight: 600`.
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7.2,
      minHeight: 34,
      paddingHorizontal: 4.8,
      borderRadius: 8,
    },
    name: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      fontWeight: 600,
      color: tokens['ink-soft'],
    },
    // `.tasks-drawer-people-mark` (`app-drawer.css:614-621`).
    mark: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      fontWeight: 700,
      letterSpacing: 0.2176,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    // `.tasks-drawer-people-drop` (`app-drawer.css:623-640`): a 1.3rem disc,
    // `--faint` at rest, `--brick` on `--brick-tint` under the pointer.
    drop: {
      width: 20.8,
      height: 20.8,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10.4,
    },
    dropOn: {
      backgroundColor: tokens['brick-tint'],
    },
    dropGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens.faint,
    },
    // `.tasks-drawer-people-options > li:first-child` (`app-drawer.css:
    // 533-537`) — the hairline the vanilla draws where its own two lists
    // meet, worn here by the wrapper that ends before the search box.
    // `.tasks-drawer-people-list > li:first-child { margin-top: .35rem }`
    // (`:528`) is the 5.6 above the first row.
    rule: {
      marginTop: 5.6,
      marginBottom: 4.8,
      paddingBottom: 4.8,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
    },
    // ⚠️ IT SCROLLS, AND THE CAP IS THE VANILLA'S OWN.
    // `.tasks-drawer-people-list` (`app-drawer.css:516-523`) is
    // `max-height: 13rem; overflow-y: auto` — 208px, about six of this list's
    // own 34px rows. A workspace with forty people on a task would otherwise
    // push the search box and every candidate below the fold, which is the
    // same "endless list" the popover fix pass capped `PopoverList` for.
    scroll: {
      maxHeight: 208,
    },
  });

  if (props.people.length === 0) return null;

  return (
    <View style={styles.rule} testID={props.testID}>
      <ScrollView style={styles.scroll} testID={`${props.testID}-scroll`}>
        {props.people.map((person) => (
          <View style={styles.row} key={person.id} testID={`${props.testID}-${person.id}`}>
            {/* 1.4rem — `.tasks-drawer-people-row .tasks-person`
                (`app-drawer.css:594-602`), smaller than the 1.55rem the head's
                own stack wears. */}
            <Avatar initials={person.initials} avatar={person.avatar} size={22.4} />
            <Text style={styles.name} numberOfLines={1}>
              {person.name}
            </Text>

            {person.assignee ? (
              <Text style={styles.mark}>{props.assigneeShortLabel}</Text>
            ) : (
              props.canEdit && (
                <Pressable
                  role="button"
                  accessibilityLabel={person.removeLabel}
                  title={person.removeLabel}
                  onPress={() => props.onRemove(person.id)}
                  style={({ hovered, focused }) => (hovered || focused ? [styles.drop, styles.dropOn] : styles.drop)}
                  testID={`${props.testID}-${person.id}-remove`}
                >
                  {/* ⚠️ THE GLYPH KEEPS `--faint` UNDER THE POINTER, where the
                      vanilla turns it `--brick` (`app-drawer.css:637`). Only the
                      `--brick-tint` ground follows the hover: this file styles a
                      `Pressable` through its own `style` callback and never
                      through a function CHILD — a pattern nothing in
                      `resources/js/ui/` uses — so a nested `Text` cannot see the
                      hover state without introducing one. Reported rather than
                      silently dropped. */}
                  <Text style={styles.dropGlyph}>{props.icon('fas fa-xmark')}</Text>
                </Pressable>
              )
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * ⚠️ FIX BATCH V4 — NEW. "Who can see this task" — the eye's own popover,
 * `task-detail.blade.php:356-419`'s own `tasks-drawer-access-pop`. Fetched
 * fresh every open (`props.access.status`); this file draws whatever state
 * the container hands it and starts no timer, no fetch, nothing of its own —
 * Tier A has no `fetch` at all (this file's own top docblock).
 */
export function AccessPanel(props: {
  access: TaskDetailAccessProps;
  icon: (glyph: string) => React.ReactNode;
  testID: string;
  /**
   * ⚠️ NEW, PHONE ONLY. The desktop/web eye never passes this — this panel
   * is THEIR anchored popover (`styles.popover`'s own `position: 'absolute';
   * top: '100%'`), and leaving it `undefined` keeps that pixel-for-pixel.
   * The phone's own `AccessSheet.tsx` hosts this same component as a routed
   * `formSheet` instead of a popover next to a trigger row — full width,
   * static flow, no anchor to be `absolute` against — and passes `true`.
   */
  sheet?: boolean;
}): React.ReactElement {
  const tokens = useTokens();
  const access = props.access;
  /**
   * ⚠️ WHICH ROWS ARE UNFOLDED, AND IT IS LOCAL STATE ON PURPOSE. Vanilla
   * keeps it on the row itself (`who.hidden` and the head's own
   * `aria-expanded`, toggled in place) — nothing about it survives the
   * popover closing, and nothing outside this panel has an opinion about it.
   * Every row starts shut, as `accessSpaceRow()` builds them.
   *
   * ⚠️ A NEW `Set` PER TOGGLE, never a mutation of the one in state: React
   * compares by identity, and a mutated Set is the same object.
   */
  const [openSpaces, setOpenSpaces] = useState<Set<number>>(() => new Set());

  const styles = StyleSheet.create({
    popover: {
      // ⚠️ `sheet` SWAPS THE POSITIONING, AND DROPS THE POPOVER'S OWN
      // FRAME — a `formSheet` already draws a ground and an edge of its
      // own, so this panel's border/radius/shadow would double it, and its
      // own background must stay TRANSPARENT so the native sheet's own
      // themed ground shows through (the phone's `AccessSheet.tsx` gives
      // that ground its colour) rather than this panel painting a second,
      // separately-toned rectangle over it. Padding is wider too — the
      // popover's `10` is a tight anchor-menu inset, not the phone's own
      // sheet content margin (`space.lg`, 16, the same figure `WhenSheet`
      // and `MergeSheet`'s hosts use).
      ...(props.sheet
        ? { width: '100%' as const, backgroundColor: 'transparent', padding: 16 }
        : {
          position: 'absolute' as const, top: '100%' as const, right: 0, marginTop: 4, width: 280, zIndex: 30,
          borderWidth: 1,
          borderStyle: 'solid' as const,
          borderColor: tokens.line,
          borderRadius: 10,
          shadowColor: tokens['shade-deep'],
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: 0.18,
          shadowRadius: 18,
          backgroundColor: tokens.surface,
          padding: 10,
        }),
      gap: 8,
    },
    title: {
      fontFamily: tokens['font-sans'],
      // A sheet's title is a screen heading, not a popover's caption —
      // `SheetHeader.tsx`'s own `text.heading` is the phone's sheet-title
      // size (19px); this Tier A file has no access to that native scale,
      // so the popover's own `13.12` is bumped to the nearest step this
      // file's scale already uses elsewhere (`MergeDialog`'s own `title` is
      // 15) rather than doubling as a caption over a full sheet.
      fontSize: props.sheet ? 17 : 13.12,
      fontWeight: props.sheet ? 700 : 800,
      color: tokens.ink,
    },
    // `.tasks-drawer-access-head` (`app-drawer.css:4281-4300`): a full-width
    // button, `.45rem` gap, 34px tall, `0 .3rem`, radius 8, `--ink-soft` at
    // `.82rem`, on `--surface-2` under the pointer.
    spaceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7.2,
      width: '100%',
      // A sheet row is a touch target, not a hover row — 44pt, the
      // platform's own minimum, over the popover's 34px.
      minHeight: props.sheet ? 44 : 34,
      paddingHorizontal: 4.8,
      borderRadius: 8,
    },
    spaceRowOn: {
      backgroundColor: tokens['surface-2'],
    },
    // `.tasks-drawer-access-caret` (`:4304-4314`) — `.6rem` wide, `.62rem`
    // tall, `--faint`, and TURNED rather than swapped when the row opens, so
    // "the row does not reflow by a pixel as it opens".
    caret: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 'auto',
      width: 9.6,
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      color: tokens.faint,
    },
    // ⚠️ THE OPEN STATE SWAPS THE GLYPH, WHERE VANILLA TURNS THE SAME ONE.
    // `.tasks-drawer-access-caret` rotates 90°, *"turned rather than swapped,
    // so the row does not reflow by a pixel as it opens"* — `@piju/ui`'s
    // `StyleSheet.create` has no `transform` on its allow-list
    // (`packages/ui/style.ts`), so the glyph changes instead. The reflow that
    // comment guards against cannot happen here anyway: `caret` above pins the
    // column at `.6rem` whichever mark is in it.
    // `.tasks-board-dot` (`app-drawer.css:4021-4027`) — `.5rem`, `--faint`
    // unless the space names a colour.
    dot: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 'auto',
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    // `.tasks-drawer-access-name` (`:4316-4322`): takes the row, truncates.
    spaceName: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 'auto',
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens['ink-soft'],
    },
    // `.tasks-drawer-access-mark` (`:4326-4333`) — a WORD, not a pill. The
    // bordered chip this drew before is nothing the vanilla has: the border,
    // the radius and the ground all came from here, and beside the real pill
    // (the count) two chips on one row read as two counts.
    homeBadge: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      lineHeight: 15.84,
      fontWeight: 700,
      letterSpacing: 0.2112,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    // `.tasks-drawer-access-count` (`:4337-4347`) — *"A pill, so the number
    // does not read as part of the space's name."* The bare `--muted` text
    // this drew before was that.
    count: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 'auto',
      minWidth: 21.6,
      paddingHorizontal: 5.6,
      paddingVertical: 0.8,
      borderRadius: 999,
      backgroundColor: tokens['surface-2'],
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: 700,
      textAlign: 'center',
      color: tokens.muted,
    },
    // `.tasks-drawer-access-readers` (`:4351-4359`) — *"Indented to the
    // caret's width plus its gap, so the faces start under the"* name, and
    // its rows are `.tasks-drawer-people-row` at 30px rather than 34.
    readers: {
      paddingLeft: 16.8,
      marginBottom: 4,
    },
    readerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7.2,
      minHeight: 30,
      paddingHorizontal: 4.8,
    },
    readerName: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 'auto',
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      fontWeight: 600,
      color: tokens['ink-soft'],
    },
    state: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.muted,
    },
    note: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 16,
      color: tokens.faint,
    },
    foot: {
      flexDirection: 'row',
      // Sheet only: es/it's longer button labels overflow the popover's
      // fixed 280px width — never seen there, so wrapping stays sheet-only.
      ...(props.sheet ? { flexWrap: 'wrap' as const } : {}),
      gap: 8,
      marginTop: 2,
    },
    // Sheet only: an evenly split row (wrapping, per `foot` above, still
    // covers es/it's longer labels) rather than the popover's own
    // content-hugging buttons — full width is the phone's own sheet-button
    // convention (`WhenSheet`'s `SheetHeader`, `MergeDialog`'s `actions`).
    footButton: {
      flexGrow: 1,
      flexBasis: 120,
    },
  });

  return (
    <View
      style={styles.popover}
      // ⚠️ THE PANEL ONLY — this component IS the popover and is rendered
      // only while open, so it carries both markers itself; the eye that
      // opens it wears `data-popover-open` of its own a few sections up (it
      // is a SIBLING here, not a child, so there is no one wrap to mark).
      // See `Popover.tsx`'s top docblock.
      dataSet={{ popoverOpen: '', popoverPanel: '' }}
      testID={props.testID}
      role="dialog"
      accessibilityLabel={access.titleLabel}
    >
      <Text style={styles.title}>{access.titleLabel}</Text>

      {access.status === 'loading' && (
        <Text style={styles.state} testID={`${props.testID}-loading`}>
          {access.loadingLabel}
        </Text>
      )}

      {access.status === 'failed' && (
        <Text style={styles.state} testID={`${props.testID}-failed`}>
          {access.failedLabel}
        </Text>
      )}

      {access.status === 'ready' && access.spaces.length === 0 && (
        <Text style={styles.state} testID={`${props.testID}-empty`}>
          {access.emptyLabel}
        </Text>
      )}

      {/* ⚠️ EACH ROW OPENS — `task-detail.blade.php:376-377`'s own comment on
          the list it is describing: "One row per space, each opening to name
          the people who can read through it." This drew flat, dead rows: the
          count said how many could read and nothing said WHO, which is the
          question the panel is titled after. `accessSpaceRow()`
          (`task-drawer.js:3031-3117`) is the shape — caret, colour dot, name,
          the home word, the count pill, and the readers beneath. */}
      {access.status === 'ready' &&
        access.spaces.map((space) => {
          const open = openSpaces.has(space.id);

          return (
            <View key={space.id} testID={`${props.testID}-space-${space.id}`}>
              <Pressable
                role="button"
                accessibilityState={{ expanded: open }}
                // ⚠️ THE NUMBER NEEDS A NOUN — `accessSpaceRow()`'s own
                // three-part label, built there from the same three facts:
                // the name, the home word when it applies, and the count as a
                // sentence rather than a shape.
                accessibilityLabel={[space.name, space.isHome ? access.homeBadgeLabel : '', space.memberCountLabel]
                  .filter((part) => part !== '')
                  .join(', ')}
                onPress={() =>
                  setOpenSpaces((was) => {
                    const next = new Set(was);

                    if (next.has(space.id)) next.delete(space.id);
                    else next.add(space.id);

                    return next;
                  })
                }
                style={({ hovered, focused }) =>
                  hovered || focused ? [styles.spaceRow, styles.spaceRowOn] : styles.spaceRow
                }
                testID={`${props.testID}-space-${space.id}-head`}
              >
                <Text style={styles.caret} aria-hidden>
                  {props.icon(open ? 'fas fa-chevron-down' : 'fas fa-chevron-right')}
                </Text>
                <View
                  style={space.color === null ? [styles.dot, { backgroundColor: tokens.faint }] : [styles.dot, { backgroundColor: space.color }]}
                />
                <Text style={styles.spaceName} numberOfLines={1}>
                  {space.name}
                </Text>
                {space.isHome && (
                  <Text style={styles.homeBadge} testID={`${props.testID}-space-${space.id}-home`}>
                    {access.homeBadgeLabel}
                  </Text>
                )}
                {/* The pill is the bare number — the worded count is the
                    row's accessible name above, never both out loud. */}
                <Text style={styles.count} aria-hidden>
                  {String(space.readerCount)}
                </Text>
              </Pressable>

              {open && (
                <View style={styles.readers} role="list" testID={`${props.testID}-space-${space.id}-readers`}>
                  {space.readers.map((person) => (
                    <View
                      key={person.id}
                      style={styles.readerRow}
                      testID={`${props.testID}-space-${space.id}-reader-${person.id}`}
                    >
                      {/* 1.4rem — `.tasks-drawer-people-row .tasks-person`
                          (`app-drawer.css:594-602`), the size every other
                          face in a drawer list wears. */}
                      <Avatar initials={person.initials} avatar={person.avatar} size={22.4} />
                      <Text style={styles.readerName} numberOfLines={1}>
                        {person.name}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          );
        })}

      {/* ⚠️ ALWAYS DRAWN, not only when something IS hidden —
          `task-detail.blade.php:382-390`'s own comment: a caveat shown only
          when there is something to hide is itself the disclosure it was
          avoiding. */}
      <Text style={styles.note}>{access.noteLabel}</Text>

      {/* ⚠️ BOTH BUTTONS CARRY THEIR GLYPH — `task-detail.blade.php:393-412`
          draws `fas fa-link` and `fas fa-plus` inside them, and `Button` has
          taken an `icon` since it was written; these two simply never passed
          one. */}
      <View style={styles.foot}>
        <View style={props.sheet ? styles.footButton : undefined}>
          <Button
            label={access.copyLabel}
            tone="ghost"
            icon={props.icon('fas fa-link')}
            onPress={access.onCopyLink}
            testID={`${props.testID}-copy`}
          />
        </View>
        {access.addLabel !== null && (
          <View style={props.sheet ? styles.footButton : undefined}>
            <Button
              label={access.addLabel}
              tone="ghost"
              icon={props.icon('fas fa-plus')}
              onPress={access.onAdd}
              testID={`${props.testID}-add`}
            />
          </View>
        )}
      </View>
    </View>
  );
}

/**
 * The "add to space" picker's rows, bucketed under one heading per team.
 *
 * ⚠️ `SpacesScreen::groupByTeam()` (`:683-725`) IS THE RULE, AND IT IS NOT
 * "each space's first team". Read off that method, in its order:
 *  1. a space with no team grant at all goes in a LOOSE pile;
 *  2. a space with grants is appended to the bucket of EVERY team that grants
 *     it — one space, several rows, deliberately (`foreach ($grants as
 *     $grant)`, `:697`);
 *  3. the buckets sort by team NAME, case-insensitively (`strcasecmp`,
 *     `:711`);
 *  4. the loose pile, if it has anything in it, is appended LAST under
 *     `__('app.no_team')` (`:715-723`).
 *
 * ⚠️ NO WORKSPACE TIE-BREAK AND NO WORKSPACE SUFFIX, which is the one place
 * this deliberately stops short of `groupByTeam()`. That method sorts equal
 * names by workspace and puts the workspace on the heading because `/spaces`
 * spans every workspace the reader is in; this list is ONE workspace by
 * construction — `TaskController::spaceOptions()` filters on the task's own
 * `tenant_id` (`:1969`) and says so at `:2015-2019`: "the suffix would be the
 * same word on every heading."
 *
 * ⚠️ THE SPACES' OWN ORDER INSIDE A BUCKET IS THE SERVER'S. `spaceOptions()`
 * asks for `orderBy('name')` (`:1976`) and this walks `options` in order, so
 * a bucket comes out alphabetical without this function sorting anything but
 * the buckets themselves.
 *
 * @param options The picker's rows, each carrying `teams` from the wire.
 * @param noTeamLabel `app.js.no_team`, composed by the container.
 */
function groupSpacesByTeam(options: TaskDetailPickerOption[], noTeamLabel: string): PopoverListOption[] {
  const buckets = new Map<number, { title: string; rows: TaskDetailPickerOption[] }>();
  const loose: TaskDetailPickerOption[] = [];

  for (const option of options) {
    // ⚠️ `undefined` AND `[]` BOTH FALL LOOSE. A row that never carried teams
    // is not a row this function can place, and dropping it would take a
    // space out of a picker whose whole job is offering it.
    const teams = option.teams ?? [];

    if (teams.length === 0) {
      loose.push(option);
      continue;
    }

    for (const team of teams) {
      const bucket = buckets.get(team.id) ?? { title: team.name, rows: [] };

      bucket.rows.push(option);
      buckets.set(team.id, bucket);
    }
  }

  const ordered = [...buckets.entries()].sort(([, a], [, b]) =>
    // `strcasecmp` (`SpacesScreen.php:711`), which compares the lower-cased
    // bytes — `localeCompare` with `sensitivity: 'base'` is the closest thing
    // that also does the right thing for the accented names this product
    // takes.
    a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
  );

  const rows: PopoverListOption[] = [];

  for (const [teamId, bucket] of ordered) {
    for (const option of bucket.rows) {
      rows.push({ ...option, group: { key: String(teamId), title: bucket.title } });
    }
  }

  // `:715` — only when there is something in it. An empty pile draws no
  // heading, exactly as `if ($loose !== [])` says.
  for (const option of loose) {
    rows.push({ ...option, group: { key: 'none', title: noTeamLabel } });
  }

  return rows;
}

/**
 * Same-tenant boards by team, then transfer destinations by workspace → team.
 *
 * ⚠️ TRANSFER ROWS ARE NEVER TEAM-BANDED ACROSS WORKSPACES. Team ids are
 * per-tenant; feeding every company board into {@see groupSpacesByTeam} would
 * merge ALI's "Engineering" with RIPA's under one heading and dump every
 * unteamed board into one shared "Not tied to a team" — which is the shape
 * this picker must not draw. Workspace first, team second.
 *
 * ⚠️ PopoverList HAS ONE HEADING LEVEL. Several companies therefore get a
 * composite title ("ALI — Engineering"); one company keeps ordinary team
 * titles (the task is leaving My tasks into that one company).
 *
 * ⚠️ AND TRANSFER COMES AFTER. A board already in this workspace is a link;
 * a board in another is a one-way door — draw the cheap act first.
 */
function groupBoardAddOptions(
  options: TaskDetailPickerOption[],
  noTeamLabel: string,
  joinWorkspaceLabel: string
): PopoverListOption[] {
  const linkable = options.filter((option) => option.transfer !== true);
  const transfers = options.filter((option) => option.transfer === true);

  const rows = groupSpacesByTeam(linkable, noTeamLabel);

  if (transfers.length === 0) {
    return rows;
  }

  // Bucket by workspace first so each company appears once, contiguous —
  // the server ships transfers ordered by board name globally, which would
  // otherwise interleave ALI / RIPA headings on every other row.
  const byWorkspace = new Map<
    string,
    { id: number | null; name: string; boards: TaskDetailPickerOption[] }
  >();

  for (const option of transfers) {
    const id = option.workspaceId ?? null;
    const key = id === null ? '' : String(id);
    const bucket = byWorkspace.get(key) ?? {
      id,
      name: option.workspace || joinWorkspaceLabel,
      boards: [],
    };

    bucket.boards.push(option);
    byWorkspace.set(key, bucket);
  }

  const workspaces = [...byWorkspace.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
  const severalCompanies = workspaces.length > 1;

  for (const workspace of workspaces) {
    // Team banding scoped to THIS workspace only — team ids never cross
    // the tenant boundary above.
    const teamed = groupSpacesByTeam(
      workspace.boards.map((board) => ({ ...board, teams: board.teams ?? [] })),
      noTeamLabel
    );

    for (const row of teamed) {
      const teamTitle = row.group?.title ?? noTeamLabel;
      const teamKey = row.group?.key ?? 'none';
      // One company and every board is unteamed: say "Join workspace"
      // rather than "Not tied to a team" — there is no team story to tell.
      const allUntied = workspace.boards.every((board) => (board.teams ?? []).length === 0);

      rows.push({
        ...row,
        hint: undefined,
        group: {
          key: `transfer:${workspace.id ?? 'x'}:${teamKey}`,
          title: severalCompanies
            ? `${workspace.name} — ${teamTitle}`
            : allUntied
              ? joinWorkspaceLabel
              : teamTitle,
        },
      });
    }
  }

  return rows;
}

/**
 * §6 — every board this task also sits on, plus an add trigger (`onAdd` —
 * the search across every board is the container's, matching
 * `DependencyList`'s own "an add callback, not a search picker" precedent).
 *
 * ⚠️ FIX BATCH V5 — `board.canEdit` NOW GATES SOMETHING. The FIXER ROUND
 * note kept on the "make home"/✕ branch below used to end "this batch does
 * not draw a per-board section picker at all" — true when it was written,
 * not true any more: the section control a few lines down IS
 * `boardSectionControl()` (`task-drawer.js:4136-4202`), and `board.canEdit`
 * is its own gate, same as the vanilla's `!board.can_edit`. It still gates
 * NOTHING else in this function — "make home" and "remove" read
 * `viewerCanEdit` (the TASK's own right) alone, unchanged.
 */
function BoardsRow(
  props: TaskDetailBoardsProps & {
    /**
     * ⚠️ FIXER ROUND (BATCH F3a) — `task.viewer_can_edit` ALONE, NEVER
     * `board.canEdit` ADDED IN. `task-drawer.js:4111`'s own `boardRow()`
     * gates "make home" and "remove" on the TASK's edit right alone;
     * `board.can_edit` (this row's own `canEdit`) is a DIFFERENT fact —
     * whether THIS reader may move the task between THAT board's own
     * columns (`boardSectionControl()`, `task-drawer.js:4153`), drawn
     * below. A PRIOR ROUND ANDed the two here, which reads as tightening
     * the gate but actually only NARROWS it below the vanilla's own rule —
     * `TaskDetailView.test.tsx:625`/`:742` pinned that regression as
     * correct until a later round rewrote them. `board.canEdit` gates
     * nothing in THIS function beyond the section control; only
     * `viewerCanEdit` (below) governs "make home"/"remove".
     */
    viewerCanEdit: boolean;
    icon: (glyph: string) => React.ReactNode;
    /** `TaskDetailGlyphs.chevron` — the section picker's own, the same glyph the deleted top-level picker used to borrow directly from `props.glyphs`. */
    chevron: React.ReactNode;
    /**
     * ⚠️ LOCAL TO `TaskDetailView`, NOT PART OF THE FROZEN CONTRACT. Which
     * board's section popover is open, narrowed from that component's own
     * single `openPopover` (keyed `` `section:${board.id}` ``) — never a
     * field on `TaskDetailBoardsProps` itself, the same way `viewerCanEdit`/
     * `icon`/`testID` already are not.
     */
    openSectionBoardId: number | null;
    onToggleSection: (boardId: number) => void;
    /**
     * ⚠️ NEW, LOCAL TO `TaskDetailView` — same idiom as `openSectionBoardId`
     * above, for the ONE "add to space" popover this row's own trailing "+"
     * opens (not per-board, so a plain boolean rather than a keyed id).
     */
    addPopoverOpen: boolean;
    testID: string;
  }
): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 3.2,
      paddingHorizontal: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      // See this file's own top docblock — the stacking-context hazard
      // shows up a SECOND time here: every chip in this wrapped row is its
      // own context, so a later chip paints over an earlier chip's open
      // popover unless the open one is lifted above its siblings.
      position: 'relative',
      zIndex: 0,
    },
    chipAbove: {
      zIndex: 30,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens['ink-soft'],
    },
    // ⚠️ FIX BATCH V6. `.tasks-board-row.is-home > .tasks-board-name {
    // font-weight: 700; }` (`app-drawer.css:4047`) — the home board's own
    // weight, ported verbatim rather than the standing text badge this
    // replaces. `700` the number, matching this file's own
    // `fontWeight: 700` convention (see `BoardsRow`'s docblock above on
    // stacking, or `home`'s old neighbour this replaces) rather than the
    // string `'700'`.
    nameHome: {
      fontWeight: 700,
    },
    /**
     * ⚠️ THE SPACER `boardSectionControl()` DRAWS WHEN THERE IS NO PICKER —
     * `task-drawer.js:4142-4150`, verbatim: "A placeholder rather than
     * nothing, so the row's buttons line up with the rows that do carry a
     * picker." It is a `<span class="tasks-board-section is-empty">`, so it
     * wears BOTH rules.
     *
     * ⚠️ ZERO WIDTH, NOT 9rem — AND THAT IS THE CASCADE, NOT A CHOICE.
     * `.tasks-board-section` sets `width: 9rem` (`app-drawer.css:4051`), but
     * this panel's own `.tasks-drawer-props .tasks-board-section { width:
     * auto; }` (`app-drawer.css:1195`) is a step more specific — (0,2,0)
     * against (0,1,0) — and the boards list is inside that block on both
     * surfaces (`task-detail.blade.php:524` opens `.tasks-drawer-props`, and
     * the list at `:584-592` sits in it). `boardSectionControl()` is the ONLY
     * producer of this class anywhere in the tree, so the 9rem never applies
     * to anything: an empty span at `width: auto` computes to 0. Porting the
     * 9rem instead would push a section-less row's house and ✕ 144px right of
     * where vanilla puts them — a worse defect than the one this fixes.
     *
     * ⚠️ WHAT IT ACTUALLY BUYS, THEN, IS THE ROW'S GAP. `.tasks-board-row` is
     * `display: flex; gap: .4rem` (`app-drawer.css:4013-4018`), so a row that
     * draws the placeholder gets one more gap between the name and the first
     * button than a row that draws nothing — which is the difference the
     * misalignment was. React's chip carries `gap: 6` above; an empty View is
     * one more flex item in it and picks the same gap up for free.
     *
     * ⚠️ `height: 1` IS VANILLA'S OWN (`app-drawer.css:4058`) and is inert
     * under `alignItems: 'center'` — carried because it is what the rule says,
     * not because it does anything here.
     *
     * ⚠️ THE THREE LONGHANDS FOR `flex: 0 0 auto` (`app-drawer.css:4050`).
     * react-native-web writes `flex: 0` as `0 1 0%`; see `Popover.tsx`'s own
     * `value` docblock for the field this shorthand drew at zero width.
     */
    sectionGap: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 'auto',
      width: 0,
      height: 1,
    },
    // The per-board section picker's read-only twin —
    // `boardSectionControl()`'s own `!board.can_edit` branch — a plain
    // word, the same convention Priority and Kind already follow for a
    // reader who may not change a value.
    sectionReadOnly: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens['ink-soft'],
    },
    star: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 15,
    },
    remove: {
      marginLeft: 2,
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 15,
      color: tokens.faint,
    },
    add: {
      width: 26,
      height: 26,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 13,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    // ⚠️ NEW — the inline "add to space" popover's own ticked question,
    // `task-detail.blade.php:642-646`'s `tasks-boards-subtasks` row.
    includeSubtasks: {
      marginTop: 4,
      paddingTop: 4,
      borderTopWidth: 1,
      borderTopStyle: 'solid',
      borderTopColor: tokens.line,
    },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      {props.memberships.map((board) => {
        const sectionOpen = props.openSectionBoardId === board.id;
        // ⚠️ FIX BATCH V5 — ITEM 2. `boardSectionControl()`'s own three
        // answers (`task-drawer.js:4136-4202`), read in this order:
        //  1. no picker at all for a sub-task, or a board with no columns;
        //  2. a plain word for a reader who may not move the task on THIS
        //     board (`board.canEdit` — a fact about the board, not the
        //     task);
        //  3. otherwise, the picker itself.
        const sectionHidden = props.isSubtask || board.sections.length === 0;
        const currentSectionName =
          board.sections.find((section) => section.id === board.sectionId)?.name ?? props.sectionNoneLabel;

        return (
          <View
            style={[styles.chip, sectionOpen && styles.chipAbove]}
            key={board.id}
            testID={`${props.testID}-${board.id}`}
          >
            {board.color !== null && <View style={[styles.dot, { backgroundColor: board.color }]} />}
            {/* ⚠️ FIX BATCH V6. BOLD, NOT A BADGE, FOR THE HOME BOARD —
                see the docblock a few lines down where the badge used to
                sit. `title` is this file's own established tooltip
                convention (`Pressable`'s `title={props.homeLabel}` a few
                lines below) applied to a plain `Text` for the first time —
                vanilla's own `name.title = t('board_home')`
                (`task-drawer.js:4102-4104`). */}
            <Text
              style={[styles.name, board.isHome && styles.nameHome]}
              title={board.isHome ? props.homeBadgeLabel : undefined}
              testID={`${props.testID}-${board.id}-name`}
            >
              {board.name}
            </Text>

            {/* ⚠️ A PLACEHOLDER, NOT NOTHING — `boardSectionControl()`'s own
                first answer (`task-drawer.js:4142-4150`). The port used to
                render this branch as `{!sectionHidden && …}` and drew no node
                at all, so a board with no columns (and every row of a
                sub-task) lost the flex slot the picker occupies and its
                buttons sat one gap left of the rows that keep one. Its own
                `testID` — never the picker's `-section`, which
                `TaskDetailView.test.tsx:774`/`:781` read as "there is no
                picker here" and which must stay absent. */}
            {sectionHidden && <View style={styles.sectionGap} testID={`${props.testID}-${board.id}-section-gap`} />}

            {!sectionHidden &&
              (board.canEdit ? (
                <PopoverField
                  label={props.sectionLabel}
                  value={currentSectionName}
                  open={sectionOpen}
                  onToggle={() => props.onToggleSection(board.id)}
                  chevron={props.chevron}
                  compact
                  testID={`${props.testID}-${board.id}-section`}
                >
                  <PopoverList
                    options={[
                      { id: 'none', label: props.sectionNoneLabel, current: board.sectionId === null },
                      ...board.sections.map((section) => ({
                        id: section.id,
                        label: section.name,
                        current: section.id === board.sectionId,
                      })),
                      // ⚠️ A SECTION THE LIST DOES NOT HOLD STILL GETS AN
                      // OPTION — `boardSectionControl()`'s own comment,
                      // `task-drawer.js:4185-4196`: "a task that is in a
                      // column would have been shown as being in none, with
                      // nothing saying so." Disabled: it is not a place
                      // this picker can send anything, only what the task
                      // already says about itself.
                      ...(board.sectionId !== null &&
                      !board.sections.some((section) => section.id === board.sectionId)
                        ? [{ id: board.sectionId, label: props.sectionUnknownLabel, current: true, disabled: true }]
                        : []),
                    ]}
                    onPick={(id) => {
                      props.onPickSection(board.id, id === 'none' ? null : (id as number));
                      // Closes — mirrors the deleted top-level picker's own
                      // `setOpenPopover(null)` after a pick. Safe as a
                      // toggle rather than a separate explicit-close prop:
                      // `PopoverList` only ever renders while THIS board's
                      // own popover is open, so the flip always lands on
                      // closed.
                      props.onToggleSection(board.id);
                    }}
                    // ⚠️ POPOVER FIX PASS — NEW. A board's own columns are as
                    // unbounded as anything else on this page — reuses
                    // `pickerSearchPlaceholder` (already threaded for the
                    // "add to space" picker below) rather than a second,
                    // identical field: both are the same generic "Search"
                    // word over a list of this task's own options.
                    search={props.pickerSearchPlaceholder === undefined ? undefined : { placeholder: props.pickerSearchPlaceholder }}
                    testID={`${props.testID}-${board.id}-section-options`}
                  />
                </PopoverField>
              ) : (
                <Text style={styles.sectionReadOnly} testID={`${props.testID}-${board.id}-section`}>
                  {currentSectionName}
                </Text>
              ))}

            {/* ⚠️ FIX BATCH V6. NO VISIBLE TEXT BADGE FOR THE HOME BOARD —
                `boardRow()` (`task-drawer.js:4083-4102`) adds only a CSS
                class (`row.classList.add('is-home')`) whose entire visual
                effect is `.tasks-board-row.is-home > .tasks-board-name {
                font-weight: 700; }` (`app-drawer.css:4047`) — the space
                NAME itself renders bold, plus a hover tooltip
                (`name.title = t('board_home')`) for anyone who wants the
                word. The always-visible `homeBadgeLabel` text this used to
                draw here was a standing badge vanilla never had; see
                `styles.name`/`styles.nameHome` above where the bold weight
                now lives, and that Text's own `title` for the tooltip twin.
                `homeBadgeLabel` stays a live prop — the ACCESS PANEL's own,
                different, home badge (`:2137-2139` above) still draws it. */}
            {!board.isHome && (
              // ⚠️ FIXER ROUND — DEFECT 3. `board.canEdit` DROPPED. The
              // docblock above this function already stated the rule
              // correctly; the code did not follow it. `task-drawer.js:4107`'s
              // own `boardRow()` gates "make home" and "remove" on
              // `task.viewer_can_edit` ALONE — `board.can_edit` governs only
              // the section control above, never this button.
              props.viewerCanEdit && (
                <Pressable
                  role="button"
                  accessibilityLabel={`${props.homeLabel} ${board.name}`}
                  // ⚠️ UIkit's TOOLTIP, NOT `title` — `boardButton()`'s own
                  // `button.setAttribute('uk-tooltip', label)`
                  // (`task-drawer.js:4242`), which draws BOTH of this row's
                  // icon-only buttons, and whose comment at `:4233-4237` is
                  // the rule: "Every other icon-only control in this product
                  // wears `uk-tooltip` … Two kinds of tooltip on one page
                  // reads as two kinds of control." The `aria-label` STAYS,
                  // for `:4241`'s own reason — "the tooltip is a `title`-less
                  // div a screen reader is not given."
                  dataSet={{ tip: props.homeLabel }}
                  onPress={() => props.onSetHome(board.id)}
                  testID={`${props.testID}-${board.id}-home`}
                >
                  {/* ⚠️ FIX BATCH V5. `fas fa-house`, NOT `far fa-star` —
                      `boardRow()`'s own `boardButton('fa-house', ...)`
                      (`task-drawer.js:4113-4118`), prefixed `fas` by that
                      helper's own `mark.className = 'fas ' + icon`
                      (`:4248`). */}
                  <Text style={styles.star}>{props.icon('fas fa-house')}</Text>
                </Pressable>
              )
            )}

            {/* ⚠️ FIXER ROUND — DEFECT 4. `boardRow()` (`task-drawer.js:4107`)
                carries two guards the port had dropped: `!board.is_home` (the
                home board already draws no Remove — see the ternary above,
                which the ✕ must match) and `total > 1` (a task always needs at
                least one board — `TaskSpaceLinkService::aTaskNeedsABoard()`,
                app/Services/TaskSpaceLinkService.php:315/318 — so the LAST
                membership refuses the write every time). Without both, ✕ on
                the home chip or on a single-board task was a control that
                could only fail. */}
            {props.viewerCanEdit && !board.isHome && props.memberships.length > 1 && (
              <Pressable
                role="button"
                accessibilityLabel={`${props.removeLabel} ${board.name}`}
                // The other button `boardButton()` draws — same
                // `uk-tooltip`, same `:4242`. See the house above.
                dataSet={{ tip: props.removeLabel }}
                onPress={() => props.onRemove(board.id)}
                style={styles.remove}
                testID={`${props.testID}-${board.id}-remove`}
              >
                <Text style={styles.glyph}>{props.icon('fas fa-xmark')}</Text>
              </Pressable>
            )}
          </View>
        );
      })}

      {/* ⚠️ NOW INLINE — `task-detail.blade.php:600-660`'s own
          `tasks-drawer-board-add-button`/`tasks-boards-pop`. ⚠️ NO
          TOOLTIP, though every other icon-only control on this row carries
          one — vanilla's own rule, stated in full at that button:
          "a tooltip, unless the control opens something under itself";
          `accessibilityLabel` still names it. */}
      {props.viewerCanEdit && (
        <PopoverField
          trigger={
            <Pressable
              role="button"
              accessibilityLabel={props.addLabel}
              accessibilityState={{ expanded: props.addPopoverOpen }}
              aria-haspopup="true"
              onPress={props.onAdd}
              style={styles.add}
              testID={`${props.testID}-add`}
            >
              <Text style={styles.glyph}>{props.icon('fas fa-plus')}</Text>
            </Pressable>
          }
          open={props.addPopoverOpen}
          onToggle={props.onAdd}
          testID={`${props.testID}-add-picker`}
        >
          {/* ⚠️ GROUPED BY TEAM WHEN THE CONTAINER SUPPLIES THE WORD — see
              `groupSpacesByTeam()` / `groupBoardAddOptions()` above. Transfer
              rows (My tasks → company) sit under `pickerJoinWorkspaceLabel`
              when that word arrives with them.
              ⚠️ `onPick` STILL LOOKS THE OPTION UP IN THE UNGROUPED LIST.
              Grouping COPIES rows (a space granted by two teams is two rows
              carrying one id) but never rewrites `id`, so the lookup that
              feeds `props.onPick` reads the original array and gets one
              answer whichever copy was pressed. */}
          <PopoverList
            options={
              props.pickerNoTeamLabel === undefined
                ? (props.pickerOptions ?? [])
                : props.pickerJoinWorkspaceLabel !== undefined
                  ? groupBoardAddOptions(
                      props.pickerOptions ?? [],
                      props.pickerNoTeamLabel,
                      props.pickerJoinWorkspaceLabel
                    )
                  : groupSpacesByTeam(props.pickerOptions ?? [], props.pickerNoTeamLabel)
            }
            onPick={(id) => {
              const option = (props.pickerOptions ?? []).find((o) => o.id === id);

              if (option !== undefined) props.onPick?.(option);

              props.onAdd();
            }}
            search={{
              placeholder: props.pickerSearchPlaceholder ?? '',
              loading: props.pickerLoading === true,
              emptyLabel: props.pickerEmptyLabel,
              emptyLabelNoOptions: props.pickerEmptyLabelNoOptions,
            }}
            testID={`${props.testID}-add-options`}
          />

          {props.includeSubtasks != null && (
            <View style={styles.includeSubtasks}>
              <Toggle
                label={props.includeSubtasks.label}
                value={props.includeSubtasks.checked}
                onChange={props.includeSubtasks.onChange}
                testID={`${props.testID}-add-include-subtasks`}
              />
            </View>
          )}
        </PopoverField>
      )}
    </View>
  );
}

/**
 * §1 — the task's own linked URL, drawn as ONE LINE IN THE HEAD, never a
 * section of its own. `renderSource()` (`task-drawer.js:8784-8808`).
 *
 * ⚠️ FIX BATCH V5. NO INPUT, NO ATTACH BUTTON, EVER — a prior round drew a
 * manual "paste a link, press Attach" form here with no vanilla twin at all:
 * the vanilla never offers a way to TYPE a source in, only to remove one —
 * a URL gets filed to `source_url` by being pasted into the task's own name
 * (`watchPastedLinkIn()`, `task-drawer.js:9149`, wired through this file's
 * own `onTitlePaste`). This function now draws exactly what `renderSource()`
 * draws and nothing it does not: a glyph, the host, and — for an editor
 * only — the ✕ that clears it. Only ever called when `props.url !== null`
 * (the caller's own gate, `TaskDetailView`'s own head); there is no branch
 * here for "nothing to show" any more.
 */
function SourceRow(
  props: TaskDetailSourceProps & {
    /** `renderSource()`'s own `remove.hidden = !task.viewer_can_edit`. */
    viewerCanEdit: boolean;
    icon: (glyph: string) => React.ReactNode;
    testID: string;
  }
): React.ReactElement {
  const tokens = useTokens();

  /**
   * ⚠️ STATE, NOT `Pressable`'s OWN `{hovered, focused}`. That pair reaches a
   * caller only through the STYLE function (`packages/ui/primitives.tsx`:
   * "the function is handed on as a function"), and what has to change colour
   * here is the `Text` INSIDE the pressable — react-native-web's `Text` does
   * not inherit a colour from a `View` above it. `onHoverIn`/`onHoverOut` is
   * the same pair, read where it can be used.
   */
  const [hot, setHot] = useState<'link' | 'remove' | null>(null);

  const styles = StyleSheet.create({
    // `.tasks-drawer-source` — `display:flex; align-items:center;
    // gap:.35rem; margin:.3rem 0 0; font-size:.82rem; color:var(--ink-soft)`
    // (`app.css:14215-14222`).
    // ⚠️ `alignSelf: 'flex-start'`, WHICH THE `<p>` GETS FOR FREE. A row that
    // stretches puts the ✕ at the far edge of the panel, an inch and a half
    // from the address it removes — measured on 2026-09-08: the host text was
    // 1225px wide for eleven characters, because it carried `flex: 1`.
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 5.6,
      marginTop: 4.8,
    },
    // `.tasks-drawer-source > i { opacity: .7 }` over the row's own colour —
    // never `faint`, which is two steps quieter than the vanilla's.
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens['ink-soft'],
      opacity: 0.7,
    },
    // `.tasks-drawer-source a { color: inherit; text-decoration: underline;
    // text-underline-offset: 2px }` — INHERIT, so `ink-soft`, and
    // `accent-deep` only on `:hover` (`app.css:14250-14258`). An earlier
    // round drew it `accent-deep` always, which is the hover state painted
    // permanently.
    host: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens['ink-soft'],
      textDecorationLine: 'underline',
      textUnderlineOffset: 2,
    },
    hostOn: {
      color: tokens['accent-deep'],
    },
    remove: {
      marginLeft: 2,
    },
    /**
     * ⚠️ ONE DEVIATION, AND IT IS DELIBERATE. The vanilla holds this at
     * `opacity: 0` and reveals it on hover of the WHOLE ROW
     * (`app.css:14236-14243`) — "a destructive control on a line that is
     * mostly there to be read". Tier A has no row-level hover that does not
     * cost a `Pressable` wrapped around the row, and a `Pressable` there
     * would intercept the link's own press (`packages/ui/primitives.tsx`'s
     * own responder note). So it rests QUIET rather than invisible, and
     * still goes to `--brick` at full strength on its own hover or focus —
     * which is also the only state a touch reader could ever reach.
     */
    removeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 15,
      color: tokens['ink-soft'],
      opacity: 0.55,
    },
    removeGlyphOn: {
      color: tokens.brick,
      opacity: 1,
    },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      <Text style={styles.glyph} aria-hidden>
        {props.icon('fas fa-link')}
      </Text>

      <Pressable
        role="link"
        accessibilityLabel={props.url ?? props.host ?? ''}
        title={props.url ?? undefined}
        onPress={props.onOpen}
        onHoverIn={() => setHot('link')}
        onHoverOut={() => setHot(null)}
        testID={`${props.testID}-link`}
      >
        <Text style={[styles.host, hot === 'link' && styles.hostOn]} numberOfLines={1}>
          {props.host}
        </Text>
      </Pressable>

      {props.viewerCanEdit && (
        <Pressable
          role="button"
          accessibilityLabel={props.removeLabel}
          title={props.removeLabel}
          onPress={props.onRemove}
          onHoverIn={() => setHot('remove')}
          onHoverOut={() => setHot(null)}
          style={styles.remove}
          testID={`${props.testID}-remove`}
        >
          <Text style={[styles.removeGlyph, hot === 'remove' && styles.removeGlyphOn]}>
            {props.icon('fas fa-xmark')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/**
 * The head's own complete toggle, or the approval outcomes — moved out of
 * the body and beside the `⋯` menu (batch V2 item 1). Neither branch is
 * wrapped in this file's own caption — `CompletePill` IS the control (its
 * own word says what it does, the same as a `Button`'s label), and `Choice`
 * draws its own caption, the same convention Priority and Kind already
 * follow.
 */
function CompletionRow(props: {
  completion: TaskDetailCompletion;
  heading: string;
  /** Whether the decision dropdown is the popover currently open — `TaskDetailView` owns that state. */
  open: boolean;
  onToggle: () => void;
  icon: (glyph: string) => React.ReactNode;
  testID: string;
}): React.ReactElement {
  const { completion } = props;

  if (completion.kind === 'complete') {
    return (
      <CompletePill done={completion.done} label={completion.label} onToggle={completion.onToggle} icon={props.icon} testID={props.testID} />
    );
  }

  return (
    <DecisionField
      heading={props.heading}
      status={completion.status}
      outcomes={completion.outcomes}
      onDecide={completion.onDecide}
      open={props.open}
      onToggle={props.onToggle}
      icon={props.icon}
      testID={`${props.testID}-outcomes`}
    />
  );
}

/**
 * The glyph each outcome carries in the list — `task-detail.blade.php:84-92`'s
 * own three buttons, which give the stamp to Approve and nothing to the other
 * two, and colour Reject `--brick`. Keyed by the value the server uses
 * (`approval_status`), the same shape `CONVERT_KIND_GLYPHS` above already
 * keeps for the convert flyout's rows. A value with no entry draws no glyph
 * rather than a wrong one.
 */
const DECISION_GLYPHS: Record<string, string> = {
  approved: 'fas fa-stamp',
  changes_requested: 'fas fa-rotate-left',
  rejected: 'fas fa-ban',
};

/**
 * "Decision" — an approval's three outcomes, as a dropdown.
 *
 * ⚠️ IT WAS A RADIO GROUP, AND BEFORE THAT THREE BUTTONS. The vanilla draws
 * three (`task-detail.blade.php:76-93`) and argues for them: *"burying three
 * outcomes behind a menu is how one of them gets picked because it was
 * nearest."* This port drew the shared `Choice` instead — radio dots, a shape
 * the control never had in either place — and it spanned the whole action row
 * beside the pill it replaces. The user, looking at that: *"for decisions,
 * I'd use a dropdown."* A deliberate deviation from the vanilla, taken with
 * the reader who reported it, and the vanilla's own concern is answered as
 * well as a dropdown can answer it: the trigger SAYS the standing decision, so
 * the current answer is never hidden behind the press, and the three rows are
 * one press away with their own glyphs and Reject in `--brick`.
 *
 * ⚠️ `PopoverField`/`PopoverList`, NOT A RESTYLED `Choice` — the priority
 * row's own docblock states the rule this follows: that component is shared
 * with `/system` and `/account`, and this pair is what every other picker on
 * this page already uses, so the ten-row cap, the scroll and the stacking fix
 * come along for free.
 */
function DecisionField(props: {
  heading: string;
  status: string;
  outcomes: ChoiceOption[];
  onDecide: (value: string) => void;
  open: boolean;
  onToggle: () => void;
  icon: (glyph: string) => React.ReactNode;
  testID: string;
}): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    /**
     * The same box the `⋯` beside it wears (`ActsMenu`'s own `trigger`), grown
     * to hold a word: this control sits ON the action row among buttons, not
     * in the property grid among values, so it takes the row's own button
     * shape rather than the grid's underlined-`<select>` one.
     */
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 32,
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    triggerOn: {
      borderColor: tokens.accent,
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 16.4,
      color: tokens.faint,
    },
    // The standing decision is the word this control exists to say — the same
    // weight the pill it replaces gives its own.
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 16.4,
      fontWeight: 700,
      color: tokens.ink,
    },
    // `PopoverField`'s own chevron metrics, restated because this trigger is
    // this control's own rather than that component's row.
    chevron: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 15,
      color: tokens.faint,
    },
  });

  const current = props.outcomes.find((outcome) => outcome.value === props.status) ?? null;

  return (
    <PopoverField
      open={props.open}
      onToggle={props.onToggle}
      trigger={
        <Pressable
          role="button"
          accessibilityLabel={props.heading}
          accessibilityState={{ expanded: props.open }}
          aria-haspopup="listbox"
          onPress={props.onToggle}
          style={({ hovered, focused }) =>
            hovered || focused || props.open ? [styles.trigger, styles.triggerOn] : styles.trigger
          }
          testID={`${props.testID}-open`}
        >
          {current !== null && DECISION_GLYPHS[current.value] !== undefined && (
            <Text style={styles.glyph} aria-hidden>
              {props.icon(DECISION_GLYPHS[current.value] as string)}
            </Text>
          )}
          {/* ⚠️ THE WORD, NEVER JUST THE HEADING. An approval always carries a
              standing answer — `TaskSurface` seeds `changes_requested` where
              the server holds none — so there is something to say here at
              every moment, and saying it is what keeps a dropdown honest
              against the vanilla's three-buttons argument. The heading is the
              fallback for a status no outcome names. */}
          <Text style={styles.label} numberOfLines={1} testID={`${props.testID}-value`}>
            {current?.label ?? props.heading}
          </Text>
          <Text style={styles.chevron} aria-hidden>
            {props.icon('fas fa-chevron-down')}
          </Text>
        </Pressable>
      }
      testID={props.testID}
    >
      <PopoverList
        options={props.outcomes.map((outcome) => ({
          id: outcome.value,
          label: outcome.label,
          current: outcome.value === props.status,
          glyph:
            DECISION_GLYPHS[outcome.value] === undefined ? undefined : (
              <Text
                style={outcome.value === 'rejected' ? [styles.glyph, { color: tokens.brick }] : styles.glyph}
                aria-hidden
              >
                {props.icon(DECISION_GLYPHS[outcome.value] as string)}
              </Text>
            ),
        }))}
        onPick={(id) => {
          // ⚠️ SILENT ON THE STANDING ANSWER, exactly as `Choice` was: its own
          // docblock — *"pressing the already-checked option calls nothing"* —
          // and a caller wired straight to a POST should not have to guard
          // against re-sending the value it already holds.
          if (String(id) !== props.status) props.onDecide(String(id));

          props.onToggle();
        }}
        testID={`${props.testID}-options`}
      />
    </PopoverField>
  );
}

/** §17 — sub-tasks. Title, its own assignee face and nested count; no `done` styling — see this file's own report. */
function SubtasksList(
  props: TaskDetailSubtasksProps & {
    icon: (glyph: string) => React.ReactNode;
    /** See `TaskDetailViewProps.pointerIsCoarse` — handed straight to every row and to the composer. */
    pointerIsCoarse?: boolean;
    testID: string;
    /**
     * ⚠️ POPOVER FIX PASS — NEW, LOCAL TO `TaskDetailView` (same idiom as
     * `BoardsRow`'s own `openSectionBoardId`/`onToggleSection`): reports
     * whether ANY of this list's own four popovers (the filter/sort menu, or
     * a row's date/assignee/⋯ trigger) is currently open, so the container
     * can raise the whole "Subtasks" fold above Labels/Dependencies/History/
     * Time the same way it already raises Labels/Dependencies for their own
     * popovers — see `TaskDetailView`'s own `subtasksPopoverOpen` docblock.
     * `undefined` calls nothing (every caller before this fix pass).
     */
    onPopoverOpenChange?: (open: boolean) => void;
    /**
     * ⚠️ NEW — THE ONE DOOR BACK INTO THOSE FOUR LOCAL FLAGS. Escape and an
     * outside click are the container's (`TaskDetailViewProps.
     * popoverDismiss`), and the container cannot see this list's state, so
     * `TaskDetailView` holds a ref that this list fills in and calls
     * alongside its own `setOpenPopover(null)`. Answers `true` when
     * something of this list's WAS open, so the key is only stopped when it
     * actually shut something.
     */
    dismissRef?: { current: (() => boolean) | null };
  }
): React.ReactElement {
  const tokens = useTokens();

  /**
   * ⚠️ LOCAL, NEVER A PROP — `task-drawer.js:274-284`'s own module-level
   * `subtaskView`. Pure view state, applied to `props.subtasks` below and
   * sent to the server nowhere.
   */
  const [view, setView] = useState<SubtaskView>(PLAIN_SUBTASK_VIEW);
  const [menuOpen, setMenuOpen] = useState(false);
  const [expandedSort, setExpandedSort] = useState<'assignee' | 'due' | null>(null);
  /**
   * ⚠️ FIX ROUND — NEW, LOCAL — same idiom as `menuOpen`/`expandedSort`
   * above: which ROW's own date/assignee popover or "⋯" menu is open, never
   * a prop, never more than one at a time. `'composer'` is the composer's
   * own slot in `openAssignFor` — the same list of candidates, a different
   * trigger.
   */
  const [openDateFor, setOpenDateFor] = useState<number | 'composer' | null>(null);
  const [openAssignFor, setOpenAssignFor] = useState<number | 'composer' | null>(null);
  /** `TimeSection`'s own `dateSeededFor` idiom — which task this menu's state was last drawn for. */
  const viewTaskId = useRef<number | null>(null);

  useEffect(() => {
    if (viewTaskId.current !== null && viewTaskId.current !== props.taskId) {
      setView(PLAIN_SUBTASK_VIEW);
      setMenuOpen(false);
      setExpandedSort(null);
      setOpenDateFor(null);
      setOpenAssignFor(null);
    }

    viewTaskId.current = props.taskId;
  }, [props.taskId]);

  // ⚠️ POPOVER FIX PASS — NEW. Bubbles "something of mine is open" up to
  // `TaskDetailView` — see `onPopoverOpenChange`'s own docblock above. An
  // effect, not a call during render: `TaskDetailView`'s own `setState`
  // may not run while THIS component is still rendering.
  // ⚠️ THE "⋯" IS NO LONGER ONE OF THESE. It opens `web/menu/row.ts`'s own panel,
  // which the module appends to `<body>` and positions in viewport
  // coordinates — nothing this section's stacking order can paint over.
  const anyPopoverOpen = menuOpen || openDateFor !== null || openAssignFor !== null;

  useEffect(() => {
    props.onPopoverOpenChange?.(anyPopoverOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyPopoverOpen]);

  /**
   * ⚠️ RE-ASSIGNED EVERY RENDER, NO DEPENDENCY LIST — the same reason
   * `TaskDetailView`'s own does: the closure must see the current flags, and
   * a `[]` effect would answer `false` for ever. `onOpenRowSchedule(null)` is
   * called for the same reason `onCloseDate` calls it — the container's
   * `useTaskSchedule` is seeded from whichever row last opened its panel, and
   * a dismissal that left that pointing at a row would leave the NEXT row's
   * panel drawing the previous row's schedule.
   */
  useEffect(() => {
    const handle = props.dismissRef;

    if (handle === undefined) return undefined;

    handle.current = (): boolean => {
      if (!anyPopoverOpen) return false;

      // ⚠️ FIXER ROUND — DEFECT 2. The borrowed schedule panel is given up,
      // not merely hidden — see `onToggleDate` below, and vanilla's own
      // `cancel()` (`web/schedule/picker.ts:2291-2320`), which is where BOTH
      // Escape and an outside click land.
      // ⚠️ AND THE COMPOSER'S OWN PANEL IS GIVEN UP THE SAME WAY, now that it
      // has one — it holds a draft of the line being typed
      // (`TaskDetailSubtaskComposerProps.schedulePicker`), so a dismissal that
      // left it standing would carry a half-set hour into the next sub-task
      // named here. A composer still drawing the bare `datePicker` has no
      // `onCancel` to call and this is a no-op there.
      if (typeof openDateFor === 'number') props.rowSchedulePicker?.onCancel?.();
      else if (openDateFor === 'composer') props.composer?.schedulePicker?.onCancel?.();

      setMenuOpen(false);
      setExpandedSort(null);
      setOpenDateFor(null);
      setOpenAssignFor(null);
      props.onOpenRowSchedule?.(null);

      return true;
    };

    return () => {
      handle.current = null;
    };
  });

  /**
   * ⚠️ FIX ROUND — NEW. The shared "fetch only on the transition into open"
   * rule `TaskDetailView`'s own `openInlinePicker()` keeps for the four
   * converted "+" pickers, repeated here at `SubtasksList`'s own scope: the
   * composer's assignee popover and every row's own share ONE cached list
   * (`props.assignOptions`), so only the FIRST open of any of them needs to
   * ask the container for it.
   */
  const onOpenAssignFor = (which: number | 'composer'): void => {
    const opening = openAssignFor !== which;

    // ⚠️ THE RENDER-TIME `openAssignFor`, NEVER THE UPDATER'S `current` — the
    // same rule, for the same reason, as `TaskDetailView`'s own
    // `togglePopover()`: the container's outside-click dismissal lands in the
    // same event as this press, and an updater would read the `null` it just
    // wrote and re-open what the reader shut.
    setOpenAssignFor(openAssignFor === which ? null : which);

    if (opening && props.onNeedAssignOptions !== undefined) props.onNeedAssignOptions();
  };

  const updateView = (patch: Partial<SubtaskView>): void => setView((current) => ({ ...current, ...patch }));

  const shown = viewedSubtasks(props.subtasks, view, props.viewerId);
  const isPlain = subtaskViewIsPlain(view);

  /**
   * ⚠️ A ROW'S OWN POPOVER, WHICH IS NOT THE SAME QUESTION AS `anyPopoverOpen`
   * — `rows` below is raised for THESE two and never for the filter/sort menu.
   * The menu belongs to `toolbar`, an EARLIER sibling of `rows` inside `root`:
   * raising both to 30 ranked them equal, and equal z-index is decided by
   * document order, so the rows painted over the menu they sit under — the
   * reported "filter menu below the sub-tasks" (the rows' faces, dates and
   * `⋯` drawn straight through the menu's own lines). Raising `rows` at all
   * is what lets a row's date or assignee panel escape the list; while the
   * menu is out there is nothing in the rows to lift.
   */
  const rowPopoverOpen = openDateFor !== null || openAssignFor !== null;

  const styles = StyleSheet.create({
    /**
     * ⚠️ LIFTED WHILE ANY ROW HAS A POPOVER OPEN, AND SO IS `rows` BELOW —
     * without both, a row's own `zIndex: 30` is worthless. react-native-web
     * gives every `View` `position: relative; z-index: 0`, and a z-index that
     * is not `auto` OPENS A STACKING CONTEXT: the open row's 30 is then ranked
     * only against its siblings INSIDE `rows`, and the whole `rows` box still
     * sits at 0 against the composer under it and the next section after that.
     * Measured on `/t/4`: the assignee popover on the first sub-task was
     * painted over in bands by the composer row and the rows below it, while
     * the row itself correctly read `z-index: 30`. Raising the row alone is the
     * shape this bug always takes — see this file's own top docblock.
     */
    root: { gap: 4, zIndex: anyPopoverOpen ? 30 : 0 },
    /** The drop zone — see its own comment at the call site below. */
    // ⚠️ NO GAP, BECAUSE THE ROWS CARRY A RULE NOW — `SubtaskRow`'s own
    // `last` docblock. Four pixels of air between two hairlines reads as a
    // stack of separate strips; touching rows read as one list.
    rows: { zIndex: rowPopoverOpen ? 30 : 0 },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    // ⚠️ POPOVER FIX PASS — `position`/`zIndex` NEW. `menuWrap` below already
    // raises itself while `menuOpen`, but that only wins against ITS OWN
    // sibling (the "break into steps" trigger) — the filter/sort popover it
    // opens still needs to paint over `notice`/the rows/the composer, which
    // are siblings of THIS row, one level up in `root`. Same hazard as
    // `TaskDetailView`'s own `header`/`actionRow`, one level deeper.
    toolbar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 4,
      marginBottom: 2,
      position: 'relative',
      zIndex: menuOpen ? 30 : 0,
    },
    // ⚠️ SUB-TASK PARITY ROUND — `.tasks-drawer-tool`'s OWN NUMBERS, which a
    // prior round rounded off. `app-drawer.css:2606-2630`: 1.75rem = 28px (the
    // rule states why: "a hair under the 40px a menu row gets"), an 8px radius
    // rather than a circle, a `.8rem` = 12.8px glyph, `--faint`, and on hover
    // `background: var(--surface-2); color: var(--ink)`. The two wands and the
    // sliders in this header are the SAME control as the description's own.
    tool: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    toolOn: { backgroundColor: tokens['surface-2'] },
    toolGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.faint,
    },
    menuWrap: {
      position: 'relative',
      zIndex: menuOpen ? 30 : 0,
    },
    menu: {
      position: 'absolute',
      top: '100%',
      right: 0,
      marginTop: 4,
      width: 240,
      zIndex: 30,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 10,
      padding: 6,
      gap: 2,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.18,
      shadowRadius: 18,
    },
    // ⚠️ FIX ROUND — DEFECT 1. `.tasks-drawer-drop-head`'s own comment:
    // "SENTENCE CASE. These were set in caps … in a menu whose rows are two
    // and three words long it made the two quietest lines the loudest thing
    // in the panel." No `textTransform`/`letterSpacing` — the lang string
    // itself ("Filter"/"Sort") is already sentence case.
    menuHeading: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      fontWeight: 800,
      color: tokens.faint,
      marginTop: 5.6,
      marginBottom: 2.4,
    },
    // ⚠️ FIX ROUND — DEFECT 1. `.tasks-drawer-more-item`'s own `min-height:
    // 40px` ("the target this product gives a finger everywhere else …
    // stated here … because a menu row that is 26px on a laptop is a menu
    // row that is hard to hit with a mouse too") and `.55rem` horizontal
    // padding — this row was 6/6, short of both.
    menuItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      minHeight: 40,
      paddingVertical: 6,
      paddingHorizontal: 8.8,
      borderRadius: 8,
    },
    menuNested: {
      marginLeft: 14.4,
    },
    // ⚠️ FIX ROUND — DEFECT 1. Default colour was `tokens.faint` — a row's
    // icon inherits the row's own `color: var(--ink-soft)` in vanilla
    // (FontAwesome glyphs take `currentColor`), one shade darker than
    // "faint". `menuIconOn`/`menuLabelTextOn` are `.is-on`'s own pair
    // (`i:first-child { color: var(--accent) }`, the row `{ color:
    // var(--accent-deep) }`) — applied by the CALLER, never swapped for a
    // different glyph (see `SortRow`'s own docblock on why).
    menuIcon: {
      width: 16,
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens['ink-soft'],
    },
    menuIconOn: { color: tokens.accent },
    menuLabelText: {
      flex: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      fontWeight: 600,
      color: tokens['ink-soft'],
    },
    menuLabelTextOn: { color: tokens['accent-deep'] },
    menuCaret: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      color: tokens.faint,
    },
    notice: {
      flexDirection: 'row',
      gap: 6,
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 16,
      color: tokens.faint,
      marginBottom: 2,
    },
    // ⚠️ SUB-TASK PARITY ROUND — THE ROW'S OWN STYLES MOVED OUT, into the
    // module-level `SubtaskRow` below. A row now holds hover state of its own
    // (the grip, the tick's border and the rename box's underline all change
    // when the pointer crosses the row), and `@piju/ui` only exposes hover on
    // `Pressable` — so the row had to become a component that can hold
    // `useState`. `AttachmentList`'s own `MetaAction` is the precedent, down
    // to its reason for being module-level: "nested in [the list]'s own body,
    // which would remount every row on each render and drop the hover
    // mid-point."
  });

  /**
   * One row of the Sort section — the manual-order row's own icon-only
   * shape, or an icon + label + optional caret.
   *
   * ⚠️ FIX ROUND — DEFECT 1. USED TO SWAP THE ICON FOR A BARE CHECKMARK ON
   * `active`, which is exactly the failure `.tasks-drawer-more-item
   * [data-subtask-sort]:not([data-subtask-direction]):not(.is-on)
   * i:first-child { visibility: hidden }`'s own CSS comment names: "the two
   * directions carry an icon that MEANS something — which way the arrow
   * points is the choice — so hiding theirs left 'A to Z' and 'Z to A' as
   * two indistinguishable words." Vanilla RECOLOURS the row's own icon
   * (`.is-on i:first-child { color: var(--accent) }`) rather than replacing
   * it; this now does the same, via `menuIconOn`/`menuLabelTextOn`.
   */
  function SortRow(rowProps: {
    icon: string;
    label: string;
    active?: boolean;
    /**
     * ⚠️ ONLY "Manual order" — its own icon already IS the tick
     * (`data-subtask-sort="manual"`'s hard-coded `<i class="fas
     * fa-check">`), so vanilla draws it ONLY once it is the active sort
     * (`:not([data-subtask-direction])` in that same selector — the two
     * opener rows and every leaf keep their own icon visible always).
     */
    hideIconWhenInactive?: boolean;
    caret?: boolean;
    expanded?: boolean;
    onPress: () => void;
    testID: string;
  }): React.ReactElement {
    const on = rowProps.active === true;

    return (
      <Pressable
        role="button"
        accessibilityState={rowProps.caret === true ? { expanded: rowProps.expanded === true } : undefined}
        style={styles.menuItem}
        onPress={rowProps.onPress}
        testID={rowProps.testID}
      >
        <Text
          style={[
            styles.menuIcon,
            on && styles.menuIconOn,
            rowProps.hideIconWhenInactive === true && !on ? { opacity: 0 } : null,
          ]}
          aria-hidden
        >
          {props.icon(rowProps.icon)}
        </Text>
        <Text style={[styles.menuLabelText, on && styles.menuLabelTextOn]}>{rowProps.label}</Text>
        {rowProps.caret === true && (
          <Text style={styles.menuCaret} aria-hidden>
            {props.icon('fas fa-chevron-right')}
          </Text>
        )}
      </Pressable>
    );
  }

  /**
   * ⚠️ FIX ROUND — NEW. The three filter switches' own icon, recoloured the
   * same `.is-on` way the sort rows above are — `markSubtaskView()`'s own
   * `row.classList.toggle('is-on', lit && !dead)` applies to
   * `.tasks-drawer-more-toggle` too, not only to the Sort section.
   */
  function toggleIcon(glyph: string, on: boolean): React.ReactElement {
    return (
      <Text style={[styles.menuIcon, on && styles.menuIconOn]} aria-hidden>
        {props.icon(glyph)}
      </Text>
    );
  }

  return (
    <View style={styles.root} testID={props.testID}>
      {/* ⚠️ THE TOOLBAR — "Break into steps" beside the filter/sort menu,
          `task-detail.blade.php:1115-1152`'s own order (+ / wand / sliders).
          The + composer below replaces the vanilla's own separate `+`
          button: this port's composer row is always the next line of the
          list once `props.composer` is supplied, so there is no second
          door onto the same line to draw. */}
      <View style={styles.toolbar} testID={`${props.testID}-toolbar`}>
        {props.steps !== undefined && (
          <Pressable
            role="button"
              accessibilityLabel={props.steps.triggerLabel}
              // ⚠️ UIkit's TOOLTIP, NOT `title` — `#tasks-drawer-steps`, the
              // sub-tasks toolbar's own wand, is
              // `uk-tooltip="{{ __('app.break_into_steps') }}"` beside its
              // `aria-label` (`task-detail.blade.php:1133-1137`). Its twin in
              // the Description heading (`:728-732`) is converted the same
              // way; the sliders BESIDE this one deliberately carries no
              // tooltip at all and keeps none — `:1157-1159`, "it opens a
              // drop underneath itself, and the bubble lands on top of it."
              dataSet={{ tip: props.steps.triggerLabel }}
              disabled={props.steps.busy}
              style={({ hovered }) => [styles.tool, hovered && styles.toolOn]}
              onPress={props.steps.onAsk}
              testID={`${props.testID}-steps-trigger`}
            >
              <Text style={styles.toolGlyph} aria-hidden>
                {props.icon('fas fa-wand-magic-sparkles')}
              </Text>
            </Pressable>
          )}

          {/* ⚠️ `data-popover-open` FOR THE SAME REASON `ActsMenu`'s WRAP
              CARRIES IT — this box holds the sliders AND the menu it opens,
              which is the boundary the container's outside-click test needs.
              See `Popover.tsx`'s top docblock. */}
          <View style={styles.menuWrap} dataSet={menuOpen ? { popoverOpen: '' } : undefined}>
            {/* ⚠️ `!isPlain` COLOURS THE GLYPH — `task-drawer.js:4318`'s own
                `el('tasks-drawer-subtask-view').classList.toggle('is-on',
                !subtaskViewIsPlain(subtaskView))`: "a menu whose contents
                change what is on screen has to be findable again
                afterwards." A reader who closes the menu with a filter
                still narrowing the list must be able to tell from the
                button alone. */}
            <Pressable
              role="button"
              accessibilityLabel={props.view.menuLabel}
              accessibilityState={{ expanded: menuOpen }}
              title={props.view.menuLabel}
              style={({ hovered }) => [styles.tool, hovered && styles.toolOn]}
              // ⚠️ FIXER ROUND — DEFECT 4. RENDER-TIME `menuOpen`, NOT THE
              // UPDATER'S `open` — the last toggle on this screen still
              // reading through `setState`. Its five siblings
              // (`togglePopover`, `onOpenAssignFor`, the row's and the
              // composer's date toggles, `CustomFieldList`'s own) all read
              // render-time state, and each carries the same reason: a press
              // on the OPEN popover's trigger can arrive in the same event as
              // the container's dismissal, and the updater form would read
              // the `null`/`false` that dismissal has just written and
              // re-open what the reader shut.
              // ⚠️ NO LIVE FAILURE WAS FOUND FOR THIS ONE, and that is worth
              // saying rather than implying: `menuWrap` above wears
              // `data-popover-open` while the menu is out, so a press on this
              // trigger returns early from `onDocClick` and no dismissal runs
              // in the same event. Converted for consistency, so the idiom is
              // uniform and the next reader does not have to re-derive why
              // one of six is different.
              onPress={() => setMenuOpen(!menuOpen)}
              testID={`${props.testID}-view-toggle`}
            >
              <Text style={[styles.toolGlyph, !isPlain && { color: tokens.accent }]} aria-hidden>
                {props.icon('fas fa-sliders')}
              </Text>
            </Pressable>

            {menuOpen && (
              <View style={styles.menu} dataSet={{ popoverPanel: '' }} testID={`${props.testID}-view-menu`}>
                <Text style={styles.menuHeading}>{props.view.filterHeading}</Text>
                <Toggle
                  icon={toggleIcon('fas fa-circle-check', view.hideDone)}
                  label={props.view.hideCompleted}
                  value={view.hideDone}
                  onChange={(next) => updateView({ hideDone: next })}
                  testID={`${props.testID}-view-hide-done`}
                />
                {/* ⚠️ DISABLED WHILE "Hide completed" IS ON — nothing left to
                    move to the bottom — but its OWN chosen state stays in
                    `view.doneLast`, untouched: turning "Hide completed" back
                    off restores it rather than losing it. */}
                <Toggle
                  icon={toggleIcon('fas fa-angles-down', view.doneLast && !view.hideDone)}
                  label={props.view.completedLast}
                  value={view.doneLast}
                  onChange={(next) => updateView({ doneLast: next })}
                  disabled={view.hideDone}
                  testID={`${props.testID}-view-done-last`}
                />
                <Toggle
                  icon={toggleIcon('fas fa-user-check', view.mine)}
                  label={props.view.assignedToMe}
                  value={view.mine}
                  onChange={(next) => updateView({ mine: next })}
                  testID={`${props.testID}-view-mine`}
                />

                <Text style={styles.menuHeading}>{props.view.sortHeading}</Text>
                <SortRow
                  icon="fas fa-check"
                  label={props.view.manualOrder}
                  active={view.sort === 'manual'}
                  hideIconWhenInactive
                  onPress={() => {
                    updateView({ sort: 'manual' });
                    setExpandedSort(null);
                  }}
                  testID={`${props.testID}-view-sort-manual`}
                />

                <SortRow
                  icon="fas fa-user"
                  label={props.view.byAssignee}
                  active={view.sort === 'assignee'}
                  caret
                  expanded={expandedSort === 'assignee'}
                  onPress={() => setExpandedSort((current) => (current === 'assignee' ? null : 'assignee'))}
                  testID={`${props.testID}-view-sort-assignee-open`}
                />
                {/* ⚠️ EXPANDS IN PLACE, NEVER A FLOWN-OUT SUBMENU — a submenu
                    off a ~240px popover's own edge would render off-screen. */}
                {expandedSort === 'assignee' && (
                  <View style={styles.menuNested}>
                    <SortRow
                      icon="fas fa-arrow-down-a-z"
                      label={props.view.aToZ}
                      active={view.sort === 'assignee' && view.direction === 'asc'}
                      onPress={() => updateView({ sort: 'assignee', direction: 'asc' })}
                      testID={`${props.testID}-view-sort-assignee-asc`}
                    />
                    <SortRow
                      icon="fas fa-arrow-down-z-a"
                      label={props.view.zToA}
                      active={view.sort === 'assignee' && view.direction === 'desc'}
                      onPress={() => updateView({ sort: 'assignee', direction: 'desc' })}
                      testID={`${props.testID}-view-sort-assignee-desc`}
                    />
                  </View>
                )}

                <SortRow
                  icon="fas fa-calendar-day"
                  label={props.view.byDeadline}
                  active={view.sort === 'due'}
                  caret
                  expanded={expandedSort === 'due'}
                  onPress={() => setExpandedSort((current) => (current === 'due' ? null : 'due'))}
                  testID={`${props.testID}-view-sort-due-open`}
                />
                {expandedSort === 'due' && (
                  <View style={styles.menuNested}>
                    <SortRow
                      icon="fas fa-arrow-down-short-wide"
                      label={props.view.oldest}
                      active={view.sort === 'due' && view.direction === 'asc'}
                      onPress={() => updateView({ sort: 'due', direction: 'asc' })}
                      testID={`${props.testID}-view-sort-due-asc`}
                    />
                    <SortRow
                      icon="fas fa-arrow-down-wide-short"
                      label={props.view.newest}
                      active={view.sort === 'due' && view.direction === 'desc'}
                      onPress={() => updateView({ sort: 'due', direction: 'desc' })}
                      testID={`${props.testID}-view-sort-due-desc`}
                    />
                  </View>
                )}
              </View>
            )}
          </View>
        </View>

      {/* ⚠️ ABOVE THE LIST, like the board's own sort notice —
          `task-detail.blade.php:1284-1300`'s own reason: the reader asked
          for an order or a filter and got it, and this names what it cost.
          Whenever this shows, dragging must be disabled — never the other
          way with no explanation. */}
      {!isPlain && (
        <Text style={styles.notice} testID={`${props.testID}-notice`}>
          <Text aria-hidden>{props.icon('fas fa-circle-info')}</Text> {props.view.noDragNotice}
        </Text>
      )}


      {/* ⚠️ THE ROWS GET A BOX OF THEIR OWN, AND IT IS THE DROP ZONE.
          `task-drawer.js:10781-10784` registers the engine with `container:
          el('tasks-drawer-subtasks-fold')` and `zoneSelector:
          '#tasks-drawer-subtasks'` — the <ul>, which holds the rows and
          NOTHING else. This element is that <ul>: without it the zone would
          be `root`, and a drop past the last row would `insertBefore` a
          sub-task into the composer. `web/app/task/subtaskDrag.ts` binds both
          `container` and `zoneSelector` to it, `noteDrag.ts`'s own shape for a
          list that is its own zone. */}
      <SubtaskList items={shown} total={props.subtasks.length} emptyLabel={props.emptyLabel} filteredEmptyLabel={props.view.noMatchLabel}
        emptyStyle={styles.empty} emptyTestID={`${props.testID}-empty`} style={styles.rows} dataSet={{ subtaskList: '' }} testID={`${props.testID}-rows`}
        itemKey={subtask => subtask.id} renderItem={(subtask, index) => (
        <SubtaskRow
          key={subtask.id}
          subtask={subtask}
          list={props}
          last={index === shown.length - 1}
          pointerIsCoarse={props.pointerIsCoarse === true}
          // ⚠️ THE GRIP IS DRAWN ONLY WHERE THE ROW CAN ACTUALLY MOVE —
          // `task-drawer.js:5005`'s own `if (canEdit && plain)`, and its own
          // reason: "drawing one over rows that refuse to move is the control
          // lying about what it does."
          draggable={props.viewerCanEdit && isPlain}
          dateOpen={openDateFor === subtask.id}
          onToggleDate={() => {
            const opening = openDateFor !== subtask.id;

            // ⚠️ FIXER ROUND — DEFECT 2. CLOSING THE BORROWED PANEL IS A
            // CANCEL. Vanilla reaches `cancel()` from a second press on the
            // control that opened the panel exactly as it does from Escape
            // (`web/schedule/picker.ts:2291-2320`), and a borrow is not exempt —
            // `follow()` at `:2276-2280` calls the SAME `cancel()` when the
            // row a borrowed panel hangs off goes away. Without it the
            // container's hook keeps the abandoned draft, and the next row
            // whose stored schedule happens to match this one's opens on it:
            // the hook re-seeds only when the row's OWN columns change
            // identity, so two consecutive dateless rows share one stale
            // draft.
            if (!opening) props.rowSchedulePicker?.onCancel?.();

            // ⚠️ RENDER-TIME, NOT AN UPDATER — see `onOpenAssignFor` above.
            setOpenDateFor(opening ? subtask.id : null);
            props.onOpenRowSchedule?.(opening ? subtask.id : null);
          }}
          onCloseDate={() => {
            setOpenDateFor(null);
            props.onOpenRowSchedule?.(null);
          }}
          assignOpen={openAssignFor === subtask.id}
          onToggleAssign={() => onOpenAssignFor(subtask.id)}
          onCloseAssign={() => setOpenAssignFor(null)}
          icon={props.icon}
          testID={`${props.testID}-${subtask.id}`}
        />
        )} />

      {/* ⚠️ FIX BATCH V6. Drawn only when the container supplies one — see
          `TaskDetailSubtaskComposerProps`'s own docblock — a reader who may
          not edit gets none. */}
      {props.composer !== undefined && (
        <SubtaskComposer
          {...props.composer}
          icon={props.icon}
          pointerIsCoarse={props.pointerIsCoarse === true}
          testID={`${props.testID}-composer`}
          datePicker={props.datePicker}
          assignOptions={props.assignOptions ?? []}
          unassignedLabel={props.unassignedLabel}
          assigneeSearchPlaceholder={props.assigneeSearchPlaceholder}
          dateOpen={openDateFor === 'composer'}
          // ⚠️ RENDER-TIME, NOT AN UPDATER — see `onOpenAssignFor` above.
          // ⚠️ AND CLOSING IT IS A CANCEL, the same rule a row's own panel
          // follows (`onToggleDate` above): a second press on the control that
          // opened it reaches vanilla's `cancel()` exactly as Escape does
          // (`web/schedule/picker.ts:2291-2320`). Only when the composer draws the
          // real panel — the calendar-only fallback has no draft to put back.
          onToggleDate={() => {
            if (openDateFor === 'composer') props.composer?.schedulePicker?.onCancel?.();

            setOpenDateFor(openDateFor === 'composer' ? null : 'composer');
          }}
          assignOpen={openAssignFor === 'composer'}
          onToggleAssign={() => onOpenAssignFor('composer')}
        />
      )}

      {props.steps !== undefined && props.steps.items !== null && (
        <SubtaskStepsPanel {...props.steps} testID={`${props.testID}-steps-panel`} />
      )}
    </View>
  );
}

/**
 * A row's own "set a deadline" — the dashed-ring empty state / plain-label
 * filled state `task-drawer.js`'s own `subtaskDateControl()` draws. Shared by
 * every row AND the composer — see `SubtaskComposer`'s own call below.
 *
 * ⚠️ SUB-TASK PARITY ROUND — `schedulePicker` IS THE PRODUCT'S OWN "WHEN"
 * PANEL AND IT WINS OVER `datePicker`'s BARE MONTH GRID.
 * `task-drawer.js:10344-10361` states the rule for this exact control: "THE
 * PRODUCT'S PANEL, NOT THE BROWSER'S. The disc used to reveal a native `<input
 * type="date">`, which can say a day and nothing else — the hour, the length
 * and the reminder were reachable only by opening the sub-task and pressing
 * its chip." A calendar alone is the same shortfall arrived at from the other
 * side: it says a day and nothing else either.
 *
 * ⚠️ `datePicker` STAYS AS THE FALLBACK, and it is what the COMPOSER still
 * gets. Vanilla's composer opens the same panel (`task-drawer.js:13789`'s
 * `picker.openAt({ task: { id: null, … } })`, seeded from a draft it holds in
 * the page), but this port's panel is `useTaskSchedule`, which commits to
 * `POST /items/{id}/schedule` — and a sub-task that does not exist yet has no
 * id to commit against. Reported rather than half-built.
 */
function SubtaskDateControl(props: {
  value: string | null;
  /**
   * ⚠️ THE WORDS, FINISHED — `subtaskDateControl()`'s own `said`
   * (`task-drawer.js:4614`, `:4664`'s `open.textContent = said`). Never a
   * date to be formatted here: see `TaskDetailSubtask.dueSaid`.
   */
  said: string;
  /** `TasksDateField.overdue(value, !!sub.completed_at)` — `task-drawer.js:4615-4617`. */
  overdue: boolean;
  open: boolean;
  onToggle: () => void;
  onPick: (ymd: string) => void;
  onClear: () => void;
  datePicker?: TaskDetailSubtaskDatePicker;
  schedulePicker?: Omit<SchedulePickerProps, 'testID'>;
  /** See `HoistPanel` — handed down by the row and by the composer alike. */
  hoist?: HoistPanel;
  openLabel: string;
  clearLabel: string;
  icon: (glyph: string) => React.ReactNode;
  testID: string;
}): React.ReactElement {
  const tokens = useTokens();
  // ⚠️ HELD RATHER THAN READ OFF THE STYLE FUNCTION, because vanilla's hover
  // rule sets a COLOUR the `<i>` inherits as well as a border on the box —
  // `AttachmentList.tsx`'s own `MetaAction` argument, one control smaller.
  const [hovered, setHovered] = useState(false);

  const styles = StyleSheet.create({
    /**
     * ⚠️ THE DISC IS THE EMPTY STATE'S ALONE, AND IT USED TO BE WORN BY BOTH.
     * Every geometry line here is scoped to `.tasks-subtask-date.is-empty
     * .tasks-date-label` in the stylesheet (`app-drawer.css:2799-2814`:
     * `width/height: 1.55rem`, `border-radius: 50%`, `border: 1px dashed
     * var(--line-strong)`, `font-size: .7rem`, `--faint`) — a SET date wears
     * none of it and is drawn by `styles.label` below. Drawing the ring
     * unconditionally crammed "15 Sep" into a 26px circle.
     */
    controlEmpty: {
      width: 26,
      height: 26,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 13,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
    },
    // `.7rem` = 11.2, `--faint` — the same rule as the ring above.
    glyph: { fontFamily: tokens['font-sans'], fontSize: 11.2, color: tokens.faint },
    /**
     * ⚠️ THE WHOLE OF THE SET STATE, and it is two rules and no third.
     * `.tasks-date-label` (`app.css:6013-6030`) — `padding: .1rem .3rem`,
     * `margin-left: -.3rem`, a transparent 1px bottom border that turns
     * `--accent` on hover (`:6032`), `color: var(--ink)`, and one clipped line
     * — with `.tasks-subtask-date .tasks-date-label { font-size: .74rem }`
     * (`app-drawer.css:2831`) = 11.84 over the top of the `.78rem` base.
     */
    control: {
      paddingVertical: 1.6,
      paddingHorizontal: 4.8,
      marginLeft: -4.8,
      borderBottomWidth: 1,
      borderStyle: 'solid',
      borderBottomColor: 'transparent',
    },
    controlOn: { borderBottomColor: tokens.accent },
    label: { fontFamily: tokens['font-sans'], fontSize: 11.84, color: tokens.ink },
    // `.tasks-subtask-date.is-overdue .tasks-date-label` — `app-drawer.css:2832`.
    labelOverdue: { color: tokens.brick },
    clear: { marginTop: 4, alignItems: 'center', paddingVertical: 6, borderRadius: 6 },
    clearText: { fontFamily: tokens['font-sans'], fontSize: 12, fontWeight: 600, color: tokens.faint },
    // ⚠️ `.tasks-subtask-date.is-empty .tasks-date-label:hover`
    // (`app-drawer.css:2824-2828`): the dashed ring turns accent and its glyph
    // `--accent-deep` under the pointer. Missing until this round.
    controlEmptyOn: { borderColor: tokens.accent },
    glyphOn: { color: tokens['accent-deep'] },
    // ⚠️ THE PANEL IS WIDER THAN A POPOVER ROW LIST. `SchedulePicker` draws
    // tabs, quick rows and a month grid; `PopoverField`'s own `minWidth: 220`
    // is a list's width, not a panel's.
    panel: { minWidth: 268 },
  });

  return (
    <PopoverField
      trigger={
        <Pressable
          role="button"
          accessibilityLabel={props.openLabel}
          accessibilityState={{ expanded: props.open }}
          aria-haspopup="true"
          // ⚠️ THE RAW `Y-m-d`, ON PURPOSE — `open.title = value`
          // (`task-drawer.js:4654`). The button SAYS "15 Sep"; the tooltip is
          // where the exact day still lives, and it is empty when there is no
          // date, exactly as vanilla leaves it.
          title={props.value ?? ''}
          // ⚠️ AND WHILE IT IS EMPTY, THE WORDS — `task-detail.blade.php:
          // 1386-1390`'s own `uk-tooltip="{{ __('app.js.subtask_set_due') }}"`
          // on the composer's dashed calendar. Empty, the control is a ring
          // with a glyph in it and `title` is the empty string vanilla leaves,
          // so a reader who does not already know what it does has nothing to
          // hover for; with a date the raw day is the more useful line and it
          // keeps the row above.
          dataSet={props.value === null ? { tip: props.openLabel } : undefined}
          onPress={props.onToggle}
          onHoverIn={() => setHovered(true)}
          onHoverOut={() => setHovered(false)}
          style={
            props.value === null
              ? [styles.controlEmpty, hovered && styles.controlEmptyOn]
              : [styles.control, hovered && styles.controlOn]
          }
          testID={`${props.testID}-open`}
        >
          {props.value === null ? (
            <Text style={[styles.glyph, hovered && styles.glyphOn]} aria-hidden>
              {props.icon('far fa-calendar')}
            </Text>
          ) : (
            // ⚠️ `said`, NEVER `value` — `open.textContent = said`
            // (`task-drawer.js:4664`).
            <Text style={[styles.label, props.overdue && styles.labelOverdue]} numberOfLines={1}>
              {props.said}
            </Text>
          )}
        </Pressable>
      }
      open={props.open}
      onToggle={props.onToggle}
      align="right"
      testID={props.testID}
    >
      {props.schedulePicker !== undefined ? (
        <View style={styles.panel}>
          {/* ⚠️ OK SHUTS THIS PANEL TOO — the same one fix as the property
              grid's own schedule row above, because it is the same panel:
              vanilla's `commit()` calls `close()` at
              `web/schedule/picker.ts:2490` whichever control borrowed it
              (`task-drawer.js:11634-11640`'s "a sub-task row or a list cell
              BORROWS it"). `props.onToggle` is what closes here — it is only
              reachable while the popover is open, so the flip always lands on
              closed, and the row's own wiring (`onToggleDate`, this file's
              own `SubtasksList`) hands `onOpenRowSchedule(null)` back to Tier
              B on the way, exactly as `onCloseDate` does.
              ⚠️ AND ONLY IF IT COMMITTED — FIXER ROUND, DEFECT 1, the same
              correction as the property grid's, for the same reason and
              against the same two vanilla returns (`:2466-2468`,
              `:2470-2474`). A borrowed panel refuses a start after its due
              date exactly as the owned one does; closing over that refusal
              would discard the row's edit with the sentence explaining it
              unpainted.
              ⚠️ `onToggle` HERE IS A CANCEL, and that is deliberate rather
              than incidental: it is the row's own `onToggleDate`, which now
              puts the borrowed draft back before it closes. On this path the
              draft has just been committed, so there is nothing to put back —
              `baseline` is what the panel opened against and the commit did
              not move it (`web/schedule/picker.ts:2500-2504`: "THE BASELINE DOES
              NOT MOVE HERE"), so the cancel is a no-op and the re-ask that
              follows the write is what re-seeds both. */}
          {/* ⚠️ THROUGH THE FRAME — the same hoist the property grid's own
              panel takes, and for the same scroller. See `HoistPanel`. */}
          {(props.hoist ?? inFlow)(
            <SchedulePicker
              {...props.schedulePicker}
              onOk={() => {
                if (props.schedulePicker?.onOk() === true) props.onToggle();
              }}
              testID={`${props.testID}-schedule`}
            />
          )}
        </View>
      ) : (
        <>
          {props.datePicker !== undefined && (
            <ScheduleCalendar
              which="due"
              calc={props.datePicker.calc}
              chosen={props.value}
              paired={null}
              today={props.datePicker.today}
              labels={props.datePicker.labels}
              glyphs={props.datePicker.glyphs}
              onPick={props.onPick}
              testID={`${props.testID}-calendar`}
            />
          )}
          {props.value !== null && (
            <Pressable role="button" onPress={props.onClear} style={styles.clear} testID={`${props.testID}-clear`}>
              <Text style={styles.clearText}>{props.clearLabel}</Text>
            </Pressable>
          )}
        </>
      )}
    </PopoverField>
  );
}

/**
 * ⚠️ FIX ROUND — NEW. A row's own "assign" — `task-drawer.js`'s own
 * `subtaskAssignControl()`, opening an inline popover under itself
 * (`PopoverField`/`PopoverList`, the SAME idiom the four "+" pickers use,
 * matching vanilla's own `tasks-subtask-assign-drop`) instead of the shared
 * `AddPicker` MODAL. Shared by every row AND the composer.
 */
function SubtaskAssignControl(props: {
  /**
   * ⚠️ `initials` OPTIONAL. A real row's own assignee is a full server
   * person; the composer's is a DRAFT — `TaskDetailSubtaskComposerProps.
   * assigneeLabel` carries only a name, nothing to draw a disc from until
   * the sub-task exists. A missing/blank `initials` draws the name as text
   * instead of `Avatar`, same idea as vanilla's own `paintComposerAssignee()`
   * doing less than `subtaskAssignControl()`'s row for the same reason.
   */
  assignee: { name: string; initials?: string; avatar?: string | null } | null;
  /** Compared against each option's own `id` to mark the current choice. `null` when there is nothing to compare (the composer's draft — see `assignee`'s own docblock). */
  assignedTo: number | null;
  open: boolean;
  onToggle: () => void;
  onPick: (id: number | string) => void;
  options: TaskDetailPickerOption[];
  openLabel: string;
  unassignedLabel: string;
  /** ⚠️ POPOVER FIX PASS — NEW. See `TaskDetailSubtasksProps.assigneeSearchPlaceholder`'s own docblock. `undefined` draws no search box. */
  searchPlaceholder?: string;
  icon: (glyph: string) => React.ReactNode;
  testID: string;
}): React.ReactElement {
  const tokens = useTokens();
  /** See `SubtaskDateControl`'s own note — the hover recolours the glyph too. */
  const [hovered, setHovered] = useState(false);

  const styles = StyleSheet.create({
    control: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 13 },
    controlEmpty: { borderWidth: 1, borderStyle: 'dashed', borderColor: tokens['line-strong'] },
    // ⚠️ `.tasks-subtask-person:not(.is-named):hover`
    // (`app-drawer.css:2824-2828`) — the SAME rule the empty date ring wears,
    // written once in vanilla for both.
    controlEmptyOn: { borderColor: tokens.accent },
    glyph: { fontFamily: tokens['font-sans'], fontSize: 11, color: tokens.faint },
    glyphOn: { color: tokens['accent-deep'] },
    label: { fontFamily: tokens['font-sans'], fontSize: 11, color: tokens.faint, maxWidth: 64 },
  });

  // ⚠️ "Unassigned" FIRST AND ALWAYS PRESENT — `fillAssignMenu()`'s own line
  // (`task-drawer.js:4420-4423`): "taking work off somebody is as ordinary an
  // act as giving it to them, and a menu of names alone offers no way back."
  // It is the one row with no face: it is not a person.
  const options: Array<{
    id: number | string;
    label: string;
    current?: boolean;
    face?: { initials: string; avatar?: string | null; team?: boolean };
  }> = [
    { id: 'unassigned', label: props.unassignedLabel, current: props.assignedTo === null },
    ...props.options.map((option) => ({ ...option, current: String(option.id) === String(props.assignedTo) })),
  ];

  const hasDisc = props.assignee !== null && props.assignee.initials !== undefined && props.assignee.initials !== '';

  return (
    <PopoverField
      trigger={
        <Pressable
          role="button"
          accessibilityLabel={props.assignee !== null ? props.assignee.name : props.openLabel}
          accessibilityState={{ expanded: props.open }}
          aria-haspopup="true"
          // ⚠️ THE STYLED BUBBLE, WHERE VANILLA LEAVES THE BROWSER'S — asked
          // for on 2026-09-09, and it is a deliberate step past
          // `subtaskAssignControl()`'s own `button.title = named ?
          // sub.assignee_name : t('subtask_assign')` (`task-drawer.js:4812`).
          // Same words, same two cases; what changes is the shape, so this
          // control and the deadline beside it answer a hover the same way.
          dataSet={{
            tip: props.assignee !== null ? props.assignee.name : props.openLabel,
          }}
          onPress={props.onToggle}
          onHoverIn={() => setHovered(true)}
          onHoverOut={() => setHovered(false)}
          style={[
            styles.control,
            props.assignee === null && styles.controlEmpty,
            props.assignee === null && hovered && styles.controlEmptyOn,
          ]}
          testID={`${props.testID}-open`}
        >
          {hasDisc ? (
            <Avatar initials={props.assignee!.initials!} avatar={props.assignee!.avatar ?? null} size={24} />
          ) : props.assignee !== null ? (
            <Text style={styles.label} numberOfLines={1} testID={`${props.testID}-value`}>
              {props.assignee.name}
            </Text>
          ) : (
            <Text style={[styles.glyph, hovered && styles.glyphOn]} aria-hidden>
              {props.icon('far fa-user')}
            </Text>
          )}
        </Pressable>
      }
      open={props.open}
      onToggle={props.onToggle}
      align="right"
      testID={props.testID}
    >
      <PopoverList
        options={options}
        onPick={props.onPick}
        // ⚠️ THE TICK `fillAssignMenu()` APPENDS TO THE CHOSEN ROW —
        // `task-drawer.js:4454-4462`, `'fas fa-check tasks-assign-mark'`. The
        // rows already carried `current` (and therefore
        // `accessibilityState.checked` and `PopoverList`'s own bold), but
        // vanilla's own marking is this glyph and it was simply not drawn.
        currentMark={props.icon('fas fa-check')}
        testID={`${props.testID}-options`}
        search={props.searchPlaceholder === undefined ? undefined : { placeholder: props.searchPlaceholder }}
      />
    </PopoverField>
  );
}

/**
 * One icon-only control on a sub-task row — the chevron and the ⋯.
 *
 * ⚠️ ITS OWN COMPONENT FOR `MetaAction`'s REASON, ONE CONTROL SMALLER. Both of
 * these recolour their GLYPH on their own hover (`.tasks-subtask-open:hover {
 * background: var(--surface-2); color: var(--ink) }`, `app-drawer.css:2925`;
 * `.tasks-rowmenu:hover`, `app.css:12144`), and a `Pressable`'s style function
 * styles the pressable, never a child — so the hover has to be held rather
 * than read. Module-level, so a re-render of the row does not remount it and
 * drop the hover mid-point.
 */
function RowIconButton(props: {
  label?: string;
  /**
   * ⚠️ THE STYLED BUBBLE INSTEAD OF THE BROWSER'S, for the one button asked
   * for on 2026-09-09 — the row's own chevron. The native `title` goes with
   * it rather than sitting underneath: `task-place.blade.php:50-55`'s own
   * reason for never having both is that *"the styled instant one and the
   * browser's delayed native one … reads as one of them being broken"*.
   * `aria-label` still names the button either way, since UIkit's tip is a
   * `title`-less div a screen reader is not given.
   */
  tooltip?: string;
  hasPopup?: boolean;
  dataSet?: Record<string, string | number>;
  onPress: () => void;
  style: StyleProp;
  styleOn: StyleProp;
  glyphStyle: StyleProp;
  glyphStyleOn: StyleProp;
  glyph: React.ReactNode;
  testID: string;
}): React.ReactElement {
  const [hovered, setHovered] = useState(false);
  const tip = props.tooltip;

  return (
    <Pressable
      role="button"
      aria-haspopup={props.hasPopup === true ? 'true' : undefined}
      accessibilityLabel={props.label}
      title={tip === undefined ? props.label : undefined}
      dataSet={tip === undefined ? props.dataSet : { ...props.dataSet, tip }}
      onPress={props.onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={hovered ? [props.style, props.styleOn] : props.style}
      testID={props.testID}
    >
      <Text style={hovered ? [props.glyphStyle, props.glyphStyleOn] : props.glyphStyle} aria-hidden>
        {props.glyph}
      </Text>
    </Pressable>
  );
}

/**
 * ONE SUB-TASK ROW — `renderSubtasks()`'s own row-drawing closure,
 * `task-drawer.js:4962-5195`, in the order that function draws it: the grip
 * (or the gutter standing in for it), the tick, the name, the nested-children
 * badge, the deadline, the assignee, the chevron and the ⋯.
 *
 * ⚠️ ITS OWN COMPONENT BECAUSE THE HOVER HAS TO REACH CHILDREN, which is
 * exactly `AttachmentList.tsx`'s own `MetaAction` argument. Three of vanilla's
 * rules key off `.tasks-subtask:hover` or a child's own `:hover` and none of
 * them can be written as a `Pressable` style function, because the element
 * that CHANGES is not the element hovered:
 *   - `.tasks-subtask:hover .tasks-grip { opacity: 1 }` (`app.css:11444`) —
 *     the ROW is hovered, the GRIP changes.
 *   - `.tasks-subtask-rename:hover, :focus { border-bottom-color:
 *     var(--accent) }` (`app-drawer.css:2982`) — an `<input>`, which
 *     `@piju/ui` exposes no hover route on at all.
 *   - `.tasks-check:hover:not(:disabled) { border-color: var(--forest) }`
 *     (`app.css:593`) — this one IS the pressable, and uses the style
 *     function.
 * `onHoverIn`/`onHoverOut` on the row hold the first two; module-level rather
 * than nested in `SubtasksList`'s body for `MetaAction`'s own stated reason
 * ("would remount every row on each render and drop the hover mid-point").
 *
 * ⚠️ AND IT IS A `Pressable` WITH NO `onPress`, `role="listitem"` AND
 * `tabIndex={-1}`. It is not a control and must not be announced or reached as
 * one; the hover callbacks are the only thing being borrowed. Verified against
 * `react-native-web/dist/modules/usePressEvents/PressResponder.js`: its
 * `onClick` stops propagation but a missing `onPress` makes that inert, its
 * `onContextMenu` stops nothing at all unless `onLongPress` is set AND the
 * pointer is touch (`:319-336`) — which is why the RIGHT-CLICK menu below
 * works — and neither it nor the responder system touches the native
 * `pointerdown`, which is what `resources/js/web/drag/engine.ts` binds on the container.
 */
function SubtaskRow(props: {
  subtask: TaskDetailSubtask;
  list: TaskDetailSubtasksProps & { icon: (glyph: string) => React.ReactNode };
  /** See `TaskDetailViewProps.pointerIsCoarse` — it decides where the drag handle lives. */
  pointerIsCoarse: boolean;
  /**
   * ⚠️ THE LAST ROW WEARS NO RULE — settled with the user 2026-09-08, and a
   * DEPARTURE from vanilla rather than parity with it: `.tasks-subtask` drew
   * no border at all, and the React port answered that with a boxed row per
   * sub-task (rounded, outlined, on `--surface`), which read as a stack of
   * cards rather than a list. The list is a list: one hairline BETWEEN rows,
   * none under the last, so the block ends where the rows end instead of
   * drawing a rule against the composer below it.
   */
  last: boolean;
  draggable: boolean;
  dateOpen: boolean;
  onToggleDate: () => void;
  onCloseDate: () => void;
  assignOpen: boolean;
  onToggleAssign: () => void;
  onCloseAssign: () => void;
  icon: (glyph: string) => React.ReactNode;
  testID: string;
}): React.ReactElement {
  const tokens = useTokens();
  const list = props.list;
  const subtask = props.subtask;
  const done = subtask.completedAt !== null;
  const canEdit = list.viewerCanEdit;
  const [hovered, setHovered] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  /**
   * What a refusal — or an empty box — puts back. `saveSubtaskTitle()`'s own
   * `input.defaultValue` (`task-drawer.js:10438`), kept in a ref for the same
   * reason it lives on the DOM node there: it is the LAST COMMITTED name, not
   * the keystroke stream, and it must survive re-renders without being one.
   */
  const committed = useRef(subtask.title);
  const typed = useRef(subtask.title);

  if (committed.current !== subtask.title && !titleFocused) {
    committed.current = subtask.title;
    typed.current = subtask.title;
  }

  const rowAbove = props.dateOpen || props.assignOpen;

  const styles = StyleSheet.create({
    // ⚠️ See this file's own top docblock on the stacking-context hazard —
    // each row is its own flex-column sibling, so a LATER row paints over an
    // EARLIER row's open date/assignee popover unless the open one is lifted.
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6.4,
      paddingHorizontal: 8,
      position: 'relative',
      zIndex: 0,
    },
    // ⚠️ A RULE BETWEEN ROWS, NOT A BOX AROUND EACH — see `last`'s own
    // docblock above. Written as its own style rather than a conditional
    // inside `row` so the composer below can stay boxless without either
    // rule having to know about the other.
    rowRule: {
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
    },
    rowAbove: { zIndex: 30 },
    /**
     * The reordering handle — `.tasks-grip` (`app.css:11424-11436`):
     * `color: var(--faint)`, `cursor: grab`, `font-size: .7rem`, and
     * `opacity: 0` with `transition: opacity .12s ease` until the row is
     * hovered (`:11444`).
     *
     * ⚠️ IN FLOW, AND THAT IS A DEPARTURE FROM VANILLA'S DESKTOP RULE —
     * recorded, not slipped in. `.tasks-subtask > .tasks-grip` is
     * `position: absolute; right: 100%` on a fine pointer so the handle hangs
     * in the panel's padding and the rows are not indented for a control
     * nobody can see; the coarse-pointer block (`app.css:11537-11541`) puts it
     * back `position: static`. Two things make static the honest choice here:
     * this port's rows are BORDERED boxes (a pre-existing deviation this round
     * leaves standing), so a handle at `right: 100%` would float outside the
     * box rather than inside the row it belongs to; and the composer below
     * already reserves the same 18px gutter (`SubtaskComposer`'s own
     * `styles.gutter`), so with the rows starting at the tick the composer's
     * placeholder was a notch right of every name above it — the exact
     * misalignment `.tasks-grip-gap` exists to prevent, arrived at from the
     * other side.
     *
     * ⚠️ 17.6 IS `.tasks-grip-gap`'s OWN `flex: 0 0 1.1rem`, written out rather
     * than rounded to 18 — the composer's gutter below is the same number for
     * the same reason, and the two have to agree to the pixel or the
     * placeholder sits off the names it is typed into.
     */
    /**
     * ⚠️ OUT OF FLOW ON A MOUSE, IN FLOW ON A FINGER — `.tasks-subtask >
     * .tasks-grip` (`app.css:11475-11489`) and its coarse-pointer counterpart
     * (`:11511-11541`). An earlier round put it permanently in flow and said
     * why: this port's rows were BORDERED boxes, so a handle at `right: 100%`
     * would float outside the box rather than inside the row. The rows lost
     * that box on 2026-09-08, so the reason went with it — and both halves of
     * what it cost turned up as reader-reported gaps in the same sentence.
     *
     * On a fine pointer the handle hangs in the panel's own padding —
     * `app.css`'s own words: *"Reserved in flow, the handle and the gap
     * standing in for it pushed every sub-task 25px right of the 'SUB-TASKS'
     * heading above them — a permanent indent on every row, paid for a control
     * that is invisible until the pointer is over it."* That indent is the
     * *"too much free space on the left"*.
     *
     * On a coarse pointer it comes back into the line at 40px and stops being
     * transparent: *"There is no hover on a touch screen, and there the grip is
     * the ONLY way to drag — an invisible one is no control at all."* That is
     * the *"sub-tasks are not draggable on mobile"*: the handle was there, 17.6
     * wide, at `opacity: 0`, waiting for a hover a phone never sends.
     */
    grip: {
      width: 17.6,
      alignSelf: 'stretch',
      alignItems: 'center',
      justifyContent: 'center',
      // ⚠️ `cursor: grab` IS UNREACHABLE HERE and is reported rather than
      // approximated: `packages/ui/style.ts` REFUSES `cursor` outright ("a
      // native surface has no cursor"), so `.tasks-grip`'s own `cursor: grab`
      // / `:active { cursor: grabbing }` pair has no Tier A spelling. The
      // glyph still says what the control is.
      // `touch-action: none` — `app.css`'s own note: it "appears on the GRIP
      // and nowhere else. On the item it would tell the browser the page does
      // not scroll wherever there are cards."
      touchAction: 'none',
      opacity: 0,
      transitionProperty: 'opacity',
      transitionDuration: '0.12s',
      transitionTimingFunction: 'ease',
    },
    gripOn: { opacity: 1 },
    // `position: absolute; right: 100%; margin-right: .1rem; width: .9rem;
    // top: 0; bottom: 0` — the fine-pointer rule, whole.
    gripFine: {
      position: 'absolute',
      right: '100%',
      marginRight: 1.6,
      width: 14.4,
      top: 0,
      bottom: 0,
      alignSelf: 'auto',
    },
    // `min-width: 40px; min-height: 40px; opacity: 1; font-size: .9rem` — *"40,
    // the product's coarse minimum"*.
    gripCoarse: {
      width: 'auto',
      minWidth: 40,
      minHeight: 40,
      opacity: 1,
    },
    gripGlyphCoarse: {
      fontSize: 14.4,
    },
    gripGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.faint,
    },
    /**
     * ⚠️ NOT A CONTROL — THE ABSENCE OF ONE. `.tasks-grip-gap`'s own reason
     * (`task-drawer.js:5015-5019`): "A row that may not be dragged still holds
     * the gutter, or its tick, name and dates sit a notch left of every row
     * that can be, and the composer under them lines up with neither."
     */
    gripGap: { width: 17.6, minWidth: 40 },
    // ⚠️ `renderSubtasks()`'s own tick (`task-drawer.js:5027-5040`) — a
    // completion control, never `uk-checkbox`, disabled on the PARENT's complete right.
    // `.tasks-check` (`app.css:573-592`): 18px, `border: 1.5px solid
    // var(--line-strong)`, `border-radius: 6px`, `background: var(--surface)`.
    tick: {
      width: 18,
      height: 18,
      borderRadius: 6,
      borderWidth: 1.5,
      borderStyle: 'solid',
      alignItems: 'center',
      justifyContent: 'center',
      // `.tasks-subtask-check { margin-right: .1rem }` (`app.css:8291`).
      marginRight: 1.6,
      transitionProperty: 'border-color, background-color',
      transitionDuration: '0.12s',
      transitionTimingFunction: 'ease',
    },
    tickGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 15,
    },
    /**
     * The name, as a box you may correct — `.tasks-subtask-rename`
     * (`app-drawer.css:2962-2985`) over `.tasks-subtask-title`
     * (`app.css:7776-7788` + `app-drawer.css:2937-2942`). Borderless except
     * for a 1px bottom edge that is transparent until the pointer or the caret
     * arrives, which is that rule's own words: "IT HAS TO LOOK LIKE THE BUTTON
     * IT REPLACES until it is reached for. A sub-task list where every row
     * wears a visible input is a form, not a list."
     */
    title: {
      /**
       * ⚠️ `flex: 0 1 auto`, NOT `flex: 1` — AND IT IS A RIGHT-CLICK FIX, NOT
       * A LAYOUT ONE. `.tasks-subtask-rename`'s own `@supports (field-sizing:
       * content)` block (`app-drawer.css:3000-3020`) states the whole reason:
       * "THE BOX IS THE WIDTH OF THE NAME, NOT OF THE ROW … Filling the row
       * meant most of a sub-task line was a text field, so a press aimed at
       * 'this sub-task' put a caret in a name nobody meant to rename, and a
       * right-click aimed at the row hit an <input> and got the browser's own
       * text-editing menu instead of web/menu/row.ts's. The dead space it leaves
       * belongs to the <li>, which is what those two gestures want."
       * `web/menu/row.ts`'s `standsDownFor()` (`:5690-5700`) is the other half of
       * that receipt: it hands any right-click whose nearest ancestor is an
       * `input`/`textarea`/`select`/`a` back to the browser.
       *
       * The `field-sizing` half is `@piju/ui`'s own `sizesToContent` prop —
       * "IT IS A PROP AND NOT A STYLE, BECAUSE IT IS A SIZING *MODE* AND REACT
       * NATIVE HAS NO NAME FOR IT" — set on the field below. `maxWidth` is the
       * cap that prop's own docblock says to pair with it.
       */
      flexGrow: 0,
      flexShrink: 1,
      flexBasis: 'auto',
      minWidth: 0,
      maxWidth: '100%',
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.ink,
      backgroundColor: 'transparent',
      borderWidth: 0,
      borderBottomWidth: 1,
      borderStyle: 'solid',
      borderBottomColor: 'transparent',
      borderRadius: 0,
      // `.tasks-subtask-rename`'s own `padding: .12rem .28rem; margin: -.12rem
      // -.28rem` — the box grows around the words rather than moving them.
      paddingVertical: 1.92,
      paddingHorizontal: 4.48,
      marginVertical: -1.92,
      marginHorizontal: -4.48,
      // ⚠️ `.tasks-subtask-rename`'s own `cursor: text` NEEDS NO SPELLING
      // HERE (and could not have one — `packages/ui/style.ts` refuses
      // `cursor`): this renders a real `<input>`, which the browser already
      // gives a caret cursor. The rule exists in vanilla only to UNDO the
      // `pointer` `.tasks-subtask-title` hands down to the button form.
    },
    /** `.tasks-subtask-rename:hover, :focus { border-bottom-color: var(--accent) }`. */
    titleUnderlined: { borderBottomColor: tokens.accent },
    /**
     * `.tasks-subtask.is-done .tasks-subtask-title` (`app.css:8283-8286`):
     * "Struck through AND faded: colour alone is not a state anybody can
     * name."
     */
    titleDone: { textDecorationLine: 'line-through', color: tokens.faint },
    /**
     * ⚠️ THE SPACE THE NAME NO LONGER FILLS, AND IT IS THE POINT. With the box
     * only as wide as the words, something has to hold the trailing controls
     * against the right edge — vanilla's own `@supports` block does it with
     * `.tasks-subtask > .tasks-subtask-date { margin-left: auto }` ("The gap
     * does the growing now"). A margin cannot go there here: the date control
     * IS its own `PopoverField`, whose `position: relative; zIndex` is what
     * lifts an open calendar over the row's later siblings, and wrapping it to
     * hang a margin off would trap that popover in a fresh stacking context at
     * `zIndex: 0`. An empty flex child does the same job and holds nothing to
     * trap.
     *
     * ⚠️ AND THE DEAD SPACE IS THE ROW'S, which is what the right-click and
     * the long press want — see `title` above.
     */
    spacer: { flex: 1 },
    /** The read-only form of the same name — a button that also opens the row. */
    titleButton: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
    },
    titleButtonText: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.ink,
    },
    /**
     * A row with children of its own — `.tasks-subtask-nested`
     * (`app-drawer.css:2897-2905`): `font-size: .68rem`, `font-weight: 700`,
     * `color: var(--faint)`, `gap: .2rem`, and the branch glyph LEADS because
     * "the number is the point, so it leads with a branch rather than with a
     * word there is no room for."
     */
    nested: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3.2,
    },
    nestedText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      fontWeight: 700,
      color: tokens.faint,
    },
    /**
     * The chevron — `.tasks-subtask-open` (`app-drawer.css:2910-2926`):
     * 1.4rem square, `border-radius: 6px`, `color: var(--faint)`,
     * `font-size: .7rem`, and on hover `background: var(--surface-2); color:
     * var(--ink)`.
     */
    open: {
      width: 22.4,
      height: 22.4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
    },
    openOn: { backgroundColor: tokens['surface-2'] },
    openGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.faint,
    },
    openGlyphOn: { color: tokens.ink },
    /**
     * The ⋯ — `.tasks-rowmenu` (`app.css:12114-12147`), the row's sixth
     * control (`task-drawer.js:5164-5186`). 24px square, a 7px radius, a
     * `.82rem` = 13.12px glyph, `--faint`, and `opacity: .45` until the ROW is
     * hovered (`.tasks-subtask:hover .tasks-rowmenu`) — which is why the row's
     * own `hovered` reaches it rather than the button's own style function.
     * Its own hover adds `background: var(--surface-2); color: var(--ink)`.
     */
    menu: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      opacity: 0.45,
      transitionProperty: 'opacity, background-color',
      transitionDuration: '0.12s',
      transitionTimingFunction: 'ease',
    },
    menuLit: { opacity: 1 },
    menuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.faint,
    },
    menuGlyphOn: { color: tokens.ink },
    /** The read-only fallbacks, unchanged — drawn only for a reader who may not edit. */
    due: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens.faint,
    },
    // `.tasks-subtask-date.is-overdue .tasks-date-label` (`app-drawer.css:2832`)
    // — the wrapper takes `is-overdue` in BOTH arms of `subtaskDateControl()`,
    // so a reader who may not edit sees a late date in `--brick` too.
    dueOverdue: { color: tokens.brick },
    assigneeName: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens.faint,
    },
  });

  /**
   * Commit a rename — `saveSubtaskTitle()` (`task-drawer.js:10436-10493`),
   * with its two silent refusals kept exactly: a name nobody changed sends
   * nothing ("a toast for every row the reader tabbed through is noise"), and
   * an empty one is put back rather than posted ("AN EMPTY NAME IS NOT A
   * RENAME").
   */
  function commitTitle(): void {
    const wanted = typed.current.trim();

    if (wanted === '' || wanted === committed.current) {
      typed.current = committed.current;

      return;
    }

    committed.current = wanted;
    list.onRename?.(subtask.id, wanted);
  }

  return (
    <Pressable
      // ⚠️ NOT A BUTTON. See this component's own docblock: the press
      // machinery is borrowed for `onHoverIn`/`onHoverOut` and nothing else.
      role="listitem"
      tabIndex={-1}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      /**
       * ⚠️ WHAT THE RIGHT-CLICK MENU READS, AND THE OPT-IN THAT LETS IT FIND
       * THIS ROW AT ALL. `web/menu/row.ts`'s `MENU_TARGETS` (`:178-195`) pairs a
       * CLASS with `[data-task-id]` on every Blade branch and carries exactly
       * one class-less member for React rows — `[data-task-row][data-task-id]`
       * — because "`@piju/ui` exposes no `className`, so a Tier A row cannot
       * wear `.tasks-row` even in principle". The other four are `stateOf()`'s
       * own reads (`web/menu/row.ts`), each with its reason written on
       * `renderSubtasks()`'s own `li` (`task-drawer.js:4964-4993`):
       * `data-can-edit` is the PARENT's right ("My tasks and search
       * deliberately declare no page-wide edit right, where the fallback is
       * `false`"), `data-done` because `stateOf()` reads a CLASS otherwise and
       * a React row has none, `data-task-type` for "Convert to"'s tick, and
       * `data-priority` for the Priority flyout's ("Empty is the honest answer
       * for a null").
       *
       * ⚠️ `data-subtask-row` IS THIS PORT'S OWN, and it is the drag engine's
       * `itemSelector`, not the menu's — `web/app/task/subtaskDrag.ts`. Kept
       * separate from `data-task-row` deliberately: that one is a claim about
       * identity that every React task row in the product makes, and widening
       * the drag to all of them would be a different decision.
       */
      dataSet={{
        taskRow: '',
        subtaskRow: '',
        taskId: String(subtask.id),
        taskType: subtask.type,
        canEdit: canEdit ? '1' : '0',
        done: done ? '1' : '0',
        priority: subtask.priority ?? '',
      }}
      style={[styles.row, !props.last && styles.rowRule, done && { opacity: 0.6 }, rowAbove && styles.rowAbove]}
      testID={props.testID}
    >
      {/* ⚠️ THE HANDLE, OR THE GUTTER THAT STANDS IN FOR IT —
          `task-drawer.js:5005-5025`. `aria-hidden` on both: neither is a
          control a reader is offered, and the drag is the mouse's and the
          finger's alone. */}
      {props.draggable ? (
        <View
          style={[
            styles.grip,
            props.pointerIsCoarse ? styles.gripCoarse : styles.gripFine,
            hovered && styles.gripOn,
          ]}
          dataSet={{ subtaskGrip: '' }}
          aria-hidden
          testID={`${props.testID}-grip`}
        >
          {/* ⚠️ THE TOOLTIP SITS ON THE GLYPH, not on the box around it, and
              only because `ViewProps` carries no `title` while `TextProps`
              does. Vanilla puts `t('drag_hint')` on the aria-hidden span
              itself (`task-drawer.js:5009`); the words are the same and so is
              the aria-hidden subtree they live in. */}
          <Text
            style={props.pointerIsCoarse ? [styles.gripGlyph, styles.gripGlyphCoarse] : styles.gripGlyph}
            title={list.dragHintLabel}
            aria-hidden
          >
            {props.icon('fas fa-grip-vertical')}
          </Text>
        </View>
      ) : (
        /* ⚠️ NOT RENDERED AT ALL ON A MOUSE, NEVER MERELY NARROWED —
           `.tasks-subtask > .tasks-grip-gap { display: none }` (`app.css:
           11503-11504`) and its own reason: *"The row is a flex line with a
           `gap`, and a gap is charged between every pair of items that are
           still IN the line — so an item shrunk to nothing still buys 7px of
           space beside itself."* */
        props.pointerIsCoarse && <View style={styles.gripGap} aria-hidden />
      )}

      <Pressable
        role="checkbox"
        accessibilityState={{ checked: done, disabled: !list.viewerCanComplete }}
        accessibilityLabel={subtask.title}
        disabled={!list.viewerCanComplete}
        onPress={() => list.onToggleComplete(subtask.id, !done)}
        // ⚠️ `--forest`, NOT `--accent`, BOTH TIMES. `.tasks-check:checked`
        // (`app.css:616-618`) fills with `var(--forest)` and
        // `.tasks-check:hover:not(:disabled)` (`:593`) borders with it — this
        // is the product's "done" green everywhere, and a prior round drew
        // both in the accent instead. `--line-strong` is the resting border,
        // never `--line`.
        style={({ hovered: over }) => [
          styles.tick,
          {
            borderColor: done ? tokens.forest : over && list.viewerCanComplete ? tokens.forest : tokens['line-strong'],
            backgroundColor: done ? tokens.forest : 'transparent',
          },
          !list.viewerCanComplete && { opacity: 0.45 },
        ]}
        testID={`${props.testID}-complete`}
      >
        {done && (
          <Text style={[styles.tickGlyph, { color: tokens.surface }]} aria-hidden>
            {props.icon('fas fa-check')}
          </Text>
        )}
      </Pressable>

      {/* ⚠️ THE NAME IS EDITED WHERE IT IS READ, and the split is
          `task-drawer.js:5060-5094`'s exactly. An editor gets an <input> and
          the CHEVRON becomes the only way in ("a control that is secretly a
          link cannot also be a text box — the first click would have opened
          the sub-task instead of placing a caret"); a reader who may not
          rename gets a button that still opens, "because a reader who may not
          rename a sub-task has no other use for its name". */}
      {canEdit && list.onRename !== undefined ? (
        <TextInput
          // ⚠️ KEYED ON THE COMMITTED NAME, AND SEEDED FROM IT TOO — NOT FROM
          // `subtask.title`. `@piju/ui`'s `TextInput` is uncontrolled by
          // design (its own docblock: "a controlled input's `onChangeText` can
          // drop a keystroke under React's own scheduling"), so the only way
          // to put a different value in the box is to remount it. Seeding from
          // the prop instead would remount the box with the STORED name the
          // instant a rename committed — the reader's own correction replaced
          // by the old words, for the length of one round trip. The reset
          // above is what lets the server win when it disagrees.
          key={`${subtask.id}-${committed.current}`}
          style={[styles.title, done && styles.titleDone, (hovered || titleFocused) && styles.titleUnderlined]}
          defaultValue={committed.current}
          sizesToContent
          maxLength={255}
          accessibilityLabel={list.renameLabel}
          onChangeText={(value) => {
            typed.current = value;
          }}
          onFocus={() => setTitleFocused(true)}
          onBlur={() => {
            setTitleFocused(false);
            commitTitle();
          }}
          // ⚠️ ENTER COMMITS BY BLURRING — `task-drawer.js:10505-10512`'s own
          // rule: "Blur fires `change` on a box whose value moved, so saving
          // on Enter as well would send the same rename twice."
          onSubmitEditing={() => commitTitle()}
          testID={`${props.testID}-title`}
        />
      ) : (
        <Pressable
          role="button"
          style={styles.titleButton}
          onPress={() => list.onOpen(subtask.id)}
          title={subtask.title}
          testID={`${props.testID}-title`}
        >
          <Text style={[styles.titleButtonText, done && styles.titleDone]} numberOfLines={1}>
            {subtask.title}
          </Text>
        </Pressable>
      )}

      {/* ⚠️ Sub-tasks nest, and the drawer lists ONE level — `task-drawer.js:
          5098-5115`: "a row with children of its own has to say so, or opening
          it is the only way to find out there is more underneath." */}
      {subtask.subtasksCount > 0 && (
        <View style={styles.nested} accessibilityLabel={list.nestedLabel} testID={`${props.testID}-nested`}>
          <Text style={styles.nestedText} title={list.nestedLabel} aria-hidden>
            {props.icon('fas fa-diagram-next')}
          </Text>
          <Text style={styles.nestedText} title={list.nestedLabel}>
            {subtask.subtasksCount}
          </Text>
        </View>
      )}

      {/* ⚠️ ONLY BESIDE THE RENAME BOX — see `styles.spacer`. The read-only
          title is `flex: 1 1 auto` exactly as `.tasks-subtask-title` is, so
          there is nothing left over for a spacer to hold.

          ⚠️ AND AFTER THE NESTED BADGE, NOT BEFORE IT. Vanilla hangs the gap on
          `.tasks-subtask-date` (`app-drawer.css:3018`), which is BELOW the
          badge in `renderSubtasks()`'s own order — the branch count belongs
          beside the name it counts for, not out at the right edge. */}
      {canEdit && list.onRename !== undefined && <View style={styles.spacer} aria-hidden />}

      {/* ⚠️ READ-ONLY FALLBACKS — drawn only while the container supplies no
          write for them (a reader who may not edit). */}
      {/* ⚠️ THE SAME `said`, AND THE SAME `title`, AS THE CONTROL BELOW —
          `subtaskDateControl()`'s own read-only arm (`task-drawer.js:4629-
          4646`): *"Read-only rows still say WHEN. A reader who cannot change a
          date is not a reader who should be shown a row with the date
          missing."* `flat.title = value` is the ISO, `flat.textContent = said`
          the words, and `.tasks-subtask-date.is-overdue` puts `--brick` on it
          whether or not anyone may edit. */}
      {list.onSetSubtaskDue === undefined && subtask.dueDate !== null && (
        <Text
          style={[styles.due, subtask.dueOverdue === true && styles.dueOverdue]}
          title={subtask.dueDate}
          testID={`${props.testID}-due`}
        >
          {subtask.dueSaid ?? subtask.dueDate}
        </Text>
      )}

      {list.onSetSubtaskAssignee === undefined &&
        (subtask.assignee !== null ? (
          <Avatar initials={subtask.assignee.initials} avatar={subtask.assignee.avatar} size={18} />
        ) : (
          <Text style={styles.assigneeName}>{list.unassignedLabel}</Text>
        ))}

      {list.onSetSubtaskDue !== undefined && (
        <SubtaskDateControl
          value={subtask.dueDate}
          // ⚠️ THE FALLBACK IS `labelFor()`'s OWN — see `TaskDetailSubtask.
          // dueSaid`. A container that has not (yet) loaded `web/dueLabel.ts`
          // draws the ISO, which is what the vanilla draws in the same window.
          said={subtask.dueSaid ?? subtask.dueDate ?? ''}
          overdue={subtask.dueOverdue === true}
          open={props.dateOpen}
          onToggle={props.onToggleDate}
          onPick={(ymd) => {
            list.onSetSubtaskDue?.(subtask.id, ymd);
            props.onCloseDate();
          }}
          onClear={() => {
            list.onSetSubtaskDue?.(subtask.id, null);
            props.onCloseDate();
          }}
          datePicker={list.datePicker}
          schedulePicker={list.rowSchedulePicker}
          hoist={list.hoistPanel}
          openLabel={list.dateOpenLabel ?? ''}
          clearLabel={list.clearDateLabel ?? ''}
          icon={props.icon}
          testID={`${props.testID}-due`}
        />
      )}

      {list.onSetSubtaskAssignee !== undefined && (
        <SubtaskAssignControl
          assignee={subtask.assignee}
          assignedTo={subtask.assignedTo}
          open={props.assignOpen}
          onToggle={props.onToggleAssign}
          onPick={(id) => {
            list.onSetSubtaskAssignee?.(subtask.id, id === 'unassigned' ? null : Number(id));
            props.onCloseAssign();
          }}
          options={list.assignOptions ?? []}
          openLabel={list.assigneeOpenLabel ?? ''}
          unassignedLabel={list.unassignedLabel}
          searchPlaceholder={list.assigneeSearchPlaceholder}
          icon={props.icon}
          testID={`${props.testID}-assignee`}
        />
      )}

      {/* ⚠️ THE ROW'S OWN WAY IN — `task-drawer.js:5139-5155`. "The title
          opens it too — and did before this — but a title that is secretly a
          link is not an affordance, and on a row that now carries two pickers
          it is the one press whose target has to be unambiguous." For an
          editor it is the ONLY way in, because the title is a text box. */}
      <RowIconButton
        label={list.openLabelFor?.(subtask) ?? list.openLabel}
        tooltip={list.openLabel}
        onPress={() => list.onOpen(subtask.id)}
        style={styles.open}
        styleOn={styles.openOn}
        glyphStyle={styles.openGlyph}
        glyphStyleOn={styles.openGlyphOn}
        glyph={props.icon('fas fa-chevron-right')}
        testID={`${props.testID}-open`}
      />

      {/* ⚠️ AND THE ⋯, WHICH OPENS `web/menu/row.ts`'s REAL ROW MENU — see
          `TaskDetailSubtasksProps.onRowMenu`. `data-row-menu-for` is how the
          CONTAINER finds this button to measure it; `data-row-menu` is the
          attribute the module's own delegated listener binds by, kept so the
          two doors name the same button even though the press is React's. */}
      {list.onRowMenu !== undefined && (
        <RowIconButton
          label={list.rowMenuLabel}
          // ⚠️ THE SAME BUBBLE AS THE CHEVRON BESIDE IT (2026-09-09), past
          // `task-drawer.js:5200`'s own `more.title = t('row_menu')`. Two
          // neighbouring icon buttons answering a hover in two different
          // shapes is the thing `boardButton()`'s own note calls *"two kinds
          // of tooltip on one page … two kinds of control"*.
          tooltip={list.rowMenuLabel}
          hasPopup
          dataSet={{ rowMenu: '', rowMenuFor: String(subtask.id) }}
          onPress={() => list.onRowMenu?.(subtask.id)}
          // ⚠️ TWO HOVERS, AND THEY ARE DIFFERENT RULES. `.tasks-subtask:hover
          // .tasks-rowmenu { opacity: 1 }` is the ROW's (`app.css:12138`) —
          // the button fades in with the rest of the row's furniture — while
          // `.tasks-rowmenu:hover` (`:12144`) is the BUTTON's own and is what
          // adds the ground and the darker glyph.
          style={[styles.menu, hovered && styles.menuLit]}
          styleOn={[styles.menuLit, styles.openOn]}
          glyphStyle={styles.menuGlyph}
          glyphStyleOn={styles.menuGlyphOn}
          glyph={props.icon('fas fa-ellipsis')}
          testID={`${props.testID}-menu`}
        />
      )}
    </Pressable>
  );
}

/**
 * The sub-task composer — the next line of the list, not a form under it.
 * `task-detail.blade.php:1330-1420`'s own row shape: a grip-gutter-width
 * placeholder so the title aligns with sub-task NAMES, then the title
 * field, then a date control and an assignee control that both hold their
 * answer until submit.
 *
 * ⚠️ FIX ROUND — DEFECT 3, THEN REVERSED 2026-09-08. `row` was given the
 * SAME border/background/radius `SubtasksList`'s own `styles.row` gave every
 * sub-task row, on the reasoning that "the next line of the list" means
 * matching the rows as they actually are. The rows have since lost the box
 * (see `SubtaskRow`'s own `last` docblock — settled with the user), so this
 * line follows them back out of it and `task-detail.blade.php:1330-1420`'s
 * own comment governs again on its own terms: "a rounded field directly
 * under six BORDERLESS rows is the one thing in the block with a frame
 * around it". No rule under it either — it is the last line of the block.
 *
 * ⚠️ FIX ROUND — DEFECTS 4/5. The date and assignee controls are now
 * `SubtaskDateControl`/`SubtaddAssignControl` — the SAME two components
 * every row's own now uses, at the SAME size, so the composer's row and a
 * real row line up control-for-control as well as name-for-name. Their
 * open/close state is owned by `SubtasksList` (`dateOpen`/`assignOpen`,
 * injected here) rather than local, for the same "only one of this list's
 * own popovers is open" discipline every row already keeps.
 */
function SubtaskComposer(
  props: TaskDetailSubtaskComposerProps & {
    icon: (glyph: string) => React.ReactNode;
    /** See `TaskDetailViewProps.pointerIsCoarse` — it decides whether this line reserves a handle's gutter. */
    pointerIsCoarse: boolean;
    testID: string;
    datePicker?: TaskDetailSubtaskDatePicker;
    assignOptions: TaskDetailPickerOption[];
    unassignedLabel: string;
    /** ⚠️ POPOVER FIX PASS — NEW. See `TaskDetailSubtasksProps.assigneeSearchPlaceholder`'s own docblock. */
    assigneeSearchPlaceholder?: string;
    dateOpen: boolean;
    onToggleDate: () => void;
    assignOpen: boolean;
    onToggleAssign: () => void;
  }
): React.ReactElement {
  const tokens = useTokens();
  /** Which colour the field's own underline is — see `styles.title` below. */
  const [titleFocused, setTitleFocused] = useState(false);
  /**
   * The `resetKey` the line was last typed under, or `null` while it is blank —
   * the Add button shows only for text typed into THIS field, so a create (which
   * bumps the key and remounts the field blank) hides it in the same render.
   */
  const [typedAt, setTypedAt] = useState<number | null>(null);
  const hasTitle = typedAt === props.resetKey;

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6.4,
      paddingHorizontal: 8,
      position: 'relative',
      zIndex: 0,
    },
    rowAbove: { zIndex: 30 },
    // ⚠️ THE GUTTER THE ROWS ABOVE START WITH — `task-detail.blade.php`'s
    // own `tasks-grip-gap` — so the placeholder begins where the sub-task
    // NAMES begin, not at the tick. Drawn only where the rows themselves
    // reserve one: on a fine pointer their handle hangs outside the row, so
    // this would be a notch the names above never pay
    // (`.tasks-drawer-subtask-add > .tasks-grip-gap { display: none }`,
    // `app.css:11503-11504`), and at 40px on a finger to match the handle
    // (`:11538-11539`).
    gutter: { width: 40, minWidth: 40 },
    /**
     * ⚠️ SUB-TASK PARITY ROUND — AND THE BOX THAT GOES WITH IT, which was
     * missing. `task-detail.blade.php:1367-1368` draws BOTH on this line, and
     * says why: "the placeholder begins where the sub-task NAMES begin.
     * Without them the line started at the left edge of the block while every
     * name above it sat two columns in, behind the drag handle and the tick —
     * the one thing being typed was the one thing not lined up with what it
     * was being typed into." The gutter alone left the placeholder a tick's
     * width short of every name above it.
     *
     * ⚠️ DISABLED AND `aria-hidden`, the partial's own pair: "there is nothing
     * to complete until the sub-task exists", and "a tick that cannot be
     * pressed announced as a tick is a control a screen reader would go
     * looking for."
     */
    tick: {
      width: 18,
      height: 18,
      borderRadius: 6,
      borderWidth: 1.5,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      marginRight: 1.6,
      opacity: 0.45,
    },
    title: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.ink,
      borderWidth: 0,
      paddingVertical: 0,
      paddingHorizontal: 0,
      // ⚠️ THE UNDERLINE IS THE FOCUS RING, AND THE BOX IS NOT —
      // `.tasks-drawer-subtask-input` (`app-drawer.css:3139-3169`), which this
      // port dropped entirely and so fell back to the browser's own dotted
      // ring: a rectangle round the whole field, *"the very thing this stopped
      // being."* Two rules, both the vanilla's own words:
      //   `border-bottom: 2px solid transparent` — *"DRAWN TRANSPARENT RATHER
      //   THAN ADDED ON FOCUS. A border that appears when the field is focused
      //   moves everything under it by two pixels, which on this block is the
      //   attachments heading."*
      //   `outline: none` on focus — *"THE FOCUS RING IS THE UNDERLINE, and it
      //   has to be something: a borderless field with `outline: none` and
      //   nothing in its place is a field a keyboard reader cannot find."*
      borderBottomWidth: 2,
      borderBottomStyle: 'solid',
      borderBottomColor: 'transparent',
      outlineStyle: 'none',
    },
    titleOn: {
      borderBottomColor: tokens.accent,
    },
    add: { marginVertical: -3.2 },
  });

  return (
    <View style={[styles.row, (props.dateOpen || props.assignOpen) && styles.rowAbove]} testID={props.testID}>
      {props.pointerIsCoarse && <View style={styles.gutter} aria-hidden />}
      <View style={styles.tick} aria-hidden />

      {/* ⚠️ `defaultValue`, NEVER `value` — `@piju/ui`'s `TextInput` takes
          no controlled value prop. `key={props.resetKey}` remounts it
          blank once a create lands, `TimeSection`'s own idiom.

          ⚠️ `placeholderTextColor` IS `--faint`, NOT THE BROWSER'S DEFAULT —
          `.tasks-drawer-subtask-input::placeholder` (`app-drawer.css:3160`).
          A placeholder is a pseudo-element, so `style` cannot reach it and the
          default is derived from this field's own `--ink`: without the prop the
          invitation draws as dark as a real name, and the empty row reads as a
          sub-task actually called "Add a sub-task…". */}
      <TextInput
        key={`title-${props.resetKey}`}
        style={titleFocused ? [styles.title, styles.titleOn] : styles.title}
        defaultValue=""
        onChangeText={(text) => {
          setTypedAt(text.trim() === '' ? null : props.resetKey);
          props.onTitleChange(text);
        }}
        onFocus={() => setTitleFocused(true)}
        onBlur={() => setTitleFocused(false)}
        placeholder={props.titlePlaceholder}
        placeholderTextColor={tokens.faint}
        accessibilityLabel={props.titlePlaceholder}
        editable={!props.busy}
        onSubmitEditing={props.onSubmit}
        testID={`${props.testID}-title`}
      />

      <SubtaskDateControl
        value={props.dueDate}
        said={props.dueSaid ?? props.dueDate ?? ''}
        // ⚠️ A DRAFT IS NEVER LATE. `overdue(value, done)` is asked about a
        // SAVED row (`task-drawer.js:4616`'s `!!sub.completed_at`); the
        // composer has no row yet, and a date picked for a task about to be
        // made is a plan, not a debt.
        overdue={false}
        open={props.dateOpen}
        onToggle={props.onToggleDate}
        onPick={(ymd) => props.onDueDateChange(ymd)}
        onClear={() => props.onDueDateChange(null)}
        datePicker={props.datePicker}
        schedulePicker={props.schedulePicker}
        hoist={props.hoistPanel}
        openLabel={props.dateOpenLabel}
        clearLabel={props.clearDateLabel}
        icon={props.icon}
        testID={`${props.testID}-date`}
      />

      <SubtaskAssignControl
        assignee={props.assigneeLabel === null ? null : { name: props.assigneeLabel }}
        assignedTo={null}
        open={props.assignOpen}
        onToggle={() => {
          const opening = !props.assignOpen;

          props.onToggleAssign();
          if (opening) props.onOpenAssigneePicker();
        }}
        onPick={(id) => {
          if (id === 'unassigned') {
            props.onPickAssignee({ id: 'unassigned', label: props.unassignedLabel });
            props.onToggleAssign();

            return;
          }

          const option = props.assignOptions.find((candidate) => String(candidate.id) === String(id));

          if (option !== undefined) props.onPickAssignee(option);
          props.onToggleAssign();
        }}
        options={props.assignOptions}
        openLabel={props.assigneeOpenLabel}
        unassignedLabel={props.unassignedLabel}
        searchPlaceholder={props.assigneeSearchPlaceholder}
        icon={props.icon}
        testID={`${props.testID}-assignee`}
      />

      {/* The button is 32.4px against the 26px controls beside it: the negative
          margin keeps the line from growing (and the block under it from
          jumping) the moment it appears. */}
      {hasTitle && (
        <View style={styles.add}>
          <Button label={props.addLabel} tone="primary" disabled={props.busy} onPress={props.onSubmit} testID={`${props.testID}-add`} />
        </View>
      )}
    </View>
  );
}

/**
 * "Break into steps" — a review panel, not instant creation.
 * `task-detail.blade.php:1329-1350`'s own three actions: `steps_add`
 * (create the ticked ones), `steps_discard` (close, create nothing),
 * `steps_more` ("Suggest more" — re-asks, factoring in what the task
 * already has).
 */
function SubtaskStepsPanel(props: TaskDetailSubtaskStepsProps & { testID: string }): React.ReactElement {
  const tokens = useTokens();
  const items = props.items ?? [];
  const keptCount = items.filter((item) => item.kept).length;

  const styles = StyleSheet.create({
    root: {
      gap: 8,
      marginTop: 4,
      padding: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    heading: {
      flexDirection: 'row',
      gap: 6,
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      fontWeight: 700,
      color: tokens.ink,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    tick: {
      width: 16,
      height: 16,
      borderRadius: 4,
      borderWidth: 1,
      borderStyle: 'solid',
    },
    field: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 6,
      paddingVertical: 4,
      paddingHorizontal: 6,
      backgroundColor: tokens.surface,
    },
    note: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 16,
      color: tokens.faint,
    },
    acts: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 2,
    },
  });

  return (
    <View style={styles.root} testID={props.testID}>
      <Text style={styles.heading}>{props.reviewHeading}</Text>

      <View style={{ gap: 6 }}>
        {items.map((item) => (
          <View style={styles.row} key={item.id} testID={`${props.testID}-${item.id}`}>
            <Pressable
              role="checkbox"
              accessibilityState={{ checked: item.kept }}
              accessibilityLabel={props.keepLabel}
              onPress={() => props.onToggleKeep(item.id)}
              style={[
                styles.tick,
                { borderColor: item.kept ? tokens.accent : tokens.line, backgroundColor: item.kept ? tokens.accent : 'transparent' },
              ]}
              testID={`${props.testID}-${item.id}-keep`}
            />
            {/* `defaultValue`, not `value` — see `SubtaskComposer`'s own
                note. Seeded once per `item.id`, which is stable across a
                re-render (only "Suggest more" ever adds NEW ids), so this
                never fights the reader's own edit mid-keystroke. */}
            <FieldInput
              style={styles.field}
              defaultValue={item.title}
              onChangeText={(text) => props.onEditTitle(item.id, text)}
              accessibilityLabel={props.editLabel}
              testID={`${props.testID}-${item.id}-title`}
            />
          </View>
        ))}
      </View>

      <Text style={styles.note}>{props.note}</Text>

      <View style={styles.acts}>
        <Button
          label={keptCount === 0 ? props.addLabel : `${props.addLabel} (${keptCount})`}
          tone="primary"
          disabled={keptCount === 0}
          onPress={props.onAccept}
          testID={`${props.testID}-accept`}
        />
        <Button label={props.discardLabel} tone="ghost" onPress={props.onDiscard} testID={`${props.testID}-discard`} />
        <Button label={props.moreLabel} tone="ghost" onPress={props.onAskMore} testID={`${props.testID}-more`} />
      </View>
    </View>
  );
}

/** §18 — the task's own label wall. `LabelChip` draws no ✕ of its own (see its docblock); this is the drawer strip that adds one. */
function LabelsWall(
  props: TaskDetailLabelsWallProps & {
    /** ⚠️ FIXER ROUND — `task-drawer.js:1957`'s own `picker.hidden = !canEdit`, and the ✕ each chip carries beside it (`renderLabels()`'s own `if (canEdit) { … }`). */
    viewerCanEdit: boolean;
    icon: (glyph: string) => React.ReactNode;
    testID: string;
    /**
     * ⚠️ NEW, LOCAL TO `TaskDetailView` — same idiom as `BoardsRow`'s own
     * `openSectionBoardId`/`onToggleSection`: whether THIS section's own
     * "+" popover is open, and how to toggle it.
     */
    popoverOpen: boolean;
    onTogglePopover: () => void;
  }
): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    remove: {
      marginLeft: -2,
    },
    removeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      lineHeight: 13.5,
      color: tokens.faint,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    add: {
      width: 22,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 11,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    // ⚠️ NEW — "under it, a create-a-label form" (this batch's own brief):
    // ALWAYS drawn below the pick-list, rather than vanilla's own
    // typed-text-becomes-a-create-option flow (`openNewLabel()`,
    // `task-drawer.js:2022-2044`) — a deliberate simplification, see the
    // report. `divider` echoes `ActsMenu`'s own `styles.rule`.
    divider: {
      height: 1,
      backgroundColor: tokens.line,
      marginVertical: 6,
    },
    newLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    newLabelName: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.ink,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 6,
      paddingVertical: 5,
      paddingHorizontal: 8,
    },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      {props.labels.length === 0 && props.emptyLabel !== null && (
        <Text style={styles.empty} testID={`${props.testID}-empty`}>
          {props.emptyLabel}
        </Text>
      )}

      {props.labels.map((label) => (
        <View style={styles.chip} key={label.id} testID={`${props.testID}-${label.id}`}>
          <LabelChip label={label} />
          {props.viewerCanEdit && (
            <Pressable
              role="button"
              accessibilityLabel={`${props.removeLabel} ${label.name}`}
              title={props.removeLabel}
              onPress={() => props.onRemove(label.id)}
              style={styles.remove}
              testID={`${props.testID}-${label.id}-remove`}
            >
              <Text style={styles.removeGlyph}>{props.icon('fas fa-xmark')}</Text>
            </Pressable>
          )}
        </View>
      ))}

      {/* ⚠️ NOW INLINE — `task-detail.blade.php:908-950`'s own
          `tasks-drawer-label-open`/`tasks-drawer-label-pick`: "the plus
          opens it in place and it folds back after the label lands." A
          tooltip stays here, unlike people/boards — vanilla's own button
          carries one too (`title="{{ __('app.add_label_short') }}"`). */}
      {props.viewerCanEdit && (
        <PopoverField
          trigger={
            <Pressable
              role="button"
              accessibilityLabel={props.addLabel}
              title={props.addLabel}
              accessibilityState={{ expanded: props.popoverOpen }}
              aria-haspopup="true"
              onPress={props.onTogglePopover}
              style={styles.add}
              testID={`${props.testID}-add`}
            >
              <Text style={styles.removeGlyph}>{props.icon('fas fa-plus')}</Text>
            </Pressable>
          }
          open={props.popoverOpen}
          onToggle={props.onTogglePopover}
          testID={`${props.testID}-add-picker`}
        >
          <PopoverList
            options={props.pickerOptions ?? []}
            onPick={(id) => {
              const option = (props.pickerOptions ?? []).find((o) => o.id === id);

              if (option !== undefined) props.onPick?.(option);

              props.onTogglePopover();
            }}
            search={{
              placeholder: props.pickerSearchPlaceholder ?? '',
              loading: props.pickerLoading === true,
              emptyLabel: props.pickerEmptyLabel,
              emptyLabelNoOptions: props.pickerEmptyNoOptionsLabel,
            }}
            testID={`${props.testID}-add-options`}
          />

          {props.newLabel !== undefined && (
            <>
              <View style={styles.divider} />
              <View style={styles.newLabelRow}>
                <FieldInput
                  key={`new-label-name-${props.newLabel.resetKey}`}
                  style={styles.newLabelName}
                  defaultValue=""
                  maxLength={60}
                  placeholder={props.newLabel.namePlaceholder}
                  placeholderTextColor={tokens.faint}
                  accessibilityLabel={props.newLabel.namePlaceholder}
                  editable={!props.newLabel.busy}
                  onChangeText={props.newLabel.onNameChange}
                  testID={`${props.testID}-new-name`}
                />
                <View key={`new-label-color-${props.newLabel.resetKey}`} testID={`${props.testID}-new-color`}>
                  {props.newLabel.renderColorInput()}
                </View>
                <Button
                  label={props.newLabel.submitLabel}
                  tone="primary"
                  size="sm"
                  disabled={props.newLabel.busy}
                  onPress={props.newLabel.onSubmit}
                  testID={`${props.testID}-new-submit`}
                />
              </View>
            </>
          )}
        </PopoverField>
      )}
    </View>
  );
}

/**
 * §20 — History: one feed of comments and changes, the composer under it.
 *
 * ⚠️ FIX BATCH V5 — ITEM 3.
 *  THE COMPOSER SITS BELOW THE FEED, NOT ABOVE IT —
 *     `task-detail.blade.php:1519-1573`: `#tasks-drawer-comments` first,
 *     `#tasks-drawer-comment-form` after it. A composer above a growing
 *     thread pushes every comment already written further down every time
 *     somebody opens the task; below, the newest thing on screen is the
 *     newest thing anybody wrote, whichever way the feed itself is sorted.
 */
function HistorySection(
  props: TaskDetailHistoryProps & {
    /** Keys the feed: a page visit to another task must not inherit "Show N more" pressed. */
    taskId: number;
    icon: (glyph: string) => React.ReactNode;
    /** See `TaskDetailViewProps.pointerIsCoarse` — passed straight to `CommentThread`. */
    pointerIsCoarse?: boolean;
    /** See `TaskDetailViewProps.typingLine` — drawn under the composer, `''` draws nothing. */
    typingLine: string;
    testID: string;
  }
): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    headRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 8,
    },
    headTools: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    filter: {
      flexDirection: 'row',
      gap: 2,
    },
    // The old tab pill: accent tint and border say which one is on.
    filterOption: {
      paddingVertical: 3.2,
      paddingHorizontal: 9.6,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    filterOptionOn: {
      backgroundColor: tokens['accent-tint'],
      borderColor: tokens.accent,
    },
    filterText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 700,
      color: tokens.muted,
    },
    filterTextOn: {
      color: tokens['accent-deep'],
    },
    // `.tasks-drawer-history-sort` — `app-drawer.css:3062-3075`.
    sortButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingVertical: 3.2,
      paddingHorizontal: 7.2,
      borderRadius: 6,
    },
    sortGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      color: tokens.faint,
    },
    sortText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 700,
      color: tokens.faint,
    },
    // ⚠️ FIX BATCH V5 — `marginBottom: 12` (a gap ABOVE `CommentThread`)
    // became `marginTop: 12` (a gap BELOW it): the composer moved from
    // before the thread to after it. See this function's own top docblock.
    composer: {
      marginTop: 12,
    },
    // `.tasks-drawer-typing` (app-drawer.css:4454-4462) — quiet, caption
    // weight, italic, under the comment box; `[hidden]` collapses it to no
    // height at all, which is why this is a conditional `Text` rather than
    // an always-drawn one with empty content.
    typing: noticeStyle(tokens),
  });

  const option = (filter: TaskDetailHistoryFilter): React.ReactElement => (
    <Pressable
      role="button"
      aria-pressed={props.filter === filter}
      onPress={() => props.onFilterChange(filter)}
      style={[styles.filterOption, props.filter === filter && styles.filterOptionOn]}
      testID={`${props.testID}-filter-${filter}`}
    >
      <Text style={[styles.filterText, props.filter === filter && styles.filterTextOn]}>{props.filterLabels[filter]}</Text>
    </Pressable>
  );

  return (
    <View testID={props.testID}>
      <View style={styles.headRow}>
        <SectionCaption label={props.activityLabel} />
        <View style={styles.headTools}>
          <View role="group" accessibilityLabel={props.activityLabel} style={styles.filter}>
            {option('all')}
            {option('comments')}
          </View>
          {/* The glyph and the word are the state, not the act — `paintHistorySort()` (`task-drawer.js:2374-2387`). */}
          <Pressable
            role="button"
            accessibilityLabel={props.sortAccessibilityLabel}
            onPress={props.onToggleSort}
            style={styles.sortButton}
            testID={`${props.testID}-sort`}
          >
            <Text style={styles.sortGlyph} aria-hidden>
              {props.icon(props.newestFirst ? 'fas fa-arrow-down-wide-short' : 'fas fa-arrow-down-short-wide')}
            </Text>
            <Text style={styles.sortText}>{props.sortLabel}</Text>
          </Pressable>
        </View>
      </View>

      <HistoryFeed key={props.taskId} {...props} />

      {/* ⚠️ FIX BATCH V5 — MOVED. Used to sit ABOVE `CommentThread`; see
          this function's own top docblock for why below is correct. */}
      {props.composer !== undefined && (
        <View style={styles.composer} testID={`${props.testID}-composer`}>
          {props.composer}
        </View>
      )}
      {/* "X is writing…" — already a finished, translated sentence; see
          `TaskDetailViewProps.typingLine`'s own docblock for why this file
          composes nothing. `''` draws nothing, matching
          `.tasks-drawer-typing[hidden]`. */}
      {props.typingLine !== '' && (
        <Text style={styles.typing} testID={`${props.testID}-typing`}>
          {props.typingLine}
        </Text>
      )}
    </View>
  );
}

/** The feed itself. Its state (earlier shown, runs opened) lives here so `key={taskId}` resets it. */
function HistoryFeed(
  props: TaskDetailHistoryProps & {
    icon: (glyph: string) => React.ReactNode;
    pointerIsCoarse?: boolean;
    testID: string;
  }
): React.ReactElement {
  const tokens = useTokens();
  const [showAll, setShowAll] = useState(false);
  // Every change id of a run at the moment the reader opened it: a run is open while ANY of its
  // changes is in here, so older rows joining it (a new oldest id) do not fold it again.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  const styles = StyleSheet.create({
    feed: {
      gap: 16,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    timelineRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      paddingVertical: 6.4,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
      borderStyle: 'solid',
    },
    timelineGlyph: {
      width: 16,
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16.5,
      color: tokens.faint,
    },
    timelineBody: {
      flex: 1,
      minWidth: 0,
    },
    timelineText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens['ink-soft'],
    },
    timelineMeta: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens.faint,
      marginTop: 1,
    },
    more: {
      alignSelf: 'flex-start',
      paddingVertical: 6.4,
    },
    moreBusy: {
      opacity: 0.5,
    },
    moreText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 700,
      color: tokens.muted,
    },
  });

  const feed = historyFeed<CommentItem, TaskDetailTimelineRow>({
    comments: props.comments,
    timeline: props.timeline,
    filter: props.filter,
    newestFirst: props.newestFirst,
    showAll,
    capped: props.timelineCappedLabel !== null,
  });

  const commentBlock = (comments: CommentItem[], key: string): React.ReactElement => (
    <CommentThread
      key={key}
      comments={comments}
      labels={props.commentLabels}
      icon={props.icon}
      onEdit={props.onEditComment}
      onDelete={props.onDeleteComment}
      onReport={props.onReportComment}
      onTogglePin={props.onToggleCommentPin}
      onToggleReaction={props.onToggleReaction}
      onAddReaction={props.onAddReaction}
      onOpenAttachment={props.onOpenCommentAttachment}
      onDeleteAttachment={props.onDeleteCommentAttachment}
      editingId={props.commentEditingId}
      pointerIsCoarse={props.pointerIsCoarse}
      editor={props.commentEditor}
      testID={`${props.testID}-comment-thread`}
    />
  );

  const changeRow = ({ row, n, id }: HistoryChange<TaskDetailTimelineRow>): React.ReactElement => (
    <View style={styles.timelineRow} key={id} testID={`${props.testID}-change-${n}`}>
      <Text style={styles.timelineGlyph} aria-hidden>
        {props.icon(row.icon)}
      </Text>
      <View style={styles.timelineBody}>
        <Text style={styles.timelineText}>{row.text}</Text>
        <Text style={styles.timelineMeta}>
          {row.actor}
          {(() => {
            // `label` (the reader's own clock) when the caller has
            // wired it; `at` (raw `Y-m-d H:i`) otherwise — desktop's
            // own caller has not sent `label` yet (plan §6), and
            // falling back to nothing would have blanked its meta
            // line rather than merely left it unlocalised.
            const when = row.label !== null && row.label !== undefined && row.label !== '' ? row.label : row.at;

            return when !== null && when !== undefined && when !== '' ? ` · ${when}` : '';
          })()}
        </Text>
      </View>
    </View>
  );

  const pressable = (label: string, onPress: () => void, testID: string): React.ReactElement => (
    <Pressable key={testID} role="button" onPress={onPress} style={styles.more} testID={testID}>
      <Text style={styles.moreText}>{label}</Text>
    </Pressable>
  );

  // Adjacent comments share a thread and adjacent changes a block; the gap sits between blocks.
  const blocks: React.ReactElement[] = [];
  let comments: CommentItem[] = [];
  let changes: React.ReactElement[] = [];
  const flush = (): void => {
    if (comments.length > 0) blocks.push(commentBlock(comments, `comments-${comments[0].id}`));
    if (changes.length > 0) blocks.push(<View key={`changes-${blocks.length}`}>{changes}</View>);
    comments = [];
    changes = [];
  };

  // The cap is a claim about the whole list: it stands where the kept changes end, on the older side.
  // A container that can page draws the way to read further instead of the claim.
  const cap =
    props.onLoadOlder !== undefined ? (
      <Pressable
        key="load-older"
        role="button"
        disabled={props.loadingOlder}
        onPress={() => {
          // The rows fetched are older than every one drawn: show them, not "Show N more",
          // and open the run at the cut, which they join, not "N more changes".
          setShowAll(true);
          const atCut = feed.entries[feed.capAt];
          if (atCut !== undefined && atCut.kind === 'run') {
            setOpened((was) => new Set([...was, ...atCut.changes.map((change) => change.id)]));
          }
          props.onLoadOlder?.();
        }}
        style={[styles.more, props.loadingOlder && styles.moreBusy]}
        testID={`${props.testID}-load-older`}
      >
        <Text style={styles.moreText}>{props.loadOlderLabel}</Text>
      </Pressable>
    ) : (
      <Text key="capped" style={styles.timelineMeta} testID={`${props.testID}-capped`}>
        {props.timelineCappedLabel}
      </Text>
    );

  feed.entries.forEach((entry, at) => {
    if (at === feed.capAt && !props.newestFirst) {
      flush();
      blocks.push(cap);
    }

    if (entry.kind === 'comment') {
      if (changes.length > 0) flush();
      comments.push(entry.comment);
    } else {
      if (comments.length > 0) flush();

      if (entry.kind === 'change') {
        changes.push(changeRow(entry.change));
      } else if (entry.changes.some((change) => opened.has(change.id))) {
        changes.push(...entry.changes.map(changeRow));
      } else {
        // The hidden changes sit where they happened: before the latest when
        // reading oldest first, after it otherwise.
        const more = pressable(
          props.moreChangesLabel(entry.changes.length - entry.shown.length),
          () => setOpened((was) => new Set([...was, ...entry.changes.map((change) => change.id)])),
          `${props.testID}-run-${entry.run}-more`
        );
        const shown = entry.shown.map(changeRow);

        changes.push(...(props.newestFirst ? [...shown, more] : [more, ...shown]));
      }
    }

    if (at === feed.capAt && props.newestFirst) {
      flush();
      blocks.push(cap);
    }
  });

  flush();

  // The oldest end: what stands for the history nobody drew.
  const oldest: React.ReactElement[] = [];

  if (feed.hidden > 0) {
    oldest.push(pressable(props.earlierLabel(feed.hidden), () => setShowAll(true), `${props.testID}-earlier`));
  }

  // On its own it says nothing about the task beside comments, unless the container marks it a status.
  if (props.filter === 'all' && props.timeline.length === 0 && (props.comments.length === 0 || props.timelineNotice === true)) {
    oldest.push(
      <Text key="empty" style={props.comments.length === 0 ? styles.empty : styles.timelineMeta} testID={`${props.testID}-empty`}>
        {props.timelineEmptyLabel}
      </Text>
    );
  }

  return (
    <View style={styles.feed} testID={`${props.testID}-feed`}>
      {feed.pinned.length > 0 && commentBlock(feed.pinned, 'pinned')}
      {props.filter === 'comments' && feed.pinned.length === 0 && feed.entries.length === 0 && commentBlock([], 'none')}
      {!props.newestFirst && oldest}
      {blocks}
      {props.newestFirst && oldest}
    </View>
  );
}

/**
 * §21 — time tracking: the log, the total, the running clock in its three
 * states (none / here / elsewhere), and the manual-log form Stop seeds
 * rather than a `window.prompt()` — `task-drawer.js:9320-9394`'s own shared
 * form, read rather than re-argued. See `TaskDetailTimeRun`'s own docblock.
 */
function TimeSection(props: TaskDetailTimeProps & { testID: string }): React.ReactElement {
  const tokens = useTokens();
  const minutesDraft = useRef('');
  const noteDraft = useRef('');
  const dateDraft = useRef('');
  /** ⚠️ FIXER ROUND — DEFECT 6. Which task `dateDraft` was last seeded for — `defaultDateFor()`'s own `seededFor` (`time-amount.js:165`). `null` until the first reconcile below. */
  const dateSeededFor = useRef<number | null>(null);
  const [gen, setGen] = useState(0);
  const [stopping, setStopping] = useState(false);
  const [amountInvalid, setAmountInvalid] = useState(false);

  // A run that stops being "here" (discarded, or stopped from elsewhere)
  // leaves the seeded stop-form behind rather than keeping it live.
  useEffect(() => {
    if (props.run.kind !== 'here') setStopping(false);
  }, [props.run.kind]);

  // ⚠️ FIXER ROUND — DEFECT 6. `defaultDateFor()`'s own rule
  // (`time-amount.js:165-171`): "a re-render of the SAME task must not
  // clobber a date the reader already chose … only a DIFFERENT task resets
  // it." `Task.tsx` persists across an Inertia visit to another task (this
  // component is not remounted), so without this a date typed for task A
  // would still be sitting in `dateDraft` — and drawn as the silent default
  // — on task B's own page.
  useEffect(() => {
    if (dateSeededFor.current !== null && dateSeededFor.current !== props.taskId) {
      dateDraft.current = '';
      setGen((g) => g + 1);
    }

    dateSeededFor.current = props.taskId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.taskId]);

  const styles = StyleSheet.create({
    root: { gap: 8 },
    total: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 700,
      color: tokens.muted,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 4.8,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
      borderStyle: 'solid',
    },
    who: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 600,
      color: tokens.ink,
    },
    note: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens['ink-soft'],
    },
    minutes: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 700,
      color: tokens.ink,
    },
    date: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens.faint,
    },
    remove: {
      width: 20,
      height: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
    },
    // ⚠️ NO BLADE TWIN FOR THIS GLYPH — `task-drawer.js:8547-8554`'s own row
    // draws a WORD (`t('delete')` on a `.nl-btn.nl-btn-ghost.nl-btn-sm`), not
    // an `×`; that divergence predates this pass and is out of scope here.
    // What IS this pass's business: the `×` below drew with no
    // `fontFamily`/`fontSize`/`lineHeight` at all, left to whatever the
    // platform default happens to be — the same gap this file's own
    // `removeGlyph` (`:7661`) and `glyph` (`:4850`) were already fixed for.
    // `lineHeight` equal to `fontSize` keeps the glyph's own line box tight
    // inside this 20×20 square rather than however the platform default
    // leading would centre it.
    removeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 12,
      color: tokens.faint,
    },
    running: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 8,
      borderRadius: 8,
      backgroundColor: tokens['accent-tint'],
    },
    runningLabel: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 700,
      color: tokens['accent-deep'],
    },
    runningClock: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 700,
      color: tokens['accent-deep'],
      fontVariant: ['tabular-nums'],
    },
    unattended: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens['accent-deep'],
    },
    elsewhere: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 8,
      borderRadius: 8,
      backgroundColor: tokens['surface-2'],
    },
    // ⚠️ FIXER ROUND — DEFECT 5. The label, clock and unattended note now
    // stack inside ONE body so the shared `discardLabel` button still sits
    // beside them, the `flex: 1, minWidth: 0` this row needs moved here off
    // the label alone.
    elsewhereBody: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    elsewhereLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
    },
    elsewhereClock: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 700,
      color: tokens.muted,
      fontVariant: ['tabular-nums'],
    },
    elsewhereUnattended: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens.muted,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens['brick-ink'],
    },
    form: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 4,
    },
    minutesInput: {
      // ⚠️ `width` AND `minWidth`, BOTH — FIX ROUND. A prior round dropped
      // `width` for `minWidth` alone to stop "larger" clipping its own
      // digits, and that was a regression of its own: a bare `<input>` with
      // no `width` falls back to the browser's ~20-character default
      // (`TextInputProps.widthFollowsText`'s own docblock), drawing this
      // bounded minutes field as wide as a sentence. `widthFollowsText`
      // below is the actual fix — it scales `width` (this field's own
      // compact, product-default size) the same way `fontSize` already
      // scales, so the field stays exactly this compact AND never clips.
      width: 64,
      minWidth: 64,
      height: 34,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingHorizontal: 8,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.ink,
      outlineStyle: 'none',
    },
    dateInput: {
      // Same reason as `minutesInput` above — `width` AND `minWidth`, with
      // `widthFollowsText` doing the scaling `minWidth` alone used to be
      // asked to do by itself.
      width: 100,
      minWidth: 100,
      height: 34,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingHorizontal: 8,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.ink,
      outlineStyle: 'none',
    },
    noteInput: {
      flex: 1,
      minWidth: 0,
      height: 34,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingHorizontal: 9.6,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.ink,
      outlineStyle: 'none',
    },
  });

  /**
   * Stop seeds the SAME form the manual entry uses, rather than posting —
   * `task-drawer.js:9320`'s own comment: "the clock proposes and never
   * asserts." Nothing is written until the reader presses Log.
   */
  function onPressStop(): void {
    if (props.run.kind !== 'here') return;

    minutesDraft.current = props.run.proposedMinutes === null ? '' : String(props.run.proposedMinutes);
    dateDraft.current = props.run.startedOnDate;
    noteDraft.current = '';
    setStopping(true);
    setAmountInvalid(false);
    setGen((g) => g + 1);
  }

  function onPressLog(): void {
    const minutes = props.parseAmount(minutesDraft.current);

    if (minutes === null) {
      setAmountInvalid(true);

      return;
    }

    const entryDate = dateDraft.current.trim() === '' ? props.defaultEntryDate : dateDraft.current.trim();
    const note = noteDraft.current.trim();

    if (stopping) {
      props.onStopTimer(minutes, note, entryDate);
    } else {
      props.onLogTime(minutes, note, entryDate);
    }

    minutesDraft.current = '';
    noteDraft.current = '';
    // ⚠️ FIXER ROUND — DEFECT 6. `dateDraft` is DELIBERATELY LEFT ALONE —
    // `task-drawer.js:9386-9390`'s own submit handler clears the amount and
    // the note but never the date field, and `renderTime()`'s reload
    // afterwards keeps whatever it still holds (`defaultDateFor()`'s
    // "sameTask" branch). Clearing it here reset the field to today after
    // EVERY log, so three back-dated entries meant retyping the date three
    // times; the remount below (`key={date-${gen}}`) now re-seeds from this
    // same, still-chosen value instead of `props.defaultEntryDate`.
    setStopping(false);
    setAmountInvalid(false);
    setGen((g) => g + 1);
  }

  return (
    <View style={styles.root} testID={props.testID}>
      {/* ⚠️ FIXER ROUND — DEFECT 4. `renderTime()`'s own
          `entries.length ? TasksTimeAmount.format(total) : ''`
          (`task-drawer.js:8498-8500`) — blank with nothing logged, never
          "0 min" or "0m". */}
      {props.entries.length > 0 && (
        <Text style={styles.total} testID={`${props.testID}-total`}>
          {props.formatMinutes(props.totalMinutes)}
        </Text>
      )}

      {/* ⚠️ FIXER ROUND — DEFECT 5. `task-drawer.js:8362-8368`'s own
          `wrap.hidden = !canLog; … if (!canLog) { return; }` hides the WHOLE
          running-clock block — Start, Stop, Discard, the elsewhere notice —
          from a reader who may not log time, not merely the manual form
          beneath it. Drawing Stop outside this gate was worse than useless:
          `onPressStop()` seeds `minutesDraft`/`dateDraft` and opens the manual
          form via `setStopping(true)`, but that form is INSIDE the
          `viewerCanLog` gate below — so the press changed local state nobody
          could ever see. Both run states move inside the same gate the form
          already uses. */}
      {props.viewerCanLog && (
        <>
          {props.run.kind === 'here' && (
            <View style={styles.running} testID={`${props.testID}-running`}>
              <View>
                <Text style={styles.runningClock} testID={`${props.testID}-running-clock`}>
                  {props.run.clockText}
                </Text>
                {props.run.unattended && <Text style={styles.unattended}>{props.unattendedLabel}</Text>}
              </View>
              <Button label={props.discardLabel} tone="ghost" onPress={props.onDiscardTimer} testID={`${props.testID}-running-discard`} />
              <Button label={props.stopLabel} tone="primary" onPress={onPressStop} testID={`${props.testID}-running-stop`} />
            </View>
          )}

          {/* ⚠️ ONE CLOCK PER READER, NOT PER TASK — `task-drawer.js:8355`'s own
              `here = timerRun && timerRun.task_id === task.id`. Discard still
              reaches it from here (there is nowhere else this reader's own
              clock is drawn); Start and Stop do not, because starting a SECOND
              clock or stopping one that is not on this task are neither of them
              honest acts from this row.
              ⚠️ FIXER ROUND — DEFECT 5. THE CLOCK AND THE UNATTENDED NOTE DRAW
              HERE TOO — `renderTimer()` never gates either on `here`
              (`:8377-8384`); only Stop and the "where" caption tell the two
              run states apart. A prior round's `{ kind: 'elsewhere' }` carried
              neither field, so this block drew a label and nothing that
              ticked. */}
          {props.run.kind === 'elsewhere' && (
            <View style={styles.elsewhere} testID={`${props.testID}-elsewhere`}>
              <View style={styles.elsewhereBody}>
                <Text style={styles.elsewhereLabel}>{props.elsewhereLabel}</Text>
                <Text style={styles.elsewhereClock} testID={`${props.testID}-elsewhere-clock`}>
                  {props.run.clockText}
                </Text>
                {props.run.unattended && <Text style={styles.elsewhereUnattended}>{props.unattendedLabel}</Text>}
              </View>
              <Button label={props.discardLabel} tone="ghost" onPress={props.onDiscardTimer} testID={`${props.testID}-elsewhere-discard`} />
            </View>
          )}
        </>
      )}

      {props.entries.length === 0 && (
        <Text style={styles.empty} testID={`${props.testID}-empty`}>
          {props.emptyLabel}
        </Text>
      )}

      {props.entries.map((entry) => (
        <View style={styles.row} key={entry.id} testID={`${props.testID}-${entry.id}`}>
          <Text style={styles.who}>{entry.who}</Text>
          <Text style={styles.note} numberOfLines={1}>
            {entry.note ?? ''}
          </Text>
          {/* ⚠️ `entryDate` IS RAW, UNLIKE EVERY OTHER DATE ON THIS PAGE — see the report. */}
          <Text style={styles.date}>{entry.entryDate}</Text>
          <Text style={styles.minutes}>
            {props.formatMinutes(entry.minutes)}
          </Text>
          {entry.viewerCanDelete && (
            <Pressable
              role="button"
              accessibilityLabel={props.deleteLabel}
              title={props.deleteLabel}
              onPress={() => props.onDeleteEntry(entry.id)}
              style={styles.remove}
              testID={`${props.testID}-${entry.id}-delete`}
            >
              <Text style={styles.removeGlyph}>×</Text>
            </Pressable>
          )}
        </View>
      ))}

      {/* ⚠️ `task-drawer.js:8485`'s own `form.hidden = !canLog` — a reader who
          may not log time gets no form at all, whether or not a run is
          theirs to stop. */}
      {props.viewerCanLog && (
        <>
          <View style={styles.form}>
            <TextInput
              key={`minutes-${gen}`}
              defaultValue={stopping ? minutesDraft.current : undefined}
              placeholder={props.minutesPlaceholder}
              placeholderTextColor={tokens.faint}
              accessibilityLabel={props.minutesLabel ?? props.minutesPlaceholder}
              // `maxlength="12"` — `task-detail.blade.php:861`.
              maxLength={12}
              onChangeText={(text) => {
                minutesDraft.current = text;
                if (amountInvalid) setAmountInvalid(false);
              }}
              style={styles.minutesInput}
              widthFollowsText
              testID={`${props.testID}-minutes-input`}
            />
            {props.renderDateInput !== undefined ? (
              props.renderDateInput({
                defaultValue: dateDraft.current !== '' ? dateDraft.current : props.defaultEntryDate,
                onChange: (value) => {
                  dateDraft.current = value;
                },
                resetKey: gen,
                label: props.dateLabel ?? props.datePlaceholder,
              })
            ) : (
              <TextInput
                key={`date-${gen}`}
                defaultValue={dateDraft.current !== '' ? dateDraft.current : props.defaultEntryDate}
                placeholder={props.datePlaceholder}
                placeholderTextColor={tokens.faint}
                accessibilityLabel={props.dateLabel ?? props.datePlaceholder}
                onChangeText={(text) => {
                  dateDraft.current = text;
                }}
                style={styles.dateInput}
                widthFollowsText
                testID={`${props.testID}-date-input`}
              />
            )}
            <TextInput
              key={`note-${gen}`}
              defaultValue={stopping ? noteDraft.current : undefined}
              placeholder={props.notePlaceholder}
              placeholderTextColor={tokens.faint}
              accessibilityLabel={props.noteLabel ?? props.notePlaceholder}
              // `maxlength="255"` — `task-detail.blade.php:866`.
              maxLength={255}
              onChangeText={(text) => {
                noteDraft.current = text;
              }}
              style={styles.noteInput}
              testID={`${props.testID}-note-input`}
            />
            <Button
              label={stopping ? props.stopLabel : props.logLabel}
              tone={stopping ? 'primary' : 'ghost'}
              onPress={onPressLog}
              testID={`${props.testID}-log`}
            />
          </View>

          {amountInvalid && (
            <Text style={styles.error} testID={`${props.testID}-amount-invalid`}>
              {props.amountInvalidLabel}
            </Text>
          )}

          {props.run.kind === 'none' && (
            <Button label={props.startLabel} tone="ghost" onPress={props.onStartTimer} testID={`${props.testID}-start`} />
          )}
        </>
      )}
    </View>
  );
}

// ── Batch V2's own vocabulary — the head's property grid, the six fold
// headers and the `⋯` menu. ─────────────────────────────────────────────────

/**
 * This panel's OWN section caption — deliberately NOT `Heading` from
 * `system/Hint.tsx`. `Heading` is shared by `/system` and `/account` (eight
 * other screens draw from it) and is correctly quiet there — `tokens.faint`,
 * 11.5px, no rule needed. `app-drawer.css:1254-1280`'s own comment records
 * fixing this EXACT panel's captions the other way, on purpose: "The panel
 * came out a flat stack of grey capitals with no way to tell structure from
 * content… `--faint` is #94a3b8, which against this panel's white is about
 * 2.6:1 — well under the 4.5:1 WCAG asks." Editing `Heading` to match would
 * raise every other screen's captions past quiet into this panel's louder,
 * task-specific weight — so this panel gets its own element instead,
 * mirroring `.tasks-drawer-section` (`app-drawer.css:1270-1280`) exactly:
 * `--ink`, 10.88px/800/0.07em, uppercase, no trailing hairline (`Heading`
 * draws one; the vanilla's own rule does not).
 *
 * ⚠️ `fontFamily` NAMED HERE, CORRECTING AN EARLIER PASS OF THIS FILE that
 * left it out on purpose, citing a `visual-comparison.md` measurement that
 * both the vanilla and this port computed `-apple-system` for this element.
 * That file does not exist — not in the working tree, not anywhere in this
 * repository's history (`git log --all --diff-filter=A` finds no such
 * file) — and the claim does not hold under a real one: reading
 * `.tasks-drawer-section`'s own computed style in a browser, via the actual
 * chain `.uk-offcanvas .uk-offcanvas-bar.tasks-drawer-bar > .tasks-drawer-section`,
 * gives `"Hanken Grotesk", system-ui, -apple-system, "Segoe UI", sans-serif`
 * at 10.88px/800 — this element's own size and weight, confirming it is the
 * right target, and Hanken, not San Francisco. The cascade agrees:
 * `app-drawer.css:1270-1280` sets no `font-family` of its own, UIkit's
 * `-apple-system` sits on `html`, not `body`, and `body` computes Hanken —
 * so every Blade descendant here inherits Hanken unless something resets
 * it, and nothing does. `tokens['font-sans']` is the fix; leaving it out was
 * the regression.
 */
function SectionCaption(props: { label: string }): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: 800,
      letterSpacing: 0.76,
      textTransform: 'uppercase',
      color: tokens.ink,
    },
  });

  return <Text style={styles.label}>{props.label}</Text>;
}

/**
 * One property's own name inside the head's grid — `.tasks-drawer-label`
 * (`app-drawer.css:1439-1447`), quieter than `SectionCaption` by design
 * ("a shade darker than the field labels… labels take `--muted`"): 10.72px,
 * weight 600, 0.05em tracking, `--muted`. Not `Heading` for the same reason
 * `SectionCaption` is not — this is the OTHER half of the two-step
 * hierarchy that CSS rule describes, and neither half is `Heading`'s own
 * single, quieter weight.
 */
function PropLabel(props: { label: string }): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.72,
      fontWeight: 600,
      letterSpacing: 0.536,
      textTransform: 'uppercase',
      color: tokens.muted,
    },
  });

  return <Text style={styles.label}>{props.label}</Text>;
}

/**
 * The head's own complete pill — `task-detail.blade.php:73-74`'s
 * `#tasks-drawer-complete`, `app-drawer.css:731-781`. TWO SHADES OF THE SAME
 * GREEN in both states, never `Button`'s primary/ghost split: solid
 * `--forest` before, quiet `--forest-tint` after — `app-drawer.css:738-742`'s
 * own comment, "FOREST RATHER THAN THE ACCENT… Green is the one that means
 * done", and `Button` has no green tone to reach for (adding one is a
 * `system/Button.tsx` edit this batch does not own). `aria-pressed` carries
 * the toggle state, matching `task-drawer.js:5330`'s own
 * `setAttribute('aria-pressed', …)`, and the icon flips solid/outline the
 * same way the vanilla's own tick does (`:5334`).
 */

/**
 * One of the six fold summaries — `task-detail.blade.php`'s own
 * `tasks-drawer-fold` button (`app-drawer.css:1336-1372`, the caret) plus
 * `.tasks-drawer-count` (`:1374-1391`, the badge). The label reuses
 * `SectionCaption`'s own metrics rather than a third caption style — the
 * vanilla's own CSS draws them from the SAME rule (`.tasks-drawer-fold`'s
 * `font: inherit; letter-spacing: inherit; text-transform: inherit; color:
 * inherit;` — it inherits `.tasks-drawer-section`, it does not restate it).
 *
 * ⚠️ THE BODY STAYS MOUNTED — see `styles.foldBody`'s own docblock. This
 * component draws only the summary row; the caller owns the body and its
 * `display: none` toggle, the same split `NoteGroup.tsx` keeps between its
 * own fold control and `styles.bodyFolded`.
 *
 * ⚠️ ONE STATIC GLYPH, SWAPPED, NOT ROTATED. `app-drawer.css:1370-1372`
 * rotates a single `fa-chevron-right` 90deg with `transform` when open;
 * `packages/ui/style.ts` admits no `transform` array (`NoteGroup.tsx`'s own
 * note on the identical wall), so this swaps `fa-chevron-right`/
 * `fa-chevron-down` through the existing `icon` render prop instead, the
 * same trade `FoldCard.tsx` already made for the front page's own folds.
 */

/**
 * The head's own `⋯` menu — `task-detail.blade.php:113-268`'s own
 * `tasks-drawer-more-drop`. "Mark complete" stays OUT of it — `:163`'s own
 * comment is explicit that it "has a button of its own at the top" and is
 * drawn by `CompletionRow`/`CompletePill` beside this menu instead, never
 * inside it.
 *
 * ⚠️ FIX BATCH V4 — REORDERED AND COMPLETED, item by item against the
 * vanilla's own order (`task-detail.blade.php:144-268`,
 * `task-drawer.js:11117-11182`'s own `ACTS_IN_PLACE`/`renderActs()` split):
 * `acts.acts` (Duplicate, Create follow-up) → Following → Move to space →
 * Merge duplicate → Convert to (six rows: Task/Milestone/Approval from
 * `kind`, ticked; Subtask/Note/Space from `convert.targets`, never ticked) →
 * a rule → the links group (Open in focus / new tab / new window / Copy
 * task link — `links`, drawn for ANY reader, edit right or not) → a rule →
 * Delete, red, `deleteAct`. `moreLabel`'s own uppercase caption over
 * `acts.acts` is DROPPED — the vanilla draws no visible heading anywhere in
 * this menu — but it survives as the group's `accessibilityLabel` rather
 * than vanishing outright.
 *
 * ⚠️ NO NEW PROP FOR THE TRIGGER'S OWN ACCESSIBLE NAME. The vanilla's own
 * `aria-label` is `app.more_actions` ("More actions"), which is not on the
 * frozen `TaskDetailLabels` contract this batch may not widen — `actsHeading`
 * (`app.actions`, "Actions") is reused for the trigger AND the ACTIONS
 * group's accessible name rather than inventing a new prop. See this
 * batch's own report.
 *
 * ⚠️ PERMISSION GATES ARE NOT THIS FILE'S TO RE-DERIVE. Every row here draws
 * exactly what the container already decided — `following` needs no edit
 * right and is always drawn; `move`/`merge`/`convert`/`deleteAct` arrive
 * pre-filtered (`null` withholds) by whoever built `TaskSurface.tsx`'s props
 * (a file this batch does not own or edit), the same "trust the prop, do
 * not second-guess it" discipline `BoardsRow`'s own docblock states
 * elsewhere on this page; an empty `acts.acts` draws no ACTIONS group at
 * all — the whole point of the fix `scratchpad/section20.md`'s own report
 * records ("a read-only viewer was shown Duplicate, Merge and Delete task")
 * was that the CONTAINER, not this view, must be the one deciding what is
 * in the list. `links` alone is never gated — see its own docblock.
 *
 * ⚠️ "MOVE TO SPACE" AND "CONVERT TO" REVEAL IN PLACE, LIKE THE VANILLA'S
 * OWN ROWS (`task-detail.blade.php:192-248`, "A ROW UNTIL IT IS PRESSED,
 * THEN A PICKER"), not a second floating popover — `moveOpen`/`convertOpen`
 * are local state that grow the ALREADY-OPEN `⋯` panel rather than opening
 * one on top of it, so there is no second stacking-context fix to build.
 */
function ActsMenu(props: {
  open: boolean;
  onToggleOpen: () => void;
  moreLabel: string;
  icon: (glyph: string) => React.ReactNode;
  following: boolean | null;
  followLabel: string;
  followingLabel: string;
  onToggleFollow: () => void;
  move: TaskDetailMoveProps | null;
  merge: TaskDetailMergeProps | null;
  kind: { value: TaskKind; options: ChoiceOption[]; onChange: (value: string) => void };
  convert: TaskDetailConvertProps | null;
  links: TaskDetailLinksProps;
  deleteAct: TaskDetailDeleteActProps | null;
  acts: TaskDetailActsProps;
  actsHeading: string;
  testID: string;
}): React.ReactElement {
  const tokens = useTokens();
  const [moveOpen, setMoveOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);

  const styles = StyleSheet.create({
    wrap: {
      position: 'relative',
      zIndex: props.open ? 30 : 0,
    },
    trigger: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    triggerGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 21,
      color: tokens.ink,
    },
    // ⚠️ POPOVER FIX PASS — `left: 0`, WAS `right: 0`. This trigger sits in
    // the LEFT/MIDDLE of `actionRow` (after an optional Complete pill, ahead
    // of the face stack/eye pushed to the row's far right by
    // `headPeopleWrap`'s own `marginLeft: 'auto'`) — never near the row's
    // right edge. Anchoring the popover's own RIGHT edge to a LEFT-
    // positioned trigger made it grow leftward, off the trigger, which in a
    // ~480px container (the docked side panel the user hit this in) ran the
    // 220px-wide menu straight past the container's own left edge. Anchoring
    // the LEFT edges instead grows the menu rightward, into the room the
    // rest of the row already has — a CSS-only fix (no DOM measurement, no
    // `matchMedia`): this component knows its own trigger sits left-of-
    // centre from the surrounding layout alone, not from measuring anything.
    // A trigger that legitimately sits at a row's right edge (every
    // `align="right"` `PopoverField` on this page — the head people "+", a
    // sub-task row's own date/assignee/⋯) is unaffected; this fix is scoped
    // to THIS menu's own hand-rolled popover, not to that shared default.
    popover: {
      position: 'absolute',
      top: '100%',
      left: 0,
      marginTop: 4,
      minWidth: 220,
      zIndex: 30,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 10,
      padding: 4,
      gap: 2,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.18,
      shadowRadius: 18,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 7.2,
      paddingHorizontal: 8.8,
      borderRadius: 8,
    },
    rowOn: {
      backgroundColor: tokens['surface-2'],
    },
    rowGlyph: {
      width: 16,
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.faint,
    },
    rowText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.ink,
    },
    rowTextDanger: {
      color: tokens.brick,
    },
    rule: {
      height: 1,
      backgroundColor: tokens.line,
      marginVertical: 4,
    },
    // Same "section caption" signature as `SectionCaption`'s own `label` —
    // see its docblock for the measured Blade rule both share.
    actsHeading: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: 800,
      letterSpacing: 0.76,
      textTransform: 'uppercase',
      color: tokens.faint,
      paddingHorizontal: 8.8,
      paddingTop: 4,
      paddingBottom: 2,
    },
    // `.tasks-menu-key.tasks-drawer-chord` — the "Tab F" / "Tab ⌫" hints.
    // Hard-coded text, like the vanilla's own `chordHint()`: "`Tab` IS NOT
    // TRANSLATED. It is what the key itself is marked with on every
    // keyboard this runs on."
    chordHint: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.faint,
    },
    nested: {
      marginLeft: 16,
    },
  });

  const convertOptions =
    props.convert !== null
      ? [
          ...props.kind.options.map((option) => ({
            id: `type:${option.value}`,
            label: option.label,
            current: option.value === props.kind.value,
            glyph:
              CONVERT_KIND_GLYPHS[option.value] === undefined
                ? undefined
                : props.icon(CONVERT_KIND_GLYPHS[option.value]),
          })),
          ...props.convert.targets.map((target) => ({
            id: `target:${target.key}`,
            label: target.label,
            current: false,
            glyph: props.icon(target.icon),
          })),
        ]
      : [];

  return (
    <View
      style={styles.wrap}
      // ⚠️ HAND-ROLLED, SO IT WEARS `PopoverField`'s OWN TWO MARKERS BY HAND —
      // see `Popover.tsx`'s top docblock. This wrap holds the trigger AND the
      // menu, which is exactly the boundary the container's outside-click test
      // needs; `task-drawer.js:10843-10855`'s "the actions menu takes the key"
      // is this menu.
      dataSet={props.open ? { popoverOpen: '' } : undefined}
      testID={props.testID}
    >
      <Pressable
        role="button"
        accessibilityLabel={props.moreLabel}
        accessibilityState={{ expanded: props.open }}
        aria-haspopup="true"
        onPress={props.onToggleOpen}
        style={styles.trigger}
        testID={`${props.testID}-trigger`}
      >
        <Text style={styles.triggerGlyph} aria-hidden>
          {props.icon('fas fa-ellipsis')}
        </Text>
      </Pressable>

      {props.open && (
        <View style={styles.popover} dataSet={{ popoverPanel: '' }} testID={`${props.testID}-popover`}>
          {/* `web/menu/row.ts`'s own first two rows — Duplicate, Create
              follow-up — `props.acts.acts`, filtered by the container. No
              visible heading (the vanilla draws none anywhere in this menu);
              `actsHeading` survives as this group's accessible name only. */}
          {props.acts.acts.length > 0 && (
            <View testID={`${props.testID}-acts`} accessibilityLabel={props.actsHeading}>
              {props.acts.acts.map((act) => (
                <Pressable
                  key={act.key}
                  role="button"
                  onPress={() => {
                    props.acts.onAct(act.key);
                    props.onToggleOpen();
                  }}
                  style={({ hovered, focused }) => (hovered || focused ? [styles.row, styles.rowOn] : styles.row)}
                  testID={`${props.testID}-act-${act.key}`}
                >
                  {/* ⚠️ POPOVER FIX PASS — NEW. Matches the sibling rows
                      below (Follow/Move/Merge/Convert/links), which all draw
                      `styles.rowGlyph` ahead of their own label — this group
                      was the one place in the menu that did not. */}
                  <Text style={styles.rowGlyph} aria-hidden>
                    {act.icon !== undefined ? props.icon(act.icon) : null}
                  </Text>
                  <Text style={[styles.rowText, act.tone === 'danger' && styles.rowTextDanger]}>{act.label}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {/* "Following" — needs no edit right, always drawn, `task-drawer.js`'s
              own `paintFollow()` chord, "Tab F". Withheld (`null`) on a
              personal-only task: nobody else can ever see it. */}
          {props.following === null ? null : (
          <Pressable
            role="button"
            aria-pressed={props.following}
            onPress={props.onToggleFollow}
            style={({ hovered, focused }) => (hovered || focused ? [styles.row, styles.rowOn] : styles.row)}
            testID={`${props.testID}-follow`}
          >
            <Text style={styles.rowGlyph} aria-hidden>
              {props.icon(props.following ? 'fas fa-bell' : 'far fa-bell')}
            </Text>
            <Text style={styles.rowText} testID={`${props.testID}-follow-label`}>
              {props.following ? props.followingLabel : props.followLabel}
            </Text>
            {/* ⚠️ NO CHORD HINT HERE, AND THAT IS DELIBERATE. The vanilla draws
              "Tab F" / "Tab ⌫" beside these two rows, and those chords are
              DEAD on every page: `task-drawer.js` — which registered them — was
              imported only by the four Blade page entries, and round 5
              (2026-09-18) deleted it, so `shortcuts.ts`'s `chordMap` is empty
              here no matter what `drawerOnTop()` answers. Printing the hint anyway would promise
              a shortcut that does nothing, which is this page's signature
              defect. The user deferred the chords themselves to page 13;
              restore both hints in the same change that makes them work. */}
          </Pressable>
          )}

          {props.move !== null && (
            <>
              <Pressable
                role="button"
                accessibilityState={{ expanded: moveOpen }}
                onPress={() => setMoveOpen((was) => !was)}
                style={({ hovered, focused }) => (hovered || focused ? [styles.row, styles.rowOn] : styles.row)}
                testID={`${props.testID}-move-toggle`}
              >
                <Text style={styles.rowGlyph} aria-hidden>
                  {props.icon('fas fa-right-left')}
                </Text>
                <Text style={styles.rowText}>{props.move.triggerLabel}</Text>
              </Pressable>

              {moveOpen && (
                <View style={styles.nested}>
                  <PopoverList
                    options={props.move.targets.map((target) => ({ id: target.id, label: target.name }))}
                    onPick={(id) => {
                      props.move!.onMove(id as number);
                      setMoveOpen(false);
                      props.onToggleOpen();
                    }}
                    // ⚠️ POPOVER FIX PASS — NEW. See `TaskDetailMoveProps.searchPlaceholder`'s own docblock.
                    search={props.move.searchPlaceholder === undefined ? undefined : { placeholder: props.move.searchPlaceholder }}
                    testID={`${props.testID}-move-options`}
                  />
                </View>
              )}
            </>
          )}

          {/* "Merge duplicate…" — drawer-only, like Move above it; never one
              of `web/menu/row.ts`'s own rows (see `TaskDetailMergeProps`'s own
              docblock). */}
          {props.merge !== null && (
            <Pressable
              role="button"
              onPress={() => {
                props.merge!.onPress();
                props.onToggleOpen();
              }}
              style={({ hovered, focused }) => (hovered || focused ? [styles.row, styles.rowOn] : styles.row)}
              testID={`${props.testID}-merge`}
            >
              <Text style={styles.rowGlyph} aria-hidden>
                {props.icon('fas fa-code-merge')}
              </Text>
              <Text style={styles.rowText}>{props.merge.label}</Text>
            </Pressable>
          )}

          {/* "Convert to ›" — `null` withholds the WHOLE flyout, matching
              `renderConvert()`'s own `wrap.hidden = !task.viewer_can_edit`.
              Six rows from ONE list: Task/Milestone/Approval (`props.kind`,
              ticked) then Subtask/Note/Space (`props.convert.targets`,
              never ticked) — `web/menu/row.ts`'s own `convertItems()` order. */}
          {props.convert !== null && (
            <>
              <Pressable
                role="button"
                accessibilityState={{ expanded: convertOpen }}
                onPress={() => setConvertOpen((was) => !was)}
                style={({ hovered, focused }) => (hovered || focused ? [styles.row, styles.rowOn] : styles.row)}
                testID={`${props.testID}-convert-toggle`}
              >
                <Text style={styles.rowGlyph} aria-hidden>
                  {props.icon('fas fa-shapes')}
                </Text>
                <Text style={styles.rowText}>{props.convert.label}</Text>
              </Pressable>

              {convertOpen && (
                <View style={styles.nested}>
                  <PopoverList
                    options={convertOptions}
                    onPick={(id) => {
                      const [prefix, key] = String(id).split(':');

                      if (prefix === 'type') {
                        props.kind.onChange(key);
                      } else {
                        props.convert!.targets.find((target) => target.key === key)?.onPress();
                      }

                      setConvertOpen(false);
                      props.onToggleOpen();
                    }}
                    testID={`${props.testID}-convert-options`}
                  />
                </View>
              )}
            </>
          )}

          {/* The links group — `task-drawer.js:11167-11180`'s own comment:
              "WHAT CAN BE DONE TO THE TASK ABOVE, WHERE IT CAN BE REACHED
              BELOW." Never gated — see `TaskDetailLinksProps`'s own
              docblock. */}
          <View style={styles.rule} />
          <Pressable
            role="button"
            onPress={() => {
              props.links.onOpenFocus();
              props.onToggleOpen();
            }}
            style={({ hovered, focused }) => (hovered || focused ? [styles.row, styles.rowOn] : styles.row)}
            testID={`${props.testID}-open-focus`}
          >
            <Text style={styles.rowGlyph} aria-hidden>
              {props.icon('fas fa-circle-dot')}
            </Text>
            <Text style={styles.rowText}>{props.links.openFocusLabel}</Text>
          </Pressable>
          <Pressable
            role="button"
            onPress={() => {
              props.links.onOpenNewTab();
              props.onToggleOpen();
            }}
            style={({ hovered, focused }) => (hovered || focused ? [styles.row, styles.rowOn] : styles.row)}
            testID={`${props.testID}-new-tab`}
          >
            <Text style={styles.rowGlyph} aria-hidden>
              {props.icon('fas fa-up-right-from-square')}
            </Text>
            <Text style={styles.rowText}>{props.links.newTabLabel}</Text>
          </Pressable>
          <Pressable
            role="button"
            onPress={() => {
              props.links.onOpenNewWindow();
              props.onToggleOpen();
            }}
            style={({ hovered, focused }) => (hovered || focused ? [styles.row, styles.rowOn] : styles.row)}
            testID={`${props.testID}-new-window`}
          >
            <Text style={styles.rowGlyph} aria-hidden>
              {props.icon('fas fa-window-restore')}
            </Text>
            <Text style={styles.rowText}>{props.links.newWindowLabel}</Text>
          </Pressable>
          <Pressable
            role="button"
            onPress={() => {
              props.links.onCopyLink();
              props.onToggleOpen();
            }}
            style={({ hovered, focused }) => (hovered || focused ? [styles.row, styles.rowOn] : styles.row)}
            testID={`${props.testID}-copy-link`}
          >
            <Text style={styles.rowGlyph} aria-hidden>
              {props.icon('fas fa-link')}
            </Text>
            <Text style={styles.rowText}>{props.links.copyLabel}</Text>
          </Pressable>

          {/* Delete — the drawer's own, kept out of `acts.acts` on purpose;
              see `TaskDetailDeleteActProps`'s own docblock. `Tab ⌫`, red. */}
          {props.deleteAct !== null && (
            <>
              <View style={styles.rule} />
              <Pressable
                role="button"
                onPress={() => {
                  props.deleteAct!.onPress();
                  props.onToggleOpen();
                }}
                style={({ hovered, focused }) => (hovered || focused ? [styles.row, styles.rowOn] : styles.row)}
                testID={`${props.testID}-delete`}
              >
                <Text style={styles.rowGlyph} aria-hidden>
                  {props.icon('fas fa-trash')}
                </Text>
                <Text style={[styles.rowText, styles.rowTextDanger]} testID={`${props.testID}-delete-label`}>
                  {props.deleteAct.label}
                </Text>
                {/* ⚠️ NO CHORD HINT HERE, AND THAT IS DELIBERATE. The vanilla draws
              "Tab F" / "Tab ⌫" beside these two rows, and those chords are
              DEAD on every page: `task-drawer.js` — which registered them — was
              imported only by the four Blade page entries, and round 5
              (2026-09-18) deleted it, so `shortcuts.ts`'s `chordMap` is empty
              here no matter what `drawerOnTop()` answers. Printing the hint anyway would promise
              a shortcut that does nothing, which is this page's signature
              defect. The user deferred the chords themselves to page 13;
              restore both hints in the same change that makes them work. */}
              </Pressable>
            </>
          )}
        </View>
      )}
    </View>
  );
}

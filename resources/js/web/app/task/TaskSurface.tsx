/**
 * TaskSurface — the frame-agnostic body of work surfaces page 10's
 * `/t/{task}` screen: `TaskDetailView` (Tier A, batch 10c) draws the whole
 * panel — header, people, description, schedule, priority, boards, kind,
 * source, completion, follow, move, acts, custom fields, attachments,
 * sub-tasks, labels, dependencies, comments + activity, time tracking, and
 * the delete/merge dialogs — and this file is everything a Tier A view
 * cannot own: Inertia, `fetch`, the confirm dialog and flash seams, the
 * rich-HTML holes `RenderedProse` fills, and every picker the frozen props
 * hand this container an empty door for.
 * `TaskController::detailPayload()` has already built every sentence, count
 * and finished fragment this screen draws (`size_label`, `when_label`,
 * `display`, `text` — see
 * `<SCRATCH>/p10-vocabulary.ts`), so this file moves no data of its own. The description and the comments
 * arrive as Markdown plus `task.prose`, and are drawn here with `toHtml()`.
 *
 * ⚠️ TWO FRAMES HOST THIS SAME BODY, AND `TaskSurfaceProps` IS EXACTLY WHAT
 * THEY DISAGREE ABOUT. `screens/App/Task.tsx` (`frame: 'page'`) is `/t/{task}`
 * itself, live since work surfaces page 10 shipped; `app/task/TaskPanelHost.tsx`
 * (`frame: 'panel'`, stage 2) opens the same body over any other Inertia
 * page, without ever leaving that page. `refresh(only)` re-asks for the
 * props a write changed: the page does it with `router.visit(window.location.
 * href, { only, preserveState: true, preserveScroll: true, preserveUrl: true
 * })` — the same shape `Home.tsx`/`Search.tsx` already use, never
 * `router.reload()` (forces `async: true`, uninterruptible) — while the panel
 * re-fetches the one task it holds open instead, since it carries no address
 * of its own for Inertia to revisit. `onOpenTask(id)` opens a DIFFERENT task
 * — a dependency, a sub-task, the parent chip, or a duplicate/follow-up just
 * created: the page navigates there wholesale (`router.visit('/t/' + id)`);
 * the panel swaps which task it is showing without ever throwing the reader
 * off the board they were looking at, which is the whole reason the drawer
 * exists (`task-drawer.blade.php`'s own first line). `onLeave()` is what a
 * destructive act (a delete that lands) does once there is nothing left to
 * show: the page sends the reader back to the task's own board with a plain
 * `window.location.assign`; the panel closes AND reloads the document.
 *
 * ⚠️ THE PANEL'S RELOAD IS NOT BELT AND BRACES, AND IT IS NOT THIS FILE'S
 * CHOICE TO SKIP. `rememberTaskUndo()` (`resources/js/web/taskUndo.ts:260`)
 * writes to `sessionStorage` FOR THE NEXT DOCUMENT LOAD, and `take()` reads it
 * on load — so with no load there is no Undo toast at all, and the row the
 * reader just deleted is still drawn on every list behind the panel. The
 * vanilla says the same thing by doing it: `task-drawer.js:13443-13456` is
 * remember, `closePanel()`, `window.location.reload()`, skipped only on the
 * task's own page. A round that made the panel merely close shipped exactly
 * that defect, and an adversarial review is what caught it.
 *
 * ⚠️ EVERY WRITE IS A PLAIN `post()`/`read()` FROM `web/write.ts`, NEVER
 * Inertia's own POST verb or `useForm` — dev-docs/2026-09-06-pijuapp-work-surfaces.md
 * §3.5. After a write lands, this screen calls `reask()` — its own wrapper
 * around the `refresh` prop above — with the props it changed; never
 * `router.reload()` for the reasons given in the frames paragraph above.
 *
 * ⚠️ FOUR "ADD" DOORS ARE POPOVER-FREE ON PURPOSE, per their own Tier A
 * docblocks ("an add callback, not a search picker … the container owns
 * whatever picker `onAdd` opens" — `DependencyList.tsx`). None of the four
 * carries an anchor element, so `AddPicker` (this batch's own, in
 * `web/app/task/`) is a CENTRED overlay rather than four invented
 * measurements — people, boards, labels and each dependency direction all
 * share it.
 *
 * ⚠️ THE SCHEDULE PANEL IS THE BIGGEST PIECE OF THIS FILE, AND IT LIVES IN
 * `web/app/task/TaskSchedule.ts` INSTEAD, because `TaskDetailView` renders
 * `<SchedulePicker>` INLINE rather than through `useSchedulePicker()`'s door
 * — see that file's own docblock for what is reused (`buildCalc`,
 * `saveSchedule`, `taskById`'s sibling) and what is a reported
 * simplification (no client-side refusal hint; eager load on mount rather
 * than on first press).
 *
 * ⚠️ REPORTED GAPS, EACH FOR A DOOR THE FROZEN PROPS DO NOT SUPPLY:
 *   - `subtasks.onAdd` — no create-a-subtask endpoint this batch could find
 *     (creating one is likely a `POST /spaces/{space}/items` call, which
 *     needs the board's SLUG-bearing path — `task.space` only carries
 *     `{id, name, personal}` — so this container has no honest way to build
 *     that URL). `addLabel`/`onAdd` are left undefined; `TaskDetailView`
 *     draws no Add control at all when they are (⚠️ FIXER ROUND, BATCH
 *     F3a — DEFECT 7: a prior round drew the button anyway, wired to
 *     nothing). The row's own OPEN and COMPLETE (the tick,
 *     `onToggleSubtask`) both work; ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 6
 *     removed the ✕ this file used to wire to `onDetachSubtask` — it
 *     silently PROMOTED the sub-task to a top-level task
 *     (`POST /items/{id}/parent {parent_task_id:null}`), an act the vanilla
 *     never offers on this row (`task-drawer.js:10197`: deleting one is a
 *     right-click menu row now, and this port draws no such menu at all).
 *   - `convert` (note/space conversion) — a different endpoint pair
 *     (`/items/{id}/to-note`, `/items/{id}/to-space`) each with its own
 *     confirm sentence this batch did not build a dialog for. `kind`
 *     (task/milestone/approval) is fully wired; `convert` is `null`.
 *   - `mergeDialog`'s "swap" — reversing survivor/absorbed means navigating
 *     to the OTHER task's own `/t/{id}` and re-opening the dialog there
 *     (`merge()`'s own docblock: "the task in the URL SURVIVES … there is no
 *     flag to reverse it"). `swapLabel` is always `null`, which hides the
 *     control rather than wiring a broken one.
 *   - `onEditComment` — NO LONGER A GAP, closed by FIX BATCH V5b. FIX BATCH
 *     V5c gave `CommentThread.tsx` the `editingId`/`editor` door this note
 *     used to say it lacked; this batch fills it: `setEditingComment(id)`, a
 *     `TaskRichBox` over the new `comment_editor` island (a third,
 *     task-scoped chrome object beside `comment_composer`), seeded from the
 *     now-typed `WireTask.comments[].body` — ALREADY on the JSON since FIX
 *     BATCH V1 found `Comment` (`app/Models/Comment.php`) carries no
 *     `$hidden` at all, only the TYPE was missing — Save
 *     (`POST /comments/{id}/update {body}`) and Cancel. See props contract §4.
 *   - The comment composer NOW USES the product's own rich editor — FIX
 *     BATCH V1's whole point — matching `task-detail.blade.php:1525-1548`.
 *     `onAddReaction` still posts a fixed 👍 rather than opening an emoji
 *     picker (no such picker exists yet for this callback to open) —
 *     unrelated, and unchanged by this batch.
 *   - `today` is still `browserToday()`. ⚠️ THE REASON GIVEN FOR THAT IS NOW
 *     OUT OF DATE: `TaskController::detailPayload()` calls
 *     `ScheduleChrome::for($readerNow)` as of the zone note, so this wire DOES
 *     carry `schedule.today` — `HostClock::nowFor()`'s own answer, the day
 *     this task's own "late" was decided against. Reading it instead is a
 *     one-line change (widen `schedule` to `SchedulePickerChrome & { today:
 *     string }`, the way `Home.tsx` and `Mine.tsx` already type theirs);
 *     it was left for the batch that owns this container, not deferred for
 *     want of a value.
 *
 * ⚠️ STOPPING THE CLOCK NO LONGER USES `window.prompt()` — an earlier fixer
 * round (loss 6) removed it. Stop hands the run to `TaskDetailView`'s own
 * `TimeSection`, which seeds the SAME manual-log form the reader would use
 * for a plain entry (amount, date) and switches it into "stopping" mode;
 * that form's own submit is what calls `onStopTimer` below, mirroring
 * `task-drawer.js:9320-9394`'s one shared form. Nothing is written by
 * pressing Stop itself — only by pressing Log afterwards.
 *
 * ⚠️ EVERY `js` GROUP KEY THIS SCREEN DRAWS IS IN `lang/`, and the way that
 * was proved is the point: all 131 keys the page-10 sources call were
 * enumerated and looked up in the group one by one. **No suite can find this
 * bug.** `TranslationsAgreeTest` compares the three locales against each
 * other, so a key missing from all three passes it, and `t()` has no
 * fallback — the reader simply sees `attachment_drop_lead` where a sentence
 * belongs, which is exactly what this screen shipped until it was counted.
 * This screen is interactive rather than read-mostly (popovers open without
 * a round trip, tabs switch client-side), so its sentences come from
 * `t()`/`tChoice()` per this repo's own rule rather than from Blade's
 * top-level group. Add a key here and you must enumerate again.
 *
 * A miss reads as the key, never a fallback string — `t()`'s own rule.
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePage } from '@inertiajs/react';

import {
  TaskDetailView,
  type TaskDetailAccessSpace,
  type TaskDetailBoardMembership,
  type TaskDetailPerson,
  type TaskDetailSection,
  type TaskDetailSubtask,
  type TaskDetailSubtaskStep,
  type TaskDetailTimeEntry,
  type TaskDetailTimeRun,
  type TaskDetailTimelineRow,
} from '@piju/ui/components/app/task/TaskDetailView';
import { mergeMoveLines, taskDetailViewWords } from '@piju/ui/components/app/task/taskDetailViewWords';
import { useOlderHistory } from '@piju/ui/components/app/task/useOlderHistory';
import type { AttachmentItem } from '../../../ui/app/task/AttachmentList';
import type { CommentItem, CommentMention, PersonRef } from '@piju/ui/components/app/task/CommentThread';
import { Toggle } from '@piju/ui/components/settings/Toggle';
import type { CustomFieldItem } from '@piju/ui/components/app/task/CustomFieldList';
import type { DependencyDirection, DependencyLinkItem } from '@piju/ui/components/app/task/DependencyList';
import type { MergeOption, MergePhase } from '@piju/ui/components/app/task/TaskDialogs';
import type { TaskKind } from '@piju/ui/components/app/TaskRow';
import type { RichEditorLabels, RichEditorSpec } from '@piju/ui/components/app/richEditorSpec';
import type { SchedulePickerChrome, SchedulePickerGlyphs } from '../../../ui/app/schedule/SchedulePicker';
import { AddPicker, type AddPickerOption } from '../../app/task/AddPicker';
import { AttachmentUploader } from '../../app/task/AttachmentUploader';
import { TaskRichBox } from '../../app/task/TaskRichBox';
import type { TaskRichBoxIsland } from '../../app/task/taskRichEditor';
import { useTaskSchedule } from '../../app/task/TaskSchedule';
import type { ReminderSpec } from '@piju/ui/components/app/schedule/ReminderCell';
import { HoistedPanel } from './HoistedPanel';
import { TaskDialogHost } from './TaskDialogHost';
import { clockText, runSeconds, formatTimeAmount, parseTimeAmount, startDayOf } from '../../app/task/TaskTimeAmount';
import { useTokens } from '../../../ui/tokens';
import { RenderedProse } from '../../app/RenderedProse';
import type { ProseWire } from '@piju/core/prose/html';
import { contextFor, toHtml } from '../../prose';
import { loadRichEditor } from '../../richEditor';
import { setBoxUploads } from '../../rich/uploads';
import { loadDueLabel } from '../schedule/load';
import {
  confirmThen,
  filePreview,
  flash,
  flashOnNextPage,
  markTaskPending,
  openRowMenu,
  pageSpaceId,
  rememberTaskUndo,
  richEditor,
  type DueLabel,
} from '../../seams';
import { armSubtaskDrag } from './subtaskDrag';
import { growTitle as growTitleBox, usePopoverDismiss, useReactionPalette } from './drawerHost';
import { useRootTextScale } from '../../chrome/useRootTextScale';
import { t, tChoice } from '../../t';
import { offerCompleteChildren, offerUndoNewSubtask } from '../../undo';
import { byteLength, KEEPALIVE_CEILING } from '../../liveSave';
import type { RoomEvent } from '../../proseEditor/types';
import { reportContent } from '../../reportContent';
import { post, put, read, type WriteResult } from '../../write';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';

/**
 * ⚠️ FIX BATCH V6 — NEW. `admin.blade.php:389-391`'s own global: "THE ONE
 * FACT 'Break into steps' NEEDS BEFORE IT DRAWS ITSELF … a property of the
 * INSTANCE, not of the task." `inertia.blade.php` still extends that same
 * layout (see its own docblock on why the vanilla drawer is still included
 * there too), so this is already on every Inertia document — nothing new
 * to thread through the wire for it. `MoreSheet.tsx`'s own `declare global`
 * idiom, not a shared `.d.ts` — this is the only file that reads it.
 */
declare global {
  interface Window {
    TASKS_AI_STEPS?: boolean;
    /**
     * ⚠️ ROUND 5 — LOST BEHAVIOUR 4. The SEND half of "X is writing…", and the
     * one seam this screen reaches for that `web/seams.ts` does not cover.
     * `resources/js/web/live.ts:214` publishes it on the object that file
     * already holds the page's ONE socket in (`channelsFor, whisper,
     * markerText, TYPING, HELD_APPLIED_EVENT, waitFor, SETTLE_MS, RETRY_MS,
     * CEILING_MS` — `web/app/home/useLive.ts`'s own enumeration), and
     * `pages/inertia.tsx` puts that file on every page. The RECEIVE
     * half needs no declaration at all: `live.js:715` turns the whisper into a
     * plain `tasks:typing` CustomEvent on the DOCUMENT, for the reason its own
     * comment gives — one socket and one subscription for the whole page.
     *
     * ⚠️ OPTIONAL ALL THE WAY DOWN, AND THAT IS THE FEATURE. A page whose
     * `live.js` never booted, a Reverb not restarted after
     * `allow_client_messages` was turned on, a channel this page never joined:
     * all three look identical from here, none is worth a word to somebody
     * mid-sentence, and none costs anything but the notice.
     *
     * ⚠️ AND IT IS A `declare global` RATHER THAN A SHARED `.d.ts` — this
     * file's own `TASKS_AI_STEPS` idiom above, borrowed from `MoreSheet.tsx`.
     * Nothing else in the React tree reads `window.TasksLive`:
     * `useMineLive.ts:105` deliberately keeps `HELD_APPLIED_EVENT` as a
     * literal rather than reaching for this object.
     */
    TasksLive?: {
      whisper?(spaceId: number, payload: { task_id: number; by: number }, kind?: string): boolean;
      EDITING?: string;
    };
  }
}

// ── The wire, exactly as `detailPayload()` sends it — `<SCRATCH>/p10-vocabulary.ts`. ──

export interface WireLabel {
  id: number;
  name: string;
  color: string | null;
}

export interface WireTaskSpace {
  id: number;
  name: string;
  personal: boolean;
  color: string | null;
  is_home: boolean;
  section_id: number | null;
  can_edit: boolean;
  sections: TaskDetailSection[];
}

/** The frozen vocabulary's own `Mention` — `<SCRATCH>/p10-vocabulary.ts`. */
export interface WireMention {
  /**
   * ⚠️ WHAT THE MENTION ACTUALLY NAMES. A stored mention is `<@id>`, so this
   * is the stable half — `username` may be `''` and `name` follows a rename.
   * `TaskController::mentionsIn()` has sent it since the token changed;
   * declaring it here is what stops the next reader deriving it from the
   * handle, which for somebody who never set one is the empty string.
   */
  id: number;
  username: string;
  name: string;
}

/**
 * One comment's reaction bucket, exactly as `TaskController::reactionsOn()`
 * sends it — raw names and a raw overage count, never a sentence. ⚠️ FIX
 * BATCH V3. This is deliberately NOT `CommentReaction` (the finished shape
 * `CommentThread.tsx` draws): Tier A has no `trans_choice`, so `who`/`more`
 * are turned into `CommentReaction.title` here, with `reactionTitle()`
 * below, before a comment ever reaches that file. See this file's own note
 * by the `commentItems` mapping.
 */
export interface WireCommentReaction {
  emoji: string;
  count: number;
  mine: boolean;
  who: string[];
  more: number;
}

export interface WireTask {
  id: number;
  title: string;
  /** ⚠️ FIXER ROUND — the raw Markdown, missing until now: nothing could be saved back without it. */
  description: string | null;
  /** What `toHtml()` needs beside `description` and every comment's `body` — `ProseContext::for()`; `wiki` is the description's alone. */
  prose: ProseWire;
  /** ⚠️ FIXER ROUND — DEFECT 6. Was missing entirely; see the mentions caption under the description. */
  description_mentions: WireMention[];
  /**
   * ⚠️ FIX BATCH V1. The rich editor's own chrome for the description box —
   * `TaskController::detailPayload()`'s own note on why this rides beside
   * `description` rather than as a sibling of `task`: `chrome` bakes
   * in ids built from THIS task's id, so it is a fact about this task.
   *
   * ⚠️ `chrome` IS PROPS, NOT A RENDERED `markup` STRING ANY MORE. The nodes
   * are built in the browser by `web/rich/chrome.ts`; the WORDS ride once for
   * all three boxes, as `TaskSurfaceData.rich_editor.labels`.
   */
  description_editor: { boxId: string; valueId: string; chrome: RichEditorSpec };
  /** ⚠️ FIX BATCH V1. The comment composer's own chrome — always an empty box; see the controller's own note. */
  comment_composer: { boxId: string; valueId: string; chrome: RichEditorSpec };
  /**
   * ⚠️ FIX BATCH V5b (props contract §4). The SAME box's chrome, reused for
   * WHICHEVER comment is being edited — `TaskController.php`'s own third
   * island beside `comment_composer`, matching `startEditComment()`'s "ONE
   * box" (`task-drawer.js:12397-12400`). `boxId`/`valueId` do not vary per
   * comment; only which row draws them does — see `editingComment` below.
   */
  comment_editor: { boxId: string; valueId: string; chrome: RichEditorSpec };
  assignee: (PersonRef & { assignee: boolean }) | null;
  people: Array<PersonRef & { assignee: boolean }>;
  labels: WireLabel[];
  subtasks: Array<{
    id: number;
    title: string;
    subtasks_count: number;
    /**
     * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 9. Vocabulary revision 3: a
     * sub-task IS a `Task`, serialized whole with no `$hidden`, so every
     * `tasks` column — this one included — is already on the wire. Missing
     * from this type until now, which is why a sub-task row could not draw
     * completion at all.
     */
    completed_at: string | null;
    due_date: string | null;
    assignee_name: string | null;
    assignee_initials: string | null;
    assignee_avatar: string | null;
    /**
     * ⚠️ FIX BATCH V6 — NEW, same reason as the four fields above: already
     * on the wire (a sub-task is a `Task` with no `$hidden`), just not
     * declared here yet. Needed for the "Assigned to me" filter, which
     * compares an id — see `TaskDetailSubtask.assignedTo`'s own docblock.
     */
    assigned_to: number | null;
    /**
     * ⚠️ SUB-TASK PARITY ROUND — NEW, and the same story as every field above
     * it: a sub-task IS a `Task`, serialised whole with no `$hidden`
     * (`TaskController::detail()`'s own `$found->load(['subtasks' => …])`), so
     * all seven of these have been on the wire all along and only this type
     * did not declare them. `type`/`priority` are what the row menu reads off
     * the row (`web/menu/row.ts`'s `stateOf()`); the four schedule columns are
     * what the row's own "when" panel is seeded from —
     * `task-drawer.js:10344-10361`'s `schedule-cell.js`, which fetches the
     * row's task for exactly these.
     */
    type: string | null;
    priority: string | null;
    start_date: string | null;
    due_time: string | null;
    duration_minutes: number | null;
    reminder_offset_minutes: number | null;
    /**
     * ⚠️ FIXER ROUND — DEFECT 3. NOT A COLUMN: two answers ABOUT `due_date`,
     * composed by `TaskController::detailPayload()` from `DueLabel::for()`
     * and `DueLabel::lateBy()` against the READER's own day
     * (`HostClock::nowFor()`, never `APP_TIMEZONE` — the storage zone). They
     * exist so the first paint of a row is already right, before the drawer
     * bundle has resolved `web/dueLabel.ts`; see `dueSaidFor` below for which
     * of the two answers wins once both exist.
     *
     * ⚠️ OPTIONAL, AND MEANINGFULLY SO. A row this screen appended locally
     * after making a sub-task from the description (`addedSubtasks`) has
     * never been near the server; it carries neither, and both readers fall
     * back exactly as they did before this pair existed.
     */
    due_said?: string | null;
    due_overdue?: boolean;
  }>;
  comments: Array<{
    id: number;
    author: PersonRef | null;
    created_at: string;
    when_label: string;
    /**
     * ⚠️ FIX BATCH V5b (props contract §4). The raw Markdown — `Comment`
     * carries no `$hidden` at all (FIX BATCH V1's own finding, above), so
     * this was ALREADY on the JSON; only the TYPE was missing, which is why
     * the in-place editor could not be seeded with what is actually stored.
     */
    body: string;
    mentions: CommentMention[];
    reactions: WireCommentReaction[];
    attachments: AttachmentItem[];
    /** A personal note, only its writer's — optional: a payload from before the feature has none. */
    personal?: boolean;
    pinned: boolean;
    pinned_by_name: string | null;
    viewer_can_edit: boolean;
    viewer_can_delete: boolean;
    viewer_can_pin: boolean;
    viewer_can_react: boolean;
  }>;
  attachments: AttachmentItem[];
  custom_fields: CustomFieldItem[];
  blocked_by: DependencyLinkItem[];
  blocking: DependencyLinkItem[];
  parent: { id: number; title: string } | null;
  recurrence: {
    frequency: string;
    interval: number;
    weekdays: string | number[] | null | undefined;
    mode: string;
    ends_on: string | null;
    max_occurrences: number | null;
  } | null;
  space: { id: number; name: string; personal: boolean } | null;
  spaces: WireTaskSpace[];
  /**
   * Fix round: the server's own answer to "only mine" — `TaskController::
   * detailPayload()`'s `only_mine`, computed over EVERY link (listed or not,
   * visible to this reader or not), unlike `spaces` above which is narrowed
   * to what the drawer actually draws. Read this instead of deriving from
   * `spaces` — see `isOnlyInMyTasks` below.
   */
  only_mine: boolean;
  sections: TaskDetailSection[];
  move_targets: Array<{ id: number; name: string }>;
  time_entries: Array<{
    id: number;
    minutes: number;
    entry_date: string;
    note: string | null;
    who: string;
    viewer_can_delete: boolean;
  }>;
  time_total_minutes: number;
  time_run: unknown | null;
  viewer_can_edit: boolean;
  viewer_can_comment: boolean;
  viewer_can_complete: boolean;
  /** ⚠️ FIXER ROUND — DEFECT 4, loss 1. Was missing entirely; the log form and Start were drawn unconditionally with no gate at all. */
  viewer_can_log_time: boolean;
  viewer_is_following: boolean;
  start_date: string | null;
  due_date: string | null;
  due_time: string | null;
  duration_minutes: number | null;
  reminder_offset_minutes?: number | null;
  /** The VIEWER'S OWN reminders (`TaskReminders::forTask()`) — the Reminders cell beside Due. */
  reminders?: ReminderSpec[];
  priority: string | null;
  type?: string;
  approval_status: string | null;
  completed_at: string | null;
  source_url?: string | null;
}

export interface TaskSurfaceData {
  task: WireTask;
  available_labels: WireLabel[];
  timeline: TaskDetailTimelineRow[];
  timeline_limit: number;
  timeline_more: boolean;
  /** This reader's saved feed filter; absent reads as `all`. */
  history_filter?: 'all' | 'comments';
  schedule: SchedulePickerChrome;
  /**
   * The forty words all three rich editors on this task are drawn with —
   * `App\Services\RichEditorChrome::labels()`.
   *
   * ⚠️ BESIDE THE TASK, NOT ON IT, and one bundle rather than three. The
   * description, the comment composer and the comment editor say the same
   * forty words; only their ids, placeholders and flags differ, and those are
   * each island's own `chrome`. `schedule` above rides here for the identical
   * reason.
   *
   * ⚠️ AND THEY CANNOT BE `t()`d. All forty are ROOT-group keys, which
   * `PijuT` cannot reach — asking the browser's translator for one of them
   * renders the KEY on screen. See `resources/js/ui/app/richEditorSpec.ts`.
   */
  rich_editor: { labels: RichEditorLabels };
}

/**
 * ⚠️ THE TWO FRAMES, AND WHAT EACH ANSWERS FOR THE THREE CALLBACKS — see this
 * file's own top docblock for the reasoning; this is the shape of it.
 * `screens/App/Task.tsx` is `frame: 'page'`; `app/task/TaskPanelHost.tsx`
 * (stage 2) is `frame: 'panel'`. Nothing in this file reads `frame` to draw
 * anything differently beyond the wrapping shell's own modifier class below
 * — every other difference between the two lives entirely in which function
 * each frame hands down as `refresh`/`onOpenTask`/`onLeave`.
 */
export interface TaskSurfaceProps {
  boardsRequest?: object;
  data: TaskSurfaceData;
  /** Re-ask for the props a write changed. Page: an Inertia re-visit of its own URL. Panel: a re-fetch. */
  refresh: (only: string[]) => void;
  /** Open a DIFFERENT task — a dependency, a sub-task, the parent, a duplicate/follow-up. Page: navigates. Panel: swaps. */
  onOpenTask: (id: number) => void;
  /** What a delete does once it lands and there is nothing left to show. Page: navigate to the task's board. Panel: close and reload — the Undo toast is read on the next document load. */
  onLeave: () => void;
  frame: 'page' | 'panel';
  /**
   * How much of the action row's right end the frame paints its own controls
   * over — where the panel sits, and the ✕ that shuts it — now that they share
   * that row's line instead of sitting on a strip above it. See
   * `TaskDetailViewProps.headReserve`; the page frame draws no chrome and
   * reserves nothing.
   */
  headReserve?: number;
}

/**
 * Which of the anchor-free "add" doors is open, if any.
 *
 * ⚠️ `'assignee'` IS ITS OWN KIND, SEPARATE FROM `'people'` — the two write
 * different endpoints (`/assign` vs `/followers`) and `'assignee'`'s own list
 * carries a synthetic "Unassigned" option `'people'`'s never does. Folding
 * them into one door is the bug `onPickPeople` used to be: it decided which
 * endpoint to call by whether an assignee already existed, which meant a
 * task that already had one could never reach the follower endpoint through
 * "add person" — the reader could add followers or nothing at all.
 */
/**
 * ⚠️ FIX BATCH V4 — `'parent'` ADDED. `web/menu/row.ts`'s own "Convert to ›
 * Subtask" row (`showParents()`): which task this one should sit under,
 * fetched from `GET /items/{id}/parent-options` the same way every other
 * kind here fetches its own candidates, and posted to `POST /items/{id}/
 * parent` on pick — see `onPickParent` below.
 */
/**
 * ⚠️ FIX ROUND — `'subtaskAssignee'` REMOVED. It used to open the shared
 * `AddPicker` MODAL for the composer's own assignee door — see git history
 * for that shape. The composer's assignee popover and every row's own now
 * render INLINE (`PopoverField`/`PopoverList`, `TaskDetailView.tsx`'s own,
 * the fourth-and-a-half use of the idiom `people`/`labels`/`boards`/
 * `blocked_by`/`blocking` already carry) off a SEPARATE, cached candidate
 * list — see `subtaskAssignOptions`/`onNeedSubtaskAssignOptions` below —
 * never through this file's own `picker`/`pickerOptions` state, which
 * stays exactly the shape it was for the doors that still open a modal.
 */
type PickerKind =
  | 'people'
  | 'assignee'
  | 'boards'
  | 'labels'
  | 'blocked_by'
  | 'blocking'
  | 'parent'
  | null;

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

const SCHEDULE_GLYPHS: SchedulePickerGlyphs = {
  quickToday: icon('fas fa-calendar-day'),
  quickTomorrow: icon('fas fa-sun'),
  quickNextWeek: icon('fas fa-calendar-plus'),
  quickTonight: icon('fas fa-moon'),
  previousMonth: icon('fas fa-chevron-left'),
  thisMonth: icon('fas fa-calendar-day'),
  nextMonth: icon('fas fa-chevron-right'),
  time: icon('fas fa-clock'),
  reminder: icon('fas fa-bell'),
  repeat: icon('fas fa-repeat'),
  startDate: icon('fas fa-calendar-day'),
  endDate: icon('fas fa-calendar-check'),
  allDay: icon('fas fa-sun'),
  chevron: icon('fas fa-chevron-right'),
  tick: icon('fas fa-check'),
};

const DATE_EMPTY = icon('far fa-calendar');
const DATE_PLUS = icon('fas fa-plus');
const DATE_CLEAR = icon('fas fa-xmark');

/**
 * Today, as `Y-m-d`, off the BROWSER'S clock.
 *
 * ⚠️ THE SERVER'S ANSWER IS ON THE WIRE NOW, AND THIS STILL IGNORES IT.
 * `Home.tsx` and `Mine.tsx` both read `schedule.today` —
 * `HostClock::nowFor($adminId)`, the reader's own day rather than their
 * device's — and since the zone note folded
 * `TaskController::detailPayload()` onto `ScheduleChrome::for($readerNow)`,
 * this payload carries the identical field. Until this container reads it,
 * a reader whose profile zone differs from their device's sees this panel
 * name a different "Today" from the one their rows are coloured against.
 * See this file's top docblock for the one-line change.
 */
function browserToday(): string {
  const now = new Date();

  return `${now.getFullYear()}-${`0${now.getMonth() + 1}`.slice(-2)}-${`0${now.getDate()}`.slice(-2)}`;
}

/**
 * ⚠️ NEW. `TaskDetailView`'s own `narrow` prop, seeded and watched here —
 * that file may not call `matchMedia` itself (Tier A's own rule), so this
 * is `Host.tsx`'s exact house pattern (`readNarrow()`/`NARROW_QUERY`/the
 * `change` listener, `resources/js/web/settings/Host.tsx:76-108`), same
 * 640px breakpoint (`app-drawer.css:2517-2520`'s own `@media (max-width:
 * 640px)`). Lives HERE rather than in either frame (`screens/App/Task.tsx`,
 * `TaskPanelHost.tsx`) because both mount this same body — see this file's
 * own top docblock on why everything a Tier A view cannot own belongs here.
 * `CustomFieldList`'s own grid is the first thing on this screen that reads
 * it; the five width-conditional folds already had a `narrow` prop to
 * accept one, wired to nothing until now — this closes that gap too.
 */
const NARROW_QUERY = '(max-width: 640px)';

function readNarrow(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;

  return window.matchMedia(NARROW_QUERY).matches;
}

/**
 * ⚠️ THE SECOND QUERY, AND IT IS ABOUT THE INPUT DEVICE RATHER THAN THE
 * SCREEN — `app.css:5231-5243`'s own `@media (hover: none)`, whose comment
 * says exactly that: *"what decides this is the input device, not the screen.
 * A touch laptop gets the row too, which costs nothing; a narrow desktop
 * window keeps the quiet version, which is the point."* Read and watched the
 * same way `NARROW_QUERY` above is, and handed to `TaskDetailView` beside it;
 * `CommentThread` is what reads it, to stop hiding a comment's controls behind
 * a hover a phone never produces.
 */
const COARSE_QUERY = '(hover: none)';

function readCoarsePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;

  return window.matchMedia(COARSE_QUERY).matches;
}

/**
 * ⚠️ FIX BATCH V6 — NEW. A `client_token` for the sub-task composer's own
 * create — vanilla's own minter, `window.TaskCreate.newToken()`
 * (`task-create.js:54`), reached everywhere else in this codebase through
 * that `window` door; there is no such door on the React side to call
 * instead. `Notes.tsx`'s own composer mints one the identical way
 * (`randomUUID()`, falling back for a browser without it) — copied here
 * rather than reused by import, since that file exports no shared helper
 * and this is a small, self-contained algorithm to duplicate rather than a
 * rule to risk drifting from by hand.
 */
function newSubtaskClientToken(): string {
  return typeof window.crypto?.randomUUID === 'function'
    ? window.crypto.randomUUID()
    : `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * ⚠️ FIXER ROUND — DEFECT 8. The client-side twin of `App\Support\SpacePath::
 * segment()` — AGENTS.md's own rule: "build the path with `SpacePath::for()`
 * or `space_path()`." There is no such helper on this wire (`task.space`
 * carries only `{id, name, personal}`, no pre-built path), so this reproduces
 * the slug rule locally rather than paying a redirect on every board link
 * this screen draws (`SpacePath`'s own doc: a bare numeric path 301s to the
 * canonical slugged one). A reasonable port of `Str::slug()` for the common
 * case — ASCII fold, lower-case, non-alphanumeric runs collapsed to one
 * hyphen, trimmed, capped at 60 chars — never a byte-for-byte match for
 * every Unicode input Laravel's own transliteration table handles, which is
 * why an empty result (a name with nothing ASCII in it) falls back to the
 * bare id exactly as the PHP side does for the identical reason.
 */
/**
 * ⚠️ FIXER ROUND — DEFECT 7. `web/linkTitle.ts`'s own `soleUrl()`, ported: the
 * whole box holds nothing BUT an address, never a sentence with one in the
 * middle of it — which is what `watchPastedLinkIn` needs to tell "paste a
 * link as the name" apart from "paste a link into a sentence" (the
 * description's own job, through `TaskMarkdown`, not this one).
 */
function soleUrl(text: string): string | null {
  const trimmed = text.trim();

  if (trimmed === '' || trimmed.length > 2048 || /\s/.test(trimmed)) return null;

  if (/^https?:\/\/[^\s<>"'`]+$/i.test(trimmed)) return trimmed;

  // `www.example.org/x` is what a copy out of an address bar often looks
  // like, and it is unambiguous enough to be worth the scheme.
  if (/^www\.[^\s<>"'`]+$/i.test(trimmed)) return `https://${trimmed}`;

  return null;
}

/**
 * ⚠️ FIX BATCH V5b (props contract §1). `TasksLinkTitle.drawable()`
 * (`web/linkTitle.ts:394-396`), read rather than re-argued: whether a stored
 * address is one this application will turn into a link at all. `renderSource()`
 * (`task-drawer.js:8791`) hides the WHOLE line when this is false — a row
 * written before the server-side scheme rule existed must not become an
 * `href` here either. `TaskDetailSourceProps.url`'s own contract is "`null`
 * hides the line outright," with Tier A drawing no gate of its own ("Tier A
 * parses no URLs"), so this container is the only place that check can live.
 */
function drawableSourceUrl(url: string | null | undefined): string | null {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim()) ? url : null;
}

/**
 * `TasksLinkTitle.hostOf()` (`web/linkTitle.ts:372-378`), read rather than
 * re-argued: the host, `www.` dropped, or the whole address if the browser's
 * own `URL` cannot parse it as one — never throw out of a render.
 */
function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

export function spacePath(id: number, name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');

  return slug === '' ? `/spaces/${id}` : `/spaces/${id}-${slug}`;
}

const ATTACHMENT_LABELS = { open: t('preview'), delete: t('delete'), download: t('download'), empty: null };

/**
 * The finished "X reacted with Y" sentence one reaction bucket draws as its
 * accessible title — `task-drawer.js:3499-3516`'s own `paintReactions()`,
 * read line for line rather than re-argued. ⚠️ FIX BATCH V3.
 *
 * ⚠️ `null` MEANS THE SAME THING IT DOES THERE: no reactor's name resolved
 * (`row.who` came back empty, which `reactionsOn()`'s own docblock says
 * happens for a nameless account and is deliberately not counted into
 * `more` either — "and 1 more" pointing at nobody is worse than saying
 * nothing). `CommentThread.tsx` falls back to a bare `emoji count`
 * accessible name for that case, since a button needs SOME name.
 */
function reactionTitle(row: WireCommentReaction): string | null {
  const names = row.who.filter((name) => name !== '');
  let listed = names.join(', ');

  if (listed !== '' && row.more > 0) {
    listed = t('comment_reacted_and_more', { names: listed, count: row.more });
  }

  if (listed === '') return null;

  return t('comment_reacted_by', { names: listed, emoji: row.emoji });
}


/**
 * ⚠️ FIXER ROUND — `task-drawer.js:115`'s own `HELD_IF_OFFLINE`, sent on
 * exactly the writes `watchField()` drives (title, description, priority —
 * `:9273-9275`): a plain field save that already carries a `base` an offline
 * replay can be checked against. See `web/write.ts`'s own docblock on the
 * `post()` parameter this constant is handed through.
 */
const HELD_IF_OFFLINE = { 'X-Offline-Queue': '1' };

/** A fork refused by the network (5xx, 419, 429) after its box went, with no command queue to hold it (collab P8 review B2). */
const FORK_RETRIES = [2_000, 10_000, 30_000];

/**
 * Send that fork again from here, which outlives the surface: no later commit can carry its words. Safe to
 * repeat — a fork never overwrites, and the server keeps one forked text once (`keepForkedDescription`'s token).
 */
function retryFork(url: string, body: Record<string, unknown>, waits = FORK_RETRIES): void {
  const [wait, ...rest] = waits;

  if (wait === undefined) {
    flash(t('save_failed'), 'danger');

    return;
  }

  window.setTimeout(() => void post(url, body).then((answer) => {
    if (answer.kind === 'refused' && answer.body.conflict !== true && ![403, 404, 409].includes(answer.status ?? 0)) retryFork(url, body, rest);
  }), wait);
}

/**
 * ⚠️ ROUND 5 — LOST BEHAVIOUR 7. `task-drawer.js:11895`'s own `LIVE_SETTLE_MS`:
 * how long a burst of messages about this task's boards is allowed to settle
 * before the panel asks the server again. NOT `useLive.ts`/`useMineLive.ts`'s
 * 120 ms, and the difference is deliberate — see the live effect's own docblock
 * on why a panel's number is not a list's.
 */
const LIVE_SETTLE_MS = 500;

/**
 * `task-drawer.js:11898`'s own `LIVE_RETRY_MS`: how long to wait before asking
 * again when the reader is mid-keystroke. A plain interval with no ceiling,
 * that file's own choice — *"this panel is one task and one fetch, and a
 * ceiling that clamps the retry to zero is how [live.js] came to spin."*
 */
const LIVE_RETRY_MS = 1500;

/**
 * `web/viewRefresh.ts`'s own `READY_EVENT` — the announcement it makes on
 * `document` as it publishes `window.TasksViewRefresh`. A literal rather than
 * a read off that object, for the reason `TYPING_EVENT` below is one and
 * `useLive.ts` keeps the identical string as one: the whole point of listening
 * for it is that the object carrying its name is not there yet.
 */
const VIEW_REFRESH_READY_EVENT = 'tasks:view-refresh-ready';

/**
 * The two members of `window.TasksViewRefresh` this file asks for. Read off
 * `window` rather than imported, the established exception `refreshViewBehind`
 * below states in full: `useLive.ts`, `useMineLive.ts` and `ClockHost.tsx` all
 * reach for this same object the same way, because no `web/seams.ts` seam
 * covers it yet.
 */
interface ViewRefreshSeam {
  adopt?(reask: () => unknown): () => void;
  adopted?(): boolean;
}

/**
 * ⚠️ ROUND 5 FIXER — FINDING 2. MAKE `live.js` JOIN THE CHANNEL ON A PAGE THAT
 * ADOPTS NOTHING, WHICH IS WHERE BOTH OF THIS ROUND'S LIVE FIXES WERE DEAD.
 *
 * `live.js` resolves its view root at module-parse time (`:308-311`) over four
 * BLADE selectors, and React has not drawn anything when that runs — so `root`
 * is ALWAYS `null` on an Inertia document and `start()` (`:911`) subscribes to
 * nothing at all, waiting instead for one of two doors to say somebody wants
 * the socket:
 *
 *   - `tasks:drawer-open` — the vanilla drawer's own signal, and **nothing
 *     dispatches it any more**: round 5 deleted `task-drawer.js`, which was its
 *     only dispatcher, and `live.js:876-881`'s own new comment says so. The
 *     listener is kept there for a future opener; this is not it (see below).
 *   - `TasksViewRefresh.ADOPTED_EVENT` — fired by `adopt()`, whose only callers
 *     are `web/app/home/useLive.ts` (Home), `web/app/mine/useMineLive.ts`
 *     (`/mine`, `/spaces/{id}`) and `web/app/plan/ClockHost.tsx` (`/plan`).
 *
 * So on `/t/{task}`, `/search`, `/files`, `/notes`, `/activity`, `/habits`,
 * `/stats` and `/focus` the channel was never joined, and both of this round's
 * live features were dead there with every other part of them correctly wired:
 * lost behaviour 7's listener never heard a `tasks:space-changed` (the panel
 * sat on a stale title exactly as before the fix), and lost behaviour 4 was
 * dead in BOTH directions — `whisper()` looks up `joined[spaceId]`,
 * finds nothing and answers `false`, and no `tasks:typing` ever arrives. Every
 * test passed because the panel was exercised over Home and `/mine`, which
 * adopt.
 *
 * ⚠️ WHY THE DOOR IS OPENED FROM *THIS* FILE AND NOT FROM `TaskPanelHost`. The
 * host is mounted under `Shell.tsx` on every React screen, but it is SHUT on
 * `/t/{task}` — that route draws this surface as the PAGE — so a door opened
 * when the panel opens would have left the page frame exactly as dead as it
 * was. This component is the one thing mounted in both frames, which is what
 * makes a single rule cover every screen at once: the surface that needs the
 * socket is the surface that asks for it, wherever it is drawn.
 *
 * ⚠️ AND IT STANDS DOWN WHERE A SCREEN ALREADY OWNS THE REDRAW. `adopt()` is
 * ONE PER DOCUMENT, LAST CALL WINS (its own docblock), so adopting blindly from
 * here would replace Home's or `/mine`'s registration with this one the moment
 * a panel opened over them — and withdrawing it on close would then leave those
 * screens with no adoption at all, which is worse than the defect being fixed.
 * `adopted()` is asked first and this stands down when the answer is yes.
 * Nothing races it: `Shell.tsx` renders `{children}` above `<TaskPanelHost />`,
 * and React runs passive effects in tree order, so a screen's own mount effect
 * has always run before a surface inside the panel reaches this. The reverse
 * case needs no guard at all — a screen that adopts AFTER this replaces the
 * registration, which is correct, and the disposer below is identity-guarded
 * inside `adopt()` so it can never clear somebody else's.
 *
 * ⚠️ AND THE REASK REJECTS, WHICH IS THE WHOLE OF WHAT KEEPS THIS CHANGE TO THE
 * SOCKET. An adoption is read by two different things: `live.js`'s gate, which
 * is what this is for, and `TasksViewRefresh.refresh()`, which is the whole
 * DOCUMENT's answer to "redraw the view". This surface does not own `/search`'s
 * results or `/files`'s tree and must not start answering for them — and a
 * reask that merely did nothing would not be neutral either, because it would
 * RESOLVE: `web/offline/offline.ts`'s outbox drain and `web/taskUndo.ts` both
 * go through `redraw()`, whose `window.location.reload()` floor exists exactly
 * for a `refresh()` that rejects, and a silent no-op would take that floor away
 * without a word. So the reask throws the same `no view root` `refresh()` threw
 * here before anything adopted, down to the message, and no caller anywhere can
 * tell the two apart. The only thing adopting changes is whether the socket is
 * joined.
 *
 * ⚠️ WHAT THIS DELIBERATELY DOES NOT DO IS GIVE `/t/{task}` A SCREEN-LEVEL
 * ADOPTION. `screens/App/Task.tsx` has a real Inertia re-ask in its hand and
 * could hand it to `adopt()`; that would be a better answer than the reload
 * `redrawOrReload()` falls to there today, and it would also let a colleague's
 * message reach `reask()` through `live.js`'s own 800 ms settle, PAST this
 * panel's `busy()` rules — a repaint under an open popover is exactly what
 * those rules refuse. Both halves are that screen's decision to take, with its
 * own trade-off; reported rather than taken here, where the defect is only that
 * the socket is never joined.
 *
 * ⚠️ AND THE REGISTRATION IS HELD, NOT ANNOUNCED AND WITHDRAWN. `live.js`'s
 * `start()` can run long after this mounts — with no `window.echo` yet it waits
 * for `admin:realtime`, which is a socket CONNECTING — and its synchronous half
 * asks `TasksViewRefresh.adopted()` at that moment rather than replaying an
 * event it was not there for. A door that announced itself and then stood down
 * would answer `false` there and leave the page permanently unsubscribed, which
 * is the defect this fixes wearing a different hat.
 *
 * ⚠️ AND IT CANNOT DOUBLE-SUBSCRIBE. `live.js`'s `ready()` carries its own
 * `subscribed` guard and unbinds both listeners the first time either fires, so
 * only the FIRST door ever calls `subscribe(echo)` — a second call would
 * register a second `channel.listen()` on the same channel and run every
 * handler on this page twice. This adds one caller that fires at most once per
 * mount and only when nothing is adopted, so it is never the second.
 *
 * @returns A disposer — always safe to call, whether or not anything was
 *          actually adopted, and whether or not the wait below is still
 *          pending. `useLive.ts`'s own `adoptView()` contract.
 */
function openTheSocketDoor(): () => void {
  let dispose: (() => void) | null = null;

  const take = (): void => {
    const seam = (window as unknown as { TasksViewRefresh?: ViewRefreshSeam }).TasksViewRefresh;

    if (seam === undefined || typeof seam.adopt !== 'function') return;

    // ⚠️ A MISSING `adopted` IS TREATED AS "NOBODY HAS". The two members are
    // published in one object literal by `web/viewRefresh.ts` and there is no
    // build of this tree where one exists without the other; failing toward the
    // socket being joined is the direction the reader notices.
    if (typeof seam.adopted === 'function' && seam.adopted()) return;

    dispose = seam.adopt(() => {
      throw new Error('no view root');
    });
  };

  // ⚠️ NOW, OR THE MOMENT THAT FILE LOADS — `useLive.ts`'s own measured defect
  // (2026-09-10), kept here in one shape rather than borrowed: a mount effect
  // can run before `window.TasksViewRefresh` exists, and looking once would
  // hand back a no-op for ever on the very documents this door is for.
  const ready = (): void => {
    document.removeEventListener(VIEW_REFRESH_READY_EVENT, ready);
    take();
  };

  take();

  // ⚠️ "DID NOT ADOPT" COVERS BOTH REASONS ON PURPOSE. Not published yet is the
  // case worth waiting for; already owned by a screen leaves an idle listener
  // for an announcement that has already been made, which costs nothing and is
  // removed by the disposer below either way.
  if (dispose === null) document.addEventListener(VIEW_REFRESH_READY_EVENT, ready);

  return () => {
    document.removeEventListener(VIEW_REFRESH_READY_EVENT, ready);
    dispose?.();
    dispose = null;
  };
}

/**
 * ⚠️ ROUND 5 — LOST BEHAVIOUR 4. How long one "still writing" notice is good
 * for — `task-drawer.js:12054`'s own `TYPING_GOOD_FOR`.
 *
 * ⚠️ THE FORGETTING IS THE WHOLE MECHANISM, and it is the only thing that ever
 * takes a name off this panel. NOBODY SENDS "I HAVE STOPPED": there is no such
 * message in `live.js`, no event class behind it and no endpoint — a reader who
 * shuts the tab mid-word would otherwise leave their name under a colleague's
 * comment box for ever. The number is deliberately a little LONGER than
 * `TYPING_EVERY` below, so somebody who is still typing keeps their own notice
 * alive with their next repeat and somebody who has stopped lets it lapse.
 */
const TYPING_GOOD_FOR = 5000;

/**
 * The shortest gap between two notices this panel will SEND —
 * `task-drawer.js:12057`'s own `TYPING_EVERY`.
 *
 * ⚠️ CHEAP IS NOT FREE. One whisper wakes every subscriber of the space's
 * channel, and without this gap it would be a message per keystroke.
 */
const TYPING_EVERY = 2500;

/**
 * ⚠️ ROUND 5 FIXER — FINDING 6. How many times one panel session will ask the
 * space for its people list after the answer was REFUSED, before it gives up
 * on the notice for this task.
 *
 * ⚠️ A CEILING RATHER THAN A FLAG, BECAUSE BOTH FAILURES ARE REAL. Setting the
 * list to `'done'` on a refusal — which is what this did — killed the notice
 * for the rest of the panel session on one bad answer: the first whisper of a
 * session arriving during a network blip left the list empty and every later
 * whisper then took the `name === undefined` branch, called
 * `askForTypingPeople()`, and returned at its `!== 'idle'` guard with nothing
 * stored. The notice never worked again for that task, where the vanilla
 * re-asked on every open and so recovered. Going back to `'idle'` with no bound
 * is the other failure: a dead endpoint and a colleague typing steadily would
 * be one refused request per `TYPING_EVERY`, for ever. Three attempts recovers
 * a blip and stops there.
 */
const TYPING_PEOPLE_TRIES = 3;

/**
 * `live.js:715`'s own announcement — the whisper, turned into a plain DOM event
 * on the document. A literal rather than `window.TasksLive.TYPING`, for the
 * reason `useLive.ts` keeps `tasks:view-refresh-ready` as one: the point of
 * listening is that the object carrying the name may not be there.
 */
const TYPING_EVENT = 'tasks:typing';

/**
 * The two things a colleague can be seen doing, each its own whisper and its
 * own notice: writing a comment, or editing the description. Everything below
 * — the people list, the expiry, the throttle — is shared; only the
 * bookkeeping is kept per kind.
 */
type Doing = 'typing' | 'editing';

const DOING_EVENTS: Record<Doing, string> = { typing: TYPING_EVENT, editing: 'tasks:editing' };

/**
 * How many recently-used colleagues the popover leads with —
 * `task-drawer.js:1414`'s own `RECENT_PEOPLE`. Deliberately smaller than
 * `RecentPeople::SHORTLIST` (12): that constant's own docblock calls the
 * difference *"the headroom for [dropping everybody already on the task], not a
 * second opinion about how long the shortlist should be."*
 */
const RECENT_PEOPLE = 5;

/**
 * ⚠️ ROUND 5 — LOST BEHAVIOUR 5. `recentSuggestions()` (`task-drawer.js:2689`),
 * ported: who this reader last put on a task, in front of everybody else.
 *
 * ⚠️ LOOKED UP IN THE OFFERED LIST RATHER THAN CARRIED, that function's own
 * rule: `recent` is IDS, and the name, the two letters and the photo all come
 * from the one list the picker is built from — so a colleague cannot be
 * suggested in a shape the row below would draw differently, and an id this
 * board's answer does not hold simply falls out. `SpaceController::assignable()`
 * says the same thing from its end (`:1605`): *"`recent` IS A SUBSET OF
 * `admins`, ALWAYS … a second copy is how a picker comes to draw one colleague
 * under two spellings."*
 *
 * ⚠️ THE CAP COUNTS WHAT SURVIVED, NOT WHAT WAS SENT. `offerable` has already
 * had everybody on the task removed, so five names always means five names a
 * reader can actually press.
 *
 * ⚠️ AND THE SERVER'S ORDER IS KEPT — recency is a fact about this reader's own
 * history that the browser has no way to work out.
 *
 * ⚠️ THE HEADING IS A `hint` ON EACH ROW, WHERE THE VANILLA DREW A ROW OF ITS
 * OWN. `peopleHint()` appended one `<li role="presentation">` above the names
 * and put the same words on the list's `aria-label`; `PopoverList` (Tier A,
 * `ui/app/task/Popover.tsx`) has a real `group: {key, title}` channel that would
 * draw exactly that — but `TaskDetailPickerOption` does not carry `group`, and
 * that type is another unit's file this round. `hint` is the channel that
 * exists, it is already how a transfer row names its workspace, and it names
 * every shortlisted row rather than the block above them. Reported rather than
 * worked around: the group heading is the better shape and is one field away.
 *
 * ⚠️ AND THE WHOLE LIST STILL FOLLOWS THE SHORTLIST, where the vanilla drew the
 * shortlist ALONE until something was typed. `PopoverList` owns its own search
 * box and shows every option for an empty query; that is Tier A's decision, not
 * this container's, so the honest port is "the five first, and named" rather
 * than a second filter fought in here.
 */
function recentFirst(offerable: AddPickerOption[], recent: unknown): AddPickerOption[] {
  const ids = Array.isArray(recent) ? recent.map((id) => String(id)) : [];
  const shortlist: AddPickerOption[] = [];
  const chosen = new Set<string>();

  for (const id of ids) {
    if (shortlist.length >= RECENT_PEOPLE) break;

    if (chosen.has(id)) continue;

    const person = offerable.find((one) => String(one.id) === id);

    if (person === undefined) continue;

    chosen.add(id);
    shortlist.push({ ...person, hint: t('people_recent') });
  }

  return [...shortlist, ...offerable.filter((one) => !chosen.has(String(one.id)))];
}

/** The seven reminder names the Reminders cell says its offsets with. */
function reminderName(offset: number): string {
  if (offset === 0) return t('reminder_on_time');
  if (offset === 5) return t('reminder_5_min');
  if (offset === 30) return t('reminder_30_min');
  if (offset === 60) return t('reminder_1_hour');
  if (offset === 1440) return t('reminder_1_day');
  if (offset === 2880) return t('reminder_2_days');
  if (offset === 10080) return t('reminder_1_week');

  return String(offset);
}

export default function TaskSurface(props: TaskSurfaceProps): React.ReactElement {
  const { data, refresh, onOpenTask, onLeave, frame } = props;
  const { task, available_labels, timeline_limit, schedule, rich_editor } = data;

  /**
   * ⚠️ FIX BATCH V6 — NEW. The shared `reader` Inertia prop
   * (`HandleInertiaRequests::share()`, four fields — never the whole
   * `users` row) is what every page already carries the signed-in admin's
   * own id on; nothing about a task's own payload needs to repeat it. Read
   * here, for `viewedSubtasks()`'s own "assigned to me" filter — the ONLY
   * reason this file needs to know who is looking at all.
   */
  const reader = (usePage().props as unknown as { reader: { id: number } | null }).reader;
  const viewerId: number | null = reader?.id ?? null;
  /**
   * ⚠️ NEW — THE PALETTE, FOR THE FEW RAW DOM NODES THIS CONTAINER DRAWS
   * ITSELF. Tier A reads it through `useTokens()` and nothing else; the
   * handful of real elements down here (the label colour `<input>`, the
   * mentions caption, the comment Post button) were carrying hard-coded hex
   * literals — `#6b7280`, `#ccc`, `#2451ff`, `#fff` — none of which is a
   * value this product's palette holds. `SchedulePickerHost.tsx` and
   * `TaskSchedule.ts` already reach for the same hook from `web/`; the
   * direction is right (`web/` depends on `ui/`, never the reverse).
   */
  const tokens = useTokens();

  useEffect(() => {
    // The lightbox, for attachment previews — `Home.tsx`/`Files.tsx`'s own
    // mount import and the same bargain: undefined means a plain download.
    // No `@ts-expect-error` since Phase 8 seam #8: it is in this program now.
    void import('../../filePreview').catch(() => {});
    // The "Undo" offer a delete leaves for the page it navigates to — see
    // `web/seams.ts`'s own `rememberTaskUndo` docblock. No `@ts-expect-error`
    // here since Phase 8 seam #7: it is a TypeScript module in this program.
    void import('../../taskUndo').catch(() => {});
  }, []);

  const today = browserToday();

  /* ── the words a sub-task's own deadline is said in ──────────────────── */

  /**
   * ⚠️ `subtaskDateControl()`'s OWN TWO CALLS, MADE HERE BECAUSE TIER A
   * CANNOT MAKE THEM. `task-drawer.js:4613-4617` reads a row's deadline as
   * `TasksDateField.labelFor(value, '', t)` and `TasksDateField.overdue(value,
   * !!sub.completed_at)`; `TasksDueLabel` lives on `window`, so `web/seams.ts`
   * is the only door onto it and `DateCell`'s own rule ("`said` arrives
   * finished") is what a Tier A date control gets instead.
   *
   * ⚠️ `useTaskSchedule` ALREADY LOADS THE SAME MODULE — this is a second
   * `loadDueLabel()` into the SAME memoised `loadDrawer()` promise, not a
   * second fetch (`web/app/schedule/load.ts`'s own docblock). Undefined until
   * it settles, and every read below falls back to the raw ISO exactly as
   * `labelFor()` itself does with no module loaded (`date-field.js:78-83`).
   */
  const [dueWords, setDueWords] = useState<DueLabel | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    void loadDueLabel().then((words) => {
      if (!cancelled) setDueWords(words);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  /** ⚠️ `TasksDueLabel.label`'s translator is `(key, fallback)` — TWO arguments (`seams.ts:410`). */
  const sayDate = (key: string, _fallback: string): string => t(key);

  /**
   * ⚠️ FIXER ROUND — DEFECT 3. `served` IS THE CONTROLLER'S OWN FINISHED
   * STRING, AND IT IS WHAT THE FIRST PAINT DRAWS. `dueWords` arrives only
   * once `loadDrawer()` has settled — fourteen sequentially-awaited dynamic
   * imports (`web/drawer.ts:100-153`) — and until then this used to hand back
   * the raw `value`, so `/t/{task}` on a cold cache drew "2026-09-07" in
   * `tokens.ink` for a few hundred milliseconds before it became "Yesterday"
   * in `--brick`. The established answer is the one this file's own sibling
   * documents: `DateCell.tsx` — *"`said` arrives finished — `DueLabel::
   * forDate()` on the first paint"* — which is how `HomeScreen` and
   * `SearchScreen` have always sent a due date.
   *
   * ⚠️ THE CLIENT DERIVATION WINS THE MOMENT IT EXISTS, and the server's
   * string is consulted ONLY while `dueWords` is undefined. It is a fallback
   * for the ISO, not a replacement for the derivation: the sub-task COMPOSER
   * holds a draft date with no round trip at all (it passes no `served`), and
   * a row's own date can move under `onSetSubtaskDue` before its re-ask
   * lands. Ordering it the other way would also freeze a page left open past
   * midnight on the server's idea of "Today".
   */
  const dueSaidFor = (value: string | null, served?: string | null): string =>
    value === null ? '' : (dueWords?.label(value, sayDate) ?? served ?? value);

  /**
   * `overdue(value, done)` — `date-field.js:52-67`, reproduced rather than
   * imported because `TasksDateField` is not one of the seams this file may
   * reach (only `TasksDueLabel` is, and `parse()` is the half that matters):
   * midnight today, the row's OWN completion, and nothing else. A sub-task
   * finished last week is finished, not owed.
   *
   * ⚠️ AND `served` FOR THE SAME WINDOW `dueSaidFor` USES IT FOR — the other
   * half of defect 3. A row overdue by a day painted in `tokens.ink` and then
   * flipped to `--brick` is the same first-paint lie as the ISO, told in
   * colour. `DueLabel::lateBy()` is what answers it on the server, the same
   * pair `HomeScreen::taskRows()` sends.
   */
  const dueOverdueFor = (value: string | null, completedAt: string | null, served?: boolean): boolean => {
    if (completedAt !== null || value === null) return false;

    // The one window this is for: nothing loaded, so there is nothing to
    // derive from and the controller's own answer stands.
    if (dueWords === undefined) return served ?? false;

    const at = dueWords.parse(value);

    if (at === null) return false;

    const now = new Date();

    return at.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  };

  /* ── Escape and an outside click shut whichever popover is open ─────── */

  /**
   * ⚠️ THE DOCUMENT IS TIER B's, AND SO IS THIS. `TaskDetailView` holds the
   * open/close state and may not touch `document`; it fills the ref below and
   * reports whether anything is open, and this is the pair of listeners that
   * calls in. Vanilla's own rule is `task-drawer.js:10843-10855` — *"Escape
   * shuts the POPOVER rather than the drawer behind it — the same reason the
   * actions menu takes the key, and the same reason a sub-task rename does"*
   * — with `preventDefault()`/`stopPropagation()` (`:10851-10852`) so the
   * drawer behind does not close with it, and `.focus()` back onto the
   * trigger.
   *
   * ⚠️ CAPTURE PHASE — react-native-web's `Pressable` calls
   * `stopPropagation()` on click and keydown, so a bubble-phase document
   * listener never fires. Measured fact about this codebase, stated verbatim
   * at `SpaceSettings.tsx:307-308` and `ColourDot.tsx:16-21`; this is the
   * same implementation one screen along.
   *
   * ⚠️ AND ONLY WHILE SOMETHING IS OPEN, so an Escape anywhere else on the
   * page (a dialog, a rename box, the drawer's own close) is untouched —
   * `SpaceSettings.tsx:310`'s own early return.
   */
  const popoverDismiss = useRef<(() => boolean) | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);

  /**
   * ⚠️ FIXER ROUND — DEFECT 1. `TaskRichBox`'s own `onPopout`, for the
   * description's box alone — see `TaskDetailView.tsx`'s
   * `descriptionPopoverOpen` docblock and `TaskRichBox.tsx`'s `onPopout`
   * one. STATE, not a ref: `TaskDetailView` has to re-render to add
   * `styles.sectionAbove` to the description band once told, and a ref
   * write triggers no render at all.
   */
  const [descriptionPopoverOpen, setDescriptionPopoverOpen] = useState(false);

  usePopoverDismiss(popoverOpen, popoverDismiss);

  /* ── narrow (640px), for the width-conditional folds and the fields grid ── */

  const [narrow, setNarrow] = useState<boolean>(readNarrow);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mql = window.matchMedia(NARROW_QUERY);
    setNarrow(mql.matches);

    const onChange = (event: MediaQueryListEvent): void => setNarrow(event.matches);
    mql.addEventListener('change', onChange);

    return () => mql.removeEventListener('change', onChange);
  }, []);

  /* ── a coarse pointer, for the comment row's hover-only controls ─────── */

  const [coarsePointer, setCoarsePointer] = useState<boolean>(readCoarsePointer);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mql = window.matchMedia(COARSE_QUERY);
    setCoarsePointer(mql.matches);

    const onChange = (event: MediaQueryListEvent): void => setCoarsePointer(event.matches);
    mql.addEventListener('change', onChange);

    return () => mql.removeEventListener('change', onChange);
  }, []);

  /* ── re-asking the server ───────────────────────────────────────────── */

  const reask = (only: string[] = ['task', 'available_labels', 'timeline', 'timeline_limit', 'timeline_more']): void => {
    refresh(only);
  };

  // "Load older": pages after the newest `data.timeline`, read from the session route.
  const history = useOlderHistory<TaskDetailTimelineRow>({
    taskId: task.id,
    timeline: data.timeline,
    more: data.timeline_more,
    fetchPage: (before, beforeAt) =>
      read(`/items/${task.id}/history?before=${before}${beforeAt ? `&before_at=${encodeURIComponent(beforeAt)}` : ''}`).then((result) =>
        result.kind === 'ok' && Array.isArray(result.body.timeline)
          ? { timeline: result.body.timeline as TaskDetailTimelineRow[], timeline_more: result.body.timeline_more === true }
          : null
      ),
    onFailed: () => flash(t('activity_load_failed'), 'danger'),
  });
  const timeline = history.timeline;

  /**
   * ⚠️ ROUND 5 — THE PAGE THIS PANEL IS DRAWN OVER, NOT THE PANEL. Exactly one
   * act on this screen changes something the panel itself does not draw: the
   * block tick `offerTimeBlock()` offers. `task-drawer.js:9398-9408` says why
   * the panel's own re-ask cannot serve it — *"the drawer draws no blocks at
   * all … the ticked chip is on the day agenda or the planner this drawer
   * opened over, and only the server draws that"* — and answers it with
   * `TasksViewRefresh.refresh()`, guarded and swallowed.
   *
   * ⚠️ READ OFF `window` DIRECTLY, AND THAT IS THE ESTABLISHED EXCEPTION RATHER
   * THAN A SHORTCUT. `web/app/home/useLive.ts`, `web/app/mine/useMineLive.ts`
   * and `web/app/plan/ClockHost.tsx` all reach for this same object with the
   * same disclosure in their own words — *"the one property this file reads off
   * `window` that no `resources/js/web/seams.ts` seam covers"* — because
   * `view-refresh.js` is a plain script with no module export and the seam file
   * is not this unit's to extend. Widening `seams.ts` to cover it, once, for
   * the four of us, is a reported follow-up.
   *
   * ⚠️ AND THE LADDER IS ALREADY ADOPTED WHERE IT MATTERS. Home, `/mine` and
   * `/plan` each hand their own Inertia re-ask to `TasksViewRefresh.adopt()` on
   * mount, so this resolves to that screen's own visit rather than to
   * `window.location.reload()` — which is the whole reason `ClockHost.tsx:409`
   * adopts at all. A page that adopted nothing gets `refresh()`'s own no-op,
   * which is the vanilla's answer there too.
   *
   * ⚠️ AND THAT LAST SENTENCE SURVIVES `openTheSocketDoor()` ABOVE ON PURPOSE.
   * This surface now registers an adoption of its own on a screen that has
   * none — but its reask REJECTS with the same `no view root` this call already
   * got there, precisely so that every reader of `TasksViewRefresh.refresh()`,
   * this one included, goes on seeing exactly what it saw before. The door
   * changes whether the socket is joined and nothing else.
   */
  const refreshViewBehind = (): void => {
    const seam = (window as unknown as { TasksViewRefresh?: { refresh?: () => Promise<unknown> } }).TasksViewRefresh;

    // The tick landed and the reader can see the answer; the rest of the page
    // being one redraw stale is not a sentence worth raising — `web/menu/row.ts`'s
    // own `.catch` on the identical call says the same.
    seam?.refresh?.()?.catch(() => undefined);
  };

  /**
   * ⚠️ ROUND 5 — LOST BEHAVIOUR 1. A WRITE THE OUTBOX TOOK IS NOT A WRITE THAT
   * LANDED, and this panel was the one write surface in the product that did
   * not say so. `web/write.ts` answers a held write `{kind: 'queued'}` — checked
   * BEFORE `ok`, precisely so a caller can tell the two apart — and every branch
   * in this file tested for `'refused'` alone, letting `'queued'` fall through
   * to the success path. Which then called `reask()`: the one request that
   * cannot be made on the network that just held the write. The server answers
   * with what it still holds, the panel repaints it, and the reader watches
   * their own edit revert while the outbox is still carrying it.
   *
   * ⚠️ THE ESTABLISHED SHAPE, NOT A NEW ONE. `cardDrag.ts:138` states the rule
   * this file now follows — *"`result.kind === 'queued'` → mark the task pending
   * and STOP"* — and `useMineRowMove.ts:460`, `chipDrag.ts:388`,
   * `timelineDrag.ts:574`, `agendaDrag.ts:1027`, `spanDrag.ts:570`,
   * `useMineRowEdit.ts:183`, `ClockHost.tsx:1151` and `SpaceCreateHost.tsx:431`
   * all already keep it.
   *
   * ⚠️ THE WORDS ARE `outbox_saved_here`, `task-drawer.js:8595-8601`'s own:
   * *"'Saved' over a write sitting in a queue is the lie this whole feature
   * exists to prevent: it is the sentence a reader closes the laptop on."*
   * `'warning'` is the tone `Trash.tsx:201` already flashes the identical key
   * in — the one other React screen that had this branch.
   *
   * ⚠️ AND THE ROWS BEHIND THE PANEL, through `markTaskPending()` — the ID
   * form, never `markPending(element)`: `web/seams.ts:1261`'s own split, "a
   * React row is not a `[data-task-id]` node … so the id form is the only one
   * reachable from here." It marks every vanilla twin on this document drawing
   * the same task — the board card, the list row the panel is drawn over. The
   * marks come off by themselves when the queue drains (`seams.ts:1271`'s note
   * on the other half, `whenOutboxSettles`), so nothing here takes them off.
   *
   * @param subject The task the WRITE was about, which is not always the task
   *        this panel is showing: a sub-task's tick posts `/items/{sub}/complete`,
   *        and marking the panel's own task for it would put the pending class
   *        on the wrong row. `task-drawer.js:8607` marks `subject` for the same
   *        reason. Defaults to this task, which is what all but six call sites
   *        below write about.
   */
  const heldHere = (subject: number): void => {
    markTaskPending(subject);
    flash(t('outbox_saved_here'), 'warning');
  };

  const reaskOrFlash = (result: { kind: string; error?: string | null }, subject: number = task.id): void => {
    if (result.kind === 'refused') {
      flash(result.error ?? t('save_failed'), 'danger');

      return;
    }

    // ⚠️ INSTEAD OF THE RE-ASK, NOT BEFORE IT — see `heldHere` above, and
    // `task-drawer.js:8650-8657`: *"the reload is a FETCH of this task, which
    // is the one request that cannot be made on the network that just held the
    // write."* Two of the writes reaching this helper genuinely queue today
    // with no `HELD_IF_OFFLINE` of their own — `/items/{id}/complete` and
    // `/items/{id}/reopen` are `held: true` with NO `header` in
    // `web/offline/commands.ts:176-206`, the only two paths
    // `transport-interceptor.js` fabricates its `202 {queued:true}` for
    // unasked — so this branch is live for the sub-task tick, not merely
    // defensive.
    if (result.kind === 'queued') {
      heldHere(subject);

      return;
    }

    reask();
  };

  /* ── the reader's own reminders ─────────────────────────────────────── */

  /**
   * The set just sent, drawn until the re-asked `task` carries it — or at
   * once put back on a refusal. A whole set each time: `PUT /items/{id}/reminders`.
   */
  const [sentReminders, setSentReminders] = useState<ReminderSpec[] | null>(null);

  // Only when it is another task, or the server's own list moved — not on
  // every re-ask (a title save re-asks too), or the sent set would flicker back.
  const serverReminders = JSON.stringify(task.reminders ?? []);

  useEffect(() => setSentReminders(null), [task.id, serverReminders]);

  const onSetReminders = (next: ReminderSpec[]): void => {
    const commands = commandQueue();

    setSentReminders(next);

    void put(`/items/${task.id}/reminders`, { reminders: next })
      .then((sent) => admitUnreachable(sent, { type: 'task.reminders', args: { task_id: task.id, reminders: next } }, commands))
      .then((result) => {
        if (result.kind === 'refused') setSentReminders(null);

        reaskOrFlash(result);
      });
  };

  /* ── the title ──────────────────────────────────────────────────────── */

  /** The value not yet confirmed saved — `null` once flushed. */
  const titlePending = useRef<string | null>(null);
  /**
   * What this screen last agreed with the server the title holds —
   * `task-drawer.js`'s own `current.title`/`baseFor()`. Seeded from the prop
   * and moved on by one on every successful save, never from `next` (the
   * value just typed, which is certainly NOT what the server has agreed to).
   *
   * ⚠️ WITHOUT THIS, A STALE SECOND WRITE BLIND-OVERWRITES rather than being
   * refused — `App\Services\EditBase`'s whole point. Two tabs open on the
   * same task, or this task's title changed elsewhere and re-asked in, both
   * leave `payload.base` disagreeing with what is actually stored, which is
   * exactly the case the server needs to catch instead of silently losing
   * the other edit.
   */
  const titleBase = useRef<string>(task.title);

  /**
   * ⚠️ FIXER ROUND — DEFECT 2. The mounted title field's own DOM handle, set
   * through `TaskDetailView`'s new `titleFieldRef` — typed by the one member
   * (`value`) a refusal needs to restore, never by the DOM's own name; see
   * `SettingsRail.tsx`'s own `ClearableInput` for the same idiom, forced by
   * Tier A's "no DOM types" rule (`TierAStaysPortableTest`). `flushTitle`'s
   * own `.catch`-equivalent below is the only reader.
   */
  const titleField = useRef<{ value: string } | null>(null);

  useEffect(() => {
    titleBase.current = task.title;
  }, [task.title]);

  const flushTitle = (): void => {
    if (titlePending.current === null) return;

    const value = titlePending.current;

    titlePending.current = null;

    const body = { title: value, base: { title: titleBase.current } };
    const commands = commandQueue();

    void post(`/items/${task.id}/update`, body, commands === undefined ? HELD_IF_OFFLINE : undefined)
      .then((posted) =>
        admitUnreachable(posted, { type: 'task.update', args: { task_id: task.id, ...body } }, commands)
      )
      .then((result) => {
      if (result.kind === 'refused') {
        // ⚠️ FIXER ROUND — DEFECT 2. `saveField()`'s own `.catch`
        // (`task-drawer.js:8746`): `input.value = previous;` BEFORE it
        // flashes. The field is uncontrolled (`defaultValue`, never
        // `value`), so nothing else ever re-seeds it — without this a
        // refused save left the box showing text the server does not hold,
        // and `titleBase` (unmoved, correctly) meant every further keystroke
        // built on a value that was never saved either.
        if (titleField.current !== null) titleField.current.value = titleBase.current;
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      // ⚠️ ROUND 5 — LOST BEHAVIOUR 1. THE BASE MOVES ON EVEN WHEN THE WRITE WAS
      // ONLY QUEUED, AND THAT IS THE CHAIN RATHER THAN A LIE —
      // `task-drawer.js:8580-8593`, verbatim: *"this is what baseFor() will
      // answer for the NEXT edit of this field — and the value the queued write
      // is about to put on the server is exactly the value the next one should
      // claim to have seen. Left where it was, a second correction typed in the
      // same tunnel would tell the server it was based on a value two writes
      // old and conflict with the reader's own first edit."* So the assignment
      // stays above the branch, not inside the `ok` half of it.
      titleBase.current = value;

      // ⚠️ AND NOTHING IS RE-ASKED — this write never did (the box is
      // uncontrolled and holds what was typed), so the only half missing was
      // the words and the mark. See `heldHere` above.
      if (result.kind === 'queued') heldHere(task.id);
    });
  };

  // ⚠️ FIXER ROUND — DEFECT 3. NO DEBOUNCE, NO KEYSTROKE TIMER —
  // `watchField()` binds `focus` and `change` and NOTHING ELSE
  // (`task-drawer.js:9115-9120`): the vanilla's title saves only when the
  // reader leaves the field. A 500ms timer here wrote THREE
  // `/items/{id}/update` calls (and three "renamed" timeline rows) for one
  // rename typed with two natural pauses — and raced the restored paste
  // flow (defect 7's own report): `onChange` fires the instant a URL lands,
  // scheduling a flush at 500ms, while `/links/title` is an outbound fetch
  // through `OutboundUrlGuard` that routinely takes longer — so the timer
  // committed the RAW URL as the title FIRST, then the resolved title
  // landed second: two renames and two timeline rows for one paste, where
  // the vanilla (no timer at all) has none. `onTitleChange` now only
  // records what to save; `flushTitle` — wired to blur and unmount, exactly
  // as before — is the only thing that ever posts it.
  /** `drawerHost.ts`'s own `growTitle()` — the box sized to its contents. */
  const growTitle = useCallback((): void => growTitleBox(titleField.current), []);

  /** The first measure, and one after every re-ask that brings a different name. */
  useEffect(() => {
    growTitle();
  }, [growTitle, task.id, task.title]);

  // ⚠️ RE-MEASURE ON A TEXT-SIZE CHANGE. `growTitle()` writes an explicit
  // `px` height read off `scrollHeight` at whatever font size was in force
  // the moment it last ran; the "text size" appearance setting changes the
  // root font-size afterwards (`useRootTextScale`'s own `data-text-size`
  // `MutationObserver`), which reflows the title's wrapped lines without
  // ever calling this again — the box was left at its OLD height, clipping
  // a name that now wraps to more lines than it did when it was last
  // measured.
  const titleTextScale = useRootTextScale();

  useEffect(() => {
    growTitle();
  }, [growTitle, titleTextScale]);

  const onTitleChange = (next: string): void => {
    titlePending.current = next;
    growTitle();
  };

  // ⚠️ BLUR, THE SAME MOMENT `task-drawer.js`'s OWN TITLE SAVES ON, AND
  // UNMOUNT — a click on a sub-task or the parent chip navigates this screen
  // away before a blur would otherwise arrive, which is exactly the edit
  // this cleanup exists to not lose.
  useEffect(() => {
    return () => {
      flushTitle();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * ⚠️ FIXER ROUND — DEFECT 7. `watchPastedLinkIn()`, restored:
   * `task-drawer.js:9149-9224`, read rather than re-argued. `POST
   * /links/title` answers `{success, url, title, host}` per `LinkTitleController::
   * resolve()` — already `post()`'s own envelope (`kind: 'ok'` on
   * `success: true`), so no new seam is needed to reach it.
   *
   * ⚠️ TWO WRITES, LIKE THE VANILLA — the address is filed the instant a URL
   * is recognised (`pending()`'s own comment: "the reader cannot retype it
   * from memory"), and the title follows once the lookup answers and the
   * pasted text is still sitting where it landed.
   */
  const onTitlePaste = (event: ClipboardEvent): void => {
    const pasted = (event.clipboardData?.getData('text/plain') ?? '').trim();
    const url = soleUrl(pasted);

    if (url === null) return;

    const input = event.currentTarget as (HTMLInputElement | HTMLTextAreaElement) | null;
    const from = input !== null && typeof input.selectionStart === 'number' ? input.selectionStart : 0;

    void post(`/items/${task.id}/update`, { source_url: url }).then(reaskOrFlash);

    void post('/links/title', { url }).then((result) => {
      if (result.kind !== 'ok' || input === null) return;

      const foundTitle = typeof result.body.title === 'string' ? result.body.title : null;

      if (foundTitle === null) return;

      // ⚠️ FOUND AGAIN BY SEARCHING, NOT ASSUMED — the caret may have moved
      // between the paste and the answer, and the pasted text may no
      // longer be there at all (typed over while this was in flight).
      let at = input.value.indexOf(pasted, from);

      if (at === -1) at = input.value.indexOf(pasted);

      if (at === -1) return;

      const nextValue = input.value.slice(0, at) + foundTitle + input.value.slice(at + pasted.length);

      input.value = nextValue;

      const caret = at + foundTitle.length;

      if (typeof input.setSelectionRange === 'function') input.setSelectionRange(caret, caret);

      void post(`/items/${task.id}/update`, {
        title: nextValue,
        source_url: url,
        base: { title: titleBase.current },
      }).then((saved) => {
        /**
         * ⚠️ ROUND 5 FIXER — FINDING 5. CLEARED ON BOTH PATHS, AND IT USED TO
         * BE CLEARED ON ONE. Pasting a URL fires React's `onChange` first, so
         * `titlePending` is holding the RAW PASTED TEXT by the time this
         * answers; the clear sat at the bottom, past the refusal's own
         * `return`, so a refused save left it set with the box restored to
         * `titleBase` above it. Two things then went wrong, and the second one
         * is this round's own making:
         *
         *   - the reader clicks away, `onTitleBlur` → `flushTitle()` posts that
         *     raw URL with the current base — and SUCCEEDS. The server ends up
         *     holding the URL as the title while the box shows the old one:
         *     the refusal is silently undone by the next blur, which is the
         *     opposite of what a refusal means.
         *   - until that blur, `liveFacts.busy()` below answers `true` on
         *     `titlePending.current !== null`, so every `tasks:space-changed`
         *     arms a pull that defers and re-arms itself every `LIVE_RETRY_MS`
         *     for ever. The panel takes no colleague's change and the page runs
         *     a 1.5 s timer over a state that no longer means "mid-keystroke".
         *
         * So it is cleared ABOVE the branch: whichever way this write went, the
         * box now shows what this screen believes the server holds, and nothing
         * is left pending to be flushed on top of it. The same order
         * `flushTitle()` keeps — it clears before it posts, for the same
         * reason.
         */
        titlePending.current = null;

        if (saved.kind === 'refused') {
          // ⚠️ FIXER ROUND — DEFECT 2, the same disease in the paste flow's
          // own second write: `input.value` was already swapped to
          // `nextValue` above, so a refusal here left the SAME phantom text
          // on screen `saveField()`'s `.catch` exists to prevent.
          input.value = titleBase.current;
          flash(saved.error ?? t('save_failed'), 'danger');

          return;
        }

        titleBase.current = nextValue;
      });
    });
  };

  /* ── the description ───────────────────────────────────────────────── */

  /**
   * ⚠️ FIX BATCH V1 — THE PRODUCT'S OWN RICH EDITOR, replacing the fixer
   * round's plain `<textarea>`. `task-drawer.js`'s own description box is
   * ONE control regardless of edit rights (`fill(box, html, markdown,
   * canEdit)`, `:5273-5278`) — not prose with a second, separate editor
   * standing in front of or behind it — so `TaskDetailView`'s `description`
   * slot is left `undefined` below and every reader gets the SAME
   * `descriptionEditor` box: `.is-readonly` and non-editable for a viewer,
   * a live WYSIWYG editor for anyone `task.viewer_can_edit`. This is also
   * what makes the description stop being drawn twice — the fixer round's
   * own defect, `RenderedProse` and a raw-textarea editor showing the same
   * text side by side.
   *
   * ⚠️ `checkDescriptionBox` (`/items/{id}/description/box`, the fixer
   * round's `onDescriptionTick`) IS NOT CALLED HERE ANY MORE, and that is a
   * defect fix rather than a dropped feature: `TaskController::
   * checkDescriptionBox()`'s own docblock says who it is FOR — "NOT EVERY
   * SCREEN THAT DRAWS A DESCRIPTION IS AN EDITOR … Focus draws
   * `TaskMarkdown`'s output instead — read-only HTML … so the same round
   * trip would rewrite bullets, wrapping and emphasis nobody touched." In
   * the drawer and on the task page — this screen — a checkbox is ticked
   * INSIDE the contenteditable, through `web/rich/editor.ts`'s own
   * `freeChecks()`, and saved through the ordinary commit path below like
   * any other edit; the dedicated endpoint is Focus's alone.
   */
  const descriptionBase = useRef<string>(task.description ?? '');
  /** The box is bound to its live room: the room's store writes the text, so nothing here saves or refills it (§5.6). */
  const descriptionRoom = useRef(false);
  /** A fork the server never answered for good (P8 review B2): the next commit sends the box's text as a fork again. */
  const forkOwed = useRef(false);
  /** This surface is still drawn: once it is gone, no later commit can carry a fork's words (B2). */
  const drawn = useRef(true);

  useEffect(() => {
    drawn.current = true;

    return () => {
      drawn.current = false;
    };
  }, []);
  // ⚠️ THE EDITOR'S SEED AND THE REFUSED-SAVE RESTORE, drawn here from the
  // Markdown. `wiki` for the description only; the comments below never get it.
  const descriptionHtml = useMemo(
    () => toHtml(task.description ?? '', contextFor(task.prose, { wiki: true })),
    [task.description, task.prose]
  );
  const commentContext = useMemo(() => contextFor(task.prose), [task.prose]);
  // One parse per body, kept across renders and reloads: a comment that did not
  // change must not be parsed again. The cache is the context's — a new wire starts empty.
  const commentCache = useMemo(() => new Map<string, string>(), [commentContext]);
  const commentHtml = (body: string): string => {
    let html = commentCache.get(body);

    if (html === undefined) {
      html = toHtml(body, commentContext);
      commentCache.set(body, html);
    }

    return html;
  };

  useEffect(() => {
    descriptionBase.current = task.description ?? '';
  }, [task.description]);

  /**
   * The box's own `change` — `web/rich/editor.ts`'s `mirror(input, true)`, fired
   * on blur and a handful of other "this is worth saving" moments
   * (`task-drawer.js:watchField()`'s own shape, ported by `TaskRichBox`'s
   * `onCommit`). No debounce, matching `onTitleChange`'s own report above:
   * this already fires only on a commit-worthy moment, never per keystroke.
   */
  const onDescriptionCommit = (markdown: string, keep?: { unloading: boolean }): void => {
    // ⚠️ BOUND TO THE ROOM, THE ROOM WRITES IT (collab plan §5.6 item 5): Node stores the text,
    // and a classic save from here would land as an outside write ahead of it. `change` never
    // fires in a room; this is for any caller that is not the box's own commit.
    if (descriptionRoom.current && keep === undefined) return;

    const fork = keep !== undefined || forkOwed.current;

    // ⚠️ NOTHING TYPED, NOTHING SAVED — `task-drawer.js:8594-8607`'s own
    // guard, restated: the box's `change` fires on every blur whether or not
    // anything moved, because that is the only moment a contenteditable CAN
    // be saved, and a click into an untouched box must not post an update in
    // answer to nothing. An untouched box hands back the STORED text, never
    // its own spelling of it (`web/rich/editor.ts`'s `baselines`), so this
    // holds even where the box cannot say what is stored.
    if (markdown === descriptionBase.current) return;

    // `keep`: text this box holds that the room never stored (it left the room, §4.5). `fork` makes
    // the server answer 409 `yours` unless the description already says it, never an overwrite of
    // the room's own words. At unload the request is `keepalive` where it fits, with the base
    // dropped where it alone breaks the ceiling (a fork ignores it).
    const body = {
      description: markdown,
      base: { description: descriptionBase.current },
      ...(fork ? { fork: true } : {}),
    };
    const bytes = (sent: object): number => byteLength(JSON.stringify(sent));
    const unload = keep?.unloading === true;
    const sent = unload && bytes(body) > KEEPALIVE_CEILING ? { description: markdown, fork: true } : body;
    const commands = commandQueue();

    forkOwed.current = false;

    void post(`/items/${task.id}/update`, sent, commands === undefined ? HELD_IF_OFFLINE : undefined, ...(unload && bytes(sent) <= KEEPALIVE_CEILING ? [true] : []))
      .then((posted) =>
        // ⚠️ A FORK IS FINAL ONLY ON A CONFLICT (kept as a comment), 403 OR 404 (P8 review B2): a 5xx, 419 or
        // 429 is the network's, and the words are in no row — queued like an unreachable save, never refilled over.
        admitUnreachable(fork && posted.kind === 'refused' && posted.body.conflict !== true && ![403, 404, 409].includes(posted.status ?? 0)
          ? { ...posted, unreachable: true } : posted, { type: 'task.update', args: { task_id: task.id, ...body } }, commands)
      )
      .then((result) => {
      if (result.kind === 'refused' && fork && result.body.conflict === true) {
        // ⚠️ THE SERVER KEPT THE WORDS AS A COMMENT (D13's fork, P6 review G-1), so this is today's
        // refusal: the box goes back to what the server holds and the comment is their one copy —
        // left on screen too, they read twice and a later commit wrote them into the description.
        const theirs = (result.body.conflicts as { field?: string; theirs?: string | null }[] | undefined)?.find((one) => one.field === 'description')?.theirs;

        // ⚠️ BASE AND BOX MOVE TOGETHER, only over the forked text itself (P8 review S4). Typed on since the fork,
        // the base stays and the next commit forks again: a comment, never a silent overwrite of `theirs`.
        if (typeof theirs === 'string' && liveDescription() === markdown) {
          descriptionBase.current = theirs;
          richEditor()?.fill(task.description_editor.boxId, toHtml(theirs, contextFor(task.prose, { wiki: true })), theirs, task.viewer_can_edit);
        } else {
          forkOwed.current = true;
        }

        flash(t('description_kept_as_comment'), 'warning');
        reask();

        return;
      }

      if (result.kind === 'refused' && fork && result.unreachable === true) {
        // A fork with no queue to hold it: the box keeps the words, and its next commit forks them again —
        // or, its box gone (`kept` after an unmount), this module sends it again.
        if (!drawn.current) {
          retryFork(`/items/${task.id}/update`, body);

          return;
        }

        forkOwed.current = true;
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      if (result.kind === 'refused') {
        // ⚠️ RESTORE BEFORE FLASHING — `saveField()`'s own `.catch`
        // (`task-drawer.js:8746`), ported: a refusal must not leave the
        // reader's rejected edit standing as though it had been accepted.
        // `descriptionBase.current` is the last AGREED text. Drawn from it, not
        // from `descriptionHtml`: a box that was in a live room never re-asked,
        // so the props still say the page-load text (P8, a bin while typing).
        richEditor()?.fill(
          task.description_editor.boxId,
          toHtml(descriptionBase.current, contextFor(task.prose, { wiki: true })),
          descriptionBase.current,
          task.viewer_can_edit
        );
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      // ⚠️ ROUND 5 — LOST BEHAVIOUR 1. ABOVE THE BRANCH, for the reason
      // `flushTitle` states: the queued write IS what the next edit's `base`
      // should claim to have seen (`task-drawer.js:8580-8593`).
      descriptionBase.current = markdown;

      if (result.kind === 'queued') {
        // ⚠️ AND NOT A RE-ASK — `task-drawer.js:8650-8657` is explicit about
        // this one write in particular: *"the reload is a FETCH of this task,
        // which is the one request that cannot be made on the network that just
        // held the write — and the editor is already showing what the reader
        // typed. The server's own Markdown arrives with the redraw
        // web/offline/offline.ts asks for when the queue drains."*
        heldHere(task.id);

        return;
      }

      // ⚠️ RE-ASKED, UNLIKE THE TITLE — `description_mentions` (the caption
      // under the box) is computed from the STORED value, never from what
      // was typed, and the box itself is never re-filled by this (see
      // `TaskRichBox`'s own docblock: it mounts once per task and is never
      // re-seeded by a reask), so this cannot disturb the caret.
      reask(['task', 'available_labels', 'timeline', 'timeline_limit', 'timeline_more']);
    });
  };

  /**
   * The description box joined or left its live room (collab plan P6; `proseEditor/types.ts`
   * `RoomPort`). Bound, the room writes the text and the classic save stands down. Left, the
   * base is the server's last word (the room's own text when the box simply went) and text the
   * server never had goes as a `fork` save: a 409 `yours` the reader sees, never an overwrite.
   */
  const onDescriptionRoom = (room: RoomEvent): void => {
    descriptionRoom.current = room.bound;

    if (room.bound) return;

    descriptionBase.current = room.keep === true ? room.stored ?? descriptionBase.current : liveDescription() ?? room.stored ?? descriptionBase.current;

    if (room.keep === true) onDescriptionCommit(liveDescription() ?? '', { unloading: room.unloading === true });
  };

  /** The box went connected and Node did not acknowledge its last edits in time (P6 review D-B): the same fork, later. */
  const onDescriptionKept = (text: string, stored: string, unloading: boolean): void => {
    descriptionBase.current = stored;
    onDescriptionCommit(text, { unloading });
  };

  /* ── the schedule ───────────────────────────────────────────────────── */

  const scheduleHook = useTaskSchedule(
    {
      id: task.id,
      start_date: task.start_date,
      due_date: task.due_date,
      due_time: task.due_time,
      duration_minutes: task.duration_minutes,
      reminder_offset_minutes: task.reminder_offset_minutes,
      recurrence: task.recurrence,
      parent: task.parent,
      type: task.type,
      // ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 2. `useTaskSchedule`'s own
      // `canRepeat` needs this to gate the repeat row on the task's edit
      // right — see that file's own docblock.
      viewer_can_edit: task.viewer_can_edit,
    },
    schedule,
    SCHEDULE_GLYPHS,
    today,
    () => reask()
  );

  /* ── and the same panel, borrowed by one sub-task row ───────────────── */

  /**
   * Which sub-task row's deadline is being set, if any.
   *
   * ⚠️ ONE PANEL FOR THE WHOLE LIST, which is `schedule-cell.js`'s own shape:
   * `task-drawer.js:11634-11640` records that "The panel is normally inside
   * the wrapper the chip is in — but a sub-task row or a list cell BORROWS
   * it". One row's at a time, seeded from that row, for the same reason a
   * hook cannot be called once per row: the row count changes between
   * renders and hook order may not.
   */
  const [scheduleRowId, setScheduleRowId] = useState<number | null>(null);

  /**
   * The row that panel is about, as `useTaskSchedule` wants a task.
   *
   * ⚠️ EVERY FIELD IS ALREADY ON THE WIRE — a sub-task is a `Task` serialised
   * whole (see `WireTask['subtasks']`'s own note); `schedule-cell.js` fetches
   * the row precisely because a LIST cell has no such payload in hand, and
   * this panel does.
   *
   * ⚠️ `parent` IS THE TASK THIS PANEL IS SHOWING, AND IT IS LOAD-BEARING.
   * `renderSchedule()`'s own `canRepeat: !!task.viewer_can_edit &&
   * !task.parent` (`task-drawer.js:14048`) is what hides the repeat row here,
   * and `task-drawer.js:13774` says why in words: "IT CANNOT REPEAT. A
   * sub-task never does, and the panel is given the parent so its own rule
   * about that agrees with the service's."
   */
  const scheduleRow = scheduleRowId === null ? null : (task.subtasks.find((row) => row.id === scheduleRowId) ?? null);

  const rowScheduleHook = useTaskSchedule(
    {
      id: scheduleRow?.id ?? 0,
      start_date: scheduleRow?.start_date ?? null,
      due_date: scheduleRow?.due_date ?? null,
      due_time: scheduleRow?.due_time ?? null,
      duration_minutes: scheduleRow?.duration_minutes ?? null,
      reminder_offset_minutes: scheduleRow?.reminder_offset_minutes ?? null,
      recurrence: null,
      parent: { id: task.id },
      type: scheduleRow?.type ?? 'task',
      viewer_can_edit: task.viewer_can_edit,
    },
    schedule,
    SCHEDULE_GLYPHS,
    today,
    () => reask()
  );

  /**
   * ⚠️ NEW. The one calculator every calendar popover on this screen
   * shares — `SchedulePicker.tsx`'s own "ONE CALCULATOR, TWO RENDERERS"
   * rule, now a THIRD and FOURTH: the sub-task composer's own date field,
   * each sub-task row's own (`subtasks.datePicker` below), and every
   * `date`-type custom field's own control
   * (`customFields.datePicker` below) all read this SAME object rather
   * than each building an identical one. `TaskDetailSubtaskDatePicker` and
   * `CustomFieldDatePicker` are two, separately-declared TYPES (the latter
   * lives in `CustomFieldList.tsx`, which this file may not import back
   * into `TaskDetailView.tsx` — see that file's own docblock), but
   * structurally the same shape, so the identical literal below satisfies
   * both.
   */
  const sharedDatePicker = {
    calc: scheduleHook.picker.calc,
    today,
    labels: {
      previousMonth: t('previous_month'),
      thisMonth: t('this_month'),
      nextMonth: t('next_month'),
    },
    glyphs: {
      previousMonth: SCHEDULE_GLYPHS.previousMonth,
      thisMonth: SCHEDULE_GLYPHS.thisMonth,
      nextMonth: SCHEDULE_GLYPHS.nextMonth,
    },
  };

  /* ── custom fields ──────────────────────────────────────────────────── */

  /**
   * ⚠️ NEW. `CustomFieldList.tsx`'s own top docblock: this file owns the
   * `POST /items/{id}/fields` call, the optimistic-then-reconcile
   * behaviour, and the refusal rollback — Tier A only ever reports what was
   * picked, typed or ticked.
   *
   * ⚠️ KEYED BY FIELD ID, EACH ENTRY CARRYING ITS OWN "BASELINE" — the
   * server value THIS write started from, not merely the fact that a write
   * is in flight. `displayedCustomFields` below trusts an override only
   * while the freshest `task.custom_fields` still shows that SAME baseline
   * for this field; the instant a `reask()` lands with something else (this
   * write's own answer, normalised, or an unrelated update), the override
   * is silently superseded rather than explicitly cleared — no `useEffect`,
   * no risk of the override being dropped for one render before the fresh
   * value arrives and flashing back to the stale one in between. A refusal
   * clears its own override directly, since no `reask()` follows one.
   *
   * ⚠️ A SECOND EDIT TO THE SAME FIELD BEFORE THE FIRST WRITE'S OWN
   * `reask()` HAS LANDED IS A REPORTED GAP, MATCHED TO VANILLA RATHER THAN
   * SOLVED. `saveCustomField()`'s own delegated `change` listener carries
   * no request sequencing either — two saves in flight for one field are
   * last-write-wins there too, whichever response lands second.
   */
  const [customFieldOverrides, setCustomFieldOverrides] = useState<Record<number, { value: string; baseline: string }>>({});

  const displayedCustomFields = task.custom_fields.map((field) => {
    const override = customFieldOverrides[field.id];
    const baseline = field.value === null || field.value === undefined ? '' : String(field.value);

    if (override !== undefined && override.baseline === baseline) {
      return { ...field, value: override.value };
    }

    return field;
  });

  const onSetCustomField = (fieldId: number, value: string): void => {
    const current = task.custom_fields.find((field) => field.id === fieldId);
    const baseline = current === undefined || current.value === null || current.value === undefined ? '' : String(current.value);

    setCustomFieldOverrides((was) => ({ ...was, [fieldId]: { value, baseline } }));

    void post(`/items/${task.id}/fields`, { field_id: fieldId, value }).then((result) => {
      if (result.kind === 'refused') {
        // ⚠️ THE ROLLBACK — `saveCustomField()`'s own `.catch()`
        // (`task-drawer.js:9109-9112`): the old value comes back because
        // dropping the override just means `displayedCustomFields` reads
        // `task.custom_fields` again, which a refused write never changed.
        setCustomFieldOverrides((was) => {
          const next = { ...was };
          delete next[fieldId];
          return next;
        });
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      // ⚠️ RE-ASKED, NOT READ OFF `result.body` — `saveCustomField()`'s own
      // `parsed.custom_fields` is a SECOND source for what this file already
      // asks Inertia to refresh; `reask()` re-fetches `task` (custom fields
      // included) the identical way every other write on this screen does,
      // rather than this one write alone reading its POST response body.
      reask();
    });
  };

  /**
   * ⚠️ TWO OF THE SEVEN ANCHOR-FREE PICKERS BELOW ARE NO LONGER
   * ANCHOR-FREE. `assignee`/`parent` still open the centred `AddPicker`
   * this section built; `people`/`boards`/`labels`/`blocked_by`/`blocking`
   * now render INLINE, anchored under their own trigger —
   * `TaskDetailView.tsx`'s own `PopoverField`/`PopoverList` (batch reads
   * this file's own top docblock's "FOUR 'ADD' DOORS ARE POPOVER-FREE ON
   * PURPOSE" note as superseded for those four; `assignee`/`parent` are the
   * two it still describes). The sub-task composer's own assignee door —
   * the EIGHTH kind this state used to carry, `'subtaskAssignee'` — is
   * inline too now, but through a SEPARATE, cached list
   * (`subtaskAssignOptions`/`onNeedSubtaskAssignOptions`) rather than this
   * one, since it and every row's own share ONE fetch rather than a fetch
   * per open. NOTHING ELSE ABOUT THE FETCH CHANGES:
   * `picker`/`pickerLoading`/`pickerOptions`/`openPicker()` below are the
   * exact same state and the same seven remaining branches. `TaskDetailView`
   * now owns WHETHER the inline four are visually open (its own local
   * `openPopover`) and calls back into `people.onOpenPicker`/`labelsWall.
   * onOpenPicker`/`boards.onAdd`/`dependencies.onAdd(direction)` — this
   * file's existing props, unrenamed — only on the transition INTO open,
   * the identical "fetch once per open" rule `openPicker()` already
   * satisfied for the modal.
   */

  const [picker, setPicker] = useState<PickerKind>(null);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerOptions, setPickerOptions] = useState<AddPickerOption[]>([]);

  const closePicker = (): void => {
    setPicker(null);
    setPickerOptions([]);
  };

  /**
   * ⚠️ NEW. The inline "add to space" popover's own ticked question —
   * `task-detail.blade.php:642-646`, `task-drawer.js:9641-9642`: "checked
   * = true" every time the popover opens, gated on whether THIS task has
   * any sub-tasks at all (`task.subtasks.length > 0`, already on the wire —
   * no need to wait on the fetch's own `has_subtasks` the way vanilla
   * does, since this container already knows the answer). Reset to `true`
   * on every open inside `openPicker('boards')` below, matching vanilla's
   * own unconditional reset.
   */
  const [boardsIncludeSubtasks, setBoardsIncludeSubtasks] = useState(true);

  /**
   * ⚠️ NEW. The inline label picker's own "make one" form —
   * `task-detail.blade.php:941-950`'s `tasks-drawer-label-new`: a name (60
   * chars, read back on submit from `newLabelName`) and a colour (defaults
   * to `#667eea`, read back from the native `<input type="color">`
   * `renderLabelColorInput` hands `TaskDetailView` — Tier A may not render
   * one itself, `ColourDot.tsx`'s own `renderCustom` idiom). Neither is
   * `useState`: this box is uncontrolled the same way the title and the
   * sub-task composer already are, and this container only ever reads
   * either ref back at submit.
   */
  const newLabelName = useRef('');
  const newLabelColor = useRef('#667eea');
  const [newLabelBusy, setNewLabelBusy] = useState(false);
  /** Bumped after every successful create — `SubtaskComposer`'s own `resetKey` idiom; `@piju/ui`'s `TextInput` takes no controlled `value`, so clearing the name/colour fields means remounting them. */
  const [newLabelResetKey, setNewLabelResetKey] = useState(0);

  const openPicker = (kind: PickerKind): void => {
    setPicker(kind);
    setPickerLoading(true);
    setPickerOptions([]);

    if (kind === 'labels') {
      const already = new Set(task.labels.map((l) => l.id));

      setPickerOptions(
        available_labels.filter((l) => !already.has(l.id)).map((l) => ({ id: l.id, label: l.name }))
      );
      setPickerLoading(false);

      return;
    }

    if (kind === 'people') {
      // Same rule as `isOnlyInMyTasks` below — the server's `only_mine`, over
      // EVERY link, not `task.spaces` (listed and reader-visible only).
      if (task.only_mine) {
        setPickerLoading(false);
        setPickerOptions([]);

        return;
      }

      const spaceId = task.space?.id;

      if (spaceId === undefined) {
        setPickerLoading(false);

        return;
      }

      /**
       * ⚠️ ROUND 5 — LOST BEHAVIOUR 5. `?recent=1`, WHICH THIS READ HAD STOPPED
       * ASKING FOR. `SpaceController::assignable()` has answered a `recent`
       * field on that flag all along, backed by `App\Services\RecentPeople`,
       * and the only client that ever asked was `task-drawer.js:1518` — past
       * the dead guard since 2026-09-08. So the popover went back to being
       * exactly the empty box `RecentPeople`'s own docblock says the feature
       * was built to replace: *"a task needs the same two colleagues that the
       * last six did — where the search box asks a reader to remember and spell
       * a name the product already knows."*
       *
       * ⚠️ ASKED ONLY WHERE IT COULD BE DRAWN, `task-drawer.js:1512-1518`'s own
       * gate restated: `recent` costs the server two timeline queries, the
       * shortlist is an ADD control, and a reader who cannot edit is here to
       * comment. The other two readers of this endpoint on this screen — the
       * assignee picker below and every sub-task row's own — leave the flag off
       * and get exactly the answer they got before, which is `assignable()`'s
       * own stated reason for making it opt-in.
       */
      const wants = task.viewer_can_edit ? '?recent=1' : '';

      void read(`/spaces/${spaceId}/assignable${wants}`).then((result) => {
        setPickerLoading(false);

        if (result.kind !== 'ok') return;

        const already = new Set(task.people.map((p) => p.id));
        const users = Array.isArray(result.body.users)
          ? (result.body.users as Array<{ id: number; name: string; initials?: string | null; avatar?: string | null }>)
          : [];
        // ⚠️ ROUND 5 — `face` COMES THROUGH HERE TOO. `peopleOption()`
        // (`task-drawer.js:2766-2787`) puts `personDisc(person)` in front of
        // every name it offers, and `/spaces/{id}/assignable` has carried
        // `initials`/`avatar` per person for as long as photos have existed —
        // this mapping simply dropped them, which is the same gap the ASSIGNEE
        // list a few lines below had fixed for it and this one did not. Nothing
        // new is asked of the server.
        const offerable: AddPickerOption[] = users
          .filter((u) => !already.has(u.id))
          .map((u) => ({ id: u.id, label: u.name, face: { initials: u.initials ?? '', avatar: u.avatar ?? null } }));

        setPickerOptions(recentFirst(offerable, result.body.recent));
      });

      return;
    }

    if (kind === 'assignee') {
      const spaceId = task.space?.id;

      if (spaceId === undefined) {
        setPickerLoading(false);

        return;
      }

      void read(`/spaces/${spaceId}/assignable`).then((result) => {
        setPickerLoading(false);

        if (result.kind !== 'ok') return;

        // ⚠️ `initials` AND `avatar` COME THROUGH NOW, the same two
        // `onNeedSubtaskAssignOptions` below already reads off this exact
        // endpoint. `SpaceController::assignableAdmins()` has answered with
        // both for as long as photos have existed, and this mapping simply
        // dropped them — which was fine while the list was `AddPicker`'s
        // centred overlay (a flat list of names) and is not now that it is
        // the inline popover, whose rows draw a disc each.
        const users = Array.isArray(result.body.users)
          ? (result.body.users as Array<{ id: number; name: string; initials?: string | null; avatar?: string | null }>)
          : [];

        // ⚠️ "UNASSIGNED" IS A REAL OPTION HERE, NOT A ✕ — `task-drawer.js`'s
        // own `<select>` keeps it first for the same reason: the only honest
        // way to take an assignee off is to choose nothing, deliberately. It
        // is the one row with NO face — `fillAssignMenu()`'s own split
        // (`task-drawer.js:4420-4423`), which `SubtaskAssignControl` states:
        // it is not a person.
        // ⚠️ NO `hint` HERE — THIS USED TO PRINT `· Assignee` ON THE CURRENT
        // ROW, AND THAT WORDING WAS INVENTED. Vanilla's own `fill()`
        // (`assignee-pick.js:256-287`) marks the row in force with BOLD
        // (`.tasks-assign-item.is-on`) and a trailing `fas fa-check`
        // (`.tasks-assign-mark`) — never a suffix on the name. `AssigneeRow`
        // (`TaskDetailView.tsx`) already computes `current` for this exact
        // row from `assignee`, and passes `currentMark` to `PopoverList` to
        // draw that same tick; nothing here needs to say it twice.
        setPickerOptions([
          { id: 'unassigned', label: t('unassigned') },
          ...users.map((u) => ({
            id: u.id,
            label: u.name,
            face: { initials: u.initials ?? '', avatar: u.avatar ?? null },
          })),
        ]);
      });

      return;
    }

    if (kind === 'boards') {
      // ⚠️ FIXER ROUND — `TaskController::spaceOptions()` sends `{spaces,
      // has_subtasks}`, never `options` (`task-drawer.js:9636`'s own
      // `boardOptions = parsed.spaces || [];` reads the same endpoint this
      // container does) — reading `result.body.options` left this picker's
      // list permanently empty, `Array.isArray(undefined)` failing silent.
      // ⚠️ NEW — the ticked question resets to `true` on every open here,
      // matching vanilla's own unconditional reset
      // (`task-drawer.js:9642`); `task.subtasks.length > 0` (already on
      // the wire) is read fresh at write time in `onPickBoard`, not off
      // this fetch's own `has_subtasks` — this container already knows.
      setBoardsIncludeSubtasks(true);

      void read(`/items/${task.id}/spaces/options`).then((result) => {
        setPickerLoading(false);

        if (result.kind !== 'ok') return;

        // ⚠️ `teams` COMES ACROSS TOO, AND IT IS WHAT THE PICKER GROUPS BY.
        // `TaskController::spaceOptions()` sends every team that grants each
        // space (`:2007-2028`), following `SpacesScreen::groupByTeam()`'s own
        // rule; `TaskDetailView.groupSpacesByTeam()` is the client half.
        // Defensive on the shape for the same reason the `spaces` read above
        // is: an older server (or a refused request that still parses) sends
        // no such key, and `[]` there means "no team", which is a real bucket
        // rather than a crash.
        const options = Array.isArray(result.body.spaces)
          ? (result.body.spaces as Array<{ id: number; name: string; teams?: Array<{ id: number; name: string }> }>)
          : [];

        // ⚠️ TRANSFER DESTINATIONS — company boards when the task is in My
        // tasks. Same endpoint; `transfer_spaces` is empty for a company
        // task. Marked so `onPickBoard` posts `/transfer` and the picker
        // groups them under "Join workspace".
        const transfers = Array.isArray(result.body.transfer_spaces)
          ? (result.body.transfer_spaces as Array<{
              id: number;
              name: string;
              workspace?: string | null;
              workspace_id?: number | null;
              teams?: Array<{ id: number; name: string }>;
            }>)
          : [];

        setPickerOptions([
          ...options.map((o) => ({ id: o.id, label: o.name, teams: Array.isArray(o.teams) ? o.teams : [] })),
          ...transfers.map((o) => ({
            id: o.id,
            label: o.name,
            transfer: true as const,
            workspace: o.workspace ?? null,
            workspaceId: o.workspace_id ?? null,
            teams: Array.isArray(o.teams) ? o.teams : [],
          })),
        ]);
      });

      return;
    }

    if (kind === 'parent') {
      void read(`/items/${task.id}/parent-options`).then((result) => {
        setPickerLoading(false);

        if (result.kind !== 'ok') return;

        const options = Array.isArray(result.body.options)
          ? (result.body.options as Array<{ id: number; title: string }>)
          : [];

        setPickerOptions(options.map((o) => ({ id: o.id, label: o.title })));
      });

      return;
    }

    // blocked_by / blocking share one candidate list — see this file's own
    // top docblock on why the same set answers both directions here.
    void read(`/items/${task.id}/dependency-options`).then((result) => {
      setPickerLoading(false);

      if (result.kind !== 'ok') return;

      const options = Array.isArray(result.body.options)
        ? (result.body.options as Array<{ id: number; title: string; section: string | null }>)
        : [];

      setPickerOptions(options.map((o) => ({ id: o.id, label: o.title, hint: o.section ?? undefined })));
    });
  };

  /**
   * Adds a FOLLOWER — always. This used to branch on whether the task
   * already had an assignee and call `/assign` when it did not, which meant
   * "add person" could assign the FIRST person but never a second (the
   * picker had no other door to reach once somebody was assigned) — see
   * `onPickAssignee` for the door that reaches `/assign` now.
   */
  const onPickPeople = (option: AddPickerOption): void => {
    closePicker();
    void post(`/items/${task.id}/followers`, { admin_id: option.id }).then(reaskOrFlash);
  };

  /** Assigns or reassigns — including to "Unassigned". The only door onto `assigned_to`. */
  const onPickAssignee = (option: AddPickerOption): void => {
    closePicker();

    const assignedTo = option.id === 'unassigned' ? null : Number(option.id);

    void post(`/items/${task.id}/assign`, { assigned_to: assignedTo }).then(reaskOrFlash);
  };

  const onPickBoard = (option: AddPickerOption): void => {
    closePicker();

    // ⚠️ ONE-WAY DOOR OUT OF MY TASKS. Confirm through the product dialog
    // (`confirmThen`), never a bare `window.confirm` — same seam every other
    // irreversible act on this surface uses. Tier A never asks; this container
    // does, with the same words the Blade drawer already ships.
    if (option.transfer === true) {
      confirmThen({
        title: t('transfer_to_workspace'),
        body: t('transfer_disclaimer', { workspace: option.workspace ?? '' }),
        confirm: t('transfer_to_workspace'),
        cancel: t('confirm_cancel'),
        icon: 'fa-right-from-bracket',
        onConfirm: () => {
          void post(`/items/${task.id}/transfer`, { space_id: option.id }).then((result) => {
            if (result.kind === 'refused') {
              flash(result.error ?? t('save_failed'), 'danger');

              return;
            }

            flash(t('board_added', { name: option.label }), 'success');
            // ⚠️ THE TASK LEFT MY TASKS. Re-ask the panel so its boards row
            // matches the company home; the Mine list behind a panel frame
            // still needs a document load to drop the row — same reason
            // `onLeave` reloads after a delete.
            if (frame === 'panel') {
              leaveTask();
            } else {
              reask();
            }
          });
        },
      });

      return;
    }

    // ⚠️ NEW — `task-drawer.js:9743-9752`'s own rule, restated: sent ONLY
    // when the question was worth asking (this task has sub-tasks at
    // all); an absent key means TRUE server-side, exactly what a task
    // with none gets either way.
    const payload: { space_id: number | string; include_subtasks?: boolean } = { space_id: option.id };

    if (task.subtasks.length > 0) payload.include_subtasks = boardsIncludeSubtasks;

    void post(`/items/${task.id}/spaces`, payload).then((result) => {
      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      // ⚠️ IT SAYS SO NOW. `addBoard()`'s own success line is
      // `say(t('board_added', { name: chosen ? chosen.name : '' }), false)`
      // (`task-drawer.js:9762`) and this container said NOTHING — `reaskOrFlash`
      // only ever speaks on a refusal. The key has existed in all three
      // locales all along (`lang/en/app.php`'s `js.board_added`, "Added to
      // :name") with no caller anywhere in `resources/js/web` or
      // `resources/js/ui`. This is the sentence a reader was missing when a
      // row appeared with nothing on it but a name: the space it went to has
      // no columns, so — exactly as the vanilla does — no section picker is
      // drawn (`boardSectionHidden()`, `task-drawer.js:532-534`), and until
      // now the panel gave no sign the act had worked at all.
      // `'success'`, this file's own tone for a write that landed —
      // `flash(t('saved'), 'success')` a few hundred lines down.
      flash(t('board_added', { name: option.label }), 'success');
      reask();
    });
  };

  const onPickLabel = (option: AddPickerOption): void => {
    closePicker();

    const ids = [...task.labels.map((l) => l.id), Number(option.id)];

    void post(`/items/${task.id}/labels`, { label_ids: ids }).then(reaskOrFlash);
  };

  /**
   * ⚠️ NEW. `task-detail.blade.php:945-946`'s own `<input type="color"
   * value="#667eea">` — Tier A may not render one (`TierAStaysPortableTest`'s
   * HTML-element check), so this is the real DOM node `TaskDetailView`'s
   * `labelsWall.newLabel.renderColorInput` slot places, `ColourDot.tsx`'s
   * own `renderCustom` idiom reused minimally rather than that whole
   * component — see `TaskDetailLabelsWallProps.newLabel`'s own docblock on
   * why the ten-swatch palette would over-deliver here. Uncontrolled, like
   * every other field this container hands Tier A: `newLabelColor` is a
   * ref, read back only at submit; `key={newLabelResetKey}` remounts it
   * back to `#667eea` after a successful create, the exact `resetKey`
   * idiom `composerResetKey` already uses a few lines up.
   */
  /**
   * ⚠️ A REAL `<input type="date">` FOR THE TIME LOG — `task-detail.blade.php:
   * 864-865`'s own field, which the React port replaced with a plain text box
   * whose placeholder read "Date". Logging an hour against last Thursday meant
   * hand-typing `2026-09-04`, and a typo posted quietly.
   *
   * The same render-prop hole `renderLabelColorInput` below fills for
   * `<input type="color">`, and for the same two reasons: `@piju/ui`'s
   * `TextInput` exposes no `type` (its own closed allow-list), and Tier A may
   * not reach the DOM. `TimeSection` still owns the draft and hands it in —
   * see `TaskDetailTimeProps.renderDateInput`.
   *
   * ⚠️ EVERY NUMBER HERE IS `TimeSection`'s OWN `styles.dateInput`, restated
   * rather than imported: that object is Tier A's, built from tokens inside a
   * component this file cannot read. Kept in step by hand, as the colour input
   * below already keeps `.tasks-label-new input[type="color"]`'s numbers.
   */
  const renderTimeEntryDateInput = (field: {
    defaultValue: string;
    onChange: (value: string) => void;
    resetKey: number;
    label: string;
  }): React.ReactElement => (
    <input
      key={`time-date-${field.resetKey}`}
      type="date"
      defaultValue={field.defaultValue}
      onChange={(event) => field.onChange(event.target.value)}
      aria-label={field.label}
      title={field.label}
      data-testid="task-detail-time-date-input"
      style={{
        width: 132,
        height: 34,
        borderRadius: 8,
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: tokens.line,
        backgroundColor: tokens.surface,
        paddingLeft: 8,
        paddingRight: 8,
        fontFamily: tokens['font-sans'],
        fontSize: '0.8rem',
        color: tokens.ink,
        outline: 'none',
        boxSizing: 'border-box',
      }}
    />
  );

  const renderLabelColorInput = (): React.ReactElement => (
    <input
      key={newLabelResetKey}
      type="color"
      // ⚠️ `#667eea` STAYS A LITERAL, AND IT IS NOT A STYLE. This is the
      // field's own VALUE — `task-detail.blade.php:945-946`'s
      // `<input type="color" value="#667eea">` — which is POSTed as the new
      // label's colour. It happens to equal light `--accent`, but writing
      // `tokens.accent` here would send a DIFFERENT colour to the database in
      // dark mode (`#8b9bff`), which the vanilla never does.
      defaultValue="#667eea"
      onChange={(event) => {
        newLabelColor.current = event.target.value;
      }}
      aria-label={t('colour')}
      title={t('colour')}
      // ⚠️ EVERY NUMBER HERE IS `.tasks-label-new input[type="color"]`'s OWN
      // (`app.css:14392-14400`): *"width: 34px; height: 30px; padding: 2px;
      // border: 1px solid var(--line); border-radius: 6px; background:
      // var(--surface)"*. It was 32×30 with `padding: 0` and a `#ccc` border —
      // a literal this product's palette does not hold, and two of the three
      // sizes shrunk from a rule that had them written down.
      style={{
        width: 34,
        height: 30,
        padding: 2,
        border: `1px solid ${tokens.line}`,
        borderRadius: 6,
        background: tokens.surface,
        cursor: 'pointer',
      }}
      data-testid="task-labels-wall-new-color-input"
    />
  );

  /**
   * ⚠️ NEW. ONE endpoint both creates the label and attaches it —
   * `task-drawer.js:11031`'s own comment: "Doing both from here would
   * leave a window in which the label exists and is on nothing." Unlike
   * vanilla, this does NOT close the picker on success — see the report:
   * the inline popover can stay open for a second label the same press
   * would have needed to reopen it for.
   */
  const onSubmitNewLabel = (): void => {
    const name = newLabelName.current.trim();

    if (newLabelBusy || name === '') return;

    setNewLabelBusy(true);

    void post(`/items/${task.id}/labels/create`, { name, color: newLabelColor.current }).then((result) => {
      setNewLabelBusy(false);

      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      newLabelName.current = '';
      newLabelColor.current = '#667eea';
      setNewLabelResetKey((key) => key + 1);
      reask();
    });
  };

  const onPickDependency = (direction: DependencyDirection, option: AddPickerOption): void => {
    closePicker();

    if (direction === 'blocked_by') {
      void post(`/items/${task.id}/depends-on`, { blocker_task_id: option.id }).then(reaskOrFlash);
    } else {
      void post(`/items/${option.id}/depends-on`, { blocker_task_id: task.id }).then((result) =>
        reaskOrFlash(result, Number(option.id))
      );
    }
  };

  /**
   * ⚠️ FIX BATCH V4. "Convert to › Subtask" — `web/menu/row.ts`'s own
   * `applyConvert()`, `action.indexOf('parent:') === 0` branch:
   * `POST /items/{id}/parent {parent_task_id}`. Unlike Note/Space, this
   * leaves the task where it is (still `/t/{id}`) — only its `parent`
   * changes — so it re-asks rather than navigating away.
   *
   * ⚠️ `at: 'end'` IS NOT IN THE VANILLA'S OWN CALL, AND IT HAS TO BE IN
   * THIS ONE. `ReparentRequest::rules()` — `'at' => ['required_without_all:
   * after_id,before_id', Rule::in([TaskService::AT_START, ::AT_END])]` — every
   * `tests/Tasks/NestedSubtaskTest.php` call sends it; `web/menu/row.ts`'s own
   * `applyConvert()` sends only `parent_task_id`, which this rule refuses
   * with a 422 (`after_id`/`before_id` are also absent) — a real, pre-existing
   * defect in the vanilla itself, not a difference in wire shape this port
   * gets to choose. `TaskService::AT_END`'s own wire value, `'end'`: the
   * flyout names no sibling to land beside, and the last position is the
   * one every other "add this task somewhere with no neighbour named" door
   * on this page already means (`indent`'s own default, `web/menu/row.ts`'s
   * comment).
   */
  const onPickParent = (option: AddPickerOption): void => {
    closePicker();
    void post(`/items/${task.id}/parent`, { parent_task_id: option.id, at: 'end' }).then(reaskOrFlash);
  };

  /* ── people ─────────────────────────────────────────────────────────── */

  /**
   * Removes a FOLLOWER. Never the assignee — `PeopleRow` draws no ✕ for one
   * to call this with (`onPickAssignee`'s "Unassigned" option is the only
   * honest way off that role), but the guard stays as the backstop a UI
   * change elsewhere should not be able to quietly defeat.
   */
  const onRemovePerson = (id: number): void => {
    const person = task.people.find((p) => p.id === id);

    if (person === undefined || person.assignee) return;

    void post(`/items/${task.id}/followers/remove`, { admin_id: id }).then(reaskOrFlash);
  };

  /* ── boards ─────────────────────────────────────────────────────────── */

  const onSetHomeBoard = (id: number): void => {
    void post(`/items/${task.id}/spaces/home`, { space_id: id }).then(reaskOrFlash);
  };

  const onRemoveBoard = (id: number): void => {
    void post(`/items/${task.id}/spaces/remove`, { space_id: id, confirm: false }).then((result) => {
      if (result.kind === 'ok') {
        reask();

        return;
      }

      if (result.kind !== 'refused') return;

      const body = result.body as { needs_confirm?: boolean; assignees_at_risk?: Array<{ id: number; name: string }> };

      // ⚠️ `needs_confirm` FIRST — a plain refusal (a 403, a rule violation)
      // is reported, never turned into a question the reader answers and is
      // refused again for a second time. Only `AssigneeWouldLoseAccess`'s own
      // 409 sets this. `task-drawer.js:9997`'s own order, read rather than
      // re-argued.
      if (body.needs_confirm !== true) {
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      // ⚠️ COMPOSED FROM `assignees_at_risk`, NEVER FROM `result.error` —
      // that string is `AssigneeWouldLoseAccess::__construct`'s own English
      // literal, sent because the exception's message doubles as the plain
      // refusal's `error` above; the CONFIRM copy has to come from the
      // localised `board_confirm_assignee` key instead, the same split
      // `task-drawer.js:10034-10038` already makes.
      const names = Array.isArray(body.assignees_at_risk) ? body.assignees_at_risk.map((a) => a.name).join(', ') : '';

      confirmThen({
        title: t('board_remove'),
        body: t('board_confirm_assignee', { names }),
        confirm: t('board_remove'),
        cancel: t('confirm_cancel'),
        icon: 'fa-right-from-bracket',
        onConfirm: () => {
          void post(`/items/${task.id}/spaces/remove`, { space_id: id, confirm: true }).then(reaskOrFlash);
        },
      });
    });
  };

  /**
   * ⚠️ FIX BATCH V5b (props contract §2). THE PER-ROW SECTION MOVE —
   * `task-drawer.js:9533-9599`'s own `tasks-drawer-boards` change listener,
   * and `section-move.js`'s own `payload()` (`:97-110` — its OWN docblock
   * above the function claims a `position` field the function itself never
   * sets; read the code, not the comment). THE MOVE ENDPOINT, NOT THE UPDATE
   * ONE — a section change resequences siblings and can complete/reopen the
   * task, neither of which `/update` ever does.
   *
   * ⚠️ `space_id` NAMES THE ROW'S OWN BOARD, NEVER `task.space.id` (the home
   * board) — a task can sit in a different section on each board it is on,
   * so the picker on the campaign board's row must not rearrange the team's.
   * This is the whole point of moving the picker onto each row.
   */
  const onPickSection = (boardId: number, sectionId: number | null): void => {
    void post(`/items/${task.id}/move`, { section_id: sectionId, at: 'end', space_id: boardId }).then(reaskOrFlash);
  };

  /* ── labels ─────────────────────────────────────────────────────────── */

  const onRemoveLabel = (id: number): void => {
    const ids = task.labels.filter((l) => l.id !== id).map((l) => l.id);

    void post(`/items/${task.id}/labels`, { label_ids: ids }).then(reaskOrFlash);
  };

  /* ── dependencies ───────────────────────────────────────────────────── */

  const onOpenDependency = (id: number): void => onOpenTask(id);

  const onRemoveDependency = (id: number, direction: DependencyDirection): void => {
    const write =
      direction === 'blocked_by'
        ? post(`/items/${task.id}/depends-on/remove`, { blocker_task_id: id })
        : post(`/items/${id}/depends-on/remove`, { blocker_task_id: task.id });

    // ⚠️ ROUND 5 — THE SUBJECT IS WHICHEVER ITEM THE URL NAMES. `blocking`
    // posts to the OTHER task's own endpoint (see the branch above), so a
    // held write belongs to that row, not to this panel's.
    void write.then((result) => reaskOrFlash(result, direction === 'blocked_by' ? task.id : id));
  };

  /* ── subtasks ───────────────────────────────────────────────────────── */

  const onOpenSubtask = (id: number): void => onOpenTask(id);

  /**
   * ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 9. `task-drawer.js`'s own tick
   * handler: `var action = box.checked ? 'complete' : 'reopen';` then
   * `POST /items/{id}/{action}`. Replaces `onDetachSubtask`, which this
   * round removed along with the ✕ it fed — see `TaskDetailSubtasksProps`'s
   * own report on defect 6.
   */
  const onToggleSubtask = (id: number, done: boolean): void => {
    // ⚠️ ROUND 5 — THE SUB-TASK'S OWN ID AS THE SUBJECT. These two paths are
    // the ONLY writes on this screen the outbox holds without being asked
    // (`web/offline/commands.ts:176-206`: `held: true`, no `header`), so this
    // is the one call site where `reaskOrFlash`'s queued branch fires for a
    // row that is not the panel's own task — and marking `task.id` for it
    // would put the pending class on the parent instead of the row ticked.
    void post(`/items/${id}/${done ? 'complete' : 'reopen'}`, {}).then((result) => reaskOrFlash(result, id));
  };

  /**
   * ⚠️ FIX BATCH V6 — NEW. The composer — "the next line of the list" —
   * `task-detail.blade.php:1352-1420`, `task-drawer.js:13911-13990`'s own
   * submit handler. Title is read from the DOM at submit
   * (`SubtaskComposer`'s own `defaultValue`/`onChangeText`, never a
   * controlled `value` — `@piju/ui`'s `TextInput` takes none), so this file
   * holds only a REF for it; the date and the assignee are real state
   * because they are also DISPLAYED (the picked date beside the calendar
   * button, the picked name beside the person button).
   */
  const composerTitle = useRef('');
  /**
   * Leaving because the task itself went (deleted, moved to another workspace)
   * spends the typed line rather than filing it under a parent that is gone or
   * in a space it just left — see `composerLeave` below.
   */
  const leaveTask = (): void => {
    composerTitle.current = '';
    onLeave();
  };
  const [composerDueDate, setComposerDueDate] = useState<string | null>(null);
  /**
   * ⚠️ THE REST OF THE LINE'S SCHEDULE — the four columns beyond the day, held
   * exactly as the day beside them is: in this file, until submit. The
   * composer's date control opens the product's own panel now
   * (`TaskDetailSubtaskComposerProps.schedulePicker`), which can say an hour, a
   * length and a reminder; `TaskRequest::baseRules()` accepts all four on a
   * create, so nothing here is a value the server would drop.
   *
   * ⚠️ ONE OBJECT, NOT FOUR `useState`s, because they are set together — a
   * commit on that panel hands back a whole draft, never a field.
   */
  const [composerSchedule, setComposerSchedule] = useState<{
    start_date: string | null;
    due_time: string | null;
    duration_minutes: number | null;
    reminder_offset_minutes: number | null;
  }>({ start_date: null, due_time: null, duration_minutes: null, reminder_offset_minutes: null });
  const [composerAssigneeId, setComposerAssigneeId] = useState<number | null>(null);
  const [composerAssigneeLabel, setComposerAssigneeLabel] = useState<string | null>(null);
  const [composerBusy, setComposerBusy] = useState(false);
  /** Bumped after every successful create — see `TaskDetailSubtaskComposerProps.resetKey`'s own docblock. */
  const [composerResetKey, setComposerResetKey] = useState(0);

  /**
   * ⚠️ THE SAME PANEL AGAIN, FOR THE LINE THAT HAS NO TASK YET — the third
   * `useTaskSchedule` on this screen, after the task's own and the one a
   * sub-task row borrows. Declared HERE rather than beside its two siblings
   * because it reads the composer's own state, which is declared above it;
   * a hook call further up would reach those `const`s before they exist.
   *
   * ⚠️ `keep`, SO OK COMMITS TO THE DRAFT AND WRITES NOTHING — see that
   * parameter's own docblock in `TaskSchedule.ts`. `onSaved` is a no-op for
   * the same reason: no write, nothing to re-ask for.
   *
   * ⚠️ `parent` IS THIS TASK, AND IT IS LOAD-BEARING, exactly as it is for the
   * row panel above: it is what hides the repeat row, because a sub-task never
   * repeats (`task-drawer.js:13774`, `:14048`).
   *
   * ⚠️ `id: 0` IS NEVER SPENT. It reaches `saveSchedule()` only on the arm
   * `keep` replaces, so no request is ever addressed to it; the five columns
   * ride along on `POST /spaces/{space}/items` instead.
   */
  const composerScheduleHook = useTaskSchedule(
    {
      id: 0,
      start_date: composerSchedule.start_date,
      due_date: composerDueDate,
      due_time: composerSchedule.due_time,
      duration_minutes: composerSchedule.duration_minutes,
      reminder_offset_minutes: composerSchedule.reminder_offset_minutes,
      recurrence: null,
      parent: { id: task.id },
      type: 'task',
      viewer_can_edit: task.viewer_can_edit,
    },
    schedule,
    SCHEDULE_GLYPHS,
    today,
    () => {},
    (draft) => {
      setComposerDueDate(draft.due_date);
      setComposerSchedule({
        start_date: draft.start_date,
        due_time: draft.due_time,
        duration_minutes: draft.duration_minutes,
        reminder_offset_minutes: draft.reminder_offset_minutes,
      });
    }
  );

  const composerCreate = (title: string) => ({
    url: task.space === null ? null : `/spaces/${task.space.id}/items`,
    body: {
      title,
      parent_task_id: task.id,
      client_token: newSubtaskClientToken(),
      due_date: composerDueDate,
      // ⚠️ THE OTHER THREE THE PANEL CAN SET — see `composerSchedule`. Sent on
      // every create, `null` included: `baseRules()` is `nullable` on all
      // three. Never the reminder: the panel has none since R2.
      start_date: composerSchedule.start_date,
      due_time: composerSchedule.due_time,
      duration_minutes: composerSchedule.duration_minutes,
      assigned_to: composerAssigneeId,
      // ⚠️ `null`, ALWAYS — this port's composer carries no paste-a-link
      // detection (`task-drawer.js:13875-13901`'s own `TasksLinkTitle`
      // wiring, a separate feature this batch's brief did not ask for).
      // Reported rather than silently invented.
      source_url: null,
    },
  });

  /**
   * ⚠️ A TYPED LINE IS NEVER THROWN AWAY. Readers type a name, pick a date and
   * an assignee, then close the drawer — and the sub-task was gone, because
   * only Enter created it. Leaving the task (closing the panel, swapping to
   * another task, unloading the page) now creates whatever the line holds,
   * with `keepalive` so the request outlives the document.
   *
   * ⚠️ THE SNAPSHOT IS TAKEN IN A PASSIVE EFFECT AND READ IN AN EARLIER ONE'S
   * CLEANUP. React runs every passive cleanup before any passive setup, so on
   * a task swap (the page frame keeps this instance) the cleanup still reads
   * the LEAVING task's parent id, space and draft, never the arriving one's.
   */
  const composerLeave = useRef<() => void>(() => {});

  const resetComposer = (): void => {
    composerTitle.current = '';
    setComposerDueDate(null);
    setComposerSchedule({ start_date: null, due_time: null, duration_minutes: null, reminder_offset_minutes: null });
    setComposerAssigneeId(null);
    setComposerAssigneeLabel(null);
    setComposerResetKey((key) => key + 1);
  };

  useEffect(() => {
    // The line it just saved must not reappear: under the next task on a swap
    // (the page frame keeps this instance), or in a page the back/forward
    // cache restores with the field still full and its ref already empty.
    const flush = (): void => {
      composerLeave.current();
      resetComposer();
    };

    window.addEventListener('pagehide', flush);

    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [task.id]);

  useEffect(() => {
    composerLeave.current = () => {
      const title = composerTitle.current.trim();
      const create = composerCreate(title);

      if (composerBusy || title === '' || create.url === null) return;

      composerTitle.current = '';
      // Held if offline: the panel is gone, so no row has to be drawn from the
      // answer, and `client_token` makes the replay idempotent. When it lands,
      // the page behind is what shows it.
      void post(create.url, create.body, HELD_IF_OFFLINE, true).then((result) => {
        if (result.kind === 'refused') flash(result.error ?? t('save_failed'), 'danger');
        if (result.kind === 'ok') refreshViewBehind();
      });
    };
  });

  const onSubmitSubtaskComposer = (): void => {
    const title = composerTitle.current.trim();
    const create = composerCreate(title);

    if (composerBusy || title === '' || create.url === null) return;

    setComposerBusy(true);

    void post(create.url, create.body).then((result) => {
      setComposerBusy(false);

      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      // ⚠️ ALL OF IT IS SPENT — `task-drawer.js:13976-13981`'s own rule:
      // leaving a date or an assignee behind would put it silently on the
      // NEXT sub-task typed here, a deadline nobody chose for work nobody
      // was thinking about when they chose it. The hour, the length and the
      // reminder go with the day for the same reason.
      resetComposer();
      reask();
    });
  };

  /**
   * The composer's own assignee door — `TaskDetailSubtaskComposerProps.
   * onPickAssignee`'s own callback, fired from the inline popover
   * `SubtaskAssignControl` draws. Sets the DRAFT, never `/items/{id}/
   * assign`. ⚠️ FIX ROUND — NO LONGER CLOSES THE MODAL (`closePicker()`):
   * this door does not open one any more — `TaskDetailView.tsx`'s own
   * `SubtaskComposer` closes its own local popover state after calling
   * this, the same way it closes after every other inline pick.
   */
  const onPickComposerAssignee = (option: AddPickerOption): void => {
    if (option.id === 'unassigned') {
      setComposerAssigneeId(null);
      setComposerAssigneeLabel(null);

      return;
    }

    setComposerAssigneeId(Number(option.id));
    setComposerAssigneeLabel(option.label);
  };

  /**
   * ⚠️ FIX ROUND — NEW. The candidates for the composer's own assignee
   * popover AND every row's own — one fetch, cached, rather than one per
   * open (the composer's used to re-ask `/spaces/{id}/assignable` on every
   * open; a list of rows opening the same popover one after another would
   * have re-asked it once per row). Reset whenever the SPACE changes —
   * `Task.tsx`'s own container instance persists across an Inertia visit to
   * a different task, so a cached list from task A's space must not answer
   * for task B's.
   */
  const [subtaskAssignOptions, setSubtaskAssignOptions] = useState<AddPickerOption[]>([]);
  const [subtaskAssignLoaded, setSubtaskAssignLoaded] = useState(false);
  const [subtaskAssignLoading, setSubtaskAssignLoading] = useState(false);

  useEffect(() => {
    setSubtaskAssignOptions([]);
    setSubtaskAssignLoaded(false);
    setSubtaskAssignLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.space?.id]);

  const onNeedSubtaskAssignOptions = (): void => {
    if (subtaskAssignLoaded || subtaskAssignLoading) return;

    const spaceId = task.space?.id;

    if (spaceId === undefined) return;

    setSubtaskAssignLoading(true);

    void read(`/spaces/${spaceId}/assignable`).then((result) => {
      setSubtaskAssignLoading(false);
      setSubtaskAssignLoaded(true);

      if (result.kind !== 'ok') return;

      // ⚠️ SUB-TASK PARITY ROUND — `initials` AND `avatar` COME THROUGH NOW.
      // `SpaceController::assignableAdmins()` has answered with both for as
      // long as photos have existed (its own comment: "The sub-task composer
      // draws the person it is about to assign as a disc, right above rows
      // drawing their own assignees the same way"), and this mapping simply
      // dropped them — which is why every name in the popover sat beside
      // nothing while the row behind it drew a face. Nothing new is asked of
      // the server.
      const users = Array.isArray(result.body.users)
        ? (result.body.users as Array<{ id: number; name: string; initials?: string | null; avatar?: string | null }>)
        : [];

      setSubtaskAssignOptions(
        users.map((u) => ({
          id: u.id,
          label: u.name,
          face: { initials: u.initials ?? '', avatar: u.avatar ?? null },
        }))
      );
    });
  };

  /** A row's own "set a deadline" — `task-drawer.js`'s own `POST /items/{id}/update {due_date}`, retargeted at the SUB-TASK's id. */
  const onSetSubtaskDue = (id: number, date: string | null): void => {
    void post(`/items/${id}/update`, { due_date: date }).then((result) => reaskOrFlash(result, id));
  };

  /**
   * A row's own name, corrected in place — `saveSubtaskTitle()`
   * (`task-drawer.js:10436-10493`).
   *
   * ⚠️ THE TITLE GOES ON ITS OWN, and that is the whole payload — that
   * function's own words: "`TaskRequest` validates `title` as REQUIRED and
   * update() applies only the keys it is handed — so this is the one field
   * that can be sent alone without either 422ing about something nobody
   * touched or clearing a column by omission."
   *
   * ⚠️ AND IT IS OPTIMISTIC ONLY IN THE BOX. `SubtaskRow` already shows what
   * the reader typed; a refusal has to put the stored name back, which is what
   * `reaskOrFlash` does by re-asking Inertia for the task (the box is keyed on
   * the committed title, so a re-ask that disagrees remounts it).
   */
  const onRenameSubtask = (id: number, title: string): void => {
    void post(`/items/${id}/update`, { title }).then((result) => reaskOrFlash(result, id));
  };

  /** A row's own "assign" — the SAME endpoint `onPickAssignee` writes for the main task, retargeted at the sub-task's id. */
  const onSetSubtaskAssignee = (id: number, personId: number | null): void => {
    void post(`/items/${id}/assign`, { assigned_to: personId }).then((result) => reaskOrFlash(result, id));
  };

  /**
   * ⚠️ SUB-TASK PARITY ROUND — REPLACES `onSubtaskAct`, AND THE MENU IT SERVED
   * IS GONE. A prior round drew React's own reduced popover for the row's ⋯ —
   * complete/duplicate/follow-up/priority/delete — while the vanilla's opens
   * `web/menu/row.ts`'s real one, with its keyboard chips, its "Convert to"
   * flyout, "Add to space", "Open in focus"/"in new tab"/"in new window",
   * "Copy task link" and a delete that goes through the product's own
   * delete-preview dialog. `web/seams.ts` has carried the door all along.
   *
   * ⚠️ THE ROW IS WHAT IS HANDED OVER, NEVER THE ⋯. `openRowMenu`'s own
   * docblock: `stateOf()` reads `data-task-id`, `data-can-edit`, `data-done`,
   * `data-task-type` and `data-priority` off whatever it is given, "so handing
   * it the button would open a menu with no id and it would silently close
   * again." `SubtaskRow` draws all five, plus the `data-task-row` opt-in that
   * puts a class-less React row into `MENU_TARGETS` at all.
   *
   * ⚠️ AND THE NUMBERS ARE THE MODULE'S. `web/menu/row.ts` opens at the ⋯'s
   * own `getBoundingClientRect()`, `left` and `bottom + 4` — `Home.tsx`'s own
   * `onRowMenu` says the same thing: "Those numbers are the module's, not a
   * second opinion about where a menu belongs."
   */
  const onSubtaskRowMenu = (id: number): void => {
    const row = document.querySelector(`[data-subtask-row][data-task-id="${id}"]`);
    const dots = row?.querySelector('[data-row-menu]') ?? null;

    if (row === null || dots === null) {
      return;
    }

    const box = dots.getBoundingClientRect();

    openRowMenu(row, { x: box.left, y: box.bottom + 4 });
  };

  /* ── dragging a sub-task into place ────────────────────────────────── */

  /**
   * The order a drop left the list in, held only while it is still AHEAD of
   * the server's.
   *
   * ⚠️ A BASELINE, NOT A FLAG — `displayedCustomFields`'s own idiom in this
   * file, for the same reason: the override is trusted only while the freshest
   * `task.subtasks` still stands in the order the drop started from. The
   * instant a re-ask lands with anything else (this move's own answer, or
   * somebody else's), the override is silently superseded rather than
   * explicitly cleared — no effect, and no frame where the list flashes back
   * to the order the reader just dragged it out of.
   */
  const [droppedOrder, setDroppedOrder] = useState<{ was: string; ids: number[] } | null>(null);
  const subtaskListBox = useRef<HTMLDivElement | null>(null);

  /**
   * ⚠️ THE ROWS THIS SCREEN HAS ADDED THAT THE SERVER HAS NOT SENT BACK YET —
   * A REPAINT, NOT A RELOAD. `task-drawer.js:15413-15419` states the bargain
   * in full for the one act that needs it:
   *
   *     "A REPAINT, NOT A RELOAD — the bargain subtaskChanged() strikes, for
   *      the same reason. A GET of the whole task to add one row would redraw
   *      the description under the caret that is still in it, which is the box
   *      the reader made this sub-task FROM. The row is built from what was
   *      sent and accepted; a colleague's changes arrive with the next real
   *      load, exactly as they do everywhere else in this panel."
   *
   * ⚠️ SUPERSEDED, NEVER CLEARED — the same "baseline, not a flag" discipline
   * `droppedOrder` above keeps: a row drops out of this list the moment
   * `task.subtasks` carries its id, so the next re-ask for ANY reason retires
   * it with no effect, no timer and no frame in which the row appears twice.
   */
  const [addedSubtasks, setAddedSubtasks] = useState<WireTask['subtasks']>([]);

  /**
   * ⚠️ ARMED FROM AN EFFECT ON EVERY RENDER, AND `armSubtaskDrag` IS WHAT MAKES
   * THAT SAFE. Its `WeakSet` registers the engine once per element and every
   * later call only refreshes the callbacks, which is required rather than
   * tidy: the handler below closes over `task.subtasks`, and capturing the
   * first render's copy would post a move computed against a list that has
   * since changed. See that file's own docblock.
   *
   * ⚠️ AND THERE IS NOTHING TO UNBIND. `web/drag/engine.ts`'s container
   * listeners are anonymous closures on a DOM node React is about to throw
   * away; a cleanup that removed the element from the `WeakSet` would be the
   * bug, not the fix.
   */
  useEffect(() => {
    const list = subtaskListBox.current?.querySelector('[data-subtask-list]');

    if (!(list instanceof HTMLElement)) return;

    void armSubtaskDrag(list, {
      onDropped: (drop) => {
        setDroppedOrder({ was: task.subtasks.map((row) => row.id).join(','), ids: drop.ids });

        /**
         * ⚠️ `subtaskMovePayload()` (`task-drawer.js:584-604`), CARRIED OVER
         * WHOLE. `section_id` is sent and is always null — that function's own
         * words: "move() writes whatever section it is handed, so leaving the
         * key out would be indistinguishable from naming one — and a sub-task
         * belongs to no section by construction." And two nulls become `at:
         * 'start'`, because "two nulls read as 'no neighbour on either side',
         * which the server cannot tell from naming no place at all."
         */
        const body: Record<string, unknown> = { section_id: null };

        if (drop.afterId === null && drop.beforeId === null) {
          body.at = 'start';
        } else {
          body.after_id = drop.afterId;
          body.before_id = drop.beforeId;
        }

        void post(`/items/${drop.subtaskId}/move`, body).then((result) => {
          // ⚠️ A REFUSAL PUTS THE ORDER BACK, and it has to be said here rather
          // than left to `reaskOrFlash`: that helper does NOT re-ask on a
          // refusal (there is nothing new to fetch), so the local override
          // would stand forever and the reader would be looking at an order
          // the server never accepted. `task-drawer.js`'s own drop leans on
          // `refusedDrop()` in `web/drag/engine.ts` for the same restore.
          if (result.kind === 'refused') {
            setDroppedOrder(null);
          }

          reaskOrFlash(result, drop.subtaskId);
        });
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });

  /* ── break into steps ──────────────────────────────────────────────── */

  const [stepsItems, setStepsItems] = useState<TaskDetailSubtaskStep[] | null>(null);
  const [stepsBusy, setStepsBusy] = useState(false);
  /** Fresh, ascending ids for locally-drawn rows — never a real sub-task id, which does not exist until the row is accepted. */
  const stepsNextId = useRef(1);

  /**
   * The description as it stands ON SCREEN, which is not always what is
   * stored — `task-steps.js:265-286`'s own `liveDescription()`. The rich
   * box's hidden field mirrors every keystroke
   * (`web/rich/editor.ts`'s own `mirror(input, false)`), so this needs no
   * flush and no forced blur; a press is not a blur, and the stored row
   * could be paragraphs behind what is on screen.
   */
  const liveDescription = (): string | null => {
    const field = document.getElementById(task.description_editor.valueId) as HTMLTextAreaElement | null;

    return field === null ? null : field.value;
  };

  /**
   * Ask for steps — `task-steps.js:295-334`'s own `ask()`.
   *
   * @param more Whether the panel is already open — `true` for "Suggest
   *        more", which APPENDS rather than replaces: the endpoint is sent
   *        the sub-tasks the task already has, so a second press asks what
   *        is MISSING.
   */
  const onAskSteps = (more: boolean): void => {
    setStepsBusy(true);

    const live = liveDescription();

    void post(`/items/${task.id}/steps`, live === null ? {} : { description: live }).then((result) => {
      setStepsBusy(false);

      if (result.kind === 'refused') {
        flash(result.error ?? t('steps_failed'), 'danger');

        return;
      }

      if (result.kind !== 'ok') return;

      const suggested = Array.isArray(result.body.steps) ? (result.body.steps as unknown[]).map(String) : [];
      const fresh: TaskDetailSubtaskStep[] = suggested.map((title) => ({
        id: stepsNextId.current++,
        title,
        // ⚠️ PRE-TICKED — `task-steps.js:143`'s own reason: "the reader
        // asked for these", and unticking five of six costs more presses
        // than ticking one.
        kept: true,
      }));

      setStepsItems((current) => (more && current !== null ? [...current, ...fresh] : fresh));
    });
  };

  const onDiscardSteps = (): void => setStepsItems(null);

  const onToggleStepKeep = (id: number): void => {
    setStepsItems((current) =>
      current === null ? current : current.map((item) => (item.id === id ? { ...item, kept: !item.kept } : item))
    );
  };

  const onEditStepTitle = (id: number, title: string): void => {
    setStepsItems((current) => (current === null ? current : current.map((item) => (item.id === id ? { ...item, title } : item))));
  };

  /**
   * Create the kept steps as sub-tasks, IN SEQUENCE — `task-steps.js:339-398`'s
   * own `accept()`: `position` is assigned per create, so firing them
   * together would race and hand the reader an order nobody chose.
   */
  const onAcceptSteps = (): void => {
    if (stepsItems === null || task.space === null) return;

    const titles = stepsItems
      .filter((item) => item.kept)
      .map((item) => item.title.trim())
      .filter((title) => title !== '');

    if (titles.length === 0) return;

    const spaceId = task.space.id;

    setStepsBusy(true);

    void (async (): Promise<void> => {
      for (const title of titles) {
        const result = await post(`/spaces/${spaceId}/items`, {
          title,
          parent_task_id: task.id,
          client_token: newSubtaskClientToken(),
        });

        if (result.kind === 'refused') {
          setStepsBusy(false);
          // ⚠️ THE PANEL STAYS OPEN — `task-steps.js:388-397`'s own reason:
          // some of the steps may already have been written, and closing
          // it would leave the reader unable to tell which, with nothing
          // left to press.
          flash(result.error ?? t('steps_add_failed'), 'danger');

          return;
        }
      }

      setStepsBusy(false);
      setStepsItems(null);
      reask();
    })();
  };

  /**
   * ⚠️ FIX BATCH V6 — NEW. `data-rich-subtask`'s own listener —
   * `task-drawer.js:15390-15411`'s own handler, ported verbatim onto
   * `TaskRichBoxIsland.onSubtask`. The SAME create call the composer uses;
   * the prose is left alone in the description — `web/rich/editor.ts`'s own
   * `askForSubtask()` only READS the selection, it never touches it.
   *
   * ⚠️ NO `client_token` HERE, UNLIKE THE COMPOSER — vanilla's own call
   * site (`task-drawer.js:15417-15421`) sends none either; matched rather
   * than "improved" inconsistently with the vanilla it ports.
   */
  const onSubtaskFromDescription = (title: string): void => {
    const trimmed = title.trim();

    if (trimmed === '') {
      flash(t('md_subtask_needs_selection'), 'danger');

      return;
    }

    if (task.space === null) return;

    void post(`/spaces/${task.space.id}/items`, {
      title: trimmed,
      section_id: null,
      parent_task_id: task.id,
    }).then((result) => {
      if (result.kind !== 'ok') {
        flash(result.kind === 'refused' ? (result.error ?? t('save_failed')) : t('save_failed'), 'danger');

        return;
      }

      const made = Number((result.body as { task_id?: number | string }).task_id ?? 0);

      // ⚠️ NO ID, NO LOCAL ROW. `TaskController::store()` answers
      // `['task_id' => (int) $task->id]` (`app/Http/Controllers/TaskController
      // .php:1336`), so this branch is unreachable in practice — but vanilla's
      // own `Number(parsed.task_id) || 0` (`task-drawer.js:15421`) files a row
      // under id 0 when it is not, and gets away with it because its next
      // `reload()` replaces `current.subtasks` wholesale. This screen's local
      // list is superseded PER ROW, by id, so an id no server answer will ever
      // carry would leave a phantom row that never retires. Re-ask instead,
      // which is the behaviour this fix replaced and is still correct here.
      if (made === 0) {
        flash(t('md_subtask_made', { title: trimmed }), 'success');
        reask();

        return;
      }

      // ⚠️ APPENDED HERE, NOT RE-ASKED — `task-drawer.js:15413-15419`, quoted
      // in `addedSubtasks`'s own docblock above: a GET of the whole task to
      // add one row "would redraw the description under the caret that is
      // still in it, which is the box the reader made this sub-task FROM."
      // This used to call `reaskOrFlash`, which does exactly that.
      //
      // ⚠️ EVERY COLUMN DEFAULT IS SPELLED OUT, and `task-drawer.js:15424-
      // 15428` says why: *"A field left out here is one the row renderer reads
      // as undefined, which is not what an empty column looks like — `type`
      // and `priority` are both NOT NULL with a default in the schema, and a
      // row built without them draws no glyph and no priority at all."* The
      // list below is that same one, field for field (`:15421-15438`).
      setAddedSubtasks((rows) => [
        ...rows,
        {
          id: made,
          title: trimmed,
          completed_at: null,
          type: 'task',
          priority: 'medium',
          due_date: null,
          start_date: null,
          assigned_to: null,
          assignee_name: null,
          assignee_initials: null,
          assignee_avatar: null,
          subtasks_count: 0,
          // ⚠️ THE THREE THE VANILLA'S OWN LIST DOES NOT NAME, for the same
          // reason it names the other ten: this type declares them (they are
          // `tasks` columns a sub-task carries on the wire), so leaving them
          // off would be exactly the `undefined`-is-not-empty trap
          // `task-drawer.js:15424-15428` warns about — `SubtaskRow`'s own
          // "when" panel reads all three. `null` is what an unscheduled row
          // has, and a row made from a highlighted phrase has no schedule.
          due_time: null,
          duration_minutes: null,
          reminder_offset_minutes: null,
        },
      ]);

      // ⚠️ AND IT SAYS SO. `say(t('md_subtask_made').replace(':title', title))`
      // (`task-drawer.js:15445`) — the confirmation this container dropped
      // entirely, so a sub-task made from the description landed in silence.
      // Tier B fills the `:title` placeholder because Tier A has no
      // translator (`PijuT` takes the params; see `web/t.ts`).
      //
      // ⚠️ THE UNDO IS OURS, NOT THE VANILLA'S — an addition the user asked
      // for, built on `offerUndoComplete`'s own toast rather than a second
      // kind of one; see `web/undo.ts`. The toast IS the confirmation: it
      // carries `md_subtask_made` as its own message, so there is no second,
      // plainer flash to fall back to and nothing here to branch on.
      const words = { note: t('md_subtask_made', { title: trimmed }), press: t('md_subtask_undo') };

      offerUndoNewSubtask(made, words, () => {
        setAddedSubtasks((rows) => rows.filter((row) => row.id !== made));
        reask();
      });
    });
  };

  /* ── attachments ────────────────────────────────────────────────────── */

  /**
   * ⚠️ FIXER ROUND — DEFECT 6. `task-drawer.js:13703` hands the lightbox
   * `current.attachments` — every file ON THE SAME LIST the one just
   * pressed came from — so ←/→ can step through the rest of them.
   * `[attachment]` (a one-file list) was this batch's own bug; `list`
   * defaults to the task's own top-level attachments (the caller this
   * screen wires most often, `attachments.onOpen`) and a comment's own
   * press hands its OWN list instead, so stepping never crosses from one
   * comment's files into another's or into the task's.
   *
   * ⚠️ AND THE LIST GOES IN RAW — `viewable()` MUST NOT BE CALLED HERE. That
   * was this file's over-correction of the defect above, and it broke every
   * preview that is not a picture. `viewable()` (`web/filePreview.ts:164-168`)
   * keeps `preview_kind === 'image'` and nothing else; `show()` (`:670-716`)
   * begins by looking the pressed id up IN THE LIST IT WAS HANDED, and returns
   * silently when it is not there. So a `.docx` (`preview_kind: 'doc'`), a
   * PDF, a text file, audio, video or an archive was filtered out of its own
   * lightbox call, `clicked` came back `undefined`, and pressing the tile did
   * nothing at all — not even fall through to the download below, because this
   * branch had already returned. Only images ever opened.
   *
   * `show()` does that filtering itself, deliberately: *"ONLY AN IMAGE JOINS
   * ITS SIBLINGS. Everything else stands alone"* (`:681-685`) — `items =
   * clicked.preview_kind === 'image' ? viewable(files) : [clicked]`. The
   * vanilla hands it `current.attachments` unfiltered
   * (`task-drawer.js:13705-13710`) and so does the space file cabinet
   * (`screens/App/Files.tsx:383`), which is why an office document previews
   * there and did not here.
   */
  const onOpenAttachment = (attachment: AttachmentItem, list: AttachmentItem[] = task.attachments): void => {
    const preview = filePreview();

    if (attachment.preview_kind !== null && preview !== undefined) {
      preview.show(list, attachment.id);

      return;
    }

    window.location.assign(preview !== undefined ? preview.downloadUrl(attachment.id) : `/attachments/${attachment.id}`);
  };

  const onDeleteAttachment = (attachment: AttachmentItem): void => {
    confirmThen({
      title: t('delete'),
      body: t('confirm_delete_attachment'),
      confirm: t('delete_go'),
      cancel: t('confirm_cancel'),
      icon: 'fa-trash',
      danger: true,
      onConfirm: () => {
        void post(`/attachments/${attachment.id}/delete`, {}).then(reaskOrFlash);
      },
    });
  };

  /* ── follow ─────────────────────────────────────────────────────────── */

  const onToggleFollow = (): void => {
    void post(`/items/${task.id}/follow`, { unfollow: task.viewer_is_following }).then(reaskOrFlash);
  };

  /* ── move to another board ─────────────────────────────────────────── */

  const onMoveToSpace = (id: number): void => {
    void post(`/items/${task.id}/move-to-space`, { space_id: id }).then(reaskOrFlash);
  };

  /* ── source url ─────────────────────────────────────────────────────── */

  /**
   * ⚠️ FIX BATCH V5b (props contract §1). `onAttachSource` IS GONE — the
   * vanilla draws no way to attach a source at all (`renderSource()`,
   * `task-drawer.js:8784-8808`); a URL only ever arrives by being pasted
   * into the title (`onTitlePaste` above, `watchPastedLinkIn()` restored,
   * unchanged by this batch). `onRemoveSource` keeps the write
   * `onAttachSource` used to make — the same `/update` endpoint — aimed at
   * `null` rather than `''`: both fold to the same stored value
   * (`TaskRequest::prepareForValidation()`, `app/Http/Requests/TaskRequest.
   * php:72-81`), but `null` is the literal shape this batch's contract
   * specifies for the write.
   */
  const onRemoveSource = (): void => {
    void post(`/items/${task.id}/update`, { source_url: null }).then(reaskOrFlash);
  };

  /* ── completion / approval ──────────────────────────────────────────── */

  const isApproval = task.type === 'approval';

  const onToggleComplete = (): void => {
    const endpoint = task.completed_at !== null ? 'reopen' : 'complete';

    void post(`/items/${task.id}/${endpoint}`, {}).then((result) => {
      // ⚠️ ONLY ON THE COMPLETE, AND BEFORE THE RE-ASK BELOW — `reaskOrFlash`
      // already reloads this drawer on an `'ok'` answer; the toast's own
      // `reload` (fired later, if "Complete them" is pressed) is a second,
      // independent re-ask, not a duplicate of this one. This drawer write
      // never goes through `completeToggle.ts`'s `flip()` — it POSTs
      // directly — so there is no second offer to guard against here.
      if (endpoint === 'complete' && result.kind === 'ok' && Array.isArray(result.body.openSubtaskIds)) {
        const ids = result.body.openSubtaskIds as Array<number | string>;

        // ⚠️ RE-ASKS THIS DRAWER **AND** REDRAWS THE VIEW BEHIND IT. `reask`
        // alone left the list/board/Home row behind this panel still drawing
        // the children as open once "Complete them" landed — this drawer is
        // not that surface and cannot patch its rows itself, the same reason
        // `refreshViewBehind()` above reaches for `TasksViewRefresh` rather
        // than `reask()`. `redrawOrReload()`, not `refresh()`: the same floor
        // `completeToggle.ts`'s identical `reload` callback and `menu/row.ts`
        // fall to, since a bulk completion just like theirs just landed.
        if (ids.length > 0) {
          offerCompleteChildren(ids.map(Number), () => {
            reask();
            (window as unknown as { TasksViewRefresh?: { redrawOrReload?(): void } })
              .TasksViewRefresh?.redrawOrReload?.();
          });
        }
      }

      reaskOrFlash(result);
    });
  };

  const onDecideApproval = (value: string): void => {
    void post(`/items/${task.id}/approve`, { outcome: value }).then(reaskOrFlash);
  };

  /* ── priority / kind ────────────────────────────────────────────────── */

  /**
   * What this screen last agreed with the server the priority holds —
   * `task-drawer.js`'s own `baseFor('priority')`, seeded from the prop and
   * moved on by one on every successful save, exactly as `titleBase` above.
   *
   * ⚠️ `null` SURVIVES AS `null`, never as `''`. `baseFor()` sends
   * `String(was)` for a value and a literal `null` for an empty one — the
   * claim "the field was empty", which `App\Services\EditBase` reads as a
   * different thing from the claim that it held the empty string.
   */
  const priorityBase = useRef<string | null>(task.priority);

  useEffect(() => {
    priorityBase.current = task.priority;
  }, [task.priority]);

  /**
   * ⚠️ HELD LIKE THE TITLE AND THE DESCRIPTION, because the vanilla holds it:
   * `watchField('tasks-drawer-priority', 'priority')` (`task-drawer.js:9275`)
   * reaches the same `saveField()` the other two do, with no `extra`, so it
   * takes the same `base` and the same `HELD_IF_OFFLINE` header. Without them
   * this write was the one third of that trio that simply FAILED with no
   * network — `offline-commands.js`'s `task.update` is header-gated (`OPT_IN`),
   * so a call that does not ask is never queued — and, online, overwrote a
   * priority a colleague had moved in the meantime instead of being refused.
   *
   * ⚠️ NOTHING TO RESTORE ON A REFUSAL, unlike the title's own uncontrolled
   * box. `Choice` draws its dot from `props.value` alone (no internal state),
   * and that value is `task.priority` — which a refused save leaves exactly
   * where it was.
   */
  const onChangePriority = (value: string): void => {
    void post(
      `/items/${task.id}/update`,
      { priority: value, base: { priority: priorityBase.current } },
      HELD_IF_OFFLINE
    ).then((result) => {
      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      // ⚠️ ROUND 5 — LOST BEHAVIOUR 1. ABOVE THE BRANCH, same rule as the title
      // and the description: the base a queued write moves to is the value the
      // NEXT edit is honestly based on (`task-drawer.js:8580-8593`).
      priorityBase.current = value;

      if (result.kind === 'queued') {
        // ⚠️ AND NO `reask()`. `Choice` draws its dot from `props.value`, so a
        // re-ask here would repaint the dot from a server that has not seen the
        // change — the reader's own press visibly undone. See `heldHere`.
        heldHere(task.id);

        return;
      }

      reask();
    });
  };

  const onChangeKind = (value: string): void => {
    void post(`/items/${task.id}/type`, { type: value }).then(reaskOrFlash);
  };

  /* ── where the task can be reached from — `web/menu/row.ts`'s own
     four rows, never gated on `viewer_can_edit` — see `TaskDetailLinksProps`'s
     own docblock. `linkTo()`, `web/menu/row.ts`, ported verbatim. ── */

  const taskOpenLink = (): string => `${window.location.origin}/items/${task.id}/open`;

  const onCopyTaskLink = (): void => {
    void navigator.clipboard
      ?.writeText(taskOpenLink())
      .then(() => flash(t('link_copied'), 'success'))
      .catch(() => {});
  };

  const onOpenFocus = (): void => {
    window.location.assign(`/focus?task=${encodeURIComponent(String(task.id))}`);
  };

  const onOpenNewTab = (): void => {
    window.open(taskOpenLink(), '_blank', 'noopener');
  };

  const onOpenNewWindow = (): void => {
    window.open(taskOpenLink(), '_blank', 'noopener,width=1100,height=900');
  };

  /* ── convert to note / space — `web/menu/row.ts`'s own `convertToNote()`/
     `convertToSpace()`: asked before, not explained after, then a hard
     navigation to whatever the task became (`sendToNote`/`sendToSpace`'s own
     `window.location.href = parsed.url`) — never a `reask()`, because the
     task this container holds is in the bin by the time the answer lands. ── */

  const onConvertToNote = (): void => {
    confirmThen({
      title: t('confirm_note'),
      body: t('confirm_note_body'),
      costs: [t('confirm_note_keeps'), t('confirm_note_loses')],
      confirm: t('confirm_note_go'),
      danger: true,
      icon: 'fa-note-sticky',
      onConfirm: () => {
        void post(`/items/${task.id}/to-note`, {}).then((result) => {
          if (result.kind !== 'ok') {
            flash(result.kind === 'refused' ? (result.error ?? t('save_failed')) : t('save_failed'), 'danger');

            return;
          }

          // Stored, not said — the sentence is read by the NEXT document, the
          // note's own page, not this one. `app/flash.js`'s `set()` did this
          // before Phase 8 seam #2; `chrome/flashStore.ts` does it now.
          flashOnNextPage(t('converted_to_note'), 'success');
          window.location.assign(String(result.body.url));
        });
      },
    });
  };

  const onConvertToSpace = (): void => {
    confirmThen({
      title: t('confirm_space'),
      body: t('confirm_space_body'),
      costs: [t('confirm_space_subtasks'), t('confirm_space_grants'), t('confirm_space_loses')],
      confirm: t('confirm_space_go'),
      danger: true,
      icon: 'fa-layer-group',
      onConfirm: () => {
        void post(`/items/${task.id}/to-space`, {}).then((result) => {
          if (result.kind !== 'ok') {
            flash(result.kind === 'refused' ? (result.error ?? t('save_failed')) : t('save_failed'), 'danger');

            return;
          }

          flashOnNextPage(t('converted_to_space'), 'success');
          window.location.assign(String(result.body.url));
        });
      },
    });
  };

  /* ── "who can see this task" — the eye ─────────────────────────────────
     ⚠️ FIX BATCH V4. `TaskController::accessPanel()` — `GET /items/{id}/
     access`, fetched fresh every time the panel opens (never carried with
     `task`), matching `setAccessOpen()`'s own "asked again every time"
     rule. `readers.length` becomes `access_readers`'s own finished
     sentence — Tier A has no placeholder substitution (`TaskDetailAccessSpace.
     memberCountLabel`'s own docblock). */

  const [access, setAccess] = useState<{ status: 'loading' | 'ready' | 'failed'; spaces: TaskDetailAccessSpace[] }>({
    status: 'loading',
    spaces: [],
  });

  const onOpenAccess = (): void => {
    setAccess({ status: 'loading', spaces: [] });

    void read(`/items/${task.id}/access`).then((result) => {
      if (result.kind !== 'ok') {
        setAccess({ status: 'failed', spaces: [] });

        return;
      }

      const rows = Array.isArray(result.body.spaces)
        ? (result.body.spaces as Array<{
            id: number;
            name: string;
            color?: string | null;
            is_home: boolean;
            readers?: number[];
          }>)
        : [];

      /* ⚠️ THE JOIN LIVES HERE. `accessPanel()` sends `people` as a MAP keyed
         by admin id — its own comment: "Most people can read most spaces, so
         the same twenty names would otherwise travel once per space; the
         browser joins on the id it already has" — and `accessSpaceRow()`
         (`task-drawer.js:3094-3104`) is the browser doing exactly that. Tier
         A takes finished rows, so the container does it before handing them
         over. An id the map does not name is DROPPED, never drawn blank,
         which is that function's own `if (!person) { return; }`. */
      const people =
        typeof result.body.people === 'object' && result.body.people !== null
          ? (result.body.people as Record<string, { id: number; name: string; initials: string; avatar: string | null }>)
          : {};

      setAccess({
        status: 'ready',
        spaces: rows.map((row) => {
          const ids = Array.isArray(row.readers) ? row.readers : [];

          return {
            id: row.id,
            name: row.name,
            color: row.color ?? null,
            isHome: row.is_home,
            memberCountLabel: t('access_readers', { count: ids.length }),
            readerCount: ids.length,
            readers: ids
              .map((id) => people[String(id)])
              .filter((person): person is { id: number; name: string; initials: string; avatar: string | null } =>
                person !== undefined
              ),
          };
        }),
      });
    });
  };

  /* ── acts: duplicate / follow-up / merge / delete ──────────────────── */

  const [deleteOpen, setDeleteOpen] = useState(false);

  /**
   * What deleting THIS task would take — `null` while the read is still in
   * flight or has failed. `known: false` is "unknown is not zero"
   * (`delete-dialog.js`'s own phrase): a preview that could not be read
   * offers BOTH answers with a guess of one sub-task asked about, rather than
   * silently assuming there is nothing to keep.
   */
  const [deleteFacts, setDeleteFacts] = useState<{
    known: boolean;
    asked: number;
    kept: number;
    subtree: number;
  } | null>(null);

  const finishDelete = (result: WriteResult): void => {
    if (result.kind === 'refused') {
      flash(result.error ?? t('save_failed'), 'danger');

      return;
    }

    // ⚠️ REMEMBERED, NOT OFFERED — both ways out of this handler throw the
    // document away (a navigation, right below), so a toast raised here would
    // be drawn for a few milliseconds and lost. See `web/taskUndo.ts`'s own
    // docblock and `web/seams.ts`'s `rememberTaskUndo`.
    rememberTaskUndo(task.id);
    leaveTask();
  };

  const onConfirmDelete = (): void => {
    setDeleteOpen(false);
    void post(`/items/${task.id}/delete`, { subtasks: 'delete' }).then(finishDelete);
  };

  const onKeepSubtasksAndDelete = (): void => {
    setDeleteOpen(false);
    void post(`/items/${task.id}/delete`, { subtasks: 'promote' }).then(finishDelete);
  };

  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergePhase, setMergePhase] = useState<MergePhase>('pick');
  const [mergeState, setMergeState] = useState<string | null>(null);
  const [mergeOptions, setMergeOptions] = useState<MergeOption[]>([]);
  const [mergeSentence, setMergeSentence] = useState<string | null>(null);
  const [mergeMoves, setMergeMoves] = useState<string[]>([]);
  const [mergeAbsorbedId, setMergeAbsorbedId] = useState<number | null>(null);
  const [mergeBusy, setMergeBusy] = useState(false);
  const mergeQueryTimer = useRef<number | null>(null);

  const onActs = (key: string): void => {
    if (key === 'duplicate') {
      void post(`/items/${task.id}/duplicate`, {}).then((result) => {
        if (result.kind !== 'ok') {
          flash(result.kind === 'refused' ? result.error ?? t('save_failed') : t('save_failed'), 'danger');

          return;
        }

        onOpenTask(Number(result.body.task_id));
      });

      return;
    }

    if (key === 'follow_up') {
      void post(`/items/${task.id}/follow-up`, {}).then((result) => {
        if (result.kind !== 'ok') {
          flash(result.kind === 'refused' ? result.error ?? t('save_failed') : t('save_failed'), 'danger');

          return;
        }

        onOpenTask(Number(result.body.task_id));
      });

      return;
    }

    if (key === 'merge') {
      setMergePhase('pick');
      setMergeState(null);
      setMergeOptions([]);
      setMergeSentence(null);
      setMergeMoves([]);
      setMergeAbsorbedId(null);
      setMergeOpen(true);

      return;
    }

    if (key === 'delete') {
      setDeleteFacts(null);

      // ⚠️ FIXER ROUND — DEFECT 1. THE MODAL OPENS ONLY ONCE THE PREVIEW
      // ANSWERS, never in the same tick as the request — `delete-dialog.js:120-
      // 127`'s own shape: `preview(taskId).then(function (facts) { … return new
      // Promise(function (resolve) { … show it here … }); });`. Opening first
      // and filling `deleteFacts` in afterwards left a window where
      // `deleteFacts` was `null`, `deleteHasSubtasks` read false, and
      // `DeleteTaskDialog` drew the plain two-button shape with no "Keep
      // them" — a press in that window posted `{subtasks:'delete'}` and took
      // every sub-task with it, the choice never having been offered at all.
      void read(`/items/${task.id}/delete-preview`).then((result) => {
        if (result.kind !== 'ok') {
          setDeleteFacts({ known: false, asked: 1, kept: 0, subtree: 0 });
          setDeleteOpen(true);

          return;
        }

        const body = result.body as { asked?: number; kept?: number; subtree?: number };

        setDeleteFacts({
          known: true,
          asked: Number(body.asked ?? 0),
          kept: Number(body.kept ?? 0),
          subtree: Number(body.subtree ?? 0),
        });
        setDeleteOpen(true);
      });
    }
  };

  const onMergeQueryChange = (query: string): void => {
    if (mergeQueryTimer.current !== null) window.clearTimeout(mergeQueryTimer.current);

    const trimmed = query.trim();

    if (trimmed === '') {
      setMergeOptions([]);
      setMergeState(null);

      return;
    }

    setMergeState(t('loading'));

    mergeQueryTimer.current = window.setTimeout(() => {
      void read(`/items/${task.id}/merge-options?q=${encodeURIComponent(trimmed)}`).then((result) => {
        if (result.kind !== 'ok') {
          setMergeState(t('merge_no_match'));

          return;
        }

        const options = Array.isArray(result.body.options) ? (result.body.options as unknown as MergeOption[]) : [];

        setMergeOptions(options);
        setMergeState(options.length === 0 ? t('merge_no_match') : null);
      });
    }, 200);
  };

  const onPickMerge = (option: MergeOption): void => {
    setMergeAbsorbedId(option.id);
    setMergePhase('confirm');
    setMergeSentence(null);
    setMergeMoves([]);
    setMergeBusy(true);

    void read(`/items/${task.id}/merge-preview?from=${option.id}`).then((result) => {
      setMergeBusy(false);

      if (result.kind !== 'ok') {
        flash(result.kind === 'refused' ? result.error ?? t('merge_failed') : t('merge_failed'), 'danger');
        setMergeOpen(false);

        return;
      }

      const moved = (result.body.moved ?? {}) as Record<string, unknown>;
      const lines = mergeMoveLines(moved, t, tChoice);

      setMergeSentence(
        t('merge_sentence', { absorbed: String(result.body.absorbed ?? ''), survivor: String(result.body.survivor ?? '') })
      );
      setMergeMoves(lines.length === 0 ? [t('merge_nothing_moves')] : lines);
    });
  };

  const onConfirmMerge = (): void => {
    if (mergeAbsorbedId === null) return;

    setMergeBusy(true);

    void post(`/items/${task.id}/merge`, { from_task_id: mergeAbsorbedId }).then((result) => {
      setMergeBusy(false);
      setMergeOpen(false);

      if (result.kind === 'refused') {
        flash(result.error ?? t('merge_failed'), 'danger');

        return;
      }

      flash(t('saved'), 'success');
      reask(['task', 'available_labels', 'timeline', 'timeline_limit', 'timeline_more']);
    });
  };

  /* ── time tracking ──────────────────────────────────────────────────── */

  /**
   * ⚠️ FIXER ROUND — DEFECT 4, all six losses. `task-drawer.js:8338`'s own
   * `renderTimer()` is the reference for every branch below; each fix names
   * the exact line it restores.
   */
  const run =
    task.time_run !== null && typeof task.time_run === 'object'
      ? (task.time_run as {
          task_id?: number;
          started_at?: string;
          elapsed_seconds?: number;
          paused?: boolean;
          unattended?: boolean;
          proposed_minutes?: number | null;
        })
      : null;
  const runningHere = run !== null && Number(run.task_id) === task.id;

  // ⚠️ THE ONE `setInterval` FOR THE WHOLE PANEL, HERE AND NOT IN
  // `TaskDetailView` — `RunChip.tsx`'s own rule: "the arithmetic … belongs
  // to the Tier B host."
  //
  // ⚠️ FIXER ROUND — DEFECT 5. TICKS FOR ANY RUN, NOT ONLY ONE HERE.
  // `renderTimer()` (`task-drawer.js:8386-8387`) calls `paintClock()` and
  // starts its `setInterval` right after `if (!timerRun) { return; }` —
  // there is no SECOND gate on `here` anywhere below that. A run on another
  // task is exactly as live a clock as one here; gating the interval on
  // `runningHere` left it showing no time at all and never advancing.
  const [nowMs, setNowMs] = useState(() => Date.now());
  // When this payload's `elapsed_seconds` was true — `runSeconds()` counts on from here.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const runReadAt = useMemo(() => Date.now(), [task.time_run]);
  const runClock = run === null ? '' : clockText(runSeconds({ startedAt: run.started_at ?? '', elapsedSeconds: run.elapsed_seconds, paused: run.paused }, runReadAt, nowMs));

  useEffect(() => {
    if (run === null) return undefined;

    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);

    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.task_id, run?.started_at]);

  const timeRun: TaskDetailTimeRun =
    run === null
      ? { kind: 'none' }
      : runningHere
        ? {
            kind: 'here',
            clockText: runClock,
            unattended: run.unattended === true,
            proposedMinutes:
              run.proposed_minutes === undefined || run.proposed_minutes === null ? null : Number(run.proposed_minutes),
            startedOnDate: startDayOf(run.started_at ?? '', today),
          }
        : {
            // ⚠️ FIXER ROUND — DEFECT 5. `renderTimer()` draws the SAME clock
            // and the SAME `unattended` note for a run elsewhere as for one
            // here (`:8377-8384`) — only `stopButton.hidden = !here` and the
            // "where" caption tell the two apart. `proposedMinutes`/
            // `startedOnDate` stay off this variant: neither is ever read
            // for an elsewhere run — Stop is not drawn for it at all.
            kind: 'elsewhere',
            clockText: runClock,
            unattended: run.unattended === true,
          };

  const onStartTimer = (): void => {
    void post(`/items/${task.id}/timer/start`, {}).then(reaskOrFlash);
  };

  /**
   * ⚠️ ROUND 5 — LOST BEHAVIOUR 6. `offerTimeBlock()` (`task-drawer.js:9372`),
   * ported: a clock stopped inside a stretch the reader had set aside for this
   * task, and the offer to tick that stretch off. `TaskController::stopTimer()`
   * has gone on computing and sending `time_block` (`:3749-3757`) and
   * `time_block_stop_confirm`/`_body`/`_mark_done` have gone on existing in all
   * three locales; nothing in React read any of it.
   *
   * ⚠️ AFTER THE PANEL HAS BEEN PUT RIGHT, NEVER INSTEAD OF IT — the vanilla's
   * own first rule (`:9320-9333`): *"The minutes are filed and the clock is
   * gone whatever the reader answers next; hanging that on a dialog would leave
   * the run drawn as still running behind the question."* Both call sites above
   * therefore `reaskOrFlash(result)` FIRST and offer second.
   *
   * ⚠️ AND IT IS GATED ON THE KEY BEING IN THE ANSWER, NOT ON WHICH ENDPOINT
   * WAS POSTED TO — the vanilla's own second rule: *"A hand-typed entry is not
   * a run stopping inside anything, so `/items/{id}/time` never answers with a
   * block — asking the answer is one rule, where asking which endpoint was
   * posted to would be the same rule written twice and free to drift from the
   * server's."* So this is called from BOTH writes and reads `time_block`.
   *
   * ⚠️ AN ABSENT KEY IS THE COMMON CASE AND MEANS NOTHING HAPPENS. Most stops
   * are not inside a planned block, and `blockToOffer()` is young-table guarded
   * so an un-migrated instance answers the same way — its own words: the offer
   * degrades to silence rather than costing the reader the 200 that says their
   * afternoon was recorded.
   *
   * ⚠️ AND A REFUSED WRITE OFFERS NOTHING. `result.body` only exists on `'ok'`
   * (`web/write.ts`'s union), which is also exactly right: a stop the server
   * would not perform has no block to tick off.
   *
   * ⚠️ `:label` IS SUBSTITUTED HERE, NOT HANDED TO `t()` AS A PARAM — the
   * vanilla's own reason (`:9382-9389`) holds unchanged in React: a heading
   * reading "Mark the :label time block done?" is a worse failure than an
   * untranslated one, and `t()` here has no fallback at all.
   */
  const offerTimeBlock = (result: WriteResult): void => {
    if (result.kind !== 'ok') return;

    const block = result.body.time_block as { id?: unknown; label?: unknown } | null | undefined;

    if (block === null || typeof block !== 'object') return;

    const blockId = Number(block.id);

    if (!Number.isInteger(blockId) || blockId <= 0) return;

    confirmThen({
      title: t('time_block_stop_confirm').replace(':label', String(block.label ?? '')),
      body: t('time_block_stop_body'),
      confirm: t('time_block_mark_done'),
      cancel: t('confirm_cancel'),
      icon: 'fa-circle-check',
      onConfirm: () => {
        void post(`/blocks/${blockId}/complete`, { done: true }).then((tick) => {
          if (tick.kind === 'refused') {
            // ⚠️ SAID OUT LOUD, AND NOTHING IS UNDONE — the vanilla's own
            // `.catch` (`:9428-9432`): the reader answered yes and is entitled
            // to know the tick did not land; the entry stands, which is the
            // half that matters.
            flash(tick.error ?? t('save_failed'), 'danger');

            return;
          }

          // ⚠️ THE VIEW BEHIND, NOT THE PANEL — `task-drawer.js:9398-9408`:
          // *"The drawer draws no blocks at all, so its own reload would
          // repaint nothing that changed — the ticked chip is on the day
          // agenda or the planner this drawer opened over, and only the
          // server draws that."* That is still true of this panel, and the
          // re-ask it already made for the ENTRY (above) is the only one this
          // task's own facts need.
          refreshViewBehind();
        });
      },
    });
  };

  // ⚠️ FIXER ROUND — LOSS 6. `window.prompt()` is gone: Stop no longer posts
  // anything by itself — `TaskDetailView`'s own `TimeSection` seeds the
  // manual-log form (amount, date) and switches it into "stopping" mode; the
  // SAME form's own submit calls `onStopTimer` below, mirroring
  // `task-drawer.js:9320-9394`'s one shared form.
  //
  // ⚠️ FIXER ROUND — DEFECT 7. NO `HELD_IF_OFFLINE` HERE, UNLIKE THE THREE
  // WRITES ABOVE. That header only earns anything where `offline-
  // commands.js`'s own `COMMANDS` list matches the path — its eleven
  // entries (`:94-312`) cover `/items/\d+/update`, `/move`, `/delete` and a
  // handful more, but no `/timer/*` route at all, so an outbox that saw this
  // header on `/timer/stop` would still refuse to queue it: `held` is a
  // property of the COMMAND, not of a header a caller can assert into
  // existence. Sending it here was a claim of an offline guarantee this
  // write does not have — removed rather than wired, since making it real
  // means adding `task.timer_stop` (or folding it into an existing one) to
  // `TaskCommandRegistry::COMMANDS`, `offline-commands.js`'s own list, AND
  // the phone's own handler for it — none of which is `Task.tsx`'s file to
  // change. See the report.
  const onStopTimer = (minutes: number, note: string, entryDate: string): void => {
    // `started_at` names the run being stopped — `stopTimer()`'s own contract, so a
    // run restarted elsewhere since this read is refused rather than filed here.
    void post('/timer/stop', {
      minutes,
      entry_date: entryDate,
      note: note === '' ? null : note,
      ...(run?.started_at ? { started_at: run.started_at } : {}),
    }).then((result) => {
      reaskOrFlash(result);
      offerTimeBlock(result);
    });
  };

  const onDiscardTimer = (): void => {
    confirmThen({
      title: t('timer_discard'),
      body: t('timer_discard_sure'),
      confirm: t('timer_discard'),
      cancel: t('confirm_cancel'),
      icon: 'fa-trash',
      danger: true,
      onConfirm: () => {
        void post('/timer/discard', {}).then(reaskOrFlash);
      },
    });
  };

  const onDeleteTimeEntry = (id: number): void => {
    void post(`/time/${id}/delete`, {}).then(reaskOrFlash);
  };

  // ⚠️ FIXER ROUND — LOSS 5. `entryDate` is now what the reader chose in the
  // (restored) date field, never a hardcoded `today` — see `TimeSection`'s
  // own date input, seeded from `today` for a fresh entry and from the run's
  // own start day when Stop seeded it.
  const onLogTime = (minutes: number, note: string, entryDate: string): void => {
    void post(`/items/${task.id}/time`, { minutes, entry_date: entryDate, note: note === '' ? null : note }).then(
      (result) => {
        reaskOrFlash(result);
        // ⚠️ CALLED ON BOTH BRANCHES — see `offerTimeBlock`'s own docblock on
        // why the gate is the KEY and not which endpoint was posted to.
        offerTimeBlock(result);
      }
    );
  };

  /* ── comments + activity ───────────────────────────────────────────── */

  /**
   * One feed, oldest first: the newest sits next to the composer. The filter
   * starts at what this reader last chose (`history_filter`) and each choice
   * is saved; a failed save keeps the choice on screen.
   */
  const [newestFirst, setNewestFirst] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'comments'>(data.history_filter ?? 'all');

  const [commentBusy, setCommentBusy] = useState(false);
  /**
   * ⚠️ FIX BATCH V3 — THE ADD-REACTION GRID'S OWN VOCABULARY, RE-READ ONCE
   * THE VANILLA MODULE HAS LOADED — `drawerHost.ts`'s `useReactionPalette()`. Seeded
   * synchronously (already non-empty on a re-render — a second comment
   * posted, a tab switch — once the module has settled once); the effect
   * below covers the FIRST render, where `richEditor()` may still answer
   * `undefined` while `web/rich/editor.ts`'s own dynamic `import()` is in
   * flight.
   */
  const reactionPalette = useReactionPalette(loadRichEditor, richEditor);

  /**
   * ⚠️ FIX BATCH V1 — WHETHER THE BOX HOLDS ANY TEXT, NOT THE TEXT ITSELF.
   * The composer is the product's own rich editor now, an uncontrolled DOM
   * island `TaskRichBox` owns (see that file's own docblock) — there is no
   * React string to hold a draft in any more, and `task-drawer.js:9300`'s
   * own `syncCommentPost()` reads the identical boolean off the box's native
   * `input` event to show or hide the Post button. The box's CURRENT value
   * is read straight off its hidden field at post time instead — see
   * `onPostComment`.
   */
  /**
   * ⚠️ THE PANEL FRAME HOISTS ITS ANCHORED PICKERS, THE PAGE DOES NOT — see
   * `TaskDetailViewProps.hoistPanel` and `HoistedPanel`'s own docblock.
   * `.piju-task-panel-scroll` is a scroll container and clips what runs past it;
   * in `centre` the sheet is only as tall as its content under a 90vh cap, so
   * a schedule panel opened low in the column was cut mid-calendar. `/t/{id}`
   * has no such box — the page scrolls as a page — and gets the in-flow draw
   * it has always had.
   *
   * ⚠️ ONE FUNCTION, MEMOISED, FOR ALL THREE PICKERS. It is passed as a prop
   * into three prop bags this file rebuilds on every render; an inline arrow
   * would be a new identity each time, remounting the portal — and a portal
   * that remounts loses the panel's own measured position for a frame.
   */
  const hoistPanel = useMemo(
    () => (frame === 'panel' ? (node: React.ReactNode) => <HoistedPanel>{node}</HoistedPanel> : undefined),
    [frame]
  );

  /**
   * ⚠️ THE DELETE AND MERGE DIALOGS ARE HOISTED IN EVERY FRAME, unlike the
   * pickers above — see `TaskDetailViewProps.hoistDialog` and
   * `TaskDialogHost`'s own docblock. Tier A's scrim covers `TaskDetailView`'s
   * own root and nothing else, which inside the panel is the scroller's
   * content: the reader saw *"the delete modal adds an inner overlay"*, a
   * second dim sheet over the drawer's body with the page behind it bright.
   * `/t/{id}` has the milder half of the same fault — the scrim covers the
   * column, so a reader who pressed Delete from a row twenty sections down
   * had to scroll to find what they were being asked — and the vanilla
   * answers both the same way, with one UIkit modal over the window
   * (`delete-dialog.js`'s own top docblock: ONE DIALOG FOR EVERY SURFACE
   * THAT DELETES A TASK). So there is no `frame` test here.
   *
   * ⚠️ ONE DISMISSAL FOR BOTH, because the backdrop and Escape cannot see
   * which of the two is up. Closing the one that is already closed is a
   * no-op; the dialogs' own Cancel buttons still carry their own `onCancel`
   * unchanged.
   */
  const onDismissDialog = useCallback((): void => {
    setDeleteOpen(false);
    setMergeOpen(false);
  }, []);

  const hoistDialog = useMemo(
    () => (node: React.ReactNode) => <TaskDialogHost onDismiss={onDismissDialog}>{node}</TaskDialogHost>,
    [onDismissDialog]
  );

  /* ── a colleague's write, arriving while this panel is open ─────────── */

  /**
   * ⚠️ ROUND 5 FIXER — FINDING 2. THE ONE LINE THAT MAKES EVERYTHING BELOW
   * REACHABLE ON A PAGE THAT ADOPTS NOTHING. Without it `live.js` never joins
   * the space's channel on `/t/{task}`, `/search`, `/files`, `/notes`,
   * `/activity`, `/habits`, `/stats` or `/focus`, so neither the
   * `tasks:space-changed` listener below nor the typing notice under it has a
   * message to answer, in either direction. The whole of the reasoning — why it
   * is this file and not `TaskPanelHost`, why it stands down on Home, `/mine`
   * and `/plan`, and why its reask rejects rather than resolving — is
   * `openTheSocketDoor()`'s own docblock above.
   *
   * ⚠️ `[]`, AND THAT IS THE POINT RATHER THAN A TIDINESS. The door is opened
   * once per mounted surface and closed when it unmounts; re-running it on a
   * task change would withdraw and re-register a claim `live.js` reads at
   * moments this component does not choose.
   */
  useEffect(() => openTheSocketDoor(), []);

  /**
   * ⚠️ ROUND 5 — LOST BEHAVIOUR 7. THE OPEN PANEL LISTENED FOR NOTHING.
   * Verified in a browser with two contexts open: a colleague's edit reached
   * this document as `tasks:space-changed {space_id, task_id, by}` and the
   * panel did not move — including when the task changed was the one the panel
   * was showing, whose title field simply stayed wrong. `task-drawer.js:12220`
   * is the listener this replaces; `liveConcerns()` (`:11922`), `liveBusy()`
   * (`:11944`) and `scheduleLivePull()` (`:11993`) are the three functions
   * behind it, ported below with their own numbers.
   *
   * ⚠️ ONE EVENT, AND REFUSING THE OTHER THREE IS LOAD-BEARING.
   * `web/app/home/useLive.ts` and `web/app/mine/useMineLive.ts` listen for four
   * — `tasks:task-updated`, `tasks:date-changed`, `tasks:task-created`,
   * `tasks:space-changed`. This panel may listen for the LAST ONE ONLY:
   * `TaskPanelHost.load()` DISPATCHES `tasks:task-updated` on every landed
   * fetch (its own docblock: *"opening a task nobody has changed writes back
   * what is already there"*), so a panel answering that event with `reask()`
   * would re-fetch, dispatch, re-fetch, without bound. The other two are this
   * document's own local writes, which this screen either made itself and has
   * already re-asked for, or which are about a different task. The vanilla
   * registers for exactly one event too.
   *
   * ⚠️ A TRAILING 500 ms, WHERE BOTH LIST HOOKS ARE FIRST-EVENT-WINS AT 120 ms
   * — A DELIBERATE DIVERGENCE, NOT DRIFT. Their number is a LIST's: first-wins
   * bounds the wait however many events one write raises, and a second ask
   * costs a list no more than the first. `scheduleLivePull()` is the PANEL's
   * own shape and is trailing (`if (liveTimer) clearTimeout(liveTimer)`), at
   * its own `LIVE_SETTLE_MS` — because what a burst produces here is one open
   * panel repainting three times under somebody reading it. The cost is real
   * and is named in this round's proposal: under a message every 400 ms this
   * never settles, and `live.js`'s own settle and burst ceiling upstream are
   * what bound that. Not folded into a third shared hook: the two that exist
   * are deliberately not shared with each other (`useMineLive.ts`'s own
   * opening docblock), and a third with different numbers, a different event
   * and the opposite debounce direction would be a fourth thing pretending to
   * be a fifth.
   *
   * ⚠️ AND IT ANSWERS IN BOTH FRAMES, WHERE THE VANILLA GAVE IT TO THE DRAWER
   * ALONE (`syncsWithView()` is false on the Blade task page) — WHICH IT DID
   * NOT UNTIL THE DOOR ABOVE WAS OPENED. As first shipped this paragraph was
   * false of the page frame and of six other screens: `live.js` had joined no
   * channel there, so `tasks:space-changed` never arrived and this listener
   * answered nothing at all. `openTheSocketDoor()` a few lines up is what makes
   * the claim true; read its docblock for what was wrong and how far the repair
   * deliberately goes. Not reproduced, and this is the one place this round
   * knowingly goes past a straight port:
   * that page had no live mechanism AT ALL — its silence is an absence, not a
   * decision — while the page frame here is this very component with the same
   * staleness, and `refresh` is quiet in both (`preserveState`/`preserveScroll`/
   * `preserveUrl` there, a re-fetch here). Raised as a discrepancy in the
   * report rather than buried behind a `frame === 'panel'` branch written to
   * reproduce a gap.
   */
  const livePull = useRef<number | null>(null);

  /**
   * ⚠️ THE FACTS RIDE IN A REF SO THE LISTENER IS BOUND ONCE — `useLive.ts`'s
   * own `latest` idiom, and here it is not merely tidy: the pending timer lives
   * ACROSS exactly the renders these facts change on (a popover opening, a
   * re-ask landing), and an effect that re-bound on any of them would run its
   * own cleanup and CLEAR a pull already waiting — turning "somebody opened a
   * picker while we waited" into "the colleague's change is never asked for",
   * which is the opposite of the retry this feature is built on.
   */
  const liveFacts = useRef({
    concerns: (_spaceId: number): boolean => false,
    busy: (): boolean => false,
    reask: (): void => undefined,
    ownRoomStore: (_taskId: number): boolean => false,
  });

  liveFacts.current = {
    /**
     * Whether a message about this space is about the task on screen —
     * `task-drawer.js:11922`.
     *
     * ⚠️ THE SPACE, NOT THE TASK ID, AND THAT IS DELIBERATE. That function's
     * own words: *"TaskLiveBroadcaster collects one message per SPACE per unit
     * of work and the last task touched wins it, so a change to THIS task made
     * in the same request as a change to another would arrive naming the other
     * one. Matching on the space over-asks — a colleague working a different
     * card on the same list costs this panel one GET — and matching on the id
     * would silently miss the case the feature is for."* It is also why the
     * verified "the panel's OWN task changed and nothing happened" case is
     * fixed here as an instance of the general rule, rather than by an id match
     * that would then miss siblings.
     *
     * ⚠️ AND EVERY BOARD THE TASK IS ON. A card shared between two teams is
     * edited from either; `task.spaces` is the list the server already sends
     * for the Boards block, filtered to what this reader may see, so nothing
     * here learns of a board they cannot open.
     */
    concerns: (spaceId: number): boolean => {
      if (spaceId === 0) return false;

      if (task.space !== null && Number(task.space.id) === spaceId) return true;

      return task.spaces.some((board) => Number(board.id) === spaceId);
    },

    /**
     * Whether repainting now would take something away from the reader —
     * `task-drawer.js:11944`, and the one hard constraint this feature has.
     *
     * ⚠️ FOCUS INSIDE THE PANEL IS THE WHOLE OF THE VANILLA'S RULE, and it is
     * checked against the panel rather than the page: *"a colleague's edit must
     * not repaint the box this reader is typing in, but focus in the board
     * BEHIND the drawer is not this panel's business."* `subtaskListBox` is the
     * nearest node this file owns to ask that of — the same ref the sub-task
     * drag is armed from, and for the same reason (the page frame and the panel
     * frame can both be mounted at once).
     *
     * ⚠️ AND THE POPOVERS, which the vanilla names one by one (its schedule
     * panel, which *"holds a draft that survives a reload on purpose"*, and its
     * label picker). React already has one flag for all of them — the
     * `onPopoverOpenChange` door `TaskDetailView` reports through — so those two
     * named cases and every other picker on this screen are covered by it.
     *
     * ⚠️ AND A TITLE TYPED BUT NOT YET FLUSHED — THIS PORT'S OWN ADDITION, with
     * no vanilla counterpart because the vanilla has no base ref for a repaint
     * to move. The box is uncontrolled, so a re-ask cannot overwrite what is on
     * screen; but the effect on `task.title` would move `titleBase` to the
     * colleague's value while this reader's edit is still pending, and the very
     * next save would then claim to be based on a value the reader never saw —
     * silently defeating `App\Services\EditBase`'s conflict check, which is the
     * one thing live editing most needs working.
     *
     * Nothing is dropped: a deferred pull is RETRIED, so the words arrive the
     * moment the reader stops.
     */
    busy: (): boolean => {
      if (popoverOpen) return true;

      if (titlePending.current !== null) return true;

      const focused = document.activeElement;
      const root = subtaskListBox.current;

      if (focused === null || root === null || focused === document.body || !root.contains(focused)) return false;

      const tag = focused.tagName.toLowerCase();

      return tag === 'input' || tag === 'textarea' || tag === 'select' || (focused as HTMLElement).isContentEditable;
    },

    reask: (): void => reask(),

    /**
     * A live room's description store of THIS task while its box is bound (collab plan §5.6 item
     * 1): nothing in it is news, since the room is the text and the store changed no other field.
     * Every other event still reasks, a Focus tick or an MCP edit of another field included.
     */
    ownRoomStore: (taskId: number): boolean => descriptionRoom.current && taskId === task.id,
  };

  useEffect(() => {
    /**
     * ⚠️ THE SPACE IS CARRIED WITH THE TIMER, AND THE QUESTION IS ASKED AGAIN
     * WHEN IT FIRES — `task-drawer.js:11990`'s own fix: *"The reader can open a
     * different task inside the delay … and the pull then landed on whatever
     * had replaced it, writing 'Updated by a colleague' over a task nobody had
     * touched."*
     */
    function pull(delay: number, spaceId: number): void {
      if (livePull.current !== null) window.clearTimeout(livePull.current);

      livePull.current = window.setTimeout(() => {
        livePull.current = null;

        if (!liveFacts.current.concerns(spaceId)) return;

        if (liveFacts.current.busy()) {
          pull(LIVE_RETRY_MS, spaceId);

          return;
        }

        // ⚠️ QUIET, AND THAT IS WHAT `reask()` ALREADY IS IN BOTH FRAMES —
        // `task-drawer.js:12021`: *"Blanking the panel behind a spinner because
        // somebody else typed would lose this reader's scroll position and
        // their place in a comment thread, on a change that is not theirs."*
        liveFacts.current.reask();

        // ⚠️ SAID AT ALL BECAUSE THE ALTERNATIVE IS PROSE CHANGING UNDER
        // SOMEBODY WITH NOTHING TO EXPLAIN IT — *"a reader who thinks they
        // misread the sentence rather than that a colleague rewrote it"*
        // (`task-drawer.js:12030`).
        //
        // ⚠️ SAID ON THE ASK RATHER THAN ON THE LANDING, AND THAT IS A
        // DISCLOSED DIVERGENCE. The vanilla could write
        // `reload({quiet:true}).then(landed => …)` and hold its tongue on a
        // refusal; `TaskSurfaceProps.refresh` is fire-and-forget in BOTH frames
        // (neither `router.visit` nor `TaskPanelHost.load()` hands a promise
        // back), so "landed" is not knowable from here without widening that
        // prop — a change to `screens/App/Task.tsx`, which is not this unit's
        // file. A refused re-fetch flashes its own `save_failed` from
        // `TaskPanelHost.load()` a moment later, so the failure case is a toast
        // contradicted rather than a silent lie. `live_refresh_failed`
        // therefore stays unread; a second channel for it is not invented here.
        flash(t('live_updated'), 'success');
      }, delay);
    }

    const onSpaceChanged = (event: Event): void => {
      const detail = (event as CustomEvent<{ space_id?: number | string; task_id?: number | string | null; live_doc?: boolean }>).detail ?? {};
      const spaceId = Number(detail.space_id) || 0;

      if (detail.live_doc === true && liveFacts.current.ownRoomStore(Number(detail.task_id))) return;

      // ⚠️ ASKED BEFORE THE TIMER IS ARMED **AND** AGAIN WHEN IT FIRES — the
      // vanilla asks in both places, for the reason `pull()` gives above.
      if (!liveFacts.current.concerns(spaceId)) return;

      pull(LIVE_SETTLE_MS, spaceId);
    };

    document.addEventListener('tasks:space-changed', onSpaceChanged);

    return () => {
      document.removeEventListener('tasks:space-changed', onSpaceChanged);

      // ⚠️ AND THE PENDING PULL GOES WITH IT — `task-drawer.js:12247-12252`:
      // one left pending *"would fetch a task nobody is looking at and write
      // 'Updated by a colleague' into a status line behind a closed drawer,
      // ready to be read as a remark about whatever opens next."*
      if (livePull.current !== null) {
        window.clearTimeout(livePull.current);
        livePull.current = null;
      }
    };
  }, []);

  /* ── "X is writing…", under the comment box ─────────────────────────── */

  /**
   * ⚠️ ROUND 5 — LOST BEHAVIOUR 4. DEAD END TO END, AND UNDISCLOSED. The only
   * caller of `window.TasksLive.whisper()` in the whole tree was
   * `task-drawer.js:12102`, which sits past that file's `if (!drawer) return`
   * guard at `:866` and has not run since 2026-09-08; nothing in React ever
   * replaced it. Both halves of the seam stayed alive the whole time —
   * `live.js:212` still sends, `live.js:715` still turns the arriving whisper
   * into `tasks:typing` on the document — with no consumer at either end.
   * `task-drawer.js:12044-12218` is the reference this ports; its own numbers,
   * its own order, its own refusals.
   *
   * ⚠️ NOTHING HERE IS STORED, ON EITHER SIDE. A keystroke is a fact about the
   * next few seconds: the panel forgets it on a timer and the server never knew
   * it. There is no event class behind this and no endpoint, only the socket
   * `live.js` already holds.
   */

  /**
   * The people this space's own `assignable` answer says can see it, by id —
   * the ONLY place an arriving whisper's name may come from. See
   * `askForTypingPeople()` below for when it is asked for and why.
   */
  const typingPeople = useRef(new Map<number, string>());

  /** Where the list above has got to, for the OPEN task. See `askForTypingPeople()`. */
  const typingPeopleState = useRef<'idle' | 'loading' | 'done' | 'off'>('idle');

  /**
   * ⚠️ ROUND 5 FIXER — FINDING 6. How many refused answers this task's list has
   * already cost, against `TYPING_PEOPLE_TRIES`. Reset with the state itself
   * when a different task opens, which is the bound the vanilla got for free by
   * asking again on every open.
   */
  const typingPeopleTries = useRef(0);

  /** Whispers that arrived while that list was still in flight, by `kind:id`. */
  const typingPending = useRef(new Map<string, { id: number; kind: Doing; at: number }>());

  /** Which task is open, read at the moment an answer LANDS rather than when it was asked for. */
  const typingOpenTask = useRef(task.id);
  typingOpenTask.current = task.id;

  /** Who is mid-sentence (or editing the description) on the OPEN task right now, by id → display name. */
  const typingNow = useRef<Record<Doing, Map<number, string>>>({ typing: new Map(), editing: new Map() });

  /** One forget-timer per person per kind — `task-drawer.js:12206`'s own shape. */
  const typingTimers = useRef<Record<Doing, Map<number, number>>>({ typing: new Map(), editing: new Map() });

  /** When this reader last told anybody, per kind, so `TYPING_EVERY` can be kept. */
  const typingSaidAt = useRef<Record<Doing, number>>({ typing: 0, editing: 0 });

  /**
   * ⚠️ NAMES, NOT A COUNT. `paintTyping()`'s own rule
   * (`task-drawer.js:12111`): *"2 people are writing" is a sentence nobody can
   * act on; "Marta and Alessandro are writing" tells the reader whether to
   * wait, which is the only decision this line exists to inform.* Already
   * resolved against the space's own people list, already expiry-filtered.
   */
  const [doingNames, setDoingNames] = useState<Record<Doing, string[]>>({ typing: [], editing: [] });

  const typingNames = doingNames.typing;
  const editingNames = doingNames.editing;

  /** `paintTyping()` — the maps, in arrival order, handed down as the props. */
  const paintTyping = (): void => {
    setDoingNames({
      typing: Array.from(typingNow.current.typing.values()),
      editing: Array.from(typingNow.current.editing.values()),
    });
  };

  /**
   * `forgetTyping()` — everybody, now.
   *
   * ⚠️ CALLED ON EVERY OPEN, and in React that means keyed on `task.id` rather
   * than on a remount: the PAGE frame's container instance survives an Inertia
   * visit to a different task (`subtaskAssignOptions`'s own note a few thousand
   * lines up says the same about its cache), so only the panel frame's
   * `key={task.id}` would have done this by itself. The notices are about ONE
   * task, and carrying them to the next one would put a colleague's name under
   * a comment box they are not typing into.
   */
  const forgetTyping = (): void => {
    for (const kind of ['typing', 'editing'] as const) {
      typingTimers.current[kind].forEach((timer) => window.clearTimeout(timer));
      typingTimers.current[kind].clear();
      typingNow.current[kind].clear();
    }
    // The same object where it is already empty, so a mount does not cost
    // a second render for a notice nobody has sent.
    setDoingNames((previous) =>
      previous.typing.length === 0 && previous.editing.length === 0 ? previous : { typing: [], editing: [] }
    );
  };

  /**
   * `rememberTyping()` — one person, mid-sentence, with their own forget-timer.
   *
   * ⚠️ RE-ARMED RATHER THAN STACKED. A repeat from somebody already on the list
   * clears their running timer first, which is what lets a person who is still
   * typing keep their own notice alive — `task-drawer.js:12195`.
   */
  const rememberTyping = (id: number, name: string, kind: Doing = 'typing'): void => {
    const timers = typingTimers.current[kind];
    const running = timers.get(id);

    if (running !== undefined) window.clearTimeout(running);

    typingNow.current[kind].set(id, name);
    timers.set(
      id,
      window.setTimeout(() => {
        timers.delete(id);
        typingNow.current[kind].delete(id);
        paintTyping();
      }, TYPING_GOOD_FOR)
    );

    paintTyping();
  };

  /**
   * The space's own people list — the only place a name may come from.
   *
   * ⚠️ WHY THIS PANEL NEEDS A LIST OF ITS OWN AT ALL. The vanilla called
   * `loadAssignees(task)` on every open for exactly this, and
   * `task-drawer.js:5500-5512` says why in as many words: *"A COMMENTER STILL
   * NEEDS THE PEOPLE LIST, even with every picker on the panel closed to them.
   * It is the only place the typing notice can resolve a name … Without it
   * `assignable` stayed [] for a viewer-with-comment-rights, every arrival was
   * dropped as unknown, and the notice was ONE-WAY for them — their own
   * keystrokes announced to everybody else, nobody else's ever drawn, with
   * nothing on screen or in the console to say why."* React's two existing
   * lists (`pickerOptions`, `subtaskAssignOptions`) are both filled only when a
   * picker OPENS, so in the common case — a reader scrolls to the comment box
   * and writes — both are empty, which is that same one-way notice. Neither is
   * made eager here: that would turn a documented lazy cache for an unrelated
   * feature eager, and would tie this notice to whether somebody happened to
   * open a popover.
   *
   * ⚠️ ASKED FOR ON THE FIRST WHISPER RATHER THAN ON EVERY OPEN, AND THAT IS A
   * DISCLOSED DIVERGENCE FROM THE VANILLA'S SHAPE — not from its behaviour.
   * Nothing is drawn until a whisper arrives; the vanilla waits for one too,
   * and it has no state either. So a list fetched at open buys no earlier
   * notice, only an unconditional GET per task open for a feature that fires
   * rarely. Asked for here on the first arrival instead, with that arrival
   * REPLAYED below the moment the answer lands, the notice is late by one round
   * trip on the first whisper of a panel session and by nothing thereafter,
   * and a reader nobody is writing to pays nothing.
   *
   * ⚠️ THE ONE THING THAT DOES NOT MOVE IS THE CHECK. The name is still looked
   * up in the SERVER's own list and an id that list does not hold is still
   * dropped — see the listener below, which is where that bound is stated.
   * Asking a moment later makes the check later, never weaker.
   *
   * ⚠️ AND IT ASKS ONCE — OR, SINCE ROUND 5's FIXER, AT MOST
   * `TYPING_PEOPLE_TRIES` TIMES. `typingPeopleState` is set before the request
   * goes out (`'off'` where this panel could never have a list at all), so a
   * peer whispering in a loop cannot turn an unknown id into a request per
   * message; that bound is untouched, because a peer cannot make the server
   * refuse. What the retry allowance answers is the other case — a blip on the
   * FIRST whisper of a session used to kill the notice for the rest of it. See
   * the refusal branch below and `TYPING_PEOPLE_TRIES` itself.
   *
   * ⚠️ AND IT LEAVES `?recent=1` OFF, WHICH IS NOT AN OVERSIGHT.
   * `SpaceController::assignable()` (`:1593`) charges two timeline queries for
   * that flag and `openPicker('people')` above is the one reader that draws the
   * shortlist — ROUND 5's lost behaviour 5, restored in this same file. This
   * read wants names and nothing else, so it asks for what the endpoint has
   * always answered.
   *
   * ⚠️ GATED THE WAY THE VANILLA GATES IT — `canComment(task, canEdit)`
   * (`task-drawer.js:43`): an editor or a commenter. A reader who can do
   * neither has no comment box for the notice to sit under.
   */
  const askForTypingPeople = (): void => {
    if (typingPeopleState.current !== 'idle') return;

    const spaceId = task.space?.id;

    if (spaceId === undefined || (!task.viewer_can_edit && !task.viewer_can_comment)) {
      typingPeopleState.current = 'off';

      return;
    }

    typingPeopleState.current = 'loading';

    const askedFor = task.id;

    void read(`/spaces/${spaceId}/assignable`).then((result) => {
      // ⚠️ THE TASK IS ASKED AGAIN WHEN THE ANSWER LANDS — the live pull's own
      // rule a few hundred lines up, for the same reason: the reader can open a
      // different task inside the wait, and this answer is about the old one.
      if (askedFor !== typingOpenTask.current) return;

      /**
       * ⚠️ ROUND 5 FIXER — FINDING 6. THE REFUSAL IS ANSWERED BEFORE THE STATE
       * IS SETTLED, AND IT USED TO BE THE OTHER WAY ROUND. `'done'` was written
       * above this check, so one refused answer — a network blip on the first
       * whisper of a session is the whole of it — left the list empty and the
       * state permanently past `askForTypingPeople()`'s own `!== 'idle'` guard:
       * every later whisper resolved no name, asked again, returned at that
       * guard and stored nothing. The notice was dead for the rest of the
       * panel session, where the vanilla re-asked on every open and recovered.
       *
       * ⚠️ AND THE ARRIVALS ARE LEFT WHERE THEY ARE ON THIS PATH. They were
       * taken and dropped here, which was right while no later answer could
       * ever come; now one can, so they wait for it — bounded by the same
       * `TYPING_GOOD_FOR` the replay below applies, so nothing stale is
       * resurrected by the retry either.
       *
       * ⚠️ AND `'off'` AT THE CEILING, NOT `'idle'` FOR EVER. See
       * `TYPING_PEOPLE_TRIES`: an endpoint that is simply down must not become
       * one request per whisper. `typingPending` IS cleared there, because at
       * that point nothing will ever replay it.
       */
      if (result.kind !== 'ok') {
        typingPeopleTries.current += 1;

        if (typingPeopleTries.current >= TYPING_PEOPLE_TRIES) {
          typingPeopleState.current = 'off';
          typingPending.current.clear();

          return;
        }

        typingPeopleState.current = 'idle';

        return;
      }

      typingPeopleState.current = 'done';

      const waiting = typingPending.current;
      typingPending.current = new Map();

      const users = Array.isArray(result.body.users)
        ? (result.body.users as Array<{ id: number; name: string }>)
        : [];

      const known = new Map<number, string>();

      for (const user of users) known.set(Number(user.id), String(user.name));

      typingPeople.current = known;

      waiting.forEach(({ id, kind, at: arrivedAt }) => {
        // ⚠️ AND A STALE ONE IS NOT RESURRECTED. The claim was about the few
        // seconds around `arrivedAt`; an answer that took longer than one
        // notice is good for has nothing left to say about it.
        if (Date.now() - arrivedAt >= TYPING_GOOD_FOR) return;

        const name = known.get(id);

        if (name === undefined) return;

        rememberTyping(id, name, kind);
      });
    });
  };

  /**
   * The arriving whisper — `task-drawer.js:12161`'s own listener.
   *
   * ⚠️ ON THE DOCUMENT, from `live.js`, for the reason the space-changed
   * listener a few hundred lines up is: one socket and one subscription for the
   * whole page.
   */
  useEffect(() => {
    forgetTyping();

    // ⚠️ AND THE LIST GOES WITH THEM. A task opened on a DIFFERENT board would
    // otherwise resolve a name against the last board's own membership, which
    // is the one thing the `assignable` check exists to make impossible.
    typingPeople.current = new Map();
    typingPeopleState.current = 'idle';
    // ⚠️ ROUND 5 FIXER — FINDING 6, and it belongs here rather than beside the
    // refusal: the allowance is per TASK, the same bound the vanilla had by
    // asking again on every open.
    typingPeopleTries.current = 0;
    typingPending.current.clear();

    const onTyping = (kind: Doing) => (event: Event): void => {
      const detail = (event as CustomEvent<{ task_id?: number | string; by?: number | string }>).detail ?? {};

      /**
       * ⚠️ THE TASK, NOT THE SPACE. The message travels on the SPACE's channel
       * — that is the one everybody reading this task is already on — so a
       * panel showing a different task in the same space has to drop it.
       * `task-drawer.js:12165`.
       */
      if (Number(detail.task_id) !== Number(task.id)) return;

      /**
       * Somebody's own second tab is a different socket and is excluded
       * server-side by `toOthers()`; this is the client-side belt for the case
       * where it is not. `task-drawer.js:12172`.
       */
      if (viewerId !== null && Number(detail.by) === viewerId) return;

      /**
       * ⚠️ THE NAME IS LOOKED UP HERE, NEVER TAKEN OFF THE WIRE, AND THAT IS A
       * SECURITY PROPERTY RATHER THAN A STYLE CHOICE. A whisper is written by
       * another browser and checked by nobody — Reverb authorises only whether
       * the sender may be ON the channel, never what they said (see
       * `config/reverb.php`), which is why `live.js:715` relays NUMBERS ONLY. A
       * name carried in the payload would be an arbitrary string from a
       * stranger's keyboard rendered into this panel.
       *
       * ⚠️ AND AN ID THAT IS NOT IN THE LIST IS DROPPED. That bound is what
       * makes the whole feature safe: the worst a member of this space can do
       * is falsely claim ANOTHER member of the same space is writing.
       */
      const id = Number(detail.by);
      const name = typingPeople.current.get(id);

      if (name === undefined) {
        // Either this panel has no list yet — in which case asking for one is
        // what the first whisper of a session is for, and this arrival waits
        // for it — or it has one and this id is not in it, which is the refusal
        // the paragraph above is about.
        askForTypingPeople();

        if (typingPeopleState.current === 'loading') {
          typingPending.current.set(`${kind}:${id}`, { id, kind, at: Date.now() });
        }

        return;
      }

      rememberTyping(id, name, kind);
    };

    const listeners = (['typing', 'editing'] as const).map((kind) => [DOING_EVENTS[kind], onTyping(kind)] as const);

    listeners.forEach(([name, listener]) => document.addEventListener(name, listener));

    return () => {
      listeners.forEach(([name, listener]) => document.removeEventListener(name, listener));

      // ⚠️ AND EVERY ARMED FORGET-TIMER GOES WITH IT, for the reason the live
      // pull's own cleanup gives: one left running fires into a panel nobody is
      // looking at. What is on SCREEN is cleared by this effect's own first
      // line the next time a task opens, which is where the vanilla puts it.
      for (const kind of ['typing', 'editing'] as const) {
        typingTimers.current[kind].forEach((timer) => window.clearTimeout(timer));
        typingTimers.current[kind].clear();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id, viewerId]);

  /**
   * The finished sentence Tier A draws — `paintTyping()`'s own last four lines
   * (`task-drawer.js:12136-12143`), and the whole of the `typingLine` prop.
   *
   * ⚠️ COMPOSED HERE, NOT IN TIER A, BECAUSE TIER A HAS NO TRANSLATOR.
   * `TierAStaysPortableTest` refuses `PijuT` outright, so a view handed the raw
   * names could only join them and pick `is`/`are` in hard-coded English — for
   * a string that is already written in all three locales
   * (`lang/en/app.php:4914`, `es:3998`, `it:4029`, each in the `js` group).
   * Every other composed sentence on this screen is built by this container for
   * the same reason.
   *
   * ⚠️ THROUGH `tChoice()`, THOUGH NOTHING HERE PRINTS A NUMBER. That key's own
   * comment says why: two names take a different verb from one — "Marta is
   * writing…" against "Marta, Sara are writing…" — and the COUNT is what
   * chooses between the two forms even where it never appears in either.
   * `web/t.ts`'s `tChoice` is the repo's own reader of a Laravel choice string
   * in the browser; nothing new is added for this.
   *
   * ⚠️ AND A KEY THAT RESOLVES TO ITSELF FALLS BACK TO THE BARE NAMES —
   * `task-drawer.js:12141`'s own `(words === '' || words === 'someone_typing')`
   * test, ported. `t()` answers a miss WITH the key and has no fallback
   * argument by design, which is right for a sentence a reader can report; but
   * `someone_typing` under a comment box is not a sentence, and the names alone
   * still say the one thing this line exists to say.
   */
  const composeDoing = (
    key: string,
    people: string[],
    choose: (count: number, replace: { names: string }) => string
  ): string => {
    if (people.length === 0) return '';

    const names = people.join(', ');
    const said = choose(people.length, { names });

    return said === '' || said === key ? names : said;
  };

  // The keys stay literal at the `tChoice(` call, which is what TranslationUsageTest reads.
  const typingLine = useMemo(
    () => composeDoing('someone_typing', typingNames, (n, r) => tChoice('someone_typing', n, r)),
    [typingNames]
  );

  /** The same, for "Marta is editing the description…" — shown under that box. */
  const editingLine = useMemo(
    () =>
      composeDoing('someone_editing_description', editingNames, (n, r) =>
        tChoice('someone_editing_description', n, r)
      ),
    [editingNames]
  );

  /**
   * Say that this reader is writing a comment (`sayTyping()`,
   * `task-drawer.js:12085`) or editing the description (`sayEditing()`), each
   * at most once every few seconds on its own clock.
   *
   * ⚠️ A WHISPER, NOT A REQUEST. It goes browser-to-browser over the socket
   * `live.js` already holds; the server never hears it, stores nothing and
   * broadcasts nothing. A keystroke is a fact about the next few seconds and
   * does not deserve a round trip.
   *
   * ⚠️ STILL THROTTLED. Cheap is not free — one whisper wakes every subscriber
   * of the space's channel — and without the gap this would be a message per
   * keystroke.
   *
   * ⚠️ AND IT FAILS SILENTLY, ON PURPOSE. No socket, a channel this page never
   * joined, a Reverb that was not restarted after `allow_client_messages` was
   * turned on: all three look the same from here, none is worth a word to
   * somebody mid-sentence, and none costs anything but the notice.
   *
   * ⚠️ NO `try`/`catch` OF ITS OWN, unlike most seam reads in this file:
   * `live.js:212`'s `whisper()` already wraps its one `channel.whisper()` call
   * and answers `false`, so a second one here would only hide a fault in this
   * file's own three lines.
   */
  const say = (kind: Doing): void => {
    const spaceId = task.space?.id;

    if (spaceId === undefined || viewerId === null) return;

    const wire = window.TasksLive;

    if (wire === undefined || typeof wire.whisper !== 'function') return;

    const now = Date.now();

    if (now - typingSaidAt.current[kind] < TYPING_EVERY) return;

    typingSaidAt.current[kind] = now;

    const payload = { task_id: task.id, by: viewerId };

    // An older live.js ignores the third argument and would send `typing`, so
    // without EDITING an edit is not sent at all rather than sent as typing.
    if (kind === 'editing') {
      if (wire.EDITING === undefined) return;

      wire.whisper(spaceId, payload, wire.EDITING);
    } else wire.whisper(spaceId, payload);
  };

  /**
   * ⚠️ A PERSONAL NOTE ANNOUNCES NOTHING: the switch is read through a ref, as
   * the box's `onInput` was built once, and `sayTyping()` stays silent while it
   * is on — a colleague must not learn that somebody is writing a note they
   * will never read.
   */
  const [commentPersonal, setCommentPersonal] = useState(false);
  const commentPersonalRef = useRef(false);
  commentPersonalRef.current = commentPersonal;

  const sayTyping = (): void => {
    if (!commentPersonalRef.current) say('typing');
  };

  /** Only somebody who can edit the description can be editing it. */
  const sayEditing = (): void => {
    if (task.viewer_can_edit) say('editing');
  };

  const [commentHasText, setCommentHasText] = useState(false);

  /**
   * ⚠️ `task-drawer.js:15522-15560`'s OWN THREE-PART GUARD, PORTED. A chip
   * still uploading has no id yet, so `files()` would not carry it — the
   * upload then finishes, the row lands on the TASK with no comment to show
   * it, and nothing on screen ever says why. Waiting is the honest answer,
   * and the wait is the upload the reader is already watching — the same
   * reason `resources/js/web/rich/editor.ts:2787-2801` gives for
   * `filesPending` existing at all.
   */
  const onPostComment = (): void => {
    const field = document.getElementById(task.comment_composer.valueId) as HTMLTextAreaElement | null;
    const body = (field?.value ?? '').trim();

    if (body === '' || commentBusy) return;

    if (richEditor()?.filesPending(task.comment_composer.boxId) === true) {
      flash(t('md_files_still_uploading'), 'danger');

      return;
    }

    const attachmentIds = richEditor()?.files(task.comment_composer.boxId) ?? [];

    setCommentBusy(true);
    // ⚠️ `personal` RIDES THE POST ONLY WHEN ON. The browser never queues this
    // write (`web/offline/commands.ts`: `comment.create` is `held: false`), so
    // there is no replay to carry it; offline the post is refused and the
    // switch stays where it was. A file chip with it is the server's 422.
    void post(`/items/${task.id}/comments`, { body, attachment_ids: attachmentIds, ...(commentPersonal ? { personal: true } : {}) }).then((result) => {
      setCommentBusy(false);

      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      // ⚠️ `task-drawer.js:15478`'s OWN CLEAR-AFTER-POST, PORTED: `fill()`
      // with an empty pair rather than a DOM `.value = ''`, which would
      // leave the box's own formatted history (and its `data-rich-wired`
      // state) untouched while lying about what it holds.
      richEditor()?.fill(task.comment_composer.boxId, '', '', true);
      // ⚠️ `task-drawer.js:15551-15553`'s OWN CLEAR, PORTED: the chips' files
      // are now the posted comment's, and leaving them would offer them to
      // the next one.
      richEditor()?.clearFiles(task.comment_composer.boxId);
      setCommentHasText(false);
      setCommentPersonal(false);
      reask(['task', 'timeline', 'timeline_limit', 'timeline_more']);
    });
  };

  const onDeleteComment = (id: number): void => {
    confirmThen({
      title: t('delete'),
      body: t('confirm_delete_comment'),
      confirm: t('delete_go'),
      cancel: t('confirm_cancel'),
      icon: 'fa-trash',
      danger: true,
      onConfirm: () => {
        void post(`/comments/${id}/delete`, {}).then(reaskOrFlash);
      },
    });
  };

  const onToggleCommentPin = (id: number, pinned: boolean): void => {
    void post(`/comments/${id}/pin`, { pinned }).then(reaskOrFlash);
  };

  const onToggleReaction = (commentId: number, emoji: string): void => {
    void post(`/comments/${commentId}/react`, { emoji }).then(reaskOrFlash);
  };

  /**
   * ⚠️ FIX BATCH V3 — NO LONGER A FIXED 👍. Opening the grid is now
   * `CommentThread`'s own local state (Tier A already has its
   * `reactionPalette`), so nothing needs to be POSTED just to open it —
   * picking a face is what calls `/comments/{id}/react`, through
   * `onToggleReaction` below. This hook fires once, when the grid opens
   * (never per pick — `CommentThread.tsx`'s own docblock), and its only job
   * now is making sure `web/rich/editor.ts` has been asked for at all:
   * `loadRichEditor()` is memoised, so this is a no-op once the composer's
   * own mount (`taskRichEditor.ts:190`) has already resolved it.
   */
  const onAddReaction = (_commentId: number): void => {
    void loadRichEditor();
  };

  /* ── editing a comment in place ────────────────────────────────────── */

  /**
   * ⚠️ FIX BATCH V5b (props contract §4). Which comment's row is showing
   * the editor instead of its body — `startEditComment()`'s own
   * `editingComment` (`task-drawer.js:12406-12457`), one at a time, the same
   * "ONE box" property (`:12397-12400`). `onEditComment` used to be a no-op
   * (`() => undefined`); `CommentThread.tsx` (fix batch V5c) now carries the
   * `editingId`/`editor` door this fills.
   */
  const [editingComment, setEditingComment] = useState<number | null>(null);
  const [commentEditBusy, setCommentEditBusy] = useState(false);

  const onEditComment = (id: number): void => {
    setEditingComment(id);
  };

  const editingCommentRow = editingComment === null ? undefined : task.comments.find((c) => c.id === editingComment);

  /**
   * ⚠️ `startEditComment()`'s OWN GUARDS, PORTED (`task-drawer.js:12560-
   * 12610`) — not spelled out by the contract, which names only the write
   * itself, but each is one line and avoids either a request the server
   * would refuse (`body` is `required` — `CommentRequest::rules()`), the
   * SAME mid-upload loss `onPostComment` guards against — the vanilla's own
   * "THE COMPOSER'S RULE, FOR THE SAME REASON" (`task-drawer.js:12578-
   * 12586`) — or a round trip for text that never changed. See the report.
   */
  const onSaveCommentEdit = (): void => {
    if (editingComment === null || commentEditBusy) return;

    const field = document.getElementById(task.comment_editor.valueId) as HTMLTextAreaElement | null;
    const body = (field?.value ?? '').trim();

    if (body === '') {
      flash(t('comment_empty'), 'danger');

      return;
    }

    if (richEditor()?.filesPending(task.comment_editor.boxId) === true) {
      flash(t('md_files_still_uploading'), 'danger');

      return;
    }

    if (editingCommentRow !== undefined && editingCommentRow.body === body) {
      setEditingComment(null);

      return;
    }

    const attachmentIds = richEditor()?.files(task.comment_editor.boxId) ?? [];

    setCommentEditBusy(true);
    void post(`/comments/${editingComment}/update`, { body, attachment_ids: attachmentIds }).then((result) => {
      setCommentEditBusy(false);

      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      // The composer's own clear-after-post, matched: the chips' files are
      // now the saved comment's, and leaving them would offer them to
      // whichever comment is edited next through this ONE shared box.
      richEditor()?.clearFiles(task.comment_editor.boxId);
      setEditingComment(null);
      reask();
    });
  };

  const onCancelCommentEdit = (): void => {
    setEditingComment(null);
  };

  /**
   * ⚠️ `key={editingComment}` ON THE BOX ITSELF, per this batch's own brief
   * — `TaskRichBox`'s mount effect keys on `island.boxId` ALONE (its own
   * docblock), which is task-scoped and never varies per comment
   * (`comment_editor.boxId` is fixed), so nothing else forces a remount when
   * the reader switches from editing one comment to another.
   *
   * ⚠️ THE PRODUCT'S OWN CLASSES, NOT TWO BARE `<button>`s.
   * `task-detail.blade.php:1608-1613` draws this foot as
   * `.tasks-comment-edit-foot` holding `nl-btn nl-btn-ghost nl-btn-sm` then
   * `nl-btn nl-btn-primary nl-btn-sm` — and `app-drawer.css:2132-2141` is on
   * the Inertia host already, because `inertia.blade.php` still includes the
   * vanilla drawer partial while the flip is held. Unstyled buttons here
   * would be the same defect this whole round exists to close.
   *
   * ⚠️ CANCEL FIRST, SAVE SECOND, and the foot is right-aligned — the
   * vanilla's own order. The primary act ends the row, which is where the
   * eye stops.
   */
  const commentEditorNode: React.ReactNode =
    editingComment === null || editingCommentRow === undefined ? undefined : (
      <div className="tasks-comment-edit">
        <TaskRichBox
          key={editingComment}
          island={{
            // A personal note carries no files — the server refuses them on an edit.
            chrome: editingCommentRow.personal === true
              ? { ...task.comment_editor.chrome, uploads: false }
              : task.comment_editor.chrome,
            labels: rich_editor.labels,
            seededHtml: toHtml(editingCommentRow.body, commentContext),
            markdown: editingCommentRow.body,
            boxId: task.comment_editor.boxId,
            valueId: task.comment_editor.valueId,
            editable: true,
            peopleUrl: task.space !== null ? `/spaces/${task.space.id}/assignable` : undefined,
            linksUrl: task.space !== null ? () => `/spaces/${task.space!.id}/notes/link-options` : undefined,
            // ⚠️ NEW — `task.comment_editor.chrome.uploads` is what actually
            // decides whether a paperclip draws at all (`TaskController::
            // detailPayload()`'s own `$viewerCanComment` gate); this URL only
            // says where a press posts once one has.
            uploadsUrl: editingCommentRow.personal === true ? undefined : `/items/${task.id}/attachments`,
            onUploadError: (message) => flash(message, 'danger'),
          }}
          testID="task-comment-edit-box"
        />
        <div className="tasks-comment-edit-foot">
          <button
            type="button"
            className="nl-btn nl-btn-ghost nl-btn-sm"
            onClick={onCancelCommentEdit}
            data-testid="task-comment-edit-cancel"
          >
            {t('comment_edit_cancel')}
          </button>
          <button
            type="button"
            className="nl-btn nl-btn-primary nl-btn-sm"
            disabled={commentEditBusy}
            onClick={onSaveCommentEdit}
            data-testid="task-comment-edit-save"
          >
            {t('comment_edit_save')}
          </button>
        </div>
      </div>
    );

  /* ── the props ──────────────────────────────────────────────────────── */

  const commentItems: CommentItem[] = task.comments.map((comment) => ({
    id: comment.id,
    body: (
      <RenderedProse
        html={commentHtml(comment.body)}
        canTick={false}
        moreLabel={t('description_more')}
        lessLabel={t('description_less')}
        onTick={() => Promise.resolve({ ok: true })}
      />
    ),
    author: comment.author,
    created_at: comment.created_at,
    when_label: comment.when_label,
    mentions: comment.mentions,
    // ⚠️ FIX BATCH V3 — MAPPED, NOT PASSED THROUGH. The wire sends raw names
    // and an overage count (`WireCommentReaction`); `CommentThread.tsx` (Tier
    // A, no `trans_choice`) needs the finished sentence — see `reactionTitle()`.
    reactions: comment.reactions.map((row) => ({
      emoji: row.emoji,
      count: row.count,
      mine: row.mine,
      title: reactionTitle(row),
    })),
    // ⚠️ FIX BATCH V3 — THE SAME ARRAY ON EVERY COMMENT. Not a per-comment
    // fact: `CommentThreadProps` has no top-level door for it (`TaskDetailView.
    // tsx` forwards `comments` wholesale but names every other prop by hand,
    // and batch V2b owns that file right now), so this rides the one object
    // that already crosses untouched — see `CommentItem.reactionPalette`'s
    // own docblock in `CommentThread.tsx`.
    reactionPalette,
    attachments: comment.attachments,
    personal: comment.personal === true,
    pinned: comment.pinned,
    pinned_by_name: comment.pinned_by_name,
    viewer_can_edit: comment.viewer_can_edit,
    viewer_can_delete: comment.viewer_can_delete,
    viewer_can_pin: comment.viewer_can_pin,
    viewer_can_react: comment.viewer_can_react,
    // Only its writer may edit a comment, so everybody else is who may report it.
    viewer_can_report: !comment.viewer_can_edit,
  }));

  const sortWord = newestFirst ? t('newest_first') : t('oldest_first');

  /**
   * ⚠️ THE DRAGGED ORDER WINS UNTIL THE SERVER CATCHES UP — see
   * `droppedOrder`'s own docblock. `sorted` reorders the SAME rows the payload
   * carries; a row the override does not name (one that arrived while the move
   * was in flight) keeps its server position at the end, so nothing is ever
   * dropped from the list by this.
   */
  const subtaskRows = ((): WireTask['subtasks'] => {
    // ⚠️ APPENDED FIRST, ORDERED SECOND. `addedSubtasks` are rows the server
    // has not sent back yet (see its own docblock); one whose id HAS arrived
    // is dropped here rather than in an effect, so the row never appears
    // twice and nothing has to remember to clear it. Vanilla appends to the
    // END of `current.subtasks` too — `task-drawer.js:15420`'s own `.concat`.
    const served = new Set(task.subtasks.map((row) => row.id));
    const rows = [...task.subtasks, ...addedSubtasks.filter((row) => !served.has(row.id))];

    if (droppedOrder === null || droppedOrder.was !== rows.map((row) => row.id).join(',')) {
      return rows;
    }

    const at = new Map(droppedOrder.ids.map((id, index) => [id, index]));

    return [...rows].sort(
      (a, b) => (at.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (at.get(b.id) ?? Number.MAX_SAFE_INTEGER)
    );
  })();

  const subtaskItems: TaskDetailSubtask[] = subtaskRows.map((subtask) => ({
    id: subtask.id,
    title: subtask.title,
    subtasksCount: subtask.subtasks_count,
    completedAt: subtask.completed_at,
    dueDate: subtask.due_date,
    // ⚠️ DERIVED HERE, EVERY RENDER, RATHER THAN HELD — `subtaskDateControl()`
    // computes both from the row it is handed (`task-drawer.js:4613-4617`),
    // and a re-render IS this port's `relabel()` (`DateCell.tsx`'s own note).
    // That is what keeps the words in step with a date the row has just
    // written: `onSetSubtaskDue` re-asks Inertia, the row arrives with the new
    // `due_date`, and the label is recomputed from it rather than left over.
    // ⚠️ FIXER ROUND — DEFECT 3. The row's OWN pair from the controller is
    // handed in as the fallback the raw ISO used to be — see `dueSaidFor`.
    // Both are optional on the wire: a row this screen appended itself
    // (`addedSubtasks`) has never been near the server, and it has no date.
    dueSaid: dueSaidFor(subtask.due_date, subtask.due_said),
    dueOverdue: dueOverdueFor(subtask.due_date, subtask.completed_at, subtask.due_overdue),
    assignee:
      subtask.assignee_name === null
        ? null
        : { name: subtask.assignee_name, initials: subtask.assignee_initials ?? '', avatar: subtask.assignee_avatar },
    assignedTo: subtask.assigned_to,
    // ⚠️ THE FALLBACKS ARE `web/menu/row.ts`'s OWN: `stateOf()` reads
    // `data-task-type` as `… || 'task'` (`:1936`) and `data-priority` as `… ||
    // ''` (`:1943`, "Empty is the honest answer for a null").
    type: subtask.type ?? 'task',
    priority: subtask.priority,
  }));

  const timeEntries: TaskDetailTimeEntry[] = task.time_entries.map((entry) => ({
    id: entry.id,
    minutes: entry.minutes,
    entryDate: entry.entry_date,
    note: entry.note,
    who: entry.who,
    viewerCanDelete: entry.viewer_can_delete,
  }));

  /**
   * ⚠️ FIX BATCH V5b (props contract §2). `sections`/`sectionId` were
   * already on the wire (`WireTaskSpace`, above) — this mapping just DROPPED
   * them until now. Nothing new needed on the wire for the per-row section
   * pickers; `homeSection`/`task.sections` (the home board's own columns,
   * used by the section picker that used to live in its own §8 block) are
   * gone along with that block — see `onPickSection` above and the deleted
   * `sectionPicker` prop below.
   */
  const boardMemberships: TaskDetailBoardMembership[] = task.spaces.map((space) => ({
    id: space.id,
    name: space.name,
    color: space.color,
    isHome: space.is_home,
    canEdit: space.can_edit,
    sections: space.sections,
    sectionId: space.section_id,
  }));

  /* ── the delete dialog's own finished sentences ────────────────────── */

  const deleteAsked = deleteFacts?.asked ?? 0;
  const deleteHasSubtasks = deleteFacts !== null && deleteAsked > 0;

  const deleteBodyParts: string[] = [];

  if (deleteFacts !== null && !deleteFacts.known) deleteBodyParts.push(t('delete_failed'));

  deleteBodyParts.push(t('delete_bin_note'));

  if (deleteFacts !== null && deleteFacts.known && deleteFacts.kept > 0) {
    deleteBodyParts.push(tChoice('delete_kept_note', deleteFacts.kept));
  }

  const deleteNoteParts: string[] = [];

  if (deleteHasSubtasks) {
    deleteNoteParts.push(tChoice('delete_question', deleteAsked));

    if ((deleteFacts?.subtree ?? 0) > 0) {
      deleteNoteParts.push(tChoice('delete_take_note', deleteFacts?.subtree ?? 0));
    }
  }

  // Fix round: the SERVER'S answer, `TaskController::detailPayload()`'s
  // `only_mine` — never derived from `task.spaces` here. `spaces` is
  // `boardsOf()`'s list: LISTED, reader-visible boards only, so an unlisted
  // sub-task link (parent added with "Include sub-tasks" off) or a private
  // board the reader was removed from both drop out of it silently, and a
  // task other people can still read would then look personal-only.
  const isOnlyInMyTasks = task.only_mine;

  const peopleItems: TaskDetailPerson[] = task.people
    // Owner-approved change: a personal-only task hides the follower chips —
    // nobody but the reader can ever see the board it is on. The assignee is
    // a different feature and stays.
    .filter((person) => !isOnlyInMyTasks || person.assignee)
    .map((person) => ({
      id: person.id,
      name: person.name,
      initials: person.initials,
      avatar: person.avatar,
      assignee: person.assignee,
      // FINISHED, per person — `app.js.people_remove` carries a `:name` Tier A
      // has no translator to fill in. See `TaskDetailPerson`'s own docblock.
      removeLabel: t('people_remove', { name: person.name }),
    }));

  /**
   * ⚠️ FIX BATCH V5b (props contract §1). `renderSource()`'s own gate
   * (`task-drawer.js:8791`, `TasksLinkTitle.drawable()`) — computed once,
   * here, so both `source.url` and `source.host` below agree on it.
   */
  const sourceUrl = drawableSourceUrl(task.source_url);

  /**
   * ⚠️ FIXER ROUND — DEFECT 6. `description_mentions` was missing from the
   * wire entirely. A flat caption under the prose — the same shape
   * `CommentThread.tsx` already draws for `comment.mentions` under its own
   * `labels.mentioned` — says who a description reached: reused rather than a
   * new `js` key, since `app.js.comment_mentioned` already reads as a plain
   * "Mentioned" caption, not a sentence about comments specifically.
   *
   * ⚠️ AND IT IS NOT WHAT DRAWS THE CHIP, ANY MORE THAN IT EVER WAS. A mention
   * is stored as `<@18>` and `TaskMarkdown` renders it to a chip inside the
   * prose itself, server-side — this caption is the separate, flat "who did
   * this reach" line beneath it. Both the browser-side chippers that used to
   * paint chips from THIS array (`task-drawer.js`'s own `markMentions()` and
   * its React port) are gone with the handle they matched.
   */
  // ⚠️ `--muted`, NOT A LITERAL. This carried `#6b7280` — Tailwind's own
  // gray-500, a value `resources/css/` does not hold anywhere and no token in
  // `config/theme.php` equals (the nearest are `--muted` `#64748b` and
  // `--faint` `#94a3b8`). `CommentThread.tsx:352-357` already draws the
  // IDENTICAL caption — the same `comment_mentioned` word over the same joined
  // list — at the same 11.5/17.25 in `tokens.muted`, so this is that style's
  // own token rather than a fresh guess at which tone a caption wants.
  const descriptionMentionsCaption =
    task.description_mentions.length > 0 ? (
      <div style={{ fontSize: '0.71875rem', lineHeight: '1.078125rem', color: tokens.muted, marginTop: 4 }}>
        {t('comment_mentioned')} {task.description_mentions.map((m) => m.name).join(', ')}
      </div>
    ) : null;

  return (
    <>
      <div className={`tasks-shell tasks-shell--${frame}`}>
        {/*
          ⚠️ THE PANEL DOES NOT WEAR `.tasks-pane`, AND THAT WAS A ZERO-WIDTH
          COLUMN. `.tasks-pane` is the PAGE's pane. Three of its rules are
          wrong inside a 480px panel, and the first one is fatal:

          `app-shell.css:653` — `body.app.tasks-split-open .tasks-pane {
          width: calc(100% - var(--tasks-split-w)) }` — exists to narrow the
          page BEHIND a docked panel. But `TaskPanelHost` portals this tree
          into `<body>` and sets both that class and `--tasks-split-w`, so the
          panel's own pane matched it too: a 468.8px containing block minus a
          480px panel width, clamped to 0. Default placement is `split`, gated
          at the same 1100px the rule lives in, so it fired on the first open
          on any desktop.

          It also used to declare `overflow-y: auto`, which was a second scroll
          container inside `.piju-task-panel-box` — the body now scrolls on
          `.piju-task-panel-scroll` instead; and a
          `1.25rem` gutter where `app-drawer.css:71` gives the drawer `1rem`.

          ⚠️ THE VANILLA NEVER USED THIS CLASS EITHER — its scroller is
          `.tasks-drawer-scroll` (`app-drawer.css:1040`). The page frame keeps
          `.tasks-pane`, which is exactly what it is for.

          ⚠️ `.tasks-shell` ABOVE IS KEPT IN BOTH FRAMES ON PURPOSE: `app.css`'s
          own comment says it is worn by the drawer, quick add and five modals
          "purely for the Dispatch tokens", which is this tree's case too.
        */}
        <div className={frame === 'panel' ? 'piju-task-panel-pane' : 'tasks-pane tasks-pane--stack tasks-pane--task'}>
          {/* ⚠️ `minWidth: 0` IS THE LOAD-BEARING HALF. `View` is
              `flex-shrink: 0`, so an RNW root in a flex parent needs a basis
              it cannot be squeezed below — but neither pane above declares
              `display: flex`, so the `flex` shorthand here is inert today and
              is kept only so this root stays correct if one ever does. */}
          {/* ⚠️ `ref` — SUB-TASK PARITY ROUND. The sub-task drag engine is armed
              over the list's own `[data-subtask-list]` box, and this is the
              nearest DOM node this file owns to find it from. Scoped rather
              than a bare `document.querySelector`, because the panel frame and
              the page frame can both be mounted at once (see this file's own
              top docblock on the two frames). */}
          <div style={{ flex: '1 1 0', minWidth: 0 }} ref={subtaskListBox}>
            <TaskDetailView
              title={task.title}
              viewerCanEdit={task.viewer_can_edit}
              /* ⚠️ ROUND 5 — LOST BEHAVIOUR 4. A FINISHED, TRANSLATED SENTENCE;
                 `''` draws nothing. Everything behind it — the whisper, the
                 throttle, the lookup that refuses an id the space does not
                 hold, the expiry and `someone_typing`'s own plural — is this
                 container's, per `typingLine`'s own docblock above. */
              typingLine={typingLine}
              editingLine={editingLine}
              onTitleChange={onTitleChange}
              onTitleBlur={flushTitle}
              onTitlePaste={onTitlePaste}
              titleFieldRef={(field) => {
                titleField.current = field;
                // The box arrives already in the document, so it can be sized
                // the moment it lands — see `growTitle`.
                growTitle();
              }}
              /* ⚠️ THE LINE UNDER THE TITLE — `renderSpace()`'s own two
                 rules, in its own order (`task-drawer.js:3975-4010`): nothing
                 for a task on no space, nothing where THIS PAGE is already
                 about that space, and otherwise the space's name — or the
                 words "Personal task" for the reader's own, which lives at
                 `/mine` rather than at its own id. */
              spaceLink={
                task.space === null || pageSpaceId() === task.space.id
                  ? null
                  : {
                      label: task.space.personal ? t('personal_task') : task.space.name,
                      glyph: task.space.personal ? 'fas fa-user' : 'fas fa-table-columns',
                      onPress: () => {
                        window.location.href = task.space!.personal ? '/mine' : `/${task.space!.id}`;
                      },
                    }
              }
              /* ⚠️ HOW FAR THE TWO TINTED BANDS REACH — see
                 `TaskDetailViewProps.bandBleed`. In the panel the content sits
                 inside two paddings: `.tasks-shell`'s own `.35rem`
                 (`app.css`, 5.6) and `.piju-task-panel-pane`'s `1rem`, or
                 `.8rem` below 640px (`task-panel.css:339-352`). The bands have
                 to undo BOTH to reach the sheet's edge, which is what
                 `app-drawer.css:706` does with `--drawer-gutter` on the
                 vanilla's single-padding tree.

                 The PAGE frame passes 0 and keeps its bands inset: `/t/{task}`
                 has no sheet edge to bleed to — `.tasks-pane` is a column in
                 the middle of a wide screen, and a band run out to the window
                 would be a stripe across the page rather than the top of a
                 panel. */
              /* ⚠️ THE PROPERTY GRID'S OWN SCHEDULE PANEL, OUT OF THE
                 SHEET'S SCROLLER — see `hoistPanel` above. */
              hoistPanel={hoistPanel}
              bandBleed={frame === 'panel' ? (narrow ? 18.4 : 21.6) : 0}
              /* ⚠️ AND THE PANE'S TOP PADDING, WHICH IS NOT THE SIDE ONE —
                 `.piju-task-panel-pane` pays `--panel-head-top` above this
                 tree (`.9rem`, `.75rem` below 640px; `task-panel.css`), the
                 vanilla's own `--drawer-head-top`, so that the action row and
                 the panel's ✕ share the head's line instead of sitting on the
                 box's edge. `.tasks-shell` adds nothing above, so this is that
                 number alone — 14.4 and 12. The band bleeds back over it; see
                 `TaskDetailViewProps.bandBleedTop`.

                 The PAGE frame passes 0 for the same reason it passes 0 for
                 the sides: there is no sheet edge above it to reach. */
              bandBleedTop={frame === 'panel' ? (narrow ? 12 : 14.4) : 0}
              // ⚠️ THE CORNER THE PANEL'S OWN PLACE MENU AND ✕ SIT IN — see
              // `TaskDetailViewProps.headReserve`. Passed straight through:
              // this file neither draws those controls nor measures them, it
              // carries the host's own number to the row that has to keep
              // clear of them. The PAGE frame sends none.
              headReserve={props.headReserve}
              narrow={narrow}
              pointerIsCoarse={coarsePointer}
              // ⚠️ THE TWO HALVES OF THE POPOVER DISMISSAL — see the
              // `popoverDismiss` block above, and that prop's own docblock in
              // `TaskDetailView.tsx`.
              popoverDismiss={popoverDismiss}
              onPopoverOpenChange={setPopoverOpen}
              parent={task.parent}
              onOpenParent={(id) => onOpenTask(id)}
              // ⚠️ FIX BATCH V5b (props contract §2). THE WHOLE §8
              // `sectionPicker` PROP IS GONE — `boardSectionControl()`
              // (`task-drawer.js:4136-4202`) draws the section choice INSIDE
              // EACH SPACE'S ROW, never as a section of its own naming only
              // the home board. `boards.onPickSection` below is what
              // replaces it; see `onPickSection`'s own docblock for the
              // payload (unchanged: `section-move.js`'s own `payload()`).
              people={{
                people: peopleItems,
                unassignedLabel: t('unassigned'),
                addLabel: t('add_person'),
                reassignLabel: t('assignee_change'),
                onOpenPicker: () => openPicker('people'),
                onOpenAssigneePicker: () => openPicker('assignee'),
                onRemove: onRemovePerson,
                // ⚠️ NEW — the inline "add a follower" popover; see this
                // file's own top note on the picker state above.
                pickerOptions: pickerOptions,
                pickerLoading: pickerLoading,
                pickerSearchPlaceholder: t('search'),
                pickerEmptyLabel: t('people_no_match'),
                pickerSearchDisabled: isOnlyInMyTasks,
                pickerNotice: isOnlyInMyTasks ? t('collaborators_need_space') : undefined,
                onPick: onPickPeople,
                // ⚠️ NEW — the ASSIGNEE popover's own pick, off the same
                // `pickerOptions` and separate from `onPick` above because
                // the two write to different endpoints. The centred
                // `AddPicker` used to route this; see its render below,
                // which now draws for `parent` alone.
                onPickAssignee: onPickAssignee,
              }}
              // ⚠️ FIX BATCH V1 — `null`, NEVER `RenderedProse` HERE ANY
              // MORE. `descriptionEditor` below is the ONE box, for every
              // reader — see `onDescriptionCommit`'s own docblock. Passing a
              // second, separate rendering of the same HTML here is exactly
              // the "drawn twice" defect this batch exists to close.
              description={null}
              descriptionEditor={
                <>
                  <TaskRichBox
                    island={{
                      chrome: task.description_editor.chrome,
                      labels: rich_editor.labels,
                      seededHtml: descriptionHtml,
                      markdown: task.description ?? '',
                      boxId: task.description_editor.boxId,
                      valueId: task.description_editor.valueId,
                      // ⚠️ THE PERMISSION GATE — `fill()`'s own fourth
                      // argument, matching `task-drawer.js:5273-5278`
                      // exactly: the SAME box for a viewer and an editor,
                      // never a swapped-out read-only twin.
                      editable: task.viewer_can_edit,
                      peopleUrl: task.space !== null ? `/spaces/${task.space.id}/assignable` : undefined,
                      linksUrl:
                        task.space !== null ? () => `/spaces/${task.space!.id}/notes/link-options` : undefined,
                      onCommit: (markdown) => onDescriptionCommit(markdown),
                      // The live room (P6): the ticket decides whether it joins; the box says so back.
                      taskId: task.id,
                      onRoom: onDescriptionRoom,
                      onKept: onDescriptionKept,
                      // Whispers "editing the description" to the room; the
                      // throttle and the permission gate live in `sayEditing()`.
                      onInput: sayEditing,
                      // ⚠️ FIX BATCH V6 — NEW. `data-rich-subtask`'s own
                      // event — see `onSubtaskFromDescription`'s own
                      // docblock. `TaskController::detailPayload()` turns
                      // the button ON for this island alone (never the
                      // comment composer/editor), so only this island
                      // needs the listener.
                      onSubtask: onSubtaskFromDescription,
                      // ⚠️ NEW — file uploads back. `task.description_editor.
                      // chrome.uploads` (the `$viewerCanComment` gate —
                      // `TaskController::detailPayload()`'s own note) is what
                      // decides whether a paperclip or an Image entry ever
                      // draws; this URL only says where a press posts.
                      uploadsUrl: `/items/${task.id}/attachments`,
                      onUploadError: (message) => flash(message, 'danger'),
                    }}
                    // ⚠️ NEW — 3 ROWS BELOW 640px, 5 ABOVE. `app-drawer.css`'s
                    // own `@media (max-width: 640px)` block (search "314px of
                    // blank"), scoped to `.tasks-drawer-bar` and so unable to
                    // reach this panel — `TaskRichBox.tsx`'s own `rows` prop
                    // docblock is the fuller account. `narrow` is the SAME
                    // 640px state `TaskDetailView` already takes below, never
                    // a second breakpoint.
                    rows={narrow ? 3 : 5}
                    // ⚠️ NEW — DEFECT 1. Only this one box: the comment
                    // composer and the comment being edited use `TaskRichBox`
                    // too, further down this column, and are deliberately
                    // never given this prop — see `TaskDetailView.tsx`'s
                    // `descriptionPopoverOpen` docblock on why raising them
                    // would be wrong.
                    onPopout={setDescriptionPopoverOpen}
                    testID="task-description-editor"
                  />
                  {descriptionMentionsCaption}
                </>
              }
              descriptionPopoverOpen={descriptionPopoverOpen}
              schedule={{ trigger: scheduleHook.trigger, onClearDue: scheduleHook.onClearDue, picker: scheduleHook.picker }}
              reminders={{
                list: sentReminders ?? task.reminders ?? [],
                offsetName: reminderName,
                labels: {
                  heading: t('reminders'),
                  add: t('reminder_add'),
                  remove: t('reminder_remove'),
                  atTime: t('reminder_at_time'),
                  needsDue: t('reminder_needs_due'),
                  back: t('menu_back'),
                  past: t('reminder_past'),
                },
                onChange: onSetReminders,
              }}
              priority={
                task.priority === null
                  ? null
                  : {
                      value: task.priority,
                      options: [
                        { value: 'low', label: t('priority_low') },
                        { value: 'medium', label: t('priority_medium') },
                        { value: 'high', label: t('priority_high') },
                        { value: 'urgent', label: t('priority_urgent') },
                      ],
                      onChange: onChangePriority,
                    }
              }
              boards={{
                openRequest: props.boardsRequest,
                memberships: boardMemberships,
                addLabel: t('add_to_board'),
                homeLabel: t('board_make_home'),
                removeLabel: t('board_remove'),
                homeBadgeLabel: t('board_home'),
                onSetHome: onSetHomeBoard,
                onRemove: onRemoveBoard,
                onAdd: () => openPicker('boards'),
                // ⚠️ FIX BATCH V5b (props contract §2) — the per-row section
                // picker, replacing the deleted §8 `sectionPicker` prop.
                sectionNoneLabel: t('unsectioned'),
                sectionUnknownLabel: t('section_unknown'),
                sectionLabel: t('section'),
                onPickSection: onPickSection,
                // `boardSectionHidden()`'s own `!!task.parent` — a sub-task
                // is drawn under its parent everywhere, so no row draws a
                // section picker at all.
                isSubtask: task.parent !== null,
                // ⚠️ NEW — the inline "add to space" popover.
                pickerOptions: pickerOptions,
                pickerLoading: pickerLoading,
                pickerSearchPlaceholder: t('search'),
                pickerEmptyLabel: t('board_no_match'),
                pickerEmptyLabelNoOptions: t('board_none_left'),
                // ⚠️ THE WORD IS WHAT TURNS THE GROUPING ON — Tier A cannot
                // read a lang key. `app.js.no_team` is the same string
                // `/spaces` puts on the bucket for a space no team grants
                // (`SpacesScreen::groupByTeam()`, `:718-723`), which is the
                // rule this picker now follows.
                pickerNoTeamLabel: t('no_team'),
                pickerJoinWorkspaceLabel: t('join_workspace'),
                onPick: onPickBoard,
                includeSubtasks:
                  task.subtasks.length > 0 && pickerOptions.some((o) => o.transfer !== true)
                    ? { checked: boardsIncludeSubtasks, onChange: setBoardsIncludeSubtasks, label: t('include_subtasks') }
                    : null,
              }}
              kind={{
                value: (task.type ?? 'task') as TaskKind,
                options: [
                  { value: 'task', label: t('type_task') },
                  { value: 'milestone', label: t('type_milestone') },
                  { value: 'approval', label: t('type_approval') },
                ],
                onChange: onChangeKind,
              }}
              // ⚠️ FIX BATCH V5b (props contract §1). NO `placeholder`/
              // `attachLabel`/`onAttach` any more — see `onRemoveSource`'s
              // own docblock. `host` is FINISHED here (`TasksLinkTitle.
              // hostOf()`, ported as `sourceHost()` above) because Tier A
              // parses no URLs at all.
              source={{
                url: sourceUrl,
                host: sourceUrl === null ? null : sourceHost(sourceUrl),
                removeLabel: t('source_remove'),
                onRemove: onRemoveSource,
                // ⚠️ `noopener,noreferrer`, LIKE THE ANCHOR IT REPLACES.
                // `task-detail.blade.php:475` is `target="_blank"
                // rel="noopener noreferrer"` — this is somebody else's page,
                // and `target="_blank"` hands it `window.opener` without it.
                // `sourceUrl` has already been through `drawableSourceUrl()`,
                // so the scheme is http(s) and `javascript:` cannot reach
                // here.
                onOpen: () => {
                  if (sourceUrl !== null) window.open(sourceUrl, '_blank', 'noopener,noreferrer');
                },
              }}
              completion={
                !task.viewer_can_complete
                  ? null
                  : isApproval
                    ? {
                        kind: 'approval',
                        status: task.approval_status ?? 'changes_requested',
                        outcomes: [
                          { value: 'approved', label: t('approve') },
                          { value: 'changes_requested', label: t('request_changes') },
                          { value: 'rejected', label: t('reject') },
                        ],
                        onDecide: onDecideApproval,
                      }
                    : {
                        kind: 'complete',
                        done: task.completed_at !== null,
                        label: task.completed_at !== null ? t('mark_incomplete') : t('mark_complete'),
                        onToggle: onToggleComplete,
                      }
              }
              // Owner-approved change: withheld entirely on a personal-only
              // task — nobody else can ever see it, so there is no audience.
              following={isOnlyInMyTasks ? null : task.viewer_is_following}
              onToggleFollow={onToggleFollow}
              move={
                // ⚠️ FIXER ROUND — `task-drawer.js:5362`'s own
                // `move-wrap.hidden = !canEdit || (targets.length === 0)`.
                // `viewer_can_edit` was missing from this condition; a viewer
                // reached `/items/{id}/move-to-space`, a 403 every time.
                !task.viewer_can_edit || task.move_targets.length === 0
                  ? null
                  : {
                      targets: task.move_targets,
                      triggerLabel: t('move_to_space'),
                      onMove: onMoveToSpace,
                      // ⚠️ POPOVER FIX PASS — NEW. Every board in the
                      // workspace can appear here; the same generic
                      // placeholder the four converted pickers already use.
                      searchPlaceholder: t('search'),
                    }
              }
              merge={
                // `task-detail.blade.php:209-225`'s own `tasks-drawer-merge-open`
                // — drawer-only, gated on `viewer_can_edit` alone, exactly like
                // `move` above it.
                !task.viewer_can_edit ? null : { label: t('merge_duplicate'), onPress: () => onActs('merge') }
              }
              convert={
                // `renderConvert()`'s own `wrap.hidden = !task.viewer_can_edit
                // || !menu || !menu.convertItems` — the WHOLE flyout, kind rows
                // included, is an editor-only control.
                !task.viewer_can_edit
                  ? null
                  : {
                      label: t('convert_to'),
                      targets: [
                        // ⚠️ THE GLYPHS ARE `convertItems()`'s OWN
                        // (`web/menu/row.ts`), row for row.
                        {
                          key: 'subtask',
                          label: t('convert_subtask'),
                          icon: 'fas fa-diagram-project',
                          onPress: () => openPicker('parent'),
                        },
                        { key: 'note', label: t('convert_note'), icon: 'fas fa-note-sticky', onPress: onConvertToNote },
                        {
                          key: 'space',
                          label: t('convert_space'),
                          icon: 'fas fa-folder-tree',
                          onPress: onConvertToSpace,
                        },
                      ],
                    }
              }
              links={{
                copyLabel: t('copy_task_link'),
                onCopyLink: onCopyTaskLink,
                openFocusLabel: t('open_in_focus'),
                onOpenFocus: onOpenFocus,
                newTabLabel: t('open_in_new_tab'),
                onOpenNewTab: onOpenNewTab,
                newWindowLabel: t('open_in_new_window'),
                onOpenNewWindow: onOpenNewWindow,
              }}
              deleteAct={
                // `task-detail.blade.php:257-267`'s own drawer-only delete
                // trigger — kept OUT of `acts.acts` on purpose, gated the same
                // way `itemsFor()`'s own `delete` row is (`state.canEdit`).
                !task.viewer_can_edit ? null : { label: t('delete_task'), onPress: () => onActs('delete') }
              }
              access={{
                status: access.status,
                titleLabel: t('access_title'),
                spaces: access.spaces,
                homeBadgeLabel: t('board_home'),
                loadingLabel: t('loading'),
                failedLabel: t('access_failed'),
                emptyLabel: t('access_none'),
                noteLabel: t('access_partial'),
                copyLabel: t('copy_task_link'),
                onCopyLink: onCopyTaskLink,
                // `setAccessOpen()`'s own rule: "THE EXISTING CONTROL'S OWN
                // ANSWER, not a second opinion" — the boards block's own add
                // control is gated on the same `viewer_can_edit` alone.
                addLabel: task.viewer_can_edit ? t('add_to_board') : null,
                onAdd: () => openPicker('boards'),
                onOpen: onOpenAccess,
              }}
              acts={{
                // ⚠️ FIXER ROUND — `task-drawer.js:11146`'s own `renderActs()`
                // draws these from `menu.itemsFor(actState(task))`, whose
                // `canEdit: task.viewer_can_edit` is what keeps every one of
                // them off a viewer's menu (duplicate and a follow-up are both
                // edits). This array carried no such check at all — a viewer's
                // Actions panel offered all four, 403 every press.
                // ⚠️ FIX BATCH V4 — `merge`/`delete` MOVED OUT. Both are
                // drawer-only rows the vanilla never puts through
                // `itemsFor()` at all (`merge` has no such row; `delete` is in
                // `ACTS_IN_PLACE`) — see `merge`/`deleteAct` above, and
                // `TaskDetailMergeProps`/`TaskDetailDeleteActProps`'s own
                // docblocks for why they needed their OWN dedicated,
                // independently-gated props rather than living in this
                // generic list.
                // ⚠️ POPOVER FIX PASS — `icon` NEW. `web/menu/row.ts`'s
                // own `itemsFor()` data for these exact two rows —
                // `icon:'fa-clone'`/`icon:'fa-diagram-next'`, rendered there
                // as `'fas ' + item.icon` (`web/menu/row.ts`). Written here
                // as the complete `fas fa-*` string instead, matching every
                // OTHER `props.icon(...)` call in `ActsMenu` (`fas fa-bell`,
                // `fas fa-right-left`, …) — none of which take a bare name
                // needing a separate prefix step — so this is the same
                // glyph, just spelled the way this file already spells every
                // other one.
                acts: !task.viewer_can_edit
                  ? []
                  : [
                      { key: 'duplicate', label: t('duplicate_task'), tone: 'ghost', icon: 'fas fa-clone' },
                      { key: 'follow_up', label: t('create_follow_up'), tone: 'ghost', icon: 'fas fa-diagram-next' },
                    ],
                onAct: onActs,
              }}
              // ⚠️ SUB-TASK PARITY ROUND — WIRED, AND ON THE SAME CONDITION AS
              // ITS TWIN. `task-drawer.js:5395-5404` decides both copies at
              // once: "BOTH COPIES, ONE DECISION. The description's header
              // carries the same act, and two answers to 'may this reader be
              // offered it' is how one of them comes to be drawn where the
              // other is refused." So this repeats `subtasks.steps`'s own gate
              // verbatim rather than inventing a second one.
              aiSteps={
                task.viewer_can_edit && window.TASKS_AI_STEPS === true
                  ? { label: t('break_into_steps'), onPress: () => onAskSteps(false) }
                  : null
              }
              // ⚠️ NEW — the bag `TaskDetailView`'s own `customFields` prop
              // now takes; see this file's own `onSetCustomField`/
              // `displayedCustomFields` above. `choiceSearchPlaceholder`
              // reuses the SAME generic `t('search')` every other
              // `PopoverList` search box on this page already does —
              // `CustomFieldList.tsx`'s own docblock on why there is no
              // bespoke "search choices" string.
              customFields={{
                fields: displayedCustomFields,
                onSetField: onSetCustomField,
                datePicker: sharedDatePicker,
                fieldSearchPlaceholder: t('search_fields'),
                fieldNoMatchLabel: t('no_field_matches'),
                choiceSearchPlaceholder: t('search'),
                clearDateLabel: t('clear_date'),
              }}
              attachments={{
                items: task.attachments,
                labels: ATTACHMENT_LABELS,
                onOpen: onOpenAttachment,
                onDelete: onDeleteAttachment,
                // ⚠️ FIXER ROUND — DEFECT 3. `viewer_can_comment`, matching
                // `task-detail.blade.php`'s own gate on the drop zone — never
                // `viewer_can_edit`.
                uploader: task.viewer_can_comment ? (
                  <AttachmentUploader
                    taskId={task.id}
                    onDone={() => reask()}
                    onError={(message) => flash(message, 'danger')}
                    // ⚠️ A TOAST WHEN A FILE LANDS — see
                    // `AttachmentUploaderProps.onUploaded`. `tChoice`, because
                    // one file and five are different sentences and the drop
                    // takes as many as the reader let go of.
                    onUploaded={(count) => flash(tChoice('attachment_added', count), 'success')}
                  />
                ) : undefined,
              }}
              subtasks={{
                // ⚠️ A ROW'S OWN DATE PANEL, HOISTED — see `hoistPanel` above.
                hoistPanel,
                taskId: task.id,
                subtasks: subtaskItems,
                unassignedLabel: t('unassigned'),
                emptyLabel: t('no_subtasks'),
                // ⚠️ FIXER ROUND (BATCH F3a) — DEFECT 9. The PARENT's own
                // complete right — see `TaskDetailSubtasksProps.
                // viewerCanComplete`'s own docblock.
                viewerCanComplete: task.viewer_can_complete,
                viewerId,
                onOpen: onOpenSubtask,
                onToggleComplete: onToggleSubtask,
                view: {
                  menuLabel: t('subtask_view'),
                  filterHeading: t('filter'),
                  hideCompleted: t('hide_completed'),
                  completedLast: t('completed_last'),
                  assignedToMe: t('assigned_to_me'),
                  sortHeading: t('sort'),
                  manualOrder: t('sort_manual'),
                  byAssignee: t('sort_assignee'),
                  aToZ: t('sort_a_z'),
                  zToA: t('sort_z_a'),
                  byDeadline: t('sort_due'),
                  oldest: t('sort_oldest'),
                  newest: t('sort_newest'),
                  noDragNotice: t('subtask_sorted_no_drag'),
                  noMatchLabel: t('no_subtasks_match'),
                },
                // ⚠️ FIX BATCH V6 — REPLACES THE OLD `addLabel`/`onAdd`
                // PAIR — see `TaskDetailSubtasksProps.composer`'s own
                // docblock on why the old "no honest URL" reason no longer
                // holds. `undefined` only for a reader who may not edit —
                // `task-drawer.js:5381`'s own `tasks-drawer-subtask-form`
                // gate, `viewer_can_edit` alone.
                composer: task.viewer_can_edit
                  ? {
                      // ⚠️ AND THE COMPOSER'S — see `hoistPanel` above.
                      hoistPanel,
                      titlePlaceholder: t('add_subtask'),
                      onTitleChange: (title) => {
                        composerTitle.current = title;
                      },
                      onSubmit: onSubmitSubtaskComposer,
                      addLabel: t('subtask_add'),
                      busy: composerBusy,
                      resetKey: composerResetKey,
                      dueDate: composerDueDate,
                      // ⚠️ THE COMPOSER SAYS THE WORDS TOO — vanilla's own
                      // control is `subtaskDateControl()` and
                      // `TasksDateField.relabel()` redraws it on every change
                      // (`date-field.js:110-130`).
                      dueSaid: dueSaidFor(composerDueDate),
                      onDueDateChange: setComposerDueDate,
                      // ⚠️ THE PRODUCT'S OWN "when" PANEL FOR THE COMPOSER —
                      // see `TaskDetailSubtaskComposerProps.schedulePicker`.
                      // It commits to `composerSchedule` and writes nothing;
                      // the create call carries the five columns.
                      schedulePicker: task.viewer_can_edit ? composerScheduleHook.picker : undefined,
                      dateOpenLabel: t('subtask_set_due'),
                      clearDateLabel: t('clear_date'),
                      assigneeLabel: composerAssigneeLabel,
                      assigneeOpenLabel: t('subtask_assign'),
                      // ⚠️ FIX ROUND — REDEFINED. Fetches the cached list
                      // rather than opening the `AddPicker` modal — see
                      // `TaskDetailSubtaskComposerProps.onOpenAssigneePicker`'s
                      // own docblock.
                      onOpenAssigneePicker: onNeedSubtaskAssignOptions,
                      onPickAssignee: onPickComposerAssignee,
                    }
                  : undefined,
                // ⚠️ FIX ROUND — NEW. Shared by the composer's date field
                // and every row's own — see `TaskDetailSubtaskDatePicker`'s
                // own docblock. The SAME calculator `props.schedule.picker`
                // already carries for the task's OWN due date — now built
                // once as `sharedDatePicker` (this file's own top-of-
                // function block) and reused a second time by the custom
                // fields bag below, rather than a third literal copy here.
                datePicker: sharedDatePicker,
                assignOptions: subtaskAssignOptions,
                assignOptionsLoading: subtaskAssignLoading,
                onNeedAssignOptions: onNeedSubtaskAssignOptions,
                dateOpenLabel: t('subtask_set_due'),
                clearDateLabel: t('clear_date'),
                assigneeOpenLabel: t('subtask_assign'),
                // ⚠️ POPOVER FIX PASS — NEW. Shared by the composer's own
                // assignee popover and every row's own — same cached
                // `assignOptions` list, same generic placeholder the other
                // pickers already use.
                assigneeSearchPlaceholder: t('search'),
                // ⚠️ FIX ROUND — NEW. A row's own "set a deadline"/"assign"
                // — `undefined` alongside `composer` for the identical
                // `viewer_can_edit` gate every other edit door on this list
                // already follows.
                onSetSubtaskDue: task.viewer_can_edit ? onSetSubtaskDue : undefined,
                onSetSubtaskAssignee: task.viewer_can_edit ? onSetSubtaskAssignee : undefined,
                // ⚠️ SUB-TASK PARITY ROUND. `renderSubtasks()`'s own `canEdit`
                // (`task-drawer.js:4925`) — the PARENT's right, which is what
                // decides the grip, the rename box and `data-can-edit`.
                viewerCanEdit: task.viewer_can_edit,
                openLabel: t('subtask_open'),
                nestedLabel: t('nested_subtasks'),
                dragHintLabel: t('drag_hint'),
                renameLabel: t('subtask_rename'),
                onRename: task.viewer_can_edit ? onRenameSubtask : undefined,
                rowMenuLabel: t('row_menu'),
                // ⚠️ NO `viewer_can_edit` GATE ON THE ⋯, DELIBERATELY, AND
                // THIS IS THE ONE PLACE THAT CHANGES. `renderSubtasks()` draws
                // the button on every row and lets `web/menu/row.ts` decide what
                // it OFFERS from `data-can-edit` — which is the whole reason
                // that attribute exists ("the menu would have offered a reader
                // nothing but 'open' on work they own", `:4977`). A reader who
                // may not edit still gets Open, Open in new tab, Open in new
                // window and Copy task link; the prior round's own menu, which
                // could only offer edits, had to be hidden from them instead.
                onRowMenu: onSubtaskRowMenu,
                // ⚠️ THE PRODUCT'S OWN "when" PANEL FOR A ROW — see
                // `TaskDetailSubtasksProps.rowSchedulePicker`. Only while a row
                // has actually asked for it: `useTaskSchedule` is seeded from
                // whichever row `onOpenRowSchedule` last named, so handing the
                // panel over with none open would draw the blank task's.
                rowSchedulePicker:
                  task.viewer_can_edit && scheduleRowId !== null ? rowScheduleHook.picker : undefined,
                onOpenRowSchedule: setScheduleRowId,
                // ⚠️ FIX BATCH V6 — NEW. `task-drawer.js:5392-5406`'s own
                // gate on this same button (`task-steps.js`'s own top
                // docblock states the rule; `task-drawer.js`'s `render()`
                // is what actually applies it, once per task): a reader who
                // may not edit, or an instance with the tasks AI surface
                // switched off, gets no trigger at all — "a control that
                // always answers 403 teaches people the product is broken."
                steps:
                  task.viewer_can_edit && window.TASKS_AI_STEPS === true
                    ? {
                        triggerLabel: t('break_into_steps'),
                        // ⚠️ ALWAYS `false` — `task-steps.js:405-409`'s own
                        // click handler calls `ask(false)` for THIS button
                        // regardless of whether the panel is already open;
                        // only `data-steps-again` ("Suggest more", wired to
                        // `onAskMore` below) ever passes `true`.
                        onAsk: () => onAskSteps(false),
                        busy: stepsBusy,
                        reviewHeading: t('steps_review'),
                        note: t('steps_note'),
                        keepLabel: t('steps_keep'),
                        editLabel: t('steps_edit'),
                        items: stepsItems,
                        onToggleKeep: onToggleStepKeep,
                        onEditTitle: onEditStepTitle,
                        addLabel: t('steps_add'),
                        onAccept: onAcceptSteps,
                        discardLabel: t('steps_discard'),
                        onDiscard: onDiscardSteps,
                        moreLabel: t('steps_more'),
                        onAskMore: () => onAskSteps(true),
                      }
                    : undefined,
              }}
              labelsWall={{
                labels: task.labels,
                addLabel: t('add_label'),
                removeLabel: t('remove_label'),
                emptyLabel: null,
                onOpenPicker: () => openPicker('labels'),
                onRemove: onRemoveLabel,
                // ⚠️ NEW — the inline label picker.
                pickerOptions: pickerOptions,
                pickerLoading: pickerLoading,
                pickerSearchPlaceholder: t('search'),
                pickerEmptyLabel: t('label_no_match'),
                pickerEmptyNoOptionsLabel: t('no_labels_add_below'),
                onPick: onPickLabel,
                newLabel: {
                  namePlaceholder: t('label_name'),
                  onNameChange: (name) => {
                    newLabelName.current = name;
                  },
                  renderColorInput: renderLabelColorInput,
                  submitLabel: t('prompt_add'),
                  onSubmit: onSubmitNewLabel,
                  busy: newLabelBusy,
                  resetKey: newLabelResetKey,
                },
              }}
              dependencies={{
                blockedBy: task.blocked_by,
                blocking: task.blocking,
                labels: {
                  blockedByHeading: t('dependency_blocked_by'),
                  blockingHeading: t('dependency_blocking'),
                  add: t('dependency_add'),
                  remove: t('dependency_remove'),
                  /* ⚠️ ONE EMPTY STATE, NOT TWO — `task-drawer.js:1642`
                     draws `blocked_by_none` ("Nothing is holding this up.")
                     under the FIRST heading and hides the SECOND heading
                     outright when its list is empty (`:1650`). Saying nothing
                     at all, which is what `null` on both did, left an editor
                     staring at two bare headings with no way to tell an empty
                     list from a section that had not loaded. */
                  emptyBlockedBy: t('blocked_by_none'),
                  emptyBlocking: null,
                  blockedByHint: t('blocked_by_hint'),
                  blockingHint: t('blocking_hint'),
                },
                onOpen: onOpenDependency,
                onRemove: onRemoveDependency,
                onAdd: (direction) => openPicker(direction),
                // ⚠️ NEW — the inline add-popover, shared by both
                // directions (one candidate list — see this file's own top
                // docblock on why the same set answers both).
                pickerOptions: pickerOptions,
                pickerLoading: pickerLoading,
                pickerSearchPlaceholder: t('search'),
                onPick: onPickDependency,
              }}
              history={{
                activityLabel: t('activity_tab'),
                filter: historyFilter,
                onFilterChange: (filter) => {
                  setHistoryFilter(filter);
                  void post('/preferences/task-history', { filter });
                },
                filterLabels: { all: t('task_history_all'), comments: t('comments_tab') },
                newestFirst,
                // `paintHistorySort()`'s own rule (`task-drawer.js:2374-2387`): the word is the state, not the act.
                sortLabel: sortWord,
                sortAccessibilityLabel: t('sort_order', { order: sortWord }),
                onToggleSort: () => setNewestFirst((was) => !was),
                comments: commentItems,
                commentLabels: {
                  edit: t('edit'),
                  delete: t('delete'),
                  pin: t('comment_pin'),
                  unpin: t('comment_unpin'),
                  pinned: t('comment_pinned'),
                  personal: t('personal_note'),
                  mentioned: t('comment_mentioned'),
                  react: t('comment_add_reaction'),
                  attachments: ATTACHMENT_LABELS,
                  empty: t('no_comments'),
                  report: t('report'),
                  unknownAuthor: t('comment_unknown_author'),
                },
                timeline,
                timelineEmptyLabel: t('no_activity'),
                // ⚠️ FIXER ROUND — DEFECT 6. `timeline_limit`/`timeline_more`
                // were carried through `reask()`'s own `only` list and never
                // drawn — `task-drawer.js:2194-2198`'s own capped notice.
                timelineCappedLabel:
                  history.more && timeline_limit > 0
                    ? t('timeline_capped', { count: timeline_limit })
                    : null,
                onLoadOlder: history.loadOlder,
                loadOlderLabel: t('task_history_load_older'),
                loadingOlder: history.loading,
                earlierLabel: (count) => t(count === 1 ? 'shared_home_show_more_one' : 'shared_home_show_more_count', { count }),
                moreChangesLabel: (count) => t(count === 1 ? 'desktop_activity_more_changes_one' : 'desktop_activity_more_changes', { count }),
                // ⚠️ FIX BATCH V5b (props contract §4) — no longer a no-op.
                onEditComment: onEditComment,
                commentEditingId: editingComment,
                commentEditor: commentEditorNode,
                onDeleteComment: onDeleteComment,
                onReportComment: (id) => reportContent({ kind: 'comment', id }),
                onToggleCommentPin: onToggleCommentPin,
                onToggleReaction: onToggleReaction,
                onAddReaction: onAddReaction,
                onOpenCommentAttachment: (commentId, attachment) => {
                  const comment = task.comments.find((c) => c.id === commentId);

                  onOpenAttachment(attachment, comment !== undefined ? comment.attachments : [attachment]);
                },
                onDeleteCommentAttachment: (_commentId, attachment) => onDeleteAttachment(attachment),
                composer: (
                  <CommentComposer
                    island={{
                      chrome: task.comment_composer.chrome,
                      labels: rich_editor.labels,
                      seededHtml: '',
                      markdown: '',
                      boxId: task.comment_composer.boxId,
                      valueId: task.comment_composer.valueId,
                      // ⚠️ ALWAYS `true` — unlike the description, this box
                      // is only ever mounted where the whole form would be
                      // (`disabled` below hides it outright otherwise,
                      // matching `task-detail.blade.php:1521`'s own
                      // `hidden` on the WHOLE composer form, gated on
                      // `viewer_can_comment` — `task-drawer.js:5562-5563`).
                      editable: true,
                      peopleUrl: task.space !== null ? `/spaces/${task.space.id}/assignable` : undefined,
                      linksUrl:
                        task.space !== null ? () => `/spaces/${task.space!.id}/notes/link-options` : undefined,
                      /**
                       * ⚠️ ROUND 5 — LOST BEHAVIOUR 4. ON THE COMMENT BOX AND
                       * NOWHERE ELSE — `task-drawer.js:13304`'s own rule: *"The
                       * description is written by one person at a time and
                       * nobody is waiting on it; a comment is the one field in
                       * this panel where knowing that somebody else is
                       * mid-sentence changes what you do next."* The vanilla
                       * bound `input` on the box's `[data-rich-input]` for the
                       * same reason this rides `onInput`: a paste counts and a
                       * held arrow key does not.
                       *
                       * ⚠️ AND THIS IS THE ONLY CALLER. `CommentComposer`
                       * returns `null` outright for a reader without
                       * `viewer_can_comment`, so the box a non-commenter would
                       * announce from is never mounted — the vanilla's own
                       * `el('tasks-drawer-comment-form').hidden` guard, met by
                       * construction rather than restated.
                       */
                      onInput: (markdown) => {
                        setCommentHasText(markdown.trim() !== '');
                        sayTyping();
                      },
                      // ⚠️ NEW — file uploads back, the same two fields the
                      // description's own island carries; see that one's
                      // note. `task.comment_composer.chrome.uploads` is the
                      // gate — this box is unmounted outright for a reader
                      // it would be false for (see `editable`'s own note
                      // just above), so in practice it is always `true`
                      // here, restated rather than relied upon.
                      uploadsUrl: `/items/${task.id}/attachments`,
                      onUploadError: (message) => flash(message, 'danger'),
                    }}
                    // ⚠️ NEW — see the description's own `TaskRichBox`'s
                    // identical `rows` prop, a few hundred lines up: the SAME
                    // `narrow` state, the same 3-below/5-above split.
                    rows={narrow ? 3 : 5}
                    hasText={commentHasText}
                    personal={commentPersonal}
                    onPersonalChange={setCommentPersonal}
                    busy={commentBusy}
                    disabled={!task.viewer_can_comment}
                    onSubmit={onPostComment}
                  />
                ),
              }}
              time={{
                // ⚠️ FIXER ROUND — DEFECT 4, loss 1.
                viewerCanLog: task.viewer_can_log_time,
                taskId: task.id,
                entries: timeEntries,
                totalMinutes: task.time_total_minutes,
                formatMinutes: formatTimeAmount,
                emptyLabel: t('no_time_logged'),
                deleteLabel: t('delete'),
                /* ⚠️ THE VANILLA'S OWN FOUR STRINGS — `task-detail.blade.php:
                   860-868`. The placeholder on the amount field is
                   `app.time_placeholder` (`90, 1h30, 1.5h`), which teaches the
                   grammar `TaskTimeAmount.parseTimeAmount()` actually accepts;
                   "Minutes" advertised one form out of seven and left the rest
                   to be found by being refused. Each field's accessible NAME is
                   its own word, never the placeholder. */
                notePlaceholder: t('time_note'),
                noteLabel: t('time_note'),
                minutesPlaceholder: t('time_placeholder'),
                minutesLabel: t('time_amount'),
                datePlaceholder: t('time_date_placeholder'),
                dateLabel: t('time_date'),
                renderDateInput: renderTimeEntryDateInput,
                logLabel: t('log_time'),
                startLabel: t('run_start'),
                stopLabel: t('run_stop'),
                discardLabel: t('run_discard'),
                unattendedLabel: t('timer_unattended'),
                elsewhereLabel: t('timer_elsewhere'),
                amountInvalidLabel: t('time_not_understood'),
                run: timeRun,
                defaultEntryDate: today,
                parseAmount: parseTimeAmount,
                onDeleteEntry: onDeleteTimeEntry,
                onStartTimer: onStartTimer,
                onLogTime: onLogTime,
                onStopTimer: onStopTimer,
                onDiscardTimer: onDiscardTimer,
              }}
              deleteDialog={{
                open: deleteOpen,
                title: t('delete_title'),
                body: deleteBodyParts.join(' '),
                note: deleteNoteParts.length === 0 ? undefined : deleteNoteParts.join(' '),
                confirmLabel: deleteHasSubtasks ? tChoice('delete_take', deleteAsked) : t('delete_go'),
                cancelLabel: t('confirm_cancel'),
                keepLabel: deleteHasSubtasks ? tChoice('delete_keep', deleteAsked) : undefined,
                onKeep: deleteHasSubtasks ? onKeepSubtasksAndDelete : undefined,
                onConfirm: onConfirmDelete,
                onCancel: () => setDeleteOpen(false),
              }}
              mergeDialog={{
                open: mergeOpen,
                phase: mergePhase,
                title: t('merge_duplicate'),
                cancelLabel: t('confirm_cancel'),
                searchPlaceholder: t('search'),
                onQueryChange: onMergeQueryChange,
                state: mergeState,
                options: mergeOptions,
                onPick: onPickMerge,
                sentence: mergeSentence,
                moves: mergeMoves,
                /**
                 * ⚠️ ROUND 5 — LOST BEHAVIOUR 2. `lang/en/app.php:4826`'s
                 * `merge_bin_note` — *"Restoring it later gives back the task,
                 * not the conversation."* — live in all three locales and read
                 * by nothing since the port. It is the one fact a reader cannot
                 * infer from the numbers above it: `merge_sentence` says where
                 * the absorbed task GOES, and the move lines say what travels;
                 * neither says what an undo would fail to bring back.
                 *
                 * ⚠️ UNCONDITIONAL, AND THAT IS `lang/en/app.php:4818`'s OWN
                 * INSTRUCTION, not an omission here: it is shown EVERY time,
                 * never only when there is a thread to lose. A warning that
                 * appears exactly when it is deserved teaches a reader to read
                 * its absence as "nothing to lose here" — which is a claim the
                 * preview's counts are not making.
                 */
                binNote: t('merge_bin_note'),
                swapLabel: null,
                onSwap: () => undefined,
                onBack: () => setMergePhase('pick'),
                backLabel: t('confirm_cancel'),
                goLabel: t('merge_duplicate'),
                busy: mergeBusy,
                onConfirm: onConfirmMerge,
                onCancel: () => setMergeOpen(false),
              }}
              // ⚠️ A REAL MODAL OVER THE WINDOW, NOT A SCRIM INSIDE THE
              // COLUMN — see `hoistDialog` above.
              hoistDialog={hoistDialog}
              // ⚠️ FIX BATCH V5b (props contract §1, §2) — `sectionPickerHeading`
              // and `sourceHeading` are GONE: the section picker moved onto
              // each board's own row (`boards.sectionLabel` above is its
              // accessible name now) and Source draws no heading at all — a
              // head line, not a section (see `TaskDetailSourceProps`'s own
              // docblock).
              labels={taskDetailViewWords(t)}
              glyphs={{
                dateEmpty: DATE_EMPTY,
                datePlus: DATE_PLUS,
                dateClear: DATE_CLEAR,
                chevron: icon('fas fa-chevron-right'),
                add: icon('fas fa-plus'),
                remove: icon('fas fa-xmark'),
              }}
              icon={icon}
              testID="task-detail"
            />
          </div>
        </div>
      </div>

      {/* ⚠️ ONE KIND LEFT, NOT TWO — AND NOT EIGHT.
          `people`/`boards`/`labels`/`blocked_by`/`blocking` moved to the
          inline popovers `TaskDetailView`'s own `PopoverField`/`PopoverList`
          draw, and the sub-task composer's/every row's own assignee door
          moved to a SEPARATE inline popover off its own cached list — see
          this file's own top note on the picker state above.
          ⚠️ AND NOW `assignee` HAS FOLLOWED THEM. The property grid's own
          ASSIGNEE row was the fifth and last of this page's pickers still
          opening a centred overlay; it is `AssigneeRow`'s own inline
          `PopoverField` now, fed by `people.onPickAssignee` above. Nothing
          about the FETCH changed — `openPicker('assignee')` still fills the
          same `pickerOptions` — only where the list is drawn.
          ⚠️ `parent` STAYS, and it is not an oversight: "Convert to >
          Subtask" is opened from the ⋯ row menu, which is itself a flyout —
          there is no anchor on the page to hang a popover under. This
          overlay is its only surface, and `AddPicker.tsx` itself stays
          untouched. */}
      {picker === 'parent' && (
        <AddPicker
          // ⚠️ FIX BATCH V4, KEY ADDED IN V5. `web/menu/row.ts`'s own flyout
          // draws no modal title at all — the row it opened FROM already
          // says "Subtask" — so this overlay is a heading with no vanilla
          // sentence to inherit. V4 reported the gap and reused
          // `convert_subtask` ("Subtask") rather than invent English; the key
          // now exists in all three locales.
          title={t('convert_subtask_title')}
          searchPlaceholder={t('search')}
          cancelLabel={t('confirm_cancel')}
          loading={pickerLoading}
          options={pickerOptions}
          onClose={closePicker}
          onPick={onPickParent}
          testID="task-add-picker"
        />
      )}
    </>
  );
}

/**
 * The comment composer — the product's own rich editor now, matching
 * `task-detail.blade.php:1521-1574`'s box. `props.island` is built by
 * `TaskSurface` itself (see the `composer:` prop above); this component
 * only decides whether to draw it at all — `task-detail.blade.php`'s own
 * `hidden` on the WHOLE form, gated on `viewer_can_comment`
 * (`task-drawer.js:5562-5563`) — and draws the Post button beside it,
 * ABSENT until the box holds something (`task-drawer.js:3942`'s own
 * `offerSubmit()`, which sets `button.hidden`, ported as `props.hasText`).
 */
function CommentComposer(props: {
  island: TaskRichBoxIsland;
  /** ⚠️ NEW — forwarded straight to `TaskRichBox`'s own `rows` prop; see that file's own docblock. */
  rows?: number;
  hasText: boolean;
  /** The "Personal note" switch: what is being written is for its writer alone. */
  personal: boolean;
  onPersonalChange: (next: boolean) => void;
  busy: boolean;
  disabled: boolean;
  onSubmit: () => void;
}): React.ReactElement | null {
  const tokens = useTokens();

  // ⚠️ A PERSONAL NOTE CARRIES NO FILES, and the box is built once, so its file
  // routes are switched off in place (`setBoxUploads`) and the files already
  // picked are dropped from the tray, or they would ride the post into a 422.
  useLayoutEffect(() => {
    setBoxUploads(document.getElementById(props.island.boxId), props.island.chrome.uploads === true && !props.personal);

    if (props.personal) richEditor()?.clearFiles(props.island.boxId);
  }, [props.personal, props.island.boxId, props.island.chrome.uploads]);

  // A personal note says so where it is typed: the box's own placeholder becomes the switch's hint.
  useLayoutEffect(() => {
    const field = document.getElementById(props.island.boxId)?.querySelector<HTMLElement>('[data-rich-input]');
    if (!field) return undefined;
    // The plain words are kept ON the field: a second run while the hint is up must not take the hint for them.
    const plain = field.dataset.placeholderPlain ?? field.getAttribute('data-placeholder') ?? '';
    field.dataset.placeholderPlain = plain;
    field.setAttribute('data-placeholder', props.personal ? t('personal_note_hint') : plain);
    return undefined;
  }, [props.personal, props.island.boxId]);

  if (props.disabled) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* `data-personal` is app-drawer.css's hook: the box takes the gold tint a personal row has. */}
      <div data-personal={props.personal ? 'true' : undefined}>
        <TaskRichBox island={props.island} rows={props.rows} testID="task-comment-composer" />
      </div>
      {/* ⚠️ ABSENT UNTIL SOMETHING HAS BEEN WRITTEN, not merely disabled —
          `task-detail.blade.php:1554-1560`'s own note on the vanilla's
          `hidden` button: "At rest the comment field is one line reading
          'Write a comment'; a Post button under it made an empty field look
          like a form left half-filled. It arrives with the first character."
          A disabled button drawn in full `--accent` said the opposite of what
          it meant — it read as the one thing to press on an empty box.

          ⚠️ THE WRAPPER GOES WITH IT, not just the button: the column's own
          `gap: 8` counts an empty `<div>` and would leave the space the
          button used to occupy under the box. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        {props.hasText ? (<>
          {/* ⚠️ `--accent` ON `--on-accent`, NOT `#2451ff` ON `#fff`. The
              vanilla's own button is `nl-btn nl-btn-primary nl-btn-sm`
              (`task-detail.blade.php:1571-1574`), and `.nl-btn-primary`
              (`dispatch-shell.css:216-220`) is `background: var(--accent);
              color: var(--on-accent)`. `#2451ff` is not a value this product's
              palette holds anywhere — and a fixed white on a fixed blue also
              ignored the dark theme, where `--on-accent` inverts to `#0d1017`
              (`config/theme.php:205-229`). The 9px radius and the .62rem/1.05rem
              padding are `.nl-btn`'s own (`dispatch-shell.css:190-204`), as is
              the .84rem/700 type. */}
          <button
            type="button"
            disabled={props.busy}
            onClick={props.onSubmit}
            style={{
              border: '1px solid transparent',
              borderRadius: 9,
              padding: '0.62rem 1.05rem',
              background: tokens.accent,
              color: tokens['on-accent'],
              cursor: 'pointer',
              fontSize: '0.84rem',
              fontWeight: 700,
              letterSpacing: '.01em',
            }}
            data-testid="task-comment-submit"
          >
            {t('post_comment')}
          </button></>) : null}
        {/* ⚠️ ALWAYS DRAWN, UNLIKE POST: the first keystroke sends the typing
            notice, so the switch must be reachable before there is any text. */}
        <Toggle
          label={t('personal_note')}
          hint={t('personal_note_hint')}
          icon={icon('fas fa-lock')}
          value={props.personal}
          onChange={props.onPersonalChange}
          testID="task-comment-personal"
        />
      </div>
    </div>
  );
}

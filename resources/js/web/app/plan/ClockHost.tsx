/**
 * `/plan`'s right-hand clock — the Tier B container for
 * `agenda.blade.php`'s planner branch (`plan.blade.php:1177-1236`'s own
 * `.tasks-plan-clock.tasks-calendar-scope`). Batch 13c, after 13a (props/
 * transport) and 13b (the backlog).
 *
 * ⚠️ A COMPOSITION, NOT A PORT — §4.13.1's own correction, measured
 * 2026-09-15: the hour grid is ALREADY PORTED (`ui/app/mine/MineAgendaGrid/
 * Block/Fold/Composer.tsx`, `agendaCalc.ts`, `web/app/mine/agendaDrag.ts`,
 * `useMineAgendaZoom/Now/Compose.ts` — all drawn from and imported into this
 * file UNCHANGED, never forked). This file adds exactly what `/mine`'s own
 * `AgendaHost.tsx` does not need: drops from the backlog
 * (`planClockDrag.ts`/`planClockSlot.ts`, both new), reads `page.band`
 * (`PlannerController::allDayBand()`, the coordinator's own file) instead of
 * drawing `/mine`'s own uncapped `MineAgendaBand.tsx`, and listens for
 * `tasks:block-created` (`PlanAtHost.tsx`, batch 13d's own "plan at a time"
 * modal, which cannot draw a chip on DOM it does not own — see this file's
 * own listener, below, and `planner.js:1538-1633`, the reference for what it
 * does once a booking lands: draw the chip, count it onto the backlog row
 * (13b's own DOM — a disclosed gap, not reproduced here), ask `/plan/head`
 * again (`props.onPlanChanged`)).
 *
 * ⚠️ THREE WORDS/SENTENCE SOURCES, NEVER `PijuT` FOR THE SENTENCE ITSELF —
 * three rounds of correction from the coordinator, recorded here so a later
 * edit does not undo any of them:
 *   1. `page.band.moreLabel`/`.lessLabel` — `PlannerController::allDayBand()`,
 *      `trans_choice('app.plan_allday_more', …)`/`__('app.plan_allday_less')`.
 *   2. `page.dayEmptyText` — the whole-clock-empty sentence, `null` when the
 *      day has anything on it; already includes the AI half.
 *   3. `page.agendaWords.*` — the same ten-key bundle `MineScreen::
 *      calendarChrome()` builds for `/mine` (`app/Services/Mine/
 *      MineScreen.php:2381-2392`), because `all_day`/`show_earlier_hours`/
 *      `hide_earlier_hours`/`show_later_hours`/`hide_later_hours`/
 *      `nothing_due`/`agenda_zoom*`/`run_presence_label` are ALL root-group
 *      keys — `PijuT` returns any of them as its own key.
 * Everything else this file draws through `t()` (`row_menu`, `time_block`,
 * `new_task`, `compose_mode`, the priority/type words, `run_start`/`stop`/
 * `discard`, `duration_unit_*`) is confirmed present in the `js` group.
 *
 * ⚠️ THIS FILE NEVER EMITS `data-agenda-canvas` — the one hard constraint
 * every piece of this clock was built under. `web/drawer.ts` used to
 * lazy-import `agenda.js` on THIS VERY PAGE for `web/schedule/picker.ts`'s
 * minute arithmetic, and that file's drag half bound to anything carrying
 * that attribute; `agenda.js` is deleted now (`web/drawer.ts`'s own top
 * docblock — `picker.ts` reads `ui/app/mine/agendaCalc.ts` instead), and so is
 * `agenda-now.js`, which round 6 (2026-09-18) took: it returned unless
 * `.tasks-agenda` existed, and nothing has rendered that since the port. No
 * vanilla module is lazy-imported here any more. `MineAgendaGrid.tsx`
 * (reused below) only ever writes `data-mine-agenda-canvas` — a different
 * attribute, never a collision.
 *
 * ⚠️ THE ZOOM/NOW/REVEAL/DRAG HOOKS ARE REUSED BY SHARING THEIR MARKER, NOT
 * BY PARAMETERISING THEM. `useMineAgendaZoom`/`useMineAgendaNow`/
 * `useMineAgendaReveal`/`armMineAgendaDrag` (`web/app/mine/`) hard-code their
 * own query selectors — `[data-mine-agenda-scope]`, `[data-mine-agenda-
 * canvas]` — rather than taking one as an argument. Real reuse (not a fork)
 * therefore means this screen's own scope root and `MineAgendaGrid`'s own
 * canvas carry the SAME markers `/mine` uses. Safe — `/mine` and `/plan` are
 * never mounted in the same document — but worth naming: if that is
 * undesirable, the fix is a selector parameter on those files, which this
 * batch does not own. See this batch's own report.
 *
 * ⚠️ NO `data-planner` EITHER. Blade's canvas carries it so `planner.js`
 * knows which behaviour to bind on a template several pages share
 * (`agenda.blade.php:411`); `App/Plan` is its own component, never
 * `App/Mine`'s, so which page this is is not a fact the DOM needs to state —
 * the same reasoning `PlannerController::show()`'s own docblock gives for
 * shipping no `planner` flag on the wire at all.
 *
 * ⚠️ TWO PERMISSIONS THAT LOOK ALIKE AND ARE NOT —
 * `TimeBlockChip.php:211`/`:219`. `block_task_do` (finish — an editor's
 * right) gates the ⋯'s "Mark done", reached through `web/menu/row.ts` off the
 * row-menu dispatch below; `block_task_time` (the ▶ — a commenter's right)
 * gates the run cluster this file builds directly, mirroring
 * `AgendaHost.tsx`'s own `canRun` formula field for field. Never collapsed
 * into one `canEdit`.
 *
 * ⚠️ THREE REPRODUCED DEFECTS, FIXED 2026-09-15 — recorded here so a later
 * pass does not re-open any of them:
 *   1. A block chip's own press now opens the REACT TASK PANEL
 *      (`openDrawer()`, `web/seams.ts`), never `router.visit()` — Blade's
 *      `/plan` opened `task-drawer.js`'s drawer off `data-block-task`, and a
 *      full navigation on an Inertia page is the ONE thing that screen never
 *      did. `onOpenBlock()` below reads `wire.block_task`, the identical
 *      field the ▶ run cluster already reads a few lines down — never
 *      `open_url`, which `TimeBlockReader::openUrlFor()`/`taskIdFor()` both
 *      resolve off the SAME `visibleTaskId()` call: present together, null
 *      together. There is no "id absent, url present" case on this wire, so
 *      no `open_url` fallback is drawn — one would be dead code pretending
 *      to guard a real gap.
 *   2. `onOpenEvent` — absent until now — is wired onto BOTH
 *      `PlanClockAllDayBand` and `MineAgendaGrid` below, the same optional
 *      prop `AgendaHost.tsx` already fills; a press on a timed OR an all-day
 *      Google chip opens the shared meeting dialog (`eventDetailStore`'s
 *      `openEvent`, drawn by `EventDetailDialogHost`).
 *   3. The composer, its hover ghost AND the backlog→clock drop ghost are
 *      now portaled onto the CANVAS node (`createPortal`, `AgendaHost.tsx`'s
 *      own `composerNode`/`ghostNode` pattern) instead of rendered inline in
 *      `styles.body` — that wrapper spans gutter+canvas, and all three are
 *      `left: 0; right: 0`, so all three used to resolve against the WIDER
 *      box and spill 62px into the hour-label gutter. The drop ghost carries
 *      no `day` of its own (`dropGhost`'s own state, below `bandExpanded`)
 *      because this page draws exactly one canvas — its portal target is
 *      resolved off `page.shownDay`, the same key `column`/`buildTimedBlocks()`
 *      already treat as "the" canvas.
 *
 * ⚠️ PART 2 — PLAN §11c (owner, 2026-09-29): NO MENU. A backlog row dropped
 * on an hour books a block (`bookBlock()`); a due-time chip moves its
 * deadline (`POST /items/{id}/schedule`); ⌥ held picks the other write
 * (`planClockDropBooks()`). The ghost says which, and the drop offers Undo.
 * Resize grips on editable task chips stay with `agendaDrag.ts` (duration);
 * body-drags stay with `planClockDrag.ts` so the two never double-write.
 * `PlannerController::dayChips()` ships `can_edit: true` so grips draw.
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { router, usePage } from '@inertiajs/react';
import { createPortal } from 'react-dom';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '../../../ui/tokens';
import { MineAgendaGrid, type MineAgendaColumn, type MineAgendaTimedBlock } from '@piju/ui/components/app/mine/MineAgendaGrid';
import { MineAgendaFold } from '@piju/ui/components/app/mine/MineAgendaFold';
import { MineAgendaComposerGhost } from '../../../ui/app/mine/MineAgendaComposer';
import { QuickCreateAnchor, quickCreateVocabulary } from '../mine/QuickCreateAnchor';
import { useQuickCreateSpaces } from '../mine/useQuickCreateSpaces';
import { useQuickCreateFields } from '../mine/useQuickCreateFields';
import { revealAgendaSlot } from '../mine/revealAgendaSlot';
import { type MineCalendarChipShape, type MineCalendarChipVocabulary } from '../../../ui/app/mine/MineCalendarChip';
import { PlanClockAllDayBand } from '@piju/ui/components/app/plan/PlanClockAllDayBand';
import { remainingMinutesFor } from '@piju/ui/components/app/plan/planRow';
import { DAY_MINUTES, blockHeight, blockTop, clampLength, hhmm, layout, minutesAt, minutesOf, rowTopsFrom, snap } from '../../../ui/app/mine/agendaCalc';
import type { RunChipProps } from '@piju/ui/components/app/run/RunChip';

import type { MineCalendarChip as MineCalendarChipWire, MineCalendarProps, MineDayAgenda } from '../mine/props';
import { resolveMineCalendarChip, type MineCalendarChipSpaceContext } from '../mine/CalendarHost';
import {
  armMineAgendaDrag,
  disarmMineAgendaDrag,
  MINE_AGENDA_CANVAS_SELECTOR,
  type MineAgendaBlockMove,
  type MineAgendaBlockResize,
  type MineAgendaChipResize,
  type MineAgendaChipSchedule,
  type MineAgendaDragHandlers,
} from '../mine/agendaDrag';
import type { UseMineAgendaZoomResult } from '../mine/useMineAgendaZoom';
import { useMineAgendaNow, useMineAgendaReveal } from '../mine/useMineAgendaNow';
import { useMineAgendaCompose, type MineAgendaCreatedBlock, type MineAgendaCreatedTask } from '../mine/useMineAgendaCompose';
import { useMineRowMenu } from '../mine/useMineRowMenu';
// "Plan time…" — the same function `/mine`'s own agenda registers, and the
// registry `web/menu/row.ts` reads it out of at press time.
import { mineAgendaPlanFor } from '../mine/agendaPlan';
import { setAgendaPlanFor } from '../../planFor';
import type { RunHostParts } from '../run/RunHost';
import { usePlanFreeTime } from './planFreeTime';
import { armPlanClockDrop, disarmPlanClockDrop, planClockDropSays, type PlanClockDropHandlers } from './planClockDrag';
import { offer as offerUndo } from '../../undo';
import { post } from '../../write';
import { bookBlock, scheduleTaskOnClock } from './planBook';
import { openEvent as openEventDetail } from '../../chrome/eventDetailStore';
import { flash, openDrawer } from '../../seams';
import { t } from '../../t';

// ─────────────────────────────────────────────────────────────────────────
// The wire — `PlannerController::show()`'s own keys this file reads.
// `agenda` reuses `/mine`'s exact type (`DayAgenda::forWindow()` is the
// shared entry point both controllers call); `band`/`agendaWords` are the
// coordinator's own additions, shaped identically to their `/mine` twins
// (`MineScreen::calendarChrome()`'s `agenda` bundle); the rest are
// `/plan`-only.
// ─────────────────────────────────────────────────────────────────────────

/** `PlannerController::allDayBand()` — the server's own filter/sort/cap. See `PlanClockAllDayBand.tsx`'s own top docblock. */
export interface PlanClockBandWire {
  shown: MineCalendarChipWire[];
  rest: MineCalendarChipWire[];
  moreLabel: string;
  lessLabel: string;
}

/** `page.agendaWords` — key-for-key what `MineScreen::calendarChrome()` builds for `/mine`, per `PlannerController`'s own `test_the_clock_words_match_my_tasks_key_for_key`. Passed straight through to the Mine components below; never remapped, never added to. */
export interface PlanClockAgendaWords {
  allDay: string;
  showEarlierHours: string;
  hideEarlierHours: string;
  showLaterHours: string;
  hideLaterHours: string;
  nothingDue: string;
  agendaZoom: string;
  agendaZoomIn: string;
  agendaZoomOut: string;
  runPresence: string;
}

export interface ClockHostPageProps {
  agenda: MineDayAgenda;
  band: PlanClockBandWire;
  agendaWords: PlanClockAgendaWords;
  timeBlocks: boolean;
  blockLogTime: boolean;
  canEdit: boolean;
  /** `Y-m-d` — the day on screen. */
  shownDay: string;
  isToday: boolean;
  /** Not drawn by this file (the stepper's own — 13c2) — accepted for an accessible label on the scope root. */
  dayLabel?: string;
  /** The whole-clock-empty sentence, already including the AI half where usable — `null` whenever the day has anything on it. See this file's own top docblock. */
  dayEmptyText: string | null;
  newTaskMinutes: number | null;
  /**
   * `PlannerController::show()`'s own `planEstimates`/`plannedMinutes`
   * (`:459`/`:469`) — one entry per backlog task, absent/0 where nobody has
   * estimated or nothing is planned yet. Keyed by task id, exactly as the
   * wire sends them; read through `remainingMinutesFor()` (`ui/app/plan/
   * planRow.ts`) for both the drag ghost and the drop itself, so a dropped
   * row books what is actually LEFT of its estimate rather than always the
   * composer's own default length.
   *
   * ⚠️ OPTIONAL, AND THE DEGRADED READING IS SAFE. `screens/App/Plan.tsx` —
   * a sibling batch's file, not this one's to edit — does not forward either
   * key onto this prop today (its own docblock names both as deliberately
   * left off pending a reader). Absent, `remainingMinutesFor()` falls back
   * to exactly the OLD behaviour (`newTaskMinutes` alone) rather than
   * throwing or booking a wrong length — see this batch's own report.
   */
  planEstimates?: Record<number, number>;
  plannedMinutes?: Record<number, number>;
  /** The reader's work window in minutes — the free-time labels' frame (plan §11). Absent, no labels or folds. */
  workWindow?: { start: number; end: number };
  /** Each backlog row's due date/time, keyed by task id — what a drop's Undo puts back (plan §11c). */
  dues?: Record<number, { date: string | null; time: string | null }>;
  /** Where a task composed on this clock goes — `route('app.items.open', ...)`'s own space, 0 for "nowhere yet". */
  personalSpaceId: number | null;
  /**
   * ⚠️ RECEIVED, NOT DRAWN. Neither has a use inside this file that this
   * batch could find — see this batch's own report, which names both as
   * either dead-for-this-file or a candidate for the head/backlog instead.
   * Typed loosely on purpose rather than guessed at.
   */
  planFacts?: unknown;
  bookend?: unknown;
  /**
   * ⚠️ NOT ON THE WIRE TODAY — `PlannerController::show()` sends neither
   * key (checked directly against its own prop list). `resolveMineCalendarChip()`
   * degrades safely with `undefined`/`[]` (a chip with no `assignedTo`/
   * `labelIds` resolves to `assignee: null`/`labels: []`, never a crash), so
   * this file accepts both as optional rather than requiring a controller
   * change it does not own. See this batch's own report.
   */
  people?: MineCalendarProps['people'];
  labels?: MineCalendarProps['labels'];
}

export interface ClockHostProps {
  page: ClockHostPageProps;
  icon: (glyph: string) => React.ReactNode;
  /**
   * The one run on the page — `screens/App/Plan.tsx`'s own single `RunHost`
   * mount, wrapping the whole page tree. This host used to mount its own
   * `RunHost` (seeded from `page.openRun`, since removed) and so did
   * `PlanHeadHost.tsx`/`PlanCloseHost.tsx` — three independent copies of one
   * fact, `RunHost.tsx`'s own docblock's exact "free to disagree with
   * itself" warning: pressing ▶ on a block chip here updated only THIS
   * host's own clock, leaving the head's presence line — the page's only run
   * indicator — blank. `Plan.tsx` now hands every consumer the SAME `parts`.
   */
  runParts: RunHostParts;
  /**
   * The agenda's hour-height, OWNED BY THE PAGE AND NOT BY THIS HOST.
   *
   * ⚠️ THIS HOST CALLED `useMineAgendaZoom()` ITSELF AND THAT WAS A DUPLICATE.
   * `plan.blade.php:616` puts `@include('app.partials.agenda-zoom')` inside
   * `.tasks-plan-tools` — the HEAD — and the Blade page draws exactly one
   * stepper, so `PlanHeadHost` owns the control and was calling the hook too.
   * Two instances meant two independent `step`/`hourHeightPx` `useState`s over
   * one `app.agenda.zoom` key, two writers of the same `--agenda-hour`, and
   * two sets of `wheel`/`gesture` listeners on the same scope element — so a
   * pinch stepped the zoom twice and a press on the head's stepper left this
   * grid's own state stale.
   *
   * ⚠️ AND THE KEY IS DELIBERATELY PAGE-LESS. `agenda-zoom.js` keeps the step
   * under `tasks.agenda.zoom` with no page in it — `plan.blade.php:608-614`
   * states why: the two clocks are the same clock at the same size in front of
   * the same eyes. That is an argument for ONE reader of it per document, not
   * for two that happen to agree at rest.
   *
   * `screens/App/Plan.tsx` calls the hook once and hands the result to both.
   */
  zoom: UseMineAgendaZoomResult;
  /** `MineAgendaBlockProps.textScale`/`MineAgendaComposerProps.textScale`, forwarded — `Plan.tsx` measures it once, the same way it calls `useMineAgendaZoom()` once. */
  textScale?: number;
  /**
   * Fired after any write this file makes that could move the plate's own
   * figures — a drop, a compose, a block move/resize, a refusal reverted.
   * `ClockHost.tsx` owns none of `/plan/head`'s own refetch (13c2's plate
   * does); this is only the signal, mirroring `planner.js`'s own exported
   * `refreshHead`/`book` seam for `run-chip.js` and the auto-plan panel.
   */
  onPlanChanged?: () => void;
}

function chipVocabulary(): MineCalendarChipVocabulary {
  return {
    rowMenu: t('row_menu'),
    typeMilestone: t('type_milestone'),
    typeApproval: t('type_approval'),
    // `app.google_event` is a ROOT-group key, absent from `js` — the same
    // stand-in `MineCalendarChip.tsx`'s own docblock names and `AgendaHost
    // .tsx` already uses: the nearest existing `js` key, never invented
    // English.
    googleEvent: t('event_calendar'),
    timeBlock: t('time_block'),
    repeats: t('repeat'),
    timeBlockDone: t('time_block_done'),
    priorityUrgent: t('priority_urgent'),
    priorityHigh: t('priority_high'),
    priorityMedium: t('priority_medium'),
    priorityLow: t('priority_low'),
    durationUnitHour: t('duration_unit_hour'),
    durationUnitMinute: t('duration_unit_minute'),
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Overrides — `AgendaHost.tsx`'s own shape, narrowed: one day only, so an
// override never carries a `due`/`day` change, only `time`/`minutes` (a
// chip) or `start`/`minutes` (a block). `blockOverride` covers a wire block
// moved/resized on the canvas; `chipOverride` covers a task chip moved
// (a drop that moves the due time) or resized (grips).
// ─────────────────────────────────────────────────────────────────────────

interface ChipOverride {
  time?: number | null;
  minutes?: number;
}

interface BlockOverride {
  start?: number;
  minutes?: number;
}

/**
 * A block or task chip this session created (composer or a backlog drop) and
 * that has not yet reached `page.agenda` — there is no live/redraw channel on
 * this page, so it stays local until the next full load. See this batch's own
 * report.
 *
 * ⚠️ `blockId`/`taskId` ARE THE OVERRIDE KEYS, AND EXACTLY ONE OF THEM IS
 * EVER SET — a local entry is either a block (`bareBlockChipShape()`, keyed
 * `block-<id>`) or a composer-made task chip (`taskChipShape()`, keyed
 * `task-<id>`), never both. They are carried as their own numeric fields
 * rather than parsed back out of `key` or off `chip.blockId` (a STRING, for
 * the DOM attribute's sake), because `buildTimedBlocks()` below looks the
 * entry up in `blockOverride`/`chipOverride`, both of which key on a number.
 */
interface LocalTimedEntry {
  key: string;
  blockId: number | null;
  taskId: number | null;
  start: number;
  minutes: number;
  chip: MineCalendarChipShape;
}

const EMPTY_SPACE_CONTEXT: MineCalendarChipSpaceContext = { spaces: [], home: null, personalLabel: '', here: null };

/**
 * `web/app/mine/agendaDrag.ts:222`'s own `DRAGGING_CLASS`, restated — that
 * constant is not exported, and the two must not drift.
 *
 * ⚠️ THIS IS THE ONE `live.js` READS. Its `busy()` (`:333-347`) defers a
 * socket refresh while `document.body` carries it, which is what stops
 * somebody else's change redrawing this clock under a reader's own gesture.
 */
const PLAN_CLOCK_DRAGGING_CLASS = 'tasks-dragging';

/**
 * Say whether a backlog→clock drop is in flight, in the one place every drag
 * engine in this product says it.
 *
 * ⚠️ NEVER A COUNTER, AND NEVER A TOGGLE. `agendaDrag.ts` writes the same
 * class with a bare add/remove, and two gestures cannot overlap: a pointer is
 * captured for the whole of one. A count here and a bare remove there would
 * disagree the first time the two ever met.
 */
function markPlanClockDragging(dragging: boolean): void {
  if (dragging) {
    document.body.classList.add(PLAN_CLOCK_DRAGGING_CLASS);

    return;
  }

  document.body.classList.remove(PLAN_CLOCK_DRAGGING_CLASS);
}

/**
 * `web/viewRefresh.ts`'s own `READY_EVENT`, as a literal — the object that
 * would carry the name is exactly the object that is not there yet.
 * `useMineLive.ts` keeps the same literal for the same reason.
 */
const VIEW_REFRESH_READY_EVENT = 'tasks:view-refresh-ready';

interface ViewRefreshSeam {
  adopt?(reask: () => void): () => void;
}

/**
 * Let this screen answer for its own redraw — now, or the moment
 * `web/viewRefresh.ts` loads.
 *
 * ⚠️ WHY `/plan` NEEDS THIS AT ALL, AND WHY ROUND 3 IS WHEN IT STARTED TO.
 * `web/menu/row.ts`'s every write ends in `thenReload()`, which asks
 * `TasksViewRefresh.refresh()`; that function looks for one of its four
 * `ROOTS` selectors and this page draws none of them — `Plan.tsx` renders
 * `class="tasks-plan-clock tasks-calendar-scope"`, and the root is
 * `.tasks-calendar`. Nothing here had ever adopted either, so the refresh
 * rejected and `web/menu/row.ts`'s `.catch` floor called
 * `window.location.reload()`: the clock's scroll, the hour height and the
 * backlog's open tab all thrown away. `runPlanRow()` sixty lines below that
 * floor refuses to discard exactly those, in as many words — "the whole
 * reason `/plan` is a page you stay on" — so the page already had the
 * argument, and only the row menu's own writes disagreed with it. Giving this
 * screen "Plan time…" made a reader meet that reload for the first time on a
 * row that had never worked before, which is how it was found.
 *
 * ⚠️ IT ADOPTS ALWAYS, NOT "ONLY WHERE IT CAN RE-ASK", because it can always
 * re-ask: the reask below is an Inertia visit to this page's own URL, which
 * `/plan` answers with fresh props whatever state the screen is in. The
 * alternative reading — adopt only for the writes this host itself makes —
 * would leave every OTHER row-menu act on this page (complete, delete,
 * convert, a quick date) still reloading, and those are the same reader's
 * same scroll.
 *
 * ⚠️ AND ADOPTING IS ALSO WHAT LETS `live.js` SUBSCRIBE HERE (`live.js:914`
 * gates a rootless page's channel on `TasksViewRefresh.adopted()`), so this
 * screen gains live updates it did not have — and with them the hazard every
 * live screen has: somebody else's change arriving mid-gesture and redrawing
 * the clock under the reader's own pointer. **That is already gated, by the
 * gate `live.js` has always had rather than by anything new here.** Its
 * `busy()` (`:333-347`) defers a refresh while `document.body` carries
 * `tasks-dragging`, and every gesture on this page marks it:
 *
 *   - Moving or resizing a block, and moving or resizing a bare timed chip,
 *     are all `web/app/mine/agendaDrag.ts`'s, armed below at
 *     `armMineAgendaDrag(containerNode, handlers)`. That file writes the class
 *     itself (`DRAGGING_CLASS`, `:222`), and its own suite pins all four
 *     families doing so (`agendaDrag.test.ts`'s "body.tasks-dragging — seams
 *     review #7"). Covered the moment this screen adopted, with nothing to add.
 *   - The backlog→clock drop is the one that was not: `planClockDrag.ts`
 *     tracks on `document` and by its own contract "reports facts, never
 *     touches the DOM". So this file writes the mark for it, in the handlers
 *     that already draw that gesture's ghost — see `markPlanClockDragging()`
 *     above and its two call sites. The SAME class, never a second mechanism.
 *
 * What `/plan` does NOT have is `useMineLive`'s 120 ms coalescing window and
 * its retry-while-busy loop; `live.js`'s own settle timer and burst ceiling do
 * that work for a socket message, which is the only kind this screen receives.
 * The pair is driven end to end — real `live.js`, real gesture — by
 * `ClockHost.test.tsx`'s "a live message arriving mid-gesture" suite.
 *
 * ⚠️ THE "OR THE MOMENT IT LOADS" HALF IS `useMineLive.ts`'s MEASURED FIX,
 * ported verbatim in intent: the entries load `inertia.tsx` first and the
 * `app-layouts-admin-*` blocks that carry `view-refresh.js` last, so a
 * screen's mount effect runs before the door exists and a look-once adoption
 * hands back a no-op for ever. That file's `adoptView()` is private to it and
 * this one is another batch's to edit, so the handshake is restated here;
 * the two must not drift, and hoisting them into one module is this batch's
 * own reported follow-up.
 *
 * @returns A disposer — always safe to call, adopted or not.
 */
function adoptPlanView(reask: () => void): () => void {
  const seam = (): ViewRefreshSeam | undefined =>
    (window as unknown as { TasksViewRefresh?: ViewRefreshSeam }).TasksViewRefresh;

  const now = seam();

  if (now !== undefined && typeof now.adopt === 'function') {
    return now.adopt(reask);
  }

  let dispose: (() => void) | null = null;

  const ready = (): void => {
    document.removeEventListener(VIEW_REFRESH_READY_EVENT, ready);

    const late = seam();

    if (late !== undefined && typeof late.adopt === 'function') {
      dispose = late.adopt(reask);
    }
  };

  document.addEventListener(VIEW_REFRESH_READY_EVENT, ready);

  return () => {
    document.removeEventListener(VIEW_REFRESH_READY_EVENT, ready);
    dispose?.();
  };
}

/**
 * ⚠️ F6 — THE COMPOSER'S OWN HOVER-GHOST PORTAL WRAPPER, NOT AN `@piju/ui`
 * `View`. See that portal's own comment, where this is used, for why a
 * `View` would break `MineAgendaComposerGhost`'s own absolute positioning
 * (its default `position: relative` reset would become the ghost's
 * containing block instead of the canvas) and why `pointerEvents: 'none'` is
 * the right call for this ghost specifically, unlike the drop ghost below it.
 */
const GHOST_PASSTHROUGH_STYLE: React.CSSProperties = { pointerEvents: 'none' };

function taskChipShape(taskId: number, title: string, day: string, start: number, minutes: number): MineCalendarChipShape {
  return {
    taskId,
    eventId: null,
    blockId: null,
    title,
    due: day,
    start: null,
    time: hhmm(start),
    minutes,
    kind: 'task',
    done: false,
    priority: 'medium',
    color: null,
    canEdit: true,
    repeats: false,
    rank: '',
    fields: [],
    labels: [],
    assignee: null,
    context: null,
    eventHidden: false,
  };
}

function bareBlockChipShape(blockId: number, title: string, day: string, start: number, minutes: number): MineCalendarChipShape {
  return {
    taskId: null,
    eventId: null,
    blockId: String(blockId),
    title,
    due: day,
    start: null,
    time: hhmm(start),
    minutes,
    kind: 'time_block',
    done: false,
    priority: '',
    color: null,
    canEdit: false,
    repeats: false,
    rank: '',
    fields: [],
    labels: [],
    assignee: null,
    context: null,
    eventHidden: false,
    // ⚠️ UNKNOWN UNTIL THE NEXT LOAD — a locally-created block's own
    // `block_task`/`block_task_time` are not answered by either write this
    // file makes (`POST /blocks`'s own response carries the block, not a
    // capability grant). Left undefined rather than guessed at true: "a
    // control whose every answer is a 403 teaches people the product is
    // broken" (`agenda-block.blade.php`'s own words) applies to a run chip
    // exactly as it does to the finish tick. See this batch's own report.
    blockLinkedTaskId: null,
    blockTaskDo: undefined,
  };
}

/**
 * The dragged task's own title — read off the backlog's DOM, mirroring
 * `planner.js`'s `titleOf(row)`. `PlanBacklogRow.tsx` carries no `href`/
 * `data-plan-focus` (its own docblock: the title is a callback, never a
 * link), so unlike vanilla this file cannot also read `openUrlOf`/
 * `focusUrlOf` — see this batch's own report.
 *
 * ⚠️ PART 2's OWN FALLBACK — a task fully planned already (settled to the
 * foot of its pile, or never unplanned at all) has no backlog row left to
 * read, yet still draws a due-time chip on the clock, and THAT chip is where
 * a Part 2 drag's own press can land. `[data-task-title]` is `MineCalendar
 * Chip.tsx`'s own title node (`dataSet={{ taskTitle: '' }}`), scoped to a
 * chip carrying this exact `taskId` so a same-titled different task never
 * matches by accident.
 */
function planClockRowTitle(taskId: number): string {
  const row = document.querySelector(`[data-plan-task="${taskId}"]`);
  const link = row?.querySelector('[role="link"]') ?? null;
  const fromRow = (link?.textContent ?? '').trim();

  if (fromRow !== '') {
    return fromRow;
  }

  const chip = document.querySelector(`[data-mine-cal-chip][data-task-id="${taskId}"] [data-task-title]`);

  return (chip?.textContent ?? '').trim();
}

export function ClockHost(props: ClockHostProps): React.ReactElement {
  const tokens = useTokens();
  const { page, icon, runParts } = props;
  const vocabulary = useMemo(chipVocabulary, []);
  const words = page.agendaWords;
  // `reader.region.clock` — plan §5, for the clock's own labels.
  const clock =
    (usePage().props as unknown as { reader?: { region?: { clock: '24h' | '12h' } } }).reader?.region?.clock ?? '24h';

  // ── the fold, client-side only — `agenda.blade.php`'s own rule: "the fold
  // is a button, not a link ... unfolding them is one class and one number."
  const [earlyOpen, setEarlyOpen] = useState(page.agenda.earlyOpen);
  const [lateOpen, setLateOpen] = useState(page.agenda.lateOpen);
  const windowStart = earlyOpen ? 0 : page.agenda.earlyMinutes;
  const windowEnd = lateOpen ? DAY_MINUTES : page.agenda.lateMinutes;

  // ── the band's own fold — a plain boolean, `PlanClockAllDayBand.tsx`'s
  // own `expanded`/`onToggleExpanded`.
  const [bandExpanded, setBandExpanded] = useState(false);

  // ── overrides + locally-created entries, see this file's own top section.
  const [blockOverride, setBlockOverride] = useState<Map<number, BlockOverride>>(new Map());
  const [chipOverride, setChipOverride] = useState<Map<number, ChipOverride>>(new Map());
  const [localEntries, setLocalEntries] = useState<LocalTimedEntry[]>([]);

  // ⚠️ AND ALL THREE ARE DROPPED WHEN THE WIRE AGENDA CHANGES —
  // `AgendaHost.tsx`'s own `lastPage !== page` pattern, but keyed on
  // `shownDay`/`agenda` rather than the `page` object itself.
  // `screens/App/Plan.tsx` builds a fresh `page={{ … }}` every render (head
  // refresh after a move included), so identity alone would wipe the
  // override maps a second later and snap the chip back to the wire's old
  // minute while the write had already landed.
  //
  // Every entry above is a patch over what the SERVER last said:
  // `localEntries` is what this session created and the two override maps
  // are where a drag put a wire row. A re-ask answers with all of it
  // already in `page.agenda`, so keeping the patches draws each
  // locally-created block twice — once off the wire and once off the copy.
  //
  // ⚠️ WHICH ALSO CLOSES A DAY-CHANGE BUG THAT WAS ALREADY HERE. A step to
  // another day is an Inertia visit and this host is not keyed by day (only
  // `PlanBacklog` is, per its own docblock), so a block booked on Tuesday
  // stayed in `localEntries` and was drawn again on Wednesday's clock at the
  // same minute. `LocalTimedEntry` carries no day of its own to filter on.
  const [wireEpoch, setWireEpoch] = useState(() => ({ day: page.shownDay, agenda: page.agenda }));

  if (wireEpoch.day !== page.shownDay || wireEpoch.agenda !== page.agenda) {
    setWireEpoch({ day: page.shownDay, agenda: page.agenda });
    setLocalEntries([]);
    setBlockOverride(new Map());
    setChipOverride(new Map());
  }

  // ── the backlog→clock drop's own live ghost.
  const [dropGhost, setDropGhost] = useState<{ start: number; minutes: number; title: string; book: boolean } | null>(null);

  // ── the scope root — `AgendaHost.tsx`'s own `containerNode` pattern.
  // Everything below that needs a real DOM node (the drag engines, the
  // bare-grid press/hover wiring) reads it from here rather than from a
  // fresh `document.querySelector()` per effect.
  //
  // ⚠️ AND A REF BESIDE THE STATE, WRITTEN BY THE SAME CALLBACK — the state
  // is `null` for the whole of the FIRST render (a callback ref cannot
  // change what that render already returned), so an effect that reads it
  // does nothing at all on the commit that first paints this clock. SEAM 3
  // below is exactly such an effect, and the now-line is what it costs: see
  // its own comment. React attaches a child's ref before it runs this
  // component's layout effects, so the ref is the same node one commit
  // earlier than the state is.
  const containerRef = useRef<HTMLElement | null>(null);
  const [containerNode, setContainerNode] = useState<HTMLElement | null>(null);
  const takeContainer = useCallback((node: HTMLElement | null): void => {
    containerRef.current = node;
    setContainerNode(node);
  }, []);

  const spaceContext = EMPTY_SPACE_CONTEXT;
  const people = page.people ?? [];
  const labels = page.labels ?? [];

  const zoom = props.zoom;

  // ⚠️ THROUGH A REF, NOT `props.onPlanChanged` DIRECTLY — `useMineLive.ts`'s
  // own note on the identical arrangement. `adoptPlanView()` is called once,
  // at mount; the function handed to it must keep reading whatever callback is
  // CURRENT when `web/viewRefresh.ts` eventually calls it, not whichever one
  // happened to close over this render.
  const onPlanChangedRef = useRef(props.onPlanChanged);

  onPlanChangedRef.current = props.onPlanChanged;

  // ── The redraw this screen owns — see `adoptPlanView()` above for what it
  // replaces (a `window.location.reload()` after every row-menu write on this
  // page, "Plan time…" included).
  //
  // ⚠️ `router.visit`, NEVER `router.reload()` — `useMineCalendarShell.ts`
  // states the same rule for `/mine`'s own redraw, and this project has
  // already paid for the difference: `reload` forces async and is
  // uninterruptible. `preserveUrl`/`preserveScroll`/`preserveState` throughout,
  // which is what keeps the scroll, the hour height and the backlog's open tab
  // the reader is holding. No `only` list: `/plan` sends none, and the clock,
  // the backlog and the head all move when a block is written.
  //
  // ⚠️ AND `onPlanChanged()` BESIDE IT, because the head's figures are LOCAL
  // state in `screens/App/Plan.tsx` — seeded once from props and replaced
  // wholesale from `/plan/head` — so a visit that preserves state leaves
  // "Free before HH:MM" and the week bars exactly as stale as they were. Every
  // other write on this page already calls it for that reason.
  function reaskPlan(): void {
    router.visit(window.location.href, {
      preserveUrl: true,
      preserveScroll: true,
      preserveState: true,
    });

    onPlanChangedRef.current?.();
  }

  useEffect(() => adoptPlanView(reaskPlan), []);

  // ── "Plan time…" — THIS SCREEN ANSWERED NOTHING AT ALL UNTIL NOW, and it
  // has been offering the row the whole time. `menuOffers` below has said
  // `dates ranks plan` unconditionally since this host was written;
  // `web/menu/row.ts`'s `planTime()` asked `window.TasksAgenda.planFor`, which
  // only `AgendaHost.tsx` ever installed and only on `/mine`; `web/app/plan/*`
  // never called `loadDrawer()`, so the object did not exist here either. The
  // guard was false on every press and the reader was told "A time block
  // cannot cross midnight" — at ten in the morning, on a clock with the whole
  // day free. A wrong diagnosis rather than a refusal, and nothing tested it.
  //
  // ⚠️ THE SAME FUNCTION `/mine` REGISTERS, NOT A SECOND ONE. Both screens
  // draw `MineAgendaGrid`, so both carry `data-mine-agenda-canvas` on the
  // canvas, `data-mine-agenda-block`/`data-minutes` on a block and their own
  // `data-window-start` (this file's seam 3, immediately below); the one
  // difference is the all-day band's marker, which `mineAgendaPlanFor`'s "chip
  // in no column" branch already answers correctly — see `web/app/mine/
  // agendaPlan.ts`'s own top docblock, where all four are checked off against
  // this file's rendered markup.
  //
  // ⚠️ `planForReady` ALONE, WITH NO `page.timeBlocks` HALF — unlike
  // `AgendaHost.tsx`'s own gate, and deliberately. That half asks whether a
  // block created here would be VISIBLE here, which on `/mine` depends on
  // which controller drew the screen (`SpaceController.php:1154` says no);
  // `PlannerController.php:368` sends `'timeBlocks' => true` unconditionally,
  // and Blade's own comment on this token — kept below — says the same thing
  // in words: "though no chip here can use it, that is the right reading: it
  // says a block created on this screen would be VISIBLE on it." What the gate
  // adds is the OTHER half, the one this screen never had: do not offer a row
  // before there is anything behind it.
  const [planForReady, setPlanForReady] = useState(false);

  useEffect(() => {
    // Two arguments, as `agenda.js:2411`'s own `planFor(element, minutes)`
    // took — the second is ignored unless positive. `/plan` has its own
    // `newTaskMinutes` (this file's own props), which is the length a chip in
    // no block falls back to.
    const forget = setAgendaPlanFor((on, stated) => mineAgendaPlanFor(on, {
      newTaskMinutes: page.newTaskMinutes,
      // ⚠️ `page.isToday`, WHICH THE SERVER ALREADY SENT AND THIS FILE READ
      // NOWHERE. `App\Contracts\HostClock` measures a person's day in their
      // ACCOUNT's timezone; the planner used to ask the DEVICE instead, which
      // disagrees for a reader whose machine is in another zone and for
      // anybody at all between the two midnights. One column on this screen,
      // so the whole answer is "is it this one" — `null` says the day on
      // screen is not today, which is exactly what the comparison needs.
      todayYmd: page.isToday ? page.shownDay : null,
    }, stated));

    setPlanForReady(true);

    return () => {
      forget();
      setPlanForReady(false);
    };
  }, [page.newTaskMinutes, page.isToday, page.shownDay]);

  // ⚠️ SEAM 3 (ported from `AgendaHost.tsx:601-622`, scoped to the container
  // rather than a page-wide `id` — this file has none) — `data-window-start`/
  // `data-window-end`, numeric minutes, kept current with fold state. Both
  // this fold's own boolean pair AND `useMineAgendaNow()` immediately below
  // read a canvas's absence of them the same way: `0`/`1440`, the whole day.
  // With the early band folded — the DEFAULT — that reads the now-line's own
  // minute against midnight instead of against `earlyMinutes`, landing it
  // several hours out of place. `MineAgendaGrid.tsx` writes no such
  // attribute at all (`dataSet={{ mineAgendaCanvas: column.key }}` alone —
  // batch T's file, not this one's), so nothing else on this page ever will.
  // Runs after every render (no dependency array), and DECLARED ABOVE
  // `useMineAgendaNow()` below — effects run in declaration order, and the
  // ticker's own first tick must find these already written.
  //
  // ⚠️ A LAYOUT EFFECT, AND IT READS `containerRef`, NEVER `containerNode` —
  // the defect a reader reported from the running product at 20:50: "the
  // current time indicator appears way below the agenda, then after some
  // seconds it loads normally." Both halves, measured:
  //
  //   - `useMineAgendaNow()`'s own corrector is a `useLayoutEffect` (its own
  //     fix review R6), so it ticked BEFORE this PASSIVE effect on every
  //     commit — and on the first commit this effect did nothing anyway,
  //     because `containerNode` is `null` until the callback ref's own
  //     `setState` has produced a second render. The tick therefore found a
  //     canvas with no window attributes, fell back to `0`, and overwrote the
  //     `top` the grid had just drawn correctly with midnight's offset:
  //     `1250/60 × 96 = 2000px` where the window's own origin is
  //     `(1250 − 480)/60 × 96 = 1232px`. 768px below the grid, over the fold
  //     strip — every day, and plainly OFF the clock once the late band opens
  //     in the evening.
  //   - Nothing put it back. The ticker's own mount effect has an empty
  //     dependency array, so the next tick was the next MINUTE BOUNDARY —
  //     "after some seconds", up to sixty of them.
  //
  // As a layout effect declared here it lands before the corrector on EVERY
  // commit, first paint included; the ref is what makes that true on the
  // first one. `?? document` is the belt-and-braces half — a fold press that
  // somehow ran before the ref attached would write the attributes page-wide,
  // which on `/plan` is this one clock.
  useLayoutEffect(() => {
    const scope: ParentNode = containerRef.current ?? document;

    scope.querySelectorAll<HTMLElement>(MINE_AGENDA_CANVAS_SELECTOR).forEach((canvas) => {
      canvas.setAttribute('data-window-start', String(windowStart));
      canvas.setAttribute('data-window-end', String(windowEnd));
    });
  });

  // Plan §11: the minute the folds and free labels measure from — the now line's own tick, so a fold never swallows the line.
  const [tickedNow, setTickedNow] = useState<number | null>(null);
  useMineAgendaNow(zoom.hourHeightPx, setTickedNow);

  // ⚠️ GUARDED ON THE STACKED-PLANNER BREAKPOINT — `agenda.js:4947-4960`'s
  // own bail-out, which `useMineAgendaReveal()` deliberately omitted (that
  // file's own top docblock: "`/mine` never renders" the narrow planner
  // layout, so the check was dead code THERE). It is not dead HERE: below
  // 960px this page stacks the backlog above the clock, and scrolling the
  // pane to reveal the now-line on load would carry the week strip, the
  // capacity line and the backlog itself off the top with it.
  //
  // ⚠️ READ ONCE, INTO STATE, NEVER A LIVE CHECK GUARDING THE HOOK CALL
  // ITSELF. `useMineAgendaReveal()`'s own effect (an empty dependency array)
  // fires exactly once per mount regardless of later re-renders, so whether
  // to call it at all only has to be decided once too — and a live
  // `matchMedia` read INSIDE the `if` below would answer differently across
  // two renders straddling a resize, calling this hook on one render and not
  // the next, which is the one thing React's own rule against a conditional
  // hook call exists to prevent (a shifted slot corrupts every hook declared
  // after it). `useState`'s lazy initialiser runs once, at mount, so the
  // branch below stays the SAME for this component instance's entire life.
  const [stackedPlanner] = useState<boolean>(() => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 959px)').matches === true);

  if (!stackedPlanner) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useMineAgendaReveal(zoom.hourHeightPx);
  }

  const rowMenu = useMineRowMenu();

  const compose = useMineAgendaCompose({
    pageSpaceId: page.personalSpaceId,
    // The chip's default — My tasks, or `personal` before it exists — is what an untouched chip files to.
    defaultSpaceId: () => quickSpaces[0]?.id ?? null,
    newTaskMinutes: page.newTaskMinutes,
    timeBlocks: page.timeBlocks,
    getComposeWindow: () => ({ windowStart, windowEnd }),
    revealSlot: (day, start, minutes) => revealAgendaSlot(day, start, minutes, windowStart, zoom.hourHeightPx),
    onTaskCreated: (created: MineAgendaCreatedTask) => {
      const taskId = created.taskId;

      if (taskId === null) {
        // Queued in the offline outbox — nothing to draw until it lands.
        return;
      }

      setLocalEntries((was) => [
        ...was,
        {
          key: `task-${taskId}`,
          blockId: null,
          taskId,
          start: created.start,
          minutes: created.minutes,
          chip: taskChipShape(taskId, created.title, created.day, created.start, created.minutes),
        },
      ]);
      props.onPlanChanged?.();
    },
    onBlockCreated: (created: MineAgendaCreatedBlock) => {
      const blockId = created.blockId;

      if (blockId === null) {
        return;
      }

      setLocalEntries((was) => [
        ...was,
        {
          key: `block-${blockId}`,
          blockId,
          taskId: null,
          start: created.start,
          minutes: created.minutes,
          chip: bareBlockChipShape(blockId, created.title, created.day, created.start, created.minutes),
        },
      ]);
      props.onPlanChanged?.();
    },
  });

  const quickSpaces = useQuickCreateSpaces(compose.draft !== null);
  // The `+` menu (section, repeat, labels, assignee, attachment), of the space the chip names — the same fields My tasks' agenda has.
  const quickFields = useQuickCreateFields({ open: compose.draft !== null, picked: compose.draft?.spaceId ?? null, spaces: quickSpaces, pageSpaceId: page.personalSpaceId, extras: compose.draft?.extras, onChange: compose.onChangeExtras });

  // Another day shown: the popover belongs to a slot that is no longer on the screen, so it closes rather
  // than waiting, hidden, to reappear when the reader steps back.
  const closeComposer = compose.closeComposer;

  useEffect(() => {
    if (compose.draft !== null && compose.draft.day !== page.shownDay) closeComposer();
  }, [compose.draft?.day, compose.draft === null, page.shownDay, closeComposer]);

  // ── block move/resize on the canvas — `agendaDrag.ts`, reused whole,
  // armed on the SCOPE ROOT exactly as `AgendaHost.tsx` arms it (that file's
  // own docblock: "captures on the CONTAINER, not the chip").
  useEffect(() => {
    if (containerNode === null) {
      return undefined;
    }

    const handlers: MineAgendaDragHandlers = {
      onBlockMoving: (blockId, live) => {
        setBlockOverride((was) => {
          const next = new Map(was);

          if (live === null) {
            next.delete(blockId);
          } else {
            next.set(blockId, { start: live.start, minutes: live.minutes });
          }

          return next;
        });
      },
      onBlockMoved: (drop: MineAgendaBlockMove) => {
        setBlockOverride((was) => {
          const next = new Map(was);
          next.set(drop.blockId, { start: drop.start, minutes: drop.minutes });

          return next;
        });
        props.onPlanChanged?.();
      },
      onBlockMoveRefused: (blockId, original) => {
        setBlockOverride((was) => {
          const next = new Map(was);
          next.set(blockId, { start: original.start, minutes: original.minutes });

          return next;
        });
      },
      onBlockResizing: (blockId, live) => {
        setBlockOverride((was) => {
          const next = new Map(was);
          const current = next.get(blockId) ?? {};

          if (live === null) {
            next.set(blockId, { start: current.start });
          } else {
            next.set(blockId, { start: current.start, minutes: live.minutes });
          }

          return next;
        });
      },
      onBlockResized: (drop: MineAgendaBlockResize) => {
        setBlockOverride((was) => {
          const next = new Map(was);
          const current = next.get(drop.blockId) ?? {};
          next.set(drop.blockId, { start: current.start, minutes: drop.minutes });

          return next;
        });
        props.onPlanChanged?.();
      },
      onBlockResizeRefused: (blockId, original) => {
        setBlockOverride((was) => {
          const next = new Map(was);
          const current = next.get(blockId) ?? {};
          next.set(blockId, { start: current.start, minutes: original.minutes });

          return next;
        });
      },
      // ⚠️ REALISTICALLY DEAD FOR BODY-DRAG — `/plan` stamps `data-plan-clock`
      // and `agendaDrag` refuses the move family on task chips there so
      // `planClockDrag` owns that press. Resize still lands
      // here (grips). Composer-made chips and grip resizes use these handlers.
      onChipMoving: (taskId, live: MineAgendaChipSchedule | null) => {
        setChipOverride((was) => {
          const next = new Map(was);

          if (live === null) {
            next.delete(taskId);
          } else {
            next.set(taskId, { time: live.time, minutes: next.get(taskId)?.minutes });
          }

          return next;
        });
      },
      onChipScheduled: (drop: MineAgendaChipSchedule) => {
        setChipOverride((was) => {
          const next = new Map(was);
          next.set(drop.taskId, { time: drop.time, minutes: next.get(drop.taskId)?.minutes });

          return next;
        });
        props.onPlanChanged?.();
      },
      onChipScheduleRefused: (taskId, original) => {
        setChipOverride((was) => {
          const next = new Map(was);
          next.set(taskId, { time: original.time });

          return next;
        });
      },
      onChipResizing: (taskId, live) => {
        setChipOverride((was) => {
          const next = new Map(was);
          const current = next.get(taskId) ?? {};

          next.set(taskId, { time: current.time, minutes: live?.minutes });

          return next;
        });
      },
      onChipResized: (drop: MineAgendaChipResize) => {
        setChipOverride((was) => {
          const next = new Map(was);
          const current = next.get(drop.taskId) ?? {};
          next.set(drop.taskId, { time: current.time, minutes: drop.minutes });

          return next;
        });
        props.onPlanChanged?.();
      },
      onChipResizeRefused: (taskId, original) => {
        setChipOverride((was) => {
          const next = new Map(was);
          const current = next.get(taskId) ?? {};
          next.set(taskId, { time: current.time, minutes: original.minutes });

          return next;
        });
      },
    };

    void armMineAgendaDrag(containerNode, handlers);

    return () => disarmMineAgendaDrag(containerNode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerNode, page.shownDay]);

  // ⚠️ B1 — HOW LONG A DROPPED ROW BOOKS. `planner.js`'s own `lengthFor(row)`
  // → `remainingMinutes(estimate, planned, composed)`: with an estimate the
  // block is `max(MIN_MINUTES, snap(estimate − planned))`, and the
  // composer's own default (`page.newTaskMinutes`) is the fallback ONLY when
  // there is no estimate. `remainingMinutesFor()` (already ported,
  // `ui/app/plan/planRow.ts`) is that exact function; `clampLength()`
  // afterwards is `create()`'s own SECOND, separate step — fitting the
  // wanted length to the day — never folded into the first. Used for both
  // the drag ghost and the drop itself, so the ghost never promises a length
  // the drop does not book.
  function planClockDropWanted(taskId: number, start: number): number {
    const estimate = page.planEstimates?.[taskId];
    const planned = page.plannedMinutes?.[taskId];

    return clampLength(remainingMinutesFor(estimate, planned, page.newTaskMinutes), start);
  }

  // ── the backlog→clock drop, AND (Part 2, this file's own top docblock) a
  // due-time task chip already drawn on this same canvas — one engine, two
  // sources, `planClockDrag.ts`'s own `dragSourceTaskId()` tells them apart.
  // Armed on the CANVAS specifically (`planClockDrag.ts`'s own contract: it
  // hit-tests against one element's bounding box), found under the scope
  // root.
  useEffect(() => {
    const canvas = containerNode?.querySelector<HTMLElement>(MINE_AGENDA_CANVAS_SELECTOR) ?? null;

    if (canvas === null || !page.canEdit) {
      return undefined;
    }

    const handlers: PlanClockDropHandlers = {
      onDragging: (taskId, minutes, book) => {
        // ⚠️ THE GATE `live.js` ALREADY HAS, AND NOT A SECOND ONE. `live.js`'s
        // own `busy()` (`:333-347`) defers a socket refresh while
        // `document.body` carries `tasks-dragging`; `web/drag/engine.ts` and
        // `web/app/mine/agendaDrag.ts` (`DRAGGING_CLASS`, `:222`) both write
        // it, so every OTHER gesture on this screen — moving a block,
        // resizing one, moving or resizing a bare timed chip — is covered the
        // moment this host adopts. THIS gesture was the one that was not:
        // `planClockDrag.ts` tracks on `document` and, by its own stated
        // contract, "reports facts, never touches the DOM". So the mark is
        // written HERE, by the host that already draws this gesture's ghost,
        // rather than by breaking that file's contract or inventing a second
        // marker for one screen.
        //
        // ⚠️ ON `onDragging`, WHICH IS EXACTLY THE TRACKING WINDOW. That
        // callback does not fire until the mouse has passed
        // `PLAN_CLOCK_DROP_THRESHOLD` or a touch pointer has held for
        // `PLAN_CLOCK_DROP_HOLD_MS` — the same moment `agendaDrag.ts` adds the
        // class for its own families — and `onDrop`/`onCancel` below are the
        // only two ways out of it.
        markPlanClockDragging(true);
        compose.hideGhost();
        compose.closeComposer();

        setDropGhost(
          minutes === null ? null : { start: minutes, minutes: planClockDropWanted(taskId, minutes), title: planClockRowTitle(taskId), book }
        );
      },
      // Plan §11c: no menu — the drop writes at once, and says Undo.
      onDrop: (taskId, minutes, _at, book) => {
        markPlanClockDragging(false);
        compose.hideGhost();
        compose.closeComposer();
        setDropGhost(null);

        // Through the ref: this effect arms once, and a closure from then
        // would Undo to a "before" two moves stale (review M1).
        if (book) {
          settleLatest.current.settleDropBook(taskId, minutes);
        } else {
          settleLatest.current.settleDropMove(taskId, minutes);
        }
      },
      onCancel: () => {
        markPlanClockDragging(false);
        setDropGhost(null);
      },
    };

    return armPlanClockDrop(canvas, () => ({ windowStart, windowEnd, hourHeightPx: zoom.hourHeightPx }), handlers);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerNode, page.shownDay, page.canEdit, page.newTaskMinutes, page.planEstimates, page.plannedMinutes, windowStart, windowEnd, zoom.hourHeightPx]);

  function settleDropBook(taskId: number, minutes: number): void {
    const wanted = planClockDropWanted(taskId, minutes);

    void bookBlock({ taskId, day: page.shownDay, start: minutes, wanted }).then((result) => {
      if (result.kind === 'queued' || result.kind === 'flying') {
        return;
      }

      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      offerUndo({ note: t('plan_drop_booked'), press: t('move_undo') }, () => post(`/blocks/${result.blockId}/delete`, {}), (answer) => {
        setLocalEntries((was) => was.filter((entry) => entry.key !== `block-${result.blockId}`));
        // Queued offline: no visit that would only fail into the error dialog.
        if (answer.kind !== 'queued') reaskPlan();
      });
    });
  }

  /** Where the task was due before a drop moved it — the backlog's own row, else its chip on this clock. */
  function dueBeforeDrop(taskId: number): { date: string | null; time: string | null } | null {
    // A move made on this clock since the page props were read wins — they are not refreshed by one.
    const moved = chipOverride.get(taskId)?.time;

    if (moved !== undefined) {
      return { date: page.shownDay, time: moved === null ? null : hhmm(moved) };
    }

    const row = page.dues?.[taskId];

    if (row !== undefined) {
      return row;
    }

    const chip = page.agenda.timed.find((one) => one.id === taskId);

    return chip === undefined ? null : { date: chip.due ?? null, time: chip.time ?? null };
  }

  function settleDropMove(taskId: number, minutes: number): void {
    const before = dueBeforeDrop(taskId);

    void scheduleTaskOnClock({ taskId, day: page.shownDay, start: minutes }).then((result) => {
      if (result.kind === 'queued') {
        return;
      }

      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'), 'danger');

        return;
      }

      setChipOverride((was) => {
        const next = new Map(was);
        next.set(taskId, { time: minutes, minutes: next.get(taskId)?.minutes });

        return next;
      });
      props.onPlanChanged?.();

      if (before === null) {
        return;
      }

      offerUndo({ note: t('plan_drop_moved'), press: t('move_undo') }, () => post(`/items/${taskId}/schedule`, { due_date: before.date, due_time: before.time }), (answer) => {
        // Online the re-ask redraws the wire; queued, the override holds the old minute meanwhile.
        const back = before.date === page.shownDay ? minutesOf(before.time) : null;

        setChipOverride((was) => {
          const next = new Map(was);

          if (answer.kind === 'queued' && back !== null) {
            next.set(taskId, { time: back, minutes: next.get(taskId)?.minutes });
          } else {
            next.delete(taskId);
          }

          return next;
        });
        if (answer.kind !== 'queued') reaskPlan();
      });
    });
  }

  const settleLatest = useRef({ settleDropBook, settleDropMove });
  settleLatest.current = { settleDropBook, settleDropMove };

  useEffect(() => {
    if (containerNode === null) {
      return undefined;
    }

    const canvas = containerNode.querySelector<HTMLElement>(MINE_AGENDA_CANVAS_SELECTOR);

    return () => {
      if (canvas !== null) {
        disarmPlanClockDrop(canvas);
      }
    };
  }, [containerNode]);

  // ── bare-grid press (open the composer) and hover (the ghost preview) —
  // `AgendaHost.tsx`'s own wiring, ported whole: neither `MineAgendaGrid` nor
  // any Tier A file exposes a canvas-level press prop, so this file binds
  // real listeners on the scope root. Safe alongside `armMineAgendaDrag`'s
  // own `pointerdown` (it returns with no `preventDefault()` the moment it
  // finds no draggable chip), and alongside `planClockDrag.ts`'s own
  // `pointerdown` for the identical reason.
  useEffect(() => {
    if (containerNode === null || !page.canEdit) {
      return undefined;
    }

    function bareGridHit(target: EventTarget | null): { canvas: Element; day: string } | null {
      if (!(target instanceof Element)) return null;
      if (target.closest('[data-mine-agenda-block]') !== null) return null;
      if (target.closest('[data-mine-agenda-grip]') !== null) return null;
      if (target.closest('[data-mine-cal-chip]') !== null) return null;
      if (target.closest('[data-mine-agenda-fold]') !== null) return null;
      if (target.closest('[data-mine-agenda-compose]') !== null) return null;
      if (target.closest('[data-plan-clock-all-day]') !== null) return null;
      // ⚠️ F6 — the backlog→clock DROP ghost, added so a pointer standing on
      // it during an active drag is never ALSO read as a bare-canvas hover.
      // Portalling it onto the canvas (defect 3, this file's own top
      // docblock) put it inside this hit test: `target.closest('[data-mine-
      // agenda-canvas]')` now succeeds from inside it, where before the
      // portal it never did (a SIBLING of the canvas, never a descendant).
      // That accidental exclusion is what used to keep `compose.showGhost()`
      // from firing under an active drag and drawing a second, overlapping
      // dashed box; this makes the same exclusion explicit instead of
      // relying on DOM geometry to keep producing it by accident.
      // `MineAgendaComposerGhost` (the OTHER portalled ghost, in this file's
      // JSX below) needs no twin entry here — it gets `pointerEvents: 'none'`
      // instead, because for THAT ghost the outcome of a pointer landing on
      // it is identical either way (bare canvas is what is underneath it
      // too); for THIS ghost the outcome is not the same either way, which
      // is exactly why it needs the exclusion and not just a pass-through.
      if (target.closest('[data-plan-clock-drop-ghost]') !== null) return null;
      // A closed fold's strip (plan §11): a click opens the fold (`usePlanFreeTime`), never the composer at a hidden minute.
      if (target.closest('[data-mine-agenda-quiet]') !== null) return null;

      const canvas = target.closest(MINE_AGENDA_CANVAS_SELECTOR);

      if (canvas === null) return null;

      const day = canvas.getAttribute('data-mine-agenda-canvas');

      if (day === null || day === '') return null;

      return { canvas, day };
    }

    function minuteAt(canvas: Element, clientY: number): number {
      const rect = canvas.getBoundingClientRect();
      const raw = snap(minutesAt(clientY - rect.top, zoom.hourHeightPx, windowStart, rowTopsFrom(canvas.getAttribute('data-row-tops'))));

      return Math.max(windowStart, Math.min(windowEnd - 1, raw));
    }

    function onClick(event: MouseEvent): void {
      // A tracked drop arms a capture-phase swallow; this is the belt.
      if (document.body.classList.contains(PLAN_CLOCK_DRAGGING_CLASS)) return;

      const hit = bareGridHit(event.target);

      if (hit === null) return;

      compose.openComposer(hit.day, minuteAt(hit.canvas, event.clientY));
    }

    function onPointerMove(event: PointerEvent): void {
      if (document.body.classList.contains(PLAN_CLOCK_DRAGGING_CLASS)) {
        compose.hideGhost();

        return;
      }

      const hit = bareGridHit(event.target);

      if (hit === null) {
        compose.hideGhost();

        return;
      }

      compose.showGhost({ pointerType: event.pointerType, day: hit.day, start: minuteAt(hit.canvas, event.clientY) });
    }

    function onPointerLeave(): void {
      compose.hideGhost();
    }

    containerNode.addEventListener('click', onClick);
    containerNode.addEventListener('pointermove', onPointerMove);
    containerNode.addEventListener('pointerleave', onPointerLeave);

    return () => {
      containerNode.removeEventListener('click', onClick);
      containerNode.removeEventListener('pointermove', onPointerMove);
      containerNode.removeEventListener('pointerleave', onPointerLeave);
    };
  });

  // ── the composer/ghost's own portal target — the day's canvas DOM node,
  // re-resolved whenever the open composer/ghost moves to a different day.
  // `AgendaHost.tsx:866-893`'s own pattern, ported: `createPortal` needs a
  // real node, which cannot exist during the render that first asks for it
  // (`MineAgendaGrid`'s own first commit is what draws it) — hence
  // `useEffect`-resolved state rather than a `document.querySelector()` read
  // straight in the render body.
  //
  // ⚠️ WHY THIS EXISTS AT ALL — measured on the running page: the composer's
  // own DOM node was `x=574 w=846` while the canvas it belongs to was
  // `x=636 w=784`. Both `MineAgendaComposer`/`MineAgendaComposerGhost` are
  // `position: absolute; left: 0; right: 0` (`MineAgendaComposer.tsx`'s own
  // styles), so rendered as plain children of `styles.body` — the wrapper
  // that spans gutter+canvas — they resolved against THAT box and spilled
  // 62px into the hour-label gutter. Portaled onto the canvas node itself,
  // the same `left: 0; right: 0` resolves against the narrower box instead.
  const [composerNode, setComposerNode] = useState<Element | null>(null);
  const [ghostNode, setGhostNode] = useState<Element | null>(null);

  // ⚠️ F1 — `page.shownDay` IS IN BOTH DEPS ARRAYS BELOW ON PURPOSE, EVEN
  // THOUGH NEITHER EFFECT BODY READS IT. `MineAgendaGrid.tsx:296` keys the
  // canvas node by day (`dataSet={{ mineAgendaCanvas: column.key }}`, and
  // `column.key` here IS `page.shownDay`), so an Inertia day change UNMOUNTS
  // the node either effect captured and, on the way back, MOUNTS A FRESH ONE
  // — a different DOM node from the one this state still points at.
  // `compose.draft?.day`/`compose.ghost?.day` alone never change across that
  // round trip (the draft/ghost's own day is stable while the canvas
  // underneath it is replaced twice), so without `page.shownDay` here
  // neither effect re-runs and `composerNode`/`ghostNode` go stale, pointing
  // at a node no longer in the document. `createPortal` onto a detached node
  // renders nothing visible, and worse, the render gate a few hundred lines
  // down (`compose.draft.day === page.shownDay`) is satisfied again the
  // moment the reader steps back to the original day — so the composer
  // silently stops opening for the rest of the session, recoverable only by
  // `closeComposer()` (Escape, aimed at nothing visible). Measured
  // 2026-09-15 — see this batch's own report. The sibling `dropGhostNode`
  // effect a few lines down already carries this exact dependency, for the
  // identical reason; this pair did not, until now.
  useEffect(() => {
    if (compose.draft === null) {
      setComposerNode(null);

      return;
    }

    setComposerNode(document.querySelector(`[data-mine-agenda-canvas="${compose.draft.day}"]`));
  }, [compose.draft?.day, compose.draft === null, page.shownDay]);

  // ⚠️ SAME RULE AS ABOVE, AND `compose.ghost`'S OWN SELF-HEAL IS NOT A
  // SUBSTITUTE FOR IT. `compose.ghost` resets to `null` on every
  // `pointerleave` (the bare-grid effect's own `onPointerLeave` handler,
  // below), which happens to mask this effect ever going stale IN PRACTICE —
  // leaving the canvas before a day change clears `ghostNode` for free. That
  // is an accident of a DIFFERENT feature, not a guarantee: a day change
  // driven by a keyboard shortcut, or any re-render that lands while the
  // pointer is still resting over the (about to be replaced) canvas, fires
  // no `pointerleave` at all. Do not lean on it — see F1 in this batch's own
  // report.
  useEffect(() => {
    if (compose.ghost === null) {
      setGhostNode(null);

      return;
    }

    setGhostNode(document.querySelector(`[data-mine-agenda-canvas="${compose.ghost.day}"]`));
  }, [compose.ghost?.day, compose.ghost === null, page.shownDay]);

  // ── the backlog→clock drop ghost's own portal target — the SAME spill,
  // measured on the same page: `styles.dropGhost` (below) is the identical
  // `left: 0; right: 0` shape, and it sat in the same `styles.body` wrapper
  // as the two above. `dropGhost` itself carries no `day` (`planner.js`'s
  // own `showGhost(start, minutes, title)` never needed one), because unlike
  // `/mine`'s multi-column agenda this page draws exactly one canvas — so
  // the target is resolved off `page.shownDay`, the same key `column` and
  // `buildTimedBlocks()` already treat as "the" canvas, rather than off a
  // day carried on the ghost state.
  const [dropGhostNode, setDropGhostNode] = useState<Element | null>(null);

  useEffect(() => {
    if (dropGhost === null) {
      setDropGhostNode(null);

      return;
    }

    setDropGhostNode(document.querySelector(`[data-mine-agenda-canvas="${page.shownDay}"]`));
  }, [dropGhost === null, page.shownDay]);

  // ── `tasks:block-created` — `PlanAtHost.tsx`'s own event (batch 13d),
  // mirroring `PlanWithAiHost.tsx`'s `tasks:task-created`. Neither host can
  // draw the chip itself (it is this file's DOM), so it discloses the write
  // as a `CustomEvent` instead of reaching across the line. This is the
  // other half: `planner.js:1538-1633`'s own `create()` — the SAME function
  // every write on this page ends in, drag or keyboard — did three things
  // once its `POST /blocks` answered, in this order: (1) drew the chip
  // (`Agenda.place()`), (2) counted it onto the backlog row
  // (`countPlanned()` — 13b's own DOM, not reachable from here, so NOT
  // reproduced; a real gap, named in this batch's own report), (3) asked
  // `/plan/head` again (`refreshHead()`) — which on this page is
  // `props.onPlanChanged?.()`, the same signal every write this file makes
  // already fires.
  //
  // ⚠️ THE TITLE COMES OFF THE BACKLOG ROW'S OWN DOM, exactly as
  // `planClockRowTitle()` already does for a drag-drop — `PlanAtHost.tsx`'s
  // event carries no title (it has none to give; the row is 13b's), and
  // vanilla's own `titleOf(row)` makes the identical read.
  //
  // ⚠️ A STALE DAY IS DROPPED. Vanilla's `create()` could never receive an
  // answer for any day but the one drawn — the request that made it named
  // no other — but this host outlives a day change (`page.shownDay` moves
  // without a remount), and a chip drawn on the wrong day is worse than one
  // not drawn at all.
  useEffect(() => {
    function onBlockCreated(event: Event): void {
      const detail = (event as CustomEvent<Record<string, unknown>>).detail;

      if (detail === null || detail === undefined) {
        return;
      }

      if (detail.day !== page.shownDay) {
        return;
      }

      const taskId = typeof detail.taskId === 'number' ? detail.taskId : null;
      const blockId = typeof detail.blockId === 'number' ? detail.blockId : null;
      const start = typeof detail.start === 'number' ? detail.start : null;
      const minutes = typeof detail.minutes === 'number' ? detail.minutes : null;

      if (blockId === null || start === null || minutes === null) {
        return;
      }

      const title = taskId !== null ? planClockRowTitle(taskId) : '';

      setLocalEntries((was) =>
        was.some((entry) => entry.key === `block-${blockId}`)
          ? was
          : [
              ...was,
              { key: `block-${blockId}`, blockId, taskId: null, start, minutes, chip: bareBlockChipShape(blockId, title, page.shownDay, start, minutes) },
            ]
      );

      // ⚠️ UNFOLD FOR — `agenda.js:1134-1142`'s own `unfoldFor()`, ported:
      // a band holding work is never left folded, closed over blocks drawn
      // at a negative offset. Checked against the SERVER's own placement
      // (`start`/`minutes` above, `Agenda.blockPlacement()`'s own answer on
      // vanilla, `bookBlock()`'s identical `placed.start`/`.minutes` here),
      // never the ask — the same reason `unfoldFor()` is called AFTER the
      // server's own reply on both.
      if (start < page.agenda.earlyMinutes) {
        setEarlyOpen(true);
      }

      if (start + minutes - 1 >= page.agenda.lateMinutes) {
        setLateOpen(true);
      }

      props.onPlanChanged?.();
    }

    document.addEventListener('tasks:block-created', onBlockCreated);

    return () => document.removeEventListener('tasks:block-created', onBlockCreated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.shownDay]);

  // ─────────────────────────────────────────────────────────────────────
  // ⚠️ SEAM 7 (ported from `AgendaHost.tsx:1004-1075`, scoped to
  // `containerNode` rather than a page-wide `id`) — THE THREE ATTRIBUTES A
  // BLOCK CHIP NEEDS AND TIER A CANNOT GIVE IT. `web/menu/row.ts:560-570`'s own
  // `BLOCK_TARGETS` is `.tasks-calendar-item[data-block-id], .tasks-today-
  // row[data-block-id], [data-today-row][data-block-id]` — a Tier A chip
  // wears no `className` at all (`@piju/ui` exposes no route to one), so it
  // matches none of the three and BOTH the ⋯ button's own synthetic
  // `contextmenu` dispatch (`dispatchRowMenu()` below) AND a genuine
  // right-click on the chip itself open nothing: Mark done, Space, Repeat…,
  // Stop repeating and Remove are all unreachable. `data-block-recurrence`/
  // `data-block-repeat` are the same pairing `calendar-chip.blade.php:
  // 412-415` draws and `web/menu/row.ts` reads — without them
  // "Repeat…"/"Stop repeating" cannot work even once the menu opens.
  //
  // ⚠️ WRITTEN IMPERATIVELY, NOT RENDERED — `MineCalendarChipShape` declares
  // no field for a recurrence and its identity block emits neither
  // attribute; that file is Tier A and not this batch's. Runs with no
  // dependency array, seam 3's own reason: a chip added or removed by a
  // redraw (an override, a local create) is never missed.
  // ─────────────────────────────────────────────────────────────────────
  const blockSeriesById = useMemo(() => {
    const map = new Map<string, { recurrence: string; repeat: string }>();

    for (const wire of page.agenda.timed) {
      if (wire.type !== 'time_block' || typeof wire.block_id !== 'number') {
        continue;
      }

      const rule = wire.recurrence ?? null;

      if (rule === null) {
        continue;
      }

      const { id, ...shape } = rule;

      map.set(String(wire.block_id), { recurrence: String(id), repeat: JSON.stringify(shape) });
    }

    return map;
  }, [page.agenda.timed]);

  useEffect(() => {
    if (containerNode === null) {
      return;
    }

    containerNode.querySelectorAll('[data-mine-cal-chip][data-block-id]').forEach((chip) => {
      chip.setAttribute('data-today-row', '');

      const series = blockSeriesById.get(chip.getAttribute('data-block-id') ?? '');

      if (series === undefined) {
        // A block that names no rule this reader can read carries NEITHER
        // attribute — Blade's own `@if`, and the failure case its comment
        // insists stays true ("a badge nobody can act on").
        chip.removeAttribute('data-block-recurrence');
        chip.removeAttribute('data-block-repeat');

        return;
      }

      chip.setAttribute('data-block-recurrence', series.recurrence);
      chip.setAttribute('data-block-repeat', series.repeat);
    });
  });

  // ── the row menu — `AgendaHost.tsx`'s own `renderRowMenuDispatch()`,
  // ported field for field (both buttons `MineAgendaBlock.tsx`/
  // `MineCalendarChip.tsx` already render unchanged — see this batch's own
  // report on why no new markup was needed for this to work).
  function dispatchRowMenu(chip: MineCalendarChipShape): void {
    if (chip.taskId !== null) {
      rowMenu.onRowMenu(chip.taskId);

      return;
    }

    if (chip.blockId === null) {
      return;
    }

    const button = document.querySelector(`[data-row-menu-block="${chip.blockId}"]`);
    const row = document.querySelector(`[data-block-id="${chip.blockId}"]`);

    if (button === null || row === null) {
      return;
    }

    const box = button.getBoundingClientRect();

    row.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: box.left,
        clientY: box.bottom + 4,
      })
    );
  }

  /**
   * A block's own press opens the REACT TASK PANEL on the task it names —
   * `calendar-chip.blade.php`'s own "⚠️ A CLICK ON THIS CHIP OPENS THE
   * DRAWER" paragraph, and `task-drawer.js`'s `peekedBlockChip()`, which
   * reads `data-block-task` (the TASK's id) and calls `TaskDrawer.open()` on
   * it — never a navigation. This file's own twin is `openDrawer(taskId)`
   * (`web/seams.ts`), the same opener every other screen's row press already
   * goes through (`rowMenu.onOpenTask()` a few calls above).
   *
   * ⚠️ `wire.block_task`, NEVER `open_url` — the same field the ▶ run
   * cluster already reads in `buildTimedBlocks()` below. `router.visit()`
   * on `open_url` was this function's own bug: a full page navigation on an
   * Inertia screen, where Blade opened an in-page drawer.
   *
   * ⚠️ NO `open_url` FALLBACK, AND NONE IS SAFE TO ADD. `open_url`,
   * `focus_url` and `block_task` are one visibility answer said three times
   * — `TimeBlockReader::openUrlFor()`/`taskIdFor()` both resolve off the
   * identical `visibleTaskId($block, $titles)` call (`TimeBlockChip.php`'s
   * own docblock: "present together, absent together"). There is no wire
   * shape where `block_task` is null/absent and `open_url` is not — a bare
   * block and a task this reader has lost sight of are the SAME null on
   * both keys — so a block with no `block_task` presses to nothing, exactly
   * matching Blade (which draws none of `data-block-task`/`-open`/`-focus`
   * in that case) and `MineAgendaBlock.tsx`'s own "absent draws no cluster"
   * discipline.
   */
  function onOpenBlock(blockId: string): void {
    const found = page.agenda.timed.find((wire) => wire.type === 'time_block' && String(wire.block_id ?? '') === blockId);
    const taskId = found?.block_task;

    if (taskId === undefined || taskId === null) {
      return;
    }

    openDrawer(taskId);
  }

  /** A Google chip's own press — the pressed chip's Pressable stops the click, so the shared meeting dialog is opened from here. */
  function onOpenEvent(eventId: string): void {
    openEventDetail(eventId);
  }

  // ── the timed list — wire + overrides + local creates.
  //
  // ⚠️ LANE/LANES ARE RECOMPUTED THE MOMENT ANY OVERRIDE IS IN PLAY — FIXED
  // 2026-09-15, and this paragraph used to say the opposite ("Lane/lanes are
  // the wire's own, never live-recomputed... for a block that has not left
  // its origin column, which every block on this single-canvas page always
  // is"). That reasoning held for a RESIZE — only `minutes` changes, `start`
  // never does, so a resized block never leaves the cluster its wire-
  // computed `lane`/`lanes` already describe — but it was wrong the moment a
  // block or chip MOVES: `onBlockMoved`/`onChipScheduled` (above) only ever
  // touch `start`/`minutes`, never `lane`/`lanes`, and a block dragged off an
  // occupied hour onto an empty one HAS left the arrangement `DayAgenda::
  // lanes()` computed it for, even though it never left this single canvas —
  // "never left its origin column" assumed the move itself could not be the
  // thing that changes the column. Left alone, the moved block (and, easier
  // to miss, whichever block it left behind at the ORIGIN hour) kept the
  // half-width geometry the OLD cluster gave it, reading as "this block still
  // thinks something is next to it" on an hour that is now empty on both
  // ends.
  //
  // `layout()` (`ui/app/mine/agendaCalc.ts`) is `DayAgenda::lanes()`'s own
  // client-side mirror — identical sort tuple (`start` ascending, `minutes`
  // descending, `title`, then the original index as an unconditional
  // tiebreak) and identical clustering rule (a cluster ends the moment a
  // start is `>=` every lane's own end) — so recomputing here answers
  // EXACTLY what the next full page load's own server response would, and a
  // drop never visibly re-jumps once that response lands. Recomputed only
  // when `overridesInPlay`, not on every render: with nothing overridden,
  // every entry's `start`/`minutes` already equal what the server fed
  // `layout()`'s own PHP twin, so the wire's own `lane`/`lanes` already ARE
  // that answer, and recomputing would spend the work to arrive back at the
  // same numbers.
  //
  // Local creates (the loop at the foot of this function, unchanged) are NOT
  // part of this recomputation — `DayAgenda::lanes()` never saw them either,
  // since they do not exist server-side until the next full load. That is a
  // separate, already-disclosed simplification ("drawn in its own single-
  // wide column"), not this fix's to widen.
  //
  // ⚠️ `runParts` CLOSED OVER, NOT A PARAMETER — it used to be a render-prop
  // argument from this host's own `RunHost` mount; `screens/App/Plan.tsx`
  // now owns the one mount for the whole page and hands this host `parts`
  // as a plain prop, so there is nothing left to pass in here.
  function buildTimedBlocks(): MineAgendaTimedBlock[] {
    const blocks: MineAgendaTimedBlock[] = [];

    interface WireEntry {
      wire: MineDayAgenda['timed'][number];
      index: number;
      start: number;
      minutes: number;
      shape: MineCalendarChipShape;
    }

    const entries: WireEntry[] = page.agenda.timed.map((wire, index) => {
      if (wire.type === 'time_block') {
        const blockId = typeof wire.block_id === 'number' ? wire.block_id : null;
        const override = blockId !== null ? blockOverride.get(blockId) : undefined;
        const start = override?.start ?? wire.startMinutes;
        const minutes = override?.minutes ?? wire.endMinutes - wire.startMinutes;
        const shape = resolveMineCalendarChip({ ...wire, time: hhmm(start) } as MineCalendarChipWire, people, labels, spaceContext);

        return { wire, index, start, minutes, shape };
      }

      // A due-date task/milestone/approval chip, or a timed calendar event.
      // Body-drag → `planClockDrag`; grips → duration resize
      // (`agendaDrag`). `chipOverride` covers both move and resize settles.
      const override = wire.id !== null ? chipOverride.get(wire.id) : undefined;
      const start = override?.time ?? wire.startMinutes;
      const minutes = override?.minutes ?? wire.endMinutes - wire.startMinutes;
      const shape = resolveMineCalendarChip({ ...wire, time: hhmm(start) } as MineCalendarChipWire, people, labels, spaceContext);

      return { wire, index, start, minutes, shape };
    });

    const overridesInPlay = blockOverride.size > 0 || chipOverride.size > 0;
    const recomputed = overridesInPlay
      ? layout(entries.map((entry) => ({ start: entry.start, minutes: entry.minutes, title: entry.shape.title })))
      : null;

    entries.forEach((entry, position) => {
      const { wire, index, start, minutes, shape } = entry;
      const placement = recomputed?.[position];
      const lane = placement?.lane ?? wire.lane;
      const lanes = placement?.lanes ?? wire.lanes;

      if (wire.type === 'time_block') {
        const blockId = typeof wire.block_id === 'number' ? wire.block_id : null;
        const canRun = page.isToday && wire.block_task !== null && wire.block_task !== undefined && wire.block_task_time === true;

        const run: Omit<RunChipProps, 'testID'> | undefined = canRun
          ? {
              taskId: wire.block_task as number,
              blockId: blockId ?? 0,
              title: shape.title,
              face: runParts.run?.taskId === wire.block_task ? runParts.face : '',
              state: runParts.run?.taskId === wire.block_task ? 'running' : 'idle',
              labels: {
                runStart: t('run_start'),
                runStop: t('run_stop'),
                runDiscard: t('run_discard'),
                runPause: t('run_pause'),
                runResume: t('run_resume'),
              },
              icon,
              // ⚠️ THE HOLD BELONGS ON THIS CHIP, NOT ONLY ON THE HEAD'S
              // PRESENCE LINE. A reader running a planned hour is looking at
              // the block, not at the top of the page — it is where the ▶ they
              // pressed lives and where the face they are watching ticks. The
              // presence line got the toggle first and this cluster did not,
              // which left the verb reachable only from the one place the
              // reader was not looking.
              //
              // ⚠️ `paused` IS THE RUN'S, AND ONLY FOR THE TASK THIS CHIP
              // NAMES — the same `runParts.run?.taskId === wire.block_task`
              // test `face`/`state` above already make. A chip for some other
              // task must never draw itself held because an unrelated clock
              // is: one run per reader, but many chips per day.
              paused: runParts.run?.taskId === wire.block_task ? runParts.run?.paused === true : false,
              onStart: () => runParts.start(wire.block_task as number, shape.title),
              onStop: () => runParts.stop(blockId),
              onDiscard: () => runParts.discard(),
              onTogglePause: () => runParts.togglePause?.(),
            }
          : undefined;

        blocks.push({
          key: `block-${blockId ?? index}`,
          start,
          minutes,
          lane,
          lanes,
          chip: { ...shape, minutes },
          run,
        });

        return;
      }

      blocks.push({
        key: wire.id !== null ? `task-${wire.id}` : `event-${wire.event_id ?? index}`,
        start,
        minutes,
        lane,
        lanes,
        chip: { ...shape, minutes },
      });
    });

    for (const entry of localEntries) {
      // ⚠️ THE OVERRIDES ARE READ HERE TOO — FIXED 2026-09-15, AND THIS LOOP
      // USED TO SKIP THEM. `entry.start`/`entry.minutes` are where the SERVER
      // put this block or chip when it answered the create, and this loop
      // drew them straight — as if nothing this session created could then
      // be dragged. It can: `mineAgendaMayMove()` grants any chip carrying
      // `data-block-id` regardless of `can_edit`, and task chips on this
      // clock are editable for duration grips (body-drag still goes through
      // `planClockDrag`). So the engine armed on a fresh block exactly as it
      // arms on a wire one, drew its live feedback across the gesture, wrote,
      // and called `onBlockMoved`/`onChipScheduled` back — which set the
      // override, which this loop then ignored, so the very next render put
      // the chip back on the hour it was booked at. The drag looked like it
      // worked and then undid itself, while the write it made stood.
      //
      // Read the same way the wire loop above reads them: a block by its
      // block id, a chip by its task id, `??` (never `||`) so a `time: null`
      // — `ChipOverride.time`'s own "untimed" — falls through to where the
      // create put it rather than to minute zero. `chip.time`/`chip.minutes`
      // are restamped alongside, mirroring the wire loop's own `{ ...shape,
      // minutes }` off a `hhmm(start)`-rewritten wire: a block that moved to
      // 13:00 while its own clock line still said 10:00 is the same defect
      // wearing a different face.
      const moved = entry.blockId !== null ? blockOverride.get(entry.blockId) : undefined;
      const rescheduled = entry.taskId !== null ? chipOverride.get(entry.taskId) : undefined;
      const start = moved?.start ?? rescheduled?.time ?? entry.start;
      const minutes = moved?.minutes ?? rescheduled?.minutes ?? entry.minutes;

      // A freshly-created block/task has no server-assigned lane — drawn in
      // its own single-wide column until the next full load re-lays it out.
      blocks.push({
        key: entry.key,
        start,
        minutes,
        lane: 0,
        lanes: 1,
        chip: { ...entry.chip, time: hhmm(start), minutes },
      });
    }

    return blocks;
  }

  const bandShown = useMemo(
    () => page.band.shown.map((wire) => resolveMineCalendarChip(wire, people, labels, spaceContext)),
    [page.band.shown, people, labels]
  );
  const bandRest = useMemo(
    () => page.band.rest.map((wire) => resolveMineCalendarChip(wire, people, labels, spaceContext)),
    [page.band.rest, people, labels]
  );

  const styles = StyleSheet.create({
    root: {
      position: 'relative',
    },
    toolsRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 4,
      marginBottom: 4,
    },
    zoomButton: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
    },
    zoomButtonDisabled: {
      opacity: 0.4,
    },
    zoomGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens['ink-soft'],
    },
    emptyDay: {
      marginTop: 8,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.faint,
    },
    body: {
      position: 'relative',
    },
    // ⚠️ THE DROP GHOST'S OWN SHAPE — `planner.js:950-983`'s own
    // `showGhost(start, minutes, title)`, never `MineAgendaComposerGhost`
    // (the bare-grid HOVER preview, `MineAgendaComposer.tsx`'s own docblock:
    // "never planner.js's DIFFERENT, $planner-only ghost shape"). A drop
    // carries a row already named, and a block IS a length, so both ends are
    // stated — `offerFace(start, minutes, true)` below — and the box is
    // drawn at the length it will actually book, not at a fixed line height.
    dropGhost: {
      position: 'absolute',
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      paddingVertical: 3.2,
      paddingHorizontal: 6.4,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens.line,
      overflow: 'hidden',
    },
    dropGhostIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      lineHeight: 15.6,
      color: tokens.faint,
    },
    dropGhostTitle: {
      flexShrink: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: '600',
      color: tokens.ink,
    },
    dropGhostClock: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: '600',
      color: tokens.faint,
    },
  });

  const showEmpty = page.dayEmptyText !== null;

  const blocks = buildTimedBlocks();
  // ⚠️ NOT `useMemo`'d — a plain object built fresh every render.
  // `column` used to be memoised on `[page.shownDay, page.isToday]`
  // and then have `.blocks` MUTATED onto it in this same render
  // callback, which is a side effect against a value React is
  // entitled to treat as immutable and reuse across renders it decides
  // not to redo. Building the whole object here, with `blocks`
  // already in hand, needs no memo and mutates nothing.
  const column: MineAgendaColumn = { key: page.shownDay, isToday: page.isToday, blocks };
  // Plan §11: free-time labels and mid-day folds, recomputed from the drawn blocks so they follow a drag.
  // A task chip's stored duration (a resize's override, else the wire's `minutes`, else what the composer
  // made it with) and whether a block of its own sits on this day — `taskIsBooked()`'s two facts.
  const ownBlocks = new Set(page.agenda.timed.flatMap((wire) => (wire.type === 'time_block' && typeof wire.block_task === 'number' ? [wire.block_task] : [])));
  const storedMinutes = new Map<number, number | null>([
    ...page.agenda.timed.flatMap((wire): [number, number | null][] => (wire.type !== 'time_block' && wire.id !== null ? [[wire.id, wire.minutes ?? null]] : [])),
    ...localEntries.flatMap((entry): [number, number | null][] => (entry.taskId !== null ? [[entry.taskId, entry.minutes]] : [])),
  ]);
  const freeTime = usePlanFreeTime(containerNode, page.shownDay, {
    hours: page.agenda.hours.map((hour) => hour.band),
    workWindow: page.workWindow,
    blocks,
    taskFacts: (chip) => (chip.taskId === null || !storedMinutes.has(chip.taskId) ? undefined : {
      durationMinutes: chipOverride.get(chip.taskId)?.minutes ?? storedMinutes.get(chip.taskId) ?? null,
      ownBlock: ownBlocks.has(chip.taskId),
    }),
    now: page.isToday ? (tickedNow ?? page.agenda.nowMinutes) : null,
    hourHeightPx: zoom.hourHeightPx,
    earlyOpen,
    lateOpen,
    t,
  });
  const rows = freeTime.rows;

  // ⚠️ M5 — THE FOLD BADGES' OWN COUNT, DERIVED FROM WHAT IS ACTUALLY
  // DRAWN. `agenda.js:1573-1591`'s own `blocksInBand()`: the server's
  // `earlyCount`/`lateCount` are frozen at load, so a block dragged
  // into (or out of) a folded band after the page loaded left the one
  // signal that makes folding an informed decision lying — and worse,
  // folding a band that still holds work draws those blocks at a
  // negative offset. Re-counted from the SAME list just rendered.
  const earlyCount = blocks.filter((block) => block.start < page.agenda.earlyMinutes).length;
  const lateCount = blocks.filter((block) => block.start + block.minutes - 1 >= page.agenda.lateMinutes).length;
  const hasBand = bandShown.length > 0 || bandRest.length > 0;

  return (
    <View
            ref={takeContainer}
            style={styles.root}
            dataSet={{
              mineAgendaScope: '',
              planClock: '',
              // ⚠️ B4 — `plan.blade.php:1177-1195`'s own four declarations,
              // moved onto this file's own scope root (`AgendaHost.tsx`'s
              // identical `scopeDataSet` pattern). `web/menu/row.ts`'s
              // `offers()`/`logTimeOffered()` both ask the DOCUMENT
              // (`document.querySelector('[data-menu-offers~="…"]')` /
              // `'[data-menu-log-time]'`), so WHERE these sit does not
              // gate them — but `data-details`/`data-calendar-mode`
              // matter to the stylesheet as an ANCESTOR of every chip,
              // which this root is and Blade's own wrapping `<div>`
              // (`screens/App/Plan.tsx`'s own `.tasks-plan-clock
              // .tasks-calendar-scope`, a sibling batch's file, carries
              // none of these) was. Without them a chip's ⋯ loses the
              // Dates section, the priority/rank submenu and "Plan
              // time…", and ticking a block done never offers to log its
              // minutes.
              details: 'due',
              detailsOther: '',
              // ⚠️ `plan` IS UNCONDITIONAL ON THIS SCREEN'S OWN TERMS —
              // Blade's own comment on this exact token, kept: "though no
              // chip here can use it, that is the right reading: it says a
              // block created on this screen would be VISIBLE on it," true
              // unconditionally on `/plan`. What it now waits for is this
              // host's own registration and nothing else — one render, no
              // loader, see the §"Plan time…" block above for why that half
              // is not the same half `AgendaHost.tsx` reads.
              menuOffers: planForReady ? 'dates ranks plan' : 'dates ranks',
              calendarMode: 'day',
              // ⚠️ `blockLogTime` ALONE, NO `timeBlocks` HALF — Blade's own
              // comment on this exact attribute: "this page draws blocks by
              // construction," unlike the ambient calendar partial `/mine`
              // shares across a screen that might not.
              ...(page.blockLogTime ? { menuLogTime: '' } : {}),
            }}
            accessibilityLabel={page.dayLabel}
            testID="plan-clock"
          >
            {/* ⚠️ M1 — RENDERED ONLY WHEN THE FILTERED BAND HOLDS SOMETHING.
                `agenda.blade.php:168` omits the row outright when the
                planner's own filtered/capped band is empty — Blade's own
                comment on the planner branch: "an empty one is a permanent
                3.2rem strip saying nothing." */}
            {hasBand && (
              <PlanClockAllDayBand
                allDayLabel={words.allDay}
                dayKey={page.shownDay}
                shown={bandShown}
                rest={bandRest}
                expanded={bandExpanded}
                onToggleExpanded={() => setBandExpanded((was) => !was)}
                showLabel={page.band.moreLabel}
                hideLabel={page.band.lessLabel}
                vocabulary={vocabulary}
                clock={clock}
                icon={icon}
                onOpenTask={(id) => rowMenu.onOpenTask(id)}
                onOpenEvent={onOpenEvent}
                onRowMenu={dispatchRowMenu}
                gutterPx={zoom.gutterPx}
                testID="plan-clock-band"
              />
            )}

            {showEmpty && (
              <Text style={styles.emptyDay} testID="plan-clock-empty">
                {page.dayEmptyText}
              </Text>
            )}

            <MineAgendaFold
              band="early"
              open={earlyOpen}
              disabled={earlyCount > 0 && earlyOpen}
              count={earlyCount}
              showLabel={words.showEarlierHours}
              hideLabel={words.hideEarlierHours}
              icon={icon}
              onPress={() => setEarlyOpen((was) => !was)}
              gutterPx={zoom.gutterPx}
              testID="plan-clock-fold-early"
            />

            <View style={styles.body}>
              <MineAgendaGrid
                hours={freeTime.hours}
                free={freeTime.free}
                windowStart={windowStart}
                earlyOpen={earlyOpen}
                lateOpen={lateOpen}
                hourHeightPx={zoom.hourHeightPx}
                textScale={props.textScale}
                nowMinutes={page.agenda.nowMinutes}
                columns={[column]}
                vocabulary={vocabulary}
                clock={clock}
                icon={icon}
                onOpenTask={(id) => rowMenu.onOpenTask(id)}
                onOpenEvent={onOpenEvent}
                onOpenBlock={onOpenBlock}
                onRowMenu={dispatchRowMenu}
                gutterPx={zoom.gutterPx}
                testID="plan-clock-grid"
              />

              {/* ⚠️ PORTALED ONTO THE CANVAS, NOT RENDERED HERE INLINE — see
                  this file's own top docblock (defect 3) and `composerNode`/
                  `ghostNode`'s own comment where they are declared, above.
                  Every prop below is unchanged from the inline version; only
                  where the element mounts moved. */}
              {page.canEdit && compose.draft !== null && compose.draft.day === page.shownDay && composerNode !== null &&
                createPortal(
                  <QuickCreateAnchor
                    day={compose.draft.day}
                    start={compose.draft.start}
                    minutes={compose.draft.minutes}
                    windowStart={windowStart}
                    hourHeightPx={zoom.hourHeightPx}
                    rows={rows}
                    title={compose.draft.title}
                    description={compose.draft.description}
                    priority={compose.draft.priority}
                    spaces={quickSpaces}
                    spaceId={compose.draft.spaceId}
                    fields={quickFields}
                    busy={compose.draft.busy}
                    focusToken={compose.draft.focusToken}
                    mode={compose.mode}
                    showModeToggle={page.timeBlocks}
                    timeFormat={clock}
                    icon={icon}
                    // `app.tasks` — "Tasks" (js group), the name field's own accessible name.
                    accessibilityLabel={t('tasks')}
                    vocabulary={quickCreateVocabulary(t)}
                    onChangeTitle={compose.onChangeTitle}
                    onChangeDescription={compose.onChangeDescription}
                    onChangeMinutes={compose.onChangeMinutes}
                    onChangePriority={compose.onChangePriority}
                    onChangeSpace={compose.onChangeSpace}
                    onChangeMode={compose.onChangeMode}
                    onSubmit={compose.submit}
                    onClose={compose.closeComposer}
                    notice={compose.draft.notice}
                    testID="plan-clock-composer"
                  />,
                  composerNode
                )}

              {page.canEdit && compose.draft === null && compose.ghost !== null && compose.ghost.day === page.shownDay && ghostNode !== null &&
                createPortal(
                  // ⚠️ F6 — WRAPPED IN A PLAIN `<div style={{ pointerEvents:
                  // 'none' }}>` (`GHOST_PASSTHROUGH_STYLE`, module scope),
                  // NEVER AN `@piju/ui` `View`. A `View`'s own default reset
                  // sets `position: relative` (the same fact `styles.root`'s
                  // "every View is z-index 0" note rests on), which would
                  // make THIS wrapper the nearest positioned ancestor for
                  // `MineAgendaComposerGhost`'s own `position: absolute;
                  // left: 0; right: 0; top: …` styling instead of the canvas
                  // node — breaking its width and vertical placement. A bare
                  // `<div>` with no `position` set defaults to `static`,
                  // which the CSS absolute-positioning algorithm skips
                  // straight past, so the ghost still resolves against the
                  // canvas exactly as it did with no wrapper at all.
                  //
                  // `pointerEvents: 'none'` is why this wrapper exists at
                  // all — `MineAgendaComposerGhost` is `aria-hidden` and
                  // wires no press handler of its own (checked in its own
                  // file before assuming), so it was never a genuine press
                  // target; the only reason it is reachable by
                  // `bareGridHit()` at all is that portalling it onto the
                  // canvas (defect 3, above) made `target.closest('[data-
                  // mine-agenda-canvas]')` succeed from inside it, same as
                  // it already did from the bare canvas surface beneath —
                  // the SAME outcome either way, so letting the pointer pass
                  // through changes nothing `bareGridHit()` decides and
                  // needs no exclusion-list entry (contrast the drop ghost
                  // below, where the outcome is NOT the same either way —
                  // see `bareGridHit()`'s own comment, above).
                  <div style={GHOST_PASSTHROUGH_STYLE}>
                    <MineAgendaComposerGhost
                      start={compose.ghost.start}
                      minutes={compose.ghost.minutes}
                      windowStart={windowStart}
                      hourHeightPx={zoom.hourHeightPx}
                      rows={rows}
                      icon={icon}
                      timeFormat={clock}
                      testID="plan-clock-ghost"
                    />
                  </div>,
                  ghostNode
                )}

              {dropGhost !== null &&
                dropGhostNode !== null &&
                createPortal(
                  // ⚠️ M8 — THE BACKLOG→CLOCK DROP'S OWN GHOST, NOT
                  // `MineAgendaComposerGhost` (see this file's own top
                  // docblock, and `styles.dropGhost`'s own). Named, timed both
                  // ends, and drawn at the length it will actually book —
                  // `planner.js:950-983`'s own `showGhost()`, minus the
                  // off-canvas "carry" card that follows the pointer past the
                  // clock's own edges (`planner.js:1010-1037`) and the
                  // `is-lifted`/`tasks-dragging`/`is-drop-target` DOM classes
                  // (`@piju/ui` exposes no `className` for a Tier A node to
                  // carry one) — both real, disclosed gaps; see this batch's
                  // own report. Portaled onto the canvas alongside the other
                  // two — same spill, same fix, see defect 3 above.
                  //
                  // ⚠️ F6 — NOT `pointerEvents: 'none'`, ON PURPOSE, UNLIKE
                  // `MineAgendaComposerGhost`'s own portal above. For THIS
                  // ghost, `pointerEvents: 'none'` would not fix the
                  // double-ghost `bareGridHit()`'s own comment (above)
                  // describes: skipping it in hit-testing only reveals the
                  // bare canvas UNDERNEATH it, which `bareGridHit()` still
                  // reads as "bare grid" — `compose.showGhost()` firing
                  // under an active drag would survive unchanged.
                  // `bareGridHit()`'s own `[data-plan-clock-drop-ghost]`
                  // exclusion is what actually restores the pre-portal
                  // behaviour, and it REQUIRES this element to keep
                  // receiving the pointer event as its target — do not add
                  // `pointerEvents: 'none'` here without also removing that
                  // exclusion, or it becomes dead code the moment this
                  // element stops being reachable as a hit target.
                  <View
                    aria-hidden
                    style={[styles.dropGhost, { top: blockTop(dropGhost.start, windowStart, zoom.hourHeightPx, rows), height: rows === undefined ? blockHeight(dropGhost.minutes, zoom.hourHeightPx) : blockTop(dropGhost.start + dropGhost.minutes, windowStart, zoom.hourHeightPx, rows) - blockTop(dropGhost.start, windowStart, zoom.hourHeightPx, rows) }]}
                    dataSet={{ planClockDropGhost: '' }}
                    testID="plan-clock-drop-ghost"
                  >
                    <Text style={styles.dropGhostIcon}>{icon('fas fa-hourglass-half')}</Text>
                    <Text style={styles.dropGhostTitle} numberOfLines={1}>
                      {dropGhost.title}
                    </Text>
                    <Text style={styles.dropGhostClock} testID="plan-clock-drop-ghost-says">
                      {planClockDropSays(dropGhost.book, dropGhost.start, dropGhost.minutes, clock)}
                    </Text>
                  </View>,
                  dropGhostNode
                )}
            </View>

            <MineAgendaFold
              band="late"
              open={lateOpen}
              disabled={lateCount > 0 && lateOpen}
              count={lateCount}
              showLabel={words.showLaterHours}
              hideLabel={words.hideLaterHours}
              icon={icon}
              onPress={() => setLateOpen((was) => !was)}
              gutterPx={zoom.gutterPx}
              testID="plan-clock-fold-late"
            />

          </View>
  );
}

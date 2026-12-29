/**
 * Plan — the container half of `/plan`. Batch 13g, last of the page: 13a
 * (props/transport), 13b (the backlog), 13c (the clock), 13c2 (the head),
 * 13d (the three remaining modals — "Plan with AI" was already built) and
 * 13d2 (their tests) all landed, uncommitted, and nothing composed them
 * until this file. `PlannerController::show()` already returns
 * `$this->appScreen($request, 'App/Plan', …)`, so this is the component
 * that answers it.
 *
 * Modelled on `Focus.tsx`/`Mine.tsx`: `useChrome(url, title, 'plan')`,
 * `useFlash(flash)`, `void appShell; void bodyClass;`. Every sentence this
 * page draws is a prop the controller already built with `__()` — this file
 * moves no data of its own and reaches for neither `t()` nor `PijuT` for
 * anything the controller could have said.
 *
 * Owns six pieces, each already built by a sibling batch:
 * `PlanHeadHost` (chrome, stepper, capacity, tools, week strip — and its
 * OWN `LensNote` for the workspace lens, fed by `workspaceLens`/
 * `workspaces`/`lensQuery` below — this file draws no second one),
 * `PlanBacklog` (Tier A, the four piles), `ClockHost` (the day's clock),
 * and the three modals — `PlanAtHost`, `PlanCloseHost`, `PlanWeekHost` —
 * each reading its own open/close store and portalling to `document.body`,
 * so their position in this tree does not matter.
 *
 * ⚠️ AND `PlanWithAiHost` IS THE FOURTH MODAL THIS PAGE USES AND THE ONE IT
 * MUST NOT MOUNT. `chrome/Shell.tsx:420` already mounts it once for EVERY
 * React screen, because the masthead's own "Plan with AI" opens it from
 * anywhere. This file used to mount a second copy, and two copies of that
 * host is not a harmless duplicate: each one, on open, walks
 * `document.body.children` and sets `inert` on every child that is not ITS
 * OWN backdrop — so each inerts the other's, and both are inert. Measured on
 * the running page: `document.querySelectorAll('.piju-plan-ai-backdrop')`
 * answered two nodes, `inert` on both. The modal painted, took no click, and
 * could not be closed. The two also fight over `document.body.style
 * .overflow`: the second saves the first's `hidden` as the value to restore,
 * so the page could be left unscrollable after the modal was gone. One
 * mount, in the `Shell` — never a second one here.
 *
 * ⚠️ THE ZOOM HOOK IS CALLED EXACTLY ONCE, HERE — `useMineAgendaZoom()`'s
 * own docblock, and `PlanHeadHost.tsx`'s/`ClockHost.tsx`'s own `zoom` prop
 * docblocks say the same thing from the other side: both used to call the
 * hook themselves, which meant two independent `step`/`hourHeightPx`
 * `useState`s over one `app.agenda.zoom` localStorage key, two writers of
 * one `--agenda-hour` custom property, and two sets of `wheel`/`gesture`
 * listeners on one scope element — a pinch stepped the zoom twice, and the
 * head's own stepper left the grid's copy stale. This file calls it once
 * and hands the SAME result to both — never build a second one.
 *
 * ⚠️ ONE `RunHost`, NOT THREE — fix batch E, the identical shape of the zoom
 * bug just above but for the page's running clock. `PlanHeadHost.tsx`,
 * `ClockHost.tsx` and `PlanCloseHost.tsx` each used to mount their OWN
 * `RunHost`, each with its own `useState` and its own `useRunClock` — three
 * independent copies of the one fact `RunHost.tsx`'s own docblock says must
 * be "held in one place" ("a run drawn per chip would be the same fact
 * written a dozen times, free to disagree with itself"). Pressing ▶ on a
 * block chip (`ClockHost`'s own copy) left the head's presence line — the
 * page's only run indicator — blank; stopping from the day-close drawer
 * (`PlanCloseHost`'s own copy) left the head's line still ticking, and a
 * press on ITS ⏹ then asked the server to stop a run already closed
 * (`run_stop_gone`). This file now mounts the ONE `RunHost`, wrapping the
 * whole page tree, seeded from `head.openRun` (the same state `onPlanChanged`
 * folds a fresh `/plan/head` reading into below, so a booking and a run
 * agree) and hands its `parts` to all three consumers as a `runParts` prop.
 * `PlanHeadHost` is the only one of the three that renders `parts.presence`
 * — `ClockHost`/`PlanCloseHost` read only `run`/`face`/`start`/`stop`/
 * `discard` — so `runLabels.runPresence` below only has to be right for the
 * head; see its own docblock, just below `onPlanChanged`.
 *
 * ⚠️ `onOpenTask`/`onRowMenu` FOR THE BACKLOG ARE THIS FILE'S OWN, NOT
 * `useMineRowMenu()`. That hook (`web/app/mine/useMineRowMenu.ts`) is built
 * for `/mine`'s own rows — `[data-task-row][data-task-id]` — and a plan
 * backlog row deliberately never carries either
 * (`PlanBacklogRow.tsx`'s/`plan.blade.php`'s own top-of-file warning: twenty
 * other modules bind `data-task-id`). `onOpenTask` opens the task panel the
 * same door every other screen uses (`openDrawer`, `web/seams.ts`) — the
 * vanilla planner's own `window.TaskDrawer.open(id)` on a title press,
 * ported. `onRowMenu` finds the row by ITS OWN identity, `[data-plan-task]`
 * (the row's identity marker — it writes two more, `data-plan-open` and
 * `data-plan-focus`, which are the two URLs the menu's own rows are gated
 * on rather than anything this file looks up), and opens the same inverted
 * bridge `useMineRowMenu.ts` uses — because a `Pressable`'s `onClick` eats its
 * own event before `web/menu/row.ts`'s document-level delegate ever sees it
 * (`seams.ts`'s own docblock on `openRowMenu`).
 *
 * ⚠️ BUT THROUGH `openPlanRowMenu`, NOT `openRowMenu` — A DIFFERENT LIST, AND
 * IT WAS THE WRONG ONE HERE. `openRowMenu` reaches `web/menu/row.ts`'s
 * `openMenu()`, which is the TASK menu: it resolves `data-task-id` and returns
 * having drawn nothing when a row has none (`:2596`). A backlog row carries
 * `data-plan-task` and deliberately never that, so the ⋯ on this page opened
 * no panel at all — not a shorter menu, no menu — and nothing threw.
 * `openPlanRowMenu` reaches `openPlanMenu()`, which fills `planItemsFor()`,
 * the list a Blade backlog ⋯ has always opened. There is no `data-row-menu-for` marker on the ⋯ BUTTON
 * (`PlanBacklogRow.tsx`'s three markers are all on the ROW itself), so the
 * menu is positioned off the row's own rect rather than the button's — a
 * disclosed approximation, not a measured position; see this batch's own
 * report.
 *
 * ⚠️ `key={shownDay}` ON `PlanBacklog`, PER ITS OWN DOCBLOCK. Which tab
 * opens is local state, computed once from the FIRST `backlog` prop that
 * component ever receives; a reader who navigates to a different day is
 * meant to see the same "first pile with anything in it" default a full
 * Blade load gave them, which only happens if this file remounts it.
 *
 * ⚠️ `onPlanChanged` REFETCHES `/plan/head`, WHICH NOTHING ELSE ON THIS
 * PAGE DOES — `ClockHost.tsx`'s own docblock says the signal exists because
 * a drop, a compose or a resize changes the capacity line and the week
 * bars, and that arithmetic ("Free before HH:MM", bars normalised against
 * the week's busiest day) cannot honestly be redone in the browser
 * (`PlannerController::head()`'s own docblock). It names "13c2's plate" as
 * the refetch's owner; `PlanHeadHost.tsx` draws only static props and reads
 * no endpoint, so this file is the one left to do it. `capacity`/`week`/
 * `openRun` are held as local state, seeded from the page's own props and
 * replaced wholesale from `/plan/head`'s answer; `bookend`/`closeNudge` are
 * never refreshed by that endpoint (`PlannerController::head()`'s own
 * docblock says so) and stay exactly as the page loaded them. A stale
 * answer — this page moved to another day while the fetch was in flight —
 * is dropped by comparing the endpoint's own `day` against `shownDay`, the
 * same rule `PlanCloseHost.tsx`'s `loadFacts()` follows for its own fetch.
 * A refusal is left silent, `Focus.tsx`'s own stance for a background
 * refresh whose write already landed: the figures stay one drop stale until
 * the next successful write or the next full load, which is honest, and
 * flashing an error over a page nobody asked to leave would not be.
 *
 * ⚠️ NO `chips`/`actions` ON `AppBarPage` — a gap, not a choice.
 * `plan.blade.php:31-43` draws a lead chip (`app.plan_lead`) and a "Back to
 * My tasks" action (`app.my_tasks`, `/mine?view=calendar&cal=day&day=…`),
 * and `PlannerController::show()` sends neither sentence. Building the href
 * would be one line; the two words would not be — see this batch's own
 * report rather than a literal English string here.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';

import { PlanBacklog, type PlanBacklogProps } from '@piju/ui/components/app/plan/PlanBacklog';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { ClockHost, type PlanClockAgendaWords, type PlanClockBandWire } from '../../app/plan/ClockHost';
import { PlanHeadHost, type PlanHeadHostProps } from '../../app/plan/PlanHeadHost';
import { PlanAtHost, type PlanAtWords } from '../../app/plan/PlanAtHost';
import { PlanCloseHost, type PlanCloseWords } from '../../app/plan/PlanCloseHost';
import { PlanWeekHost, type PlanWeekCloseWords, type PlanWeekOpenWords } from '../../app/plan/PlanWeekHost';
import { DayPriorityRow, type DayFocusData, type DayFocusWords } from '@piju/ui/components/app/home/HomeIntentions';
import { usePriorityTick } from '../../app/plan/usePriorityTick';
import { usePlanRowMenuSeams } from '../../app/plan/usePlanRowMenuSeams';
import { usePlanRowContextMenu } from '../../app/plan/usePlanRowContextMenu';
import { RunHost } from '../../app/run/RunHost';
import type { OpenRun } from '@piju/ui/components/app/run/RunPresence';
import type { MineDayAgenda, MineOpenRun } from '../../app/mine/props';
import { useMineAgendaZoom } from '../../app/mine/useMineAgendaZoom';
import { useRootTextScale } from '../../chrome/useRootTextScale';
import type { AppScreenProps } from '../../app/types';
import { openDrawer, openPlanRowMenu } from '../../seams';
import { useFlash } from '../../system/useFlash';
import { t } from '../../t';
import { post, read } from '../../write';

/**
 * How long a `tasks:task-updated` burst is folded into one re-ask.
 *
 * ⚠️ 120 ms, THE SAME NUMBER AS `home/useLive.ts`'s `REASK_AFTER_MS` AND
 * `app/mine/useMineLive.ts`'s copy of it, and a fourth copy rather than an
 * import for the reason the third one gives: those two are hooks a screen
 * takes wholesale, and this page takes neither. See the listener below for
 * what it is folding.
 */
const REASK_AFTER_MS = 120;

/**
 * The mark every gesture on this page puts on `document.body` while it runs —
 * `web/app/mine/agendaDrag.ts:222`'s own `DRAGGING_CLASS`, restated the way
 * `ClockHost.tsx:381` already restates it (that file's own note: the constant
 * is private to `agendaDrag.ts`, and the SAME class, never a second
 * mechanism). Read below, never written here.
 */
const DRAGGING_CLASS = 'tasks-dragging';

/**
 * The two members of `web/viewRefresh.ts` this page asks for, read off
 * `window` rather than imported.
 *
 * ⚠️ OPTIONAL THROUGHOUT, AND THAT IS THE SAME "the object may not be there
 * yet" FACT `useMineLive.ts`'s and `ClockHost.tsx`'s own `ViewRefreshSeam`
 * declare. `web/viewRefresh.ts` ships in the Inertia entry itself
 * (`pages/inertia.tsx:58`), which loads after this screen's mount effect, so
 * every read has to admit that it answered nothing.
 */
interface PlanViewRefreshSeam {
  adopted?(): boolean;
  refresh?(): Promise<unknown>;
}

/**
 * ⚠️ EXPORTED SO THE TEST CAN BE TYPED AGAINST IT. The page's own test spread
 * its fixture as `any`, so a prop added here arrived there as `undefined`
 * with the suite green and `tsc` silent — the one contract check on this page
 * was the one thing switched off.
 */
export interface Props extends AppScreenProps {
  dayLabel: string;
  /** `Y-m-d`. */
  shownDay: string;
  isToday: boolean;
  closeNudge: boolean;
  openRun: MineOpenRun | null;
  agenda: MineDayAgenda;
  band: PlanClockBandWire;
  agendaWords: PlanClockAgendaWords;
  canEdit: boolean;
  timeBlocks: boolean;
  blockLogTime: boolean;
  aiUsable: boolean;
  dayEmptyText: string | null;
  newTaskMinutes: number | null;
  backlog: PlanBacklogProps['backlog'];
  /**
   * ⚠️ NOT ALL OF THIS PAGE'S WIRE, AND THE LIST HAS TO BE KEPT HONEST — a
   * prop named here as "unread" while something below reads it is how the
   * last two gaps on this page survived being written down. What
   * `PlannerController::show()` sends and NOTHING in this tree reads today
   * is: `spaceLabels`, `planFind` and `planElsewhere`. `PlanBacklog.tsx`
   * folds its own filter off `title`/`context` rather than `planFind`, and
   * the "elsewhere day" link is `PlanBacklogRow.tsx`'s own remaining
   * disclosed gap (a root-group sentence a browser cannot compose, which is
   * why the controller finishes it and why it is worth reading one day).
   * `plannedMinutes`, `planEstimates`, `planOrder`, `planSettled`,
   * `planFocusHrefs` and `planOpenHrefs` are all declared and spent below.
   * Left off this type rather than declared and ignored.
   */
  planFacts: unknown;
  personalSpaceId: number;
  week: PlanHeadHostProps['week'];
  bookend: PlanHeadHostProps['bookend'];
  /**
   * The week's own sentence, or `null` when the week has no intentions —
   * `plan.blade.php:760-775`'s button, which the flip lost outright while
   * `bookend.line`/`bookend.more` stayed on the wire with nothing drawing them.
   */
  weekLine: PlanHeadHostProps['weekLine'];
  /**
   * Today's top priority (`HomeScreen::intentionsFor()`), `null` on any other day — Q7 of
   * 2026-10-19-home-week-and-day-focus.md. A lazy prop on the server, resolved after the lens clears.
   */
  priority: Priority | null;
  /** What the backlog row draws beside its title, and the order it sits in. */
  planEstimates: PlanBacklogProps['estimates'];
  plannedMinutes: PlanBacklogProps['plannedMinutes'];
  planOrder: PlanBacklogProps['order'];
  planSettled: PlanBacklogProps['settled'];
  /**
   * The two URLs a backlog row's ⋯ menu is gated on, both resolved from a
   * NAMED route by `PlannerController::show()` — `planOpenHrefs`
   * (`app.items.open`) and `planFocusHrefs` (`app.focus`). This file only
   * hands them on; the row stamps them and `web/menu/row.ts` reads them. See
   * `PlanBacklogRow.tsx`'s own top docblock, and `planFocusHrefs`'s own
   * docblock for the rule both keep.
   */
  planOpenHrefs: PlanBacklogProps['openHrefs'];
  planFocusHrefs: PlanBacklogProps['focusHrefs'];
  labels: PlanHeadHostProps['labels'];
  /** `PlanBacklogLabels` minus `rowMenu`, which is a `js`-group key read through `t()` below — see this file's own top docblock and `PlannerController::show()`'s own note beside `backlogWords`. */
  backlogWords: Omit<PlanBacklogProps['labels'], 'rowMenu'>;
  atWords: PlanAtWords;
  /**
   * The three length caps, each read from the service that enforces it —
   * `TaskDayCloseService::NOTE_MAX` and `TaskWeekCloseService::TITLE_MAX`/
   * `NOTE_MAX`. The modals carried them as literals (160/500/500), which is one
   * more place to remember on the day a cap moves.
   */
  caps: { dayNote: number; weekTitle: number; weekNote: number };
  closeWords: PlanCloseWords;
  weekOpenWords: PlanWeekOpenWords;
  weekCloseWords: PlanWeekCloseWords;
  nudgeSaid: PlanHeadHostProps['nudgeSaid'];
  capacity: PlanHeadHostProps['capacity'];
  /** The reader's work window, minutes — `PlannerController`'s `window`, the frame of the clock's free time (plan §11). */
  window: { start: number; end: number };
  workspaces: Record<number, string>;
  workspaceLens: number | null;
  lensQuery: PlanHeadHostProps['lensQuery'];
}

/** `HomeScreen::intentions()`; Plan reads `today`, `words` and `max`, and ignores `week`. */
type Priority = DayFocusData & { words: DayFocusWords; max: number };

/** The head's own figures — the slice `/plan/head` answers. See this file's own top docblock on `onPlanChanged`. */
interface HeadFacts {
  capacity: PlanHeadHostProps['capacity'];
  week: PlanHeadHostProps['week'];
  openRun: MineOpenRun | null;
}

/** `/plan/head`'s own JSON — `PlannerController::head()`. */
interface PlanHeadRefreshBody {
  success?: boolean;
  day?: string;
  capacity?: PlanHeadHostProps['capacity'];
  week?: PlanHeadHostProps['week'];
  run?: MineOpenRun | null;
}

/** `?workspace=` off the address bar — the same read `PlanAtHost.tsx`/`PlanCloseHost.tsx`/`PlanWeekHost.tsx` each keep their own copy of; see those files' own notes on why this is read at call time rather than off a shared module. */
function workspaceQuery(): string {
  const workspace = new URLSearchParams(window.location.search).get('workspace');

  return workspace ? `&workspace=${encodeURIComponent(workspace)}` : '';
}

/**
 * `MineOpenRun` (this page's own `openRun`/`head.openRun` wire shape) into
 * `RunHost`'s own `OpenRun` — `ClockHost.tsx`'s/`AgendaHost.tsx`'s identical
 * `mapOpenRun()`, copied rather than imported (a different file's wire
 * shape, structurally matched — those two files' own docblocks state the
 * same precedent). Fix batch E: this is now the ONLY `mapOpenRun()` that
 * feeds a `RunHost` on `/plan` — see this file's own top docblock.
 */
function mapOpenRun(run: MineOpenRun | null): OpenRun | null {
  if (run === null) return null;

  return {
    taskId: run.task_id,
    startedAt: run.started_at,
    elapsedSeconds: run.elapsed_seconds,
    title: run.title,
    elapsedSaid: run.elapsed_said,
    canStop: run.can_stop,
    canDiscard: run.can_discard,
    unattended: run.unattended,
    proposedMinutes: run.proposed_minutes,
    paused: run.paused,
  };
}

export default function Plan({
  title,
  url,
  flash,
  appShell,
  bodyClass,
  dayLabel,
  shownDay,
  isToday,
  closeNudge,
  openRun,
  agenda,
  band,
  agendaWords,
  caps,
  weekLine,
  priority,
  planEstimates,
  plannedMinutes,
  planOrder,
  planSettled,
  planOpenHrefs,
  planFocusHrefs,
  canEdit,
  timeBlocks,
  blockLogTime,
  aiUsable,
  dayEmptyText,
  newTaskMinutes,
  backlog,
  planFacts,
  personalSpaceId,
  week,
  bookend,
  labels,
  backlogWords,
  atWords,
  closeWords,
  weekOpenWords,
  weekCloseWords,
  nudgeSaid,
  capacity,
  window: workWindow,
  workspaces,
  workspaceLens,
  lensQuery,
}: Props): React.ReactElement {
  // See the file's own docblock.
  void appShell;
  void bodyClass;

  useChrome(url, title, 'plan');
  useFlash(flash);

  // ⚠️ ONE HOOK, ONE DOCUMENT — see this file's own top docblock. The result
  // is handed to BOTH `PlanHeadHost` (draws the stepper) and `ClockHost`
  // (sized by it); neither calls `useMineAgendaZoom()` itself any more.
  const zoom = useMineAgendaZoom();
  const textScale = useRootTextScale();

  // The head's own figures — seeded from the page's own props, replaced
  // wholesale by `onPlanChanged` below. Re-seeded on a day change in case
  // this component is reused across an Inertia visit rather than remounted
  // — see this file's own top docblock on `onPlanChanged`.
  //
  // ⚠️ RESET DURING RENDER, NOT FROM A `useEffect` — React's own documented
  // pattern for "adjust state when a prop changes" ("You Might Not Need an
  // Effect"). `dayKey` tracks the last `shownDay` these figures were seeded
  // from; when it disagrees with the current render's `shownDay`, both are
  // corrected in the SAME render pass, before anything commits — no extra
  // frame, no effect that would also fire (harmlessly, but needlessly) on
  // every ordinary mount.
  const [dayKey, setDayKey] = useState(shownDay);
  const [head, setHead] = useState<HeadFacts>({ capacity, week, openRun });

  // ⚠️ `plannedMinutes` IS STATE, AND `countPlanned()` IS WHY. Vanilla's
  // `planner.js:1538`'s `create()` — the function EVERY write on this page
  // ended in — finished by calling `countPlanned(row, minutes)`, which rewrote
  // the backlog row's own `data-plan-planned`. Everything that later asked how
  // long a block for that row should be (`lengthFor()`, and the "planned 40m
  // of 2h" sentence beside it) read the NEW total.
  //
  // This page held the same map as a static Inertia prop with no writer, so
  // the subtraction never moved: a 2h task with 40m standing sized its next
  // booking at 80 minutes, and its next, and its next — 200 minutes against a
  // 120-minute estimate, silently, with the row still reading "40m planned"
  // until a full reload. `ClockHost.tsx`'s own `tasks:block-created` docblock
  // named the unported `countPlanned` as a gap while it was only reachable by
  // dragging the same row twice; the backlog's row menu makes it one press.
  //
  // So the count lives here, the one place above all three readers (the
  // backlog's sentence, the clock's drop sizing, the row menu's two entries),
  // and `tasks:block-created` is what moves it — the same event `ClockHost`
  // already draws its chip from, carrying the minutes the SERVER stored rather
  // than the ones asked for (see `planBook.ts`'s own placement note).
  const [planned, setPlanned] = useState<Record<number, number>>(plannedMinutes);

  // ⚠️ THE PRIORITY IS THE PROP, AND A SAVE'S ANSWER ONLY WHILE THAT PROP IS STILL THE ONE IT REPLACED. Plan outlives a
  // change of `shownDay`, and `TasksViewRefresh.refresh()` is a `preserveState` visit, so a `useState` seeded from the
  // prop would keep today's row on tomorrow and ignore a refreshed prop. A new prop identity wins.
  const [saved, setSaved] = useState<{ from: Priority | null; value: Priority } | null>(null);
  const drawn = saved !== null && saved.from === priority ? saved.value : priority;
  // The tick: the completion door on its own node, drawn from that node's state — see `usePriorityTick`.
  const priorityTick = usePriorityTick(drawn);

  if (shownDay !== dayKey) {
    setDayKey(shownDay);
    setHead({ capacity, week, openRun });
    setPlanned(plannedMinutes);
    setSaved(null);
  }

  // ⚠️ A STALE DAY IS DROPPED — `ClockHost.tsx`'s own `tasks:block-created`
  // guard (`if (detail.day !== page.shownDay) return;`) keeps the identical
  // rule for the identical event, and for the identical reason: this
  // component outlives a day change (`shownDay` moves without a remount —
  // the render-phase reset just above is what makes that survivable at
  // all), so a block placed on a day now behind the reader must not be
  // added to `planned`, which `plannedMinutes` documents as "the plan that
  // still stands, read from the day on screen forward".
  //
  // The event fires from `planBook.ts`'s `POST /blocks` answer, which can
  // land well after the press that started it — long enough for a head
  // arrow to move `shownDay` in between. Without the guard, that late
  // answer's minutes are added to whatever day is on screen WHEN IT LANDS,
  // not the day it was placed on: a backlog row reads "…m planned" on a day
  // with no block, and `wantedMinutesFor()`/`remainingMinutesFor()`
  // (`usePlanRowMenuSeams.ts`) size the next booking off the inflated
  // number — permanently, since `setPlanned` only resets on a day change.
  //
  // ⚠️ THE COMPARISON MUST READ THE CURRENT DAY, NOT THE MOUNT-TIME ONE —
  // this effect keeps `[]` deps (an event this page cares about for its
  // whole life, not one page-with-a-day), so `shownDay` cannot be read from
  // the closure: it would freeze at whatever `shownDay` was on the render
  // that registered the listener, and every later comparison would be
  // against that stale day rather than the one actually on screen — turning
  // a MISSING guard into a WRONG one that starts rejecting the events it
  // should accept and accepting the ones it should reject the moment the
  // day changes, and looks correct right up until it does. `shownDayRef`
  // is written on every render (never inside an effect, so there is no
  // extra frame where it lags the prop) and is what the listener reads —
  // the alternative, `[shownDay]` deps the way `ClockHost` does it, would
  // work too but re-subscribes the DOM listener on every day change for a
  // page that already re-seeds `planned` wholesale on that same change;
  // the ref keeps the one listener installed for the page's whole life and
  // only changes what it compares against.
  const shownDayRef = useRef(shownDay);
  shownDayRef.current = shownDay;

  useEffect(() => {
    function onBlockCreated(event: Event): void {
      const detail = (event as CustomEvent<Record<string, unknown>>).detail;
      const taskId = typeof detail?.taskId === 'number' ? detail.taskId : null;
      const minutes = typeof detail?.minutes === 'number' ? detail.minutes : null;
      const day = typeof detail?.day === 'string' ? detail.day : null;

      if (taskId === null || minutes === null || minutes <= 0) return;
      if (day !== shownDayRef.current) return;

      setPlanned((was) => ({ ...was, [taskId]: (was[taskId] ?? 0) + minutes }));
    }

    document.addEventListener('tasks:block-created', onBlockCreated);

    return () => document.removeEventListener('tasks:block-created', onBlockCreated);
  }, []);

  // ── the reader's OWN panel writes, which this page used to lose entirely
  //
  // ⚠️ THREE RETIRED CASES ARE BEHIND THIS ONE LISTENER, and their premise is
  // stated in the file that held them — `git show 7347e24c:tests/js/
  // tasks-drawer-peek.test.mjs`, `:621` (`retireOnPlanner()`: a completed
  // task's backlog row folds away and comes back on reopen), `:640`
  // (`recountPlanGroup()`: the pile's tab count is recounted) and `:660`
  // (`NAMED_BY` carries `data-plan-task`, so a rename re-titles the backlog
  // row). `/plan` deliberately loaded no refresher then, "so a completion left
  // the backlog row lying there, still draggable, still booking hours against
  // work the reader had just closed". The React replacement is
  // `TaskPanelHost.load()`'s `tasks:task-updated` dispatch — and until round 5
  // nothing on this page listened for it, so the reader's own tick, rename or
  // delete inside the panel left the row behind it stale until a full page
  // load. A COLLEAGUE's change already arrived (`live.js` → `tasks:space-
  // changed` → the adoption below); it was the reader's own write that was
  // lost.
  //
  // ⚠️ THROUGH `TasksViewRefresh.refresh()`, NEVER A `router.visit()` OF THIS
  // PAGE'S OWN. `ClockHost.tsx`'s `adoptPlanView()` has already registered the
  // one re-ask this page may make, and that re-ask is more than a visit: it is
  // `router.visit(preserveUrl/Scroll/State)` AND `onPlanChanged()`, because
  // the head's figures are LOCAL state here and a state-preserving visit
  // leaves them exactly as stale as they were. Spelling a second visit here
  // would keep the scroll and lose the head — the half-fix that file's own
  // docblock exists to prevent.
  //
  // ⚠️ AND ONLY WHILE SOMETHING HAS ADOPTED. Unadopted, `refresh()` falls
  // through to `rootOf(document)` and this page draws no `ROOTS` selector
  // (`.tasks-plan-clock tasks-calendar-scope` is not `.tasks-calendar`), so
  // the promise rejects — an unhandled rejection in place of a redraw. The
  // `catch` below is the second belt: the adopted branch settles however the
  // re-ask settles, and an Inertia visit can reject.
  //
  // ⚠️ ONE ASK PER 120 ms, `home/useLive.ts`'s own `REASK_AFTER_MS` and
  // `useMineLive.ts`'s third copy of it. A single panel act can dispatch this
  // event more than once — `TaskPanelHost.load()` fires it on EVERY landed
  // fetch, and the panel re-asks itself after a write — and each one here is a
  // whole-page Inertia visit. The window folds them into one; it is also what
  // keeps this listener idempotent if a future panel-driven refresher lands
  // beside it.
  //
  // ⚠️ AND NOT UNDER THE READER'S OWN POINTER. `ClockHost.tsx`'s own docblock
  // names the hazard every live screen has — "somebody else's change arriving
  // mid-gesture and redrawing the clock" — and says it is gated by the gate
  // `live.js` has always had: its `busy()` defers while `document.body` wears
  // `tasks-dragging`. This listener does not go through `live.js`, so it keeps
  // the same guard itself, and RE-ARMS rather than dropping the ask — a drag
  // lasts seconds, and a change silently lost is not the trade this makes.
  const reask = useRef<number | null>(null);

  function fire(): void {
    reask.current = null;

    if (document.body.classList.contains(DRAGGING_CLASS)) {
      arm();

      return;
    }

    const seam = (window as unknown as { TasksViewRefresh?: PlanViewRefreshSeam }).TasksViewRefresh;

    if (seam === undefined || seam.adopted?.() !== true || typeof seam.refresh !== 'function') return;

    void seam.refresh().catch(() => {
      // The re-ask itself says what went wrong — an Inertia visit draws its
      // own error. Nothing here to add, and an unhandled rejection is the
      // only alternative.
    });
  }

  function arm(): void {
    reask.current = window.setTimeout(fire, REASK_AFTER_MS);
  }

  // ⚠️ AT COMPONENT SCOPE, because `PlanWeekHost.onSaved` is the same ask: a week save re-reads the page so the line
  // under the week strip updates (it comes only from `weekLine`, which `/plan/head` does not carry). They read only
  // the `reask` ref and `window`, so the effect below captures them safely.
  function changed(): void {
    // Already asked for, inside the window. See `REASK_AFTER_MS`.
    if (reask.current !== null) return;

    arm();
  }

  useEffect(() => {
    // A tick that reached the server moves the priority's own `done` (and the plate); one held in the offline queue has
    // not, and a visit would answer with the state before it — Home's `onCompleted` rule.
    function completed(event: Event): void {
      if ((event as CustomEvent<{ queued?: boolean }>).detail?.queued !== true) changed();
    }

    document.addEventListener('tasks:task-updated', changed);
    document.addEventListener('tasks:task-completed', completed);

    return () => {
      document.removeEventListener('tasks:task-updated', changed);
      document.removeEventListener('tasks:task-completed', completed);

      if (reask.current !== null) {
        window.clearTimeout(reask.current);
        reask.current = null;
      }
    };
  }, []);

  // Today's top priority, saved. `post()` without the offline header never queues, so offline this answers `save_failed`
  // inline and the field keeps its draft (Plan is not a governed offline surface).
  async function onSavePriority(title: string, unlink: boolean): Promise<string | null> {
    const answer = await post('/plan/priority', unlink ? { title, task_id: null } : { title });

    if (answer.kind === 'ok') {
      const next = (answer.body as { intentions?: Priority }).intentions;

      if (next !== undefined) setSaved({ from: priority, value: next });

      return null;
    }

    return answer.kind === 'refused' ? answer.error ?? t('save_failed') : t('save_failed');
  }

  function onPlanChanged(): void {
    void read(`/plan/head?day=${encodeURIComponent(shownDay)}${workspaceQuery()}`).then((answer) => {
      if (answer.kind !== 'ok') return;

      const body = answer.body as PlanHeadRefreshBody;

      // A slow answer for a day this page has since left — `PlanCloseHost
      // .tsx`'s `loadFacts()` keeps the identical rule for its own fetch.
      if (body.day !== shownDay || body.capacity === undefined || body.week === undefined) return;

      setHead({ capacity: body.capacity, week: body.week, openRun: body.run ?? null });
    });
  }

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

  // The vanilla planner's own `window.TaskDrawer.open(id)` on a title press
  // — see this file's own top docblock.
  function onOpenTask(id: number): void {
    void openDrawer(id);
  }

  // The inverted bridge `useMineRowMenu.ts` uses, off the backlog row's own
  // `[data-plan-task]` — see this file's own top docblock.
  function onRowMenu(id: number): void {
    const row = document.querySelector(`[data-plan-task="${id}"]`);

    if (row === null) return;

    const box = row.getBoundingClientRect();

    openPlanRowMenu(row, { x: box.right, y: box.bottom + 4 });
  }

  // ── the two entries the menu FEATURE-DETECTS rather than always draws
  // ("Plan the next slot", "Plan at a time…"), published for as long as this
  // page is mounted. See `usePlanRowMenuSeams.ts`'s own docblock for why the
  // globals take the row Element and why the row cannot answer for itself;
  // this file is where they are mounted because it is the only place holding
  // all five facts at once — the day, the day in words, and the three maps.
  const rowMenuTitles = useMemo(() => {
    const titles: Record<number, string> = {};

    // `?? []` the way `PlanBacklog.tsx` reads the same four piles — a null
    // pile on the wire must not throw during render and blank the page.
    for (const pile of Object.values(backlog)) {
      for (const row of pile ?? []) {
        titles[row.id] = row.title;
      }
    }

    return titles;
  }, [backlog]);

  // What a drop's Undo puts back (plan §11c) — the wire row carries both.
  const dues = useMemo(() => {
    const out: Record<number, { date: string | null; time: string | null }> = {};

    for (const pile of Object.values(backlog)) {
      for (const row of pile ?? []) {
        out[row.id] = { date: row.dueDate ?? null, time: row.dueTime ?? null };
      }
    }

    return out;
  }, [backlog]);

  usePlanRowMenuSeams({
    day: shownDay,
    dayLabel,
    titles: rowMenuTitles,
    estimates: planEstimates,
    planned,
    newTaskMinutes,
  });

  // ⚠️ THE ROW'S OTHER DOOR TO THE SAME PANEL, and it was dead. `web/menu/row.ts`
  // routes its own `contextmenu` by `.tasks-plan-row[data-plan-task]`
  // (`PLAN_TARGETS`, `:258`) and this page's rows carry the attribute without
  // the class, so a right-click on a backlog row has done nothing since the
  // flip. Fixing the ⋯ above and leaving this would be half a repair of one
  // control. See `usePlanRowContextMenu.ts` on why the class is not the fix and
  // why there is deliberately no long-press beside it.
  usePlanRowContextMenu();

  const backlogLabels: PlanBacklogProps['labels'] = {
    ...backlogWords,
    // `app.row_menu` — a `js`-group key, read through `t()` like every other
    // screen with a row menu. See this file's own top docblock.
    rowMenu: t('row_menu'),
  };

  // The one set of run labels every consumer used to build for itself —
  // see this file's own top docblock's "ONE RunHost, not three" paragraph.
  // `runStop`/`runDiscard` were already identical across all three
  // (`t('run_stop')`/`t('run_discard')`); `runPresence` was already the
  // SAME `agendaWords.runPresence` string on `PlanHeadHost`'s and
  // `ClockHost`'s own mounts (both read it off this exact prop) — only
  // `PlanCloseHost` passed a different value (`''`), and that was always
  // moot: this drawer never renders `parts.presence` (see
  // `PlanCloseHost.tsx`'s own `runParts` docblock), so whatever string rode
  // there was never drawn. `PlanHeadHost` is the only consumer that renders
  // `parts.presence`, so its own value is the one that has to be right.
  const runLabels = {
    runStop: t('run_stop'),
    runDiscard: t('run_discard'),
    runPresence: agendaWords.runPresence,
    runPause: t('run_pause'),
    runResume: t('run_resume'),
  };

  return (
    <RunHost run={mapOpenRun(head.openRun)} labels={runLabels} icon={icon} testID="plan-run">
      {(runParts) => (
        <>
          <AppBarPage title={title} />

          <div className="tasks-shell tasks-shell--page">
            <div className="tasks-pane tasks-pane--stack tasks-plan">
              {/*
                `PlanHeadHost` draws its own `LensNote` off `workspaceLens`/
                `workspaces`/`lensQuery` below — see this file's own top
                docblock. No second one is drawn here.
              */}
              <PlanHeadHost
                // ⚠️ THE SAME `agendaWords` THE CLOCK GETS, and the head is what
                // needs the zoom and run-presence four: every one is a ROOT-group
                // key (`agenda_zoom*` en:969-971, `run_presence_label` en:2727) and
                // the `js` group starts at en:3984, so reading them through `PijuT`
                // rendered each key as its own text.
                agendaWords={agendaWords}
                weekLine={weekLine}
                priority={isToday && priorityTick.data !== null ? (
                  <DayPriorityRow
                    data={priorityTick.data}
                    words={priorityTick.data.words}
                    max={priorityTick.data.max}
                    editable
                    icon={icon}
                    onSavePriority={onSavePriority}
                    onTick={priorityTick.onTick}
                    testID="plan-priority"
                  />
                ) : null}
                dayLabel={dayLabel}
                shownDay={shownDay}
                isToday={isToday}
                week={head.week}
                capacity={head.capacity}
                bookend={bookend}
                closeNudge={closeNudge}
                nudgeSaid={nudgeSaid}
                labels={labels}
                aiUsable={aiUsable}
                workspaces={workspaces}
                workspaceLens={workspaceLens}
                lensQuery={lensQuery}
                runParts={runParts}
                zoom={zoom}
              />

              <div className="tasks-plan-body">
                <aside className="tasks-plan-backlog">
                  {/* See this file's own top docblock on `key`. */}
                  <PlanBacklog
                    key={shownDay}
                    backlog={backlog}
                    labels={backlogLabels}
                    estimates={planEstimates}
                    plannedMinutes={planned}
                    order={planOrder}
                    settled={planSettled}
                    openHrefs={planOpenHrefs}
                    focusHrefs={planFocusHrefs}
                    // ⚠️ THESE FOUR MAY BE COMPOSED HERE BECAUSE THEY ARE `js`-GROUP
                    // KEYS — `plan_planned_of`/`plan_planned_only` at en:5363-5364,
                    // `duration_unit_hour`/`_minute` at en:5197-5198. The row's
                    // "planned X of Y" changes after a drop with no round trip,
                    // which is exactly what that group is for; everything on this
                    // page that CANNOT change before the server speaks again is a
                    // prop instead.
                    durationWords={{
                      durationUnitHour: t('duration_unit_hour'),
                      durationUnitMinute: t('duration_unit_minute'),
                      plannedOf: t('plan_planned_of'),
                      plannedOnly: t('plan_planned_only'),
                    }}
                    icon={icon}
                    onOpenTask={onOpenTask}
                    onRowMenu={onRowMenu}
                  />
                </aside>

                <div className="tasks-plan-clock tasks-calendar-scope">
                  <ClockHost
                    page={{
                      agenda,
                      band,
                      agendaWords,
                      timeBlocks,
                      blockLogTime,
                      canEdit,
                      shownDay,
                      isToday,
                      dayLabel,
                      dayEmptyText,
                      newTaskMinutes,
                      personalSpaceId,
                      planFacts,
                      bookend,
                      // ⚠️ THE CLOCK SIZES A DROPPED ROW FROM THESE. `planner.js`'s
                      // `lengthFor()` books what is LEFT of the estimate
                      // (`remainingMinutes()`, `:212-233`) and falls back to the
                      // composer's default only where nobody has estimated — so a
                      // 2h task with 40m already planned drops as 80 minutes, not
                      // as the default. Both maps have been on the wire since 13a
                      // and reached no consumer until now.
                      planEstimates,
                      plannedMinutes: planned,
                      dues,
                      // A past day has nothing left to plan: no free time drawn (the head says none).
                      workWindow: capacity.scope === 'past' ? undefined : workWindow,
                    }}
                    icon={icon}
                    zoom={zoom}
                    textScale={textScale}
                    runParts={runParts}
                    onPlanChanged={onPlanChanged}
                  />
                </div>
              </div>
            </div>
          </div>

          <PlanAtHost words={atWords} />
          <PlanCloseHost words={closeWords} noteMax={caps.dayNote} runParts={runParts} />
          <PlanWeekHost openWords={weekOpenWords} closeWords={weekCloseWords} titleMax={caps.weekTitle} noteMax={caps.weekNote} onSaved={changed} />
        </>
      )}
    </RunHost>
  );
}

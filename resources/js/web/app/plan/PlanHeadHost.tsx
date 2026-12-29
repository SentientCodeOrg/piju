/**
 * PlanHeadHost — Tier B web container for everything above and around
 * `/plan`'s two columns: the chrome, the day stepper, the capacity line, the
 * tools row and the week strip of day pills. Ported from
 * `plan.blade.php:215-723` (`.tasks-plan-chrome`, its own `.tasks-plan-head`,
 * the run presence line, and `<nav class="tasks-plan-week">`) plus the
 * matching slice of `resources/js/app/planner.js`.
 *
 * Owns:
 * - `PlanHead` (stepper + capacity + tools) and `PlanWeekStrip`, composed
 *   with real `<Link>`s built by this file's own `renderLink` — Tier A may
 *   not build one itself (`PlanStepper.tsx`'s own top docblock).
 * - the tools row's zoom stepper, drawn from the `zoom` prop. The hook behind
 *   it is called ONCE per document, by `screens/App/Plan.tsx`, and handed to
 *   this host and to `ClockHost.tsx` alike — see the `zoom` prop's own note.
 * - Drawing `props.runParts.presence` exactly where the Blade drew the run
 *   presence line — a fourth child of the chrome, never the head's own row.
 *   ⚠️ FIX BATCH E: this file used to mount its OWN `RunHost` here, and
 *   `ClockHost.tsx`/`PlanCloseHost.tsx` each mounted a second and third —
 *   three independent copies of the one fact `RunHost.tsx`'s own docblock
 *   says must be held in one place. `screens/App/Plan.tsx` now mounts the
 *   ONE `RunHost` for the whole page and hands every consumer the SAME
 *   `parts`; this host is the only one of the three that actually renders
 *   `parts.presence` (the other two read only `run`/`face`/the three verbs).
 * - `LensNote`, composed above the chrome (`plan.blade.php:215`'s own
 *   `@include('app.partials.workspace-lens')`, which sits OUTSIDE
 *   `.tasks-plan-chrome`).
 * - Opening batch 13d's three drawers — `openPlanClose(day)` /
 *   `openPlanWeekOpen(day)` / `openPlanWeekClose(day, monday?)` — and the
 *   "Plan with AI" seam. This file never draws what is inside any of them.
 * - Taking down the "This week" button's own nudge dot after its drawer
 *   saves, with no round trip — `plan-week.js:496-510`'s `clearOpenNudge()`,
 *   listened for as a proposed `tasks:plan-week-intentions-saved` document
 *   event (see the listener's own docblock; nothing dispatches it yet).
 *
 * ⚠️ THE CAPACITY LINE AND EACH PILL'S SENTENCE ARE COMPOSED HERE, WITH
 * `t()`, NOT SENT AS CONTROLLER PROPS — see `usePlanHeadFormat.ts`'s own top
 * docblock for the full argument. Confirmed against the controller with
 * batch 13a/lead: `capacity` and `week` carry only raw minutes; the five
 * `js`-group keys this needs (`plan_capacity_*`, `duration_unit_*`) are
 * already there because `planner.js`'s own `paintCapacity()`/`paintWeek()`
 * read them from the identical place to redo these exact sentences after a
 * drop with no round trip.
 *
 * ⚠️ `labels`/`nudgeSaid` ARE THE CONTROLLER'S, VERBATIM — `PlannerController::
 * show()`'s own `labels` (15 static button words, none of them in the `js`
 * group — `today` exists in BOTH places and the wrong one renders a
 * different, real-looking sentence, so this file reads `labels.today` and
 * never fetched through the browser translator) and `nudgeSaid` (the five screen-reader sentences
 * beside the nudge dots, also root-only). Passed straight through to
 * `PlanStepper`/`PlanTools`/`PlanWeekStrip`, never re-derived.
 *
 * ⚠️ `agendaWords` IS THE CONTROLLER'S TOO, FOR THE SAME REASON, AND IT IS
 * WHY `run_presence_label`/`agenda_zoom`/`agenda_zoom_in`/`agenda_zoom_out`
 * ARE NEVER READ THROUGH `t()` HERE — fix batch C's own finding C1. All four
 * are root-group keys (`run_presence_label` en:2727, `agenda_zoom*` en:969-
 * 971) and `PijuT` reads ONLY the `js` group, which starts at en:3984
 * (`web/t.ts:24`'s own miss-returns-the-key rule) — so a browser fetch of the zoom-out label
 * rendered the literal string `"agenda_zoom_out"`, in every locale, until
 * this prop existed. `PlannerController::show()` already builds all four
 * correctly into `agendaWords` (`MineScreen::calendarChrome()`'s identical
 * twin) and `screens/App/Plan.tsx` already receives it (for `ClockHost`) —
 * it now has to pass the SAME object here too; see this batch's own report.
 *
 * ⚠️ `weekLine` IS THE WEEK'S OWN SENTENCE BUTTON — fix batch C's own
 * finding C2. `plan.blade.php:760-775` draws a `<button
 * aria-haspopup="dialog">` carrying the week's first intention (or that
 * title plus a count of the rest) directly under the chrome, and the flip
 * dropped it entirely. `PlannerController::show()` already finishes the
 * sentence (`'weekLine' => …`, root-group `week_line_label`/`week_line_more`,
 * neither reachable through `t()`) — `null` draws no button at all, matching
 * the Blade's own `@if ($bookend['line'] !== null)`. It opens the SAME store
 * the ⋯ menu's "What this week is for" row does (`onOpenWeekOpen` below),
 * never a second one.
 */

import { Link, router, usePage } from '@inertiajs/react';
import React, { useEffect, useRef, useState } from 'react';

import { LensNote } from '@piju/ui/components/app/LensNote';
import { PlanCapacity } from '@piju/ui/components/app/plan/PlanCapacity';
import { PlanHead } from '@piju/ui/components/app/plan/PlanHead';
import { PlanStepper, type PlanStepperLabels } from '@piju/ui/components/app/plan/PlanStepper';
import { PlanTools, type PlanToolsBookend, type PlanToolsNudgeSaid } from '@piju/ui/components/app/plan/PlanTools';
import { PlanWeekStrip, type PlanWeekStripPill } from '@piju/ui/components/app/plan/PlanWeekStrip';
import type { UseMineAgendaZoomResult } from '../mine/useMineAgendaZoom';
import { openPlanClose } from './planCloseStore';
import { openPlanWeekOpen, openPlanWeekClose } from './planWeekStore';
import type { RunHostParts } from '../run/RunHost';
import { planWithAi } from '../../seams';
import { t } from '../../t';
import { usePlanHeadHeight } from './usePlanHeadHeight';
import { planDayHref, planLensClearHref, planTodayHref, type PlanLensQuery } from './usePlanHeadLinks';
import {
  planHeadCapacityTexts,
  planPillDayNumber,
  planPillDow,
  planPillSaid,
  planPillTotalText,
  type PlanHeadCapacityInput,
} from './usePlanHeadFormat';

/** `PlannerController::show()`'s own `labels` — see this file's own top docblock. */
export interface PlanHeadLabelsWire {
  previousDay: string;
  nextDay: string;
  /** ⚠️ ROOT `app.today`, NOT the `js` group's own `today` — see this file's own top docblock. */
  today: string;
  jump: string;
  jumpGo: string;
  weekNav: string;
  weekFull: string;
  more: string;
  moreWeek: string;
  moreView: string;
  dayClose: string;
  weekOpen: string;
  weekClose: string;
  weekCloseLast: string;
  aiPlan: string;
}

/** `PlannerWeek::strip()`'s own row shape. */
export interface PlanHeadWeekDayWire {
  day: string;
  planned: number;
  meetings: number;
  total: number;
  load: number;
  over: boolean;
  isShown: boolean;
  isToday: boolean;
  isPast: boolean;
}

/** `PlannerController::weekBookend()`'s own return — only the fields this head's tools row reads, plus `monday` (the reset key for the open-nudge listener below; see this file's own top docblock). */
export interface PlanHeadBookendWire {
  /** Which week `openNudge` below is about — resets the local "already saved" override on a new week. */
  monday: string;
  openOffered: boolean;
  openNudge: boolean;
  closeOffered: boolean;
  closeNudge: boolean;
  lastMonday: string | null;
  lastOffered: boolean;
  lastNudge: boolean;
}

/**
 * The root-group agenda/run words `PijuT` cannot reach — see this file's own
 * top docblock on `agendaWords`. `PlannerController::show()`'s own shape,
 * shared verbatim with `ClockHost.tsx`'s `PlanClockAgendaWords` (copied
 * rather than imported — `screens/App/Plan.tsx`'s own `mapOpenRun()` is the
 * identical precedent for a wire shape: structurally matched rather than
 * cross-imported).
 */
export interface PlanHeadAgendaWords {
  allDay: string;
  showEarlierHours: string;
  hideEarlierHours: string;
  showLaterHours: string;
  hideLaterHours: string;
  nothingDue: string;
  /** `app.agenda_zoom` — the zoom group's own `role="group"` accessible name. */
  agendaZoom: string;
  /** `app.agenda_zoom_in`. */
  agendaZoomIn: string;
  /** `app.agenda_zoom_out`. */
  agendaZoomOut: string;
  /** `app.run_presence_label` — the running-clock line's own accessible name. */
  runPresence: string;
}

/**
 * The week's own sentence button — `PlannerController::show()`'s own
 * `weekLine`, `null` when there is nothing to say. See this file's own top
 * docblock on `weekLine`.
 */
export interface PlanHeadWeekLineWire {
  /**
   * `app.week_line_label` — a HIDDEN PREFIX inside the button, never an
   * `aria-label`: an `aria-label` REPLACES the accessible name, so `said`
   * below would never be announced and the button would read as this label
   * and nothing more (`plan.blade.php`'s own note, restated here).
   */
  label: string;
  /** The finished sentence — `week_line_more`-composed or the bare intention, already resolved by the controller. */
  said: string;
}

export interface PlanHeadHostProps {
  dayLabel: string;
  /** `Y-m-d`. */
  shownDay: string;
  isToday: boolean;
  week: { days: PlanHeadWeekDayWire[]; peak: number };
  capacity: PlanHeadCapacityInput;
  bookend: PlanHeadBookendWire;
  closeNudge: boolean;
  nudgeSaid: PlanToolsNudgeSaid;
  labels: PlanHeadLabelsWire;
  aiUsable: boolean;
  /** `id => name`, empty when this reader has only one workspace. */
  workspaces: Record<number, string>;
  workspaceLens: number | null;
  lensQuery: PlanLensQuery;
  /**
   * The one run on the page — `screens/App/Plan.tsx`'s own single `RunHost`
   * mount, wrapping the whole page tree. This host used to mount its own
   * `RunHost` (seeded from an `openRun` wire prop, since removed) and so did
   * `ClockHost.tsx`/`PlanCloseHost.tsx` — three independent copies of one
   * fact, `RunHost.tsx`'s own docblock's exact "free to disagree with
   * itself" warning. `parts.presence` below is drawn exactly where the
   * Blade drew it — this host is the ONLY consumer that renders it; the
   * other two read only `run`/`face`/`start`/`stop`/`discard`.
   */
  runParts: RunHostParts;
  /** The root-group agenda/run words — see this file's own top docblock and `PlanHeadAgendaWords`. */
  agendaWords: PlanHeadAgendaWords;
  /** The week's own sentence button, `null` for no button — see this file's own top docblock and `PlanHeadWeekLineWire`. */
  weekLine: PlanHeadWeekLineWire | null;
  /**
   * Today's top priority row (`DayPriorityRow`), drawn just before the week line and outside
   * `.tasks-plan-chrome` like it. The page hands it in already built, and `null` on any day but today
   * (2026-10-19-home-week-and-day-focus.md, Q7).
   */
  priority?: React.ReactNode;
  /**
   * The agenda's hour-height, OWNED BY THE PAGE.
   *
   * ⚠️ THE STEPPER THIS HOST DRAWS IS THE PAGE'S ONLY ONE, and it used to be
   * one of two. `ClockHost.tsx` called `useMineAgendaZoom()` as well and drew
   * a second stepper beside the grid, which `plan.blade.php` never had — the
   * Blade's own `@include('app.partials.agenda-zoom')` sits at `:616`, inside
   * `.tasks-plan-tools`, which is this region. Two hook instances meant two
   * `useState`s over one `app.agenda.zoom` key and two sets of wheel/gesture
   * listeners on one scope, so a pinch stepped twice.
   *
   * `screens/App/Plan.tsx` calls the hook once and hands the result to this
   * host (which draws the control) and to the clock (which is sized by it).
   */
  zoom: UseMineAgendaZoomResult;
  testID?: string;
}

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden="true" />;
}

/**
 * Where "show me the whole week" is kept — `planner.js:75`'s own `WEEK_KEY`,
 * read in full for this batch and ported unchanged: PER BROWSER, NOT PER
 * ACCOUNT (`tasks.agenda.zoom`'s/`app.files.layout`'s own reasoning — a
 * question about the screen a reader is at, not their account), and it keeps
 * BOTH answers rather than only the interesting one, so a reader who chose
 * `'ahead'` on purpose is distinguishable from one who never touched the
 * control — the day the default is argued about again there has to be a way
 * to tell them apart.
 */
const WEEK_KEY = 'app.plan.week';

/**
 * What this browser remembers, if it will say — `planner.js:76-91`'s own
 * `storedWeek()`. ⚠️ WRAPPED: Safari in private mode throws on
 * `localStorage` rather than answering null, and a strip that will not draw
 * because it could not read a preference is worse than a strip at its
 * default.
 */
function storedWeek(): string | null {
  try {
    return window.localStorage.getItem(WEEK_KEY);
  } catch {
    return null;
  }
}

/** Keep the choice, if the browser will have it — `planner.js:97-105`'s own `rememberWeek()`. */
function rememberWeek(value: 'full' | 'ahead'): void {
  try {
    window.localStorage.setItem(WEEK_KEY, value);
  } catch {
    // A browser that will not remember is a browser that will not remember;
    // the strip stays open for as long as this page is — planner.js's own
    // comment on its identical catch block.
  }
}

/** `dataSet`'s own `data-`+kebab-case rule, restated for the plain `<a>` `Link` renders under — `CalendarHost.tsx`'s/`AgendaHost.tsx`'s identical twin. */
function attrsFromDataSet(dataSet: Record<string, string | number>): Record<string, string | number> {
  const out: Record<string, string | number> = {};

  for (const [key, value] of Object.entries(dataSet)) {
    const attr = `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

    out[attr] = value;
  }

  return out;
}

interface RenderLinkOptions {
  accessibilityLabel?: string;
  title?: string;
  testID?: string;
  ariaCurrent?: boolean;
  hidden?: boolean;
  dataSet?: Record<string, string | number>;
  /** `PlanWeekStripLinkOptions.stretch` — see that file's own top docblock and `WEEK_PILL_STRETCH_STYLE` just below. */
  stretch?: boolean;
}

/**
 * `.tasks-plan-week`'s own `grid-auto-columns: minmax(0, 22rem)`
 * (`app.css:13804`), reproduced with real flex because `renderLink`'s
 * anchor is a genuine `<a>` (`Link`), never an `@piju/ui` `View` —
 * `PlanWeekStrip.tsx`'s own top docblock says why the growth cannot be
 * written there instead. Equal share of the row (`flexGrow: 1, flexBasis:
 * 0`, so every pill's growth is purely proportional — none starts ahead on
 * content size), `minWidth: 0` so a long pill's content can never push the
 * row wide, `maxWidth: 352` = 22rem. `display: flex, flexDirection: column`
 * makes the anchor itself the flex container `PlanWeekStrip.tsx`'s own
 * `styles.pill` now relies on to fill it (`align-items: stretch`, the
 * default for a column, needs no extra rule here).
 */
const WEEK_PILL_STRETCH_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flexGrow: 1,
  flexBasis: 0,
  minWidth: 0,
  maxWidth: 352,
};

function renderLink(href: string, content: React.ReactNode, options?: RenderLinkOptions): React.ReactNode {
  return (
    <Link
      href={href}
      title={options?.title}
      aria-label={options?.accessibilityLabel}
      aria-current={options?.ariaCurrent === true ? 'true' : undefined}
      hidden={options?.hidden === true ? true : undefined}
      data-testid={options?.testID}
      style={options?.stretch === true ? WEEK_PILL_STRETCH_STYLE : undefined}
      {...(options?.dataSet !== undefined ? attrsFromDataSet(options.dataSet) : {})}
    >
      {content}
    </Link>
  );
}

/** Which of the head's two popovers is open — mutually exclusive, the same "only one at a time" shape `TaskSurface.tsx` documents at length. */
type OpenPanel = 'jump' | 'more' | null;

export function PlanHeadHost(props: PlanHeadHostProps): React.ReactElement {
  /**
   * The sticky chrome band, measured into `--tasks-plan-head-h` — see
   * `usePlanHeadHeight.ts`, which is where the three CSS rules that read the
   * property are listed and where the deleted `planner.js` writer went.
   */
  const band = useRef<HTMLDivElement>(null);

  usePlanHeadHeight(band);

  const [openPanel, setOpenPanel] = useState<OpenPanel>(null);
  const [jumpValue, setJumpValue] = useState(props.shownDay);

  // ⚠️ THE "This week" BUTTON'S OWN NUDGE DOT, TAKEN DOWN AFTER A SAVE WITH
  // NO ROUND TRIP — `plan-week.js:496-510`'s own `clearOpenNudge()`, read in
  // full: it removes `.is-nudged` from `#tasks-plan-openweek-open` and hides
  // the `uk-hidden-visually` sentence beside it, ONE WAY ONLY ("the next
  // render puts it back if it belongs there" — never re-added client-side).
  // `PlanWeekHost.tsx` (batch 13d) has the save response but does not touch
  // this button — "a button this host does not own" — so this listens for
  // `tasks:plan-week-intentions-saved`, a `document`-level `CustomEvent` this
  // batch has PROPOSED (named in this batch's own report) but which nothing
  // dispatches yet; harmless no-op until 13d wires the dispatch.
  //
  // ⚠️ RESET ON A NEW WEEK, keyed on `bookend.monday` — the override must not
  // survive a day-nav that lands on a different week, or a genuinely
  // unwritten week would silently inherit "already saved" from the one
  // before it.
  const [openNudgeSaved, setOpenNudgeSaved] = useState(false);

  useEffect(() => {
    setOpenNudgeSaved(false);
  }, [props.bookend.monday]);

  // ⚠️ ONLY THE OPENING CASE IS READ AT MOUNT — `planner.js:153-155`'s own
  // comment, restated: `'ahead'` and nothing stored are the same no-op,
  // because the server already drew the strip folded (`pill.hidden` below
  // defaults to `weekHides && day.isPast` whenever this is `false`). Reading
  // once via `useState`'s lazy initializer is this host's twin of vanilla's
  // "call storedWeek() once, at load" — this component does not remount on a
  // day-nav (`openNudgeSaved`'s own reset-by-effect above already relies on
  // that), so the choice persists across days exactly as it does across a
  // vanilla page load, and never re-reads `localStorage` behind the reader's
  // back.
  const [weekOpen, setWeekOpen] = useState(() => storedWeek() === 'full');

  useEffect(() => {
    function onIntentionsSaved(): void {
      setOpenNudgeSaved(true);
    }

    document.addEventListener('tasks:plan-week-intentions-saved', onIntentionsSaved);

    return () => document.removeEventListener('tasks:plan-week-intentions-saved', onIntentionsSaved);
  }, []);

  useEffect(() => {
    if (openPanel === 'jump') {
      setJumpValue(props.shownDay);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openPanel]);

  // Outside click / Escape dismissal — `TaskSurface.tsx:927-1010`'s own
  // shape, narrowed to this head's own two popovers (`data-plan-popover-open`/
  // `-panel`, the `dataSet` markers `PlanStepper`/`PlanTools` already carry).
  useEffect(() => {
    if (openPanel === null) return undefined;

    function onDocClick(event: MouseEvent): void {
      const target = event.target;

      if (target instanceof Element && target.closest('[data-plan-popover-open]') !== null) return;

      setOpenPanel(null);
    }

    function onDocKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;

      setOpenPanel(null);
    }

    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onDocKeyDown, true);

    return () => {
      document.removeEventListener('click', onDocClick, true);
      document.removeEventListener('keydown', onDocKeyDown, true);
    };
  }, [openPanel]);

  // ⚠️ ONE HOOK PER DOCUMENT, AND THIS IS NOT WHERE IT IS CALLED. It used to
  // be: this host and `ClockHost.tsx` each called `useMineAgendaZoom()`, which
  // `useMineAgendaZoom.ts`'s own docblock says to call once per mounted agenda
  // screen. Two instances meant two `step`/`hourHeightPx` `useState`s over one
  // `app.agenda.zoom` key, two writers of `--agenda-hour`, and two sets of
  // `wheel`/`gesture` listeners on the same scope — a pinch stepped twice, and
  // pressing the stepper here left the grid's own copy stale.
  //
  // `.tasks-plan-tools` is still where the CONTROL belongs — it is where
  // `plan.blade.php:616` puts `@include('app.partials.agenda-zoom')` — so this
  // host kept the stepper and lost the hook; the clock lost both.
  const zoom = props.zoom;

  const locale = typeof document === 'undefined' ? 'en' : document.documentElement.lang || 'en';

  // `reader.region.clock` — plan §5, for the capacity line's own "Free
  // before" time.
  const clock =
    (usePage().props as unknown as { reader?: { region?: { clock: '24h' | '12h' } } }).reader?.region?.clock ?? '24h';

  const capacityTexts = planHeadCapacityTexts(props.capacity, t, clock);

  const weekHasPast = props.week.days.some((day) => day.isPast);
  const weekHasAhead = props.week.days.some((day) => !day.isPast);
  const weekIsBehind = props.week.days.some((day) => day.isShown && day.isPast);
  const weekHides = weekHasPast && weekHasAhead && !weekIsBehind;

  const pills: PlanWeekStripPill[] = props.week.days.map((day) => ({
    day: day.day,
    dow: planPillDow(day.day, locale),
    dateNumber: planPillDayNumber(day.day),
    href: planDayHref(day.day, props.lensQuery),
    isShown: day.isShown,
    isToday: day.isToday,
    isPast: day.isPast,
    hidden: weekHides && day.isPast && !weekOpen,
    over: day.over,
    load: day.load,
    totalText: planPillTotalText(day.total, t),
    saidText: planPillSaid({ planned: day.planned, meetings: day.meetings, over: day.over }, t),
  }));

  const stepperLabels: PlanStepperLabels = {
    previousDay: props.labels.previousDay,
    nextDay: props.labels.nextDay,
    today: props.labels.today,
    jump: props.labels.jump,
    jumpGo: props.labels.jumpGo,
  };

  const bookend: PlanToolsBookend = {
    openOffered: props.bookend.openOffered,
    openNudge: props.bookend.openNudge && !openNudgeSaved,
    closeOffered: props.bookend.closeOffered,
    closeNudge: props.bookend.closeNudge,
    lastMonday: props.bookend.lastMonday,
    lastOffered: props.bookend.lastOffered,
    lastNudge: props.bookend.lastNudge,
  };

  function onJumpGo(): void {
    const value = jumpValue.trim() !== '' ? jumpValue : props.shownDay;

    setOpenPanel(null);
    router.visit(planDayHref(value, props.lensQuery));
  }

  function onOpenAi(): void {
    planWithAi()?.open?.();
  }

  function onOpenDayClose(): void {
    openPlanClose(props.shownDay);
  }

  function onOpenWeekOpen(): void {
    setOpenPanel(null);
    openPlanWeekOpen(props.shownDay);
  }

  function onOpenWeekClose(): void {
    setOpenPanel(null);
    openPlanWeekClose(props.shownDay);
  }

  function onOpenWeekCloseLast(): void {
    setOpenPanel(null);
    openPlanWeekClose(props.shownDay, props.bookend.lastMonday ?? undefined);
  }

  // `planner.js:139-153`'s own click handler on `[data-plan-week-toggle]`,
  // ported: flip the local state and remember BOTH answers, never only the
  // interesting one — see `WEEK_KEY`'s own docblock above.
  function onToggleWeek(): void {
    const next = !weekOpen;

    setWeekOpen(next);
    rememberWeek(next ? 'full' : 'ahead');
  }

  const lensName = props.workspaceLens !== null ? props.workspaces[props.workspaceLens] : undefined;
  const parts = props.runParts;

  return (
    <>
      {props.workspaceLens !== null && lensName !== undefined && (
            <LensNote
              text={t('workspace_lens_narrowed', { name: lensName })}
              clearLabel={t('workspace_lens_clear')}
              icon={icon('fas fa-building')}
              clearIcon={icon('fas fa-xmark')}
              onClear={() => router.visit(planLensClearHref())}
              testID={testIdOf(props.testID, 'lens-note')}
            />
          )}

          {/*
            ⚠️ `.tasks-plan-chrome` IS THE WHOLE STICKY BAND, AND THE FLIP
            DREW IT AS AN UNCLASSED `<div>` WITH THE GAP HARD-CODED. The
            class is not decoration: app.css:14315-14362 pins this box
            (`position: sticky; top: 0`), paints it opaque so the clock
            cannot be seen through it, and — inside the same block — moves
            the pane's own `padding-top` onto it
            (`body.app .tasks-pane--stack.tasks-plan { padding-top: 0 }`,
            which matched on this page while the band that was supposed to
            give the gutter back did not exist, so `/plan` also lost its top
            air). Without it the head scrolled away while the backlog beside
            it held still — the reader's report this fixes — and a row
            dragged towards four in the afternoon took its own source off
            the screen, which is the complaint that rule was written for.

            ⚠️ AND NO INLINE `style` HERE, NOT EVEN THE ONE IT REPLACES. The
            class already declares `display: flex; flex-direction: column;
            gap: .85rem` (app.css:13430-13434) — 13.6px at the root size,
            the number that was inlined — and an inline style beats a media
            query, so anything written here would also be written at every
            width. `.tasks-plan-chrome` exists precisely so there is ONE
            element to pin.

            ⚠️ `data-plan-chrome` IS THE MARKER `publishHeadHeight()` FOUND
            THE BAND BY (`planner.js:447`). Nothing queries it today —
            `usePlanHeadHeight` holds a ref instead — and it is written for
            the reason `MineBoardView.tsx` writes Blade's attributes it has
            no reader for: the band is the one box on this page other code
            has ever needed to find, and an attribute costs nothing.
          */}
          <div
            ref={band}
            className="tasks-plan-chrome"
            data-plan-chrome=""
            data-testid={testIdOf(props.testID, 'chrome')}
          >
            <PlanHead
              testID={testIdOf(props.testID, 'head')}
              // Either popover this row parents (the jump popover below, the
              // ⋯ panel inside `tools`) is open — see `PlanHead.tsx`'s own
              // top docblock's `raised` paragraph on why this is scoped to
              // `openPanel` rather than always on.
              raised={openPanel !== null}
              stepper={
                <PlanStepper
                  dayLabel={props.dayLabel}
                  previousHref={planDayHref(previousDay(props.shownDay), props.lensQuery)}
                  nextHref={planDayHref(nextDay(props.shownDay), props.lensQuery)}
                  todayHref={props.isToday ? null : planTodayHref(props.lensQuery)}
                  labels={stepperLabels}
                  jumpOpen={openPanel === 'jump'}
                  onToggleJump={() => setOpenPanel(openPanel === 'jump' ? null : 'jump')}
                  shownDay={props.shownDay}
                  renderDayInput={(field) => (
                    <input
                      type="date"
                      defaultValue={field.defaultValue}
                      aria-label={props.labels.jump}
                      data-testid={field.testID}
                      onChange={(event) => setJumpValue(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter') return;

                        event.preventDefault();
                        onJumpGo();
                      }}
                    />
                  )}
                  onJumpGo={onJumpGo}
                  renderLink={renderLink}
                  icon={icon}
                  testID={testIdOf(props.testID, 'stepper')}
                />
              }
              capacity={
                <PlanCapacity
                  over={props.capacity.over}
                  plannedText={capacityTexts.plannedText}
                  meetingsText={capacityTexts.meetingsText}
                  freeText={capacityTexts.freeText}
                  overSaidText={capacityTexts.overSaidText}
                  icon={icon}
                  testID={testIdOf(props.testID, 'capacity')}
                />
              }
              tools={
                <PlanTools
                  aiUsable={props.aiUsable}
                  onOpenAi={onOpenAi}
                  isToday={props.isToday}
                  closeDayNudged={props.closeNudge}
                  onOpenDayClose={onOpenDayClose}
                  bookend={bookend}
                  weekHides={weekHides}
                  weekOpen={weekOpen}
                  onToggleWeek={onToggleWeek}
                  onOpenWeekOpen={onOpenWeekOpen}
                  onOpenWeekClose={onOpenWeekClose}
                  onOpenWeekCloseLast={onOpenWeekCloseLast}
                  zoomOutDisabled={zoom.zoomOutDisabled}
                  zoomInDisabled={zoom.zoomInDisabled}
                  onZoomOut={zoom.zoomOut}
                  onZoomIn={zoom.zoomIn}
                  labels={{
                    aiPlan: props.labels.aiPlan,
                    dayClose: props.labels.dayClose,
                    more: props.labels.more,
                    moreWeek: props.labels.moreWeek,
                    moreView: props.labels.moreView,
                    weekOpen: props.labels.weekOpen,
                    weekClose: props.labels.weekClose,
                    weekCloseLast: props.labels.weekCloseLast,
                    weekFull: props.labels.weekFull,
                    // ⚠️ NOT FETCHED THROUGH THE BROWSER TRANSLATOR — all three are
                    // root-group, see this file's own top docblock on
                    // `agendaWords` (fix batch C's C1).
                    zoomGroup: props.agendaWords.agendaZoom,
                    zoomIn: props.agendaWords.agendaZoomIn,
                    zoomOut: props.agendaWords.agendaZoomOut,
                  }}
                  nudgeSaid={props.nudgeSaid}
                  moreOpen={openPanel === 'more'}
                  onToggleMore={() => setOpenPanel(openPanel === 'more' ? null : 'more')}
                  icon={icon}
                  testID={testIdOf(props.testID, 'tools')}
                />
              }
            />

            {parts.presence}

            <PlanWeekStrip
              ariaLabel={props.labels.weekNav}
              pills={pills}
              renderLink={renderLink}
              testID={testIdOf(props.testID, 'week')}
            />
          </div>

          {props.priority != null && <div className="tasks-plan-priority">{props.priority}</div>}

          {/*
            "What this week is for" — outside `.tasks-plan-chrome`, a sibling
            of it rather than a fourth child of the head, exactly where
            `plan.blade.php:760-775` draws it. See this file's own top
            docblock on `weekLine`.
          */}
          {props.weekLine !== null && (
            <button
              type="button"
              className="tasks-plan-intentions"
              aria-haspopup="dialog"
              onClick={onOpenWeekOpen}
              data-testid={testIdOf(props.testID, 'week-line')}
            >
              <i className="fas fa-bookmark tasks-plan-intentions-glyph" aria-hidden="true" />
              {/*
                ⚠️ A HIDDEN PREFIX, NEVER AN `aria-label` — see
                `PlanHeadWeekLineWire.label`'s own docblock. The name is the
                heading AND the sentence together, which is what a screen
                reader gets from a real `<button>` whose content is both.
              */}
              <span className="uk-hidden-visually">{props.weekLine.label}</span>
              <span className="tasks-plan-intentions-said">{props.weekLine.said}</span>
            </button>
          )}
    </>
  );
}

function testIdOf(base: string | undefined, suffix: string): string | undefined {
  return base === undefined ? undefined : `${base}-${suffix}`;
}

function previousDay(ymd: string): string {
  return shiftDay(ymd, -1);
}

function nextDay(ymd: string): string {
  return shiftDay(ymd, 1);
}

/** `Carbon::copy()->subDay()`/`->addDay()`'s twin — UTC parse/format so a `Y-m-d` string never shifts a day for a reader west of UTC. */
function shiftDay(ymd: string, delta: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);

  if (match === null) {
    return ymd;
  }

  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + delta));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');

  return `${y}-${m}-${d}`;
}

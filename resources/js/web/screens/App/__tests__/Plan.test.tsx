/**
 * `Plan.tsx` — the composition test. Every one of the six pieces it draws
 * is unit-tested on its own (13b/13c/13c2/13d/13d2); this file's job is the
 * WIRING: that all six render off ONE props object, that
 * `useMineAgendaZoom()` is called exactly once and the SAME result reaches
 * both `PlanHeadHost` and `ClockHost`, that the backlog's `onOpenTask`/
 * `onRowMenu` reach the right seams, that `onPlanChanged` refetches
 * `/plan/head` and folds a fresh answer into `capacity`/`week`/`openRun`
 * (dropping a stale one), and that `PlanBacklog` remounts on a day change.
 *
 * ⚠️ ALL SIX CHILDREN ARE MOCKED, DELIBERATELY — `Mine.test.tsx`'s own
 * precedent for `ListHost`/`BoardHost`: each is another batch's file, each
 * needs its own much larger fixture to exercise correctly, and none of that
 * is what this file is testing. A spy on each captures exactly what
 * `Plan.tsx` handed it, which is the composition fact this suite is for.
 *
 * ⚠️ AND `PlanWithAiHost` IS MOCKED WITHOUT BEING A CHILD — on purpose.
 * `chrome/Shell.tsx:420` mounts that host for every React screen, so this
 * page must NOT mount its own (two copies inert each other's backdrop; see
 * `Plan.tsx`'s own docblock and the test below). The mock stays so that a
 * re-added mount fails HERE, loudly, rather than only in a browser.
 *
 * ⚠️ `RunHost` IS **NOT** MOCKED — fix batch E. `Plan.tsx` now mounts the ONE
 * `RunHost` for the page (see its own top docblock's "ONE RunHost, not
 * three" paragraph) and hands its `parts` to the three mocked children as a
 * `runParts` prop; this file's job is proving `head.runParts` and
 * `clock.runParts` (and `PlanCloseHost`'s own) are the IDENTICAL object —
 * the composition fact that makes the three consumers agree. Whether they
 * actually stay in sync once a real press happens is
 * `PlanRunSync.test.tsx`'s own job, mounting the real hosts; this file only
 * ever sees mocked stand-ins that never press anything, so `RunHost`'s own
 * `run` here never leaves `null` and its `useRunClock` effect never reaches
 * `runChip()` for real — `seams.ts` is still mocked below, but via
 * `importOriginal`, so `flash`/`confirmThen`/`runChip` stay real rather than
 * silently becoming `undefined` and throwing the moment a run DOES turn
 * non-null (the `onPlanChanged` fixture below does exactly that).
 *
 * ⚠️ `useMineAgendaZoom` IS MOCKED TOO, TO A FIXED OBJECT — the only way to
 * assert "one call site" precisely once the two hosts that used to call it
 * themselves are mocked out (a DOM zoom stepper is `PlanHeadHost`'s own
 * markup, not this file's, so there is nothing real to count once that host
 * is a stand-in). Asserting the mock's own call count, and that both spies
 * received the identical returned object BY REFERENCE, is the direct proof
 * that this file's own `THE ZOOM` claim holds.
 *
 * ⚠️ `useChrome`/`useFlash`/`t` ARE **NOT** MOCKED — `Mine.test.tsx`'s own
 * choice for the same three. `useChrome` only publishes to a store this
 * suite never reads; `useFlash` is a no-op effect against `flash: null`;
 * `t()` falls back to its own key when `PijuT` is undefined, which is
 * exactly what `beforeEach` below arranges so `backlogWords.rowMenu` reads
 * as a real, known sentence rather than a guess about the fallback.
 */

import { act, render, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  planHeadHostSpy,
  planBacklogSpy,
  planBacklogMountSpy,
  clockHostSpy,
  planAtHostSpy,
  planCloseHostSpy,
  planWeekHostSpy,
  planWithAiHostSpy,
  useMineAgendaZoomSpy,
  openDrawerSpy,
  openRowMenuSpy,
  openPlanRowMenuSpy,
  readSpy,
  postSpy,
  toggleCompleteSpy,
  ZOOM,
} = vi.hoisted(() => ({
  planHeadHostSpy: vi.fn(),
  planBacklogSpy: vi.fn(),
  planBacklogMountSpy: vi.fn(),
  clockHostSpy: vi.fn(),
  planAtHostSpy: vi.fn(),
  planCloseHostSpy: vi.fn(),
  planWeekHostSpy: vi.fn(),
  planWithAiHostSpy: vi.fn(),
  useMineAgendaZoomSpy: vi.fn(),
  openDrawerSpy: vi.fn(),
  openRowMenuSpy: vi.fn(),
  openPlanRowMenuSpy: vi.fn(),
  readSpy: vi.fn(),
  postSpy: vi.fn(),
  toggleCompleteSpy: vi.fn(),
  // The one instance this whole page ever makes — see this file's own top
  // docblock. Hoisted alongside the spies above, not a plain top-level
  // `const`, because the `useMineAgendaZoom` mock factory below closes over
  // it and `vi.mock` factories are hoisted above ordinary declarations.
  ZOOM: {
    hourHeightPx: 96,
    gutterPx: 62,
    step: 2,
    zoomOutDisabled: false,
    zoomInDisabled: false,
    zoomOut: vi.fn(),
    zoomIn: vi.fn(),
  },
}));

vi.mock('../../../app/plan/PlanHeadHost', () => ({
  PlanHeadHost: (props: unknown) => {
    planHeadHostSpy(props);

    return <div data-testid="plan-head-host-mock" />;
  },
}));

vi.mock('@piju/ui/components/app/plan/PlanBacklog', () => ({
  PlanBacklog: (props: unknown) => {
    planBacklogSpy(props);

    // Mount-only, so `key={shownDay}` (which forces a fresh instance on a
    // day change) is distinguishable from an ordinary re-render — see the
    // suite below.
    React.useEffect(() => {
      planBacklogMountSpy();
    }, []);

    return <div data-testid="plan-backlog-mock" />;
  },
}));

vi.mock('../../../app/plan/ClockHost', () => ({
  ClockHost: (props: unknown) => {
    clockHostSpy(props);

    return <div data-testid="clock-host-mock" />;
  },
}));

vi.mock('../../../app/plan/PlanAtHost', () => ({
  PlanAtHost: (props: unknown) => {
    planAtHostSpy(props);

    return <div data-testid="plan-at-host-mock" />;
  },
}));

vi.mock('../../../app/plan/PlanCloseHost', () => ({
  PlanCloseHost: (props: unknown) => {
    planCloseHostSpy(props);

    return <div data-testid="plan-close-host-mock" />;
  },
}));

vi.mock('../../../app/plan/PlanWeekHost', () => ({
  PlanWeekHost: (props: unknown) => {
    planWeekHostSpy(props);

    return <div data-testid="plan-week-host-mock" />;
  },
}));

vi.mock('../../../app/plan/PlanWithAiHost', () => ({
  PlanWithAiHost: (props: unknown) => {
    planWithAiHostSpy(props);

    return <div data-testid="plan-with-ai-host-mock" />;
  },
}));

vi.mock('../../../app/mine/useMineAgendaZoom', () => ({
  useMineAgendaZoom: () => {
    useMineAgendaZoomSpy();

    return ZOOM;
  },
}));

// ⚠️ `importOriginal`, NEVER A BARE REPLACEMENT — `RunHost.test.tsx`'s own
// precedent, restated here because `RunHost` is real in this file now (see
// this file's own top docblock). `RunHost`'s internal `runClock.ts` reads
// `runChip()` off this same module; replacing the whole module would leave
// it `undefined` and throw the moment `onPlanChanged` folds in a non-null
// run (this file's own fixture does exactly that).
vi.mock('../../../seams', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../seams')>();

  return { ...actual, openDrawer: openDrawerSpy, openRowMenu: openRowMenuSpy, openPlanRowMenu: openPlanRowMenuSpy, toggleComplete: toggleCompleteSpy };
});

vi.mock('../../../write', () => ({
  read: readSpy,
  post: postSpy,
}));

vi.mock('../../../complete', () => ({ loadComplete: () => Promise.resolve() }));

// See this file's own top docblock — `RunHost`'s clock-deriving effect reads
// `window.TasksRunChip`, which this registers before any render.
import '../../../runChip';

// ⚠️ THE REAL ONE, NOT A STUB — and it is safe to evaluate here because it
// binds NO document listener of its own (`grep addEventListener
// resources/js/web/viewRefresh.ts`: none). Importing it publishes
// `window.TasksViewRefresh` and dispatches its `READY_EVENT`, which is exactly
// the arrangement an Inertia document gives this page. The backlog-refresh
// suite at the foot of this file drives `adopt()`/`refresh()` for real through
// it, so the whole chain — the event, this page's window, the adopted re-ask —
// is what runs, rather than a stand-in agreeing with itself.
import { adopt as adoptView } from '../../../viewRefresh';

import Plan, { type Props as PlanProps } from '../Plan';
import type { PlanBacklogProps } from '@piju/ui/components/app/plan/PlanBacklog';
import type { ClockHostPageProps, ClockHostProps } from '../../../app/plan/ClockHost';
import type { PlanHeadHostProps } from '../../../app/plan/PlanHeadHost';
import type { PlanCloseHostProps } from '../../../app/plan/PlanCloseHost';
import { _resetForTests as _resetPlanAt } from '../../../app/plan/planAtStore';
import { _resetForTests as _resetPlanClose } from '../../../app/plan/planCloseStore';
import { _resetForTests as _resetPlanWeek } from '../../../app/plan/planWeekStore';
import { _resetForTests as _resetPlanWithAi } from '../../../app/plan/openStore';
import { _resetPlanBookForTests } from '../../../app/plan/planBook';

function backlog(): PlanBacklogProps['backlog'] {
  return {
    overdue: [{ id: 1, title: 'Overdue task', spaceId: 9 }],
    today: [],
    week: [],
    undated: [],
  };
}

function week(): PlanHeadHostProps['week'] {
  return {
    peak: 480,
    days: [
      { day: '2026-09-14', planned: 60, meetings: 0, total: 60, load: 20, over: false, isShown: false, isToday: false, isPast: true },
      { day: '2026-09-15', planned: 90, meetings: 60, total: 150, load: 50, over: false, isShown: true, isToday: true, isPast: false },
      { day: '2026-09-16', planned: 0, meetings: 0, total: 0, load: 0, over: false, isShown: false, isToday: false, isPast: false },
      { day: '2026-09-17', planned: 0, meetings: 0, total: 0, load: 0, over: false, isShown: false, isToday: false, isPast: false },
      { day: '2026-09-18', planned: 0, meetings: 0, total: 0, load: 0, over: false, isShown: false, isToday: false, isPast: false },
      { day: '2026-09-19', planned: 0, meetings: 0, total: 0, load: 0, over: false, isShown: false, isToday: false, isPast: false },
      { day: '2026-09-20', planned: 0, meetings: 0, total: 0, load: 0, over: false, isShown: false, isToday: false, isPast: false },
    ],
  };
}

function capacity(): PlanHeadHostProps['capacity'] {
  return { planned: 90, meetings: 60, free: 120, scope: 'left', from: '08:00', until: '18:00', over: false };
}

function bookend(): PlanHeadHostProps['bookend'] {
  return {
    monday: '2026-09-14',
    openOffered: false,
    openNudge: false,
    closeOffered: false,
    closeNudge: false,
    lastMonday: null,
    lastOffered: false,
    lastNudge: false,
  };
}

function labels(): PlanHeadHostProps['labels'] {
  return {
    previousDay: 'Previous day',
    nextDay: 'Next day',
    today: 'Today',
    jump: 'Go to a day',
    jumpGo: 'Go',
    weekNav: 'Days of this week',
    weekFull: 'Full week',
    more: 'More',
    moreWeek: 'Week',
    moreView: 'View',
    dayClose: 'Close the day',
    weekOpen: 'What this week is for',
    weekClose: 'Close the week',
    weekCloseLast: 'Close last week',
    aiPlan: 'Plan my day for me',
  };
}

function nudgeSaid(): PlanHeadHostProps['nudgeSaid'] {
  return {
    day: 'The working day is over and this one is not closed yet.',
    more: 'Something in this menu is waiting.',
    weekOpen: 'Nothing written down for this week yet.',
    weekClose: 'The working week is over and it is not closed yet.',
    weekLast: 'Last week was never closed.',
  };
}

function agenda(): ClockHostPageProps['agenda'] {
  return {
    allDay: [],
    timed: [],
    hours: Array.from({ length: 24 }, (_unused, hour) => ({
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      band: hour < 8 ? 'early' : hour >= 18 ? 'late' : 'open',
    })),
    earlyOpen: false,
    lateOpen: false,
    earlyCount: 0,
    lateCount: 0,
    windowStart: 480,
    earlyMinutes: 480,
    lateMinutes: 1080,
    firstHour: 8,
    lastHour: 17,
    count: 0,
    isToday: true,
    nowMinutes: 600,
  };
}

function band(): ClockHostPageProps['band'] {
  return { shown: [], rest: [], moreLabel: '+2 more', lessLabel: 'Show fewer' };
}

function agendaWords(): ClockHostPageProps['agendaWords'] {
  return {
    allDay: 'All day',
    showEarlierHours: 'Earlier hours',
    hideEarlierHours: 'Hide earlier hours',
    showLaterHours: 'Later hours',
    hideLaterHours: 'Hide later hours',
    nothingDue: 'Nothing due on this day.',
    agendaZoom: 'How tall an hour is',
    agendaZoomIn: 'Taller hours',
    agendaZoomOut: 'Shorter hours',
    runPresence: 'Running timer',
  };
}

function backlogWords(): Omit<PlanBacklogProps['labels'], 'rowMenu'> {
  return {
    heading: 'Waiting',
    all: 'All tasks',
    filterLabel: 'Narrow what is waiting',
    filterPlaceholder: 'Task or space…',
    filterClear: 'Show everything again',
    filterNone: 'Nothing here matches.',
    groupEmpty: 'Nothing in this pile.',
    groups: { overdue: 'Overdue', today: 'Due today', week: 'Next 7 days', undated: 'No date' },
  };
}

/**
 * ⚠️ TYPED AS THE PAGE'S OWN `Props`, AND IT WAS `any` BEFORE. Every render
 * below spread `fixture(over) as any`, which is the one place the whole page's
 * prop contract could have been checked and the one place it was switched off:
 * props added to `Plan.tsx` afterwards arrived here as `undefined`, the suite
 * stayed green, and `tsc` saw nothing. Keep this return typed — a missing prop
 * must fail the typecheck, which is the only thing that notices.
 */
function fixture(over: Partial<PlanProps> = {}): PlanProps {
  return {
    title: 'Plan',
    url: '/plan',
    flash: null,
    appShell: true as const,
    bodyClass: '',
    dayLabel: 'Tuesday 15 September 2026',
    shownDay: '2026-09-15',
    isToday: true,
    closeNudge: false,
    openRun: null,
    agenda: agenda(),
    band: band(),
    agendaWords: agendaWords(),
    canEdit: true,
    timeBlocks: true,
    blockLogTime: false,
    aiUsable: true,
    dayEmptyText: null,
    newTaskMinutes: null,
    backlog: backlog(),
    planFacts: {},
    personalSpaceId: 4,
    week: week(),
    bookend: bookend(),
    labels: labels(),
    backlogWords: backlogWords(),
    atWords: { go: 'Set this time aside', cancel: 'Cancel' },
    closeWords: {
      title: 'Close the day',
      lead: 'What today was for.',
      doneTitle: 'Done',
      groupPlanned: 'Planned and done',
      groupOffPlan: 'Done, not planned',
      unfinishedTitle: 'Left over',
      unreachedTitle: 'Never reached',
      noteLabel: 'A note for tomorrow',
      notePlaceholder: 'Anything worth remembering…',
      confirm: 'Close the day',
      empty: 'Nothing to settle. The day is yours to close.',
    },
    weekOpenWords: {
      title: 'What this week is for',
      lead: 'Up to five things.',
      label: ['First', 'Second', 'Third', 'Fourth', 'Fifth'],
      moveUp: ['Move first up', 'Move second up', 'Move third up', 'Move fourth up', 'Move fifth up'],
      moveDown: ['Move first down', 'Move second down', 'Move third down', 'Move fourth down', 'Move fifth down'],
      placeholder: 'One thing…',
      save: 'Save',
    },
    weekCloseWords: {
      title: 'Close the week',
      lead: 'How it went.',
      intentionsTitle: 'What this week was for',
      daysTitle: 'Every day',
      noteLabel: 'A note for next week',
      notePlaceholder: 'Anything worth remembering…',
      confirm: 'Close the week',
      empty: 'Nothing written down this week.',
    },
    nudgeSaid: nudgeSaid(),
    capacity: capacity(),
    window: { start: 480, end: 1200 },
    workspaces: { 7: 'Marketing' },
    workspaceLens: null,
    lensQuery: {},
    caps: { dayNote: 500, weekTitle: 160, weekNote: 500 },
    weekLine: null,
    priority: null,
    planEstimates: {},
    plannedMinutes: {},
    planOrder: {},
    planSettled: [],
    planOpenHrefs: {},
    planFocusHrefs: {},
    ...over,
  };
}

function priorityFixture(title: string | null = 'Send the update', task: NonNullable<PlanProps['priority']>['today']['task'] = null): NonNullable<PlanProps['priority']> {
  return {
    today: { title, task },
    week: { titles: [] },
    words: {
      priorityLabel: "Today's top priority", priorityEmpty: "Set today's top priority", placeholder: 'One sentence', unlink: 'Unlink the task',
      save: 'Save', close: 'Close', markComplete: 'Mark complete', weekLabel: 'What this week is for', weekEmpty: 'Nothing written down yet.',
    },
    max: 160,
  };
}

/** The `priority` slot the page last handed `PlanHeadHost`: a `DayPriorityRow` element, or null. */
function slot(): React.ReactElement<{ data: NonNullable<PlanProps['priority']>; onSavePriority(title: string, unlink: boolean): Promise<string | null> }> | null {
  return (planHeadHostSpy.mock.calls.at(-1)?.[0] as { priority: never }).priority;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderPlan(over: Partial<PlanProps> = {}): ReturnType<typeof render> {
  return render(<Plan {...fixture(over)} />);
}


/**
 * ⚠️ FIVE MODULE-LEVEL SINGLETONS, AND THIS PAGE MOUNTS EVERY ONE OF THEM.
 * The four modal stores and `planBook`'s token/in-flight maps outlive a
 * `render()` — they are module state, not component state — so a test that
 * leaves a drawer open or a booking key in `flying` hands that to whatever
 * runs next, in this file or another. It showed up as a failure that MOVED
 * between files depending on which ran together: `PlanAtHost`'s "closes on
 * success" in one combination, the week-intentions dispatch in another, and
 * neither on its own. Reset before AND after, so neither this file's first
 * test nor the next file inherits anything.
 */
function resetPlanSingletons(): void {
  _resetPlanAt();
  _resetPlanClose();
  _resetPlanWeek();
  _resetPlanWithAi();
  _resetPlanBookForTests();
}

describe('Plan', () => {
  beforeEach(() => {
    resetPlanSingletons();
    (window as unknown as { PijuT: unknown }).PijuT = (key: string) => {
      const source: Record<string, string> = { row_menu: 'More actions' };

      return source[key] ?? key;
    };
  });

  afterEach(() => {
    resetPlanSingletons();
    vi.clearAllMocks();
    delete (window as unknown as { PijuT?: unknown }).PijuT;
  });

  /**
   * ⚠️ THE ABSENCE IS THE ASSERTION, AND IT USED TO BE A PRESENCE — the test
   * above once read `expect(planWithAiHostSpy).toHaveBeenCalledTimes(1)`,
   * which pinned the defect rather than the rule.
   *
   * `chrome/Shell.tsx:420` mounts `PlanWithAiHost` once for EVERY React
   * screen, so this page mounting its own made two. Two is not a harmless
   * duplicate: each host, on open, walks `document.body.children` and sets
   * `inert` on every child that is not ITS OWN backdrop, so each inerts the
   * other's and BOTH are inert. Measured on the running page —
   * `document.querySelectorAll('.piju-plan-ai-backdrop')` answered two nodes
   * with `inert` on both, and the modal painted, took no click and could not
   * be closed. They also fight over `document.body.style.overflow`: the
   * second saves the first's `hidden` as the value to restore.
   *
   * The `vi.mock` for that module stays above even though this file's subject
   * no longer imports it — it is what makes a re-added mount fail HERE, loudly,
   * instead of only in a browser.
   */
  it('mounts no PlanWithAiHost of its own — the Shell already mounts the one', () => {
    renderPlan();

    expect(planWithAiHostSpy).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[data-testid="plan-with-ai-host-mock"]')).toHaveLength(0);
  });

  it('renders all six pieces off one props object', () => {
    const props = fixture();

    renderPlan(props);

    expect(planHeadHostSpy).toHaveBeenCalledTimes(1);
    expect(planBacklogSpy).toHaveBeenCalledTimes(1);
    expect(clockHostSpy).toHaveBeenCalledTimes(1);
    expect(planAtHostSpy).toHaveBeenCalledTimes(1);
    expect(planCloseHostSpy).toHaveBeenCalledTimes(1);
    expect(planWeekHostSpy).toHaveBeenCalledTimes(1);

    const head = planHeadHostSpy.mock.calls[0]?.[0] as PlanHeadHostProps;

    expect(head.dayLabel).toBe(props.dayLabel);
    expect(head.shownDay).toBe(props.shownDay);
    expect(head.isToday).toBe(props.isToday);
    expect(head.week).toBe(props.week);
    expect(head.capacity).toBe(props.capacity);
    expect(head.bookend).toBe(props.bookend);
    expect(head.closeNudge).toBe(props.closeNudge);
    expect(head.nudgeSaid).toBe(props.nudgeSaid);
    expect(head.labels).toBe(props.labels);
    expect(head.aiUsable).toBe(props.aiUsable);
    expect(head.workspaces).toBe(props.workspaces);
    expect(head.workspaceLens).toBe(props.workspaceLens);
    expect(head.lensQuery).toBe(props.lensQuery);

    // ⚠️ FIX BATCH E — THE ONE `RunHost`. `head.runParts` is real (`RunHost`
    // is not mocked — see this file's own top docblock), seeded from
    // `props.openRun` (`null` in this fixture) via `Plan.tsx`'s own
    // `mapOpenRun()`.
    expect(head.runParts).toBeDefined();
    expect(head.runParts.run).toBeNull();

    const backlogProps = planBacklogSpy.mock.calls[0]?.[0] as PlanBacklogProps;

    expect(backlogProps.backlog).toBe(props.backlog);
    expect(backlogProps.labels).toEqual({ ...props.backlogWords, rowMenu: 'More actions' });
    expect(typeof backlogProps.onOpenTask).toBe('function');
    expect(typeof backlogProps.onRowMenu).toBe('function');
    // ⚠️ HANDED ON UNTOUCHED, WHICH IS THE WHOLE CONTRACT. Both are URLs
    // `PlannerController::show()` resolved from a NAMED route; this page must
    // neither rebuild nor rekey them, and the row stamps them for
    // `web/menu/row.ts` to read back. Identity, not equality: a copy here would
    // be a place a path could be edited.
    expect(backlogProps.openHrefs).toBe(props.planOpenHrefs);
    expect(backlogProps.focusHrefs).toBe(props.planFocusHrefs);

    const clock = clockHostSpy.mock.calls[0]?.[0] as ClockHostProps;

    expect(clock.page.agenda).toBe(props.agenda);
    expect(clock.page.band).toBe(props.band);
    expect(clock.page.agendaWords).toBe(props.agendaWords);
    expect(clock.page.timeBlocks).toBe(props.timeBlocks);
    expect(clock.page.blockLogTime).toBe(props.blockLogTime);
    expect(clock.page.canEdit).toBe(props.canEdit);
    expect(clock.page.shownDay).toBe(props.shownDay);
    expect(clock.page.isToday).toBe(props.isToday);
    expect(clock.page.dayLabel).toBe(props.dayLabel);
    expect(clock.page.dayEmptyText).toBe(props.dayEmptyText);
    expect(clock.page.newTaskMinutes).toBe(props.newTaskMinutes);
    expect(clock.page.personalSpaceId).toBe(props.personalSpaceId);
    expect(clock.page.planFacts).toBe(props.planFacts);
    expect(clock.page.bookend).toBe(props.bookend);
    expect(typeof clock.onPlanChanged).toBe('function');

    // ⚠️ THE SAME OBJECT, NOT MERELY AN EQUAL ONE — this is the composition
    // fact fix batch E exists for. `PlanHeadHost.tsx` used to mount its own
    // `RunHost`, `ClockHost.tsx` a second, `PlanCloseHost.tsx` a third —
    // three independent `useState`s that happened to agree at first render
    // and were free to disagree the moment any one of them changed
    // (`RunHost.tsx`'s own docblock). `Plan.tsx` now mounts the ONE
    // `RunHost` and hands every consumer the identical `parts` — `toBe`,
    // never `toEqual`, is what actually proves that.
    expect(clock.runParts).toBe(head.runParts);

    const planCloseProps = planCloseHostSpy.mock.calls[0]?.[0] as PlanCloseHostProps;

    expect(planCloseProps.runParts).toBe(head.runParts);

    expect(planAtHostSpy).toHaveBeenCalledWith({ words: props.atWords });
    // ⚠️ THE CAPS TRAVEL WITH THE WORDS. Each is the service's own constant off
    // the wire (`TaskDayCloseService::NOTE_MAX`, `TaskWeekCloseService::
    // TITLE_MAX`/`NOTE_MAX`); the modals carried 160/500/500 as literals.
    expect(planCloseHostSpy).toHaveBeenCalledWith({
      words: props.closeWords,
      noteMax: props.caps.dayNote,
      runParts: head.runParts,
    });
    expect(planWeekHostSpy).toHaveBeenCalledWith({
      openWords: props.weekOpenWords,
      closeWords: props.weekCloseWords,
      titleMax: props.caps.weekTitle,
      noteMax: props.caps.weekNote,
      onSaved: expect.any(Function),
    });
  });

  it('calls `useMineAgendaZoom` exactly once, and hands the identical result to both hosts', () => {
    renderPlan();

    expect(useMineAgendaZoomSpy).toHaveBeenCalledTimes(1);

    const head = planHeadHostSpy.mock.calls[0]?.[0] as PlanHeadHostProps;
    const clock = clockHostSpy.mock.calls[0]?.[0] as ClockHostProps;

    expect(head.zoom).toBe(ZOOM);
    expect(clock.zoom).toBe(ZOOM);
    expect(head.zoom).toBe(clock.zoom);
  });

  it('onOpenTask opens the task panel through `openDrawer`', () => {
    renderPlan();

    const backlogProps = planBacklogSpy.mock.calls[0]?.[0] as PlanBacklogProps;

    backlogProps.onOpenTask(42);

    expect(openDrawerSpy).toHaveBeenCalledWith(42);
  });

  /**
   * ⚠️ `openPlanRowMenu`, AND THE SPY ON `openRowMenu` BESIDE IT IS HALF
   * THE ASSERTION. This test used to expect `openRowMenu`, which is
   * `web/menu/row.ts`'s `openMenu()` — the TASK menu. That opener resolves
   * `data-task-id` and returns having drawn nothing when an element has none
   * (`web/menu/row.ts`), and a planner backlog row deliberately carries only
   * `data-plan-task` (twenty other modules bind the other spelling). So the
   * ⋯ on this page opened no panel at all, and this suite was green over it.
   * The backlog's own opener is `openPlanMenu()`, which fills
   * `planItemsFor()`; `openPlanRowMenu` is the seam that reaches it.
   */
  it('onRowMenu finds the row by `[data-plan-task]` and opens the BACKLOG menu, never the task menu', () => {
    renderPlan();

    const backlogProps = planBacklogSpy.mock.calls[0]?.[0] as PlanBacklogProps;

    const row = document.createElement('div');
    row.setAttribute('data-plan-task', '42');
    document.body.appendChild(row);

    backlogProps.onRowMenu(42);

    expect(openPlanRowMenuSpy).toHaveBeenCalledTimes(1);
    expect(openPlanRowMenuSpy.mock.calls[0]?.[0]).toBe(row);
    expect(openPlanRowMenuSpy.mock.calls[0]?.[1]).toEqual({ x: 0, y: 4 });
    expect(openRowMenuSpy).not.toHaveBeenCalled();

    row.remove();
  });

  it('onRowMenu does nothing when the row is not on the page', () => {
    renderPlan();

    const backlogProps = planBacklogSpy.mock.calls[0]?.[0] as PlanBacklogProps;

    backlogProps.onRowMenu(999);

    expect(openPlanRowMenuSpy).not.toHaveBeenCalled();
    expect(openRowMenuSpy).not.toHaveBeenCalled();
  });

  it('onPlanChanged refetches `/plan/head` and folds a fresh answer into capacity/week/openRun', async () => {
    const freshCapacity = { planned: 150, meetings: 60, free: 60, scope: 'left', from: '08:00', until: '18:00', over: true };
    const freshWeek = { peak: 600, days: week().days };
    const freshRun = {
      task_id: 9,
      started_at: '2026-09-15T09:00:00Z',
      elapsed_seconds: 120,
      elapsed_minutes: 2,
      unattended: false,
      proposed_minutes: null,
      title: 'Write the funder report',
      url: '/t/9',
      elapsed_said: '2m',
      can_stop: true,
      can_discard: true,
      paused: false,
    };

    readSpy.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-15', capacity: freshCapacity, week: freshWeek, run: freshRun },
    });

    renderPlan();

    const clock = clockHostSpy.mock.calls[0]?.[0] as ClockHostProps;

    clock.onPlanChanged?.();

    expect(readSpy).toHaveBeenCalledWith('/plan/head?day=2026-09-15');

    await waitFor(() => {
      const latestHead = planHeadHostSpy.mock.calls.at(-1)?.[0] as PlanHeadHostProps;

      expect(latestHead.capacity).toEqual(freshCapacity);
    });

    const latestHead = planHeadHostSpy.mock.calls.at(-1)?.[0] as PlanHeadHostProps;
    const latestClock = clockHostSpy.mock.calls.at(-1)?.[0] as ClockHostProps;

    expect(latestHead.week).toEqual(freshWeek);
    // ⚠️ `mapOpenRun()`'s own camelCase shape, not the wire's — the ONE
    // `RunHost` (real in this file — see its own top docblock) resyncs its
    // `run` state from `mapOpenRun(head.openRun)` the moment `head.openRun`
    // changes identity, and hands the SAME mapped object to both consumers.
    expect(latestHead.runParts.run).toEqual({
      taskId: 9,
      startedAt: '2026-09-15T09:00:00Z',
      elapsedSeconds: 120,
      title: 'Write the funder report',
      elapsedSaid: '2m',
      canStop: true,
      canDiscard: true,
      unattended: false,
      proposedMinutes: null,
      paused: false,
    });
    expect(latestClock.runParts).toBe(latestHead.runParts);
  });

  it('onPlanChanged drops an answer for a day this page has since left', async () => {
    readSpy.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-16', capacity: capacity(), week: week(), run: null },
    });

    renderPlan();

    const clock = clockHostSpy.mock.calls[0]?.[0] as ClockHostProps;
    const before = planHeadHostSpy.mock.calls.at(-1)?.[0] as PlanHeadHostProps;

    await act(async () => {
      clock.onPlanChanged?.();
      // Flush the `read().then()` microtask without waiting for a change
      // that must not arrive — there is nothing to `waitFor` here.
      await Promise.resolve();
      await Promise.resolve();
    });

    const after = planHeadHostSpy.mock.calls.at(-1)?.[0] as PlanHeadHostProps;

    expect(after.capacity).toBe(before.capacity);
    expect(after.week).toBe(before.week);
  });

  it('onPlanChanged leaves the figures alone on a refusal', async () => {
    readSpy.mockResolvedValueOnce({ kind: 'refused', error: null, body: {} });

    renderPlan();

    const clock = clockHostSpy.mock.calls[0]?.[0] as ClockHostProps;
    const before = planHeadHostSpy.mock.calls.at(-1)?.[0] as PlanHeadHostProps;

    await act(async () => {
      clock.onPlanChanged?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    const after = planHeadHostSpy.mock.calls.at(-1)?.[0] as PlanHeadHostProps;

    expect(after.capacity).toBe(before.capacity);
    expect(after.week).toBe(before.week);
    expect(after.runParts).toBe(before.runParts);
  });

  it('remounts `PlanBacklog` (key={shownDay}) on a day change, so its own default tab resets', () => {
    const { rerender } = renderPlan({ shownDay: '2026-09-15' });

    expect(planBacklogMountSpy).toHaveBeenCalledTimes(1);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rerender(<Plan {...fixture({ shownDay: '2026-09-15' })} />);

    expect(planBacklogMountSpy).toHaveBeenCalledTimes(1);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rerender(<Plan {...fixture({ shownDay: '2026-09-16' })} />);

    expect(planBacklogMountSpy).toHaveBeenCalledTimes(2);
  });

  describe('the top priority row', () => {
    beforeEach(() => {
      postSpy.mockReset();
      toggleCompleteSpy.mockReset();
    });

    it('is drawn on today and not on another day', () => {
      const { rerender } = renderPlan({ priority: priorityFixture() });

      expect(slot()?.props.data.today.title).toBe('Send the update');

      // The server sends `priority: null` for any day but today; the page also gates on `isToday`.
      rerender(<Plan {...fixture({ shownDay: '2026-09-16', isToday: false, priority: priorityFixture() })} />);
      expect(slot()).toBeNull();
      rerender(<Plan {...fixture({ shownDay: '2026-09-16', isToday: false, priority: null })} />);
      expect(slot()).toBeNull();
    });

    it('draws the save’s answer, drops it on a day change, and lets a refreshed prop win', async () => {
      const first = priorityFixture('Old');
      const answered = priorityFixture('Saved sentence');

      postSpy.mockResolvedValue({ kind: 'ok', body: { intentions: answered } });

      const { rerender } = renderPlan({ priority: first });
      let said: string | null = 'unset';

      await act(async () => { said = await slot()!.props.onSavePriority('Saved sentence', false); });

      expect(said).toBeNull();
      expect(postSpy).toHaveBeenCalledWith('/plan/priority', { title: 'Saved sentence' });
      expect(slot()?.props.data.today.title).toBe('Saved sentence');

      // A refresh carrying a different prop identity is the server's answer, and wins.
      const refreshed = priorityFixture('From the server');

      rerender(<Plan {...fixture({ priority: refreshed })} />);
      expect(slot()?.props.data.today.title).toBe('From the server');
    });

    it('does not carry a saved sentence onto tomorrow', async () => {
      const first = priorityFixture('Old');

      postSpy.mockResolvedValue({ kind: 'ok', body: { intentions: priorityFixture('Saved sentence') } });

      const { rerender } = renderPlan({ priority: first });

      await act(async () => { await slot()!.props.onSavePriority('Saved sentence', false); });

      rerender(<Plan {...fixture({ shownDay: '2026-09-16', isToday: false, priority: null })} />);
      expect(slot()).toBeNull();

      // Back on today with the SAME prop it replaced: the old save is gone, not resurrected.
      rerender(<Plan {...fixture({ shownDay: '2026-09-15', isToday: true, priority: first })} />);
      expect(slot()?.props.data.today.title).toBe('Old');
    });

    it('answers a refusal inline, and an unlink sends task_id null', async () => {
      postSpy.mockResolvedValueOnce({ kind: 'refused', error: 'Write the priority as text.', body: {} });
      renderPlan({ priority: priorityFixture() });

      let said: string | null = null;

      await act(async () => { said = await slot()!.props.onSavePriority('x', false); });
      expect(said).toBe('Write the priority as text.');

      postSpy.mockResolvedValueOnce({ kind: 'queued' });
      await act(async () => { said = await slot()!.props.onSavePriority('x', true); });
      expect(postSpy).toHaveBeenLastCalledWith('/plan/priority', { title: 'x', task_id: null });
      expect(said).toBe('save_failed');
    });

    it('ticks through the completion door on its own node', async () => {
      renderPlan({ priority: priorityFixture('Linked', { id: 7, done: false, canTick: true }) });

      const drawn = render(<>{slot()}</>);

      await act(async () => { drawn.container.querySelector<HTMLElement>('[data-priority-tick]')!.click(); });

      expect(toggleCompleteSpy).toHaveBeenCalledTimes(1);
      const [node, done] = toggleCompleteSpy.mock.calls[0] as unknown as [HTMLElement, boolean];

      expect(node.hasAttribute('data-priority-tick')).toBe(true);
      expect(done).toBe(true);
      expect(postSpy).not.toHaveBeenCalled();
    });

    it('hands the row the node\'s state, and a second press asks for the reopen, however stale the prop is', async () => {
      // The door writes the state it was asked for onto the node and nowhere else (a write held offline never moves the prop).
      toggleCompleteSpy.mockImplementation((node: Element, done: boolean) => node.setAttribute('aria-checked', String(done)));
      renderPlan({ priority: priorityFixture('Linked', { id: 7, done: false, canTick: true }) });

      const drawn = render(<>{slot()}</>);
      const tick = drawn.container.querySelector<HTMLElement>('[data-priority-tick]')!;

      await act(async () => { tick.click(); });
      expect(slot()!.props.data.today.task!.done).toBe(true);

      await act(async () => { tick.click(); });
      expect(toggleCompleteSpy.mock.calls.map((call) => call[1])).toEqual([true, false]);
      expect(slot()!.props.data.today.task!.done).toBe(false);
    });
  });

  describe('the row-menu seams the page must mount', () => {
    let mounted: ReturnType<typeof render> | null = null;

    afterEach(() => {
      mounted?.unmount();
      mounted = null;
      delete (window as unknown as { TasksPlanAt?: unknown }).TasksPlanAt;
      delete (window as unknown as { TasksPlanner?: unknown }).TasksPlanner;
    });

    /**
     * ⚠️ NOTHING ELSE IN THIS FILE PROVES THE PAGE MOUNTS THE ADAPTER.
     * `usePlanRowMenuSeams` is the one module imported by `Plan.tsx` that is
     * NOT mocked above (see this file's own `vi.mock` list) — every other
     * test spies on a mocked child and never touches `window`. Deleting the
     * `usePlanRowMenuSeams({...})` call from `Plan.tsx` would leave every
     * other test in this file green — none of them reads `window.TasksPlanAt`
     * or `window.TasksPlanner` — while the shipped page regressed to the
     * two-entries-short backlog menu `usePlanRowMenuSeams.ts`'s own top
     * docblock describes.
     */
    it('publishes window.TasksPlanAt.open and window.TasksPlanner.planNextSlot while the page is mounted', () => {
      mounted = renderPlan();

      expect(typeof window.TasksPlanAt?.open).toBe('function');
      expect(typeof window.TasksPlanner?.planNextSlot).toBe('function');
    });
  });

  /**
   * ⚠️ PINS THE `countPlanned` PORT — see `Plan.tsx`'s own
   * `plannedMinutes IS STATE` docblock beside its `useState` for `planned`.
   * Vanilla's `planner.js:1538` `create()` rewrote the backlog row's own
   * `data-plan-planned` after every booking, so a SECOND "Plan the next free
   * slot" press read the NEW total and booked what was actually left. This
   * page used to hold `plannedMinutes` as a static, writer-less Inertia prop:
   * the subtraction never moved, and a 2h task with 40m already standing sized
   * every later booking at 80 minutes again — 200 minutes against a
   * 120-minute estimate, silently, with the row still reading "40m planned"
   * until a full reload. `Plan.tsx` now holds `planned` as state, seeded from
   * the `plannedMinutes` prop and increased by a `document` listener on
   * `tasks:block-created` — the same event `ClockHost`'s own chip is drawn
   * from, carrying the minutes the SERVER stored.
   */
  it('a tasks:block-created event increases plannedMinutes for that task by its own minutes — pins the countPlanned port', async () => {
    const props = fixture({ plannedMinutes: { 1: 40 } });

    renderPlan(props);

    const before = planBacklogSpy.mock.calls.at(-1)?.[0] as PlanBacklogProps;

    expect(before.plannedMinutes).toEqual({ 1: 40 });

    await act(async () => {
      document.dispatchEvent(
        new CustomEvent('tasks:block-created', {
          detail: { taskId: 1, blockId: 1, day: props.shownDay, start: 540, minutes: 30 },
        }),
      );
    });

    const after = planBacklogSpy.mock.calls.at(-1)?.[0] as PlanBacklogProps;

    // 40 already standing + 30 just booked = 70 — NOT 40 (unchanged, the
    // pre-port bug) and not 30 (overwritten rather than added to).
    expect(after.plannedMinutes).toEqual({ 1: 70 });

    const callsBefore = planBacklogSpy.mock.calls.length;

    // A non-numeric taskId, and an event with no taskId at all, must change
    // nothing — no re-render (`onBlockCreated`'s own early `return`), and the
    // total for task 1 stays exactly where the first event left it.
    await act(async () => {
      document.dispatchEvent(
        new CustomEvent('tasks:block-created', {
          detail: { taskId: 'not-a-number', blockId: 2, day: props.shownDay, start: 600, minutes: 15 },
        }),
      );
      document.dispatchEvent(
        new CustomEvent('tasks:block-created', {
          detail: { blockId: 3, day: props.shownDay, start: 630, minutes: 15 },
        }),
      );
    });

    expect(planBacklogSpy.mock.calls.length).toBe(callsBefore);

    const stillAfter = planBacklogSpy.mock.calls.at(-1)?.[0] as PlanBacklogProps;

    expect(stillAfter.plannedMinutes).toEqual({ 1: 70 });
  });

  /**
   * ⚠️ A STALE DAY IS DROPPED — pins `Plan.tsx`'s own guard beside its
   * `shownDayRef`. This page survives a day change WITHOUT a remount (the
   * test above already proves that for `PlanBacklog`'s own `key`; `Plan`
   * itself never remounts, so the `tasks:block-created` listener registered
   * at mount is still the SAME listener after the day moves), so a slow
   * `bookBlock()` answer that lands after a head arrow press must be
   * checked against the day ON SCREEN NOW, not the day it was asked for —
   * `ClockHost.tsx`'s own `if (detail.day !== page.shownDay) return;` guard
   * on the identical event, kept for the identical reason.
   *
   * ⚠️ THIS TEST WOULD PASS FOR A WRONG FIX, NOT ONLY A MISSING ONE, IF IT
   * ONLY CHECKED THE STALE-DAY HALF. A guard that reads `shownDay` off the
   * closure instead of a ref that is written every render (i.e. `[]` deps
   * with `shownDay` captured at mount) looks identical to the correct one
   * on the day the page mounted on — it only inverts once `shownDay` moves:
   * it starts REJECTING an event for the day now on screen (because that
   * day no longer matches what the closure captured at mount) and would
   * have ACCEPTED an event for the day the page left. Asserting only "the
   * old day's event is dropped" cannot tell that inversion from the fix
   * below, because the old day happens to equal the captured mount-time
   * day too. The second assertion — a CURRENT-day event still lands after
   * the same navigation — is the half a captured-closure guard fails and a
   * missing guard also fails (it would happily add a second, unwanted
   * helping via the first event already), so together the two pin the
   * exact behaviour and nothing weaker.
   */
  it('a tasks:block-created event for a day the page has since left is dropped, and one for the day now on screen still lands', async () => {
    const { rerender } = renderPlan({ shownDay: '2026-09-15', plannedMinutes: { 1: 40 } });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rerender(<Plan {...fixture({ shownDay: '2026-09-16', plannedMinutes: { 1: 100 } })} />);

    const seeded = planBacklogSpy.mock.calls.at(-1)?.[0] as PlanBacklogProps;

    expect(seeded.plannedMinutes).toEqual({ 1: 100 });

    // The day this page left — dropped, even though it is exactly the day
    // the listener's closure would have captured at mount had `shownDay`
    // been read from there instead of a ref.
    await act(async () => {
      document.dispatchEvent(
        new CustomEvent('tasks:block-created', {
          detail: { taskId: 1, blockId: 9, day: '2026-09-15', start: 540, minutes: 30 },
        }),
      );
    });

    const afterStaleDay = planBacklogSpy.mock.calls.at(-1)?.[0] as PlanBacklogProps;

    expect(afterStaleDay.plannedMinutes).toEqual({ 1: 100 });

    // The day now on screen — still lands.
    await act(async () => {
      document.dispatchEvent(
        new CustomEvent('tasks:block-created', {
          detail: { taskId: 1, blockId: 10, day: '2026-09-16', start: 600, minutes: 30 },
        }),
      );
    });

    const afterCurrentDay = planBacklogSpy.mock.calls.at(-1)?.[0] as PlanBacklogProps;

    expect(afterCurrentDay.plannedMinutes).toEqual({ 1: 130 });
  });

  /**
   * ⚠️ THE READER'S OWN PANEL WRITES, WHICH THIS PAGE USED TO LOSE ENTIRELY.
   * Three cases were retired with `tests/js/tasks-drawer-peek.test.mjs`
   * (`git show 7347e24c:…`, `:621` `retireOnPlanner()`, `:640`
   * `recountPlanGroup()`, `:660` `NAMED_BY`/`data-plan-task`) and nothing was
   * put in their place: `TaskPanelHost.load()` dispatches `tasks:task-updated`
   * on every landed fetch, and `/plan` listened for `tasks:block-created`
   * alone. So a task ticked done or renamed IN the panel left the backlog row
   * behind it stale — old title, still in its pile, still counted by the tab —
   * until a full page load. A colleague's change did arrive, through
   * `live.js` → `tasks:space-changed` → the adoption; the reader's own did
   * not.
   *
   * ⚠️ `ClockHost` IS MOCKED IN THIS FILE, SO THIS SUITE REGISTERS THE
   * ADOPTION ITSELF — through the REAL `web/viewRefresh.ts` (imported above),
   * exactly as `ClockHost.tsx`'s own `adoptPlanView()` does on the running
   * page. That is the honest shape of the contract: this page asks whatever
   * has adopted, and does not care which host that is. `ClockHost.test.tsx`
   * owns the other half — that its own re-ask is a state-preserving
   * `router.visit` plus `onPlanChanged()`.
   *
   * ⚠️ FAKE TIMERS, because the whole point of the listener is that it does
   * NOT ask at once — see `REASK_AFTER_MS` in `Plan.tsx`. Advancing them by
   * hand is what lets "three events, one visit" be asserted rather than
   * hoped for.
   */
  describe('the backlog and the reader’s own panel writes', () => {
    let dispose: (() => void) | null = null;

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
      dispose?.();
      dispose = null;
      document.body.classList.remove('tasks-dragging');
    });

    /** Stand in for `ClockHost`'s own `adoptPlanView()` — see this suite's docblock. */
    function adoptedReask(): ReturnType<typeof vi.fn> {
      const reask = vi.fn();

      dispose = adoptView(reask);

      return reask;
    }

    function updated(id = 1): void {
      act(() => {
        document.dispatchEvent(new CustomEvent('tasks:task-updated', { detail: { id, done: true, dueDate: '' } }));
      });
    }

    function settle(ms = 200): void {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    }

    it('re-asks through the adopted re-ask when a panel write lands', () => {
      renderPlan();

      const reask = adoptedReask();

      updated();

      expect(reask, 'the window has not closed yet — this page does not ask on the keystroke').not.toHaveBeenCalled();

      settle();

      expect(reask).toHaveBeenCalledTimes(1);
    });

    /**
     * ⚠️ AND ONE VISIT, NOT THREE. A single panel act dispatches this event
     * more than once — the panel re-asks itself after a write and
     * `TaskPanelHost.load()` fires on every landed fetch — and each one here
     * would otherwise be a whole-page Inertia visit. This is also what keeps
     * the listener idempotent if a second, panel-driven refresher ever lands
     * beside it.
     */
    it('folds a burst of events into one re-ask', () => {
      renderPlan();

      const reask = adoptedReask();

      updated(1);
      updated(2);
      updated(3);

      settle();

      expect(reask).toHaveBeenCalledTimes(1);
    });

    /**
     * ⚠️ NOT UNDER THE READER'S OWN POINTER, AND NOT DROPPED EITHER.
     * `ClockHost.tsx`'s own docblock names the hazard — a redraw arriving
     * mid-gesture, under the pointer — and says it is gated by `live.js`'s
     * `busy()`, which defers while `document.body` wears `tasks-dragging`.
     * This listener does not go through `live.js`, so it keeps the same guard
     * itself and RE-ARMS: a drag lasts seconds, and the change must still
     * land when it ends.
     */
    it('defers while a gesture is running, and asks once it ends', () => {
      renderPlan();

      const reask = adoptedReask();

      document.body.classList.add('tasks-dragging');

      updated();
      settle();

      expect(reask, 'a drag owns the clock — nothing may redraw under it').not.toHaveBeenCalled();

      document.body.classList.remove('tasks-dragging');
      settle();

      expect(reask, 'and the change is not lost, only held').toHaveBeenCalledTimes(1);
    });

    /**
     * ⚠️ AND NOTHING AT ALL WITH NOTHING ADOPTED, WHICH IS NOT THE SAME AS
     * "HARMLESS". Unadopted, `refresh()` falls through to `rootOf(document)`
     * and, on any document that DOES carry one of the four `ROOTS` selectors,
     * fetches the page as HTML and swaps that markup into the live tree — the
     * pre-Inertia redraw, run against a React-rendered page. This page draws
     * none of them today (`.tasks-plan-clock tasks-calendar-scope` is not
     * `.tasks-calendar`), so the fixture below plants one to prove the guard
     * rather than the accident: nothing goes on the wire either way.
     */
    it('asks nothing when no host has adopted, even with a legacy view root on the page', () => {
      renderPlan();

      const root = document.createElement('div');

      root.className = 'tasks-calendar';
      document.body.appendChild(root);

      const fetched = vi.spyOn(window, 'fetch');
      const rejections: unknown[] = [];
      const onRejection = (event: PromiseRejectionEvent): void => {
        rejections.push(event.reason);
      };

      window.addEventListener('unhandledrejection', onRejection);

      updated();
      settle();

      window.removeEventListener('unhandledrejection', onRejection);
      root.remove();

      expect(fetched, 'an HTML swap into an Inertia page is not this page’s redraw').not.toHaveBeenCalled();
      expect(rejections).toEqual([]);

      fetched.mockRestore();
    });

    function completed(queued: boolean): void {
      act(() => {
        document.dispatchEvent(new CustomEvent('tasks:task-completed', { detail: { id: '1', done: true, queued } }));
      });
    }

    // A tick that reached the server moves the priority's `done`; one still in the offline queue has not, and a visit
    // would answer with the state before it — Home's `onCompleted` rule.
    it('re-asks after a completion that reached the server, and not after a queued one', () => {
      renderPlan();

      const reask = adoptedReask();

      completed(true);
      settle();
      expect(reask).not.toHaveBeenCalled();

      completed(false);
      settle();
      expect(reask).toHaveBeenCalledTimes(1);
    });

    // The defect fixed on the way: a week saved from the editor never reached the line under the week strip.
    it('re-asks once after a week save, and re-arms while a gesture is running', () => {
      renderPlan();

      const reask = adoptedReask();
      const onSaved = (planWeekHostSpy.mock.calls.at(-1)?.[0] as { onSaved(): void }).onSaved;

      act(() => { onSaved(); onSaved(); });
      settle();
      expect(reask).toHaveBeenCalledTimes(1);

      document.body.classList.add('tasks-dragging');
      act(() => { onSaved(); });
      settle();
      expect(reask).toHaveBeenCalledTimes(1);

      document.body.classList.remove('tasks-dragging');
      settle();
      expect(reask).toHaveBeenCalledTimes(2);
    });

    it('stops listening when the page goes', () => {
      const { unmount } = renderPlan();

      const reask = adoptedReask();

      unmount();
      updated();
      settle();

      expect(reask).not.toHaveBeenCalled();
    });
  });
});

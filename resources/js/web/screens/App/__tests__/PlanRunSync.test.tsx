/**
 * `Plan.tsx` — fix batch E's own falsification suite for the finding that
 * `/plan` mounted THREE independent `RunHost`s (`PlanHeadHost.tsx`,
 * `ClockHost.tsx`, `PlanCloseHost.tsx` each had their own). `RunHost.tsx`'s
 * own docblock states the invariant this broke: "a run drawn per chip would
 * be the same fact written a dozen times, free to disagree with itself."
 *
 * ⚠️ `RunHost`, `PlanHeadHost` AND `ClockHost` ARE ALL REAL HERE, UNLIKE
 * `Plan.test.tsx` (which mocks all seven children — a composition test,
 * proving PROPS reach the right place, not that pressing a real control in
 * one consumer is seen by another). This file mounts the real page, presses
 * the real ▶ on a real block chip drawn by the real `ClockHost`, and reads
 * the real presence line `PlanHeadHost` draws — the only way to prove the
 * three consumers now share ONE run rather than three copies that happen to
 * agree at first render. `PlanBacklog`/`PlanAtHost`/`PlanCloseHost`/
 * `PlanWeekHost`/`PlanWithAiHost` are mocked out (their own suites cover
 * them); nothing about run-sync touches any of the five.
 *
 * ⚠️ THE FALSIFICATION: comment out the `<RunHost>` wrap in `Plan.tsx` and
 * pass `runParts`-shaped-but-independent mounts back to each of
 * `PlanHeadHost`/`ClockHost` (i.e. revert fix batch E) and re-run this file
 * — "a run started through the clock reaches the head" goes red, because
 * each host would be reading its own copy again. Done and confirmed by hand
 * while building this suite; see this batch's own report for the exact
 * quoted result.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { routerVisit } = vi.hoisted(() => ({ routerVisit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  router: { visit: routerVisit },
  // `usePage().props.reader.region` — plan §5. `24h`/Monday, which
  // reproduces every existing expectation in this file unchanged.
  usePage: () => ({ props: { reader: { region: { weekStart: 1, clock: '24h' } } } }),
}));

// `ClockHost.tsx`'s own drag engine — `ClockHost.test.tsx`'s identical mock;
// this suite presses a run chip, never a drag gesture, but arming the real
// engine still binds pointer listeners to a real DOM node for nothing.
const { armMineAgendaDragSpy, disarmMineAgendaDragSpy } = vi.hoisted(() => ({
  armMineAgendaDragSpy: vi.fn<typeof import('../../../app/mine/agendaDrag').armMineAgendaDrag>(() => () => undefined),
  disarmMineAgendaDragSpy: vi.fn<typeof import('../../../app/mine/agendaDrag').disarmMineAgendaDrag>(() => undefined),
}));

vi.mock('../../../app/mine/agendaDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../app/mine/agendaDrag')>();

  return { ...actual, armMineAgendaDrag: armMineAgendaDragSpy, disarmMineAgendaDrag: disarmMineAgendaDragSpy };
});

vi.mock('../../../drawer', () => ({ loadDrawer: vi.fn(() => new Promise(() => undefined)) }));

const { postSpy, readSpy } = vi.hoisted(() => ({ postSpy: vi.fn(), readSpy: vi.fn() }));

vi.mock('../../../write', () => ({ post: postSpy, read: readSpy }));

// `Plan.tsx` calls the real hook once; a stub keeps this suite from binding
// real wheel/gesture listeners to the document for a hook whose own business
// is `useMineAgendaZoom.test.ts`'s, not this file's.
vi.mock('../../../app/mine/useMineAgendaZoom', () => ({
  useMineAgendaZoom: () => ({
    hourHeightPx: 96,
    gutterPx: 62,
    step: 2,
    zoomOutDisabled: false,
    zoomInDisabled: false,
    zoomOut: vi.fn(),
    zoomIn: vi.fn(),
  }),
}));

const { planBacklogSpy, planAtHostSpy, planCloseHostSpy, planWeekHostSpy, planWithAiHostSpy } = vi.hoisted(() => ({
  planBacklogSpy: vi.fn(),
  planAtHostSpy: vi.fn(),
  planCloseHostSpy: vi.fn(),
  planWeekHostSpy: vi.fn(),
  planWithAiHostSpy: vi.fn(),
}));

vi.mock('@piju/ui/components/app/plan/PlanBacklog', () => ({
  PlanBacklog: (props: unknown) => {
    planBacklogSpy(props);

    return <div data-testid="plan-backlog-mock" />;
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

// `RunHost`'s clock-deriving effect reads `window.TasksRunChip`, registered
// by this module's own module-scope publisher — `RunHost.test.tsx`'s identical static
// import, so the effect takes its synchronous branch on every render.
import '../../../runChip';

import Plan, { type Props as PlanProps } from '../Plan';
import type { PlanBacklogProps } from '@piju/ui/components/app/plan/PlanBacklog';
import type { PlanHeadHostProps } from '../../../app/plan/PlanHeadHost';
import type { MineDayAgenda } from '../../../app/mine/props';
import { _resetForTests as _resetPlanAt } from '../../../app/plan/planAtStore';
import { _resetForTests as _resetPlanClose } from '../../../app/plan/planCloseStore';
import { _resetForTests as _resetPlanWeek } from '../../../app/plan/planWeekStore';
import { _resetForTests as _resetPlanWithAi } from '../../../app/plan/openStore';
import { _resetPlanBookForTests } from '../../../app/plan/planBook';

function week(): PlanHeadHostProps['week'] {
  return {
    peak: 480,
    days: [
      { day: '2026-09-15', planned: 90, meetings: 60, total: 150, load: 50, over: false, isShown: true, isToday: true, isPast: false },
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

/**
 * ⚠️ ONE RUNNABLE BLOCK — `ClockHost.test.tsx`'s own "draws a run cluster on
 * a block only when isToday AND block_task_time are both true" fixture,
 * reused verbatim: `block_task: 501`, `block_task_time: true`, so
 * `ClockHost`'s own `canRun` gate draws a real `RunChip` with a real ▶.
 */
function agenda(): MineDayAgenda {
  return {
    allDay: [],
    timed: [
      {
        id: null,
        type: 'time_block',
        title: 'Draft the memo',
        due: '2026-09-15',
        start: '2026-09-15',
        time: '09:00',
        minutes: 30,
        startMinutes: 540,
        endMinutes: 570,
        lane: 0,
        lanes: 1,
        block_id: 88,
        block_task: 501,
        block_task_time: true,
        open_url: null,
      },
    ],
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
    count: 1,
    isToday: true,
    nowMinutes: 600,
  };
}

function band(): PlanProps['band'] {
  return { shown: [], rest: [], moreLabel: '+2 more', lessLabel: 'Show fewer' };
}

function agendaWords(): PlanProps['agendaWords'] {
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
    backlog: { overdue: [], today: [], week: [], undated: [] },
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
    workspaces: {},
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

function ok(body: Record<string, unknown>): { kind: 'ok'; body: Record<string, unknown> } {
  return { kind: 'ok', body };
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

describe('Plan — run-sync across consumers (fix batch E)', () => {
  beforeEach(() => {
    resetPlanSingletons();
    (window as unknown as { PijuT: unknown }).PijuT = (key: string) => key;
    postSpy.mockReset();
    readSpy.mockReset();
    routerVisit.mockReset();
  });

  afterEach(() => {
    resetPlanSingletons();
    vi.clearAllMocks();
    delete (window as unknown as { PijuT?: unknown }).PijuT;
  });

  it('a run started through the real ClockHost is seen by the real PlanHeadHost presence line — the page-level falsification for fix batch E', async () => {
    postSpy.mockResolvedValueOnce(
      ok({
        timer: {
          task_id: 501,
          started_at: '2026-09-15T09:02:00.000Z',
          elapsed_seconds: 0,
          unattended: false,
          proposed_minutes: 0,
        },
      }),
    );

    render(<Plan {...fixture()} />);

    // Before any press: nothing running, so the head's presence line — the
    // page's only run indicator — draws nothing (`RunPresence.tsx` returns
    // `null` for `run === null`).
    expect(screen.queryByRole('group', { name: 'Running timer' })).toBeNull();

    // The clock's own block chip draws a real ▶ (`RunChip.tsx`'s own
    // `dataSet={{ runStart: '' }}` on the idle Pressable).
    const startButton = document.querySelector('[data-run-start]');

    expect(startButton).not.toBeNull();

    await act(async () => {
      fireEvent.click(startButton as Element);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(postSpy).toHaveBeenCalledWith('/items/501/timer/start', {});

    // ⚠️ THE ASSERTION THIS TEST EXISTS FOR. Pressed through `ClockHost`'s
    // own control; read back off `PlanHeadHost`'s own presence line — the
    // SAME `RunHost` both were handed by `Plan.tsx`. Before fix batch E,
    // each host held its own independent `RunHost`, so `ClockHost`'s own
    // copy would have started while `PlanHeadHost`'s stayed at `run: null`
    // and this would still be `null` here.
    await waitFor(() => {
      expect(screen.getByRole('group', { name: 'Running timer' })).not.toBeNull();
    });

    expect(screen.getByTestId('plan-run-presence-title').textContent).toBe('Draft the memo');
  });
});

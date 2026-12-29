/**
 * `PlanHeadHost` — the composition test. The five Tier A components it
 * draws are unit-tested on their own; this file's job is the WIRING: real
 * hrefs, the `labels`/`nudgeSaid` props reaching the right sub-component,
 * the AI/close-day/week-bookend callbacks reaching the right store.
 *
 * ⚠️ `Link` IS MOCKED AS A PLAIN ANCHOR — `Toolbar.test.tsx`'s own precedent:
 * a real `<a>` forwarding `href`, so hrefs stay inspectable without pulling
 * in Inertia's router. `router.visit` is a plain spy — this file never lets
 * a real SPA visit run in jsdom.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { UseMineAgendaZoomResult } from '../../mine/useMineAgendaZoom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { routerVisit } = vi.hoisted(() => ({ routerVisit: vi.fn() }));

// `usePage().props.reader.region.clock` — plan §5, for the capacity line's
// own "Free before" time. `24h` by default, which reproduces every existing
// expectation in this file unchanged; a test that needs another clock
// mutates `regionStub` before rendering.
const regionStub = { weekStart: 1, clock: '24h' as '24h' | '12h' };

vi.mock('@inertiajs/react', () => ({
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  router: { visit: routerVisit },
  usePage: () => ({ props: { reader: { region: regionStub } } }),
}));

const { openPlanClose } = vi.hoisted(() => ({ openPlanClose: vi.fn() }));

vi.mock('../planCloseStore', () => ({ openPlanClose }));

const { openPlanWeekOpen, openPlanWeekClose } = vi.hoisted(() => ({
  openPlanWeekOpen: vi.fn(),
  openPlanWeekClose: vi.fn(),
}));

vi.mock('../planWeekStore', () => ({ openPlanWeekOpen, openPlanWeekClose }));

const { planWithAiOpen } = vi.hoisted(() => ({ planWithAiOpen: vi.fn() }));

// ⚠️ `importOriginal`, NEVER A BARE REPLACEMENT — `RunHost.test.tsx`'s own
// precedent. `RunHost`'s internal `runClock.ts` reads `runChipSeam()` off
// this same module; replacing the whole module would silently drop it and
// break the presence line's clock-deriving effect for every test here, not
// just the one about "Plan with AI".
vi.mock('../../../seams', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../seams')>();

  return { ...actual, planWithAi: () => ({ open: planWithAiOpen }) };
});

import { PlanHeadHost, type PlanHeadHostProps } from '../PlanHeadHost';
import type { RunHostParts } from '../../run/RunHost';
import { RunPresence, type OpenRun, type RunPresenceLabels } from '@piju/ui/components/app/run/RunPresence';

/**
 * ⚠️ THE ZOOM COMES FROM THE PAGE, NOT FROM THE HOST. `screens/App/Plan.tsx`
 * calls `useMineAgendaZoom()` once and hands the result to the head and the
 * clock alike — see either host's `zoom` prop. A stub here keeps this file
 * from mounting a second instance of a hook that binds wheel and gesture
 * listeners to the document.
 */
function zoomStub(over: Partial<UseMineAgendaZoomResult> = {}): UseMineAgendaZoomResult {
  return {
    hourHeightPx: 96,
    gutterPx: 62,
    step: 2,
    zoomOutDisabled: false,
    zoomInDisabled: false,
    zoomOut: () => undefined,
    zoomIn: () => undefined,
    ...over,
  };
}

/**
 * ⚠️ THE RUN COMES FROM THE PAGE, NOT FROM THIS HOST — fix batch E.
 * `screens/App/Plan.tsx` mounts the ONE `RunHost` for the whole page and
 * hands every consumer the SAME `parts`; this host no longer mounts its
 * own. A bare stub (`presence: null`) is enough for every test in this file
 * that is not about the presence line itself; `runPartsWithPresence()`
 * below builds `.presence` from the REAL `RunPresence` component (the exact
 * element `RunHost` itself would have built, `RunHost.tsx:353-363`) for the
 * handful that are, so this file keeps testing genuine DOM/accessibility
 * output rather than a hand-rolled stand-in.
 */
function runPartsStub(over: Partial<RunHostParts> = {}): RunHostParts {
  return {
    run: null,
    face: '',
    presence: null,
    start: vi.fn(),
    stop: vi.fn(),
    discard: vi.fn(),
    togglePause: vi.fn(),
    ...over,
  };
}

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden="true" />;
}

function runPartsWithPresence(run: OpenRun | null, labels: RunPresenceLabels): RunHostParts {
  return runPartsStub({
    run,
    face: run !== null ? run.elapsedSaid : '',
    presence: (
      <RunPresence
        run={run}
        face={run !== null ? run.elapsedSaid : ''}
        labels={labels}
        icon={icon}
        onStop={() => undefined}
        onDiscard={() => undefined}
        onTogglePause={() => undefined}
      />
    ),
  });
}

function baseProps(overrides: Partial<PlanHeadHostProps> = {}): PlanHeadHostProps {
  return {
    dayLabel: 'Tuesday 15 September 2026',
    shownDay: '2026-09-15',
    isToday: true,
    week: {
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
    },
    capacity: { planned: 90, meetings: 60, free: 120, scope: 'left', from: '08:00', until: '18:00', over: false },
    bookend: {
      monday: '2026-09-14',
      openOffered: false,
      openNudge: false,
      closeOffered: false,
      closeNudge: false,
      lastMonday: null,
      lastOffered: false,
      lastNudge: false,
    },
    closeNudge: false,
    nudgeSaid: {
      day: 'The working day is over and this one is not closed yet.',
      more: 'Something in this menu is waiting.',
      weekOpen: 'Nothing written down for this week yet.',
      weekClose: 'The working week is over and it is not closed yet.',
      weekLast: 'Last week was never closed.',
    },
    labels: {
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
    },
    aiUsable: true,
    workspaces: { 7: 'Marketing' },
    workspaceLens: null,
    lensQuery: {},
    runParts: runPartsStub(),
    zoom: zoomStub(),
    // `PlannerController::show()`'s own `agendaWords` — root-group words
    // `PijuT` cannot reach (fix batch C's own C1). Distinct English source
    // strings so a test can tell "the prop rendered" apart from "the key
    // rendered" apart from "some OTHER agendaWords field rendered".
    agendaWords: {
      allDay: 'All day',
      showEarlierHours: 'Show earlier hours',
      hideEarlierHours: 'Hide earlier hours',
      showLaterHours: 'Show later hours',
      hideLaterHours: 'Hide later hours',
      nothingDue: 'Nothing due',
      agendaZoom: 'Hour height (prop)',
      agendaZoomIn: 'Taller hours (prop)',
      agendaZoomOut: 'Shorter hours (prop)',
      runPresence: 'The clock you have running (prop)',
    },
    // `PlannerController::show()`'s own `weekLine` — `null` by default;
    // see the dedicated `describe('weekLine …')` block below for a
    // non-null case (fix batch C's own C2).
    weekLine: null,
    testID: 'plan-head-host',
    ...overrides,
  };
}

describe('PlanHeadHost', () => {
  beforeEach(() => {
    (window as unknown as { PijuT: unknown }).PijuT = (key: string, params?: Record<string, string | number>) => {
      const source: Record<string, string> = {
        duration_unit_hour: 'h',
        duration_unit_minute: 'm',
        plan_capacity_planned: 'Planned :amount',
        plan_capacity_meetings: 'Meetings :amount',
        plan_capacity_free: 'Free before :until ~:amount',
        plan_capacity_free_window: 'Free ~:amount of :from–:until',
        plan_capacity_over: 'More is set aside than this day holds.',
        workspace_lens_narrowed: 'Showing :name only.',
        workspace_lens_clear: 'Show every workspace',
        run_stop: 'Stop',
        run_discard: 'Discard',
        // ⚠️ NO `agenda_zoom`/`agenda_zoom_in`/`agenda_zoom_out`/
        // `run_presence_label` HERE — fix batch C's own finding C1. All
        // four are root-group keys `PijuT` cannot reach in production
        // (`web/t.ts:24` returns the key on a miss); a prior draft of this
        // stub invented them anyway, which is exactly why the bug shipped
        // green. `PlanHeadHost` must read every one of them off
        // `props.agendaWords` instead — see `baseProps()`'s own
        // `agendaWords` and the `agendaWords wiring (C1)` tests below.
      };
      let text = source[key] ?? key;

      for (const [name, value] of Object.entries(params ?? {})) {
        text = text.replace(`:${name}`, String(value));
      }

      return text;
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
    delete (window as unknown as { PijuT?: unknown }).PijuT;
    // `planLensClearHref()` reads `window.location.search` since fix batch
    // C's own C6 — reset it so one test's address never leaks into another.
    window.history.pushState({}, '', '/');
    regionStub.clock = '24h';
  });

  it('reads the capacity line\'s "Free before" through the reader\'s own clock — plan D9/D10, `reader.region.clock`', () => {
    regionStub.clock = '12h';

    render(<PlanHeadHost {...baseProps()} />);

    expect(screen.getByTestId('plan-head-host-capacity-free').textContent).toContain('Free before 6:00 PM ~2h');
  });

  it('composes the capacity line from raw minutes via t(), matching plan_capacity_* + duration_unit_*', () => {
    render(<PlanHeadHost {...baseProps()} />);

    expect(screen.getByTestId('plan-head-host-capacity-planned').textContent).toContain('Planned 1h 30m');
    expect(screen.getByTestId('plan-head-host-capacity-meetings').textContent).toContain('Meetings 1h');
    expect(screen.getByTestId('plan-head-host-capacity-free').textContent).toContain('Free before 18:00 ~2h');
  });

  it('builds real prev/next/jump hrefs off shownDay and lensQuery', () => {
    render(<PlanHeadHost {...baseProps({ isToday: false, lensQuery: { workspace: 7 } })} />);

    expect(screen.getByTestId('plan-head-host-stepper-prev').getAttribute('href')).toBe('/plan?day=2026-09-14&workspace=7');
    expect(screen.getByTestId('plan-head-host-stepper-next').getAttribute('href')).toBe('/plan?day=2026-09-16&workspace=7');
    expect(screen.getByTestId('plan-head-host-stepper-today').getAttribute('href')).toBe('/plan?workspace=7');
  });

  it('draws seven week pills, one per day, hrefs built from each pill\'s own day', () => {
    render(<PlanHeadHost {...baseProps()} />);

    expect(screen.getByTestId('plan-head-host-week-pill-2026-09-14').getAttribute('href')).toBe('/plan?day=2026-09-14');
    expect(screen.getByTestId('plan-head-host-week-pill-2026-09-20').getAttribute('href')).toBe('/plan?day=2026-09-20');
  });

  /**
   * ⚠️ THE ONLY TEST THAT PROVES THE WEEK STRIP ACTUALLY STRETCHES — see
   * `WEEK_PILL_STRETCH_STYLE`'s own docblock just above `renderLink` in
   * `PlanHeadHost.tsx`, and `PlanWeekStrip.tsx`'s own top docblock on why
   * the growth cannot live in that (Tier A) file at all. `PlanWeekStrip
   * .test.tsx`'s own style assertions read `.style.flexGrow` off ITS OWN
   * `renderLink` fixture (a hand-written style object that fixture invented
   * for itself), never off this host's real one — that suite would stay
   * green if `WEEK_PILL_STRETCH_STYLE` here were deleted outright, or if
   * `style={options?.stretch === true ? WEEK_PILL_STRETCH_STYLE :
   * undefined}` on the real `renderLink` below were dropped. This test
   * reads the real `Link` (mocked above as a plain anchor that forwards
   * `style` unmodified) and is the one place a regression there can be
   * caught.
   *
   * `flexBasis`/`minWidth`/`maxWidth` (352 = 22rem) are `.tasks-plan-week`'s
   * own `grid-auto-columns: minmax(0, 22rem)` (`app.css:13804`), reproduced
   * with flex because the anchor is a real `<a>`, not something Tier A can
   * style. `display: flex`/`flexDirection: column` are asserted too because
   * `PlanWeekStrip.tsx`'s own `styles.pill` comment says it relies on being
   * the anchor's one flex child, stretched to 100% by the anchor's own
   * (column-default) `align-items: stretch` — a comment this test would
   * have no way to hold true if it didn't also require the anchor to be a
   * flex container in the column direction.
   *
   * FALSIFIED — see this suite's report: with the `style={…}` line on the
   * real `renderLink` deleted, this test goes red (`toBe('1')` reads
   * `undefined`) while every other test in this file and in
   * `PlanWeekStrip.test.tsx` stays green, which is the exact gap this test
   * closes.
   */
  it('gives every week pill anchor the real growth style — flexGrow, flexBasis, minWidth, the 22rem cap, and the column flex the pill inside it relies on', () => {
    render(<PlanHeadHost {...baseProps()} />);

    const anchor = screen.getByTestId('plan-head-host-week-pill-2026-09-14');

    expect(anchor.style.display).toBe('flex');
    expect(anchor.style.flexDirection).toBe('column');
    expect(anchor.style.flexGrow).toBe('1');
    expect(anchor.style.flexBasis).toBe('0px');
    expect(anchor.style.minWidth).toBe('0px');
    expect(anchor.style.maxWidth).toBe('352px');
  });

  it('draws no lens note when workspaceLens is null, and a composed one when narrowed', () => {
    const { rerender } = render(<PlanHeadHost {...baseProps({ workspaceLens: null })} />);

    expect(screen.queryByTestId('plan-head-host-lens-note')).toBeNull();

    rerender(<PlanHeadHost {...baseProps({ workspaceLens: 7, workspaces: { 7: 'Marketing' } })} />);

    expect(screen.getByTestId('plan-head-host-lens-note').textContent).toContain('Showing Marketing only.');
  });

  it('clears the lens via router.visit to the URL\'s own params plus workspace=all — fix batch C\'s own C6', () => {
    // `planLensClearHref()` no longer takes `shownDay` — it reads the
    // ADDRESS BAR, matching `workspace-lens.blade.php`'s own `$lensClear`.
    // The address a real load of this page left behind is exactly this.
    window.history.pushState({}, '', '/plan?day=2026-09-15');

    render(<PlanHeadHost {...baseProps({ workspaceLens: 7, workspaces: { 7: 'Marketing' } })} />);

    fireEvent.click(screen.getByTestId('lens-note-clear'));

    expect(routerVisit).toHaveBeenCalledWith('/plan?day=2026-09-15&workspace=all');
  });

  it('opens "Plan with AI" through the seam on a press', () => {
    render(<PlanHeadHost {...baseProps()} />);

    fireEvent.click(screen.getByTestId('plan-head-host-tools-ai'));

    expect(planWithAiOpen).toHaveBeenCalledTimes(1);
  });

  it('opens the day-close drawer with the day on screen, never read off a canvas', () => {
    render(<PlanHeadHost {...baseProps({ shownDay: '2026-09-15', isToday: true })} />);

    fireEvent.click(screen.getByTestId('plan-head-host-tools-close-day'));

    expect(openPlanClose).toHaveBeenCalledWith('2026-09-15');
  });

  it('opens the week-close drawer with the bookend\'s own lastMonday for "Close last week"', () => {
    render(
      <PlanHeadHost
        {...baseProps({
          shownDay: '2026-09-15',
          bookend: {
            monday: '2026-09-14',
            openOffered: false,
            openNudge: false,
            closeOffered: false,
            closeNudge: false,
            lastMonday: '2026-09-07',
            lastOffered: true,
            lastNudge: true,
          },
        })}
      />
    );

    fireEvent.click(screen.getByTestId('plan-head-host-tools-more'));
    fireEvent.click(screen.getByTestId('plan-head-host-tools-week-close-last'));

    expect(openPlanWeekClose).toHaveBeenCalledWith('2026-09-15', '2026-09-07');
  });

  it('clears the "This week" nudge on tasks:plan-week-intentions-saved, with no round trip', () => {
    render(
      <PlanHeadHost
        {...baseProps({
          bookend: {
            monday: '2026-09-14',
            openOffered: true,
            openNudge: true,
            closeOffered: false,
            closeNudge: false,
            lastMonday: null,
            lastOffered: false,
            lastNudge: false,
          },
        })}
      />
    );

    fireEvent.click(screen.getByTestId('plan-head-host-tools-more'));
    expect(screen.getByText('Nothing written down for this week yet.')).not.toBeNull();

    act(() => {
      document.dispatchEvent(new CustomEvent('tasks:plan-week-intentions-saved'));
    });

    expect(screen.queryByText('Nothing written down for this week yet.')).toBeNull();
  });

  it('never re-adds the nudge client-side once cleared, matching clearOpenNudge()\'s one-way rule — but a fresh week (a new bookend.monday) resets the override', () => {
    const { rerender } = render(
      <PlanHeadHost
        {...baseProps({
          bookend: {
            monday: '2026-09-14',
            openOffered: true,
            openNudge: true,
            closeOffered: false,
            closeNudge: false,
            lastMonday: null,
            lastOffered: false,
            lastNudge: false,
          },
        })}
      />
    );

    act(() => {
      document.dispatchEvent(new CustomEvent('tasks:plan-week-intentions-saved'));
    });

    rerender(
      <PlanHeadHost
        {...baseProps({
          bookend: {
            monday: '2026-09-21',
            openOffered: true,
            openNudge: true,
            closeOffered: false,
            closeNudge: false,
            lastMonday: null,
            lastOffered: false,
            lastNudge: false,
          },
        })}
      />
    );

    fireEvent.click(screen.getByTestId('plan-head-host-tools-more'));
    expect(screen.getByText('Nothing written down for this week yet.')).not.toBeNull();
  });

  // ⚠️ FIX BATCH E — `openRun`/`runLabels` MOVED TO `screens/App/Plan.tsx`.
  // This host used to mount its own `RunHost`, map the wire itself
  // (`mapOpenRun()`) and compose `runLabels` off `agendaWords.runPresence`;
  // all three now live on `Plan.tsx` (the ONE `RunHost` for the whole
  // page — see that file's own top docblock), and this host does nothing
  // but drop `props.runParts.presence` exactly where the Blade drew the
  // line. The tests below build `runParts.presence` from the REAL
  // `RunPresence` component (`runPartsWithPresence()`, this file's own
  // helper) so they still exercise genuine DOM/accessibility output — but
  // the C1 regression they used to guard (a hardcoded browser fetch of the run-presence
  // label')` instead of `agendaWords.runPresence`) now lives where that
  // composition happens, asserted end-to-end with the real `RunHost` in
  // `PlanRunSync.test.tsx`.
  it('draws nothing for the run presence line when `runParts.presence` is null — RunPresence.tsx returns null, not a hidden wrapper', () => {
    render(<PlanHeadHost {...baseProps({ runParts: runPartsStub() })} />);

    expect(screen.queryByRole('group', { name: 'The clock you have running (prop)' })).toBeNull();
  });

  it('drops `props.runParts.presence` verbatim, in the chrome, between the head and the week strip', () => {
    const openRun: OpenRun = {
      taskId: 42,
      startedAt: '2026-09-15T09:00:00Z',
      elapsedSeconds: 600,
      title: 'Draft the proposal',
      elapsedSaid: '10m',
      canStop: true,
      canDiscard: true,
      unattended: false,
      proposedMinutes: 10,
      paused: false,
    };

    render(
      <PlanHeadHost
        {...baseProps({
          runParts: runPartsWithPresence(openRun, {
            runStop: 'Stop',
            runDiscard: 'Discard',
            runPresence: 'The clock you have running (prop)',
            runPause: 'Pause',
            runResume: 'Resume',
          }),
        })}
      />
    );

    expect(screen.getByText('Draft the proposal')).not.toBeNull();
    expect(screen.getByRole('group', { name: 'The clock you have running (prop)' })).not.toBeNull();
  });

  // Fix batch C — finding C1: `agenda_zoom`/`agenda_zoom_in`/
  // `agenda_zoom_out` are root-group keys `PijuT` cannot reach; this host
  // used to read them through `t()` anyway, which rendered the literal key
  // in every locale. `run_presence_label`'s own half of C1 moved to
  // `screens/App/Plan.tsx` with the rest of `runLabels` — see this file's
  // own note just above.
  describe('agendaWords wiring (C1)', () => {
    it('reads the zoom group\'s own accessible name and its two buttons\' labels off agendaWords, never t(\'agenda_zoom*\')', () => {
      render(<PlanHeadHost {...baseProps()} />);

      expect(screen.getByRole('group', { name: 'Hour height (prop)' })).not.toBeNull();
      expect(screen.getByTestId('plan-head-host-tools-zoom-in').getAttribute('data-tip')).toBe('Taller hours (prop)');
      expect(screen.getByTestId('plan-head-host-tools-zoom-out').getAttribute('data-tip')).toBe('Shorter hours (prop)');
    });

    // ⚠️ PROVING THE FIX FAILS WITHOUT IT — revert `props.agendaWords.
    // agendaZoom`/`.agendaZoomIn`/`.agendaZoomOut` back to browser fetches of
    // those three root-group keys in `PlanHeadHost.tsx` and
    // re-run this file: the fake `PijuT` above (deliberately stripped of
    // those keys — see its own comment) makes every one of them return its
    // own key literally, so `screen.getByRole('group', { name: 'Hour height
    // (prop)' })` throws "Unable to find role" and the test above goes red.
    // Restored afterwards — confirmed passing again.
  });

  // Fix batch C — finding C2: `plan.blade.php:760-775` draws a
  // `<button aria-haspopup="dialog">` carrying the week's own sentence
  // directly under the chrome, and the flip dropped it. `weekLine: null`
  // (the default in `baseProps()`) must draw no button at all — the same
  // `@if ($bookend['line'] !== null)` Blade keeps.
  describe('weekLine — "What this week is for" (C2)', () => {
    it('draws no button when weekLine is null', () => {
      render(<PlanHeadHost {...baseProps({ weekLine: null })} />);

      expect(screen.queryByTestId('plan-head-host-week-line')).toBeNull();
    });

    it('draws a real button carrying the finished sentence, aria-haspopup="dialog", with label as a HIDDEN PREFIX rather than an aria-label', () => {
      render(
        <PlanHeadHost
          {...baseProps({
            weekLine: { label: 'What this week is for', said: 'Ship the launch email · and 2 more' },
          })}
        />
      );

      const button = screen.getByTestId('plan-head-host-week-line');

      expect(button.tagName).toBe('BUTTON');
      expect(button.getAttribute('aria-haspopup')).toBe('dialog');
      // ⚠️ NOT an `aria-label` — an `aria-label` would REPLACE the
      // accessible name and `said` would never be announced (this file's
      // own top docblock on `weekLine`). The accessible name is therefore
      // BOTH strings concatenated, which `getByRole('button', { name })`
      // computes the same way a screen reader does.
      expect(button.hasAttribute('aria-label')).toBe(false);
      expect(button.textContent).toContain('What this week is for');
      expect(button.textContent).toContain('Ship the launch email · and 2 more');
    });

    it('opens the SAME store the ⋯ menu\'s "What this week is for" row does, with the day on screen', () => {
      render(
        <PlanHeadHost
          {...baseProps({
            shownDay: '2026-09-15',
            weekLine: { label: 'What this week is for', said: 'Ship the launch email' },
          })}
        />
      );

      fireEvent.click(screen.getByTestId('plan-head-host-week-line'));

      expect(openPlanWeekOpen).toHaveBeenCalledWith('2026-09-15');
    });

    // ⚠️ PROVING THE FIX FAILS WITHOUT IT — remove the `{props.weekLine !==
    // null && (…)}` block from `PlanHeadHost.tsx`'s return (or leave it but
    // never declare `weekLine` on `PlanHeadHostProps`, the pre-fix state)
    // and re-run this file: the first test above still passes (there is
    // nothing to find either way), but the second and third throw "Unable
    // to find an element by [data-testid=\"plan-head-host-week-line\"]" —
    // both go red. Restored afterwards — confirmed passing again.
  });

  // 13e — item 2: `WEEK_KEY` fold. `planner.js:75-105`, read in full: per
  // browser not per account, both answers kept (not only the interesting
  // one), read/write wrapped in try/catch, and "ONLY THE OPENING CASE IS
  // APPLIED AT LOAD" (`planner.js:153-155`) because the server already draws
  // the strip folded.
  describe('the "Full week" fold — WEEK_KEY', () => {
    const KEY = 'app.plan.week';

    beforeEach(() => {
      window.localStorage.clear();
    });

    afterEach(() => {
      vi.restoreAllMocks();
      window.localStorage.clear();
    });

    function openMore(): void {
      fireEvent.click(screen.getByTestId('plan-head-host-tools-more'));
    }

    it('defaults closed when nothing is stored, matching the server-drawn fold', () => {
      render(<PlanHeadHost {...baseProps()} />);
      openMore();

      expect(screen.getByTestId('plan-head-host-tools-week-toggle').getAttribute('aria-checked')).toBe('false');
      // 2026-09-14 is the one past, not-shown day in `baseProps()`'s own week fixture.
      expect(screen.getByTestId('plan-head-host-week-pill-2026-09-14').hasAttribute('hidden')).toBe(true);
    });

    it('opens at mount when the browser already said \'full\' — the load-time read, not merely a later toggle', () => {
      window.localStorage.setItem(KEY, 'full');

      render(<PlanHeadHost {...baseProps()} />);
      openMore();

      expect(screen.getByTestId('plan-head-host-tools-week-toggle').getAttribute('aria-checked')).toBe('true');
      expect(screen.getByTestId('plan-head-host-week-pill-2026-09-14').hasAttribute('hidden')).toBe(false);
    });

    it('stays closed at mount when the browser said \'ahead\' — the same no-op as nothing stored', () => {
      window.localStorage.setItem(KEY, 'ahead');

      render(<PlanHeadHost {...baseProps()} />);
      openMore();

      expect(screen.getByTestId('plan-head-host-tools-week-toggle').getAttribute('aria-checked')).toBe('false');
      expect(screen.getByTestId('plan-head-host-week-pill-2026-09-14').hasAttribute('hidden')).toBe(true);
    });

    it('a press remembers BOTH answers by name, under app.plan.week, and un-hides the past pill with no round trip', () => {
      render(<PlanHeadHost {...baseProps()} />);
      openMore();

      const toggle = screen.getByTestId('plan-head-host-tools-week-toggle');

      fireEvent.click(toggle);
      expect(window.localStorage.getItem(KEY)).toBe('full');
      expect(toggle.getAttribute('aria-checked')).toBe('true');
      expect(screen.getByTestId('plan-head-host-week-pill-2026-09-14').hasAttribute('hidden')).toBe(false);

      fireEvent.click(toggle);
      expect(window.localStorage.getItem(KEY)).toBe('ahead');
      expect(toggle.getAttribute('aria-checked')).toBe('false');
      expect(screen.getByTestId('plan-head-host-week-pill-2026-09-14').hasAttribute('hidden')).toBe(true);
    });

    it('renders at its default rather than not at all when localStorage.getItem throws — Safari private mode', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked');
      });

      render(<PlanHeadHost {...baseProps()} />);
      openMore();

      expect(screen.getByTestId('plan-head-host-tools-week-toggle').getAttribute('aria-checked')).toBe('false');
      expect(screen.getByTestId('plan-head-host-week-pill-2026-09-14').hasAttribute('hidden')).toBe(true);
    });

    it('still applies for this page even when localStorage.setItem throws — the press still toggles the strip', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });

      render(<PlanHeadHost {...baseProps()} />);
      openMore();

      const toggle = screen.getByTestId('plan-head-host-tools-week-toggle');

      fireEvent.click(toggle);

      expect(toggle.getAttribute('aria-checked')).toBe('true');
      expect(screen.getByTestId('plan-head-host-week-pill-2026-09-14').hasAttribute('hidden')).toBe(false);
    });
  });

  // Defect B — `PlanHead.tsx`'s own `raised` prop, threaded off `openPanel`
  // (this host's own mutually-exclusive jump/more state). Reproduced with a
  // screenshot: either popover's lower half painted invisible, cut where
  // the head row ends — see `PlanHead.tsx`'s own top docblock's `raised`
  // paragraph and `MineBoardColumn.tsx`'s identical `raised`/`headRaised`
  // precedent this follows.
  describe('raising the head while a popover is open (Defect B)', () => {
    it('does not raise the head before either popover opens', () => {
      render(<PlanHeadHost {...baseProps()} />);

      expect(getComputedStyle(screen.getByTestId('plan-head-host-head')).zIndex).not.toBe('1');
    });

    it('raises the head while the ⋯ panel is open, and drops it again once closed', () => {
      render(<PlanHeadHost {...baseProps()} />);

      fireEvent.click(screen.getByTestId('plan-head-host-tools-more'));
      expect(getComputedStyle(screen.getByTestId('plan-head-host-head')).zIndex).toBe('1');

      fireEvent.click(screen.getByTestId('plan-head-host-tools-more'));
      expect(getComputedStyle(screen.getByTestId('plan-head-host-head')).zIndex).not.toBe('1');
    });

    it('raises the head while the jump popover is open too — the same row parents both', () => {
      render(<PlanHeadHost {...baseProps()} />);

      fireEvent.click(screen.getByTestId('plan-head-host-stepper-day'));
      expect(getComputedStyle(screen.getByTestId('plan-head-host-head')).zIndex).toBe('1');
    });
  });

  /**
   * The band is what the page PINS, and the flip drew it as an unclassed
   * `<div>` with the gap inlined. Everything else on this page's sticky
   * geometry hangs off these two lines: `.tasks-plan-chrome` is the rule that
   * pins the band and paints it opaque (app.css:14315-14362), and
   * `--tasks-plan-head-h` is the offset the backlog and the clock's all-day
   * row stand at. Without the class the head scrolled away while the backlog
   * beside it held still — the reader's own report — and without the property
   * both stood at an `8.5rem` fallback that measured 13px wrong on an
   * ordinary plate.
   */
  describe('the sticky chrome band', () => {
    it('gives the band the class the stylesheet pins, and the marker the band has always carried', () => {
      render(<PlanHeadHost {...baseProps()} />);

      const band = screen.getByTestId('plan-head-host-chrome');

      expect(band.classList.contains('tasks-plan-chrome')).toBe(true);
      expect(band.hasAttribute('data-plan-chrome')).toBe(true);
    });

    it('writes no inline layout of its own, so the stylesheet owns the band at every width', () => {
      render(<PlanHeadHost {...baseProps()} />);

      // ⚠️ AN INLINE STYLE BEATS A MEDIA QUERY, which is why this is asserted
      // rather than left to review: the `display`/`flex-direction`/`gap` this
      // band used to inline are the class's own (app.css:13430-13434), and
      // re-stating them here would also state them at widths where the
      // stylesheet says something else.
      expect(screen.getByTestId('plan-head-host-chrome').getAttribute('style')).toBeNull();
    });

    it('publishes the band\'s measured height as `--tasks-plan-head-h`', () => {
      const measured = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockReturnValue({ height: 152.6, width: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) });

      try {
        render(<PlanHeadHost {...baseProps()} />);

        // Rounded to nearest, erring INTO the band — `planner.js`'s own rule,
        // carried over in `usePlanHeadHeight.ts`: rounding up would leave a
        // hairline of clock between the band and what stands under it.
        expect(document.body.style.getPropertyValue('--tasks-plan-head-h')).toBe('153px');
      } finally {
        measured.mockRestore();
      }
    });
  });
});

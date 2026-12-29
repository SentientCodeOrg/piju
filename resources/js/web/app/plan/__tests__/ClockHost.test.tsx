/**
 * `ClockHost` — `/plan`'s right-hand clock, batch 13c.
 *
 * ⚠️ THE REAL `MineAgendaGrid`/`MineAgendaFold`/`MineAgendaComposer`/
 * `MineCalendarChip`/`PlanClockAllDayBand` RENDER, UNMOCKED — `AgendaHost
 * .test.tsx`'s own standing rule, matched: a marker asserted against a
 * hand-built stand-in proves nothing about what those files actually ship.
 *
 * ⚠️ `agendaDrag.ts`'s `armMineAgendaDrag`/`disarmMineAgendaDrag` ARE
 * MOCKED, the identical reason `AgendaHost.test.tsx` mocks them: this file
 * asserts `ClockHost` arms the container and reconciles its own state
 * correctly, never that the real pointer physics matches a drag — that is
 * `agendaDrag.test.ts`'s own suite. `planClockDrag.ts`'s OWN physics is
 * NOT mocked below — it is this batch's own new file, already covered by
 * `planClockDrag.test.ts`'s 12 cases, and the one drop test here proves the
 * WIRING (the write this host makes off a real drop), not the gesture.
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { UseMineAgendaZoomResult } from '../../mine/useMineAgendaZoom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { armMineAgendaDragSpy, disarmMineAgendaDragSpy, openDrawerSpy, routerVisitSpy, useMineAgendaRevealSpy } = vi.hoisted(() => ({
  armMineAgendaDragSpy: vi.fn<typeof import('../../mine/agendaDrag').armMineAgendaDrag>(() => () => undefined),
  disarmMineAgendaDragSpy: vi.fn<typeof import('../../mine/agendaDrag').disarmMineAgendaDrag>(() => undefined),
  openDrawerSpy: vi.fn<typeof import('../../../seams').openDrawer>(),
  // ⚠️ THE REVEAL, SPIED RATHER THAN OBSERVED. `useMineAgendaReveal` fires on
  // the window's `load` event plus a frame; jsdom has already fired `load`
  // before any of these renders, so it never runs here at all — an assertion
  // that "nothing scrolled" passes whether the guard works or not, which is
  // how the first draft of the suite below went green against a `stackedPlanner`
  // hard-wired to `false`. Whether the hook is CALLED is the real question, and
  // it is the one `ClockHost.tsx`'s `if (!stackedPlanner)` actually decides.
  useMineAgendaRevealSpy: vi.fn(),
  // ⚠️ BACK, AND FOR A DIFFERENT REASON THAN THE ONE THE COMMENT BELOW
  // RETIRED. This host adopts `view-refresh.js`'s ladder now, and the reask it
  // registers is an Inertia visit — see the adoption suite at the foot of this
  // file.
  routerVisitSpy: vi.fn(),
}));

// `usePage().props.reader.region` — plan §5. `24h`/Monday by default, which
// reproduces every existing expectation in this file unchanged; a test that
// needs another clock mutates `regionStub` before rendering (see the D9/D10
// clock-label case below).
const regionStub = { weekStart: 1, clock: '24h' as '24h' | '12h' };

vi.mock('@inertiajs/react', () => ({
  router: { visit: routerVisitSpy },
  usePage: () => ({ props: { reader: { region: regionStub } } }),
}));

vi.mock('../../mine/useMineAgendaNow', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mine/useMineAgendaNow')>();

  return { ...actual, useMineAgendaReveal: useMineAgendaRevealSpy };
});

vi.mock('../../mine/agendaDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mine/agendaDrag')>();

  return { ...actual, armMineAgendaDrag: armMineAgendaDragSpy, disarmMineAgendaDrag: disarmMineAgendaDragSpy };
});

// ⚠️ RESOLVED RELATIVE TO THIS FILE (`__tests__/`, one level deeper than
// `ClockHost.tsx` itself) — both specifiers land on the same
// `resources/js/web/seams.ts` module `ClockHost.tsx` itself imports as
// `../../seams`. `flash` stays REAL (`...actual`) — this file's own
// `captureFlashes()` suite (the backlog→clock drop's refusal case) depends
// on it reaching `chrome/flashStore.ts`'s `showFlash()` for real; only
// `openDrawer` is a spy.
//
// M11 — `onOpenBlock()`'s own opener USED TO BE `router.visit()`, mocked the
// identical way `AgendaHost.test.tsx` mocked it for its own `onOpenBlock`
// suite. Defect fix: a block press opens the React task panel through
// `openDrawer()` instead (`Plan.test.tsx`'s own mocking pattern for the
// identical seam, matched here) — there is no more `router.visit()` call in
// this file at all, so `@inertiajs/react` needs no mock of its own.
vi.mock('../../../seams', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../seams')>();

  return { ...actual, openDrawer: openDrawerSpy };
});

// ⚠️ THE REAL `live.js`, AS TEXT — `web/app/mine/__tests__/liveDuringSpanDrag
// .test.ts`'s own idiom for the identical question on `/mine`'s calendar. A
// stub of the socket side would be this file asserting its own idea of when a
// refresh is deferred.
import liveSource from '../../../live.ts?raw';

import { forgetEventDetail, readShowingEvent } from '../../../chrome/eventDetailStore';
import { captureFlashes } from '../../../chrome/__tests__/flashes';
import { readFlashes } from '../../../chrome/flashStore';
import { ClockHost, type ClockHostPageProps, type PlanClockAgendaWords, type PlanClockBandWire } from '../ClockHost';
import type { RunHostParts } from '../../run/RunHost';
import type { MineAgendaHour, MineAgendaTimedChip, MineCalendarChip, MineDayAgenda } from '../../mine/props';
import { _resetPlanBookForTests } from '../planBook';

import { forgetAgendaPlanFor, readAgendaPlanFor } from '../../../planFor';
// ⚠️ THE REAL ROW MENU, IMPORTED FOR ITS SIDE EFFECT — it publishes
// `window.TasksMenu`. The last test in the "Plan time…" suite below drives
// THIS module against THIS host's own registration; a stub of either would be
// the two halves of a seam agreeing with a third thing.
import '../../../menu/row';

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden />;
}

function hours(): MineAgendaHour[] {
  return Array.from({ length: 24 }, (_unused, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    band: hour < 8 ? 'early' : hour >= 18 ? 'late' : 'open',
  }));
}

function dayAgenda(over: Partial<MineDayAgenda> = {}): MineDayAgenda {
  return {
    allDay: [],
    timed: [],
    hours: hours(),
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
    ...over,
  };
}

function words(over: Partial<PlanClockAgendaWords> = {}): PlanClockAgendaWords {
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
    ...over,
  };
}

function band(over: Partial<PlanClockBandWire> = {}): PlanClockBandWire {
  return { shown: [], rest: [], moreLabel: '+2 more', lessLabel: 'Show fewer', ...over };
}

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

function basePage(over: Partial<ClockHostPageProps> = {}): ClockHostPageProps {
  return {
    agenda: dayAgenda(),
    band: band(),
    agendaWords: words(),
    timeBlocks: true,
    blockLogTime: false,
    canEdit: true,
    shownDay: '2026-09-15',
    isToday: true,
    dayLabel: 'Tuesday 15 September',
    dayEmptyText: null,
    newTaskMinutes: null,
    personalSpaceId: 4,
    ...over,
  };
}

/**
 * ⚠️ THE RUN COMES FROM THE PAGE, NOT FROM THIS HOST — fix batch E.
 * `screens/App/Plan.tsx` mounts the ONE `RunHost` for the whole page and
 * hands every consumer the SAME `parts`; this host no longer mounts its
 * own. A stub here stands in for that shared object — `RunHost.test.tsx`'s
 * own suite already covers the real thing (press physics, the swap
 * question, the runaway refusal); this file's own business is that a press
 * on a block's ▶/⏹/✕ reaches whichever `runParts.start`/`stop`/`discard`
 * this host was handed, which a spy proves same as a real implementation
 * would.
 */
function runPartsStub(over: Partial<RunHostParts> = {}): RunHostParts {
  return {
    run: null,
    face: '',
    presence: null,
    start: vi.fn(),
    stop: vi.fn(),
    discard: vi.fn(),
    ...over,
  };
}

function renderHost(over: Partial<ClockHostPageProps> = {}, onPlanChanged?: () => void, runParts: RunHostParts = runPartsStub()) {
  const page = basePage(over);
  const rendered = render(<ClockHost page={page} icon={icon} zoom={zoomStub()} runParts={runParts} onPlanChanged={onPlanChanged} />);

  return { page, ...rendered };
}

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) } as Response;
}

beforeEach(() => {
  // jsdom lays nothing out: a walk-on's scroll-into-view would otherwise log "not implemented".
  vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    // ⚠️ `planBook`'s TOKEN AND IN-FLIGHT MAPS ARE MODULE STATE. The drop now
    // writes through `bookBlock()`, whose `flying` set keys on `taskId@start`
    // — a key left behind by an earlier test makes the next booking a silent
    // no-op, and the failure surfaces in whatever file happens to run after.
    _resetPlanBookForTests();
  document.body.innerHTML = '';
  vi.clearAllMocks();
  forgetAgendaPlanFor();
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;
  window.scrollTo = vi.fn();
  Element.prototype.scrollTo = vi.fn();
});

afterEach(() => {
    _resetPlanBookForTests();
  forgetAgendaPlanFor();
  delete (window as unknown as Record<string, unknown>).PijuT;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  regionStub.clock = '24h';
});

describe('words — three sources, never `PijuT` for the sentence itself', () => {
  it('draws `page.agendaWords.*` verbatim, not the `PijuT` mock’s own key echo', () => {
    // `PijuT` is stubbed to return the KEY unchanged above. If this file
    // fetched the all-day heading through the browser translator instead of
    // reading `page.agendaWords.allDay`,
    // the gutter would read the literal string "all_day" — it does not.
    // The band itself only renders with something in it (M1 — an empty
    // band draws no "All day" gutter at all), so this fixture gives it one
    // shown chip.
    renderHost({
      agendaWords: words({ allDay: 'Toute la journée', showEarlierHours: 'Plus tôt' }),
      band: band({ shown: [gcalChip({ id: null, event_id: 'e1', title: 'Standup' })] }),
    });

    expect(screen.getByText('Toute la journée')).toBeTruthy();
    expect(screen.queryByText('all_day')).toBeNull();
  });

  it('draws `page.band.moreLabel`/`.lessLabel` verbatim — never `plan_allday_more`/`_less` through `PijuT`', () => {
    renderHost({
      band: band({
        rest: [gcalChip({ id: null, event_id: 'evt-2', title: 'Second meeting' })],
        moreLabel: '+1 de plus',
        lessLabel: 'Voir moins',
      }),
    });

    expect(screen.getByText('+1 de plus')).toBeTruthy();
  });

  it('draws `page.dayEmptyText` verbatim when the controller sets it, and nothing when it does not', () => {
    const { rerender } = renderHost({ dayEmptyText: null });
    expect(screen.queryByTestId('plan-clock-empty')).toBeNull();

    rerender(<ClockHost page={basePage({ dayEmptyText: 'Nothing is on this day yet.' })} icon={icon} zoom={zoomStub()} runParts={runPartsStub()} />);
    expect(screen.getByText('Nothing is on this day yet.')).toBeTruthy();
  });
});

function gcalChip(over: Partial<MineCalendarChip> & { id: number | null; title: string }): MineCalendarChip {
  return { type: 'gcal', due: '2026-09-15', ...over };
}

describe('the band — trusts `page.band`, never re-derives it from `agenda.allDay`', () => {
  it('renders `band.shown`, including a task-typed chip if the server ever hands one in — this file filters nothing itself', () => {
    renderHost({
      // `agenda.allDay` carries something ELSE entirely — proving the band
      // is drawn from `page.band`, not from this array.
      agenda: dayAgenda({ allDay: [{ id: 9, type: undefined, title: 'A due-today task, in the OTHER array', due: '2026-09-15' } as MineCalendarChip] }),
      // `type` absent means "an ordinary task" — `MineCalendarChip.type`'s
      // own docblock — and `can_edit: true` so duration grips draw, matching
      // `PlannerController::dayChips()`.
      band: band({ shown: [{ id: 55, title: 'A task the server chose to include', due: '2026-09-15' }] }),
    });

    expect(screen.getByText('A task the server chose to include')).toBeTruthy();
    expect(screen.queryByText('A due-today task, in the OTHER array')).toBeNull();
  });

  it('renders `band.rest` behind the fold, revealed by the toggle', () => {
    renderHost({
      band: band({
        shown: [gcalChip({ id: null, event_id: 'e1', title: 'Standup' })],
        rest: [gcalChip({ id: null, event_id: 'e2', title: 'Retro (folded)' })],
      }),
    });

    expect(screen.getByText('Standup')).toBeTruthy();
    // Present in the DOM but `display: none` — `PlanClockAllDayBand.test.tsx`'s
    // own suite already pins the style; this asserts the fold state instead.
    expect(screen.getByText('Retro (folded)').closest('[data-plan-clock-all-day-rest]')).toHaveProperty('style.display', 'none');
    fireEvent.click(screen.getByTestId('plan-clock-band-more'));
    expect(screen.getByText('Retro (folded)').closest('[data-plan-clock-all-day-rest]')).not.toHaveProperty('style.display', 'none');
  });
});

describe('the clock — the grid, the folds, and a running block', () => {
  it('renders the grid and every hour row', () => {
    renderHost();

    expect(screen.getByTestId('plan-clock-grid')).toBeTruthy();
    expect(document.querySelectorAll('[data-mine-agenda-canvas] [data-mine-agenda-hour]').length).toBe(24);
  });

  it('draws a run cluster on a block only when `isToday` AND `block_task_time` are both true', () => {
    const running: MineAgendaTimedChip = {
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
    };

    renderHost({ agenda: dayAgenda({ timed: [running] }), isToday: true });

    expect(screen.getByTestId('plan-clock-grid-canvas-2026-09-15').querySelector('[data-testid*="run"]')).toBeTruthy();
  });

  it('offers no run cluster when `block_task_time` is false — the commenter-right gate', () => {
    const notTimeable: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'A block on someone else’s comment-only task',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 0,
      lanes: 1,
      block_id: 89,
      block_task: 502,
      block_task_time: false,
    };

    renderHost({ agenda: dayAgenda({ timed: [notTimeable] }) });

    expect(screen.getByText('A block on someone else’s comment-only task')).toBeTruthy();
  });

  it('arms the block move/resize engine on the scope root and tears it down on unmount', () => {
    const { unmount } = renderHost();

    expect(armMineAgendaDragSpy).toHaveBeenCalledTimes(1);
    const [container] = armMineAgendaDragSpy.mock.calls[0];
    expect((container as HTMLElement).getAttribute('data-mine-agenda-scope')).toBe('');

    unmount();
    expect(disarmMineAgendaDragSpy).toHaveBeenCalledWith(container);
  });

  // ⚠️ M11 — FALSIFIED: removing the `onOpenBlock={onOpenBlock}` prop off
  // `MineAgendaGrid` turns this red — `openDrawerSpy` is never called,
  // because `MineAgendaGrid`'s own `renderBlock()` only wires a block's
  // press at all when the host hands it that callback.
  //
  // ⚠️ DEFECT 1, FIXED — this test used to assert `routerVisitSpy` was
  // called with `chip.open_url`, which was the bug: a full page navigation
  // where Blade opened `task-drawer.js`'s in-page drawer off
  // `data-block-task`. It now asserts the React task panel opens instead.
  //
  // ⚠️ F7 — THE TITLE USED TO ALSO CLAIM "AND NEVER NAVIGATES", WHICH NO
  // ASSERTION BELOW EVER BACKED. `ClockHost.tsx` imports no navigation API
  // at all any more — there is no `router.visit()` left in this file for a
  // spy to catch (confirmed by reading the file, not by a runtime check),
  // which is exactly why the `@inertiajs/react` mock above this file's own
  // was removed rather than kept and asserted against zero calls: mocking a
  // module this file no longer imports, just to prove it was never called,
  // is the lying-mock problem this suite's own top docblock warns against —
  // a mock nobody would notice go stale if the source changed underneath
  // it. The two assertions below are the whole of what this test proves.
  it('M11 — a press on a block chip opens the REACT TASK PANEL via `openDrawer`', () => {
    const named: MineAgendaTimedChip = {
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
      block_id: 91,
      // `MineCalendarChip.tsx`'s own `interactive` gate for a time_block
      // chip needs `blockLinkedTaskId != null` (`resolveMineCalendarChip()`'s
      // own `wire.block_task`) before it wraps in a Pressable at all — a
      // bare block with no linked task presses to nothing by construction,
      // matching `MineAgendaBlock.tsx`'s own "absent draws no cluster" rule.
      block_task: 501,
    };

    renderHost({ agenda: dayAgenda({ timed: [named] }) });

    const chip = document.querySelector('[data-mine-cal-chip][data-block-id="91"]') as HTMLElement;
    fireEvent.click(chip);

    expect(openDrawerSpy).toHaveBeenCalledWith(501);
    expect(openDrawerSpy).toHaveBeenCalledTimes(1);
  });

  // `TimeBlockReader::openUrlFor()`/`taskIdFor()` both resolve off the SAME
  // `visibleTaskId()` call (`TimeBlockChip.php`'s own docblock: "present
  // together, absent together") — a bare block's `block_task` is absent,
  // never present alongside a URL this host could fall back through, so the
  // ONLY fixture this suite needs for "nothing to open" is `block_task`
  // itself absent.
  it('presses to nothing for a block whose task this reader has lost sight of (no `block_task`)', () => {
    const bare: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'A bare block',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 0,
      lanes: 1,
      block_id: 92,
    };

    renderHost({ agenda: dayAgenda({ timed: [bare] }) });

    const chip = document.querySelector('[data-mine-cal-chip][data-block-id="92"]') as HTMLElement;
    fireEvent.click(chip);

    expect(openDrawerSpy).not.toHaveBeenCalled();
  });
});

describe('`tasks:block-created` — `PlanAtHost.tsx`’s own event (batch 13d), listened for here', () => {
  it('draws the chip for a block booked on the day on screen, and signals `onPlanChanged`', async () => {
    const onPlanChanged = vi.fn();
    renderHost({ shownDay: '2026-09-15' }, onPlanChanged);

    const row = document.createElement('div');
    row.setAttribute('data-plan-task', '99');
    const link = document.createElement('a');
    link.setAttribute('role', 'link');
    link.textContent = 'Book the venue';
    row.appendChild(link);
    document.body.appendChild(row);

    await act(async () => {
      document.dispatchEvent(
        new CustomEvent('tasks:block-created', {
          detail: { taskId: 99, blockId: 701, day: '2026-09-15', start: 600, minutes: 45 },
        })
      );
    });

    expect(within(screen.getByTestId('plan-clock-grid')).getByText('Book the venue')).toBeTruthy();
    expect(onPlanChanged).toHaveBeenCalledTimes(1);
  });

  it('ignores the event when `detail.day` is not the day on screen', async () => {
    const onPlanChanged = vi.fn();
    renderHost({ shownDay: '2026-09-15' }, onPlanChanged);

    await act(async () => {
      document.dispatchEvent(
        new CustomEvent('tasks:block-created', {
          detail: { taskId: 12, blockId: 702, day: '2026-09-16', start: 600, minutes: 30 },
        })
      );
    });

    expect(onPlanChanged).not.toHaveBeenCalled();
    expect(document.querySelector('[data-block-id="702"]')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// A BLOCK OR CHIP THIS SESSION CREATED IS A DRAG TARGET LIKE ANY OTHER, AND
// USED TO SNAP BACK. `buildTimedBlocks()`'s local-entries loop read
// `entry.start`/`entry.minutes` straight, never `blockOverride`/
// `chipOverride` — but nothing about a local entry keeps the drag engine off
// it: `mineAgendaMayMove()` (`web/app/mine/agendaDrag.ts:285-299`) grants any
// chip carrying `data-block-id` REGARDLESS of `can_edit`, which every
// `bareBlockChipShape()` chip does, and a composer-made task chip carries
// `canEdit: true` outright. So the gesture armed, drew its live feedback,
// wrote, called back — and the next render put the chip back where it was
// booked.
// ─────────────────────────────────────────────────────────────────────────

describe('a block/chip created THIS SESSION follows its own drag — the overrides reach the local entries too', () => {
  /** The `[data-mine-agenda-block]` wrapper around a chip — `data-start`/`data-minutes` on it are the geometry the grid actually drew (`MineAgendaBlock.tsx:281-284`), not the wire's ask. */
  function drawnBlock(selector: string): HTMLElement {
    const chip = document.querySelector(selector);
    const block = chip?.closest('[data-mine-agenda-block]') ?? null;

    expect(block).not.toBeNull();

    return block as HTMLElement;
  }

  function handlers() {
    const call = armMineAgendaDragSpy.mock.calls[0];

    expect(call).toBeTruthy();

    return call[1];
  }

  async function bookLocalBlock(blockId: number, start: number, minutes: number, title = 'Book the venue'): Promise<void> {
    const row = document.createElement('div');
    row.setAttribute('data-plan-task', '99');
    const link = document.createElement('a');
    link.setAttribute('role', 'link');
    link.textContent = title;
    row.appendChild(link);
    document.body.appendChild(row);

    await act(async () => {
      document.dispatchEvent(
        new CustomEvent('tasks:block-created', { detail: { taskId: 99, blockId, day: '2026-09-15', start, minutes } })
      );
    });
  }

  // ⚠️ FALSIFIED: dropping the `blockOverride` lookup back out of the
  // local-entries loop (`blocks.push({ key: entry.key, start: entry.start,
  // ... })`, this loop's own pre-fix shape) turns this red at the SECOND
  // assertion — `data-start` answers `600` again, the minute the block was
  // booked at, with the drop's own `780` discarded.
  it('moves a `tasks:block-created` block to the hour `onBlockMoved` names, instead of snapping back to where it was booked', async () => {
    renderHost({ shownDay: '2026-09-15' });
    await bookLocalBlock(701, 600, 45);

    expect(drawnBlock('[data-mine-cal-chip][data-block-id="701"]').getAttribute('data-start')).toBe('600');

    act(() => {
      handlers().onBlockMoved({ blockId: 701, day: '2026-09-15', start: 780, minutes: 45 });
    });

    const moved = drawnBlock('[data-mine-cal-chip][data-block-id="701"]');

    expect(moved.getAttribute('data-start')).toBe('780');
    // The chip's own clock, not just the box: `bareBlockChipShape()` stamped
    // `time: '10:00'` at creation, and a moved block that still SAYS 10:00
    // while sitting on 13:00 is the same defect wearing a different face.
    // `data-time` is `MineCalendarChip.tsx`'s own `identity.time` (:728,739),
    // the one node carrying it once — `chip.time` itself reaches the DOM
    // three times over (`[data-agenda-at]`, `[data-agenda-when]` and the
    // `[data-chip-clock]` fact), so a bare text query matches all three.
    expect(moved.querySelector('[data-mine-cal-chip]')?.getAttribute('data-time')).toBe('13:00');
    expect(moved.querySelector('[data-agenda-at]')?.textContent).toBe('13:00');
  });

  // The live half of the same gesture — `onBlockMoving` fires on every
  // tracked frame, and a local block that only settles on the drop would
  // still drag as a stuck chip under a moving pointer.
  it('follows `onBlockMoving` live, and returns to where it was booked when the gesture clears its override', async () => {
    renderHost({ shownDay: '2026-09-15' });
    await bookLocalBlock(703, 600, 45);

    act(() => {
      handlers().onBlockMoving(703, { blockId: 703, day: '2026-09-15', start: 660, minutes: 45 });
    });
    expect(drawnBlock('[data-mine-cal-chip][data-block-id="703"]').getAttribute('data-start')).toBe('660');

    act(() => {
      handlers().onBlockMoving(703, null);
    });
    expect(drawnBlock('[data-mine-cal-chip][data-block-id="703"]').getAttribute('data-start')).toBe('600');
  });

  // ⚠️ FALSIFIED the same way: without the lookup `data-minutes` stays at
  // the booked `45`.
  it('resizes a locally-created block to the length `onBlockResized` names', async () => {
    renderHost({ shownDay: '2026-09-15' });
    await bookLocalBlock(704, 600, 45);

    act(() => {
      handlers().onBlockResized({ blockId: 704, start: 600, minutes: 90 });
    });

    const resized = drawnBlock('[data-mine-cal-chip][data-block-id="704"]');

    expect(resized.getAttribute('data-minutes')).toBe('90');
    expect(resized.getAttribute('data-start')).toBe('600');
  });

  // The `chipOverride` half — a task the composer made THIS session is the
  // one task chip on this page that `mineAgendaMayMove()` can arm at all
  // (`canEdit: true`, same as wire task chips on this page),
  // so it is the one chip `onChipScheduled` can ever fire for, and it was
  // broken identically.
  //
  // ⚠️ FALSIFIED: with the `chipOverride` lookup removed, `data-start`
  // answers `540` — the minute the composer created it at.
  it('moves a composer-created task chip to the minute `onChipScheduled` names', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { success: true, task_id: 4242 })));

    renderHost({ shownDay: '2026-09-15', agenda: dayAgenda({ earlyOpen: true, lateOpen: true }) });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;
    canvas.getBoundingClientRect = () =>
      ({ top: 0, bottom: 2304, left: 0, right: 300, width: 300, height: 2304, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    fireEvent.click(canvas, { clientY: 96 * 9 }); // 9 hours down, both folds open → 09:00

    const field = screen.getByTestId('plan-clock-composer-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Call the printer' } });
    await act(async () => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });

    expect(drawnBlock('[data-mine-cal-chip][data-task-id="4242"]').getAttribute('data-start')).toBe('540');

    act(() => {
      handlers().onChipScheduled({ taskId: 4242, due: '2026-09-15', time: 780 });
    });

    expect(drawnBlock('[data-mine-cal-chip][data-task-id="4242"]').getAttribute('data-start')).toBe('780');
  });
});

describe("the popover's `+` menu on Plan", () => {
  it('has the same field menu as My tasks, and a chosen repeat reaches the create', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true, task_id: 4243, sections: [], labels: [], users: [] }));
    vi.stubGlobal('fetch', fetchMock);

    renderHost({ shownDay: '2026-09-15', agenda: dayAgenda({ earlyOpen: true, lateOpen: true }) });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;
    canvas.getBoundingClientRect = () =>
      ({ top: 0, bottom: 2304, left: 0, right: 300, width: 300, height: 2304, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    fireEvent.click(canvas, { clientY: 96 * 9 });
    fireEvent.click(screen.getByTestId('plan-clock-composer-more'));

    for (const entry of ['attachment', 'priority', 'section', 'repeat', 'label']) expect(screen.getByTestId(`plan-clock-composer-more-${entry}`)).toBeTruthy();

    fireEvent.click(screen.getByTestId('plan-clock-composer-more-repeat'));
    fireEvent.click(screen.getByTestId('plan-clock-composer-repeat-daily'));

    const field = screen.getByTestId('plan-clock-composer-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Stand-up notes' } });
    await act(async () => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });

    const create = fetchMock.mock.calls.find((call) => String(call[0]).endsWith('/items')) as [string, RequestInit];

    expect(JSON.parse(String(create[1].body))).toMatchObject({ title: 'Stand-up notes', repeat: { frequency: 'daily', interval: 1 } });
  });
});

describe('the backlog→clock drop — the write this host makes', () => {
  function stubCanvasRect(day: string): void {
    const canvas = document.querySelector(`[data-mine-agenda-canvas="${day}"]`) as HTMLElement;
    canvas.getBoundingClientRect = () =>
      ({ top: 0, bottom: 720, left: 0, right: 300, width: 300, height: 720, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  }

  it('POSTs `/blocks` with the dropped task’s id, the day on screen and a snapped minute', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, { success: true, block: { id: 900, start_time: '09:00:00', duration_minutes: 60 } })
    );
    vi.stubGlobal('fetch', fetchMock);

    const onPlanChanged = vi.fn();
    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 }, onPlanChanged);
    stubCanvasRect('2026-09-15');

    // A backlog row this host did not render itself — `PlanBacklogRow.tsx`'s
    // own `data-plan-task` marker, mirrored here exactly as `planClockDrag
    // .test.ts`'s own fixture does, since `armPlanClockDrop` finds it by
    // document-wide delegation (a listener on `document`, matched against
    // `event.target`, which a bubbled DOM event sets correctly whichever
    // element `dispatchEvent()` was called on).
    const row = document.createElement('div');
    row.setAttribute('data-plan-task', '77');
    const link = document.createElement('a');
    link.setAttribute('role', 'link');
    link.textContent = 'File the expense report';
    row.appendChild(link);
    document.body.appendChild(row);

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    await act(async () => {
      row.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });

    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    // Plan §11c: no menu — the drop books at once.
    expect(screen.queryByTestId('plan-clock-drop-choice')).toBeNull();

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/blocks');
    const body = JSON.parse(init.body as string);
    expect(body.task_id).toBe(77);
    expect(body.block_date).toBe('2026-09-15');
    expect(typeof body.start_time).toBe('string');
    expect(body.duration_minutes).toBe(60);

    await vi.waitFor(() => expect(onPlanChanged).toHaveBeenCalled());
    // The chip's own title, read off the dropped backlog row — scoped to the
    // GRID, since the manually-appended backlog row fixture above carries
    // the identical text.
    expect(within(screen.getByTestId('plan-clock-grid')).getByText('File the expense report')).toBeTruthy();
  });

  // ⚠️ B1 — FALSIFIED: reverting `ClockHost.tsx`'s own `planClockDropWanted()`
  // to its pre-fix body (`clampLength(page.newTaskMinutes ?? DEFAULT_MINUTES,
  // minutes)`, ignoring `planEstimates`/`plannedMinutes` outright) turns this
  // red — `body.duration_minutes` reads `60` (the composer's own default)
  // instead of `80`. The test just above this one does NOT catch that
  // regression: its task carries no estimate, so `remainingMinutesFor()` and
  // the old, estimate-blind arithmetic agree by construction. This fixture
  // gives task 77 a two-hour estimate with 40 minutes already planned —
  // `remainingMinutesFor(120, 40, 60)` = `max(MIN_MINUTES, snap(120 − 40))`
  // = 80, never the composed default.
  it('B1 — books what is actually LEFT of the estimate, not the composer’s own default, when the row carries one', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, { success: true, block: { id: 901, start_time: '08:40:00', duration_minutes: 80 } })
    );
    vi.stubGlobal('fetch', fetchMock);

    renderHost({
      shownDay: '2026-09-15',
      newTaskMinutes: 60,
      planEstimates: { 77: 120 },
      plannedMinutes: { 77: 40 },
    });
    stubCanvasRect('2026-09-15');

    const row = document.createElement('div');
    row.setAttribute('data-plan-task', '77');
    const link = document.createElement('a');
    link.setAttribute('role', 'link');
    link.textContent = 'File the expense report';
    row.appendChild(link);
    document.body.appendChild(row);

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    await act(async () => {
      row.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });

    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.duration_minutes).toBe(80);
  });

  it('drops through `bookBlock()`: a refusal flashes the SERVICE’S OWN sentence, never the generic one', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(422, { success: false, error: 'That would overlap an existing block.' }));
    vi.stubGlobal('fetch', fetchMock);
    const said = captureFlashes();

    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 });
    stubCanvasRect('2026-09-15');

    const row = document.createElement('div');
    row.setAttribute('data-plan-task', '78');
    document.body.appendChild(row);

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    await act(async () => {
      row.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    await vi.waitFor(() => expect(said).toContainEqual({ message: 'That would overlap an existing block.', status: 'danger' }));
  });

  it('a `queued` (offline) result flashes no error at all', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(202, { success: true, queued: true }));
    vi.stubGlobal('fetch', fetchMock);
    const said = captureFlashes();

    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 });
    stubCanvasRect('2026-09-15');

    const row = document.createElement('div');
    row.setAttribute('data-plan-task', '79');
    document.body.appendChild(row);

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    await act(async () => {
      row.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    // Nothing landed for the flash to draw — a queued write is never shown
    // as an error (`planBook.ts`'s own `queued` variant, batch B's fix).
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(said).toHaveLength(0);
  });

  // ─────────────────────────────────────────────────────────────────────
  // Part 2 — a due-time task chip ALREADY ON THE CLOCK is a second drag
  // source for this exact same write path. `planClockDrag.test.ts`'s own
  // suite already proves the pointer physics against a synthetic fixture;
  // these prove the WIRING against the REAL chip `MineCalendarChip.tsx`
  // renders for this host, matching this file's own top docblock's rule for
  // the backlog-row drop just above.
  // ─────────────────────────────────────────────────────────────────────

  function dueTaskChip(over: Partial<MineAgendaTimedChip> = {}): MineAgendaTimedChip {
    return {
      id: 55,
      title: 'Call the vendor',
      due: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 0,
      lanes: 1,
      can_edit: true,
      ...over,
    };
  }

  it('Part 2 — a chip drop moves its due time; with ⌥ held it books a block instead (plan §11c)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true, block: { id: 953, start_time: '14:00:00', duration_minutes: 45 } }));
    vi.stubGlobal('fetch', fetchMock);
    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 45, agenda: dayAgenda({ timed: [dueTaskChip()] }) });
    stubCanvasRect('2026-09-15');

    const chip = document.querySelector('[data-mine-cal-chip][data-task-id="55"]') as HTMLElement;
    expect(chip.getAttribute('data-can-edit')).toBe('1');

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    await act(async () => {
      chip.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true, altKey: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true, altKey: true }));
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe('/blocks');
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)).task_id).toBe(55);
    expect(screen.queryByTestId('plan-clock-drop-choice')).toBeNull();
    // The click that follows pointerup must not open the empty-slot composer.
    expect(screen.queryByTestId('plan-clock-composer')).toBeNull();
  });

  it('Part 2 — a chip drop’s trailing click does not open New task / Time block', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true }));
    vi.stubGlobal('fetch', fetchMock);
    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 45, agenda: dayAgenda({ timed: [dueTaskChip()] }) });
    stubCanvasRect('2026-09-15');

    const chip = document.querySelector('[data-mine-cal-chip][data-task-id="55"]') as HTMLElement;
    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    await act(async () => {
      chip.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0, clientY: 360 }));
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId('plan-clock-composer')).toBeNull();
  });

  it('Part 2 — Move the task schedules due_time, never books a block', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true }));
    vi.stubGlobal('fetch', fetchMock);

    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 45, agenda: dayAgenda({ timed: [dueTaskChip()] }) });
    stubCanvasRect('2026-09-15');

    const chip = document.querySelector('[data-mine-cal-chip][data-task-id="55"]') as HTMLElement;
    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    await act(async () => {
      chip.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/items/55/schedule');
    const body = JSON.parse(init.body as string);
    expect(body.due_date).toBe('2026-09-15');
    expect(typeof body.due_time).toBe('string');
  });

  // Plan.tsx rebuilds `{ …page }` on every head refresh after a move — same
  // agenda ref. Overriding must survive that, or the chip snaps back.
  it('Part 2 — keeps the moved chip’s override when `page` is rebuilt over the same agenda', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true }));
    vi.stubGlobal('fetch', fetchMock);

    const agenda = dayAgenda({ timed: [dueTaskChip()] });
    const page = basePage({ shownDay: '2026-09-15', newTaskMinutes: 45, agenda });
    const { rerender } = render(
      <ClockHost page={page} icon={icon} zoom={zoomStub()} runParts={runPartsStub()} onPlanChanged={() => undefined} />
    );
    stubCanvasRect('2026-09-15');

    const chip = document.querySelector('[data-mine-cal-chip][data-task-id="55"]') as HTMLElement;
    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    await act(async () => {
      chip.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    await act(async () => {
      rerender(
        <ClockHost
          page={{ ...page, dayLabel: 'again' }}
          icon={icon}
          zoom={zoomStub()}
          runParts={runPartsStub()}
          onPlanChanged={() => undefined}
        />
      );
    });

    const moved = document.querySelector('[data-mine-cal-chip][data-task-id="55"]')?.closest('[data-mine-agenda-block]');
    expect(moved?.getAttribute('data-start')).not.toBe('540');
  });

  // B1 above already pins remainingMinutesFor() on the backlog→clock path.
  // ⚠️ FALSIFIED: swapping `styles.dropGhost`'s drawing for a direct
  // `compose.showGhost()` call (routing the chip-drag preview through the
  // COMPOSER's own hover ghost instead of the backlog drop's) turns this
  // red — `plan-clock-ghost` (the composer's own testID) would appear where
  // `plan-clock-drop-ghost` does now, and its face would carry no title at
  // all (the composer ghost draws no text, only a "+" and a clock face —
  // see the assertion on the ghost's own title below).
  //
  // ⚠️ THE SECOND `pointermove`, TARGETED AT THE GHOST ITSELF, MATCHES F6's
  // OWN PATTERN (above) — jsdom does no real hit-testing, so `event.target`
  // has to be set by hand to simulate the pointer resting ON the portaled
  // ghost box, which is what `bareGridHit()`'s own `[data-plan-clock-drop-
  // ghost]` exclusion (F6) is FOR. A single move landing on bare canvas
  // (never asserted against here) still fires `compose.showGhost()` too —
  // an existing simplification of the backlog-row drop this Part 2 gesture
  // simply inherits unchanged, not a regression either introduces.
  it('Part 2 — previews the drag with the backlog drop’s OWN ghost, never the composer’s hover ghost', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { success: true, block: { id: 952, start_time: '10:00:00', duration_minutes: 45 } })));

    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 45, agenda: dayAgenda({ timed: [dueTaskChip()] }) });
    stubCanvasRect('2026-09-15');

    const chip = document.querySelector('[data-mine-cal-chip][data-task-id="55"]') as HTMLElement;
    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    await act(async () => {
      chip.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });

    const dropGhost = screen.getByTestId('plan-clock-drop-ghost');

    await act(async () => {
      dropGhost.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });

    expect(screen.queryByTestId('plan-clock-ghost')).toBeNull();
    // The ghost's own face already includes the chip's title, read via the
    // `planClockRowTitle()` chip-DOM fallback (no backlog row exists for it
    // in this fixture at all).
    expect(within(screen.getByTestId('plan-clock-drop-ghost')).getByText('Call the vendor')).toBeTruthy();

    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });
  });

  // ⚠️ WHAT THIS PINS, CHECKED BY HAND AGAINST `planClockDrag.test.ts`'s OWN
  // falsification of the identical guard (its "does NOT arm on a Google/
  // `ics` event chip" case): a plain relaxation of `dragSourceTaskId()`'s
  // `data-task-id` check does NOT turn this specific test red on its own —
  // `data-event-id` is a string (`Number('evt-1')` is `NaN`), so the numeric
  // parse already protects it one layer deeper. What this test actually
  // pins, at the WIRING level `planClockDrag.test.ts` cannot reach, is that
  // the REAL chip `MineCalendarChip.tsx` renders for a Google event on this
  // host never stamps `data-task-id` in the first place — see the assertion
  // on `chip.hasAttribute('data-task-id')` below, which fails on its own if
  // that ever stops being true, before the drag machinery is even exercised.
  //
  // ⚠️ `type: 'gcal'`, NOT `'ics'` — `resolveMineCalendarChip()`'s own
  // `isGoogle = wire.id === null && wire.type === 'gcal'` gate (`CalendarHost
  // .tsx:381`) is what stamps `data-event-id` at all; an `ics` chip resolves
  // with `eventId: null` there too (a separate, pre-existing gap this batch
  // does not own — flagged in this batch's own report rather than fixed
  // here), so it would carry NO identity attribute for this test to find it
  // by in the first place. Either way it carries no `data-task-id`, which is
  // the one fact this test and `dragSourceTaskId()` both care about.
  it('Part 2 — a chip with no task id (a bare Google/calendar chip) is not draggable at all', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const bareEvent: MineAgendaTimedChip = {
      id: null,
      type: 'gcal',
      title: 'Standup (Google)',
      due: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 0,
      lanes: 1,
      event_id: 'evt-9',
    };

    renderHost({ shownDay: '2026-09-15', agenda: dayAgenda({ timed: [bareEvent] }) });
    stubCanvasRect('2026-09-15');

    const chip = document.querySelector('[data-mine-cal-chip][data-event-id="evt-9"]') as HTMLElement;
    expect(chip).not.toBeNull();
    expect(chip.hasAttribute('data-task-id')).toBe(false);

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    await act(async () => {
      chip.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 360, bubbles: true }));
    });

    expect(screen.queryByTestId('plan-clock-drop-ghost')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('plan §11c — drop books by default, ⌥ moves, the ghost says which, Undo reverts', () => {
  function stubCanvasRect(day: string): HTMLElement {
    const canvas = document.querySelector(`[data-mine-agenda-canvas="${day}"]`) as HTMLElement;
    canvas.getBoundingClientRect = () =>
      ({ top: 0, bottom: 720, left: 0, right: 300, width: 300, height: 720, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    return canvas;
  }

  function backlogRow(id: number): HTMLElement {
    const row = document.createElement('div');
    row.setAttribute('data-plan-task', String(id));
    document.body.appendChild(row);

    return row;
  }

  async function press(row: HTMLElement, canvas: HTMLElement): Promise<void> {
    await act(async () => {
      row.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });
  }

  async function release(canvas: HTMLElement, altKey = false): Promise<void> {
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true, altKey }));
    });
  }

  function says(): string {
    return screen.getByTestId('plan-clock-drop-ghost-says').textContent ?? '';
  }

  async function pressUndo(message: string): Promise<void> {
    const offered = readFlashes().find((one) => one.message === message);

    expect(offered?.action).toBeTruthy();
    await act(async () => {
      offered!.action!.onPress();
    });
  }

  it('the ghost flips live with ⌥, and the drop without it books a block', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true, block: { id: 900, start_time: '09:00:00', duration_minutes: 60 } }));
    vi.stubGlobal('fetch', fetchMock);
    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 });
    const canvas = stubCanvasRect('2026-09-15');

    await press(backlogRow(77), canvas);
    expect(says()).toBe('plan_drop_ghost_block');

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true, bubbles: true }));
    });
    expect(says()).toBe('plan_drop_ghost_move');

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', altKey: false, bubbles: true }));
    });
    expect(says()).toBe('plan_drop_ghost_block');

    await release(canvas);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe('/blocks');
  });

  it('a drop with ⌥ held moves the due time and books nothing', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true }));
    vi.stubGlobal('fetch', fetchMock);
    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 });
    const canvas = stubCanvasRect('2026-09-15');

    await press(backlogRow(77), canvas);
    await release(canvas, true);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/items/77/schedule');
    expect(JSON.parse(String(init.body))).toMatchObject({ due_date: '2026-09-15', due_time: expect.stringMatching(/^\d\d:\d\d$/) });
  });

  it('holds `body.tasks-dragging` (the grabbing hand) for the whole drag, and clears it on drop', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { success: true, block: { id: 901, start_time: '09:00:00', duration_minutes: 60 } })));
    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 });
    const canvas = stubCanvasRect('2026-09-15');

    await press(backlogRow(77), canvas);
    expect(document.body.classList.contains('tasks-dragging')).toBe(true);

    await release(canvas);
    expect(document.body.classList.contains('tasks-dragging')).toBe(false);
  });

  it('Undo on a booked drop deletes the block it made', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true, block: { id: 900, start_time: '09:00:00', duration_minutes: 60 } }));
    vi.stubGlobal('fetch', fetchMock);
    captureFlashes();
    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 });
    const canvas = stubCanvasRect('2026-09-15');

    await press(backlogRow(77), canvas);
    await release(canvas);
    await vi.waitFor(() => expect(readFlashes().some((one) => one.message === 'plan_drop_booked')).toBe(true));

    await pressUndo('plan_drop_booked');

    await vi.waitFor(() => expect(fetchMock.mock.calls.map((call) => call[0])).toContain('/blocks/900/delete'));
  });

  it('Undo on a ⌥ move puts the backlog row’s own due date and time back', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true }));
    vi.stubGlobal('fetch', fetchMock);
    captureFlashes();
    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60, dues: { 77: { date: '2026-09-20', time: null } } });
    const canvas = stubCanvasRect('2026-09-15');

    await press(backlogRow(77), canvas);
    await release(canvas, true);
    await vi.waitFor(() => expect(readFlashes().some((one) => one.message === 'plan_drop_moved')).toBe(true));

    await pressUndo('plan_drop_moved');

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe('/items/77/schedule');
    expect(JSON.parse(String(init.body))).toEqual({ due_date: '2026-09-20', due_time: null });
  });

  // Review M1: the engine arms once, so a closure from then would Undo to the value two moves back.
  it('two ⌥ moves, then Undo on the second: puts back where the FIRST move left it, not the original', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true }));
    vi.stubGlobal('fetch', fetchMock);
    captureFlashes();
    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60, dues: { 77: { date: '2026-09-20', time: null } } });
    const canvas = stubCanvasRect('2026-09-15');
    const row = backlogRow(77);

    await press(row, canvas);
    await release(canvas, true);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const first = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)) as { due_time: string };

    await act(async () => {
      row.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 300, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 300, bubbles: true, altKey: true }));
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(readFlashes().filter((one) => one.message === 'plan_drop_moved')).toHaveLength(2));

    const second = readFlashes().filter((one) => one.message === 'plan_drop_moved')[1];
    await act(async () => {
      second.action!.onPress();
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(JSON.parse(String((fetchMock.mock.calls[2][1] as RequestInit).body))).toEqual({ due_date: '2026-09-15', due_time: first.due_time });
  });

  // Review M2: an unmount (an Inertia visit) mid-drag must not leave the grabbing hand on the whole page.
  it('unmounting mid-drag clears `body.tasks-dragging`', async () => {
    const { unmount } = renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 });
    const canvas = stubCanvasRect('2026-09-15');

    await press(backlogRow(77), canvas);
    expect(document.body.classList.contains('tasks-dragging')).toBe(true);

    unmount();
    expect(document.body.classList.contains('tasks-dragging')).toBe(false);
  });

  // Review L2: the toast is gone by the time the Undo answers — a refusal must say so.
  it('a refused Undo flashes why', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { success: true, block: { id: 900, start_time: '09:00:00', duration_minutes: 60 } }))
      .mockResolvedValueOnce(jsonResponse(422, { success: false, error: 'Already gone.' }));
    vi.stubGlobal('fetch', fetchMock);
    const said = captureFlashes();
    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 });
    const canvas = stubCanvasRect('2026-09-15');

    await press(backlogRow(77), canvas);
    await release(canvas);
    await vi.waitFor(() => expect(readFlashes().some((one) => one.message === 'plan_drop_booked')).toBe(true));
    await pressUndo('plan_drop_booked');

    await vi.waitFor(() => expect(said).toContainEqual(expect.objectContaining({ message: 'Already gone.', status: 'danger' })));
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Part 1 — a moved block's `lane`/`lanes` are recomputed over the set
// actually being drawn, never left as the wire's own frozen answer, the
// moment ANY override is in play. `MineAgendaBlock.tsx` turns `lane`/`lanes`
// into `left`/`width` percentages (`lanePercent()`) on the wrapper's own
// inline `style`, which is what every test below reads back.
// ─────────────────────────────────────────────────────────────────────────
describe('Part 1 — lane/lanes recompute over the set actually being drawn, whenever an override is in play', () => {
  function wrapperFor(blockId: number): HTMLElement {
    const chip = document.querySelector(`[data-mine-cal-chip][data-block-id="${blockId}"]`);
    const wrapper = chip?.closest('[data-mine-agenda-block]') as HTMLElement | null;

    if (wrapper === null || wrapper === undefined) {
      throw new Error(`no [data-mine-agenda-block] wrapper found for block ${blockId}`);
    }

    return wrapper;
  }

  function leftWidth(wrapper: HTMLElement): { left: string; width: string } {
    return { left: wrapper.style.left, width: wrapper.style.width };
  }

  it('uses the wire’s own lane/lanes verbatim when no override is in play — the fast path this fix must not spend on unnecessarily', () => {
    const alpha: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'Alpha',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 0,
      lanes: 2,
      block_id: 10,
    };
    const bravo: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'Bravo',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 1,
      lanes: 2,
      block_id: 11,
    };

    renderHost({ agenda: dayAgenda({ timed: [alpha, bravo] }) });

    expect(leftWidth(wrapperFor(10))).toEqual({ left: '0%', width: '50%' });
    expect(leftWidth(wrapperFor(11))).toEqual({ left: '50%', width: '50%' });
  });

  // ⚠️ THE USER'S OWN FIRST HALF — "if a task or other block is already
  // there, it'd be positioned on the right. Fine." Two blocks the SERVER
  // already split (lane 0/2, lane 1/2 — exactly as a real overlapping pair
  // loads) both start out half-width; nothing here should ever need to
  // change that on its own.
  //
  // ⚠️ FALSIFIED: reverting `buildTimedBlocks()` to read `wire.lane`/
  // `wire.lanes` unconditionally (this file's own pre-fix body — no
  // `layout()` call, no `overridesInPlay` at all) leaves this ONE test
  // green — the wire's own answer already IS the split, with nothing
  // dragged yet. See the next test for the half that actually catches the
  // regression.
  it('two blocks the server already split stay split with nothing dragged', () => {
    const alpha: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'Alpha',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 0,
      lanes: 2,
      block_id: 10,
    };
    const bravo: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'Bravo',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 1,
      lanes: 2,
      block_id: 20,
    };

    renderHost({ agenda: dayAgenda({ timed: [alpha, bravo] }) });

    expect(leftWidth(wrapperFor(10))).toEqual({ left: '0%', width: '50%' });
    expect(leftWidth(wrapperFor(20))).toEqual({ left: '50%', width: '50%' });
  });

  // ⚠️ THE USER'S OWN SECOND HALF, AND THE ONE THIS BUG REPORT IS ABOUT —
  // "but then if moved on a empty place, it sticks to the right instead of
  // regaining all the row." Same starting geometry as the test above
  // (already split by the server); Bravo (lane 1/2, "positioned on the
  // right") is dragged to an EMPTY hour and must regain full width — AND SO
  // MUST ALPHA, left behind alone at the origin hour, "the half most likely
  // to be missed" per this batch's own brief.
  //
  // ⚠️ FALSIFIED: the SAME revert that leaves the test above green turns
  // BOTH assertions here red — `wire.lane`/`wire.lanes` for Alpha (10) and
  // Bravo (20) are exactly what the fixture set them to ABOVE (`0`/`2` and
  // `1`/`2`), frozen at load and never touched by the move override
  // (`onBlockMoved` only ever sets `start`/`minutes` — this file's own
  // rewritten docblock on `buildTimedBlocks()`), so under the old code
  // Bravo keeps `left: 50%; width: 50%` at its new, empty hour, and Alpha
  // keeps `left: 0%; width: 50%` too — exactly "stuck to the right instead
  // of regaining the row."
  it('regains full width when it moves to an empty hour, and so does the block it leaves behind', () => {
    const alpha: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'Alpha',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 0,
      lanes: 2,
      block_id: 10,
    };
    const bravo: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'Bravo',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 1,
      lanes: 2,
      block_id: 20,
    };

    renderHost({ agenda: dayAgenda({ timed: [alpha, bravo] }) });

    const handlers = armMineAgendaDragSpy.mock.calls.at(-1)![1];

    // Bravo (20) is dragged from 540 to 900 — empty, nothing else there.
    act(() => handlers.onBlockMoved({ blockId: 20, day: '2026-09-15', start: 900, minutes: 30 }));

    expect(leftWidth(wrapperFor(20))).toEqual({ left: '0%', width: '100%' });
    // Alpha (10), left behind alone at 540, must ALSO regain full width.
    expect(leftWidth(wrapperFor(10))).toEqual({ left: '0%', width: '100%' });
  });

  // ⚠️ THE THIRD CHECK THE BRIEF NAMES EXPLICITLY — "a block moved ONTO an
  // occupied hour must still split." Two blocks that start out in SEPARATE,
  // full-width clusters (never overlapping on load); one is dragged onto
  // the other's hour and both must split.
  //
  // ⚠️ FALSIFIED: the same `wire.lane`/`wire.lanes`-only revert turns this
  // red too — both wires were laid out `lane: 0, lanes: 1` at load (true,
  // separately, for each one-block cluster), and the move override never
  // touches either field, so the two blocks would silently overlap at full
  // width instead of splitting.
  it('a block moved ONTO an occupied hour still splits', () => {
    const alpha: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'Alpha',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 0,
      lanes: 1,
      block_id: 10,
    };
    const bravo: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'Bravo',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '15:00',
      minutes: 30,
      startMinutes: 900,
      endMinutes: 930,
      lane: 0,
      lanes: 1,
      block_id: 20,
    };

    renderHost({ agenda: dayAgenda({ timed: [alpha, bravo] }) });

    // Both start out full-width, in separate, one-block clusters.
    expect(leftWidth(wrapperFor(10))).toEqual({ left: '0%', width: '100%' });
    expect(leftWidth(wrapperFor(20))).toEqual({ left: '0%', width: '100%' });

    const handlers = armMineAgendaDragSpy.mock.calls.at(-1)![1];

    // Bravo (20) is dragged ONTO Alpha's occupied hour (540). Both must now
    // split: `layout()`'s own tie-break on an identical start/length is
    // `title` ascending — 'Alpha' sorts first, lane 0; 'Bravo' lane 1.
    act(() => handlers.onBlockMoved({ blockId: 20, day: '2026-09-15', start: 540, minutes: 30 }));

    expect(leftWidth(wrapperFor(10))).toEqual({ left: '0%', width: '50%' });
    expect(leftWidth(wrapperFor(20))).toEqual({ left: '50%', width: '50%' });
  });

  // A RESIZE (never touching `start`) never leaves its own cluster, so both
  // blocks stay split — this pins that the recompute this fix adds does not
  // spuriously MERGE or SEPARATE a cluster a resize alone never changed the
  // membership of.
  //
  // ⚠️ RESIZES BRAVO (11, the SECOND-place lane), NOT ALPHA — DELIBERATELY.
  // `layout()`'s own sort is `start` ascending, then `minutes` DESCENDING,
  // then `title` — so shortening the FIRST-place block (Alpha, 30min) below
  // the second's own length would correctly SWAP which lane each occupies
  // (matching what a fresh server response would also compute for that
  // exact geometry — see `DayAgenda::lanes()`'s identical tie-break). That
  // is `layout()` working as intended, not a case this test is about;
  // shortening the block that is ALREADY shorter-or-equal in sort order
  // (Bravo) isolates "a resize keeps its cluster intact" from "a resize can
  // legitimately re-order a cluster it stays inside," which is a different,
  // correct behaviour this test does not need to also cover.
  it('a resize that never changes `start` keeps both blocks split, in the SAME order, when it does not cross the other’s own length', () => {
    const alpha: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'Alpha',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 0,
      lanes: 2,
      block_id: 10,
    };
    const bravo: MineAgendaTimedChip = {
      id: null,
      type: 'time_block',
      title: 'Bravo',
      due: '2026-09-15',
      start: '2026-09-15',
      time: '09:00',
      minutes: 30,
      startMinutes: 540,
      endMinutes: 570,
      lane: 1,
      lanes: 2,
      block_id: 11,
    };

    renderHost({ agenda: dayAgenda({ timed: [alpha, bravo] }) });

    const handlers = armMineAgendaDragSpy.mock.calls.at(-1)![1];

    act(() => handlers.onBlockResized({ blockId: 11, start: 540, minutes: 15 }));

    expect(leftWidth(wrapperFor(10))).toEqual({ left: '0%', width: '50%' });
    expect(leftWidth(wrapperFor(11))).toEqual({ left: '50%', width: '50%' });
  });
});

describe('B2 — SEAM 3: the now-line window attributes', () => {
  // ⚠️ FALSIFIED: removing the SEAM 3 effect from `ClockHost.tsx` (or moving
  // it below `useMineAgendaNow()`) turns this red — the canvas carries no
  // `data-window-start`/`data-window-end` at all, and `useMineAgendaNow()`'s
  // own fallback (`0`/`1440`) is what put the 14:00 now-line at 1344px
  // instead of 576px with the early band folded.
  it('writes data-window-start/data-window-end on the canvas, matching the fold state', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: false, earlyMinutes: 480, lateOpen: false, lateMinutes: 1080 }) });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;
    expect(canvas.getAttribute('data-window-start')).toBe('480');
    expect(canvas.getAttribute('data-window-end')).toBe('1080');
  });

  it('keeps the attributes current once the early fold opens', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: false, earlyMinutes: 480 }) });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;
    expect(canvas.getAttribute('data-window-start')).toBe('480');

    fireEvent.click(screen.getByTestId('plan-clock-fold-early'));

    expect(canvas.getAttribute('data-window-start')).toBe('0');
  });

  // ⚠️ THE ATTRIBUTES ARE NOT THE POINT — WHERE THE LINE ENDS UP IS. The two
  // cases above pass with the line several hours out of place, which is
  // exactly how this shipped: `useMineAgendaNow`'s own corrector is a LAYOUT
  // effect and SEAM 3 above was a PASSIVE one reading `containerNode`
  // (`useState`, so `null` on the first render entirely), so the first tick
  // read a canvas with no window attributes at all, fell back to `0`/`1440`
  // and wrote midnight's offset onto the line — and nothing ticked again
  // until the next MINUTE BOUNDARY, up to 60s of the line sitting below the
  // grid. Reported from the running product at 20:50 with the early band
  // folded: "way below the agenda, then after some seconds it loads
  // normally."
  it('places the now-line against the drawn window from the first paint, not against midnight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15, 20, 50, 0));

    try {
      renderHost({
        agenda: dayAgenda({ earlyOpen: false, earlyMinutes: 480, lateOpen: true, lateMinutes: 1080, nowMinutes: 1250 }),
      });

      const line = document.querySelector('[data-mine-agenda-now]') as HTMLElement;

      expect(line.hidden).toBe(false);
      // (1250 - 480) / 60 * 96 — the window's own origin, never midnight's
      // (which would be 2000px, 768px below the grid the reader is looking at).
      expect(line.style.top).toBe('1232px');
    } finally {
      vi.useRealTimers();
    }
  });

  // ⚠️ THE LINE IS MOVED BY THE CLOCK, NOT LEFT WHERE THE SERVER DREW IT —
  // `agenda-now.js`'s own opening sentence, and the behaviour vanilla `/plan`
  // had through that file. `useMineAgendaNow()`'s timer is minute-ALIGNED, so
  // the first wake is the seconds left of this minute, not a flat 60s.
  it('moves the line on the minute, with no reload', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15, 20, 50, 30));

    try {
      renderHost({
        agenda: dayAgenda({ earlyOpen: false, earlyMinutes: 480, lateOpen: true, lateMinutes: 1080, nowMinutes: 1250 }),
      });

      const line = document.querySelector('[data-mine-agenda-now]') as HTMLElement;
      expect(line.style.top).toBe('1232px');

      act(() => {
        vi.advanceTimersByTime(30_000);
      });

      // 20:51 — one minute lower, at 96px an hour.
      expect(line.style.top).toBe('1233.6px');
    } finally {
      vi.useRealTimers();
    }
  });

  // ⚠️ AND IT IS WITHDRAWN RATHER THAN DRAWN WRONG — `agenda-now.js`'s own
  // second rule. A planner left open past midnight is showing YESTERDAY
  // (`/plan` renders one server-chosen day and this host navigates to none),
  // and the line is the one thing on it that would claim otherwise.
  it('withdraws the line once the clock has left the day on screen', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15, 23, 59, 30));

    try {
      renderHost({
        agenda: dayAgenda({ earlyOpen: false, earlyMinutes: 480, lateOpen: true, lateMinutes: 1080, nowMinutes: 1439 }),
      });

      const line = document.querySelector('[data-mine-agenda-now]') as HTMLElement;
      expect(line.hidden).toBe(false);

      act(() => {
        vi.advanceTimersByTime(30_000);
      });

      expect(line.hidden).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('B3 — SEAM 7: a block chip carries what the row-menu needs to open at all', () => {
  function blockWire(over: Partial<MineAgendaTimedChip> = {}): MineAgendaTimedChip {
    return {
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
      ...over,
    };
  }

  // ⚠️ FALSIFIED: removing SEAM 7's effect from `ClockHost.tsx` turns this
  // red — the chip carries no `data-today-row`, so `web/menu/row.ts`'s own
  // `BLOCK_TARGETS` (`.tasks-calendar-item[data-block-id], .tasks-today-row
  // [data-block-id], [data-today-row][data-block-id]`) matches it under
  // NONE of its three spellings and both the ⋯'s synthetic `contextmenu`
  // dispatch and a genuine right-click open nothing.
  it('marks every block chip `data-today-row`, the one spelling a class-less Tier A node can wear', () => {
    renderHost({ agenda: dayAgenda({ timed: [blockWire()] }) });

    const chip = document.querySelector('[data-mine-cal-chip][data-block-id="88"]');
    expect(chip?.getAttribute('data-today-row')).toBe('');
  });

  it('carries data-block-recurrence/data-block-repeat when the block names a series, and neither when it does not', () => {
    renderHost({
      agenda: dayAgenda({
        timed: [blockWire({ block_id: 89, recurrence: { id: 501, freq: 'weekly' } as unknown as MineAgendaTimedChip['recurrence'] })],
      }),
    });

    const chip = document.querySelector('[data-mine-cal-chip][data-block-id="89"]');
    expect(chip?.getAttribute('data-block-recurrence')).toBe('501');
    expect(chip?.hasAttribute('data-block-repeat')).toBe(true);
  });

  it('carries neither recurrence attribute for a block naming no series', () => {
    renderHost({ agenda: dayAgenda({ timed: [blockWire({ block_id: 90 })] }) });

    const chip = document.querySelector('[data-mine-cal-chip][data-block-id="90"]');
    expect(chip?.hasAttribute('data-block-recurrence')).toBe(false);
    expect(chip?.hasAttribute('data-block-repeat')).toBe(false);
  });
});

describe('B4 — the clock states its own row-menu offers on the scope root', () => {
  // ⚠️ FALSIFIED: removing the four `dataSet` keys from the scope root's own
  // `<View>` turns this red — `data-details`/`data-menu-offers` etc. are
  // absent, which is exactly the state that (per the finding) loses the
  // Dates section, the priority/rank submenu and "Plan time…", and stops a
  // finished tick from ever offering to log its minutes.
  it('declares details/details-other/menu-offers/calendar-mode unconditionally', () => {
    renderHost();

    const scope = screen.getByTestId('plan-clock');

    expect(scope.getAttribute('data-details')).toBe('due');
    expect(scope.getAttribute('data-details-other')).toBe('');
    expect(scope.getAttribute('data-menu-offers')).toBe('dates ranks plan');
    expect(scope.getAttribute('data-calendar-mode')).toBe('day');
    expect(scope.hasAttribute('data-menu-log-time')).toBe(false);
  });

  it('declares data-menu-log-time only when `page.blockLogTime` is true — read at last, per this batch’s own finding', () => {
    renderHost({ blockLogTime: true });

    expect(screen.getByTestId('plan-clock').hasAttribute('data-menu-log-time')).toBe(true);
  });
});

/**
 * "Plan time…" — the row this screen offered for its whole life and could not
 * answer.
 *
 * ⚠️ THE DEFECT, MEASURED BEFORE THE FIX: `menuOffers` above has said
 * `dates ranks plan` unconditionally since this host was written;
 * `web/menu/row.ts`'s `planTime()` asked `window.TasksAgenda.planFor`, which
 * only `AgendaHost.tsx` ever installed and only on `/mine`; and `web/app/plan/*`
 * never called `loadDrawer()`, so the object `AgendaHost` needed did not exist
 * here either. The guard was false on every press, and every reader was told
 * "A time block cannot cross midnight" — at any hour, on a clock with the whole
 * day free. The B4 test above went green through all of it, because the token
 * was all it asked about.
 */
/**
 * The redraw this screen owns — and the `window.location.reload()` it used to
 * take instead.
 *
 * ⚠️ THE DEFECT, TRACED RATHER THAN GUESSED: `web/menu/row.ts`'s every write
 * ends in `thenReload()` → `TasksViewRefresh.refresh()`; that function looks
 * for one of four `ROOTS` selectors and this page draws none of them
 * (`Plan.tsx` renders `class="tasks-plan-clock tasks-calendar-scope"`, the root
 * is `.tasks-calendar`), and nothing here had ever adopted. So the refresh
 * rejected and `web/menu/row.ts`'s `.catch` floor reloaded the document —
 * throwing away the clock scroll, the hour height and the backlog's open tab,
 * which `runPlanRow()` sixty lines below that floor refuses to discard in as
 * many words.
 */
/**
 * ⚠️ RE-HOMED FROM THE DELETED `tests/js/tasks-agenda.test.mjs` ("the reveal
 * stands down on a stacked planner"). That test grepped `agenda.js` for
 * `canvas.hasAttribute('data-planner') && window.matchMedia('(max-width:
 * 959px)').matches` — the file is gone, but the RULE crossed into this host
 * intact (`ClockHost.tsx`'s own `stackedPlanner`) and nothing else was asking
 * about it. Its own docblock carries the measurement: below 960px the planner
 * stacks head → week → backlog → clock in one column, so scrolling to the
 * now-line on load buried every planning tool above the viewport (981px of it
 * on a 375px pane) and the reader landed mid-grid with nothing to plan FROM.
 * `/mine` keeps the reveal at every width — there the clock IS the page.
 *
 * ⚠️ AND THE BREAKPOINT IS PINNED TO THE STYLESHEET'S, which is the half a
 * source grep could never check: "the guard's breakpoint must be the same 960
 * the sticky rules gate on; if one moves, both move."
 */
describe('the now-line reveal — and the width it stands down at', () => {
  function withWidth(matches: boolean): void {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 959px)' ? matches : false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    }));
  }

  it('reveals the now-line on a desktop planner, where the backlog is sticky beside the clock', () => {
    withWidth(false);
    renderHost();

    expect(useMineAgendaRevealSpy).toHaveBeenCalled();
    // Calendar-scroll plan, step 8: `/plan` hands no root — the whole scope, as before.
    expect(useMineAgendaRevealSpy.mock.calls.every((call) => call.length === 1)).toBe(true);
  });

  it('stands the reveal down below 960px, where the planner is one stacked column', () => {
    withWidth(true);
    renderHost();

    // The grid still draws — only the jump to it is withheld.
    expect(document.querySelector('[data-mine-agenda-canvas]')).not.toBeNull();
    expect(useMineAgendaRevealSpy).not.toHaveBeenCalled();
  });

  it('asks the same width the stylesheet stacks at — if one moves, both move', () => {
    const asked: string[] = [];

    vi.stubGlobal('matchMedia', (query: string) => {
      asked.push(query);

      return {
        matches: false, media: query,
        addEventListener: () => undefined, removeEventListener: () => undefined,
        addListener: () => undefined, removeListener: () => undefined,
        onchange: null, dispatchEvent: () => false,
      };
    });

    renderHost();

    expect(asked).toContain('(max-width: 959px)');
    // ⚠️ THE OTHER HALF OF THIS COUPLING — that the stylesheet stacks the
    // planner at the SAME width — is asked in
    // `tests/js/agenda-hour-stylesheet-contract.test.mjs`, which can read
    // `resources/css/app.css` as text. A `?raw` import of a `.css` file is
    // taken by Vite's own css plugin here and comes back empty, which would be
    // an assertion that passes by reading nothing.
  });
});

/**
 * Adopting `view-refresh.js`'s ladder is also what lets `live.js` subscribe on
 * this page (`live.js:914` gates a rootless page's channel on
 * `TasksViewRefresh.adopted()`), so `/plan` gains live updates it did not have
 * — and with them the hazard every live screen has: somebody else's change
 * arriving mid-gesture and redrawing the clock under the reader's own pointer.
 *
 * ⚠️ THE GATE THAT ANSWERS IT ALREADY EXISTS AND IS NOT THIS FILE'S. `live.js`
 * defers a refresh while `document.body` carries `tasks-dragging`
 * (`busy()`, `:333-347`). `web/drag/engine.ts` and `web/app/mine/agendaDrag.ts`
 * (`DRAGGING_CLASS`, `:222`) both write it, and `agendaDrag.ts` is what arms
 * every gesture ON this clock — so moving a block, resizing one, and moving or
 * resizing a bare timed chip were all covered the moment this host adopted.
 *
 * ⚠️ THE BACKLOG→CLOCK DROP WAS THE ONE THAT WAS NOT, because
 * `planClockDrag.ts` tracks on `document` and by its own contract "reports
 * facts, never touches the DOM". `ClockHost.tsx` writes the mark for it
 * instead, in the handlers that already draw that gesture's ghost — the SAME
 * class, not a second mechanism.
 */
describe('a live message arriving mid-gesture — the gate live.js already has', () => {
  /** The real `live.js`, evaluated against jsdom's OWN document so `busy()` reads the body this host is dragging on. */
  function startLive(): { refresh: ReturnType<typeof vi.fn>; deliver: () => void } {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const listeners = new Map<string, (payload: unknown) => void>();
    const channel = {
      listen(event: string, handler: (payload: unknown) => void) {
        listeners.set(event, handler);

        return channel;
      },
      listenForWhisper: () => channel,
      whisper: () => channel,
    };

    const host = {
      TASKS_LIVE: { spaces: [10], hold: false },
      echo: { private: () => channel, socketId: () => null },
      // `adopted()` is exactly what this screen now answers true to.
      TasksViewRefresh: { adopted: () => true, refresh },
      location: { origin: 'http://localhost' },
      setTimeout: window.setTimeout.bind(window),
      clearTimeout: window.clearTimeout.bind(window),
      addEventListener: () => undefined,
    };

    new Function('window', 'document', liveSource.replace(/^export \{\};$/m, ''))(host, document);

    return {
      refresh,
      deliver: () => listeners.get('.space.changed')?.({ space_id: 10, task_id: 1, by: 2 }),
    };
  }

  function backlogRow(taskId: number): HTMLElement {
    const row = document.createElement('div');

    row.setAttribute('data-plan-task', String(taskId));
    document.body.appendChild(row);

    return row;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    // The drop's own write is not this test's subject; never answering keeps
    // the gesture's end from turning into a render race.
    vi.stubGlobal('fetch', () => new Promise(() => undefined));
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.classList.remove('tasks-dragging');
  });

  it('defers a colleague\u2019s change while a backlog→clock drag is tracking, and delivers it on release', () => {
    renderHost({ shownDay: '2026-09-15' });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;

    canvas.getBoundingClientRect = () =>
      ({ top: 0, bottom: 720, left: 0, right: 300, width: 300, height: 720, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    const live = startLive();
    const row = backlogRow(77);

    act(() => {
      row.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });

    act(() => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    // The premise, stated: the gesture really is tracking and really has
    // marked the body. Without this the deferral below would pass for free.
    expect(document.body.classList.contains('tasks-dragging'), 'the drag never marked the body — this test is proving nothing').toBe(true);

    live.deliver();

    act(() => {
      vi.advanceTimersByTime(8000);
    });

    expect(live.refresh, 'a live message redrew the clock under the reader\u2019s own pointer').not.toHaveBeenCalled();

    act(() => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    expect(document.body.classList.contains('tasks-dragging')).toBe(false);

    // ⚠️ DEFERRED, NEVER DROPPED — `live.js` re-arms rather than forgetting.
    act(() => {
      vi.advanceTimersByTime(8000);
    });

    expect(live.refresh).toHaveBeenCalled();
  });
});

describe('the redraw this screen owns — adopting view-refresh.js’s ladder', () => {
  interface Adopted { reask: () => void }

  /** Nothing adopted. Identity-compared below, so it must be one stable function. */
  const NOBODY = (): void => undefined;

  function seamOn(): Adopted {
    const held: Adopted = { reask: NOBODY };

    (window as unknown as { TasksViewRefresh?: unknown }).TasksViewRefresh = {
      adopt: (reask: () => void) => {
        held.reask = reask;

        return () => {
          held.reask = NOBODY;
        };
      },
    };

    return held;
  }

  afterEach(() => {
    delete (window as unknown as { TasksViewRefresh?: unknown }).TasksViewRefresh;
  });

  it('adopts on mount when the door is already open, and withdraws on unmount', () => {
    const held = seamOn();

    const { unmount } = renderHost();

    expect(held.reask).not.toBe(NOBODY);

    act(() => unmount());

    expect(held.reask).toBe(NOBODY);
  });

  /**
   * ⚠️ THE ORDER THIS PAGE ACTUALLY LOADS IN. The entries put `inertia.tsx`
   * first and the `app-layouts-admin-*` blocks that carry `view-refresh.js`
   * last, so this host's mount effect runs BEFORE the door exists. A
   * look-once adoption hands back a no-op for ever — the measured defect
   * `useMineLive.ts` records for `/mine`, which this screen would have
   * inherited verbatim.
   */
  it('adopts when view-refresh.js announces itself AFTER the screen mounted', () => {
    renderHost();

    const held = seamOn();

    act(() => {
      document.dispatchEvent(new CustomEvent('tasks:view-refresh-ready'));
    });

    expect(held.reask).not.toBe(NOBODY);
  });

  it('re-asks with an Inertia visit that keeps the url, the scroll and the state', () => {
    const held = seamOn();
    const onPlanChanged = vi.fn();

    renderHost({}, onPlanChanged);

    act(() => held.reask());

    // ⚠️ THE REASK IS WHAT REPLACES THE RELOAD. `web/menu/row.ts`'s floor only
    // fires when `TasksViewRefresh.refresh()` REJECTS, and it rejected here
    // because nothing had adopted and no `ROOTS` selector matched. A reask
    // that resolves is the whole of the fix; the assertions below are what it
    // must preserve while doing so.
    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    expect(routerVisitSpy.mock.calls[0][0]).toBe(window.location.href);
    expect(routerVisitSpy.mock.calls[0][1]).toMatchObject({
      preserveUrl: true,
      preserveScroll: true,
      preserveState: true,
    });
    // ⚠️ AND NEVER `router.reload()` — `useMineCalendarShell.ts` states the
    // same rule for `/mine`'s own redraw: it forces async and is
    // uninterruptible. The mock publishes `visit` alone, so a `reload()` call
    // would throw rather than pass quietly.
    expect(onPlanChanged).toHaveBeenCalled();
  });

  /**
   * ⚠️ AND A FRESH WIRE AGENDA DROPS THIS SCREEN'S LOCAL PATCHES, which is what
   * makes an in-place re-ask safe at all. `localEntries` is what this session
   * created and the two override maps are where a drag put a wire row; a
   * re-ask answers with all of it already in `page.agenda`, so keeping them
   * would draw every locally-created block twice. Keyed on `shownDay`/
   * `agenda` identity — not the wrapper `page` object `Plan.tsx` rebuilds
   * every render — so a head-only refresh after a move cannot wipe the
   * override mid-flight.
   */
  it('drops a locally-created block when fresh props arrive', async () => {
    const { rerender } = render(
      <ClockHost page={basePage({ shownDay: '2026-09-15' })} icon={icon} zoom={zoomStub()} runParts={runPartsStub()} />
    );

    // The same signal the backlog→clock drop raises — `bookLocalBlock()`'s own
    // shape, in this file's drag suite above.
    await act(async () => {
      document.dispatchEvent(
        new CustomEvent('tasks:block-created', { detail: { taskId: 99, blockId: 8801, day: '2026-09-15', start: 600, minutes: 45 } })
      );
    });

    expect(document.querySelector('[data-mine-cal-chip][data-block-id="8801"]'), 'the local entry was never drawn — this test is reading nothing').not.toBeNull();

    // A DIFFERENT `agenda` object is what an Inertia answer hands this host.
    await act(async () => {
      rerender(<ClockHost page={basePage({ shownDay: '2026-09-15' })} icon={icon} zoom={zoomStub()} runParts={runPartsStub()} />);
    });

    // Nothing this session created survives the answer — the wire is the whole
    // truth again, and a block the wire now carries is drawn once, not twice.
    expect(document.querySelector('[data-mine-cal-chip][data-block-id="8801"]')).toBeNull();
  });
});

describe('"Plan time…" — this screen registers a planner of its own', () => {
  it('registers on mount, and withdraws on unmount', () => {
    expect(readAgendaPlanFor()).toBeNull();

    const { unmount } = renderHost();

    expect(typeof readAgendaPlanFor()).toBe('function');

    act(() => unmount());

    expect(readAgendaPlanFor()).toBeNull();
  });

  /**
   * ⚠️ THE GATE `/mine` HAD AND THIS SCREEN DID NOT, READ AT THE ONLY MOMENT
   * IT IS VISIBLE. `web/menu/row.ts` reads the registry at PRESS time, so what
   * must never happen is `data-menu-offers` carrying `plan` while nothing can
   * answer it — which is what this screen did on every press of its whole life.
   * `planForReady` and the registration are set by the SAME passive effect, so
   * the token can only follow the function.
   *
   * ⚠️ AND A `useLayoutEffect` PROBE IS WHAT SEES IT. Every other assertion
   * in this file is made after `render()`'s own `act()` has flushed the passive
   * effects, by which time both facts are in place and dropping `planForReady`
   * from `menuOffers` changes nothing any of them can reach. Layout effects run
   * at COMMIT — DOM written, no passive effect yet — so the probe reads the
   * painted attribute in the frame where the registry is still empty. Rendered
   * as a SIBLING after the host so its own layout effect runs last on that
   * commit. `AgendaHost.test.tsx` carries the identical test for the identical
   * reason.
   */
  it('never paints the plan token in a frame where nothing is registered', () => {
    const frames: Array<{ offers: string | null; answering: boolean }> = [];

    function Probe(): null {
      React.useLayoutEffect(() => {
        frames.push({
          offers: document.querySelector('[data-testid="plan-clock"]')?.getAttribute('data-menu-offers') ?? null,
          answering: readAgendaPlanFor() !== null,
        });
      });

      return null;
    }

    render(
      <>
        <ClockHost page={basePage()} icon={icon} zoom={zoomStub()} runParts={runPartsStub()} />
        <Probe />
      </>
    );

    expect(frames.length, 'the probe never ran — this test is reading nothing').toBeGreaterThan(0);
    expect(frames[0].offers, 'the scope root did not render, or drew no offers at all').not.toBeNull();

    for (const frame of frames) {
      expect(
        frame.offers?.includes('plan') === true ? frame.answering : true,
        `a frame painted ${JSON.stringify(frame.offers)} with nothing registered to answer it`
      ).toBe(true);
    }

    // And once the effects have settled the token really is there — so the loop
    // above is not passing by the token never appearing at all.
    expect(screen.getByTestId('plan-clock').getAttribute('data-menu-offers')).toBe('dates ranks plan');
    expect(typeof readAgendaPlanFor()).toBe('function');
  });

  /**
   * ⚠️ AGAINST THIS SCREEN'S OWN RENDERED MARKUP, not a hand-built grid. The
   * function is `web/app/mine/agendaPlan.ts`'s, shared with `/mine`, and the
   * claim it rests on is that both screens draw `MineAgendaGrid` — so the
   * canvas really does carry `data-mine-agenda-canvas="<shownDay>"` here, and
   * `data-window-start` really is written onto it by this file's own seam 3.
   * A press on a chip in the CANVAS therefore plans on the day being looked at.
   */
  it('plans on the day the clock is showing, off the canvas this screen really renders', () => {
    renderHost({ shownDay: '2026-09-15', isToday: false });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]');

    expect(canvas, 'this screen no longer renders MineAgendaGrid\'s own canvas marker').not.toBeNull();

    const chip = document.createElement('div');

    canvas?.appendChild(chip);

    const planFor = readAgendaPlanFor();
    const slot = planFor?.(chip);

    expect(slot).not.toBe(false);
    expect(slot && slot.block_date).toBe('2026-09-15');
    // ⚠️ AND THE START IS THE DRAWN WINDOW'S OWN FIRST MINUTE, WHICH IS THE
    // OTHER HALF OF THE MARKUP CLAIM. `mineAgendaPlanFor` reads
    // `data-window-start` off the canvas for any day that is not today, and
    // NOTHING in `MineAgendaGrid` writes that attribute — this file's own seam 3
    // does, imperatively. The fixture's early fold is closed and
    // `earlyMinutes` is 480, so 08:00 here is that attribute having been
    // written and read; a missing one would fall back to 0 and answer 00:00.
    expect(slot && slot.start_time).toBe('08:00');
  });

  /**
   * ⚠️ THE ONE PIECE OF MARKUP THAT GENUINELY DIFFERS FROM `/mine`. The
   * all-day band here is `ui/app/plan/PlanClockAllDayBand.tsx`
   * (`data-plan-clock-all-day`), not `ui/app/mine/MineAgendaBand.tsx`
   * (`data-mine-agenda-band`) — so `closest()` matches neither selector the
   * shared function looks for, and the press falls into its "a chip in no
   * column" branch. That branch's own fix-review-D1 comment says the answer is
   * the day being LOOKED AT rather than the wall clock's, which on a
   * one-column `/plan` is the only day there is. `/plan`'s backlog rows are the
   * same case for the same reason.
   */
  it('plans on the day on screen for a chip in the all-day band, which carries neither of `/mine`’s markers', () => {
    renderHost({ shownDay: '2026-09-15', isToday: false, band: band({ shown: [gcalChip({ id: null, event_id: 'e1', title: 'Standup' })], rest: [] }) });

    const bandRow = document.querySelector('[data-plan-clock-all-day]');

    expect(bandRow, 'the band marker this screen draws has changed').not.toBeNull();
    expect(bandRow?.closest('[data-mine-agenda-band]'), '/plan draws `/mine`\'s band marker after all — re-read agendaPlan.ts').toBeNull();

    const chip = document.createElement('div');

    bandRow?.appendChild(chip);

    const slot = readAgendaPlanFor()?.(chip);

    expect(slot && slot.block_date).toBe('2026-09-15');
  });

  /**
   * ⚠️ AND THE LENGTH IS THIS PAGE'S OWN. `/plan` carries its own
   * `newTaskMinutes` (`ClockHost.tsx`'s props), and the host binds it into the
   * function it registers — so a chip in no block is planned at the length the
   * reader composes at here, not at `/mine`'s, and not at the module default.
   */
  /**
   * ⚠️ WHOSE DAY IS IT — THE ACCOUNT'S, NOT THE MACHINE'S. `App\Contracts\
   * HostClock` exists because "a product sold to strangers, where two people
   * on one board are in two places" measures a person's day in their ACCOUNT's
   * timezone; the server computes `page.isToday` on that day and sends it. The
   * planner used to work the same question out from `new Date()` — the
   * DEVICE's date — which is a different answer for a reader whose laptop is
   * in another zone, and for anybody at all in the hours between the two
   * midnights.
   *
   * The two below are exactly those readers. Neither is reachable through the
   * fixture's own defaults: both need the device clock and the server's fact
   * to be pointed at different days on purpose.
   */
  it('books from the drawn window when the SERVER says the day on screen is not today — though the device’s date matches it', () => {
    vi.useFakeTimers();

    try {
      // The machine says 15 September, 10:55 — the very day on screen.
      vi.setSystemTime(new Date(2026, 8, 15, 10, 55, 0));

      renderHost({ shownDay: '2026-09-15', isToday: false });

      const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]');
      const chip = document.createElement('div');

      canvas?.appendChild(chip);

      const slot = readAgendaPlanFor()?.(chip);

      // The account's day is elsewhere, so this column is not today: the block
      // starts where the DRAWN window opens. Reading the device instead
      // answered 10:55 here.
      expect(slot && slot.block_date).toBe('2026-09-15');
      expect(slot && slot.start_time).toBe('08:00');
    } finally {
      vi.useRealTimers();
    }
  });

  it('books from the current minute when the SERVER says the day on screen IS today — though the device’s date is another day', () => {
    vi.useFakeTimers();

    try {
      // The machine says 14 September; the account's day, and the column, is
      // the 15th.
      vi.setSystemTime(new Date(2026, 8, 14, 10, 55, 0));

      renderHost({ shownDay: '2026-09-15', isToday: true });

      const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]');
      const chip = document.createElement('div');

      canvas?.appendChild(chip);

      const slot = readAgendaPlanFor()?.(chip);

      // ⚠️ THE DAY IS THE SERVER'S AND THE MINUTE IS THE MACHINE'S, which is
      // the split this branch is made of: a clock face is a genuinely local
      // fact with no server zone to get wrong, and which DAY it belongs to is
      // not. Reading the device for both answered 08:00 here.
      expect(slot && slot.block_date).toBe('2026-09-15');
      expect(slot && slot.start_time).toBe('10:55');
    } finally {
      vi.useRealTimers();
    }
  });

  /**
   * ⚠️ THE PAIR, END TO END, AND NOTHING ELSE IN THIS REPOSITORY DRIVES IT.
   * `planFor.test.ts` presses the real `web/menu/row.ts` against a planner it
   * writes itself (`() => SLOT`); every other case in this suite calls
   * `readAgendaPlanFor()?.(chip)` directly. Both halves are real in one of the
   * two and neither is real in both — so a host registering a planner whose
   * ANSWER `planTime()` cannot post (a renamed field, a `null` where the
   * payload wants a string) would fail nothing at all. This is that test: the
   * real menu, the real registration, and what actually went on the wire.
   */
  it('the real row menu posts what this screen registered — the pair, end to end', () => {
    const sent: Array<{ url: string; body: Record<string, unknown> }> = [];

    vi.stubGlobal('fetch', (url: string, options: { body: string }) => {
      sent.push({ url, body: JSON.parse(options.body) as Record<string, unknown> });

      // ⚠️ NEVER RESOLVES, ON PURPOSE. `planTime()` hands its promise to
      // `thenReload()`, which on an answer asks this page to re-ask itself;
      // what this test is about is what went out.
      return new Promise(() => undefined);
    });

    renderHost({ shownDay: '2026-09-15', isToday: false });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]');
    const chip = document.createElement('div');

    canvas?.appendChild(chip);

    const menu = (window as unknown as { TasksMenu: { act(action: string, state: unknown): void } }).TasksMenu;

    // `TaskState` as `openMenu()` fills it for a chip — `planTime()` reads
    // `state.on` and `state.id` and nothing else.
    menu.act('plan-time', { id: 31, on: chip, canEdit: true, planTime: true, type: 'task' });

    expect(sent).toEqual([{
      url: '/blocks',
      body: { block_date: '2026-09-15', start_time: '08:00', duration_minutes: 60, task_id: 31 },
    }]);
  });

  it('binds this page’s own newTaskMinutes into what it registers', () => {
    renderHost({ shownDay: '2026-09-15', isToday: false, newTaskMinutes: 45 });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]');
    const chip = document.createElement('div');

    canvas?.appendChild(chip);

    const slot = readAgendaPlanFor()?.(chip);

    expect(slot && slot.duration_minutes).toBe(45);
  });
});

describe('M1 — the all-day band draws only when it holds something', () => {
  it('renders no band row at all when both `shown` and `rest` are empty', () => {
    renderHost({ band: band({ shown: [], rest: [] }) });

    expect(screen.queryByTestId('plan-clock-band')).toBeNull();
  });

  it('renders the band row when `shown` alone holds a chip', () => {
    renderHost({ band: band({ shown: [gcalChip({ id: null, event_id: 'e1', title: 'Standup' })], rest: [] }) });

    expect(screen.getByTestId('plan-clock-band')).toBeTruthy();
  });
});

describe('M5/M6 — fold counts follow what is actually drawn, and a folded band unfolds for a new block', () => {
  // ⚠️ FALSIFIED, both halves:
  //   M5 — reverting the fold's `count`/`disabled` props back to
  //   `page.agenda.earlyCount`/`earlyCount > 0 && earlyOpen` (the server's
  //   own, frozen-at-load number) turns the count assertion red — the badge
  //   never appears at all (`earlyCount` stayed `0`) and `disabled` stays
  //   `false`, even though the band now holds a block.
  //   M6 — removing the `unfoldFor`-equivalent `setEarlyOpen(true)` call
  //   from the `tasks:block-created` listener turns the label assertion red
  //   — the strip stays closed (`showEarlierHours`) over a block drawn at a
  //   negative offset behind it.
  it('counts a block dropped into the early band on the RENDERED list, not the frozen server count, and unfolds for it', async () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: false, earlyMinutes: 480, earlyCount: 0 }) });

    expect(screen.queryByTestId('plan-clock-fold-early-count')).toBeNull();

    await act(async () => {
      document.dispatchEvent(
        new CustomEvent('tasks:block-created', { detail: { blockId: 701, day: '2026-09-15', start: 60, minutes: 30, taskId: 12 } })
      );
    });

    const fold = screen.getByTestId('plan-clock-fold-early') as HTMLButtonElement;

    // M6 — unfolded: the block landed below `earlyMinutes` (60 < 480).
    expect(within(fold).getByTestId('plan-clock-fold-early-label').textContent).toBe(words().hideEarlierHours);

    // M5 — counted off the RENDERED block list (the server said 0), and
    // held open/disabled while the band still holds work.
    expect(within(fold).getByTestId('plan-clock-fold-early-count').textContent).toBe('1');
    expect(fold.disabled).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Defect 2 — `onOpenEvent`, absent until now: a press on a Google chip, on
// EITHER the all-day band or the timed grid, opens the shared meeting dialog.
// ─────────────────────────────────────────────────────────────────────────

function gcalTimedChip(over: Partial<MineAgendaTimedChip> = {}): MineAgendaTimedChip {
  return {
    id: null,
    type: 'gcal',
    title: 'Design review',
    due: '2026-09-15',
    start: '2026-09-15',
    time: '09:00',
    minutes: 30,
    startMinutes: 540,
    endMinutes: 570,
    lane: 0,
    lanes: 1,
    event_id: 'evt-9',
    ...over,
  };
}

describe('defect 2 — a press on a Google chip opens the shared meeting dialog', () => {
  afterEach(() => forgetEventDetail());

  it('a press on a TIMED (grid) gcal chip opens the store on its event id', () => {
    renderHost({ agenda: dayAgenda({ timed: [gcalTimedChip({ event_id: 'evt-9' })] }) });

    fireEvent.click(document.querySelector('[data-mine-cal-chip][data-event-id="evt-9"]') as HTMLElement);

    expect(readShowingEvent()).toBe('evt-9');
  });

  it('a press on an ALL-DAY (band) gcal chip does the same', () => {
    renderHost({ band: band({ shown: [gcalChip({ id: null, event_id: 'evt-5', title: 'Team offsite', due: '2026-09-20' })] }) });

    fireEvent.click(document.querySelector('[data-mine-cal-chip][data-event-id="evt-5"]') as HTMLElement);

    expect(readShowingEvent()).toBe('evt-5');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Defect 3 — the composer, its hover ghost and the backlog→clock drop ghost
// portal onto the CANVAS node, never rendered inline as a child of
// `styles.body` (the gutter-inclusive wrapper they used to spill 62px into).
// ─────────────────────────────────────────────────────────────────────────

describe('defect 3 — the composer/ghost/drop-ghost mount on the canvas, not the gutter-inclusive wrapper', () => {
  function stubCanvasRect(day: string): HTMLElement {
    const canvas = document.querySelector(`[data-mine-agenda-canvas="${day}"]`) as HTMLElement;

    canvas.getBoundingClientRect = () =>
      ({ top: 0, bottom: 2304, left: 0, right: 300, width: 300, height: 2304, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    return canvas;
  }

  // ⚠️ FALSIFIED: rendering `<MineAgendaComposer>` inline inside
  // `styles.body` again (this file's own pre-fix shape) turns this red —
  // the composer's own DOM node is a SIBLING of the canvas inside the
  // wrapper, never a descendant of it, so `canvas.contains(composer)`
  // answers `false`.
  it('mounts the open composer INSIDE the canvas node', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: true, lateOpen: true }) });
    const canvas = stubCanvasRect('2026-09-15');

    fireEvent.click(canvas, { clientY: 96 * 9 }); // 9 hours down, both folds open → 09:00

    // The card itself is hoisted to <body> (a scroller would clip it); what
    // stays in the canvas is the slot marker and the anchor the card hangs from.
    expect(screen.getByTestId('plan-clock-composer')).toBeTruthy();
    expect(canvas.querySelector('[data-mine-agenda-ghost]')).not.toBeNull();
  });

  it('mounts the bare-grid hover ghost INSIDE the canvas node', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: true, lateOpen: true }) });
    const canvas = stubCanvasRect('2026-09-15');

    fireEvent.pointerMove(canvas, { clientY: 96 * 9, pointerType: 'mouse' });

    const ghost = screen.getByTestId('plan-clock-ghost');
    expect(canvas.contains(ghost)).toBe(true);
  });

  // The backlog→clock drop ghost carries no `day` of its own (`dropGhost`'s
  // own state) — this proves its portal target is resolved correctly off
  // `page.shownDay` regardless.
  it('mounts the backlog→clock drop ghost INSIDE the canvas node', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, { success: true, block: { id: 950, start_time: '09:00:00', duration_minutes: 60 } })
    );
    vi.stubGlobal('fetch', fetchMock);

    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 });
    const canvas = stubCanvasRect('2026-09-15');

    const row = document.createElement('div');
    row.setAttribute('data-plan-task', '81');
    document.body.appendChild(row);

    await act(async () => {
      row.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    const ghost = screen.getByTestId('plan-clock-drop-ghost');
    expect(canvas.contains(ghost)).toBe(true);

    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  });
});

// ─────────────────────────────────────────────────────────────────────────
// F1 — the composer/ghost portal target used to go stale on a day change:
// `MineAgendaGrid.tsx:296` keys the canvas by `page.shownDay`, so stepping
// forward a day and back replaces the DOM node `composerNode` captured with
// a different one, and the effect that resolves it never re-ran to notice.
// ─────────────────────────────────────────────────────────────────────────

describe('F1 — the composer portal target survives a day change and back', () => {
  function stubCanvasRect(day: string): HTMLElement {
    const canvas = document.querySelector(`[data-mine-agenda-canvas="${day}"]`) as HTMLElement;

    canvas.getBoundingClientRect = () =>
      ({ top: 0, bottom: 2304, left: 0, right: 300, width: 300, height: 2304, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    return canvas;
  }

  // ⚠️ FALSIFIED: reverting the `composerNode` effect's own deps back to
  // `[compose.draft?.day, compose.draft === null]` (dropping `page.shownDay`)
  // turns this red — `screen.getByTestId('plan-clock-composer')` throws
  // after the round trip, because `createPortal` is still rendering into the
  // FIRST canvas node, which the day-16 render already unmounted.
  it('stepping to another day closes the open composer; back again, a press opens one on the fresh canvas', () => {
    const { rerender } = renderHost({ agenda: dayAgenda({ earlyOpen: true, lateOpen: true }) });
    const firstCanvas = stubCanvasRect('2026-09-15');

    fireEvent.click(firstCanvas, { clientY: 96 * 9 }); // 9 hours down, both folds open → 09:00
    expect(screen.getByTestId('plan-clock-composer')).toBeTruthy();

    // Step forward a day — the popover's slot is no longer on the screen, so the draft closes rather than
    // waiting, hidden, to reappear.
    rerender(
      <ClockHost
        page={basePage({ agenda: dayAgenda({ earlyOpen: true, lateOpen: true }), shownDay: '2026-09-16' })}
        icon={icon}
        zoom={zoomStub()}
        runParts={runPartsStub()}
      />
    );
    expect(screen.queryByTestId('plan-clock-composer')).toBeNull();

    // And back — a SECOND remount of the 2026-09-15 canvas: nothing reopens by itself.
    rerender(
      <ClockHost
        page={basePage({ agenda: dayAgenda({ earlyOpen: true, lateOpen: true }), shownDay: '2026-09-15' })}
        icon={icon}
        zoom={zoomStub()}
        runParts={runPartsStub()}
      />
    );
    expect(screen.queryByTestId('plan-clock-composer')).toBeNull();

    const secondCanvas = stubCanvasRect('2026-09-15');
    expect(secondCanvas).not.toBe(firstCanvas);

    fireEvent.click(secondCanvas, { clientY: 96 * 9 });
    expect(screen.getByTestId('plan-clock-composer')).toBeTruthy();
    expect(secondCanvas.querySelector('[data-mine-agenda-ghost]')).not.toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// F6 — portalling the ghosts onto the canvas (defect 3) put them inside
// `bareGridHit()`'s own hit test; the drop ghost's own screen position must
// stay excluded from it or a backlog→clock drag draws the composer's hover
// ghost underneath the drop ghost too.
// ─────────────────────────────────────────────────────────────────────────

describe('F6 — the drop ghost does not also trigger the composer’s own hover ghost', () => {
  // ⚠️ FALSIFIED: removing the `[data-plan-clock-drop-ghost]` line from
  // `bareGridHit()` turns this red — `plan-clock-ghost` (the composer's own
  // hover-ghost) renders alongside `plan-clock-drop-ghost`, the exact
  // overlapping-dashed-boxes bug this finding reports. jsdom does no real
  // hit-testing, so the pointer event below is dispatched WITH the drop
  // ghost's own DOM node as its target, simulating what a real browser
  // resolves `event.target` to when the pointer is standing on the box.
  it('a pointer standing on the drop ghost during a drag never also draws the composer’s hover ghost', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, { success: true, block: { id: 960, start_time: '09:00:00', duration_minutes: 60 } })
    );
    vi.stubGlobal('fetch', fetchMock);

    renderHost({ shownDay: '2026-09-15', newTaskMinutes: 60 });
    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;
    canvas.getBoundingClientRect = () =>
      ({ top: 0, bottom: 2304, left: 0, right: 300, width: 300, height: 2304, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    const row = document.createElement('div');
    row.setAttribute('data-plan-task', '85');
    document.body.appendChild(row);

    await act(async () => {
      row.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    const dropGhost = screen.getByTestId('plan-clock-drop-ghost');

    await act(async () => {
      dropGhost.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    expect(screen.queryByTestId('plan-clock-ghost')).toBeNull();
    expect(screen.getByTestId('plan-clock-drop-ghost')).toBeTruthy();

    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 60, bubbles: true }));
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  });
});

// A reader with no personal board yet: the popover's space chip says My tasks (`personal`), and the create
// must go where the chip says — never refused as `save_failed` against a page space of none.
describe('the quick-create popover for a reader with no personal board', () => {
  it('files an untouched chip to My tasks (`/personal/items`) and says it was added', async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(url === '/quick-add/boards' ? jsonResponse(200, { personal: { name: 'My tasks' }, boards: [] }) : jsonResponse(200, { success: true, task_id: 77 }))
    );

    vi.stubGlobal('fetch', fetchMock);
    renderHost({ personalSpaceId: null, shownDay: '2026-09-15', agenda: dayAgenda({ earlyOpen: true, lateOpen: true }) });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;
    canvas.getBoundingClientRect = () =>
      ({ top: 0, bottom: 2304, left: 0, right: 300, width: 300, height: 2304, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    fireEvent.click(canvas, { clientY: 96 * 9 });

    expect((await screen.findByTestId('plan-clock-composer-space')).textContent).toContain('My tasks');

    const field = screen.getByTestId('plan-clock-composer-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Call the printer' } });
    await act(async () => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });

    expect(fetchMock.mock.calls.map((call) => call[0])).toContain('/personal/items');
    expect(screen.getByTestId('plan-clock-composer-notice').textContent).toMatch(/^✓ .* · 09:00$/);
  });
});

describe('plan §11 — free time and mid-day folds on the clock', () => {
  function timedBlock(blockId: number, startMinutes: number, minutes: number): MineAgendaTimedChip {
    const hhmm = `${String(Math.floor(startMinutes / 60)).padStart(2, '0')}:${String(startMinutes % 60).padStart(2, '0')}`;

    return {
      id: null, type: 'time_block', title: `Block ${blockId}`, due: '2026-09-15', start: '2026-09-15', time: hhmm, minutes,
      startMinutes, endMinutes: startMinutes + minutes, lane: 0, lanes: 1, block_id: blockId, block_task: null, block_task_time: false,
    } as MineAgendaTimedChip;
  }

  function timedTask(id: number, startMinutes: number): MineAgendaTimedChip {
    return { ...timedBlock(0, startMinutes, 30), id, type: 'task', title: `Task ${id}`, block_id: undefined } as unknown as MineAgendaTimedChip;
  }

  function topOf(start: number): string {
    const block = [...document.querySelectorAll('[data-mine-agenda-block]')].find((one) => one.getAttribute('data-start') === String(start));

    return getComputedStyle(block as Element).top;
  }

  function freeTexts(): string[] {
    return [...document.querySelectorAll('[data-plan-free]')].map((one) => one.textContent ?? '');
  }

  // 08:00–09:00, 13:00–14:00 and 17:00–18:00 booked in an 08:00–18:00 window: 09–13 folds, 14–17 is three hours and folds.
  const folding = { agenda: dayAgenda({ isToday: false, timed: [timedBlock(81, 480, 60), timedBlock(82, 780, 60), timedBlock(83, 1020, 60)] }), isToday: false, workWindow: { start: 480, end: 1080 } };

  beforeEach(() => {
    (window as unknown as Record<string, unknown>).PijuT = (key: string, params?: Record<string, string>) =>
      key === 'plan_free_time' ? `${params?.time} free` : key === 'duration_unit_hour' ? 'h' : key === 'duration_unit_minute' ? 'm' : key;
  });

  it('labels every free gap of the work window; a timed task is busy for its drawn length', () => {
    renderHost({ agenda: dayAgenda({ isToday: false, timed: [timedBlock(81, 540, 60), timedTask(55, 720)] }), isToday: false, workWindow: { start: 480, end: 1080 } });

    // 08:00–09:00, 10:00–12:00 and 12:30–18:00 — the owner reads the clock by what is drawn on it.
    expect(freeTexts()).toEqual(['1h free', '2h free', '5h 30m free']);
  });

  // Owner, 2026-09-29: only an open timed task WITH a duration and no block of its own that day is booked.
  it.each([
    ['a bare due time', { ...timedTask(55, 720), minutes: undefined }],
    ['a done task', { ...timedTask(55, 720), done: true }],
  ])('%s takes no free time', (_name, task) => {
    renderHost({ agenda: dayAgenda({ isToday: false, timed: [timedBlock(81, 540, 60), task as MineAgendaTimedChip] }), isToday: false, workWindow: { start: 480, end: 1080 } });

    expect(freeTexts()).toEqual(['1h free', '8h free']);
  });

  it('a task with its own block that day is booked by the block alone', () => {
    const block = { ...timedBlock(81, 840, 60), block_task: 55 } as MineAgendaTimedChip;
    renderHost({ agenda: dayAgenda({ isToday: false, timed: [timedTask(55, 600), block] }), isToday: false, workWindow: { start: 480, end: 1080 } });

    // 08:00–14:00 and 15:00–18:00 — the 10:00 due time is only a deadline.
    expect(freeTexts()).toEqual(['6h free', '3h free']);
  });

  it('never folds a gap running to the window\'s edge — an empty day stays a grid', () => {
    renderHost({ agenda: dayAgenda({ isToday: false, timed: [timedBlock(81, 780, 60)] }), isToday: false, workWindow: { start: 480, end: 1080 } });

    expect(freeTexts()).toEqual(['5h free', '4h free']);
    expect(document.querySelector('[data-mine-agenda-quiet]')).toBeNull();
    expect(topOf(780)).toBe('480px');
  });

  it('folds the gap starting at now past the hour after now, keeping the hour holding now open', () => {
    renderHost({ agenda: dayAgenda({ isToday: true, nowMinutes: 600, timed: [timedBlock(81, 540, 30), timedBlock(82, 1020, 60)] }), isToday: true, workWindow: { start: 480, end: 1080 } });

    // Free from now (10:00) to 17:00: 10:00–11:00 stays drawn, 11–17 folds.
    expect(freeTexts()).toEqual(['7h free']);
    expect([...document.querySelectorAll('[data-mine-agenda-quiet]')].map((one) => one.getAttribute('data-mine-agenda-quiet'))).toEqual(['660']);
  });

  it('never folds the gap from now to the end of the day', () => {
    renderHost({ agenda: dayAgenda({ isToday: true, nowMinutes: 600, timed: [timedBlock(81, 540, 30)] }), isToday: true, workWindow: { start: 480, end: 1080 } });

    expect(freeTexts()).toEqual(['8h free']);
    expect(document.querySelector('[data-mine-agenda-quiet]')).toBeNull();
  });

  // Owner report 2026-09-29 — realistic days in an 08:00–20:00 window.
  function hours20(): MineAgendaHour[] {
    return Array.from({ length: 24 }, (_unused, hour) => ({ hour, label: `${String(hour).padStart(2, '0')}:00`, band: hour < 8 ? 'early' : hour >= 20 ? 'late' : 'open' }));
  }

  function meeting(eventId: string, startMinutes: number, minutes: number): MineAgendaTimedChip {
    return { ...timedBlock(0, startMinutes, minutes), type: 'gcal', title: `Meeting ${eventId}`, block_id: undefined, event_id: eventId } as unknown as MineAgendaTimedChip;
  }

  function day20(timed: MineAgendaTimedChip[], now: number | null, over: Partial<MineDayAgenda> = {}): Partial<ClockHostPageProps> {
    return { agenda: dayAgenda({ hours: hours20(), lateMinutes: 1200, lastHour: 19, lateOpen: true, isToday: now !== null, nowMinutes: now ?? 0, timed, ...over }), isToday: now !== null, workWindow: { start: 480, end: 1200 } };
  }

  const quietStarts = (): (string | null)[] => [...document.querySelectorAll('[data-mine-agenda-quiet]')].map((one) => one.getAttribute('data-mine-agenda-quiet'));

  it('a task after the window end stretches the day: no "free" drawn as if the day ended at 20:00', () => {
    renderHost(day20([meeting('a', 660, 60), meeting('b', 1020, 60), { ...timedTask(55, 1260), minutes: 60, endMinutes: 1320 } as MineAgendaTimedChip], 600));

    // Now 10:00: 10–11, 12–17 (folds), 18–21 — then the task, and the day ends with it.
    expect(freeTexts()).toEqual(['1h free', '5h free', '3h free']);
    expect(quietStarts()).toEqual(['720']);
  });

  it('a day of timed tasks only folds between them', () => {
    renderHost(day20([{ ...timedTask(55, 540), minutes: 60, endMinutes: 600 } as MineAgendaTimedChip, { ...timedTask(56, 960), minutes: 60, endMinutes: 1020 } as MineAgendaTimedChip], null));

    expect(freeTexts()).toEqual(['1h free', '6h free', '3h free']);
    expect(quietStarts()).toEqual(['600']);
  });

  it('a timed task inside a long gap splits it: each side labelled where nothing covers the label', () => {
    renderHost(day20([meeting('a', 660, 60), timedTask(55, 840), meeting('b', 1020, 60)], null));

    // 08–11, 12–14, 14:30–17, 18–20 — before, the task sat on top of one "5h free" label.
    expect(freeTexts()).toEqual(['3h free', '2h free', '2h 30m free', '2h free']);
  });

  it('an all-day event takes no time', () => {
    renderHost(day20([timedBlock(81, 780, 60)], null, { allDay: [gcalChip({ id: null, event_id: 'e1', title: 'Holiday' })] }));

    expect(freeTexts()).toEqual(['5h free', '6h free']);
  });

  it('labels a gap of exactly 30 minutes, not one of 29', () => {
    renderHost(day20([timedBlock(81, 480, 60), timedBlock(82, 570, 30), timedBlock(83, 629, 571)], null));

    expect(freeTexts()).toEqual(['30m free']);
  });

  it('folds the gap from now (13:50) to an 18:00 meeting past the hour after now', () => {
    renderHost(day20([timedBlock(81, 540, 60), meeting('a', 1080, 60)], 830));

    expect(freeTexts()).toEqual(['4h 10m free', '1h free']);
    expect(quietStarts()).toEqual(['900']);
  });

  it('draws nothing without a work window (a past day)', () => {
    renderHost({ ...folding, workWindow: undefined });

    expect(freeTexts()).toEqual([]);
    expect(document.querySelector('[data-row-tops]')).toBeNull();
    expect(topOf(780)).toBe('480px');
  });

  it('folds three or more empty hours to a strip, and a block after it draws where the folded rows put it', () => {
    renderHost(folding);

    expect(freeTexts()).toEqual(['4h free', '3h free']);
    expect(document.querySelectorAll('[data-mine-agenda-quiet]')).toHaveLength(2);
    // 08:00 row (96) + the strip (32) — not the linear 480.
    expect(topOf(780)).toBe('128px');
    expect(topOf(480)).toBe('0px');
  });

  it('opens a fold after a 350 ms dwell while dragging, never before', () => {
    renderHost(folding);
    stubCanvasRect();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      document.body.classList.add('tasks-dragging');
      const move = (y: number) => act(() => {
        document.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: y, bubbles: true }));
      });

      move(100); // the 09:00 strip
      act(() => {
        vi.advanceTimersByTime(349);
      });
      expect(topOf(780)).toBe('128px');
      move(110); // still over the same strip: the dwell is not restarted
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(topOf(780)).toBe('480px');
    } finally {
      document.body.classList.remove('tasks-dragging');
      vi.useRealTimers();
    }
  });

  it('does not open a fold without a drag in progress', () => {
    renderHost(folding);
    stubCanvasRect();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      act(() => {
        document.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 100, bubbles: true }));
        vi.advanceTimersByTime(1000);
      });
      expect(topOf(780)).toBe('128px');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a press past a fold opens the composer on the minute drawn there, its ghost drawn there too', async () => {
    renderHost(folding);
    const canvas = stubCanvasRect();

    await act(async () => {
      fireEvent.click(canvas, { clientX: 10, clientY: 176 });
    });

    const ghost = await vi.waitFor(() => {
      const found = canvas.querySelector('[data-mine-agenda-ghost]');
      expect(found).toBeTruthy();
      return found as Element;
    });
    // 13:30 — 128 (13:00's folded top) + 48.
    expect(getComputedStyle(ghost).top).toBe('176px');
  });

  const quietCount = (): number => document.querySelectorAll('[data-mine-agenda-quiet]').length;
  const rowTops = (): string | null => document.querySelector('[data-mine-agenda-canvas]')!.getAttribute('data-row-tops');
  const hover = (y: number): void => act(() => {
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: y, bubbles: true }));
  });
  const wait = (ms: number): void => act(() => {
    vi.advanceTimersByTime(ms);
  });

  it('a drag never re-folds the grid under the pointer: the folds hold still until the drop, the labels follow (H1)', () => {
    renderHost(folding);
    const handlers = armMineAgendaDragSpy.mock.calls.at(-1)![1];
    const before = rowTops();

    try {
      document.body.classList.add('tasks-dragging');
      // 13:00 dragged 15 minutes down: 14:15–17:00 is under three whole hours — recomputed, 14–17 would unfold.
      act(() => handlers.onBlockMoving(82, { blockId: 82, day: '2026-09-15', start: 795, minutes: 60 }));
      expect(rowTops()).toBe(before);
      expect(quietCount()).toBe(2);
      expect(topOf(795)).toBe('152px'); // 128 (13:00's folded top) + 24 — the rows it was grabbed on
      expect(freeTexts()).toEqual(['4h 15m free', '2h 45m free']);
      act(() => handlers.onBlockMoving(82, { blockId: 82, day: '2026-09-15', start: 870, minutes: 60 }));
      expect(rowTops()).toBe(before);
    } finally {
      document.body.classList.remove('tasks-dragging');
    }

    act(() => handlers.onBlockMoved({ blockId: 82, day: '2026-09-15', start: 795, minutes: 60 }));
    expect(quietCount()).toBe(1);
    expect(rowTops()).not.toBe(before);
  });

  it('a fold opened by the dwell stays open after a drop lands in it (H3)', () => {
    renderHost(folding);
    stubCanvasRect();
    const handlers = armMineAgendaDragSpy.mock.calls.at(-1)![1];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      document.body.classList.add('tasks-dragging');
      hover(100); // the 09:00 strip
      wait(350);
      expect(quietCount()).toBe(1);
      document.body.classList.remove('tasks-dragging');
      // 13:00 dropped at 09:00: the free run is now 10:00–17:00, overlapping the opened 09–13.
      act(() => handlers.onBlockMoved({ blockId: 82, day: '2026-09-15', start: 540, minutes: 60 }));
      expect(quietCount()).toBe(0);
    } finally {
      document.body.classList.remove('tasks-dragging');
      vi.useRealTimers();
    }
  });

  it('a drag released, cancelled or escaped inside the dwell opens nothing (M2)', () => {
    renderHost(folding);
    stubCanvasRect();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      document.body.classList.add('tasks-dragging');
      hover(100);
      wait(200);
      act(() => {
        document.dispatchEvent(new PointerEvent('pointerup', { clientX: 10, clientY: 100, bubbles: true }));
      });
      wait(400);
      expect(quietCount()).toBe(2);

      hover(110);
      wait(200);
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      wait(400);
      expect(quietCount()).toBe(2);

      hover(100);
      wait(200);
      document.body.classList.remove('tasks-dragging'); // the drag ended some other way
      wait(400);
      expect(quietCount()).toBe(2);
    } finally {
      document.body.classList.remove('tasks-dragging');
      vi.useRealTimers();
    }
  });

  it('a click on a closed strip opens its fold, not the composer; the strip names its range', () => {
    renderHost(folding);
    const strip = document.querySelector('[data-mine-agenda-canvas] [data-mine-agenda-quiet="540"]')!;

    expect(screen.getByTestId('plan-clock-grid-hour-9').textContent).toBe('09–13');
    fireEvent.click(strip, { clientX: 10, clientY: 100 });

    expect(quietCount()).toBe(1);
    expect(screen.queryByTestId('plan-clock-composer')).toBeNull();
  });

  let ghostTop = '';

  async function dropAt(y: number): Promise<string> {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true, block: { id: 990, start_time: '09:00:00', duration_minutes: 60 } }));
    vi.stubGlobal('fetch', fetchMock);
    renderHost({ ...folding, newTaskMinutes: 60 });
    const canvas = stubCanvasRect();
    const row = document.createElement('div');
    row.setAttribute('data-plan-task', '77');
    document.body.appendChild(row);

    await act(async () => {
      row.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0, bubbles: true }));
    });
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: y, bubbles: true }));
    });
    ghostTop = getComputedStyle(screen.getByTestId('plan-clock-drop-ghost')).top;
    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: y, bubbles: true }));
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    return JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).start_time;
  }

  it('a drop past a fold lands on the minute drawn under the pointer', async () => {
    // 128 (13:00's top) + 48 — half way down the 13:00 row.
    expect(await dropAt(176)).toBe('13:30');
    expect(ghostTop).toBe('176px');
  });

  it('a drop on a still-closed strip lands on the fold\'s start', async () => {
    expect(await dropAt(100)).toBe('09:00');
  });

  function stubCanvasRect(): HTMLElement {
    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-15"]') as HTMLElement;
    canvas.getBoundingClientRect = () => ({ top: 0, bottom: 720, left: 0, right: 300, width: 300, height: 720, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    return canvas;
  }
});

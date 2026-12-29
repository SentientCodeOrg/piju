/**
 * `/mine`'s calendar span (bar) engine: the date arithmetic ported from
 * `span-dates.js`, and the pointer/keyboard gestures `calendar-span.js` binds
 * directly (this file is NOT an `enableDrag()` client, so — unlike
 * `chipDrag.test.ts` — `web/drag/engine.ts`/`window.TasksDrag.enable` is never mocked;
 * the real `pointerdown`/`pointermove`/`pointerup`/`keydown` listeners this
 * file installs are exercised with real DOM events).
 *
 * ⚠️ jsdom HAS NO `elementFromPoint` AND NO `setPointerCapture` — the same
 * gap `Rail.test.tsx` documents and stubs around (`Rail.test.tsx:421-434`).
 * `document.elementFromPoint` is reassigned per test to the day cell the
 * scenario means the pointer to be over; `setPointerCapture` is polyfilled
 * as a no-op on the bar fixture, matching `Rail.tsx:485-489`'s own
 * try/caught call on the other side.
 *
 * ⚠️ `MineCalendarChip.tsx` LANDED AS THIS FILE WAS BEING WRITTEN, and its
 * own docblock independently declares `data-can-edit`/`data-start`/
 * `data-due` load-bearing for "whichever engine batch C forks" — the
 * identical three markers this file forked them for. The "real markup"
 * block near the end of this file renders it for real, with a `segment`
 * prop, and confirms `MINE_CAL_SPAN_SELECTOR`/`MINE_CAL_SPAN_GRIP_SELECTOR`/
 * `data-start`/`data-due` against the actual component. `MineCalendarGrid
 * .tsx` (the day cells `cellAt()` hit-tests) ALSO landed, later still —
 * spot-checked directly: `data-mine-cal-day="{ymd}"` on the cell is exactly
 * what `armMineSpanDrag()` reads back off `document.elementFromPoint()`.
 * `calendarFixture()` below is kept as a hand-built grid of day cells for the
 * GESTURE tests (a full `MineCalendarGrid` render buys nothing there — this
 * file drives raw pointer/keyboard events, not a rendered layout), built
 * only from contract §0 plus this file's own declared, non-§0 markers —
 * `data-start`/`data-due`/`data-mine-cal-span-*` — named in this batch's
 * report and now independently confirmed against the real chip component.
 *
 * ⚠️ WHAT THIS FILE CANNOT PROVE, NAMED RATHER THAN LEFT IMPLICIT: real
 * pointer capture (`setPointerCapture` is a no-op stub here, so this suite
 * cannot show a gesture surviving the pointer leaving the bar's own
 * boundaries), the edge-scroll drift loop under an ACTUAL scroll (jsdom
 * computes no layout, so `groundY()`/`edgeScroll()` are exercised only as
 * mocked functions, never against a real scrollable pane), and the
 * `data-mine-cal-span-dragging` hit-test lift's own CSS half (whether spans
 * actually go `pointer-events: none` in a real paint — that rule does not
 * exist yet, see this batch's report). All three need a real browser.
 */

import { render, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../seams', () => ({ flash: vi.fn(), markTaskPending: vi.fn() }));

import { flash, markTaskPending } from '../../../seams';
import { MineCalendarChip, type MineCalendarChipProps, type MineCalendarChipVocabulary } from '../../../../ui/app/mine/MineCalendarChip';
import {
  armMineSpanDrag,
  disarmMineSpanDrag,
  MINE_CAL_DAY_SELECTOR,
  MINE_CAL_SPAN_GRIP_SELECTOR,
  MINE_CAL_SPAN_SELECTOR,
  MINE_CAL_SPAN_THRESHOLD,
  mineSpanChanges,
  mineSpanDaysBetween,
  mineSpanFor,
  mineSpanKeyed,
  mineSpanPayloadFor,
  mineSpanResized,
  mineSpanShifted,
  type MineSpanDragHandlers,
} from '../spanDrag';

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

/** One grid, one day per `days`, one bar spanning `start`..`due` sitting in the FIRST of those day cells (mirrors Blade: a bar "belongs" to the cell it begins in). */
function calendarFixture(days: string[], start: string, due: string, canEdit = '1'): { grid: HTMLElement; bar: HTMLElement; gripStart: HTMLElement; gripEnd: HTMLElement; cellFor: (day: string) => HTMLElement } {
  const grid = document.createElement('div');
  grid.setAttribute('data-mine-cal-grid', '');

  const cells = new Map<string, HTMLElement>();

  for (const day of days) {
    const cell = document.createElement('div');
    cell.setAttribute('data-mine-cal-day', day);
    grid.appendChild(cell);
    cells.set(day, cell);
  }

  const bar = document.createElement('div');
  bar.setAttribute('data-mine-cal-span', '');
  bar.setAttribute('data-task-id', '701');
  bar.setAttribute('data-can-edit', canEdit);
  bar.setAttribute('data-start', start);
  bar.setAttribute('data-due', due);
  // jsdom implements neither — see this file's own top docblock.
  (bar as unknown as { setPointerCapture: () => void }).setPointerCapture = () => undefined;

  const gripStart = document.createElement('div');
  gripStart.setAttribute('data-mine-cal-span-grip', 'start');
  bar.appendChild(gripStart);

  const gripEnd = document.createElement('div');
  gripEnd.setAttribute('data-mine-cal-span-grip', 'end');
  bar.appendChild(gripEnd);

  cells.get(days[0])?.appendChild(bar);
  document.body.appendChild(grid);

  return { grid, bar, gripStart, gripEnd, cellFor: (day: string) => cells.get(day)! };
}

function handlers(overrides: Partial<MineSpanDragHandlers> = {}): MineSpanDragHandlers {
  return { onSpanMoving: vi.fn(), onSpanMoved: vi.fn(), onSpanQueued: vi.fn(), onSpanRefused: vi.fn(), ...overrides };
}

function pointerEvent(type: string, init: { clientX?: number; clientY?: number; pointerId?: number; button?: number; shiftKey?: boolean; altKey?: boolean } = {}): PointerEvent {
  return new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, pointerId: 1, ...init });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  delete (document as unknown as Record<string, unknown>).elementFromPoint;
  document.body.innerHTML = '';
});

describe('pure arithmetic — span-dates.js ported', () => {
  it('mineSpanDaysBetween is negative when the second date is earlier', () => {
    expect(mineSpanDaysBetween('2026-09-10', '2026-09-12')).toBe(2);
    expect(mineSpanDaysBetween('2026-09-12', '2026-09-10')).toBe(-2);
  });

  it('mineSpanShifted moves BOTH dates by the same amount — the length is the point', () => {
    expect(mineSpanShifted('2026-09-10', '2026-09-12', 3)).toEqual({ startDate: '2026-09-13', dueDate: '2026-09-15' });
  });

  it('mineSpanShifted refuses a non-finite or null day count', () => {
    expect(mineSpanShifted('2026-09-10', '2026-09-12', null)).toBeNull();
    expect(mineSpanShifted('2026-09-10', '2026-09-12', Number.NaN)).toBeNull();
  });

  it('mineSpanResized on the start end clamps at the due date rather than crossing it', () => {
    // Dragged the start PAST the due date — clamps to a one-day bar, never fails.
    expect(mineSpanResized('2026-09-10', '2026-09-12', 'start', '2026-09-20')).toEqual({
      startDate: '2026-09-12',
      dueDate: '2026-09-12',
    });
    expect(mineSpanResized('2026-09-10', '2026-09-12', 'start', '2026-09-11')).toEqual({
      startDate: '2026-09-11',
      dueDate: '2026-09-12',
    });
  });

  it('mineSpanResized on the end clamps at the start date rather than crossing it', () => {
    expect(mineSpanResized('2026-09-10', '2026-09-12', 'end', '2026-09-01')).toEqual({
      startDate: '2026-09-10',
      dueDate: '2026-09-10',
    });
  });

  it('mineSpanChanges is false for a payload identical to where the bar already is — a drag that lands where it began is a click', () => {
    expect(mineSpanChanges({ startDate: '2026-09-10', dueDate: '2026-09-12' }, '2026-09-10', '2026-09-12')).toBe(false);
    expect(mineSpanChanges({ startDate: '2026-09-11', dueDate: '2026-09-12' }, '2026-09-10', '2026-09-12')).toBe(true);
    expect(mineSpanChanges(null, '2026-09-10', '2026-09-12')).toBe(false);
  });

  it('mineSpanFor moves the whole pair for a body drag (edge: null) and one end for a grip drag', () => {
    const body = mineSpanFor({ day: '2026-09-13', fromDay: '2026-09-10', edge: null, start: '2026-09-10', due: '2026-09-12' });
    expect(body).toEqual({ startDate: '2026-09-13', dueDate: '2026-09-15' });

    const grip = mineSpanFor({ day: '2026-09-09', fromDay: '2026-09-10', edge: 'start', start: '2026-09-10', due: '2026-09-12' });
    expect(grip).toEqual({ startDate: '2026-09-09', dueDate: '2026-09-12' });
  });

  it('mineSpanFor is null before the gesture has settled on any day', () => {
    expect(mineSpanFor({ day: null, fromDay: '2026-09-10', edge: null, start: '2026-09-10', due: '2026-09-12' })).toBeNull();
  });

  it('mineSpanPayloadFor is null unless the gesture actually moved AND changed something', () => {
    expect(
      mineSpanPayloadFor({ moved: false, day: '2026-09-13', fromDay: '2026-09-10', edge: null, start: '2026-09-10', due: '2026-09-12' })
    ).toBeNull();
    expect(
      mineSpanPayloadFor({ moved: true, day: '2026-09-10', fromDay: '2026-09-10', edge: null, start: '2026-09-10', due: '2026-09-12' })
    ).toBeNull();
    expect(
      mineSpanPayloadFor({ moved: true, day: '2026-09-13', fromDay: '2026-09-10', edge: null, start: '2026-09-10', due: '2026-09-12' })
    ).toEqual({ startDate: '2026-09-13', dueDate: '2026-09-15' });
  });

  describe('mineSpanKeyed — modifiers, not bare arrows', () => {
    it('Shift+ArrowRight moves the whole bar one day, keeping its length', () => {
      expect(mineSpanKeyed({ key: 'ArrowRight', shiftKey: true, altKey: false }, '2026-09-10', '2026-09-12')).toEqual({
        startDate: '2026-09-11',
        dueDate: '2026-09-13',
      });
    });

    it('Shift+ArrowLeft moves the whole bar back one day', () => {
      expect(mineSpanKeyed({ key: 'ArrowLeft', shiftKey: true, altKey: false }, '2026-09-10', '2026-09-12')).toEqual({
        startDate: '2026-09-09',
        dueDate: '2026-09-11',
      });
    });

    it('Alt+ArrowRight resizes the due end only, by how long the work takes', () => {
      expect(mineSpanKeyed({ key: 'ArrowRight', shiftKey: false, altKey: true }, '2026-09-10', '2026-09-12')).toEqual({
        startDate: '2026-09-10',
        dueDate: '2026-09-13',
      });
    });

    it('a bare arrow, or both modifiers together, is not one of the four this understands', () => {
      expect(mineSpanKeyed({ key: 'ArrowRight', shiftKey: false, altKey: false }, '2026-09-10', '2026-09-12')).toBeNull();
      expect(mineSpanKeyed({ key: 'ArrowRight', shiftKey: true, altKey: true }, '2026-09-10', '2026-09-12')).toBeNull();
      expect(mineSpanKeyed({ key: 'Enter', shiftKey: true, altKey: false }, '2026-09-10', '2026-09-12')).toBeNull();
    });
  });
});

describe('the §0 (plus this file\'s own declared) selectors — proving they match the vocabulary (fixture, not a real render)', () => {
  it('MINE_CAL_SPAN_SELECTOR matches the bar, and MINE_CAL_SPAN_GRIP_SELECTOR matches both grips', () => {
    const { grid } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-12');

    expect(grid.querySelectorAll(MINE_CAL_SPAN_SELECTOR).length).toBe(1);
    expect(grid.querySelectorAll(MINE_CAL_SPAN_GRIP_SELECTOR).length).toBe(2);
  });

  it('MINE_CAL_DAY_SELECTOR matches every day cell', () => {
    const { grid } = calendarFixture(['2026-09-10', '2026-09-11'], '2026-09-10', '2026-09-11');

    expect(grid.querySelectorAll(MINE_CAL_DAY_SELECTOR).length).toBe(2);
  });
});

describe('the real markup — the BAR itself, rendered from the actual MineCalendarChip.tsx (its own docblock names data-can-edit/data-start/data-due as load-bearing for this exact file, independently)', () => {
  function vocabulary(): MineCalendarChipVocabulary {
    return {
      rowMenu: 'Row menu',
      typeMilestone: 'Milestone',
      typeApproval: 'Approval',
      googleEvent: 'Calendar',
      timeBlock: 'Time block',
      repeats: 'Repeats',
      timeBlockDone: 'Done',
      priorityUrgent: 'Urgent',
      priorityHigh: 'High',
      priorityMedium: 'Medium',
      priorityLow: 'Low',
    };
  }

  function barChipProps(overrides: Partial<MineCalendarChipProps['chip']> = {}): MineCalendarChipProps {
    return {
      chip: {
        taskId: 701,
        eventId: null,
        blockId: null,
        title: 'A fortnight of work',
        due: '2026-09-12',
        start: '2026-09-10',
        time: null,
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
        ...overrides,
      },
      segment: { cells: 3, starts: true, ends: true },
      vocabulary: vocabulary(),
      icon: (glyph) => glyph,
      onOpen: () => undefined,
    };
  }

  it('matches MINE_CAL_SPAN_SELECTOR and carries the real data-start/data-due this engine reads', () => {
    const { container } = render(<MineCalendarChip {...barChipProps()} />);

    const bar = container.querySelector(MINE_CAL_SPAN_SELECTOR);

    expect(bar).not.toBeNull();
    expect(bar?.getAttribute('data-task-id')).toBe('701');
    expect(bar?.getAttribute('data-start')).toBe('2026-09-10');
    expect(bar?.getAttribute('data-due')).toBe('2026-09-12');
  });

  it('draws BOTH grips (segment.starts AND segment.ends), matching MINE_CAL_SPAN_GRIP_SELECTOR with the right values', () => {
    const { container } = render(<MineCalendarChip {...barChipProps()} />);

    const grips = container.querySelectorAll(MINE_CAL_SPAN_GRIP_SELECTOR);

    expect(grips.length).toBe(2);
    expect(Array.from(grips).map((el) => el.getAttribute('data-mine-cal-span-grip')).sort()).toEqual(['end', 'start']);
  });

  it('draws NO grip on the end the segment does not own — a continuation clipped by the window', () => {
    const { container } = render(<MineCalendarChip {...barChipProps()} segment={{ cells: 2, starts: false, ends: true }} />);

    const grips = container.querySelectorAll(MINE_CAL_SPAN_GRIP_SELECTOR);

    expect(grips.length).toBe(1);
    expect(grips[0]?.getAttribute('data-mine-cal-span-grip')).toBe('end');
  });

  it('a non-editable bar draws no grips at all — nothing for this engine to arm a gesture on', () => {
    const { container } = render(<MineCalendarChip {...barChipProps({ canEdit: false })} />);

    expect(container.querySelectorAll(MINE_CAL_SPAN_GRIP_SELECTOR).length).toBe(0);
  });
});

describe('permission — fail-closed, borrowed from chipDrag.ts\'s own rule', () => {
  it('a bar with no data-can-edit="1" never arms a gesture at all', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11', '0');
    const onSpanMoving = vi.fn();

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanMoving }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 100, clientY: 0 }));

    expect(onSpanMoving).not.toHaveBeenCalled();
  });
});

describe('a body drag', () => {
  it('does nothing under MINE_CAL_SPAN_THRESHOLD', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');
    const onSpanMoving = vi.fn();

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanMoving }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: MINE_CAL_SPAN_THRESHOLD, clientY: 0 }));

    expect(onSpanMoving).not.toHaveBeenCalled();
  });

  it('reports the shifted pair once the pointer settles over a new day, past threshold', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'], '2026-09-10', '2026-09-11');
    const onSpanMoving = vi.fn();

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanMoving }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));

    document.elementFromPoint = () => cellFor('2026-09-13');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));

    expect(onSpanMoving).toHaveBeenCalledWith(701, { startDate: '2026-09-13', dueDate: '2026-09-14' });
    expect(grid.hasAttribute('data-mine-cal-span-dragging')).toBe(true);
    expect(bar.hasAttribute('data-mine-cal-span-resizing')).toBe(true);
    expect(cellFor('2026-09-13').hasAttribute('data-mine-cal-span-target')).toBe(true);
    expect(cellFor('2026-09-10').hasAttribute('data-mine-cal-span-target')).toBe(false);
  });

  it('posts the exact body, headers and URL on release, and clears the dragging/resizing markers', async () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'], '2026-09-10', '2026-09-11');
    const onSpanMoved = vi.fn();
    const fetching = answering(200, { success: true, start_date: '2026-09-13', due_date: '2026-09-14' });

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanMoved }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-13');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    // ⚠️ `waitFor`, NOT A FIXED `await Promise.resolve()` COUNT — the
    // pointerup handler's own `commit()` runs detached (a DOM listener
    // cannot be awaited by its dispatcher), and `post()`'s own microtask
    // depth is not this test's to pin down.
    await waitFor(() => expect(onSpanMoved).toHaveBeenCalled());

    expect(fetching).toHaveBeenCalledTimes(1);
    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/701/schedule');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ start_date: '2026-09-13', due_date: '2026-09-14' });

    const reqHeaders = init.headers as Record<string, string>;
    expect(reqHeaders['X-Offline-Queue']).toBe('1');

    expect(grid.hasAttribute('data-mine-cal-span-dragging')).toBe(false);
    expect(bar.hasAttribute('data-mine-cal-span-resizing')).toBe(false);
    expect(onSpanMoved).toHaveBeenCalledWith({ taskId: 701, startDate: '2026-09-13', dueDate: '2026-09-14' });
  });

  it('writes nothing, and clears the preview, for a drag that lands where it began', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');
    const onSpanMoving = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanMoving }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-10');
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 0, clientY: 0 }));

    expect(fetching).not.toHaveBeenCalled();
    expect(onSpanMoving).toHaveBeenLastCalledWith(701, null);
  });
});

describe('the host\'s own repaint unmounts the bar mid-gesture — drag review #3', () => {
  /**
   * Builds a fresh `[data-mine-cal-span]` node with the SAME identity as
   * `calendarFixture()`'s own bar — exactly what `CalendarHost.tsx`'s
   * `spanRowsFor()` mounts on the day a candidate range now covers, once
   * `onSpanMoving` schedules the optimistic repaint. `setPointerCapture` is
   * spied rather than a bare no-op, so a test can prove capture was
   * re-armed on THIS node specifically.
   */
  function replacementBar(start: string, due: string): { node: HTMLElement; captured: number[] } {
    const node = document.createElement('div');
    const captured: number[] = [];

    node.setAttribute('data-mine-cal-span', '');
    node.setAttribute('data-task-id', '701');
    node.setAttribute('data-can-edit', '1');
    node.setAttribute('data-start', start);
    node.setAttribute('data-due', due);
    (node as unknown as { setPointerCapture: (id: number) => void }).setPointerCapture = (id: number) => {
      captured.push(id);
    };

    return { node, captured };
  }

  it('re-acquires pointer capture on the fresh node once the held one is unmounted, and moves the -resizing mark onto it', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'], '2026-09-10', '2026-09-11');

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers());

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));

    // The gesture has started (armed on the ORIGINAL node); now simulate
    // exactly what `CalendarHost.tsx`'s optimistic repaint does on the very
    // first `onSpanMoving` this drag already caused: the old node is
    // unmounted from its day, and a fresh one (same task id, same
    // start/due) is mounted on the NEW day.
    const { node: replacement, captured } = replacementBar('2026-09-10', '2026-09-11');

    bar.remove();
    cellFor('2026-09-13').appendChild(replacement);

    document.elementFromPoint = () => cellFor('2026-09-13');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));

    // The engine noticed `drag.bar` had gone stale (`!bar.isConnected`),
    // found the replacement by task id, re-armed capture on it, and applied
    // the resizing mark there instead of on the orphaned original.
    expect(captured).toEqual([1]);
    expect(replacement.hasAttribute('data-mine-cal-span-resizing')).toBe(true);
    expect(bar.hasAttribute('data-mine-cal-span-resizing')).toBe(false);
  });

  it('in the strip, a bar redrawn in two panes is re-acquired in the pane under the pointer, not the first', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'], '2026-09-10', '2026-09-11');
    const panes = ['week:2026-09-07', 'week:2026-09-14'].map((key) => {
      const pane = document.createElement('div');

      pane.setAttribute('data-mine-cal-page', key);
      grid.append(pane);

      return pane;
    });

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers());
    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));

    const first = replacementBar('2026-09-10', '2026-09-11');
    const second = replacementBar('2026-09-10', '2026-09-11');

    bar.remove();
    panes[0].append(first.node);
    panes[1].append(second.node);
    document.elementFromPoint = () => second.node;
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 60, clientY: 0 }));

    expect(second.captured).toEqual([1]);
    expect(first.captured).toEqual([]);
  });

  it('the write still lands, and targets the CURRENT node for the saving mark and the click-swallow, after a mid-gesture replacement', async () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'], '2026-09-10', '2026-09-11');
    const onSpanMoved = vi.fn();
    const fetching = answering(200, { success: true, start_date: '2026-09-13', due_date: '2026-09-14' });

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanMoved }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));

    const { node: replacement } = replacementBar('2026-09-10', '2026-09-11');

    bar.remove();
    cellFor('2026-09-13').appendChild(replacement);

    document.elementFromPoint = () => cellFor('2026-09-13');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));

    const onBubbledClick = vi.fn();

    grid.addEventListener('click', onBubbledClick);
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    // `-saving` lands on, and comes back off, the CURRENT node — never the
    // orphaned original, which nobody will ever see again.
    expect(replacement.hasAttribute('data-mine-cal-span-saving')).toBe(true);

    await waitFor(() => expect(onSpanMoved).toHaveBeenCalled());

    expect(fetching).toHaveBeenCalledTimes(1);
    expect(replacement.hasAttribute('data-mine-cal-span-saving')).toBe(false);

    // And the click that follows the drop is swallowed on the CURRENT node
    // — the exact bug this finding names: "the drawer opens over the task
    // the reader has just rescheduled" happens when this listener ends up
    // armed on a node nobody will ever click again.
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });

    replacement.dispatchEvent(click);

    expect(onBubbledClick).not.toHaveBeenCalled();
    expect(click.defaultPrevented).toBe(true);
  });
});

describe('a grip drag resizes ONE end only', () => {
  it('the start grip moves the start and leaves the due date alone', async () => {
    const { grid, gripStart, cellFor } = calendarFixture(['2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-12');
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers());

    gripStart.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-08');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    await waitFor(() => expect(fetching).toHaveBeenCalled());

    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
      start_date: '2026-09-08',
      due_date: '2026-09-12',
    });
  });

  it('the end grip moves the due date and leaves the start alone', async () => {
    const { grid, gripEnd, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13', '2026-09-14'], '2026-09-10', '2026-09-12');
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers());

    gripEnd.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-14');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    await waitFor(() => expect(fetching).toHaveBeenCalled());

    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
      start_date: '2026-09-10',
      due_date: '2026-09-14',
    });
  });
});

describe('refusal restores BOTH dates — a span has two ends', () => {
  it('a refused body-move reports the ORIGINAL pair, not just the end the gesture touched', async () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'], '2026-09-10', '2026-09-11');
    const onSpanRefused = vi.fn();
    const onSpanMoving = vi.fn();

    answering(422, { success: false, error: 'Someone else already moved this.' });
    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanRefused, onSpanMoving }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-13');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    await waitFor(() => expect(onSpanRefused).toHaveBeenCalled());

    expect(onSpanRefused).toHaveBeenCalledWith(701, { startDate: '2026-09-10', dueDate: '2026-09-11' }, 'Someone else already moved this.');
    expect(onSpanMoving).toHaveBeenLastCalledWith(701, null);
    expect(flash).toHaveBeenCalledWith('Someone else already moved this.', 'danger');
  });

  it('falls back to the translated span_move_failed when the server names no error', async () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');

    answering(500, {});
    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers());

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    await waitFor(() => expect(flash).toHaveBeenCalled());

    expect(flash).toHaveBeenCalledWith('span_move_failed', 'danger');
  });

  it('a queued write marks the task pending and reports onSpanQueued, never onSpanRefused', async () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');
    const onSpanQueued = vi.fn();
    const onSpanRefused = vi.fn();

    answering(202, { success: true, queued: true });
    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanQueued, onSpanRefused }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    await waitFor(() => expect(markTaskPending).toHaveBeenCalled());

    expect(markTaskPending).toHaveBeenCalledWith(701);
    expect(onSpanQueued).toHaveBeenCalledWith(701);
    expect(onSpanRefused).not.toHaveBeenCalled();
  });

  it('durably admits an unreachable span gesture as task.schedule', async () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');
    const onSpanQueued = vi.fn();
    const enqueue = vi.fn().mockResolvedValue(undefined);

    (window as Window & { PijuCommandQueue?: { enqueue: typeof enqueue } }).PijuCommandQueue = { enqueue };
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanQueued }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    await waitFor(() => expect(onSpanQueued).toHaveBeenCalledWith(701));

    expect(enqueue).toHaveBeenCalledWith({
      type: 'task.schedule',
      args: { task_id: 701, start_date: '2026-09-12', due_date: '2026-09-13' },
    });
    delete (window as Window & { PijuCommandQueue?: unknown }).PijuCommandQueue;
  });
});

describe('two overlapping gestures on the SAME bar — drag review #5', () => {
  it('a later gesture supersedes an earlier one still in flight: the stale refusal touches nothing, and the newer write settles normally', async () => {
    const { grid, bar, cellFor } = calendarFixture(
      ['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13', '2026-09-14'],
      '2026-09-10',
      '2026-09-11'
    );
    const onSpanRefused = vi.fn();
    const onSpanMoved = vi.fn();

    let resolveFirst!: (response: Response) => void;
    let resolveSecond!: (response: Response) => void;
    const first = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    const second = new Promise<Response>((resolve) => {
      resolveSecond = resolve;
    });
    const fetching = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);

    vi.stubGlobal('fetch', fetching);

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanRefused, onSpanMoved }));

    // Gesture A: drag forward, release — its `commit()` starts and its own
    // write is held open (not yet resolved).
    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    // Gesture B: BEFORE A answers, the SAME bar is dragged again and
    // released — `pointerup` already set `drag = null`, so nothing stops a
    // second gesture from starting while the first's write is in flight.
    document.elementFromPoint = () => cellFor('2026-09-10');
    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-14');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 100, clientY: 0 }));

    expect(fetching).toHaveBeenCalledTimes(2);

    // A is refused, LATE — after B has already taken over. Its resolution
    // must be a complete no-op: no rollback, no stomping on B's own paint.
    resolveFirst(new Response(JSON.stringify({ success: false, error: 'Someone else already moved this.' }), { status: 422, headers: { 'Content-Type': 'application/json' } }));

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(onSpanRefused).not.toHaveBeenCalled();

    // B lands — its own resolution proceeds exactly as if A had never
    // existed.
    resolveSecond(
      new Response(JSON.stringify({ success: true, start_date: '2026-09-14', due_date: '2026-09-15' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    await waitFor(() => expect(onSpanMoved).toHaveBeenCalled());

    expect(onSpanMoved).toHaveBeenCalledWith({ taskId: 701, startDate: '2026-09-14', dueDate: '2026-09-15' });
    expect(onSpanRefused).not.toHaveBeenCalled();
  });
});

describe('the click that follows a drag is swallowed', () => {
  it('a click on the bar right after a real drop never reaches a bubble listener', async () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');

    answering(200, { success: true });
    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers());

    const onBubbledClick = vi.fn();
    grid.addEventListener('click', onBubbledClick);

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    bar.dispatchEvent(click);

    expect(onBubbledClick).not.toHaveBeenCalled();
    expect(click.defaultPrevented).toBe(true);
  });

  it('does NOT swallow a click when nothing actually moved (no drop, no swallow armed)', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11'], '2026-09-10', '2026-09-11');

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers());

    const onBubbledClick = vi.fn();
    grid.addEventListener('click', onBubbledClick);

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    bar.dispatchEvent(click);

    expect(onBubbledClick).toHaveBeenCalledTimes(1);
  });
});

describe('Escape mid-drag — a no-op, matching Blade exactly (calendar-span.js binds no Escape handler at all)', () => {
  it('does not cancel an active gesture, and the drag still commits normally on release', async () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'], '2026-09-10', '2026-09-11');
    const onSpanMoved = vi.fn();
    const fetching = answering(200, { success: true, start_date: '2026-09-13', due_date: '2026-09-14' });

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanMoved }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-13');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));

    // Escape, mid-drag — no handler in this file, none in calendar-span.js.
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(escape);
    grid.dispatchEvent(escape);

    // The gesture is still live: the SAME pointer sequence still commits.
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    await waitFor(() => expect(onSpanMoved).toHaveBeenCalled());

    expect(fetching).toHaveBeenCalledTimes(1);
    expect(onSpanMoved).toHaveBeenCalledWith({ taskId: 701, startDate: '2026-09-13', dueDate: '2026-09-14' });
  });
});

describe('the keyboard gesture', () => {
  it('Shift+ArrowRight on a focused bar writes the shifted pair and prevents the grid scroll', async () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');
    const fetching = answering(200, { success: true, start_date: '2026-09-11', due_date: '2026-09-12' });

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers());

    const key = new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true });
    Object.defineProperty(key, 'target', { value: bar, configurable: true });
    grid.dispatchEvent(key);

    await waitFor(() => expect(fetching).toHaveBeenCalled());

    expect(key.defaultPrevented).toBe(true);
    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
      start_date: '2026-09-11',
      due_date: '2026-09-12',
    });
  });

  it('a bare ArrowRight is left alone, so the grid still scrolls', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11'], '2026-09-10', '2026-09-11');
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers());

    const key = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    Object.defineProperty(key, 'target', { value: bar, configurable: true });
    grid.dispatchEvent(key);

    expect(key.defaultPrevented).toBe(false);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('a non-editable bar ignores the keyboard gesture too', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11'], '2026-09-10', '2026-09-11', '0');
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers());

    const key = new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true });
    Object.defineProperty(key, 'target', { value: bar, configurable: true });
    grid.dispatchEvent(key);

    expect(fetching).not.toHaveBeenCalled();
  });
});

describe('arming', () => {
  it('registers listeners once however many times it is called for the same grid', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');
    const onSpanMoving = vi.fn();

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanMoving }));
    armMineSpanDrag(grid, handlers({ onSpanMoving: vi.fn() }));
    armMineSpanDrag(grid, handlers({ onSpanMoving }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));

    // If pointerdown/pointermove were bound three times, this would fire
    // three times (or crash on a doubly-armed `drag`); it fires once.
    expect(onSpanMoving).toHaveBeenCalledTimes(1);
  });

  it('keeps the LATEST handlers', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');
    const first = vi.fn();
    const second = vi.fn();

    document.elementFromPoint = () => cellFor('2026-09-10');
    armMineSpanDrag(grid, handlers({ onSpanMoving: first }));
    armMineSpanDrag(grid, handlers({ onSpanMoving: second }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalled();
  });

  it('returns a teardown, and every later call on the SAME grid returns the identical one back — drag review #10', () => {
    const { grid } = calendarFixture(['2026-09-10', '2026-09-11'], '2026-09-10', '2026-09-11');

    const first = armMineSpanDrag(grid, handlers());
    const second = armMineSpanDrag(grid, handlers());

    expect(typeof first).toBe('function');
    expect(second).toBe(first);
  });
});

describe('disarm — a live gesture and its markers are torn down when the grid goes away — drag review #10', () => {
  it('cancels an in-progress gesture and clears every marker it had set', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');

    document.elementFromPoint = () => cellFor('2026-09-10');
    const disarm = armMineSpanDrag(grid, handlers());

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));

    expect(grid.hasAttribute('data-mine-cal-span-dragging')).toBe(true);
    expect(bar.hasAttribute('data-mine-cal-span-resizing')).toBe(true);

    disarm();

    expect(grid.hasAttribute('data-mine-cal-span-dragging')).toBe(false);
    expect(bar.hasAttribute('data-mine-cal-span-resizing')).toBe(false);
  });

  it('a pointerup that follows a teardown does nothing further — the gesture is truly over, not merely paused', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12'], '2026-09-10', '2026-09-11');
    const onSpanMoving = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => cellFor('2026-09-10');
    const disarm = armMineSpanDrag(grid, handlers({ onSpanMoving }));

    bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-12');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 50, clientY: 0 }));

    onSpanMoving.mockClear();
    disarm();

    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 0 }));

    expect(onSpanMoving).not.toHaveBeenCalled();
    expect(fetching).not.toHaveBeenCalled();
  });

  it('is a harmless no-op for a grid this file never armed, and for a grid with no live gesture', () => {
    const { grid } = calendarFixture(['2026-09-10', '2026-09-11'], '2026-09-10', '2026-09-11');

    expect(() => disarmMineSpanDrag(document.createElement('div'))).not.toThrow();

    document.elementFromPoint = () => grid.firstElementChild;
    const disarm = armMineSpanDrag(grid, handlers());

    expect(() => disarm()).not.toThrow();
    expect(() => disarm()).not.toThrow();
  });
});

describe('a page flip under a still pointer — calendar-scroll plan, C (step 7)', () => {
  it('re-aims when the strip scrolls sideways with groundY unchanged, and not before', () => {
    const { grid, bar, cellFor } = calendarFixture(['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-17'], '2026-09-10', '2026-09-11');
    const onSpanMoving = vi.fn();
    const frames: FrameRequestCallback[] = [];
    let groundX = 0;
    const frame = (): void => frames.splice(0).forEach((fn) => fn(0));

    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => frames.push(fn));
    (window as unknown as { TasksDrag?: unknown }).TasksDrag = { edgeScroll: vi.fn(), groundY: () => 0, groundX: () => groundX };

    try {
      document.elementFromPoint = () => cellFor('2026-09-10');
      armMineSpanDrag(grid, handlers({ onSpanMoving }));
      bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));

      document.elementFromPoint = () => cellFor('2026-09-12');
      grid.dispatchEvent(pointerEvent('pointermove', { clientX: 990, clientY: 0 }));
      expect(onSpanMoving).toHaveBeenLastCalledWith(701, { startDate: '2026-09-12', dueDate: '2026-09-13' });

      // The next week slid under the pointer, but the ground has not moved: no re-aim.
      document.elementFromPoint = () => cellFor('2026-09-17');
      frame();
      expect(onSpanMoving).toHaveBeenCalledTimes(1);

      // The strip turned a pane: groundX changed, groundY did not.
      groundX = 800;
      frame();
      expect(onSpanMoving).toHaveBeenLastCalledWith(701, { startDate: '2026-09-17', dueDate: '2026-09-18' });
    } finally {
      delete (window as unknown as { TasksDrag?: unknown }).TasksDrag;
    }
  });
});

describe('a one-day chip\'s end grip — week edge resize, calendar-scroll plan H (step 10)', () => {
  function oneDay(endGrip: boolean): { grid: HTMLElement; chip: Element; cellFor: (day: string) => HTMLElement } {
    const grid = document.createElement('div');
    const cells = new Map<string, HTMLElement>();

    for (const day of ['2026-09-08', '2026-09-09', '2026-09-10']) {
      const cell = document.createElement('div');

      cell.setAttribute('data-mine-cal-day', day);
      grid.appendChild(cell);
      cells.set(day, cell);
    }

    document.body.appendChild(grid);

    const props: MineCalendarChipProps = {
      chip: {
        taskId: 702, eventId: null, blockId: null, title: 'Draft the brief', due: '2026-09-08', start: null, time: null, kind: 'task', done: false,
        priority: 'medium', color: null, canEdit: true, repeats: false, rank: '', fields: [], labels: [], assignee: null, context: null, eventHidden: false,
      },
      endGrip,
      vocabulary: {} as MineCalendarChipVocabulary,
      icon: (glyph) => glyph,
      onOpen: () => undefined,
    };

    render(<MineCalendarChip {...props} />, { container: cells.get('2026-09-08')! });

    return { grid, chip: grid.querySelector('[data-mine-cal-chip]')!, cellFor: (day) => cells.get(day)! };
  }

  it('pulling the grip Tue → Thu posts start_date = Tue, due_date = Thu, and the press still reaches a document "click outside" listener', async () => {
    const { grid, chip, cellFor } = oneDay(true);
    const fetching = answering(200, { success: true });
    // `CalendarHost`'s `closeOutsideArrangeFunnel` listens this way; the chip engine steps aside by `canStart` (chipDrag.test).
    const outside = vi.fn();

    document.addEventListener('pointerdown', outside);
    document.elementFromPoint = () => cellFor('2026-09-08');
    armMineSpanDrag(grid, handlers());

    chip.querySelector(MINE_CAL_SPAN_GRIP_SELECTOR)!.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    document.elementFromPoint = () => cellFor('2026-09-10');
    grid.dispatchEvent(pointerEvent('pointermove', { clientX: 90, clientY: 0 }));
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 90, clientY: 0 }));

    await waitFor(() => expect(fetching).toHaveBeenCalled());

    expect(fetching.mock.calls[0]?.[0]).toBe('/items/702/schedule');
    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ start_date: '2026-09-08', due_date: '2026-09-10' });
    expect(outside).toHaveBeenCalledTimes(1);
    document.removeEventListener('pointerdown', outside);
  });

  it('wiring — without the grip, the chip body is the chip engine\'s: no span gesture, no write', () => {
    const { grid, chip, cellFor } = oneDay(false);
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => cellFor('2026-09-08');
    armMineSpanDrag(grid, handlers());

    expect(chip.querySelector(MINE_CAL_SPAN_GRIP_SELECTOR)).toBeNull();
    chip.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    expect(grid.hasAttribute('data-mine-cal-span-dragging')).toBe(false);
    document.elementFromPoint = () => cellFor('2026-09-10');
    grid.dispatchEvent(pointerEvent('pointerup', { clientX: 90, clientY: 0 }));
    expect(fetching).not.toHaveBeenCalled();
  });

  it('is mouse only — a touch on the grip starts nothing', () => {
    const { grid, chip, cellFor } = oneDay(true);

    document.elementFromPoint = () => cellFor('2026-09-08');
    armMineSpanDrag(grid, handlers());
    chip.querySelector(MINE_CAL_SPAN_GRIP_SELECTOR)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', button: 0, pointerId: 2 }));

    expect(grid.hasAttribute('data-mine-cal-span-dragging')).toBe(false);
  });
});

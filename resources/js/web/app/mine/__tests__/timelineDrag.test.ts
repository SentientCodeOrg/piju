/**
 * `/mine`'s timeline bar engine — `gantt-drag.js` ported.
 *
 * ⚠️ THE ONE-DATE RULE IS WHAT THIS SUITE IS FOR. `gantt-drag.js:170`: *"ONE
 * DATE IS ENOUGH, and requiring both was wrong… demanding a pair here made
 * most of a board undraggable for a reason nothing on screen explained."*
 * Every gating and payload test below is written against a bar with ONE date,
 * because that is the case `spanDrag.ts` cannot represent and the case a
 * careless reuse of it would silently break in two different ways at once
 * (refusing to arm, and inventing the missing date).
 *
 * ⚠️ REQUEST BODIES ARE ASSERTED, NOT MERELY THAT A REQUEST HAPPENED. The
 * whole content of `mineTimelineForWire()` is which KEYS are in the JSON, so
 * a test that only counted calls would pass against the exact defect this
 * file exists to prevent. Every write test parses `fetch`'s own body and
 * compares it whole, and the URL with it — `/items/{id}/schedule`, never
 * `/tasks/items/…` (`gantt-drag.js:330-335`'s own standing warning).
 *
 * ⚠️ jsdom LAYS NOTHING OUT AND IMPLEMENTS NO POINTER CAPTURE — the gap
 * `spanDrag.test.tsx` already documents. Every rect this engine reads is
 * stubbed per fixture (`getBoundingClientRect`), and `setPointerCapture` is a
 * no-op on the bar, matching the try/caught call on the other side. What this
 * suite therefore CANNOT prove, named rather than left implicit: that a real
 * `pointerup` outside the chart routes through capture (the listener is
 * exercised with a real dispatched event, but jsdom has no real capture to
 * lose), that `[data-mine-timeline-dragging]` actually suppresses a text
 * selection (that CSS rule does not exist yet — see this batch's report), and
 * that the frozen run measures zero when the field columns are folded (jsdom
 * computes no widths). Those three need a browser.
 */

import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../seams', () => ({ flash: vi.fn(), markTaskPending: vi.fn() }));

import { flash, markTaskPending } from '../../../seams';
import {
  armMineTimelineDrag,
  disarmMineTimelineDrag,
  MINE_TIMELINE_DRAGGING_ATTR,
  MINE_TIMELINE_THRESHOLD,
  type MineTimelineChart,
  type MineTimelineDragHandlers,
  mineTimelineColumnAt,
  mineTimelineDaysPerColumn,
  mineTimelineForWire,
  mineTimelineFrozenWidth,
  mineTimelineMayMove,
  mineTimelineSpanOf,
} from '../timelineDrag';

/** The window every fixture drags in: 1 September 2026, ten daily columns, 30px each, frozen run 100px wide at x=0. */
const CHART: MineTimelineChart = { start: '2026-09-01', unit: 'day', columns: 10, columnWidthPx: 30 };

function rect(el: Element, left: number, width = 10): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ left, right: left + width, top: 0, bottom: 10, width, height: 10, x: left, y: 0, toJSON: () => ({}) }),
  });
}

interface Fixture {
  grid: HTMLElement;
  bar: HTMLElement;
  gripStart: HTMLElement;
  gripEnd: HTMLElement;
}

/**
 * One chart root with a calendar marker 100px in, and one bar carrying
 * whichever of the two dates the scenario is about.
 */
function chartFixture(dates: { start?: string; due?: string }, options: { canEdit?: string; summary?: boolean; taskId?: string } = {}): Fixture {
  const grid = document.createElement('div');

  grid.setAttribute('data-mine-timeline-grid', '');
  rect(grid, 0, 400);

  const calendar = document.createElement('div');

  calendar.setAttribute('data-mine-timeline-calendar', '');
  rect(calendar, 100, 30);
  grid.appendChild(calendar);

  const bar = document.createElement('div');

  bar.setAttribute('data-mine-timeline-bar', '');
  bar.setAttribute('data-task-id', options.taskId ?? '701');
  bar.setAttribute('data-can-edit', options.canEdit ?? '1');

  if (dates.start !== undefined) {
    bar.setAttribute('data-start', dates.start);
  }

  if (dates.due !== undefined) {
    bar.setAttribute('data-due', dates.due);
  }

  if (options.summary === true) {
    bar.setAttribute('data-mine-timeline-summary', '');
  }

  (bar as unknown as { setPointerCapture: () => void }).setPointerCapture = () => undefined;

  const gripStart = document.createElement('div');

  gripStart.setAttribute('data-mine-timeline-grip', 'start');
  bar.appendChild(gripStart);

  const gripEnd = document.createElement('div');

  gripEnd.setAttribute('data-mine-timeline-grip', 'end');
  bar.appendChild(gripEnd);

  grid.appendChild(bar);
  document.body.appendChild(grid);

  return { grid, bar, gripStart, gripEnd };
}

function handlers(chart: MineTimelineChart = CHART, overrides: Partial<MineTimelineDragHandlers> = {}): MineTimelineDragHandlers {
  return {
    chart,
    onBarMoving: vi.fn(),
    onBarMoved: vi.fn(),
    onBarQueued: vi.fn(),
    onBarRefused: vi.fn(),
    ...overrides,
  };
}

function pointerEvent(type: string, init: { clientX?: number; pointerType?: string; button?: number } = {}): PointerEvent {
  return new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, pointerId: 1, ...init });
}

function keyEvent(key: string, init: { shiftKey?: boolean; altKey?: boolean } = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...init });
}

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

/** The one thing every write test reads: the URL and the parsed JSON body of call `index`. */
function sent(fetching: ReturnType<typeof vi.fn>, index = 0): { url: string; body: unknown; headers: Record<string, string> } {
  const call = fetching.mock.calls[index] as [string, RequestInit];

  return {
    url: call[0],
    body: JSON.parse(String(call[1].body)),
    headers: (call[1].headers ?? {}) as Record<string, string>,
  };
}

/** Press, cross the threshold onto `toX`, release — the whole body gesture. */
function dragFrom(fixture: Fixture, fromX: number, toX: number, on: HTMLElement = fixture.bar): void {
  on.dispatchEvent(pointerEvent('pointerdown', { clientX: fromX }));
  fixture.grid.dispatchEvent(pointerEvent('pointermove', { clientX: toX }));
  document.dispatchEvent(pointerEvent('pointerup', { clientX: toX }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

// ── The gating, which is where the calendar's engine is wrong for this chart.

describe('mineTimelineMayMove', () => {
  it('drags a bar that has ONLY a due date — gantt-drag.js:170', () => {
    expect(mineTimelineMayMove(chartFixture({ due: '2026-09-04' }).bar)).toBe(true);
  });

  it('drags a bar that has ONLY a start date', () => {
    expect(mineTimelineMayMove(chartFixture({ start: '2026-09-04' }).bar)).toBe(true);
  });

  it('refuses a bar with neither date', () => {
    expect(mineTimelineMayMove(chartFixture({}).bar)).toBe(false);
  });

  it('refuses an empty date attribute the same as an absent one', () => {
    expect(mineTimelineMayMove(chartFixture({ start: '', due: '' }).bar)).toBe(false);
  });

  it('refuses a summary bar — its span is its children and it has no dates of its own', () => {
    expect(mineTimelineMayMove(chartFixture({ start: '2026-09-01', due: '2026-09-04' }, { summary: true }).bar)).toBe(false);
  });

  it('refuses a bar the reader may not edit', () => {
    expect(mineTimelineMayMove(chartFixture({ start: '2026-09-01', due: '2026-09-04' }, { canEdit: '0' }).bar)).toBe(false);
  });
});

describe('mineTimelineSpanOf', () => {
  it('pairs a due-only bar with itself, and records which half was real', () => {
    expect(mineTimelineSpanOf(chartFixture({ due: '2026-09-04' }).bar)).toEqual({
      start: '2026-09-04',
      due: '2026-09-04',
      had: { start: false, due: true },
    });
  });

  it('pairs a start-only bar with itself', () => {
    expect(mineTimelineSpanOf(chartFixture({ start: '2026-09-02' }).bar)).toEqual({
      start: '2026-09-02',
      due: '2026-09-02',
      had: { start: true, due: false },
    });
  });

  it('leaves a real pair alone', () => {
    expect(mineTimelineSpanOf(chartFixture({ start: '2026-09-02', due: '2026-09-06' }).bar)).toEqual({
      start: '2026-09-02',
      due: '2026-09-06',
      had: { start: true, due: true },
    });
  });
});

describe('mineTimelineForWire', () => {
  const pair = { startDate: '2026-09-05', dueDate: '2026-09-09' };

  it('a body drag sends ONLY the date the task had — never invents a start', () => {
    expect(mineTimelineForWire(pair, null, { start: false, due: true })).toEqual({ due_date: '2026-09-09' });
  });

  it('a body drag on a start-only task sends only the start', () => {
    expect(mineTimelineForWire(pair, null, { start: true, due: false })).toEqual({ start_date: '2026-09-05' });
  });

  it('a body drag on a real pair sends both', () => {
    expect(mineTimelineForWire(pair, null, { start: true, due: true })).toEqual({ start_date: '2026-09-05', due_date: '2026-09-09' });
  });

  it('a grip drag sends both unconditionally — that is what the gesture is FOR', () => {
    expect(mineTimelineForWire(pair, 'start', { start: false, due: true })).toEqual({ start_date: '2026-09-05', due_date: '2026-09-09' });
    expect(mineTimelineForWire(pair, 'end', { start: true, due: false })).toEqual({ start_date: '2026-09-05', due_date: '2026-09-09' });
  });

  it('nothing to write stays nothing', () => {
    expect(mineTimelineForWire(null, null, { start: true, due: true })).toBeNull();
  });
});

// ── Pixels to days.

describe('mineTimelineColumnAt', () => {
  it('divides what is left after the frozen run by a column', () => {
    expect(mineTimelineColumnAt(190, 0, 100, 30)).toBe(3);
  });

  it('clamps at zero over the frozen columns rather than refusing', () => {
    expect(mineTimelineColumnAt(40, 0, 100, 30)).toBe(0);
  });

  it('answers null only when there is no width to divide by', () => {
    expect(mineTimelineColumnAt(190, 0, 100, 0)).toBeNull();
    expect(mineTimelineColumnAt(190, 0, 100, -4)).toBeNull();
  });

  it('reads a scrolled chart from the grid\'s own left edge', () => {
    expect(mineTimelineColumnAt(100, -90, 100, 30)).toBe(3);
  });
});

describe('mineTimelineDaysPerColumn', () => {
  it('is seven on a weekly chart and one otherwise', () => {
    expect(mineTimelineDaysPerColumn('week')).toBe(7);
    expect(mineTimelineDaysPerColumn('day')).toBe(1);
  });
});

describe('mineTimelineFrozenWidth', () => {
  it('is the distance from the chart\'s own edge to the first calendar column', () => {
    expect(mineTimelineFrozenWidth(chartFixture({ due: '2026-09-01' }).grid)).toBe(100);
  });

  it('answers null — never a silent zero — with no calendar marker to measure', () => {
    const grid = document.createElement('div');

    rect(grid, 0);

    expect(mineTimelineFrozenWidth(grid)).toBeNull();
  });
});

// ── The gestures, end to end.

describe('a body drag', () => {
  it('sends ONLY the due date for a due-only bar, to /items/{id}/schedule', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });
    const handled = handlers();

    armMineTimelineDrag(fixture.grid, handled);
    dragFrom(fixture, 100, 190);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const request = sent(fetching);

    expect(request.url).toBe('/items/701/schedule');
    expect(request.body).toEqual({ due_date: '2026-09-04' });
    expect(request.body).not.toHaveProperty('start_date');
  });

  it('sends ONLY the start date for a start-only bar', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ start: '2026-09-01' });

    armMineTimelineDrag(fixture.grid, handlers());
    dragFrom(fixture, 100, 190);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).body).toEqual({ start_date: '2026-09-04' });
  });

  it('moves BOTH dates by the same number of days, keeping the bar\'s length', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ start: '2026-09-01', due: '2026-09-03' });

    armMineTimelineDrag(fixture.grid, handlers());
    dragFrom(fixture, 100, 190);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).body).toEqual({ start_date: '2026-09-04', due_date: '2026-09-06' });
  });

  it('reports the candidate pair while the gesture runs, and again before the write', () => {
    answering(200, { success: true });

    const fixture = chartFixture({ due: '2026-09-01' });
    const handled = handlers();

    armMineTimelineDrag(fixture.grid, handled);
    fixture.bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    fixture.grid.dispatchEvent(pointerEvent('pointermove', { clientX: 190 }));

    expect(handled.onBarMoving).toHaveBeenCalledWith(701, { startDate: '2026-09-04', dueDate: '2026-09-04' });

    document.dispatchEvent(pointerEvent('pointerup', { clientX: 190 }));

    expect(handled.onBarMoving).toHaveBeenLastCalledWith(701, { startDate: '2026-09-04', dueDate: '2026-09-04' });
  });

  it('marks the grid from the PRESS, not the first move, and clears it on release', () => {
    answering(200, { success: true });

    const fixture = chartFixture({ due: '2026-09-01' });

    armMineTimelineDrag(fixture.grid, handlers());
    fixture.bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));

    expect(fixture.grid.hasAttribute(MINE_TIMELINE_DRAGGING_ATTR)).toBe(true);

    document.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));

    expect(fixture.grid.hasAttribute(MINE_TIMELINE_DRAGGING_ATTR)).toBe(false);
  });

  it('writes nothing when it lands where it began, and clears the preview', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });
    const handled = handlers();

    armMineTimelineDrag(fixture.grid, handled);
    // Out three columns and back to the first.
    fixture.bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    fixture.grid.dispatchEvent(pointerEvent('pointermove', { clientX: 190 }));
    fixture.grid.dispatchEvent(pointerEvent('pointermove', { clientX: 110 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientX: 110 }));

    expect(fetching).not.toHaveBeenCalled();
    expect(handled.onBarMoving).toHaveBeenLastCalledWith(701, null);
  });

  it('is a click, not a drag, until the pointer has moved the threshold', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });

    armMineTimelineDrag(fixture.grid, handlers());
    fixture.bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    // Three pixels is under `THRESHOLD` (4) and lands in the same column
    // anyway; the point is that the move is never even considered.
    fixture.grid.dispatchEvent(pointerEvent('pointermove', { clientX: 100 + MINE_TIMELINE_THRESHOLD - 1 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientX: 103 }));

    expect(fetching).not.toHaveBeenCalled();
  });

  it('clamps a pointer past the right edge to the window\'s last column', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });

    armMineTimelineDrag(fixture.grid, handlers());
    // x = 9000 is column 296 on a ten-column window.
    dragFrom(fixture, 100, 9000);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).body).toEqual({ due_date: '2026-09-10' });
  });

  it('counts a column as seven days on a weekly chart', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });

    armMineTimelineDrag(fixture.grid, handlers({ ...CHART, unit: 'week' }));
    dragFrom(fixture, 100, 190);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).body).toEqual({ due_date: '2026-09-22' });
  });

  it('reads the window facts the host holds NOW, not the ones it armed with', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });

    armMineTimelineDrag(fixture.grid, handlers());
    // The reader zoomed in one rung and the host re-armed with the new width
    // — vanilla re-reads `--gantt-col-w` on every pointer move for the same
    // reason. At 60px a column the same 90 pixels is ONE day, not three.
    armMineTimelineDrag(fixture.grid, handlers({ ...CHART, columnWidthPx: 60 }));
    dragFrom(fixture, 100, 190);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).body).toEqual({ due_date: '2026-09-02' });
  });
});

describe('a grip drag', () => {
  it('moves the start end alone, and sends both dates even though the bar had one', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-05' });

    armMineTimelineDrag(fixture.grid, handlers());
    dragFrom(fixture, 220, 130, fixture.gripStart);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).body).toEqual({ start_date: '2026-09-02', due_date: '2026-09-05' });
  });

  it('clamps a start dragged past its own due date rather than failing', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ start: '2026-09-02', due: '2026-09-04' });

    armMineTimelineDrag(fixture.grid, handlers());
    // Column 8 is 9 September, four days past the deadline.
    dragFrom(fixture, 130, 340, fixture.gripStart);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).body).toEqual({ start_date: '2026-09-04', due_date: '2026-09-04' });
  });

  it('moves the due end alone', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ start: '2026-09-02', due: '2026-09-04' });

    armMineTimelineDrag(fixture.grid, handlers());
    dragFrom(fixture, 190, 280, fixture.gripEnd);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).body).toEqual({ start_date: '2026-09-02', due_date: '2026-09-07' });
  });
});

describe('the keyboard', () => {
  it('Shift+Arrow moves the whole bar and still invents no date', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-04' });

    armMineTimelineDrag(fixture.grid, handlers());
    fixture.bar.dispatchEvent(keyEvent('ArrowRight', { shiftKey: true }));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).body).toEqual({ due_date: '2026-09-05' });
  });

  it('Alt+Arrow resizes the due end, which is a grip and may write both', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-04' });

    armMineTimelineDrag(fixture.grid, handlers());
    fixture.bar.dispatchEvent(keyEvent('ArrowRight', { altKey: true }));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).body).toEqual({ start_date: '2026-09-04', due_date: '2026-09-05' });
  });

  it('leaves a bare arrow alone so the chart keeps scrolling', () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ start: '2026-09-02', due: '2026-09-04' });
    const event = keyEvent('ArrowRight');

    armMineTimelineDrag(fixture.grid, handlers());
    fixture.bar.dispatchEvent(event);

    expect(fetching).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('refuses a summary bar from the keyboard as well as the pointer', () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ start: '2026-09-02', due: '2026-09-04' }, { summary: true });

    armMineTimelineDrag(fixture.grid, handlers());
    fixture.bar.dispatchEvent(keyEvent('ArrowRight', { shiftKey: true }));

    expect(fetching).not.toHaveBeenCalled();
  });
});

describe('what never arms a gesture', () => {
  it('a touch — the chart is mouse-only by decision, and a finger opens the drawer', () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });

    armMineTimelineDrag(fixture.grid, handlers());
    fixture.bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, pointerType: 'touch' }));
    fixture.grid.dispatchEvent(pointerEvent('pointermove', { clientX: 190, pointerType: 'touch' }));
    document.dispatchEvent(pointerEvent('pointerup', { clientX: 190, pointerType: 'touch' }));

    expect(fetching).not.toHaveBeenCalled();
  });

  it('the right button', () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });

    armMineTimelineDrag(fixture.grid, handlers());
    fixture.bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, button: 2 }));
    fixture.grid.dispatchEvent(pointerEvent('pointermove', { clientX: 190, button: 2 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientX: 190, button: 2 }));

    expect(fetching).not.toHaveBeenCalled();
  });

  it('a second press while a gesture is already in flight', async () => {
    const fetching = answering(200, { success: true });
    const first = chartFixture({ due: '2026-09-01' });
    const second = document.createElement('div');

    second.setAttribute('data-mine-timeline-bar', '');
    second.setAttribute('data-task-id', '702');
    second.setAttribute('data-can-edit', '1');
    second.setAttribute('data-due', '2026-09-08');
    (second as unknown as { setPointerCapture: () => void }).setPointerCapture = () => undefined;
    first.grid.appendChild(second);

    armMineTimelineDrag(first.grid, handlers());
    first.bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    second.dispatchEvent(pointerEvent('pointerdown', { clientX: 280 }));
    first.grid.dispatchEvent(pointerEvent('pointermove', { clientX: 190 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientX: 190 }));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    // The FIRST bar's own move, not the second's — one gesture at a time.
    expect(sent(fetching).url).toBe('/items/701/schedule');
  });

  it('a chart with no calendar column to measure against', () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });

    fixture.grid.querySelector('[data-mine-timeline-calendar]')?.remove();

    armMineTimelineDrag(fixture.grid, handlers());
    dragFrom(fixture, 100, 190);

    expect(fetching).not.toHaveBeenCalled();
  });
});

describe('when the write does not land', () => {
  it('reports the ORIGINAL pair on a refusal, and toasts what the server said', async () => {
    const fetching = answering(422, { success: false, error: 'That date is locked' });
    const fixture = chartFixture({ start: '2026-09-01', due: '2026-09-03' });
    const handled = handlers();

    armMineTimelineDrag(fixture.grid, handled);
    dragFrom(fixture, 100, 190);

    await waitFor(() => expect(handled.onBarRefused).toHaveBeenCalled());

    expect(fetching).toHaveBeenCalledTimes(1);
    expect(handled.onBarRefused).toHaveBeenCalledWith(701, { startDate: '2026-09-01', dueDate: '2026-09-03' }, 'That date is locked');
    expect(handled.onBarMoving).toHaveBeenLastCalledWith(701, null);
    expect(flash).toHaveBeenCalledWith('That date is locked', 'danger');
    expect(handled.onBarMoved).not.toHaveBeenCalled();
  });

  it('takes a dead network down the same path, with the fallback sentence', async () => {
    const fetching = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    vi.stubGlobal('fetch', fetching);

    const fixture = chartFixture({ due: '2026-09-01' });
    const handled = handlers();

    armMineTimelineDrag(fixture.grid, handled);
    dragFrom(fixture, 100, 190);

    await waitFor(() => expect(handled.onBarRefused).toHaveBeenCalled());

    expect(handled.onBarRefused).toHaveBeenCalledWith(701, { startDate: '2026-09-01', dueDate: '2026-09-01' }, null);
    expect(flash).toHaveBeenCalledWith('save_failed', 'danger');
  });

  it('sends no offline-queue header — the chart has no outbox, matching Blade', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });

    armMineTimelineDrag(fixture.grid, handlers());
    dragFrom(fixture, 100, 190);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(sent(fetching).headers).not.toHaveProperty('X-Offline-Queue');
  });

  it('never reads a fabricated 202 as a landed write', async () => {
    answering(202, { success: true, queued: true });

    const fixture = chartFixture({ due: '2026-09-01' });
    const handled = handlers();

    armMineTimelineDrag(fixture.grid, handled);
    dragFrom(fixture, 100, 190);

    await waitFor(() => expect(handled.onBarQueued).toHaveBeenCalledWith(701));

    expect(markTaskPending).toHaveBeenCalledWith(701);
    expect(handled.onBarMoved).not.toHaveBeenCalled();
  });

  it('lets a second gesture on the same bar win, whatever the first one\'s answer was', async () => {
    // Held on an object rather than a bare `let`: TypeScript's control flow
    // never sees the assignment made inside the promise executor below, so a
    // plain variable narrows to `null` at the call site.
    const pending: { refuseFirst?: () => void } = {};

    const fetching = vi.fn(async (_url: string, init: RequestInit) => {
      if (String(init.body).includes('2026-09-04')) {
        return new Promise<Response>((resolve) => {
          pending.refuseFirst = () => resolve(new Response(JSON.stringify({ success: false, error: 'no' }), { status: 422 }));
        });
      }

      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    vi.stubGlobal('fetch', fetching);

    const fixture = chartFixture({ due: '2026-09-01' });
    const handled = handlers();

    armMineTimelineDrag(fixture.grid, handled);
    dragFrom(fixture, 100, 190);
    dragFrom(fixture, 100, 280);

    await waitFor(() => expect(handled.onBarMoved).toHaveBeenCalled());

    pending.refuseFirst?.();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(handled.onBarRefused).not.toHaveBeenCalled();
    expect(handled.onBarMoved).toHaveBeenCalledWith({
      taskId: 701,
      startDate: '2026-09-07',
      dueDate: '2026-09-07',
      wrote: { due_date: '2026-09-07' },
    });
  });
});

describe('arming and disarming', () => {
  it('re-arming keeps one engine and refreshes the handlers', async () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });
    const stale = handlers();
    const fresh = handlers();

    armMineTimelineDrag(fixture.grid, stale);
    armMineTimelineDrag(fixture.grid, fresh);
    dragFrom(fixture, 100, 190);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect(fresh.onBarMoved).toHaveBeenCalled();
    expect(stale.onBarMoved).not.toHaveBeenCalled();
  });

  it('disarming ends a live gesture and stops listening', () => {
    const fetching = answering(200, { success: true });
    const fixture = chartFixture({ due: '2026-09-01' });
    const handled = handlers();

    armMineTimelineDrag(fixture.grid, handled);
    fixture.bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    fixture.grid.dispatchEvent(pointerEvent('pointermove', { clientX: 190 }));

    disarmMineTimelineDrag(fixture.grid);

    expect(handled.onBarMoving).toHaveBeenLastCalledWith(701, null);
    expect(fixture.grid.hasAttribute(MINE_TIMELINE_DRAGGING_ATTR)).toBe(false);

    document.dispatchEvent(pointerEvent('pointerup', { clientX: 190 }));
    fixture.bar.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    fixture.grid.dispatchEvent(pointerEvent('pointermove', { clientX: 190 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientX: 190 }));

    expect(fetching).not.toHaveBeenCalled();
  });
});

/**
 * `useMineCalendarModeZoom` / `mineCalendarZoom` — calendar-scroll plan,
 * decision G, step 9: a pinch steps year ↔ month ↔ week ↔ days ↔ day on the
 * date under the pointer, once per gesture, never on a plain scroll or during
 * a drag.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MINE_AGENDA_ZOOM_STEPS, MINE_AGENDA_ZOOM_STORAGE_KEY, useMineAgendaZoom } from '../useMineAgendaZoom';
import {
  MINE_CALENDAR_ZOOM_LOCK_MS,
  MINE_CALENDAR_ZOOM_QUIET_MS,
  mineCalendarZoom,
  mineCalendarZoomDate,
  mineCalendarZoomQuery,
  useMineCalendarModeZoom,
  type MineCalendarZoomOptions,
} from '../useMineCalendarModeZoom';

function scopeWith(html: string): HTMLElement {
  const scope = document.createElement('div');

  scope.innerHTML = html;
  document.body.appendChild(scope);

  return scope;
}

function wheel(target: Element, deltaY: number, ctrlKey = true): WheelEvent {
  const event = new WheelEvent('wheel', { deltaY, ctrlKey, cancelable: true, bubbles: true });

  act(() => {
    // The pointer is over the clock first — the agenda zoom holds its wheel listener only then.
    target.dispatchEvent(new Event('pointerover', { bubbles: true }));
    target.dispatchEvent(event);
  });

  return event;
}

function options(mode: string, onZoom = vi.fn()): MineCalendarZoomOptions & { onZoom: ReturnType<typeof vi.fn> } {
  return { mode, span: 3, anchor: () => '2026-09-01', onZoom };
}

function seam(): { TasksShortcuts?: { covered?(): boolean } } {
  return window as unknown as { TasksShortcuts?: { covered?(): boolean } };
}

/** The visit a step made has finished, and the lock's time has run out. */
function settle(): void {
  document.dispatchEvent(new Event('inertia:finish'));
  vi.advanceTimersByTime(MINE_CALENDAR_ZOOM_LOCK_MS + 1);
}

function gesture(target: Element, type: string, scale: number): void {
  act(() => {
    target.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale }));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  // Let any gesture a test left running end, so the next one starts clean.
  window.dispatchEvent(new Event('gestureend'));
  settle();
  // …and is released now, while the fake clock is still ahead of the next test's.
  window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true }));
  vi.useRealTimers();
  delete seam().TasksShortcuts;
  (document.activeElement as HTMLElement | null)?.blur?.();
  document.body.innerHTML = '';
  document.body.className = '';
  window.localStorage.clear();
});

it('releases a desktop mode step without waiting for an Inertia visit', () => {
  const next = { ...options('month'), waitsForVisit: false };
  expect(mineCalendarZoom(1, { target: null }, next)).toBe(true);
  expect(mineCalendarZoom(1, { target: null }, next)).toBe(false);
  vi.advanceTimersByTime(MINE_CALENDAR_ZOOM_LOCK_MS + 1);
  expect(mineCalendarZoom(1, { target: null }, next)).toBe(true);
  expect(next.onZoom).toHaveBeenCalledTimes(2);
});

describe('mineCalendarZoomQuery', () => {
  it('builds each window CalendarWindow already understands', () => {
    expect(mineCalendarZoomQuery('year', '2026-10-14', 3)).toBe('cal=year&year=2026');
    expect(mineCalendarZoomQuery('month', '2026-10-14', 3)).toBe('cal=month&month=2026-10');
    expect(mineCalendarZoomQuery('week', '2026-10-14', 3)).toBe('cal=week&week=2026-10-14');
    expect(mineCalendarZoomQuery('days', '2026-10-14', 5)).toBe('cal=days&day=2026-10-14&span=5');
    expect(mineCalendarZoomQuery('day', '2026-10-14', 3)).toBe('cal=day&day=2026-10-14');
  });
});

describe('mineCalendarZoomDate', () => {
  it('reads a month/week day, a year cell and an agenda column (canvas, head, band) from inside them', () => {
    const scope = scopeWith(
      '<div data-mine-cal-day="2026-10-14"><i id="a"></i></div>' +
        '<a data-mine-year-day="2026-03-02"><i id="b"></i></a>' +
        '<div data-mine-agenda-canvas="2026-09-28"><i id="c"></i></div>' +
        '<div data-mine-agenda-daycol="2026-09-29"><i id="d"></i></div>' +
        '<div data-mine-agenda-slot="2026-09-30"><i id="e"></i></div>' +
        '<i id="f"></i>'
    );
    const at = (id: string) => mineCalendarZoomDate(scope.querySelector(`#${id}`));

    expect([at('a'), at('b'), at('c'), at('d'), at('e'), at('f')]).toEqual(['2026-10-14', '2026-03-02', '2026-09-28', '2026-09-29', '2026-09-30', null]);
  });
});

describe('useMineCalendarModeZoom', () => {
  it('ctrl-wheel −120 over [data-mine-cal-day="2026-10-14"] in month visits that week', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"><span>chip</span></div>');
    const opts = options('month');

    renderHook(() => useMineCalendarModeZoom(scope, opts));
    const event = wheel(scope.querySelector('span') as Element, -120);

    expect(opts.onZoom).toHaveBeenCalledWith('week', 'cal=week&week=2026-10-14');
    expect(event.defaultPrevented).toBe(true);
  });

  it('+120 in week visits the month', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const opts = options('week');

    renderHook(() => useMineCalendarModeZoom(scope, opts));
    wheel(scope.firstElementChild as Element, 120);

    expect(opts.onZoom).toHaveBeenCalledWith('month', 'cal=month&month=2026-10');
  });

  it('week in lands on days at the reader span; month out lands on the year; over no date, the anchor', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div><p></p>');
    const week = options('week');
    const month = options('month');

    const { unmount } = renderHook(() => useMineCalendarModeZoom(scope, week));
    wheel(scope.firstElementChild as Element, -120);
    unmount();
    settle();

    renderHook(() => useMineCalendarModeZoom(scope, month));
    wheel(scope.querySelector('p') as Element, 120);

    expect(week.onZoom).toHaveBeenCalledWith('days', 'cal=days&day=2026-10-14&span=3');
    expect(month.onZoom).toHaveBeenCalledWith('year', 'cal=year&year=2026');
  });

  it('no ctrl, nothing — a plain scroll is left to scroll', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const opts = options('month');

    renderHook(() => useMineCalendarModeZoom(scope, opts));
    const event = wheel(scope.firstElementChild as Element, -500, false);

    expect(opts.onZoom).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('steps once per gesture: a burst of ten is one step, and the next gesture after a pause steps again', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const opts = options('month');

    renderHook(() => useMineCalendarModeZoom(scope, opts));

    for (let i = 0; i < 10; i++) {
      wheel(scope.firstElementChild as Element, -60);
      vi.advanceTimersByTime(16);
    }

    expect(opts.onZoom).toHaveBeenCalledTimes(1);

    settle();
    wheel(scope.firstElementChild as Element, -120);

    expect(opts.onZoom).toHaveBeenCalledTimes(2);
  });

  it('a pinch that pauses 500ms mid-gesture steps once — the lock holds 700ms from the step, not 300ms of quiet', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const opts = options('month');

    renderHook(() => useMineCalendarModeZoom(scope, opts));
    wheel(scope.firstElementChild as Element, -120);
    document.dispatchEvent(new Event('inertia:finish'));
    vi.advanceTimersByTime(500);

    for (let i = 0; i < 10; i++) {
      wheel(scope.firstElementChild as Element, -60);
      vi.advanceTimersByTime(16);
    }

    expect(opts.onZoom).toHaveBeenCalledTimes(1);
  });

  it('holds until the visit has finished, however long it takes', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const opts = options('month');

    renderHook(() => useMineCalendarModeZoom(scope, opts));
    wheel(scope.firstElementChild as Element, -120);
    vi.advanceTimersByTime(2000);
    wheel(scope.firstElementChild as Element, -120);

    expect(opts.onZoom).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new Event('inertia:finish'));
    vi.advanceTimersByTime(MINE_CALENDAR_ZOOM_QUIET_MS + 1);
    wheel(scope.firstElementChild as Element, -120);

    expect(opts.onZoom).toHaveBeenCalledTimes(2);
  });

  it('a page-mode wheel (deltaMode 2) and one large event (Chrome at 150%, ~67) are each a full notch', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const opts = options('month');

    renderHook(() => useMineCalendarModeZoom(scope, opts));

    act(() => {
      scope.firstElementChild?.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, deltaMode: 2, ctrlKey: true, cancelable: true, bubbles: true }));
    });

    expect(opts.onZoom).toHaveBeenCalledTimes(1);

    settle();
    wheel(scope.firstElementChild as Element, -67);

    expect(opts.onZoom).toHaveBeenCalledTimes(2);
  });

  it('never steps while a field has focus, a popover or picker is open, a dialog covers the page, or the task panel has focus', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div><input id="composer"><div data-task-panel="split"><button id="panel"></button></div>');
    const cell = scope.firstElementChild as Element;
    const opts = options('month');

    renderHook(() => useMineCalendarModeZoom(scope, opts));

    (scope.querySelector('#composer') as HTMLElement).focus();
    wheel(cell, -120);
    (scope.querySelector('#panel') as HTMLElement).focus();
    wheel(cell, -120);
    (scope.querySelector('#panel') as HTMLElement).blur();

    const popover = scopeWith('<div data-popover-open></div>');

    wheel(cell, -120);
    popover.remove();

    seam().TasksShortcuts = { covered: () => true };
    wheel(cell, -120);
    delete seam().TasksShortcuts;

    expect(opts.onZoom).not.toHaveBeenCalled();

    wheel(cell, -120);

    expect(opts.onZoom).toHaveBeenCalledTimes(1);
  });

  it('small pinch deltas add up across one gesture, and a small nudge alone does nothing', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const opts = options('month');

    renderHook(() => useMineCalendarModeZoom(scope, opts));
    wheel(scope.firstElementChild as Element, -30);

    expect(opts.onZoom).not.toHaveBeenCalled();

    wheel(scope.firstElementChild as Element, -30);
    wheel(scope.firstElementChild as Element, -30);
    wheel(scope.firstElementChild as Element, -30);

    expect(opts.onZoom).toHaveBeenCalledTimes(1);
  });

  it('never steps during a drag', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const opts = options('month');

    document.body.classList.add('tasks-dragging');
    renderHook(() => useMineCalendarModeZoom(scope, opts));
    wheel(scope.firstElementChild as Element, -120);

    expect(opts.onZoom).not.toHaveBeenCalled();
  });

  it('never steps past the ladder: year out, day in', () => {
    const year = vi.fn();
    const day = vi.fn();

    expect(mineCalendarZoom(-1, { target: null }, options('year', year))).toBe(false);
    expect(mineCalendarZoom(1, { target: null }, options('day', day))).toBe(false);
    expect(year).not.toHaveBeenCalled();
    expect(day).not.toHaveBeenCalled();
  });

  it('the Agenda list is off the ladder: a pinch or ctrl+wheel on it steps nowhere and leaves the browser its zoom', () => {
    const list = vi.fn();

    expect(mineCalendarZoom(-1, { target: null }, options('schedule', list))).toBe(false);
    expect(mineCalendarZoom(1, { target: null }, options('schedule', list))).toBe(false);
    expect(list).not.toHaveBeenCalled();
  });

  it('Safari: a gesturechange past 1.25 steps in, and its ctrl-wheel echo during the gesture is ignored', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const cell = scope.firstElementChild as Element;
    const opts = options('week');

    renderHook(() => useMineCalendarModeZoom(scope, opts));

    act(() => {
      cell.dispatchEvent(Object.assign(new Event('gesturestart', { bubbles: true, cancelable: true }), { scale: 1 }));
    });
    wheel(cell, -120);

    expect(opts.onZoom).not.toHaveBeenCalled();

    act(() => {
      cell.dispatchEvent(Object.assign(new Event('gesturechange', { bubbles: true, cancelable: true }), { scale: 1.3 }));
    });

    expect(opts.onZoom).toHaveBeenCalledWith('days', 'cal=days&day=2026-10-14&span=3');
  });

  it('Safari: a step holds until the fingers lift — the cumulative scale of the same gesture never steps again', () => {
    const scope = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const cell = scope.firstElementChild as Element;
    const opts = options('month');

    renderHook(() => useMineCalendarModeZoom(scope, opts));
    gesture(cell, 'gesturestart', 1);
    gesture(cell, 'gesturechange', 1.3);
    settle();
    vi.advanceTimersByTime(2000);
    gesture(cell, 'gesturechange', 1.6);

    expect(opts.onZoom).toHaveBeenCalledTimes(1);

    gesture(cell, 'gestureend', 1.6);
    vi.advanceTimersByTime(MINE_CALENDAR_ZOOM_QUIET_MS + 1);
    gesture(cell, 'gesturestart', 1);
    gesture(cell, 'gesturechange', 1.3);

    expect(opts.onZoom).toHaveBeenCalledTimes(2);
  });

  it('the rest of a gesture after a step is swallowed at window — even by a host mounted by the visit', () => {
    const first = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const opts = options('month');

    renderHook(() => useMineCalendarModeZoom(first, opts));
    wheel(first.firstElementChild as Element, -120);

    const next = scopeWith('<div data-mine-cal-day="2026-10-14"></div>');
    const nextOpts = options('week');

    renderHook(() => useMineCalendarModeZoom(next, nextOpts));
    const late = wheel(next.firstElementChild as Element, -120);

    expect(nextOpts.onZoom).not.toHaveBeenCalled();
    expect(late.defaultPrevented).toBe(true);
  });
});

describe('the agenda — useMineAgendaZoom onPastEnd into mineCalendarZoom', () => {
  function agenda(): HTMLElement {
    const scope = scopeWith('<div data-mine-agenda-canvas="2026-09-29"><i></i></div>');

    scope.setAttribute('data-mine-agenda-scope', '');
    scope.style.setProperty('--agenda-hour-base', '96px');

    return scope;
  }

  it('at the last rung a pinch steps days → day on the column under the pointer, once per gesture', () => {
    window.localStorage.setItem(MINE_AGENDA_ZOOM_STORAGE_KEY, String(MINE_AGENDA_ZOOM_STEPS.length - 1));
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    const scope = agenda();
    const opts = options('days');

    renderHook(() => useMineAgendaZoom({ onPastEnd: (direction, event) => mineCalendarZoom(direction, event, opts) }));

    for (let i = 0; i < 10; i++) {
      wheel(scope.querySelector('i') as Element, -40);
      vi.advanceTimersByTime(16);
    }

    expect(opts.onZoom).toHaveBeenCalledTimes(1);
    expect(opts.onZoom).toHaveBeenCalledWith('day', 'cal=day&day=2026-09-29');
  });

  it('below the last rung the hour height changes and the mode does not', () => {
    // From the natural rung (the default is 0.8x since 2026-10-12): one rung in is 1.35x.
    window.localStorage.setItem('app.agenda.zoom', '2');
    const scope = agenda();
    const opts = options('days');
    const { result } = renderHook(() => useMineAgendaZoom({ onPastEnd: (direction, event) => mineCalendarZoom(direction, event, opts) }));

    wheel(scope.querySelector('i') as Element, -40);

    expect(result.current.hourHeightPx).toBe(130);
    expect(opts.onZoom).not.toHaveBeenCalled();
  });
});

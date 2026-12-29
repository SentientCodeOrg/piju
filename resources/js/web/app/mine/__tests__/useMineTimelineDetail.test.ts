/**
 * `useMineTimelineDetail` — the streamlined timeline or the full Gantt. See
 * the hook's own top docblock for what `gantt-detail.js` decided and why.
 *
 * ⚠️ TWO OF THIS FILE'S TESTS PIN AN ABSENCE, which is the only way the two
 * most easily "fixed" behaviours in this port stay ported: the screen is
 * measured ONCE and never again (no resize listener — `gantt-detail.js`'s own
 * *"the screen stops deciding"*), and the screen's own answer is never
 * written to storage (only a press is). Both read as bugs on a dev board;
 * `stage5-explore-engine.md` §6 says so in as many words.
 *
 * ⚠️ AND THE STORAGE KEY IS ASSERTED AS A LITERAL, not built from the hook's
 * own exports, because the whole value of the key is that it is the one Blade
 * has been writing: a port that renamed it would still agree with itself.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MINE_TIMELINE_DETAIL_KEY_PREFIX,
  MINE_TIMELINE_MIN_CALENDAR,
  mineTimelineDetailKey,
  mineTimelineRememberDetail,
  mineTimelineStoredDetail,
  mineTimelineWorthIt,
  useMineTimelineDetail,
} from '../useMineTimelineDetail';

function rect(el: Element, left: number, width = 10): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ left, right: left + width, top: 0, bottom: 10, width, height: 10, x: left, y: 0, toJSON: () => ({}) }),
  });
}

/** One scroller `viewport` wide, with a chart whose calendar starts `frozen` pixels in. */
function chartFixture(viewport: number, frozen: number): { scroller: HTMLElement } {
  const scroller = document.createElement('div');

  scroller.setAttribute('data-mine-timeline-scroll', '');
  Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: viewport });

  const grid = document.createElement('div');

  grid.setAttribute('data-mine-timeline-grid', '');
  rect(grid, 0, viewport);

  const calendar = document.createElement('div');

  calendar.setAttribute('data-mine-timeline-calendar', '');
  rect(calendar, frozen, 30);

  grid.appendChild(calendar);
  scroller.appendChild(grid);
  document.body.appendChild(scroller);

  return { scroller };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  window.localStorage.clear();
  document.body.innerHTML = '';
});

describe('mineTimelineWorthIt', () => {
  it('is a FLOOR under the calendar, not a share of the pane', () => {
    expect(MINE_TIMELINE_MIN_CALENDAR).toBe(420);
    // The measurement the ratio got wrong: 790px of frozen columns on a
    // 1400px pane is 56% — "over the line" — and the 610px left is twenty
    // days, which is a perfectly good chart.
    expect(mineTimelineWorthIt(1400, 790)).toBe(true);
  });

  it('folds the columns when a fortnight of calendar would not fit', () => {
    expect(mineTimelineWorthIt(800, 500)).toBe(false);
    expect(mineTimelineWorthIt(520, 100)).toBe(true);
    expect(mineTimelineWorthIt(519, 100)).toBe(false);
  });

  it('draws the chart the server drew while there is nothing to measure', () => {
    expect(mineTimelineWorthIt(0, 0)).toBe(true);
    expect(mineTimelineWorthIt(-1, 900)).toBe(true);
  });
});

describe('the storage key', () => {
  it('is the Blade key, byte for byte', () => {
    expect(MINE_TIMELINE_DETAIL_KEY_PREFIX).toBe('app.timeline.detail.');
    expect(mineTimelineDetailKey(12)).toBe('app.timeline.detail.12');
    expect(mineTimelineDetailKey(null)).toBe('app.timeline.detail.mine');
  });

  it('round-trips the reader\'s own two words', () => {
    mineTimelineRememberDetail(12, 'lean');

    expect(window.localStorage.getItem('app.timeline.detail.12')).toBe('lean');
    expect(mineTimelineStoredDetail(12)).toBe('lean');
  });

  it('reads anything else as "the reader has not said"', () => {
    window.localStorage.setItem('app.timeline.detail.12', 'gantt');

    expect(mineTimelineStoredDetail(12)).toBeNull();
  });

  it('survives a browser that refuses storage rather than taking the chart down with it', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Safari, private mode');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Safari, private mode');
    });

    expect(mineTimelineStoredDetail(12)).toBeNull();
    expect(() => mineTimelineRememberDetail(12, 'full')).not.toThrow();
  });
});

describe('useMineTimelineDetail', () => {
  it('lets the screen answer first on a pane with room for both', () => {
    chartFixture(1400, 300);

    const { result } = renderHook(() => useMineTimelineDetail({ spaceId: 12 }));

    expect(result.current.full).toBe(true);
    expect(result.current.columnsOff).toBe(false);
    expect(result.current.linksOff).toBe(false);
    expect(result.current.pressed).toBe(true);
    expect(result.current.label).toBe('gantt_view');
    expect(result.current.iconClass).toBe('fas fa-diagram-project');
  });

  it('folds itself on a pane with no fortnight of calendar left', () => {
    chartFixture(700, 400);

    const { result } = renderHook(() => useMineTimelineDetail({ spaceId: 12 }));

    expect(result.current.full).toBe(false);
    expect(result.current.columnsOff).toBe(true);
    expect(result.current.linksOff).toBe(true);
    expect(result.current.pressed).toBe(false);
    expect(result.current.label).toBe('timeline_view');
    expect(result.current.iconClass).toBe('fas fa-chart-gantt');
  });

  it('never writes the screen\'s own answer to storage — only a press is remembered', () => {
    chartFixture(700, 400);
    renderHook(() => useMineTimelineDetail({ spaceId: 12 }));

    expect(window.localStorage.getItem('app.timeline.detail.12')).toBeNull();
  });

  it('reads the reader\'s own answer on mount, and the screen stops deciding', () => {
    window.localStorage.setItem('app.timeline.detail.12', 'lean');
    chartFixture(1400, 300);

    const { result } = renderHook(() => useMineTimelineDetail({ spaceId: 12 }));

    expect(result.current.full).toBe(false);
  });

  it('keeps the full chart on a narrow pane when the reader asked for it', () => {
    window.localStorage.setItem('app.timeline.detail.12', 'full');
    chartFixture(700, 400);

    const { result } = renderHook(() => useMineTimelineDetail({ spaceId: 12 }));

    expect(result.current.full).toBe(true);
  });

  it('reads THIS board\'s bucket, not another board\'s', () => {
    window.localStorage.setItem('app.timeline.detail.12', 'lean');
    chartFixture(1400, 300);

    const { result } = renderHook(() => useMineTimelineDetail({ spaceId: 44 }));

    expect(result.current.full).toBe(true);
  });

  it('flips on a press, keeps the answer, and renames the button', () => {
    chartFixture(1400, 300);

    const { result } = renderHook(() => useMineTimelineDetail({ spaceId: 12 }));

    act(() => result.current.toggle());

    expect(result.current.full).toBe(false);
    expect(result.current.label).toBe('timeline_view');
    expect(result.current.iconClass).toBe('fas fa-chart-gantt');
    expect(window.localStorage.getItem('app.timeline.detail.12')).toBe('lean');

    act(() => result.current.toggle());

    expect(result.current.full).toBe(true);
    expect(window.localStorage.getItem('app.timeline.detail.12')).toBe('full');
  });

  it('observes no resize at all — one measurement, at mount, deliberately', () => {
    const bound = vi.spyOn(window, 'addEventListener');
    const { scroller } = chartFixture(1400, 300);

    const { result } = renderHook(() => useMineTimelineDetail({ spaceId: 12 }));

    expect(bound.mock.calls.map((call) => call[0])).not.toContain('resize');

    // And narrowing the pane past the floor changes nothing until the reader
    // reloads or presses the button themselves.
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 500 });
    act(() => window.dispatchEvent(new Event('resize')));

    expect(result.current.full).toBe(true);
  });
});

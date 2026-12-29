/**
 * `useMineTimelineZoom` — the timeline's column-width zoom. See the hook's
 * own top docblock for what it ports and what it imports rather than writes
 * again.
 *
 * ⚠️ THE LADDER IS PINNED AGAINST THE PHP, in the same way and for the same
 * reason `tests/js/tasks-timeline.test.mjs:46-71` pins `timeline-zoom.js`:
 * the numbers now live in three files — `TimelineWindow::ZOOM_STEPS`, the
 * vanilla module the Blade `/mine` timeline still loads, and this hook — and
 * *"a ladder that exists twice is a ladder that comes to have two shapes."*
 * That suite runs under `npm test`, which the React tree's own runner never
 * reaches, so this one repeats the check rather than inheriting it. Both must
 * keep passing: the vanilla copy does not retire until `app-my-tasks-4.js`
 * does, which is the My tasks Blade fallback and no longer the board —
 * `app-space-8.js` was deleted with work surfaces page 12.
 *
 * ⚠️ WHAT IS ASSERTED AT THE HOOK LEVEL IS WIRING, NOT PIXELS jsdom CANNOT
 * PRODUCE. jsdom lays nothing out, so every geometry the hook reads
 * (`clientWidth`, `scrollWidth`, the two rects) is stubbed per fixture — but
 * the `scrollWidth` stub is deliberately derived from a value the HARNESS
 * RENDERS, so the read-back the anchor depends on is a genuine
 * after-the-commit read and a regression to "compute it instead" would fail
 * here rather than pass.
 */

import { act, render, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ `?raw`, NOT `node:fs` — this program declares only `vite/client`'s own
// types (`tsconfig.json`'s `types` field), so a test that reached for Node's
// filesystem would typecheck nowhere. Vite reads the PHP source as a string
// at transform time, which is the same thing `tests/js/tasks-timeline.test.mjs`
// does with `readFileSync` under a runner that has Node types.
import timelineWindowSource from '../../../../../../app/Services/TimelineWindow.php?raw';

import {
  MINE_TIMELINE_ZOOM_DEFAULT_STEP,
  MINE_TIMELINE_ZOOM_KEY_PREFIX,
  MINE_TIMELINE_ZOOM_STEPS,
  type UseMineTimelineZoomOptions,
  type UseMineTimelineZoomResult,
  mineTimelineClampStep,
  mineTimelineDrawnWidth,
  mineTimelineFillWidth,
  mineTimelineRememberStep,
  mineTimelineScrollTarget,
  mineTimelineStorageBucket,
  mineTimelineStoredStep,
  mineTimelineWidthAt,
  mineTimelineZoomKey,
  useMineTimelineZoom,
} from '../useMineTimelineZoom';

function rect(el: Element, left: number, width = 10): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ left, right: left + width, top: 0, bottom: 10, width, height: 10, x: left, y: 0, toJSON: () => ({}) }),
  });
}

interface FixtureOptions {
  viewport: number;
  frozen: number;
  columns: number;
  /** Where the today line sits within the scrolling content, or `null` for a chart that has none. */
  markerLeft?: number | null;
  /** What the content measures before anything is rendered into it. */
  content?: number;
}

interface Fixture {
  scroller: HTMLElement;
  grid: HTMLElement;
  host: HTMLElement;
}

/**
 * One scroller, one chart root, a calendar column `frozen` pixels in, and
 * (unless asked otherwise) a today line.
 *
 * `scrollWidth` answers `frozen + columns × the width the harness last
 * RENDERED`, falling back to `content` until something has. React commits
 * that render before it runs any layout effect, which is exactly the order
 * the anchor depends on.
 */
function timelineFixture(options: FixtureOptions): Fixture {
  const scroller = document.createElement('div');

  scroller.setAttribute('data-mine-timeline-scroll', '');
  rect(scroller, 0, options.viewport);
  Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: options.viewport });
  Object.defineProperty(scroller, 'scrollLeft', { configurable: true, writable: true, value: 0 });
  Object.defineProperty(scroller, 'scrollWidth', {
    configurable: true,
    get: () => {
      const drawn = scroller.querySelector('[data-sizer]')?.getAttribute('data-sizer');

      return drawn === null || drawn === undefined ? options.content ?? 0 : options.frozen + options.columns * Number(drawn);
    },
  });

  const grid = document.createElement('div');

  grid.setAttribute('data-mine-timeline-grid', '');
  rect(grid, 0, options.viewport);

  const calendar = document.createElement('div');

  calendar.setAttribute('data-mine-timeline-calendar', '');
  rect(calendar, options.frozen, 30);
  grid.appendChild(calendar);

  if (options.markerLeft !== null && options.markerLeft !== undefined) {
    const marker = document.createElement('div');

    marker.setAttribute('data-mine-timeline-today', '');
    rect(marker, options.markerLeft, 2);
    grid.appendChild(marker);
  }

  scroller.appendChild(grid);

  const host = document.createElement('div');

  scroller.appendChild(host);
  document.body.appendChild(scroller);

  return { scroller, grid, host };
}

/** A real render, so the width reaches the DOM in a commit — see `timelineFixture`. */
function mountZoom(
  fixture: Fixture,
  options: UseMineTimelineZoomOptions
): { api: () => UseMineTimelineZoomResult; rerender: (next: UseMineTimelineZoomOptions) => void } {
  let latest: UseMineTimelineZoomResult | null = null;

  function Harness(props: { opts: UseMineTimelineZoomOptions }): React.ReactElement {
    const zoom = useMineTimelineZoom(props.opts);

    latest = zoom;

    return createElement('div', { 'data-sizer': String(zoom.columnWidthPx) });
  }

  const view = render(createElement(Harness, { opts: options }), { container: fixture.host });

  return {
    api: () => latest as UseMineTimelineZoomResult,
    rerender: (next: UseMineTimelineZoomOptions) => view.rerender(createElement(Harness, { opts: next })),
  };
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => {
    cb(0);

    return 0;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.body.innerHTML = '';
});

// ── The ladder, which exists three times and must have one shape.

describe('the ladder', () => {
  it('matches the server\'s, rung for rung — TimelineWindow::ZOOM_STEPS', () => {
    const php = timelineWindowSource;
    const block = php.slice(php.indexOf('const ZOOM_STEPS'), php.indexOf('ZOOM_DEFAULT'));

    // Written as literals rather than built from the unit name — the version
    // that built a RegExp out of a string got the bracket escaping wrong and
    // threw rather than failing, which is the one way a pinning test can pass
    // by looking at nothing. `tests/js/tasks-timeline.test.mjs:52-56`'s own note.
    const ladders: Array<['day' | 'week', RegExp]> = [
      ['day', /'day' => \[([^\]]+)\]/],
      ['week', /'week' => \[([^\]]+)\]/],
    ];

    for (const [unit, pattern] of ladders) {
      const row = block.match(pattern);

      expect(row, `TimelineWindow no longer declares a '${unit}' ladder`).not.toBeNull();

      const server = String(row?.[1])
        .split(',')
        .map((n) => Number(n.trim()))
        .filter((n) => !Number.isNaN(n));

      expect(server.length).toBeGreaterThan(1);
      expect([...MINE_TIMELINE_ZOOM_STEPS[unit]]).toEqual(server);
    }

    const fallback = php.match(/const ZOOM_DEFAULT = (\d+)/);

    expect(fallback, 'TimelineWindow no longer declares ZOOM_DEFAULT').not.toBeNull();
    expect(MINE_TIMELINE_ZOOM_DEFAULT_STEP).toBe(Number(fallback?.[1]));
  });

  it('draws the natural step at the width the chart has always been drawn at', () => {
    expect(mineTimelineWidthAt('day', MINE_TIMELINE_ZOOM_DEFAULT_STEP)).toBe(30);
    expect(mineTimelineWidthAt('week', MINE_TIMELINE_ZOOM_DEFAULT_STEP)).toBe(46);
  });

  it('clamps a step outside it to the nearest rung, never wraps', () => {
    expect(mineTimelineClampStep('day', -3)).toBe(0);
    expect(mineTimelineClampStep('day', 99)).toBe(4);
    expect(mineTimelineWidthAt('week', -1)).toBe(26);
  });

  it('reads a stored string, and falls back rather than answering NaN', () => {
    expect(mineTimelineClampStep('day', '3')).toBe(3);
    expect(mineTimelineClampStep('day', 'wide')).toBe(MINE_TIMELINE_ZOOM_DEFAULT_STEP);
  });
});

// ── The bucket, which a reader's remembered zoom lives or dies by.

describe('the storage key', () => {
  it('is the Blade key, byte for byte — gantt/timeline share the reader\'s space id', () => {
    expect(MINE_TIMELINE_ZOOM_KEY_PREFIX).toBe('app.timeline.zoom.');
    expect(mineTimelineZoomKey(12)).toBe('app.timeline.zoom.12');
  });

  it('falls back to one shared bucket for a chart that declares no space — `|| \'mine\'`', () => {
    expect(mineTimelineStorageBucket(0)).toBe('mine');
    expect(mineTimelineStorageBucket('')).toBe('mine');
    expect(mineTimelineStorageBucket(null)).toBe('mine');
    expect(mineTimelineStorageBucket(undefined)).toBe('mine');
    expect(mineTimelineZoomKey(null)).toBe('app.timeline.zoom.mine');
  });

  it('round-trips a step, clamped to the ladder it is read back against', () => {
    mineTimelineRememberStep(12, 4);

    expect(window.localStorage.getItem('app.timeline.zoom.12')).toBe('4');
    expect(mineTimelineStoredStep(12, 'day')).toBe(4);
  });

  it('answers null — not the fallback — when nothing is stored', () => {
    expect(mineTimelineStoredStep(12, 'day')).toBeNull();
  });
});

// ── The fill, which has no counterpart in the agenda's own zoom.

describe('mineTimelineFillWidth', () => {
  it('shares out what is left of the scroller after the frozen run', () => {
    expect(mineTimelineFillWidth(1500, 190, 20)).toBe(65);
  });

  it('floors, so a rounding error leaves a sliver of background and not a scrollbar', () => {
    expect(mineTimelineFillWidth(1000, 100, 7)).toBe(128);
  });

  it('never divides by nothing, and is never negative', () => {
    expect(mineTimelineFillWidth(1000, 100, 0)).toBe(0);
    expect(mineTimelineFillWidth(1000, 100, -3)).toBe(0);
    expect(mineTimelineFillWidth(100, 400, 10)).toBe(0);
  });
});

describe('mineTimelineDrawnWidth', () => {
  it('is the ladder\'s own number at every rung below the top', () => {
    expect(mineTimelineDrawnWidth('day', 0, 4000, 100, 10)).toBe(14);
    expect(mineTimelineDrawnWidth('day', 3, 4000, 100, 10)).toBe(44);
  });

  it('stretches the top rung to fill the window, when the window is the wider answer', () => {
    expect(mineTimelineDrawnWidth('day', 4, 1100, 100, 10)).toBe(100);
  });

  it('leaves the top rung at the ladder\'s number when the chart is already wider than the window', () => {
    expect(mineTimelineDrawnWidth('day', 4, 1000, 100, 300)).toBe(64);
  });
});

describe('mineTimelineScrollTarget', () => {
  it('puts the marker a third into the CALENDAR, not a third into the scroller', () => {
    expect(mineTimelineScrollTarget(900, 1000, 2000, 100)).toBe(500);
  });

  it('clamps to the scrollable range at both ends', () => {
    expect(mineTimelineScrollTarget(10, 1000, 2000, 100)).toBe(0);
    expect(mineTimelineScrollTarget(9000, 1000, 500, 100)).toBe(500);
  });

  it('treats a frozen run wider than the viewport as the whole viewport', () => {
    expect(mineTimelineScrollTarget(900, 400, 2000, 900)).toBe(500);
  });
});

// ── The hook.

describe('useMineTimelineZoom', () => {
  const options: UseMineTimelineZoomOptions = { spaceId: 12, unit: 'day', columns: 100, detailFull: true };

  it('opens at the width the server drew, with nothing remembered', () => {
    timelineFixture({ viewport: 1000, frozen: 100, columns: 100 });

    const { result } = renderHook(() => useMineTimelineZoom(options));

    expect(result.current.step).toBe(2);
    expect(result.current.columnWidthPx).toBe(30);
    expect(result.current.zoomOutDisabled).toBe(false);
    expect(result.current.zoomInDisabled).toBe(false);
  });

  it('applies a remembered step on mount, and re-aims the chart at today at the new width', () => {
    mineTimelineRememberStep(12, 0);

    const fixture = timelineFixture({ viewport: 1000, frozen: 100, columns: 100, markerLeft: 900, content: 3100 });
    const { api } = mountZoom(fixture, options);

    expect(api().step).toBe(0);
    expect(api().columnWidthPx).toBe(14);
    // scrollTarget(900, 1000, scrollWidth - 1000, 100) against the content
    // the chart measures at 14px a column: 100 + 100×14 = 1500.
    expect(fixture.scroller.scrollLeft).toBe(500);
  });

  it('leaves the scroll alone on mount when the server\'s own step is the one to draw', () => {
    const fixture = timelineFixture({ viewport: 1000, frozen: 100, columns: 100, markerLeft: 900, content: 3100 });

    fixture.scroller.scrollLeft = 250;
    mountZoom(fixture, options);

    expect(fixture.scroller.scrollLeft).toBe(250);
  });

  it('fills the screen at the top rung even with nothing remembered — the server cannot know the viewport', () => {
    const fixture = timelineFixture({ viewport: 1000, frozen: 100, columns: 10, markerLeft: null });
    const { api } = mountZoom(fixture, { ...options, columns: 10 });

    act(() => api().zoomIn());
    act(() => api().zoomIn());

    expect(api().step).toBe(4);
    expect(api().zoomInDisabled).toBe(true);
    // max(64, floor((1000 - 100) / 10)) — the window, not the ladder.
    expect(api().columnWidthPx).toBe(90);
  });

  it('anchors the scroll against the content the browser has just laid out, not a computed one', () => {
    const fixture = timelineFixture({ viewport: 1000, frozen: 100, columns: 100, markerLeft: null });
    const { api } = mountZoom(fixture, options);

    act(() => api().zoomIn());

    // Content grew from 3100 to 4500 under an offset of 0, holding the middle
    // of the viewport: `keepAnchored(0, 1000, 100, 3100, 4500)`. Read back
    // from the OLD content it would answer 0, which is the regression this
    // number exists to catch.
    expect(api().columnWidthPx).toBe(44);
    expect(fixture.scroller.scrollLeft).toBe(187);
  });

  it('remembers a press, per board, and greys the button at the end of the ladder', () => {
    const fixture = timelineFixture({ viewport: 1000, frozen: 100, columns: 100 });
    const { api } = mountZoom(fixture, options);

    act(() => api().zoomOut());
    act(() => api().zoomOut());

    expect(api().step).toBe(0);
    expect(api().zoomOutDisabled).toBe(true);
    expect(window.localStorage.getItem('app.timeline.zoom.12')).toBe('0');

    act(() => api().zoomOut());

    // Already at the floor: nothing moved, and nothing was written again.
    expect(api().step).toBe(0);
  });

  it('recomputes the fill on a resize at the TOP rung, and ignores one anywhere else', () => {
    const raf = vi.fn((cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });

    vi.stubGlobal('requestAnimationFrame', raf);

    const fixture = timelineFixture({ viewport: 1000, frozen: 100, columns: 10, markerLeft: null });
    const { api } = mountZoom(fixture, { ...options, columns: 10 });

    act(() => window.dispatchEvent(new Event('resize')));

    expect(raf).not.toHaveBeenCalled();

    act(() => api().zoomIn());
    act(() => api().zoomIn());
    expect(api().step).toBe(4);

    act(() => window.dispatchEvent(new Event('resize')));

    expect(raf).toHaveBeenCalledTimes(1);
    expect(api().columnWidthPx).toBe(90);
  });

  it('re-fills when the columns fold, which the vanilla never did', () => {
    const fixture = timelineFixture({ viewport: 1000, frozen: 300, columns: 10, markerLeft: null });
    const { api, rerender } = mountZoom(fixture, { ...options, columns: 10 });

    act(() => api().zoomIn());
    act(() => api().zoomIn());
    // (1000 - 300) / 10 — the frozen run is still five field columns wide.
    expect(api().columnWidthPx).toBe(70);

    // The reader folds them: the calendar now starts 100px in, and the top
    // rung has 200 more pixels to share out.
    rect(fixture.grid.querySelector('[data-mine-timeline-calendar]')!, 100, 30);
    rerender({ ...options, columns: 10, detailFull: false });

    expect(api().columnWidthPx).toBe(90);
  });

  it('climbs on a ctrl+wheel over the scroller, and holds the point under the pointer', () => {
    const fixture = timelineFixture({ viewport: 1000, frozen: 100, columns: 100, markerLeft: null });
    const { api } = mountZoom(fixture, options);

    act(() => {
      fixture.scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -64, clientX: 120 }));
    });

    // Two rungs at once — `PINCH_SPAN` is 32 and a fast gesture earns more
    // than one.
    expect(api().step).toBe(4);

    const nearTheLeft = fixture.scroller.scrollLeft;

    document.body.innerHTML = '';

    const second = timelineFixture({ viewport: 1000, frozen: 100, columns: 100, markerLeft: null });
    const later = mountZoom(second, options);

    act(() => {
      second.scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -64, clientX: 920 }));
    });

    expect(later.api().step).toBe(4);
    // ⚠️ THE POINT IS AN X — the same gesture held at the right-hand edge of
    // the chart keeps a different part of the calendar on screen.
    expect(second.scroller.scrollLeft).not.toBe(nearTheLeft);
  });
});

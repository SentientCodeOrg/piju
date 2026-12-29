/**
 * `useMineAgendaNow` (the ticker) and `useMineAgendaReveal` (the scroll-to-
 * now on load) — see the hooks' own top docblock for what these port
 * (`agenda-now.js`, `agenda.js`'s own `reveal()`) and for the new,
 * simplified `data-window-start`/`data-window-end` pair this suite pins.
 */

import { act, renderHook } from '@testing-library/react';
import { Fragment, createElement, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MINE_AGENDA_DAY_MINUTES,
  mineAgendaAttributeMinutes,
  mineAgendaMinutesOf,
  mineAgendaOnGrid,
  mineAgendaRevealOffset,
  mineAgendaYmd,
  tickMineAgendaNowLines,
  useMineAgendaNow,
  useMineAgendaReveal,
} from '../useMineAgendaNow';

function nowLineFixture(options: { canvasDate: string; windowStart?: number; windowEnd?: number; lineHidden?: boolean; paintedTopPx?: number }): {
  scope: HTMLElement;
  canvas: HTMLElement;
  line: HTMLElement;
} {
  const scope = document.createElement('div');

  scope.setAttribute('data-mine-agenda-scope', '');

  const canvas = document.createElement('div');

  canvas.setAttribute('data-mine-agenda-canvas', options.canvasDate);

  if (options.windowStart !== undefined) {
    canvas.setAttribute('data-window-start', String(options.windowStart));
  }

  if (options.windowEnd !== undefined) {
    canvas.setAttribute('data-window-end', String(options.windowEnd));
  }

  const line = document.createElement('div');

  line.setAttribute('data-mine-agenda-now', '');
  line.hidden = options.lineHidden ?? false;

  // ⚠️ THE LINE ARRIVES WITH AN INLINE `top` ALREADY ON IT — that is what
  // `MineAgendaGrid.tsx:300` renders (`blockTop(props.nowMinutes, …)`, the
  // SERVER's minute), and it is the whole reason seams review #1 was a real
  // defect: an inline declaration beats every stylesheet rule, so the
  // stylesheet twin that reads `--start` could never have moved this. A
  // fixture with no inline `top` would let a broken ticker look fixed.
  if (options.paintedTopPx !== undefined) {
    line.style.top = `${options.paintedTopPx}px`;
  }

  canvas.appendChild(line);
  scope.appendChild(canvas);
  document.body.appendChild(scope);

  return { scope, canvas, line };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('mineAgendaMinutesOf', () => {
  it('counts minutes since local midnight', () => {
    expect(mineAgendaMinutesOf(new Date(2026, 8, 11, 10, 15))).toBe(615);
    expect(mineAgendaMinutesOf(new Date(2026, 8, 11, 0, 0))).toBe(0);
    expect(mineAgendaMinutesOf(new Date(2026, 8, 11, 23, 59))).toBe(1439);
  });
});

describe('mineAgendaYmd', () => {
  it('pads month and day, by hand — never toISOString', () => {
    expect(mineAgendaYmd(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(mineAgendaYmd(new Date(2026, 8, 11))).toBe('2026-09-11');
  });

  /**
   * ⚠️ PORTED FROM THE DELETED `tests/js/tasks-agenda-now.test.mjs` — "the
   * day is the reader's own, zero-padded" — verbatim instants, not just the
   * same rule. The test above already proves the zero-padding; this one
   * proves the thing `agenda-now.js`'s own docblock (quoted in this file's
   * `ymd` — `agenda-now.js:53-60`) built the function BY HAND to avoid: "By
   * hand, never `toISOString()`. That serialises local midnight as UTC,
   * which east of Greenwich is the day before — the bug that walked every
   * due date in this file one day earlier." A bare midnight instant (what
   * the OTHER case above uses) is not, on its own, the sharpest probe for
   * that regression class — `00:30` and `23:59` are the two ends of the day
   * a UTC round-trip is most likely to walk across a boundary, and Dec 31 is
   * the one date where getting it wrong also names the wrong YEAR.
   */
  it('is never a day off at either end of the clock, even across a year boundary — the toISOString regression this function was written to avoid', () => {
    expect(mineAgendaYmd(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05');
    expect(mineAgendaYmd(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });
});

describe('mineAgendaOnGrid', () => {
  it('is a half-open interval — the end boundary itself is off-grid', () => {
    expect(mineAgendaOnGrid(1199, { start: 480, end: 1200 })).toBe(true);
    expect(mineAgendaOnGrid(1200, { start: 480, end: 1200 })).toBe(false);
    expect(mineAgendaOnGrid(480, { start: 480, end: 1200 })).toBe(true);
    expect(mineAgendaOnGrid(479, { start: 480, end: 1200 })).toBe(false);
  });
});

describe('mineAgendaAttributeMinutes', () => {
  it('answers the fallback for a null element, a missing attribute, or an empty one', () => {
    expect(mineAgendaAttributeMinutes(null, 'data-window-start', 7)).toBe(7);

    const el = document.createElement('div');

    expect(mineAgendaAttributeMinutes(el, 'data-window-start', 7)).toBe(7);

    el.setAttribute('data-window-start', '');
    expect(mineAgendaAttributeMinutes(el, 'data-window-start', 7)).toBe(7);
  });

  it('answers the fallback for a corrupt or out-of-range value, never a negative or day-spanning offset', () => {
    const el = document.createElement('div');

    el.setAttribute('data-window-start', 'nope');
    expect(mineAgendaAttributeMinutes(el, 'data-window-start', 7)).toBe(7);

    el.setAttribute('data-window-start', '-5');
    expect(mineAgendaAttributeMinutes(el, 'data-window-start', 7)).toBe(7);

    el.setAttribute('data-window-start', String(MINE_AGENDA_DAY_MINUTES + 1));
    expect(mineAgendaAttributeMinutes(el, 'data-window-start', 7)).toBe(7);
  });

  it('reads a valid value', () => {
    const el = document.createElement('div');

    el.setAttribute('data-window-start', '480');
    expect(mineAgendaAttributeMinutes(el, 'data-window-start', 0)).toBe(480);
  });
});

describe('mineAgendaRevealOffset', () => {
  it('is null once the mark already sits inside the margin and the viewport', () => {
    expect(mineAgendaRevealOffset({ top: 100, bottom: 150 }, 800, 50)).toBeNull();
  });

  it('scrolls up when the mark sits above the margin', () => {
    expect(mineAgendaRevealOffset({ top: 10, bottom: 60 }, 800, 50)).toBe(-40);
  });

  it('scrolls down when the mark falls past the viewport', () => {
    expect(mineAgendaRevealOffset({ top: 700, bottom: 900 }, 800, 50)).toBe(650);
  });
});

describe('useMineAgendaNow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('ticks immediately on mount: shows the line and MOVES it to the minute, in pixels', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 0));

    // Painted by the grid at the server's own 08:00 — `blockTop(480, 0, 96)`.
    const { line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 0, windowEnd: 1440, lineHidden: true, paintedTopPx: 768 });

    renderHook(() => useMineAgendaNow(96));

    expect(line.hidden).toBe(false);
    // 615 minutes past the window's start, at 96px to the hour → 984px.
    expect(line.style.top).toBe('984px');
  });

  it('subtracts the drawn window, exactly as MineAgendaGrid does — the fold is not a second formula', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 0));

    const { line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 480, windowEnd: 1200, paintedTopPx: 0 });

    renderHook(() => useMineAgendaNow(96));

    // (615 - 480) * 96 / 60 = 216.
    expect(line.style.top).toBe('216px');
  });

  it('scales with the hour height it is handed — a zoom step moves the line, not only the grid', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 0));

    const { line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 480, windowEnd: 1200 });

    const { rerender } = renderHook(({ h }: { h: number }) => useMineAgendaNow(h), { initialProps: { h: 96 } });

    expect(line.style.top).toBe('216px');

    // One rung in: round(96 * 1.35) = 130. (615 - 480) * 130 / 60 = 292.5.
    rerender({ h: 130 });

    expect(line.style.top).toBe('292.5px');
  });

  it('re-ticks after every render of the host, so a fold that rewrites data-window-start is answered on the same commit', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 0));

    const { canvas, line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 480, windowEnd: 1200 });

    const { rerender } = renderHook(({ h }: { h: number }) => useMineAgendaNow(h), { initialProps: { h: 96 } });

    expect(line.style.top).toBe('216px');

    // The early band unfolds: the host rewrites the canvas's own window, and
    // `MineAgendaGrid` re-renders the line at the SERVER's minute. Nothing
    // about the wall clock has changed, so only the re-tick can correct it.
    canvas.setAttribute('data-window-start', '0');
    line.style.top = '1038.4px';

    rerender({ h: 96 });

    expect(line.style.top).toBe('984px');
  });

  it('still states the minute in --start beside the position — the vocabulary agenda-now.js writes', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 0));

    const { line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 0, windowEnd: 1440 });

    renderHook(() => useMineAgendaNow(96));

    expect(line.style.getPropertyValue('--start')).toBe('615');
  });

  it('hides the line once its minute falls past the drawn window — never removes it', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 21, 0, 0)); // 1260 minutes

    const { line, scope } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 480, windowEnd: 1200 });

    renderHook(() => useMineAgendaNow(96));

    expect(line.hidden).toBe(true);
    // Withdrawn, not drawn wrong — still in the document.
    expect(scope.contains(line)).toBe(true);
  });

  it('hides the line once its own column is no longer today', () => {
    vi.setSystemTime(new Date(2026, 8, 12, 10, 0, 0)); // a day later

    const { line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 0, windowEnd: 1440 });

    renderHook(() => useMineAgendaNow(96));

    expect(line.hidden).toBe(true);
  });

  it('defaults an unreadable window to the whole day', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 23, 30, 0));

    const { line } = nowLineFixture({ canvasDate: '2026-09-11' });

    renderHook(() => useMineAgendaNow(96));

    expect(line.hidden).toBe(false);
  });

  it('wakes on the minute boundary, aligned to the wall clock, not a naive 60s interval', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 40, 0));

    const { line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 0, windowEnd: 1440 });

    renderHook(() => useMineAgendaNow(96));

    // ⚠️ THE RENDERED POSITION, NEVER `--start` ALONE — seams review #1: the
    // ten assertions this suite used to make on the custom property were
    // green against a line that had not moved a pixel in three hours.
    // `minutes * 96 / 60`, the window starting at midnight.
    expect(line.style.top).toBe('984px');

    // 20s left in the minute — a naive 60s interval would still be asleep.
    act(() => {
      vi.advanceTimersByTime(20000);
    });

    expect(line.style.top).toBe('985.6px');

    act(() => {
      vi.advanceTimersByTime(60000);
    });

    expect(line.style.top).toBe('987.2px');
  });

  it('ticks again the moment a hidden tab becomes visible', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 0));

    const { line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 0, windowEnd: 1440 });

    renderHook(() => useMineAgendaNow(96));
    expect(line.style.top).toBe('984px');

    // Time moves on while the tab is backgrounded — the timer is throttled
    // by the browser, but visibilitychange must still catch it up.
    vi.setSystemTime(new Date(2026, 8, 11, 10, 45, 0));

    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    // 645 * 96 / 60 = 1032 — half an hour of drift, actually travelled.
    expect(line.style.top).toBe('1032px');
  });

  it('does not tick while the tab is hidden', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 0));

    const { line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 0, windowEnd: 1440 });

    renderHook(() => useMineAgendaNow(96));

    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    vi.setSystemTime(new Date(2026, 8, 11, 12, 0, 0));
    document.dispatchEvent(new Event('visibilitychange'));

    expect(line.style.top).toBe('984px');

    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });

  it('stops its own timer on unmount', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 40, 0));

    nowLineFixture({ canvasDate: '2026-09-11', windowStart: 0, windowEnd: 1440 });

    const clearSpy = vi.spyOn(window, 'clearTimeout');
    const { unmount } = renderHook(() => useMineAgendaNow(96));

    unmount();

    expect(clearSpy).toHaveBeenCalled();
  });

  it('is silent when nothing on the page carries the agenda scope', () => {
    expect(() => renderHook(() => useMineAgendaNow(96))).not.toThrow();
  });

  /**
   * ⚠️ PORTED FROM THE DELETED `tests/js/tasks-agenda-now.test.mjs` —
   * "nothing is cached across a redraw". That suite could only check this by
   * matching `tick()`'s own source text for a fresh `document.
   * querySelectorAll('.tasks-agenda-now')` call; this one drives the actual
   * behaviour instead — swap the line for a brand new node mid-test (the DOM
   * shape `view-refresh.js`'s `innerHTML` rewrite left behind, this hook's
   * own top docblock: "no cached state of its own to go stale") and prove the
   * NEXT tick still finds and moves it, never the node captured at mount.
   */
  it('finds every line fresh on each tick — a node swapped in after mount is still found, never one cached from load', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 40, 0));

    const { line: original, canvas } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 0, windowEnd: 1440 });

    renderHook(() => useMineAgendaNow(96));

    expect(original.style.top).toBe('984px');

    // A redraw replaces the subtree: the old node leaves the document, and a
    // fresh one — never seen by this hook before — takes its place.
    original.remove();

    const redrawn = document.createElement('div');

    redrawn.setAttribute('data-mine-agenda-now', '');
    redrawn.hidden = true;
    canvas.appendChild(redrawn);

    // The next minute-aligned wake — 20s left in the 10:15:40 minute, same
    // alignment the "wakes on the minute boundary" case above pins.
    act(() => {
      vi.advanceTimersByTime(20000);
    });

    expect(redrawn.hidden).toBe(false);
    expect(redrawn.style.top).toBe('985.6px');
  });

  // ───────────────────────────────────────────────────────────────────────
  // Fix review R6 — "on the same commit" has to mean BEFORE THE PAINT.
  //
  // ⚠️ THE FOUR TESTS ABOVE CANNOT TELL A LAYOUT EFFECT FROM A PASSIVE ONE,
  // and neither can `flushSync` on React 19: measured in this very suite,
  // `flushSync(() => root.render(…))` drains the commit's passive effects
  // before it returns (`["layout:2","passive:2","--after flushSync--"]`), so
  // `useMineAgendaZoom.test.ts`'s own L39 technique does not transfer. That
  // test observes a value React RENDERED with — a layout effect's `setState`
  // re-renders synchronously inside `flushSync` where a passive one does not
  // — and this hook renders nothing at all; it writes the DOM.
  //
  // ⚠️ SO THE PROBE IS THE EFFECT ORDER ITSELF, which is the definition of
  // the thing being asserted. React runs every LAYOUT effect of a commit,
  // the browser paints, and THEN the passive effects run. A sibling mounted
  // BEFORE the hook's own host therefore has its passive effect run before
  // the host's passive effects — so what that sibling reads off the line is
  // exactly what the reader would have been shown. Corrected by then, and
  // the frame never existed; stale by then, and it did.
  // ───────────────────────────────────────────────────────────────────────

  function Probe({ h }: { h: number }): null {
    useMineAgendaNow(h);

    return null;
  }

  /** Reads the line's `top` from a PASSIVE effect — i.e. at the first moment after the paint the reader would have seen. Declared before `Probe` in the tree, so its passive effect runs before `Probe`'s. */
  function passiveWatcher(seen: string[]): () => null {
    return function Watcher(): null {
      useEffect(() => {
        seen.push((document.querySelector('[data-mine-agenda-now]') as HTMLElement).style.top);
      });

      return null;
    };
  }

  function mountWatchedProbe(seen: string[]): { root: ReturnType<typeof createRoot>; tree: (h: number) => ReturnType<typeof createElement> } {
    const Watcher = passiveWatcher(seen);
    const host = document.createElement('div');

    document.body.appendChild(host);

    const root = createRoot(host);

    return {
      root,
      tree: (h: number) => createElement(Fragment, null, createElement(Watcher, { key: 'w' }), createElement(Probe, { key: 'p', h })),
    };
  }

  it('a FOLD is corrected in a LAYOUT effect — the reader never gets a frame at the server minute — R6', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 0));

    const { canvas, line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 480, windowEnd: 1200 });
    const seen: string[] = [];
    const { root, tree } = mountWatchedProbe(seen);

    act(() => {
      root.render(tree(96));
    });

    expect(line.style.top).toBe('216px');
    // The mount commit is not what this test is about.
    seen.length = 0;

    // The press: the host rewrites the canvas's own window, and
    // `MineAgendaGrid` re-renders the line from the SERVER's `nowMinutes` —
    // a stamp three hours behind the wall clock, at 96px to the hour.
    canvas.setAttribute('data-window-start', '0');
    line.style.top = '1038.4px';

    act(() => {
      root.render(tree(96));
    });

    // 615 minutes past a window opening at midnight → 984px. A PASSIVE
    // corrector leaves 1038.4px on the element for the whole painted frame —
    // a 54px jump here, ~288px at three hours of drift on a 96px hour.
    expect(seen).toEqual(['984px']);
    expect(line.style.top).toBe('984px');

    act(() => root.unmount());
  });

  it('a ZOOM step is corrected at the NEW hour height in that same layout pass — R6', () => {
    vi.setSystemTime(new Date(2026, 8, 11, 10, 15, 0));

    const { line } = nowLineFixture({ canvasDate: '2026-09-11', windowStart: 480, windowEnd: 1200 });
    const seen: string[] = [];
    const { root, tree } = mountWatchedProbe(seen);

    act(() => {
      root.render(tree(96));
    });

    expect(line.style.top).toBe('216px');
    seen.length = 0;

    // ⚠️ THE HALF THE FIX ITSELF COULD HAVE BROKEN. The corrector reads the
    // hour height out of a ref, and a ref synced in a PASSIVE effect is still
    // the PREVIOUS step's number when a layout effect on the same commit
    // reads it — a stale `top` traded for a stale pixels-per-minute. The
    // sync is a layout effect too, declared first.
    line.style.top = '600px';

    act(() => {
      root.render(tree(130));
    });

    // One rung in: round(96 * 1.35) = 130. (615 - 480) * 130 / 60 = 292.5.
    expect(seen).toEqual(['292.5px']);
    expect(line.style.top).toBe('292.5px');

    act(() => root.unmount());
  });
});

describe('useMineAgendaReveal', () => {
  let rafCallback: FrameRequestCallback | null;

  beforeEach(() => {
    rafCallback = null;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => {
      rafCallback = cb;

      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.location.hash = '';
  });

  function fire(): void {
    if (document.readyState !== 'complete') {
      act(() => window.dispatchEvent(new Event('load')));
    }

    expect(rafCallback).not.toBeNull();
    act(() => rafCallback?.(0));
  }

  function rect(el: HTMLElement, box: Partial<DOMRect>): void {
    el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {}, ...box }) as DOMRect;
  }

  it('bails when the URL already carries a hash', () => {
    window.location.hash = '#something';

    const scope = document.createElement('div');

    scope.setAttribute('data-mine-agenda-scope', '');
    document.body.appendChild(scope);

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderHook(() => useMineAgendaReveal(96));
    fire();

    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it('bails when the window already carries a scroll position', () => {
    Object.defineProperty(window, 'scrollY', { value: 50, configurable: true });

    const scope = document.createElement('div');

    scope.setAttribute('data-mine-agenda-scope', '');
    document.body.appendChild(scope);

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderHook(() => useMineAgendaReveal(96));
    fire();

    expect(scrollSpy).not.toHaveBeenCalled();

    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  });

  it('bails when there is no now-line and no block to aim at', () => {
    const scope = document.createElement('div');

    scope.setAttribute('data-mine-agenda-scope', '');
    document.body.appendChild(scope);

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderHook(() => useMineAgendaReveal(96));
    fire();

    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it('prefers the now-line over a block when both exist, and scrolls the window with no pane', () => {
    const scope = document.createElement('div');

    scope.setAttribute('data-mine-agenda-scope', '');

    const block = document.createElement('div');

    block.setAttribute('data-mine-agenda-block', '');
    rect(block, { top: 5000, bottom: 5040 });

    const line = document.createElement('div');

    line.setAttribute('data-mine-agenda-now', '');
    rect(line, { top: 10, bottom: 20 }); // above the margin -> must scroll up

    scope.appendChild(block);
    scope.appendChild(line);
    document.body.appendChild(scope);

    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderHook(() => useMineAgendaReveal(96));
    fire();

    expect(scrollSpy).toHaveBeenCalledTimes(1);
    // margin = 96 * 1.5 = 144; offset = 10 - 144 = -134; to = max(0, 0-134) = 0.
    expect(scrollSpy).toHaveBeenCalledWith(0, 0);
  });

  it('falls back to a block when there is no now-line', () => {
    const scope = document.createElement('div');

    scope.setAttribute('data-mine-agenda-scope', '');

    const block = document.createElement('div');

    block.setAttribute('data-mine-agenda-block', '');
    rect(block, { top: 2000, bottom: 2040 });

    scope.appendChild(block);
    document.body.appendChild(scope);

    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderHook(() => useMineAgendaReveal(96));
    fire();

    // margin=144; offset = 2000-144=1856; to = max(0, 0+1856)=1856.
    expect(scrollSpy).toHaveBeenCalledWith(0, 1856);
  });

  it('scrolls the pane, not the window, when a scroll pane exists', () => {
    const pane = document.createElement('div');

    pane.className = 'tasks-pane';
    Object.defineProperty(pane, 'scrollTop', { value: 0, writable: true });
    rect(pane, { top: 0 });
    Object.defineProperty(pane, 'clientHeight', { value: 800, configurable: true });

    const scope = document.createElement('div');

    scope.setAttribute('data-mine-agenda-scope', '');

    const line = document.createElement('div');

    line.setAttribute('data-mine-agenda-now', '');
    rect(line, { top: 2000, bottom: 2040 });

    scope.appendChild(line);
    pane.appendChild(scope);
    document.body.appendChild(pane);

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderHook(() => useMineAgendaReveal(96));
    fire();

    expect(scrollSpy).not.toHaveBeenCalled();
    expect(pane.scrollTop).toBe(1856);
  });

  it('scrolls instantly — a single synchronous write, never an animated one', () => {
    const scope = document.createElement('div');

    scope.setAttribute('data-mine-agenda-scope', '');

    const line = document.createElement('div');

    line.setAttribute('data-mine-agenda-now', '');
    rect(line, { top: 2000, bottom: 2040 });

    scope.appendChild(line);
    document.body.appendChild(scope);

    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderHook(() => useMineAgendaReveal(96));
    fire();

    // The two-argument form — never an options object with `behavior`.
    expect(scrollSpy).toHaveBeenCalledWith(0, expect.any(Number));
  });

  it('reads hourHeightPx fresh at the moment it fires, not the value captured at mount', () => {
    const scope = document.createElement('div');

    scope.setAttribute('data-mine-agenda-scope', '');

    const line = document.createElement('div');

    line.setAttribute('data-mine-agenda-now', '');
    // top sits between the two candidate margins: 96*1.5=144 and
    // 400*1.5=600 — inside the small margin (no scroll) but outside the
    // large one (scrolls), so the two hourHeightPx values are
    // distinguishable by whether a scroll happens at all.
    rect(line, { top: 200, bottom: 240 });

    scope.appendChild(line);
    document.body.appendChild(scope);

    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    const { rerender } = renderHook(({ h }: { h: number }) => useMineAgendaReveal(h), { initialProps: { h: 96 } });

    // The reveal has not fired yet (rAF is only captured, not invoked) — a
    // later render's prop is what must win.
    rerender({ h: 400 });
    fire();

    expect(scrollSpy).toHaveBeenCalledTimes(1);
    // margin=600; offset=200-600=-400; to=max(0,0-400)=0.
    expect(scrollSpy).toHaveBeenCalledWith(0, 0);
  });

  it('does the whole reveal exactly once per mount, even across prop changes', () => {
    const scope = document.createElement('div');

    scope.setAttribute('data-mine-agenda-scope', '');

    const line = document.createElement('div');

    line.setAttribute('data-mine-agenda-now', '');
    rect(line, { top: 2000, bottom: 2040 });

    scope.appendChild(line);
    document.body.appendChild(scope);

    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    const { rerender } = renderHook(({ h }: { h: number }) => useMineAgendaReveal(h), { initialProps: { h: 96 } });

    fire();
    expect(scrollSpy).toHaveBeenCalledTimes(1);

    rerender({ h: 200 });
    rerender({ h: 300 });

    expect(scrollSpy).toHaveBeenCalledTimes(1);
  });
  // Calendar-scroll plan, C (step 8): the strip passes its own root.
  function stripFixture(): { today: HTMLElement; other: HTMLElement } {
    const scope = document.createElement('div');
    const pane = (key: string): HTMLElement => {
      const node = document.createElement('div');

      node.setAttribute('data-mine-cal-page', key);
      scope.appendChild(node);

      return node;
    };

    scope.setAttribute('data-mine-agenda-scope', '');

    const other = pane('days:2026-09-21+3');
    const today = pane('days:2026-09-24+3');
    const block = document.createElement('div');
    const line = document.createElement('div');

    block.setAttribute('data-mine-agenda-block', '');
    rect(block, { top: 3000, bottom: 3040 });
    other.appendChild(block);
    line.setAttribute('data-mine-agenda-now', '');
    rect(line, { top: 2000, bottom: 2040 });
    today.appendChild(line);
    document.body.appendChild(scope);
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

    return { today, other };
  }

  it('in the strip, targets the pane it is handed — today\'s now-line, never another pane\'s block', () => {
    const { today } = stripFixture();
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderHook(() => useMineAgendaReveal(96, () => today));
    fire();

    // margin=144; the now-line at 2000 → 1856.
    expect(scrollSpy).toHaveBeenCalledWith(0, 1856);
  });

  it('never reaches a now-line in a pane it was not handed', () => {
    const { other } = stripFixture();
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderHook(() => useMineAgendaReveal(96, () => other));
    fire();

    // The off-screen pane's now-line is not this pane's: its own block, 3000 → 2856.
    expect(scrollSpy).toHaveBeenCalledWith(0, 2856);
  });

  it('with no root (`/plan`, desktop) reads the whole scope, as it always did', () => {
    stripFixture();
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderHook(() => useMineAgendaReveal(96));
    fire();

    expect(scrollSpy).toHaveBeenCalledWith(0, 1856);
  });
});

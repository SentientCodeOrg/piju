/**
 * `useMineAgendaZoom` — the agenda's hour-height zoom. See the hook's own
 * top docblock for what this ports (`zoom-stepper.js` + `agenda-zoom.js`)
 * and for the new markers/decisions this suite pins.
 *
 * Two kinds of test sit side by side: the PURE arithmetic
 * (`mineAgendaClampStep`/`mineAgendaHeightAt`/`mineAgendaKeepAnchored`/
 * `mineAgendaPinchRungs`), checked against hand-worked numbers so a future
 * change to the constants is caught here first; and the HOOK's own
 * orchestration (DOM writes, localStorage, disabled booleans), checked by
 * wiring, not by re-deriving the exact anchored pixel jsdom has no real
 * layout engine to produce honestly.
 */

import { act, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MINE_AGENDA_ZOOM_DEFAULT_STEP,
  MINE_AGENDA_ZOOM_NATURAL_STEP,
  MINE_AGENDA_GUTTER_FALLBACK_PX,
  MINE_AGENDA_ZOOM_FALLBACK_HOUR_PX,
  MINE_AGENDA_ZOOM_STEPS,
  MINE_AGENDA_ZOOM_STORAGE_KEY,
  MINE_AGENDA_ZOOMING_ATTR,
  mineAgendaBindPinch,
  mineAgendaClampStep,
  mineAgendaHeightAt,
  mineAgendaKeepAnchored,
  mineAgendaPinchRungs,
  mineAgendaRememberStep,
  mineAgendaStoredStep,
  useMineAgendaZoom,
} from '../useMineAgendaZoom';

function agendaFixture(baseHourPx: number, gutterPx?: number): { scope: HTMLElement; canvas: HTMLElement } {
  const scope = document.createElement('div');

  scope.setAttribute('data-mine-agenda-scope', '');
  scope.style.setProperty('--agenda-hour-base', `${baseHourPx}px`);

  if (gutterPx !== undefined) {
    scope.style.setProperty('--agenda-gutter', `${gutterPx}px`);
  }

  const canvas = document.createElement('div');

  canvas.setAttribute('data-mine-agenda-canvas', '2026-09-11');
  scope.appendChild(canvas);
  document.body.appendChild(scope);

  return { scope, canvas };
}

afterEach(() => {
  document.body.innerHTML = '';
  window.localStorage.clear();
});

describe('mineAgendaClampStep', () => {
  it('rounds to the nearest rung', () => {
    expect(mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, 2.4, MINE_AGENDA_ZOOM_DEFAULT_STEP)).toBe(2);
    expect(mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, 2.6, MINE_AGENDA_ZOOM_DEFAULT_STEP)).toBe(3);
  });

  it('clamps at the floor and ceiling — never wraps', () => {
    expect(mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, -5, MINE_AGENDA_ZOOM_DEFAULT_STEP)).toBe(0);
    expect(mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, 99, MINE_AGENDA_ZOOM_DEFAULT_STEP)).toBe(4);
  });

  it('falls back on an unreadable step, never NaN', () => {
    expect(mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, Number.NaN, MINE_AGENDA_ZOOM_DEFAULT_STEP)).toBe(MINE_AGENDA_ZOOM_DEFAULT_STEP);
    expect(mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, 'not a number', MINE_AGENDA_ZOOM_DEFAULT_STEP)).toBe(MINE_AGENDA_ZOOM_DEFAULT_STEP);
    expect(mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, Infinity, MINE_AGENDA_ZOOM_DEFAULT_STEP)).toBe(MINE_AGENDA_ZOOM_DEFAULT_STEP);
  });

  it('reads a localStorage string the same as a number — the stored-value case', () => {
    expect(mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, '3', MINE_AGENDA_ZOOM_DEFAULT_STEP)).toBe(3);
  });
});

describe('mineAgendaHeightAt', () => {
  it('multiplies the base by the step\'s factor, rounded to a whole pixel', () => {
    expect(mineAgendaHeightAt(96, 0)).toBe(Math.round(96 * 0.6));
    expect(mineAgendaHeightAt(96, 2)).toBe(96);
    expect(mineAgendaHeightAt(96, 4)).toBe(Math.round(96 * 1.8));
  });

  it('rounds a fractional result', () => {
    // 96 * 1.35 = 129.6
    expect(mineAgendaHeightAt(96, 3)).toBe(130);
  });

  it('clamps an out-of-range step before indexing the ladder', () => {
    expect(mineAgendaHeightAt(96, 99)).toBe(Math.round(96 * 1.8));
  });
});

describe('mineAgendaKeepAnchored', () => {
  it('holds the viewport middle when no point is named — a button press', () => {
    // fixed=0 for a clean fraction: offset 100, viewport 200 -> hold=100,
    // point = 100+100-0 = 200, old content 400 -> fraction 0.5; new content
    // 800 -> scaled 400; result = 400+0-100 = 300.
    expect(mineAgendaKeepAnchored(100, 200, 0, 400, 800, undefined)).toBe(300);
  });

  it('holds a NAMED point — a pinch\'s own gesture location', () => {
    // hold=50 instead of the middle: point = 100+50-0=150, fraction
    // 150/400=0.375, scaled = 0.375*800=300, result=300+0-50=250.
    expect(mineAgendaKeepAnchored(100, 200, 0, 400, 800, 50)).toBe(250);
  });

  it('holds the fixed part (the all-day band) out of the scaling', () => {
    // fixed=40: oldScaled=360, point=100+100-40=160, fraction=160/360,
    // newScaled=760, scaled=160/360*760 ≈ 337.78 -> round 338,
    // result = 338+40-100 = 278.
    expect(mineAgendaKeepAnchored(100, 200, 40, 400, 800, undefined)).toBe(278);
  });

  it('never returns a negative offset', () => {
    expect(mineAgendaKeepAnchored(0, 200, 0, 800, 100, undefined)).toBeGreaterThanOrEqual(0);
  });
});

describe('mineAgendaPinchRungs', () => {
  it('earns a rung once PINCH_SPAN is crossed, negative delta zooms in', () => {
    const first = mineAgendaPinchRungs(0, -40);

    expect(first.rungs).toBe(1);
    expect(first.carried).toBe(-8);
  });

  it('carries the remainder into the next call', () => {
    const first = mineAgendaPinchRungs(0, -40);
    const second = mineAgendaPinchRungs(first.carried, -30);

    expect(second.rungs).toBe(1);
    expect(second.carried).toBe(-6);
  });

  it('drops the carry on a reversal rather than netting against it', () => {
    const first = mineAgendaPinchRungs(0, -40);
    const reversed = mineAgendaPinchRungs(first.carried, 5);

    expect(reversed.rungs).toBe(0);
    expect(reversed.carried).toBe(5);
  });

  it('never returns -0', () => {
    const result = mineAgendaPinchRungs(0, 5);

    expect(result.rungs).toBe(0);
    expect(Object.is(result.rungs, -0)).toBe(false);
  });
});

describe('mineAgendaStoredStep / mineAgendaRememberStep', () => {
  it('round-trips through localStorage', () => {
    mineAgendaRememberStep(3);

    expect(window.localStorage.getItem(MINE_AGENDA_ZOOM_STORAGE_KEY)).toBe('3');
    expect(mineAgendaStoredStep()).toBe(3);
  });

  it('answers null, not the fallback, when nothing is stored', () => {
    expect(mineAgendaStoredStep()).toBeNull();
  });

  it('is silent when localStorage throws — a browser that will not remember is still zoomed for the page\'s own life', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(() => mineAgendaStoredStep()).not.toThrow();
    expect(mineAgendaStoredStep()).toBeNull();

    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(() => mineAgendaRememberStep(3)).not.toThrow();

    spy.mockRestore();
    setSpy.mockRestore();
  });
});

describe('mineAgendaBindPinch', () => {
  it('spends a ctrl+wheel and calls onRungs once a rung is earned', () => {
    const el = document.createElement('div');
    const onRungs = vi.fn();
    const unbind = mineAgendaBindPinch(el, onRungs);

    const event = new WheelEvent('wheel', { deltaY: -40, ctrlKey: true, cancelable: true });

    el.dispatchEvent(event);

    expect(onRungs).toHaveBeenCalledTimes(1);
    expect(onRungs).toHaveBeenCalledWith(1, expect.anything());
    expect(event.defaultPrevented).toBe(true);

    unbind();
  });

  it('ignores a wheel with no ctrlKey — that is just scrolling', () => {
    const el = document.createElement('div');
    const onRungs = vi.fn();
    const unbind = mineAgendaBindPinch(el, onRungs);

    el.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, ctrlKey: false, cancelable: true }));

    expect(onRungs).not.toHaveBeenCalled();

    unbind();
  });

  it('unbinds every listener it bound', () => {
    const el = document.createElement('div');
    const addSpy = vi.spyOn(el, 'addEventListener');
    const removeSpy = vi.spyOn(el, 'removeEventListener');

    const unbind = mineAgendaBindPinch(el, vi.fn());
    const boundTypes = addSpy.mock.calls.map((call) => call[0]);

    unbind();

    const removedTypes = removeSpy.mock.calls.map((call) => call[0]);

    expect(new Set(removedTypes)).toEqual(new Set(boundTypes));
  });
});

describe('useMineAgendaZoom', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => {
      cb(0);

      return 0;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    // Most of this block's own presses anchor with no `.tasks-pane` fixture
    // in the document, so `scrollPaneTo` falls through to a real
    // `window.scrollTo` — jsdom has no scrolling model and logs "not
    // implemented" for it. Silenced globally here; the one test that cares
    // about the call itself installs its own spy over this default.
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    // This block is about the ladder, whose mechanics are easiest read from the
    // unzoomed rung; the shipped default (0.8x) has its own test below.
    window.localStorage.setItem(MINE_AGENDA_ZOOM_STORAGE_KEY, String(MINE_AGENDA_ZOOM_NATURAL_STEP));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens at the default rung (0.8x) with nothing remembered, and a remembered choice wins', () => {
    window.localStorage.removeItem(MINE_AGENDA_ZOOM_STORAGE_KEY);
    const { scope } = agendaFixture(96);

    const { result } = renderHook(() => useMineAgendaZoom());

    expect(result.current.step).toBe(MINE_AGENDA_ZOOM_DEFAULT_STEP);
    expect(result.current.hourHeightPx).toBe(77); // round(96 * 0.8)
    expect(scope.style.getPropertyValue('--agenda-hour')).toBe('77px');

    window.localStorage.setItem(MINE_AGENDA_ZOOM_STORAGE_KEY, '3');
    const again = renderHook(() => useMineAgendaZoom());

    expect(again.result.current.step).toBe(3);
  });

  it('writes the default rung onto a scope that mounts after the hook — agendaDrag reads it', () => {
    window.localStorage.removeItem(MINE_AGENDA_ZOOM_STORAGE_KEY);
    const { result, rerender } = renderHook(() => useMineAgendaZoom());
    const { scope } = agendaFixture(104);

    rerender();

    expect(scope.style.getPropertyValue('--agenda-hour')).toBe('83px'); // round(104 * 0.8)
    expect(result.current.hourHeightPx).toBe(83);
  });

  it('starts at the natural step when that is what was remembered', () => {
    agendaFixture(96);

    const { result } = renderHook(() => useMineAgendaZoom());

    expect(result.current.step).toBe(MINE_AGENDA_ZOOM_NATURAL_STEP);
    expect(result.current.hourHeightPx).toBe(96);
    expect(result.current.zoomOutDisabled).toBe(false);
    expect(result.current.zoomInDisabled).toBe(false);
  });

  it('corrects hourHeightPx to the real --agenda-hour-base once mounted, even at the default step', () => {
    // A mobile base (104) — the hook's own initial state (before mount)
    // starts at the fallback (96); the mount effect must still correct it
    // even though the step itself never moves off the default.
    agendaFixture(104);

    const { result } = renderHook(() => useMineAgendaZoom());

    expect(result.current.hourHeightPx).toBe(104);
  });

  it('falls back to 96 when --agenda-hour-base is unreadable — the FALLBACK_HOUR fix', () => {
    const scope = document.createElement('div');

    scope.setAttribute('data-mine-agenda-scope', '');
    // No --agenda-hour-base declared at all.
    document.body.appendChild(scope);

    const { result } = renderHook(() => useMineAgendaZoom());

    expect(result.current.hourHeightPx).toBe(MINE_AGENDA_ZOOM_FALLBACK_HOUR_PX);
  });

  it('zoomIn moves one rung, writes --agenda-hour, and remembers the choice', () => {
    const { scope } = agendaFixture(96);
    const { result } = renderHook(() => useMineAgendaZoom());

    act(() => result.current.zoomIn());

    expect(result.current.step).toBe(3);
    expect(result.current.hourHeightPx).toBe(130); // round(96 * 1.35)
    expect(scope.style.getPropertyValue('--agenda-hour')).toBe('130px');
    expect(window.localStorage.getItem(MINE_AGENDA_ZOOM_STORAGE_KEY)).toBe('3');
  });

  it('zoomOut at the natural step removes nothing — there was nothing inline to remove — but moving past it writes, and returning to natural removes again', () => {
    const { scope } = agendaFixture(96);
    const { result } = renderHook(() => useMineAgendaZoom());

    act(() => result.current.zoomOut());
    expect(scope.style.getPropertyValue('--agenda-hour')).toBe(`${Math.round(96 * 0.8)}px`);

    act(() => result.current.zoomIn());
    expect(result.current.step).toBe(MINE_AGENDA_ZOOM_NATURAL_STEP);
    expect(scope.style.getPropertyValue('--agenda-hour')).toBe('');
  });

  it('disables the out button at the floor and stops responding past it', () => {
    agendaFixture(96);

    const { result } = renderHook(() => useMineAgendaZoom());

    act(() => result.current.zoomOut());
    act(() => result.current.zoomOut());

    expect(result.current.step).toBe(0);
    expect(result.current.zoomOutDisabled).toBe(true);

    const before = window.localStorage.getItem(MINE_AGENDA_ZOOM_STORAGE_KEY);

    act(() => result.current.zoomOut());

    expect(result.current.step).toBe(0);
    expect(window.localStorage.getItem(MINE_AGENDA_ZOOM_STORAGE_KEY)).toBe(before);
  });

  it('disables the in button at the ceiling', () => {
    agendaFixture(96);

    const { result } = renderHook(() => useMineAgendaZoom());

    act(() => result.current.zoomIn());
    act(() => result.current.zoomIn());

    expect(result.current.step).toBe(4);
    expect(result.current.zoomInDisabled).toBe(true);
  });

  it('applies a remembered step on mount, without anchoring the scroll', () => {
    mineAgendaRememberStep(4);

    const pane = document.createElement('div');

    pane.className = 'tasks-pane';
    Object.defineProperty(pane, 'scrollTop', { value: 250, writable: true });
    document.body.appendChild(pane);

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    agendaFixture(96);

    const { result } = renderHook(() => useMineAgendaZoom());

    expect(result.current.step).toBe(4);
    expect(result.current.hourHeightPx).toBe(Math.round(96 * 1.8));
    // Unmoved: no anchoring on the initial restore.
    expect(pane.scrollTop).toBe(250);
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it('brackets the DOM write with the transient zooming marker, set then cleared, synchronously', () => {
    const { scope } = agendaFixture(96);
    const setSpy = vi.spyOn(scope, 'setAttribute');
    const removeSpy = vi.spyOn(scope, 'removeAttribute');

    const { result } = renderHook(() => useMineAgendaZoom());

    act(() => result.current.zoomIn());

    const setIndex = setSpy.mock.calls.findIndex((call) => call[0] === MINE_AGENDA_ZOOMING_ATTR);
    const removeIndex = removeSpy.mock.calls.findIndex((call) => call[0] === MINE_AGENDA_ZOOMING_ATTR);

    expect(setIndex).toBeGreaterThanOrEqual(0);
    expect(removeIndex).toBeGreaterThanOrEqual(0);
    // And it is gone by the time the press has finished — never left set.
    expect(scope.hasAttribute(MINE_AGENDA_ZOOMING_ATTR)).toBe(false);
  });

  it('re-applies on resize at a non-default step, against the NEW base', () => {
    const { scope } = agendaFixture(96);

    const { result } = renderHook(() => useMineAgendaZoom());

    act(() => result.current.zoomIn());
    expect(scope.style.getPropertyValue('--agenda-hour')).toBe('130px');

    // Base changes (crossing the 640px breakpoint) — resize must redraw at
    // the SAME step against the NEW base.
    scope.style.setProperty('--agenda-hour-base', '104px');
    act(() => window.dispatchEvent(new Event('resize')));

    expect(scope.style.getPropertyValue('--agenda-hour')).toBe(`${Math.round(104 * 1.35)}px`);
  });

  // ─────────────────────────────────────────────────────────────────────
  // Seams review #9 — the resize handler used to return early at the default
  // step, porting `agenda-zoom.js:296-301`'s reason ("nothing written to
  // correct"). True in Blade, where CSS owns the height; in React `hourHeightPx`
  // is a number only this hook supplies, so the grid kept the OLD hour height
  // for the life of the page after a rotate across 640px.
  // ─────────────────────────────────────────────────────────────────────

  it('re-reads the base on resize AT THE DEFAULT STEP — the grid has no other source for it', () => {
    const { scope } = agendaFixture(96);

    const { result } = renderHook(() => useMineAgendaZoom());

    expect(result.current.step).toBe(MINE_AGENDA_ZOOM_NATURAL_STEP);
    expect(result.current.hourHeightPx).toBe(96);

    // A phone rotates: `app.css:3096`'s `(max-width: 640px)` rule re-declares
    // both properties on `[data-mine-agenda-scope]`.
    scope.style.setProperty('--agenda-hour-base', '104px');
    act(() => window.dispatchEvent(new Event('resize')));

    expect(result.current.hourHeightPx).toBe(104);
  });

  it('still writes NOTHING inline at the default step on a resize — the base is re-read, not pinned', () => {
    const { scope } = agendaFixture(96);

    renderHook(() => useMineAgendaZoom());

    scope.style.setProperty('--agenda-hour-base', '104px');
    act(() => window.dispatchEvent(new Event('resize')));

    // `agenda-zoom.js:222-227`'s own rule, kept: "a computed pixel value
    // pinned inline at the natural step would be the same height today and a
    // stale one the day the stylesheet's own media query changes."
    expect(scope.style.getPropertyValue('--agenda-hour')).toBe('');
  });

  // ─────────────────────────────────────────────────────────────────────
  // `gutterPx` — parity review #10. `--agenda-gutter` was declared, twinned
  // for the React scope, and read by nobody: all four Tier A gutters
  // hardcoded 62, so a 390px screen drew its canvas 16px further right than
  // Blade's.
  // ─────────────────────────────────────────────────────────────────────

  it('reads --agenda-gutter back and publishes it as gutterPx', () => {
    agendaFixture(104, 46);

    const { result } = renderHook(() => useMineAgendaZoom());

    expect(result.current.gutterPx).toBe(46);
  });

  it('falls back to 62 when --agenda-gutter is unreadable, and before the scope has mounted', () => {
    const { result } = renderHook(() => useMineAgendaZoom());

    expect(result.current.gutterPx).toBe(MINE_AGENDA_GUTTER_FALLBACK_PX);
    expect(MINE_AGENDA_GUTTER_FALLBACK_PX).toBe(62);

    agendaFixture(96); // no --agenda-gutter declared at all
    const { result: mounted } = renderHook(() => useMineAgendaZoom());

    expect(mounted.current.gutterPx).toBe(62);
  });

  it('moves the gutter on a resize across the breakpoint, at the default step', () => {
    const { scope } = agendaFixture(96, 62);

    const { result } = renderHook(() => useMineAgendaZoom());

    expect(result.current.gutterPx).toBe(62);

    scope.style.setProperty('--agenda-gutter', '46px');
    act(() => window.dispatchEvent(new Event('resize')));

    expect(result.current.gutterPx).toBe(46);
  });

  it('does NOT zoom the gutter — the ladder scales height, and a gutter is the same width at every rung', () => {
    agendaFixture(96, 62);

    const { result } = renderHook(() => useMineAgendaZoom());

    act(() => result.current.zoomIn());

    expect(result.current.hourHeightPx).toBe(130);
    expect(result.current.gutterPx).toBe(62);
  });

  it('corrects both numbers in a LAYOUT effect, so a phone never paints at 96/62 first — L39', () => {
    agendaFixture(104, 46);

    // ⚠️ `flushSync`, NOT `renderHook` — `act()` flushes layout AND passive
    // effects before it returns, so it cannot tell the two apart and a test
    // written with it would be green on the defect. `flushSync` runs the
    // commit's LAYOUT effects (and the synchronous re-render their `setState`
    // schedules) and returns; a passive effect is still only queued. So on
    // `useEffect` — what this hook shipped with — `seen` is the SSR-safe
    // fallback pair, and the phone gets one painted frame at 96/62 before the
    // repaint at 104/46. L39, and seams review #9's "related and still not
    // applied".
    const host = document.createElement('div');

    document.body.appendChild(host);

    const root = createRoot(host);
    let seen: { hour: number; gutter: number } | null = null;

    function Probe(): null {
      const zoom = useMineAgendaZoom();

      seen = { hour: zoom.hourHeightPx, gutter: zoom.gutterPx };

      return null;
    }

    flushSync(() => root.render(createElement(Probe)));

    expect(seen).toEqual({ hour: 104, gutter: 46 });

    flushSync(() => root.unmount());
  });

  it('a ctrl+wheel over the scope steps the ladder', () => {
    agendaFixture(96);

    const { result } = renderHook(() => useMineAgendaZoom());
    const scope = document.querySelector('[data-mine-agenda-scope]') as HTMLElement;

    act(() => {
      scope.dispatchEvent(new Event('pointerover', { bubbles: true }));
      scope.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, ctrlKey: true, cancelable: true, bubbles: true }));
    });

    expect(result.current.step).toBe(3);
  });

  // ── Decision G, step 9 — `onPastEnd`.

  function pinch(deltaY: number): void {
    const scope = document.querySelector('[data-mine-agenda-scope]') as HTMLElement;

    act(() => {
      scope.dispatchEvent(new Event('pointerover', { bubbles: true }));
      scope.dispatchEvent(new WheelEvent('wheel', { deltaY, ctrlKey: true, cancelable: true, bubbles: true }));
    });
  }

  it('below the last rung a pinch changes the hour height and never calls onPastEnd', () => {
    agendaFixture(96);

    const onPastEnd = vi.fn();
    const { result } = renderHook(() => useMineAgendaZoom({ onPastEnd }));

    pinch(-40);

    expect(result.current.hourHeightPx).toBe(130);
    expect(onPastEnd).not.toHaveBeenCalled();
  });

  it('at the last rung a pinch in calls onPastEnd(+1) with the event, and the hour height holds', () => {
    agendaFixture(96);
    window.localStorage.setItem(MINE_AGENDA_ZOOM_STORAGE_KEY, String(MINE_AGENDA_ZOOM_STEPS.length - 1));

    const onPastEnd = vi.fn();
    const { result } = renderHook(() => useMineAgendaZoom({ onPastEnd }));
    const before = result.current.hourHeightPx;

    pinch(-40);

    expect(onPastEnd).toHaveBeenCalledWith(1, expect.objectContaining({ ctrlKey: true }));
    expect(result.current.hourHeightPx).toBe(before);
  });

  it('fires once per gesture, and not from a gesture that was still changing the hour height', () => {
    vi.useFakeTimers();
    agendaFixture(96);
    window.localStorage.setItem(MINE_AGENDA_ZOOM_STORAGE_KEY, String(MINE_AGENDA_ZOOM_STEPS.length - 2));

    const onPastEnd = vi.fn();
    const { result } = renderHook(() => useMineAgendaZoom({ onPastEnd }));

    for (let i = 0; i < 5; i++) {
      pinch(-40);
      vi.advanceTimersByTime(16);
    }

    expect(result.current.step).toBe(MINE_AGENDA_ZOOM_STEPS.length - 1);
    expect(onPastEnd).not.toHaveBeenCalled();

    vi.advanceTimersByTime(400);

    for (let i = 0; i < 5; i++) {
      pinch(-40);
      vi.advanceTimersByTime(16);
    }

    expect(onPastEnd).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('at the first rung a pinch out calls onPastEnd(-1)', () => {
    agendaFixture(96);
    window.localStorage.setItem(MINE_AGENDA_ZOOM_STORAGE_KEY, '0');

    const onPastEnd = vi.fn();

    renderHook(() => useMineAgendaZoom({ onPastEnd }));
    pinch(40);

    expect(onPastEnd).toHaveBeenCalledWith(-1, expect.anything());
  });

  // Plan §11c — the desktop's Plan draws its scope only after the day is read.
  it('a scope drawn AFTER the hook mounted still zooms on a pinch (bound on document, filtered to the scope)', () => {
    const { result } = renderHook(() => useMineAgendaZoom());
    const { scope } = agendaFixture(96);
    const outside = document.createElement('div');
    document.body.appendChild(outside);

    const away = new WheelEvent('wheel', { deltaY: -40, ctrlKey: true, cancelable: true, bubbles: true });
    act(() => {
      outside.dispatchEvent(away);
    });
    expect(result.current.step).toBe(MINE_AGENDA_ZOOM_NATURAL_STEP);
    expect(away.defaultPrevented).toBe(false);

    act(() => {
      scope.dispatchEvent(new Event('pointerover', { bubbles: true }));
      scope.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, ctrlKey: true, cancelable: true, bubbles: true }));
    });
    expect(result.current.step).toBe(MINE_AGENDA_ZOOM_NATURAL_STEP + 1);
  });

  // Review L5: a non-passive wheel listener makes every scroll it covers wait on the main thread.
  it('holds the non-passive wheel only while the pointer is over the scope', () => {
    renderHook(() => useMineAgendaZoom());
    const { scope } = agendaFixture(96);
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const wheels = (spy: typeof add) => spy.mock.calls.filter((call) => call[0] === 'wheel').length;

    expect(wheels(add)).toBe(0);
    act(() => {
      scope.dispatchEvent(new Event('pointerover', { bubbles: true }));
    });
    expect(wheels(add)).toBe(1);
    act(() => {
      outside.dispatchEvent(new Event('pointerover', { bubbles: true }));
    });
    expect(wheels(remove)).toBe(1);
    add.mockRestore();
    remove.mockRestore();
  });

  it('Safari: a gesturechange whose gesturestart this binder never saw (a remount mid-pinch) is ignored', () => {
    const { scope } = agendaFixture(96);
    const { result } = renderHook(() => useMineAgendaZoom());
    const gesture = (type: string, scale: number) =>
      act(() => {
        scope.dispatchEvent(Object.assign(new Event(type, { cancelable: true, bubbles: true }), { scale, clientY: 0 }));
      });

    gesture('gesturechange', 2);

    expect(result.current.step).toBe(MINE_AGENDA_ZOOM_NATURAL_STEP);

    gesture('gesturestart', 1);
    gesture('gesturechange', 2);

    expect(result.current.step).not.toBe(MINE_AGENDA_ZOOM_NATURAL_STEP);
  });

  it('without onPastEnd (/plan, desktop) a pinch past the end does nothing, as before', () => {
    agendaFixture(96);
    window.localStorage.setItem(MINE_AGENDA_ZOOM_STORAGE_KEY, String(MINE_AGENDA_ZOOM_STEPS.length - 1));

    const { result } = renderHook(() => useMineAgendaZoom());

    pinch(-40);

    expect(result.current.step).toBe(MINE_AGENDA_ZOOM_STEPS.length - 1);
  });
});

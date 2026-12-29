/**
 * `usePlanRowMenuSeams` — the two vanilla-shaped globals `/plan`'s React page
 * publishes so `web/menu/row.ts`'s own backlog-row menu draws "Plan the next
 * slot" and "Plan at a time…" honestly. See the hook's own top docblock for
 * why these globals exist and why they keep vanilla's signature (the row
 * ELEMENT, not a request object) rather than the store's.
 *
 * ⚠️ NO `@testing-library/jest-dom` HERE — matches `PlanAtHost.test.tsx`'s own
 * note: the package is not a dependency of this tree, so every assertion below
 * reads a plain value back rather than reaching for jest-dom sugar that does
 * not exist here (`expect`'s own vitest matchers are fine; it is only
 * jest-dom that is absent).
 */

import { act, render, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes } from '../../../chrome/__tests__/flashes';
import { remainingMinutesFor, wantedMinutesFor } from '@piju/ui/components/app/plan/planRow';
import { usePlanRowMenuSeams, type PlanRowMenuFacts } from '../usePlanRowMenuSeams';
import { _resetForTests, readPlanAtOpen } from '../planAtStore';
import { _resetPlanBookForTests } from '../planBook';

function Probe({ facts }: { facts: PlanRowMenuFacts }): null {
  usePlanRowMenuSeams(facts);

  return null;
}

function baseFacts(over: Partial<PlanRowMenuFacts> = {}): PlanRowMenuFacts {
  return {
    day: '2026-09-15',
    dayLabel: 'Tuesday 15 September 2026',
    titles: { 7: 'Draft the memo' },
    estimates: { 7: 90 },
    planned: { 7: 30 },
    newTaskMinutes: 60,
    ...over,
  };
}

/** A backlog row, the way `PlanBacklogRow.tsx` draws one — `data-plan-task`, and (optionally) the `[role="link"]` the title falls back to. */
function makeRow(taskId: string | null, linkText?: string): HTMLElement {
  const row = document.createElement('div');

  if (taskId !== null) {
    row.setAttribute('data-plan-task', taskId);
  }

  if (linkText !== undefined) {
    const link = document.createElement('span');

    link.setAttribute('role', 'link');
    link.textContent = linkText;
    row.appendChild(link);
  }

  return row;
}

/** `TasksPlanAt.open`'s declared type is `(row: Element) => void` — web/menu/row.ts's own calling convention, per the hook's top docblock — even though the real implementation answers `boolean`. Cast once here rather than fight the declared seam type at every call site. */
function openAt(row: Element): boolean {
  return (window.TasksPlanAt!.open as unknown as (row: Element) => boolean)(row);
}

function planNextSlot(row: Element): boolean {
  return window.TasksPlanner!.planNextSlot!(row);
}

function routeFetch(handlers: Record<string, () => Promise<unknown>>): ReturnType<typeof vi.fn> {
  return vi.fn().mockImplementation((url: string) => {
    for (const [needle, body] of Object.entries(handlers)) {
      if (typeof url === 'string' && url.includes(needle)) {
        return body().then((payload) => ({ ok: true, json: () => Promise.resolve(payload) }));
      }
    }

    return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
  });
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  _resetForTests();
  _resetPlanBookForTests();
});

afterEach(() => {
  _resetForTests();
  _resetPlanBookForTests();
  delete (window as unknown as Record<string, unknown>).TasksPlanAt;
  delete (window as unknown as Record<string, unknown>).TasksPlanner;
  window.history.pushState({}, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('mount / unmount', () => {
  it('installs all three functions on mount, and removes all three on unmount', () => {
    const { unmount } = render(<Probe facts={baseFacts()} />);

    expect(typeof window.TasksPlanAt?.open).toBe('function');
    expect(typeof window.TasksPlanAt?.close).toBe('function');
    expect(typeof window.TasksPlanner?.planNextSlot).toBe('function');

    unmount();

    expect(window.TasksPlanAt?.open).toBeUndefined();
    expect(window.TasksPlanAt?.close).toBeUndefined();
    expect(window.TasksPlanner?.planNextSlot).toBeUndefined();
  });
});

describe('TasksPlanAt.open', () => {
  it('opens the store with taskId, title (from the titles map), day/dayLabel and wantedMinutes = estimate - planned', () => {
    render(<Probe facts={baseFacts()} />);

    let claimed = false;

    act(() => {
      claimed = openAt(makeRow('7'));
    });

    expect(claimed).toBe(true);
    expect(readPlanAtOpen()).toEqual({
      open: true,
      taskId: 7,
      title: 'Draft the memo',
      day: '2026-09-15',
      dayLabel: 'Tuesday 15 September 2026',
      wantedMinutes: wantedMinutesFor(90, 30),
    });
  });

  it('returns false and leaves the store closed for a row with no data-plan-task, an empty one, or a non-numeric one', () => {
    render(<Probe facts={baseFacts()} />);

    const rows = [makeRow(null), makeRow(''), makeRow('not-a-number')];

    for (const row of rows) {
      let claimed = true;

      act(() => {
        claimed = openAt(row);
      });

      expect(claimed).toBe(false);
    }

    expect(readPlanAtOpen()).toEqual({ open: false });
  });

  it("falls back to the row's [role=\"link\"] text, trimmed, when titles has no entry for the id", () => {
    render(<Probe facts={baseFacts({ titles: {} })} />);

    act(() => {
      openAt(makeRow('7', '  Fallback title from the row  '));
    });

    expect(readPlanAtOpen()).toMatchObject({ title: 'Fallback title from the row' });
  });

  it('answers wantedMinutes 0 when the task carries no estimate at all — an absent key, not a zero one', () => {
    render(<Probe facts={baseFacts({ estimates: {}, planned: { 7: 10 } })} />);

    act(() => {
      openAt(makeRow('7'));
    });

    expect(readPlanAtOpen()).toMatchObject({ wantedMinutes: 0 });
  });

  it('answers wantedMinutes 0, NOT floored to 5, when planned already meets or exceeds the estimate', () => {
    render(<Probe facts={baseFacts({ estimates: { 7: 30 }, planned: { 7: 30 } })} />);

    act(() => {
      openAt(makeRow('7'));
    });

    expect(readPlanAtOpen()).toMatchObject({ wantedMinutes: 0 });
  });

  it('reads facts fresh at call time, not captured at mount — a day change with no remount', () => {
    const { rerender } = render(<Probe facts={baseFacts({ day: '2026-09-15', dayLabel: 'Tuesday' })} />);

    rerender(<Probe facts={baseFacts({ day: '2026-09-16', dayLabel: 'Wednesday' })} />);

    act(() => {
      openAt(makeRow('7'));
    });

    expect(readPlanAtOpen()).toMatchObject({ day: '2026-09-16', dayLabel: 'Wednesday' });
  });
});

describe('TasksPlanner.planNextSlot', () => {
  it('returns true synchronously and GETs a /plan/slot URL naming the day and remainingMinutesFor(estimate, planned, newTaskMinutes)', async () => {
    const fetchMock = routeFetch({ '/plan/slot': () => Promise.resolve({ success: false, error: 'irrelevant here' }) });

    vi.stubGlobal('fetch', fetchMock);

    const facts = baseFacts({ estimates: { 7: 120 }, planned: { 7: 40 }, newTaskMinutes: 60 });

    render(<Probe facts={facts} />);

    let claimed = false;

    act(() => {
      claimed = planNextSlot(makeRow('7'));
    });

    expect(claimed).toBe(true);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const url = String(fetchMock.mock.calls[0][0]);
    const expectedMinutes = remainingMinutesFor(120, 40, 60);

    expect(url).toContain('/plan/slot');
    expect(url).toContain('day=2026-09-15');
    expect(url).toContain(`minutes=${expectedMinutes}`);
  });

  it('carries workspace=3 on the slot URL when ?workspace=3 is on the address bar', async () => {
    const fetchMock = routeFetch({ '/plan/slot': () => Promise.resolve({ success: false, error: 'irrelevant here' }) });

    vi.stubGlobal('fetch', fetchMock);

    window.history.pushState({}, '', '/plan?workspace=3');
    expect(window.location.search).toBe('?workspace=3');

    render(<Probe facts={baseFacts()} />);

    act(() => {
      planNextSlot(makeRow('7'));
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(String(fetchMock.mock.calls[0][0])).toContain('workspace=3');
  });

  it('on a successful slot answer for the asked day, POSTs /blocks and fires tasks:block-created with taskId/blockId/day/start/minutes', async () => {
    const fetchMock = routeFetch({
      '/plan/slot': () => Promise.resolve({ success: true, day: '2026-09-15', start: 540, minutes: 60 }),
      '/blocks': () => Promise.resolve({ success: true, block: { id: 777 } }),
    });

    vi.stubGlobal('fetch', fetchMock);

    const eventListener = vi.fn();

    document.addEventListener('tasks:block-created', eventListener);

    render(<Probe facts={baseFacts()} />);

    act(() => {
      planNextSlot(makeRow('7'));
    });

    await waitFor(() => expect(eventListener).toHaveBeenCalledTimes(1));

    const detail = (eventListener.mock.calls[0][0] as CustomEvent).detail;

    expect(detail).toEqual({ taskId: 7, blockId: 777, day: '2026-09-15', start: 540, minutes: 60 });

    const blocksCall = fetchMock.mock.calls.find((call) => call[0] === '/blocks');

    expect(blocksCall).toBeDefined();

    document.removeEventListener('tasks:block-created', eventListener);
  });

  it('drops a slot answer for a different day: no POST to /blocks, no event, no flash', async () => {
    const fetchMock = routeFetch({
      // The day this answers is NOT the day the facts asked for (2026-09-15).
      '/plan/slot': () => Promise.resolve({ success: true, day: '2026-09-16', start: 540, minutes: 60 }),
    });

    vi.stubGlobal('fetch', fetchMock);
    const said = captureFlashes();

    const eventListener = vi.fn();

    document.addEventListener('tasks:block-created', eventListener);

    render(<Probe facts={baseFacts()} />);

    act(() => {
      planNextSlot(makeRow('7'));
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await flushMicrotasks();

    expect(fetchMock.mock.calls.some((call) => call[0] === '/blocks')).toBe(false);
    expect(eventListener).not.toHaveBeenCalled();
    expect(said).toHaveLength(0);

    document.removeEventListener('tasks:block-created', eventListener);
  });

  it("flashes the server's refusal message with status 'danger' on a refused slot answer, and never POSTs /blocks", async () => {
    const fetchMock = routeFetch({
      '/plan/slot': () => Promise.resolve({ success: false, error: 'No gap' }),
    });

    vi.stubGlobal('fetch', fetchMock);
    const said = captureFlashes();

    render(<Probe facts={baseFacts()} />);

    act(() => {
      planNextSlot(makeRow('7'));
    });

    await waitFor(() => expect(said).toContainEqual({ message: 'No gap', status: 'danger' }));

    expect(fetchMock.mock.calls.some((call) => call[0] === '/blocks')).toBe(false);
  });

  it('reads facts fresh at call time, not captured at mount — a day change with no remount', async () => {
    const fetchMock = routeFetch({ '/plan/slot': () => Promise.resolve({ success: false, error: 'irrelevant here' }) });

    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(<Probe facts={baseFacts({ day: '2026-09-15' })} />);

    rerender(<Probe facts={baseFacts({ day: '2026-09-16' })} />);

    act(() => {
      planNextSlot(makeRow('7'));
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(String(fetchMock.mock.calls[0][0])).toContain('day=2026-09-16');
  });
});

describe('wantedMinutesFor vs remainingMinutesFor — the call sites must not be interchangeable', () => {
  /**
   * ⚠️ WHY THIS DESCRIBE BLOCK EXISTS. Every fixture above (`baseFacts()`'s own
   * 90/30/60, and `120`/`40`/`60` in the `planNextSlot` suite) happens to
   * answer the SAME number from `wantedMinutesFor()` and `remainingMinutesFor()`
   * — 60, and 80 — so swapping which function `usePlanRowMenuSeams.ts` calls at
   * `openAt` (~line 183, `wantedMinutesFor`) and at `planNextSlot` (~line 209,
   * `remainingMinutesFor`) would leave every test above green. These three
   * cases were chosen, and worked out from `planRow.ts`'s own code rather than
   * assumed, specifically because the two functions disagree on them.
   */

  it('an unestimated row (absent from `estimates` entirely): openAt asks for wantedMinutes 0, planNextSlot books the COMPOSED default (newTaskMinutes: 60) instead', async () => {
    const fetchMock = routeFetch({ '/plan/slot': () => Promise.resolve({ success: false, error: 'irrelevant here' }) });

    vi.stubGlobal('fetch', fetchMock);

    // Task 42 has no key in `estimates` at all — not `estimates: { 42: 0 }`.
    // `wantedMinutesFor(undefined, undefined)` rounds the missing estimate to
    // 0 and returns 0 outright (`wanted <= 0` short-circuits before `planned`
    // is even read) — the modal's own field applies the 5-minute floor, this
    // adapter must not. `remainingMinutesFor(undefined, undefined, 60)` takes
    // the OTHER branch entirely: `wanted` is not `> 0`, so it falls back to
    // `composed` (`newTaskMinutes`), snapped — `snap(60) === 60`.
    const facts = baseFacts({ titles: { 42: 'Untitled task' }, estimates: {}, planned: {}, newTaskMinutes: 60 });

    render(<Probe facts={facts} />);

    let claimed = false;

    act(() => {
      claimed = openAt(makeRow('42'));
    });

    expect(claimed).toBe(true);
    expect(readPlanAtOpen()).toMatchObject({ taskId: 42, wantedMinutes: 0 });

    act(() => {
      claimed = planNextSlot(makeRow('42'));
    });

    expect(claimed).toBe(true);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const url = String(fetchMock.mock.calls[0][0]);

    expect(url).toContain('/plan/slot');
    expect(url).toContain('minutes=60');
  });

  it('an unestimated row with no composed default either (newTaskMinutes: null): planNextSlot still books DEFAULT_MINUTES (60) — never 0, never null', async () => {
    const fetchMock = routeFetch({ '/plan/slot': () => Promise.resolve({ success: false, error: 'irrelevant here' }) });

    vi.stubGlobal('fetch', fetchMock);

    // `remainingMinutesFor(undefined, undefined, null)`: the estimate branch
    // is skipped (wanted = 0), and the fallback reads `Number(null ?? 0)` = 0,
    // which fails its own `fallback >= MIN_MINUTES` (5) guard — so this lands
    // on `DEFAULT_MINUTES` (60), not on the 0 the fallback's raw value would
    // otherwise be, and not on `null` itself reaching the URL.
    const facts = baseFacts({ titles: { 42: 'Untitled task' }, estimates: {}, planned: {}, newTaskMinutes: null });

    render(<Probe facts={facts} />);

    act(() => {
      planNextSlot(makeRow('42'));
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const url = String(fetchMock.mock.calls[0][0]);

    expect(url).toContain('minutes=60');
    expect(url).not.toContain('minutes=0');
    expect(url).not.toContain('minutes=null');
  });

  it('an estimate off the five-minute grid (7, nothing planned): openAt asks for the RAW remainder (7), planNextSlot books the SNAPPED-then-floored length (5) — they must not agree', async () => {
    const fetchMock = routeFetch({ '/plan/slot': () => Promise.resolve({ success: false, error: 'irrelevant here' }) });

    vi.stubGlobal('fetch', fetchMock);

    // wantedMinutesFor(7, 0) = 7 - 0 = 7. No snap, no floor: `plan-at.js`'s own
    // window applies MIN_MINUTES itself, on an already-zero answer only.
    //
    // remainingMinutesFor(7, 0, composed) = max(MIN_MINUTES, snap(7 - 0))
    // = max(5, snap(7)). `snap(7, 5)` rounds to the NEAREST multiple of 5:
    // |7-5|=2 is closer than |7-10|=3, so snap(7) = 5, and max(5, 5) = 5.
    // `composed` (999 here) is irrelevant on this path — the estimate branch
    // is taken either way, which is exactly why this case, and not the
    // composed-default one above, is what tells the two functions apart on
    // an ESTIMATED row.
    const facts = baseFacts({ titles: { 42: 'Odd estimate task' }, estimates: { 42: 7 }, planned: {}, newTaskMinutes: 999 });

    render(<Probe facts={facts} />);

    act(() => {
      openAt(makeRow('42'));
    });

    expect(readPlanAtOpen()).toMatchObject({ wantedMinutes: 7 });

    act(() => {
      planNextSlot(makeRow('42'));
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const url = String(fetchMock.mock.calls[0][0]);

    expect(url).toContain('minutes=5');
  });
});

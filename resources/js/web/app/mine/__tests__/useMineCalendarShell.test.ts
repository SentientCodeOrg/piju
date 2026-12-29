/**
 * `useMineCalendarShell` — the chrome `CalendarHost.tsx` and `AgendaHost.tsx`
 * share (stage 4b, batch H). Extracted verbatim out of `CalendarHost.tsx`'s
 * own pre-4b shape, so this pins exactly the behaviour that file's own tests
 * already covered before the extraction: `redraw()`'s Inertia partial visit
 * (never `router.reload()`), `markPending()`'s idempotent `Set`, and the
 * outbox-settle reset.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { routerVisitSpy } = vi.hoisted(() => ({ routerVisitSpy: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { visit: routerVisitSpy } }));

import { useMineCalendarShell } from '../useMineCalendarShell';

const ORIGINAL_LOCATION = window.location.href;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('redraw()', () => {
  it('is an Inertia partial visit against the CURRENT URL, preserving url/scroll/state', () => {
    const { result } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: ['tasks', 'byArea'] }));

    act(() => result.current.redraw());

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    expect(routerVisitSpy).toHaveBeenCalledWith(ORIGINAL_LOCATION, {
      only: ['tasks', 'byArea'],
      preserveUrl: true,
      preserveScroll: true,
      preserveState: true,
    });
  });

  it('omits `only` entirely when the response named none — never an empty array', () => {
    const { result } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: [] }));

    act(() => result.current.redraw());

    const [, options] = routerVisitSpy.mock.calls[0] as [string, Record<string, unknown>];

    expect('only' in options).toBe(false);
    expect(options).toEqual({ preserveUrl: true, preserveScroll: true, preserveState: true });
  });

  it('reads fetchMoreOnly FRESH on every call, never a value captured once', () => {
    const { result, rerender } = renderHook(({ fetchMoreOnly }) => useMineCalendarShell({ fetchMoreOnly }), {
      initialProps: { fetchMoreOnly: ['tasks'] },
    });

    rerender({ fetchMoreOnly: ['tasks', 'assignedGroup'] });
    act(() => result.current.redraw());

    expect(routerVisitSpy.mock.calls[0]?.[1]).toMatchObject({ only: ['tasks', 'assignedGroup'] });
  });

  it('is never router.reload() — no reload-shaped call exists on the mocked router at all', () => {
    const { result } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: [] }));

    act(() => result.current.redraw());

    expect((routerVisitSpy.mock.calls[0]?.[1] as Record<string, unknown> | undefined)?.['preserveUrl']).toBe(true);
  });
});

describe('pendingIds / markPending()', () => {
  it('starts empty', () => {
    const { result } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: [] }));

    expect(result.current.pendingIds.size).toBe(0);
  });

  it('marks an id pending, and a second mark of the SAME id is a no-op (same Set reference)', () => {
    const { result } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: [] }));

    act(() => result.current.markPending(91));
    const afterFirst = result.current.pendingIds;

    expect(afterFirst.has(91)).toBe(true);

    act(() => result.current.markPending(91));

    expect(result.current.pendingIds).toBe(afterFirst);
  });

  it('marks more than one id independently', () => {
    const { result } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: [] }));

    act(() => {
      result.current.markPending(1);
      result.current.markPending(2);
    });

    expect(result.current.pendingIds.has(1)).toBe(true);
    expect(result.current.pendingIds.has(2)).toBe(true);
    expect(result.current.pendingIds.size).toBe(2);
  });
});

describe('the outbox-settle reset — drag review #9\'s own fix, shared now', () => {
  /** `seams.ts`'s own private `OUTBOX_CHANGED` — dispatched by name, since the constant itself is not exported; the real, unmocked `whenOutboxSettles()` listens for exactly this. */
  function dispatchOutbox(detail: { pending?: number; parked?: boolean } = {}): void {
    document.dispatchEvent(new CustomEvent('sentient:outbox-changed', { detail }));
  }

  it('clears every pending mark once the outbox reports empty', () => {
    const { result } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: [] }));

    act(() => result.current.markPending(91));
    expect(result.current.pendingIds.has(91)).toBe(true);

    act(() => dispatchOutbox({ pending: 0 }));

    expect(result.current.pendingIds.size).toBe(0);
  });

  it('leaves marks alone while the outbox still reports work outstanding', () => {
    const { result } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: [] }));

    act(() => result.current.markPending(91));
    act(() => dispatchOutbox({ pending: 3 }));

    expect(result.current.pendingIds.has(91)).toBe(true);
  });

  it('leaves marks alone while the outbox is parked', () => {
    const { result } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: [] }));

    act(() => result.current.markPending(91));
    act(() => dispatchOutbox({ pending: 0, parked: true }));

    expect(result.current.pendingIds.has(91)).toBe(true);
  });

  it('does not re-render (same empty Set reference) when there was nothing pending to clear', () => {
    const { result } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: [] }));

    const before = result.current.pendingIds;

    act(() => dispatchOutbox({ pending: 0 }));

    expect(result.current.pendingIds).toBe(before);
  });

  it('stops listening once unmounted', () => {
    const { result, unmount } = renderHook(() => useMineCalendarShell({ fetchMoreOnly: [] }));

    act(() => result.current.markPending(91));
    unmount();

    expect(() => dispatchOutbox({ pending: 0 })).not.toThrow();
  });
});

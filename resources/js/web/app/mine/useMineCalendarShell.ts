/**
 * The calendar's shared chrome — stage 4b, batch H. `CalendarHost.tsx`
 * (month/week/year) and `AgendaHost.tsx` (day/days) are two SIBLING hosts,
 * never one component with a fourth arm (`AgendaHost.tsx`'s own top
 * docblock states why), but three pieces of container plumbing are
 * genuinely identical between them and would otherwise be two copies
 * drifting apart the first time one of them is fixed and the other is not:
 *
 *   - `redraw()` — an Inertia PARTIAL `visit()` with `only` when this
 *     response names one, **never** `router.reload()` (contract §2.4: "a
 *     prefetch answers any later visit with matching params", which is
 *     exactly what a bare reload would trip over).
 *   - `useMineLive` — ask again on the standard four live-update events,
 *     paused by the standard busy check.
 *   - `pendingIds`/`markPending`, drained the one moment every mark on the
 *     page is stale at once — `whenOutboxSettles()`'s own docblock, and the
 *     identical effect `BoardHost.tsx`/`ListHost.tsx` already carry (drag
 *     review #9 fixed the SAME gap in `CalendarHost.tsx` once already; this
 *     file is what stops a THIRD copy of that fix being owed the day
 *     `AgendaHost.tsx` needed the identical mark).
 *
 * Extracted verbatim out of `CalendarHost.tsx`'s own pre-4b shape — not
 * rewritten — so every existing `CalendarHost` test keeps passing unchanged:
 * the DOM this produces, the requests it sends and the state transitions it
 * drives are byte-for-byte what `CalendarHost.tsx` already did before this
 * file existed, just reachable from two hosts instead of one now.
 *
 * ⚠️ NOT SHARED HERE, ON PURPOSE: `chipDueOverride`/`spanOverride` (month/
 * week/year's own optimistic overlays) and whatever `AgendaHost.tsx` keeps
 * for its own fold state and drag overlays. Contract §4's own words: "The
 * genuinely shared chrome (`redraw()`, `useMineLive`, `pendingIds`) comes
 * out into `useMineCalendarShell.ts`" — three things, not every piece of
 * state either host happens to hold.
 */

import { useEffect, useState } from 'react';
import { router } from '@inertiajs/react';

import { useMineLive } from './useMineLive';
import { whenOutboxSettles } from '../../seams';

export interface UseMineCalendarShellOptions {
  /** `page.fetchMoreOnly` — read fresh on every `redraw()` call, exactly as `CalendarHost.tsx`'s own pre-extraction `redraw()` did (a plain closure over the latest render's `page`, not a value captured once). `string[]`, matching `MineCommonProps.fetchMoreOnly`'s own (mutable) wire type verbatim — Inertia's own `visit()` options want exactly that, never `readonly`. */
  fetchMoreOnly: string[];
}

export interface MineCalendarShell {
  /** An Inertia partial `visit()` with `only` when this response names one; `preserveUrl`/`preserveScroll`/`preserveState` throughout. Never `router.reload()`. */
  redraw(): void;
  /**
   * Every task/block id a write for this screen has queued to the offline
   * outbox and not yet seen settle. Feed straight to a chip's own `pending`
   * prop — `isPending={(id) => pendingIds.has(id)}`, `CalendarHost.tsx`'s
   * own established call shape.
   */
  pendingIds: ReadonlySet<number>;
  /** A drag/create engine's own `onXQueued` callback — marks one id pending. Idempotent: marking an already-pending id is a no-op, not a new `Set` (`was.has(taskId)` guard, unchanged from the pre-extraction code). */
  markPending(taskId: number): void;
}

/**
 * Call once per mounted calendar/agenda screen. See this file's own top
 * docblock for the shape and for what is deliberately NOT in here.
 */
export function useMineCalendarShell(options: UseMineCalendarShellOptions): MineCalendarShell {
  function redraw(): void {
    const only = options.fetchMoreOnly;

    router.visit(window.location.href, {
      ...(only.length > 0 ? { only } : {}),
      preserveUrl: true,
      preserveScroll: true,
      preserveState: true,
    });
  }

  const [pendingIds, setPendingIds] = useState<ReadonlySet<number>>(() => new Set());

  function markPending(taskId: number): void {
    setPendingIds((was) => {
      if (was.has(taskId)) return was;

      const next = new Set(was);

      next.add(taskId);

      return next;
    });
  }

  useMineLive({ reask: () => redraw() });

  // ⚠️ THE OUTBOX EMPTYING IS THE ONE MOMENT EVERY `pending` MARK IS STALE —
  // `whenOutboxSettles()`'s own docblock. Unconditional, mount-only: every
  // mark this screen has made becomes wrong the instant the outbox drains,
  // regardless of which engine made it.
  useEffect(() => whenOutboxSettles(() => setPendingIds((was) => (was.size === 0 ? was : new Set()))), []);

  return { redraw, pendingIds, markPending };
}

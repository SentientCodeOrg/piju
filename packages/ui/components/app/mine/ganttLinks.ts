/**
 * Which dependency links a Gantt can draw, and which it can only count — the
 * TypeScript half of `App\Services\GanttLinks`.
 *
 * ⚠️ A SECOND IMPLEMENTATION, ON PURPOSE, AND THE COST IS PAID DOWN IN THE
 * SAME COMMIT. dev-docs/2026-09-09-pijuapp-my-tasks.md §6.5, decision 1
 * (taken with the user 2026-09-11): the chart's layout is computed in Tier A
 * from raw ingredients rather than shipped pre-drawn, because the wire then
 * does not grow and recomputing on a zoom step is free. The cost accepted is
 * this file drifting from the PHP; `tests/Tasks/GanttLayoutAgreesTest.php`
 * and `__tests__/ganttLinks.test.ts` run BOTH over
 * `tests/fixtures/gantt-layout-cases.json`, so whichever side moves fails its
 * own suite. Change the rule here and you change it there, or the build says
 * so.
 *
 * ⚠️ PURE, WHICH IS WHY IT PORTS AT ALL. The PHP's own docblock: what is
 * decided here "is arithmetic over rows the caller already has". No query, no
 * DOM, no measurement — the pixels are the SVG overlay's problem, and that is
 * a different file.
 *
 * ⚠️ AN EDGE WITH ONE END OFF THE CHART IS A NUMBER, NEVER AN ARROW. Ported
 * whole, because it is the feature: "an arrow to nowhere is worse than a
 * count, because it claims a position". A link to a task on another board, or
 * to one whose dates put it outside the window, becomes "2 more" on whichever
 * bar IS drawn — which is true, and is the cue to open the drawer where both
 * ends are named.
 *
 * @see app/Services/GanttLinks.php — the other implementation, line for line.
 * @see dev-docs/2026-09-02-pijuapp-gantt-and-per-board-views.md §5.2
 */

/**
 * A task that got a bar. Both dates optional and nullable, mirroring the PHP's
 * `array{start: ?string, due: ?string}` — and mirroring `??`, which does not
 * distinguish a missing key from a null one.
 */
export interface GanttBar {
  start?: string | null;
  due?: string | null;
}

/** One row of `TaskDependencyService::linksAmong()`. */
export interface GanttLink {
  blocker: number;
  blocked: number;
}

/** One drawable arrow. `violated` is the one fact the chart adds on top of the split. */
export interface GanttArrow {
  from: number;
  to: number;
  violated: boolean;
}

/** What `plan()` answers: what to draw, and what to put a number on. */
export interface GanttPlan {
  arrows: GanttArrow[];
  /**
   * Keyed by the id of the end that IS on the chart, and in ascending id
   * order — the PHP `ksort()`s this, and a JavaScript object iterates
   * integer-like keys ascending whatever order they went in, so the two
   * agree without either having to sort at the call site.
   */
  more: Record<number, number>;
}

/**
 * How many arrows one chart will draw before it stops.
 *
 * ⚠️ NOT TIMIDITY, AND NOT A LIMIT ON THE DATA — the PHP constant's own
 * words. Every edge is still counted; an edge past this ceiling becomes a
 * badge like any other off-chart one, so nothing disappears. What it bounds
 * is the SVG: arrows are laid out by measuring both bars, per arrow, on every
 * zoom step, and a board where four hundred tasks each block three others is
 * twelve hundred forced layouts per press.
 */
export const MAX_ARROWS = 300;

/**
 * A link end as an id, mirroring the PHP's own `(int) ($link['blocker'] ?? 0)`.
 *
 * Shared with `criticalOf()` next door rather than written twice: the two
 * services are handed the SAME `$dependencyLinks` by `timeline.blade.php:369`
 * and `:375`, and two answers to "what is a malformed link end" would put the
 * path on a different set of edges from the arrows over it.
 */
export function idOf(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0;
}

/**
 * Whether the plan contradicts itself across one link.
 *
 * A blocker must FINISH before the thing it blocks may START. So the link is
 * violated when the blocker's last day falls on or after the blocked task's
 * first day — same day included, because a task cannot begin on the morning
 * its blocker is still being finished.
 *
 * ⚠️ A STATEMENT ABOUT THE DATES, NOT ABOUT THE WORK. Nothing here refuses
 * anything and nothing is corrected: a plan where a dependant starts before
 * its blocker ends is a real and common state, and the chart's job is to make
 * it visible rather than argue with it.
 *
 * ⚠️ A ONE-DATE TASK IS A MOMENT AT THAT DATE, the same reading
 * `TimelineWindow::bar()` draws: both ends of the comparison fall back to
 * whichever date the task has. Both bars are on the chart, so at least one
 * date is there by definition.
 *
 * ⚠️ STRING COMPARISON, AND IT IS EXACT — the PHP's own note. These are
 * `Y-m-d`, which sorts lexicographically exactly as it sorts chronologically;
 * parsing them to answer a `>=` would be two objects per link per page. In
 * JavaScript `>=` on two strings is the same lexicographic order, so this is
 * the identical comparison and not merely an equivalent one.
 */
export function violates(blocker: GanttBar, blocked: GanttBar): boolean {
  const ends = blocker.due ?? blocker.start ?? null;
  const begins = blocked.start ?? blocked.due ?? null;

  if (ends === null || begins === null) {
    return false;
  }

  return ends >= begins;
}

/**
 * Split a page's links into what can be drawn and what can only be counted.
 *
 * @param bars The tasks that got a bar, keyed by id. A task with no bar is
 *        not on the chart, whatever the reason — no dates, outside the
 *        window, or on a board this reader cannot open. ⚠️ MEMBERSHIP, NOT
 *        DATES: a bar present with two null dates is still ON the chart here,
 *        and gets an arrow. That is the PHP's `$bars[$from] ?? null` exactly,
 *        and it differs from `criticalOf()` beside it, which drops a bar it
 *        cannot date.
 * @param links What `TaskDependencyService::linksAmong()` answered.
 */
export function plan(bars: Record<number, GanttBar>, links: readonly GanttLink[]): GanttPlan {
  const arrows: GanttArrow[] = [];
  const more: Record<number, number> = {};
  const seen = new Set<string>();

  for (const link of links) {
    const from = idOf(link.blocker);
    const to = idOf(link.blocked);

    // ⚠️ A ROW POINTING AT ITSELF IS NOT DRAWN AND NOT COUNTED. The service
    // refuses to write one, and an old row or a direct write that got past it
    // would be an arrow leaving a bar and arriving back at it — which reads
    // as a rendering fault rather than as bad data, and would be reported as
    // one.
    if (from < 1 || to < 1 || from === to) {
      continue;
    }

    // The same edge twice is one arrow. `uq_dependencies` makes this
    // impossible today; a chart is not the place to find out it stopped
    // being.
    const key = `${from}:${to}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);

    const fromBar = bars[from] ?? null;
    const toBar = bars[to] ?? null;

    if (fromBar === null || toBar === null) {
      // One end is off the chart. Count it against whichever end IS on it; an
      // edge with NEITHER end drawn is nothing to say here — it belongs to
      // two tasks the reader is not looking at.
      if (fromBar !== null) {
        more[from] = (more[from] ?? 0) + 1;
      }

      if (toBar !== null) {
        more[to] = (more[to] ?? 0) + 1;
      }

      continue;
    }

    if (arrows.length >= MAX_ARROWS) {
      // Past the ceiling the edge is still the reader's business, so it is
      // counted at both ends rather than dropped. See the constant.
      more[from] = (more[from] ?? 0) + 1;
      more[to] = (more[to] ?? 0) + 1;

      continue;
    }

    arrows.push({ from, to, violated: violates(fromBar, toBar) });
  }

  // The PHP `ksort()`s here. Nothing to do: every key above is a positive
  // integer, and a JavaScript object enumerates integer-like keys in
  // ascending numeric order regardless of insertion order. The agreement
  // test pins that the two orders are in fact the same.
  return { arrows, more };
}

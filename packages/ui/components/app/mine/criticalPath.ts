/**
 * Which work cannot slip without moving the end of the project — the
 * TypeScript half of `App\Services\CriticalPath`.
 *
 * ⚠️ FLOAT, NOT "THE LONGEST CHAIN". The obvious reading of "critical path"
 * is the longest run of dependencies, and it is wrong here — a long chain
 * that finishes a fortnight early is not critical, and a two-task chain
 * landing on the last day is. What is computed is each task's FLOAT: how far
 * its deadline could move before it pushed something else, and through that
 * the end of the project. Zero float is critical; NEGATIVE float is critical
 * and already broken, which is the same task `violates()` next door draws a
 * red arrow into.
 *
 * ⚠️ THE DATES ARE FIXED, WHICH IS NOT WHAT A TEXTBOOK CPM ASSUMES. Classical
 * critical-path method is given durations and a start and SCHEDULES the work.
 * Nothing here schedules anything: a task has the dates somebody gave it, and
 * the question is what those dates already imply. So the walk is backwards
 * only — latest finish, then float — and there is no forward pass, because
 * the earliest start of everything is simply when it is.
 *
 * ⚠️ A FINISHED TASK IS STILL ON THE PATH — and nothing below tests for one,
 * because "finished" is not an input. `timeline.blade.php:359-367` builds
 * `$ganttBars` from every drawn row and does not filter a done task out, so a
 * completed blocker arrives here as a bar like any other and is marked like
 * any other. That is the behaviour, stated: a live-project reading would drop
 * it, and the path would then appear to begin in the middle of a chain with
 * nothing to say why the dates after it are what they are.
 *
 * ⚠️ AND ON A BOARD WITH NO LINKS AT ALL, whatever is due last is critical.
 * That is the definition doing its job rather than a hole in it — the last
 * thing to finish is by construction the thing whose slip moves the end — but
 * it is also why this is a control the reader turns ON.
 *
 * ⚠️ A SECOND IMPLEMENTATION, ON PURPOSE — §6.5 decision 1, taken with the
 * user 2026-09-11, and the drift is caught by
 * `tests/Tasks/GanttLayoutAgreesTest.php` and `__tests__/criticalPath.test.ts`
 * sharing `tests/fixtures/gantt-layout-cases.json`. See `ganttLinks.ts`'s own
 * docblock for the whole of that argument.
 *
 * @see app/Services/CriticalPath.php — the other implementation.
 * @see dev-docs/2026-09-02-pijuapp-gantt-and-per-board-views.md §5.4
 */

import type { GanttBar, GanttLink } from './ganttLinks';
import { idOf } from './ganttLinks';
import { mineSpanDayNumber } from './spanRules';

/**
 * The tasks with no slack, and the links that carry it between them.
 *
 * ⚠️ SETS, WHERE THE PHP RETURNS ARRAYS KEYED FOR `isset()`. Its own docblock
 * says what those keys are for — "Both keyed for `isset()`; a link's key is
 * `blocker:blocked`" — and a Set is that, spelled in a language that has one.
 * A list would not be: `links` is keyed by a STRING pair, never an id, so the
 * `number[]` an early sketch of this port named could not have held it, and
 * `tasks[]` as a list would invite a scan per bar per zoom step.
 */
export interface CriticalMarks {
  tasks: ReadonlySet<number>;
  links: ReadonlySet<string>;
}

/**
 * How many links the walk will follow before it gives up.
 *
 * ⚠️ NOT A GUARD AGAINST A RING — `TaskDependencyService::link()` refuses a
 * link that would make one, so the graph cannot cycle and this walk cannot
 * hang. It is a guard against a graph big enough that the answer costs more
 * than it is worth, and the honest behaviour past it is to mark NOTHING
 * rather than half a path, "because half a critical path is a claim about
 * work that is not true".
 *
 * ⚠️ AND IT IS NOT `MAX_ARROWS`. The two ceilings are different numbers on
 * different things: that one bounds the SVG and still counts every edge, this
 * one refuses to answer at all. A chart can be past one and not the other,
 * which the fixture has a case for.
 */
export const MAX_EDGES = 5000;

/** A `Y-m-d` as a count of days, or null when it is not one — tolerating the absent date the fallbacks produce. */
function day(iso: string | null): number | null {
  return iso === null ? null : mineSpanDayNumber(iso);
}

/**
 * @param bars The tasks on the chart, keyed by id. A task with no bar is not
 *        on screen and cannot be marked, so it is not in the graph either.
 * @param links The same rows `plan()` is handed.
 * @param order ⚠️ THE ORDER THE CHART'S ROWS ARE IN, AND IT IS LOAD-BEARING
 *        ON A TIE. The PHP walks `$ganttBars` in the order
 *        `timeline.blade.php:359-367` built it — chart row order — while a
 *        JavaScript object always enumerates integer-like keys ASCENDING,
 *        whatever order they were put in. The walk sorts by end date
 *        descending and both sorts are stable, so two bars ending on the same
 *        day are answered in input order — and where one of those two blocks
 *        the other, the loser's latest finish is not yet known and falls back
 *        to its own end date, which changes the answer. Pass the drawn row
 *        ids: they are what reproduces the server exactly.
 *
 *        ⚠️ **REQUIRED, AND IT WAS OPTIONAL FOR ONE AFTERNOON.** The batch
 *        that wrote this could not reach its consumer's files, so it gave
 *        the parameter a default — ascending id — and wrote in its report
 *        that the caller "must pass the drawn row ids or React and Blade
 *        will disagree". That is the same escape hatch as `gutterPx ?? 62`
 *        and `spaceContext` before it: a default that compiles, runs, and
 *        is quietly wrong on exactly the input that made the parameter
 *        necessary. A caller with no order to give must say so with
 *        `Object.keys(bars).map(Number)` at the call site, where a reader
 *        can see the claim being made. Ids named here with no bar are
 *        skipped; bars not named here are not walked at all.
 */
export function criticalOf(
  bars: Record<number, GanttBar>,
  links: readonly GanttLink[],
  order: readonly number[]
): CriticalMarks {
  const none: CriticalMarks = { tasks: new Set<number>(), links: new Set<string>() };
  const ids = order;

  if (Object.keys(bars).length === 0 || links.length > MAX_EDGES) {
    return none;
  }

  const ends = new Map<number, number>();
  const begins = new Map<number, number>();
  let latest: number | null = null;

  for (const id of ids) {
    const bar = bars[id] ?? null;

    if (bar === null) {
      continue;
    }

    // ⚠️ THE SAME FALLBACK EVERY OTHER READER OF THESE DATES MAKES: "one date
    // is a moment at that date", which is what `TimelineWindow::bar()` draws
    // and what `violates()` compares. A third reading here would put the path
    // on a different set of tasks from the arrows over it.
    const end = day(bar.due ?? bar.start ?? null);
    const begin = day(bar.start ?? bar.due ?? null);

    if (end === null || begin === null) {
      continue;
    }

    // A due date before its start — old rows exist, and the form no longer
    // allows it — is read as a moment at the due date rather than as a
    // negative duration, which would give the backward pass a task that takes
    // less than no time.
    ends.set(id, end);
    begins.set(id, Math.min(begin, end));

    if (latest === null || end > latest) {
      latest = end;
    }
  }

  if (latest === null) {
    return none;
  }

  // What each task blocks, among the tasks that are actually drawn.
  const blocks = new Map<number, Set<number>>();

  for (const link of links) {
    const from = idOf(link.blocker);
    const to = idOf(link.blocked);

    if (from === to || !ends.has(from) || !ends.has(to)) {
      continue;
    }

    const already = blocks.get(from);

    if (already === undefined) {
      blocks.set(from, new Set([to]));
    } else {
      already.add(to);
    }
  }

  // ⚠️ THE ORDER OF THE WALK IS THE WHOLE ALGORITHM, and it is why this sorts
  // rather than recursing. A task's latest finish depends on its successors'
  // latest STARTS, so every successor has to be answered first — and taking
  // the tasks latest-ending first does that, because a link points forward in
  // time. Where one does not — a blocker that finishes after its dependant
  // starts, the violated case — the successor may not have been answered yet,
  // and it falls back to the dates it actually has. That is the honest answer
  // for a plan that contradicts itself, and it is already drawn as a red
  // arrow.
  const walk = [...ends.keys()];

  walk.sort((a, b) => (ends.get(b) as number) - (ends.get(a) as number));

  const latestFinish = new Map<number, number>();
  const tasks = new Set<number>();
  const binding = new Map<number, number[]>();

  for (const id of walk) {
    let limit: number | null = null;
    let pinnedBy: number[] = [];

    for (const next of blocks.get(id) ?? []) {
      // The last day this may end is the day before its dependant must begin
      // — and where that dependant is ITSELF squeezed, the day before the
      // latest day IT could begin. That is its own latest finish less however
      // long it takes, which is the backward pass: without it a chain
      // finishing a fortnight early would be marked critical all the way
      // down, because each link would look only at the next task's fixed
      // start.
      const length = (ends.get(next) as number) - (begins.get(next) as number);
      const startsBy = (latestFinish.get(next) ?? (ends.get(next) as number)) - length;
      const by = startsBy - 1;

      if (limit === null || by < limit) {
        limit = by;
        pinnedBy = [next];
      } else if (by === limit) {
        // Two successors equally tight: both edges are on the path.
        pinnedBy.push(next);
      }
    }

    // Nothing waiting on it: the only thing it must not push is the end of
    // the project. ⚠️ `??`, NEVER `||` — day zero is 1970-01-01 and a falsy
    // limit is a real one.
    const finish = limit ?? latest;

    latestFinish.set(id, finish);

    if (finish <= (ends.get(id) as number)) {
      tasks.add(id);
      binding.set(id, pinnedBy);
    }
  }

  // ⚠️ AN EDGE IS ON THE PATH WHEN BOTH ENDS ARE, AND IT IS THE ONE THAT
  // PINNED THE BLOCKER. Both ends critical is not enough on its own: two
  // tasks can each be critical through different chains and be joined by a
  // link with a week of slack in it, and drawing that as part of the path
  // would say the slack is not there.
  const edges = new Set<string>();

  for (const [id, pinned] of binding) {
    for (const next of pinned) {
      if (tasks.has(next)) {
        edges.add(`${id}:${next}`);
      }
    }
  }

  return { tasks, links: edges };
}

/**
 * The span arithmetic both date-dragging engines write with — `/mine`'s
 * calendar bar and, from stage 5, its Gantt bar.
 *
 * ⚠️ THIS FILE IS THE SPLIT `spanDrag.ts:152-160` DEFERRED, AND IT IS THE
 * WHOLE REASON IT EXISTS. That comment inlined `resources/js/app/span-dates.js`
 * rather than share it, and named the day it would have to come out: "the day
 * a Gantt port needs the identical rule — that split is the lead's to make
 * then". dev-docs/2026-09-09-pijuapp-my-tasks.md §6.5 makes it: "Reuse,
 * decided: import the rule, never write a third copy." A second copy of
 * `shifted()`/`resized()` is not a duplicate that costs bytes — it is two
 * answers to "where does this bar land", and the one that drifts is the one
 * nobody is looking at.
 *
 * ⚠️ MOVED, NOT REWRITTEN. Every function below has the body `spanDrag.ts`
 * shipped, down to its docblock and its `span-dates.js` line citations. The
 * only edit made on the way across is a rename: the two file-private helpers
 * gained this file's `mineSpan` prefix and an `export`, because a shared
 * module's helpers are part of its surface and `criticalPath.ts` needs one of
 * them. `spanDrag.ts` imports and re-exports the rest under their own names,
 * so its own tests — which import them from there — still name the same
 * bindings, unchanged and untouched. Nothing here was "improved" on the way:
 * a behaviour change smuggled into a move is a change nobody reviewed.
 *
 * ⚠️ TIER A, WHICH IS WHY IT IS HERE AND NOT UNDER `web/`. There is no DOM in
 * any of it — strings and numbers in, strings and numbers out — and the Gantt
 * screen that will read it is a Tier A view. `criticalPath.ts` beside it
 * imports `mineSpanDayNumber()` for exactly the reason above: `CriticalPath`'s
 * own `day()` in PHP is this same arithmetic, and a third copy of it in the
 * browser would be the fork this file was made to close.
 *
 * ⚠️ THE GATING IS NOT HERE, AND THAT IS DELIBERATE. §6.5 again: a calendar
 * span has both dates by construction (a one-date task is a CHIP there, a
 * different element with a different engine), while a Gantt bar may honestly
 * have only one — `gantt-drag.js:170`, "ONE DATE IS ENOUGH, and requiring both
 * was wrong… demanding a pair here made most of a board undraggable for a
 * reason nothing on screen explained". So `mayMove()`/`spanOf()`/`forWire()`
 * stay with whichever engine owns the gesture; what is shared is the
 * arithmetic, which is the same on both screens.
 */


/** A `Y-m-d` string as a count of days, in UTC — never `new Date('2026-08-04')` local, which is a day behind for everybody east of Greenwich once read back through a UTC getter. */
export function mineSpanDayNumber(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return null;
  }

  const parts = iso.split('-').map(Number);
  const stamp = Date.UTC(parts[0], parts[1] - 1, parts[2]);

  return Number.isNaN(stamp) ? null : Math.round(stamp / 86400000);
}

/** A count of days back as `Y-m-d`. */
export function mineSpanDayString(days: number): string {
  return new Date(days * 86400000).toISOString().slice(0, 10);
}

export interface MineSpanDatePair {
  startDate: string;
  dueDate: string;
}

/** How many days lie between two dates. Negative when the second is earlier. */
export function mineSpanDaysBetween(from: string, to: string): number | null {
  const a = mineSpanDayNumber(from);
  const b = mineSpanDayNumber(to);

  return a === null || b === null ? null : b - a;
}

/**
 * Both dates, moved by the same number of days — `span-dates.js:89-98`'s own
 * `shifted()`. The LENGTH is the point: dragging a bar to next week is "this
 * work happens then", not "it now ends then".
 */
export function mineSpanShifted(start: string, due: string, days: number | null): MineSpanDatePair | null {
  const from = mineSpanDayNumber(start);
  const to = mineSpanDayNumber(due);

  if (from === null || to === null || days === null || !Number.isFinite(days)) {
    return null;
  }

  return { startDate: mineSpanDayString(from + days), dueDate: mineSpanDayString(to + days) };
}

/**
 * One end moved to a day, the other left where it is — `span-dates.js:114-128`'s
 * own `resized()`. Clamped at the OTHER end, never crossed: a start dragged
 * past its due date makes a one-day bar rather than failing.
 */
export function mineSpanResized(start: string, due: string, edge: 'start' | 'end', day: string): MineSpanDatePair | null {
  const from = mineSpanDayNumber(start);
  const to = mineSpanDayNumber(due);
  const at = mineSpanDayNumber(day);

  if (from === null || to === null || at === null) {
    return null;
  }

  if (edge === 'start') {
    return { startDate: mineSpanDayString(Math.min(at, to)), dueDate: due };
  }

  return { startDate: start, dueDate: mineSpanDayString(Math.max(at, from)) };
}

/** Whether a payload would change anything at all — a drag that lands where it began is a click. */
export function mineSpanChanges(payload: MineSpanDatePair | null, start: string, due: string): boolean {
  return payload !== null && (payload.startDate !== start || payload.dueDate !== due);
}

/** The held-gesture shape `spanFor()`/`payloadFor()` read — `calendar-span.js`'s own `held` object, field-for-field. */
export interface MineSpanHeld {
  moved: boolean;
  day: string | null;
  fromDay: string;
  edge: 'start' | 'end' | null;
  start: string;
  due: string;
}

/**
 * The span a gesture is currently pointing at, changed or not — kept
 * SEPARATE from `mineSpanPayloadFor()` because the live preview needs it:
 * what days are tinted has to be the same arithmetic the release will write.
 */
export function mineSpanFor(held: Pick<MineSpanHeld, 'day' | 'fromDay' | 'edge' | 'start' | 'due'>): MineSpanDatePair | null {
  if (held.day === null) {
    return null;
  }

  return held.edge === null
    ? mineSpanShifted(held.start, held.due, mineSpanDaysBetween(held.fromDay, held.day))
    : mineSpanResized(held.start, held.due, held.edge, held.day);
}

/** What a gesture would write, or `null` for "nothing" — a drag that lands where it began writes nothing, and a redraw the reader did not ask for. */
export function mineSpanPayloadFor(held: MineSpanHeld): MineSpanDatePair | null {
  if (!held.moved) {
    return null;
  }

  const payload = mineSpanFor(held);

  return mineSpanChanges(payload, held.start, held.due) ? payload : null;
}

/**
 * What a key press over a focused bar would write — `span-dates.js:205-225`'s
 * own `keyed()`. Modifiers, not bare arrows: Shift moves the whole bar and
 * keeps its length, Alt resizes the due end (how long the work takes), a
 * bare arrow is left alone so the grid still scrolls on one.
 */
export function mineSpanKeyed(event: { key: string; shiftKey: boolean; altKey: boolean }, start: string, due: string): MineSpanDatePair | null {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;

  if (step === 0) {
    return null;
  }

  if (event.shiftKey && !event.altKey) {
    return mineSpanShifted(start, due, step);
  }

  if (event.altKey && !event.shiftKey) {
    const moved = mineSpanShifted(due, due, step);

    return moved === null ? null : mineSpanResized(start, due, 'end', moved.dueDate);
  }

  return null;
}


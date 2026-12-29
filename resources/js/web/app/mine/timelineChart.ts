/**
 * The timeline chart's pure parts, out of `TimelineHost.tsx` so a host with no
 * Inertia — the desktop's `MineTimeline.tsx` — lays out the same chart with the
 * same arithmetic. `TimelineHost.tsx` re-exports every name here, so its
 * callers and suites import as before.
 */
import React, { useState } from 'react';

import type { MineTimelineColumnPlan, MineTimelineHeaderColumn } from '@piju/ui/components/app/mine/MineTimelineGrid';
import type { GanttBar } from '@piju/ui/components/app/mine/ganttLinks';
import { mineSpanDayNumber, mineSpanDayString } from '@piju/ui/components/app/mine/spanRules';

import { mineTimelineStorageBucket } from './useMineTimelineZoom';
import { mineCalendarIsoWeekdayOf, weekdayShortOf } from './calendarShape';
import type { MineFieldDefinition, MineSection, MineTaskRow } from './props';

/**
 * `gantt.css:47`'s own `--gantt-name-w` fallback, stated out loud.
 *
 * ⚠️ THE STYLESHEET OWNS THIS NUMBER AND THE CHART HAS TO SAY IT ANYWAY,
 * because Tier A draws its frozen column from a pixel width rather than from a
 * custom property. Stated as a named constant in the one file that hands it
 * over — `MineTimelineGrid`'s own prop docblock refuses to guess it, on the
 * `fieldColumnWidthPx` precedent — so the two places that must agree
 * (`gantt.css` and this) can be diffed by grepping one word.
 */
export const MINE_TIMELINE_NAME_WIDTH_PX = 240;

/** `gantt.css:47`'s own `--gantt-cell-w` fallback. See {@link MINE_TIMELINE_NAME_WIDTH_PX}. */
export const MINE_TIMELINE_FIELD_WIDTH_PX = 110;

/** `gantt-critical.js:37`'s own prefix. Do not change: it is a reader's kept choice, per board. */
export const MINE_TIMELINE_CRITICAL_KEY_PREFIX = 'app.timeline.critical.';

/** `MineWire`'s own "shaped like a map, ships as an array when empty". */
export function dictGet<T>(dict: Record<string, T> | readonly unknown[] | undefined, key: number | string): T | undefined {
  if (dict === undefined || Array.isArray(dict)) return undefined;

  return (dict as Record<string, T>)[String(key)];
}

// ─────────────────────────────────────────────────────────────────────────
// `TimelineWindow`, in TypeScript. Pure, exported for its own tests, and
// pinned against the PHP by `tests/Tasks/GanttLayoutAgreesTest.php`'s own
// fixture. UTC day numbers throughout (`spanRules.ts`'s own arithmetic, the
// third caller of it) — never a local-midnight `new Date('2026-08-04')`.
// ─────────────────────────────────────────────────────────────────────────

/**
 * `TimelineWindow::labelOffset()` — `max(1, labelColumns) + 1`.
 *
 * ⚠️ ONE PLACE FOR THE `+2`, and the PHP's own docblock says it was written
 * out three times before it had one: CSS grid columns count from 1 and the
 * calendar starts after the row's labels. React draws no CSS grid, but the
 * numbering is the wire's and the drag's alike, so it is reproduced rather
 * than re-based to zero.
 */
export function mineTimelineLabelOffset(labelColumns: number): number {
  return Math.max(1, labelColumns) + 1;
}

/** Days in one column — `TimelineWindow`'s own `per`. */
function perOf(unit: 'day' | 'week'): number {
  return unit === 'week' ? 7 : 1;
}

/** One task's `{column, span}`, or `null` — `TimelineWindow::bar()` (`TimelineWindow.php:149-208`), ported line for line. */
export function mineTimelineBarAt(
  start: string | null,
  due: string | null,
  windowStart: string,
  windowEnd: string,
  unit: 'day' | 'week',
  labelColumns: number
): { column: number; span: number } | null {
  let from = start === null || start === '' ? null : mineSpanDayNumber(start);
  let to = due === null || due === '' ? null : mineSpanDayNumber(due);

  if (from === null && to === null) {
    return null;
  }

  // One date is a one-day bar on that date — the same fallback `violates()`,
  // `criticalOf()` and `mineTimelineSpanOf()` all make. A third reading here
  // would put the bars somewhere the arrows over them are not.
  from = from ?? (to as number);
  to = to ?? from;

  // A start after its due date is not drawn backwards.
  if (from > to) {
    from = to;
  }

  const first = mineSpanDayNumber(windowStart);
  const last = mineSpanDayNumber(windowEnd);

  if (first === null || last === null) {
    return null;
  }

  if (to < first || from > last) {
    return null;
  }

  // Clipped, not dropped: a bar that begins before the window still has work
  // inside it, and hiding the row would lose the task entirely.
  const clippedFrom = from < first ? first : from;
  const clippedTo = to > last ? last : to;
  const per = perOf(unit);
  const offset = mineTimelineLabelOffset(labelColumns);
  const column = Math.floor((clippedFrom - first) / per) + offset;
  const endColumn = Math.floor((clippedTo - first) / per) + offset;

  return { column, span: Math.max(1, endColumn - column + 1) };
}

/** `TimelineWindow::MARGIN_DAYS`/`WEEKLY_ABOVE`/`MAX_DAYS`/`EMPTY_SPAN_DAYS`. */
const MARGIN_DAYS = 3;
const WEEKLY_ABOVE = 84;
const MAX_DAYS = 1100;
const EMPTY_SPAN_DAYS = 14;

/**
 * `TimelineWindow::from()` — the chart's span, from every date it draws: three
 * days either side of the earliest and latest, at most `MAX_DAYS`, a fortnight
 * either side of today when nothing has a date, and weekly columns past
 * `WEEKLY_ABOVE` days. The server answers this on the web; a host with no
 * server (the desktop) asks here. `tests/fixtures/timeline-window-cases.json`
 * holds the PHP's own answers for this to be checked against.
 */
export function mineTimelineWindow(
  dates: readonly { start?: string | null; due?: string | null }[],
  today: string
): { start: string; end: string; days: number; unit: 'day' | 'week'; columns: number } {
  const points: number[] = [];

  for (const pair of dates) {
    for (const value of [pair.start, pair.due]) {
      const day = typeof value === 'string' ? mineSpanDayNumber(value.slice(0, 10)) : null;

      if (day !== null) points.push(day);
    }
  }

  const now = mineSpanDayNumber(today) ?? 0;
  const first = points.length === 0 ? now - EMPTY_SPAN_DAYS : Math.min(...points) - MARGIN_DAYS;
  let last = points.length === 0 ? now + EMPTY_SPAN_DAYS : Math.max(...points) + MARGIN_DAYS;

  if (last - first > MAX_DAYS) last = first + MAX_DAYS;

  const days = last - first + 1;
  const unit = days > WEEKLY_ABOVE ? 'week' : 'day';

  return { start: mineSpanDayString(first), end: mineSpanDayString(last), days, unit, columns: unit === 'week' ? Math.ceil(days / 7) : days };
}

/** `TimelineWindow::todayColumn()` — the column the reader's own day falls in, or `null` off the window. */
export function mineTimelineTodayColumn(
  today: string,
  windowStart: string,
  windowEnd: string,
  unit: 'day' | 'week',
  labelColumns: number
): number | null {
  const day = mineSpanDayNumber(today);
  const first = mineSpanDayNumber(windowStart);
  const last = mineSpanDayNumber(windowEnd);

  if (day === null || first === null || last === null || day < first || day > last) {
    return null;
  }

  return Math.floor((day - first) / perOf(unit)) + mineTimelineLabelOffset(labelColumns);
}

/**
 * The header ruler's cells — `TimelineWindow::columns()` plus the two
 * formatting calls `timeline.blade.php:437-446` makes on each `Carbon`.
 *
 * ⚠️ `is_weekend` IS DAILY-ONLY, the PHP's own words: "a week-wide column is
 * never 'the weekend'". ⚠️ AND THE TWO LABELS ARE NOT THE SAME FORMAT: a day
 * column says its day-of-month with no padding (`->day`) under a translated
 * three-letter weekday (`translatedFormat('D')`), a week column says
 * `d/m`, zero-padded and with no weekday at all.
 */
export function mineTimelineHeaderColumns(
  windowStart: string,
  unit: 'day' | 'week',
  columns: number,
  locale: string
): MineTimelineHeaderColumn[] {
  const first = mineSpanDayNumber(windowStart);

  if (first === null) {
    return [];
  }

  const per = perOf(unit);
  const cells: MineTimelineHeaderColumn[] = [];

  for (let index = 0; index < columns; index += 1) {
    const ymd = mineSpanDayString(first + index * per);
    const iso = mineCalendarIsoWeekdayOf(ymd);

    cells.push({
      key: ymd,
      isWeekend: per === 1 && (iso === 6 || iso === 7),
      dayOfWeek: iso === null ? '' : weekdayShortOf(iso, locale),
      label: per === 1 ? String(Number(ymd.slice(8, 10))) : `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`,
    });
  }

  return cells;
}

/**
 * One kept frozen column — `$ganttPlan`'s own entry
 * (`timeline.blade.php:97-121`), plus the field definition a cell needs to
 * draw its answer.
 */
export interface MineTimelineColumn extends MineTimelineColumnPlan {
  /** The custom field behind this column, or `null` for one of the five built-ins. */
  field: MineFieldDefinition | null;
}

/**
 * The reader's kept columns, in their own order — `timeline.blade.php:97-121`.
 *
 * ⚠️ A HIDDEN COLUMN IS LEFT OUT ENTIRELY, where the list renders it `hidden`:
 * "there is no `+` menu on this chart to bring one back WITH — the arrangement
 * is made in the list — and a hidden grid track still takes a
 * `grid-template-columns` slot". ⚠️ AND A KEY THIS CHART CANNOT DRAW IS
 * DROPPED, not drawn empty: `$columnOrder` carries the LIST's whole
 * vocabulary (title, section, workspace…) and only five of the built-ins plus
 * the templated fields have a cell here.
 */
export function mineTimelineColumnPlan(
  columnOrder: readonly { key: string; hidden: boolean }[],
  fields: readonly MineFieldDefinition[],
  labels: Readonly<Record<string, string>>
): MineTimelineColumn[] {
  const byKey = new Map<string, MineFieldDefinition>();

  for (const field of fields) {
    byKey.set(`field.${field.id}`, field);
  }

  const out: MineTimelineColumn[] = [];

  for (const column of columnOrder) {
    if (column.hidden) {
      continue;
    }

    const field = byKey.get(column.key) ?? null;
    const builtIn = labels[column.key];

    if (field === null && builtIn === undefined) {
      continue;
    }

    out.push({ key: column.key, label: field !== null ? field.name : builtIn, field });
  }

  return out;
}

/** One assembled row of the chart, before it becomes Tier A props. */
export type MineTimelineChartRow =
  | { kind: 'heading'; key: string; heading: string; note: string | null }
  | {
      kind: 'bar';
      key: string;
      task: MineTaskRow;
      bar: { column: number; span: number };
      /** The dates the row is DRAWN at — a summary parent's are its children's span. */
      dates: GanttBar;
      /** `$isSummary`. */
      summary: boolean;
      /** `$isChild` — `($entry['depth'] ?? 0) > 0`. */
      child: boolean;
      /** `$entry['band']` — which heading this row falls under, 1-based. */
      band: number;
      /** `$deeper` — a CHILD row's own children count, `0` on a top-level row. */
      deeper: number;
    };

export interface MineTimelineChartShape {
  rows: MineTimelineChartRow[];
  /** Every task with no drawable bar anywhere in its branch — `timeline.blade.php`'s own `$undated`. */
  undated: MineTaskRow[];
  /** `$ganttBars` — the DRAWN rows' dates, keyed by task id. `plan()`/`criticalOf()`'s first argument. */
  bars: Record<number, GanttBar>;
  /** The same ids, in chart row order — `criticalOf()`'s REQUIRED third argument. See this file's own top docblock. */
  order: number[];
}

export interface MineTimelineChartInput {
  tasks: readonly MineTaskRow[];
  assigned: readonly MineTaskRow[];
  /** `assignedSummary.label` — the last band's heading. */
  assignedLabel: string;
  sections: readonly MineSection[];
  /** `__('app.unsectioned')`, resolved by the caller. */
  unsectionedLabel: string;
  subtasks: Record<string, MineTaskRow> | readonly unknown[];
  subtasksByParent: Record<string, number[]> | readonly unknown[];
  /**
   * `MineWire::subtasksDeeperFor()` — the "N deeper" badge's number, keyed by
   * the CHILD's task id. Sparse: a child with none has no entry.
   */
  subtasksDeeper: Record<string, number> | readonly unknown[];
  /** `Y-m-d`, the window's first day. */
  windowStart: string;
  /** `Y-m-d`, the window's last day. */
  windowEnd: string;
  unit: 'day' | 'week';
  /** `1 + count($ganttPlan)`. */
  labelColumns: number;
}

/** A row's own two dates, exactly as the wire carries them. */
function ownDates(task: MineTaskRow): GanttBar {
  return { start: task.startDate ?? null, due: task.dueDate ?? null };
}

/**
 * `$datesOfChildren` — the span a dateless parent is drawn as a bracket over
 * (`timeline.blade.php:151-169`).
 *
 * ⚠️ THE DATES, NOT THE BAR, and that split is load-bearing: the PHP used to
 * answer with a `grid-column` alone, which "left the parent looking DATELESS
 * to everything that reads dates — so `App\Services\CriticalPath` skipped it,
 * and any chain running through a summary parent was silently cut in half
 * while the arrows still drew straight through it."
 */
export function mineTimelineDatesOfChildren(children: readonly MineTaskRow[]): GanttBar | null {
  let from: string | null = null;
  let to: string | null = null;

  for (const child of children) {
    const childStart = child.startDate ?? child.dueDate ?? null;
    const childEnd = child.dueDate ?? child.startDate ?? null;

    if (childStart !== null && (from === null || childStart < from)) {
      from = childStart;
    }

    if (childEnd !== null && (to === null || childEnd > to)) {
      to = childEnd;
    }
  }

  return from === null && to === null ? null : { start: from, due: to };
}

/**
 * The chart's rows, its undated pile and the two inputs every arrow and every
 * critical mark is computed from — `timeline.blade.php:196-367`, ported whole.
 *
 * ⚠️ THE ORDER IS `TaskGrouping::bySection`'S, AND THE UNSECTIONED BUCKET IS
 * FIRST. `$order = [0 => __('app.unsectioned')]` then every section in
 * `$sections`' own order; a section whose every task is undated draws no
 * heading at all, "and a heading over an empty band says the opposite".
 *
 * ⚠️ A BRANCH WITH NO DATES ANYWHERE GOES UNDER THE CHART, AND ONLY ONCE.
 * Every undated CHILD is listed by the child loop; the parent's own branch is
 * only reached when every child went that way, "and adding them again here is
 * how one task comes to appear twice under the chart".
 */
export function mineTimelineChart(input: MineTimelineChartInput): MineTimelineChartShape {
  const rows: MineTimelineChartRow[] = [];
  const undated: MineTaskRow[] = [];
  const bars: Record<number, GanttBar> = {};
  const order: number[] = [];

  const barOf = (dates: GanttBar): { column: number; span: number } | null =>
    mineTimelineBarAt(dates.start ?? null, dates.due ?? null, input.windowStart, input.windowEnd, input.unit, input.labelColumns);

  /** `$subtasksByParent[$task->id] ?? []` — the child ids this chart draws under a kept parent. */
  const childIdsOf = (taskId: number): number[] => dictGet<number[]>(input.subtasksByParent as Record<string, number[]>, taskId) ?? [];

  /**
   * `$deeper` — `timeline.blade.php:498`'s own
   * `count($subtasksByParent[$task->id] ?? [])`, which Blade can write
   * because it reads the CONTROLLER's unpruned tree.
   *
   * ⚠️ NOT `childIdsOf(id).length`, WHICH IS ALWAYS 0 HERE. The wire's
   * `subtasksByParent` is pruned to one level below a kept TOP-LEVEL id
   * (`MineWire::subtaskStructures()`), so a CHILD never appears in it as a
   * parent, however many children it has. Counting it is how this chart came
   * to draw no badge at all next to a row Blade badged `1`, found in a
   * browser 2026-09-11. The server states the number instead —
   * `MineWire::subtasksDeeperFor()`, the same answer `subtreeHeights` is for
   * the list's indent rule.
   */
  const deeperUnder = (taskId: number): number =>
    dictGet<number>(input.subtasksDeeper as Record<string, number>, taskId) ?? 0;

  /**
   * The same children as rows, resolved against `subtasks`.
   *
   * ⚠️ THE BADGE COUNTS THE IDS AND THIS RESOLVES THEM, AND THE TWO ARE NOT
   * THE SAME NUMBER IF THE WIRE EVER DISAGREES WITH ITSELF.
   * `timeline.blade.php:509` counts `$subtasksByParent[$task->id]` itself, and
   * `MineWire::timelineProps()` promises `subtasks` carries every row those
   * lists name — so an id here with no row is a wire defect, and the honest
   * answer is to draw no bar for it (nothing to draw) while the badge still
   * says how many are folded away, exactly as Blade would.
   */
  const childrenOf = (taskId: number): MineTaskRow[] => {
    const out: MineTaskRow[] = [];

    for (const id of childIdsOf(taskId)) {
      const child = dictGet<MineTaskRow>(input.subtasks as Record<string, MineTaskRow>, id);

      if (child !== undefined) {
        out.push(child);
      }
    }

    return out;
  };

  /** `$rowsFor` — one task and, under it, its direct sub-tasks. `[]` when nothing in the branch has a date. */
  function rowsFor(task: MineTaskRow): Omit<MineTimelineChartRow & { kind: 'bar' }, 'band' | 'key'>[] {
    const children = childrenOf(task.id);
    const childRows: Omit<MineTimelineChartRow & { kind: 'bar' }, 'band' | 'key'>[] = [];

    for (const child of children) {
      const childBar = barOf(ownDates(child));

      if (childBar === null) {
        undated.push(child);

        continue;
      }

      childRows.push({
        kind: 'bar',
        task: child,
        bar: childBar,
        dates: ownDates(child),
        summary: false,
        child: true,
        deeper: deeperUnder(child.id),
      });
    }

    let bar = barOf(ownDates(task));
    let dates = ownDates(task);
    let summary = false;

    if (bar === null && childRows.length > 0) {
      const span = mineTimelineDatesOfChildren(childRows.map((row) => row.task));
      // ⚠️ NO DATES, NOT MERELY NO DRAWABLE BAR. `barOf()` answers null for a
      // dateless parent AND for one whose own dates fall outside the window,
      // and substituting the children's span in the second case "hands the
      // critical path and the violation check dates the task does not have,
      // while its real deadline goes unread".
      const hasOwnDates = (task.startDate ?? null) !== null || (task.dueDate ?? null) !== null;

      if (span !== null && !hasOwnDates) {
        bar = barOf(span);
        dates = span;
        summary = true;
      }
    }

    if (bar === null) {
      undated.push(task);

      return [];
    }

    return [
      { kind: 'bar', task, bar, dates, summary, child: false, deeper: 0 },
      ...childRows,
    ];
  }

  let band = 0;

  function pushBand(key: string, heading: string, note: string | null, made: Omit<MineTimelineChartRow & { kind: 'bar' }, 'band' | 'key'>[]): void {
    if (made.length === 0) {
      return;
    }

    rows.push({ kind: 'heading', key, heading, note });
    band += 1;

    for (const entry of made) {
      rows.push({ ...entry, key: `task-${entry.task.id}`, band });
      bars[entry.task.id] = entry.dates;
      order.push(entry.task.id);
    }
  }

  const grouped = new Map<number, MineTaskRow[]>();

  for (const task of input.tasks) {
    const key = task.sectionId ?? 0;
    const already = grouped.get(key);

    if (already === undefined) {
      grouped.set(key, [task]);
    } else {
      already.push(task);
    }
  }

  const bands: { id: number; key: string; heading: string; note: string | null }[] = [
    { id: 0, key: 'heading-unsectioned', heading: input.unsectionedLabel, note: null },
    ...input.sections.map((section) => ({
      id: section.id,
      key: `heading-${section.id}`,
      heading: section.name,
      note: (section.description ?? '').trim() === '' ? null : (section.description as string).trim(),
    })),
  ];

  for (const entry of bands) {
    const inBand = grouped.get(entry.id) ?? [];
    const made: Omit<MineTimelineChartRow & { kind: 'bar' }, 'band' | 'key'>[] = [];

    for (const task of inBand) {
      made.push(...rowsFor(task));
    }

    pushBand(entry.key, entry.heading, entry.note, made);
  }

  // The same optional last group the board, the list and the timeline draw:
  // work assigned to the reader on other people's boards.
  const assignedRows: Omit<MineTimelineChartRow & { kind: 'bar' }, 'band' | 'key'>[] = [];

  for (const task of input.assigned) {
    assignedRows.push(...rowsFor(task));
  }

  pushBand('heading-assigned', input.assignedLabel, null, assignedRows);

  return { rows, undated, bars, order };
}

// ─────────────────────────────────────────────────────────────────────────
// The critical-path toggle — `gantt-critical.js` (113 lines), which is a
// toggle and a `localStorage` write and nothing else. §6.5: "This entire file
// is trivially replaceable by React local state… the `tasks:view-redrawn`
// seam only exists because Blade's redraw model replaces DOM nodes wholesale."
// ─────────────────────────────────────────────────────────────────────────

/** `gantt-critical.js:51-53`'s own key, byte for byte — the zoom's bucket rule, one prefix along. */
export function mineTimelineCriticalKey(spaceId: number | string | null | undefined): string {
  return MINE_TIMELINE_CRITICAL_KEY_PREFIX + mineTimelineStorageBucket(spaceId);
}

/** What was stored, or `false` — `gantt-critical.js:58-62`. Off by default, deliberately: "a confident-looking claim over a thin dependency graph is opt-in". */
export function mineTimelineStoredCritical(spaceId: number | string): boolean {
  try {
    if (typeof window === 'undefined') {
      return false;
    }

    return window.localStorage.getItem(mineTimelineCriticalKey(spaceId)) === 'on';
  } catch {
    // Safari in private mode throws rather than answering; a chart that will
    // not draw because it could not read a preference is worse than a chart
    // with the path off.
    return false;
  }
}

export interface MineTimelineCritical {
  on: boolean;
  toggle: () => void;
}

/**
 * The critical-path switch. ⚠️ `useState` SEEDS `false` AND THE STORED ANSWER
 * ARRIVES IN A LAYOUT EFFECT — `useMineTimelineDetail`'s own shape and for its
 * reason: `localStorage` is not a value a render body may read, because a
 * hydrating render that disagrees with the server is a mismatch. `false` is
 * not an arbitrary seed, it is what the server draws (no `is-critical-on`).
 */
export function useMineTimelineCritical(spaceId: number | string): MineTimelineCritical {
  const [on, setOn] = useState(false);

  React.useLayoutEffect(() => {
    setOn(mineTimelineStoredCritical(spaceId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    on,
    toggle: () => {
      setOn((was) => {
        const next = !was;

        try {
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(mineTimelineCriticalKey(spaceId), next ? 'on' : 'off');
          }
        } catch {
          // A browser that will not remember is a browser that will not
          // remember; the chart is still as the reader set it while the page
          // is open.
        }

        return next;
      });
    },
  };
}

/**
 * `$task->due_date->translatedFormat('j M')` — the due column's own format,
 * which is NOT `DueLabel`'s words and not the `d/m/Y` a card's tooltip says.
 *
 * ⚠️ THE ORDER IS BLADE'S, ONLY THE MONTH IS THE LOCALE'S, and asking `Intl`
 * for the whole date gets this wrong. `translatedFormat('j M')` translates the
 * month NAME and keeps the format string's own order, so a British and an
 * American reader both get "5 Sep"; `toLocaleDateString(locale, {day, month})`
 * reorders it per locale and answers "Sep 5" in `en`. Caught by this
 * function's own test, which is exactly the "glyph chosen on meaning" trap the
 * handbook lists — the same shape, one field along. `weekdayShortOf()` next
 * door is still the precedent for reaching for `Intl` at all: a Carbon
 * `translatedFormat` with no server-side twin on the wire.
 *
 * A locale the browser refuses falls back to the raw `Y-m-d` rather than
 * throwing.
 */
export function shortDate(ymd: string, locale: string): string {
  try {
    const parts = ymd.split('-').map(Number);
    const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(
      new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
    );

    return `${parts[2]} ${month}`;
  } catch {
    return ymd;
  }
}

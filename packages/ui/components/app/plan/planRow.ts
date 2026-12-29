/**
 * The backlog row's own wire shape, and the rule for reading it.
 *
 * ⚠️ NOT AN IMPORT OF `MineTaskRow` (`resources/js/web/app/mine/props.ts`),
 * WHICH IS THE SAME SHAPE — `TierAStaysPortableTest` refuses any relative
 * import containing `/web/` from a Tier A file, `import type` included (see
 * `MineBoardColumn.tsx`'s own top docblock for the same refusal measured
 * against this exact file). This is a LOCAL, STRUCTURAL copy, narrowed to
 * the keys `/plan`'s backlog actually decodes — `id`/`title`/`spaceId`
 * (required), `context` (the one fact this row draws beside the title, see
 * `PlanBacklogRow.tsx`), and the block of fields this batch's own contract
 * names for the defaults-omitted decode: `kind`, `done`, `overdue`,
 * `priority`, `dueDate`, `dueTime`, `startDate`, `sectionId`, `assignedTo`,
 * `labelIds`, `boardCount`.
 *
 * ⚠️ `App\Services\Mine\TaskWireRow::toArray()` OMITS EVERY ONE OF THOSE ON
 * ITS ORDINARY VALUE — an absent key is not missing data, it IS the
 * ordinary value, and reading `row.priority` directly (rather than through
 * `normalizePlanRow()` below) would draw an ordinary, medium-priority task
 * as blank. See `TaskWireRow`'s own class docblock, point 2.
 *
 * ⚠️ MOST OF THESE FIELDS ARE DECODED BUT NOT DRAWN — a disclosed gap, not
 * an oversight. `resources/views/app/plan.blade.php`'s backlog row shows a
 * task's title and its board/context label and nothing else keyed off
 * `kind`/`priority`/dates/`labelIds`/`assignedTo` — grepped, confirmed
 * absent from both the markup and `resources/css/app.css`'s
 * `.tasks-plan-row*` rules. They are typed and decoded here anyway because
 * this batch's own contract asks for the decode to be correct (and tested)
 * independently of what happens to be drawn today; see `PlanBacklog.test.tsx`
 * and `planRow.test.ts` for the coverage. Drawing any of them would be
 * inventing UI the reference implementation does not have — exactly the
 * failure mode this batch was warned against — so `PlanBacklogRow.tsx`
 * reads only `id`, `title` and `context` off the normalized shape.
 */

import { DEFAULT_MINUTES, MIN_MINUTES, snap } from '@piju/ui/components/app/mine/agendaCalc';
import type { TaskKind } from '../TaskRow';

export type PlanGroupKey = 'overdue' | 'today' | 'week' | 'undated';

/** `PlannerBacklog::GROUPS`, in the order the tabs are drawn. */
export const PLAN_GROUP_ORDER: readonly PlanGroupKey[] = ['overdue', 'today', 'week', 'undated'];

/** `App\Services\Mine\TaskWireRow`'s own priority union, copied rather than imported — see this file's own top docblock. */
export type PlanPriority = 'urgent' | 'high' | 'medium' | 'low';

/**
 * One row, exactly as `TaskWireRow::toArray()` writes it — defaults
 * omitted, per this file's own top docblock.
 */
export interface PlanBacklogTask {
  id: number;
  title: string;
  spaceId: number;
  /** Absent means an ordinary task. */
  kind?: Exclude<TaskKind, 'task'>;
  /** Absent means not done. `PlannerBacklog` does not ship a done task in the first place — see the class docblock — so this is read defensively, never assumed absent. */
  done?: true;
  /** Absent means not overdue — resolved against the READER's own day server-side, never recomputed here. */
  overdue?: true;
  /** Absent means `'medium'`. */
  priority?: Exclude<PlanPriority, 'medium'>;
  /** `Y-m-d`. */
  dueDate?: string;
  /** `H:i`. */
  dueTime?: string;
  /** `Y-m-d`. */
  startDate?: string;
  sectionId?: number;
  /** Absent means none. */
  labelIds?: number[];
  /** Absent means unassigned. */
  assignedTo?: number;
  /** `on_boards`. Absent means 1. */
  boardCount?: number;
  /**
   * `Space::contextLabel()` — "Personal task", or the name of the OTHER
   * board this row is homed on. Undefined draws no space badge at all; see
   * `TaskWireRow`'s own class docblock on why this is the one field here
   * that is a finished sentence rather than an id into a dictionary, and
   * why it is board-only, not a default an absent key stands in for.
   */
  context?: string;
}

/** The fully-resolved shape `PlanBacklogRow.tsx` and this file's own tests read — every default filled in, nothing left to misread as "missing". */
export interface NormalizedPlanTask {
  id: number;
  title: string;
  spaceId: number;
  kind: TaskKind;
  done: boolean;
  overdue: boolean;
  priority: PlanPriority;
  dueDate: string | null;
  dueTime: string | null;
  startDate: string | null;
  sectionId: number | null;
  labelIds: number[];
  assignedTo: number | null;
  boardCount: number;
  context: string | null;
}

/**
 * Reads a wire row the way `TaskWireRow::toArray()` means it to be read —
 * see this file's own top docblock. The one function every consumer of a
 * `PlanBacklogTask` goes through, so there is exactly one place that knows
 * which key means which default.
 */
export function normalizePlanRow(row: PlanBacklogTask): NormalizedPlanTask {
  return {
    id: row.id,
    title: row.title,
    spaceId: row.spaceId,
    kind: row.kind ?? 'task',
    done: row.done === true,
    overdue: row.overdue === true,
    priority: row.priority ?? 'medium',
    dueDate: row.dueDate ?? null,
    dueTime: row.dueTime ?? null,
    startDate: row.startDate ?? null,
    sectionId: row.sectionId ?? null,
    labelIds: row.labelIds ?? [],
    assignedTo: row.assignedTo ?? null,
    boardCount: row.boardCount ?? 1,
    context: row.context ?? null,
  };
}

/**
 * The words the "planned X of Y" sentence and the hourglass estimate are
 * built from — fix batch C's own finding C4. All four are `js`-group keys,
 * confirmed rather than assumed: `duration_unit_hour`/`_minute` at en:5197-
 * 5198, `plan_planned_of`/`plan_planned_only` at en:5363-5364, every one
 * past the `js` group's own en:3984 start — so `PijuT`/`t()` CAN reach them,
 * unlike `plan_planned_elsewhere` (root-only, en:2867 — see
 * `PlanBacklogRow.tsx`'s own top docblock on the "elsewhere day" link this
 * leaves out). This file is Tier A and may not call `t()` itself
 * (`TierAStaysPortableTest`'s own refusal, this file's top docblock); the
 * container reads these four through `t()` once and hands them down
 * finished, the same shape `PlanToolsLabels.zoomGroup`/`zoomIn`/`zoomOut`
 * already use for an identical split.
 */
export interface PlanRowDurationWords {
  /** `js` `duration_unit_hour` — "h". */
  durationUnitHour: string;
  /** `js` `duration_unit_minute` — "m". */
  durationUnitMinute: string;
  /** `js` `plan_planned_of`, UNFILLED — ":planned of :estimate planned". Filled in here, never re-translated. */
  plannedOf: string;
  /** `js` `plan_planned_only`, UNFILLED — ":planned planned". */
  plannedOnly: string;
}

/**
 * A length in the words a person would use, "0h" where there is none — the
 * backlog's own twin of `usePlanHeadFormat.ts`'s `planDurationSaid`, PORTED
 * AGAIN RATHER THAN IMPORTED: that file is Tier B (`resources/js/web/`) and
 * this one is Tier A, so `TierAStaysPortableTest` refuses the import outright
 * (this file's own top docblock's refusal, the identical shape). `unitHour`/
 * `unitMinute` arrive as plain, already-translated words — Tier A takes
 * finished strings, never a translator.
 */
export function planRowDurationSaid(minutes: number, unitHour: string, unitMinute: string): string {
  const whole = Math.round(Number(minutes));

  if (!Number.isFinite(whole) || whole <= 0) {
    return '0' + unitHour;
  }

  const hours = Math.floor(whole / 60);
  const rest = whole % 60;

  if (hours === 0) {
    return rest + unitMinute;
  }

  const hoursText = hours + unitHour;

  return rest === 0 ? hoursText : hoursText + ' ' + rest + unitMinute;
}

/** `:name`-placeholder substitution — `web/t.ts`'s own `params` rule, restated: mechanical text-splicing, no translation lookup, so it is safe for a Tier A file to do. */
function fillTemplate(template: string, params: Record<string, string>): string {
  let out = template;

  for (const [key, value] of Object.entries(params)) {
    out = out.split(`:${key}`).join(value);
  }

  return out;
}

/**
 * The row's own "planned X of Y" sentence — `plan.blade.php:1122`'s own
 * `data-plan-said`: `plan_planned_of` with an estimate, `plan_planned_only`
 * with none but something planned anyway, `''` with neither. ⚠️ ALWAYS
 * RETURNS A STRING, NEVER `null` — the span is drawn either way, the same
 * "always drawn, empty where there is nothing to say" contract
 * `PlanCapacity.tsx`'s own `overSaidText` keeps.
 *
 * ⚠️ ONE FORMATTER FOR BOTH HALVES, DELIBERATELY. Blade's own `$said()`
 * closure floors at "0h" and `DurationLabel::short()` bare does not — but
 * the bare call only ever runs where its argument is already positive
 * (`$estimate > 0` gates the branch that reads it, `$done > 0` gates the
 * other), so the floor is inert there and `planRowDurationSaid` agrees with
 * both on every value this function ever hands it.
 */
export function planRowSaid(estimateMinutes: number, plannedMinutes: number, words: PlanRowDurationWords): string {
  if (estimateMinutes > 0) {
    return fillTemplate(words.plannedOf, {
      planned: planRowDurationSaid(plannedMinutes, words.durationUnitHour, words.durationUnitMinute),
      estimate: planRowDurationSaid(estimateMinutes, words.durationUnitHour, words.durationUnitMinute),
    });
  }

  if (plannedMinutes > 0) {
    return fillTemplate(words.plannedOnly, {
      planned: planRowDurationSaid(plannedMinutes, words.durationUnitHour, words.durationUnitMinute),
    });
  }

  return '';
}

/**
 * The sliver's own fill percentage — `plan.blade.php:933-936`'s own `$fill`:
 * 0 with no estimate (the track itself is undrawn then — see
 * `PlanBacklogRow.tsx`), otherwise the planned share of the estimate,
 * capped at 100 so a task planned past its own estimate does not overflow
 * the track.
 */
export function planRowFillPercent(estimateMinutes: number, plannedMinutes: number): number {
  if (estimateMinutes <= 0) {
    return 0;
  }

  return Math.min(100, Math.round((plannedMinutes / estimateMinutes) * 100));
}

/**
 * The settle sort — `plan.blade.php`'s own `usort()` (its class docblock's
 * `$isFullyPlanned`, drawn per row), STABLE: a settled row sinks to the foot
 * of its pile, everything else keeps its own order. ⚠️ SORTED BY `order`
 * (`planOrder`, `PlannerController::show()`'s own pre-sink position map)
 * RATHER THAN BY TRUSTING THE INPUT ARRAY'S OWN ORDER — a caller that has
 * already re-sliced or re-filtered `rows` still lands every one of them
 * where a reload would, "where a resize (or an un-plan) un-crosses the
 * threshold" per the controller's own docblock on `planOrder`. `settled` is
 * read from the controller's own pre-computed `planSettled`, never
 * re-derived from `estimates`/`plannedMinutes` here — "THE SORT'S OWN
 * ANSWER, PRE-COMPUTED… rather than re-derived… in three different places"
 * is the controller's own argument for sending it, and a second, locally
 * re-derived copy is exactly the drift that argument warns against.
 */
export function sortPlanBacklogRows(
  rows: PlanBacklogTask[],
  settled: Record<number, true>,
  order: Record<number, number>
): PlanBacklogTask[] {
  return [...rows].sort((a, b) => {
    const aSettled = settled[a.id] === true;
    const bSettled = settled[b.id] === true;

    if (aSettled !== bSettled) {
      return aSettled ? 1 : -1;
    }

    return (order[a.id] ?? 0) - (order[b.id] ?? 0);
  });
}

/**
 * Which pile opens first: Today when it has anything (the planner is for the
 * day in front of you, not the 53 tasks already late), else the first one (in
 * `PLAN_GROUP_ORDER`) with anything in it, falling back to the first tab when
 * the whole plate is empty.
 */
export function defaultPlanGroup(backlog: Record<PlanGroupKey, PlanBacklogTask[]>): PlanGroupKey {
  if ((backlog.today ?? []).length > 0) {
    return 'today';
  }

  for (const key of PLAN_GROUP_ORDER) {
    if ((backlog[key] ?? []).length > 0) {
      return key;
    }
  }

  return PLAN_GROUP_ORDER[0];
}

/**
 * `data-plan-find`'s browser twin — Blade folds the search haystack on the
 * SERVER (`PlannerController::planFind()`) because "which fields are
 * searchable is policy, and in markup it is policy no controller test can
 * reach." This file has no controller to ask, so it folds title + context
 * itself; a caller wiring real search-field policy later replaces this,
 * not `PlanBacklog.tsx`'s own filtering loop.
 */
export function planRowMatches(row: PlanBacklogTask, query: string): boolean {
  const needle = query.trim().toLowerCase();

  if (needle === '') {
    return true;
  }

  const task = normalizePlanRow(row);
  const haystack = `${task.title} ${task.context ?? ''}`.toLowerCase();

  return haystack.includes(needle);
}

/**
 * How long the work still wants, for the "Plan at a time…" window —
 * `plan-at.js:224`'s own `wantedFor()`, which is NOT `planner.js`'s
 * `remainingMinutes()` below and must not be folded into it.
 *
 * ⚠️ THE TWO SUBTRACTIONS DIFFER, DELIBERATELY, AND BOTH ARE PARITY. This
 * one floors at NOUGHT and snaps nothing: "nobody has estimated" answers 0,
 * and the window's own length field turns that into `MIN_MINUTES` when it
 * fills itself in (`plan-at.js:338`, `PlanAtHost.tsx`'s own `setMinutesValue`).
 * `remainingMinutesFor()` answers a length that is about to be BOOKED with no
 * further question asked, so it snaps to the grid and falls back to the
 * clock's own composed default instead. A single shared function would have
 * to pick one of those, and either choice silently changes a live gesture.
 *
 * Both arguments are read the way the row's own attributes were — a missing
 * estimate arrived as `Number('')`, which is 0, not `NaN`.
 */
export function wantedMinutesFor(estimate: number | null | undefined, planned: number | null | undefined): number {
  const wanted = Math.round(Number(estimate ?? 0));

  if (!isFinite(wanted) || wanted <= 0) {
    return 0;
  }

  const already = Math.round(Number(planned ?? 0));
  const left = wanted - (isFinite(already) && already > 0 ? already : 0);

  return left > 0 ? left : 0;
}

/**
 * How long "Plan the next slot" books — `planner.js:212`'s own
 * `remainingMinutes()`, reached through `lengthFor(row)`, ported whole.
 *
 * ⚠️ `composed` IS THE CLOCK'S OWN DEFAULT, not a constant. Vanilla read it
 * off `data-agenda-minutes` on the canvas; on this page that attribute's
 * value is the `newTaskMinutes` prop. A value off the five-minute grid is
 * checked and not trusted — `chosenMinutes()`'s posture in `agenda.js`
 * towards the same attribute — because it would be SENT as well as drawn.
 *
 * See `wantedMinutesFor()` above on why these are two functions.
 */
export function remainingMinutesFor(
  estimate: number | null | undefined,
  planned: number | null | undefined,
  composed: number | null | undefined,
): number {
  const wanted = Math.round(Number(estimate ?? 0));

  if (isFinite(wanted) && wanted > 0) {
    let already = Math.round(Number(planned ?? 0));

    if (!isFinite(already) || already < 0) {
      already = 0;
    }

    return Math.max(MIN_MINUTES, snap(wanted - already));
  }

  const fallback = Math.round(Number(composed ?? 0));

  return isFinite(fallback) && fallback >= MIN_MINUTES ? snap(fallback) : DEFAULT_MINUTES;
}

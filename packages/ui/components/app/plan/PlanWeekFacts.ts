/**
 * The weekly bookend — the pure half shared by both the opening and the
 * closing drawer. Reading the facts endpoint's answer, with no DOM and no
 * fetch.
 *
 * Ported from `resources/js/app/plan-week.js`'s own pure functions
 * (`streakKey`, `linesFrom`, `daysFrom`, `factsFrom`) — one file for two
 * drawers, the vanilla module's own reason: they share the week on screen,
 * the shape of an intention, and the one endpoint that answers both.
 *
 * Tier A: pure, no DOM, no transport, no `PijuT`.
 */

import { rowsFrom, type PlanCloseRow, type PlanCloseWireRow } from './PlanCloseFacts';

export type PlanWeekStreakKey = 'week_close_streak_none' | 'week_close_streak_one' | 'week_close_streak_many';

export function streakKey(streak: number | string | null | undefined): PlanWeekStreakKey {
  const run = Math.round(Number(streak));

  if (!isFinite(run) || run <= 0) {
    return 'week_close_streak_none';
  }

  return run === 1 ? 'week_close_streak_one' : 'week_close_streak_many';
}

export interface PlanWeekWireLine {
  position?: unknown;
  title?: unknown;
  held?: unknown;
}

export interface PlanWeekLine {
  position: number;
  title: string;
  held: boolean;
}

/**
 * The week's sentences, as either drawer can draw them.
 *
 * ⚠️ `position` IS A SLOT, NOT AN IDENTITY. The endpoint takes a week and a
 * position and never a row id, so a value outside 1..5 is dropped here
 * rather than sent to be refused.
 */
export function linesFrom(list: readonly PlanWeekWireLine[] | null | undefined): PlanWeekLine[] {
  const rows: PlanWeekLine[] = [];

  if (!Array.isArray(list)) {
    return rows;
  }

  for (const row of list) {
    if (!row || typeof row.title !== 'string' || row.title === '') continue;

    const slot = Math.round(Number(row.position));

    if (!isFinite(slot) || slot <= 0) continue;

    rows.push({ position: slot, title: row.title, held: row.held === true });
  }

  return rows;
}

export interface PlanWeekWireDay {
  day?: unknown;
  name?: unknown;
  said?: unknown;
  closed?: unknown;
  is_today?: unknown;
}

export interface PlanWeekDay {
  day: string;
  name: string;
  said: string;
  closed: boolean;
  isToday: boolean;
}

/** The week's seven days, as the closing drawer draws them. */
export function daysFrom(list: readonly PlanWeekWireDay[] | null | undefined): PlanWeekDay[] {
  const rows: PlanWeekDay[] = [];

  if (!Array.isArray(list)) {
    return rows;
  }

  for (const row of list) {
    if (!row || typeof row.day !== 'string' || row.day === '') continue;

    rows.push({
      day: row.day,
      name: typeof row.name === 'string' ? row.name : row.day,
      said: typeof row.said === 'string' ? row.said : '',
      closed: row.closed === true,
      isToday: row.is_today === true,
    });
  }

  return rows;
}

export interface PlanWeekWireReview {
  can_complete?: unknown;
  overdue?: PlanCloseWireRow[];
  returning?: PlanCloseWireRow[];
  stale?: PlanCloseWireRow[];
  snooze_until?: unknown;
  snooze_said?: unknown;
  someday_label?: unknown;
  someday_said?: unknown;
}

/**
 * The close's review step: three lists of the reader's own work, each row the
 * day close's own (`PlanCloseRow`), and the server's sentences for the rest.
 * `snoozeUntil` is the reader's today + 7, so no client does date arithmetic.
 */
export interface PlanWeekReview {
  canComplete: boolean;
  overdue: PlanCloseRow[];
  returning: PlanCloseRow[];
  stale: PlanCloseRow[];
  snoozeUntil: string;
  snoozeSaid: string;
  somedayLabel: string;
  somedaySaid: string;
}

/** The review as the closing drawer reads it; all three lists empty means the step is skipped. */
export function reviewFrom(body: PlanWeekWireReview | null | undefined): PlanWeekReview | null {
  if (!body) {
    return null;
  }

  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const review: PlanWeekReview = {
    canComplete: body.can_complete === true,
    overdue: rowsFrom(body.overdue),
    returning: rowsFrom(body.returning),
    stale: rowsFrom(body.stale),
    snoozeUntil: text(body.snooze_until),
    snoozeSaid: text(body.snooze_said),
    somedayLabel: text(body.someday_label),
    somedaySaid: text(body.someday_said),
  };

  return review.overdue.length + review.returning.length + review.stale.length === 0 ? null : review;
}

export interface PlanWeekWireBody {
  monday?: unknown;
  is_current?: unknown;
  intentions?: PlanWeekWireLine[];
  days?: PlanWeekWireDay[];
  totals?: { planned_said?: unknown; meetings_said?: unknown; logged_said?: unknown };
  goal?: { said?: unknown } | null;
  /** `TaskWeekCloseService::close()`'s own row, or `null` on an open week. */
  closed?: { note?: unknown; closed_at?: unknown } | null;
  closed_said?: unknown;
  streak?: unknown;
  review?: PlanWeekWireReview | null;
}

export interface PlanWeekFacts {
  monday: string;
  isCurrent: boolean;
  lines: PlanWeekLine[];
  days: PlanWeekDay[];
  totals: string[];
  goal: string;
  closed: boolean;
  closedSaid: string;
  note: string;
  streak: number;
  empty: boolean;
  /** `null` when the review has nothing to show, so the step is skipped. */
  review: PlanWeekReview | null;
}

/** The whole answer, as both windows read it. `null` where it names no week. */
export function factsFrom(body: PlanWeekWireBody | null | undefined): PlanWeekFacts | null {
  if (!body || typeof body.monday !== 'string' || body.monday === '') {
    return null;
  }

  const totals = body.totals ?? {};
  const closed = body.closed ?? null;
  const lines = linesFrom(body.intentions);

  return {
    monday: body.monday,
    isCurrent: body.is_current === true,
    lines,
    days: daysFrom(body.days),
    totals: [totals.planned_said, totals.meetings_said, totals.logged_said].filter(
      (part): part is string => typeof part === 'string' && part !== '',
    ),
    goal: body.goal && typeof body.goal.said === 'string' ? body.goal.said : '',
    closed: closed !== null,
    closedSaid: typeof body.closed_said === 'string' ? body.closed_said : '',
    // ⚠️ THE BOX IS THE NOTE — read off `closed.note`, never a top-level
    // `note` key (there is none): `TaskWeekCloseService::close()`'s own row
    // carries it, the same shape `ReadsWeekCloseFacts::weekCloseFacts()`
    // hands back unchanged as `closed`.
    note: closed && typeof closed.note === 'string' ? closed.note : '',
    streak: Math.max(0, Math.round(Number(body.streak)) || 0),
    empty: lines.length === 0,
    review: reviewFrom(body.review),
  };
}

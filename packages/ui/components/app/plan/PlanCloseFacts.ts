/**
 * "Close the day" — the pure half. Reading the facts endpoint's answer into
 * what the drawer draws, with no DOM and no fetch.
 *
 * Ported from `resources/js/app/plan-close.js`'s own pure functions
 * (`streakKey`, `clockOf`, `rowsFrom`, `factsFrom`, `verbsOf`) — see that
 * file's docblock for the reasoning behind each rule; it is repeated only
 * where this file diverges.
 *
 * Tier A: pure, no DOM, no transport, no `PijuT`.
 */

export type PlanCloseStreakKey = 'day_close_streak_none' | 'day_close_streak_one' | 'day_close_streak_many';

/**
 * Which of the three streak sentences a run of N days is.
 *
 * ⚠️ THREE KEYS AND NOT ONE WITH A PLURAL — `t()` does no pluralisation, and
 * zero is not "0 days in a row" but a different sentence about a run that
 * has not started.
 */
export function streakKey(streak: number | string | null | undefined): PlanCloseStreakKey {
  const run = Math.round(Number(streak));

  if (!isFinite(run) || run <= 0) {
    return 'day_close_streak_none';
  }

  return run === 1 ? 'day_close_streak_one' : 'day_close_streak_many';
}

/**
 * The clock face inside a server timestamp — cut out of the string, never
 * parsed with `new Date()`. `closed_at` is the server's own wall clock in
 * `Y-m-d H:i:s`, with no zone on it: handing that to `Date` makes the
 * browser guess one.
 */
export function clockOf(stamp: string | null | undefined): string | null {
  if (typeof stamp !== 'string') {
    return null;
  }

  const found = /^\d{4}-\d{2}-\d{2}[T ](\d{2}:\d{2})/.exec(stamp);

  return found ? found[1] : null;
}

export interface PlanCloseWireRow {
  task_id?: unknown;
  tenant_id?: unknown;
  title?: unknown;
  url?: unknown;
  said?: unknown;
  logged_said?: unknown;
  tomorrow_open?: unknown;
}

export interface PlanCloseRow {
  taskId: number;
  tenantId: number | null;
  title: string;
  url: string;
  said: string;
  /** Absent (`true`) means "Tomorrow" is offered — the server's per-row call. */
  tomorrowOpen: boolean;
}

/**
 * One list of rows, as the drawer can draw them.
 *
 * ⚠️ A ROW WITHOUT AN ID OR A TITLE IS DROPPED RATHER THAN REPAIRED — the
 * server builds every id, every URL and every sentence.
 */
export function rowsFrom(list: readonly PlanCloseWireRow[] | null | undefined): PlanCloseRow[] {
  const rows: PlanCloseRow[] = [];

  if (!Array.isArray(list)) {
    return rows;
  }

  for (const row of list) {
    if (!row) continue;

    const id = Math.round(Number(row.task_id));

    if (!isFinite(id) || id <= 0 || typeof row.title !== 'string') {
      continue;
    }

    const said = [row.said, row.logged_said]
      .filter((part): part is string => typeof part === 'string' && part !== '')
      .join(' · ');

    rows.push({
      taskId: id,
      tenantId: Number.isInteger(Number(row.tenant_id)) && Number(row.tenant_id) > 0 ? Number(row.tenant_id) : null,
      title: row.title,
      url: typeof row.url === 'string' ? row.url : '',
      said,
      tomorrowOpen: row.tomorrow_open !== false,
    });
  }

  return rows;
}

export interface PlanCloseWireBody {
  day?: unknown;
  closed?: { closed_at?: unknown; note?: unknown } | null;
  streak?: unknown;
  can_complete?: unknown;
  totals?: { planned_said?: unknown; meetings_said?: unknown; logged_said?: unknown };
  run?: (Record<string, unknown> & { said?: unknown; can_stop?: unknown }) | null;
  done?: { on_plan?: PlanCloseWireRow[]; off_plan?: PlanCloseWireRow[] };
  unfinished?: PlanCloseWireRow[];
  unreached?: PlanCloseWireRow[];
}

export interface PlanCloseFacts {
  day: string;
  closed: { at: string | null; note: string } | null;
  streak: number;
  canComplete: boolean;
  totals: { planned: string; meetings: string; logged: string };
  /** The sentence only — `run.said`, `''` for nothing running or an old server. */
  run: string;
  /** The raw run payload, untouched, for whatever reads the clock itself. */
  runClock: Record<string, unknown> | null;
  runCanStop: boolean;
  done: { onPlan: PlanCloseRow[]; offPlan: PlanCloseRow[] };
  unfinished: PlanCloseRow[];
  unreached: PlanCloseRow[];
  empty: boolean;
}

/** The whole answer, as the window reads it. `null` where the answer names no day. */
export function factsFrom(body: PlanCloseWireBody | null | undefined): PlanCloseFacts | null {
  if (!body || typeof body.day !== 'string' || body.day === '') {
    return null;
  }

  const done = body.done ?? {};
  const onPlan = rowsFrom(done.on_plan);
  const offPlan = rowsFrom(done.off_plan);
  const unfinished = rowsFrom(body.unfinished);
  const unreached = rowsFrom(body.unreached);
  const totals = body.totals ?? {};
  const closed = body.closed ?? null;

  return {
    day: body.day,
    closed: closed
      ? {
          at: clockOf(typeof closed.closed_at === 'string' ? closed.closed_at : null),
          note: typeof closed.note === 'string' ? closed.note : '',
        }
      : null,
    streak: Math.max(0, Math.round(Number(body.streak)) || 0),
    canComplete: body.can_complete === true,
    totals: {
      planned: typeof totals.planned_said === 'string' ? totals.planned_said : '',
      meetings: typeof totals.meetings_said === 'string' ? totals.meetings_said : '',
      logged: typeof totals.logged_said === 'string' ? totals.logged_said : '',
    },
    run: body.run && typeof body.run.said === 'string' ? body.run.said : '',
    runClock: body.run ?? null,
    runCanStop: !!body.run && body.run.can_stop !== false,
    done: { onPlan, offPlan },
    unfinished,
    unreached,
    empty: onPlan.length === 0 && offPlan.length === 0 && unfinished.length === 0 && unreached.length === 0,
  };
}

export type PlanCloseVerb = 'done' | 'tomorrow' | 'letgo';

/**
 * Which verbs an unfinished row offers.
 *
 * ⚠️ "Done" IS TAKEN AWAY BY THE SERVER'S OWN ANSWER (`can_complete`), never
 * a guess here; "Tomorrow" follows the row's own `tomorrowOpen`; "Let go"
 * can never be withheld — silence must always be a choice.
 */
export function verbsOf(canComplete: boolean, tomorrowOpen?: boolean): PlanCloseVerb[] {
  const verbs: PlanCloseVerb[] = canComplete === true ? ['done'] : [];

  if (tomorrowOpen !== false) {
    verbs.push('tomorrow');
  }

  verbs.push('letgo');

  return verbs;
}

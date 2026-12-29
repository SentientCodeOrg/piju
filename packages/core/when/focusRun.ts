/**
 * A Focus run, as arithmetic over two deadlines.
 *
 * ⚠️ TIMED FROM STORED DEADLINES, NEVER FROM TICKS. A phone asleep or killed
 * has to know both ends up front — to schedule both notifications and to file
 * the right minutes at the next launch — so a run records `focus_ends_at` and
 * `break_ends_at` at start and every question is asked of `now` against them.
 * There is no pause, because the web has none (`FocusTimer.ts`).
 *
 * Pure: the store half is `storedFocusRun`/`saveFocusRun`/`clearFocusRun`, and
 * the filing rules are `settleRun`/`reconcileRun` in `actions/write.ts`.
 */

import { mintClientToken, type RandomBytes } from '../wire/batch';

export interface FocusRun {
  tenantId: number;
  taskId: number;
  /** The `task.log_time` token, minted at start, so filing twice is one entry. */
  clientToken: string;
  minutes: number;
  breakMinutes: number;
  /** Epoch ms, all three. */
  startedAt: number;
  focusEndsAt: number;
  breakEndsAt: number;
  /** The focus phase has been settled: its entry queued, or deliberately not. */
  filed: boolean;
  /**
   * `'focus'` — the Focus screen's own pomodoro run, `focus_prefs.log_time`
   * gated, auto-settled at the end of its (short, chosen) phase. `'drawer'` —
   * the Time section's plain clock (E): always files regardless of that
   * preference, is never auto-settled once its ceiling passes (it stays
   * running, the web server timer's own rule), and is subject to
   * {@link RUNAWAY_MINUTES} instead. Defaults to `'focus'` for a run started
   * before this field existed and for every existing caller.
   */
  kind: 'focus' | 'drawer';
}

export type FocusPhase = 'focus' | 'break' | 'over';

const MINUTE = 60_000;

/**
 * `TaskTimeService::RUNAWAY_HOURS` (6h), said in minutes: past this, filing a
 * capped number is a plausible LIE about what was actually worked — the web's
 * `proposedMinutes()` answers null rather than one, and the reader types what
 * happened. A drawer Stop past this many minutes elapsed files nothing and
 * says so, `settleDrawerRun`'s own rule.
 */
export const RUNAWAY_MINUTES = 360;

/**
 * How long a drawer run may run before `phaseAt` calls it `'over'` — 24h, a
 * ceiling `SQLite`'s own deadline model needs but that a real session should
 * never reach; `RUNAWAY_MINUTES` (six hours), not this, is what decides
 * whether a Stop actually files. A Focus run's own (short, chosen) `minutes`
 * is unaffected — this only backstops a drawer run nobody ever stops.
 */
export const DRAWER_CEILING_MINUTES = 1440;

export function startRun(input: {
  tenantId: number;
  taskId: number;
  minutes: number;
  breakMinutes: number;
  now: number;
  random?: RandomBytes;
  kind?: 'focus' | 'drawer';
}): FocusRun {
  const focusEndsAt = input.now + input.minutes * MINUTE;

  return {
    tenantId: input.tenantId,
    taskId: input.taskId,
    clientToken: mintClientToken(input.random),
    minutes: input.minutes,
    breakMinutes: input.breakMinutes,
    startedAt: input.now,
    focusEndsAt,
    breakEndsAt: focusEndsAt + input.breakMinutes * MINUTE,
    filed: false,
    kind: input.kind ?? 'focus',
  };
}

export function phaseAt(run: FocusRun, now: number): FocusPhase {
  if (now < run.focusEndsAt) {
    return 'focus';
  }

  return now < run.breakEndsAt ? 'break' : 'over';
}

/**
 * The whole minutes this run is owed if it is settled at `now` and kept (D14):
 * the elapsed part of an unfinished focus phase, or the whole length once the
 * phase has reached its end — and nothing once it has been filed.
 */
export function due(run: FocusRun, now: number): number {
  if (run.filed) {
    return 0;
  }

  if (phaseAt(run, now) !== 'focus') {
    return run.minutes;
  }

  return Math.floor(Math.max(0, Math.min(run.minutes * MINUTE, now - run.startedAt)) / MINUTE);
}

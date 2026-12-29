/**
 * "Plan at a time…" — the pure half. Reading and validating the two fields
 * (a start clock and a length in minutes), with no DOM and no fetch.
 *
 * Ported from `resources/js/app/plan-at.js`'s own pure functions
 * (`minutesOf`, `clockOf`, `readFields`) — see that file's docblock for why
 * the grid is five minutes (`TaskTimeBlockService::STEP_MINUTES`, said here
 * in seconds by the Blade field's `step="300"`) and why an off-step value is
 * refused rather than silently snapped.
 *
 * Tier A: pure, no DOM, no transport, no `PijuT`.
 */

/** The service's own grid, in minutes — `TaskTimeBlockService::STEP_MINUTES`. */
export const STEP = 5;

/** The shortest and longest a block may be — the service's own clamp. */
export const MIN_MINUTES = 5;
export const MAX_MINUTES = 1440;

/**
 * `HH:MM` to minutes from midnight, or `null` for anything that is not a
 * time — an empty field and midnight are different answers, and only one of
 * them should book.
 */
export function minutesOf(value: string | null | undefined): number | null {
  const parts = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());

  if (parts === null) {
    return null;
  }

  const hours = Number(parts[1]);
  const mins = Number(parts[2]);

  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) {
    return null;
  }

  return hours * 60 + mins;
}

/** Minutes from midnight as `HH:MM`, the one shape a time field accepts. */
export function clockOf(minutes: number): string {
  const whole = Math.max(0, Math.min(1439, Math.round(minutes)));
  const hh = String(Math.floor(whole / 60)).padStart(2, '0');
  const mm = String(whole % 60).padStart(2, '0');

  return `${hh}:${mm}`;
}

export type PlanAtFieldError = 'time' | 'step' | 'length' | 'midnight';

export type PlanAtReadResult = { start: number; minutes: number } | { error: PlanAtFieldError };

/**
 * What this window would book, read off its two fields.
 *
 * ⚠️ IT REFUSES RATHER THAN CORRECTING — `plan-at.js`'s own rule. An
 * off-step start is an error here, never silently rounded: snapping it would
 * be the product quietly disagreeing with a value somebody typed, where
 * `TaskTimeBlockService` refuses the exact same input on the wire.
 */
export function readFields(start: string, minutesRaw: string | number): PlanAtReadResult {
  const at = minutesOf(start);

  if (at === null) {
    return { error: 'time' };
  }

  if (at % STEP !== 0) {
    return { error: 'step' };
  }

  const length = Math.round(Number(minutesRaw));

  if (!isFinite(length) || length < MIN_MINUTES || length > MAX_MINUTES) {
    return { error: 'length' };
  }

  if (length % STEP !== 0) {
    return { error: 'step' };
  }

  // The midnight clamp — the service's own, said here too, so the caret can
  // go back to the field that caused it instead of the reader reading a
  // toast about a request they cannot see.
  if (at + length > MAX_MINUTES) {
    return { error: 'midnight' };
  }

  return { start: at, minutes: length };
}

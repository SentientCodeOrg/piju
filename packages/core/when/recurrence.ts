/**
 * The repeat menu's own arithmetic — which row a rule is, and what row means
 * what rule — ported from `resources/js/web/schedule/picker.ts`'s
 * `repeatChoiceOf()`/`repeatRuleFor()`/`ruleOf()`/`weekdayList()`/`weekdayCsv()`
 * line for line, so the phone's `ScheduleRepeat` (`@piju/ui`) asks the exact
 * same questions the web's does (mobile web-parity A2, D1).
 *
 * ⚠️ NO LABEL LIVES HERE. `repeatLabel()`'s English sentence is Tier B's own
 * `t()` call in the browser; a locale-aware equivalent (`schedule_weekday_N`,
 * `schedule_month_N`) already exists in `packages/ui/schedule-labels.ts` and
 * belongs to the host that reads it, not to this file — which stays a pure,
 * language-free calculator, `isoWeekdayOf`'s own rule (`when/calendar.ts`).
 */

import { isoWeekdayOf } from './calendar';

/** The five shapes the menu offers, plus `custom` for anything else and `none` for no rule. */
export type RepeatChoice = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'weekdays' | 'custom';

/**
 * A rule as the wire and the draft both spell it — every field optional,
 * structurally the same shape as `@piju/ui`'s own `RepeatRuleLike`
 * (`SchedulePicker.tsx`), duplicated rather than imported: `packages/core`
 * takes nothing from `packages/ui` (Tier A stays under Tier A/B, never over
 * them). A host passes a `@piju/core` rule wherever `ScheduleRepeatCalc` asks
 * for one and TypeScript's structural typing accepts it without a cast.
 */
export interface RepeatRuleLike {
  frequency?: string | null;
  interval?: number | string | null;
  weekdays?: string | number[] | null;
  mode?: string | null;
  ends_on?: string | null;
  max_occurrences?: number | string | null;
}

/** `ruleOf()`'s own six-key normal form — `@piju/ui`'s `NormalRepeatRule`, the same duplication. */
export interface NormalRepeatRule {
  frequency: string | null;
  interval: number;
  weekdays: string;
  mode: string;
  ends_on: string | null;
  max_occurrences: number | null;
}

/** The weekdays of a rule, as sorted unique ISO numbers (Monday = 1). */
export function weekdayList(csv: string | null): number[] {
  const seen: Record<number, boolean> = {};

  return String(csv == null ? '' : csv).split(',')
    .map((part) => Number(part.trim()))
    .filter((day) => {
      if (!Number.isInteger(day) || day < 1 || day > 7 || seen[day]) {
        return false;
      }

      seen[day] = true;

      return true;
    })
    .sort((a, b) => a - b);
}

/** A CSV string, never an array — `RecurrenceRequest`'s own validation shape. */
export function weekdayCsv(csv: string | number[] | null): string {
  return weekdayList(Array.isArray(csv) ? csv.join(',') : csv).join(',');
}

/**
 * Which row of the repeat menu a rule is — `picker.ts:761`'s own docblock,
 * unchanged: there is no `weekday` frequency in the database, an end date does
 * not make a rule custom, and a cap on occurrences does.
 */
export function repeatChoiceOf(rule: RepeatRuleLike | null, dueYmd: string | null): RepeatChoice {
  if (!rule || !rule.frequency) {
    return 'none';
  }

  const frequency = String(rule.frequency);
  const interval = Number(rule.interval || 1);
  const days = weekdayList(Array.isArray(rule.weekdays) ? rule.weekdays.join(',') : rule.weekdays ?? null);
  const capped = rule.max_occurrences !== null && rule.max_occurrences !== undefined
    && (rule.max_occurrences as unknown) !== '' && Number(rule.max_occurrences) > 0;

  if (!Number.isFinite(interval) || interval > 1 || capped) {
    return 'custom';
  }

  if (frequency === 'weekly') {
    if (days.length === 0) {
      return 'weekly';
    }

    if (days.length === 5 && days.join(',') === '1,2,3,4,5') {
      return 'weekdays';
    }

    if (days.length === 1) {
      const own = isoWeekdayOf(dueYmd ?? null);

      return own === null || own === days[0] ? 'weekly' : 'custom';
    }

    return 'custom';
  }

  if (frequency === 'daily' || frequency === 'monthly' || frequency === 'yearly') {
    return days.length === 0 ? frequency : 'custom';
  }

  return 'custom';
}

/**
 * The rule a row of the repeat menu means — `picker.ts:824`. Frequency,
 * interval and weekdays only; the caller merges a custom panel's own mode,
 * end date and cap on top.
 */
export function repeatRuleFor(choice: string, dueYmd: string | null): RepeatRuleLike | null {
  if (!choice || choice === 'none') {
    return null;
  }

  if (choice === 'weekdays') {
    return { frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' };
  }

  if (choice === 'weekly') {
    const day = isoWeekdayOf(dueYmd ?? null);

    return { frequency: 'weekly', interval: 1, weekdays: String(day ?? 1) };
  }

  if (choice === 'daily' || choice === 'monthly' || choice === 'yearly') {
    return { frequency: choice, interval: 1, weekdays: '' };
  }

  // Custom is a panel, not a rule — what it opens on when there is nothing to open on.
  return { frequency: 'weekly', interval: 1, weekdays: '' };
}

/**
 * `RecurrenceRule::MAX_INTERVAL`, said to the client — `SchedulePickerHost.tsx`'s
 * own constant, the ceiling a typed interval is clamped to before it reaches
 * the draft. `ruleOf()` itself does not enforce it (a rule fetched off the
 * wire may already carry a bigger one on record, and normalising must not
 * silently rewrite what the server actually holds); a host clamps a TYPED edit
 * to this before calling `ruleOf()` — see `onCustomField`'s own note.
 */
export const MAX_INTERVAL = 365;

/** `RecurrenceRule::MAX_OCCURRENCES`, the same rule as {@link MAX_INTERVAL}. */
export const MAX_OCCURRENCES = 999;

/** `picker.ts`'s own `dateOf()`: a `Y-m-d` date, or null for every spelling of none. */
function dateOf(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const said = String(value).slice(0, 10);

  return /^\d{4}-\d{2}-\d{2}$/.test(said) ? said : null;
}

/** `picker.ts`'s own `lengthOf()`: a positive whole number, or null. */
function lengthOf(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const n = Number(value);

  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** A recurrence rule with every field spelled one way — `picker.ts:1124`. */
export function ruleOf(rule: RepeatRuleLike | null): NormalRepeatRule {
  if (!rule || !rule.frequency) {
    return { frequency: null, interval: 1, weekdays: '', mode: 'after_completion', ends_on: null, max_occurrences: null };
  }

  return {
    frequency: String(rule.frequency),
    interval: Math.max(1, Number(rule.interval) || 1),
    weekdays: weekdayCsv(rule.weekdays ?? null),
    mode: rule.mode || 'after_completion',
    ends_on: dateOf(rule.ends_on),
    max_occurrences: lengthOf(rule.max_occurrences),
  };
}

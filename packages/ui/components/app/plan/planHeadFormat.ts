/**
 * The plan head's own sentence composition — the browser-side twin of the
 * three server-side pieces the head's own figures come from: `plan.blade.php`'s
 * local `$said` closure (`:64-70`), `PlannerController::capacity()` (raw
 * minutes, never a sentence), and `resources/js/app/planner.js`'s own
 * `paintCapacity()`/`paintWeek()` (`:2329-2487`), which recompose these exact
 * sentences after a drop with no round trip.
 *
 * ⚠️ WHY THESE ARE COMPOSED HERE AND NOT SENT AS FINISHED CONTROLLER PROPS —
 * the one AGENTS.md exception, not a batch-13c2 invention. AGENTS.md's rule
 * ("a screen whose sentences cannot change before the server speaks again gets
 * them from its controller … never the `js` group") is answered the other way
 * for the capacity line and the week pills specifically, because both DO
 * change without a round trip: dragging a backlog row onto the clock adds
 * minutes to `data-plan-total` and re-renders the sentence from it
 * (`planner.js:2208-2229`), and a create/resize repaints all seven pills from
 * one `/plan/head` answer (`paintWeek()`). AGENTS.md's own Trash precedent —
 * "its masthead count changes after an act without a round trip, so its
 * sentences are chosen in the browser through t()/tChoice()" — is this exact
 * shape. `plan_capacity_planned`/`_meetings`/`_free`/`_free_window`/`_over`
 * and `duration_unit_hour`/`_minute` are ALL already present in the `js` group
 * (`lang/en/app.php` — confirmed, not a `// TODO(lang)`), because
 * `planner.js` already reads them there for the identical sentences.
 *
 * ⚠️ `planDurationSaid` IS A PORT OF TWO FUNCTIONS AT ONCE, DELIBERATELY.
 * `App\Services\DurationLabel::short()` says nothing for zero-or-less
 * (`resources/js/app/agenda.js`'s own `durationLabel()` is its browser twin,
 * ported here a second time rather than imported — `resources/js/app` carries
 * no ES modules, `useMineAgendaZoom.ts`'s own top docblock states the same
 * reason for not importing vanilla); `plan.blade.php:64-70`'s own `$said`
 * closure then wraps that with "0h" for a value with nothing to say, because a
 * capacity line reading "Planned" with no number is worse than one reading
 * "Planned 0h". This function is that whole closure, in one call.
 */

import { clockLabel } from '@piju/core/when/format';

export type PlanTFunction = (key: string, params?: Record<string, string | number>) => string;

/**
 * A length in the words a person would use, "0h" where there is none —
 * `plan.blade.php:64-70`'s `$said` closure, `App\Services\DurationLabel::
 * short()` + `resources/js/app/agenda.js`'s `durationLabel()` folded into one.
 *
 * ⚠️ ROUNDED, NEVER TRUNCATED — `DurationLabel::split()`'s own rule, so a
 * fractional minute from a drag mid-frame reads the way the server would
 * round it rather than one minute short.
 */
export function planDurationSaid(minutes: number, t: PlanTFunction): string {
  const whole = Math.round(Number(minutes));

  if (!Number.isFinite(whole) || whole <= 0) {
    return '0' + t('duration_unit_hour');
  }

  const hours = Math.floor(whole / 60);
  const rest = whole % 60;

  if (hours === 0) {
    return rest + t('duration_unit_minute');
  }

  const hoursText = hours + t('duration_unit_hour');

  return rest === 0 ? hoursText : hoursText + ' ' + rest + t('duration_unit_minute');
}

export interface PlanHeadCapacityInput {
  planned: number;
  meetings: number;
  free: number | null;
  scope: 'left' | 'window' | 'past';
  from: string;
  until: string;
  over: boolean;
}

export interface PlanHeadCapacityTexts {
  plannedText: string;
  meetingsText: string;
  /** `null` on a day behind us (`scope === 'past'`) — `plan.blade.php:329`'s own `@if ($capacity['free'] !== null)`. */
  freeText: string | null;
  /** `''` when `!capacity.over` — the hidden sentence is always drawn, empty or not (`plan.blade.php:325`). */
  overSaidText: string;
}

/**
 * The head's three figures, finished — `paintCapacity()`'s own three
 * `t()` calls (`planner.js:2329-2385`), and the initial-render equivalent of
 * `plan.blade.php:315-333`.
 *
 * @param clock `24h` or `12h` (plan D9/D10) — "Free before :until" is the
 *   only clock this file ever prints. Defaults to `24h`, which reproduces
 *   every existing caller's output unchanged.
 */
export function planHeadCapacityTexts(
  capacity: PlanHeadCapacityInput,
  t: PlanTFunction,
  clock: '24h' | '12h' = '24h'
): PlanHeadCapacityTexts {
  const plannedText = t('plan_capacity_planned', { amount: planDurationSaid(capacity.planned, t) });
  const meetingsText = t('plan_capacity_meetings', { amount: planDurationSaid(capacity.meetings, t) });

  let freeText: string | null = null;

  if (capacity.free !== null) {
    freeText =
      capacity.scope === 'left'
        ? t('plan_capacity_free', { until: clockLabel(capacity.until, clock), amount: planDurationSaid(capacity.free, t) })
        : t('plan_capacity_free_window', {
            from: clockLabel(capacity.from, clock),
            until: clockLabel(capacity.until, clock),
            amount: planDurationSaid(capacity.free, t),
          });
  }

  return {
    plannedText,
    meetingsText,
    freeText,
    overSaidText: capacity.over ? t('plan_capacity_over') : '',
  };
}

export interface PlanHeadPillInput {
  planned: number;
  meetings: number;
  over: boolean;
}

/**
 * One pill's tooltip AND hidden sentence, ONE STRING for both —
 * `plan.blade.php:670-675`'s own `$pillSaid`, `paintWeek()`'s twin
 * (`planner.js:2449-2455`).
 */
export function planPillSaid(pill: PlanHeadPillInput, t: PlanTFunction): string {
  const base =
    t('plan_capacity_planned', { amount: planDurationSaid(pill.planned, t) }) +
    ' · ' +
    t('plan_capacity_meetings', { amount: planDurationSaid(pill.meetings, t) });

  return pill.over ? base + ' · ' + t('plan_capacity_over') : base;
}

/**
 * A day's total, drawn empty rather than "0h" — `plan.blade.php:714-715`'s
 * own `@if ($pill['total'] > 0)`, `paintWeek()`'s twin (`planner.js:2472-
 * 2474`). ⚠️ NOT `planDurationSaid` — that function's whole point is the "0h"
 * floor, and this figure is the one place on the page that floor is wrong:
 * a strip of seven "0h"s is noise the bar already says by being flat.
 */
export function planPillTotalText(totalMinutes: number, t: PlanTFunction): string {
  if (totalMinutes <= 0) {
    return '';
  }

  return planDurationSaidNoFloor(totalMinutes, t);
}

/** `durationLabel()`'s own zero-is-nothing contract, no "0h" floor — see `planPillTotalText`. */
function planDurationSaidNoFloor(minutes: number, t: PlanTFunction): string {
  const whole = Math.round(Number(minutes));

  if (!Number.isFinite(whole) || whole <= 0) {
    return '';
  }

  const hours = Math.floor(whole / 60);
  const rest = whole % 60;

  if (hours === 0) {
    return rest + t('duration_unit_minute');
  }

  const hoursText = hours + t('duration_unit_hour');

  return rest === 0 ? hoursText : hoursText + ' ' + rest + t('duration_unit_minute');
}

/**
 * A pill's weekday abbreviation and day-of-month, locale-aware —
 * `plan.blade.php:706,708`'s own `Carbon::parse($pill['day'])->
 * translatedFormat('D')` / `->format('j')`.
 *
 * ⚠️ A REPORTED GAP, NOT A SILENT INVENTION. `PlannerWeek::strip()` sends
 * only `{day, planned, meetings, total, load, over, isShown, isToday,
 * isPast}` — no weekday name, no day-of-month. Hand-writing a three-locale
 * translation table here for "Mon/Tue/…" vs "lun/mar/…" is exactly what
 * AGENTS.md's `frontend/translations` page and this product's own
 * `TranslationsAgreeTest` exist to keep out of a TypeScript file: a table
 * missing one locale would pass every guard and print the wrong word. This
 * uses the browser's OWN locale data (`Intl.DateTimeFormat`, `timeZone:
 * 'UTC'` so a `Y-m-d` string never shifts a day for a reader west of UTC)
 * against `document.documentElement.lang` — the same locale Blade stamped
 * the page with — rather than a hand-rolled table, which is real i18n and
 * not a guess, but it is a SECOND locale-aware formatter next to Carbon's
 * own and the two are not proven to agree on every locale's abbreviation
 * (see this batch's own report).
 */
export function planPillDow(day: string, locale: string): string {
  const date = planPillDate(day);

  if (date === null) {
    return '';
  }

  try {
    return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(date);
  }
}

/** The day-of-month, no leading zero — `Carbon::format('j')`'s own rule, locale-independent. */
export function planPillDayNumber(day: string): string {
  const date = planPillDate(day);

  return date === null ? '' : String(date.getUTCDate());
}

function planPillDate(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);

  if (match === null) {
    return null;
  }

  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

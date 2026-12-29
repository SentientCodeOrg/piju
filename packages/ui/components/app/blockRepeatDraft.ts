/**
 * The block-repeat editor's pure half: `block-repeat.js`'s own exports, verbatim in
 * behaviour. Tier A, so the phone's repeat screen and the web store share one copy;
 * `resources/js/web/chrome/blockRepeatStore.ts` re-exports it.
 */

import type { BlockRepeatDraft, BlockRepeatFrequency, BlockRepeatPayload } from './blockRepeatSpec';

/**
 * ⚠️ `RecurrenceRule::FREQUENCIES`, IN ITS ORDER — `block-repeat.js:71`'s own
 * comment, restated: the server's vocabulary is the four, and daily/weekly
 * lead because those are the two a plan against the clock is actually made
 * of, matching the PHP constant's own order.
 */
export const FREQUENCIES: readonly BlockRepeatFrequency[] = ['daily', 'weekly', 'monthly', 'yearly'];

/**
 * ⚠️ THE SERVER'S OWN CLAMP, SAID HERE TOO — `RecurrenceRule::MAX_INTERVAL`.
 * The service CLAMPS rather than refuses, so a form that let a reader type
 * 4000 would "save" a rule that came back as 365 with nothing saying why.
 */
export const MAX_INTERVAL = 365;

export function isFrequency(value: unknown): value is BlockRepeatFrequency {
  return typeof value === 'string' && (FREQUENCIES as readonly string[]).includes(value);
}

/**
 * The weekdays of a rule, as sorted unique ISO numbers.
 *
 * ⚠️ SORTED AND DEDUPLICATED — the server's regex accepts "3,1,1" and a
 * reader would then see their own Monday twice on the next open. Anything
 * not `1..7` is dropped rather than refused: this parses what a PAGE handed
 * over, and a page that handed over rubbish should draw an empty week, not
 * throw inside a menu press.
 */
export function weekdayList(csv: string | number[] | null | undefined): number[] {
  const seen = new Set<number>();
  const raw = csv == null ? '' : Array.isArray(csv) ? csv.join(',') : csv;

  return String(raw)
    .split(',')
    .map((part) => Number(String(part).trim()))
    .filter((day) => {
      if (!Number.isInteger(day) || day < 1 || day > 7 || seen.has(day)) return false;

      seen.add(day);

      return true;
    })
    .sort((a, b) => a - b);
}

/**
 * ⚠️ A CSV STRING, NEVER AN ARRAY. The endpoint validates `weekdays` with a
 * regex over a string; an array posted as JSON arrives as a list and is
 * refused with a sentence about commas that would make no sense to anybody.
 */
export function weekdayCsv(csv: string | number[] | null | undefined): string {
  return weekdayList(csv).join(',');
}

/** One day in or out of the set. Returns the set as CSV, in the one shape the server accepts. */
export function weekdaysToggle(csv: string | number[] | null | undefined, iso: number | string): string {
  const day = Number(iso);
  const days = weekdayList(csv);

  if (!Number.isInteger(day) || day < 1 || day > 7) {
    return days.join(',');
  }

  const at = days.indexOf(day);

  if (at === -1) {
    days.push(day);
  } else {
    days.splice(at, 1);
  }

  return days
    .sort((a, b) => a - b)
    .join(',');
}

/**
 * What the window opens on, given whatever the row carried.
 *
 * ⚠️ IT NEVER THROWS, AND THAT IS THE WHOLE CONTRACT — see
 * `block-repeat.js:160-182`'s own docblock. Anything unparseable, absent, or
 * parseable but the wrong shape falls through to the defaults: weekly, no
 * days (which already means "this block's own day" — `RecurrenceRule::
 * next()` steps seven days from `anchor_date`, the block's own date, when a
 * weekly rule carries no weekday list), interval 1, no end date.
 *
 * ⚠️ WEEKLY ONLY — the server REFUSES a weekday list on a monthly rule
 * rather than dropping it, so a draft carrying one across a frequency change
 * would post a 422 the reader could not see the cause of.
 */
export function draftFrom(
  raw: string | Record<string, unknown> | BlockRepeatDraft | null | undefined
): BlockRepeatDraft {
  let rule: Record<string, unknown> | null = null;

  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);

      rule = parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      rule = null;
    }
  } else if (raw !== null && typeof raw === 'object') {
    // `raw` may already be a normalised `BlockRepeatDraft` (see `payloadOf`,
    // called from `submitBlockRepeat` with `pending.draft`) as well as a
    // looser, page-supplied object — both are read the same way below, so
    // this widens through `unknown` rather than claiming an index signature
    // `BlockRepeatDraft` does not structurally have.
    rule = raw as unknown as Record<string, unknown>;
  }

  const source = rule ?? {};
  const frequency: BlockRepeatFrequency = isFrequency(source.frequency) ? source.frequency : 'weekly';
  const interval = Math.round(Number(source.interval));
  const weekdaysSource = source.weekdays as string | number[] | null | undefined;
  const endsOn = source.ends_on;

  return {
    frequency,
    interval: Number.isFinite(interval) ? Math.max(1, Math.min(MAX_INTERVAL, interval)) : 1,
    weekdays: frequency === 'weekly' ? weekdayCsv(weekdaysSource) : '',
    ends_on: typeof endsOn === 'string' ? endsOn : '',
  };
}

/**
 * What gets posted, given what the form says.
 *
 * ⚠️ THE SAME FOUR KEYS FOR BOTH ENDPOINTS. `/repeat` and `/update` read
 * `request->only(['frequency', 'interval', 'weekdays', 'ends_on'])`, and the
 * update is a whole-rule write rather than a patch — an absent `ends_on`
 * would be ambiguous between "leave it" and "clear it". Every key travels
 * every time; an empty string is how "none" is said.
 */
export function payloadOf(
  draft: string | Record<string, unknown> | BlockRepeatDraft | null | undefined
): BlockRepeatPayload {
  const state = draftFrom(draft);

  return {
    frequency: state.frequency,
    interval: state.interval,
    weekdays: state.weekdays,
    ends_on: state.ends_on,
  };
}

/**
 * Why this draft cannot be saved, or `null`.
 *
 * ⚠️ ONE RULE ONLY — `ends_on` must be strictly after today, the one refusal
 * the endpoint would otherwise answer with a sentence the reader cannot act
 * on (`time_block_recur_err_ends_past`), caught here so the caret can go
 * back in the field rather than at a screen the reader has already left.
 * Nothing else is checked: the frequency comes from the server's own four,
 * the interval is clamped by `draftFrom`, and an empty weekday list is
 * legal.
 */
export function refusalOf(draft: { ends_on?: string } | null | undefined, todayYmd?: string): string | null {
  const ends = draft?.ends_on ?? '';

  if (ends === '') return null;

  return ends <= (todayYmd ?? ymd(new Date())) ? 'time_block_recur_err_ends_past' : null;
}

/**
 * ⚠️ THE BROWSER'S OWN DAY, NOT UTC. `toISOString()` is the obvious call and
 * is wrong east and west of Greenwich for part of every day; a block is a
 * wall-clock fact and the whole product compares plain `Y-m-d` strings.
 */
export function ymd(date: Date): string {
  return (
    date.getFullYear() +
    '-' +
    String(date.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(date.getDate()).padStart(2, '0')
  );
}

/**
 * One weekday's own short name, `Intl`-derived — `block-repeat.js`'s own
 * `buildDays()`: `4 + day` off 5 January 1970 (a Monday) is ISO day `day`,
 * so this needs no table of weekday names in any language.
 *
 * ⚠️ COMPUTED, NOT A LABEL. This is not one of `BlockRepeatChrome::labels()`'s
 * nine words — the server has no reader-language weekday table to send, and
 * a browser already carries `Intl`. `BlockRepeatDialogHost.tsx` calls this
 * with `document.documentElement.lang`, never a value `BlockRepeatLabels`
 * absorbs.
 *
 * ⚠️ RETURNS THE UNSLICED `Intl` "short" FORM (e.g. "Mon"), NOT THE
 * TWO-LETTER GLYPH the vanilla paints. `BlockRepeatDialog.tsx` slices it to
 * two characters for the disc's own visible text and uses the fuller form as
 * the disc's accessible name — `resources/js/ui/app/schedule/ScheduleRepeat.tsx`'s
 * own split for the identical row, restated.
 */
export function weekdayName(iso: number, lang: string | undefined): string {
  const at = new Date(1970, 0, 4 + iso);

  try {
    return at.toLocaleDateString(lang || undefined, { weekday: 'short' });
  } catch {
    return String(iso);
  }
}

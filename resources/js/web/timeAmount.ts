/**
 * Reading and writing an amount of time, the way a person types it.
 *
 * The TypeScript port of `resources/js/app/time-amount.js` (round 2, batch
 * B) — the vanilla module is deleted along with this port, and this file
 * keeps publishing `window.TasksTimeAmount` at module scope for the reader
 * that still takes it off `window` at use time: `web/menu/row.ts:5948` (a
 * live TS reader). `task-drawer.js` was the other one — inert everywhere in
 * the product even before round 5 (2026-09-18) deleted the file outright
 * (see `web/drawer.ts`'s own docblock) — and is gone now rather than merely
 * unreachable.
 *
 * ⚠️ `resources/js/web/app/task/TaskTimeAmount.ts` ALREADY CARRIED A SECOND
 * PORT of `parse()`/`format()`, under the names `parseTimeAmount`/
 * `formatTimeAmount`, each docblocked "ported verbatim". A literal and
 * token-sequence diff against this file's own `parse`/`format` found no
 * behavioural divergence — both compared `raw ?? ''` against the vanilla's
 * `raw === undefined || raw === null ? '' : raw`, which is the same guard —
 * but two copies of one grammar is the exact defect its own comment warned
 * against ("a second, slightly different opinion about what that means"), so
 * THIS is now the one copy: `TaskTimeAmount.ts` re-exports `parse`/`format`
 * from here under its own two names rather than duplicating them.
 *
 * ⚠️ MINUTES ARE THE ONLY THING THAT CROSSES THE WIRE. Hours are a display
 * unit here and nothing else: "1.5 hours" and "90 minutes" agree exactly until
 * somebody logs 20 minutes, at which point a decimal-hours column holds 0.33
 * and three of those do not add up to an hour. Everything this product returns
 * is an integer number of minutes.
 *
 * ⚠️ AN UNPARSEABLE STRING RETURNS null, NOT 0. Zero is a real answer the form
 * would happily post, and a typo silently becoming "no time" is worse than a
 * refusal the person can see.
 *
 * Accepts what people actually type: `90`, `90m`, `1h30`, `1h 30m`, `1:30`,
 * `1.5h`, `1,5h` (the decimal comma is how it is written on two of the three
 * instances).
 *
 * ⚠️ READ, NOT REWRITTEN. Every function below is a straight transliteration
 * of `time-amount.js`'s own logic — same regexes, same guard order, same
 * `||`/`&&` truthiness where the vanilla used truthiness. Round 1 lost a day
 * to exactly one such slip elsewhere (a restore filter's truthiness silently
 * became a `!== undefined` check, and `null` passed it); this file keeps
 * every guard's own shape rather than a shape that merely looks equivalent.
 */

const MINUTES_PER_HOUR = 60;

/**
 * Minutes, or null when the string is not an amount of time.
 */
export function parse(raw: string): number | null {
  const text = String(raw ?? '')
    .trim()
    .toLowerCase()
    // A decimal comma is how "1,5h" is written in Italian and Spanish,
    // and both are shipped locales.
    .replace(',', '.');

  if (text === '') {
    return null;
  }

  let match: RegExpExecArray | null;

  // 1:30 — hours and minutes, the clock spelling.
  match = /^(\d+):([0-5]?\d)$/.exec(text);

  if (match) {
    return whole(Number(match[1]) * MINUTES_PER_HOUR + Number(match[2]));
  }

  // 1h30, 1h 30m, 1h, 1 h 30
  match = /^(\d+(?:\.\d+)?)\s*h\s*(\d+)?\s*m?$/.exec(text);

  if (match) {
    const hours = Number(match[1]);
    const extra = match[2] === undefined ? 0 : Number(match[2]);

    // ⚠️ "1.5h30" is not a thing anybody means. A fractional hour with
    // minutes after it is two ways of saying the same part, so it is
    // refused rather than guessed at.
    if (extra > 0 && !Number.isInteger(hours)) {
      return null;
    }

    return whole(hours * MINUTES_PER_HOUR + extra);
  }

  // 90m, 90 — bare minutes, and the default reading of a bare number.
  match = /^(\d+(?:\.\d+)?)\s*m?$/.exec(text);

  if (match) {
    return whole(Number(match[1]));
  }

  return null;
}

/**
 * Round to a whole minute, refusing nothing and zero.
 */
function whole(minutes: number): number | null {
  if (!isFinite(minutes)) {
    return null;
  }

  const rounded = Math.round(minutes);

  return rounded > 0 ? rounded : null;
}

/**
 * Minutes as a person would read them back: `1h 30m`, `45m`, `2h`.
 */
export function format(minutes: number): string {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / MINUTES_PER_HOUR);
  const rest = total % MINUTES_PER_HOUR;

  if (hours === 0) {
    return rest + 'm';
  }

  return rest === 0 ? hours + 'h' : hours + 'h ' + rest + 'm';
}

/**
 * Today, as the person in front of the screen would write it.
 *
 * ⚠️ NOT `toISOString().slice(0, 10)`. That is the UTC day: in Europe/Rome
 * — where two of the three instances run — a drawer opened at 00:30 on the
 * 15th reports the 14th, so an entry logged without touching the date field
 * is filed against the previous day, and across a month boundary against
 * the previous reporting period. The same trap App\Models\Task's
 * `date:Y-m-d` cast documents, on the other side of the wire.
 *
 * @param now Injectable, so this is a unit test rather than a thing that is
 *            only wrong at night.
 * @returns `YYYY-MM-DD` in the browser's own timezone.
 */
export function today(now?: Date): string {
  const date = now instanceof Date ? now : new Date();

  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate())
  ].join('-');
}

function pad(value: number): string {
  return value < 10 ? '0' + value : String(value);
}

/**
 * The date the "log time" field should hold for the task being shown.
 *
 * ⚠️ THE DRAWER IS ONE SET OF CONTROLS REUSED FOR EVERY TASK, which is the
 * whole reason this rule exists. A date left over from the last task became
 * the silent default for the next: back-date an entry on task A, open task
 * B, log without looking, and B's hours are filed days late.
 *
 * ⚠️ BUT A RE-RENDER OF THE SAME TASK MUST NOT CLOBBER IT. The drawer
 * re-renders while the reader is still on this task — after a save, after a
 * reload — and throwing away a date they just chose is the opposite
 * failure. So the field remembers which task it was seeded for, and only a
 * different one resets it.
 *
 * @param shownTaskId The task now on screen.
 * @param seededFor The task the field was last set for.
 * @param current What the field holds.
 * @returns `YYYY-MM-DD`.
 */
export function defaultDateFor(
  shownTaskId: number | string,
  seededFor: string | null | undefined,
  current: string,
  now?: Date
): string {
  const sameTask = seededFor !== null
    && seededFor !== undefined
    && String(seededFor) === String(shownTaskId);

  return sameTask && current ? String(current) : today(now);
}

/** `window.TasksTimeAmount` — the door `web/menu/row.ts` comes through now; `task-drawer.js` used to as well, until round 5 (2026-09-18) deleted it. */
interface TasksTimeAmount {
  parse: typeof parse;
  format: typeof format;
  today: typeof today;
  defaultDateFor: typeof defaultDateFor;
}

const published: TasksTimeAmount = {
  parse: parse,
  format: format,
  today: today,
  defaultDateFor: defaultDateFor
};

// ⚠️ GUARDED FOR `typeof window === 'undefined'`, the same rule
// `web/dueLabel.ts` states and follows: no app screen is server-rendered
// today, but the guard costs one comparison and is what stops a widened SSR
// glob turning this into a crash instead of a no-op.
if (typeof window !== 'undefined') {
  (window as unknown as { TasksTimeAmount?: TasksTimeAmount }).TasksTimeAmount = published;
}

/**
 * Reading a whole task out of one line: the pure half.
 *
 * "Send the grant report tomorrow 10:30 @mario #urgent /Fundraising >Doing !1
 * every week" is a title, a date, a time, a person, a label, a space, a column,
 * a priority and a repeat rule. This file finds all nine, says WHERE in the
 * string each one was found so the box can highlight it, and hands back the
 * title with them taken out.
 *
 * ⚠️ NO DOM, NO NETWORK, NO CLOCK OF ITS OWN. Everything ambient arrives in
 * `context` — the moment, the language, the word table, the space's vocabulary
 * — so the whole grammar is testable without a browser and the tests can move
 * the clock and the locale at will. `web/chrome/quickAddStore.ts` is the half
 * that has a DOM now — `web/quickAdd/box.ts` was, until round 4b-ii
 * (2026-09-18) deleted it.
 *
 * ⚠️ THERE IS NO PHP TWIN, and that is the design rather than an omission. The
 * parse runs on every keystroke to paint the highlight, so a browser-side
 * parser has to exist either way; a second one on the server would be a second
 * set of boundary rules to keep in step. The raw sentence never leaves the
 * page — the wire carries `due_date`, `due_time`, ids — so there is nothing for
 * the server to read.
 *
 * ⚠️ WEEKDAY AND MONTH NAMES COME FROM Intl, NOT FROM THE WORD TABLE. The
 * product runs in Italian on two instances out of three; a hard-coded weekday
 * would be wrong on both, and shipping a third copy of the names is a third
 * thing to keep in step. Same rule web/dueLabel.ts states at its own top.
 * `am`/`pm` are the opposite case and ARE hard-coded: Latin abbreviations,
 * written the same way in all three languages.
 *
 * ⚠️ NO LONGER `window.TasksQuickAddParse`. This was `resources/js/app/quick-add-parse.js`,
 * a classic script IIFE that hung eight members off that global. The only
 * production reader was `web/quickAdd/box.ts`, and it read one of them —
 * `parse` — so the port drops the other seven's reason for existing as a
 * *global* and keeps them as named exports instead, for the tests that still
 * want them. The production reader is `web/chrome/quickAddStore.ts` now —
 * box.ts's own role, until round 4b-ii (2026-09-18) deleted the file.
 * `forgetLocales` stays exported for the same reason it always
 * was: rebuilding `localeCache` costs roughly 2,300 `Intl` operations, so the
 * tests are the only caller that ever needs it thrown away.
 */

/** One admin's, board's, label's or section's row: read only by the field named at each call site, never assumed to carry any other shape. */
export type VocabRow = Record<string, unknown>;

/**
 * One space's vocabulary, as `web/chrome/quickAddStore.ts`'s `vocabularyFor()`
 * hands it over — `web/quickAdd/box.ts`'s own `vocabularyFor()` did, until
 * round 4b-ii (2026-09-18) deleted it.
 *
 * ⚠️ `unknown[]`, NOT `VocabRow[]`, ON THIS PUBLIC BOUNDARY. `box.ts`'s own
 * `Board`/`Section`/`Label`/`Person` were ordinary interfaces with no index
 * signature — `ui/app/quickAdd/quickAddSpec.ts`'s own now are, the same
 * shape — and TypeScript refuses to assign a named interface without one
 * to a type that has one — `Record<string, unknown>`'s implicit index
 * signature included — even though every property on those interfaces is
 * plainly compatible with `unknown`. `unknown[]` carries no such signature to
 * satisfy, so `Board[]` (and friends) are assignable here exactly as they
 * always were at runtime. `parse()` casts back to `VocabRow[]` once, for its
 * own internal reads — see the cast beside `const vocabulary =` below.
 */
export interface Vocabulary {
    boards?: unknown[];
    sections?: unknown[];
    labels?: unknown[];
    admins?: unknown[];
}

/** A repeat rule, in the shape the wire carries bar the weekday join. */
export interface Repeat {
    frequency: string;
    interval: number;
    weekdays: number[];
}

/**
 * One thing the parser found, and where it found it.
 *
 * `value` is whatever the vocabulary matched, a priority string or a repeat
 * rule, so it is read through a narrowing at each call site that looks
 * inside it. `query` is only ever present on a sigil token — the repeat,
 * time and date marks below never carry it.
 */
export interface Mark {
    kind: string;
    start: number;
    end: number;
    value: unknown;
    key: string;
    query?: string | null;
}

/** The sigil token the caret is in, which is what opens the menu. */
export interface Pending {
    start: number;
    end: number;
    sigil: string;
    query: string;
}

/** What this file hands back — `parse()`'s own answer, key for key. */
export interface ParseResult {
    title: string;
    dueDate: string | null;
    dueTime: string | null;
    dueDuration: number | null;
    dueTimeEnd: string | null;
    dueRangeRefused: boolean;
    priority: string | null;
    repeat: Repeat | null;
    dueDateImplied: boolean;
    assignee: unknown;
    board: unknown;
    section: unknown;
    labels: unknown[];
    newLabels: string[];
    reminder: Reminder | null;
    marks: Mark[];
    pending: Pending | null;
}

/**
 * What a `remind …` token asked for: minutes before the due moment, or a wall
 * clock on a day. The day is `Y-m-d` and the time `H:i` on this device's clock;
 * `quickAddCalc.payloadFor()` turns them into the `{at}` instant the wire takes.
 */
export type Reminder = { offset: number } | { date: string; time: string };

/**
 * What `parse()` takes as its second argument.
 *
 * @property now        The moment to count from. Defaults to this one.
 * @property locale      BCP-47 tag, for Intl. Defaults to 'en'.
 * @property words       The `tasks.quick_add_words` table.
 * @property vocabulary  `{boards, sections, labels, admins}` for ONE space.
 * @property rejected    Keys the reader has clicked to un-match.
 * @property caret       Where the caret is, for the menu.
 * @property weekStart   The reader's first day of the week, ISO (1 Monday,
 *                       6 Saturday, 7 Sunday) — what "next week" and "this
 *                       week" count from. Defaults to Monday.
 */
export interface ParseContext {
    now?: Date;
    locale?: string;
    words?: Record<string, string>;
    vocabulary?: Vocabulary;
    rejected?: string[];
    caret?: number | null;
    weekStart?: number;
}

/** What {@see rangeFrom} answers for a range it will not honour. */
interface RefusedRange {
    readonly refused: true;
}

/** Everything Intl tells us about one language, worked out once. */
interface LocaleNames {
    weekdays: WeekdayName[];
    months: MonthName[];
    dayFirst: boolean;
}

interface WeekdayName {
    name: string;
    day: number;
}

interface MonthName {
    name: string;
    month: number;
}

/** One resolved row of a sigil's vocabulary, matched against lower-cased text. */
interface VocabEntry {
    match: string;
    item: VocabRow;
}

/** Everything a call travelling through the grammar needs, gathered once by `parse()`. */
interface ParseState {
    text: string;
    lower: string;
    now: Date;
    words: Record<string, string[]>;
    weekdays: WeekdayName[];
    months: MonthName[];
    dayFirst: boolean;
    weekStart: number;
    /** Whether this language may say `next` after the day ("lunedì prossimo"). */
    postfixNext: boolean;
    /** The definite articles a date phrase may open with ("la prossima settimana"). */
    articles: string[];
    entries: Record<string, VocabEntry[]>;
}

interface DateMatch {
    end: number;
    date: Date;
    time: string | null;
    /** The day is past noon, so a bare "9" beside it means nine at night: "tonight". */
    pm?: boolean;
}

/** A length read out of "2 hours", "30 min", "1h30" or "an hour". */
interface AmountMatch {
    end: number;
    minutes: number;
}

/** "morning", "this evening", "por la tarde": a time with no clock face. */
interface DaypartMatch {
    end: number;
    time: string;
    pm: boolean;
    /** Led by `this`, or a phrase that carries its own preposition: a time wherever it stands. */
    free: boolean;
}

/** One `remind …` token, before parse() knows which day it rings on. */
interface RemindMatch {
    end: number;
    offset: number | null;
    time: string | null;
}

interface PhraseMatch {
    phrase: string;
    end: number;
}

interface WeekdayNameMatch {
    end: number;
    day: number;
}

interface MonthMatch {
    end: number;
    month: number;
}

interface ClockMatch {
    end: number;
    hour: number;
    minute: number;
    meridiem: boolean;
}

interface RangeMatch {
    end: number;
    minutes: number;
    until: string;
}

interface TimeMatch {
    start: number;
    end: number;
    time: string;
    hour: number;
    minute: number;
    meridiem: boolean;
    minutes: number | null;
    until: string | null;
    refused: boolean;
}

interface UrlMatch {
    start: number;
    end: number;
    url: string;
}

interface RepeatMatch {
    end: number;
    rule: Repeat;
    date: Date | null;
}

interface WeekdayListMatch {
    end: number;
    days: number[];
}

/** What `sigilAt()`/`priorityAt()` answer, before `parse()` stamps a `.key` on it. */
interface SigilToken {
    kind: string;
    start: number;
    end: number;
    value: unknown;
    query: string | null;
    key?: string;
}

/** What `dateAt`'s span is closed to, or what `parse()` is still assembling. */
interface Spanned {
    start: number;
    end: number;
}

/** What `tonight` means o'clock, when no time was typed beside it. */
export const TONIGHT_HOUR = 20;

/** Saturday. `this weekend` and `next weekend` both land here. */
const WEEKEND_DAY = 6;

/**
 * The shortest and longest "10:30-11:00" may mean, in minutes.
 *
 * ⚠️ THE SAME TWO NUMBERS TaskRequest VALIDATES `duration_minutes` AGAINST
 * (`min:5`, `max:1440`). A range outside them is not read as a range at
 * all, so the box never offers a length the server would refuse.
 */
const MIN_DURATION = 5;
const MAX_DURATION = 1440;

/**
 * What {@see rangeFrom} answers for a range it will not honour.
 *
 * ⚠️ NOT `null`, WHICH ALREADY MEANS "there was no range here". The two
 * were the same answer, and downstream that made "10:30" and "10:30-10:32"
 * indistinguishable — so a reader who had asked for two minutes and been
 * refused could then be given somebody else's default length instead. One
 * frozen object, compared by identity: it never reaches a caller as data.
 */
const REFUSED_RANGE: RefusedRange = Object.freeze({ refused: true });

/**
 * The offsets a `remind … before` may ask for, in minutes.
 *
 * ⚠️ `TaskReminder::OFFSETS`, COPIED RATHER THAN IMPORTED: this file imports
 * nothing (the `new Function` harness in tests/js blanks a value import), and
 * `@piju/core/when/pick.ts`'s `REMINDER_OFFSETS` holds the same seven. Any
 * other number stays in the title — the server would refuse the whole set.
 */
const REMINDER_OFFSETS: number[] = [0, 5, 30, 60, 1440, 2880, 10080];

/** What a time of day with no clock face means o'clock; `pm` says a bare "3" beside it is 15:00. */
const DAYPARTS: Array<{ key: string; hour: number; pm: boolean }> = [
    { key: 'morning', hour: 9, pm: false },
    { key: 'noon', hour: 12, pm: false },
    { key: 'afternoon', hour: 15, pm: true },
    { key: 'evening', hour: 18, pm: true }
];

/**
 * The languages that put `next` AFTER what it qualifies: "lunedì prossimo",
 * "el mes que viene", "senin depan". Elsewhere a postfix `next` is ordinary
 * prose — "friday next steps", "monday next to the cafe" — so there it counts
 * only at the end of the sentence or before punctuation ({@see postfixedAt}).
 */
const POSTFIX_NEXT: string[] = ['it', 'es', 'fr', 'pt', 'ro', 'id'];

/**
 * The definite articles a date phrase opens with in the languages that use
 * one: "Report la prossima settimana", "Llamar el lunes que viene". Like
 * `am`/`pm`, hard-coded: grammar words no table carries, and only ever taken
 * when the date right after them was.
 */
const DEFINITE_ARTICLES: Record<string, string[]> = {
    it: ['il', 'lo', 'la', 'i', 'gli', 'le'],
    es: ['el', 'la', 'los', 'las'],
    fr: ['le', 'la', 'les'],
    pt: ['o', 'a', 'os', 'as']
};

/** The units a length is counted in, and a reminder's offset too. */
const CLOCK_UNITS: Array<{ key: string; minutes: number }> = [
    { key: 'hour', minutes: 60 },
    { key: 'minute', minutes: 1 }
];

const OFFSET_UNITS: Array<{ key: string; minutes: number }> = CLOCK_UNITS.concat([
    { key: 'day', minutes: 1440 },
    { key: 'week', minutes: 10080 }
]);

/**
 * `!1` is the most urgent, matching Todoist's p1–p4 — which is what
 * anybody arriving here already has in their fingers. The values are
 * Task::PRIORITY_*; TaskRequest refuses anything else.
 *
 * ⚠️ AND `p1` SAYS THE SAME THING, because half the people arriving here
 * come from Todoist or TickTick and write it that way. It is the one token
 * with no sigil in front of it, which is why {@see priorityAt} insists on a
 * word boundary at both ends: `p1` is a priority, `chip1` and `p12` are
 * words.
 */
export const PRIORITIES: Record<string, string> = { '1': 'urgent', '2': 'high', '3': 'medium', '4': 'low' };

/** The letter `p1` is written with, lower-cased before it is compared. */
const PRIORITY_LETTER = 'p';

/**
 * How often a rule may repeat, at most.
 *
 * ⚠️ THE SAME CEILING RecurrenceRule::MAX_INTERVAL STATES, so the box
 * never composes a rule the server would silently clamp to something else.
 */
const MAX_REPEAT_INTERVAL = 365;

/**
 * Monday to Friday, ISO.
 *
 * ⚠️ "Every weekday" IS A WEEKLY RULE WEARING FIVE DAYS — there is no
 * weekday frequency in `task_recurrences` and there is not one here
 * either. See the warning in dev-docs/modules/tasks/lifecycle-attachments-fields.md.
 */
const WORKING_DAYS: number[] = [1, 2, 3, 4, 5];

/** Which vocabulary each sigil is looked up in. */
export const SIGILS: Record<string, string> = {
    '@': 'assignee',
    '#': 'label',
    '/': 'board',
    '>': 'section'
};

// ─────────────────────────────────────────────────────────── small pieces

/**
 * One `quick_add_words` entry as the list of spellings it stands for.
 *
 * The table is pipe-separated strings rather than arrays because
 * TasksTranslationsTest compares the three files' key sets — see the block's
 * own note in lang/en/app.php.
 *
 * @param words
 * @param key
 * @returns Lower-cased, longest first.
 */
export function spellings(words: Record<string, string> | undefined | null, key: string): string[] {
    const raw: string = words && typeof words[key] === 'string' ? words[key] : '';

    return raw.split('|')
        .map(function (word) { return word.trim().toLowerCase(); })
        .filter(function (word) { return word !== ''; })
        // ⚠️ LONGEST FIRST, ALWAYS. Spanish "esta noche" begins with
        // "esta" and Italian "fine settimana" ends with "settimana"; in
        // table order the shorter one wins and leaves a stray word behind.
        .sort(function (a, b) { return b.length - a.length; });
}

/**
 * Whether a character can be part of a word.
 *
 * Letters and digits in any script — so "domani." ends at the full stop and
 * "mercoledì" does not end at the accent.
 *
 * @param ch
 */
function isWordChar(ch: string | undefined): boolean {
    return ch !== undefined && ch !== '' && /[\p{L}\p{N}]/u.test(ch);
}

/**
 * Whether position `at` starts a word.
 *
 * @param text
 * @param at
 */
function startsWord(text: string, at: number): boolean {
    return at === 0 || !isWordChar(text.charAt(at - 1));
}

/**
 * The longest of `phrases` that sits at `at`, as a whole word.
 *
 * @param lower The whole string, lower-cased.
 * @param at
 * @param phrases Lower-cased, longest first.
 */
function phraseAt(lower: string, at: number, phrases: string[]): PhraseMatch | null {
    for (let i = 0; i < phrases.length; i++) {
        const phrase = phrases[i];
        const end = at + phrase.length;

        if (lower.slice(at, end) !== phrase) {
            continue;
        }

        // A phrase may not end in the middle of a longer word: "day" must
        // not match inside "daylight".
        if (isWordChar(lower.charAt(end))) {
            continue;
        }

        return { phrase: phrase, end: end };
    }

    return null;
}

/**
 * A local Date at midnight, built by hand.
 *
 * ⚠️ NEVER `new Date('2026-08-24')`. A bare Y-m-d is read as UTC MIDNIGHT
 * by the constructor, so east of Greenwich it lands on the previous local
 * day — the bug that walked every due date in this product one day earlier.
 *
 * @param from
 * @param addDays
 */
function midnight(from: Date, addDays?: number): Date {
    return new Date(from.getFullYear(), from.getMonth(), from.getDate() + (addDays || 0));
}

/**
 * A Date as `Y-m-d`.
 *
 * ⚠️ NOT toISOString(): it serialises local midnight as UTC, which east of
 * Greenwich is the day before. Same warning web/schedule/picker.ts carries.
 *
 * @param date
 */
export function ymd(date: Date): string {
    const month = String(date.getMonth() + 1);
    const day = String(date.getDate());

    return date.getFullYear()
        + '-' + (month.length === 1 ? '0' + month : month)
        + '-' + (day.length === 1 ? '0' + day : day);
}

/**
 * `H:i`, zero-padded.
 *
 * @param hour
 * @param minute
 */
function hhmm(hour: number, minute: number): string {
    const h = String(hour);
    const m = String(minute);

    return (h.length === 1 ? '0' + h : h) + ':' + (m.length === 1 ? '0' + m : m);
}

// ──────────────────────────────────────────────── names Intl knows for us

/**
 * Everything Intl tells us about one language, worked out once.
 *
 * ⚠️ MEMOISED, AND THAT IS NOT A MICRO-OPTIMISATION. parse() runs on every
 * keystroke to paint the highlight, and building these costs 38
 * toLocaleDateString() calls plus an Intl.DateTimeFormat construction —
 * around 2,300 Intl operations for a sixty-character sentence, on the one
 * control in this product whose whole promise is that it keeps up with
 * typing. None of it depends on the text, only on the language, and a page
 * has one language for its lifetime.
 *
 * Keyed by tag rather than held in one slot: the tests parse the same
 * sentence under en-GB, en-US, it and es in turn, and a single-slot cache
 * would rebuild on every one of them.
 */
let localeCache: Record<string, LocaleNames> = {};

/**
 * @param locale
 */
function namesFor(locale: string): LocaleNames {
    const key = String(locale || 'en');

    if (localeCache[key] === undefined) {
        localeCache[key] = {
            weekdays: weekdayNames(key),
            months: monthNames(key),
            dayFirst: dayFirst(key)
        };
    }

    return localeCache[key];
}

/**
 * Weekday names in the reader's language, long and short, index 0 = Sunday.
 *
 * ⚠️ An Intl that refuses the page's language tag must not take the whole
 * box down: the answer is then an empty table, and weekday names simply do
 * not parse. Every other form still does.
 *
 * @param locale
 * @returns Lower-cased, longest first.
 */
function weekdayNames(locale: string): WeekdayName[] {
    const names: WeekdayName[] = [];

    try {
        // 2024-09-01 was a Sunday. Any Sunday does; a fixed one keeps this
        // independent of when the tests run.
        for (let day = 0; day < 7; day++) {
            const date = new Date(2024, 8, 1 + day);

            ['long', 'short'].forEach(function (width) {
                const name = date.toLocaleDateString(locale, { weekday: width as 'long' | 'short' })
                    .toLowerCase()
                    // Italian and Spanish abbreviate with a full stop.
                    .replace(/\.$/, '');

                if (name !== '') {
                    names.push({ name: name, day: date.getDay() });
                }
            });
        }
    } catch (error) {
        return [];
    }

    return names.sort(function (a, b) { return b.name.length - a.name.length; });
}

/**
 * Month names in the reader's language, long and short, 1-based.
 *
 * @param locale
 * @returns Lower-cased, longest first.
 */
function monthNames(locale: string): MonthName[] {
    const names: MonthName[] = [];
    const seen: Record<string, boolean> = {};

    function push(name: string, month: number): void {
        if (seen[name] === undefined) {
            seen[name] = true;
            names.push({ name: name, month: month });
        }
    }

    try {
        for (let month = 0; month < 12; month++) {
            // The 15th: no month is short of one, so no rollover.
            const date = new Date(2024, month, 15);

            ['long', 'short'].forEach(function (width) {
                const name = date.toLocaleDateString(locale, { month: width as 'long' | 'short' })
                    .toLowerCase()
                    .replace(/\.$/, '');

                if (name !== '') {
                    push(name, month + 1);
                }

                // ⚠️ AND THE THREE-LETTER TRUNCATION OF THE LONG NAME, which
                // is what people actually type and is NOT always what Intl
                // calls the short form: en-GB abbreviates September to
                // "Sept", so "2 sep" — the commonest way anybody writes it —
                // matched nothing at all. Harmless to add, because a month
                // name is only ever read as a date with a day number beside
                // it: a bare "set" or "mar" stays a word in the title.
                if (width === 'long' && name.length > 3) {
                    push(name.slice(0, 3), month + 1);
                }
            });
        }
    } catch (error) {
        return [];
    }

    return names.sort(function (a, b) { return b.name.length - a.name.length; });
}

/**
 * Whether this language writes a date day-first.
 *
 * ⚠️ ASKED, NEVER ASSUMED. `2/9` is the ninth of February in the United
 * States and the second of September in Rome, and both readers are typing
 * what their own language means. Intl is the only thing that knows which.
 *
 * @param locale
 * @returns True for d/m, false for m/d.
 */
function dayFirst(locale: string): boolean {
    try {
        const parts = new Intl.DateTimeFormat(locale).formatToParts(new Date(2024, 8, 15));

        for (let i = 0; i < parts.length; i++) {
            if (parts[i].type === 'day') {
                return true;
            }

            if (parts[i].type === 'month') {
                return false;
            }
        }
    } catch (error) {
        // Most of the world, and what every locale this application ships
        // in actually does.
        return true;
    }

    return true;
}

// ────────────────────────────────────────────────────────────── the dates

/**
 * A date starting at `at`, or null.
 *
 * Tried longest-form first: the compound phrases ("next monday", "in 2
 * days") before the single words they contain, or "next" would match
 * "next week" as a bare weekday hunt that finds nothing.
 *
 * @param state
 * @param at
 */
function dateAt(state: ParseState, at: number): DateMatch | null {
    return relativeAt(state, at)
        || modifiedAt(state, at)
        || postfixedAt(state, at)
        || namedAt(state, at)
        || weekdayAt(state, at)
        || spelledAt(state, at)
        || numericAt(state, at);
}

/**
 * "in 2 days", "in a week", "tra 3 settimane".
 *
 * ⚠️ THE KEYWORD IS REQUIRED. A bare number is never a date — "Call 2
 * suppliers" must keep its 2.
 *
 * @param state
 * @param at
 */
function relativeAt(state: ParseState, at: number): DateMatch | null {
    const lead = phraseAt(state.lower, at, state.words['in']);

    if (!lead) {
        return null;
    }

    let cursor = skipSpace(state.lower, lead.end);

    if (cursor === lead.end) {
        return null;
    }

    let count: number | null = null;
    const digits = /^\d{1,3}/.exec(state.lower.slice(cursor));

    if (digits && !isWordChar(state.lower.charAt(cursor + digits[0].length))) {
        count = parseInt(digits[0], 10);
        cursor += digits[0].length;
    } else {
        // "in a week", where the count is a word rather than a digit.
        const article = phraseAt(state.lower, cursor, state.words.article);

        if (!article) {
            return null;
        }

        count = 1;
        cursor = article.end;
    }

    const afterCount = skipSpace(state.lower, cursor);

    if (afterCount === cursor) {
        return null;
    }

    const units: Array<{ key: string; days: number; months?: number; years?: number }> = [
        { key: 'day', days: 1 },
        { key: 'week', days: 7 },
        { key: 'month', days: 0, months: 1 },
        { key: 'year', days: 0, years: 1 }
    ];

    for (let i = 0; i < units.length; i++) {
        const unit = phraseAt(state.lower, afterCount, state.words[units[i].key]);

        if (!unit) {
            continue;
        }

        const date = midnight(state.now);

        if (units[i].months) {
            date.setMonth(date.getMonth() + count);
        } else if (units[i].years) {
            date.setFullYear(date.getFullYear() + count);
        } else {
            date.setDate(date.getDate() + count * units[i].days);
        }

        return { end: unit.end, date: date, time: null };
    }

    return null;
}

/**
 * "next monday", "this friday", "next week", "this weekend".
 *
 * @param state
 * @param at
 */
function modifiedAt(state: ParseState, at: number): DateMatch | null {
    const isNext = phraseAt(state.lower, at, state.words.next);
    const lead = isNext || phraseAt(state.lower, at, state.words['this']);

    if (!lead) {
        return null;
    }

    const cursor = skipSpace(state.lower, lead.end);

    if (cursor === lead.end) {
        return null;
    }

    const weekend = phraseAt(state.lower, cursor, state.words.weekend);

    if (weekend) {
        return { end: weekend.end, date: nextWeekday(state.now, WEEKEND_DAY), time: null };
    }

    const unit = weekOrMonthAt(state, cursor, Boolean(isNext));

    if (unit) {
        return unit;
    }

    if (!isNext) {
        return weekdayAt(state, cursor);
    }

    const named = weekdayNameAt(state, cursor);

    return named ? { end: named.end, date: inNextWeek(state, named.day), time: null } : null;
}

/**
 * The first day of the reader's current week.
 *
 * @param state
 */
function weekFirst(state: ParseState): Date {
    return midnight(state.now, -((state.now.getDay() - state.weekStart % 7 + 7) % 7));
}

/**
 * `day` inside NEXT week: "next monday" is the Monday of the week "next week"
 * names, as Todoist reads it — on a Wednesday that is five days away, never
 * twelve. The same answer whichever side `next` is written on.
 *
 * @param state
 * @param day 0 = Sunday.
 */
function inNextWeek(state: ParseState, day: number): Date {
    return midnight(weekFirst(state), 7 + (day - state.weekStart % 7 + 7) % 7);
}

/**
 * "week" or "month" at `at`, read as next week's first day or this one's last.
 *
 * ⚠️ NEXT WEEK STARTS ON THE READER'S FIRST DAY, not seven days from now: on a
 * Friday "next week" is three days away for a Monday reader and two for a
 * Sunday one. "This week" is the week's last day, the deadline the phrase
 * names; "this month" is likewise the month's last, "next month" its 1st.
 *
 * @param state
 * @param at
 * @param isNext
 */
function weekOrMonthAt(state: ParseState, at: number, isNext: boolean): DateMatch | null {
    const week = phraseAt(state.lower, at, state.words.week);

    if (week) {
        return { end: week.end, date: midnight(weekFirst(state), isNext ? 7 : 6), time: null };
    }

    const month = phraseAt(state.lower, at, state.words.month);

    if (month) {
        const date = isNext
            ? new Date(state.now.getFullYear(), state.now.getMonth() + 1, 1)
            : new Date(state.now.getFullYear(), state.now.getMonth() + 1, 0);

        return { end: month.end, date: date, time: null };
    }

    return null;
}

/**
 * "lunedì prossimo", "la semaine prochaine", "el mes que viene": `next` AFTER
 * the weekday, week, month or weekend it qualifies.
 *
 * ⚠️ ONLY `next`, NEVER `this`. A postfix "this" is not how any shipped
 * language says "this Friday", and in English it eats a word out of "call Bob
 * friday this is urgent". Without its `next` a bare "week" or "month" is a word
 * in the title, as before.
 *
 * ⚠️ AND OUTSIDE {@see POSTFIX_NEXT} ONLY WHERE NO WORD FOLLOWS IT. "Discuss
 * friday next steps" and "Plan the week next to Bob" are English sentences;
 * "Books monday next" at the end of one is the old British date.
 *
 * @param state
 * @param at
 */
function postfixedAt(state: ParseState, at: number): DateMatch | null {
    const weekday = weekdayNameAt(state, at);
    const weekend = weekday ? null : phraseAt(state.lower, at, state.words.weekend);
    const unit = weekday || weekend ? null : weekOrMonthAt(state, at, true);
    const end = weekday ? weekday.end : weekend ? weekend.end : unit ? unit.end : -1;

    if (end === -1) {
        return null;
    }

    const cursor = skipSpace(state.lower, end);
    const next = cursor === end ? null : phraseAt(state.lower, cursor, state.words.next);

    if (!next || (!state.postfixNext && /\p{L}/u.test(state.lower.charAt(skipSpace(state.lower, next.end))))) {
        return null;
    }

    if (weekday) {
        return { end: next.end, date: inNextWeek(state, weekday.day), time: null };
    }

    if (weekend) {
        return { end: next.end, date: nextWeekday(state.now, WEEKEND_DAY), time: null };
    }

    return { end: next.end, date: (unit as DateMatch).date, time: null };
}

/**
 * "today", "tomorrow", "yesterday", "tonight", "weekend".
 *
 * @param state
 * @param at
 */
function namedAt(state: ParseState, at: number): DateMatch | null {
    const named: Array<{ key: string; days: number; time: string | null }> = [
        // ⚠️ FIRST, because German "heute abend" and Portuguese "hoje à noite"
        // begin with the word for today, and read second they never match.
        // ⚠️ A DATE AND A TIME IN ONE WORD, and the time is only APPLIED if
        // nothing else set one — "tonight 21:00" means nine, not eight.
        { key: 'tonight', days: 0, time: hhmm(TONIGHT_HOUR, 0) },
        { key: 'today', days: 0, time: null },
        // Before `tomorrow`: German "übermorgen" is the only spelling that
        // could lose to it, and phraseAt()'s word boundary already stops that.
        { key: 'after_tomorrow', days: 2, time: null },
        { key: 'tomorrow', days: 1, time: null },
        { key: 'yesterday', days: -1, time: null }
    ];

    for (let i = 0; i < named.length; i++) {
        const hit = phraseAt(state.lower, at, state.words[named[i].key]);

        if (hit) {
            return { end: hit.end, date: midnight(state.now, named[i].days), time: named[i].time, pm: named[i].time !== null };
        }
    }

    const weekend = phraseAt(state.lower, at, state.words.weekend);

    if (weekend) {
        return { end: weekend.end, date: nextWeekday(state.now, WEEKEND_DAY), time: null };
    }

    const monthEnd = phraseAt(state.lower, at, state.words.end_of_month);

    if (monthEnd) {
        return { end: monthEnd.end, date: new Date(state.now.getFullYear(), state.now.getMonth() + 1, 0), time: null };
    }

    return null;
}

/**
 * A bare weekday name.
 *
 * ⚠️ TODAY COUNTS. "friday" said on a Friday means today — the day is
 * already here, and skipping to next week would be the parser deciding the
 * reader meant something they did not write. `next friday` is how the other
 * one is asked for ({@see inNextWeek}).
 *
 * @param state
 * @param at
 */
function weekdayAt(state: ParseState, at: number): DateMatch | null {
    const named = weekdayNameAt(state, at);

    if (!named) {
        return null;
    }

    return { end: named.end, date: nextWeekday(state.now, named.day), time: null };
}

/**
 * The weekday NAME at `at`, without deciding which week it means.
 *
 * ⚠️ SHARED WITH THE REPEAT RULE, which is the reason it is its own
 * function: "every monday" names a day of the week and means no particular
 * date, so it needs the name without {@see weekdayAt}'s answer about which
 * Monday. The table is longest-first, so "monday" wins over "mon".
 *
 * @param state
 * @param at
 * @returns `day` is 0 = Sunday, as Date says it — never ISO. {@see isoDay}
 *          is the one place that converts.
 */
function weekdayNameAt(state: ParseState, at: number): WeekdayNameMatch | null {
    for (let i = 0; i < state.weekdays.length; i++) {
        const hit = phraseAt(state.lower, at, [state.weekdays[i].name]);

        if (hit) {
            return { end: hit.end, day: state.weekdays[i].day };
        }
    }

    return null;
}

/**
 * A JavaScript weekday as the ISO number `task_recurrences.weekdays` holds.
 *
 * @param day 0 = Sunday.
 * @returns 1 = Monday … 7 = Sunday.
 */
function isoDay(day: number): number {
    return day === 0 ? 7 : day;
}

/**
 * The next date falling on `day`, today included.
 *
 * @param now
 * @param day 0 = Sunday.
 */
function nextWeekday(now: Date, day: number): Date {
    return midnight(now, (day - now.getDay() + 7) % 7);
}

/**
 * "2 sep", "sep 2", either with a year.
 *
 * @param state
 * @param at
 */
function spelledAt(state: ParseState, at: number): DateMatch | null {
    const digits = /^(\d{1,2})/.exec(state.lower.slice(at));

    if (digits) {
        const afterDay = skipSpace(state.lower, at + digits[1].length);
        const month = monthAt(state, afterDay);

        if (month) {
            return dayMonthYear(state, parseInt(digits[1], 10), month.month, month.end);
        }

        return null;
    }

    const leading = monthAt(state, at);

    if (!leading) {
        return null;
    }

    const afterMonth = skipSpace(state.lower, leading.end);
    const day = /^(\d{1,2})/.exec(state.lower.slice(afterMonth));

    if (!day || isWordChar(state.lower.charAt(afterMonth + day[1].length))) {
        return null;
    }

    return dayMonthYear(state, parseInt(day[1], 10), leading.month, afterMonth + day[1].length);
}

/**
 * A month name at `at`.
 *
 * @param state
 * @param at
 */
function monthAt(state: ParseState, at: number): MonthMatch | null {
    for (let i = 0; i < state.months.length; i++) {
        const hit = phraseAt(state.lower, at, [state.months[i].name]);

        if (hit) {
            return { end: hit.end, month: state.months[i].month };
        }
    }

    return null;
}

/**
 * A day and a month, with the year taken off the end if one is written.
 *
 * ⚠️ WITH NO YEAR IT IS THE NEXT ONE THAT HAS NOT PASSED. "2 sep" typed in
 * November means next September — a date in the past is a task that is
 * already overdue the moment it is written, which nobody means.
 *
 * @param state
 * @param day
 * @param month
 * @param end
 */
function dayMonthYear(state: ParseState, day: number, month: number, end: number): DateMatch | null {
    const cursor = skipSpace(state.lower, end);
    let year: number | null = null;
    const written = /^(\d{4})/.exec(state.lower.slice(cursor));

    if (written && !isWordChar(state.lower.charAt(cursor + 4))) {
        year = parseInt(written[1], 10);
        end = cursor + 4;
    }

    let date = realDate(year === null ? state.now.getFullYear() : year, month, day);

    if (!date) {
        return null;
    }

    if (year === null && date.getTime() < midnight(state.now).getTime()) {
        date = realDate(state.now.getFullYear() + 1, month, day);

        if (!date) {
            return null;
        }
    }

    return { end: end, date: date, time: null };
}

/**
 * `2/9`, `02/09/2026`, and ISO `2026-09-02`.
 *
 * ⚠️ SLASHES AND ISO ONLY, NEVER A FULL STOP. "10.30" is a time in this
 * box, and "spend 10.30" is money in most sentences; reading either as the
 * tenth of March would be the parser taking a word nobody offered it.
 *
 * @param state
 * @param at
 */
function numericAt(state: ParseState, at: number): DateMatch | null {
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(state.lower.slice(at));

    if (iso && !isWordChar(state.lower.charAt(at + iso[0].length))) {
        const isoDate = realDate(parseInt(iso[1], 10), parseInt(iso[2], 10), parseInt(iso[3], 10));

        return isoDate ? { end: at + iso[0].length, date: isoDate, time: null } : null;
    }

    const slashed = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(state.lower.slice(at));

    if (!slashed || isWordChar(state.lower.charAt(at + slashed[0].length))) {
        return null;
    }

    const first = parseInt(slashed[1], 10);
    const second = parseInt(slashed[2], 10);
    const day = state.dayFirst ? first : second;
    const month = state.dayFirst ? second : first;
    let year = state.now.getFullYear();

    if (slashed[3] !== undefined) {
        year = slashed[3].length === 2 ? 2000 + parseInt(slashed[3], 10) : parseInt(slashed[3], 10);
    }

    let date = realDate(year, month, day);

    if (!date) {
        return null;
    }

    if (slashed[3] === undefined && date.getTime() < midnight(state.now).getTime()) {
        date = realDate(year + 1, month, day);

        if (!date) {
            return null;
        }
    }

    return { end: at + slashed[0].length, date: date, time: null };
}

/**
 * A Date, or null when those three numbers are not a day on the calendar.
 *
 * ⚠️ ROUND-TRIPPED, because the Date constructor ROLLS OVER: month 13 and
 * day 45 both build some other date entirely, and "31/2" would silently
 * become the third of March.
 *
 * @param year
 * @param month 1-based.
 * @param day
 */
function realDate(year: number, month: number, day: number): Date | null {
    const date = new Date(year, month - 1, day);

    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
        return null;
    }

    return date;
}

// ────────────────────────────────────────────────────────────── the times

/**
 * A clock face starting at `at`, with nothing in front of it.
 *
 * The half of the time-reading that has no opinion about whether a number
 * on its own may be a clock — `timeAt` and `rangeFrom` each answer that for
 * themselves, and they answer it differently.
 *
 * @param state
 * @param at
 * @param allowBare Whether "10" with no minutes and no am/pm is
 *        allowed to be ten o'clock.
 */
function clockAt(state: ParseState, at: number, allowBare: boolean): ClockMatch | null {
    // 10:30 · 10.30 · 10:30pm · 10pm. The separator may be a full stop
    // ONLY with two digits behind it, so "10.5 hours" is not half past ten.
    // ⚠️ THE SPACE BELONGS TO THE MERIDIEM, not to the pattern. Written
    // `\s?(am|pm)?` the optional space is eaten whether or not an am/pm
    // follows, so "10:30 now" matched through the space and then failed the
    // word-boundary check on the "n" — a time in the middle of a sentence
    // silently stopped being one.
    const match = /^(\d{1,2})(?:[:.](\d{2}))?(?:\s?(am|pm))?/.exec(state.lower.slice(at));

    if (!match) {
        return null;
    }

    const hasMinutes = match[2] !== undefined;
    const meridiem = match[3];

    if (!hasMinutes && !meridiem && !allowBare) {
        return null;
    }

    const end = at + match[0].length;

    if (isWordChar(state.lower.charAt(end))) {
        return null;
    }

    let hour = parseInt(match[1], 10);
    const minute = hasMinutes ? parseInt(match[2], 10) : 0;

    if (meridiem) {
        if (hour < 1 || hour > 12) {
            return null;
        }

        hour = hour % 12 + (meridiem === 'pm' ? 12 : 0);
    }

    if (hour > 23 || minute > 59) {
        return null;
    }

    return { end: end, hour: hour, minute: minute, meridiem: Boolean(meridiem) };
}

/**
 * The second half of "10:30-11:00": where it ends, and how long that is.
 *
 * ⚠️ A BARE NUMBER *IS* A CLOCK HERE, and only here. "10:30-11" is somebody
 * who has already said they are talking about the clock, so the reason
 * `timeAt` refuses a lone number — "Call 3 suppliers" — has been answered
 * by the half in front of the dash.
 *
 * ⚠️ IT DOES NOT CROSS MIDNIGHT. "23:30-00:30" would have to be read as
 * either an hour or twenty-three and a half, and the commoner sentence by
 * far is a range typed backwards. So a range that does not go forwards is
 * not a range: the "23:30" stands, the "-00:30" stays in the task's name,
 * and the chip says which of the two happened before anybody presses Enter.
 *
 * @param state
 * @param from
 */
function rangeFrom(state: ParseState, from: ClockMatch): RangeMatch | RefusedRange | null {
    // Hyphen, en dash or em dash: a keyboard types the first and a phone
    // autocorrects it into one of the others.
    const dash = /^[ \t]*[-\u2013\u2014][ \t]*/.exec(state.lower.slice(from.end));

    if (!dash) {
        return null;
    }

    const to = clockAt(state, from.end + dash[0].length, true);

    if (!to) {
        return null;
    }

    let hour = to.hour;
    let minutes = (hour * 60 + to.minute) - (from.hour * 60 + from.minute);

    // ⚠️ "2pm-3" IS THREE IN THE AFTERNOON. Somebody who wrote the first
    // half on the twelve-hour clock is still on it after the dash, and did
    // not mean an hour that has already gone — so a range that runs
    // backwards is tried again twelve hours on. Only that case: without the
    // am/pm in front of the dash "10:30-9:30" is a range typed backwards,
    // and reading it as ten and a half hours is worse than refusing it.
    if (minutes < 0 && from.meridiem && !to.meridiem && hour < 12) {
        hour += 12;
        minutes += 12 * 60;
    }

    // ⚠️ REFUSED, NOT ABSENT. A dash and a second clock face is somebody
    // saying how long; the box cannot honour two minutes or two days, and
    // the text stays in the title where they can see it — but a caller must
    // be able to tell that from a sentence that said nothing about length.
    if (minutes < MIN_DURATION || minutes > MAX_DURATION) {
        return REFUSED_RANGE;
    }

    return { end: to.end, minutes: minutes, until: hhmm(hour, to.minute) };
}

/**
 * A clock time starting at `at`, with the preposition in front of it eaten
 * and the range behind it taken along.
 *
 * ⚠️ THE PREPOSITION GOES WITH IT. "at 10:30" leaving an "at" behind in the
 * task's name is the parser doing three quarters of a job.
 *
 * @param state
 * @param at
 */
function timeAt(state: ParseState, at: number): TimeMatch | null {
    const start = at;
    const lead = phraseAt(state.lower, at, state.words.at);

    if (lead) {
        let afterLead = skipSpace(state.lower, lead.end);

        if (afterLead === lead.end) {
            return null;
        }

        // Italian writes both: "alle ore 10".
        const again = phraseAt(state.lower, afterLead, state.words.at);

        if (again && skipSpace(state.lower, again.end) > again.end) {
            afterLead = skipSpace(state.lower, again.end);
        }

        at = afterLead;
    }

    // ⚠️ A BARE NUMBER IS NOT A TIME. "Call 3 suppliers" would otherwise be
    // due at three o'clock. It takes minutes, or am/pm, or the preposition
    // in front of it to be one.
    const from = clockAt(state, at, Boolean(lead));

    if (!from) {
        return null;
    }

    // ⚠️ `range` IS CAST PAST THE SENTINEL, NOT PAST WHAT IT HOLDS AT
    // RUNTIME. A `===` comparison against one frozen object cannot narrow a
    // union the way a discriminant property would, so TypeScript is told
    // the shape the very next lines already guarantee: once `refused` is
    // true, `range` is reassigned to `null` and REFUSED_RANGE never reaches
    // a read below.
    let range = rangeFrom(state, from) as RangeMatch | null;
    const refused = range as unknown === REFUSED_RANGE;

    if (refused) {
        range = null;
    }

    return {
        start: start,
        end: range ? range.end : from.end,
        time: hhmm(from.hour, from.minute),
        hour: from.hour,
        minute: from.minute,
        meridiem: from.meridiem,
        minutes: range ? range.minutes : null,
        until: range ? range.until : null,
        // ⚠️ SAID OUT LOUD so nothing downstream reads "no length" as "no
        // opinion about length" — see REFUSED_RANGE.
        refused: refused
    };
}

/**
 * "morning", "this afternoon", "por la mañana": a time of day with no clock.
 *
 * ⚠️ A TIME, NOT A DATE, so with no date beside it it means today — and a clock
 * typed beside it wins ("tomorrow morning 7:30" is half past seven). A leading
 * `this` or `at` goes with it, or "call mum this evening" keeps a stray "this".
 *
 * ⚠️ BARE, IT IS USUALLY A NOUN: "Morning standup", "Watch the evening news",
 * "Lunch at noon". So only a `free` one — led by `this`, or a phrase carrying
 * its own preposition ("por la mañana", "am Morgen") — is a time wherever it
 * stands; parse() takes any other only beside a date or a clock.
 *
 * @param state
 * @param at
 */
function daypartAt(state: ParseState, at: number): DaypartMatch | null {
    const self = phraseAt(state.lower, at, state.words['this']);
    const lead = self || phraseAt(state.lower, at, state.words.at);
    const from = lead && skipSpace(state.lower, lead.end) > lead.end ? skipSpace(state.lower, lead.end) : at;

    for (let i = 0; i < DAYPARTS.length; i++) {
        const hit = phraseAt(state.lower, from, state.words[DAYPARTS[i].key]);

        if (hit) {
            return { end: hit.end, time: hhmm(DAYPARTS[i].hour, 0), pm: DAYPARTS[i].pm, free: Boolean(self) || hit.phrase.indexOf(' ') !== -1 };
        }
    }

    return null;
}

/**
 * A length at `at`: "2 hours", "30 min", "an hour", "1h30", "2h", "45m".
 *
 * ⚠️ THE UNIT IS REQUIRED. "for 2 people" has a number and no unit, so it is
 * a sentence; the compact `h`/`m` forms are the only units no table spells,
 * because they read the same in every language that writes a clock.
 *
 * @param state
 * @param at
 * @param units Which of {@see OFFSET_UNITS} count here.
 */
function amountAt(state: ParseState, at: number, units: Array<{ key: string; minutes: number }>): AmountMatch | null {
    const compact = /^(\d{1,3})(?:h(\d{1,2})?m?|m)/.exec(state.lower.slice(at));

    if (compact && !isWordChar(state.lower.charAt(at + compact[0].length))) {
        const hours = compact[0].indexOf('h') !== -1;
        const minutes = hours
            ? parseInt(compact[1], 10) * 60 + (compact[2] ? parseInt(compact[2], 10) : 0)
            : parseInt(compact[1], 10);

        return { end: at + compact[0].length, minutes: minutes };
    }

    let count = 1;
    let cursor: number;
    const digits = /^\d{1,4}/.exec(state.lower.slice(at));

    if (digits && !/\d/.test(state.lower.charAt(at + digits[0].length))) {
        count = parseInt(digits[0], 10);
        cursor = skipSpace(state.lower, at + digits[0].length);
    } else {
        const article = phraseAt(state.lower, at, state.words.article);

        if (!article || skipSpace(state.lower, article.end) === article.end) {
            return null;
        }

        cursor = skipSpace(state.lower, article.end);
    }

    for (let i = 0; i < units.length; i++) {
        const unit = phraseAt(state.lower, cursor, state.words[units[i].key]);

        if (unit) {
            return { end: unit.end, minutes: count * units[i].minutes };
        }
    }

    return null;
}

/**
 * `lead` and a space at `at`, then a length in `units`: "for 2h", "in 30 min".
 *
 * @param state
 * @param at
 * @param lead A word table key.
 * @param units
 */
function ledAmountAt(state: ParseState, at: number, lead: string, units: Array<{ key: string; minutes: number }>): AmountMatch | null {
    const word = phraseAt(state.lower, at, state.words[lead]);

    if (!word) {
        return null;
    }

    const cursor = skipSpace(state.lower, word.end);

    return cursor === word.end ? null : amountAt(state, cursor, units);
}

/**
 * "for 2 hours", "per 30 minuti", "for 1h30": how long, as `dueDuration`.
 *
 * ⚠️ AN AMOUNT AND A UNIT MUST FOLLOW. "Buy flowers for mum" and "for 2
 * people" are sentences, and a length the server would refuse (under 5
 * minutes, over a day — {@see MIN_DURATION}) stays in the title as well.
 *
 * @param state
 * @param at
 */
function durationAt(state: ParseState, at: number): AmountMatch | null {
    const amount = ledAmountAt(state, at, 'for', CLOCK_UNITS);

    return amount && amount.minutes >= MIN_DURATION && amount.minutes <= MAX_DURATION ? amount : null;
}

/**
 * "in 2 hours", "tra 30 minuti": a moment from now, as a date AND a time.
 *
 * ⚠️ ROUNDED TO FIVE MINUTES, so "in 2 hours" said at 9:32 is 11:30 rather
 * than a clock face nobody would write. It may land on tomorrow.
 *
 * ⚠️ READ BEFORE THE CLOCKS. Italian `ore` is both an hour ("tra 2 ore") and
 * the word in front of a clock ("ore 10"); claimed here first, "tra 2 ore"
 * never reaches timeAt(), and "ore 10" has no `tra` to be read here.
 *
 * @param state
 * @param at
 */
function soonAt(state: ParseState, at: number): DateMatch | null {
    const amount = ledAmountAt(state, at, 'in', CLOCK_UNITS);

    if (!amount) {
        return null;
    }

    const step = 5 * 60 * 1000;
    const when = new Date(Math.round((state.now.getTime() + amount.minutes * 60 * 1000) / step) * step);

    return { end: amount.end, date: midnight(when), time: hhmm(when.getHours(), when.getMinutes()) };
}

/**
 * "remind 9:00", "remind me at 9", "remind 1 hour before", "ricordami 1 giorno prima".
 *
 * ⚠️ AN OFFSET IS KEPT ONLY WHEN IT IS ONE OF {@see REMINDER_OFFSETS}; parse()
 * also drops it when the sentence names no due date, because an offset on an
 * undated task is stored and never rings. Either way the words stay in the
 * title, where the reader can see nothing was set.
 *
 * ⚠️ A CLOCK NEEDS MINUTES, AM/PM OR `at`, as timeAt() asks: "remind 2 people"
 * is a sentence.
 *
 * @param state
 * @param at
 */
function remindAt(state: ParseState, at: number): RemindMatch | null {
    const lead = phraseAt(state.lower, at, state.words.remind);
    const cursor = lead ? skipSpace(state.lower, lead.end) : -1;

    if (!lead || cursor === lead.end) {
        return null;
    }

    const amount = amountAt(state, cursor, OFFSET_UNITS);

    if (amount) {
        const afterAmount = skipSpace(state.lower, amount.end);
        const before = afterAmount === amount.end ? null : phraseAt(state.lower, afterAmount, state.words.before);

        if (!before || REMINDER_OFFSETS.indexOf(amount.minutes) === -1) {
            return null;
        }

        return { end: before.end, offset: amount.minutes, time: null };
    }

    const word = phraseAt(state.lower, cursor, state.words.at);
    const face = word ? skipSpace(state.lower, word.end) : cursor;

    if (word && face === word.end) {
        return null;
    }

    const clock = clockAt(state, face, Boolean(word));

    return clock ? { end: clock.end, offset: null, time: hhmm(clock.hour, clock.minute) } : null;
}

// ────────────────────────────────────────────────────────────────── links

/**
 * A web address starting at `at`, if one does.
 *
 * ⚠️ THIS EXISTS SO THE GRAMMAR DOES NOT EAT A URL. An address is a
 * sentence full of this box's sigils: `https://example.org/reports#q3!1` is
 * a `/reports` that could name a space, a `#q3` that could name a label and
 * a `!1` that reads as a priority. The word-boundary rule catches some of
 * them and is not a plan — a token that resolves takes its text OUT of the
 * title, so the failure is a link quietly losing its path, which is worse
 * than a link nobody parsed at all.
 *
 * So an address is an ATOM: found before everything else, and every
 * position inside it closed to every other rule.
 *
 * ⚠️ IT IS NOT A MARK. Marks are cut out of the title, and the address is
 * the one token here that BELONGS in it — the reader typed it and expects
 * to see it. This only ever blocks.
 *
 * ⚠️ A SCHEME, OR `www.`, AND NOTHING ELSE. Accepting a bare `host.tld/x`
 * would turn `and/or`, `24/7` and `he/she` into addresses, and this is a
 * box people write ordinary sentences in.
 *
 * @param state
 * @param at
 */
function urlAt(state: ParseState, at: number): UrlMatch | null {
    const match = /^(https?:\/\/|www\.)[^\s<>"'`]+/i.exec(state.text.slice(at));

    if (!match) {
        return null;
    }

    const end = at + trimmedLength(match[0]);

    // `https://` on its own is somebody who has not finished typing.
    if (end - at <= match[1].length) {
        return null;
    }

    return { start: at, end: end, url: state.text.slice(at, end) };
}

/**
 * A matched address with the sentence's own punctuation handed back.
 *
 * "See https://example.org/report." ends in a full stop that belongs to the
 * sentence, and a closing bracket belongs to the address only if the
 * address opened one.
 *
 * @param raw
 * @returns How much of `raw` is the address.
 */
function trimmedLength(raw: string): number {
    let length = raw.length;

    while (length > 0) {
        const ch = raw.charAt(length - 1);

        if ('.,;:!?'.indexOf(ch) !== -1) {
            length--;

            continue;
        }

        if ((ch === ')' || ch === ']') && !balanced(raw.slice(0, length), ch)) {
            length--;

            continue;
        }

        break;
    }

    return length;
}

/**
 * Whether a closing bracket at the end of `text` has an opener inside it.
 *
 * @param text
 * @param closer
 */
function balanced(text: string, closer: string): boolean {
    const opener = closer === ')' ? '(' : '[';

    return (text.split(opener).length - 1) >= (text.split(closer).length - 1);
}

// ──────────────────────────────────────────────────────── how often it repeats

/**
 * A repeat rule starting at `at`, or null.
 *
 * "every week", "every 2 weeks", "every monday", "every monday and
 * thursday", "every weekday" — one rule, in the shape `task_recurrences`
 * stores and RecurrenceRequest validates.
 *
 * ⚠️ THE KEYWORD IS REQUIRED, and a bare "weekly" is NOT a rule. It was
 * one, and it took the first word out of the commonest task titles this
 * product has: "Weekly report" was filed as "report", "Monthly newsletter
 * to donors" as "newsletter to donors", "Send the daily digest" as "Send
 * the digest". A matched token is CUT FROM THE TITLE — the same reasoning
 * `in` states about a bare number: the keyword is what tells an instruction
 * from a sentence.
 *
 * ⚠️ STILL TRUE EVEN NOW THAT A MATCH CAN BE REJECTED. `web/chrome/
 * quickAddStore.ts` wires a click on a `repeat` mark to `parse()`'s own
 * `rejected` list now (see this file's `keyFor()`) — `web/quickAdd/box.ts`
 * did, until round 4b-ii (2026-09-18) deleted it — so "Weekly report"
 * misread as a rule is no
 * longer recoverable ONLY by rewording — the reader could click "Weekly"
 * back into the title. That is a real change to the argument's PREMISE, and
 * it does not change the CONCLUSION: a click only helps the reader who
 * notices the highlight before pressing Enter, and quick add is built for
 * typing a sentence and submitting it in one motion, not for proofreading a
 * mirror underneath the words. The keyword requirement is what stops the
 * false match from ever being drawn for the overwhelmingly common case —
 * "Weekly report" is a title, not an instruction, for nearly everybody who
 * types it — and a control that fixes a mistake AFTER it is made is not a
 * substitute for not making the mistake in the overwhelming case to begin
 * with. So the refusal stands: `repeatAt()`'s matching is unchanged by the
 * reject gesture existing, on purpose, and this paragraph is the record of
 * that decision rather than a stale claim quietly left behind by it.
 *
 * ⚠️ THE RULE IS READ BEFORE THE DATE, in parse(). "every monday" has a
 * weekday inside it, and the date rules would otherwise take that weekday
 * as the due date and leave "every" behind in the task's name.
 *
 * ⚠️ IT SAYS NOTHING ABOUT THE MODE. `after_completion` against
 * `on_schedule` is the one thing a sentence cannot express without a
 * grammar for it, and the two behave very differently — so the wire carries
 * no mode and TaskRecurrenceService::set() applies its own default. The
 * drawer's repeat menu is where the other one is chosen.
 *
 * @param state
 * @param at
 */
function repeatAt(state: ParseState, at: number): RepeatMatch | null {
    const lead = phraseAt(state.lower, at, state.words.every);

    if (!lead) {
        return null;
    }

    let cursor = skipSpace(state.lower, lead.end);

    // "every" with nothing after it is a word in a sentence, not a rule.
    if (cursor === lead.end) {
        return null;
    }

    let interval = 1;
    const digits = /^\d{1,3}/.exec(state.lower.slice(cursor));
    let counted = false;

    if (digits && !isWordChar(state.lower.charAt(cursor + digits[0].length))) {
        interval = parseInt(digits[0], 10);

        const afterDigits = skipSpace(state.lower, cursor + digits[0].length);

        // "every 2" and then the sentence — a count with nothing to count.
        if (afterDigits === cursor + digits[0].length) {
            return null;
        }

        cursor = afterDigits;
        counted = true;
    }

    // ⚠️ ZERO IS NOT A RULE and 400 is not one either. Out of range reads
    // as nobody having asked for a repeat rather than as a clamped one:
    // the box would otherwise say "every day" over a sentence that said
    // "every 0 days".
    if (interval < 1 || interval > MAX_REPEAT_INTERVAL) {
        return null;
    }

    // ⚠️ A COUNT IS FOLLOWED BY A UNIT, NOT A DAY: Romanian `luni` is both
    // Monday and "months", and "la fiecare 2 luni" is every two months. With no
    // count the weekday wins, so "fiecare luni" stays every Monday.
    const days = counted && unitAt(state, cursor) ? null : weekdayListAt(state, cursor);

    if (days) {
        return repeatRule(days.end, 'weekly', interval, days.days, state.now);
    }

    // ⚠️ BEFORE THE UNITS, NOT AFTER THEM. The Italian for "weekdays" is
    // "giorni feriali", which STARTS with a spelling of `day` — and
    // phraseAt() is happy to end a match at the space, so `day` tried first
    // reads it as a daily rule and leaves "feriali" in the title.
    const working = phraseAt(state.lower, cursor, state.words.weekday);

    if (working) {
        return repeatRule(working.end, 'weekly', interval, WORKING_DAYS, state.now);
    }

    const unit = unitAt(state, cursor);

    return unit ? repeatRule(unit.end, unit.frequency, interval, [], state.now) : null;
}

/**
 * "day", "weeks", "mese" at `at`, as the frequency a rule repeats at.
 *
 * @param state
 * @param at
 */
function unitAt(state: ParseState, at: number): { end: number; frequency: string } | null {
    const units: Array<{ key: string; frequency: string }> = [
        { key: 'day', frequency: 'daily' },
        { key: 'week', frequency: 'weekly' },
        { key: 'month', frequency: 'monthly' },
        { key: 'year', frequency: 'yearly' }
    ];

    for (let i = 0; i < units.length; i++) {
        const unit = phraseAt(state.lower, at, state.words[units[i].key]);

        if (unit) {
            return { end: unit.end, frequency: units[i].frequency };
        }
    }

    return null;
}

/**
 * The weekdays a rule names: "monday", "monday and thursday", "mon, thu".
 *
 * ⚠️ A JOINER IS REQUIRED BETWEEN NAMES. "every monday tuesday" is not a
 * two-day rule — it is a rule and then a word — because two names running
 * into each other with nothing between them is far likelier to be a title
 * than an instruction.
 *
 * ⚠️ AND `end` ONLY EVER MOVES ONTO A NAME. A trailing "and" with nothing
 * after it, or a comma at the end of the sentence, stays in the title where
 * it was typed.
 *
 * @param state
 * @param at
 * @returns ISO days, ascending.
 */
function weekdayListAt(state: ParseState, at: number): WeekdayListMatch | null {
    const first = weekdayNameAt(state, at);

    if (!first) {
        return null;
    }

    const days = [isoDay(first.day)];
    let end = first.end;

    for (;;) {
        let cursor = skipSpace(state.lower, end);

        if (state.lower.charAt(cursor) === ',') {
            cursor = skipSpace(state.lower, cursor + 1);
        } else {
            const joiner = phraseAt(state.lower, cursor, state.words.and);

            if (!joiner) {
                break;
            }

            const afterJoiner = skipSpace(state.lower, joiner.end);

            if (afterJoiner === joiner.end) {
                break;
            }

            cursor = afterJoiner;
        }

        const more = weekdayNameAt(state, cursor);

        if (!more) {
            break;
        }

        const iso = isoDay(more.day);

        if (days.indexOf(iso) === -1) {
            days.push(iso);
        }

        end = more.end;
    }

    return {
        end: end,
        days: days.sort(function (a, b) { return a - b; })
    };
}

/**
 * One rule, and the day it first falls on where it names any.
 *
 * ⚠️ ONLY A RULE THAT NAMES ITS DAYS CARRIES A DATE. "every monday" said on
 * a Wednesday means next Monday and a reader would be surprised to find the
 * task undated; "every week" names no day at all, and inventing today for
 * it would be the box choosing a deadline nobody typed. The date is
 * APPLIED only where the sentence set none — parse() states that.
 *
 * @param end
 * @param frequency
 * @param interval
 * @param weekdays ISO.
 * @param now
 */
function repeatRule(end: number, frequency: string, interval: number, weekdays: number[], now: Date): RepeatMatch {
    return {
        end: end,
        rule: { frequency: frequency, interval: interval, weekdays: weekdays },
        date: weekdays.length > 0 ? firstWeekday(now, weekdays) : null
    };
}

/**
 * The soonest of `weekdays` from now, today included.
 *
 * Today counts for the same reason a bare weekday's does — see the warning
 * on {@see weekdayAt}.
 *
 * ⚠️ `null` ONLY WHEN `weekdays` IS EMPTY, which never happens in practice —
 * {@see repeatRule} only calls this when `weekdays.length > 0`. The return
 * type says so honestly rather than casting it away: TypeScript's own
 * narrowing of `soonest` does not follow the reassignment inside the
 * `forEach` callback below back out to this function's own flow (a `let`
 * closed over by a nested function isn't re-widened by it), so from the
 * checker's seat `soonest` is still exactly the `null` it was initialised
 * to by the time it is read here — asserting it to `Date` at that point is
 * asserting away a `null` TypeScript can see and this function cannot rule
 * out from its own local reasoning. Its one caller already expects
 * `Date | null` on this field (`RepeatMatch.date`), so nothing downstream
 * needed to change.
 *
 * @param now
 * @param weekdays ISO.
 */
function firstWeekday(now: Date, weekdays: number[]): Date | null {
    let soonest: Date | null = null;

    weekdays.forEach(function (iso) {
        const found = nextWeekday(now, iso === 7 ? 0 : iso);

        if (soonest === null || found.getTime() < soonest.getTime()) {
            soonest = found;
        }
    });

    return soonest;
}

// ───────────────────────────────────────────────────────────── the sigils

/**
 * A `@`, `#`, `/`, `>` or `!` token starting at `at`.
 *
 * ⚠️ THE NAME MAY HAVE SPACES IN IT, which is why this matches against the
 * space's own vocabulary rather than against `\S+`: "/Redefine Food" is one
 * space, and a picker that could only name single-word spaces would be a
 * picker most spaces are invisible to.
 *
 * ⚠️ AND IT TAKES THE LONGEST MATCH. With spaces called "Ops" and "Ops
 * 2026", "/Ops 2026" must not resolve to "Ops" and leave "2026" in the
 * title.
 *
 * @param state
 * @param at
 */
function sigilAt(state: ParseState, at: number): SigilToken | null {
    const sigil = state.text.charAt(at);

    // ⚠️ `p` IS NOT A SIGIL AND IS HANDLED HERE ANYWAY, because a priority
    // is what it can be and a letter is all it is otherwise: priorityAt()
    // answers null for every `p` that is the start of a word, and a word is
    // exactly what SIGILS would have made of it too.
    if (sigil === '!' || sigil.toLowerCase() === PRIORITY_LETTER) {
        return priorityAt(state, at);
    }

    if (!SIGILS[sigil]) {
        return null;
    }

    const kind = SIGILS[sigil];
    const body = at + 1;

    if (!isWordChar(state.text.charAt(body)) && state.text.charAt(body) !== '_') {
        return null;
    }

    const entry = state.entries[kind];
    let best: { end: number; item: VocabRow } | null = null;

    for (let i = 0; i < entry.length; i++) {
        const hit = phraseAt(state.lower, body, [entry[i].match]);

        if (hit && (best === null || hit.end > best.end)) {
            best = { end: hit.end, item: entry[i].item };
        }
    }

    if (best) {
        return { kind: kind, start: at, end: best.end, value: best.item, query: null };
    }

    // ⚠️ NOTHING MATCHED, AND ONLY `#` SURVIVES THAT. A label is the one
    // vocabulary the box may add to, so `#invented` is a real instruction
    // — everything else is a name that has to already exist. An unresolved
    // `@nobody` or `/NotASpace` therefore produces NO MARK at all, which is
    // what keeps its text in the task's name: a token that set nothing and
    // was cut from the title anyway is a sentence quietly losing a word.
    //
    // The menu still opens on it — pendingAt() finds the sigil under the
    // caret without needing a mark — so this costs nothing while typing.
    if (kind !== 'label') {
        return null;
    }

    const word = /^[^\s]+/.exec(state.text.slice(body));

    if (!word) {
        return null;
    }

    return {
        kind: 'new-label',
        start: at,
        end: body + word[0].length,
        value: null,
        query: word[0]
    };
}

/**
 * `!1` through `!4`, or `p1` through `p4`.
 *
 * ⚠️ THE LETTER FORM HAS NO SIGIL IN FRONT OF IT, which is the whole reason
 * both ends are checked. The caller only asks at the start of a word, so
 * "chip1" is safe from the left; the character AFTER the digit is what
 * keeps "p12" and "p1x" out — and a `p` followed by anything else is not a
 * priority at all, which leaves it in the title where it was typed.
 *
 * @param state
 * @param at
 */
function priorityAt(state: ParseState, at: number): SigilToken | null {
    const digit = state.text.charAt(at + 1);

    if (!PRIORITIES[digit] || isWordChar(state.text.charAt(at + 2))) {
        return null;
    }

    return { kind: 'priority', start: at, end: at + 2, value: PRIORITIES[digit], query: null };
}

/**
 * One vocabulary list as things to match against, longest name first.
 *
 * ⚠️ ONE FIELD PER CALL, and a vocabulary that answers to two spellings is
 * two calls concatenated — see the `assignee` entry in parse(). Rows are
 * matched independently, so the same item appearing twice under different
 * text costs nothing but the second entry.
 *
 * @param items
 * @param field Which property is typed.
 */
function entriesOf(items: VocabRow[] | undefined, field: string): VocabEntry[] {
    return (items || [])
        .filter(function (item) { return item && typeof item[field] === 'string' && item[field] !== ''; })
        .map(function (item) { return { match: String(item[field]).toLowerCase(), item: item }; })
        .sort(function (a, b) { return b.match.length - a.match.length; });
}

// ────────────────────────────────────────────────────────────────── glue

/**
 * Past any run of spaces.
 *
 * @param text
 * @param at
 */
function skipSpace(text: string, at: number): number {
    while (text.charAt(at) === ' ' || text.charAt(at) === '\t') {
        at++;
    }

    return at;
}

/**
 * What identifies one match for the life of a draft.
 *
 * ⚠️ THE POSITION IS PART OF IT, so a rejection does NOT survive an edit
 * that moves the token — type a word in front of a rejected "tomorrow" and
 * it comes back. That is the cheap end of a trade whose expensive end is a
 * full document model, it is one click to undo again, and it is written
 * down here rather than discovered.
 *
 * @param start
 * @param text
 */
export function keyFor(start: number, text: string): string {
    return start + ':' + String(text).toLowerCase();
}

/**
 * Whether `at` falls inside a range already taken by another match.
 *
 * @param marks
 * @param at
 */
function taken(marks: Spanned[], at: number): boolean {
    return marks.some(function (mark) { return at >= mark.start && at < mark.end; });
}

/**
 * The sentence with every match cut out of it.
 *
 * @param text
 * @param marks
 */
function titleFrom(text: string, marks: Spanned[]): string {
    let kept = '';
    const ordered = marks.slice().sort(function (a, b) { return a.start - b.start; });
    let cursor = 0;

    ordered.forEach(function (mark) {
        kept += text.slice(cursor, mark.start);
        // A space in place of what was cut, or "buy milk tomorrow now" ends
        // up as "buy milknow" when two matches sat side by side.
        kept += ' ';
        cursor = mark.end;
    });

    kept += text.slice(cursor);

    return kept.replace(/\s+/g, ' ').trim();
}

/**
 * Read a task out of a sentence.
 *
 * @param text What is in the box.
 * @param context
 */
export function parse(text: string, context?: ParseContext): ParseResult {
    const options = context || {};
    const source = typeof text === 'string' ? text : '';
    // ⚠️ CAST BACK TO `VocabRow[]` HERE, ONCE. `Vocabulary`'s own fields are
    // `unknown[]` on the public boundary (see its docblock); every read
    // below is the dynamic, field-named kind `entriesOf()` already does on
    // an item of unknown shape, so this states that contract rather than
    // widening `entriesOf()`'s own parameter and pushing the same cast to
    // its four call sites instead of one.
    const vocabulary = (options.vocabulary || {}) as {
        boards?: VocabRow[];
        sections?: VocabRow[];
        labels?: VocabRow[];
        admins?: VocabRow[];
    };
    const rejected = options.rejected || [];

    const names = namesFor(options.locale || 'en');
    const language = String(options.locale || 'en').toLowerCase().split('-')[0];

    const state: ParseState = {
        text: source,
        lower: source.toLowerCase(),
        now: options.now ? new Date(options.now.getTime()) : new Date(),
        words: {},
        weekdays: names.weekdays,
        months: names.months,
        dayFirst: names.dayFirst,
        weekStart: options.weekStart !== undefined && options.weekStart >= 1 && options.weekStart <= 7 ? options.weekStart : 1,
        postfixNext: POSTFIX_NEXT.indexOf(language) !== -1,
        articles: DEFINITE_ARTICLES[language] || [],
        entries: {
            // ⚠️ A PERSON ANSWERS TO TWO SPELLINGS, and is the only one of
            // the four that does. `@mario` is the handle a mention is
            // written with everywhere else in this product; `@Mario Rossi`
            // is what somebody types who is reading the name off a screen
            // — and before both were here, that second sentence matched the
            // handle at its first word, stopped at the space, and left
            // "Rossi" in the task's title.
            //
            // ⚠️ THE HANDLES COME FIRST, WHICH IS THE TIE-BREAK. sigilAt()
            // keeps the FIRST of two equally long matches, so where one
            // admin's handle is another's display name — `@Mario` against
            // the handle `mario` and the name "Mario" — the handle wins.
            // It is the unique one: nothing stops two admins sharing a
            // full name, while `admins.username` is what they log in with.
            assignee: entriesOf(vocabulary.admins, 'username')
                .concat(entriesOf(vocabulary.admins, 'name')),
            label: entriesOf(vocabulary.labels, 'name'),
            board: entriesOf(vocabulary.boards, 'name'),
            section: entriesOf(vocabulary.sections, 'name')
        }
    };

    ['today', 'tomorrow', 'yesterday', 'tonight', 'weekend', 'next', 'this',
        'in', 'article', 'day', 'week', 'month', 'year', 'at',
        'every', 'weekday', 'and', 'after_tomorrow', 'hour', 'minute', 'for',
        'morning', 'noon', 'afternoon', 'evening', 'end_of_month', 'remind', 'before'].forEach(function (key) {
        state.words[key] = spellings(options.words, key);
    });

    const marks: Mark[] = [];
    const found = {
        assignee: null as unknown, board: null as unknown, section: null as unknown, priority: null as string | null,
        labels: [] as unknown[], newLabels: [] as string[], date: null as string | null, time: null as string | null, impliedTime: null as string | null,
        duration: null as number | null, until: null as string | null, refusedRange: false, repeat: null as Repeat | null, repeatDate: null as Date | null,
        clock: null as TimeMatch | null, daypart: null as DaypartMatch | null, pm: false, remind: null as RemindMatch | null, remindMark: null as Mark | null
    };

    /**
     * Spans the reader kept as text: closed to every rule, as a mark is, so
     * "#tomorrow" kept stays "#tomorrow" rather than handing "tomorrow" to the
     * date loop.
     */
    const kept: Spanned[] = [];

    function accept(mark: Mark): boolean {
        if (rejected.indexOf(mark.key) !== -1) {
            kept.push(mark);

            return false;
        }

        marks.push(mark);

        return true;
    }

    // ── addresses first of all, and they are GUARDS rather than marks:
    // every position inside one is closed to every other rule, and the text
    // stays in the title because that is where a link belongs.
    const links: UrlMatch[] = [];

    for (let u = 0; u < source.length; u++) {
        if (!startsWord(source, u)) {
            continue;
        }

        const link = urlAt(state, u);

        if (!link) {
            continue;
        }

        links.push(link);
        u = link.end - 1;
    }

    /**
     * Whether a position is spoken for — by a match already made, or by an
     * address, which is never a match and always spoken for.
     *
     * @param at
     */
    function blocked(at: number): boolean {
        return taken(marks, at) || taken(kept, at) || taken(links, at);
    }

    /**
     * Whether a date read at or before `from` runs to `end` or past it — "ce
     * soir" and "heute abend" are tonight, not "this evening" and "abend".
     *
     * @param from
     * @param end
     */
    function dateCovers(from: number, end: number): boolean {
        for (let q = 0; q <= from; q++) {
            if (startsWord(source, q) && !blocked(q)) {
                const date = dateAt(state, q);

                if (date && date.end >= end) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Where a date phrase starts once a definite article right in front of it
     * is counted in: "Report la prossima settimana" files "Report".
     *
     * @param at
     */
    function withArticle(at: number): number {
        const before = state.lower.slice(0, at).replace(/[ \t]+$/, '');
        const word = /[\p{L}]+$/u.exec(before);

        if (before.length === at || !word || state.articles.indexOf(word[0]) === -1) {
            return at;
        }

        const start = before.length - word[0].length;

        return blocked(start) ? at : start;
    }

    /**
     * Take a time of day as the sentence's.
     *
     * @param start
     * @param daypart
     */
    function takeDaypart(start: number, daypart: DaypartMatch): void {
        const daypartMark: Mark = {
            kind: 'time',
            start: start,
            end: daypart.end,
            value: daypart.time,
            key: keyFor(start, source.slice(start, daypart.end))
        };

        if (accept(daypartMark)) {
            found.daypart = daypart;
            found.pm = found.pm || daypart.pm;
        }
    }

    // ── the sigils first: they are unambiguous, and they take their text
    // out of the running before a date or a time can be read out of a
    // space called "Q3 2026".
    for (let i = 0; i < source.length; i++) {
        if (!startsWord(source, i) || blocked(i)) {
            continue;
        }

        const token = sigilAt(state, i);

        if (!token) {
            continue;
        }

        token.key = keyFor(token.start, source.slice(token.start, token.end));

        if (!accept(token as Mark)) {
            i = token.end - 1;

            continue;
        }

        if (token.kind === 'label') {
            found.labels.push(token.value);
        } else if (token.kind === 'new-label') {
            found.newLabels.push(token.query as string);
        } else if (token.kind === 'priority') {
            // ⚠️ LAST ONE WINS on the single-valued tokens, because that is
            // what correcting yourself looks like: "!3 … !1" is somebody
            // changing their mind, not two priorities.
            found.priority = token.value as string;
        } else {
            (found as unknown as Record<string, unknown>)[token.kind] = token.value;
        }

        i = token.end - 1;
    }

    // ── the repeat rule, BEFORE the time and the date. "every monday" has
    // a weekday in it and "every 2 weeks" has a number: read later, the
    // date rules take the weekday as a due date and leave "every" in the
    // task's name, which is a sentence quietly losing a word.
    for (let r = 0; r < source.length && found.repeat === null; r++) {
        if (!startsWord(source, r) || blocked(r)) {
            continue;
        }

        const repeat = repeatAt(state, r);

        if (!repeat || blocked(repeat.end - 1)) {
            continue;
        }

        const repeatMark: Mark = {
            kind: 'repeat',
            start: r,
            end: repeat.end,
            value: repeat.rule,
            key: keyFor(r, source.slice(r, repeat.end))
        };

        if (accept(repeatMark)) {
            found.repeat = repeat.rule;
            found.repeatDate = repeat.date;
        }

        // Past it either way, for the reason the time loop states below.
        r = repeat.end - 1;
    }

    // ── a reminder, before the clocks: "remind 9:00" is the reminder's
    // clock, not the task's.
    for (let m = 0; m < source.length && found.remind === null; m++) {
        if (!startsWord(source, m) || blocked(m)) {
            continue;
        }

        const remind = remindAt(state, m);

        if (!remind || blocked(remind.end - 1)) {
            continue;
        }

        const remindMark: Mark = {
            kind: 'reminder',
            start: m,
            end: remind.end,
            value: remind.offset !== null ? remind.offset : remind.time,
            key: keyFor(m, source.slice(m, remind.end))
        };

        if (accept(remindMark)) {
            found.remind = remind;
            found.remindMark = remindMark;
        }

        m = remind.end - 1;
    }

    // ── "for 2 hours" and "in 2 hours", before the clocks too: both count
    // in a unit Italian also writes in front of a clock (see soonAt()).
    for (let l = 0; l < source.length && found.duration === null; l++) {
        if (!startsWord(source, l) || blocked(l)) {
            continue;
        }

        const length = durationAt(state, l);

        if (!length || blocked(length.end - 1)) {
            continue;
        }

        const lengthMark: Mark = {
            kind: 'duration',
            start: l,
            end: length.end,
            value: length.minutes,
            key: keyFor(l, source.slice(l, length.end))
        };

        if (accept(lengthMark)) {
            found.duration = length.minutes;
        }

        l = length.end - 1;
    }

    for (let n = 0; n < source.length && found.date === null; n++) {
        if (!startsWord(source, n) || blocked(n)) {
            continue;
        }

        const soon = soonAt(state, n);

        if (!soon || blocked(soon.end - 1)) {
            continue;
        }

        const soonMark: Mark = {
            kind: 'date',
            start: n,
            end: soon.end,
            value: ymd(soon.date),
            key: keyFor(n, source.slice(n, soon.end))
        };

        if (accept(soonMark)) {
            found.date = ymd(soon.date);
            found.impliedTime = soon.time;
        }

        n = soon.end - 1;
    }

    // ── the time, before the date: "10:30" must be claimed as a clock
    // before "10/30" can be tried as a calendar.
    for (let t = 0; t < source.length && found.time === null; t++) {
        if (!startsWord(source, t) || blocked(t)) {
            continue;
        }

        const time = timeAt(state, t);

        if (!time || blocked(time.end - 1)) {
            continue;
        }

        const timeMark: Mark = {
            kind: 'time',
            start: time.start,
            end: time.end,
            value: time.time,
            key: keyFor(time.start, source.slice(time.start, time.end))
        };

        if (accept(timeMark)) {
            found.time = time.time;
            found.clock = time;
            // A range's length wins over a "for 2 hours" read above.
            found.duration = time.minutes !== null ? time.minutes : found.duration;
            found.until = time.until;
            found.refusedRange = time.refused === true;
        }

        // ⚠️ PAST IT EITHER WAY, and the `else` is the reason this is not
        // written inside the `if`. A refused "10:30-11:00" re-read from the
        // middle settles on 11:00 — the box answering a click that meant
        // "no time" with a different time. A later one in the same sentence
        // is still reached: only the refused span is stepped over.
        t = time.end - 1;
    }

    // ── a time of day, before the date: Spanish "por la mañana" holds the
    // word for tomorrow, and read by the date rules first "correr por la
    // mañana" would be due tomorrow. A bare one waits in `loose` until the
    // date is known: it counts only right beside a date or a clock.
    const loose: Array<{ start: number; daypart: DaypartMatch }> = [];

    for (let p = 0; p < source.length && found.daypart === null; p++) {
        if (!startsWord(source, p) || blocked(p)) {
            continue;
        }

        const daypart = daypartAt(state, p);

        if (!daypart || blocked(daypart.end - 1) || dateCovers(p, daypart.end)) {
            continue;
        }

        if (daypart.free) {
            takeDaypart(p, daypart);
        } else {
            loose.push({ start: p, daypart: daypart });
        }

        p = daypart.end - 1;
    }

    // ── and the date.
    for (let d = 0; d < source.length && found.date === null; d++) {
        if (!startsWord(source, d) || blocked(d)) {
            continue;
        }

        const date = dateAt(state, d);

        if (!date || blocked(date.end - 1)) {
            continue;
        }

        const from = withArticle(d);
        const dateMark: Mark = {
            kind: 'date',
            start: from,
            end: date.end,
            value: ymd(date.date),
            key: keyFor(from, source.slice(from, date.end))
        };

        if (accept(dateMark)) {
            found.date = ymd(date.date);
            found.impliedTime = date.time;
            found.pm = found.pm || date.pm === true;
        }

        d = date.end - 1;
    }

    // ── and a bare time of day, now that the dates are known: "tomorrow
    // morning", "evening at 7", "at noon tomorrow".
    for (let o = 0; o < loose.length && found.daypart === null; o++) {
        const start = loose[o].start;
        const end = loose[o].daypart.end;
        const beside = marks.some(function (mark) {
            return (mark.kind === 'date' || mark.kind === 'time')
                && (skipSpace(state.lower, mark.end) === start || skipSpace(state.lower, end) === mark.start);
        });

        if (beside && !blocked(start) && !blocked(end - 1)) {
            takeDaypart(start, loose[o].daypart);
        }
    }

    // ⚠️ A RULE THAT NAMES ITS DAYS ALSO NAMES A DATE, and it is applied
    // BEFORE the bare-time rule below — "every monday at 10" is ten
    // o'clock on Monday, and letting the time claim today first would make
    // it ten o'clock this afternoon on a task that repeats on Mondays.
    // Only where the sentence set no date of its own: "tomorrow every
    // monday" is somebody starting the series tomorrow.
    //
    // ⚠️ AND IT IS REPORTED AS IMPLIED, because it is the one fact in this
    // answer that NO MARK COVERS. Every other date has a span in the
    // sentence, which is what the highlight paints and what a picker
    // replaces; this one is derived from the rule's span. A control that
    // could not tell the two apart offered to clear a date it could not
    // reach — and cleared the reader's TIME on the way past.
    const implied = found.date === null && found.repeatDate !== null;

    if (implied) {
        found.date = ymd(found.repeatDate as Date);
    }

    // A time of day stands in for a clock nobody typed.
    if (found.time === null && found.daypart !== null) {
        found.time = found.daypart.time;
    }

    // ⚠️ "AFTERNOON AT 3" IS 15:00. Beside a time of day past noon (or
    // "tonight") a clock with no am/pm under twelve is on the afternoon
    // side, and so is the end of its range.
    if (found.clock !== null && found.pm && !found.clock.meridiem && found.clock.hour >= 1 && found.clock.hour < 12) {
        found.time = hhmm(found.clock.hour + 12, found.clock.minute);

        if (found.until !== null && parseInt(found.until, 10) < 12) {
            found.until = hhmm(parseInt(found.until, 10) + 12, parseInt(found.until.slice(3), 10));
        }
    }

    // ⚠️ A BARE TIME MEANS TODAY, even when today's ten-thirty has gone.
    // That is what every box like this does, the chip says which day before
    // anybody presses Enter, and rolling silently to tomorrow would be a
    // decision the reader can neither see nor undo.
    if (found.time !== null && found.date === null) {
        found.date = ymd(midnight(state.now));
    }

    // "tonight" carries eight o'clock, and yields to a time that was typed.
    if (found.impliedTime !== null && found.time === null) {
        found.time = found.impliedTime;
    }

    // ⚠️ AN OFFSET NEEDS A DUE DATE TO COUNT BACK FROM, and the server stores
    // one without and never rings it — so with none its words go back into
    // the title. A clock rings on the due day, or at its next occurrence:
    // "remind 9:00" typed at 10 rings tomorrow, never at an instant gone.
    let reminder: Reminder | null = null;

    if (found.remind !== null && found.remind.offset !== null) {
        if (found.date === null) {
            marks.splice(marks.indexOf(found.remindMark as Mark), 1);
        } else {
            reminder = { offset: found.remind.offset };
        }
    } else if (found.remind !== null) {
        const time = found.remind.time as string;
        const gone = time <= hhmm(state.now.getHours(), state.now.getMinutes());

        reminder = { date: found.date !== null ? found.date : ymd(midnight(state.now, gone ? 1 : 0)), time: time };
    }

    return {
        title: titleFrom(source, marks),
        dueDate: found.date,
        dueTime: found.time,
        // ⚠️ ONLY FROM A RANGE OR A TYPED "for 2 hours". "tonight" carries
        // an hour but says nothing about how long, and a length nobody typed
        // is a length nobody meant.
        dueDuration: found.duration,
        dueTimeEnd: found.until,
        // ⚠️ TRUE WHERE THE SENTENCE ASKED FOR A LENGTH THIS BOX WILL NOT
        // HONOUR — "10:30-10:32", or a range longer than a day. `dueTime`
        // is set and `dueDuration` is not, exactly as for a bare time, and
        // the two must not be confused: one reader said nothing about how
        // long, the other said something and was refused. See REFUSED_RANGE.
        dueRangeRefused: found.refusedRange,
        priority: found.priority,
        // ⚠️ THE SHAPE THE WIRE CARRIES, bar one conversion: `weekdays` is
        // an array here and a CSV STRING on the wire, because that is what
        // `task_recurrences` holds and what RecurrenceRequest's regex
        // validates. `ui/app/quickAdd/quickAddCalc.ts`'s `payloadFor()` joins
        // it now (`:249`) — `web/quickAdd/box.ts` did, until round 4b-ii
        // (2026-09-18) deleted it. See the warning in
        // dev-docs/modules/tasks/lifecycle-attachments-fields.md.
        repeat: found.repeat,
        // ⚠️ TRUE WHEN `dueDate` HAS NO SPAN IN THE SENTENCE — it came out
        // of the repeat rule rather than out of a date somebody typed. The
        // box's controls key off this: see the day panel's clear button.
        dueDateImplied: implied,
        assignee: found.assignee,
        board: found.board,
        section: found.section,
        labels: found.labels,
        newLabels: found.newLabels,
        reminder: reminder,
        marks: marks.slice().sort(function (a, b) { return a.start - b.start; }),
        pending: pendingAt(marks, source, options.caret, links)
    };
}

/**
 * The sigil token the caret is in, which is what opens the menu.
 *
 * ⚠️ IT DOES NOT CHANGE WHAT WAS PARSED. A `#urgent` with the caret still
 * at the end of it is a resolved label AND an open menu — the commonest
 * moment there is, since typing a token and pressing Enter is one gesture.
 * Treating the token under the caret as unresolved would make the chips
 * flicker off every time somebody finished typing one.
 *
 * ⚠️ AND IT DOES NOT OPEN INSIDE AN ADDRESS. A caret resting in
 * `https://example.org/reports` is a reader editing a link, not somebody
 * asking which space is called "reports" — and the menu appearing there
 * would offer to replace a piece of the URL with a space name.
 *
 * @param marks
 * @param text
 * @param caret
 * @param links Addresses, which are guards rather than marks.
 */
function pendingAt(marks: Mark[], text: string, caret: number | null | undefined, links: UrlMatch[]): Pending | null {
    if (typeof caret !== 'number') {
        return null;
    }

    if (taken(links || [], caret) || taken(links || [], caret - 1)) {
        return null;
    }

    for (let i = 0; i < marks.length; i++) {
        const mark = marks[i];

        if (mark.kind === 'date' || mark.kind === 'time' || mark.kind === 'duration' || mark.kind === 'reminder') {
            continue;
        }

        if (caret < mark.start || caret > mark.end) {
            continue;
        }

        return {
            start: mark.start,
            end: mark.end,
            sigil: text.charAt(mark.start),
            query: text.slice(mark.start + 1, mark.end)
        };
    }

    // ⚠️ AND THE UNRESOLVED ONES, which carry no mark. Walk back to the
    // nearest sigil that starts a word: that covers "#" alone, a half-typed
    // "@mar", and — because the query may contain spaces — "/Redefine F"
    // on the way to a space whose name is two words.
    for (let back = caret - 1; back >= 0; back--) {
        const ch = text.charAt(back);

        if (taken(links || [], back)) {
            // ⚠️ AN ADDRESS ENDS THE SEARCH, exactly as a resolved token
            // does below. The `//` of `https://` starts a word, so without
            // this the menu opens for the whole rest of the sentence and
            // asks the space list about "example.org/Ops and then some".
            return null;
        }

        if (!SIGILS[ch] || !startsWord(text, back)) {
            continue;
        }

        // ⚠️ A RESOLVED TOKEN ENDS THE SEARCH. Without this the menu stays
        // open for the whole rest of the sentence: "/Ops and then some
        // words" would go on asking the space list about "Ops and then
        // some words" long after /Ops was settled.
        for (let m = 0; m < marks.length; m++) {
            if (marks[m].start === back) {
                return null;
            }
        }

        return { start: back, end: caret, sigil: ch, query: text.slice(back + 1, caret) };
    }

    return null;
}

/**
 * Exposed for the tests, which are the only caller that ever needs the
 * table rebuilt: a page's language does not change under it.
 */
export function forgetLocales(): void {
    localeCache = {};
}


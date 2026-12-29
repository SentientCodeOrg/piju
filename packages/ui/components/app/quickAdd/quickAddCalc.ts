/**
 * Quick add: the pure calculation half, with no DOM anywhere in it.
 *
 * ⚠️ THIS WAS A COPY, NOT A MOVE, OF `resources/js/web/quickAdd/box.ts` — FOR
 * EXACTLY ONE COMMIT. Lines 1-1563: its interfaces, now in the sibling
 * `quickAddSpec.ts`, and its exported pure functions, copied here, while
 * `box.ts` stayed completely untouched — not edited, not made to import this
 * module, nothing removed from it. Round 4b-ii (2026-09-18) deleted `box.ts`
 * outright, so this file is now the ONLY copy of the arithmetic — a move,
 * with hindsight, that needed one extra commit to finish.
 *
 * ⚠️ THE REASON WAS MECHANICAL, NOT TASTE. Four suites under `tests/js/`
 * used to read `box.ts` with `readFileSync` and evaluate it through `new
 * Function` (`tests/js/tasks-quick-add-calendar.test.mjs`,
 * `tasks-quick-add-payload.test.mjs`, `tasks-menu.test.mjs`,
 * `tasks-created-live.test.mjs`). That harness blanks a value `import` the
 * same width it blanks a type, so had `box.ts` imported a helper from here,
 * the first call into it would have been a `ReferenceError` that nothing
 * surfaced until a test finally drove it. The duplication was deliberate and
 * lived for exactly one commit — round 4b-ii is the later commit that
 * deleted `box.ts`, once every one of those four suites had a replacement
 * that no longer reads source text as a script (they read this file, or
 * `web/chrome/quickAddStore.ts`, directly now).
 *
 * ⚠️ TWO THINGS DID NOT COME ACROSS.
 *
 * `typeIntoNote` and its helper `browserTypes` touch a real
 * `HTMLTextAreaElement` (`selectionStart`, `setSelectionRange`,
 * `document.execCommand`, `dispatchEvent`). Tier A forbids the DOM outright,
 * so both stayed in `box.ts` until round 4b-ii (2026-09-18) deleted it, and
 * live in `web/chrome/quickAddStore.ts` now — the Tier B web container that
 * replaced it — the description field's keydown handler is the caller of
 * `listContinuation()` below and of these together, and only the DOM half
 * can own a textarea.
 *
 * The `const t = typeof PijuT === 'function' ? PijuT : …` shim and the
 * `PijuT` global it read did not come across either — `box.ts` carried both
 * until round 4b-ii (2026-09-18) deleted the file. Tier A takes its words as
 * props, never a translator — see `durationLabel()` below for where that
 * shim's one caller landed.
 *
 * ⚠️ A THIRD THING NEEDED A SMALLER CHANGE FOR THE SAME REASON: `box.ts`'s
 * `defaultSentence()` read `win.TASKS_QUICK_WORDS` — a second global,
 * published by the same layout script that published `PijuT`, and no more
 * reachable from Tier A than the translator was. It is threaded through as a
 * parameter instead; see that function's own docblock.
 *
 * ⚠️ `box.ts`'s OWN `hhmm()` DID NOT CLAMP TO 1439, UNLIKE THIS FILE'S
 * SIBLING `resources/js/ui/app/mine/agendaCalc.ts`. Copied verbatim below,
 * bug and all — the two files disagreeing was `box.ts`'s own doing (its
 * docblock pinned `hhmm` to `TasksAgenda.hhmm` by a shared test, not to this
 * repo's newer `agendaCalc.ts`), and fixing it here would have been a
 * behaviour change riding along with a mechanical copy. `box.ts` is gone as
 * of round 4b-ii (2026-09-18); THIS file's `hhmm()` still does not clamp,
 * and fixing it now would be exactly the same behaviour change, just later.
 */

import { monthGrid as coreMonthGrid } from '@piju/core/when/calendar';

import type {
  Board,
  Cell,
  Defaults,
  Dropped,
  Group,
  Held,
  Option,
  Parsed,
  Payload,
  Person,
  Section
} from './quickAddSpec';

// ────────────────────────────────────────────────────────────── constants

/**
 * The picker value that means the reader's own space.
 *
 * ⚠️ NOT AN ID. Its endpoint takes none — the space is resolved from the
 * signed-in admin, because an id in the payload would let anybody post work
 * into somebody else's personal space by guessing a number. The space may
 * also not exist yet, in which case there is no id to carry.
 */
export const PERSONAL = 'personal';

/**
 * Whether a board id names a "My tasks" board — the default
 * workspace's is PERSONAL itself, every other workspace's is
 * `personal:<tenant id>`. Both post to the personal endpoint.
 */
export function isPersonalId(boardId: string | number | null | undefined): boolean {
  return typeof boardId === 'string' && boardId.indexOf(PERSONAL) === 0;
}

/** Minutes in a day, which is where the time row stops. */
const DAY_MINUTES = 1440;

/** How far apart the clock faces on offer are. */
const TIME_STEP = 30;

/**
 * What "tonight" means.
 *
 * ⚠️ SIX, AND THE TWIN OF TasksSchedulePicker.EVENING — pinned to it by the
 * calendar test. Two pickers in one product disagreeing about what tonight
 * is would be two different tasks from the same press.
 */
export const EVENING = '18:00';

/**
 * The lengths the duration row offers.
 *
 * ⚠️ NOT EVERY HALF HOUR TO MIDNIGHT. This is a composer, and the answer is
 * almost always one of these — a list of forty-eight is a list to search.
 */
export const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240];

/**
 * The four ranks, urgent first, with the digit each is typed as.
 *
 * ⚠️ URGENT FIRST, which is PriorityBucket::ORDER's reading order and the
 * order the right-click menu's own rows take — a priority list is opened to
 * raise something. ⚠️ AND THE SAME GLYPHS web/menu/row.ts gives them, because
 * the two lists rank the same task and a reader meets both.
 *
 * `value` doubles as the translation key's suffix (`priority_urgent`) and
 * as the attribute the stylesheet colours the glyph by.
 *
 * ⚠️ EXPORTED, AND web/menu/row.ts READS IT rather than keeping a second copy.
 * The two lists rank the same task and a reader meets both — the right-click
 * menu over a card and this panel over the sentence that made it — so an
 * icon changed in one and not the other is two answers to one question.
 * That file reads it AT RENDER TIME, which is a click and therefore long
 * after both scripts have run; this one is in the product's layout and that
 * one in the view below it, so the order is fixed either way.
 */
export const RANKS = [
  { digit: '1', value: 'urgent', icon: 'fa-bolt' },
  { digit: '2', value: 'high', icon: 'fa-angles-up' },
  { digit: '3', value: 'medium', icon: 'fa-equals' },
  { digit: '4', value: 'low', icon: 'fa-angle-down' }
];

// ─────────────────────────────────────────────────── what the two halves say

/**
 * The payload for one create.
 *
 * ⚠️ ABSENT RATHER THAN NULL, key by key. The service reads an absent key
 * as "nothing said" and a null as an instruction — `parent_task_id: null`
 * is what the reparent endpoint reads as "promote to top level" — so a
 * composer that sends every key with nothing in it is making claims it does
 * not mean. task-create.js says the same thing about its two.
 *
 * @param parsed What quickAdd/parse.ts found.
 * @param token This attempt's idempotency key.
 * @param link An address pasted in and resolved to a page name.
 * @param defaults What this reader's new tasks start out as.
 * @param note The brief, as typed in the second field.
 */
export function payloadFor(
  parsed: Parsed,
  token: string | null,
  link?: Held | null,
  defaults?: Defaults | null,
  note?: string | null
): Payload {
  const payload: Payload = { title: parsed.title };

  // ⚠️ THE BRIEF IS NOT PARSED AND NOT TRIMMED OF ANYTHING BUT ITS EDGES.
  // Every sigil in this box belongs to the TITLE's grammar; a description
  // that quietly ate a word beginning with `#` would be a rule that
  // exists nowhere else the description is written — not the drawer, not
  // the API, not the mail that quotes it. Absent when empty, like every
  // other key here: an empty string is a claim that the task has a brief
  // and it says nothing.
  if (typeof note === 'string' && note.trim() !== '') {
    payload.description = note.trim();
  }

  // ⚠️ THE ADDRESS GOES IN ITS OWN COLUMN, not the name and not the
  // prose. `tasks.title` is printed escaped on cards, on rows, in the
  // drawer's heading, in search, in the bell, on a calendar chip and in
  // two emails, so an address could never live there — and the
  // description is somebody's writing, which storing a fact about the
  // task has no business editing.
  if (link && link.url) {
    payload.source_url = link.url;
  }

  if (parsed.dueDate) {
    payload.due_date = parsed.dueDate;
  }

  if (parsed.dueTime) {
    payload.due_time = parsed.dueTime;
  }

  // ⚠️ A LENGTH, NOT AN END. The column is `duration_minutes` and the
  // sentence said "10:30-11:00", so the arithmetic is done once, in the
  // parser, rather than by the server reading a second clock face.
  //
  // ⚠️ AND THE READER'S DEFAULT LENGTH IS SPENT HERE, where a time was
  // TYPED rather than picked — picking one writes the range into the
  // sentence, where it can be read and deleted, and there is no token for
  // a bare length to write beside a time somebody is still typing. It is
  // spent ONLY beside a time: a default length never puts a clock on a
  // task, so work filed under a day stays filed under a day.
  //
  // ⚠️ AND A REFUSED RANGE IS NOT A SILENCE. "10:30-10:32" is somebody
  // saying how long and being told no — the text stays in the title where
  // they can see it — so answering it with somebody's default half hour
  // would be the box overruling the one thing they DID say about length.
  if (parsed.dueDuration) {
    payload.duration_minutes = parsed.dueDuration;
  } else if (payload.due_time && !parsed.dueRangeRefused) {
    const seeded = fittingLength(payload.due_time, defaultLength(defaults));

    if (seeded > 0) {
      payload.duration_minutes = seeded;
    }
  }

  if (parsed.priority) {
    payload.priority = parsed.priority;
  }

  // ⚠️ THE DAYS TRAVEL AS A CSV STRING, never as the array the parser
  // hands back: `task_recurrences.weekdays` holds '1,4' and
  // TaskRequest validates that expression. Sent only when the rule names
  // any — the empty string is refused, so "no days chosen" has to be an
  // absent key rather than a blank one.
  if (parsed.repeat) {
    payload.repeat = {
      frequency: parsed.repeat.frequency,
      interval: Number(parsed.repeat.interval) || 1
    };

    if (parsed.repeat.weekdays.length > 0) {
      payload.repeat.weekdays = parsed.repeat.weekdays.join(',');
    }
  }

  if (parsed.assignee) {
    payload.assigned_to = Number(parsed.assignee.id);
  }

  if (parsed.section) {
    payload.section_id = Number(parsed.section.id);
  }

  if (parsed.labels.length > 0) {
    payload.label_ids = parsed.labels.map(function (label) { return Number(label.id); });
  }

  if (parsed.newLabels.length > 0) {
    payload.new_labels = parsed.newLabels.slice();
  }

  // ⚠️ A WALL CLOCK BECOMES AN INSTANT HERE, the way `ReminderCell`'s
  // `instantOf()` builds one: the day and face on this device's clock.
  if (parsed.reminder) {
    const reminder = parsed.reminder;

    if ('offset' in reminder) {
      payload.reminders = [{ offset: reminder.offset }];
    } else {
      const [y, m, d] = reminder.date.split('-').map(Number);
      const [h, i] = reminder.time.split(':').map(Number);

      payload.reminders = [{ at: new Date(y, m - 1, d, h, i).toISOString() }];
    }
  }

  if (typeof token === 'string' && token !== '') {
    payload.client_token = token;
  }

  return payload;
}

/**
 * What a change of space took away.
 *
 * ⚠️ THE COMPARISON IS BETWEEN TWO PARSES of the same sentence — the one
 * made against the old space's vocabulary and the one made against the
 * new — rather than a list of rules about what survives. The parser is
 * already the authority on what resolves; this only reports the difference,
 * so the two can never disagree.
 *
 * ⚠️ A LABEL THAT STOPS RESOLVING IS STILL REPORTED, even though the text
 * then reads as one to create. "urgent is not a label on that space" and a
 * chip that now says NEW are the same fact from two directions, and the
 * reader should meet it before the task is made rather than after.
 *
 * @param before Parsed against the old space.
 * @param after Parsed against the new one.
 */
export function revalidate(before: Parsed, after: Parsed): Dropped[] {
  const dropped: Dropped[] = [];

  if (before.assignee && !after.assignee) {
    dropped.push({ kind: 'assignee', name: before.assignee.name });
  }

  if (before.section && !after.section) {
    dropped.push({ kind: 'section', name: before.section.name });
  }

  before.labels.forEach(function (label) {
    const kept = after.labels.some(function (other) { return Number(other.id) === Number(label.id); });

    if (!kept) {
      dropped.push({ kind: 'label', name: label.name });
    }
  });

  return dropped;
}

/**
 * What a chosen menu row writes into the sentence, after its sigil.
 *
 * ⚠️ THE HANDLE FOR A PERSON, THE NAME FOR EVERYTHING ELSE, and the
 * asymmetry is the vocabulary's, not this function's: labels, boards and
 * sections are matched by `name`, while an assignee is matched by
 * `username` — see the `entries` block in quickAdd/parse.ts and the reason
 * SpaceController::assignableAdmins() gives for sending the handle at all
 * ("a picker offering full names would insert text that notifies nobody").
 *
 * ⚠️ WRITING THE DISPLAY NAME WAS WORSE THAN NOT RESOLVING. `@Mario Rossi`
 * matches the username `mario` at its first word and stops at the space, so
 * the row inserted a person AND left "Rossi" in the task's title — and
 * where one person's first name is another's handle, `@Mario Bianchi`
 * assigned Mario Rossi with nothing on screen to say so.
 *
 * @param option One of optionsFor()'s rows.
 */
export function tokenFor(option: Option): string {
  // `username` belongs to a `Person`, and the `kind` is what says the item is
  // one — the same narrowing the vocabulary itself makes when it matches.
  const person = option.item as Person | null;

  if (option.kind === 'assignee' && person && person.username) {
    return String(person.username);
  }

  return String(option.name);
}

/**
 * Whether a section taken from a ROW still stands.
 *
 * ⚠️ THIS EXISTS BECAUSE A NAME IS NOT AN IDENTITY. Nothing enforces unique
 * section names within a space: TaskSpaceService::createSection() has no
 * uniqueness check where createLabel() beside it does, and "duplicate this
 * section" into the same space takes a free-text name — so a pair is one
 * feature away, not a hypothetical. The sentence can only carry a name, so
 * `>Doing` resolves to whichever of the two the parser's longest-match loop
 * reaches first. The reader who pressed the SECOND row chose a section, not
 * a spelling, and without this the task lands in the first one.
 *
 * ⚠️ TWO CONDITIONS, AND BOTH ARE ABOUT THE PICK GOING STALE. The name must
 * still be the one in the sentence — it can be typed away or changed to
 * another section's — and the board must still offer it, which is what
 * makes a change of space drop a pick made on the space before without
 * anywhere else having to remember to say so.
 *
 * @param resolved What the name matched — `parsed.section`.
 * @param picked The section a row put there, or null.
 * @param sections What the board offers.
 * @returns The pick while it stands, null once it does not.
 */
export function sectionPick(
  resolved: Section | null,
  picked: Section | null,
  sections: Section[] | null | undefined
): Section | null {
  if (!picked || resolved === null || String(resolved.name) !== String(picked.name)) {
    return null;
  }

  const offered = (sections || []).some(function (section) {
    return Number(section.id) === Number(picked.id);
  });

  return offered ? picked : null;
}

/**
 * Which space a draft is filing into.
 *
 * ⚠️ THE PAGE'S SPACE ONLY IF IT IS ONE THIS READER MAY WRITE IN. A space
 * page can be open to somebody who may only read it, and defaulting to a
 * destination whose create answers 403 is a box that fails on Enter rather
 * than one that says where it is going.
 *
 * @param chosen What `/space` named, or null.
 * @param pageBoardId window.TASKS_SPACE_ID.
 * @param boards The writable list, personal included.
 */
export function destinationFor(
  chosen: Board | null,
  pageBoardId: string | number | null | undefined,
  boards: Board[]
): Board | null {
  if (chosen) {
    return chosen;
  }

  const onPage = boards.filter(function (board) {
    return pageBoardId !== null
      && pageBoardId !== undefined
      && String(board.id) === String(pageBoardId);
  });

  if (onPage.length > 0) {
    return onPage[0];
  }

  const personal = boards.filter(function (board) { return board.id === PERSONAL; });

  return personal.length > 0 ? personal[0] : null;
}

/**
 * What the destination pill reads: the board name, and the workspace
 * when the reader is in more than one.
 */
export function destinationName(destination: { name: string; workspace?: string | null } | null): string | null {
  if (!destination) {
    return null;
  }

  return destination.workspace
    ? destination.name + ' · ' + destination.workspace
    : destination.name;
}

// ──────────────────────────────────────────────── the pickers' arithmetic

/**
 * A date as `YYYY-MM-DD`, in the reader's own timezone.
 *
 * ⚠️ NOT `toISOString()`. That converts to UTC first, so anywhere east of
 * Greenwich a day picked in the evening is written down as the day before —
 * the one class of bug a date picker must not have.
 */
export function ymd(date: Date): string {
  const month = date.getMonth() + 1;
  const day = date.getDate();

  return date.getFullYear()
    + '-' + (month < 10 ? '0' : '') + month
    + '-' + (day < 10 ? '0' : '') + day;
}

/**
 * A date whole days away from this one.
 */
export function shift(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/**
 * A month as the six weeks a calendar draws it in.
 *
 * ⚠️ THE SAME CONTRACT AS TasksSchedulePicker.monthGrid, and pinned against
 * it by tests/js/tasks-quick-add-calendar.test.mjs. Two implementations
 * because that file is loaded by five views and this box is on all
 * seventeen — Notes and Files have quick add and no drawer, so depending on
 * the drawer's script here would be a picker that works on most pages. The
 * product already takes this trade for DueLabel, which is a PHP class and a
 * JavaScript file pinned to each other for the same reason.
 *
 * ⚠️ ALWAYS 42 CELLS, MONDAY FIRST, and `month` is 1-12. Six rows always,
 * so stepping through the year does not change the panel's height and move
 * the buttons out from under the pointer doing the stepping.
 *
 * ⚠️ `@piju/core/when/calendar`'s NOW, NOT A SECOND IMPLEMENTATION —
 * dev-docs/2026-09-25-week-start-and-time-format.md §3/§8. A thin wrapper
 * rather than a bare `export … from` re-export: `tests/js/tasks-*.test.mjs`
 * evaluate this file's source through `new Function`, which cannot run
 * either an `import` OR an `export … from` statement, and only the former
 * is one `browserScript()` blanks. One counted guard exemption (plan §8)
 * rather than a broken harness in three test files.
 *
 * @param month 1-12.
 * @param todayYmd Injected by the tests.
 * @param firstDay The ISO weekday (1|6|7) the grid starts on — plan D6.
 *   Defaults to Monday, which reproduces every existing caller's output
 *   unchanged.
 */
export function monthGrid(year: number, month: number, todayYmd?: string | null, firstDay = 1): Cell[] {
  return coreMonthGrid(year, month, todayYmd ?? null, firstDay);
}

/**
 * Minutes from midnight as a clock face.
 *
 * ⚠️ THE TWIN OF TasksAgenda.hhmm, pinned to it by
 * tests/js/tasks-quick-add-calendar.test.mjs — agenda.js is loaded by five
 * views and this box is on all seventeen. Same trade as `monthGrid` above.
 *
 * ⚠️ DOES NOT CLAMP TO 1439, UNLIKE `resources/js/ui/app/mine/agendaCalc.ts`'s
 * OWN `hhmm`. Copied verbatim from `box.ts`, wart and all — see this file's
 * top docblock.
 *
 * @returns `HH:MM`.
 */
export function hhmm(minutes: number | null): string {
  const whole = Math.max(0, Math.round(Number(minutes) || 0));

  return ('0' + Math.floor(whole / 60)).slice(-2) + ':' + ('0' + (whole % 60)).slice(-2);
}

/**
 * A clock face as minutes from midnight, or null when it is not one.
 */
export function minutesOf(value: string | null | undefined): number | null {
  const found = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));

  return found === null ? null : (Number(found[1]) * 60) + Number(found[2]);
}

/**
 * How long a block is, said the way a person says it.
 *
 * ⚠️ THE UNITS COME FROM THE TRANSLATIONS, not from two letters written
 * here: Italian abbreviates a minute as "min" and English as "m", and the
 * product runs in Italian on two of the three instances.
 *
 * ⚠️ DIVERGED FROM `box.ts` HERE, BEFORE ROUND 4b-ii (2026-09-18) DELETED IT:
 * that file's `durationLabel` took an OPTIONAL `translate?: (key, fallback)
 * => string` and, when nobody passed one — its own docblock said nobody ever
 * had — fell back to the `PijuT` shim excluded above. Tier A has no shim to
 * fall back to, so `units` is
 * REQUIRED instead of optional, mirroring
 * `resources/js/ui/app/mine/agendaCalc.ts`'s own `durationLabel(minutes,
 * units: DurationUnits)` — the same problem, solved the same way, in the
 * file this one sits beside. The arithmetic below this line is otherwise
 * unchanged.
 *
 * @returns Empty for a length that is not there or not positive.
 */
export function durationLabel(
  minutes: number | null,
  units: { hour: string; minute: string }
): string {
  const whole = Math.round(Number(minutes));

  if (!isFinite(whole) || whole <= 0) {
    return '';
  }

  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  const restText = rest + units.minute;

  if (hours === 0) {
    return restText;
  }

  const hoursText = hours + units.hour;

  return rest === 0 ? hoursText : hoursText + ' ' + restText;
}

/**
 * Every clock face the time row offers, from midnight.
 *
 * @returns 48 of them, at half an hour.
 */
export function timeFaces(): string[] {
  const faces: string[] = [];
  let minutes;

  for (minutes = 0; minutes < DAY_MINUTES; minutes += TIME_STEP) {
    faces.push(hhmm(minutes));
  }

  return faces;
}

/**
 * The lengths the duration row offers, given where the block starts.
 *
 * ⚠️ ONLY THE ONES THAT FIT BEFORE MIDNIGHT. The sentence expresses a
 * length as a RANGE — "10:30-11:00" — so a length running past the end of
 * the day has no end time to write, and quickAdd/parse.ts would refuse the
 * range and leave the reader with a press that did nothing. A row that
 * cannot be honoured is a row that should not be offered.
 *
 * @param start `HH:MM`.
 * @returns Minutes.
 */
export function lengthsFrom(start: string | null | undefined): number[] {
  const from = minutesOf(start);

  if (from === null) {
    return [];
  }

  return LENGTHS.filter(function (minutes) { return from + minutes < DAY_MINUTES; });
}

/**
 * The time token for a start and an optional length.
 *
 * ⚠️ THE PICKER WRITES A RANGE, NOT A LENGTH: `dueDuration` comes out of the
 * parser from "10:30-11:00" (or a typed "for 2 hours"), and `duration_minutes`
 * is worked out there rather than by the server reading a second clock face.
 * So the picker writes the END TIME and lets the parser do the arithmetic it
 * already does.
 *
 * @param start `HH:MM`, or nothing for no time at all.
 * @param minutes A length, or nothing.
 * @returns Empty means take the time out of the sentence.
 */
export function timeText(start: string | null | undefined, minutes: number | null | undefined): string {
  const from = minutesOf(start);

  if (from === null) {
    return '';
  }

  const length = Math.round(Number(minutes));

  if (!isFinite(length) || length <= 0) {
    // `start` is what `minutesOf` just read a clock face out of, so it is a
    // string wherever this line is reached.
    return start as string;
  }

  const to = from + length;

  return to >= DAY_MINUTES ? (start as string) : start + '-' + hhmm(to);
}

/**
 * The sentence with one token written into it, replaced, or taken out.
 *
 * ⚠️ THE PICKERS EDIT THE TEXT — they do not hold a value beside it. That
 * keeps quickAdd/parse.ts the single authority on what this box is about
 * to create, so the highlight, the chips, the payload and the board-change
 * warning all go on working with nothing to reconcile.
 *
 * ⚠️ THE SPACES ARE THE WHOLE JOB. Writing `#urgent` onto the end of "Call
 * Donna" must not produce "Call Donna#urgent", and taking it out again must
 * not leave "Call Donna  ". So the whitespace on either side of the edited
 * span is normalised to exactly one space where both sides have text, and
 * to none at either edge of the sentence. Only around the edit: the rest of
 * what somebody typed is theirs.
 *
 * @param text What is in the box.
 * @param span What to replace. Null appends.
 * @param written What to put there. Empty takes the span out.
 * @returns `at` is where the written token starts, which is what a rejection
 *          key is made of.
 */
export function rewrite(
  text: string,
  span: { start: number; end: number } | null,
  written: string
): { text: string; caret: number; at: number } {
  const source = typeof text === 'string' ? text : '';
  const word = typeof written === 'string' ? written : '';
  const start = span ? Math.max(0, Math.min(span.start, source.length)) : source.length;
  const end = span ? Math.max(start, Math.min(span.end, source.length)) : source.length;
  const head = source.slice(0, start).replace(/\s+$/, '');
  const tail = source.slice(end).replace(/^\s+/, '');

  if (word === '') {
    const joined = head + (head !== '' && tail !== '' ? ' ' : '') + tail;

    return { text: joined, caret: head.length, at: head.length };
  }

  const lead = head === '' ? '' : ' ';
  const body = head + lead + word;

  // ⚠️ A SPACE AFTER IT, AND THE CARET PAST THE SPACE — which is what
  // accept() does for a menu pick, and not a flourish. `pendingAt` opens
  // the sigil menu on the token the caret is IN, so a caret left against
  // the last letter of a board just chosen from a panel re-opens the
  // autocomplete on it: the reader picks a space and the box answers with
  // a menu offering the space they picked.
  return {
    text: body + ' ' + tail,
    caret: body.length + 1,
    at: head.length + lead.length
  };
}

/**
 * Split a pasted block into a title and a brief.
 *
 * ⚠️ AN `<input>` FLATTENS A PASTE, and that is the whole reason this
 * exists: three paragraphs of an email dropped into the box became one
 * run-on line with the newlines silently gone. The first line of anything
 * anybody pastes is its subject — it is how mail, chat and every issue
 * tracker are written — so it becomes the name, and the rest becomes the
 * description it was already the description of.
 *
 * ⚠️ NOTHING IS SPLIT UNLESS THERE IS A SECOND PART. A single line with a
 * newline stuck to its end is not a brief, and answering null here is what
 * leaves the browser's own paste — and the URL swap that rides it — alone.
 *
 * ⚠️ AND THE INSIDES ARE LEFT EXACTLY AS THEY CAME. Only the outer blank
 * lines go: the blank line between two paragraphs is the paragraph break,
 * and Markdown reads it, so a helpful collapse here would rewrite somebody
 * else's prose on the way in.
 *
 * @param text What was on the clipboard, as plain text.
 * @returns Null when there is nothing to split.
 */
export function splitPaste(text: string): { title: string; note: string } | null {
  if (typeof text !== 'string' || text.indexOf('\n') === -1) {
    return null;
  }

  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let at = 0;

  while (at < lines.length && lines[at].trim() === '') {
    at += 1;
  }

  if (at === lines.length) {
    return null;
  }

  const rest = lines.slice(at + 1).join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '');

  if (rest === '') {
    return null;
  }

  return { title: lines[at].trim(), note: rest };
}

/**
 * What Enter should do inside a list in the description.
 *
 * ⚠️ THE BRIEF IS MARKDOWN — `TaskMarkdown::render()` reads it on the card,
 * in the drawer and in the mail that quotes it — so a reader who types
 * `- ` is writing a list, and every editor they have ever used continues
 * one for them. Without this, the second item of a checklist is typed by
 * hand and the third is not typed at all.
 *
 * ⚠️ AN EMPTY ITEM ENDS THE LIST rather than adding another empty one.
 * That is the gesture everybody already knows for "I am done listing", and
 * it is the only way out that does not involve deleting characters.
 *
 * @param value The whole field.
 * @param caret Where the caret is. Nullable because `selectionStart` is, for
 *        an element that could lack selection support — the first line below
 *        is what answers that, and it is why this is not typed `number`.
 * @returns How many characters before the caret to remove, and what to put in
 *          their place. Null when the line is not a list item and Enter means
 *          what it always meant.
 */
export function listContinuation(value: string, caret: number | null): { back: number; insert: string } | null {
  if (typeof value !== 'string' || typeof caret !== 'number') {
    return null;
  }

  const from = value.lastIndexOf('\n', caret - 1) + 1;
  const line = value.slice(from, caret);
  // The box is a box when whitespace or the end of the line follows it: `- [ ]` is a checklist line being written.
  const found = line.match(/^(\s*)([-*+]|\d+[.)])[ \t]+(?:(\[[ xX]\])([ \t]+|$))?(.*)$/);

  if (!found) {
    return null;
  }

  const indent = found[1];
  const bullet = found[2];
  const box = found[3] ? '[ ] ' : '';
  const rest = found[5];

  // An item with nothing in it — the box counts as nothing — is the
  // reader saying the list is finished. Take the marker away and leave
  // them on the blank line it was. A box with nothing after it, not even
  // the space, is not finished: it is the line being started.
  if (rest.trim() === '' && !(found[3] && found[4] === '')) {
    return { back: line.length, insert: '' };
  }

  const digits = bullet.match(/^(\d+)([.)])$/);
  const next = digits
    ? String(Number(digits[1]) + 1) + digits[2]
    : bullet;

  return { back: 0, insert: '\n' + indent + next + ' ' + box };
}

/**
 * The boards bucketed by workspace, the one being looked at first.
 *
 * ⚠️ KEYED BY THE WORKSPACE'S ID, NOT ITS NAME — the rule the spaces
 * page's team headings already state: two workspaces may be called the
 * same thing, and bucketing by the string merges them under one heading.
 *
 * ⚠️ AND "MY TASKS" IS ABOVE EVERY WORKSPACE. It arrives with no
 * `tenantId` / no workspace name, so it lands in the empty-key group;
 * that group is always drawn first, before the preferred company
 * workspace and the rest. Putting it under a company heading is the
 * shape this product just left behind.
 *
 * ⚠️ AND THE ORDER WITHIN A GROUP IS THE SERVER'S. Boards arrive by
 * name; this only moves whole workspaces (and pins the personal group).
 *
 * ⚠️ GENERIC OVER THE ROW, because `boardGroups()` hands it whatever the
 * panel is showing and gets the same rows back to draw — and because this is
 * published, so a caller with rows of its own keeps them.
 *
 * @param boards The rows loadBoards() built.
 * @param preferred The workspace to draw first among the company groups, or
 *        null.
 * @returns `{ key, name, boards }`, personal first, then the preferred
 *          workspace, then the rest in arrival order.
 */
export function groupBoards<T extends { workspace?: string | null; tenantId?: number | null }>(
  boards: T[] | null | undefined,
  preferred: number | null | undefined
): Array<Group<T>> {
  const groups: Array<Group<T>> = [];
  const index: Record<string, Group<T>> = {};

  (boards || []).forEach(function (board) {
    const key = board.tenantId === null || board.tenantId === undefined
      ? ''
      : String(board.tenantId);

    if (!index[key]) {
      index[key] = { key: key, name: board.workspace || '', boards: [] };
      groups.push(index[key]);
    }

    // A group takes its name from the first row that has one: a board
    // the server did not name (one workspace) keeps the group it is
    // already in rather than starting a nameless second one.
    if (index[key].name === '' && board.workspace) {
      index[key].name = board.workspace;
    }

    index[key].boards.push(board);
  });

  const personal = index[''] || null;
  let rest = groups.filter(function (group) {
    return group.key !== '';
  });

  const wanted = preferred === null || preferred === undefined ? '' : String(preferred);

  if (wanted !== '' && index[wanted] && wanted !== '') {
    // ⚠️ A STABLE MOVE, NOT A SORT. Everything else keeps the order it
    // arrived in — the default workspace first, then by name — so the
    // list a reader learned does not reshuffle around the one group that
    // moved. Personal stays above this shuffle.
    rest = [index[wanted]].concat(rest.filter(function (group) {
      return group.key !== wanted;
    }));
  }

  return personal ? [personal].concat(rest) : rest;
}

/**
 * The boards a typed term leaves.
 *
 * ⚠️ THE WORKSPACE MATCHES TOO, exactly as the `/` menu's own search does:
 * typing a workspace's name narrows the panel to its boards, which is the
 * one question a list bucketed under workspace headings invites. The
 * heading is drawn by groupBoards afterwards, so a group nothing matched
 * simply does not appear.
 *
 * ⚠️ CASE-FOLDED WITH toLowerCase AND NOTHING MORE — the same match the
 * sigil menu and the search modal's picker make. A reader typing "fund"
 * finds "Fundraising"; nobody here has ever promised accent folding, and
 * one list doing it while the other two do not is worse than neither.
 *
 * @param boards The rows loadBoards() built.
 * @param query What is in the filter field.
 * @returns The rows to draw, in the order they arrived.
 */
export function filterBoards<T extends { name?: string | null; workspace?: string | null }>(
  boards: T[] | null | undefined,
  query: string | null | undefined
): T[] {
  const term = String(query === null || query === undefined ? '' : query)
    .trim()
    .toLowerCase();

  if (term === '') {
    return (boards || []).slice();
  }

  return (boards || []).filter(function (board) {
    return String(board.name || '').toLowerCase().indexOf(term) !== -1
      || String(board.workspace || '').toLowerCase().indexOf(term) !== -1;
  });
}

/**
 * The sentence this reader's box opens with, from their own settings.
 *
 * ⚠️ WORDS, NOT A PAYLOAD, and that is the whole design of this feature.
 * "today !2" goes into the box highlighted like anything typed and is
 * deleted like anything typed, so a default is a thing the reader can see
 * and argue with before pressing Enter — where a default applied on the
 * server would date every task in the product, silently, including the ones
 * this box never touched.
 *
 * ⚠️ THE DAY IS LOOKED UP IN `TASKS_QUICK_WORDS`, the parser's own table,
 * for the reason pickDay() gives: a word composed anywhere else can drift
 * out of what the grammar accepts, and the sentence would then hold a date
 * the box could not read back.
 *
 * ⚠️ IT ENDS IN A SPACE. The caret goes after it, and the next thing typed
 * is the task's name — not a word glued onto `today`.
 *
 * ⚠️ DIVERGED FROM `box.ts` HERE: that file read the table straight off
 * `win.TASKS_QUICK_WORDS` — a global no less DOM-shaped than the `PijuT`
 * shim this file already refuses, and one `TierAStaysPortableTest` would
 * not even catch, since the literal it bans is `window.`, not `win.`. It is
 * threaded through as the `quickWords` parameter instead, on the same
 * principle as `durationLabel`'s `units` above: Tier A takes its words as
 * props. The caller was `box.ts`'s own `wire()`, until round 4b-ii
 * (2026-09-18) deleted it; it is `web/chrome/quickAddStore.ts` now, which
 * already holds the answer from `GET /quick-add/boards` and passes it in.
 * Every line from `const held` onward is otherwise unchanged.
 *
 * @param chosen What this reader has chosen, as the boards read answers it.
 * @param quickWords `TASKS_QUICK_WORDS`, the parser's own day-word table.
 * @returns '' where nothing has been chosen, or the table is gone.
 */
export function defaultSentence(
  chosen: Defaults | null | undefined,
  quickWords: Record<string, string> | null | undefined
): string {
  const words = quickWords || {};
  const held: Defaults = chosen || {};
  const parts: string[] = [];
  const day = held.due === 'today' || held.due === 'tomorrow'
    ? firstSpelling(words[held.due])
    : '';

  if (day !== '') {
    parts.push(day);
  }

  const rank = RANKS.filter(function (one) { return one.value === held.priority; })[0];

  if (rank) {
    parts.push('!' + rank.digit);
  }

  return parts.length === 0 ? '' : parts.join(' ') + ' ';
}

/**
 * The length this reader's new tasks start out at, or 0 for none.
 *
 * ⚠️ CHECKED AGAINST THE BOX'S OWN VOCABULARY rather than trusted. The
 * settings tab stores one of four numbers, the service clamps it on the way
 * out, and this is the third gate — a length the length row cannot show as
 * chosen is one nobody could explain or undo from here.
 */
export function defaultLength(chosen: Defaults | null | undefined): number {
  const held: Defaults = chosen || {};
  const minutes = Math.round(Number(held.duration));

  return LENGTHS.indexOf(minutes) === -1 ? 0 : minutes;
}

/**
 * Whether a length has been taken out of the sentence being written.
 *
 * ⚠️ IT LATCHES, AND IT LATCHES OFF AGAIN. Deleting "-11:00" leaves a time
 * with no length, and every keystroke after it looks the same — so the
 * answer has to be remembered rather than re-derived. Saying a length again
 * clears it, and so does taking the TIME out: with no time there is nothing
 * for a length to hang off, so the next one the reader writes starts the
 * question over.
 *
 * @param was The parse this one replaces, if any.
 * @param now The parse just read.
 * @param latched What was true before.
 */
export function lengthGoneFrom(was: Parsed | null, now: Parsed, latched: boolean): boolean {
  if (now.dueDuration || !now.dueTime) {
    return false;
  }

  return latched || Boolean(was && was.dueDuration);
}

/**
 * The length a time just written into the sentence is given.
 *
 * ⚠️ THREE ANSWERS IN ORDER, and the order is the whole rule: what the
 * sentence already says wins, then what the reader took OUT of it wins over
 * their own default, and only a sentence that has said nothing at all about
 * length gets one. Both places a time can be given — the picker's clock
 * faces and the payload — ask this, because two rules would mean deleting
 * "-11:00" stuck on one path and was undone on the other.
 *
 * @param held The length the sentence carries, if any.
 * @param defaults This reader's own defaults.
 * @param removed Whether a length was taken out of this sentence.
 * @returns Minutes, or 0 for none.
 */
export function lengthForNewTime(
  held: unknown,
  defaults: Defaults | null | undefined,
  removed: boolean
): number {
  const carried = Math.round(Number(held));

  if (isFinite(carried) && carried > 0) {
    return carried;
  }

  return removed ? 0 : defaultLength(defaults);
}

/**
 * A length only where it ends inside the day it starts in.
 *
 * ⚠️ `<=`, NOT `<`: THE COLUMN'S RULE, NOT THE SENTENCE'S. A block from
 * 23:30 to midnight is a block, and the agenda's own composer files one —
 * so dropping it here would make the same default produce a length on the
 * clock and none in the box. What {@see lengthsFrom} refuses is a length it
 * cannot WRITE as a range, which is a fact about "24:00" not being a time
 * anybody types; 23:50 plus half an hour is refused by both, because that
 * one really is tomorrow.
 *
 * @param start `HH:MM`.
 * @returns 0 where it does not fit, or there is no time at all.
 */
export function fittingLength(start: string | null | undefined, minutes: number): number {
  const from = minutesOf(start);

  if (from === null || !(minutes > 0)) {
    return 0;
  }

  return from + minutes <= DAY_MINUTES ? minutes : 0;
}

/**
 * The spelling a picker writes, out of the pipe-separated list a locale
 * offers.
 *
 * ⚠️ THE FIRST, IN TABLE ORDER — which is why each entry lists the
 * grammatical singular first even though the parser sorts them by length to
 * match. "ogni giorno feriale", not "ogni giorni feriali".
 */
function firstSpelling(entry: unknown): string {
  return String(entry || '').split('|')[0].trim();
}

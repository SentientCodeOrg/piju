import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert";

import { browserScript } from "./helpers/typescript.mjs";

/**
 * The quick-add grammar, pinned without a browser.
 *
 * Everything ambient is injected — the clock, the language, the word table, the
 * board's vocabulary — which is the whole reason the parser takes a `context`
 * rather than reading `window`. So these can move to Rome, move to a Wednesday,
 * and check what a sentence means there.
 *
 * ⚠️ NO `window` HANDED IN ANY MORE. `quickAdd/parse.ts` is a real ES
 * module now — it never read `window` even when it was
 * `resources/js/app/quick-add-parse.js`, an IIFE that only took one as the
 * peg to hang `window.TasksQuickAddParse` off. The eight names this file
 * reads are exported instead, and the `return` appended below is what hands
 * them back out of the `new Function` body they run in.
 */
function load() {
  const source = browserScript(
    readFileSync("packages/ui/components/app/quickAdd/parse.ts", "utf8")
  );

  return new Function(
    source + "\nreturn { forgetLocales, PRIORITIES, SIGILS, TONIGHT_HOUR, spellings, ymd, keyFor, parse };"
  )();
}

const qa = load();

/**
 * The word tables exactly as lang/{locale}/app.php carries them — READ, never
 * copied: a hand copy here passed for months while the real table drifted.
 */
const WORDS = Object.fromEntries(
  ["en", "it", "es", "fr", "de", "pt-BR", "nl", "ro"].map((locale) => [
    locale,
    JSON.parse(execFileSync("php", ["-r", `echo json_encode((require "lang/${locale}/app.php")["quick_add_words"]);`], { encoding: "utf8" })),
  ])
);

const VOCABULARY = {
  admins: [
    { id: 7, name: "Mario Rossi", username: "mario" },
    { id: 8, name: "Maria Luz", username: "maria" },
  ],
  labels: [
    { id: 1, name: "urgent", color: "#c1554a" },
    { id: 2, name: "grant reports", color: null },
  ],
  boards: [
    { id: 4, name: "Ops" },
    { id: 5, name: "Ops 2026" },
    { id: 6, name: "Redefine Food" },
  ],
  sections: [
    { id: 11, name: "Doing", is_done: false },
    { id: 12, name: "Done", is_done: true },
  ],
};

// 2026-08-18 is a Tuesday — the day tests/Unit/Tasks/DueLabelTest.php anchors
// on, so the two date tables can be read side by side.
const TUESDAY = new Date(2026, 7, 18, 9, 30);

function read(text, extra = {}) {
  return qa.parse(text, {
    now: TUESDAY,
    locale: "en-GB",
    words: WORDS.en,
    vocabulary: VOCABULARY,
    ...extra,
  });
}

// ───────────────────────────────────────────────────────────────── the dates

test("the days that have names of their own", () => {
  assert.strictEqual(read("Books today").dueDate, "2026-08-18");
  assert.strictEqual(read("Books tomorrow").dueDate, "2026-08-19");
  assert.strictEqual(read("Books yesterday").dueDate, "2026-08-17");
  assert.strictEqual(read("Books tmrw").dueDate, "2026-08-19");
});

test("tonight is today at eight, and yields to a time that was typed", () => {
  const alone = read("Books tonight");
  assert.strictEqual(alone.dueDate, "2026-08-18");
  assert.strictEqual(alone.dueTime, "20:00");

  assert.strictEqual(read("Books tonight 21:00").dueTime, "21:00");
});

test("a bare weekday includes today", () => {
  // Tuesday, said on a Tuesday.
  assert.strictEqual(read("Books tuesday").dueDate, "2026-08-18");
  assert.strictEqual(read("Books wednesday").dueDate, "2026-08-19");
  assert.strictEqual(read("Books monday").dueDate, "2026-08-24");
});

test("next is that day inside next week, as next week itself is", () => {
  assert.strictEqual(read("Books next tuesday").dueDate, "2026-08-25");
  // Todoist's reading: the Monday "next week" names, never a fortnight out.
  assert.strictEqual(read("Books next monday").dueDate, "2026-08-24");
  assert.strictEqual(read("Books next sunday").dueDate, "2026-08-30");
  assert.strictEqual(read("Books next monday", { weekStart: 7 }).dueDate, "2026-08-24");
  assert.strictEqual(read("Books next sunday", { weekStart: 7 }).dueDate, "2026-08-23");
  // Next week is the reader's next first day — Monday unless told otherwise.
  assert.strictEqual(read("Books next week").dueDate, "2026-08-24");
});

test("this weekend and next weekend are both the coming Saturday", () => {
  assert.strictEqual(read("Books this weekend").dueDate, "2026-08-22");
  assert.strictEqual(read("Books weekend").dueDate, "2026-08-22");
});

test("counted forwards, and the keyword is required", () => {
  assert.strictEqual(read("Books in 2 days").dueDate, "2026-08-20");
  assert.strictEqual(read("Books in 3 weeks").dueDate, "2026-09-08");
  assert.strictEqual(read("Books in a week").dueDate, "2026-08-25");
  assert.strictEqual(read("Books in a month").dueDate, "2026-09-18");
  assert.strictEqual(read("Books in 1 year").dueDate, "2027-08-18");
});

test("a bare number is never a date", () => {
  const parsed = read("Call 2 suppliers");
  assert.strictEqual(parsed.dueDate, null);
  assert.strictEqual(parsed.title, "Call 2 suppliers");
});

test("spelled months, either way round", () => {
  assert.strictEqual(read("Books 2 sep").dueDate, "2026-09-02");
  assert.strictEqual(read("Books sep 2").dueDate, "2026-09-02");
  assert.strictEqual(read("Books 2 september 2027").dueDate, "2027-09-02");
});

/**
 * ⚠️ A date already gone is a task overdue the moment it is written, which
 * nobody means by typing a month name.
 */
test("a spelled month already past rolls to next year", () => {
  assert.strictEqual(read("Books 2 jan").dueDate, "2027-01-02");
});

test("ISO is read as written", () => {
  assert.strictEqual(read("Books 2026-09-02").dueDate, "2026-09-02");
});

/**
 * ⚠️ THE ONE THAT MUST NOT BE ASSUMED. 2/9 is the ninth of February in the
 * United States and the second of September in Rome, and both readers are
 * typing what their own language means.
 */
test("the slashed order comes from the locale", () => {
  assert.strictEqual(read("Books 2/9", { locale: "en-GB" }).dueDate, "2026-09-02");
  assert.strictEqual(read("Books 2/9", { locale: "it" }).dueDate, "2026-09-02");
  assert.strictEqual(read("Books 2/9", { locale: "en-US" }).dueDate, "2027-02-09");
});

test("a day that is not on the calendar is not a date", () => {
  assert.strictEqual(read("Books 31/2").dueDate, null);
  assert.strictEqual(read("Books 45/13").dueDate, null);
});

// ───────────────────────────────────────────────────────────────── the times

test("the shapes a clock is written in", () => {
  assert.strictEqual(read("Books 10:30").dueTime, "10:30");
  assert.strictEqual(read("Books 10.30").dueTime, "10:30");
  assert.strictEqual(read("Books 7pm").dueTime, "19:00");
  assert.strictEqual(read("Books 12am").dueTime, "00:00");
  assert.strictEqual(read("Books 12pm").dueTime, "12:00");
  assert.strictEqual(read("Books at 9").dueTime, "09:00");
});

test("the preposition goes with it", () => {
  const parsed = read("Books at 10:30");
  assert.strictEqual(parsed.dueTime, "10:30");
  assert.strictEqual(parsed.title, "Books");
});

/**
 * ⚠️ Otherwise "Call 3 suppliers" is due at three o'clock.
 */
test("a bare number is not a time either", () => {
  assert.strictEqual(read("Call 3 suppliers").dueTime, null);
  assert.strictEqual(read("Spend 10.5 hours").dueTime, null);
});

test("a nonsense clock is not a time", () => {
  assert.strictEqual(read("Books 25:00").dueTime, null);
  assert.strictEqual(read("Books 10:75").dueTime, null);
});

/**
 * ⚠️ What every box like this does, and the chip says which day before anybody
 * presses Enter.
 */
test("a bare time means today", () => {
  const parsed = read("Books 10:30");
  assert.strictEqual(parsed.dueDate, "2026-08-18");
  assert.strictEqual(parsed.dueTime, "10:30");
});

test("a date and a time together", () => {
  const parsed = read("Send the grant report tomorrow 10:30");
  assert.strictEqual(parsed.dueDate, "2026-08-19");
  assert.strictEqual(parsed.dueTime, "10:30");
  assert.strictEqual(parsed.title, "Send the grant report");
});

// ───────────────────────────────────────────────────────────── the lengths

test("two clocks with a dash between them are a time and a length", () => {
  const parsed = read("Standup 10:30-11:00");

  assert.strictEqual(parsed.dueTime, "10:30");
  assert.strictEqual(parsed.dueTimeEnd, "11:00");
  assert.strictEqual(parsed.dueDuration, 30);
  assert.strictEqual(parsed.title, "Standup");
});

test("the dash may be spaced, and may be either long one", () => {
  assert.strictEqual(read("Standup 10:30 - 11:00").dueDuration, 30);
  assert.strictEqual(read("Standup 10:30\u201311:00").dueDuration, 30);
  assert.strictEqual(read("Standup 10:30 \u2014 11:00").dueDuration, 30);
  assert.strictEqual(read("Standup 10.30-11.00").dueDuration, 30);
});

/**
 * ⚠️ THE ONE PLACE A LONE NUMBER IS A CLOCK. Everywhere else "Call 3
 * suppliers" would be due at three; behind a dash, the half in front has
 * already said this is the clock being talked about.
 */
test("the second half may be bare", () => {
  assert.strictEqual(read("Standup 10:30-11").dueDuration, 30);
  assert.strictEqual(read("Standup 2pm-3").dueDuration, 60);
  assert.strictEqual(read("Standup 2pm-3pm").dueDuration, 60);
});

/**
 * ⚠️ Somebody who wrote the first half on the twelve-hour clock is still on it
 * after the dash, and did not mean an hour that has already gone.
 */
test("a bare second half takes the twelve-hour cycle of the first", () => {
  assert.strictEqual(read("Standup 2pm-3").dueTimeEnd, "15:00");
  assert.strictEqual(read("Standup 10am-2").dueTimeEnd, "14:00");
  assert.strictEqual(read("Standup 10am-2").dueDuration, 240);

  // And only there: with no am/pm in front of the dash this is a range typed
  // backwards, and ten and a half hours is worse than refusing it.
  assert.strictEqual(read("Standup 10:30-9:30").dueDuration, null);
});

test("a preposition in front reaches the whole range", () => {
  const parsed = read("Standup at 9-10:30");

  assert.strictEqual(parsed.dueTime, "09:00");
  assert.strictEqual(parsed.dueDuration, 90);
  assert.strictEqual(parsed.title, "Standup");
});

/**
 * ⚠️ The first half still has to earn being a clock on its own, or every page
 * range in a sentence becomes a meeting.
 */
test("two bare numbers are not a range", () => {
  const parsed = read("Read pages 10-11");

  assert.strictEqual(parsed.dueTime, null);
  assert.strictEqual(parsed.dueDuration, null);
  assert.strictEqual(parsed.title, "Read pages 10-11");
});

/**
 * ⚠️ WRITTEN DOWN BECAUSE IT IS A CHOICE. "23:30-00:30" is an hour to somebody
 * working late and twenty-three and a half to a range typed backwards, and the
 * backwards one is far commoner. So the range is refused, the time stands, and
 * what was refused is left in the title where it can be seen.
 */
test("a range that does not go forwards is not a range", () => {
  const parsed = read("Standup 23:30-00:30");

  assert.strictEqual(parsed.dueTime, "23:30");
  assert.strictEqual(parsed.dueDuration, null);
  assert.strictEqual(parsed.title, "Standup -00:30");
});

/**
 * ⚠️ THE SAME BOUNDS TaskRequest VALIDATES, so the box never offers a length
 * the server would refuse.
 */
test("a length the server would refuse is not read as one", () => {
  assert.strictEqual(read("Standup 10:30-10:32").dueDuration, null);
  assert.strictEqual(read("Standup 10:30-10:30").dueDuration, null);
  assert.strictEqual(read("Standup 10:30-10:35").dueDuration, 5);
});

test("a time with no range has no length, and neither has tonight", () => {
  assert.strictEqual(read("Standup 10:30").dueDuration, null);
  assert.strictEqual(read("Standup 10:30").dueTimeEnd, null);
  assert.strictEqual(read("Books tonight").dueDuration, null);
});

/**
 * ⚠️ THE REGRESSION THIS RANGE COULD HAVE CAUSED. An ISO date and a range are
 * both digits either side of a hyphen, and the time is read before the date.
 */
test("a hyphenated date is still a date and never a range", () => {
  const parsed = read("Books 2026-09-02");

  assert.strictEqual(parsed.dueDate, "2026-09-02");
  assert.strictEqual(parsed.dueTime, null);
  assert.strictEqual(parsed.dueDuration, null);
  assert.strictEqual(parsed.title, "Books");
});

test("dropping the time chip drops the length with it", () => {
  const first = read("Standup 10:30-11:00");
  const key = first.marks.filter((mark) => mark.kind === "time")[0].key;

  const second = read("Standup 10:30-11:00", { rejected: [key] });

  assert.strictEqual(second.dueTime, null);
  assert.strictEqual(second.dueDuration, null);
  assert.strictEqual(second.title, "Standup 10:30-11:00");
});

/**
 * ⚠️ Only the refused span is stepped over — a sentence carrying a second
 * clock still reaches it.
 */
test("a refused time does not hide a later one", () => {
  const key = read("Standup 10:30-11:00 or 14:00").marks
    .filter((mark) => mark.kind === "time")[0].key;

  const second = read("Standup 10:30-11:00 or 14:00", { rejected: [key] });

  assert.strictEqual(second.dueTime, "14:00");
  assert.strictEqual(second.dueDuration, null);
});

// ──────────────────────────────────────────────────────────────── the sigils

test("a person, a label, a board, a column and a priority", () => {
  const parsed = read("Books @mario #urgent /Ops >Doing !1");

  assert.strictEqual(parsed.assignee.id, 7);
  assert.deepStrictEqual(parsed.labels.map((l) => l.id), [1]);
  assert.strictEqual(parsed.board.id, 4);
  assert.strictEqual(parsed.section.id, 11);
  assert.strictEqual(parsed.priority, "urgent");
  assert.strictEqual(parsed.title, "Books");
});

/**
 * ⚠️ With boards called "Ops" and "Ops 2026", the shorter one must not win and
 * leave "2026" sitting in the title.
 */
test("the longest name wins, spaces and all", () => {
  const parsed = read("Books /Ops 2026");
  assert.strictEqual(parsed.board.id, 5);
  assert.strictEqual(parsed.title, "Books");

  assert.strictEqual(read("Books /Redefine Food").board.id, 6);
  assert.deepStrictEqual(read("Books #grant reports").labels.map((l) => l.id), [2]);
});

test("more than one label, one of everything else", () => {
  const parsed = read("Books #urgent #grant reports");
  assert.deepStrictEqual(parsed.labels.map((l) => l.id), [1, 2]);
});

/**
 * ⚠️ Correcting yourself is not two answers.
 */
test("the last single-valued token wins", () => {
  assert.strictEqual(read("Books !3 !1").priority, "urgent");
  assert.strictEqual(read("Books @mario @maria").assignee.id, 8);
});

test("a name nothing matches becomes a label to create", () => {
  const parsed = read("Books #invented");

  assert.deepStrictEqual(parsed.labels, []);
  assert.deepStrictEqual(parsed.newLabels, ["invented"]);
  assert.strictEqual(parsed.title, "Books");
});

/**
 * ⚠️ A sigil binds only at a word boundary, with a body after it.
 */
test("an e-mail address is not a mention", () => {
  const parsed = read("Write to mario@example.com");

  assert.strictEqual(parsed.assignee, null);
  assert.strictEqual(parsed.title, "Write to mario@example.com");
});

test("a sigil with nothing after it is nothing", () => {
  assert.strictEqual(read("Books #").title, "Books #");
  assert.strictEqual(read("Books # urgent").labels.length, 0);
});

test("only one to four is a priority", () => {
  assert.strictEqual(read("Books !5").priority, null);
  assert.strictEqual(read("Books !1a").priority, null);
  assert.strictEqual(read("Books !2").priority, "high");
});

/**
 * ⚠️ A board called "Q3 2026" must not have a date read out of its name.
 */
test("a sigil takes its text out of the running", () => {
  const parsed = read("Books /Ops 2026 tomorrow", {
    vocabulary: { ...VOCABULARY },
  });

  assert.strictEqual(parsed.board.id, 5);
  assert.strictEqual(parsed.dueDate, "2026-08-19");
  assert.strictEqual(parsed.title, "Books");
});

// ────────────────────────────────────────────────────────── the other tongues

test("Italian", () => {
  const it = (text) =>
    qa.parse(text, { now: TUESDAY, locale: "it", words: WORDS.it, vocabulary: VOCABULARY });

  assert.strictEqual(it("Libri domani").dueDate, "2026-08-19");
  assert.strictEqual(it("Libri oggi").dueDate, "2026-08-18");
  assert.strictEqual(it("Libri tra 2 giorni").dueDate, "2026-08-20");
  assert.strictEqual(it("Libri fra una settimana").dueDate, "2026-08-25");
  assert.strictEqual(it("Libri mercoledì").dueDate, "2026-08-19");
  assert.strictEqual(it("Libri alle 10:30").dueTime, "10:30");
  assert.strictEqual(it("Libri alle 10:30").title, "Libri");
  assert.strictEqual(it("Libri stasera").dueTime, "20:00");
});

/**
 * ⚠️ "fine settimana" ends with "settimana" and "esta noche" begins with
 * "esta" — in table order the shorter word wins and leaves a stray one behind.
 */
test("a multi-word entry beats the shorter one inside it", () => {
  const it = qa.parse("Libri fine settimana", {
    now: TUESDAY, locale: "it", words: WORDS.it, vocabulary: VOCABULARY,
  });
  assert.strictEqual(it.dueDate, "2026-08-22");
  assert.strictEqual(it.title, "Libri");

  const es = qa.parse("Libros esta noche", {
    now: TUESDAY, locale: "es", words: WORDS.es, vocabulary: VOCABULARY,
  });
  assert.strictEqual(es.dueTime, "20:00");
  assert.strictEqual(es.title, "Libros");
});

test("Spanish", () => {
  const es = (text) =>
    qa.parse(text, { now: TUESDAY, locale: "es", words: WORDS.es, vocabulary: VOCABULARY });

  assert.strictEqual(es("Libros mañana").dueDate, "2026-08-19");
  assert.strictEqual(es("Libros en 2 días").dueDate, "2026-08-20");
  assert.strictEqual(es("Libros dentro de una semana").dueDate, "2026-08-25");
  assert.strictEqual(es("Libros miércoles").dueDate, "2026-08-19");
  assert.strictEqual(es("Libros a las 10:30").dueTime, "10:30");
  assert.strictEqual(es("Libros a las 10:30").title, "Libros");
});

// ─────────────────────────────────────────────────────── the title, and marks

test("the title is what is left, whitespace collapsed", () => {
  const parsed = read("  Send   the report   tomorrow   @mario  ");
  assert.strictEqual(parsed.title, "Send the report");
});

/**
 * ⚠️ A space in place of what was cut, or two matches side by side glue the
 * words either side of them together.
 */
test("cutting two neighbours does not glue the words around them", () => {
  assert.strictEqual(read("buy milk tomorrow 10:30 now").title, "buy milk now");
});

test("a sentence that is nothing but tokens leaves no title", () => {
  assert.strictEqual(read("tomorrow @mario #urgent").title, "");
});

test("the marks say where each match was, in order and without overlap", () => {
  const parsed = read("Books tomorrow @mario");
  const kinds = parsed.marks.map((m) => m.kind);

  assert.deepStrictEqual(kinds, ["date", "assignee"]);

  parsed.marks.forEach((mark) => {
    assert.ok(mark.end > mark.start);
  });

  for (let i = 1; i < parsed.marks.length; i++) {
    assert.ok(parsed.marks[i].start >= parsed.marks[i - 1].end, "marks overlap");
  }

  assert.strictEqual("Books tomorrow @mario".slice(parsed.marks[0].start, parsed.marks[0].end), "tomorrow");
});

// ─────────────────────────────────────────────────────────── rejecting a mark

test("a rejected match stays in the title and is not highlighted", () => {
  const first = read("Books tomorrow");
  const key = first.marks[0].key;

  const second = read("Books tomorrow", { rejected: [key] });

  assert.strictEqual(second.dueDate, null);
  assert.strictEqual(second.title, "Books tomorrow");
  assert.deepStrictEqual(second.marks, []);
});

/**
 * ⚠️ WRITTEN DOWN BECAUSE IT IS A LIMITATION, not because it is a feature. The
 * key carries the position, so typing in front of a rejected token re-anchors
 * it and the match comes back. One click undoes it again; the expensive
 * alternative is a full document model.
 */
test("a rejection does not survive an edit that moves the token", () => {
  const key = read("Books tomorrow").marks[0].key;
  const moved = read("The Books tomorrow", { rejected: [key] });

  assert.strictEqual(moved.dueDate, "2026-08-19");
});

// ───────────────────────────────────────────────────────────────── the menu

test("the caret inside a token opens the menu on it, without unresolving it", () => {
  const parsed = read("Books #urg", { caret: 10 });

  assert.deepStrictEqual(parsed.newLabels, ["urg"]);
  assert.strictEqual(parsed.pending.sigil, "#");
  assert.strictEqual(parsed.pending.query, "urg");
});

test("a finished token under the caret is still resolved", () => {
  const parsed = read("Books #urgent", { caret: 13 });

  assert.deepStrictEqual(parsed.labels.map((l) => l.id), [1]);
  assert.strictEqual(parsed.pending.query, "urgent");
});

test("a sigil with nothing after it opens the menu on everything", () => {
  const parsed = read("Books #", { caret: 7 });

  assert.strictEqual(parsed.pending.sigil, "#");
  assert.strictEqual(parsed.pending.query, "");
});

test("no caret, no menu", () => {
  assert.strictEqual(read("Books #urgent").pending, null);
});

// ──────────────────────────────────────────────────────────── standing up

test("an empty box parses to nothing at all", () => {
  const parsed = read("");

  assert.strictEqual(parsed.title, "");
  assert.strictEqual(parsed.dueDate, null);
  assert.deepStrictEqual(parsed.marks, []);
});

test("no vocabulary at all is a sentence with tokens left in it", () => {
  const parsed = qa.parse("Books @mario tomorrow", {
    now: TUESDAY, locale: "en", words: WORDS.en, vocabulary: {},
  });

  assert.strictEqual(parsed.assignee, null);
  assert.strictEqual(parsed.dueDate, "2026-08-19");
});

/**
 * ⚠️ An Intl that refuses the tag must not take the box down: weekday and
 * month names stop parsing, and every other form still works.
 */
test("a language tag Intl refuses still parses the word table", () => {
  const parsed = qa.parse("Books tomorrow", {
    now: TUESDAY, locale: "not-a-locale-!!", words: WORDS.en, vocabulary: VOCABULARY,
  });

  assert.strictEqual(parsed.dueDate, "2026-08-19");
});

test("no word table is a box that still takes a clock and a sigil", () => {
  const parsed = qa.parse("Books 10:30 @mario", {
    now: TUESDAY, locale: "en", vocabulary: VOCABULARY,
  });

  assert.strictEqual(parsed.dueTime, "10:30");
  assert.strictEqual(parsed.assignee.id, 7);
});

// ────────────────────────────────────────────── the two spellings of a person

/**
 * ⚠️ A PERSON IS THE ONE VOCABULARY WITH TWO SPELLINGS. `@mario` is the handle
 * a mention is written with everywhere else in this product, and `@Mario Rossi`
 * is what somebody types who is reading the name off a screen. Matching only
 * the handle did not merely fail on the second: it matched `mario` at the first
 * word, stopped at the space, and left "Rossi" in the task's title.
 */
test("a person answers to their handle and to their name", () => {
  assert.strictEqual(read("Books @mario").assignee.id, 7);
  assert.strictEqual(read("Books @mario").title, "Books");

  assert.strictEqual(read("Books @Mario Rossi").assignee.id, 7);
  assert.strictEqual(read("Books @Mario Rossi").title, "Books");
});

/**
 * ⚠️ AND THE LONGEST SPELLING WINS, across both lists at once — the rule
 * sigilAt() already applied to two spaces called "Ops" and "Ops 2026". Without
 * it "Mario Bianchi" would match the OTHER admin's handle at its first word and
 * assign the wrong person with nothing on screen to question.
 */
test("the longer name beats another person's handle inside it", () => {
  const people = {
    ...VOCABULARY,
    admins: [
      { id: 7, name: "Mario Rossi", username: "mario" },
      { id: 9, name: "Mario Bianchi", username: "mbianchi" },
    ],
  };

  const parsed = read("Books @Mario Bianchi", { vocabulary: people });

  assert.strictEqual(parsed.assignee.id, 9);
  assert.strictEqual(parsed.title, "Books");
});

/**
 * ⚠️ ON A TIE THE HANDLE WINS, which is why parse() concatenates the handles
 * FIRST: sigilAt() keeps the first of two equally long matches. Nothing stops
 * two admins sharing a full name, while `admins.username` is what they log in
 * with — so where the two lists disagree the unique one is the safer answer.
 */
test("a handle beats a display name spelled the same", () => {
  const people = {
    ...VOCABULARY,
    admins: [
      { id: 7, name: "Mario Rossi", username: "mario" },
      { id: 12, name: "Mario", username: "mrossi2" },
    ],
  };

  assert.strictEqual(read("Books @Mario", { vocabulary: people }).assignee.id, 7);
});

/** The end boundary holds for a name exactly as it does for a handle. */
test("a name is not matched inside a longer word", () => {
  assert.strictEqual(read("Books @mariotti").assignee, null);
  assert.strictEqual(read("Books @mariotti").title, "Books @mariotti");
});

// ─────────────────────────────────────────── the sigils that resolve to nothing

/**
 * ⚠️ A label is the one vocabulary the box may ADD to, so `#invented` is a real
 * instruction. Everything else is a name that has to already exist — and a
 * token that set nothing and was cut from the title anyway is a sentence
 * quietly losing a word.
 */
test("an unresolved person, board or column stays in the title", () => {
  assert.strictEqual(read("Books @nobody").title, "Books @nobody");
  assert.strictEqual(read("Books @nobody").assignee, null);

  assert.strictEqual(read("Books /NotABoard").title, "Books /NotABoard");
  assert.strictEqual(read("Books >NotAColumn").title, "Books >NotAColumn");

  assert.deepStrictEqual(read("Books @nobody /NotABoard").marks, []);
});

test("but an unresolved label is one to create, and leaves the title", () => {
  const parsed = read("Books #invented");

  assert.deepStrictEqual(parsed.newLabels, ["invented"]);
  assert.strictEqual(parsed.title, "Books");
});

test("the menu still opens on an unresolved token", () => {
  const parsed = read("Books @nob", { caret: 10 });

  assert.strictEqual(parsed.pending.sigil, "@");
  assert.strictEqual(parsed.pending.query, "nob");
});

/**
 * ⚠️ Boards are called things like "Redefine Food", so the query has to survive
 * a space on the way to matching one.
 */
test("a query may contain spaces", () => {
  const parsed = read("Books /Redefine F", { caret: 17 });

  assert.strictEqual(parsed.pending.sigil, "/");
  assert.strictEqual(parsed.pending.query, "Redefine F");
});

/**
 * ⚠️ Otherwise the menu stays open for the whole rest of the sentence, asking
 * the board list about "Ops and then some words".
 */
test("a resolved token ends the search for a pending one", () => {
  const text = "Books /Ops and then some words";
  const parsed = read(text, { caret: text.length });

  assert.strictEqual(parsed.board.id, 4);
  assert.strictEqual(parsed.pending, null);
});

// ──────────────────────────────────────────── the tables Intl is asked for once

/**
 * ⚠️ parse() runs on EVERY KEYSTROKE to paint the highlight, and building the
 * weekday and month tables costs 38 toLocaleDateString() calls plus an
 * Intl.DateTimeFormat construction. None of it depends on the text — only on
 * the language — so it is worked out once per locale and kept.
 */
test("the locale's names are built once, not once per keystroke", () => {
  qa.forgetLocales();

  let built = 0;
  const real = Date.prototype.toLocaleDateString;
  Date.prototype.toLocaleDateString = function (...args) {
    built++;
    return real.apply(this, args);
  };

  try {
    read("Books tomorrow");
    const first = built;
    assert.ok(first > 0, "the first parse has to build the tables");

    for (let i = 0; i < 20; i++) {
      read("Books tomorrow " + i);
    }

    assert.strictEqual(built, first, "twenty more parses rebuilt the tables");
  } finally {
    Date.prototype.toLocaleDateString = real;
  }
});

/**
 * Keyed by tag, not held in one slot: the tests above parse the same sentence
 * under en-GB, en-US, it and es in turn, and a single-slot cache would rebuild
 * on every one of them — and, worse, could serve one language's weekdays to
 * another.
 */
test("each language keeps its own names", () => {
  qa.forgetLocales();

  assert.strictEqual(read("Books 2/9", { locale: "en-GB" }).dueDate, "2026-09-02");
  assert.strictEqual(read("Books 2/9", { locale: "en-US" }).dueDate, "2027-02-09");
  assert.strictEqual(read("Books 2/9", { locale: "en-GB" }).dueDate, "2026-09-02");

  const it = qa.parse("Libri mercoledì", {
    now: TUESDAY, locale: "it", words: WORDS.it, vocabulary: VOCABULARY,
  });
  assert.strictEqual(it.dueDate, "2026-08-19");
});

// ───────────────────────────────────────────────────────────────── addresses

/**
 * ⚠️ AN ADDRESS IS AN ATOM, and this is the case that made it one. A URL is a
 * sentence full of this box's sigils, and a sigil that resolves takes its text
 * OUT of the title — so the failure being pinned here is a pasted link quietly
 * losing its path, its label and its priority on the way to becoming a task.
 */
test("a pasted address keeps every part of itself", () => {
  const parsed = read("Read https://example.org/Ops/reports#urgent!1 later");

  assert.strictEqual(parsed.title, "Read https://example.org/Ops/reports#urgent!1 later");
  assert.strictEqual(parsed.board, null, "the /Ops inside the URL named a space");
  assert.strictEqual(parsed.priority, null, "the !1 inside the URL set a priority");
  assert.deepStrictEqual(parsed.labels, [], "the #urgent inside the URL added a label");
  assert.deepStrictEqual(parsed.newLabels, []);
});

/**
 * The board name is a real one from the vocabulary, so this would resolve if
 * the URL were not closed to the grammar.
 */
test("a space name inside a path is not a space", () => {
  const parsed = read("https://example.org/Redefine Food");

  assert.strictEqual(parsed.board, null);
  assert.strictEqual(parsed.title, "https://example.org/Redefine Food");
});

test("dates and times inside an address are not dates and times", () => {
  const parsed = read("https://example.org/2/9/report at 10:30");

  // The clock AFTER the address is still read: only the address is closed.
  assert.strictEqual(parsed.dueTime, "10:30");
  assert.strictEqual(parsed.dueDate, "2026-08-18", "a date was read out of the path");
  assert.strictEqual(parsed.title, "https://example.org/2/9/report");
});

test("the grammar still works either side of an address", () => {
  const parsed = read("Send https://example.org/report to @mario tomorrow #urgent !2");

  assert.strictEqual(parsed.title, "Send https://example.org/report to");
  assert.strictEqual(parsed.assignee.id, 7);
  assert.strictEqual(parsed.dueDate, "2026-08-19");
  assert.strictEqual(parsed.priority, "high");
  assert.deepStrictEqual(parsed.labels.map((one) => one.id), [1]);
});

test("www without a scheme is an address too", () => {
  const parsed = read("Check www.example.org/Ops now");
  assert.strictEqual(parsed.board, null, "the /Ops inside the address named a space");
  assert.strictEqual(parsed.title, "Check www.example.org/Ops now");
});

/**
 * ⚠️ A BARE `host.tld/path` IS NOT AN ADDRESS. This is a box people write
 * ordinary sentences in, and "and/or", "24/7" and "he/she" are not links.
 */
test("ordinary slashes are not addresses", () => {
  // Read as an address, "24/7" would be closed to the date rules.
  assert.strictEqual(read("Ask about and/or 24/7 cover").dueDate, "2027-07-24");
});

test("half a scheme is not an address", () => {
  // Inside an address the menu stays shut; here the `/` still opens it.
  assert.strictEqual(read("https://", { caret: 8 }).pending.sigil, "/");
});

/**
 * ⚠️ AND THE PICKER STAYS SHUT INSIDE ONE. A caret resting in a path is a
 * reader editing a link, not somebody asking which space is called "reports" —
 * and the menu would offer to replace part of the URL with a space name.
 */
test("the picker does not open inside an address", () => {
  const inside = read("https://example.org/Ops", { caret: 23 });
  assert.strictEqual(inside.pending, null);

  // ⚠️ NOR AFTER ONE. The `//` of `https://` starts a word, so the backward
  // walk used to find it and ask the space list about the whole address.
  const beyond = read("https://example.org/Ops and then some", { caret: 37 });
  assert.strictEqual(beyond.pending, null);

  // A sigil of its own after the address still opens the menu.
  const after = read("https://example.org/x /Op", { caret: 25 });
  assert.strictEqual(after.pending.sigil, "/");
  assert.strictEqual(after.pending.query, "Op");
});

// ─────────────────────────────────────────────────────── how often it repeats
//
// ⚠️ THE RULE IS READ BEFORE THE DATE, which is what these are really pinning:
// "every monday" has a weekday inside it, and a date rule reaching it first
// takes the weekday and leaves "every" behind in the task's name.

test("every plus a unit is a rule, and the words come out of the title", () => {
  const weekly = read("Send the report every week");
  assert.deepStrictEqual(weekly.repeat, { frequency: "weekly", interval: 1, weekdays: [] });
  assert.strictEqual(weekly.title, "Send the report");

  assert.strictEqual(read("Water plants every day").repeat.frequency, "daily");
  assert.strictEqual(read("Pay rent every month").repeat.frequency, "monthly");
  assert.strictEqual(read("Renew insurance every year").repeat.frequency, "yearly");
});

test("a counted interval", () => {
  const fortnight = read("Payroll every 2 weeks");
  assert.deepStrictEqual(fortnight.repeat, { frequency: "weekly", interval: 2, weekdays: [] });
  assert.strictEqual(fortnight.title, "Payroll");

  assert.strictEqual(read("Books every 3 months").repeat.interval, 3);
});

test("an interval no rule can have is not a rule at all", () => {
  // Nobody would be told it had been clamped, so it stays a sentence.
  assert.strictEqual(read("Books every 0 days").repeat, null);
  assert.strictEqual(read("Books every 400 days").repeat, null);
  assert.strictEqual(read("Books every 400 days").title, "Books every 400 days");
});

test("every, with nothing to repeat", () => {
  assert.strictEqual(read("Ask every supplier").repeat, null);
  assert.strictEqual(read("Ask every supplier").title, "Ask every supplier");
  assert.strictEqual(read("every").repeat, null);
});

test("a named weekday is a weekly rule wearing that day", () => {
  const monday = read("Standup every monday");
  assert.deepStrictEqual(monday.repeat, { frequency: "weekly", interval: 1, weekdays: [1] });
  assert.strictEqual(monday.title, "Standup");
});

test("and a rule that names its days also names the first one", () => {
  // Tuesday the 18th: the coming Monday is the 24th.
  assert.strictEqual(read("Standup every monday").dueDate, "2026-08-24");
  // Today counts, exactly as a bare weekday's does.
  assert.strictEqual(read("Standup every tuesday").dueDate, "2026-08-18");
  // …but a date that was typed wins: this series starts tomorrow.
  assert.strictEqual(read("Standup tomorrow every monday").dueDate, "2026-08-19");
});

/**
 * ⚠️ THE ONE DATE WITH NO SPAN IN THE SENTENCE. Every other date is a mark the
 * highlight paints and a picker replaces; this one is derived from the rule's
 * own span, and a control that could not tell them apart offered to clear a
 * date it could not reach.
 */
test("a date the rule implied says that it was implied", () => {
  const implied = read("Standup every monday");
  assert.strictEqual(implied.dueDate, "2026-08-24");
  assert.strictEqual(implied.dueDateImplied, true);
  assert.strictEqual(implied.marks.filter((mark) => mark.kind === "date").length, 0);

  // A date that was typed is not implied, rule or no rule.
  assert.strictEqual(read("Standup tomorrow every monday").dueDateImplied, false);
  assert.strictEqual(read("Standup tomorrow").dueDateImplied, false);
  // Nor is the today a bare time falls back to.
  assert.strictEqual(read("Standup at 10:00").dueDateImplied, false);
  // And no date at all is not an implied one.
  assert.strictEqual(read("Standup every week").dueDateImplied, false);
});

test("a rule that names no day names no date either", () => {
  assert.strictEqual(read("Payroll every 2 weeks").dueDate, null);
  assert.strictEqual(read("Water plants every day").dueDate, null);
});

test("the implied day is settled before a bare time claims today", () => {
  const standup = read("Standup every monday at 10:00");
  assert.strictEqual(standup.dueDate, "2026-08-24");
  assert.strictEqual(standup.dueTime, "10:00");
  assert.strictEqual(standup.title, "Standup");
});

test("two days, joined either way", () => {
  assert.deepStrictEqual(read("Standup every monday and thursday").repeat.weekdays, [1, 4]);
  assert.deepStrictEqual(read("Standup every mon, thu").repeat.weekdays, [1, 4]);
  assert.strictEqual(read("Standup every monday and thursday").title, "Standup");

  // Ascending, whichever order they were typed in, and never twice.
  assert.deepStrictEqual(read("Standup every thursday and monday").repeat.weekdays, [1, 4]);
  assert.deepStrictEqual(read("Standup every monday and monday").repeat.weekdays, [1]);
});

test("a joiner is required, and a dangling one stays in the title", () => {
  // ⚠️ The second name is left to the rest of the grammar, which reads a bare
  // weekday as a DUE DATE — so the rule is Mondays and the task is due on the
  // coming Tuesday, which is today. Two names running into each other are far
  // likelier to be that than a two-day rule.
  const running = read("Standup every monday tuesday");
  assert.deepStrictEqual(running.repeat.weekdays, [1]);
  assert.strictEqual(running.dueDate, "2026-08-18");
  assert.strictEqual(running.title, "Standup");

  const dangling = read("Standup every monday and");
  assert.deepStrictEqual(dangling.repeat.weekdays, [1]);
  assert.strictEqual(dangling.title, "Standup and");
});

test("every weekday is Monday to Friday", () => {
  const week = read("Check the inbox every weekday");
  assert.deepStrictEqual(week.repeat, { frequency: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5] });
  assert.strictEqual(week.title, "Check the inbox");
});

/**
 * ⚠️ THE KEYWORD IS REQUIRED, AND A BARE "weekly" IS NOT A RULE. It was one,
 * and since a matched token is CUT FROM THE TITLE it took the first word out
 * of the commonest titles this file has — and nothing in the box rejects a
 * match, so the word could only be recovered by rewording the task.
 */
test("a bare adverb is a word in a title, not a rule", () => {
  for (const title of [
    "Weekly report",
    "Monthly newsletter to donors",
    "Send the daily digest",
    "Yearly audit",
  ]) {
    const parsed = read(title);

    assert.strictEqual(parsed.repeat, null, `"${title}" was read as a rule`);
    assert.strictEqual(parsed.title, title, `"${title}" lost a word`);
  }

  // Said with the keyword, the same sentences are rules.
  assert.strictEqual(read("Report every week").repeat.frequency, "weekly");
  assert.strictEqual(read("Digest every day").repeat.frequency, "daily");
});

test("the rule is marked where it was found", () => {
  const marks = read("Standup every monday").marks.filter((mark) => mark.kind === "repeat");
  assert.strictEqual(marks.length, 1);
  assert.strictEqual("Standup every monday".slice(marks[0].start, marks[0].end), "every monday");
});

/**
 * ⚠️ THE ITALIAN FOR "weekdays" STARTS WITH A SPELLING OF `day`. "giorni
 * feriali" would be read as a daily rule with "feriali" left in the title if
 * the units were tried first, which is why they are not.
 */
test("the rule in the other two languages", () => {
  const it = (text) => read(text, { locale: "it", words: WORDS.it });
  assert.strictEqual(it("Report ogni settimana").repeat.frequency, "weekly");
  assert.strictEqual(it("Report ogni settimana").title, "Report");
  assert.strictEqual(it("Report ogni 2 mesi").repeat.interval, 2);
  assert.deepStrictEqual(it("Standup ogni lunedì").repeat.weekdays, [1]);
  assert.deepStrictEqual(it("Standup ogni lunedì e giovedì").repeat.weekdays, [1, 4]);

  const feriali = it("Posta ogni giorni feriali");
  assert.deepStrictEqual(feriali.repeat.weekdays, [1, 2, 3, 4, 5]);
  assert.strictEqual(feriali.title, "Posta");

  const es = (text) => read(text, { locale: "es", words: WORDS.es });
  assert.strictEqual(es("Informe cada semana").repeat.frequency, "weekly");
  assert.deepStrictEqual(es("Reunión todos los lunes").repeat.weekdays, [1]);
  assert.strictEqual(es("Reunión todos los lunes").title, "Reunión");
});

// ───────────────────────────────────────────────────────────── p1 as a priority

test("p1 through p4 say what !1 through !4 say", () => {
  assert.strictEqual(read("Books p1").priority, "urgent");
  assert.strictEqual(read("Books p2").priority, "high");
  assert.strictEqual(read("Books p3").priority, "medium");
  assert.strictEqual(read("Books p4").priority, "low");
  assert.strictEqual(read("Books P1").priority, "urgent");
  assert.strictEqual(read("Books p1").title, "Books");
});

test("and the last one still wins", () => {
  assert.strictEqual(read("Books p3 and then p1").priority, "urgent");
  assert.strictEqual(read("Books !3 p1").priority, "urgent");
});

test("a p that is part of a word is a word", () => {
  assert.strictEqual(read("Order chip1 today").priority, null);
  assert.strictEqual(read("Order p12 today").priority, null);
  assert.strictEqual(read("Order p12 today").title, "Order p12");
  assert.strictEqual(read("Order p5 today").priority, null);
  assert.strictEqual(read("Order the parts").priority, null);
  assert.strictEqual(read("Order the parts").title, "Order the parts");
});

test("a p inside an address is part of the address", () => {
  const parsed = read("Read https://example.org/p1/notes");
  assert.strictEqual(parsed.priority, null);
  assert.strictEqual(parsed.title, "Read https://example.org/p1/notes");
});

// ─────────────────────────────────────────── weeks, months and named days
//
// 2026-08-18 is a Tuesday: the Monday week runs 17–23, the Sunday week 16–22
// and the Saturday week 15–21.

test("next week is the reader's next first day, this week its last", () => {
  const at = (text, weekStart) => read(text, { weekStart }).dueDate;

  assert.strictEqual(at("Books next week", 1), "2026-08-24");
  assert.strictEqual(at("Books this week", 1), "2026-08-23");
  assert.strictEqual(at("Books next week", 7), "2026-08-23");
  assert.strictEqual(at("Books this week", 7), "2026-08-22");
  assert.strictEqual(at("Books next week", 6), "2026-08-22");
  assert.strictEqual(at("Books this week", 6), "2026-08-21");
  // Nothing passed is a Monday reader.
  assert.strictEqual(at("Books next week", undefined), "2026-08-24");
});

test("next month is its 1st, this month and end of month its last day", () => {
  assert.strictEqual(read("Books next month").dueDate, "2026-09-01");
  assert.strictEqual(read("Books this month").dueDate, "2026-08-31");
  assert.strictEqual(read("Books end of the month").dueDate, "2026-08-31");
  assert.strictEqual(read("Books eom").title, "Books");
  // A bare "month" is still a word.
  assert.strictEqual(read("Books of the month").dueDate, null);
});

test("the day after tomorrow", () => {
  assert.strictEqual(read("Books day after tomorrow").dueDate, "2026-08-20");
  assert.strictEqual(read("Books day after tomorrow").title, "Books");
});

test("next may follow what it qualifies, and this may not", () => {
  assert.strictEqual(read("Books monday next").dueDate, "2026-08-24");
  assert.strictEqual(read("Books week next").dueDate, "2026-08-24");
  // A postfix "this" would eat a word out of an ordinary sentence.
  const sentence = read("Call Bob friday this is urgent");
  assert.strictEqual(sentence.dueDate, "2026-08-21");
  assert.strictEqual(sentence.title, "Call Bob this is urgent");
});

test("a postfix next before another English word is prose", () => {
  const steps = read("Discuss friday next steps");
  assert.deepStrictEqual([steps.dueDate, steps.title], ["2026-08-21", "Discuss next steps"]);
  const cafe = read("Meet monday next to the cafe");
  assert.deepStrictEqual([cafe.dueDate, cafe.title], ["2026-08-24", "Meet next to the cafe"]);
  const bob = read("Plan the week next to Bob");
  assert.deepStrictEqual([bob.dueDate, bob.title], [null, "Plan the week next to Bob"]);
  // Italian puts it after the day, words following or not.
  const it = read("Riunione lunedì prossimo con Mario", { locale: "it", words: WORDS.it });
  assert.deepStrictEqual([it.dueDate, it.title], ["2026-08-24", "Riunione con Mario"]);
});

// ─────────────────────────────────────────────────────── times of day

test("a time of day is a time beside a date or a clock, or after this", () => {
  const morning = read("Books tomorrow morning");
  assert.deepStrictEqual([morning.dueDate, morning.dueTime, morning.title], ["2026-08-19", "09:00", "Books"]);
  const evening = read("Call mum this evening");
  assert.deepStrictEqual([evening.dueDate, evening.dueTime, evening.title], ["2026-08-18", "18:00", "Call mum"]);
  const noon = read("Call at noon tomorrow");
  assert.deepStrictEqual([noon.dueDate, noon.dueTime, noon.title], ["2026-08-19", "12:00", "Call"]);
  assert.strictEqual(read("Books friday afternoon").dueTime, "15:00");
});

test("a bare time of day is a noun", () => {
  for (const sentence of ["Morning standup", "Watch the evening news", "Lunch at noon", "Call mum in the evening", "Books afternoon"]) {
    const parsed = read(sentence);
    assert.deepStrictEqual([parsed.dueDate, parsed.dueTime, parsed.title], [null, null, sentence], sentence);
  }
  const it = read("Chiamare di mattina", { locale: "it", words: WORDS.it });
  assert.deepStrictEqual([it.dueTime, it.title], [null, "Chiamare di mattina"]);
});

test("tonight's own spellings are tonight, not this evening", () => {
  const fr = read("Appeler ce soir", { locale: "fr", words: WORDS.fr });
  assert.deepStrictEqual([fr.dueDate, fr.dueTime, fr.title], ["2026-08-18", "20:00", "Appeler"]);
  const de = read("Anrufen heute abend", { locale: "de", words: WORDS.de });
  assert.deepStrictEqual([de.dueDate, de.dueTime, de.title], ["2026-08-18", "20:00", "Anrufen"]);
  const pt = read("Ligar hoje à noite", { locale: "pt-BR", words: WORDS["pt-BR"] });
  assert.deepStrictEqual([pt.dueTime, pt.title], ["20:00", "Ligar"]);
});

test("a clock beside it wins, on the afternoon side when the day part is", () => {
  assert.strictEqual(read("Books tomorrow morning 7:30").dueTime, "07:30");
  assert.strictEqual(read("Books tomorrow afternoon at 3").dueTime, "15:00");
  assert.strictEqual(read("Books evening at 7-8").dueTime, "19:00");
  assert.strictEqual(read("Books evening at 7-8").dueTimeEnd, "20:00");
  assert.strictEqual(read("Books evening at 7am").dueTime, "07:00");
  assert.strictEqual(read("Books tonight at 9").dueTime, "21:00");
  assert.strictEqual(read("Books tonight 21:00").dueTime, "21:00");
});

// ─────────────────────────────────────────────────────── from now, how long

test("in N hours or minutes is a moment from now, rounded to five minutes", () => {
  const soon = read("Books in 2 hours");
  assert.deepStrictEqual([soon.dueDate, soon.dueTime, soon.title], ["2026-08-18", "11:30", "Books"]);
  assert.strictEqual(read("Books in 45 min").dueTime, "10:15");
  assert.strictEqual(read("Books in an hour").dueTime, "10:30");
  assert.strictEqual(read("Books in 1 hour", { now: new Date(2026, 7, 18, 9, 32) }).dueTime, "10:30");
  const late = read("Books in 20h");
  assert.deepStrictEqual([late.dueDate, late.dueTime], ["2026-08-19", "05:30"]);
  // Days are still days.
  assert.strictEqual(read("Books in 2 days").dueTime, null);
});

test("for N hours or minutes is a length", () => {
  assert.strictEqual(read("Books for 2 hours").dueDuration, 120);
  assert.strictEqual(read("Books for 2 hours").title, "Books");
  assert.strictEqual(read("Books 10:00 for 1h30").dueDuration, 90);
  assert.strictEqual(read("Books 10:00 for 1h30").dueTime, "10:00");
  assert.strictEqual(read("Books for 45m").dueDuration, 45);
  assert.strictEqual(read("Books for an hour").dueDuration, 60);
});

test("for without an amount and a unit is a word", () => {
  for (const sentence of ["Buy flowers for mum", "Book a table for 2 people", "Books for 2 days", "Books for 2 min"]) {
    const parsed = read(sentence);
    assert.strictEqual(parsed.dueDuration, null, sentence);
    assert.strictEqual(parsed.title, sentence, sentence);
  }
});

// ─────────────────────────────────────────────────────────── reminders

test("remind and a clock rings on the due day, or today", () => {
  const dated = read("Books tomorrow remind 9:00");
  assert.deepStrictEqual(dated.reminder, { date: "2026-08-19", time: "09:00" });
  assert.strictEqual(dated.dueTime, null, "the reminder's clock became the task's");
  assert.strictEqual(dated.title, "Books");

  // ⚠️ 9:00 has gone at 9:30: the next one is tomorrow's.
  const undated = read("Books remind 9:00");
  assert.deepStrictEqual(undated.reminder, { date: "2026-08-19", time: "09:00" });
  assert.strictEqual(undated.dueDate, null);

  assert.deepStrictEqual(read("Books remind me at 11").reminder, { date: "2026-08-18", time: "11:00" });
  // A date that was typed is kept, gone or not.
  assert.deepStrictEqual(read("Books today remind 9:00").reminder, { date: "2026-08-18", time: "09:00" });
});

test("remind and an offset needs a due date and a listed offset", () => {
  const offset = read("Books tomorrow 10:00 remind 1 hour before");
  assert.deepStrictEqual(offset.reminder, { offset: 60 });
  assert.strictEqual(offset.dueTime, "10:00");
  assert.strictEqual(offset.title, "Books");
  assert.deepStrictEqual(read("Books tomorrow remind 1 day before").reminder, { offset: 1440 });
  assert.deepStrictEqual(read("Books tomorrow remind 30m before").reminder, { offset: 30 });

  // No date: an offset would never ring, so the words stay.
  const undated = read("Books remind 30 min before");
  assert.strictEqual(undated.reminder, null);
  assert.strictEqual(undated.title, "Books remind 30 min before");
  assert.strictEqual(read("Books remind 10m before").title, "Books remind 10m before");
  // Not one of TaskReminder::OFFSETS.
  const odd = read("Books tomorrow remind 10m before");
  assert.strictEqual(odd.reminder, null);
  assert.strictEqual(odd.title, "Books remind 10m before");
});

test("remind is a word unless a clock or an offset follows", () => {
  const parsed = read("Remind me to call mum");
  assert.strictEqual(parsed.reminder, null);
  assert.strictEqual(parsed.title, "Remind me to call mum");
  assert.strictEqual(read("Reminder email").title, "Reminder email");
  assert.strictEqual(read("Books #remind tomorrow").reminder, null);
});

test("a rejected reminder stays in the title", () => {
  const first = read("Books tomorrow remind 9:00");
  const mark = first.marks.find((one) => one.kind === "reminder");
  const again = read("Books tomorrow remind 9:00", { rejected: [mark.key] });
  assert.strictEqual(again.reminder, null);
  assert.strictEqual(again.dueTime, null, "a kept token is closed to the clock rule");
  assert.strictEqual(again.title, "Books remind 9:00");
});

test("a kept token is text: no other rule reads inside it", () => {
  const keep = (text, kind) => {
    const mark = read(text).marks.find((one) => one.kind === kind);
    return read(text, { rejected: [mark.key] });
  };

  const label = keep("Books #tomorrow", "new-label");
  assert.deepStrictEqual([label.title, label.dueDate, label.newLabels], ["Books #tomorrow", null, []]);
  const reminder = keep("Call remind 9:00", "reminder");
  assert.deepStrictEqual([reminder.title, reminder.dueDate, reminder.dueTime], ["Call remind 9:00", null, null]);
  const repeat = keep("Standup every monday", "repeat");
  assert.deepStrictEqual([repeat.title, repeat.dueDate, repeat.repeat], ["Standup every monday", null, null]);
  const date = keep("Books next monday", "date");
  assert.deepStrictEqual([date.title, date.dueDate], ["Books next monday", null]);
});

// ───────────────────────────────────────────────── the new rules, translated

test("Italian: dopodomani, prossimo after, parts of the day, ore, per, ricordami", () => {
  const it = (text, extra = {}) => read(text, { locale: "it", words: WORDS.it, ...extra });

  assert.strictEqual(it("Libri dopodomani").dueDate, "2026-08-20");
  assert.strictEqual(it("Libri lunedì prossimo").dueDate, "2026-08-24");
  assert.strictEqual(it("Libri lunedì prossimo").title, "Libri");
  assert.strictEqual(it("Libri settimana prossima").dueDate, "2026-08-24");
  assert.strictEqual(it("Libri la prossima settimana", { weekStart: 7 }).dueDate, "2026-08-23");
  assert.strictEqual(it("Libri mese prossimo").dueDate, "2026-09-01");
  assert.strictEqual(it("Libri fine mese").dueDate, "2026-08-31");
  assert.deepStrictEqual([it("Libri domani mattina").dueDate, it("Libri domani mattina").dueTime], ["2026-08-19", "09:00"]);
  assert.strictEqual(it("Libri pomeriggio alle 3").dueTime, "15:00");
  assert.strictEqual(it("Libri domani mezzogiorno").dueTime, "12:00");

  // No stray "alle" or article left behind.
  const twice = it("Chiamare alle ore 10");
  assert.deepStrictEqual([twice.dueTime, twice.title], ["10:00", "Chiamare"]);
  const article = it("Report la prossima settimana");
  assert.deepStrictEqual([article.dueDate, article.title], ["2026-08-24", "Report"]);

  // ⚠️ `ore` is both `at` and `hour`.
  const soon = it("Libri tra 2 ore");
  assert.deepStrictEqual([soon.dueTime, soon.title], ["11:30", "Libri"]);
  const clock = it("Libri ore 10");
  assert.deepStrictEqual([clock.dueTime, clock.title], ["10:00", "Libri"]);
  const both = it("Libri ore 10 per 2 ore");
  assert.deepStrictEqual([both.dueTime, both.dueDuration, both.title], ["10:00", 120, "Libri"]);
  assert.strictEqual(it("Libri per 30 minuti").dueDuration, 30);
  assert.strictEqual(it("Comprare fiori per mamma").title, "Comprare fiori per mamma");

  assert.deepStrictEqual(it("Libri domani ricordami alle 9").reminder, { date: "2026-08-19", time: "09:00" });
  assert.deepStrictEqual(it("Libri domani ricordami 1 ora prima").reminder, { offset: 60 });
  assert.strictEqual(it("Libri ricordami 1 ora prima").title, "Libri ricordami 1 ora prima");
});

test("Spanish: pasado mañana, que viene, por la mañana, horas, durante, recuérdame", () => {
  const es = (text) => read(text, { locale: "es", words: WORDS.es });

  assert.strictEqual(es("Libros pasado mañana").dueDate, "2026-08-20");
  assert.strictEqual(es("Libros pasado mañana").title, "Libros");
  assert.strictEqual(es("Libros el lunes próximo").dueDate, "2026-08-24");
  assert.strictEqual(es("Libros el lunes próximo").title, "Libros");
  assert.deepStrictEqual([es("Informe la semana que viene").dueDate, es("Informe la semana que viene").title], ["2026-08-24", "Informe"]);
  assert.strictEqual(es("Llamar el lunes que viene").title, "Llamar");
  assert.strictEqual(es("Libros semana que viene").dueDate, "2026-08-24");
  assert.strictEqual(es("Libros fin de mes").dueDate, "2026-08-31");

  // ⚠️ "mañana por la mañana": tomorrow, in the morning.
  const morning = es("Libros mañana por la mañana");
  assert.deepStrictEqual([morning.dueDate, morning.dueTime, morning.title], ["2026-08-19", "09:00", "Libros"]);
  // ...and the morning alone is today's, not tomorrow.
  const today = es("Correr por la mañana");
  assert.deepStrictEqual([today.dueDate, today.dueTime, today.title], ["2026-08-18", "09:00", "Correr"]);
  assert.strictEqual(es("Libros por la tarde a las 4").dueTime, "16:00");
  assert.strictEqual(es("Libros mañana mediodía").dueTime, "12:00");

  assert.strictEqual(es("Libros en 2 horas").dueTime, "11:30");
  assert.strictEqual(es("Libros durante 2 horas").dueDuration, 120);
  assert.strictEqual(es("Libros por 30 minutos").dueDuration, 30);
  assert.strictEqual(es("Flores por mamá").title, "Flores por mamá");

  assert.deepStrictEqual(es("Libros mañana recuérdame a las 9").reminder, { date: "2026-08-19", time: "09:00" });
  assert.deepStrictEqual(es("Libros mañana recuérdame 1 hora antes").reminder, { offset: 60 });
});

test("the other hand-written tables read the same rules", () => {
  const at = (locale, text) => read(text, { locale, words: WORDS[locale] });

  assert.strictEqual(at("fr", "Livres après-demain").dueDate, "2026-08-20");
  assert.strictEqual(at("fr", "Livres lundi prochain").dueDate, "2026-08-24");
  assert.strictEqual(at("fr", "Livres dans 2 heures").dueTime, "11:30");
  assert.strictEqual(at("de", "Bücher übermorgen").dueDate, "2026-08-20");
  assert.strictEqual(at("de", "Bücher nächste Woche").dueDate, "2026-08-24");
  assert.deepStrictEqual([at("de", "Bücher morgen früh").dueDate, at("de", "Bücher morgen früh").dueTime], ["2026-08-19", "09:00"]);
  assert.strictEqual(at("pt-BR", "Livros depois de amanhã").dueDate, "2026-08-20");
  assert.strictEqual(at("pt-BR", "Livros semana que vem").dueDate, "2026-08-24");
  assert.strictEqual(at("nl", "Boeken overmorgen").dueDate, "2026-08-20");
  assert.strictEqual(at("nl", "Boeken volgende week").dueDate, "2026-08-24");
});

/** ⚠️ Romanian `luni` is Monday AND "months". */
test("Romanian luni: a weekday alone, a unit after a count", () => {
  const ro = (text) => read(text, { locale: "ro", words: WORDS.ro });

  assert.deepStrictEqual(ro("Cărți fiecare luni").repeat, { frequency: "weekly", interval: 1, weekdays: [1] });
  assert.deepStrictEqual(ro("Cărți la fiecare 2 luni").repeat, { frequency: "monthly", interval: 2, weekdays: [] });
  assert.strictEqual(ro("Cărți peste 2 luni").dueDate, "2026-10-18");
  assert.strictEqual(ro("Cărți luni viitoare").dueDate, "2026-08-24");
});

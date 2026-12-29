import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

import { browserScript } from "./helpers/typescript.mjs";

/**
 * What quick add sends, where it sends it, and what a change of board costs.
 *
 * The pure half of quick add — `packages/ui/components/app/quickAdd/quickAddCalc.ts`,
 * which is Tier A: no DOM, no window, no translator, so it is evaluated against
 * no stubs at all and its members are read straight out of the body.
 *
 * ⚠️ THE SUBJECT MOVED IN ROUND 4b-ii AND THE QUESTION DID NOT.
 * `web/quickAdd/box.ts` published these same functions on
 * `window.TasksQuickAdd`, above its own DOM guard, until the commit that
 * flipped the box to React deleted it. Every one of them is `quickAddCalc.ts`
 * now, and `web/chrome/quickAddStore.ts` — the module that actually sends what
 * this file measures — imports them from there. One signature changed with the
 * move and is driven below: `defaultSentence` takes the day-word table as a
 * parameter rather than reading `win.TASKS_QUICK_WORDS`, because Tier A reaches
 * no global. Nothing else about what is asked here changed.
 *
 * ⚠️ AND THIS FILE STAYS HERE RATHER THAN MOVING TO vitest, because its subject
 * is that arithmetic AND the real `quickAdd/parse.ts` beside it — the round
 * trip at the foot, where what the menu WRITES is handed to the parser that
 * READS it. That module has its own 1,071-line suite in this directory, and a
 * stub of it would test one half against a second copy of the other's rules.
 * `tests/js/helpers/typescript.mjs` is what keeps both of them real on this
 * side of the line. Same bargain `tasks-offline-edit.test.mjs` struck.
 *
 * ⚠️ THE TWO MODULES GO INTO TWO `new Function` BODIES NOW, NOT ONE.
 * `box.ts` `import`ed `parse` as a value, so parse.ts's source had to be
 * hoisted into the same scope ahead of it — and wrapped in an IIFE, because the
 * two files each declared their own `ymd` and `hhmm` and, concatenated bare,
 * box.ts's later declarations won the shared binding SILENTLY: `parse()` called
 * its own `hhmm(hour, minute)`, got box.ts's `hhmm(minutes)`, and a refused
 * "10:30-10:32" came back reading "00:10". `quickAddCalc.ts` imports nothing
 * from the parser, so the two never share a scope and that collision cannot
 * arise. Each is evaluated on its own and hands back what it exports.
 */

/**
 * The two tables the seeded sentence is composed from.
 *
 * ⚠️ A CONSTANT RATHER THAN A WINDOW PROPERTY. `box.ts`'s
 * `defaultSentence()` read `win.TASKS_QUICK_WORDS`, so this harness published
 * the table onto its stub window and the one test that varies it mutated that
 * window. `quickAddCalc.defaultSentence()` takes the table as its second
 * argument — the caller, today `web/chrome/quickAddStore.ts`, already holds the
 * answer from `GET /tasks/quick-add/boards` — so the tables travel as values
 * and no test has to put a global back. English here; the parity of the three
 * locales is TasksTranslationsTest's job.
 */
const WORDS = { today: "today", tomorrow: "tomorrow|tmrw" };

/**
 * The parser, evaluated as a script, and quick add's arithmetic beside it.
 *
 * ⚠️ NEITHER TAKES A `window` OR A `document` ANY MORE, which is not a stub
 * being dropped but two modules that no longer reach for one.
 * `quickAdd/parse.ts` has been pure since it stopped being
 * `window.TasksQuickAddParse`, and `quickAddCalc.ts` is Tier A. The old
 * harness's stub pair existed for `box.ts`, whose `getElementById` guard it
 * tripped on purpose to get the pure half without the wiring; there is no
 * wiring left to duck.
 */
function load() {
  const parser = new Function(
    browserScript(readFileSync("packages/ui/components/app/quickAdd/parse.ts", "utf8"))
      + "\nreturn { forgetLocales, PRIORITIES, SIGILS, TONIGHT_HOUR, spellings, ymd, keyFor, parse };"
  )();

  const qa = new Function(
    browserScript(readFileSync("packages/ui/components/app/quickAdd/quickAddCalc.ts", "utf8"))
      + "\nreturn { PERSONAL, LENGTHS, isPersonalId, payloadFor, revalidate, tokenFor,"
      + " sectionPick, destinationFor, destinationName, splitPaste, listContinuation, defaultSentence,"
      + " defaultLength, lengthGoneFrom, lengthForNewTime, fittingLength };"
  )();

  return { qa: qa, parser: parser };
}

const loaded = load();
const qa = loaded.qa;
const parser = loaded.parser;

/** What the parser hands over, with nothing found. */
const NOTHING = {
  title: "Books",
  dueDate: null,
  dueTime: null,
  dueTimeEnd: null,
  dueDuration: null,
  priority: null,
  assignee: null,
  board: null,
  section: null,
  labels: [],
  newLabels: [],
  repeat: null,
  marks: [],
  pending: null,
  // ⚠️ FALSE, NOT ABSENT: "said nothing about length" is a different answer
  // from "asked for a length this box will not honour".
  dueRangeRefused: false,
};

// ───────────────────────────────────────────────────────── the personal id

/**
 * ⚠️ `endpointFor()` MOVED OUT OF THIS FILE — round 2's port-shape fix put it
 * in `resources/js/web/chrome/quickAddStore.ts`, the one web-only caller,
 * since an endpoint string is an HTTP concern a Tauri or React Native port
 * has no reason to share. Its behaviour is covered end to end by
 * `quickAddStore.test.ts` (posts to `/personal/items` and `/spaces/{id}/items`).
 * `isPersonalId()` stayed here — it is still Tier A, read by the state
 * machine itself, not only by the endpoint.
 */
test("a personal board is recognised however it is spelt", () => {
  assert.strictEqual(qa.isPersonalId(qa.PERSONAL), true);
  // Another workspace's "My tasks" is the same endpoint; the workspace
  // rides in the body, never in the path.
  assert.strictEqual(qa.isPersonalId("personal:12"), true);
  assert.strictEqual(qa.isPersonalId(12), false);
  assert.strictEqual(qa.isPersonalId(null), false);
});

// ────────────────────────────────────────────────────────────── the payload

/**
 * ⚠️ ABSENT RATHER THAN NULL. The service reads an absent key as "nothing
 * said" and a null as an instruction, so a composer that sends every key with
 * nothing in it is making claims it does not mean.
 */
test("a bare task sends a title and nothing else", () => {
  assert.deepStrictEqual(qa.payloadFor(NOTHING, null), { title: "Books" });
});

test("everything that was found travels, and only that", () => {
  const payload = qa.payloadFor({
    ...NOTHING,
    dueDate: "2026-08-19",
    dueTime: "10:30",
    priority: "urgent",
    assignee: { id: 7, name: "Mario Rossi" },
    section: { id: 11, name: "Doing" },
    labels: [{ id: 1, name: "urgent" }, { id: 2, name: "grants" }],
    newLabels: ["invented"],
  }, "one-attempt");

  assert.deepStrictEqual(payload, {
    title: "Books",
    due_date: "2026-08-19",
    due_time: "10:30",
    priority: "urgent",
    assigned_to: 7,
    section_id: 11,
    label_ids: [1, 2],
    new_labels: ["invented"],
    client_token: "one-attempt",
  });
});

/**
 * ⚠️ A LENGTH, NOT AN END. The column is `duration_minutes`, so the arithmetic
 * "10:30-11:00" implies is done in the parser rather than by the server
 * reading a second clock face.
 */
test("a range travels as minutes, and the end time does not travel at all", () => {
  const payload = qa.payloadFor({
    ...NOTHING,
    dueDate: "2026-08-19",
    dueTime: "10:30",
    dueTimeEnd: "11:00",
    dueDuration: 30,
  }, null);

  assert.deepStrictEqual(payload, {
    title: "Books",
    due_date: "2026-08-19",
    due_time: "10:30",
    duration_minutes: 30,
  });
});

/**
 * ⚠️ THE DAYS ARE A CSV STRING ON THE WIRE and an array in the parser, because
 * `task_recurrences.weekdays` holds '1,4' and TaskRequest validates that
 * expression. An array would be refused; the empty string would be too, which
 * is why a rule naming no days sends no key at all.
 */
test("a repeat rule travels in the shape the column holds", () => {
  const days = qa.payloadFor({
    ...NOTHING,
    repeat: { frequency: "weekly", interval: 1, weekdays: [1, 4] },
  }, null);

  assert.deepStrictEqual(days.repeat, { frequency: "weekly", interval: 1, weekdays: "1,4" });

  const plain = qa.payloadFor({
    ...NOTHING,
    repeat: { frequency: "monthly", interval: 2, weekdays: [] },
  }, null);

  assert.deepStrictEqual(plain.repeat, { frequency: "monthly", interval: 2 });
  assert.strictEqual("weekdays" in plain.repeat, false);
});

test("no rule sends no key", () => {
  assert.strictEqual("repeat" in qa.payloadFor(NOTHING, null), false);
});

test("a time with no range and no default carries no length", () => {
  const payload = qa.payloadFor({ ...NOTHING, dueTime: "10:30" }, null);

  assert.strictEqual("duration_minutes" in payload, false);
});

// ───────────────────────────────────── the length a reader never typed

/**
 * ⚠️ SPENT BESIDE A TIME AND NOWHERE ELSE. A length hangs off `due_time`, so a
 * default one must never be what puts a clock on a task: work filed under a day
 * stays filed under a day.
 */
test("the reader's default length is spent on a time they typed", () => {
  const timed = qa.payloadFor(
    { ...NOTHING, dueDate: "2026-08-19", dueTime: "10:30" },
    null,
    null,
    { due: null, priority: null, duration: 30 }
  );

  assert.strictEqual(timed.duration_minutes, 30);

  const dayOnly = qa.payloadFor(
    { ...NOTHING, dueDate: "2026-08-19" },
    null,
    null,
    { due: null, priority: null, duration: 30 }
  );

  assert.strictEqual("duration_minutes" in dayOnly, false);
  assert.strictEqual("due_time" in dayOnly, false);
});

/** ⚠️ WHAT THE SENTENCE SAYS WINS. A range typed out is not a default's to move. */
test("a typed range is left alone", () => {
  const payload = qa.payloadFor(
    { ...NOTHING, dueTime: "10:30", dueTimeEnd: "12:00", dueDuration: 90 },
    null,
    null,
    { due: null, priority: null, duration: 15 }
  );

  assert.strictEqual(payload.duration_minutes, 90);
});

/**
 * ⚠️ THE RULE `lengthsFrom` APPLIES TO THE ROW, applied to the payload: 23:50
 * plus half an hour is tomorrow, and a range the box would refuse to write is
 * not one the payload may send behind its back.
 */
test("a default length that runs past midnight is not spent", () => {
  const payload = qa.payloadFor(
    { ...NOTHING, dueTime: "23:50" },
    null,
    null,
    { due: null, priority: null, duration: 30 }
  );

  assert.strictEqual("duration_minutes" in payload, false);
});

/**
 * ⚠️ BUT A BLOCK THAT ENDS ON MIDNIGHT IS A BLOCK, and the agenda's own
 * composer files one — so the payload's rule is the COLUMN's rule, not the
 * sentence's. What the length row refuses is a range it cannot WRITE, "24:00"
 * being a time nobody types; that is a fact about spelling, not about storage.
 */
test("a length that ends exactly at midnight is spent", () => {
  const payload = qa.payloadFor(
    { ...NOTHING, dueTime: "23:30" },
    null,
    null,
    { due: null, priority: null, duration: 30 }
  );

  assert.strictEqual(payload.duration_minutes, 30);
  assert.strictEqual(qa.fittingLength("23:30", 30), 30);
  assert.strictEqual(qa.fittingLength("23:50", 30), 0);
});

/**
 * ⚠️ A REFUSED RANGE IS NOT A SILENCE. "10:30-10:32" is somebody saying how
 * long and being told no — the text stays in the title where they can see it —
 * so answering it with a default half hour would overrule the one thing they
 * did say about length.
 */
test("a range the parser refused is not answered with a default", () => {
  const payload = qa.payloadFor(
    { ...NOTHING, dueTime: "10:30", dueRangeRefused: true },
    null,
    null,
    { due: null, priority: null, duration: 30 }
  );

  assert.strictEqual("duration_minutes" in payload, false);
});

/**
 * ⚠️ AND THE ROUND TRIP, because the flag is only worth anything if the parser
 * actually raises it on the sentence this claims it does.
 */
test("the parser raises the flag on a range it will not honour", () => {
  const refused = parser.parse("Standup 10:30-10:32", { spaces: [], now: new Date(2026, 7, 19) });

  assert.strictEqual(refused.dueTime, "10:30");
  assert.strictEqual(refused.dueDuration, null);
  assert.strictEqual(refused.dueRangeRefused, true);

  const honoured = parser.parse("Standup 10:30-11:00", { spaces: [], now: new Date(2026, 7, 19) });

  assert.strictEqual(honoured.dueDuration, 30);
  assert.strictEqual(honoured.dueRangeRefused, false);

  const silent = parser.parse("Standup 10:30", { spaces: [], now: new Date(2026, 7, 19) });

  assert.strictEqual(silent.dueRangeRefused, false);
});

// ────────────────────────── a length the reader took back out

/**
 * ⚠️ IT LATCHES. Deleting "-11:00" leaves a time with no length, and every
 * keystroke after it looks identical — so "they removed one" has to be
 * remembered rather than re-derived from the sentence on screen.
 */
test("a length deleted by hand is remembered, and no default replaces it", () => {
  const had = { ...NOTHING, dueTime: "10:30", dueDuration: 30 };
  const gone = { ...NOTHING, dueTime: "10:30" };

  assert.strictEqual(qa.lengthGoneFrom(had, gone, false), true);
  // Still true a keystroke later, when the parse before it no longer says so.
  assert.strictEqual(qa.lengthGoneFrom(gone, gone, true), true);
});

/** ⚠️ AND IT LATCHES OFF: saying a length again, or taking the time out. */
test("the latch clears when the sentence speaks again", () => {
  const timed = { ...NOTHING, dueTime: "10:30" };

  assert.strictEqual(qa.lengthGoneFrom(timed, { ...timed, dueDuration: 45 }, true), false);
  assert.strictEqual(qa.lengthGoneFrom(timed, NOTHING, true), false);
  // Nothing was ever there to remove.
  assert.strictEqual(qa.lengthGoneFrom(NOTHING, timed, false), false);
  assert.strictEqual(qa.lengthGoneFrom(null, timed, false), false);
});

/**
 * ⚠️ ONE RULE FOR BOTH PLACES A TIME CAN BE GIVEN — the picker's clock faces
 * and the payload. Two would mean deleting "-11:00" stuck on one path and was
 * undone on the other.
 */
test("what the sentence says wins, then what was removed, then the default", () => {
  const defaults = { due: null, priority: null, duration: 30 };

  // The sentence's own length is kept: moving a one-hour block from ten to
  // eleven has not stopped meaning an hour.
  assert.strictEqual(qa.lengthForNewTime(60, defaults, false), 60);
  assert.strictEqual(qa.lengthForNewTime(60, defaults, true), 60);

  // Nothing said, nothing removed: the reader's own default.
  assert.strictEqual(qa.lengthForNewTime(null, defaults, false), 30);

  // Nothing said because they took it out: no length at all.
  assert.strictEqual(qa.lengthForNewTime(null, defaults, true), 0);
  assert.strictEqual(qa.lengthForNewTime(0, defaults, true), 0);

  // No default to spend either way.
  assert.strictEqual(qa.lengthForNewTime(null, null, false), 0);
});

/** ⚠️ CHECKED AGAINST THE BOX'S OWN LENGTHS, never trusted as it arrives. */
test("a length nothing offers is no default at all", () => {
  assert.strictEqual(qa.defaultLength({ duration: 37 }), 0);
  assert.strictEqual(qa.defaultLength({ duration: null }), 0);
  assert.strictEqual(qa.defaultLength(null), 0);
  assert.strictEqual(qa.defaultLength({ duration: "30" }), 30);

  qa.LENGTHS.forEach((minutes) => {
    assert.strictEqual(qa.defaultLength({ duration: minutes }), minutes);
  });
});

test("ids travel as numbers whatever the vocabulary carried", () => {
  const payload = qa.payloadFor({
    ...NOTHING,
    assignee: { id: "7", name: "Mario" },
    section: { id: "11", name: "Doing" },
    labels: [{ id: "1", name: "urgent" }],
  }, null);

  assert.strictEqual(payload.assigned_to, 7);
  assert.strictEqual(payload.section_id, 11);
  assert.deepStrictEqual(payload.label_ids, [1]);
});

test("an empty token is no token", () => {
  assert.strictEqual("client_token" in qa.payloadFor(NOTHING, ""), false);
  assert.strictEqual("client_token" in qa.payloadFor(NOTHING, null), false);
});

// ──────────────────────────────────────────────────────── the destination

const BOARDS = [
  { id: "personal", name: "My tasks", spaceId: null },
  { id: 4, name: "Ops", spaceId: 4 },
  { id: 5, name: "Fundraising", spaceId: 5 },
];

test("what /board named wins over everything", () => {
  assert.strictEqual(qa.destinationFor(BOARDS[2], 4, BOARDS).id, 5);
});

test("otherwise the board the page is showing", () => {
  assert.strictEqual(qa.destinationFor(null, 4, BOARDS).id, 4);
  assert.strictEqual(qa.destinationFor(null, "4", BOARDS).id, 4);
});

/**
 * ⚠️ A board page can be open to somebody who may only READ it, and that board
 * is not in this list. Defaulting to a destination whose create answers 403 is
 * a box that fails on Enter rather than one that says where it is going.
 */
test("a board the reader cannot write in falls back to their own", () => {
  assert.strictEqual(qa.destinationFor(null, 99, BOARDS).id, "personal");
});

test("no page board at all falls back to their own", () => {
  assert.strictEqual(qa.destinationFor(null, null, BOARDS).id, "personal");
  assert.strictEqual(qa.destinationFor(null, undefined, BOARDS).id, "personal");
});

test("nowhere to file is an answer, not a crash", () => {
  assert.strictEqual(qa.destinationFor(null, 4, []), null);
});

// ─────────────────────────────────────────────────────── changing board

/**
 * ⚠️ THE SHARP EDGE OF THE WHOLE FEATURE. @who, #label and >column are all
 * resolved against ONE board, and switching board invalidates them — silently
 * posting the task without them is what this exists to prevent.
 */
test("a person the new board cannot see is reported", () => {
  const before = { ...NOTHING, assignee: { id: 7, name: "Mario Rossi" } };
  const after = { ...NOTHING, assignee: null };

  assert.deepStrictEqual(qa.revalidate(before, after), [
    { kind: "assignee", name: "Mario Rossi" },
  ]);
});

test("a column the new board does not have is reported", () => {
  const before = { ...NOTHING, section: { id: 11, name: "Doing" } };

  assert.deepStrictEqual(qa.revalidate(before, NOTHING), [
    { kind: "section", name: "Doing" },
  ]);
});

/**
 * ⚠️ Reported even though the text then reads as a label to CREATE. "urgent is
 * not a label on that board" and a chip that now says NEW are the same fact
 * from two directions, and the reader should meet it before the task is made.
 */
test("a label the new board does not have is reported", () => {
  const before = { ...NOTHING, labels: [{ id: 1, name: "urgent" }, { id: 2, name: "grants" }] };
  const after = { ...NOTHING, labels: [{ id: 2, name: "grants" }] };

  assert.deepStrictEqual(qa.revalidate(before, after), [
    { kind: "label", name: "urgent" },
  ]);
});

test("what survives is not reported", () => {
  const both = {
    ...NOTHING,
    assignee: { id: 7, name: "Mario Rossi" },
    labels: [{ id: 1, name: "urgent" }],
    section: { id: 11, name: "Doing" },
  };

  assert.deepStrictEqual(qa.revalidate(both, both), []);
});

test("a board with the same label under a different id is a different label", () => {
  const before = { ...NOTHING, labels: [{ id: 1, name: "urgent" }] };
  const after = { ...NOTHING, labels: [{ id: 9, name: "urgent" }] };

  assert.deepStrictEqual(qa.revalidate(before, after), [
    { kind: "label", name: "urgent" },
  ]);
});

test("everything at once is reported at once", () => {
  const before = {
    ...NOTHING,
    assignee: { id: 7, name: "Mario Rossi" },
    section: { id: 11, name: "Doing" },
    labels: [{ id: 1, name: "urgent" }],
  };

  assert.strictEqual(qa.revalidate(before, NOTHING).length, 3);
});

// ──────────────────────────────────────────── what a chosen row writes down

/**
 * ⚠️ THE SENTENCE CARRIES A HANDLE FOR A PERSON AND A NAME FOR EVERYTHING
 * ELSE, because that is what the parser matches: labels, boards and sections
 * are looked up by `name` and an assignee by `username`. The menu used to
 * insert the display name for all four, which did not merely fail to
 * resolve — `@Mario Rossi` matches the username `mario` at its first word and
 * stops at the space, so the row assigned somebody AND left "Rossi" in the
 * title. Where one person's first name is another's handle it assigned the
 * wrong person outright.
 */
test("a person is written as their handle", () => {
  const row = { kind: "assignee", name: "Mario Rossi", item: { id: 7, username: "mario" } };

  assert.strictEqual(qa.tokenFor(row), "mario");
});

test("a label, a board and a section are written as their name", () => {
  assert.strictEqual(
    qa.tokenFor({ kind: "label", name: "urgent", item: { id: 1, name: "urgent" } }),
    "urgent"
  );
  assert.strictEqual(
    qa.tokenFor({ kind: "board", name: "Ops 2026", item: { id: 5, name: "Ops 2026" } }),
    "Ops 2026"
  );
  assert.strictEqual(
    qa.tokenFor({ kind: "section", name: "Doing", item: { id: 11, name: "Doing" } }),
    "Doing"
  );
});

/** The row that invents a label carries the typed query, not an item. */
test("creating a label writes what was typed", () => {
  const row = { kind: "create-label", name: "q3 push", item: null, create: true };

  assert.strictEqual(qa.tokenFor(row), "q3 push");
});

/** A person with no handle cannot be written as one; the name is all there is. */
test("a person without a handle falls back to the name", () => {
  const row = { kind: "assignee", name: "Mario Rossi", item: { id: 7, username: "" } };

  assert.strictEqual(qa.tokenFor(row), "Mario Rossi");
});

/**
 * ⚠️ THE INVARIANT THE BUG BROKE, and the only test here that reads both files
 * at once: a row taken from the menu must come back out of the parser as the
 * SAME item, with nothing of it left in the title. Either file alone can be
 * self-consistent and still disagree with the other — which is exactly what
 * happened, for as long as `@` wrote a name into a vocabulary keyed on handles.
 *
 * ⚠️ THE SECOND PERSON IS THE ONE THAT MATTERS. "Mario Bianchi" begins with
 * another admin's handle, so writing the display name assigned Mario Rossi and
 * left "Bianchi" behind — a wrong answer with no mark on screen to question.
 */
const ROUNDTRIP = {
  admins: [
    { id: 7, name: "Mario Rossi", username: "mario" },
    { id: 9, name: "Mario Bianchi", username: "mbianchi" },
    { id: 8, name: "Resource Delete Fixture", username: "resdel_6a83" },
  ],
  labels: [{ id: 1, name: "grant reports", color: null }],
  boards: [{ id: 5, name: "Ops 2026" }],
  sections: [{ id: 11, name: "Doing", is_done: false }],
};

test("what the menu writes is what the parser reads back", () => {
  const rows = [
    ...ROUNDTRIP.admins.map((item) => ["assignee", item]),
    ...ROUNDTRIP.labels.map((item) => ["label", item]),
    ...ROUNDTRIP.boards.map((item) => ["board", item]),
    ...ROUNDTRIP.sections.map((item) => ["section", item]),
  ];

  const sigils = { assignee: "@", label: "#", board: "/", section: ">" };

  for (const [kind, item] of rows) {
    const text = "Books " + sigils[kind] + qa.tokenFor({ kind, name: item.name, item });
    const parsed = parser.parse(text, {
      now: new Date(2026, 7, 18, 9, 30),
      locale: "en-GB",
      words: {},
      vocabulary: ROUNDTRIP,
    });

    const got = kind === "label" ? parsed.labels[0] : parsed[kind];

    assert.ok(got, `${text} resolved nothing`);
    assert.strictEqual(got.id, item.id, `${text} resolved the wrong ${kind}`);
    assert.strictEqual(parsed.title, "Books", `${text} left something in the title`);
  }
});

/**
 * ⚠️ THE POINT OF REJECTING A MATCH IS THE TASK IT CREATES, not the
 * highlight — `web/chrome/__tests__/quickAddStore.test.ts` pins the mirror
 * losing the mark on a click, but nothing anywhere had asserted that the POST
 * body a rejected match produces is any different, and this is the one suite in
 * the tree that reads a body at all. Round-tripped the same way "what the menu
 * writes is what the parser reads back" is above: the key
 * `rejectQuickAddMark()` would compute is read off the parser's own `marks`,
 * fed back in as `rejected`, and what comes out the other end of
 * `qa.payloadFor()` is checked directly.
 */
test("a rejected date sends no due_date, and the word stays in the title", () => {
  const seen = parser.parse("Books tomorrow", {
    now: new Date(2026, 7, 18, 9, 30),
    locale: "en-GB",
    words: { tomorrow: "tomorrow|tmrw" },
    vocabulary: {},
  });

  assert.strictEqual(seen.dueDate, "2026-08-19", "the date must resolve before it can be rejected");
  assert.strictEqual(seen.marks.length, 1);

  const rejected = parser.parse("Books tomorrow", {
    now: new Date(2026, 7, 18, 9, 30),
    locale: "en-GB",
    words: { tomorrow: "tomorrow|tmrw" },
    vocabulary: {},
    rejected: [seen.marks[0].key],
  });

  assert.strictEqual(rejected.dueDate, null);
  assert.strictEqual(rejected.title, "Books tomorrow", "the rejected word stays in the title");

  const payload = qa.payloadFor(rejected, null);

  assert.strictEqual("due_date" in payload, false, "a rejected date must not reach the server");
  assert.deepStrictEqual(payload, { title: "Books tomorrow" });
});

// ───────────────────────────────────────────── the section taken from a row

/**
 * ⚠️ A NAME IS NOT AN IDENTITY, and sections are where that bites.
 * TaskSpaceService::createSection() enforces no uniqueness — createLabel()
 * beside it does — and "duplicate this section" into the same space takes a
 * free-text name, so two live sections called the same thing are one feature
 * away. The sentence can only carry a name, so `>Duplicate of Done` resolves to
 * whichever of the two the parser's longest-match loop reaches first, and
 * somebody who pressed the SECOND row in the picker chose a section, not a
 * spelling.
 *
 * The pick has to go stale, though, or it becomes a second authority on what
 * the sentence says — so every case below is about it letting go.
 */
const TWINS = [
  { id: 14, name: "Duplicate of Done", is_done: true },
  { id: 20, name: "Duplicate of Done", is_done: false },
];

test("a picked section beats the one the name resolved to", () => {
  assert.deepStrictEqual(qa.sectionPick(TWINS[0], TWINS[1], TWINS), TWINS[1]);
});

test("with nothing picked the name has the last word", () => {
  assert.strictEqual(qa.sectionPick(TWINS[0], null, TWINS), null);
});

test("a pick the board no longer offers is dropped", () => {
  const elsewhere = [{ id: 31, name: "Duplicate of Done", is_done: false }];

  assert.strictEqual(qa.sectionPick(elsewhere[0], TWINS[1], elsewhere), null);
});

test("a pick whose name has been typed away is dropped", () => {
  assert.strictEqual(qa.sectionPick(null, TWINS[1], TWINS), null);
});

test("a pick whose name now reads as another section is dropped", () => {
  const doing = { id: 6, name: "In progress", is_done: false };

  assert.strictEqual(qa.sectionPick(doing, TWINS[1], TWINS.concat([doing])), null);
});

/**
 * The ids arrive as strings from one place and numbers from another — the
 * vocabulary is JSON off the wire — so the comparison is made on numbers.
 */
test("the id is compared as a number", () => {
  const offered = [{ id: "20", name: "Duplicate of Done" }];

  assert.deepStrictEqual(qa.sectionPick(TWINS[0], TWINS[1], offered), TWINS[1]);
});

/**
 * ⚠️ THE ADDRESS TRAVELS IN ITS OWN COLUMN, and this is the whole reason the
 * paste does not simply leave a Markdown link in the box. `tasks.title` is
 * plain text — printed escaped on cards, on rows, in the drawer's heading, in
 * search, in the bell, on a calendar chip and in two emails — so
 * `[Report](https://…)` in a title shows its brackets in eight places, two of
 * which are email. And the description is somebody's writing, which storing a
 * fact about the task has no business editing.
 */
test("a pasted address travels in source_url, not in the title or the prose", () => {
  const payload = qa.payloadFor(
    { ...NOTHING, title: "Annual report 2026" },
    null,
    { url: "https://example.org/annual-report", title: "Annual report 2026" }
  );

  assert.strictEqual(payload.title, "Annual report 2026");
  assert.strictEqual(payload.source_url, "https://example.org/annual-report");
  assert.ok(!("description" in payload));
});

test("no paste means no source_url key at all", () => {
  assert.ok(!("source_url" in qa.payloadFor(NOTHING, null)));
  assert.ok(!("source_url" in qa.payloadFor(NOTHING, null, null)));
});

// ────────────────────────────────────────────────────────────────── the brief

/**
 * ⚠️ THE SECOND FIELD IS PROSE AND IS NOT PARSED. Every sigil in this box
 * belongs to the TITLE's grammar; a description that ate `#urgent` would be a
 * rule that exists nowhere else a description is written.
 */
test("the description travels whole, sigils and all", () => {
  const payload = qa.payloadFor(
    NOTHING,
    null,
    null,
    null,
    "Ask #finance for the @mario figures first"
  );

  assert.strictEqual(
    payload.description,
    "Ask #finance for the @mario figures first"
  );
  assert.strictEqual(payload.title, "Books");
});

test("an empty brief is an absent key, not an empty string", () => {
  assert.ok(!("description" in qa.payloadFor(NOTHING, null, null, null)));
  assert.ok(!("description" in qa.payloadFor(NOTHING, null, null, null, "")));
  assert.ok(
    !("description" in qa.payloadFor(NOTHING, null, null, null, "   \n  "))
  );
});

/**
 * ⚠️ AN `<input>` FLATTENS A PASTE. Three paragraphs of an email dropped into
 * the box became one run-on line with the newlines gone — the first line of
 * anything anybody pastes is its subject, so it becomes the name and the rest
 * becomes the brief it already was.
 */
test("a pasted block becomes a name and a brief", () => {
  const split = qa.splitPaste("Send the grant report\nBy Friday.\nAsk Mario.");

  assert.deepStrictEqual(split, {
    title: "Send the grant report",
    note: "By Friday.\nAsk Mario.",
  });
});

test("the paragraph breaks inside survive, because Markdown reads them", () => {
  const split = qa.splitPaste("Title\n\nOne.\n\nTwo.\n\n");

  assert.strictEqual(split.note, "One.\n\nTwo.");
});

/**
 * ⚠️ NOTHING IS SPLIT UNLESS THERE IS A SECOND PART — answering null is what
 * leaves the browser's own paste, and the URL swap that rides it, alone.
 */
test("one line, however it is wrapped, is not a split", () => {
  assert.strictEqual(qa.splitPaste("Buy milk"), null);
  assert.strictEqual(qa.splitPaste("Buy milk\n"), null);
  assert.strictEqual(qa.splitPaste("\n\nBuy milk\n\n"), null);
  assert.strictEqual(qa.splitPaste("\n\n\n"), null);
  assert.strictEqual(qa.splitPaste("https://example.org/a-page"), null);
  assert.strictEqual(qa.splitPaste(undefined), null);
});

test("leading blank lines are skipped to find the name", () => {
  const split = qa.splitPaste("\n  \nSend the report\nthen tell Mario");

  assert.strictEqual(split.title, "Send the report");
  assert.strictEqual(split.note, "then tell Mario");
});

test("windows line endings split the same way", () => {
  const split = qa.splitPaste("Send the report\r\nBy Friday.\r\nAsk Mario.");

  assert.deepStrictEqual(split, {
    title: "Send the report",
    note: "By Friday.\nAsk Mario.",
  });
});

// ─────────────────────────────────────────────── the list Enter continues
//
// ⚠️ THE BRIEF IS MARKDOWN — TaskMarkdown::render() reads it on the card, in
// the drawer and in the mail that quotes it — so `- ` is a list, and every
// editor anybody has used continues one for them.

test("Enter after an item writes the next one", () => {
  const value = "- milk";

  assert.deepStrictEqual(qa.listContinuation(value, value.length), {
    back: 0,
    insert: "\n- ",
  });
});

test("a numbered list counts on, and keeps its punctuation", () => {
  assert.deepStrictEqual(qa.listContinuation("1. one", 6), {
    back: 0,
    insert: "\n2. ",
  });
  assert.deepStrictEqual(qa.listContinuation("9) nine", 7), {
    back: 0,
    insert: "\n10) ",
  });
});

test("a checklist continues unticked, however this one was ticked", () => {
  assert.deepStrictEqual(qa.listContinuation("- [x] done", 10), {
    back: 0,
    insert: "\n- [ ] ",
  });
});

test("the indent travels, so a nested list stays nested", () => {
  assert.deepStrictEqual(qa.listContinuation("  * inner", 9), {
    back: 0,
    insert: "\n  * ",
  });
});

/**
 * ⚠️ AN EMPTY ITEM ENDS THE LIST rather than adding another empty one — the
 * gesture everybody knows for "I am done listing", and the only way out that
 * does not involve deleting characters.
 */
test("Enter on an empty item takes the marker away", () => {
  assert.deepStrictEqual(qa.listContinuation("- one\n- ", 8), {
    back: 2,
    insert: "",
  });
  assert.deepStrictEqual(qa.listContinuation("1. one\n2. ", 10), {
    back: 3,
    insert: "",
  });
  assert.deepStrictEqual(qa.listContinuation("- [ ] ", 6), {
    back: 6,
    insert: "",
  });
});

test("prose is left alone, and Enter means what it always meant", () => {
  assert.strictEqual(qa.listContinuation("Ask Mario for the figures.", 26), null);
  assert.strictEqual(qa.listContinuation("", 0), null);
  assert.strictEqual(qa.listContinuation("-no space after the dash", 24), null);
  assert.strictEqual(qa.listContinuation(undefined, 0), null);
});

/** The line under the caret is the one that counts, not the last one typed. */
test("it reads the line the caret is on", () => {
  const value = "- milk\nprose";

  assert.strictEqual(qa.listContinuation(value, value.length), null);
  assert.deepStrictEqual(qa.listContinuation(value, 6), { back: 0, insert: "\n- " });
});

test("the edges are trimmed and nothing inside is", () => {
  const payload = qa.payloadFor(
    NOTHING,
    null,
    null,
    null,
    "\n  One line.\n\n  Then another.  \n"
  );

  assert.strictEqual(payload.description, "One line.\n\n  Then another.");
});

// ────────────────────────────────── the sentence a reader's own settings write
//
// ⚠️ WORDS, NOT A PAYLOAD. A default is typed into the box — visible,
// highlighted, one keystroke from being deleted — rather than applied on the
// wire, so what is pinned here is the SENTENCE it produces.

/** What this reader has chosen, as `GET /tasks/quick-add/boards` answers it. */
function chose(due, priority) {
  return { due: due, priority: priority };
}

test("a day and a rank open the box as two tokens and a space", () => {
  assert.strictEqual(qa.defaultSentence(chose("today", "urgent"), WORDS), "today !1 ");
  assert.strictEqual(qa.defaultSentence(chose("tomorrow", "high"), WORDS), "tomorrow !2 ");
});

test("either half alone is a whole answer", () => {
  assert.strictEqual(qa.defaultSentence(chose("today", null), WORDS), "today ");
  assert.strictEqual(qa.defaultSentence(chose(null, "low"), WORDS), "!4 ");
});

test("nothing chosen writes nothing", () => {
  assert.strictEqual(qa.defaultSentence(chose(null, null), WORDS), "");
  // The reader who has never opened the settings tab: the read answers null.
  assert.strictEqual(qa.defaultSentence(null, WORDS), "");
  assert.strictEqual(qa.defaultSentence(undefined, WORDS), "");
});

/**
 * ⚠️ THE TWO DAYS AND NO OTHER. The column is a plain string, so a row edited
 * by hand can hold anything — and a word the parser does not read would sit in
 * the box unhighlighted, saying a date that will not be sent.
 */
test("a day the grammar has no word for writes nothing", () => {
  assert.strictEqual(qa.defaultSentence(chose("next monday", null), WORDS), "");
  assert.strictEqual(qa.defaultSentence(chose("2026-08-26", "high"), WORDS), "!2 ");
});

test("a rank that is not one of the four writes nothing", () => {
  assert.strictEqual(qa.defaultSentence(chose(null, "catastrophic"), WORDS), "");
});

/**
 * ⚠️ THE WORD COMES FROM THE PARSER'S OWN TABLE, so a locale that spells today
 * differently seeds its own spelling — and the first spelling in the entry is
 * the one written, which is why each table lists the plainest one first.
 */
test("the word is the locale's, and the first spelling of it", () => {
  // ⚠️ HANDED IN, NOT SWAPPED ON A GLOBAL. This was the one test in the file
  // that mutated a table the whole file reads, and it restored it in a
  // `finally` because a failure part-way through left every later test parsing
  // against somebody else's locale — a second, spurious failure pointing at the
  // wrong file. `quickAddCalc.defaultSentence()` takes the table as an
  // argument, so each case carries its own and there is nothing to put back.
  assert.strictEqual(
    qa.defaultSentence(chose("today", "urgent"), { today: "oggi", tomorrow: "domani" }),
    "oggi !1 ",
  );

  // A table missing the OTHER day is still a table: the entry that is there is
  // read, and its first spelling written.
  assert.strictEqual(
    qa.defaultSentence(chose("tomorrow", null), { tomorrow: "tomorrow|tmrw" }),
    "tomorrow ",
  );

  // A table that is not there at all leaves the day out rather than writing
  // English into somebody's Italian sentence — both spellings of "not there",
  // because the caller reads it off a response that may not have arrived.
  assert.strictEqual(qa.defaultSentence(chose("today", "high"), undefined), "!2 ");
  assert.strictEqual(qa.defaultSentence(chose("today", "high"), null), "!2 ");
});

/**
 * ⚠️ AND WHAT IT WRITES, THE PARSER READS. The two files agree on `!1` and on
 * the word for today only because this test parses what that one composed.
 */
test("what the seed writes is what the grammar reads back", () => {
  // ⚠️ ONE TABLE, BOTH SIDES. The composer and the parser are handed the same
  // `WORDS`, which is the whole claim: a sentence quick add seeds has to be one
  // the grammar reads back, and it is only the same table that makes that true.
  const parsed = parser.parse(qa.defaultSentence(chose("tomorrow", "urgent"), WORDS) + "Books", {
    now: new Date(2026, 7, 18, 9, 30),
    locale: "en-GB",
    words: WORDS,
    vocabulary: {},
  });

  assert.strictEqual(parsed.title, "Books");
  assert.strictEqual(parsed.dueDate, "2026-08-19");
  assert.strictEqual(parsed.priority, "urgent");
});

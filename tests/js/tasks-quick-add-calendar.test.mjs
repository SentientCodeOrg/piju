import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

import { browserScript } from "./helpers/typescript.mjs";

/**
 * Quick add's own calendar and clock, and the sentence rewriting its pickers do.
 *
 * ⚠️ THE ARITHMETIC IS PINNED AGAINST THE FILES IT IS COPIED FROM.
 * Quick add carries its own `monthGrid`, `hhmm`, `minutesOf`, `durationLabel`
 * and `EVENING` because the box is on every page in the product
 * while web/schedule/picker.ts and agenda.js are on five of them — Notes and
 * Files have quick add and no drawer. Two implementations of one calendar, or two answers
 * to "what is tonight", drift unless something compares them, which is what the
 * first tests here are. Same trade, and the same answer, as
 * App\Services\DueLabel and web/dueLabel.ts.
 *
 * ⚠️ THE SUBJECT MOVED IN ROUND 4b-ii AND THE QUESTION DID NOT.
 * `web/quickAdd/box.ts` held that copy until the commit that flipped the box to
 * React deleted it; every function compared below is
 * `packages/ui/components/app/quickAdd/quickAddCalc.ts` now — Tier A, and the module
 * `web/chrome/quickAddStore.ts` imports its arithmetic from. So this file reads
 * THAT off disk instead. Two implementations still meet here; only the path
 * changed.
 *
 * ⚠️ AND ALL THREE MODULES ARE TypeScript NOW. `agenda.js` was the one that
 * was not; it has been deleted, and the arithmetic quick add is held against
 * is `packages/ui/components/app/mine/agendaCalc.ts` — the Tier A module that file's
 * pure half was ported to, and the one `web/schedule/picker.ts` itself now
 * imports. Still a subject rather than a fixture: half the assertions below
 * are quick add's arithmetic against THAT arithmetic, read off disk.
 * `browserScript()` is what lets one runner hold all three.
 *
 * ⚠️ AND QUICK ADD'S OWN LOADER NEEDS NEITHER STUB ANY MORE. `box.ts`
 * had to be evaluated against a fake `window` and a fake `document` — it
 * published `window.TasksQuickAdd` and returned at a `getElementById` guard
 * three lines in. `quickAddCalc.ts` is Tier A: no DOM, no window, no globals,
 * not even the `PijuT` the box read bare. Its members come straight out of the
 * evaluated body, the way `loadAgenda()` below has always taken agendaCalc's.
 */
function loadQuickAdd() {
  const source = browserScript(readFileSync("packages/ui/components/app/quickAdd/quickAddCalc.ts", "utf8"));

  return new Function(
    // ⚠️ `@piju/core/when/{day,calendar}.ts` HOISTED IN AHEAD OF IT — plan
    // dev-docs/2026-09-25-week-start-and-time-format.md §3/§8.
    // `quickAddCalc.ts` gained `import { monthGrid as coreMonthGrid } from
    // '@piju/core/when/calendar';` when its own `monthGrid` became a thin
    // wrapper over core's; `browserScript()` BLANKS that line, so without
    // this `coreMonthGrid` is an undeclared global and every call into
    // `monthGrid()` is a ReferenceError.
    calendarMonthGridPrelude()
      + source
      + " return { monthGrid, ymd, shift, hhmm, minutesOf, durationLabel,"
      + " timeFaces, timeText, lengthsFrom, rewrite, LENGTHS, EVENING };",
  )();
}

// ⚠️ TYPESCRIPT SINCE PHASE 8, AND `browserScript()` IS WHAT KEEPS THIS REAL.
// The picker is `resources/js/web/schedule/picker.ts` now; `node --test` cannot
// import it (`resources/js/package.json` pins `"type": "commonjs"` under it), and
// a hand-written stub of the arithmetic would make the comparisons below agree
// with a second copy of quick add's own rules rather than with the panel's. So
// the types are erased and the module is evaluated exactly as the IIFE was, its
// own publisher writing `window.TasksSchedulePicker` onto the fake window.
function loadSchedulePicker() {
  const window = { addEventListener: () => {} };
  // wire()'s own popover lookup answers null here, so the module publishes its
  // helpers and the live half is never assigned — the same bargain the DOM
  // guard struck when this file was an IIFE.
  const document = {
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    // `data-week-start`/`data-clock` — plan §5. `null` reproduces every
    // existing test's output unchanged: no attribute reads back as Monday
    // and `24h`, same as before this plan.
    documentElement: { lang: "en", getAttribute: () => null },
  };

  new Function(
    "window",
    "document",
    // ⚠️ `agendaCalc.ts` HOISTED IN AHEAD OF IT, which is what
    // `browserScript()`'s own docblock says a caller must do for a file that
    // imports names it then calls. `web/schedule/picker.ts` gained
    // `import { MIN_MINUTES, clampLength, endClock, hhmm, minutesOf } from
    // '../../ui/app/mine/agendaCalc';` when `window.TasksAgenda` was retired;
    // `browserScript()` BLANKS that line, so without this every one of those
    // five would be an undeclared global and the picker's minute arithmetic a
    // ReferenceError under `'use strict'`. `calendarMonthGridPrelude()` is the
    // same bargain for `coreMonthGrid` — plan §3/§8.
    calendarMonthGridPrelude()
      + agendaCalcPrelude()
      + browserScript(readFileSync("resources/js/web/schedule/picker.ts", "utf8")),
  )(window, document);

  return window.TasksSchedulePicker;
}

/**
 * `agendaCalc.ts`'s own source, as one statement declaring exactly the five
 * names the picker imports.
 *
 * ⚠️ WRAPPED IN AN IIFE THAT HANDS BACK FIVE NAMES, not concatenated whole.
 * That module also declares `DAY_MINUTES`, and so does `web/schedule/picker.ts`
 * — a second `const DAY_MINUTES` in one `new Function` scope is a SyntaxError,
 * not a failed assertion. `snap`, `layout` and the rest are left out for the
 * same reason. It is still the REAL module, evaluated.
 */
function agendaCalcPrelude() {
  const source = browserScript(readFileSync("packages/ui/components/app/mine/agendaCalc.ts", "utf8"));

  return "const { MIN_MINUTES, clampLength, endClock, hhmm, minutesOf } = (function () {"
    + source
    + " return { MIN_MINUTES, clampLength, endClock, hhmm, minutesOf }; })();\n";
}

/**
 * `@piju/core/when/calendar.ts`'s `monthGrid`, aliased `coreMonthGrid` —
 * both `quickAddCalc.ts` and `web/schedule/picker.ts` now import it under
 * that name (plan §3/§8) rather than keeping their own. Nested one level:
 * `calendar.ts` itself imports six names from `./day` (`browserScript()`
 * blanks that line too), so `day.ts`'s own source is hoisted inside the
 * SAME IIFE, ahead of `calendar.ts`'s body, renaming its own `monthGrid`
 * export to `daysOfMonth` — `calendar.ts`'s own import line does the
 * identical rename, so the destructure here is just typed out by hand.
 */
function calendarMonthGridPrelude() {
  const daySource = browserScript(readFileSync("packages/core/when/day.ts", "utf8"));
  const calendarSource = browserScript(readFileSync("packages/core/when/calendar.ts", "utf8"));

  return "const { monthGrid: coreMonthGrid } = (function () {"
    + "const { DAY_PATTERN, addDays, dayNumber, isDay, monthGrid: daysOfMonth, weekdayOf } = (function () {"
    + daySource
    + " return { DAY_PATTERN, addDays, dayNumber, isDay, monthGrid, weekdayOf }; })();\n"
    + calendarSource
    + " return { monthGrid }; })();\n";
}

/**
 * The agenda's own clock — `packages/ui/components/app/mine/agendaCalc.ts`, which is
 * Tier A: no DOM, no window, no globals of any kind, so it needs neither of
 * the stub pair the other two loaders build. Its members are read straight out
 * of the evaluated body rather than off a window, because it publishes nothing
 * and never did; `agenda.js`, which it replaced, hung the same fourteen
 * functions on `window.TasksAgenda` before its own DOM guard.
 */
function loadAgenda() {
  const source = browserScript(readFileSync("packages/ui/components/app/mine/agendaCalc.ts", "utf8"));

  return new Function(source + " return { hhmm, minutesOf, durationLabel, DAY_MINUTES };")();
}

const qa = loadQuickAdd();
const drawer = loadSchedulePicker();
const agenda = loadAgenda();

test("the two month grids agree, month for month", () => {
  // A year of ordinary months, a leap February, a February that is not, and
  // the two Decembers on either side of a year boundary.
  const months = [
    [2026, 1], [2026, 2], [2026, 3], [2026, 4], [2026, 5], [2026, 6],
    [2026, 7], [2026, 8], [2026, 9], [2026, 10], [2026, 11], [2026, 12],
    [2024, 2], [2025, 2], [2100, 2], [2027, 1],
  ];

  months.forEach(([year, month]) => {
    assert.deepStrictEqual(
      qa.monthGrid(year, month, "2026-08-25"),
      drawer.monthGrid(year, month, "2026-08-25"),
      `${year}-${month} differs`,
    );
  });
});

test("a grid is always six weeks, Monday first", () => {
  const cells = qa.monthGrid(2026, 2, null);

  assert.strictEqual(cells.length, 42);
  // 1 February 2026 is a Sunday, so the grid opens on 26 January.
  assert.strictEqual(cells[0].ymd, "2026-01-26");
  assert.strictEqual(cells[0].inMonth, false);
  assert.strictEqual(cells[6].ymd, "2026-02-01");
  assert.strictEqual(cells[6].inMonth, true);
});

test("today is marked, and only today", () => {
  const cells = qa.monthGrid(2026, 8, "2026-08-25");
  const marked = cells.filter((cell) => cell.isToday).map((cell) => cell.ymd);

  assert.deepStrictEqual(marked, ["2026-08-25"]);
});

test("ymd is the local day, not the UTC one", () => {
  // ⚠️ THE BUG THIS EXISTS FOR: toISOString() converts to UTC first, so a date
  // built at local midnight comes back as the day before anywhere east of
  // Greenwich. Built the way a picker builds one — from y/m/d parts.
  assert.strictEqual(qa.ymd(new Date(2026, 10, 7)), "2026-11-07");
  assert.strictEqual(qa.ymd(new Date(2026, 0, 1)), "2026-01-01");
  assert.strictEqual(qa.ymd(new Date(2026, 11, 31)), "2026-12-31");
});

test("shift crosses a month, a year and a leap day", () => {
  assert.strictEqual(qa.ymd(qa.shift(new Date(2026, 7, 31), 1)), "2026-09-01");
  assert.strictEqual(qa.ymd(qa.shift(new Date(2026, 11, 31), 1)), "2027-01-01");
  assert.strictEqual(qa.ymd(qa.shift(new Date(2024, 1, 28), 1)), "2024-02-29");
  assert.strictEqual(qa.ymd(qa.shift(new Date(2026, 0, 1), -1)), "2025-12-31");
});

// ──────────────────────────────────────────────────────────── the hour and length

test("hhmm and minutesOf agree with the agenda's own clock, every half hour of the day", () => {
  for (let minutes = 0; minutes < 1440; minutes += 30) {
    assert.strictEqual(qa.hhmm(minutes), agenda.hhmm(minutes), `${minutes} differs`);
  }

  // And round-trip, which is the property the pickers actually rely on.
  qa.timeFaces().forEach((face) => {
    assert.strictEqual(qa.minutesOf(face), agenda.minutesOf(face), `${face} differs`);
    assert.strictEqual(qa.hhmm(qa.minutesOf(face)), face);
  });
});

test("minutesOf refuses what is not a clock face", () => {
  [null, "", "24:00", "9:30", "09:60", "0930", "nine", "09:3"].forEach((bad) => {
    assert.strictEqual(qa.minutesOf(bad), null, `${bad} was accepted`);
  });
});

test("durationLabel agrees with the agenda's own clock", () => {
  // ⚠️ BOTH SIDES TAKE THEIR UNITS BY NAME NOW, which is what finally makes
  // this comparison a plain one. `agenda.js` resolved these two keys through a
  // `t()` shim of its own, and `web/quickAdd/box.ts` through a second shim it
  // read off the BARE `PijuT` global — so this test had to compose the units
  // through whichever shim the runner happened to install (`npm test` passes
  // `--import ./tests/js/helpers/translations.mjs` and puts a real `PijuT` on
  // `globalThis`; `node --test` on this file alone does not), and hard-coding
  // either spelling passed in one runner and failed in the other. `PijuT` did
  // not come across to Tier A: `quickAddCalc.durationLabel(minutes, units)` and
  // `agendaCalc.durationLabel(minutes, units)` are both handed the same pair,
  // and both runners now get the same answer.
  //
  // ⚠️ AND THE PAIR IS RUN TWICE, ONE OF THEM DELIBERATELY NOT 'h'/'m'. A
  // side that ignores what it was handed and writes its own unit — the exact
  // thing a shared translator shim used to hide — shows up as a difference
  // rather than as two files agreeing on a constant.
  [{ hour: "h", minute: "m" }, { hour: "ORA", minute: "MIN" }].forEach((units) => {
    [0, -5, 5, 15, 30, 45, 60, 61, 90, 120, 125, 180, 240, 1439].forEach((minutes) => {
      assert.strictEqual(
        qa.durationLabel(minutes, units),
        agenda.durationLabel(minutes, units),
        `${minutes} differs`,
      );
    });
  });
});

test("tonight is the same hour the drawer's picker means", () => {
  assert.strictEqual(qa.EVENING, drawer.EVENING);
});

test("the time list is 48 half hours from midnight", () => {
  const faces = qa.timeFaces();

  assert.strictEqual(faces.length, 48);
  assert.strictEqual(faces[0], "00:00");
  assert.strictEqual(faces[1], "00:30");
  assert.strictEqual(faces[47], "23:30");
});

test("a length is written as an end time, because that is what parses", () => {
  assert.strictEqual(qa.timeText("10:30", 30), "10:30-11:00");
  assert.strictEqual(qa.timeText("10:30", 90), "10:30-12:00");
  assert.strictEqual(qa.timeText("09:00", 240), "09:00-13:00");
});

test("no length is just the hour, and no hour is nothing at all", () => {
  assert.strictEqual(qa.timeText("10:30", null), "10:30");
  assert.strictEqual(qa.timeText("10:30", 0), "10:30");
  assert.strictEqual(qa.timeText("", 30), "");
  assert.strictEqual(qa.timeText(null, 30), "");
  assert.strictEqual(qa.timeText("nope", 30), "");
});

test("a length that would run past midnight keeps the hour and drops the end", () => {
  // ⚠️ NOT "24:00". quick-add-parse.js reads a clock face as 00-23, so an end
  // at or after midnight is a range it would refuse — and a refused range is a
  // press that did nothing.
  assert.strictEqual(qa.timeText("23:30", 30), "23:30");
  assert.strictEqual(qa.timeText("22:00", 240), "22:00");
});

test("only the lengths that fit before midnight are offered", () => {
  assert.deepStrictEqual(qa.lengthsFrom("09:00"), qa.LENGTHS);
  assert.deepStrictEqual(qa.lengthsFrom("23:00"), [15, 30, 45]);
  assert.deepStrictEqual(qa.lengthsFrom("23:30"), [15]);
  assert.deepStrictEqual(qa.lengthsFrom(null), []);
  assert.deepStrictEqual(qa.lengthsFrom("nope"), []);
});

test("every offered length produces a range the parser can read back", () => {
  // The contract between the two halves: whatever the row offers, timeText has
  // to be able to spell, and the spelling has to be HH:MM-HH:MM.
  qa.timeFaces().forEach((face) => {
    qa.lengthsFrom(face).forEach((minutes) => {
      const written = qa.timeText(face, minutes);

      assert.match(written, /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/, `${face} + ${minutes}`);
    });
  });
});

// ────────────────────────────────────────────────── writing into the sentence

test("appending puts one space in front and one behind", () => {
  // ⚠️ THE TRAILING SPACE IS LOAD-BEARING, not tidiness: the caret has to end
  // up OUTSIDE the token, or `pendingAt` re-opens the sigil menu on the very
  // thing the reader just picked from a panel. accept() writes one for the
  // same reason.
  assert.deepStrictEqual(qa.rewrite("Call Donna", null, "#urgent"), {
    text: "Call Donna #urgent ",
    caret: 19,
    at: 11,
  });
});

test("appending to an empty box adds no leading space", () => {
  assert.deepStrictEqual(qa.rewrite("", null, "/Demo space"), {
    text: "/Demo space ",
    caret: 12,
    at: 0,
  });
});

test("a trailing space the reader typed is not doubled", () => {
  assert.strictEqual(qa.rewrite("Call Donna ", null, "#urgent").text, "Call Donna #urgent ");
  assert.strictEqual(qa.rewrite("Call Donna   ", null, "#urgent").text, "Call Donna #urgent ");
});

test("replacing a token in the middle keeps both sides apart", () => {
  // "Call Donna tomorrow about the gala" — replacing the date.
  const out = qa.rewrite("Call Donna tomorrow about the gala", { start: 11, end: 19 }, "2026-11-07");

  assert.strictEqual(out.text, "Call Donna 2026-11-07 about the gala");
  assert.strictEqual(out.at, 11);
  assert.strictEqual(out.caret, 22);
});

test("removing a token in the middle leaves one space, not two", () => {
  const out = qa.rewrite("Call Donna tomorrow about the gala", { start: 11, end: 19 }, "");

  assert.strictEqual(out.text, "Call Donna about the gala");
  assert.strictEqual(out.caret, 10);
});

test("removing the last token leaves no trailing space", () => {
  assert.strictEqual(qa.rewrite("Call Donna #urgent", { start: 11, end: 18 }, "").text, "Call Donna");
});

test("removing the only token leaves an empty box", () => {
  assert.strictEqual(qa.rewrite("#urgent", { start: 0, end: 7 }, "").text, "");
});

test("removing the first of two tokens does not glue the rest to the front", () => {
  assert.strictEqual(qa.rewrite("#urgent Call Donna", { start: 0, end: 7 }, "").text, "Call Donna");
});

test("a span past the end of the text is clamped rather than throwing", () => {
  // ⚠️ THE MARKS COME FROM THE LAST PARSE, and the box is an <input> somebody
  // is typing in: a press on a picker can arrive against text that has already
  // moved on. Answering with a sane sentence beats an exception that stops the
  // whole box repainting.
  assert.strictEqual(qa.rewrite("Call", { start: 40, end: 60 }, "#urgent").text, "Call #urgent ");
  assert.strictEqual(qa.rewrite("Call", { start: 2, end: 60 }, "").text, "Ca");
});

test("the returned `at` is where a rejection key would be made", () => {
  // writeToken() lifts `at + ':' + written` out of the rejected list, so `at`
  // has to be the index the parser will see the token start at.
  const out = qa.rewrite("Call Donna", null, "#urgent");

  assert.strictEqual(out.text.slice(out.at, out.at + "#urgent".length), "#urgent");
});

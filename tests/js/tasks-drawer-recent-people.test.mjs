import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

/**
 * Who may ask the server for the assignee shortlist, and where its heading is
 * written.
 *
 * ⚠️ SIXTEEN OF THIS FILE'S EIGHTEEN CASES RETIRED WITH
 * `resources/js/app/task-drawer.js` (round 5, 2026-09-18), AND THE FEATURE DID
 * NOT. `recentSuggestions()`, `rememberRecent()`, `fillPeoplePop()` and
 * `peopleHint()` were never even on the drawer's own `window.TaskDrawer`
 * publish list, so this file reached them by slicing their bodies out of the
 * source and re-running them through `new Function` — a harness with nothing
 * left to read once the file is gone.
 *
 * The shortlist itself is back on its feet in React. Round 5 found it had been
 * dropped in the port — the server had gone on answering `?recent=1`
 * (`SpaceController::assignable()`, `RecentPeople.php`) with no client left
 * asking — and `web/app/task/TaskSurface.tsx` asks for it again. Every rule
 * these sixteen cases pinned is asked of that file in
 * `web/app/task/__tests__/TaskSurface.test.tsx`: the server's order kept, the
 * cap at five counted over what SURVIVED filtering, nobody already on the task
 * offered, nobody this board's own answer does not name, and an answer with no
 * shortlist at all behaving exactly as it did before. Those run against the
 * real component and its real fetch rather than against a function lifted out
 * of a string.
 *
 * The two cases here never read the drawer, and both are still the only place
 * their fact is asked.
 */
const en = readFileSync("lang/en/app.php", "utf8");
const it = readFileSync("lang/it/app.php", "utf8");
const es = readFileSync("lang/es/app.php", "utf8");

/**
 * ⚠️ ASKED FOR, NOT ALWAYS SENT. `web/assignable.ts`'s `assignablePeople()`
 * reads this same endpoint per board and wants only the shortlist-free
 * answer; the shortlist costs two timeline queries.
 *
 * ⚠️ THIS USED TO READ resources/js/app/assignee-pick.js. Round 2 batch B
 * deleted that fetch (assignee-pick.js's picker half, including its own
 * `/assignable` call, was dead — gated on `[data-assign]` markup nothing in
 * the product renders any more; see `resources/js/web/assignPick.ts`'s own
 * docblock) rather than porting it. `resources/js/web/assignable.ts` is the
 * live successor of that same `/assignable` fetch, so the premise — the
 * shortlist costs two timeline queries, so only the task panel may ask for
 * `recent=1` — is re-homed onto it rather than left with no file to check.
 *
 * ⚠️ THE NEEDLE CHANGED. The old assertion was `pick.includes("'/assignable'")`
 * because the vanilla built the URL by string concatenation;
 * `assignable.ts:74` builds it with a template literal instead, so the
 * literal substring to look for is `/assignable?limit=`.
 *
 * ⚠️ AND THIS IS THE ONLY TEST ANYWHERE THAT TOUCHES `assignable.ts` — there
 * is no `assignable.test.ts`. The half that says who MAY ask is
 * `TaskSurface.test.tsx`'s "never buys the shortlist this read has no use
 * for"; this is the half that says who may not.
 */
test("nobody else asks for it", () => {
  const pick = readFileSync("resources/js/web/assignable.ts", "utf8");

  assert.ok(pick.includes("/assignable?limit="));
  assert.ok(!pick.includes("recent=1"));
});

test("the heading is translated in every language the product has", () => {
  for (const [name, file] of [["en", en], ["it", it], ["es", es]]) {
    assert.ok(
      file.includes("'people_recent' =>"),
      `people_recent is missing from lang/${name}/app.php`,
    );
  }
});

import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

/**
 * A move says which two rows it landed BETWEEN, not which slot it landed IN.
 *
 * ⚠️ WHY THE WIRE CHANGED AT ALL. An absolute index is a claim about a whole
 * list — "put me fourth" — and it is only true for as long as nobody else
 * touches that list. Two readers dropping at the same moment, or one reader on
 * a train whose write leaves the machine ten minutes late, both post an index
 * counted against a list the server no longer has. A pair of neighbours is a
 * claim about two rows: it stays true when somebody inserts above both of them,
 * and it is what makes reordering offline possible at all.
 *
 * ⚠️ `position` IS STILL SENT AND THESE TESTS INSIST ON IT. The server reads
 * the pair where it is present and the index where it is not, and goes on
 * taking both for a release — because either half of the cutover can be rolled
 * back on its own, and because public/sw.js caches these scripts on purpose, so
 * a reader may be running an old build against a new server or a new build
 * against a server mid-deploy. A payload builder that dropped `position` would
 * break three of those four combinations and pass every test that only looked
 * at the new fields.
 *
 * ⚠️ THE ENGINE'S OWN HALF OF THIS FILE HAS MOVED, AND ONLY BECAUSE THE ENGINE
 * DID. `neighbourIds()`, `rowId()` and `withNeighbours()` are TypeScript now
 * (`resources/js/web/drag/helpers.ts`), and node's `.mjs` runner cannot import
 * a TypeScript module — so the three traps they carry are asserted, assertion
 * for assertion, in `resources/js/web/drag/__tests__/neighbours.test.ts` under
 * vitest. What stays here is the fourth trap below, which is a fact about the
 * ENGINE'S SOURCE rather than about any function's answer.
 *
 * The fourth trap: the pair is read AFTER the drop, from the DOM, never from
 * what the group looked like when the gesture began.
 *
 * ⚠️ AND THE DRAWER'S HALF WENT IN ROUND 5 (2026-09-18). Two cases here loaded
 * `resources/js/app/task-drawer.js` with `new Function(source)` and asked its
 * `subtaskMovePayload()` for the same pair. That file is deleted; the live
 * sub-task move is `web/app/task/TaskSurface.tsx`'s `onDropped`, whose own
 * comment says the logic was carried over whole, and the two facts those cases
 * pinned — `section_id` always named and always `null`, and a drop with no
 * neighbour on either side becoming `at: 'start'` rather than two nulls — are
 * asked of it in `web/app/task/__tests__/TaskSurface.test.tsx` and of
 * `subtaskDrag.ts` in `web/app/task/__tests__/subtaskDrag.test.ts`. Both drive
 * the real handler rather than a function loaded out of a string.
 */

// ───────────────────────────────────────────────── the engine, at drop time

test("the engine measures the pair off the zone AFTER the drop, not before", () => {
  // ⚠️ A SOURCE ASSERTION, AND IT IS THE ONE THING THE PURE TESTS CANNOT
  // OTHERWISE REACH. neighbourIds() is pure — it answers about whatever array
  // it is handed — so the fact under test is WHEN the caller builds that array:
  // inside the pointerup handler, from a live query of the zone, once the row
  // is already in its slot. A drag lasts seconds, and live.js, another reader
  // or the composer can each move a row in the same group meanwhile.
  //
  // ⚠️ READ AS TEXT, WHICH IS WHY THIS ONE SURVIVED THE ENGINE BECOMING
  // TYPESCRIPT while the rest of the file's engine half moved to vitest. The
  // three patterns say the same three things they always said; only `var`
  // became `const`, and the array that is handed to `neighbourIds()` now names
  // its own element type.
  const source = readFileSync("resources/js/web/drag/engine.ts", "utf8");
  const release = source.slice(source.indexOf("container.addEventListener('pointerup'"));

  assert.ok(
    /const landed: Element\[\] = Array\.prototype\.slice\.call\(\s*zone\.querySelectorAll\(options\.itemSelector\)\s*\);/.test(release),
    "the engine no longer reads the destination group off the zone at the drop",
  );
  assert.ok(
    /neighbourIds\(\s*landed,\s*dropped\s*\)/.test(release),
    "the engine hands onDrop a pair measured over something other than that group",
  );
  assert.ok(
    /const index = landed\.indexOf\(dropped\);/.test(release),
    "the index and the pair are no longer counted off one array, so they can disagree",
  );
});

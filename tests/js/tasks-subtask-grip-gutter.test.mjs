import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

/**
 * How the drag engine decides which zone the pointer is over, and why a held
 * row must not be the answer.
 *
 * ⚠️ MOST OF THIS FILE RETIRED WITH `resources/js/app/task-drawer.js` (round 5,
 * 2026-09-18) AND ONE CASE DID NOT. What it used to pin was a CSS repair
 * belonging to the vanilla drawer: `.tasks-subtask > .tasks-grip` was
 * `position: absolute; right: 100%`, so the handle drew in the panel's padding
 * OUTSIDE the `<ul>`, and the LIVE gesture put the held row — wearing
 * `.is-dragging`, which carries `pointer-events: none` — under the pointer.
 * Landing at index k puts the pointer in [top(k) − h/2, top(k) + h/2); every
 * slot but the first has a real row in the lower half of that band, so only
 * index 0 was entirely dead ground, and a sub-task dragged to the very top
 * always snapped back. `.tasks-drawer-subtasks` reclaimed the handle's
 * overhang and padded it straight back to fix it.
 *
 * ⚠️ AND THE REACT SUB-TASK LIST NEEDS NO SUCH REPAIR, WHICH WAS MEASURED
 * RATHER THAN ASSUMED. `web/app/task/subtaskDrag.ts:201-204` arms the GHOST
 * gesture, and `web/drag/engine.ts:1000-1004` marks a ghost's item
 * `is-drag-source` — explicitly not `is-dragging` — for exactly this reason:
 * "a preview item is not in the pointer's way". Round 5's browser check drove
 * a real pointer down the grip column during a live drag and read the band
 * back: slot 0 is 21px tall, the same over the grip column as over the row
 * body, and the drop landed and persisted. `TaskDetailView.tsx:5930`'s
 * `styles.rows` carries no reclaim and needs none.
 *
 * What is left is the one fact BOTH mechanisms rest on and nothing else in the
 * tree asserts: the engine resolves the zone by walking UP from the element
 * under the pointer, so whatever is under the pointer has to be a descendant
 * of the zone. `react-drag-marks-css.test.mjs`'s "every live drag still fades
 * the node it is carrying" renders the other half — `.is-dragging`'s
 * `pointer-events: none` — against real CSS, which is stronger than the text
 * match kept here beside it.
 */
const css = readFileSync("resources/css/app.css", "utf8");
const drag = readFileSync("resources/js/web/drag/engine.ts", "utf8");

/**
 * One rule's body, by its exact selector.
 *
 * ⚠️ ANCHORED TO THE START OF A LINE. A plain indexOf for `.is-dragging {`
 * finds `.tasks-note-card.is-dragging {` first and reads a rule about something
 * else — which is a test that passes or fails for reasons nobody wrote down.
 *
 * @param {string} source
 * @param {string} selector
 * @returns {string}
 */
function body(source, selector) {
  const found = new RegExp(
    "(?:^|\\n)[ \\t]*" + selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " \\{",
  ).exec(source);

  assert.notStrictEqual(found, null, `no rule for ${selector}`);

  return source.slice(found.index, source.indexOf("}", found.index));
}

test("a travelling row cannot be hit-tested, which is why the gutter matters", () => {
  assert.match(body(css, ".is-dragging"), /pointer-events:\s*none/);
  assert.ok(
    drag.includes("under.closest(options.zoneSelector)"),
    "the engine no longer resolves the zone from the element under the pointer",
  );
});

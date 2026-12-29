/**
 * Where a floating panel may go: one answer, for every box that floats.
 *
 * Three copies of this arithmetic had grown up independently — the row menu's
 * `place()`, the flyout's own variant inside `openSub()`, and the post-it's —
 * all of them "keep it inside the window with 8px to spare", all of them
 * differing only in what they measure the bottom against. Three copies is three
 * places to fix the day one of them turns out to be wrong, and the product had
 * no single place that answers the question.
 *
 * ⚠️ WHAT DIFFERS BETWEEN THE CALLERS IS THE BOTTOM, AND ONLY THAT. A menu must
 * fit whole or it is a menu with rows below the fold; a post-it need only keep
 * its TITLE BAR on screen, because the bar is the one part of it that can be
 * grabbed and a note taller than the window is a normal thing to have open. So
 * `keeps` is how much of the box's height has to stay inside — the whole of it
 * for a menu, the bar's height for a post-it.
 *
 * ⚠️ AND A BOX THAT MEASURES ZERO IS NOT PLACED AT ALL. An element inside a
 * `display: none` ancestor reports every dimension as 0 and a rect of all
 * zeros — which is not "this box is at the top-left corner", it is "you cannot
 * measure this right now". Clamping on those numbers is how a post-it ended up
 * pinned to (8, 8) at its minimum size whenever the window crossed the width at
 * which the layer is hidden. `at()` says so and the callers stand down.
 *
 * Hangs off window.TasksFloat.
 *
 * ⚠️ AND STAYS THERE FOR `web/noteMenu.ts` TOO, EVEN THOUGH BOTH ARE
 * TYPESCRIPT NOW. `resources/js/pages/app-layouts-admin-3.js`'s own docblock
 * says why: that entry is an ORDERED SEQUENCE OF SIDE-EFFECT IMPORTS standing
 * in for the `<script src>` tags it replaced, and the modules in it talk to
 * each other through `window.Tasks*` seams written at load — not through a
 * dependency graph a bundler could resolve. `web/noteMenu.ts` reads
 * `window.TasksFloat.place(box, x, y)` for that reason, and
 * `resources/js/web/__tests__/float.test.ts` reads its source as text to
 * prove the delegation survives (the behavioural half sits beside it, in
 * `resources/js/web/__tests__/noteMenu.test.ts`). `resources/js/web/contextMenu.ts`
 * (still vanilla) comes through the same door, for the same reason.
 *
 * ⚠️ AND `note-postit.js` NO LONGER DOES. It came through this door for `EDGE`,
 * `measurable` and `place` — the sole reader of two of the three — and is
 * `web/notePostIt/index.ts` since the post-it port, which imports all three by
 * name. `float.test.ts` asks that in the import's own shape rather than
 * narrowing the roster scan to the one reader that is left, which would have
 * stopped guarding two of the three members while looking like a repair.
 */

/** How close to the window's edge a floating box may be put. */
export const EDGE = 8;

/**
 * Whether this element can be measured at all.
 *
 * ⚠️ `offsetParent` IS NOT THE TEST and `offsetWidth` is. A `position:
 * fixed` element has no `offsetParent` in several engines while being
 * perfectly visible, which is exactly what every box this file places is.
 * A width of zero, on the other hand, means either a hidden ancestor or an
 * empty box, and neither is something to clamp against.
 */
export function measurable(box: HTMLElement | null): boolean {
  return !!box && box.offsetWidth > 0 && box.offsetHeight > 0;
}

/**
 * Put a box where it was asked for, without letting it off the screen.
 *
 * @param keeps How much of the box's height must stay on screen. Its full
 *        height when absent, which is what a menu wants.
 * @returns False where the box could not be measured and so was not moved —
 *          see the head of this file.
 */
export function place(box: HTMLElement, x: number, y: number, keeps?: number): boolean {
  if (!measurable(box)) {
    return false;
  }

  const tall = typeof keeps === 'number' && keeps > 0 ? keeps : box.offsetHeight;
  const left = Math.min(x, window.innerWidth - box.offsetWidth - EDGE);
  const top = Math.min(y, window.innerHeight - tall - EDGE);

  box.style.left = Math.max(EDGE, left) + 'px';
  box.style.top = Math.max(EDGE, top) + 'px';

  return true;
}

/**
 * `window.TasksFloat` — the door `context-menu.js` and `web/noteMenu.ts` come
 * through. (`note-postit.js` did too, and no longer: see the file docblock
 * above, which this line used to contradict.) That docblock also says why the
 * TypeScript reader stays on this door rather than importing `place` directly.
 *
 * ⚠️ IT ASSIGNS RATHER THAN REFUSING, which is what the file it replaced did
 * (`window.TasksFloat = { … }`, guarded only by a `if (window.TasksFloat)
 * { return; }` written for the `<script src>` era, where the same tag could in
 * principle run twice). Under ES module semantics that second run cannot
 * happen — one evaluation per document, however many entries import it — so
 * this is the old guarantee restated, not a branch anything can take today.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/dueLabel.ts`, `web/liveSave.ts` and
 * `web/runChip.ts` publish under the same guard, for the same reason.
 */
export interface Float {
  EDGE: number;
  measurable(box: HTMLElement | null): boolean;
  place(box: HTMLElement, x: number, y: number, keeps?: number): boolean;
}

const published: Float = {
  EDGE: EDGE,
  measurable: measurable,
  place: place
};

if (typeof window !== 'undefined') {
  const host = window as unknown as { TasksFloat?: Float };

  host.TasksFloat = published;
}

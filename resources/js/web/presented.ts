/**
 * Work that must not happen until the reader is actually looking at the page.
 *
 * ⚠️ WHY THIS EXISTS: THE PRODUCT PRERENDERS. tasks/layouts/admin.blade.php ships
 * a <script type="speculationrules"> that asks the browser to build the next
 * board while the reader is still hovering the link. A prerendered document is
 * a REAL document — every script in it runs, every fetch it makes goes out —
 * and it is thrown away untouched if the reader never clicks.
 *
 * That is harmless for anything idempotent and ruinous for anything SPENT ON
 * BEING READ. Four things in this product are handed from one page load to
 * the next through storage and deleted by the load that consumes them:
 *
 *   flashStore.ts   the notification a reloading page left behind
 *                   (web/chrome/; was app/flash.js until Phase 8 seam #2)
 *   taskUndo.ts     the "Undo" a delete leaves behind, offered on the next
 *                   load (web/; sessionStorage key `app.undo.deleted`)
 *   keep-place.js   where on the page the reader was
 *   web/notePostIt which post-its were open, reopened one `/card` fetch each
 *
 * ⚠️ NOT THE FIVE THIS DOCBLOCK USED TO NAME. `toolbar-picker.js`,
 * `space-panel.js` and `focus-timer.js` do not exist in this tree any more —
 * ported or deleted in earlier phases without this list being told — and
 * `taskUndo.ts` and the post-it were never added to it despite reading
 * this module since before this port. Restated from a grep of every
 * `TasksPresented` reader in the repository, not copied forward.
 *
 * Each reads its key and removes it in the same breath, deliberately — see the
 * "REMOVED BEFORE IT IS USED" notes in each. Run inside a prerender, that
 * consumes the token in a document nobody will ever see, and the message, the
 * scroll position or the reopened post-it is simply gone from the load that
 * was supposed to get it. Nothing throws. The feature stops.
 *
 * ⚠️ AND `document.prerendering` IS NOT ENOUGH ON ITS OWN, which is the whole
 * reason this is a file rather than one line repeated four times. A prerendered
 * page that IS activated has to do the work after all, at activation — skipping
 * it outright would lose exactly the same token, just later. So the callback is
 * held and run on `prerenderingchange`, which fires once, when the reader's
 * click turns the speculation into the page they are on.
 *
 * ⚠️ AND IT RUNS SYNCHRONOUSLY WHEN THERE IS NO PRERENDER, which is every
 * browser that does not implement one and every navigation that was not
 * speculated. `document.prerendering` is undefined there, `when()` calls
 * straight through, and every caller behaves exactly as it did before this
 * file existed.
 *
 * ⚠️ TWO DOORS IN NOW, NOT ONE. `web/taskUndo.ts` and `web/chrome/flashStore.ts`
 * import `when` directly — unlike `chrome/flashStore.ts` itself, which
 * `web/taskUndo.ts` deliberately keeps off its own imports because it would
 * pull React onto every page carrying `pages/app-layouts-admin-6.js`, this
 * module is plain TypeScript with no such cost, and neither caller sits in an
 * ordered `<script src>`-style entry with its publisher the way
 * `web/noteMenu.ts` and `web/float.ts` do — so there is no reason left to read
 * it off `window` from either. `web/notePostIt/index.ts` imports `when` too,
 * since the post-it port. `keep-place.js` is the last one still vanilla and
 * the last reader of `window.TasksPresented`, published below for exactly it.
 *
 * Pure helpers hang off window.TasksPresented for the Node tests, and are
 * exported directly for the two TypeScript callers.
 */

/**
 * Whether this document is currently being built as a speculation.
 *
 * ⚠️ COERCED, because the property is absent rather than false in every
 * browser without prerendering — and `undefined` read straight into an `if`
 * is fine but reads back out of `isPrerendering()` as the wrong type.
 */
export function isPrerendering(): boolean {
  return !!(document as Document & { prerendering?: boolean }).prerendering;
}

/**
 * Run `fn` now, or at the moment a prerendered document becomes the page.
 */
export function when(fn: () => void): void {
  if (typeof fn !== 'function') {
    return;
  }

  if (!isPrerendering()) {
    fn();

    return;
  }

  // ⚠️ ON `document`, NOT ON `window`. The event is dispatched at the
  // document, and a listener on the window catches it only because it
  // bubbles — which it does today and is not what the specification
  // promises.
  //
  // ⚠️ `once`, because a document is activated exactly once and a
  // listener that outlived it would re-run a consume that has already
  // spent its token.
  document.addEventListener(
    'prerenderingchange',
    function () {
      fn();
    },
    { once: true }
  );
}

/**
 * `window.TasksPresented` — the door `keep-place.js` still comes through, and
 * the last one. See the file docblock above for why `taskUndo.ts`,
 * `flashStore.ts` and `web/notePostIt/index.ts` import `when` directly instead.
 *
 * ⚠️ IT ASSIGNS RATHER THAN REFUSING, which is what the file it replaced did
 * (`window.TasksPresented = { … }`, unconditional). Under ES module semantics
 * a second run cannot happen — one evaluation per document, however many
 * entries import it — so this is the old guarantee restated, not a branch
 * anything can take today.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/dueLabel.ts`, `web/liveSave.ts` and
 * `web/runChip.ts` publish under the same guard, for the same reason.
 */
export interface Presented {
  isPrerendering(): boolean;
  when(fn: () => void): void;
}

const published: Presented = {
  isPrerendering: isPrerendering,
  when: when
};

if (typeof window !== 'undefined') {
  const host = window as unknown as { TasksPresented?: Presented };

  host.TasksPresented = published;
}

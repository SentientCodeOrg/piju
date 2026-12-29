/**
 * Which element scrolls.
 *
 * ⚠️ THE ANSWER USED TO BE "THE WINDOW", ON EVERY PAGE, AND IT IS NOT ANY MORE.
 * A work surface in this product is an app shell: <html> and <body> are exactly
 * one viewport tall with `overflow: hidden`, and the only thing that scrolls is
 * `.tasks-pane` — see app-shell.css. Settings, Trash and the Spaces list
 * kept document scroll, so BOTH answers are live at once and no caller may
 * assume either.
 *
 * ⚠️ AND THE WRONG ANSWER FAILS SILENTLY, which is why this exists rather than
 * an `if` in each caller. `window.scrollTo(0, 400)` against a body that cannot
 * scroll throws nothing, logs nothing and does nothing; `window.scrollY` reads
 * 0 forever. Three scripts move the reader on purpose — keep-place.js after a
 * reload, resources/js/web/drag/helpers.ts while auto-scrolling, agenda.js onto the current hour — and
 * each of them would simply have stopped working, on the pages where being
 * moved matters most.
 *
 * ⚠️ RESOLVED PER CALL, NOT CACHED. The pane is a different element after a
 * view switch, and on the pages that still scroll like documents there is no
 * pane at all. A module-level `const pane = find()` read at load time would be
 * a stale node the moment anything re-renders.
 *
 * ⚠️ AND IT IS A MODULE NOW, BUT THE GLOBAL SURVIVED THE MOVE. This was
 * `resources/js/app/scroller.js`, an IIFE handed `window` and `document`; Phase
 * 8 ported it, and `window.TasksScroller` is published from MODULE SCOPE at
 * the foot of this file because every one of its readers is either still
 * vanilla or reads the seam off `window` on purpose: `resources/js/web/drag/helpers.ts`
 * (`:565,598`, through its own `scrollerWindow()`), and `resources/js/app/agenda.js`
 * (`:4977,4997,5012`) and `resources/js/web/keepPlace.ts`, both
 * still classic scripts — the same rule tasks/layouts/admin.blade.php states
 * about TasksLinkTitle, and for the same reason: a pushed script's load order
 * is not something a caller should have an opinion about.
 *
 * Everything hangs off window.TasksScroller for the callers, which look it up
 * at use time rather than at wire time, and for `web/__tests__/scroller.test.ts`.
 */

/**
 * The element this page scrolls, or null when the page scrolls itself.
 *
 * null rather than `document.scrollingElement` on purpose: "there is no
 * pane" and "the pane is the document" are different facts, and a caller
 * reading a scroll position wants `window.scrollY` in the second case
 * rather than a scrollTop that agrees with it only by coincidence.
 */
export function pane(): HTMLElement | null {
  return document.querySelector('.tasks-pane') as HTMLElement | null;
}

/**
 * Where the reader is, in pixels from the top of whatever scrolls.
 */
export function position(): number {
  const el = pane();

  return el ? el.scrollTop : (window.scrollY || 0);
}

/**
 * Put the reader at `y`, in the same units position() reports.
 *
 * ⚠️ Clamped by the browser either way: a y past the end of a short pane
 * lands at the end of it, exactly as window.scrollTo does. Callers restoring
 * a remembered position rely on that.
 */
export function scrollTo(y: number): void {
  const el = pane();

  if (el) {
    el.scrollTop = y;

    return;
  }

  window.scrollTo(0, y);
}

/**
 * `window.TasksScroller` — the door `web/drag/helpers.ts`, `agenda.js` and
 * `keep-place.js` all come through. See the file docblock above for the full
 * reader list and why the global survived the port.
 *
 * ⚠️ IT ASSIGNS RATHER THAN REFUSING, which is what the file it replaced did
 * (`window.TasksScroller = { … }`, unconditional). Under ES module semantics
 * that second run cannot happen — one evaluation per document, however many
 * entries import it — so this is the old guarantee restated, not a branch
 * anything can take today.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/dueLabel.ts`, `web/float.ts` and
 * `web/presented.ts` publish under the same guard, for the same reason.
 */
export interface Scroller {
  pane(): HTMLElement | null;
  position(): number;
  scrollTo(y: number): void;
}

const published: Scroller = {
  pane: pane,
  position: position,
  scrollTo: scrollTo
};

if (typeof window !== 'undefined') {
  const host = window as unknown as { TasksScroller?: Scroller };

  host.TasksScroller = published;
}

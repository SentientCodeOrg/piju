/**
 * The view, drawn again by the server, without throwing the page away.
 *
 * ⚠️ WHY IT EXISTS. Half of what the list view does used to answer with
 * `window.location.reload()` — dropping a row into another section, indenting
 * one, promoting a sub-task, undoing any of it. Each of those is a change to
 * the SHAPE of the tree, which no handler can patch without becoming a second
 * renderer to keep in step with the Blade one, so the honest answer has always
 * been "ask the server". But a reload is not the only way to ask: it also shuts
 * the drawer the reader is working in, loses the scroll position, closes every
 * branch they had unfolded, and re-runs the whole page's scripts to redraw one
 * element.
 *
 * So the question is asked with `fetch` and only the view's own element is
 * swapped. What comes back is exactly what pressing reload would have given
 * them — the same URL, the same session, the same controller — which is the one
 * rendering path that can be trusted to agree with the server about what this
 * reader may see.
 *
 * ⚠️ IT SWAPS INSIDE THE ROOT, NEVER THE ROOT ITSELF. Every script in the
 * product binds to `#tasks-board`, `#tasks-list`, `.tasks-calendar` or the shell
 * above them and resolves its target at event time with `closest()` —
 * replacing one of those elements would take all of their listeners with it.
 * This is the same rule live.js was written to, and this file is where that
 * rule now lives for both of them: live.js asks because somebody ELSE changed
 * something, the drag and the drawer ask because the READER did, and two
 * copies of the swap is how the two come to disagree about what has to be
 * re-run afterwards.
 *
 * ⚠️ AND WHAT IS RE-RUN AFTERWARDS IS THE WHOLE DIFFICULTY. Fresh markup is
 * markup no enhancer has touched and markup no reader has touched: assignee
 * cells are bare `<select>`s until assignee-pick.js draws them, every sub-task
 * branch arrives `hidden`, every section arrives unfolded, the indent buttons
 * arrive enabled, and the class that says "we are picking rows" is gone.
 *
 * ⚠️ SO IT ANNOUNCES ITSELF AND EACH MODULE PUTS ITS OWN BACK. This file used
 * to CALL the four enhancers it happened to know about, which is a list that
 * has to be edited every time some other module learns to keep state — and the
 * first two it missed cost the reader their folded sections and their "hide
 * empty sections" preference on every single drag, silently, because nothing
 * about a forgotten module fails loudly. `tasks:view-redrawn` is dispatched on
 * the root instead; whoever owns a piece of state listens for it and restores
 * that piece where it is already defined.
 *
 * The event name is the contract, spelled as a literal at both ends the same
 * way live.js listens for `admin:realtime` — a module that read it off this
 * one's exports would throw on a page that never loaded this file, which is
 * exactly the page where it must simply do nothing.
 *
 * ⚠️ AND A SCREEN THAT HAS ADOPTED THIS FILE IS ASKED BEFORE ROOTS IS LOOKED
 * AT AT ALL — see adopt() below. A React screen has no markup this file may
 * write into, so the question refresh() answers on markup of ours ("put the
 * server's fresh answer where the old one was") becomes, there, "ask whoever
 * owns the screen to ask again." That is what `reask` is.
 *
 * ⚠️ AND THE ORDER IS THE WHOLE OF IT, BECAUSE THIS PARAGRAPH USED TO SAY THE
 * OPPOSITE. It read: *"A React screen owns no element any ROOTS selector finds
 * (Tier A does not touch the DOM)"* — and concluded that an adoption was only
 * ever the fallback for a page rootOf() came back empty on, so the branch was
 * written inside `if (!found)`. The premise was false when it was written.
 * `resources/js/ui/app/mine/MineBoardView.tsx` renders `<View id="tasks-board">`
 * — Tier A drawing a real id ON PURPOSE, and the id has to stay:
 * `BoardHost.tsx:665` reads it once on mount
 * (`document.getElementById('tasks-board')`) and hands the node to both drag
 * engines, and `columnDrag.ts`'s own drop zone IS the literal selector
 * (`MINE_BOARD_ZONE_SELECTOR`). The Blade `board-dnd.js`/`board-columns.js`
 * that first fixed this id are themselves gone; the id outlived them.
 *
 * So on React `/mine?view=board` rootOf() found REACT's own node, the hatch
 * below never ran, and this file fetched a document in order to write foreign
 * markup into an element React reconciles against. Measured 2026-09-15: no app
 * response is server-rendered (`pages/inertia.tsx`'s own note; `resources/js/
 * ssr.tsx` globs `web/screens/Auth/**` and nothing else), so the answer carries
 * no `#tasks-board` at all, `'not this page'` is thrown instead, and redraw()'s
 * own `.catch` reloads the page under the reader — on every ⋯-menu write, every
 * undo, and every message the socket delivers. web/offline/offline.ts's own note on that
 * call (`:1912`) calls a reload the instant a queue drains the worse failure of
 * the two, and this is how it got one.
 *
 * ⚠️ AND HOME HAD ALREADY MET THIS AND STEPPED AROUND IT. HomeArrange.tsx
 * withholds the `tasks-home` class from its pane deliberately — "a page that
 * answered to both would swap its own React tree's `innerHTML` out from under
 * it" — which is this defect, seen from the one screen free to drop the
 * selector. The board is not free: `#tasks-board` is how both of its drag
 * engines find it. Preferring the adoption is what makes dropping a selector a
 * choice rather than the only defence the next port has.
 *
 * refresh() therefore consults the adoption FIRST. adopt() is a screen SAYING
 * it owns its own redraw; a ROOTS match is this file INFERRING that it owns
 * one, and on the board the inference is wrong. A page with neither still
 * rejects with "no view root", exactly as it always has.
 *
 * The pure half hangs off window.TasksViewRefresh for the Node tests.
 *
 * ⚠️ THE TYPESCRIPT PORT OF `resources/js/app/view-refresh.js` (round 3) — the
 * vanilla module is deleted along with this port, and this file keeps
 * publishing `window.TasksViewRefresh` at MODULE SCOPE, exactly as round 2's
 * `web/{scroller,shortcuts,timeAmount,assignPick}.ts` do, for the reader that
 * still takes it off `window` at use time: `live.js` (`:407-408`, `:463,467`,
 * `:888`, `:914`). `task-drawer.js` did too (`:7111-7112`, `:7170-7171`,
 * `:9406-9407`, `:9927-9939`, `:13278-13279`), until round 5 deleted the file
 * outright (2026-09-18). `live.js` alone still ships on every Inertia
 * document, so the global is not going anywhere this round. A module has no
 * `return` at top level, so the body that used to sit after the IIFE's own
 * `if (...) return;` is `arm()`'s below, called once, after the object above
 * has been published — the same shape `web/runChip.ts`'s own `bind()` uses for
 * the same reason.
 */

/**
 * Where each view keeps its markup, in the order they are looked for.
 *
 * The same list live.js has always used, and in the same order: a calendar
 * page carries no `#tasks-list`, and the agenda is a calendar wearing an
 * extra class.
 *
 * ⚠️ `.tasks-home` IS LAST, and it is the product's front page. It is a set
 * of cards rather than one view of one list, and which card a row sits in
 * is decided by facts the reader changes from the drawer and from the
 * shortcuts on the row itself — so it is the screen this file was written
 * for, more than any of the four above it. Last because it is also the
 * broadest selector here: a page that somehow carried both would want the
 * more specific root, and none does.
 *
 * ⚠️ AND WHAT THIS LIST MATCHES TODAY IS ONE ELEMENT IN THE WHOLE PRODUCT,
 * WHICH IS NOT WHAT THE PARAGRAPHS ABOVE DESCRIBE. Two things moved under
 * them. This file now ships on Inertia documents and nowhere else —
 * `pages/inertia.tsx` is its only importer and entries are
 * `resources/js/pages/*` (vite.config.js) — and no Blade view in the tree
 * writes any of these five selectors any more: `my-tasks.blade.php` and
 * `calendar-view.js` went together in b2aced05, and `grep -rn` over
 * `resources/views` for all five is empty. The one element `rootOf()` can
 * find is the `#tasks-board` that REACT draws (MineBoardView.tsx), which is
 * precisely the element this file must not write into. Measured
 * 2026-09-15; see the head of this file, and refresh(), which is why the
 * adoption is consulted before this list rather than after it.
 *
 * Kept whole rather than trimmed to what matches: the ORDER is live.js's
 * and the reasons above are still why it is that order, and a Blade view
 * drawing one of these again is a thing this file should go on answering
 * for rather than a thing it would have to relearn.
 *
 * ⚠️ AND THE LIST `offline-view.js` KEEPS BESIDE THIS ONE IS NO LONGER THE
 * SAME LIST — round 3, deliberately, and in one direction only. Its
 * `SURFACES` had the same five dead Blade selectors and the same silence
 * about it, but its rule fails OPEN: a press on a screen it cannot name is
 * simply not swallowed, so four React screens lost their offline guard
 * without a word. It was repaired to what React draws. This list's rule
 * fails the other way — a ROOTS match is this file INFERRING that it owns a
 * screen's redraw, and on React's `#tasks-board` that inference is already
 * wrong (see refresh(), which consults the adoption first). Pointing these
 * five at React's markup would not restore anything; it would hand this file
 * four more screens to write foreign markup into. A React screen says it
 * owns its redraw by calling adopt(), and that is the whole difference.
 */
export const ROOTS = ['.tasks-calendar', '#tasks-board', '#tasks-list', '.tasks-gantt', '.tasks-home'];

/**
 * The view's root element and the selector that found it.
 *
 * ⚠️ THE SELECTOR IS RETURNED, NOT DERIVED LATER. Rebuilding it from the
 * element's own classes — `'.' + root.classList[0]` — is only the
 * identifying class while nothing has been written ahead of it, and the
 * agenda's root is already spelled `tasks-calendar is-day tasks-agenda`.
 * One state class prepended by some other handler and the fetch would query
 * the fresh document for a class that identifies nothing, and the swap
 * would stop happening with no error anywhere.
 */
export function rootOf(scope?: Document | Element | null): { node: Element; selector: string } | null {
    const where = scope || document;

    for (let i = 0; i < ROOTS.length; i++) {
        const found = where.querySelector ? where.querySelector(ROOTS[i]) : null;

        if (found) {
            return { node: found, selector: ROOTS[i] };
        }
    }

    return null;
}

/** `window.TasksViewRefresh` — the shape published below, member by member. */
interface TasksViewRefreshApi {
    ROOTS: string[];
    rootOf: typeof rootOf;
    redrawOrReload: typeof redrawOrReload;
    adopt: typeof adopt;
    adopted: typeof adopted;
    ADOPTED_EVENT: string;
    READY_EVENT: string;
    refresh?: (url?: string) => Promise<unknown>;
    redraw?: () => Promise<unknown>;
}

/**
 * Redraw the view, or reload the page where this file cannot.
 *
 * ⚠️ THE ONE HOME FOR "WHAT HAPPENS WHEN THE SWAP IS NOT AVAILABLE", and it
 * exists because five callers had written that answer out by hand. A write
 * that changes the SHAPE of a view has to end at the server, and each of
 * those callers had to spell the whole ladder itself: is the refresher
 * loaded, does it have a redraw, and what to do when either answer is no.
 * Copy four of five and the fifth invents its own — which is what happened:
 * web/menu/row.ts needed to interleave a notification and hand-rolled a
 * variant with a different fallback.
 *
 * ⚠️ EXPORTED BEFORE THE GUARD, and that is the whole trick. `redraw` below
 * is assigned only where there is a document to swap and a `fetch` to swap
 * it with — a browser without either loads this file and gets a
 * `TasksViewRefresh` with no `redraw` on it — so a caller testing for the
 * OBJECT was never enough and a caller testing for the METHOD was two
 * conditions. This is present whenever the file is, and reads the method at
 * CALL time.
 *
 * ⚠️ WHAT IT CANNOT DO IS ANSWER FOR A PAGE THAT NEVER LOADED THIS FILE.
 * tasks/plan.blade.php draws composers, rows and a menu and deliberately
 * loads no refresher — see the note in that file — so `window.TasksViewRefresh`
 * is undefined there and no method of ours can be called at all. That one
 * truthiness test is the irreducible half, and it is the only half a caller
 * should now be writing.
 */
export function redrawOrReload(): void {
    if (typeof published.redraw === 'function') {
        // Never rejects: a failure has already reloaded.
        published.redraw();

        return;
    }

    window.location.reload();
}

/**
 * The one thing a React screen has adopted, if any — see adopt().
 *
 * ⚠️ A CLOSURE VARIABLE, NOT A PROPERTY OF window.TasksViewRefresh. There
 * is nothing for another script to gain by reading it directly, and a
 * property invites a caller to poke at it instead of going through
 * adopt()'s own idempotent-replace-and-announce rule.
 */
let adoptedReask: (() => unknown) | null = null;

/**
 * Dispatched on `document` the moment adopt() runs.
 *
 * ⚠️ A REACT SCREEN "OPENING" THE SAME WAY THE VANILLA DRAWER DOES. Home
 * and search hear the live socket only once something on a rootless page
 * wants to — historically only the vanilla drawer's `tasks:drawer-open`
 * (see live.js's own start()). A React screen that has just adopted this
 * file's fallback ladder is exactly that "something," and says so the
 * same way: an event on `document`, not a direct call into a file this
 * one does not import and must not depend on the load order of.
 *
 * ⚠️ EXPORTED RATHER THAN LEFT FOR A CALLER TO GUESS, because a copy of
 * the literal in two files is exactly the trap ROOTS's own docblock
 * names — "a script tag's presence and ORDER" deciding silently whether
 * a feature works. live.js reads this property instead of hard-coding
 * the string, with a literal fallback only for a page that somehow runs
 * it without ever loading this file at all.
 */
export const ADOPTED_EVENT = 'tasks:view-adopted';

/**
 * Dispatched on `document` once this file has published its own door.
 *
 * ⚠️ IT EXISTS BECAUSE THE REACT SCREEN MOUNTS FIRST, AND THAT WAS
 * MEASURED RATHER THAN FEARED. On an Inertia document a screen's own
 * `useEffect` can run before `window.TasksViewRefresh` exists — load order
 * across a bundler's chunks is not something a caller should have to
 * predict. It did: measured on `/mine` 2026-09-10, `TasksViewRefresh.refresh()`
 * answered "no view root" on a page whose list had been mounted for
 * minutes, because the hook had looked once, found nothing, and left a
 * no-op disposer behind. The socket therefore never subscribed either.
 *
 * ⚠️ CORRECTED 2026-09-17: this paragraph used to say the file arrived on
 * "the five `app-layouts-admin-*` blocks" behind `inertia.tsx` and
 * `app-partials-live.js`. That was true of where the vanilla file sat
 * before it was moved; the door it names is a static top-level import —
 * see `pages/inertia.tsx`'s own note on that import — carried on every
 * Inertia document and on no other page. The race this event exists to
 * close is unchanged; only the claim about which entry carries the file was.
 *
 * ⚠️ SO THE HANDSHAKE WORKS IN BOTH DIRECTIONS NOW. A screen that mounts
 * after this file adopts at once; a screen that mounted before it waits
 * for this. Neither has to know which entry the bundler put first, which
 * is the whole point — `ROOTS`'s own docblock names load order as the trap
 * it is.
 */
export const READY_EVENT = 'tasks:view-refresh-ready';

/**
 * Let a React screen answer for its own redraw — the first thing
 * refresh() asks, ahead of looking for a root of its own.
 *
 * ⚠️ WHY A DOOR AND NOT A FIFTH ROOT. Every ROOTS entry is a selector
 * this file can find and swap the innerHTML of, and the question it
 * answers is "put the server's fresh markup where the old markup was."
 * A React screen's markup is React's: written by a render, reconciled
 * against a tree this file did not author and cannot be told about. The
 * same question has a different answer there — "ask whoever owns the
 * screen to ask again," which is what `reask` is.
 *
 * ⚠️ AND IT IS A CLAIM, NOT A FALLBACK, WHICH IS WHY refresh() PREFERS IT
 * TO A ROOT. This docblock used to say the reverse — that a React screen
 * "has no such element by construction (Tier A never touches the DOM)",
 * so an adoption was only what happened when rootOf() found nothing. It
 * does have one: `MineBoardView.tsx` renders `<View id="tasks-board">`,
 * deliberately, because `BoardHost.tsx` finds the node by that id and
 * `columnDrag.ts` names it as its drop zone, so the id has to stay — see
 * the head of this file. rootOf() found React's own node, this door
 * never opened, and `/mine?view=board` reloaded under the reader on every
 * write — see the head of this file for the measurement. Calling adopt()
 * is a screen SAYING it owns its redraw; a ROOTS match is this file
 * GUESSING that it owns one, and the guess can be wrong.
 *
 * ⚠️ ONE PER DOCUMENT, LAST CALL WINS. Exactly one screen is ever mounted
 * at a time, so there is never a reason to hold more than one adoption;
 * a screen that adopts again — a remount, a parent re-render that built
 * a new function — replaces the earlier registration rather than
 * stacking behind it.
 *
 * @param reask Ask the server again, however the caller does that — an
 *        Inertia visit, today.
 * @returns Disposer. Call it to withdraw the registration — a screen's
 *          unmount, typically. Safe to call more than once, and a no-op
 *          if a later adopt() has already replaced this registration.
 */
export function adopt(reask: () => unknown): () => void {
    if (typeof reask !== 'function') {
        throw new TypeError('TasksViewRefresh.adopt() needs a function');
    }

    adoptedReask = reask;

    document.dispatchEvent(new CustomEvent(ADOPTED_EVENT));

    return function dispose(): void {
        // ⚠️ ONLY IF THIS IS STILL THE REGISTRATION IT MADE. A later
        // adopt() may have already replaced it — including React 18's
        // development-mode double effect, which runs a cleanup and then
        // a fresh setup for the SAME mount — and this must not clear
        // somebody else's screen out from under it.
        if (adoptedReask === reask) {
            adoptedReask = null;
        }
    };
}

// Exported BEFORE the guard below: the Node tests load this file with a
// stubbed DOM, where anything assigned after an early return never exists.
//
// ⚠️ AND redrawOrReload IS HERE FOR A SECOND REASON — see its own note. It
// has to exist on a page where `redraw` does not, because answering for
// that page is its whole job.
//
// ⚠️ AND adopt/ADOPTED_EVENT ARE HERE FOR THE SAME REASON AGAIN. A React
// screen may mount before this file's capability guard below would even
// matter to it — adopt() touches no DOM API narrower than
// document.dispatchEvent, which every environment this file runs in has.
/**
 * Whether a screen has adopted this file's ladder right now.
 *
 * ⚠️ FOR live.js's GATE, AND ONLY FOR IT. That file waits for an EVENT
 * before it will join a channel on a page with none of its four roots,
 * and an event is only heard by a listener that was already bound — so a
 * screen that adopted before `live.js` ran would be invisible to it
 * forever. This is the synchronous half of the same question: `start()`
 * asks it once, at load, and subscribes on the spot when the answer is
 * yes. A boolean rather than the function itself, because nothing outside
 * this file may call somebody else's reask.
 */
export function adopted(): boolean {
    return adoptedReask !== null;
}

const published: TasksViewRefreshApi = {
    ROOTS: ROOTS,
    rootOf: rootOf,
    redrawOrReload: redrawOrReload,
    adopt: adopt,
    adopted: adopted,
    ADOPTED_EVENT: ADOPTED_EVENT,
    READY_EVENT: READY_EVENT
};

/**
 * Everything past the capability guard: the fetch-and-swap half, and the two
 * members (`refresh`, `redraw`) that only exist where it can run.
 *
 * ⚠️ IT IS A FUNCTION BECAUSE THE GUARD IS AN EARLY RETURN. The IIFE this
 * replaces returned out of itself when `document.querySelector` or
 * `window.fetch` was missing, leaving the pure half published and nothing
 * else. A module has no `return` at top level, so the body that used to be
 * the IIFE's is this function's, called AFTER the export below and never
 * before it — the same shape `web/runChip.ts`'s own `bind()` uses, for the
 * same reason.
 */
function arm(): void {
    if (!document.querySelector || typeof window.fetch !== 'function') {
        return;
    }

    /**
     * Which fetch is the current one.
     *
     * ⚠️ THE LAST ASK WINS. Two refreshes can be in flight together — a drop
     * and the live message it provoked, or two quick drops — and nothing says
     * the first answers first. Older markup written second would leave the view
     * one change behind until something else moved it.
     */
    let generation = 0;

    /**
     * Tell the page its view has been redrawn.
     *
     * ⚠️ AN EVENT, NOT A LIST OF CALLS. See the note at the head of this file:
     * a hand-kept list of enhancers is a list that silently omits whichever
     * module learned to keep state most recently, and the reader pays for the
     * omission on every drag.
     *
     * ⚠️ ON THE ROOT AND BUBBLING, so a listener may bind to the root it
     * already holds or to the document, whichever it has. The root is handed
     * over in `detail` because a document-level listener has no other way to
     * know which of the four views was redrawn.
     *
     * ⚠️ AND THE FRESH DOCUMENT RIDES WITH IT. A page may own state OUTSIDE the
     * view root — the product's front page states two counts in the app bar,
     * which is rendered into `page-header` and is not inside any of the roots
     * above — and the only honest source for those is the same answer this
     * swap came from. Handing over the parsed document lets whoever owns such a
     * fact read it back without a second fetch, and costs nothing to a listener
     * that ignores it.
     *
     * @param fresh The parsed answer this swap was made from.
     */
    function settle(root: Element, fresh?: Document | null): void {
        root.dispatchEvent(new CustomEvent('tasks:view-redrawn', {
            bubbles: true,
            detail: { root: root, fresh: fresh || null }
        }));
    }

    /**
     * The strip above a calendar grid: which window, and how wide.
     *
     * ⚠️ IT IS OUTSIDE EVERY ROOT ABOVE, and it changes when the view does. On
     * the multi-day clock the `− N +` beside the stepper says how many columns
     * are drawn and links to one more and one fewer — so a swap that redrew the
     * columns and left this alone would leave a control disagreeing with the
     * grid under it, and pressing `+` twice would ask for the same width twice.
     *
     * ⚠️ SWAPPED WHOLE, and it is safe to: nothing binds a listener to this
     * element. calendar-view.js delegates from the document, and every link in
     * it is an ordinary href.
     */
    const BAR = '.tasks-calendar-bar';

    /**
     * The pile of undated work under a calendar grid.
     *
     * ⚠️ IT IS OUTSIDE THE ROOT TOO, and for a reason no selector shows:
     * app.partials.calendar closes `.tasks-calendar` and THEN includes
     * app.partials.undated, so the pile is a sibling of the grid inside
     * `.tasks-calendar-scope`. Everything the swap above put right stopped at
     * the grid's closing tag.
     *
     * ⚠️ AND IT HOLDS THE SAME TASKS THE GRID DOES, which is what made the
     * omission a wrong answer rather than a stale one: a task deleted or moved
     * to another space from the panel went on being drawn in the pile — a
     * drawing of a task that is not there, which can still be dragged onto a
     * day. calendar-span.js has swapped it alongside its own redraw since the
     * pile existed (see swapUndated()); this file simply had not been told.
     *
     * ⚠️ SWAPPED ONLY WHERE BOTH DOCUMENTS HAVE ONE, exactly as BAR is. A board
     * and a list have no pile, and a calendar that has one now had one when it
     * was asked — the same URL and the same controller.
     *
     * ⚠️ CONTENTS AND CLASS, never the element. `is-empty` is what keeps a pile
     * with nothing in it off the page, so a swap of the chips alone leaves an
     * emptied pile standing open under its heading — calendar-span.js's own
     * finding. Replacing the node instead would take calendar-dnd.js's drop
     * target with it.
     *
     * ⚠️ AND A PILE CAN ARRIVE OR LEAVE, WHICH IS WHY THIS IS NOT THE `BAR`'s
     * TWO-SIDED TEST. app.partials.calendar wraps the include in
     * `@unless ($calendar->isYear())` — every mode draws a pile except the
     * year — so "both documents have one" is false in exactly the case a swap
     * crosses that line, and doing nothing there leaves a list of undated work
     * under a year grid that deliberately draws none, or no drop target where
     * one belongs. Not reachable today, and now for a second reason: the only
     * caller that ever passed a url was the multi-day `+ −`
     * (`calendar-view.js`), which stepped a width inside one mode, and that
     * file went in b2aced05 — see refresh()'s own `@param url`. It is written
     * for the four cases anyway, because that is what
     * calendar-span.js's swapUndated() — the precedent this cites — does, and
     * a silent no-op is not a thing to leave for whoever adds the fifth caller.
     */
    const UNDATED = '[data-undated-block]';

    /**
     * Where a pile that was not on the page has to be put.
     *
     * ⚠️ THE SCOPE, NOT THE GRID: the pile is a SIBLING of the grid below it,
     * inside `.tasks-calendar-scope` — swapUndated()'s own note, and the reason
     * appending to the root would put a list of chips inside the cells the drag
     * engine treats as days.
     */
    const SCOPE = '.tasks-calendar-scope';

    /**
     * Put the undated pile in step with the grid above it.
     *
     * ⚠️ FOUR CASES, and the two beyond "both have one" are the ones the note
     * on UNDATED is about. A pile the answer has and the page has not is
     * appended; one the page has and the answer has not is removed.
     *
     * @param live The pile on screen, if any.
     * @param fresh The pile the server just drew, if any.
     */
    function swapUndated(live: Element | null, fresh: Element | null): void {
        if (live && fresh) {
            live.className = fresh.className;
            live.innerHTML = fresh.innerHTML;

            return;
        }

        if (live) {
            live.remove();

            return;
        }

        const scope = fresh ? document.querySelector(SCOPE) : null;

        // `fresh !== null` is what the line above already guarantees — a scope
        // is only looked for when there is a pile to put in it. It is spelled
        // again because the narrowing does not survive the ternary, and the
        // alternative is a cast over the one argument that must not be null.
        if (scope && fresh !== null) {
            // importNode, because `fresh` belongs to the document DOMParser
            // built and not to this one. Adoption happens implicitly on append
            // in every browser that matters; saying it is how the next reader
            // knows the node came from somewhere else.
            scope.appendChild(document.importNode(fresh, true));
        }
    }

    /**
     * Ask for a page and put the view's own element back on screen.
     *
     * ⚠️ A RESPONSE THAT IS NOT THIS PAGE LEAVES THE VIEW ALONE. An expired
     * session answers with the login screen, which carries none of these roots;
     * writing it in would replace the reader's work with a fragment of a form,
     * and reloading to show them a login page they can reach by clicking
     * anything would throw away whatever they had open to do it.
     *
     * @param url The page to ask for; this one by default. A caller
     *        that names ANOTHER url is navigating without a reload, so the
     *        address bar is moved with it, because a URL that no longer
     *        describes the screen is a bookmark, a refresh and a Back that all
     *        lie. ⚠️ NO CALLER PASSES ONE TODAY — the multi-day clock's `+ −`
     *        (`calendar-view.js`) was the only one and went in b2aced05; see
     *        the note on the adopted branch below, which ignores it.
     * @returns Resolves once the swap has happened, rejects when
     *          there was nothing to swap in.
     */
    function refresh(url?: string): Promise<unknown> {
        // ⚠️ THE ADOPTED SCREEN FIRST, AND BEFORE rootOf() RATHER THAN AFTER
        // IT — see adopt() above and the head of this file for the defect
        // that order fixes. Its own reask stands in for the swap, and the
        // promise returned here settles exactly the way that reask settles:
        // resolves with whatever it resolves with (including nothing, for a
        // `reask(): void`), rejects if it rejects OR throws synchronously.
        //
        // ⚠️ `url` IS IGNORED ON THIS PATH, AND NOTHING CAN REACH THAT TODAY.
        // `grep -rn '\.refresh(' resources/js` over the whole tree,
        // 2026-09-15: every live call site is `refresh()` with no argument
        // (web/offline/offline.ts and web/taskUndo.ts reach it through redraw(), which passes
        // none either). The only caller that ever named a url was the
        // multi-day calendar stepper, `calendar-view.js`, deleted with
        // `my-tasks.blade.php` in b2aced05. A future caller that wants to step
        // a url on an adopted screen has to hand that url to the reask: this
        // file cannot navigate a screen it does not own, and pretending to by
        // swapping markup into it is the whole of what went wrong here.
        if (adoptedReask) {
            // Captured so the nested executor below closes over a value
            // TypeScript can see is never null, rather than the mutable
            // outer binding — a type-level necessity the vanilla had no
            // need of, and no change to what runs.
            const reask = adoptedReask;

            return new Promise(function (resolve) {
                resolve(reask());
            });
        }

        const found = rootOf(document);

        if (!found) {
            return Promise.reject(new Error('no view root'));
        }

        generation += 1;

        const mine = generation;
        const root = found.node;
        const selector = found.selector;
        const asked = typeof url === 'string' && url !== '' ? url : window.location.href;

        return fetch(asked, {
            headers: { 'Accept': 'text/html' },
            credentials: 'same-origin'
        }).then(function (response) {
            if (!response.ok) {
                throw new Error('refresh refused');
            }

            return response.text();
        }).then(function (html) {
            if (mine !== generation) {
                // A later ask is already in flight, and its answer is the one
                // that should land. Not an error: the view WILL be redrawn.
                return;
            }

            const answer = new DOMParser().parseFromString(html, 'text/html');
            const fresh = answer.querySelector(selector);

            if (!fresh) {
                throw new Error('not this page');
            }

            root.className = fresh.className;
            root.innerHTML = fresh.innerHTML;

            // ⚠️ AND THE BAR ABOVE IT, WHERE BOTH DOCUMENTS HAVE ONE. See the
            // note on BAR: it is part of the view and outside the root.
            const barNow = document.querySelector(BAR);
            const barNext = answer.querySelector(BAR);

            if (barNow && barNext) {
                barNow.className = barNext.className;
                barNow.innerHTML = barNext.innerHTML;
            }

            // ⚠️ AND THE PILE BELOW IT, though NOT on the same terms as the
            // bar. See the note on UNDATED: it is part of the calendar and
            // outside the root, it draws the same tasks the grid does, and it
            // is the one of the three that can arrive or leave.
            swapUndated(document.querySelector(UNDATED), answer.querySelector(UNDATED));

            // ⚠️ ONLY WHEN A URL WAS ASKED FOR, and `replaceState` rather than
            // `pushState`. This is a redraw of the screen the reader is on, not
            // a new page: a reader who steps the width three times should get
            // Back to wherever they came from, not three widths back.
            if (asked !== window.location.href && window.history
                && typeof window.history.replaceState === 'function') {
                window.history.replaceState(null, '', asked);
            }

            settle(root, answer);
        });
    }

    /**
     * Refresh, and reload the page if that could not be done.
     *
     * ⚠️ THIS IS WHAT THE OLD `window.location.reload()` CALLS BECOME. Every
     * one of them was there to guarantee the reader ends up looking at the
     * server's truth rather than a half-patched tree, and that guarantee is
     * what has to survive: a refresh that fails — offline, an error page, a
     * session that expired mid-drag — must not leave the list showing an order
     * the database does not have. The reload is the floor, not the plan.
     *
     * @returns Never rejects; a failure has already reloaded.
     */
    function redraw(): Promise<unknown> {
        return refresh().catch(function () {
            window.location.reload();
        });
    }

    // ⚠️ settle() IS NOT PUBLISHED. refresh() is its only caller and there is
    // nothing a caller could want from it on its own: re-running the restores
    // without a swap is a no-op at best, and re-reads storage for nothing at
    // worst. `ROOTS` and `rootOf` above are the deliberately public pure half.
    published.refresh = refresh;
    published.redraw = redraw;
}

// ⚠️ GUARDED FOR `typeof window === 'undefined'`, the same rule
// `web/scroller.ts`, `web/timeAmount.ts` and `web/assignPick.ts` follow — no
// app screen is server-rendered today (see the head of this file), but the
// guard costs one comparison and is what stops that becoming a crash the day
// the glob widens.
if (typeof window !== 'undefined') {
    (window as unknown as { TasksViewRefresh: TasksViewRefreshApi }).TasksViewRefresh = published;

    // ⚠️ IMMEDIATELY AFTER THE EXPORT AND BEFORE THE CAPABILITY GUARD IN
    // arm(), so a screen waiting on it is released even in an environment
    // this file then declines to do any swapping in. `adopt()` works there
    // regardless — it touches nothing narrower than `document.dispatchEvent`.
    if (typeof document.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
        document.dispatchEvent(new CustomEvent(READY_EVENT));
    }

    arm();
}

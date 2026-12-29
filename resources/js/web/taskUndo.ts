/**
 * The way back out of a delete, offered where the delete happened.
 *
 * ⚠️ WHY THIS EXISTS. A task goes to the BIN, and the dialog says so — but the
 * only door to that bin is a rail item at the foot of the sidebar, listing
 * every deletion the reader may see across every board. That is the right
 * screen for "what did I delete last week" and the wrong one for the mistake
 * somebody made two seconds ago, which is when almost every restore is wanted.
 * One press here is the whole repair, and it is the SAME restore the bin makes
 * — POST /items/{id}/restore, edit-gated, taking back exactly what that delete
 * took. See TaskTrashService::restore().
 *
 * ⚠️ IT HAS TO SURVIVE A NAVIGATION, WHICH IS WHY IT IS NOT JUST A TOAST. Both
 * surfaces that delete a task end by throwing the document away or asking the
 * server to draw the view again — see thenReload() in web/menu/row.ts — so a
 * notification raised beside the write is drawn for a few milliseconds and
 * lost. The caller says which: offer() where the document lives, remember()
 * where it does not, and this file prints the remembered one on the next load.
 * The same split, and the same reason, as `web/chrome/flashStore.ts` (which was
 * `app/flash.js` until Phase 8 seam #2).
 *
 * ⚠️ AND IT IS NOT flashStore.ts WITH AN EXTRA FIELD. That file carries a
 * SENTENCE, which any page may print without knowing what it is about; this
 * carries an ACT, and the id it is about is the one thing that must not be a
 * string somebody else's code can shape. The URL is built here out of a value
 * idOf() has proved is a whole positive number — never out of the stored string
 * — so a hand-edited key can neither aim the POST elsewhere nor quietly name a
 * different task. The request leaves this page on this origin, with the session
 * attached and the CSRF check satisfied by that alone, so nothing downstream
 * will second-guess an id this file got wrong — which is what makes it worth
 * spelling out.
 *
 * ⚠️ sessionStorage, not localStorage: the offer belongs to this tab's act, and
 * a second tab opened later must not be told about it.
 *
 * ⚠️ AND IT IS A MODULE NOW, BUT THE GLOBAL SURVIVED THE MOVE. This was
 * `resources/js/app/task-undo.js`, an IIFE handed `window` and `document`;
 * Phase 8 ported it, and `window.TasksTaskUndo` is published from MODULE SCOPE
 * at the foot of this file because ONE VANILLA MODULE STILL READS IT —
 * `resources/js/web/menu/row.ts` takes `offer` and `remember` off it at click
 * time. `resources/js/app/task-drawer.js` took `remember` too, until round 5
 * (2026-09-18) deleted the file. That is the `9a93d8d0` shape (the drag
 * engine), not the `e2baa443` one (the cheer, whose global had no vanilla
 * reader and died with the port) — one live vanilla reader is still enough to
 * keep it in that bucket rather than the other.
 *
 * ⚠️ AND IT READS ITS TWO REMAINING NEIGHBOURS OFF `window` RATHER THAN
 * IMPORTING THEM, WHICH IS NOT LAZINESS. `chrome/flashStore.ts` is the React
 * flash store; importing it here would pull React onto every page carrying
 * the Blade layout entry that loads this file (`pages/app-layouts-admin-6.js`),
 * including `/join`, which has no React bundle at all today. `view-refresh.js`
 * is still vanilla. So both stay exactly the late, optional, guarded reads
 * they were — see each seam interface below.
 *
 * ⚠️ `TasksPresented` IS NOT A THIRD ONE ANY MORE. `app/presented.js` is
 * `web/presented.ts` now — plain TypeScript, no React, and not part of an
 * ordered `<script src>`-style entry with this file the way `web/float.ts`
 * and `web/noteMenu.ts` are — so neither reason above applies to it, and
 * `when` is imported directly below instead of read off `window` at call time.
 */

import { t } from './t';
import { when } from './presented';

/* ── what this file reads off `window` ───────────────────────────────────── */

/**
 * The press inside a flash sentence — `chrome/flashStore.ts`'s `FlashAction`,
 * as far as this file ever fills one in.
 */
interface FlashPress {
  label: string;
  onPress: () => void;
}

/**
 * The third argument of the shim's `say`, in **UIkit's own words** because the
 * shim speaks them: `pos` and `timeout`, not `position` and `durationMs`. See
 * `chrome/flashStore.ts`'s own `TasksFlashSayOptions`.
 */
interface FlashSayOptions {
  pos?: string;
  timeout?: number;
  action?: FlashPress;
}

/**
 * `window.TasksFlash` — `chrome/flashStore.ts`'s shim, published from ITS
 * module scope when the React bundle is on the document.
 *
 * ⚠️ EVERY MEMBER IS OPTIONAL, AND THE OPTIONALITY IS THE BEHAVIOUR. The
 * vanilla this replaces guarded each call (`window.TasksFlash &&
 * window.TasksFlash.say`) for two live reasons: a Blade page on the admin
 * layout that does not load the React bundle has no shim at all (`/join`), and
 * a document served by a deploy older than one of these doors would answer with
 * the object and not the member. A required type here would make those guards
 * unwritable — the same argument `seams.ts`'s `TasksComplete` makes.
 */
interface TasksFlashSeam {
  say?(message: string, status?: string, options?: FlashSayOptions): number;
  set?(message: string, status?: string): boolean;
  dismiss?(id: number): void;
  busy?(id: number, busy: boolean): void;
}

/**
 * `window.TasksViewRefresh` — `app/view-refresh.js`'s door.
 *
 * ⚠️ `redraw` IS OPTIONAL FOR A REASON THAT FILE SPELLS OUT. It publishes the
 * object BEFORE its own capability guard and hangs `redraw` on it afterwards
 * (`view-refresh.js:338` and `:639`), so a browser it declines to swap views in
 * has `window.TasksViewRefresh` with no `redraw` on it. tell()'s ladder below
 * is written against exactly that.
 */
interface TasksViewRefreshSeam {
  redraw?: () => unknown;
}

/**
 * The two neighbours, and this file's own publication, as `window` carries
 * them. `seams.ts` keeps the same shape for the React side of the house; this
 * is the vanilla side's, and it is deliberately not that file — importing
 * `seams.ts` would pull the React flash store onto every Blade page.
 *
 * `TasksPresented` is not among them — `when` is imported directly from
 * `./presented` at the top of this file instead. See that import's own note.
 */
interface TaskUndoHost {
  TasksFlash?: TasksFlashSeam;
  TasksViewRefresh?: TasksViewRefreshSeam;
  TasksTaskUndo?: TasksTaskUndo;
}

/** What is published on `window`, and what the two vanilla modules find there. */
interface TasksTaskUndo {
  KEY: string;
  FRESH_MS: number;
  parse(raw: string | null, now: number): number | null;
  remember(taskId: number | string): boolean;
  take(): number | null;
  offer(taskId: number | string): boolean;
}

function host(): TaskUndoHost {
  return window as unknown as TaskUndoHost;
}

/** The one key. Namespaced, because sessionStorage is the whole origin's. */
export const KEY = 'app.undo.deleted';

/**
 * How long a remembered offer is still worth making, in milliseconds.
 *
 * ⚠️ IT IS TAKEN BY THE NEXT LOAD, WHICH IS USUALLY THE RELOAD THE DELETE
 * ITSELF ASKED FOR — a second, at most. The window is what answers the case
 * where that navigation never happened: the reader stayed on the page, went
 * for coffee and opened something else half an hour later. The restore
 * would still work — the bin keeps a task for its whole retention period —
 * but "Undo" over an unrelated screen is a question about a task they have
 * stopped thinking about, and pressing it would put a row back somewhere
 * they are not looking.
 */
export const FRESH_MS = 60000;

/**
 * A task id, or null for anything that is not one.
 *
 * ⚠️ THE WHOLE POINT IS THAT IT IS A NUMBER. This is what stands between a
 * storage value and the URL below it, so `'1/../../spaces/9'` has to fail
 * here rather than be concatenated into a path.
 *
 * ⚠️ AND parseInt() ALONE DOES NOT SAY SO. It reads as far as it can and
 * keeps what it got, so that same string comes back as `1` — not a path
 * anybody could aim, but the WRONG TASK, restored in silence, which is a
 * worse answer than the refusal. A string has to be digits and nothing
 * else; the test names the values this rejects.
 *
 * ⚠️ `String(value)` IS THE COERCION `parseInt` ALREADY PERFORMED. The vanilla
 * handed `parseInt` whatever it was given and let ToString happen inside it —
 * `{}` became `NaN` through `'[object Object]'`, `null` through `'null'`. Doing
 * it in the open is what lets the parameter be `unknown` rather than `any`, and
 * the one input whose behaviour it changes is a `Symbol`, which threw there and
 * is refused here. Neither door onto this function can produce one: `parse()`
 * reads `JSON.parse`'s output and the public entry points take `number |
 * string`.
 *
 * ⚠️ AND THE VANILLA'S `typeof id !== 'number'` IS GONE BECAUSE THE TERNARY
 * PROVES IT. Both arms answer a number; the check could never fail, and the
 * three that follow it are the ones doing the work.
 */
function idOf(value: unknown): number | null {
  if (typeof value === 'string' && !/^[0-9]+$/.test(value)) {
    return null;
  }

  const id = typeof value === 'number' ? value : parseInt(String(value), 10);

  if (!isFinite(id) || Math.floor(id) !== id || id <= 0) {
    return null;
  }

  return id;
}

/**
 * Read a stored offer, or null when there is nothing worth making.
 *
 * ⚠️ Defensive: storage is a string a previous version could have shaped
 * differently, or a reader could have edited by hand. A page must not fail
 * to draw because an offer could not be parsed.
 *
 * @param raw
 * @param now Milliseconds, so the freshness test is testable.
 * @returns The task id.
 */
export function parse(raw: string | null, now: number): number | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(raw);

    if (!parsed) {
      return null;
    }

    // ⚠️ THE CAST ASSERTS NOTHING ABOUT THE VALUES, ONLY THAT READING THEM IS
    // SAFE. `parsed` is whatever `JSON.parse` answered and has just been proved
    // truthy, and a property read on any truthy JSON value — object, array,
    // string, number, `true` — answers `undefined` rather than throwing. Both
    // reads below then refuse `undefined` on their own.
    const offer = parsed as { id?: unknown; at?: unknown };

    const id = idOf(offer.id);
    const at = typeof offer.at === 'number' && isFinite(offer.at) ? offer.at : null;

    if (id === null || at === null) {
      return null;
    }

    // ⚠️ ONLY THE STALE END IS TESTED. A stamp in the future is a clock
    // that moved between the two loads — a real one, on a laptop that
    // slept — and refusing it would drop an offer the reader is about
    // to reach for.
    if (now - at > FRESH_MS) {
      return null;
    }

    return id;
  } catch {
    return null;
  }
}

/**
 * Leave an offer for the page that is about to load.
 *
 * @param taskId
 * @returns False when storage refused it, or the id was not one, so the caller
 *          can decide what to do instead.
 */
export function remember(taskId: number | string): boolean {
  const id = idOf(taskId);

  if (id === null) {
    return false;
  }

  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({
      id: id,
      at: Date.now()
    }));

    return true;
  } catch {
    // Private browsing, or storage disabled.
    return false;
  }
}

/**
 * Take the stored offer and forget it.
 */
export function take(): number | null {
  let stored: string | null = null;

  try {
    stored = window.sessionStorage.getItem(KEY);
    // ⚠️ REMOVED BEFORE IT IS READ, not after: a throw between the two
    // would leave the offer to be made on every load from here on.
    window.sessionStorage.removeItem(KEY);
  } catch {
    return null;
  }

  return parse(stored, Date.now());
}

/**
 * Say something, where the reader is looking.
 *
 * ⚠️ THE MESSAGE IS NOT ESCAPED ANY MORE, AND MUST NOT BE. This file
 * kept its own `escape()` because `UIkit.notification` rendered `message`
 * as HTML and this file was the one putting markup in it — the Undo button
 * `offer()` built by hand. `ui/app/Flash.tsx` draws the string, and
 * `offer()`'s press is a real control rather than a tag, so nothing here
 * builds markup any more and an escaped `&` would reach the reader as
 * `&amp;` in the middle of its own sentence. The helper had no caller left
 * once both of its two went, and went with them.
 *
 * ⚠️ `timeout: 5000` IS UIkit's OWN DEFAULT, STATED. `TasksFlash.say`
 * defaults to 6000, so leaving it out would lengthen this toast.
 */
function say(message: string, status: string): void {
  const flash = host().TasksFlash;

  if (flash && flash.say) {
    flash.say(message, status, {
      pos: 'bottom-center',
      timeout: 5000
    });
  }
}

/**
 * Stand the offer's own "Undo" down, for the round trip its press just
 * started.
 *
 * ⚠️ THIS IS THE PAINT, AND THE VANILLA REALLY HAD IT. undo() took the
 * `<button>` that asked and set `press.disabled = true` on it, which
 * `.tasks-undo-press[disabled] { cursor: default; opacity: .6 }` painted:
 * one attribute buying both the refusal of a second press and the thing
 * the reader could SEE refusing it. The rewrite onto a real `FlashAction`
 * kept the refusal (`offer()`'s `running`) and dropped the paint, because
 * the flag now lives on a record only chrome/flashStore.ts holds. `busy`
 * is that store's door to it, and web/app/mine/childMoveUndo.ts is the
 * same pair written the React way.
 *
 * @param toast The id TasksFlash.say() handed back.
 */
function standDown(toast: number): void {
  const flash = host().TasksFlash;

  if (flash && flash.busy) {
    flash.busy(toast, true);
  }
}

/**
 * Take the offer away — it is spent.
 *
 * ⚠️ IT HAS TO BE ASKED FOR NOW. `UIkit.notification` closed on ANY click
 * inside itself, message or button, so the offer simply went when it was
 * pressed; ui/app/Flash.tsx deliberately does not — a press on a
 * `FlashAction` is contained, by construction, so that each caller decides
 * what becomes of its own toast. Without this the spent offer sat out the
 * rest of its nine seconds with a live "Undo" on it.
 *
 * Silent for a toast that has already gone: the nine-second timer racing
 * a slow restore is the ordinary case here, not a mistake to report.
 *
 * @param toast The id TasksFlash.say() handed back.
 */
function withdraw(toast: number): void {
  const flash = host().TasksFlash;

  if (flash && flash.dismiss) {
    flash.dismiss(toast);
  }
}

/**
 * Report the restore and put the row back on screen.
 *
 * ⚠️ THE LADDER IS SPELLED OUT RATHER THAN redrawOrReload()'d, for the
 * reason web/menu/row.ts gives about its own copy: there is a sentence on each
 * side of that fork. Said out loud where the document lives; left in
 * storage where it is about to be thrown away, which is what TasksFlash is
 * for.
 */
function tell(message: string): void {
  if (!document.dispatchEvent(new CustomEvent('tasks:task-restored', { cancelable: true }))) {
    say(message, 'success');

    return;
  }

  const refresh = host().TasksViewRefresh;

  if (refresh && typeof refresh.redraw === 'function') {
    say(message, 'success');
    // Never rejects: a failure has already reloaded.
    refresh.redraw();

    return;
  }

  const flash = host().TasksFlash;

  // ⚠️ `!flash.set` IS ONE CHECK MORE THAN THE VANILLA HAD, AND IT IS THE TYPE'S
  // DOING. The IIFE wrote `!window.TasksFlash || !window.TasksFlash.set(...)`,
  // which would have thrown a TypeError on a shim carrying the object without
  // that member; the interface above admits the absence, so the absence has to
  // be answered. Unreachable with the shim this product ships — `set` is the
  // oldest of the four doors and `chrome/flashStore.ts` publishes all four in
  // one literal — and a saying-it-out-loud fallback rather than a thrown call
  // is the better answer if it ever is reached.
  if (!flash || !flash.set || !flash.set(message, 'success')) {
    say(message, 'success');
  }

  window.location.reload();
}

/**
 * What `POST /items/{id}/restore` answers — `TrashController::restore()` and
 * the two refusals beside it (`ResolvesTaskAccess::denied()` at 403,
 * `::ruleBroken()` at 422), which are the only three shapes this endpoint can
 * produce. `error` is `$e->getMessage()` in both refusals, hence a string.
 */
interface RestoreAnswer {
  success?: boolean;
  error?: string;
}

/**
 * Put it back.
 *
 * ⚠️ WHAT IS PASSED IN IS A TOAST ID, NOT A CONTROL. This took the
 * `<button>` that asked and set `press.disabled = true` on it; `offer()`
 * below draws no element to hand over, so the refusing is its own
 * `running` flag and the greying is standDown() on the record. What this
 * function still owns is the OTHER half of what the vanilla's click did:
 * the offer goes. It goes HERE rather than at the press, and the
 * difference is one round trip — see the two withdraw() calls below and
 * `offer()`'s own docblock for why the offer is worth keeping on screen,
 * greyed, while the restore is in flight.
 *
 * @param toast The offer's own toast, to take away once there is something to
 *        say in its place.
 */
function undo(id: number, toast: number): Promise<void> {
  return window.fetch('/items/' + id + '/restore', {
    method: 'POST',
    headers: { Accept: 'application/json' }
  }).then(function (response) {
    return response.json().then(function (answer: RestoreAnswer | null) {
      if (!response.ok || !answer || !answer.success) {
        // ⚠️ AND THIS SENTENCE IS NEVER READ BY ANYBODY, which is a defect
        // this port is carrying forward rather than fixing inside a move: the
        // catch below throws the error away and says its own thing. Reported
        // with the port.
        throw new Error((answer && answer.error) || t('trash_cannot_restore'));
      }

      return answer;
    });
  }).then(function () {
    withdraw(toast);

    // ⚠️ THE BIN'S OWN SENTENCE, not a second one meaning the same
    // thing. This act and the Restore button on the trash page are one
    // act, and a reader who has met both should not be told about it in
    // two different words.
    tell(t('trash_restored'));
  }).catch(function () {
    withdraw(toast);

    // ⚠️ AND IT NAMES THE OTHER DOOR, for a reader whose restore
    // failed and who would otherwise be left with an offer that does
    // nothing. The offer is gone by the time this is said — withdrawn
    // on the line above, in the space this sentence then lands in,
    // which is the arrangement the vanilla had for free because UIkit
    // closed its own notification on the click. Saying it BESIDE a
    // spent, greyed offer would be two toasts about one failure.
    say(t('delete_undo_failed'), 'danger');
  });
}

/**
 * Offer the way back, here, now.
 *
 * ⚠️ THE "UNDO" PRESS IS A REAL CONTROL, NOT MARKUP TO FIND AFTERWARDS.
 * This built `message` as a literal
 * `<button class="tasks-undo-press" id="…">` string and found it again with
 * `document.getElementById` a line later — a trick that worked only while
 * `UIkit.notification` rendered `message` as HTML. `ui/app/Flash.tsx`
 * refuses to, so that tag would print as literal characters and the lookup
 * would find nothing: a toast that still looked almost right and could not
 * be pressed at all, with no error and no failing test. `TasksFlash.say`'s
 * `action` carries the press as `{ label, onPress }` instead. The
 * `pressId`, the `drawn` counter that numbered it, the `getElementById`
 * and the listener all went with the markup, and so did the `escape()`
 * that existed to put translated prose safely inside it.
 * `resources/js/web/undo.ts` is this same rewrite for the React twin.
 *
 * ⚠️ AND THE DOUBLE-PRESS GUARD IS TWO THINGS AGAIN, AS IT ALWAYS WAS.
 * `press.disabled = true` on that button refused the second press AND
 * greyed the word; there is no element to reach any more, so `running`
 * keeps the refusing and standDown() keeps the greying, on the record, by
 * the id say() hands back. A rewrite that kept only the flag made a second
 * press during the round trip a silent no-op — the reader pressing a word
 * that still looked live. `running` is deliberately never cleared,
 * matching the `disabled` that was never taken off again: a restore that
 * fails says so through undo()'s own catch and names the other door rather
 * than offering this one twice.
 *
 * ⚠️ AND THE OFFER IS WITHDRAWN WHEN THE RESTORE ANSWERS, NOT AT THE
 * PRESS. Both halves are the vanilla's one click — it greyed the word and
 * UIkit closed the notification on the same event — and they cannot both
 * be at the press here, because a React record removed in the same tick is
 * never drawn greyed and the paint would be a line that can be read but
 * not seen. So the order the vanilla bought with one attribute plus one
 * library default is spelled out over one round trip instead: the word
 * stands down where the reader can see their press was taken, and the box
 * goes in undo()'s own `.then`/`.catch`, exactly where the sentence that
 * replaces it is said. Pressing the BOX still dismisses it at any point,
 * and the nine-second timer still takes it regardless — neither of which
 * the reader lost. web/undo.ts, this file's React twin, dismisses at the
 * press instead: its write cannot be refused in a way the toast could
 * help with, so it has nothing to keep the box up for.
 *
 * ⚠️ LONGER THAN THE PRODUCT'S OTHER TOASTS, which are read or missed.
 * This one has to be read AND acted on, and the product's usual six
 * seconds is the reading alone.
 *
 * @returns False where there was nothing to draw it with.
 */
export function offer(taskId: number | string): boolean {
  const id = idOf(taskId);
  const flash = host().TasksFlash;

  if (id === null || !flash || !flash.say) {
    return false;
  }

  let running = false;

  // ⚠️ THE PRESS CLOSES OVER A VARIABLE THIS SAME STATEMENT ASSIGNS,
  // which is safe and worth saying out loud: the callback is built as an
  // argument, so `toast` is still undefined at the moment it exists —
  // and `say()` answers synchronously, so the id is in place long before
  // a reader can reach the word. childMoveUndo.ts keeps its own id on
  // the offer object for the same reason and in the same order.
  const toast: number = flash.say(t('delete_undo_note'), 'primary', {
    pos: 'bottom-center',
    timeout: 9000,
    action: {
      label: t('delete_undo'),
      onPress: function () {
        if (running) {
          return;
        }

        running = true;

        standDown(toast);
        void undo(id, toast);
      }
    }
  });

  return true;
}

/**
 * Make the offer this tab left behind, if it is still worth making.
 */
function show(): void {
  const id = take();

  if (id === null) {
    return;
  }

  // ⚠️ A `const` ARROW RATHER THAN THE VANILLA'S `function draw()`, and the
  // reason is the narrowing above: a hoisted function declaration is compiled
  // against `id` as `number | null`, because it could in principle have been
  // called before the guard ran. One expression, same two call sites.
  const draw = (): void => {
    offer(id);
  };

  // ⚠️ AFTER LOAD, and the state is checked first — flashStore.ts's reasons,
  // both of them: this file is pushed with the product's other scripts,
  // which is before UIkit's own bundle has necessarily run, and on an
  // activated prerender this runs from `prerenderingchange`, long after
  // that document's `load` has fired.
  if (document.readyState === 'complete') {
    draw();

    return;
  }

  window.addEventListener('load', draw);
}

/**
 * `window.TasksTaskUndo` — published HERE, at MODULE SCOPE, the instant this
 * file is imported.
 *
 * ⚠️ IT SURVIVED THE PORT BECAUSE ONE VANILLA MODULE STILL READS IT, and it
 * is not in this TypeScript program. `web/menu/row.ts` calls `offer` and
 * `remember` from its own two delete paths. `task-drawer.js` called
 * `remember` too, from the panel's, until round 5 (2026-09-18) deleted the
 * file — `remember` now has the one reader `offer` always had.
 * `web/menu/row.ts` looks the object up at CALL time and guards on it, so the
 * order this file lands in among a page's scripts costs nothing — which is what
 * `pages/app-layouts-admin-6.js`'s note beside the import already says.
 *
 * ⚠️ AND ALL SIX MEMBERS STAY, THOUGH FOUR NOW HAVE NO READER AT ALL. The
 * object's own docblock used to explain `KEY`, `FRESH_MS`, `parse` and `take`
 * as "the pure helpers for the Node tests" — and that reason is gone, because
 * `tests/js/tasks-task-undo.test.mjs` went with the port and its replacement
 * imports this module's named exports directly. They are kept anyway: narrowing
 * a published global is a decision about who is entitled to find what, not a
 * translation, and this commit is a translation. `__tests__/taskUndo.test.ts`
 * spells the roster out so a member cannot go quietly.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` has no
 * window at all, and a bare top-level assignment would throw at IMPORT time
 * rather than simply do nothing. `drag/engine.ts` and `chrome/flashStore.ts`
 * publish their own under the same guard, for the same reason.
 *
 * ⚠️ AND THE PUBLICATION COMES BEFORE THE CAPABILITY GUARD BELOW, exactly as it
 * did: a browser with no `fetch` still gets the object — `remember()` and
 * `take()` need only storage — it simply never mounts the offer it left behind.
 */
if (typeof window !== 'undefined') {
  host().TasksTaskUndo = {
    KEY: KEY,
    FRESH_MS: FRESH_MS,
    parse: parse,
    remember: remember,
    take: take,
    offer: offer
  };

  // ⚠️ TWO FEATURE DETECTS `lib.dom` CALLS IMPOSSIBLE, READ THROUGH SHAPES THAT
  // ADMIT THEIR ABSENCE RATHER THAN DELETED. The runtime guarantee is the
  // opposite of the type's: this file is loaded by a Blade layout on every page
  // in the product, and the vanilla declined to wire anything on a browser too
  // old to fetch or to look an element up. `drag/engine.ts` narrows its own four
  // the same way.
  const capable = {
    getElementById: (document as unknown as { getElementById?: unknown }).getElementById,
    fetch: (window as unknown as { fetch?: unknown }).fetch
  };

  if (capable.getElementById && typeof capable.fetch === 'function') {
    // ⚠️ NOT INSIDE A PRERENDER. The read in show() is a TAKE, so running it in
    // a document the reader may never see eats the offer the next real load was
    // supposed to make. See web/presented.ts.
    when(show);
  }
}

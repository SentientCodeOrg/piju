/**
 * Script entry for tasks/layouts/admin.blade.php (block 6 of 6).
 *
 * ⚠️ ORDER IS THE CONTRACT. These files were <script src> tags in the view,
 * executed top to bottom, and they talk to each other through `window.Tasks*`
 * seams written at load. Rollup runs side-effect imports in statement order,
 * so this list IS that order -- reordering it is a behaviour change, not a
 * tidy-up. The notes that were beside the tags came with them.
 *
 * ⚠️ ONE BLOCK OF THE VIEW, NOT THE WHOLE VIEW. The generator never crossed a
 * Blade directive, so whatever @if guarded these tags still guards this entry.
 */

// ⚠️ ON EVERY PAGE IN THE PRODUCT, because every box that takes a paste is on
// one: the board and list composers, quick add, the drawer's name, the list's
// inline name, and the description and comment editors.
// ⚠️ AND IT LOADS AFTER ALL OF THEM, which is not a mistake and is not
// fixable from here: a Blade layout's pushed scripts come out BELOW its
// child view's, and those views used to load task-drawer.js and
// task-create.js — task-create.js gone with the /mine React cutover,
// task-drawer.js in round 5 (2026-09-18), and neither view survived them.
// So every caller looks `window.TasksLinkTitle` up when something is pasted
// rather than when it is wired — a guard read at load time switches the
// feature off in silence, which is exactly what the drawer's name box did
// until it was tried in a browser.
import '../web/linkTitle';
// ⚠️ QUICK ADD WAS HERE AND IS REACT — round 4b-ii, 2026-09-18. The line was
// `import '../web/quickAdd/box';`, and it is gone with the module and with the
// two partials it drove: the composer is `web/chrome/QuickAddHost.tsx` and
// `web/chrome/quickAddStore.ts`, reached by `Shell.tsx`'s own bundle rather
// than by this stack. Deleting the line was not optional on the day the host
// was mounted — both modules assign `window.TasksQuickAdd` bare, so a document
// running both would have kept whichever it evaluated last. `web/quickAdd/
// parse.ts` survives the deletion: the store imports the grammar directly, as
// `box.ts` did since round 3, so it is still exactly one evaluation whoever
// asks for it.
// ⚠️ "PLAN WITH AI" WAS HERE AND IS REACT TOO — Phase 8 round 6, 2026-09-18.
// The line was `import '../web/planWithAi';`, and it is gone with the module
// and with the Blade partial it wired: `app.partials.plan-with-ai` sat behind
// `@if (!($reactShell ?? false))` in `admin.blade.php`, a guard that had been
// permanently false since the React cutover, so `#tasks-aiplan-modal` was
// never once on the page this entry loads on. The button is
// `web/app/plan/PlanWithAiHost.tsx` now, mounted by `Shell.tsx`'s own bundle
// on every Inertia screen rather than by this stack — the same move quick add
// made in round 4b-ii, above. Deleting the line was not a collision fix, and
// no collision ever existed to fix: the vanilla file published nothing on
// `window` — its own docblock said "AND THE GLOBAL WENT WITH THE IIFE," and
// `web/__tests__/planWithAi.test.ts` asserted that importing it left
// `window.TasksPlanWithAi` undefined; its five names were plain module
// `export`s, read directly by callers, never properties of a global object.
// The real reason is the one above: `wire()` returned at `if (!modal)
// return` on every page this entry loads on, because nothing ever rendered
// `#tasks-aiplan-modal` — the `@if (!($reactShell ?? false))` guard stayed
// false on every request this view ever served, so the include never once
// fired. `groupBoards`/`filterBoards`, the two functions
// `tests/js` used to need this file's exports for, have a maintained twin at
// `ui/app/quickAdd/quickAddCalc.ts:823,888` — proven equivalent rather than
// merely similar, in `web/app/plan/__tests__/PlanWithAiHost.test.tsx`'s own
// docblock.
// ⚠️ LAST OF THE THREE. The search box is NOT "above", as this line used to say
// and never was: since round 4b-i it is React — `web/chrome/searchOverlayStore.ts`,
// which publishes `window.TasksSearchModal` at import time and is reached by
// `Shell.tsx`'s own bundle, not by this stack at all. (It was
// `web/searchModal.ts`, from this entry's sibling `app-layouts-admin-2.js`,
// until that file was deleted with the partial it drove.) This calls into all
// three and into search-box.js, which the two toolbar pages load; each is read
// at keypress time, so a miss falls through, not throws.
import '../web/shortcuts';
// ⚠️ ON EVERY PAGE, FOR THE REASON flash.js USED TO STATE DIRECTLY ABOVE
// THIS LINE — Phase 8 seam #2 deleted that module and took its comment with it;
// the reasoning now lives in resources/js/web/chrome/flashStore.ts. A delete
// reloads or swaps the view, so the way back out of one has to be left behind
// and made by whatever loads next — which is any page in the product, including
// the ones that cannot delete anything. The two delete paths look this file up
// at CALL time, so its position among the layout's scripts (which used to come
// out BELOW the child view's, task-drawer.js included, before round 5,
// 2026-09-18 deleted it) costs nothing.
// ⚠️ AND IT IS ONE OF THE SIX TypeScript MODULES IN THIS LIST — counted by
// LISTING them rather than by adjusting the last number, because this line has
// been wrong twice by doing the latter. They are, in file order:
// `web/linkTitle`, `web/shortcuts`, `web/taskUndo`, `web/scroller`,
// `web/offline/commands` and `web/offline/offline`. It read seven while there
// were eight — `web/quickAdd/box.ts` was the uncounted one — and round 4b-ii
// deleting that module is what made the number true; round 6 (2026-09-18)
// deleting `web/planWithAi` took it from seven to six. Phase 8 seam #7 ported
// this one, and `window.TasksTaskUndo` — which web/menu/row.ts
// reads, and which task-drawer.js did too until round 5 (2026-09-18) deleted
// it — is published from its module scope. Both import nothing but the
// translator; an entry here importing React would be refused.
import '../web/taskUndo';
// ⚠️ ON EVERY PAGE, because the `?` is on four views and there is nothing to
// gain by naming them: it binds one delegated listener and its opening pass
// finds no buttons anywhere else. @see app.partials.hint.
import '../web/hint';
// ⚠️ BEFORE keep-place.js, and it used to matter for agenda.js too — both
// asked it which element this page scrolls, and a page that got the wrong
// answer would fail in silence rather than throw — see web/scroller.ts.
// agenda.js left the vanilla layer in round 3 and was never one of this
// entry's own imports anyway (it loaded off a different page's stack), so
// only keep-place.js's half of this still applies here. Both looked the
// global up at USE time rather than at wire time, so the order here was belt
// and braces; it is stated anyway, because the one that reads it at load
// time is the one that quietly stops working.
import '../web/scroller';
// ⚠️ ON EVERY PAGE, for the same reason and about the other half of what a
// reload costs. The browser restores scroll position by itself — from the
// document as it stands the instant it is parsed, which in this product is a
// list with every sub-task branch folded and therefore far shorter than the
// one the reader left. Its restore is clamped to that height and the number
// it wanted is gone.
import '../web/keepPlace';
// ⚠️ ON EVERY PAGE, and about the OTHER way a reader returns to one. These
// responses carry `Cache-Control: no-cache, private` and register no `unload`
// handler, which are the conditions for the browser's back-forward cache — so
// Back restores the document as a frozen snapshot rather than asking again,
// and a board that changed while the reader was elsewhere comes back saying
// what it used to. Worse, a page left with the drawer open comes back still
// carrying UIkit's scroll lock, and will not move.
import '../web/backFresh';
// Work that could not leave the machine.
// ⚠️ THE THREE ARE ORDERED AND ALL OF THEM DEPEND ON THE HEAD. offline-store.js
// publishes the storage port and installs nothing; offline-outbox.js picks a
// floor out of it and installs itself onto transport-interceptor.js, which
// partials/csrf.blade.php loads in the <head> — a page carrying no CSRF token
// has no interceptor, the outbox returns null, and every write on it fails
// exactly as it did before any of this existed. web/offline/offline.ts then
// reads the instance the second file published and registers this product's
// allowlist, so it cannot come first.
// ⚠️ AND THE PORT MUST COME BEFORE THE OUTBOX, NOT MERELY WITH IT. The outbox
// looks for `window.SentientOfflineStore` while it is being parsed; loaded the
// other way round it finds nothing, returns null, and the product loses its
// queue silently — which looks exactly like a page without a CSRF token.
// ⚠️ AND THE PRODUCT-WIDE LAYOUT IS THE RIGHT PLACE FOR THE LAST. The queue
// survives the tab that made it: somebody who ticked three tasks off in a
// tunnel and closed the laptop gets them sent by whichever Tasks page they
// open next, which only works if every page in the product drains.
// ⚠️ AND THE VOCABULARY BEFORE BOTH OF THE PRODUCT'S OWN HALVES.
// web/offline/commands.ts is the one list of what this product can do with no
// network —
// web/offline/offline.ts projects the outbox's allowlist out of it and
// offline-view.js projects the controls pressable out of the same entries. Loaded
// after either, both find nothing and answer with the behaviour of a product
// that has no offline at all: no rule, nothing live. Silent, safe, and wrong.
import '../web/offline/commands';
import '../web/offline/commandQueue/bootstrap';
import '../offline-browser.js';
import '../web/offline/offline';
// The other half: the page itself, kept for a network that has gone.
// ⚠️ THE FLAG IS A META TAG, NOT AN INLINE `window.X = @json(...)`. It is
// read by offline-cache.js at a moment when the only other thing it needs —
// the admin id — is also a meta tag in the <head>, and one place to look
// beats two. It is also what makes the OFF path work: the tag is either
// there saying 1 or it is not, and absent is off. It is pushed to
// `head-scripts` below, because a <meta> belongs in the head.
// ⚠️ AND `offline-view.js` LOADS WHETHER OR NOT THE CACHE IS ON. It answers
// `navigator.onLine`, which is true of a live page whose network has just
// died as much as of one drawn from the cache — the banner and the frozen
// board are worth having either way, and the reader who has just lost signal
// mid-board is the one they were written for.
import '../web/offline/cache';
import '../web/offline/view';
// ⚠️ LAST, AND IT USUALLY DOES NOTHING. The browser telling the application
// which time zone it is in, for a reader whose column is empty — which is how
// somebody who arrived through SSO gets one, since that door redirects from
// another host and posts no form of ours. It reads a flag the layout writes and
// returns immediately when the answer is already known, so the cost on every
// other page is one comparison. @see tasks/learn-timezone.js.
import '../web/learnTimezone';
// ⚠️ LAST, AND HERE THE POSITION *IS* THE CONTRACT.
// context-menu.js takes the browser's own right-click menu away everywhere the
// product has not already answered the press, and it tells the two cases apart
// by reading `event.defaultPrevented`. web/menu/row.ts and web/noteMenu.ts prevent as
// they open, so both have to have bound first; this is the layout's last block
// and a layout's pushed scripts come out BELOW its child view's, so being at
// the foot of this file is being last in the product.
// Called rather than imported for effect: the desktop reuses this module's
// helpers and must not get the browser's policy with them.
import { installContextMenu } from '../web/contextMenu';
installContextMenu();

// A link to a note, read rather than edited, opens a two-row popover (new tab
// or post-it) instead of navigating away from the open task. Capture on
// `document`, so it answers before any screen's own link rule (Notes.tsx
// skips a press that is already defaultPrevented).
import { wireNoteLinks } from '../web/rich/noteLinks';
wireNoteLinks(document);

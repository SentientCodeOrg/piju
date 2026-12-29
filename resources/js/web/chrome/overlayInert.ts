/**
 * The one `inert` sweep every overlay that sweeps in this product shares —
 * marking each `<body>` child `inert` except the overlay's own root and
 * whatever else is already open above it, and releasing exactly what it
 * marked. No React; every host below still owns its own effect, its own
 * `keep` node and its own `useRef<HTMLElement[]>` — this module is the
 * predicate, the two DOM operations and, since the open-overlay stack at the
 * bottom of this file, the Escape listener an overlay binds by asking for its
 * place in that stack. Nine call sites stop carrying nine copies of the same
 * two-line `if`, and five stop carrying five copies of the same handler.
 *
 * ⚠️ "EVERY OVERLAY THAT SWEEPS" IS NARROWER THAN "EVERY OVERLAY", AND ROUND
 * 5 IS WHERE THAT STOPPED BEING A QUIBBLE. Of the five dialogs marked in that
 * round, not one calls `sweepInert()`: `app/task/TaskDialogHost.tsx` because
 * `TaskPanelHost` has already swept for the life of the open panel (its own
 * docblock), and the rest because they never grew one. And two of them —
 * `app/home/ShiftDialog.tsx` and `app/plan/ClockHost.tsx`'s event dialog —
 * are not `<body>` children at all: they are drawn INSIDE their screen's
 * tree, so an overlay sweeping over them inerts the page container and takes
 * them with it however they are marked, which is the right answer, and what
 * the mark buys THOSE two is the six fences below and nothing else. Marking
 * and sweeping are separate things an overlay may need independently: a
 * `<body>` child needs the mark for both, an in-tree dialog needs it for the
 * fences alone, and a dialog that needs neither is one that is not drawn over
 * the page.
 *
 * ⚠️ WHY THIS WAS NINE COPIES, NOT ONE FUNCTION, UNTIL NOW. `ConfirmDialogHost
 * .tsx`, `ConfirmEmailDialogHost.tsx`, `settings/Host.tsx`,
 * `app/task/TaskPanelHost.tsx`, `app/notes/FolderShareDialogHost.tsx`,
 * `app/plan/PlanWithAiHost.tsx`, `app/plan/PlanWeekHost.tsx` and
 * `app/plan/PlanCloseHost.tsx` each grew this sweep independently, on
 * whichever screen hit the bug first — `TaskPanelHost.tsx`'s own history is
 * the record of it: a sub-task row's ⋯ menu raising a delete confirm from
 * INSIDE an open task panel found the panel's sweep had already inerted
 * everything but itself, because the confirm dialog did not exist yet when
 * the sweep ran, and it wore neither of the two exemptions that existed at
 * the time. The fix that day was `[uk-modal]`, keyed on the attribute rather
 * than the six Blade modal ids, so a seventh dialog pushed onto the same
 * UIkit stack would inherit the exemption instead of reintroducing the bug;
 * Phase 8 added `[data-piju-confirm]` the same way when `ConfirmDialogHost
 * .tsx` replaced `#tasks-confirm-modal` with a portalled node of its own.
 * Both fixes were copied by hand into every sweep that existed on the day
 * each was found — eight of them, once `FolderShareDialogHost.tsx` and the
 * three `plan/` hosts are counted — which is exactly the shape of guard that
 * drifts: the day a fix lands in seven files and a copy-paste misses the
 * eighth, that eighth host inerts the thing it was supposed to spare and
 * nothing here says so until somebody hits it live. Centralising the
 * predicate does not change what any of the eight hosts do today; it changes
 * how many places have to be remembered the next time a ninth dialog needs
 * the same exemption.
 *
 * ⚠️ AND `OVERLAY_ATTR` IS THAT NINTH CASE, WRITTEN IN BEFORE IT IS NEEDED.
 * The dialog hosts about to be built portal their own root to `document.body`
 * exactly like the eight above, but wear neither `[uk-modal]` (they are not
 * UIkit) nor `[data-piju-confirm]` (they are not `ConfirmDialogHost.tsx`'s
 * own node) — nothing marks them safe, so the instant any of the eight
 * existing sweeps ran while one of them was open, it would be inerted:
 * unclickable, unfocusable, and Escape would close the host underneath
 * instead of the dialog actually on top. `data-piju-overlay` is a generic
 * marker any future portalled overlay can carry so every sweep already
 * spares it, the same way `[uk-modal]` and `[data-piju-confirm]` did at the
 * time — set on the new host's own root the day it is written, nothing else
 * to touch. (`[uk-modal]` is no longer one of the two: round 5 deleted its
 * last subject and the clause with it. See `isOverlayExempt()` below.) It
 * wore nothing at all on the day this paragraph was written, and the
 * paragraph two below is the account of what that turned out to be for
 * besides the sweep.
 *
 * ⚠️ HOW MANY WEAR IT IS A QUESTION TO ASK THE TREE, NOT THIS COMMENT. This
 * paragraph said "eleven hosts wear it now" and was wrong by two before round
 * 5's review ever read it: `ConfirmEmailDialogHost.tsx` and `settings/Host
 * .tsx` had been given the mark without the count moving. A number written
 * here goes stale the next time a dialog is built, silently, and a stale
 * number reads as an inventory somebody has checked. The members, on demand:
 *
 *     grep -rl "\[OVERLAY_ATTR\]: ''" resources/js --include='*.tsx' \
 *       | grep -v __tests__
 *
 * plus `web/filePreview.ts`, which sets and clears the attribute by hand
 * rather than stamping it in JSX (its own docblock says why), and
 * `ConfirmDialogHost.tsx`, which wears `data-piju-confirm` instead.
 *
 * ⚠️ AND THE LIST IS NOT COMPLETE, WHICH IS THE OTHER HALF OF NOT WRITING A
 * NUMBER. Round 5's adversarial review found five `position: fixed` dialogs
 * drawn over the page wearing no mark at all — `app/task/TaskDialogHost.tsx`
 * (the task's delete and merge questions), `app/mine/SpaceSettingsModal.tsx`,
 * `app/home/ShiftDialog.tsx`, `app/plan/ClockHost.tsx`'s event dialog and
 * `filePreview.ts`'s lightbox — none of which had ever been reachable through
 * the retired `.uk-modal.uk-open` arm, and all five of which are marked in
 * the same change as this paragraph. `app/spaces/SpaceCreateHost.tsx`'s
 * `.tasks-create-pop` (fixed, `z-index: 991`, a viewport veil of its own) is
 * a SIXTH of exactly that shape and is NOT marked: it was outside the
 * ownership of the unit that fixed the other five and is recorded here so the
 * gap is written down rather than implied away. Anything newly portalled over
 * the page needs the mark; nothing in the suite will ask for it.
 *
 * ⚠️ `sweepInert` RETURNS ONLY WHAT IT MARKED — the existing contract, kept
 * exactly, not "every currently-inert child" re-queried on release. A
 * sibling that arrived already `inert` for some other reason (a UIkit modal
 * open closed, a different overlay's own sweep still live) is left alone in
 * both directions: never marked again here, and never released by a cleanup
 * that did not mark it. `releaseInert` trusts the list it is handed for
 * exactly that reason — it does not re-scan `document.body` to decide what
 * counts as "this effect's own", because it has no way to tell that apart
 * from an overlay that opened after this one and is still up.
 *
 * ⚠️ AND THE OPEN-OVERLAY STACK BELOW, WHICH IS WHY THIS FILE IS THE OVERLAY
 * MODULE AND NOT MERELY THE `inert` ONE. `inert` answers "what may the
 * pointer and Tab reach while this overlay is up"; the stack answers the
 * other half of the same question — "whose Escape is this" — and the two
 * belong in one file because every host that asks the first asks the second
 * in the very next effect.
 *
 * The defect it exists for: five hosts (`ConfirmDialogHost.tsx`,
 * `PromptDialogHost.tsx`, `DeleteDialogHost.tsx`,
 * `BlockRepeatDialogHost.tsx`, `EventDetailDialogHost.tsx`) each bound their
 * own Escape listener on `window` in CAPTURE and called `stopPropagation()`.
 * That is the right target — `window` is ahead of `document` on the capture
 * PATH whatever order anything registered in, so a `document`-capture
 * listener (`PlanWithAiHost.tsx`, `PlanCloseHost.tsx`, `PlanWeekHost.tsx`,
 * `TaskDialogHost.tsx`, `TaskSurface`) can never pre-empt one of them. What
 * it never was is an answer between the five THEMSELVES: `stopPropagation()`
 * does not stop a sibling listener on the target it was called from, so with
 * two dialogs open both handlers ran and one Escape closed both. Live: ⋯ →
 * Delete starts `deleteDialogStore.ts`'s `/delete-preview` fetch with no
 * overlay up yet; before it lands the reader opens another row's ⋯ → "Copy
 * link" and the prompt opens; the preview resolves and the delete dialog
 * opens on top; one Escape dismissed the delete AND the prompt underneath it,
 * which the reader had not finished with. Until this round the bug was
 * unreachable — `ConfirmDialogHost.tsx` was the only `window`-capture host —
 * and nothing about layers reintroduces it or fixes it: the four new hosts
 * all sit at 1240, so "topmost" is no longer implied by a z-index either.
 *
 * ⚠️ `stopImmediatePropagation()` ALONE WOULD HAVE BEEN THE WRONG FIX, AND
 * IS WHY THE STACK EXISTS RATHER THAN A ONE-WORD SUBSTITUTION. Capture
 * listeners on the SAME target run in REGISTRATION order, and each host
 * registers the moment it opens — so the FIRST-opened dialog's listener runs
 * first. Stopping immediately with nothing else changed would have closed the
 * OLDEST dialog and left the one on top standing: the opposite of what a
 * reader means by Escape, and worse than closing both, because it is silent.
 * Escape must close the TOPMOST overlay and only that one, so something has
 * to know which one that is. Registration order cannot say (it is open
 * order, which is the answer upside down) and the z-index cannot say (four
 * of the five share 1240), so this stack says: last in, first out, asked by
 * identity rather than by name.
 *
 * ⚠️ ONE CALL, NOT A `push`/`pop`/`isTop` TRIO THE HOSTS WIRE THEMSELVES.
 * `openOverlay()` takes the top of the stack, binds the listener, and hands
 * back the one function that undoes both — so a host's whole Escape effect is
 * `if (!isOpen) return; return openOverlay(onCancel);` and there is no order
 * to get wrong in five places. It also makes the two ways an overlay can
 * leave the same way: React runs an effect's cleanup on unmount exactly as it
 * does when `isOpen` goes false, so a host torn down with its dialog still
 * open gives the stack back too. A host that popped from its own close
 * handler instead would wedge the stack the day it was unmounted while open —
 * every dialog underneath it would go deaf to Escape, with nothing on screen
 * to say why.
 *
 * ⚠️ TWO OVERLAYS OPENING IN THE SAME TICK GET TWO ENTRIES, NOT ONE. The
 * entry is a fresh object per call, never a name or a type — nothing dedupes,
 * nothing overwrites, and the same host opening, closing and opening again
 * gets a new one each time. When two hosts' effects run in the same commit
 * the later effect is the later push (React runs them in tree order), which
 * is the only order available to anything at that point; a release removes
 * its OWN entry by identity wherever it sits, so a host closing from the
 * middle of the stack neither disturbs the top nor leaves a hole.
 *
 * ⚠️ AND THE THIRD THING THIS FILE OWNS, AS OF ROUND 4b-i: HOW THE REST OF
 * THE PRODUCT ASKS "IS A DIALOG OVER THE PAGE". Until Phase 8 that question
 * had one spelling everywhere — `.uk-modal.uk-open`, UIkit's own `Class`
 * mixin writing `uk-modal` at connect and `uk-open` while shown — and five
 * sites across four unrelated modules fence their own behaviour on it:
 * `web/shortcuts.ts`'s `covered()` and `drawerOnTop()`,
 * `web/cursor/row.ts`'s `elsewhereIsOpen()`,
 * `web/app/notes/FolderShareDialogHost.tsx`'s `dialogAboveIsOpen()` and
 * `web/menu/row.ts`'s `current.modal`. A React overlay wears neither class,
 * so every one of those fences stood open the day the first host portalled a
 * dialog of its own: `q` threw quick add — already `inert` from the sweep
 * above — over an open box, ↓ drove the PAGE's row cursor behind a backdrop,
 * and a menu row that hands over to the page left the dialog standing over
 * what it had just opened. `OVERLAY_ROOTS` and `DIALOG_OVER_PAGE` below are
 * the one place that list is written, so the next mark a host wears is added
 * here and nowhere else.
 *
 * ⚠️ AND AS OF ROUND 5 THE UIkit HALF OF THAT SPELLING IS GONE — from
 * `DIALOG_OVER_PAGE` here and from `menu/row.ts`'s own `closest()` selector,
 * the one fence site that never composed this constant. `.uk-modal.uk-open`
 * is not a live spelling anywhere in this product's fences any more, and a
 * comment that says otherwise is a defect. What made the retirement safe was
 * giving `web/bug-report/BugReportHost.tsx` — mounted on EVERY React page,
 * wearing `class="uk-modal … uk-open"` and no mark at all — `OVERLAY_ATTR`
 * first; see `DIALOG_OVER_PAGE`'s own note. The exemption in
 * `isOverlayExempt()` below is a different rule with a different subject and
 * deliberately KEPT; its own docblock says why.
 *
 * ⚠️ AND THEY ARE THREE DIFFERENT QUESTIONS, NOT ONE HELPER. "Is anything
 * open at all" (`shortcuts.ts`, `cursor/row.ts` — neither is an overlay, so
 * neither can answer "yes, you"), "is something ABOVE ME open"
 * (`FolderShareDialogHost.tsx`, which wears `OVERLAY_ATTR` itself and must
 * exclude its own root) and "which overlay is this element INSIDE"
 * (`menu/row.ts`, answered by `closest()` and therefore self-scoped). A
 * single `anyOverlayOpen()` would answer the second one wrongly, and
 * silently: the host would fence against itself and go deaf to its own
 * Escape.
 */

/**
 * Carried by a portalled overlay's own root so every sweep below spares it
 * without knowing its name — see this file's own docblock on why the name
 * exists before anything wears it.
 */
export const OVERLAY_ATTR = 'data-piju-overlay';

/**
 * `resources/views/components/auth-modal.blade.php`'s own root — the interim
 * login card, and the one node in this product a sweep must spare that cannot
 * be given `OVERLAY_ATTR` instead.
 *
 * ⚠️ THIS IS A LOCKOUT, NOT A SWALLOWED KEYSTROKE, WHICH IS WHY IT IS THE ONE
 * BEHAVIOURAL LINE IN AN OTHERWISE DOCUMENTATION-ONLY PASS. That partial is
 * `@include`d by `resources/views/inertia.blade.php:909` as a SIBLING of
 * `#app` on every authenticated document this product serves — so it is a
 * `<body>` child, and `sweepInert()` below walks exactly those. It carries
 * `hidden`, not `inert`, so the "already `inert` for some other reason" skip
 * never applied to it, and it wore no mark, so `isOverlayExempt()` answered
 * false: any open React overlay marked it `inert`. Then the reader's session
 * lapses while they are in quick add or the bug-report form, a request comes
 * back 401, `resources/js/auth-modal.js:118` unhides the card and focuses it,
 * and it paints at `z-index: 1500` over everything — unclickable,
 * untypable-into, and by that file's own comment *"Escape is deliberately not
 * a way out here"*. There is no way back to the product but a reload, which
 * is the reader's unsaved work, which is the one thing the interim modal
 * exists to save.
 *
 * ⚠️ AND IT CANNOT BE `OVERLAY_ATTR` ON THE BLADE NODE, WHICH IS THE OBVIOUS
 * FIX AND IS WORSE THAN THE DEFECT. This node is rendered on every document
 * and lives for the life of it, `hidden` between lapses — so a mark stamped
 * in the markup would make `document.querySelector(DIALOG_OVER_PAGE)` answer
 * on EVERY page of the product, permanently. All six fences would read "a
 * dialog is drawn over the page" forever: `q`, `s`, the arrows, the Tab
 * chords and `menu/row.ts`'s hand-over, dead everywhere, for a login card
 * nobody has seen. Presence is openness for a React host (see `OVERLAY_ROOTS`
 * below) precisely because a React host renders nothing while it is shut;
 * this one renders while it is shut, so it is named here — where the question
 * is only "what may a sweep not touch" — and nowhere else. `filePreview.ts`'s
 * lightbox is the same problem answered the other way: a permanent node too,
 * but one this product's own TypeScript owns, so it sets and clears the mark
 * around `hidden` rather than needing a name in here.
 *
 * ⚠️ BY `id`, WHICH IS WHAT THE PARTIAL ACTUALLY GUARANTEES. `auth-modal.js`
 * resolves the same element by the same `id` (`modalElement()`), and
 * `Tests\Feature\User\AuthModalInEveryLayoutTest` pins the partial onto every
 * authenticated layout — so the id is already load-bearing in two places and
 * this is a third reader of it rather than a new contract.
 */
const AUTH_MODAL_ID = 'auth-modal';

/**
 * Every overlay root in this product, by the two marks its hosts wear —
 * `OVERLAY_ATTR` on most of them (the grep is in this file's own docblock;
 * a count here would be an inventory nobody checked) and
 * `ConfirmDialogHost.tsx`'s own `data-piju-confirm`, which predates it and is
 * read separately by `TaskPanelHost.tsx`'s sweep for reasons stated there.
 *
 * ⚠️ IT NAMES A ROOT, NOT A STATE — FOR A REACT HOST. One renders NOTHING
 * while its dialog is shut (there is no hidden node to carry an `is-open`
 * class), so presence IS openness for it, which is exactly why the class-era
 * spelling needed `.uk-open` and this half must not grow an equivalent.
 *
 * ⚠️ AND THAT IS A PROPERTY OF THE HOST, NOT OF THE MARK, WHICH IS THE TRAP
 * FOR ANYTHING THAT IS NOT A REACT HOST. A node that outlives its own
 * openness — `filePreview.ts`'s lightbox, built once and parked on `<body>`
 * `hidden` between opens; `PlanWithAiHost.tsx`'s backdrop, held mounted
 * through a ~300ms exit transition — makes this selector answer for a dialog
 * nobody can see, and every fence reading it goes quiet with nothing on
 * screen to say why. Both of those set and clear the attribute around the
 * state that actually means "open"; each file's own comment says which. The
 * interim login card is the third case and the one that cannot be marked at
 * all — see `AUTH_MODAL_ID` above.
 *
 * ⚠️ AND `[data-task-panel]` IS DELIBERATELY NOT IN IT. `TaskPanelHost.tsx`'s
 * root is the one overlay in the product with a DOCKED placement (`split`),
 * where the list beside it is live and the page is emphatically not out of
 * reach — so every fence that reads it reads its VALUE, and folding it in
 * here would flatten that carve-out into "a panel is up" at three sites at
 * once. It stays spelled out where it is asked.
 */
export const OVERLAY_ROOTS = `[${OVERLAY_ATTR}], [data-piju-confirm]`;

/**
 * A dialog drawn OVER the page — and as of round 5 there is only one era left
 * to name, so this is `OVERLAY_ROOTS` and nothing else.
 *
 * ⚠️ `.uk-modal.uk-open` IS RETIRED, AND THE ORDER IT WAS RETIRED IN IS THE
 * POINT. That arm was the whole of this selector until round 4b-i and stayed
 * beside the React half afterwards; round 5 took it out, and the thing that
 * made that safe was NOT the UIkit dialogs being gone. It was
 * `web/bug-report/BugReportHost.tsx` being given `OVERLAY_ATTR` FIRST. That
 * host is mounted on every React page in the product and its portal root
 * wears `class="uk-modal … uk-open"` — so until the mark landed, this arm was
 * the only thing any of the four fences below could see the bug-report dialog
 * through, and taking it out would have blinded all four with nothing in the
 * suite going red. That is round 4b-i restated: the day the Blade search box
 * stopped being a `uk-modal`, five fences went quiet and the suites stayed
 * green. `web/bug-report/__tests__/overlayFences.test.tsx` and
 * `menuFence.test.tsx` are the proof that took its place — each fence driven
 * against the REAL host, and each failing the moment the mark comes off it.
 *
 * ⚠️ AND IT IS STILL A NAME OF ITS OWN, NOT AN ALIAS TO DELETE. It is equal
 * to `OVERLAY_ROOTS` today and the two answer different questions — "is a
 * dialog drawn over the page" against "which marks does a React overlay root
 * wear" — which is the distinction `menu/row.ts` depends on (it composes
 * `OVERLAY_ROOTS` into a `closest()` selector of its own, never this one) and
 * the distinction that would have to be reinvented the day a mark carries a
 * state again. `OVERLAY_ROOTS`'s own note on why presence IS openness for a
 * React host is the reason it probably will not.
 *
 * ⚠️ WHAT IS LEFT WEARING `.uk-modal` IN THIS PRODUCT, RE-SWEPT AFTER ROUND
 * 5's DELETION: one node, `BugReportHost.tsx`'s own root, where the classes
 * are a hook for UIkit's stylesheet and nothing else — no `uk-modal`
 * ATTRIBUTE, so no component is attached, and that host wears `OVERLAY_ATTR`
 * besides. `#tasks-merge-modal` was the other, in
 * `resources/views/app/partials/task-dialogs.blade.php`, and it was the LAST
 * node in the product carrying the bare attribute; the partial and its
 * `@include` are deleted, so nothing under `resources/views` mentions
 * `uk-modal` at all except `components/auth-modal.blade.php`'s own comment
 * saying it is hand-rolled and deliberately not one.
 * `web/app/workspace/DeleteDialog.tsx` uses only `uk-modal-title`, a
 * typography class. Everything else that matches the string is a stylesheet
 * (`modals.css`, `uikit-theme.css` and seven others) or a comment recording
 * this history.
 */
export const DIALOG_OVER_PAGE = OVERLAY_ROOTS;

/**
 * The right-click row menu `web/menu/row.ts` and `web/noteMenu.ts` draw — see
 * `openOverlay()` on why an overlay's Escape stands down while one is up.
 */
const ROW_MENU = '.tasks-menu';

/**
 * True for a `<body>` child no sweep may inert: `ConfirmDialogHost.tsx`'s own
 * portalled node, any overlay carrying `OVERLAY_ATTR`, or the interim login
 * card — see `AUTH_MODAL_ID` above for why that one is a name here and not a
 * mark on the markup, and why it is the one thing in this file whose absence
 * cost a reader the page rather than a keystroke.
 *
 * ⚠️ `[uk-modal]` WAS THE THIRD CLAUSE AND IS GONE, IN THE SAME CHANGE AS ITS
 * SUBJECT — round 5, 2026-09-18, not the round that retired
 * `.uk-modal.uk-open` from `DIALOG_OVER_PAGE`. The two are different rules
 * with different subjects and opposite failure modes, and the ORDER is the
 * whole reason they moved separately.
 *
 * `DIALOG_OVER_PAGE` is a FENCE: it asks whether something is drawn over the
 * page, `.uk-open` and all, and its only live subject had moved — the one
 * `.uk-modal.uk-open` on any rendered page was
 * `web/bug-report/BugReportHost.tsx`'s root, which wears `OVERLAY_ATTR` now.
 * Retiring an arm whose subject has moved costs nothing.
 *
 * This was an EXEMPTION: it asks what a sweep must SPARE, so removing it
 * before its subject is gone is removal BEFORE deletion — the inverse of the
 * order that makes a guard change safe — and the cost of being wrong is
 * asymmetric. A fence that over-matches swallows a keystroke; an exemption
 * that under-matches paints a dialog over the page and makes it unanswerable,
 * which is the defect `[uk-modal]` was added for in the first place. Its
 * subject was `resources/views/app/partials/task-dialogs.blade.php`'s
 * `#tasks-merge-modal`, which carried the bare `uk-modal` ATTRIBUTE and which
 * `resources/views/inertia.blade.php` included on every document this product
 * served. That partial and its include are deleted in this same change, so
 * there is no longer a `<body>` child anywhere in the product that the clause
 * could spare — nothing in `resources/views` carries the bare attribute at
 * all. (It keyed on the ATTRIBUTE, and the bug report host wears `uk-modal` as
 * a CLASS, so the clause never matched that dialog: that asymmetry is what the
 * mark on that host closed, and is why nothing here is load-bearing for it.)
 */
export function isOverlayExempt(el: HTMLElement): boolean {
  return el.hasAttribute('data-piju-confirm')
    || el.hasAttribute(OVERLAY_ATTR)
    || el.id === AUTH_MODAL_ID;
}

/**
 * Marks every child of `root` (`document.body`, unless the caller names
 * another — `ConfirmDialogHost.tsx`'s own `confirmHost()` passes the open
 * modal `<dialog>` it portalled into instead, so this sweeps THAT dialog's
 * own children rather than inerting the dialog itself from outside it)
 * `inert` except `keep` (an overlay's own root — `null` when the caller has
 * none to spare, though every host today passes one), one already `inert`
 * for some other reason, and anything `isOverlayExempt` names. Returns
 * exactly the elements it marked, in DOM order — the list a matching
 * `releaseInert` call must be given back, per this file's own docblock.
 */
export function sweepInert(keep: HTMLElement | null, root: Element = document.body): HTMLElement[] {
  const inerted: HTMLElement[] = [];

  Array.from(root.children).forEach((child) => {
    if (child === keep || !(child instanceof HTMLElement) || child.hasAttribute('inert')) return;
    if (isOverlayExempt(child)) return;

    child.setAttribute('inert', '');
    inerted.push(child);
  });

  return inerted;
}

/**
 * Lifts `inert` from exactly the elements a matching `sweepInert` call
 * marked — never a re-query of `document.body`, so a sibling some OTHER
 * overlay's sweep is still holding `inert` is never touched.
 */
export function releaseInert(marked: HTMLElement[]): void {
  marked.forEach((element) => element.removeAttribute('inert'));
}

/**
 * One open overlay's place in the stack: a way to close, wrapped in an
 * identity. Never exported — a host holds its place through the function
 * `openOverlay()` returns, not through a token it could pass anywhere else.
 *
 * ⚠️ `root` IS WHAT MAKES THE STACK ANSWERABLE FROM OUTSIDE, and it is "the
 * node this entry is drawn in" rather than "the dialog this entry is". Two
 * entries can name the SAME root — `SearchOverlayHost.tsx` pushes a second
 * one while its picker is open, inside the box's own backdrop — which is why
 * `closeOverlayAround()` walks oldest-first: the entry that OPENED that root
 * is the one that can put it away, and closing it takes every entry drawn
 * inside it with it. It stays optional because a caller may legitimately have
 * no node to name (`ui/app/PromptDialog.tsx` and `ui/settings/Select.tsx`
 * pass `openOverlay` itself as a one-argument callback), and an entry with no
 * root simply owns nothing.
 */
interface OverlayEntry {
  readonly onEscape: () => void;
  readonly root: Element | null;
}

/**
 * Every overlay currently open, oldest first, the last one being the one on
 * top. Module scope rather than a React context on purpose: the hosts are
 * mounted in different subtrees (`Shell.tsx` for most, a caller for others)
 * and the vanilla layer still opens some of them, so the one thing they all
 * share is this module.
 */
const stack: OverlayEntry[] = [];

/**
 * Takes the top of the overlay stack and answers Escape for as long as it
 * holds it. Returns the release: call it when the overlay closes — and let
 * React call it on unmount, which is the same thing — and the overlay
 * underneath answers Escape again.
 *
 * The listener is on `window`, in CAPTURE, per this file's own docblock: that
 * is what keeps every `document`-capture Escape listener in the product from
 * pre-empting an overlay. `stopImmediatePropagation()`, not
 * `stopPropagation()`, because the other four hosts are bound on that same
 * `window` — and because a keystroke a modal has consumed is not also the
 * page's to read.
 *
 * `onEscape` is captured once, when the overlay opens: a host must pass a
 * callback whose identity is stable for the life of the open dialog (every
 * one of the five passes a `useCallback` with no changing dependency), since
 * re-registering would be a release and a fresh push, i.e. a jump back to the
 * top of the stack over whatever opened above it.
 *
 * `root` is the overlay's own portalled node, and it is what lets something
 * outside React close this overlay — see `closeOverlayAround()`. Optional
 * because an entry need not be a dialog of its own (a picker inside one).
 *
 * ⚠️ AND A ROW MENU OUTRANKS EVERY OVERLAY ON THIS KEY, WHICH IS THE ONE
 * EXCEPTION TO "THE TOP OF THE STACK ANSWERS". `web/menu/row.ts`'s panel is
 * drawn on `<body>` at `z-index: 1030`, it opens over things that close on
 * Escape themselves, and it binds its own Escape on `document` in CAPTURE —
 * `window` precedes `document` on the capture path, which is exactly why the
 * listener below is on `window`, so without this an overlay would take a key
 * the menu drawn OVER it had already claimed. Under the Blade modal the menu
 * won every time: UIkit registers a modal's Escape on `document` at SHOW,
 * always after that file loaded, so the menu's `stopPropagation()` ended the
 * event first and one press closed one layer. Standing down here is that
 * behaviour restated for a React overlay — the press is left to propagate
 * untouched, and `menu/row.ts` closes its panel and nothing else.
 */
export function openOverlay(onEscape: () => void, root?: Element | null): () => void {
  const entry: OverlayEntry = { onEscape, root: root ?? null };

  stack.push(entry);

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    // Not the top of the stack: something opened over this overlay, and the
    // keystroke is its own. Left to propagate untouched — the entry above
    // has a listener of its own on this same target.
    if (stack[stack.length - 1] !== entry) return;
    // A row menu is drawn over this overlay and answers Escape itself — see
    // this function's own docblock.
    if (document.querySelector(ROW_MENU) !== null) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    onEscape();
  }

  window.addEventListener('keydown', onKeyDown, true);

  return () => {
    window.removeEventListener('keydown', onKeyDown, true);

    const at = stack.indexOf(entry);

    // By identity, wherever it sits — never `stack.pop()`, which would throw
    // away the top when an overlay closes from underneath one. `-1` is a
    // second release of the same overlay: nothing to do, and nobody else's
    // entry to take by accident.
    if (at !== -1) stack.splice(at, 1);
  };
}

/**
 * Close the overlay `el` is drawn inside, and say whether there was one.
 *
 * ⚠️ THIS IS THE REPLACEMENT FOR `UIkit.modal(el).hide()`, AND IT HAD TO BE A
 * MECHANISM RATHER THAN A WIDER SELECTOR. `web/menu/row.ts`'s `leaveModal()`
 * exists because three of its rows hand over to something drawn on the PAGE —
 * the task panel for "Open task details" and "Approve", its space picker for
 * "Add to space" — and "a dialog left standing over that page is a panel the
 * reader cannot reach and did not ask to keep", in that file's own words. It
 * asked UIkit to hide the `.uk-modal` the ⋯ was inside; a React overlay has
 * no UIkit component to ask, and hiding the node by hand would leave the host
 * rendering, the body scroll-locked and the `inert` sweep un-released. The
 * only thing that can close one of these is the host itself, and the stack
 * above is already holding exactly that callback — so the close it already
 * owns is what gets exported, rather than a second way in.
 *
 * ⚠️ OLDEST FIRST, NOT FROM THE TOP. Two entries can share one root (a dialog
 * and a picker open inside it), and the one that owns the root is the one
 * that opened first; closing it unmounts everything drawn inside it, which
 * takes the later entry with it. Walking from the top would close the picker
 * and leave the dialog standing, which is the defect this exists to prevent
 * with one more layer on it.
 *
 * ⚠️ AND `contains()` RATHER THAN IDENTITY, so a caller may hand over either
 * the overlay's own root (`menu/row.ts` resolves one with `closest()`) or any
 * node inside it. `contains()` answers true for the node itself, so both
 * spellings reach the same entry.
 *
 * @param el The overlay's root, or anything drawn inside it.
 * @returns Whether an overlay was found and asked to close.
 */
export function closeOverlayAround(el: Element | null | undefined): boolean {
  if (!el) return false;

  for (let at = 0; at < stack.length; at++) {
    const entry = stack[at] as OverlayEntry;

    if (entry.root !== null && entry.root.contains(el)) {
      entry.onEscape();

      return true;
    }
  }

  return false;
}

/**
 * For tests: the number of overlays currently holding a place in the stack.
 *
 * ⚠️ A COUNT, NEVER THE ENTRIES. The stack is module state five hosts share
 * and a test that could reach an entry could call somebody else's `onEscape`;
 * what a test legitimately needs to know is that a release gave the place
 * back, which is a number.
 */
export function openOverlayCount(): number {
  return stack.length;
}

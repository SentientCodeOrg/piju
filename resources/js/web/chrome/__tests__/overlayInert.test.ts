/**
 * `overlayInert.ts` — the shared sweep every portalled overlay in this
 * product now calls instead of carrying its own copy of the same two-line
 * `if`. This file is the one place that guard is proved; the nine call
 * sites (`ConfirmDialogHost.test.tsx`, `ConfirmEmailDialogHost.test.tsx`,
 * `settings/__tests__/Host.test.tsx`, `TaskPanelHost.test.tsx`,
 * `FolderShareDialogHost` has none of its own yet, and the three `plan/`
 * hosts) still prove their OWN wiring — that they call `sweepInert()` with
 * the right `keep` and release what it returned — but the exemption list
 * itself, and the "return only what was marked" contract, are asserted
 * here once rather than nine times.
 *
 * ⚠️ `document.body.innerHTML = ''` IN `beforeEach`, NOT `cleanup()`.
 * `vitest.setup.ts`'s `afterEach(cleanup)` only tears down what Testing
 * Library rendered — nothing here calls `render()`, every fixture is a
 * plain `document.createElement`, so this file resets the body itself.
 *
 * ⚠️ AND THE OPEN-OVERLAY STACK, WHOSE OWN ARITHMETIC IS PROVED HERE AND
 * WHOSE WIRING IS NOT. `openOverlay()` decides which of several open overlays
 * answers Escape; the tests at the bottom of this file drive it directly,
 * with plain callbacks and a real `keydown`, because the arithmetic (last in
 * answers, a release from the MIDDLE disturbs nothing, a second release takes
 * nobody else's place) is cheaper to state here than through five hosts. That
 * every host actually calls it, and closes the right dialog when a reader
 * presses Escape over two of them, is proved in
 * `overlayEscapeStack.test.tsx` against the real hosts — a test of this
 * helper alone would say nothing about the wiring, which is the whole shape
 * of the defect it was written for.
 *
 * ⚠️ EVERY `openOverlay()` BELOW IS RELEASED BEFORE ITS TEST ENDS. The stack
 * is module state: an entry left behind would sit on top of every test after
 * it in this file and make them fail for a reason that is not theirs.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  closeOverlayAround,
  DIALOG_OVER_PAGE,
  isOverlayExempt,
  openOverlay,
  openOverlayCount,
  OVERLAY_ATTR,
  OVERLAY_ROOTS,
  releaseInert,
  sweepInert,
} from '../overlayInert';

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('isOverlayExempt', () => {
  /**
   * ⚠️ `[uk-modal]` WAS THE THIRD EXEMPTION AND WENT WITH ITS SUBJECT — round
   * 5, 2026-09-18, in the same change that deleted
   * `resources/views/app/partials/task-dialogs.blade.php` and its `@include`
   * from `inertia.blade.php`. `#tasks-merge-modal` was the last `<body>` child
   * in the product carrying the bare attribute; nothing in `resources/views`
   * carries it now, and `BugReportHost.tsx` wears `uk-modal` as a CLASS, which
   * this predicate never matched. The negative below is what says so: an
   * ordinary node and a `[uk-modal]` one are the same answer here.
   */
  it('is false for a node carrying uk-modal, which is no longer an exemption', () => {
    const el = document.createElement('div');
    el.setAttribute('uk-modal', '');

    expect(isOverlayExempt(el)).toBe(false);
  });

  it('is true for a node carrying data-piju-confirm', () => {
    const el = document.createElement('div');
    el.setAttribute('data-piju-confirm', '');

    expect(isOverlayExempt(el)).toBe(true);
  });

  it('is true for a node carrying the overlay marker', () => {
    const el = document.createElement('div');
    el.setAttribute(OVERLAY_ATTR, '');

    expect(isOverlayExempt(el)).toBe(true);
  });

  it('is false for an ordinary node', () => {
    expect(isOverlayExempt(document.createElement('div'))).toBe(false);
  });
});

describe('sweepInert', () => {
  it('marks an ordinary sibling inert and returns it', () => {
    const sibling = document.createElement('div');
    document.body.appendChild(sibling);

    const marked = sweepInert(null);

    expect(sibling.hasAttribute('inert')).toBe(true);
    expect(marked).toEqual([sibling]);
  });

  it('spares keep, and does not include it in what it returns', () => {
    const keep = document.createElement('div');
    const sibling = document.createElement('div');
    document.body.append(keep, sibling);

    const marked = sweepInert(keep);

    expect(keep.hasAttribute('inert')).toBe(false);
    expect(marked).toEqual([sibling]);
  });

  it('leaves an already-inert sibling alone, and does not report it as its own', () => {
    const already = document.createElement('div');
    already.setAttribute('inert', '');
    document.body.appendChild(already);

    const marked = sweepInert(null);

    expect(marked).toEqual([]);
  });

  it('a node wearing uk-modal is swept like any other, since round 5', () => {
    const uikit = document.createElement('div');
    uikit.setAttribute('uk-modal', '');
    document.body.appendChild(uikit);

    const marked = sweepInert(null);

    expect(uikit.hasAttribute('inert')).toBe(true);
    expect(marked).toEqual([uikit]);
  });

  it('a node wearing data-piju-confirm is never inerted', () => {
    const confirm = document.createElement('div');
    confirm.setAttribute('data-piju-confirm', '');
    document.body.appendChild(confirm);

    const marked = sweepInert(null);

    expect(confirm.hasAttribute('inert')).toBe(false);
    expect(marked).toEqual([]);
  });

  /**
   * Mutation 1 of the combined acceptance check: drop `OVERLAY_ATTR` from
   * `isOverlayExempt` and this is the test that must fail. Nothing in the
   * product wears this attribute yet — see `overlayInert.ts`'s own
   * docblock — so this is the only place it is proved at all until the
   * first of the four dialog hosts about to be built lands.
   */
  it('a node wearing the overlay marker is never inerted', () => {
    const overlay = document.createElement('div');
    overlay.setAttribute(OVERLAY_ATTR, '');
    document.body.appendChild(overlay);

    const marked = sweepInert(null);

    expect(overlay.hasAttribute('inert')).toBe(false);
    expect(marked).toEqual([]);
  });

  it('ignores a non-element body child rather than throwing', () => {
    document.body.appendChild(document.createComment('a comment node'));

    expect(() => sweepInert(null)).not.toThrow();
    expect(sweepInert(null)).toEqual([]);
  });

  it('marks several ordinary siblings, in DOM order, none of them keep or exempt', () => {
    const keep = document.createElement('div');
    const first = document.createElement('div');
    const confirm = document.createElement('div');
    confirm.setAttribute('data-piju-confirm', '');
    const second = document.createElement('div');
    document.body.append(keep, first, confirm, second);

    const marked = sweepInert(keep);

    expect(marked).toEqual([first, second]);
    expect(first.hasAttribute('inert')).toBe(true);
    expect(second.hasAttribute('inert')).toBe(true);
    expect(confirm.hasAttribute('inert')).toBe(false);
  });
});

describe('releaseInert', () => {
  it('removes inert only from the elements it is given', () => {
    const marked = document.createElement('div');
    marked.setAttribute('inert', '');
    const untouched = document.createElement('div');
    untouched.setAttribute('inert', '');
    document.body.append(marked, untouched);

    releaseInert([marked]);

    expect(marked.hasAttribute('inert')).toBe(false);
    expect(untouched.hasAttribute('inert')).toBe(true);
  });

  it('does nothing over an empty list', () => {
    expect(() => releaseInert([])).not.toThrow();
  });

  it('round-trips with sweepInert: everything marked is released, nothing else is touched', () => {
    const keep = document.createElement('div');
    const already = document.createElement('div');
    already.setAttribute('inert', '');
    const sibling = document.createElement('div');
    document.body.append(keep, already, sibling);

    const marked = sweepInert(keep);
    releaseInert(marked);

    expect(sibling.hasAttribute('inert')).toBe(false);
    // Never claimed by this sweep, so never released by it either.
    expect(already.hasAttribute('inert')).toBe(true);
  });
});

describe('the open-overlay stack', () => {
  /** A real Escape, dispatched the way a browser dispatches one: capture first, on `window`. */
  function escape(): void {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  }

  it('answers Escape while it is the only overlay open', () => {
    const close = vi.fn();
    const release = openOverlay(close);

    escape();
    release();

    expect(close).toHaveBeenCalledTimes(1);
  });

  it('ignores every other key', () => {
    const close = vi.fn();
    const release = openOverlay(close);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    release();

    expect(close).not.toHaveBeenCalled();
  });

  // The whole point: the LAST overlay opened answers, not the first one to
  // have registered a listener — which is the same overlay in reverse.
  it('hands Escape to the overlay opened last, not the one that registered first', () => {
    const first = vi.fn();
    const second = vi.fn();
    const releaseFirst = openOverlay(first);
    const releaseSecond = openOverlay(second);

    escape();
    releaseSecond();
    releaseFirst();

    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('gives Escape back to the one underneath once the top one releases', () => {
    const first = vi.fn();
    const second = vi.fn();
    const releaseFirst = openOverlay(first);
    const releaseSecond = openOverlay(second);

    releaseSecond();
    escape();
    releaseFirst();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  // An overlay closing from UNDERNEATH another one — a host unmounted while
  // something is open over it. `stack.pop()` would take the top away with it.
  it('a release from the middle of the stack leaves the top answering', () => {
    const bottom = vi.fn();
    const middle = vi.fn();
    const top = vi.fn();
    const releaseBottom = openOverlay(bottom);
    const releaseMiddle = openOverlay(middle);
    const releaseTop = openOverlay(top);

    releaseMiddle();
    escape();
    releaseTop();
    releaseBottom();

    expect(top).toHaveBeenCalledTimes(1);
    expect(middle).not.toHaveBeenCalled();
    expect(bottom).not.toHaveBeenCalled();
  });

  it('a second release of the same overlay takes nobody else off the stack', () => {
    const first = vi.fn();
    const second = vi.fn();
    const releaseFirst = openOverlay(first);
    const releaseSecond = openOverlay(second);

    releaseSecond();
    releaseSecond();
    escape();
    releaseFirst();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  // Two overlays opening in the same tick are two entries, never one: the
  // same host opening, closing and opening again gets a fresh place each
  // time, and nothing dedupes by name or by type.
  it('the same overlay opened, released and opened again answers as it did the first time', () => {
    const close = vi.fn();
    const under = vi.fn();
    const releaseUnder = openOverlay(under);
    const releaseFirst = openOverlay(close);

    releaseFirst();
    const releaseSecond = openOverlay(close);
    escape();
    releaseSecond();
    releaseUnder();

    expect(close).toHaveBeenCalledTimes(1);
    expect(under).not.toHaveBeenCalled();
  });

  it('once every overlay has released, Escape reaches the page again', () => {
    const close = vi.fn();
    const page = vi.fn();
    const release = openOverlay(close);

    release();
    window.addEventListener('keydown', page, true);
    escape();
    window.removeEventListener('keydown', page, true);

    expect(close).not.toHaveBeenCalled();
    expect(page).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// "Is a dialog over the page" — the one selector five modules used to spell
// `.uk-modal.uk-open` for themselves.
// ─────────────────────────────────────────────────────────────────────────

describe('DIALOG_OVER_PAGE', () => {
  /** Put a node on the body and say whether the selector reaches it. */
  function reaches(build: (el: HTMLElement) => void): boolean {
    const el = document.createElement('div');

    build(el);
    document.body.appendChild(el);

    return document.querySelector(DIALOG_OVER_PAGE) !== null;
  }

  /**
   * ⚠️ ROUND 5 — AND THE SENSE OF THIS ASSERTION IS INVERTED, NOT DELETED.
   * It used to read "reaches a UIkit modal that is showing", beside a second
   * one that a merely-connected `.uk-modal` is NOT reached (UIkit's `Class`
   * mixin writes `uk-modal` at connect and `uk-open` only while showing). The
   * arm is retired: nothing in this product's fences spells a UIkit class any
   * more. Kept as a negative rather than removed, because the failure mode
   * this round was standing in front of is a fence quietly matching the wrong
   * thing — and the only `.uk-modal.uk-open` on any rendered page was
   * `web/bug-report/BugReportHost.tsx`'s root, which now wears
   * `OVERLAY_ATTR`. `web/bug-report/__tests__/overlayFences.test.tsx` is
   * where that host is driven against the four fences that read this
   * constant.
   */
  it('no longer reaches a UIkit modal, showing or not — the arm is retired', () => {
    expect(reaches((el) => { el.className = 'uk-modal uk-open'; })).toBe(false);
    expect(reaches((el) => { el.className = 'uk-modal'; })).toBe(false);
  });

  it('reaches a React overlay root', () => {
    expect(reaches((el) => el.setAttribute(OVERLAY_ATTR, ''))).toBe(true);
  });

  it("reaches ConfirmDialogHost's own mark, which predates that one", () => {
    expect(reaches((el) => el.setAttribute('data-piju-confirm', ''))).toBe(true);
  });

  /**
   * ⚠️ THE ONE PORTALLED ROOT DELIBERATELY LEFT OUT. `TaskPanelHost.tsx` has a
   * DOCKED placement — `data-task-panel="split"`, the list beside it live and
   * the reader's next act a click in it — so every fence that reads it reads
   * its VALUE. Folding it in here would flatten that carve-out at three sites
   * at once, silently.
   */
  it('does not reach the task panel, which is fenced on its value elsewhere', () => {
    expect(reaches((el) => el.setAttribute('data-task-panel', 'side'))).toBe(false);
  });

  /**
   * ⚠️ THE MARKS, AND NOTHING ELSE. Equal to `OVERLAY_ROOTS` since round 5,
   * and still a name of its own — the two answer different questions, and
   * `web/menu/row.ts` composes the OTHER one into a `closest()` selector it
   * builds itself. Asserted as an identity rather than as a literal so that
   * a mark added to `OVERLAY_ROOTS` does not have to be added here too.
   */
  it('is the overlay marks and nothing else — the UIkit arm is retired', () => {
    expect(DIALOG_OVER_PAGE).toBe(OVERLAY_ROOTS);
    expect(DIALOG_OVER_PAGE).not.toContain('uk-modal');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Closing an overlay from outside React — what `UIkit.modal(el).hide()` used
// to do for `web/menu/row.ts`.
// ─────────────────────────────────────────────────────────────────────────

describe('closeOverlayAround', () => {
  /** A portalled overlay root with one row drawn inside it. */
  function overlay(): { root: HTMLElement; row: HTMLElement } {
    const root = document.createElement('div');
    const row = document.createElement('div');

    root.setAttribute(OVERLAY_ATTR, '');
    root.appendChild(row);
    document.body.appendChild(root);

    return { root, row };
  }

  it('closes the overlay a node inside it belongs to', () => {
    const { root, row } = overlay();
    const close = vi.fn();
    const release = openOverlay(close, root);

    expect(closeOverlayAround(row)).toBe(true);
    release();

    expect(close).toHaveBeenCalledTimes(1);
  });

  it('takes the root itself as readily as a node inside it', () => {
    const { root } = overlay();
    const close = vi.fn();
    const release = openOverlay(close, root);

    expect(closeOverlayAround(root)).toBe(true);
    release();

    expect(close).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ OLDEST FIRST, WHICH IS THE WHOLE OF WHY IT IS NOT `for (i = length)`.
   * `SearchOverlayHost.tsx` pushes a SECOND entry while a picker is open, on
   * the same root; walking from the top would put the picker away and leave
   * the box standing over the page it had just handed over to — the defect
   * this function exists for, with one more layer on it.
   */
  it('closes the entry that owns the root, not a later one drawn inside it', () => {
    const { root, row } = overlay();
    const closeBox = vi.fn();
    const closePicker = vi.fn();
    const releaseBox = openOverlay(closeBox, root);
    // The picker names the SAME root — it is drawn inside the box — which is
    // exactly what `SearchOverlayHost.tsx` does.
    const releasePicker = openOverlay(closePicker, root);

    expect(closeOverlayAround(row)).toBe(true);
    releasePicker();
    releaseBox();

    expect(closeBox).toHaveBeenCalledTimes(1);
    expect(closePicker).not.toHaveBeenCalled();
  });

  it('answers false, and closes nothing, for a node outside every overlay', () => {
    const { root } = overlay();
    const elsewhere = document.createElement('div');
    document.body.appendChild(elsewhere);

    const close = vi.fn();
    const release = openOverlay(close, root);

    expect(closeOverlayAround(elsewhere)).toBe(false);
    release();

    expect(close).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ AN ENTRY WITH NO ROOT IS NOT A DIALOG, so it can own nothing. Without
   * this, a picker's own entry would answer for every node on the document —
   * `contains` is never asked of `null`, it is skipped.
   */
  it('skips an entry that registered no root of its own', () => {
    const { row } = overlay();
    const close = vi.fn();
    const release = openOverlay(close);

    expect(closeOverlayAround(row)).toBe(false);
    release();

    expect(close).not.toHaveBeenCalled();
  });

  it('answers false for nothing at all rather than throwing', () => {
    expect(closeOverlayAround(null)).toBe(false);
    expect(openOverlayCount()).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The one control that outranks an overlay on Escape.
// ─────────────────────────────────────────────────────────────────────────

describe('a row menu drawn over an overlay', () => {
  function escape(): boolean {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    window.dispatchEvent(event);

    return event.defaultPrevented;
  }

  /** `web/menu/row.ts`'s own panel — appended to `<body>`, `z-index: 1030`. */
  function addRowMenu(): HTMLElement {
    const menu = document.createElement('div');

    menu.className = 'tasks-menu';
    document.body.appendChild(menu);

    return menu;
  }

  /**
   * ⚠️ THE FAILURE: open the quick-search box, press a result's ⋯, press
   * Escape — the whole box closed and the `.tasks-menu` panel was left
   * floating over the page. `menu/row.ts` binds Escape on `document` in
   * CAPTURE and this module binds on `window` in capture, and `window`
   * precedes `document` on that path, so the overlay took a key the menu
   * drawn OVER it had already claimed. Under the Blade modal the menu won
   * every time.
   */
  it('takes Escape, and the overlay neither closes nor consumes the key', () => {
    const close = vi.fn();
    const release = openOverlay(close);
    const menu = addRowMenu();

    const prevented = escape();

    menu.remove();
    release();

    expect(close).not.toHaveBeenCalled();
    // Left to propagate untouched — `menu/row.ts`'s own `document`-capture
    // listener is the next thing on the path and is what answers it.
    expect(prevented).toBe(false);
  });

  it('gives Escape back to the overlay the moment the menu closes', () => {
    const close = vi.fn();
    const release = openOverlay(close);
    const menu = addRowMenu();

    escape();
    menu.remove();
    escape();
    release();

    expect(close).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// The interim login card — round 5's adversarial review, finding 4, and the
// one behavioural line in that pass.
// ---------------------------------------------------------------------------

describe('the interim login card', () => {
  /**
   * ⚠️ THIS IS A LOCKOUT, NOT A SWALLOWED KEYSTROKE, WHICH IS WHY IT HAS A
   * describe OF ITS OWN. `resources/views/components/auth-modal.blade.php` is
   * `@include`d by `resources/views/inertia.blade.php:909` as a SIBLING of
   * `#app` on every authenticated document — so it is a `<body>` child, which
   * is exactly what `sweepInert()` walks. It carries `hidden`, NOT `inert`, so
   * the "already inert for some other reason" skip never applied to it, and it
   * wore no mark, so it was swept like any other sibling.
   *
   * The reader is in quick add or the bug-report form, their session lapses, a
   * request comes back 401, `resources/js/auth-modal.js:118` unhides the card
   * and focuses it — and it paints at `z-index: 1500` over everything,
   * unclickable and untypable-into, with that file's own comment saying
   * *"Escape is deliberately not a way out here"*. The only way back is a
   * reload, which costs the reader the unsaved work the interim modal exists
   * to save.
   */
  it('is never swept inert, so a 401 during an open overlay can still be answered', () => {
    const card = document.createElement('div');
    card.id = 'auth-modal';
    // The partial's own state between lapses: `hidden`, never `inert`.
    card.hidden = true;

    const ordinary = document.createElement('div');

    document.body.append(card, ordinary);

    const marked = sweepInert(null);

    expect(card.hasAttribute('inert')).toBe(false);
    expect(marked).toEqual([ordinary]);
  });

  it('is exempt by id, which is the contract the partial and auth-modal.js already share', () => {
    const card = document.createElement('div');
    card.id = 'auth-modal';

    expect(isOverlayExempt(card)).toBe(true);
  });

  /**
   * ⚠️ THE CONTROL, AND IT IS THE OTHER HALF OF THE DECISION. The obvious fix
   * — `data-piju-overlay` on the Blade node — would have been worse than the
   * defect: this element is rendered on every document and lives for the life
   * of it, so the mark would make `DIALOG_OVER_PAGE` answer on every page in
   * the product, permanently, and all six fences would go quiet for a login
   * card nobody has seen. The exemption is in `isOverlayExempt()` alone, and
   * this says the fence half was left untouched.
   */
  it('does not make DIALOG_OVER_PAGE answer, which is why the exemption is not a mark', () => {
    const card = document.createElement('div');
    card.id = 'auth-modal';
    card.hidden = true;
    document.body.appendChild(card);

    expect(document.querySelector(DIALOG_OVER_PAGE)).toBeNull();
  });

  /** And an id that merely looks similar is an ordinary sibling. */
  it('spares that node and no other', () => {
    const lookalike = document.createElement('div');
    lookalike.id = 'auth-modal-frame';
    document.body.appendChild(lookalike);

    const marked = sweepInert(null);

    expect(marked).toEqual([lookalike]);
  });
});

/**
 * The product's keyboard shortcuts, in one place.
 *
 * ⚠️ ONE OWNER, ONE SET OF GUARDS. Every shortcut has to answer the same three
 * questions before it fires — is this somebody TYPING, is a modifier held, is
 * something already open over the page — and a second key that answered them
 * in its own file would be a second set of answers to keep in step. The first
 * of them was in web/quickAdd/box.ts and is here now.
 *
 * | Key | Does |
 * |-----|------|
 * | `q` | opens quick add |
 * | `s` | the page's own search box where there is one, the global modal where
 *         there is not |
 * | `Tab`+letter | reaches one control in the OPEN task drawer |
 *
 * ⚠️ THE DRAWER'S KEYS ARE CHORDS, AND THAT IS NOT A STYLE CHOICE. A task
 * panel is mostly text fields — a title, a description, a comment box, an
 * inline sub-task input — so a bare letter cannot mean anything but a letter
 * while one is open, and `covered()` below already switches `q` and `s` off
 * for exactly that reason. Holding Tab is what makes a keystroke unambiguous:
 * Tab in a text field moves focus rather than typing, so a letter that arrives
 * with it held is not somebody writing.
 *
 * It is also the chord Asana uses, which is the whole point — see
 * dev-docs/proposals/tasks-drawer-asana-parity.md, P10.
 *
 * ⚠️ TAB'S OWN DEFAULT IS LEFT ALONE. Swallowing the keydown would take
 * keyboard navigation away from an open panel, which is a bigger loss than the
 * one stray focus move a chord costs — and every handler the drawer registers
 * ends by focusing what it opened, so the stray move is immediately overridden.
 *
 * ⚠️ WHAT EACH LETTER REACHES IS THE DRAWER'S BUSINESS, not this file's. It
 * puts a map on `window.TasksShortcuts.chordMap`; this file owns when one may
 * fire, which is the same division `s` already follows with
 * `data-search-shortcut`.
 *
 * ⚠️ THE RIGHT-CLICK MENU HAS KEYS OF ITS OWN, and they are not here: they act
 * on ONE task, exist only while that menu is open, and are drawn on its rows
 * where they can be read (web/menu/row.ts, SHORTCUTS). What this file owes them is
 * to keep out of the way — `.tasks-menu` counts as covered() below, so `q` does
 * not throw quick add over an open menu.
 *
 * ⚠️ WHICH ONE `s` MEANS IS A DECISION THE PAGE MAKES, in its markup, with
 * `data-search-shortcut` — no page list here, and no window flag. A space's
 * toolbar box claims it, because a reader looking at one space means that
 * space; the search page's own field claims it, because that page IS the
 * app-wide search and a dialog over it would ask the same question twice.
 * Home, the calendar and the bin carry no search box, so the key falls
 * through to the modal without any of them having to say so.
 *
 * ⚠️ THE VIEW FILES ARE NAMED THE OTHER WAY ROUND from the pages, which is
 * worth knowing before reading them: `tasks/mine.blade.php` is HOME
 * (``) and `tasks/my-tasks.blade.php` is the reader's own space
 * (`/mine`). MyTasksController::index() and ::mine() render them
 * respectively.
 *
 * ⚠️ AND IT IS A MODULE NOW, BUT THE GLOBAL SURVIVED THE MOVE, MERGE SEMANTICS
 * AND ALL. This was `resources/js/app/shortcuts.js`, an IIFE handed `window`
 * and `document`; Phase 8 ported it, and `window.TasksShortcuts` is still
 * published from MODULE SCOPE, still MERGED onto rather than assigned. The
 * reason WAS `task-drawer.js`, which created the same object defensively and
 * wrote `chordMap` onto it from a file loaded BEFORE this one; round 5
 * (2026-09-18) deleted that file, so no second writer is left. The merge
 * stays because it costs nothing and the ordering hazard it answers is a
 * property of publishing onto `window` at all, not of that one departed
 * caller. `web/menu/row.ts` still reads `isTyping` off it (`:6248-6249`).
 * See "What each chord letter reaches" below for why the object is a plain
 * one rather than a register function.
 *
 * Pure helpers `isTyping`/`isPlain` are exported directly for
 * `web/__tests__/shortcuts.test.ts`, and still hang off `window.TasksShortcuts`
 * for the Node harness that evaluates this file as a classic script
 * (`tests/js/helpers/typescript.mjs`'s `browserScript()`, from
 * `tests/js/tasks-drawer-chords.test.mjs`).
 *
 * ⚠️ AND IT IMPORTS ONE NAME, WHICH IS A COST THE NODE HARNESS PAYS FOR IT.
 * `DIALOG_OVER_PAGE` is the selector `covered()` and `drawerOnTop()` fence on,
 * and it is `web/chrome/overlayInert.ts`'s because five fence sites across
 * four modules were each carrying their own copy of `.uk-modal.uk-open`, and
 * the React half was missing from every one. Round 5 retired the UIkit half
 * of that constant — the marks are the whole of it now; see its own docblock,
 * and `web/bug-report/BugReportHost.tsx`, which had to be given one first.
 * `browserScript()` BLANKS a one-line value import rather than resolving
 * it, so `tests/js/tasks-drawer-chords.test.mjs` supplies that module's own
 * source through `preludeOf()` — see `tests/js/helpers/typescript.mjs`, whose
 * docblock is the account of why a stub would not do.
 */

import { DIALOG_OVER_PAGE } from './chrome/overlayInert';

import { isTyping, isPlain } from './keyGuards';
export { isTyping, isPlain };

/**
 * What `window.TasksShortcuts` carries — the chord registry this file creates
 * (until round 5, `task-drawer.js` could create it first), plus the two pure
 * helpers.
 */
interface ShortcutsSeam {
  chordMap?: Record<string, () => void>;
  isTyping?: typeof isTyping;
  isPlain?: typeof isPlain;
  /**
   * Whether something (a dialog, a menu, an OVERLAID task panel) already
   * sits over the page — the same question this file's own `q`/`s` guard
   * asks, published so another installer's shortcuts can ask it too rather
   * than keeping a second copy. `useMineCalendarKeys.ts` is the first
   * caller — see `covered()`'s own docblock below for exactly what counts.
   */
  covered?: () => boolean;
  /**
   * Whether Tab is currently held down — true for the length of a drawer
   * chord (`Tab`+letter). Published for the same reason as `covered()`: the
   * calendar's own keys must not fire mid-chord.
   */
  chordHeld?: () => boolean;
}

/**
 * ⚠️ `declare global` RATHER THAN A LOCAL CAST, and deliberately the exception
 * to `web/app/mine/MineSearchBox.tsx`'s own rule ("a second ambient `Window`
 * augmentation... is a type conflict across the whole program"). That rule is
 * about READING a seam this file does not own; this file IS the owner, and
 * `tests/js/tasks-drawer-chords.test.mjs`'s "both files create the registry
 * defensively" reads this module as TEXT and looks for the literal substring
 * `window.TasksShortcuts = window.TasksShortcuts || {}` — the same reason
 * `web/chrome/searchOverlayStore.ts` declares `TasksSearchModal` globally
 * rather than through a `host()` cast (it is the read at `:322` below, and it
 * inherited that declaration from `web/searchModal.ts`, deleted in round
 * 4b-i). A local cast would spell that assignment
 * `host.TasksShortcuts = …` and the text read would go quietly blind. Nothing
 * else in the program declares `TasksShortcuts` globally, so there is no
 * conflict to have.
 */
declare global {
  interface Window {
    TasksShortcuts?: ShortcutsSeam;
  }
}

if (typeof window !== 'undefined') {
  /**
   * What each chord letter reaches, registered by whoever owns the panel.
   *
   * ⚠️ A PLAIN OBJECT ON `window`, NOT A REGISTER FUNCTION, AND THAT WAS
   * ABOUT LOAD ORDER. task-drawer.js was loaded BEFORE this file, so a
   * `TasksShortcuts.chords(map)` call in it ran against an object that did
   * not exist yet and was silently dropped — every chord did nothing, with
   * nothing on screen or in the console to say why. A shared object either
   * file may create means neither has to be second.
   *
   * ⚠️ AND IT IS READ AT KEYSTROKE TIME rather than copied at startup, so a
   * panel that registers late still works.
   */
  window.TasksShortcuts = window.TasksShortcuts || {};
  window.TasksShortcuts.chordMap = window.TasksShortcuts.chordMap || {};

  const chordMap = window.TasksShortcuts.chordMap;

  /** Whether Tab is being held right now. */
  let tabHeld = false;

  /**
   * Whether a chord may fire at all.
   *
   * ⚠️ THE DRAWER HAS TO BE THE THING ON TOP. It is an off-canvas, so
   * `covered()` is true whenever it is open — which is what disables the bare
   * letters — but a MODAL can be open over it (the merge dialog), and a
   * keystroke meant for the panel underneath would act on a task the reader
   * is no longer looking at.
   *
   * ⚠️ AND `.is-split-open` IS THE SAME PANEL WITHOUT UIkit. A DOCKED drawer
   * — the Asana arrangement, beside the list rather than over it — never gets
   * `.uk-open`, because `task-place.js` showed that one itself, until round 6
   * (2026-09-18) deleted it. Testing only for
   * UIkit's class left every chord dead in the place the product now seeds.
   *
   * ⚠️ `[data-task-panel]` COUNTS TOO, ADDED RATHER THAN SUBSTITUTED — same
   * spelling as the row cursor's `overlaid()`, but a DELIBERATELY DIFFERENT
   * ANSWER FROM IT, and this paragraph is corrected for work surfaces page
   * 10 stage 2 rather than merely updated: it used to say the React panel
   * was always an overlay with no docked placement, which the docked `split`
   * `TaskPanelHost.tsx` now offers — ported from `task-place.js`'s own,
   * deleted in round 6 (2026-09-18) — makes false. `TaskPanelHost.tsx` stamps
   * `data-task-panel="split" | "side" | "centre"` on its portal root, always
   * exactly one of the three while the panel is up — and bare presence stays
   * the whole test HERE regardless of which one it is. `drawerOnTop()` ORs
   * `.uk-open` and `.is-split-open` together for the vanilla drawer because
   * the question this function asks is only "is a chord's target visible
   * with nothing modal on top" — and a DOCKED panel's target is exactly as
   * visible as an OVERLAID one's, the same fact that puts `.is-split-open`
   * beside `.uk-open` two paragraphs up rather than leaving it out. So a
   * docked (`split`) React panel counts as on top here for the same reason
   * a docked vanilla drawer does: telling `split` apart from `side` and
   * `centre` is `covered()`'s job, a few functions below in this file —
   * that is where the docked carve-out belongs, because THAT function asks
   * a different question ("is the page underneath out of reach"), where the
   * two placements honestly disagree. This one does not split them, on
   * purpose.
   *
   * ⚠️ AND THE "NOTHING MODAL ON TOP" HALF IS `DIALOG_OVER_PAGE`, WHICH AS
   * OF ROUND 5 NAMES NO UIkit CLASS AT ALL. That clause has never been about
   * UIkit — it asks whether a chord's target is still the topmost thing — and
   * a React dialog portalled over the panel answers it exactly as a UIkit one
   * did: the target is behind a backdrop whose own sweep has marked the rest
   * of the document `inert`. Every such dialog was invisible to this clause
   * from round 4a to round 4b-i, so Tab+p reached a control under an open
   * confirm, prompt, delete, block-repeat, event, settings, plan or search
   * window. The list of what counts lives in `web/chrome/overlayInert.ts`, in
   * one place, with the account of why five modules were carrying five copies
   * of it — and of why the last UIkit arm could only be taken out of it once
   * `web/bug-report/BugReportHost.tsx`, mounted on every page in this product
   * and wearing `class="uk-modal … uk-open"`, had a mark of its own.
   * `web/bug-report/__tests__/overlayFences.test.tsx` drives this function
   * against that real host.
   */
  function drawerOnTop(): boolean {
    return (document.querySelector('#tasks-drawer.uk-open, #tasks-drawer.is-split-open') !== null
            || document.querySelector('[data-task-panel]') !== null)
        && document.querySelector(DIALOG_OVER_PAGE) === null;
  }

  // Exported BEFORE the wiring, so the Node tests can load this file against
  // a stub document and get the guards. Assigned onto whatever is already
  // there rather than replacing it — see chordMap above.
  window.TasksShortcuts.isTyping = isTyping;
  window.TasksShortcuts.isPlain = isPlain;

  if (document.addEventListener && document.querySelector) {
    /**
     * Whether something is already open over the page.
     *
     * ⚠️ `.uk-open`, AND ON THE CONTAINER. `.uk-offcanvas-bar` is in the
     * document from the first paint whether or not anything is open — every
     * page in this product ships two of them, the task drawer and the mobile
     * More sheet — so matching the bar alone disables every shortcut here,
     * permanently and silently. That is not a hypothetical: it is what the
     * first version of the quick-add key did.
     *
     * ⚠️ AND A DOCKED PANEL IS DELIBERATELY NOT IN THIS LIST. This asks "is the
     * page underneath out of reach", and for split — the drawer beside the list
     * rather than over it — the honest answer is no: the list is live, and the
     * reader's next act is usually a click in it. So `q` and `s` keep working
     * while a task is docked, which is what makes it a second column rather
     * than a modal. What stops a letter becoming a shortcut mid-sentence inside
     * the panel is `isTyping()`, which was always the one doing that work.
     *
     * ⚠️ `[data-task-panel]` IS ADDED HERE TOO, ADDITIVELY, for the React panel
     * `TaskPanelHost.tsx` portals onto every Inertia document (Home, `/search`,
     * Trash, `/t/{task}`) now that those pages carry no `#tasks-drawer` at all
     * — the same attribute the row cursor's `overlaid()` already reads, kept to
     * that spelling rather than folded into the list above.
     *
     * ⚠️ UPDATED FOR WORK SURFACES PAGE 10 STAGE 2, AND NO LONGER
     * UNCONDITIONAL: the paragraph that used to sit here said the React panel
     * had no docked placement and was always drawn over the page — true then,
     * false now that `TaskPanelHost` gives it the vanilla's own `split`
     * (`task-place.js`'s, deleted in round 6, 2026-09-18)
     * alongside `side` and `centre`. `TaskPanelHost` stamps
     * `data-task-panel="split" | "side" | "centre"` on its portal root, always
     * exactly one of those three while the panel is up, so a DOCKED React
     * panel earns the exact same carve-out `.is-split-open`'s deliberate
     * absence two paragraphs up already draws for the vanilla drawer: the list
     * beside it is live, the reader's next act is usually a click in it, and
     * `q`/`s` must keep working — which is why this reads the attribute's
     * VALUE rather than stopping at its presence. Only `side` and `centre`
     * are the panel drawn OVER the page, marking the rest of the document
     * `inert` while they are up — those two are what still make a reader who
     * presses `q` or `s` with focus on the panel get quick add thrown open as
     * a second, inert-blocked box neither fired the panel's own inert nor
     * could be typed into or dismissed.
     *
     * ⚠️ AND THE SELECTOR IS `DIALOG_OVER_PAGE` — THE SAME FAILURE AS THE
     * PANEL'S, ON EVERY OTHER DIALOG IN THE PRODUCT. It used to be
     * `.uk-modal.uk-open` written out here. The paragraph
     * above describes exactly what a React overlay does: it sweeps every
     * `<body>` child `inert` except its own root, and `#tasks-quick-add` is
     * one of those children. So with the quick-search box open — or a
     * confirm, a prompt, a delete, a block-repeat, an event, the settings
     * window, a plan dialog or the notes folder-share panel — `q` reached
     * `TasksQuickAdd.open()` and threw a dialog the reader could neither type
     * into nor dismiss, and `s` opened the search box over itself. The class
     * was the whole test only while every dialog in the product was UIkit's;
     * `web/chrome/overlayInert.ts` owns the list now, marks and all.
     *
     * ⚠️ AND AS OF ROUND 5 THAT CONSTANT NAMES NO UIkit CLASS AT ALL — so
     * `.uk-modal.uk-open` is history in this paragraph and nothing else. The
     * dialog that made the retirement dangerous was the bug report one:
     * `web/bug-report/BugReportHost.tsx` is mounted on EVERY React page from
     * `web/chrome/Shell.tsx`, its root wears `class="uk-modal … uk-open"`,
     * and until that host was given `OVERLAY_ATTR` this fence reached it
     * through the retired arm and through nothing else. Taking the arm out
     * first would have put `q` and `s` straight back through an open bug
     * report form, with nothing in the suite going red — which is the whole
     * of round 4b-i, repeated.
     */
    function covered(): boolean {
      if (document.querySelector(`${DIALOG_OVER_PAGE}, .uk-offcanvas.uk-open, .tasks-menu`) !== null) {
        return true;
      }

      const panel = document.querySelector('[data-task-panel]');

      return !!panel && panel.getAttribute('data-task-panel') !== 'split';
    }

    // ⚠️ PUBLISHED, NOT JUST LOCAL — the calendar-scroll plan's decision F.
    // `covered()` and `tabHeld` used to answer only this installer's own `q`/
    // `s`; `useMineCalendarKeys.ts` needs the identical two questions ("is
    // something already over the page", "is a drawer chord mid-flight") and
    // copying them would be a second set of answers to keep in step with
    // this file's own. Read at call time, same as `chordMap` above.
    window.TasksShortcuts.covered = covered;
    window.TasksShortcuts.chordHeld = () => tabHeld;

    /**
     * What `s` should reach on this page.
     *
     * @returns The opted-in control, or null for the global modal.
     */
    function pageSearch(): HTMLElement | null {
      return document.querySelector('[data-search-shortcut]') as HTMLElement | null;
    }

    /**
     * Ask this page's own question, or the product's.
     *
     * ⚠️ TWO SHAPES, ONE ATTRIBUTE. A space's toolbar box is a collapsible
     * picker that has to be un-collapsed first, and search-box.js owns how; the
     * search page's field is an ordinary input that only wants the caret. The
     * markup says which by what it puts the attribute on.
     */
    function search(): void {
      const target = pageSearch();

      if (target === null) {
        const search = (window as Window & { TasksSearchModal?: { open(): boolean } }).TasksSearchModal;
        if (search) {
          search.open();
        }

        return;
      }

      if (target.hasAttribute('data-search-box')) {
        const box = (window as unknown as { TasksSearchBox?: { open(): void } }).TasksSearchBox;

        if (box) {
          box.open();
        }

        return;
      }

      target.focus();

      // The caret at the end rather than a selection: the commonest reason to
      // reach for a search that is already on is to add a word to it. The
      // same choice search-box.js makes about its own field.
      const field = target as HTMLInputElement;

      if (typeof field.setSelectionRange === 'function') {
        try {
          field.setSelectionRange(field.value.length, field.value.length);
        } catch (error) {
          // A `type=search` input refuses setSelectionRange in some
          // browsers. The focus is the part that matters.
        }
      }
    }

    /** The keys, and what each one reaches for. */
    const KEYS: Record<string, () => void> = {
      q: function () {
        const quickAdd = (window as unknown as { TasksQuickAdd?: { open?(): void } }).TasksQuickAdd;

        if (quickAdd && quickAdd.open) {
          quickAdd.open();
        }
      },
      s: search
    };

    document.addEventListener('keydown', function (event) {
      // ⌘K / Ctrl+K opens the palette — the search overlay, whatever the page
      // offers for `s`. The one combination this file takes, and not from a
      // field: in a rich editor ⌘K is Link, and in any input it is the
      // reader's keystroke.
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey
          && String(event.key || '').toLowerCase() === 'k') {
        if (isTyping(event.target) || covered()) {
          return;
        }

        const modal = (window as Window & { TasksSearchModal?: { open(): boolean } }).TasksSearchModal;

        if (modal && modal.open()) {
          event.preventDefault();
        }

        return;
      }

      if (!isPlain(event)) {
        return;
      }

      const key = String(event.key || '').toLowerCase();

      // ⚠️ RECORDED, NOT SWALLOWED. See the header: taking Tab's default away
      // would take keyboard navigation away from the open panel.
      if (key === 'tab') {
        tabHeld = true;

        return;
      }

      if (tabHeld) {
        // ⚠️ NO `isTyping` CHECK, AND THAT IS THE POINT OF THE CHORD. Tab in
        // a text field moves focus rather than typing, so a letter arriving
        // with it held is not somebody writing — which is the one thing a
        // bare letter can never prove inside this panel.
        if (drawerOnTop() && Object.prototype.hasOwnProperty.call(chordMap, key)) {
          event.preventDefault();
          chordMap[key]();
        }

        return;
      }

      if (!Object.prototype.hasOwnProperty.call(KEYS, key)) {
        return;
      }

      if (isTyping(event.target) || covered()) {
        return;
      }

      event.preventDefault();
      KEYS[key]();
    });

    document.addEventListener('keyup', function (event) {
      if (String(event.key || '').toLowerCase() === 'tab') {
        tabHeld = false;
      }
    });

    // ⚠️ AND ON BLUR. Alt-tabbing away with Tab down means the keyup lands in
    // another window, so without this the next letter typed anywhere on the
    // page would fire a chord nobody asked for — the classic held-modifier bug.
    window.addEventListener('blur', function () {
      tabHeld = false;
    });
  }
}

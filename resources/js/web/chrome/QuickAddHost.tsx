/**
 * The overlay around `QuickAddBox` — the portal, the fixed backdrop,
 * `role="dialog"` + `aria-modal`, the focus trap, Escape, the backdrop press,
 * the body scroll lock, the `inert` sweep, the caret's journey back into the
 * sentence after a picker writes into it, the description's own Enter, and the
 * paste that splits into a title and a brief. `SearchOverlayHost.tsx` is the
 * template — round 4b-i ported the search overlay exactly this way — so this
 * docblock states only where quick add's shape differs.
 *
 * ⚠️ THE `box.ts:NNNN` CITATIONS BELOW POINT INTO A DELETED FILE, on purpose
 * and not by oversight — see `quickAddStore.ts`'s own top docblock for the
 * count, the reason they are kept, and the one command that resolves them.
 *
 * ⚠️ `Shell.tsx` MOUNTS THIS ONCE, AND THAT MOUNT AND THREE DELETIONS WERE ONE
 * COMMIT. Round 4b-ii's flip (2026-09-18) renders `<QuickAddHost />` from the
 * shell, adds the `quickAdd` bundle to `Chrome::dialogs()`, and deletes
 * `resources/views/app/partials/quick-add{,-pick}.blade.php` and
 * `resources/js/web/quickAdd/box.ts` together. It had to be together: that
 * module and `quickAddStore.ts` both assign `window.TasksQuickAdd` bare, so
 * with both standing the winner would have been whichever the document ran
 * last rather than anything anybody chose — precisely what bit round 4a on
 * four dialogs. Commit A built this host and mounted it nowhere for exactly
 * that reason; `quickAddStore.test.ts`'s cases held the line then and assert
 * the inverse now (one mount, and no second publisher on disk).
 *
 * ⚠️ AND THE PROP CARRIES A GUARD THE BLADE `@include` USED TO CARRY.
 * `Shell.tsx` hands this host `null` on a section page — `/workspace`,
 * `/system`, `/account` — because `inertia.blade.php` gated the include on
 * `empty($inertiaSection)`: quick add is a window over WORK and a section is
 * an errand away from it. With `null` the box is not drawn and
 * `openQuickAdd()` answers `false` off its own `available` flag, which is what
 * a page carrying no `#tasks-quick-add` did when `box.ts`'s `wire()` returned
 * before assigning `.open`. See that mount's note, and
 * `chrome/__tests__/Shell.test.tsx`, which is where the rule is now pinned.
 *
 * ⚠️ `publishQuickAdd()` RUNS AT THIS MODULE'S SCOPE, NOT FROM AN EFFECT, and
 * not from the store's. A click handler can fire before any effect has run —
 * `web/shortcuts.ts:359` binds the `q` key from a module the same layout loads,
 * and `web/menu/row.ts:2094` reads `RANKS` at render time — so the publisher
 * must be an import, exactly as `publishSearchOverlay()` is. Putting it HERE
 * rather than in the store is what makes the switch a single fact: this module
 * is imported by nothing, so `Shell.tsx` importing it is the whole of "quick
 * add is React now".
 *
 * ⚠️ LAYER 1010, THE SAME NUMBER THE SEARCH OVERLAY TOOK, AND FOR THE SAME
 * REASON. `web/menu/row.ts`'s panel is `.tasks-menu { z-index: 1030 }`, a
 * number this unit may not change; the Blade box this replaces is a UIkit modal
 * and UIkit's own `.uk-modal` is 1010, so the row menu has always opened OVER
 * this box. The chrome's own 1240/1250 dialogs are unaffected.
 *
 * ⚠️ THE BACKDROP WEARS `data-piju-overlay` AND REGISTERS THROUGH
 * `openOverlay()`, AND NEITHER IS OPTIONAL. Five unrelated modules gate on
 * "is a dialog over the page": `web/shortcuts.ts`'s `covered()` and
 * `drawerOnTop()`, `web/cursor/row.ts`'s `elsewhereIsOpen()` and its click
 * listener, and `web/menu/row.ts`'s `current.modal`/`leaveModal()`. All five
 * read `DIALOG_OVER_PAGE`/`OVERLAY_ROOTS` out of `overlayInert.ts`, which
 * matches `.uk-modal.uk-open` — what the Blade box got free — OR this
 * attribute. Without it, `q` throws an inert box nobody can type into and the
 * arrow keys drive the page's row cursor behind the backdrop.
 *
 * ⚠️ AND EVERY LOOKUP IS SCOPED TO THIS OVERLAY'S OWN ROOT. The portal is
 * appended to `document.body` LAST, so a document-wide `querySelector` finds
 * the PAGE's copy of anything — including, while `box.ts` is still on the
 * document, the Blade quick-add box's own `<input>`. Every native listener
 * below is bound on the backdrop rather than on `document` for exactly that
 * reason, and takes its field off `event.target`.
 *
 * ⚠️ FOUR NATIVE LISTENERS ON THE BACKDROP, EACH FOR SOMETHING THE PROPS
 * CANNOT SAY. `paste`, because splitting a paste into a title and a brief needs
 * the clipboard text BEFORE the `<input>` flattens its newlines away, and
 * because a pasted ADDRESS goes to `TasksLinkTitle` from there ({@see
 * holdPastedLink}); `keydown`, because `@piju/ui`'s `TextInput` has no
 * `onKeyDown` on its allow-list AT ALL, so the sigil menu's four keys, Tab
 * between the two fields, ⌘/Ctrl+Enter and the Markdown list's own Enter have
 * nowhere else to live; and `click`/`keyup`, because the CARET is a prop the
 * view is handed and that same `TextInput` has no selection channel to report
 * one from. All four are bound where the view cannot see them, which is also
 * where `box.ts` had them.
 *
 * ⚠️ AND THE KEYBOARD RUNS IN FRONT OF react-native-web's OWN HANDLER, which
 * is what makes `preventDefault()` the only arbiter of Enter. React delegates
 * from the PORTAL's container (`document.body`), so a keystroke reaches this
 * listener before React dispatches — and `TextInput.handleKeyDown` fires
 * `onSubmitEditing` only `&& !e.isDefaultPrevented()`. Without that, Enter over
 * an open completion menu did BOTH: round 4b-ii's review measured a task
 * literally named "Draft the brief @ma", filed with no assignee on it.
 *
 * ⚠️ THE CARET IS THE SIGIL MENU, AND IT IS NOT A DETAIL. `Parsed.pending` is
 * derived from the caret and nothing else, so `@`, `#`, `/` and `>` offer
 * nothing at all while it is `null` — and `null` is what the view reports,
 * because its field cannot tell it. This host reads `selectionStart` off the
 * real element, scoped to the overlay's own root, and hands it down: through
 * `onChangeValue` on every keystroke, and through `moveQuickAddCaret()` for
 * every press and caret key that changes it without changing the sentence. It
 * also settles a second defect the same absence caused: the layout effect below
 * puts the caret at `state.caret ?? value.length`, so a box that never learned
 * where the caret was pushed it to the END of the sentence on every keystroke
 * — typing into the middle of a half-written task was impossible.
 */

import { usePage } from '@inertiajs/react';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { QuickAddBox } from '@piju/ui/components/app/quickAdd/QuickAddBox';
import type { Month, Parsed } from '@piju/ui/components/app/quickAdd/quickAddSpec';
import type { QuickAddIcon } from '@piju/ui/components/app/quickAdd/quickAddView';

import { dueLabel, linkTitle } from '../seams';
import { t } from '../t';

import { OVERLAY_ATTR, openOverlay, releaseInert, sweepInert } from './overlayInert';
import {
  acceptQuickAddOption,
  activateQuickAddOption,
  addQuickAddFiles,
  changeQuickAddLine,
  changeQuickAddNote,
  changeQuickAddValue,
  clearQuickAdd,
  clearQuickAddDate,
  closeQuickAdd,
  continueQuickAddList,
  dismissQuickAddMenu,
  dropQuickAddLink,
  endQuickAddDrag,
  enterQuickAddDrag,
  holdQuickAddLink,
  leaveQuickAddDrag,
  moveQuickAddCaret,
  openQuickAdd,
  openQuickAddPanel,
  openQuickAddWhen,
  pasteIntoQuickAdd,
  pickQuickAddBoard,
  pickQuickAddDay,
  pickQuickAddLength,
  pickQuickAddPriority,
  pickQuickAddQuickDay,
  pickQuickAddRepeat,
  pickQuickAddSection,
  pickQuickAddTime,
  publishQuickAdd,
  quickAddBoardGroups,
  quickAddCells,
  quickAddRepeatText,
  quickAddVocabulary,
  quickAddDestinationIsDefault, quickAddVocabularyKnown,
  readQuickAdd,
  keepQuickAddText,
  pickQuickAddSuggestion,
  rejectQuickAddMark,
  removeQuickAddFile,
  removeQuickAddLine,
  setQuickAddChrome,
  setQuickAddWeekStart,
  stepQuickAddMonth,
  stepQuickAddOption,
  submitQuickAdd,
  subscribeQuickAdd,
  toggleQuickAddLabel,
  type QuickAddState,
} from './quickAddStore';
import type { QuickAddChromeBundle } from './types';
import { submitChord } from './submitChord';

/** See this file's own top docblock. */
const LAYER = 1010;

/** One box at a time (the store holds one), so a fixed id is safe. */
const TITLE_ID = 'piju-quick-add-title';

const TEST_ID = 'piju-quick-add';

/** The one viewport decision belongs to the web host, never the portable view. */
const MOBILE_QUERY = '(max-width: 767px)';

function useQuickAddPresentation(): 'desktop' | 'mobile' {
  const read = (): 'desktop' | 'mobile' =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(MOBILE_QUERY).matches
      ? 'mobile'
      : 'desktop';
  const [presentation, setPresentation] = useState<'desktop' | 'mobile'>(read);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const query = window.matchMedia(MOBILE_QUERY);
    const update = (): void => setPresentation(query.matches ? 'mobile' : 'desktop');

    query.addEventListener('change', update);

    return () => query.removeEventListener('change', update);
  }, []);

  return presentation;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

function useQuickAdd(): QuickAddState {
  return useSyncExternalStore(subscribeQuickAdd, readQuickAdd, readQuickAdd);
}

/**
 * The sentence field, inside this overlay and nowhere else.
 *
 * ⚠️ BY ITS ACCESSIBLE NAME, WHICH IS A FACT THE CONTRACT ALREADY STATES.
 * `quickAddView.ts` declares `labels.title` as "`js.quick_add_title` — the
 * input's accessible name", so the view is obliged to hang it on the field; a
 * `[data-testid]` would be a second fact invented here, and `QuickAddBoxProps`
 * declares no `testID` to carry one. The positional fallback is for the day
 * somebody labels it some other way: the sentence is the first `<input>` this
 * box draws, and the destination panel's filter — the only other text field —
 * is rendered below it and only while that panel is open.
 */
function titleField(root: HTMLElement | null, name: string): HTMLInputElement | null {
  if (root === null) return null;

  // The quote and the backslash, by hand rather than through `CSS.escape` —
  // that function is absent from older jsdom builds and throwing inside a
  // layout effect would take the whole box down over a label with an apostrophe
  // in it. Nothing else in an attribute VALUE needs escaping.
  const quoted = name.replace(/["\\]/g, '\\$&');

  return (
    (quoted === '' ? null : root.querySelector<HTMLInputElement>(`input[aria-label="${quoted}"]`))
    ?? root.querySelector<HTMLInputElement>('input[type="text"]')
  );
}

/**
 * The Font Awesome marks, as `QuickAddIcon` — `web/app/schedule/glyphs.tsx`'s
 * own one-liner, and the only shape a Tier A view can draw a glyph from.
 *
 * ⚠️ A MODULE CONSTANT, NOT A FUNCTION MADE PER RENDER. Every view under
 * `ui/app/quickAdd/` takes this as a required prop and several build style
 * objects beside it; a fresh identity on every keystroke is a fresh identity
 * for all five panels and every row in them.
 */
const icon: QuickAddIcon = (glyph: string) => <i className={glyph} aria-hidden="true" />;

/** The page's own language, exactly as `box.ts:3063` asks for it. */
function pageLocale(): string {
  return (document.documentElement ? document.documentElement.lang : '') || 'en';
}

/**
 * The seven weekday heads, the reader's first day first and two letters
 * each — `box.ts`'s `drawWeekdays()` (`:3035-3051`), which walked forward
 * from a known Monday; this walks forward from the reader's own
 * `reader.region.weekStart` instead (plan D10 — "headers come from the
 * grid's first row", and this IS that row: `quickAddCells()`'s grid is
 * bound to the same `firstDay`, so the two cannot disagree).
 *
 * ⚠️ TIER A MAY NOT NAME A DAY, so this is the container's to spell —
 * `DatePanelProps.weekdays` says so, and `monthHeading()` below is the same
 * answer for the month. `Intl` through `toLocaleDateString` is Tier B's own.
 *
 * ⚠️ MEMOISED ON THE LOCALE **AND** THE FIRST DAY. Seven `toLocaleDateString`
 * calls per render of a box somebody is typing in is seven formatter builds
 * per keystroke, and the answer cannot change without the document's `lang`
 * changing — or, now, without the reader's `week_start` changing.
 */
let weekdayCache: { locale: string; firstDay: number; heads: string[] } | null = null;

function weekdayHeads(firstDay = 1): string[] {
  const locale = pageLocale();

  if (weekdayCache !== null && weekdayCache.locale === locale && weekdayCache.firstDay === firstDay) {
    return weekdayCache.heads;
  }

  const heads: string[] = [];

  // 2024-01-01 is a Monday (ISO weekday 1); walking from `firstDay - 1` days
  // after it starts the same seven names on the reader's own first day.
  const start = new Date(2024, 0, 1 + (firstDay - 1));

  for (let day = 0; day < 7; day += 1) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + day);

    try {
      heads.push(date.toLocaleDateString(locale, { weekday: 'short' }).slice(0, 2));
    } catch {
      heads.push(String(day));
    }
  }

  weekdayCache = { locale, firstDay, heads };

  return heads;
}

/**
 * `.tasks-schedule-month`'s own text — "September 2026" — `box.ts:3092`'s
 * `{ month: 'long', year: 'numeric' }`, in the reader's language.
 */
function monthHeading(month: Month | null): string {
  if (month === null) return '';

  try {
    return new Date(month.year, month.month - 1, 1)
      .toLocaleDateString(pageLocale(), { month: 'long', year: 'numeric' });
  } catch {
    return (month.month < 10 ? '0' + month.month : String(month.month)) + '/' + month.year;
  }
}

/**
 * How the date pill reads — "Tomorrow", never "2026-09-18" — `box.ts:3661`.
 *
 * ⚠️ THE SEAM IS THE BEHAVIOUR AND THE ISO DATE IS THE BROKEN BRANCH.
 * `web/dueLabel.ts` publishes `TasksDueLabel` on every page and
 * `app/layouts/admin.blade.php` `@vite`s the entry that imports it, Inertia
 * pages included — so the raw date is what the pill shows only when something
 * has failed to load. A view that copied the fallback would ship that state as
 * the normal one.
 *
 * ⚠️ AND `t` GOES IN AS THE SECOND ARGUMENT, MISMATCHED, EXACTLY AS IT DOES
 * THERE. `DueLabel.label` declares `(key, fallback) => string` and `t` is
 * `(key, params?) => string`; `Object.keys('Tomorrow')` is `['0']`, no `js`
 * translation contains `:0`, so the substitution pass finds nothing and the
 * right string comes back anyway. Not fixed here — `box.ts` records the same
 * wart at the same call and fixing it in one of two live implementations is how
 * they drift.
 */
function datePill(parsed: Parsed | null): string | null {
  const due = parsed === null ? null : parsed.dueDate;
  const module = dueLabel();

  if (due === null || module === undefined) return due;

  return module.label(due, t as unknown as (key: string, fallback: string) => string) || due;
}

/**
 * Watch one overlay's sentence field and report where the caret is.
 *
 * ⚠️ A NAMED FUNCTION RATHER THAN AN EFFECT BODY, AND NOT FOR THE HOST'S SAKE.
 * `@piju/ui`'s `TextInput` has no selection channel at all, so this is the ONE
 * place in the product that reads a caret off the real element — and jsdom has
 * no selection model worth trusting, which means the only honest proof it works
 * is a real browser driving a real box. A harness can call exactly what the host
 * calls; an effect body can only be re-typed into the harness and proved twice
 * about two different pieces of code.
 *
 * ⚠️ BOUND ON `root`, NOT ON THE FIELD, and not on `document` either. The
 * sentence field is an UNCONTROLLED input behind a controlled prop
 * (`QuickAddBox.tsx`'s own docblock), so a picker writing a token into it
 * remounts the element under a new `key` — a listener on the node would be a
 * listener on a node that is gone. And the portal is the last `<body>` child,
 * so a document-level listener would answer for the BLADE box's own field as
 * well, which is on the same page until the flip.
 *
 * ⚠️ `keyup`, NOT `keydown`. The caret has not moved yet when the key goes
 * down; `box.ts:5441` says the same thing with a `setTimeout(…, 0)`.
 *
 * @param root The overlay's own root — every lookup is scoped to it.
 * @param name The field's accessible name, which `labels.title` already is.
 * @param report Where the caret is now.
 * @returns The undo.
 */
export function watchSentenceCaret(
  root: HTMLElement | null,
  name: string,
  report: (caret: number | null) => void
): () => void {
  if (root === null || name === '') return () => undefined;

  function moved(event: Event): void {
    const field = event.target;

    if (!(field instanceof HTMLInputElement) || field.getAttribute('aria-label') !== name) return;

    report(field.selectionStart);
  }

  root.addEventListener('click', moved);
  root.addEventListener('keyup', moved);

  return () => {
    root.removeEventListener('click', moved);
    root.removeEventListener('keyup', moved);
  };
}

/**
 * Whether a drag is carrying files rather than a selection or a dragged link —
 * `box.ts`'s own `draggingFiles()`.
 *
 * ⚠️ `dataTransfer` IS TYPED NON-NULL ON React's `DragEvent` AND IS NOT
 * GUARANTEED AT RUNTIME: `lib.dom` declares it `DataTransfer | null` on the
 * native event, and jsdom hands over exactly that. A missing one is "no files",
 * which leaves the drag to the browser.
 */
function carriesFiles(event: React.DragEvent): boolean {
  const moved = event.dataTransfer as DataTransfer | null;

  return moved !== null && Array.prototype.indexOf.call(moved.types, 'Files') !== -1;
}

/**
 * A pasted address becomes the page's name, and the task remembers where it
 * came from — `box.ts:5210-5259`, which had no caller on this side at all.
 *
 * ⚠️ THE FEATURE WAS ENTIRELY ABSENT, NOT MERELY DIFFERENT. `holdQuickAddLink`
 * was exported and called by nothing, `Held.asking` and the pulsing chip in
 * `QuickAddBox` were dead markup, and — the part no reader could work around —
 * `payloadFor()` reads `state.link` for `source_url`, so a task made from a
 * pasted link was filed with no link on it. That is the one part of the paste
 * nobody can retype from memory.
 *
 * ⚠️ IT GOES THROUGH `web/seams.ts`'s `linkTitle()` RATHER THAN BEING REWRITTEN.
 * `handlePaste` is the whole choreography — recognise a sole address, ask
 * `POST /links/title` for the page's name, swap the address for that name IN
 * THE BOX at the caret it landed at, and answer `settled(found, held)` — and
 * `web/app/mine/ListHost.tsx:880` already comes through the same door. A third
 * copy of that rule is a third place for it to drift.
 *
 * ⚠️ AND THE ADDRESS IS KEPT BEFORE ANYTHING IS ASKED. Enter is one keystroke
 * away and the answer is a second or two out; pressed early, this box used to
 * file a task named after the raw URL with no link on it.
 *
 * ⚠️ `settled`, NOT `swapped`, AND `held` IS WHY. `handlePaste` answers
 * `settled` either way — with no answer, and when the reader typed over the
 * address while the server was asked — and `held` is the "is the address still
 * there" question this caller cannot ask for itself. Getting it wrong filed a
 * link somebody had just deleted, on the list's inline rename, once already.
 * The seam's own interface (`seams.ts:936`) declares `pending` and `settled`
 * and not `swapped`, and the two are enough: `swapped` fires in the same
 * promise callback as `settled`, one line earlier.
 *
 * ⚠️ AND THE SWAP HAS TO BE PUSHED BACK INTO THE STORE BY HAND. `handlePaste`
 * assigns `input.value` directly, which fires no `input` event and no
 * `onChangeText` — so React, the parse, the chips and the payload would all
 * still be holding the raw URL. `changeQuickAddValue` is the door the keyboard
 * uses, and it also clears the status line, which is the `tell('')` `box.ts`
 * does from its own `swapped` hook.
 *
 * @param field The sentence, which is where the paste landed.
 * @param event The paste, before the browser has inserted anything.
 */
export function holdPastedLink(field: HTMLInputElement, event: ClipboardEvent): void {
  const module = linkTitle();
  // ⚠️ BOUND ONCE, NOT OPTIONAL-CHAINED AT THE CALL — `ListHost.tsx`'s own
  // note: with `?.` at the call site below, deleting this line changed nothing
  // observable. A document served by a deploy older than `handlePaste` keeps
  // the paste as a plain paste.
  const handlePaste = module?.handlePaste;

  if (handlePaste === undefined) return;

  // A second paste is somebody who changed their mind about which link the
  // task is about, so the first one's address goes now rather than when the
  // second one answers.
  holdQuickAddLink(null);

  handlePaste(field, event, {
    pending: (url) => holdQuickAddLink({ url, title: url, asking: true }),
    settled: (found, held) => {
      // ⚠️ READ BEFORE ANYTHING BELOW WRITES. `changeQuickAddValue` lets go of
      // a link whose title is no longer in the sentence — which is exactly what
      // the swap just made true of the raw address this is holding.
      const kept = readQuickAdd().link;

      // A second paste while this one was in flight has already dropped it;
      // there is nothing here left to settle.
      if (!held || kept === null) {
        holdQuickAddLink(null);

        return;
      }

      if (field.value !== readQuickAdd().value) {
        changeQuickAddValue(field.value, field.selectionStart);
      }

      // ⚠️ THE PULSE STOPS EITHER WAY, including when nothing came back —
      // otherwise a refused paste pulses for ever.
      holdQuickAddLink({
        url: found === null ? kept.url : found.url,
        title: found === null ? kept.title : found.title,
        asking: false,
      });
    },
  });
}

export interface QuickAddHostProps {
  /**
   * `App\Services\QuickAddChrome`'s whole bundle, or `null` on a page object
   * restored from `history.state` that predates it — see `types.ts` on
   * `ChromeProps.dialogs`. With `null` the box is not drawn and
   * `window.TasksQuickAdd.open()` answers `false`, which is exactly what a
   * Blade document with no `#tasks-quick-add` in it used to do
   * (`box.ts`'s `wire()` returns before assigning `.open` at all).
   */
  quickAdd: QuickAddChromeBundle | null;
}

export function QuickAddHost(props: QuickAddHostProps): React.ReactElement | null {
  const { quickAdd } = props;
  const state = useQuickAdd();
  const isOpen = state.open;
  const presentation = useQuickAddPresentation();
  const mobile = presentation === 'mobile';

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);
  /** What the caret was last put at, so a repeat does not fight the reader. */
  const caretRef = useRef<number | null>(null);
  /** The real `<input type="file">` the paperclip asks for. {@see filePicker} */
  const fileRef = useRef<HTMLInputElement | null>(null);

  const onClose = useCallback(() => {
    closeQuickAdd();
  }, []);

  /**
   * Whether the box is offered at all — `SearchOverlayHost.tsx:169`'s own
   * boolean, and it is a boolean here for exactly the reason it is one there.
   *
   * ⚠️ WITHDRAWING THE WORDS CLOSES AN OPEN BOX (`setQuickAddChrome(null)` →
   * `closeQuickAdd()`; the store's own note says why a host that stops drawing
   * must not leave a dialog nobody can close with the scroll lock still on the
   * body). An effect keyed on the prop OBJECT runs that cleanup on every
   * re-render that hands over a FRESH `chrome` with the same words in it — so a
   * half-written task on screen would be put away by any Inertia response that
   * re-sent the whole page object rather than a partial `only` reload. Every
   * live reask under `web/app` uses `only`, which is what kept this latent;
   * eleven `router.visit(window.location.href)` calls do not, and the search
   * overlay took the same precaution one commit ago.
   */
  const offered = quickAdd !== null;

  useEffect(() => {
    if (!offered) {
      setQuickAddChrome(null);

      return;
    }

    return () => setQuickAddChrome(null);
  }, [offered]);

  /**
   * `[data-quick-add-open]`, delegated from the document — `box.ts`'s own
   * listener, ported rather than dropped.
   *
   * ⚠️ IT HAD EXACTLY ONE EMITTER LEFT AND PORTING IT IS STILL NOT OPTIONAL.
   * `web/screens/App/Home.tsx` draws `<button data-quick-add-open>` as plain
   * DOM, and the only thing that ever answered it was a `document` click
   * delegate at the foot of `box.ts` — which dies with that file. Nothing in
   * this repository would have reported the loss: the button keeps its
   * tooltip, its glyph and its label, and simply stops opening anything.
   *
   * ⚠️ AND IT IS THE ATTRIBUTE CONTRACT THAT IS PORTED, NOT THE ONE CALL SITE.
   * `box.ts`'s own note gave the reason and it still holds — the button is
   * drawn by more than one view and a view may draw it after this host has
   * mounted, so a listener per button is a listener somebody has to re-bind.
   * `app/plan/PlanWithAiHost.tsx` keeps `[data-plan-ai-open]` alive the same
   * way for the window beside it, which is why Home's two buttons can go on
   * being written the same way as each other.
   *
   * ⚠️ NOT FOR THE THREE REACT MASTHEADS, WHICH GO THROUGH THE SEAM INSTEAD
   * and deliberately draw no attribute at all. React-native-web's
   * `PressResponder` calls `stopPropagation()` before it even inspects
   * `onPress`, so a click starting inside any `Pressable` never reaches
   * `document` — proven in a browser, and written up on
   * `web/app/board/MastHost.tsx`'s `onQuickAdd` and in `seams.ts`'s
   * `TasksQuickAdd` docblock. This listener is for plain DOM only.
   *
   * ⚠️ BOUND ONLY WHILE THE BOX IS OFFERED, which is the Blade's own
   * behaviour rather than a new gate: `box.ts` bound this inside `wire()`,
   * after the `#tasks-quick-add` guard, so a page without the partial — every
   * section page — had no delegate on it either. A press then does nothing,
   * exactly as it did.
   */
  useEffect(() => {
    if (!offered) return;

    function onDocumentClick(event: MouseEvent): void {
      // `event.target` is an `EventTarget` in lib.dom, which declares no
      // `closest()` — `box.ts` cast here for the same reason.
      const target = event.target as (Element & { closest?: Element['closest'] }) | null;
      const opener = target && target.closest ? target.closest('[data-quick-add-open]') : null;

      if (opener === null) return;

      event.preventDefault();
      // Absent on every button but Home's, and absent reads as '' — the
      // seed `box.ts` passed, spelt the same way.
      openQuickAdd(opener.getAttribute('data-quick-add-seed') || '');
    }

    document.addEventListener('click', onDocumentClick);

    return () => document.removeEventListener('click', onDocumentClick);
  }, [offered]);

  /**
   * And the words themselves, every time they change — a locale switch, a page
   * object restored from `history.state`.
   *
   * ⚠️ THIS ONE HAS NO CLEANUP, WHICH IS THE WHOLE SPLIT. It only ever hands
   * the store a bundle; the effect above owns the withdrawal, and owns it on
   * the one dependency that actually means "no box any more".
   */
  useEffect(() => {
    if (quickAdd === null) return;

    setQuickAddChrome(quickAdd);
  }, [quickAdd]);

  /** The opener, captured before anything below moves focus. */
  useEffect(() => {
    if (!isOpen) return;

    openerRef.current = document.activeElement;
  }, [isOpen]);

  /**
   * A box up when the reader navigates does not survive it — the same answer
   * Escape, the backdrop and the ✕ give. See `ConfirmDialogHost.tsx` for why
   * `usePage()`'s reactivity and a LAYOUT effect's cleanup, rather than
   * `router.on('navigate')`, are both load-bearing.
   *
   * ⚠️ AND THE SENTENCE SURVIVES IT ANYWAY. `closeQuickAdd()` puts the box away
   * without emptying it, so a reader who navigates mid-draft finds the draft
   * where they left it — `box.ts`'s own `opened()` never cleared the field
   * either, and the sessionStorage draft is the belt to this brace.
   */
  const { url: pageUrl, props: pageProps } = usePage();
  const firstDay =
    (pageProps as unknown as { reader?: { region?: { weekStart: number } } }).reader?.region?.weekStart ?? 1;
  // The parser counts "next week" from it too, and its port cannot see the page.
  useEffect(() => setQuickAddWeekStart(firstDay), [firstDay]);
  // `reader.region.clock` — plan §5, for the date panel's own Time row.
  const clock =
    (pageProps as unknown as { reader?: { region?: { clock: '24h' | '12h' } } }).reader?.region?.clock ?? '24h';

  useLayoutEffect(() => () => onClose(), [pageUrl, onClose]);

  /** The page underneath does not scroll while the box is over it. */
  useEffect(() => {
    if (!isOpen) return;

    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previous;
    };
  }, [isOpen]);

  /**
   * The caret goes into the sentence when the box opens, and back to wherever
   * the store just wrote a token.
   *
   * ⚠️ NOTHING IS SELECTED, UNLIKE THE SEARCH BOX. That one selects what is
   * there so the next keystroke replaces the last question; this box is a
   * composer whose field is deliberately NOT emptied on close, so a reader
   * coming back to a half-written task must find the caret at the end of it
   * rather than the whole thing highlighted one keystroke from gone.
   *
   * ⚠️ AND IT IS SAFE UNDER AN INPUT METHOD, WHICH WAS MEASURED RATHER THAN
   * ARGUED. `setSelectionRange` ends a live CJK composition in Chrome, and this
   * runs on every keystroke — round 4b-ii's review called that out, and a guard
   * on `compositionstart`/`compositionend` was written and then taken out
   * again, because a probe against a real Chrome (`scratchpad/fixstore/
   * probe-ime.mjs`) showed it could never fire: composing `nihao` into the
   * middle of "Ship  now" calls this five times, and every one of them asks for
   * the offset the field is ALREADY at ([7,7] when `selectionStart` is 7, and
   * so on), so the call is a no-op and 你好 commits intact. The reason is
   * structural rather than lucky — `at` comes from `state.caret`, and
   * `state.caret` is `selectionStart` read off THIS field one `input` event
   * ago. A change that lets the two diverge is a change that has to look here
   * again; unproved code standing guard over it would only have said the
   * question was already settled. The keyboard is a different matter and IS
   * guarded — see the `isComposing` test in the keydown listener below, which
   * has a browser case behind it.
   */
  useLayoutEffect(() => {
    if (!isOpen) {
      caretRef.current = null;

      return;
    }

    const field = titleField(overlayRef.current, quickAdd === null ? '' : quickAdd.labels.title);

    if (field === null) return;

    const at = state.caret === null ? state.value.length : state.caret;
    const active = document.activeElement;

    // ⚠️ DO NOT YANK FOCUS OFF A PASTE-PREVIEW ROW. Those inputs share the
    // overlay with the sentence; a store update that re-runs this effect
    // (or a caret watch that mistook them for the sentence) used to
    // `focus()` the first field under the reader's hand.
    if (active !== field) {
      if (
        active instanceof HTMLElement
        && overlayRef.current !== null
        && overlayRef.current.contains(active)
        && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)
      ) {
        return;
      }

      field.focus();
    }

    if (caretRef.current !== at || field.selectionStart !== at) {
      caretRef.current = at;
      field.setSelectionRange(at, at);
    }
  }, [isOpen, state.caret, state.value, quickAdd]);

  /**
   * WHERE THE CARET IS, WHICH IS THE WHOLE SIGIL MENU.
   *
   * ⚠️ `@piju/ui`'s `TextInput` HAS NO SELECTION CHANNEL AT ALL, so the view
   * reports `null` on every keystroke and this is what fills it in —
   * `QuickAddBoxProps.caret`'s own docblock, and `Parsed.pending` (and with it
   * `@`, `#`, `/` and `>` offering anything) is derived from the caret and
   * nothing else.
   *
   * ⚠️ AND IT IS SCOPED TO THIS OVERLAY'S ROOT, NOT TO THE DOCUMENT. The
   * portal is the last `<body>` child, so a bare `document.querySelector` finds
   * the PAGE's copy — and while `box.ts` is still live that copy is the Blade
   * quick-add box's own sentence field, sitting on the same document, answering
   * for a box nobody is typing in.
   */
  const titleName = quickAdd === null ? '' : quickAdd.labels.title;

  const caretNow = useCallback((): number | null => {
    const field = titleField(overlayRef.current, titleName);

    return field === null ? null : field.selectionStart;
  }, [titleName]);

  // ⚠️ A CARET THE BOX STATES WINS: ⋯ → Assignee writes `@` at the end of a
  // field that has not re-rendered yet, so the DOM's caret is the old one.
  const onChangeValue = useCallback(
    (value: string, caret: number | null) => changeQuickAddValue(value, caret ?? caretNow()),
    [caretNow]
  );

  /**
   * The caret moved without the sentence changing — a press into the middle of
   * it, an arrow key, Home, End. {@see watchSentenceCaret}
   */
  useEffect(() => {
    if (!isOpen) return;

    return watchSentenceCaret(backdropRef.current, titleName, moveQuickAddCaret);
  }, [isOpen, titleName]);

  /** Tab stays inside the box. */
  useEffect(() => {
    if (!isOpen) return;

    const box = overlayRef.current;

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Tab' || box === null) return;

      const focusable = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE));

      if (focusable.length === 0) return;

      const first = focusable[0] as HTMLElement;
      const last = focusable[focusable.length - 1] as HTMLElement;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  /**
   * Escape, and this box's place at the top of the overlay stack for as long as
   * it is open.
   *
   * ⚠️ AND THE ROOT WITH IT, which is what lets `web/menu/row.ts` put this box
   * away when something in it hands over to the page behind —
   * `overlayInert.ts`'s `closeOverlayAround()`, the replacement for the
   * `UIkit.modal(…).hide()` that answered for the Blade dialog.
   */
  useEffect(() => {
    if (!isOpen) return;

    return openOverlay(onClose, backdropRef.current);
  }, [isOpen, onClose]);

  /**
   * And a panel's place ON TOP of that while one is open — declared after the
   * effect above, which is the order the two push in.
   *
   * ⚠️ ESCAPE INSIDE AN OPEN PANEL MEANS "PUT THE PICKERS AWAY", NOT "THROW THE
   * TASK AWAY". `box.ts` bought that with a `stopPropagation()` on the panel
   * and a `focus()` back onto the pill (`:5860`); the stack is the shape that
   * generalises, and it hands the top straight back when the panel closes.
   */
  useEffect(() => {
    if (!isOpen || state.panel === null) return;

    return openOverlay(() => openQuickAddPanel(state.panel), backdropRef.current);
  }, [isOpen, state.panel]);

  /**
   * And the SIGIL MENU on top of both while it is offering anything —
   * `box.ts:5424-5435`, declared last because that is the order the entries
   * push in and the completion list is the innermost thing on the screen.
   *
   * ⚠️ ESCAPE OVER AN OPEN MENU MEANS "PUT THE LIST AWAY", NOT "THROW THE TASK
   * AWAY". `box.ts` bought that with a `stopPropagation()` so UIkit did not
   * take the modal with it; here the box's own Escape is an `openOverlay()`
   * entry bound on `window` in the CAPTURE phase, so no listener of this file's
   * can get in front of it — the only thing that can is another entry, standing
   * higher on the same stack. A reader who typed `@ma`, saw five names and
   * changed their mind was losing the whole half-written task to one keystroke.
   *
   * ⚠️ KEYED ON "ARE THERE ROWS", NOT ON HOW MANY. The dependency flips twice
   * per menu — once when it opens and once when it closes — rather than on
   * every keystroke that narrows the list.
   */
  const menuOpen = state.options.length > 0;

  useEffect(() => {
    if (!isOpen || !menuOpen) return;

    return openOverlay(dismissQuickAddMenu, backdropRef.current);
  }, [isOpen, menuOpen]);

  /** Everything outside the box is `inert` while it is up. */
  useEffect(() => {
    if (!isOpen) return;

    inertedRef.current = sweepInert(backdropRef.current);

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];
    };
  }, [isOpen]);

  /**
   * Focus back where the reader left it — declared AFTER the inert effect
   * above, `ConfirmDialogHost.tsx`'s own ordering: an element inside an `inert`
   * subtree is not focusable, so the reverse order would be a silent no-op.
   */
  useEffect(() => {
    if (!isOpen) return;

    return () => {
      if (openerRef.current instanceof HTMLElement) {
        openerRef.current.focus();
      }
    };
  }, [isOpen]);

  /**
   * THE WHOLE KEYBOARD, THE PASTE, AND THE INPUT METHOD — the four native
   * listeners `box.ts` had on its own field and its own brief, and the four
   * `@piju/ui` leaves no other way to bind.
   *
   * ⚠️ NATIVE, BECAUSE `TextInput` HAS NO `onKeyDown` AT ALL. `TextInputProps`
   * in `packages/ui/primitives.tsx` is a closed allow-list and `onKeyDown` is
   * not on it, so a pass-through written on the view would type-check and never
   * fire — the shape this repository has already been bitten by once.
   *
   * ⚠️ BOUND ON THE BACKDROP, NEVER ON `document`. See this file's own top
   * docblock: the portal is the last `<body>` child, and while `box.ts` is
   * still on the page a document-level listener would answer for the BLADE
   * box's fields as well as for these.
   *
   * ⚠️ AND IT RUNS IN FRONT OF react-native-web's OWN HANDLER, WHICH IS WHAT
   * MAKES `preventDefault()` THE ONLY ARBITER OF ENTER. React attaches its
   * delegated listeners to the portal's container (`document.body`), so the
   * order for a keystroke in the sentence is: the field, then this listener,
   * then React's dispatch at `body`. `TextInput`'s own `handleKeyDown` fires
   * `onSubmitEditing` for `Enter` only `&& !e.isDefaultPrevented()` — so a key
   * this file has already answered cannot also file the task. Without that,
   * Enter over an open menu did BOTH: the review measured a task literally
   * named "Draft the brief @ma".
   *
   * ⚠️ THE STATE IS READ LIVE, NOT CLOSED OVER. `readQuickAdd()` inside the
   * handler is what keeps the dependency list at two entries — a listener
   * rebound on every keystroke is a listener that can miss one.
   */
  useEffect(() => {
    if (!isOpen) return;

    const root = backdropRef.current;
    const box = overlayRef.current;

    if (root === null) return;

    /** The sentence, by the accessible name the contract already gives it. */
    function isSentence(node: EventTarget | null): node is HTMLInputElement {
      return node instanceof HTMLInputElement && node.getAttribute('aria-label') === titleName;
    }

    /**
     * The description.
     *
     * ⚠️ QUERIED AT THE PRESS, NOT AT BIND TIME. The field is uncontrolled
     * behind a controlled prop, so `onClear` and every picker remount it under
     * a new `key` — a node captured in this closure would be a node that is
     * gone. It is the box's only `<textarea>`.
     */
    function noteField(): HTMLTextAreaElement | null {
      return box === null ? null : box.querySelector<HTMLTextAreaElement>('textarea');
    }

    /** Answered here and nowhere else — see this effect's own docblock. */
    function mine(event: KeyboardEvent): void {
      event.preventDefault();
      event.stopPropagation();
    }

    function onPaste(event: Event): void {
      const paste = event as ClipboardEvent;
      const field = paste.target;

      if (!(field instanceof HTMLInputElement)) return;

      const carried = paste.clipboardData ? paste.clipboardData.getData('text/plain') : '';
      const from = typeof field.selectionStart === 'number' ? field.selectionStart : 0;
      const to = typeof field.selectionEnd === 'number' ? field.selectionEnd : from;

      // ⚠️ PREVENTED ONLY WHERE IT WAS HANDLED. Nothing is split when there is
      // no second part, so an ordinary paste falls through to the browser's own
      // — which is what `box.ts` did, and what leaves a pasted URL alone.
      if (pasteIntoQuickAdd(carried, from, to)) {
        event.preventDefault();

        return;
      }

      // The paste was one line, so it may be an address. {@see holdPastedLink}
      holdPastedLink(field, paste);
    }

    function onKeyDown(event: Event): void {
      const key = event as KeyboardEvent;

      // ⚠️ AN INPUT METHOD OWNS EVERY KEY OF ITS COMPOSITION, `Enter`
      // ESPECIALLY: that is the key that ACCEPTS a candidate, and filing the
      // task on it would send a sentence ending in half a word. The `229`
      // is react-native-web's own test (`isEventComposing`) for engines that
      // do not set `isComposing`.
      if (key.isComposing || key.keyCode === 229) return;

      const field = key.target;

      if (isSentence(field)) {
        const now = readQuickAdd();
        const menu = now.options.length > 0;

        // ⚠️ THE MENU'S OWN FOUR KEYS COME FIRST, and `Tab` is among them:
        // over an open completion list it ACCEPTS, exactly as `Enter` does.
        if (menu && (key.key === 'ArrowDown' || key.key === 'ArrowUp')) {
          mine(key);
          stepQuickAddOption(key.key === 'ArrowDown' ? 1 : -1);

          return;
        }

        if (menu && (key.key === 'Enter' || key.key === 'Tab')) {
          mine(key);
          acceptQuickAddOption(now.activeOption);

          return;
        }

        if (key.key === 'Enter') {
          mine(key);
          submitQuickAdd();

          return;
        }

        // ⚠️ TAB WITH NO MENU GOES TO THE BRIEF, past the two icon buttons
        // between them — `box.ts:5417`. "Type the title, Tab, type the detail"
        // is the flow every composer with a body field has taught, and source
        // order alone put the paperclip and the clear in the way of it: the
        // description is BELOW the head in the markup because it is drawn
        // below it, which is a fact about the eye and not about the fingers.
        // Only forwards; Shift+Tab out of the field is left to the trap.
        if (key.key === 'Tab' && !key.shiftKey && !key.altKey && !key.metaKey && !key.ctrlKey) {
          const note = noteField();

          if (note !== null) {
            mine(key);
            note.focus();
          }
        }

        return;
      }

      if (!(field instanceof HTMLTextAreaElement)) return;

      // ⚠️ AND BACK THE SAME WAY — `box.ts:5619`. Tab into the brief and
      // Shift+Tab out of it are one gesture and its undo; landing on the close
      // button on the way back would be the same two icons in the way, from
      // the other side.
      if (key.key === 'Tab' && key.shiftKey && !key.altKey && !key.metaKey && !key.ctrlKey) {
        const sentence = titleField(box, titleName);

        if (sentence !== null) {
          mine(key);
          sentence.focus();
        }

        return;
      }

      // ⚠️ ⌘/Ctrl+ENTER FILES FROM IN HERE — `box.ts:5632`. Enter is a newline
      // in the brief and files the task in the field above, which is one key
      // doing two jobs a field apart; the alternative is a brief nobody can put
      // a paragraph break in. Every composer with a body field has taught the
      // modifier, and the Add button states it — `labels.submitKeys` is drawn
      // on the button in this keyboard's own glyphs — so a box that then
      // ignored it was stating a shortcut it did not have.
      if (key.key === 'Enter' && (key.metaKey || key.ctrlKey)) {
        mine(key);
        submitQuickAdd();

        return;
      }

      // ⚠️ AND A PLAIN ENTER CONTINUES A MARKDOWN LIST. A selection is left
      // alone — Enter over one is a replacement, not a new item, which is
      // `box.ts:5647`'s own `selectionStart === selectionEnd` guard.
      //
      // ⚠️ THE `preventDefault()` GOES LAST AND IS CONDITIONAL ON THE ANSWER.
      // `quick-add.js:4925` prevented the key and THEN called a `typeIntoNote()`
      // no commit had ever defined, so Enter in a list line did nothing at all
      // rather than failing to continue a bullet. {@see continueQuickAddList}
      if (
        key.key === 'Enter'
        && !key.shiftKey
        && !key.altKey
        && field.selectionStart === field.selectionEnd
        && continueQuickAddList(field)
      ) {
        key.preventDefault();
      }
    }

    root.addEventListener('paste', onPaste);
    root.addEventListener('keydown', onKeyDown);

    return () => {
      root.removeEventListener('paste', onPaste);
      root.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, titleName]);

  if (!isOpen || quickAdd === null) return null;

  const { labels, quickWords } = quickAdd;
  const vocabulary = quickAddVocabulary();

  /**
   * The real `<input type="file">`, drawn where the Blade's own sits.
   *
   * ⚠️ TIER A MAY NOT DRAW ONE — `<input>` is on `TierAStaysPortableTest`'s
   * forbidden-element list, and it is the only way to raise the system picker.
   * `QuickAddBoxProps.filePicker` is the slot and the paperclip beside it is
   * the view's; `TaskDetailView.tsx`'s `attachments.uploader` is the precedent.
   *
   * ⚠️ CLIPPED, NEVER `hidden` OR `display: none` — `quick-add.blade.php:116`'s
   * own note: a hidden input cannot be opened by `.click()` in every browser.
   * `.tasks-qa-file`'s four properties, restated inline because this element is
   * the host's and carries no class.
   *
   * ⚠️ AND THE VALUE IS EMPTIED AFTER EVERY PICK. An `<input type="file">`
   * fires no `change` for the SAME file chosen twice running, so a reader who
   * removes a chip and picks the same file again gets nothing at all.
   */
  const filePicker = (
    <input
      ref={fileRef}
      type="file"
      multiple
      tabIndex={-1}
      aria-hidden="true"
      data-testid={`${TEST_ID}-file`}
      onChange={(event) => {
        const chosen = event.currentTarget.files;

        if (chosen !== null && chosen.length > 0) {
          addQuickAddFiles(Array.prototype.slice.call(chosen) as File[]);
        }

        event.currentTarget.value = '';
      }}
      style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
    />
  );

  return createPortal(
    <div
      ref={backdropRef}
      {...{ [OVERLAY_ATTR]: '' }}
      data-testid={`${TEST_ID}-backdrop`}
      // `mousedown`, not `click`, and only when it landed on the backdrop
      // itself — `ConfirmDialogHost.tsx`'s own test.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      // ⚠️ THE DROP IS THE BACKDROP'S, NOT THE FIELD'S, because a file dropped
      // anywhere over this box is meant for this task — `box.ts`'s own drop
      // veil covers the whole dialog, dimmed backdrop included. A file let go
      // anywhere else in a browser window is NAVIGATION: the tab leaves for
      // the file, and the half-written task goes with it.
      //
      // ⚠️ FOUR HANDLERS AND A COUNTER, WHICH IS `box.ts:5490-5560` EXACTLY.
      // `dragenter`/`dragleave` are what the veil is raised and lowered by —
      // see {@link enterQuickAddDrag} for why a boolean strobes and why the
      // host's first answer to that (ignore any `dragleave` not aimed at the
      // backdrop) sticks the veil up instead.
      onDragEnter={(event) => {
        if (!carriesFiles(event)) return;

        event.preventDefault();
        enterQuickAddDrag();
      }}
      // ⚠️ BOTH HALVES ARE REQUIRED AND NEITHER IS THE VEIL'S. Without
      // `preventDefault` the browser refuses the drop; without `dropEffect` the
      // pointer keeps the "no entry" cursor all the way down — `box.ts:5530`,
      // and the cursor was missing here.
      onDragOver={(event) => {
        if (!carriesFiles(event)) return;

        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(event) => {
        if (!carriesFiles(event)) return;

        leaveQuickAddDrag();
      }}
      // ⚠️ CANCELLED WHEREVER IT LANDS IN HERE, including on a drop this then
      // ignores: the point of the cancel is that the tab does not navigate, and
      // that is as true of a drop made while the box is sending as of any other.
      onDrop={(event) => {
        if (!carriesFiles(event)) return;

        event.preventDefault();
        endQuickAddDrag();

        // The box is shut for the length of a send — `box.ts:5559`.
        if (readQuickAdd().sending) return;

        addQuickAddFiles(Array.prototype.slice.call(event.dataTransfer.files) as File[]);
      }}
      style={{
        boxSizing: 'border-box',
        position: 'fixed',
        inset: 0,
        zIndex: LAYER,
        display: 'flex',
        // ⚠️ NEAR THE TOP RATHER THAN CENTRED — the panels grow downward out of
        // the picks row, and a dialog that re-centres itself as one opens is a
        // dialog whose sentence moves while you are reading it.
        alignItems: mobile ? 'flex-end' : 'flex-start',
        justifyContent: 'center',
        // ⚠️ 10vh, NOT 8. The Blade box sat at `margin-top: 10vh`
        // (`app-quick-add.css:19`, deleted with the partial in this round); 8
        // came across from the search overlay, which this host was written
        // from. Measured in Chrome at a 900px viewport: 72px against the
        // Blade's 90. Nothing failed — an image diff of the two sweeps is what
        // said so.
        paddingTop: mobile ? 24 : '10vh',
        paddingLeft: 12,
        paddingRight: 12,
        paddingBottom: mobile ? 'max(12px, env(safe-area-inset-bottom))' : 24,
        background: 'color-mix(in srgb, var(--shade-deep) 45%, transparent)',
      }}
    >
      <div
        ref={overlayRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        data-testid={`${TEST_ID}-dialog`}
        style={{
          boxSizing: 'border-box',
          // ⚠️ 580, NOT 680. Same provenance as the `10vh` above: the search
          // overlay is a 680px box and this host was written from it, so the
          // quick-add box shipped a hundred pixels wider than the one it
          // replaces. `app-quick-add.css:32` was `min(580px, 94vw)`.
          //
          // The five picker pills no longer fit on one line at this width —
          // that is why `.tasks-qa-pickers`' twin wraps, and it is deliberate:
          // the Blade clipped every one of those labels instead ("Due" drew as
          // "D…" on production), which the user ruled is a defect to fix here
          // rather than a shape to reproduce.
          width: mobile ? '100%' : 'min(640px, 94vw)',
          maxHeight: mobile ? '92dvh' : '100%',
          overflowY: mobile ? 'auto' : 'visible',
          borderRadius: mobile ? 24 : 16,
          background: 'var(--surface)',
          boxShadow: 'var(--shadow-md)',
        }}
      >
        {/*
          The dialog's accessible name. The box draws no heading — the sentence
          IS the title — so this is a visually hidden one rather than a label
          invented on screen, exactly as the search overlay does it.
        */}
        <span
          id={TITLE_ID}
          style={{
            position: 'absolute',
            width: 1,
            height: 1,
            overflow: 'hidden',
            clipPath: 'inset(50%)',
            whiteSpace: 'nowrap',
          }}
        >
          {state.lines !== null && state.lines.length > 1 ? labels.titleMany : labels.title}
        </span>

        <QuickAddBox
          labels={labels}
          quickWords={quickWords}
          presentation={presentation}
          icon={icon}
          weekdays={weekdayHeads(firstDay)}
          monthLabel={monthHeading(state.month)}
          timeFormat={clock}
          filePicker={filePicker}
          onOpenFilePicker={() => fileRef.current?.click()}
          value={state.value}
          caret={state.caret}
          parsed={state.parsed}
          note={state.note}
          lines={state.lines}
          linesEpoch={state.linesEpoch}
          datePillLabel={datePill(state.parsed)}
          keysChord={submitChord()}
          destination={state.destination}
          destinationIsDefault={quickAddDestinationIsDefault()}
          vocabularyKnown={quickAddVocabularyKnown()}
          boardGroups={quickAddBoardGroups()}
          sections={vocabulary.sections}
          availableLabels={vocabulary.labels}
          people={vocabulary.admins}
          panel={state.panel}
          when={state.when}
          month={state.month}
          cells={quickAddCells(state.month, firstDay)}
          // ⚠️ THE CONTAINER'S, THOUGH THE BOX HOLDS BOTH HALVES OF THE SLICE.
          // Choosing between the sentence's own words and the preset's
          // TRANSLATED label is a decision that needs `js`-group words, which
          // Tier A cannot reach — `QuickAddBoxProps.repeatText`'s own docblock,
          // and `quickAddRepeatText()` is `box.ts:3364`'s `repeatSaid()` whole.
          repeatText={quickAddRepeatText()}
          options={state.options}
          activeOption={state.activeOption}
          suggestions={state.suggestions}
          onPickSuggestion={pickQuickAddSuggestion}
          onKeepAsText={keepQuickAddText}
          files={state.files.map((held) => ({
            key: held.key,
            name: held.file.name,
            // ⚠️ CAST BACK TO `File` HERE ONLY — same boundary as
            // `quickAddStore.ts`'s own `attach()`. `QuickAddFile` is the
            // portable shape (`.name` only); the web host is the one place
            // that still holds the real browser `File` it handed to
            // `addQuickAddFiles()`, and `.size` is what this row shows.
            size: (held.file as File).size,
          }))}
          link={state.link}
          status={state.status}
          dropped={state.dropped}
          sending={state.sending}
          dragging={state.dragging}
          onChangeValue={onChangeValue}
          onChangeNote={changeQuickAddNote}
          onChangeLine={changeQuickAddLine}
          onRemoveLine={removeQuickAddLine}
          onOpenPanel={openQuickAddPanel}
          onOpenWhen={openQuickAddWhen}
          onStepMonth={stepQuickAddMonth}
          onPickDay={pickQuickAddDay}
          onPickQuickDay={pickQuickAddQuickDay}
          onPickTime={pickQuickAddTime}
          onPickLength={pickQuickAddLength}
          onPickRepeat={pickQuickAddRepeat}
          onPickPriority={pickQuickAddPriority}
          onPickBoard={pickQuickAddBoard}
          onPickSection={pickQuickAddSection}
          onToggleLabel={toggleQuickAddLabel}
          onAcceptOption={acceptQuickAddOption}
          onActivateOption={activateQuickAddOption}
          onClearDate={clearQuickAddDate}
          onRejectMark={rejectQuickAddMark}
          onAddFiles={addQuickAddFiles}
          onRemoveFile={removeQuickAddFile}
          onDropLink={dropQuickAddLink}
          onClear={clearQuickAdd}
          onClose={onClose}
          onSubmit={submitQuickAdd}
        />
      </div>
    </div>,
    document.body
  );
}

/**
 * ⚠️ AT MODULE SCOPE, AT IMPORT, AND NOT FROM AN EFFECT. See this file's own
 * top docblock, and `quickAddStore.ts`'s on why the store does NOT do this
 * itself while `box.ts` is still assigning the same global.
 */
publishQuickAdd();

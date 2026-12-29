/**
 * `FolderShareDialogHost` — the dialog around `NoteGroup`'s folder share
 * panel: the portal, the fixed backdrop, `role="dialog"` + `aria-modal`, the
 * scroll lock, the `inert` page underneath, Escape, the backdrop press, and
 * the focus that goes in on open and comes back out on close.
 *
 * ⚠️ WHY IT EXISTS. The panel is drawn on a heading inside `NotesView`'s list
 * column, which is `overflow: 'hidden'` with a measured `maxHeight` and is a
 * `ScrollView` above 767px (`NotesView.tsx`'s `listCap`/`ListColumn`): a box
 * drawn in that column is cut off at its edge, and react-native-web gives
 * every `View` `z-index: 0`, so raising the box would mean raising every
 * ancestor up to the column as well. `HoistedPanel` escapes the task panel's
 * scroller the same way and for the same reason; this one escapes the notes
 * list's.
 *
 * ⚠️ TIER B, AND IT HAS TO BE — the split `resources/js/ui/settings/
 * SettingsDialog.tsx` states in its own header and `resources/js/web/settings/
 * Host.tsx` is the other half of. `createPortal` is `react-dom`, `inert` and
 * `document.activeElement` are the DOM, and `@piju/ui`'s `StyleSheet.create`
 * refuses `position: 'fixed'` outright (`packages/ui/style.ts`). Tier A draws
 * the content and knows none of it: `NoteGroup` hands the panel, the id of the
 * heading that names it and the id of the control that opened it, and takes
 * `onClose` back.
 *
 * ⚠️ MOUNTED IFF OPEN, SO THERE IS NO `open` PROP. `NoteGroup` calls
 * `hostShareDialog` only while its own `shareOpen` is true, so every effect
 * below runs on open and every cleanup runs on close — which is also why the
 * focus restore lives in a cleanup rather than in a handler: Escape, the
 * backdrop, the ✕ and a re-render that drops the group all end the same way.
 *
 * ⚠️ THE FOCUS RESTORE IS BY ID FIRST, THE CAPTURED OPENER SECOND. A press on
 * a react-native-web `Pressable` is a press on a `<div tabindex="0">` and does
 * not reliably focus it — never, in jsdom — so `document.activeElement` at
 * open time is usually `<body>` and restoring it would drop the reader at the
 * top of the page. `openerId` is the heading's own share control, named by
 * Tier A because Tier A may not hold a node.
 *
 * ⚠️ AND THE RESTORE IS DECLARED AFTER THE `inert` EFFECT, WHICH IS THE WHOLE
 * OF WHY IT WORKS. React runs cleanups in declaration order; an element inside
 * an `inert` subtree is not focusable, so a restore that ran before the
 * release would be a silent no-op — `Host.tsx`'s own scar, recorded there.
 * jsdom does not implement `inert`'s focus blocking, so a test that only
 * asserts `document.activeElement` passes either way: the ordering is what is
 * asserted.
 *
 * ⚠️ UNDER UIkit'S OWN LAYER, NOT ON IT — see `LAYER`. And the dialog this
 * panel raises is spared when the page is marked inert, the escape hatch
 * `Host.tsx` and `TaskPanelHost.tsx` both carry: this panel's "New address"
 * and "Stop sharing" ask through `confirmThen()`. ⚠️ PHASE 8: THAT NOW SHOWS
 * `ConfirmDialogHost.tsx`'s own portalled `[data-piju-confirm]` node, NOT
 * `#tasks-confirm-modal` — still a direct child of `<body>`, still spared the
 * same way, for the same reason: marked inert it would be a question nobody
 * could answer, and the only way out would shut the panel that asked it.
 * ⚠️ ROUND 5: the `[uk-modal]` clause that spared the Blade one is retired,
 * its last subject having been deleted with the vanilla task drawer — the
 * exemption list is `web/chrome/overlayInert.ts`'s `isOverlayExempt()` and
 * holds `[data-piju-confirm]` and `OVERLAY_ATTR`.
 *
 * ⚠️ AND ESCAPE STANDS DOWN WHILE ONE OF THOSE IS OPEN. UIkit closes its own
 * modal on Escape (`escClose`, on by default), and `ConfirmDialogHost.tsx`
 * answers Escape as "no" itself; without this guard the same keypress would
 * also close the dialog underneath, so declining to re-issue an address would
 * cost the reader the panel as well.
 *
 * ⚠️ THE TWO POPOVER MARKERS TRAVEL WITH IT, `HoistedPanel`'s own rule:
 * `TaskSurface`'s outside-click listener asks `target.closest(
 * '[data-popover-open]')`, so a node moved to `<body>` without them counts
 * every press inside itself as a press outside.
 *
 * ⚠️ AND THE SCREEN'S CAPTURE-PHASE LINK LISTENER NEVER SEES THIS SUBTREE AT
 * ALL, which is what keeps the panel's "Open" anchor working. `Notes.tsx`
 * binds that listener to the screen's own `<div>`, and a portalled node is not
 * inside it, so a DOM event from here never reaches it. The anchor also
 * carries `target="_blank"`, which is that listener's own escape hatch — both
 * defences, because `window.open()` was tried on this control before and
 * navigated the tab the reader was already on.
 */

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import type { NoteShareDialogFrame } from '@piju/ui/components/app/NoteGroup';

import { DIALOG_OVER_PAGE, OVERLAY_ATTR, releaseInert, sweepInert } from '../../chrome/overlayInert';

/**
 * ⚠️ 1000, WHICH IS *UNDER* UIkit'S MODALS AT 1010 AND NOT ON `HoistedPanel`'s
 * 1010 PLANE. Both this box and `#tasks-confirm-modal` are children of
 * `<body>`, and this one is appended last — so at an equal z-index the
 * question would paint BEHIND the panel that asked it. `.piju-settings-
 * backdrop` sits on exactly this layer for exactly this reason, above the
 * page's own chrome (991 is the highest thing under it) and below every
 * dialog the product opens on top.
 */
const LAYER = 1000;

/** What counts as a stop on the way round the dialog — `Host.tsx`'s own list. */
const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

/**
 * Is a dialog that draws ABOVE this one on screen — a UIkit modal that is
 * showing, or any React overlay root (`overlayInert.ts`'s `DIALOG_OVER_PAGE`,
 * which names both marks a host can wear)?
 *
 * ⚠️ `mine` IS NOT AN OPTIMISATION, IT IS THE WHOLE DIFFERENCE BETWEEN THIS
 * QUESTION AND THE OTHER FOUR. Round 4b-i gave this dialog `OVERLAY_ATTR`
 * too — it is a portalled overlay like the rest, and without the mark
 * `shortcuts.ts` and `cursor/row.ts` went on treating the page underneath it
 * as reachable. The moment it wore the mark, a bare
 * `querySelector(DIALOG_OVER_PAGE)` started answering "yes, YOU": this
 * function would report a dialog above itself, the `return` below would fire
 * on every press, and Escape would stop closing this dialog at all — with
 * nothing on screen to say why. The other four sites ask "is ANYTHING open"
 * (`shortcuts.ts`, `cursor/row.ts` — neither is an overlay) or "which overlay
 * is this element INSIDE" (`menu/row.ts`, scoped by `closest()`), and only
 * this one asks "is something open ABOVE ME". It is the one that has to name
 * itself to leave itself out.
 *
 * @param mine This dialog's own backdrop — the one root that is not "above".
 */
function dialogAboveIsOpen(mine: Element | null): boolean {
  const open = Array.from(document.querySelectorAll(DIALOG_OVER_PAGE));

  return open.some((element) => element !== mine);
}

export function FolderShareDialogHost(props: NoteShareDialogFrame): React.ReactElement | null {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);
  const onCloseRef = useRef(props.onClose);
  const openerIdRef = useRef(props.openerId);

  // ⚠️ READ THROUGH REFS BY EVERY EFFECT BELOW, so a parent that rebuilds its
  // handler on each render cannot re-run them — and re-running the focus
  // effect would yank the reader back to the ✕ mid-sentence.
  onCloseRef.current = props.onClose;
  openerIdRef.current = props.openerId;

  /**
   * The opener, captured before anything below moves focus.
   *
   * ⚠️ DECLARED FIRST FOR THAT REASON — `TaskPanelHost`'s own note: React runs
   * passive effects in declaration order, so a capture written any later would
   * read back the dialog's own ✕ as "what was focused before the dialog".
   * It is only the fallback (`openerId` is the answer), but a fallback that
   * records the wrong node is worse than none.
   */
  useEffect(() => {
    openerRef.current = document.activeElement;
  }, []);

  /** The page underneath does not scroll while a modal is over it. */
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  /** Focus in, Escape out, and Tab kept inside the box. */
  useEffect(() => {
    const overlay = overlayRef.current;

    overlay?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        // See this file's own docblock: the confirm dialog answers this
        // keypress itself, and it is over this one. Asked with THIS dialog's
        // own root, which is not "above" it — see `dialogAboveIsOpen()`.
        if (dialogAboveIsOpen(backdropRef.current)) return;

        onCloseRef.current();

        return;
      }

      if (event.key !== 'Tab' || overlay === null) return;

      const focusable = Array.from(overlay.querySelectorAll<HTMLElement>(FOCUSABLE));

      if (focusable.length === 0) return;

      const first = focusable[0] as HTMLElement;
      const last = focusable[focusable.length - 1] as HTMLElement;

      // ⚠️ THE TRAP IS INERT WHILE FOCUS IS SOMEWHERE ELSE, which is what
      // keeps a UIkit confirm reachable: focus is inside that dialog, so it is
      // neither `first` nor `last` here and neither branch fires.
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
  }, []);

  /**
   * Everything outside the dialog is `inert` while it is up, so a screen
   * reader's virtual cursor cannot wander into the page behind it — and only
   * what THIS effect set is released, an already-`inert` sibling is left
   * alone. "Outside" is every child of `<body>` except this dialog's own
   * backdrop, since `<body>` is the portal target.
   */
  useEffect(() => {
    inertedRef.current = sweepInert(backdropRef.current);

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];
    };
  }, []);

  /**
   * Focus back where the reader left it.
   *
   * ⚠️ ITS OWN EFFECT, DECLARED AFTER THE ONE ABOVE — see this file's own
   * docblock on why the ordering is the fix and not a tidy-up.
   */
  useEffect(() => {
    return () => {
      const opener = document.getElementById(openerIdRef.current) ?? openerRef.current;

      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  // ⚠️ SERVER-RENDERED, THE PANEL STAYS WHERE TIER A PUT IT — `HoistedPanel`'s
  // own honest fallback rather than a crash. An open dialog is not a thing SSR
  // draws anyway.
  if (typeof document === 'undefined') return <>{props.children}</>;

  return createPortal(
    <div
      ref={backdropRef}
      // ⚠️ THE GENERIC OVERLAY MARK, AND IT IS WHAT MAKES THIS DIALOG VISIBLE
      // TO THE FENCES — `overlayInert.ts`'s own account. It is also what makes
      // `dialogAboveIsOpen()` above have to exclude this very node.
      {...{ [OVERLAY_ATTR]: '' }}
      data-popover-open=""
      data-popover-panel=""
      data-testid="notes-folder-share-backdrop"
      // ⚠️ `mousedown`, NOT `click`, AND ONLY WHEN IT LANDED ON THE BACKDROP
      // ITSELF — `Host.tsx`'s own test. A press that starts inside the dialog
      // and is released out here is a reader dragging over a text field, not
      // a reader asking to leave.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
      style={{
        boxSizing: 'border-box',
        position: 'fixed',
        inset: 0,
        zIndex: LAYER,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: 'color-mix(in srgb, var(--shade-deep) 45%, transparent)',
      }}
    >
      <div
        ref={overlayRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={props.titleId}
        data-testid="notes-folder-share-dialog"
        // ⚠️ `display: 'block'`, AND THAT IS NOT A DEFAULT LEFT ALONE. The Tier
        // A root inside this box is a react-native-web `View`, which is
        // `flex-shrink: 0` — as a flex item it takes its max-content width and
        // overflows the box (measured on the settings dialog: 954px of content
        // inside a 327px box). In a block container it is a block-level flex
        // container instead and fills the width it is given.
        style={{
          boxSizing: 'border-box',
          display: 'block',
          width: '100%',
          maxWidth: 'min(460px, 100%)',
          maxHeight: '100%',
          overflowY: 'auto',
          background: 'var(--surface)',
          borderRadius: 12,
          boxShadow: 'var(--shadow-md)',
        }}
      >
        {props.children}
      </div>
    </div>,
    document.body
  );
}

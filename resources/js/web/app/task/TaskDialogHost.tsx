/**
 * `TaskDialogHost` — the task's own delete and merge dialogs, taken OUT of
 * the surface they are drawn in and laid over the window as a real modal.
 *
 * ⚠️ WHY IT EXISTS. `TaskDetailView` is Tier A, and `@piju/ui`'s
 * `StyleSheet.create` refuses `position: 'fixed'` (`packages/ui/style.ts`),
 * so the scrim it drew for these two dialogs was `position: 'absolute'` over
 * its own root — which, inside the task panel, is the content of
 * `.piju-task-panel-scroll`. The reader saw exactly that: *"the delete modal
 * adds an inner overlay"* — a second dim sheet laid over the drawer's body
 * alone, stopping at the drawer's edges, with the page behind it undimmed
 * and the panel's own header and action row (absolute against the BOX, one
 * level outside that root) still bright on top of it.
 *
 * ⚠️ THE VANILLA HAS NEVER HAD THE PROBLEM, which is what makes this parity
 * rather than invention: `resources/js/app/delete-dialog.js` asked through a
 * UIkit modal — one backdrop, over the whole window, above the drawer — and
 * the product's own React twin of that shape is
 * `web/chrome/ConfirmDialogHost.tsx`, whose backdrop this file's own is
 * copied from line for line (the `color-mix` scrim, the `mousedown`-on-self
 * test, the 420px cap).
 *
 * ⚠️ TIER B, AND IT HAS TO BE — `createPortal` is `react-dom`, `position:
 * 'fixed'` is refused in Tier A, and `document`/`window` are DOM. Tier A
 * keeps the dialogs it always drew and hands them up through
 * `TaskDetailViewProps.hoistDialog`, the same door `HoistedPanel` already
 * uses for the anchored pickers (`TaskDetailViewProps.hoistPanel`), and for
 * the same reason: a frame with no box of its own to escape passes
 * `undefined` and keeps the in-flow draw.
 *
 * ⚠️ ESCAPE IS `openOverlay()`'s, AND IT USED TO BE A `document`-CAPTURE
 * LISTENER OF THIS FILE'S OWN. The reason for capture has not changed —
 * `TaskPanelHost`'s own keydown listener is on `document` in the BUBBLE
 * phase and closes the whole panel, so an Escape meant for the dialog that
 * reached it would take the task with it, which is the vanilla's ordering
 * inverted (UIkit's modal eats Escape before `task-place.js:547-553` ever
 * sees it). What changed in round 5 is that `overlayInert.ts` owns that
 * answer for every overlay in the product: `window` capture, which precedes
 * `document` capture on the path whatever order anything registered in, plus
 * the top-of-stack test this file had no way to make on its own. Its own
 * listener answered Escape whether or not something was open OVER it, so a
 * confirm raised from inside the merge list — `ConfirmDialogHost.tsx`, which
 * IS on the stack — took one press to close both.
 *
 * ⚠️ AND THE BACKDROP WEARS `OVERLAY_ATTR`, WHICH IS THE OTHER HALF AND THE
 * ONE THIS FILE SHIPPED WITHOUT. The mark is read by two different things:
 * `isOverlayExempt()`, so a sweep that runs while this dialog is up spares
 * it, and `DIALOG_OVER_PAGE`, so the product's six fences can see it. Both
 * were live defects. `TaskPanelHost.tsx:1381-1390`'s sweep effect has deps
 * `[isOpen, isOverlay]`, so flipping the panel's placement with the merge
 * dialog open re-ran `sweepInert()`, which walks `document.body.children`
 * and — finding this backdrop exempt by nothing — marked the open dialog
 * `inert`: painted over the page and unanswerable, the asymmetric failure
 * `isOverlayExempt()`'s own docblock names. And on `/t/{task}` there is no
 * `[data-task-panel]` node either, so `shortcuts.ts`'s `covered()` answered
 * FALSE with a delete confirmation on screen — `q` threw quick add over it
 * and ↑/↓ drove the page's row cursor behind it.
 *
 * ⚠️ IT DOES NOT SCROLL-LOCK THE BODY OR SWEEP `inert` ITSELF. `TaskPanelHost`
 * has already done both for the life of the open panel (its own top
 * docblock), and this host is only ever mounted inside it or inside the
 * task's own page, where there is nothing behind to lock. Repeating either
 * here would mean restoring it twice — and `ConfirmDialogHost`'s own restore
 * is written to undo only what it set, precisely because two hosts stacking
 * is the case that breaks a naive one. Wearing the mark is not sweeping:
 * one says what OTHER sweeps must spare, the other is a sweep.
 */

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { OVERLAY_ATTR, openOverlay } from '../../chrome/overlayInert';

/**
 * ⚠️ 1011 — THE PRODUCT'S "REAL MODAL" LAYER, shared with
 * `ConfirmDialogHost` (*"ONE ABOVE UIkit'S OWN 1010, NOT EQUAL TO IT"*).
 * Above the task panel's own backdrop (999, `task-panel.css`), above the
 * docked split (998), above the drop ring (1005) and above a hoisted picker
 * (1010, `HoistedPanel`) — every layer this dialog can legitimately be
 * opened on top of.
 */
const LAYER = 1011;

export function TaskDialogHost(props: {
  children: React.ReactNode;
  /** The backdrop press and Escape both answer with this — the open dialog's own cancel. */
  onDismiss: () => void;
}): React.ReactElement {
  const { onDismiss } = props;
  const backdropRef = useRef<HTMLDivElement | null>(null);

  /**
   * Escape — this dialog's place at the top of the overlay stack for as long
   * as it is mounted, which for this host is exactly as long as it is open:
   * `TaskDetailView.tsx:4036` renders it only while one of the two dialogs
   * is up, so there is no `isOpen` prop to guard on and nothing to guard.
   *
   * `openOverlay()` is the `window`-capture listener, the top-of-stack test
   * and the immediate stop, in that order — see this file's own docblock and
   * `overlayInert.ts`'s. The release it returns is this effect's cleanup, so
   * a host torn down with a dialog still on screen gives the stack back too.
   *
   * ⚠️ `onDismiss` MUST BE STABLE, and it is: `TaskSurface.tsx:3933`'s
   * `onDismissDialog` is a `useCallback` with no dependencies, and
   * `hoistDialog` memoises on it. A changing identity would re-run this
   * effect, which is a release and a fresh push — a jump back to the top of
   * the stack over whatever opened above it.
   */
  useEffect(() => {
    // The root, so `closeOverlayAround()` can reach this dialog from outside
    // React — see `overlayInert.ts`.
    return openOverlay(onDismiss, backdropRef.current);
  }, [onDismiss]);

  // ⚠️ SERVER-RENDERED, THE DIALOGS STAY WHERE TIER A PUT THEM — there is no
  // `document` to portal into, and an open dialog is not a thing SSR draws
  // anyway. `HoistedPanel`'s own fallback, for its own reason.
  if (typeof document === 'undefined') return <>{props.children}</>;

  return createPortal(
    <div
      ref={backdropRef}
      // The sweep exemption and the six fences at once — see this file's own
      // docblock, and `overlayInert.ts` for the list of what reads it.
      {...{ [OVERLAY_ATTR]: '' }}
      data-testid="task-dialog-backdrop"
      // `mousedown`, and only when it landed on the backdrop itself —
      // `ConfirmDialogHost`'s own rule: a press that starts inside the
      // dialog and is released out here is a reader dragging over text, not
      // a reader asking to leave.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onDismiss();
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
      {/* The box Tier A used to draw as `dialogOverlayInner` — same 420px
          cap, plus the scroll of its own that a tall merge list needs when
          the window is short. */}
      <div
        data-testid="task-dialog-box"
        style={{
          boxSizing: 'border-box',
          display: 'block',
          width: '100%',
          maxWidth: 'min(420px, 100%)',
          maxHeight: '100%',
          overflowY: 'auto',
        }}
      >
        {props.children}
      </div>
    </div>,
    document.body
  );
}

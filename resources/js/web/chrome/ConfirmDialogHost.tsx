/**
 * The overlay around `ConfirmDialog` — the portal, the fixed backdrop,
 * `role="dialog"` + `aria-modal`, the focus trap, Escape, the backdrop press,
 * the body scroll lock, the `inert` sweep — and, since 2026-09-15, no longer
 * the `window.TasksConfirm` shim: `confirmStore.ts` now publishes that itself,
 * at import time, for the seven vanilla modules that still read it (see that
 * file's own docblock for the count and why an effect here was too late).
 * `FolderShareDialogHost.tsx` is this file's template for the rigour (the
 * ordering, the guards); its mount shape is `settings/Host.tsx`'s and
 * `ConfirmEmailDialogHost.tsx`'s — mounted ONCE by `chrome/Shell.tsx`,
 * toggling on the store's own `isOpen`, because `FolderShareDialogHost`
 * itself is mounted and unmounted by ITS caller (`NoteGroup`), and nothing
 * calls this one open or shut.
 *
 * ⚠️ ONE HOST, AND `Shell.tsx` OWNS SAYING SO. Two of these mounted at once
 * would each mark the other's backdrop `inert` the instant either opened —
 * a defect this product has already shipped, once, on a different dialog.
 *
 * ⚠️ `busy` IS READ FROM THE STORE, NOT A LOCAL `useState`. It used to be:
 * set `true` in `respond()`, reset only in a PASSIVE effect that ran AFTER
 * the commit that had already drawn the NEXT question. Measured live: ask #1
 * focused correctly; asks #2 and #3 came up with both buttons `disabled` —
 * the stale `true` a `useState` copy had carried over from #1's own click —
 * so the focus effect's `.focus()` landed on a disabled element (a no-op)
 * and `FOCUSABLE`'s own `button:not([disabled])` found zero Tab stops either.
 * `confirmStore.ts`'s `readConfirmAnswered()` has no carry-over to have: a
 * fresh `askConfirm()` is always a brand new object, `answered` false from
 * birth, sharing nothing with the question before it.
 *
 * ⚠️ LAYER 1250 — CLEARS THIS PRODUCT'S OWN CEILING, 1200, AND STOPS THERE,
 * DELIBERATELY BELOW A THIRD PARTY'S. Measured ceilings: the user menu
 * (`resources/css/user-menu.css:125`) is 1151, the header menus 1150,
 * the sticky-toolbar dropdown once recorded at `person-select.css:171`
 * (that file went with Tom Select in round 6, 2026-09-18) and
 * `resources/css/app.css:5346`/`:12205` (the lightbox, the drag ghost) are
 * all 1200 — PiJu's own highest layer anywhere outside a third-party widget.
 * `resources/css/app-plan-with-ai.css:35`'s `.piju-plan-ai-backdrop` is 1050,
 * with `PlanWithAiHost.tsx:442` raising a confirm from on top of it, so this
 * dialog has to clear that too. One clear integer above 1200 clears every one
 * of them without depending on DOM append order the way sitting EQUAL to the
 * highest of them would (see the old reasoning this replaces, below).
 * Deliberately NOT above TinyMCE's own 10099–10101 band
 * (`resources/css/modals.css:604-630`) — a third-party editor's internal
 * stack that this dialog has no business competing with; nothing in this
 * product raises a confirm from inside a TinyMCE dialog, so there is no
 * ceiling of theirs to clear.
 * (This used to read "one above UIkit's own 1010" — the wrong ceiling: UIkit
 * tops out at 1010, four numbers below the product's own highest layer, so
 * clearing UIkit alone still left this dialog painting underneath the user
 * menu, the dropdown `person-select.css` used to carry, and the very modal
 * that raised it.)
 *
 * ⚠️ ESCAPE IS BOUND ON `window`, IN CAPTURE — NOT `document` — AND THE
 * OVERLAY STACK, NOT THE TARGET, DECIDES WHOSE KEYSTROKE IT IS. Every other
 * host that answers Escape — `PlanWithAiHost.tsx:371-382`,
 * `BugReportHost.tsx:201-208`, `PlanCloseHost.tsx:224-231`,
 * `PlanWeekHost.tsx:176-183`, `TaskDialogHost.tsx:67-79` — binds its own
 * `document`-capture listener and calls `stopPropagation()` unconditionally,
 * registered the moment THAT host opens, which for a confirm raised on top of
 * any of them is always before this dialog's own question exists. Capture
 * listeners on the SAME target fire in REGISTRATION order, so a
 * `document`-capture listener here would still lose to whichever of those got
 * there first — Escape would close the host underneath and leave this
 * question on screen, unanswered. The capture PATH, though, is fixed
 * regardless of registration order: `window` → `document` → … → the target. A
 * `window`-capture listener therefore always runs before every
 * `document`-capture one, no matter which of them registered when — the one
 * target no other host can register ahead of.
 *
 * ⚠️ WHAT THAT DOES **NOT** SETTLE — AND WHAT THIS DOCBLOCK USED TO CLAIM IT
 * DID — IS ANYTHING BETWEEN THE CHROME'S OWN DIALOG HOSTS, WHICH ARE ALL
 * BOUND ON THAT SAME `window`. `stopPropagation()` stops the event reaching
 * the next NODE on the path; it has never stopped a sibling listener on the
 * node it was called from. Until 2026-09-17 this was the only `window`-capture
 * host in the product and the question never arose; `PromptDialogHost.tsx`,
 * `DeleteDialogHost.tsx`, `BlockRepeatDialogHost.tsx` and
 * `EventDetailDialogHost.tsx` then landed with the same listener, and one
 * Escape closed two dialogs at once — a prompt the reader had not finished
 * with, dismissed by a keystroke aimed at the dialog above it. Nor was
 * `stopImmediatePropagation()` the fix on its own: registration order is OPEN
 * order, so stopping immediately would have closed the OLDEST dialog and left
 * the top one standing. `overlayInert.ts`'s own open-overlay stack decides it
 * instead — this host takes the top of the stack when the question opens,
 * gives it back when it is answered or the host unmounts, and answers Escape
 * only while it holds it. See that file's own docblock for the full account.
 */

import { usePage } from '@inertiajs/react';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { ConfirmDialog } from '@piju/ui/components/app/ConfirmDialog';

import { t } from '../t';
import {
  answerConfirm,
  answerOther,
  readConfirmAnswered,
  readPendingConfirm,
  subscribeConfirm,
  type ConfirmDialogOptions,
} from './confirmStore';
import { openOverlay, releaseInert, sweepInert } from './overlayInert';

/**
 * See this file's own top docblock. Clears 1200 (this product's own
 * ceiling) and `.piju-plan-ai-backdrop`'s 1050; stays below TinyMCE's
 * 10099–10101, which is not this dialog's to clear.
 */
const LAYER = 1250;

/** One dialog at a time (`confirmStore.ts`'s own rule), so a fixed id is safe. */
const TITLE_ID = 'piju-confirm-title';

const TEST_ID = 'piju-confirm';

/**
 * Where this dialog portals — `document.body`, UNLESS a native `<dialog>` is
 * open modally over the page (`SpaceSettingsModal.tsx`'s `showModal()`).
 *
 * ⚠️ A MODAL `<dialog>` PAINTS IN THE BROWSER'S TOP LAYER, ABOVE EVERY
 * `z-index` a `document.body` child can carry — `LAYER`'s own 1250 included.
 * Portalled to `document.body` while that dialog is open, this question
 * rendered UNDER it: present in the DOM, invisible, and unclickable (the
 * live bug this reads for — delete label/field, regenerate/revoke the
 * publish link, delete space, every one of them raised by `confirmThen`
 * from inside `SpaceSettingsPanes.tsx` while the modal is open). Portalling
 * INSIDE the open dialog instead puts this question in the SAME top-layer
 * stacking context, above the dialog's own content, which is what a
 * question about something the dialog itself is showing needs to be.
 *
 * ⚠️ THE LAST ONE, when several are somehow open — matches `confirmStore
 * .ts`'s own "one question at a time" rule read the other way: whichever
 * dialog opened most recently is the one on top, and a portalled node is
 * appended after the element that mounted it, so document order already
 * tracks recency for `document.body`'s own children.
 */
function confirmHost(): Element {
  const open = document.querySelectorAll('dialog[open]');

  return open.length > 0 ? open[open.length - 1] : document.body;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

/**
 * Whatever `body`/`costs` was given, as a list of non-empty lines —
 * `confirm-dialog.js`'s own `lines()`, restated so this host can hand
 * `ConfirmDialog` (Tier A) an already-clean `string[]` for both.
 */
function lines(value: string | string[] | undefined): string[] {
  if (!value) return [];

  return (Array.isArray(value) ? value : [value]).filter(
    (line): line is string => typeof line === 'string' && line !== ''
  );
}

function usePendingConfirm(): ConfirmDialogOptions | null {
  return useSyncExternalStore(subscribeConfirm, readPendingConfirm, readPendingConfirm);
}

/**
 * See this file's own top docblock on why this reads the store instead of a
 * local `useState`.
 */
function useConfirmBusy(): boolean {
  return useSyncExternalStore(subscribeConfirm, readConfirmAnswered, readConfirmAnswered);
}

export function ConfirmDialogHost(): React.ReactElement | null {
  const pending = usePendingConfirm();
  const isOpen = pending !== null;
  const busy = useConfirmBusy();

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);

  /**
   * Answer the open question. `answerConfirm` is the whole guard now — it is
   * what makes a double click resolve once (`confirmStore.ts`'s own
   * docblock) AND what `busy` above reads, so there is nothing left for this
   * host to track on its own.
   */
  const respond = useCallback((agreed: boolean): void => {
    answerConfirm(agreed);
  }, []);

  const onCancel = useCallback(() => respond(false), [respond]);
  const onConfirmAct = useCallback(() => respond(true), [respond]);

  /**
   * The opener, captured before anything below moves focus —
   * `FolderShareDialogHost.tsx`'s own "declared first" rule: this effect
   * must run before the focus effect below steals focus into the dialog, or
   * `document.activeElement` would already be inside it by the time this
   * reads it.
   */
  useEffect(() => {
    if (!isOpen) return;

    openerRef.current = document.activeElement;
  }, [isOpen]);

  /**
   * A pending question does not survive an Inertia navigation — resolved
   * `false` (a question the reader never answered is a no), the same answer
   * Escape and the backdrop give.
   *
   * ⚠️ `usePage()`'S OWN REACTIVITY IS THE NAVIGATION SIGNAL, NOT
   * `router.on('navigate')` — `Flyout.tsx:23-26` and `seams.ts:1281`'s own
   * `closeDrawer()` record the rule this follows: the thing that owns the
   * state closes it itself, and a global subscription is a second answer to
   * a question a component can already answer locally. `TaskPanelHost.tsx`
   * is the in-tree precedent for reading it this way — `usePage()`
   * re-renders on every Inertia visit (`:684` there), and its own panel-close
   * effect is keyed on the address for exactly this reason (`:1429-1434`).
   *
   * ⚠️ A LAYOUT EFFECT'S CLEANUP, NEVER A PASSIVE ONE'S — the same rule
   * `seams.ts`'s `closeDrawer()` states and `TaskPanelHost.tsx` follows: a
   * leaving page's passive cleanup runs AFTER the arriving page's layout
   * effects, so a passive cleanup here would leave this question standing
   * for a frame over the next screen, its focus-restore target a node the
   * new page has already thrown away. The effect body itself does nothing;
   * only the cleanup, fired when `url` changes, matters.
   *
   * ⚠️ THE FULL ADDRESS, NOT `surfaceOf()`'s STRIPPED ONE. `TaskPanelHost`
   * strips the query because a view switch on the SAME board must not close
   * ITS panel; a confirm has no such case to protect — any navigation, a
   * query included, is a screen the open question can no longer be honestly
   * asked about. A same-URL partial reload (`preserveUrl: true`, every
   * fetch-more in this product) does not change this string, so it does not
   * fire this cleanup.
   */
  const { url: pageUrl } = usePage();

  useLayoutEffect(
    () => () => {
      onCancel();
    },
    [pageUrl, onCancel]
  );

  /** The page underneath does not scroll while the dialog is over it. */
  useEffect(() => {
    if (!isOpen) return;

    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previous;
    };
  }, [isOpen]);

  /**
   * Focus in, and Tab kept inside the box. Escape is its own effect, below,
   * on `window` rather than here — see this file's own top docblock.
   *
   * ⚠️ POINT 10 — WHICH BUTTON TAKES FOCUS DEPENDS ON `tone`, so this cannot
   * be "the first focusable descendant" (`FolderShareDialogHost.tsx`'s own
   * shortcut): in DOM order the ✕ comes first regardless of tone, and Cancel
   * before Confirm regardless too. Queried by the `data-testid` `ConfirmDialog`
   * stamps on each button — Tier A holds no ref a Tier B host could read.
   */
  useEffect(() => {
    if (!isOpen) return;

    const overlay = overlayRef.current;
    const targetTestId = pending?.tone === 'danger' ? `${TEST_ID}-cancel` : `${TEST_ID}-confirm`;

    overlay?.querySelector<HTMLElement>(`[data-testid="${targetTestId}"]`)?.focus();

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Tab' || overlay === null) return;

      const focusable = Array.from(overlay.querySelectorAll<HTMLElement>(FOCUSABLE));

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
  }, [isOpen, pending, onCancel]);

  /**
   * Escape — this question's place at the top of the overlay stack, for as
   * long as it is open. `openOverlay()` is the whole of it: the `window`
   * capture listener (so no `document`-capture host can pre-empt it), the
   * top-of-stack test (so a dialog opened OVER this one answers instead of
   * this one), and the immediate stop (so nothing else sees a keystroke this
   * dialog has consumed). See this file's own top docblock, and
   * `overlayInert.ts`'s, for why none of those three can be dropped.
   *
   * The returned release is this effect's cleanup, which is what makes the
   * stack survive a host torn down with a question still on screen: React
   * runs it on unmount exactly as it does when `isOpen` goes false.
   */
  useEffect(() => {
    if (!isOpen) return;

    // The root, so `closeOverlayAround()` can reach this dialog from outside
    // React — see `overlayInert.ts`.
    return openOverlay(onCancel, backdropRef.current);
  }, [isOpen, onCancel]);

  /**
   * Everything outside the dialog is `inert` while it is up —
   * `FolderShareDialogHost.tsx`'s own effect, including its UIkit exemption
   * (a UIkit dialog open underneath this one must stay answerable) and now
   * `[data-piju-confirm]` too, for the day another instance of THIS dialog's
   * own markup is somehow still on the page (there should never be two, but
   * marking a sibling inert that isn't this one's own backdrop is exactly
   * the two-inert-hosts defect this file's own docblock names).
   */
  useEffect(() => {
    if (!isOpen) return;

    // `confirmHost()`'s own root — `document.body` normally, or the open
    // modal `<dialog>` this question portalled inside, so the sweep marks
    // THAT dialog's own children rather than the dialog itself (a native
    // modal already blocks the rest of the page; nothing under it needs
    // marking).
    inertedRef.current = sweepInert(backdropRef.current, confirmHost());

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];
    };
  }, [isOpen]);

  /**
   * Focus back where the reader left it — its own effect, declared AFTER the
   * one above, for `FolderShareDialogHost.tsx`'s own reason: React runs
   * cleanups in declaration order, so the `inert` release above has already
   * run by the time this cleanup calls `.focus()`. An element inside an
   * `inert` subtree is not focusable, so the reverse order would be a silent
   * no-op — `settings/Host.tsx`'s own scar, recorded there first.
   */
  useEffect(() => {
    if (!isOpen) return;

    return () => {
      if (openerRef.current instanceof HTMLElement) {
        openerRef.current.focus();
      }
    };
  }, [isOpen]);

  if (pending === null) return null;

  const iconNode = pending.icon ? <i className={`fas ${pending.icon}`} aria-hidden="true" /> : null;

  return createPortal(
    <div
      ref={backdropRef}
      data-piju-confirm=""
      data-testid={`${TEST_ID}-backdrop`}
      // `mousedown`, not `click`, and only when it landed on the backdrop
      // itself — `FolderShareDialogHost.tsx`'s own test: a press that starts
      // inside the dialog and is released out here is a reader dragging over
      // text, not a reader asking to leave.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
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
        aria-labelledby={TITLE_ID}
        data-testid={`${TEST_ID}-dialog`}
        style={{
          boxSizing: 'border-box',
          display: 'block',
          width: '100%',
          maxWidth: 'min(420px, 100%)',
          maxHeight: '100%',
          overflowY: 'auto',
          background: 'var(--surface)',
          // ⚠️ 14, NOT THE 12 THIS SHIPPED WITH — `app-drawer.css:4709`'s own
          // `.tasks-confirm-modal .tasks-confirm-dialog { border-radius: 14px }`,
          // this dialog's own Blade rule, beside the identical 14 the prompt's
          // `.tasks-prompt-dialog` carries at `:4834`. The 12 was a port miss,
          // not a choice: it was copied into `BlockRepeatDialogHost.tsx` from
          // here and corrected there first, which left this file the last panel
          // in the product disagreeing with both the stylesheet and its own
          // siblings. Distinct from the 2026-09-17 ruling that kept React's
          // ROOMIER padding and type over Blade's — on radius the two
          // references never disagreed.
          borderRadius: 14,
          boxShadow: 'var(--shadow-md)',
        }}
      >
        <ConfirmDialog
          titleId={TITLE_ID}
          title={pending.title || t('confirm_title')}
          body={lines(pending.body)}
          question={pending.question ? pending.question : null}
          costs={lines(pending.costs)}
          confirmLabel={pending.confirm || t('confirm_go')}
          cancelLabel={pending.cancel || t('confirm_cancel')}
          icon={iconNode}
          danger={pending.tone === 'danger'}
          closeLabel={t('close')}
          otherLabel={pending.other?.label}
          onOther={answerOther}
          onConfirm={onConfirmAct}
          onCancel={onCancel}
          busy={busy}
          testID={TEST_ID}
        />
      </div>
    </div>,
    confirmHost()
  );
}

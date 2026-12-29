/**
 * The overlay around `DeleteTaskDialog` (`../../ui/app/task/TaskDialogs`) —
 * the port of `resources/js/app/delete-dialog.js`'s own modal: the portal,
 * the fixed backdrop, `role="dialog"` + `aria-modal`, the focus trap,
 * Escape, the backdrop press, the body scroll lock, the `inert` sweep, and
 * the ✕. `ConfirmDialogHost.tsx` is this file's own template for the
 * rigour (the ordering, the guards, the layer) — the same shape, wired to
 * `deleteDialogStore.ts` instead of `confirmStore.ts`.
 *
 * ⚠️ MOUNTED BY `Shell.tsx`, ONCE, SINCE 2026-09-17 — phase 8 part 2b round
 * 4a, in the same change that deleted `app/delete-dialog.js` and the delete
 * half of `app/partials/task-dialogs.blade.php` (that partial survives, for
 * the merge dialog, until round 5). `deleteDialogStore.ts`'s own `askDelete`
 * still falls back to `window.confirm` when no listener is subscribed, which
 * is now the SSR and bare-module case rather than the running product: on
 * every Inertia page this host is the subscriber, and the five vanilla call
 * sites reach it through the `window.TasksDeleteDialog` shim that store
 * publishes at import time.
 *
 * ⚠️ THE ✕ IS DRAWN HERE, NOT BY `DeleteTaskDialog`. That view was widened
 * with exactly five additive props (`costs`/`keptNote`/`hint`/`busy`/`icon`)
 * and no close control — see its own docblock. The dialog box it draws already
 * paints its own full chrome (background, border, radius — `styles.panel`),
 * so this host's own wrapper carries NONE of that (unlike
 * `ConfirmDialogHost.tsx`'s box, which paints the chrome for `ConfirmDialog`,
 * a view with none of its own) — a second background/radius here would be a
 * second box drawn around the first one.
 *
 * ⚠️ `aria-labelledby` POINTS AT A VISUALLY-HIDDEN LABEL, NOT AT
 * `DeleteTaskDialog`'s OWN TITLE TEXT. That view has no `titleId` prop to
 * carry one (again, outside the five this unit was told to add), so this
 * host renders its own off-screen duplicate of `t('delete_title')`, wearing
 * `TITLE_ID`, purely so the dialog has an accessible name. A screen reader
 * hears the title once as that name and once more as it reads into the
 * visible content — a small redundancy, not a second source of truth: both
 * strings come from the same `t('delete_title')` call, right here.
 *
 * ⚠️ FOCUS ON OPEN DEPENDS ON `facts.asked`, THE GENTLER ANSWER WHEN THERE
 * IS A CHOICE — `delete-dialog.js`'s own rule: `(asked === 0 ? go :
 * keep).focus()`. Both answers are destructive to something, but only one is
 * destructive to work nobody asked about, so a held Return must not land on
 * it by default.
 *
 * ⚠️ `busy` IS NOT THREADED HERE AT ALL — adversarial review finding 6,
 * resolved by deleting the wiring rather than keeping a prop that can never
 * be observed `true`. `deleteDialogStore.ts`'s `answerDelete()` sets
 * `pending.answered = true` and then clears `pending = null` in the SAME
 * synchronous call, before `notify()` ever runs — so by the time React
 * re-renders from that notification, `readDeleteAnswered()` already reads
 * `pending === null` and returns `false`. A render can never observe an
 * "answered but still open" state, so a `busy` value sourced from the store
 * here would be dead weight: threading it, and testing that it stays
 * `false`, would be exactly the "fabricated coverage for a state that cannot
 * occur" this finding warns against. The dialog therefore CLOSES the instant
 * an answer is given rather than greying out first — `DeleteTaskDialog`'s
 * own `busy` prop is untouched and stays real for any OTHER caller with a
 * state that can actually go true (`TaskDetailView.tsx`'s local state, for
 * one); this host simply never drives it.
 *
 * ⚠️ LAYER 1240 — one below `ConfirmDialogHost.tsx`'s own 1250 and still
 * clear of this product's own ceiling, 1200 (the user menu, the header
 * menus, the sticky-toolbar dropdown, the lightbox, the drag ghost — see
 * that file's own docblock for the measured list). Two products' own
 * top-level dialogs never open on top of each other today, so the relative
 * order between 1240 and 1250 is not load-bearing; staying under 1250 is
 * simply not claiming a layer already spoken for.
 *
 * ⚠️ ESCAPE IS BOUND ON `window`, IN CAPTURE — AND THE OVERLAY STACK, NOT
 * THAT TARGET, DECIDES WHETHER THIS DIALOG ANSWERS IT. `window` is earlier
 * than `document` on the capture PATH regardless of which of the two
 * registered first, so no `document`-capture host can pre-empt this one; that
 * much this docblock always had right. What it claimed beyond it — that
 * `window` capture made this host un-preemptable, full stop — was false
 * against the chrome's four OTHER dialog hosts, which are bound on that same
 * `window`: `stopPropagation()` stops the event reaching the next NODE, never
 * a sibling listener on the node it was called from, so one Escape closed two
 * dialogs. This host was half of the reported failure — a ⋯ → Delete preview
 * still in flight while the reader opened a ⋯ → "Copy link" prompt, this
 * dialog landing on top, and Escape dismissing the prompt underneath along
 * with it. `overlayInert.ts`'s `openOverlay()` settles it by stack position
 * now; see `ConfirmDialogHost.tsx`'s own docblock for the rest, including why
 * `stopImmediatePropagation()` alone would have closed the wrong dialog
 * rather than one too many.
 */

import { usePage } from '@inertiajs/react';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { DeleteTaskDialog } from '@piju/ui/components/app/task/TaskDialogs';

import { t, tChoice } from '../t';
import {
  answerDelete,
  readPendingDeleteFacts,
  subscribeDelete,
  type DeleteAnswer,
  type DeleteDialogFacts,
} from './deleteDialogStore';
import { OVERLAY_ATTR, openOverlay, releaseInert, sweepInert } from './overlayInert';

/** See this file's own top docblock. */
const LAYER = 1240;

/** One dialog at a time (`deleteDialogStore.ts`'s own rule), so a fixed id is safe. */
const TITLE_ID = 'piju-delete-title';

const TEST_ID = 'piju-delete';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

function usePendingDeleteFacts(): DeleteDialogFacts | null {
  return useSyncExternalStore(subscribeDelete, readPendingDeleteFacts, readPendingDeleteFacts);
}

export function DeleteDialogHost(): React.ReactElement | null {
  const facts = usePendingDeleteFacts();
  const isOpen = facts !== null;

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);

  /**
   * Answer the open question. `answerDelete` is the whole guard — see
   * `deleteDialogStore.ts`'s own docblock.
   */
  const respond = useCallback((answer: DeleteAnswer): void => {
    answerDelete(answer);
  }, []);

  // ⚠️ DISMISSAL (✕, BACKDROP, ESCAPE) RESOLVES `null` — NEVER `'delete'`.
  const onCancel = useCallback(() => respond(null), [respond]);
  const onKeepAct = useCallback(() => respond('promote'), [respond]);
  const onConfirmAct = useCallback(() => respond('delete'), [respond]);

  /**
   * The opener, captured before anything below moves focus —
   * `ConfirmDialogHost.tsx`'s own "declared first" rule.
   */
  useEffect(() => {
    if (!isOpen) return;

    openerRef.current = document.activeElement;
  }, [isOpen]);

  /**
   * A pending question does not survive an Inertia navigation — resolved
   * `null` (a question the reader never answered is neither answer), the
   * same shape `ConfirmDialogHost.tsx`'s own effect and `TaskPanelHost.tsx`
   * both use: `usePage()`'s own reactivity is the navigation signal, and a
   * LAYOUT effect's cleanup (never a passive one's) is what fires before the
   * arriving page's own layout effects run.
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
   * Focus in, and Tab kept inside the box. Escape is its own effect, below.
   *
   * ⚠️ WHICH BUTTON TAKES FOCUS DEPENDS ON `facts.asked` — see this file's
   * own top docblock. Queried by the `data-testid` `DeleteTaskDialog` stamps
   * on each button; Tier A holds no ref a Tier B host could read.
   */
  useEffect(() => {
    if (!isOpen || facts === null) return;

    const overlay = overlayRef.current;
    const targetTestId = facts.asked === 0 ? `${TEST_ID}-go` : `${TEST_ID}-keep`;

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
  }, [isOpen, facts]);

  /**
   * Escape — this question's place at the top of the overlay stack, for as
   * long as it is open. `openOverlay()` binds the `window`-capture listener,
   * answers only while this host holds the top of that stack, and stops the
   * keystroke where it stands; the release it returns is this effect's
   * cleanup, so a host unmounted with the question still up gives the stack
   * back as well. See this file's own top docblock.
   */
  useEffect(() => {
    if (!isOpen) return;

    // The root, so `closeOverlayAround()` can reach this dialog from outside
    // React — see `overlayInert.ts`.
    return openOverlay(onCancel, backdropRef.current);
  }, [isOpen, onCancel]);

  /**
   * Everything outside the dialog is `inert` while it is up —
   * `ConfirmDialogHost.tsx`'s own effect. This host's own root wears
   * `OVERLAY_ATTR`, so any OTHER sweep that happens to run while this dialog
   * is open spares it too.
   */
  useEffect(() => {
    if (!isOpen) return;

    inertedRef.current = sweepInert(backdropRef.current);

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];
    };
  }, [isOpen]);

  /**
   * Focus back where the reader left it — declared AFTER the `inert` effect
   * above, for the same reason `ConfirmDialogHost.tsx`'s own docblock states:
   * React runs cleanups in declaration order, and an element inside an
   * `inert` subtree is not focusable, so the reverse order would be a silent
   * no-op.
   */
  useEffect(() => {
    if (!isOpen) return;

    return () => {
      if (openerRef.current instanceof HTMLElement) {
        openerRef.current.focus();
      }
    };
  }, [isOpen]);

  if (facts === null) return null;

  const hasChoice = facts.asked > 0;
  // ⚠️ NO `facts.known &&` HERE — adversarial review finding 3, resolved by
  // removing the dead conjunct rather than keeping it. `UNKNOWN_FACTS`
  // (`deleteDialogStore.ts`) is the only source of `known: false`, and it
  // hard-codes `kept: 0` there — so `facts.kept > 0` alone already agrees
  // with `facts.known && facts.kept > 0` on every value `facts` can actually
  // hold. See `deleteDialogStore.ts`'s own `fallback()` docblock for the
  // identical resolution of the identical guard.
  const keptNote = facts.kept > 0 ? tChoice('delete_kept_note', facts.kept) : undefined;
  const hint = facts.known ? undefined : t('delete_failed');

  // ⚠️ ADVERSARIAL REVIEW FINDING 4 — THIS ORDER IS NOW ASSERTED, not only
  // stated. Blade's own DOM order: the keep answer's cost first, then the
  // delete answer's (`task-dialogs.blade.php`'s own `#tasks-delete-cost-keep`
  // before `#tasks-delete-cost-go`). `DeleteDialogHost.test.tsx`'s
  // `delete--many-subtasks` case pins the two lines' relative position, not
  // only their presence — swapping the two `.push()` calls below now fails
  // that named test. `subtree` is 0 (and so never pushes a line) whenever
  // the preview is unknown — see `deleteDialogStore.ts`'s own docblock.
  const costs: string[] = [];

  if (hasChoice) costs.push(tChoice('delete_keep_note', facts.asked));
  // ⚠️ NO `facts.known &&` HERE EITHER — the third occurrence of the same
  // dead conjunct the finding names for `keptNote` above and
  // `deleteDialogStore.ts`'s own `fallback()`: `UNKNOWN_FACTS.subtree` is
  // hard-coded `0`, so `facts.subtree > 0` alone already agrees with the
  // guarded form on every reachable value.
  if (facts.subtree > 0) costs.push(tChoice('delete_take_note', facts.subtree));

  // Adversarial review finding 2: `task-dialogs.blade.php:173-175`'s own
  // `<i class="fas fa-trash">`, inside the Delete control — the one
  // destructive control in this dialog, and it had lost its only
  // non-textual signal. `BlockRepeatDialogHost.tsx`'s own `iconNode` is the
  // precedent for building the node here, in the web container, and handing
  // it down to a Tier A `icon` prop that "knows what an icon is on no
  // platform" (`DeleteTaskDialog`'s own docblock, restating `ConfirmDialog.
  // tsx`'s / `TrashRow.tsx`'s rule).
  const deleteIcon = <i className="fas fa-trash" aria-hidden="true" />;

  return createPortal(
    <div
      ref={backdropRef}
      {...{ [OVERLAY_ATTR]: '' }}
      data-testid={`${TEST_ID}-backdrop`}
      // `mousedown`, not `click`, and only when it landed on the backdrop
      // itself — `ConfirmDialogHost.tsx`'s own test: a press that starts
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
          position: 'relative',
          display: 'block',
          width: '100%',
          // ⚠️ 384, WHICH IS `.tasks-delete-dialog`'s OWN `width: 24rem`
          // (`resources/css/app-drawer.css:4572`) AT A 16px ROOT. Round 4a
          // shipped 420 — 36 CSS px wide of the Blade in all eight
          // reference states, measured off `shots/delete--*.png` at
          // deviceScaleFactor 2 (768 device px against React's 840).
          // `PromptDialogHost.tsx` already says `min(384px, 100%)` for the
          // same `width: 24rem` a few rules down the same stylesheet, so
          // this was a miss and not a platform limit.
          maxWidth: 'min(384px, 100%)',
          maxHeight: '100%',
          overflowY: 'auto',
        }}
      >
        {/* See this file's own top docblock on why this is a duplicate of
            `DeleteTaskDialog`'s own visible title rather than a shared id. */}
        <span
          id={TITLE_ID}
          style={{
            position: 'absolute',
            width: 1,
            height: 1,
            padding: 0,
            margin: -1,
            overflow: 'hidden',
            clip: 'rect(0, 0, 0, 0)',
            whiteSpace: 'nowrap',
            border: 0,
          }}
        >
          {t('delete_title')}
        </span>

        {/* ⚠️ THE BLADE'S OWN GLYPH, NOT A `×` CHARACTER — round 4a.
            `task-dialogs.blade.php:136-139` draws `<i class="fas fa-xmark">`
            inside `.tasks-delete-close`, which is `font-size: .9rem`
            (`app-drawer.css:4595-4604`): 14.4px, and Font Awesome's xmark
            fills it, measuring 11×11 CSS px in the reference shots. A
            multiplication sign at 16px in the body font measured 7×7.5 —
            visibly smaller and a good deal lighter than the mark it stood in
            for. The 28×28 hit box stays (it is bigger than the Blade
            button's own, which is no loss); `top`/`right` place the GLYPH's
            centre where the Blade's sits — 30.75px in from the right edge of
            the 384 box and 26.25px down — rather than where the box's does.

            `<i className="fas …" />` here rather than in `DeleteTaskDialog`
            for the reason its `icon` prop exists at all: Tier A knows what an
            icon is on no platform. */}
        <button
          type="button"
          aria-label={t('close')}
          data-testid={`${TEST_ID}-close`}
          onClick={onCancel}
          style={{
            position: 'absolute',
            top: 12,
            right: 16,
            zIndex: 1,
            width: 28,
            height: 28,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 0,
            borderRadius: 6,
            background: 'none',
            color: 'var(--muted)',
            fontSize: '0.9rem',
            lineHeight: 1,
            cursor: 'pointer',
          }}
        >
          <i className="fas fa-xmark" aria-hidden="true" />
        </button>

        <DeleteTaskDialog
          open
          title={t('delete_title')}
          body={t('delete_bin_note')}
          keptNote={keptNote}
          note={hasChoice ? tChoice('delete_question', facts.asked) : undefined}
          costs={costs.length > 0 ? costs : undefined}
          hint={hint}
          confirmLabel={hasChoice ? tChoice('delete_take', facts.asked) : t('delete_go')}
          cancelLabel={t('confirm_cancel')}
          keepLabel={hasChoice ? tChoice('delete_keep', facts.asked) : undefined}
          onKeep={hasChoice ? onKeepAct : undefined}
          icon={deleteIcon}
          onConfirm={onConfirmAct}
          onCancel={onCancel}
          testID={TEST_ID}
        />
      </div>
    </div>,
    document.body
  );
}

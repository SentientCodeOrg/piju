/**
 * The overlay around `PromptDialog` — the portal, the fixed backdrop,
 * `role="dialog"` + `aria-modal`, the focus trap, Escape, the backdrop
 * press, the body scroll lock, the `inert` sweep, and the DOM operations
 * `PromptDialog.tsx` (Tier A) cannot perform itself: focusing and selecting
 * the field on open, refocusing it after an empty submit, and copying a
 * read-only field's value to the clipboard. `ConfirmDialogHost.tsx` is the
 * template for all of the overlay mechanics; this file's own docblock only
 * states where it differs.
 *
 * ⚠️ MOUNTED BY `Shell.tsx`, ONCE, SINCE 2026-09-17 — phase 8 part 2b round
 * 4a, in the same change that deleted `app/prompt-dialog.js` and
 * `@include('app.partials.prompt-dialog')`. The two had to move together:
 * both that module and `promptStore.ts` assign `window.TasksPrompt` bare, so
 * with the include still standing the winner was whichever deferred module
 * the document happened to run last. Until the flip, `promptStore.ts`'s own
 * `listeners.size === 0` fallback answered every ask with the browser's own
 * `prompt()` — which is what `useMineSections.askSectionName()` was actually
 * getting on `/mine` once it had been re-pointed off the global and before
 * this host was on the page. The tests below still render this host
 * explicitly rather than through `Shell`; `Shell.test.tsx` owns the mount
 * itself, and a test that assumed it would be asserting two things at once.
 *
 * ⚠️ LAYER 1240. Below `ConfirmDialogHost.tsx`'s own 1250 (which clears this
 * product's highest layer, `.piju-plan-ai-backdrop`'s 1050 included) and
 * above this product's own ceiling, 1200 — a prompt does not need to paint
 * over a confirm, and nothing in this product raises one from inside the
 * other today, but sitting one layer under it rather than equal keeps that
 * true by construction rather than by which one happens to mount last.
 *
 * ⚠️ THE INITIAL-FOCUS TARGET IS ALWAYS THE FIELD, NEVER A BUTTON — unlike
 * `ConfirmDialogHost.tsx`'s own point 10 (danger picks Cancel, otherwise
 * Confirm). `prompt-dialog.js`'s own `focusField()` runs for every ask,
 * `readonly` included (the "Copy this link" screenshot shows the value
 * selected, not merely focused) — see `PromptDialog.test.tsx` point 4.
 *
 * ⚠️ AN IMPERATIVE `.focus()` THEN `.select()`, QUERIED BY THE FIELD'S OWN
 * `testID` — NOT `@piju/ui`'s `selectTextOnFocus`. That prop selects on
 * EVERY focus event the field ever receives (a reader tabbing back into it
 * later, not only the open), and react-native-web's own implementation
 * defers the select by one tick "for Safari" (`exports/TextInput/index.js`'s
 * `handleFocus`), which would make this host's own open-focus assertions
 * dependent on a timer flushing in test. The imperative pair below runs
 * synchronously inside the SAME effect `ConfirmDialogHost.tsx`'s own point 10
 * uses to focus a button, so it is provably done by the time this effect's
 * work is; `PromptDialog.test.tsx`'s own "opens on the value, focused and
 * selected" is measured the same way the vanilla's `field.select()` test
 * pins the SAME behaviour on the actual `HTMLInputElement`.
 *
 * ⚠️ `onCopy` RESOLVES WITH `pending.value`, THE ASK'S OWN VALUE — NOT A
 * VALUE READ BACK OFF THE DOM. `prompt-dialog.js`'s own `onSubmit` does
 * `copy(field); choose(field.value);` — and `field.value` there can never
 * differ from `settings.value`, because the field is read-only and nothing
 * ever writes to it. This host takes the same value from the store instead
 * of querying the DOM a second time: the honest reading of "copies rather
 * than reads back" (`PromptDialog.tsx`'s own point 7) is that the resolved
 * answer comes from the ASK, not from re-inspecting a box that was only ever
 * shown a value it did not create.
 *
 * ⚠️ ESCAPE BELONGS TO THE TOP OF THE OVERLAY STACK, WHICH IS OFTEN NOT THIS
 * DIALOG — AND THIS IS THE DIALOG THE DEFECT WAS FOUND THROUGH. The listener
 * is still bound on `window`, in capture, for the reason
 * `ConfirmDialogHost.tsx`'s own docblock gives: that is what keeps every
 * `document`-capture Escape listener in the product from pre-empting it. It
 * settles nothing against the chrome's four other dialog hosts, though, which
 * are bound on that same `window` — `stopPropagation()` stops the next NODE
 * on the path, never a sibling listener on the node it was called from. Live:
 * ⋯ → Delete starts `deleteDialogStore.ts`'s preview fetch with nothing on
 * screen yet; the reader opens another row's ⋯ → "Copy link" and this ask
 * opens; the preview lands and the delete dialog opens on top; one Escape
 * closed both, and the ask this host was still waiting on was answered `null`
 * by a keystroke aimed at something else. `overlayInert.ts`'s `openOverlay()`
 * decides it now, by stack position rather than by target — and see that
 * file's docblock for why `stopImmediatePropagation()` on its own would have
 * been the wrong fix, not merely an insufficient one.
 */

import { usePage } from '@inertiajs/react';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { PromptDialog } from '../../ui/app/PromptDialog';

import { t } from '../t';
import {
  answerPrompt,
  readPendingPrompt,
  readPromptAnswered,
  subscribePrompt,
  type PromptDialogOptions,
} from './promptStore';
import { OVERLAY_ATTR, openOverlay, releaseInert, sweepInert } from './overlayInert';

/** See this file's own top docblock. */
const LAYER = 1240;

/** One dialog at a time (`promptStore.ts`'s own rule), so a fixed id is safe. */
const TITLE_ID = 'piju-prompt-title';

const TEST_ID = 'piju-prompt';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

/** `prompt-dialog.js`'s own `lines()` — restated, the same as `ConfirmDialogHost.tsx`'s. */
function lines(value: string | string[] | undefined): string[] {
  if (!value) return [];

  return (Array.isArray(value) ? value : [value]).filter(
    (line): line is string => typeof line === 'string' && line !== ''
  );
}

function usePendingPrompt(): PromptDialogOptions | null {
  return useSyncExternalStore(subscribePrompt, readPendingPrompt, readPendingPrompt);
}

/** See `confirmStore.ts`'s own docblock on why this reads the store instead of a local `useState`. */
function usePromptBusy(): boolean {
  return useSyncExternalStore(subscribePrompt, readPromptAnswered, readPromptAnswered);
}

export function PromptDialogHost(): React.ReactElement | null {
  const pending = usePendingPrompt();
  const isOpen = pending !== null;
  const busy = usePromptBusy();

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);

  const field = useCallback((): HTMLInputElement | null => {
    return overlayRef.current?.querySelector<HTMLInputElement>(`[data-testid="${TEST_ID}-field"]`) ?? null;
  }, []);

  const onCancel = useCallback(() => {
    answerPrompt(null);
  }, []);

  const onSubmit = useCallback((value: string, choice: string | null) => {
    answerPrompt(choice === null ? value : { text: value, choice });
  }, []);

  /**
   * Point 3 — an empty submit refocuses the field; it does not answer.
   *
   * ⚠️ AND THE Enter PATH USED TO UNDO THIS ONE TICK LATER. This `.focus()`
   * is synchronous, but react-native-web's `TextInput` scheduled a
   * `setTimeout(… blur(), 0)` after every Enter on a single-line field, so
   * the reader was left on `<body>` with the whole page outside the backdrop
   * `inert` — no focus ring anywhere to say where they were. The Go button
   * never had the problem, which is exactly why the two tests that covered
   * this each missed it. `PromptDialog.tsx`'s own `onFieldKeyDown` is where
   * that blur is now prevented; this callback is unchanged and was never
   * wrong.
   */
  const onEmpty = useCallback(() => {
    field()?.focus();
  }, [field]);

  /** Point 7 — see this file's own top docblock. */
  const onCopy = useCallback(() => {
    const node = field();

    try {
      node?.select();
      document.execCommand?.('copy');
    } catch {
      // Nothing to say: the value is on screen and selected either way.
    }

    answerPrompt(readPendingPrompt()?.value ?? '');
  }, [field]);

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
   * `null` (a question the reader never answered is not an answer), the
   * same signal `ConfirmDialogHost.tsx` reads for its own boolean. See that
   * file's own docblock for why `usePage()`'s reactivity and a layout
   * effect's cleanup, rather than `router.on('navigate')` or a passive
   * effect, are both load-bearing here — this host follows the identical
   * shape for the identical reason.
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
   * Focus the field, select it, and keep Tab inside the box — see this
   * file's own top docblock on why the field rather than a button, and why
   * an imperative pair rather than `selectTextOnFocus`.
   */
  useEffect(() => {
    if (!isOpen) return;

    const overlay = overlayRef.current;
    const target = field();

    target?.focus();
    target?.select();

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
    // `pending` (not merely `isOpen`) so a FRESH ask re-runs this even though
    // the host never observably closes between two askPrompt calls in the
    // impossible case of the store somehow keeping `isOpen` true across them
    // — kept for symmetry with `ConfirmDialogHost.tsx`'s own dependency list,
    // which names `pending` for its focus-target choice; here it costs
    // nothing extra since a real second ask always passes through `isOpen
    // false` first (one question at a time).
  }, [isOpen, pending, field]);

  /**
   * The other half of the Blade's `<label for="tasks-prompt-input">`: a press
   * on the field's own name puts the caret in the field.
   *
   * ⚠️ IT IS HERE BECAUSE IT CANNOT BE IN THE BOX. `PromptDialog.tsx` names
   * the field with `accessibilityLabel` (react-native-web's `aria-label`),
   * which restores everything `for=` said to a screen reader — but `for=`
   * also *moves focus on a click*, and there is no `<label>` in React Native
   * and no real focus to move from Tier A. Making the visible name a
   * `Pressable` instead would announce the dialog's own field label as a
   * button, which is a worse answer than this listener. Found by reading the
   * deleted partial rather than by a test: nothing in either suite pressed
   * the label.
   *
   * ⚠️ AND IT MUST NOT STEAL A PRESS FROM THE FIELD ITSELF, which is why it
   * is bound on the label node and not on the dialog.
   */
  useEffect(() => {
    if (!isOpen) return;

    const label = overlayRef.current?.querySelector<HTMLElement>(`[data-testid="${TEST_ID}-label"]`) ?? null;

    if (label === null) return;

    function onLabelPress(): void {
      field()?.focus();
    }

    label.addEventListener('click', onLabelPress);

    return () => label.removeEventListener('click', onLabelPress);
  }, [isOpen, pending, field]);

  /**
   * Escape — this ask's place at the top of the overlay stack, for as long as
   * it is open. `openOverlay()` binds the `window`-capture listener, answers
   * only while this host is the top of that stack, and stops the keystroke
   * where it stands; its return value is the release, and it is this effect's
   * cleanup so that an unmount with an ask still open gives the stack back
   * too. See `ConfirmDialogHost.tsx`'s own top docblock and
   * `overlayInert.ts`'s for the whole account.
   */
  useEffect(() => {
    if (!isOpen) return;

    // The root, so `closeOverlayAround()` can reach this dialog from outside
    // React — see `overlayInert.ts`.
    return openOverlay(onCancel, backdropRef.current);
  }, [isOpen, onCancel]);

  /**
   * Everything outside the dialog is `inert` while it is up —
   * `ConfirmDialogHost.tsx`'s own effect, wearing `OVERLAY_ATTR` (this is
   * exactly the "ninth case" `overlayInert.ts`'s own docblock names) rather
   * than a bespoke `data-piju-*` attribute of its own.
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
   * Focus back where the reader left it — declared AFTER the inert effect
   * above, for `ConfirmDialogHost.tsx`'s own reason: React runs cleanups in
   * declaration order, so the `inert` release has already run by the time
   * this cleanup calls `.focus()`. An element inside an `inert` subtree is
   * not focusable, so the reverse order would be a silent no-op.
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
          display: 'block',
          width: '100%',
          maxWidth: 'min(384px, 100%)',
          maxHeight: '100%',
          overflowY: 'auto',
          background: 'var(--surface)',
          borderRadius: 14,
          boxShadow: 'var(--shadow-md)',
        }}
      >
        <PromptDialog
          titleId={TITLE_ID}
          title={pending.title ?? ''}
          body={lines(pending.body)}
          label={pending.label ?? ''}
          value={pending.value ?? ''}
          placeholder={pending.placeholder ?? ''}
          readOnly={!!pending.readonly}
          maxLength={pending.maxlength ?? null}
          choices={pending.choices ?? null}
          // ⚠️ `openOverlay` ITSELF, NOT A LAMBDA AROUND IT. Its signature IS
          // this prop's — `(close) => release` — and it is an effect
          // dependency inside `Select`, so a wrapper built per render would
          // release and re-register the list on every render. A module
          // function has one identity for the life of the page.
          onChoiceListOpen={openOverlay}
          confirmLabel={pending.confirm || t('prompt_go')}
          cancelLabel={pending.cancel || t('confirm_cancel')}
          icon={iconNode}
          closeLabel={t('close')}
          onSubmit={onSubmit}
          onEmpty={onEmpty}
          onCopy={onCopy}
          onCancel={onCancel}
          busy={busy}
          testID={TEST_ID}
        />
      </div>
    </div>,
    document.body
  );
}

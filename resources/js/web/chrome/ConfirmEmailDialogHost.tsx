/**
 * The overlay around `ConfirmEmailDialogView` — the portal, the backdrop, the
 * focus trap, ESC and backdrop click, the body scroll lock — and the two
 * writes behind its buttons.
 *
 * ⚠️ TIER B, FOR THE REASON `settings/Host.tsx` GIVES: `position:'fixed'` is a
 * hard refusal in `@piju/ui`'s `StyleSheet.create`, so the box a modal IS
 * cannot be drawn in Tier A. The tree inside it is
 * `resources/js/ui/auth/ConfirmEmailDialogView.tsx`, props and callbacks only.
 *
 * ⚠️ TWO PORTAL TARGETS, ONE PER HOST — again `settings/Host.tsx`'s own shape.
 * `#piju-confirm-email-root` is the div `app/partials/confirm-email-banner.blade.php`
 * renders beside the strip; `document.body` is where the Inertia host mounts
 * this instead, because `Shell.tsx` renders this component directly inside the
 * tree that is already running.
 *
 * ⚠️ AND EXACTLY ONE `<Appearance>` PER DOCUMENT STILL HOLDS, EVEN WITH TWO
 * ISLANDS ON ONE BLADE PAGE. This provider is rendered only while the dialog
 * is OPEN, and so is the settings dialog's; whichever opens first marks every
 * other child of `<body>` `inert`, the other island's root included, so there
 * is no way to reach the second opener while the first is up. Two roots, at
 * most one provider, which is the duplication `settings/Host.tsx`'s own
 * docblock refuses.
 *
 * ⚠️ THE TRANSPORT IS `web/write.ts`'s `saved()`, NOT `useSettingsForm`. Both
 * speak `AnswersSettingsPanel::settingsSaved()`'s envelope, and the hook is
 * the richer of the two — but it keys a DRAFT on its `tab` and seeds its
 * values from it, and this surface's one field is uncontrolled with the
 * server's own address as its `defaultValue`. A draft would show one address
 * and post another. `saved()` is the same envelope with no state of its own.
 *
 * ⚠️ A `null` DIALOG IN AN ANSWER MEANS THE ACCOUNT PROVED ITSELF WHILE THIS
 * WAS OPEN — another tab, or a link opened on a phone — and there is nothing
 * left for this surface to do. It settles: the message stays, both actions
 * and the whole change block go, and closing reloads the page, because the
 * BANNER underneath is server-rendered and would otherwise still be asking for
 * something that has already happened.
 */

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { ConfirmEmailDialogView } from '@piju/ui/components/auth/ConfirmEmailDialogView';

import { Appearance } from '../appearance';
import { saved } from '../write';

import { closeConfirmEmail, readConfirmEmailOpen, subscribeConfirmEmail } from './confirmEmailStore';
import { OVERLAY_ATTR, releaseInert, sweepInert } from './overlayInert';
import type { ChromeConfirmEmailDialog } from './types';

export interface ConfirmEmailDialogHostProps {
  dialog: ChromeConfirmEmailDialog | null;
  host: 'blade' | 'inertia';
}

const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

/** The host's own subscription — `confirmEmailStore.ts` holds the state. */
function useConfirmEmailOpen(): boolean {
  return useSyncExternalStore(subscribeConfirmEmail, readConfirmEmailOpen, readConfirmEmailOpen);
}

export function ConfirmEmailDialogHost(props: ConfirmEmailDialogHostProps): React.ReactElement | null {
  const isOpen = useConfirmEmailOpen();

  const [dialog, setDialog] = useState<ChromeConfirmEmailDialog | null>(props.dialog);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [settled, setSettled] = useState(false);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);

  /**
   * ⚠️ THE SERVER'S BLOB SEEDS THIS SURFACE ONLY WHILE IT IS SHUT. `Shell.tsx`
   * is kept mounted across every visit Inertia handles itself, so
   * `props.dialog` changes identity under this component whenever the reader
   * navigates — and a history visit (Alt+←, a trackpad swipe, mouse button 4;
   * none of which `inert` or the scroll lock can reach) restores a snapshot
   * from BEFORE a write this dialog just made, with no server round trip. Left
   * unguarded that reverted the body sentence and, because the field is keyed
   * on the address, remounted the box to the address the reader had just
   * corrected away from — beside a `message` still reporting the correction.
   *
   * `isOpen` is the guard rather than `settled`: while the dialog is open the
   * only authority on what it says is the answer to its own last write.
   */
  useEffect(() => {
    if (isOpen || settled) return;

    setDialog(props.dialog);
  }, [props.dialog, isOpen, settled]);

  /**
   * ⚠️ THE STORE AND THE SURFACE MUST AGREE, AND ONLY ONE OF THEM CAN NOTICE
   * A `null` DIALOG. `props.dialog` is nullable and the re-seed above can
   * write that null into state; the render then bails — but every teardown
   * effect below is keyed on `isOpen`, which is still true, so the body scroll
   * lock and the whole-document `inert` sweep would never be released. No
   * dialog on screen and nothing on the page clickable, focusable or
   * scrollable, recoverable only by reloading. Closing the store instead flips
   * `isOpen`, and the cleanups run.
   */
  useEffect(() => {
    if (isOpen && dialog === null) closeConfirmEmail();
  }, [isOpen, dialog]);

  /** Body scroll lock and the opener's focus, for the life of the open dialog. */
  useEffect(() => {
    if (!isOpen) return;

    openerRef.current = document.activeElement;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  /**
   * ⚠️ WHAT THE LAST WRITE ANSWERED DIES WITH THE OPEN DIALOG. None of these
   * five is reset anywhere else — the component stays mounted and only returns
   * `null` — so without this the SECOND open replayed the first one's answer
   * before any request had been made: "Too many attempts. Try again in 3571
   * seconds." in brick, and the stale red field error under a box the reader
   * had not touched. The worst of it was `settled`, which made every later
   * open draw a dead panel with no resend and no change block at all.
   *
   * In the cleanup rather than on open, so nothing flashes for a frame on the
   * way in.
   */
  useEffect(() => {
    if (!isOpen) return;

    return () => {
      setMessage(null);
      setFailed(false);
      setError(undefined);
      setBusy(false);
      setSettled(false);
    };
  }, [isOpen]);

  /**
   * What an answer says this surface has become. `null` is the account proving
   * itself while the dialog was open — there is nothing left to ask for, so it
   * settles; `undefined` is an answer that carried no blob at all and changes
   * nothing.
   */
  const absorb = useCallback((next: unknown): void => {
    if (next === undefined) return;

    if (next === null) {
      setSettled(true);

      return;
    }

    setDialog(next as ChromeConfirmEmailDialog);
  }, []);

  const close = useCallback((): void => {
    // The banner under this dialog is server-rendered and still asking — see
    // the file's own docblock on why a settled surface reloads on the way out.
    if (settled) {
      window.location.reload();

      return;
    }

    closeConfirmEmail();
  }, [settled]);

  /**
   * ESC, Tab cycling inside the box, and the initial focus into it.
   *
   * ⚠️ ESC GOES THROUGH `close`, NOT STRAIGHT TO THE STORE. It is the exit
   * readers use most, and calling `closeConfirmEmail()` by hand skipped the
   * settled-state reload the other two exits perform — leaving the
   * server-rendered strip across the top of the page still asking an account
   * that had just been confirmed.
   *
   * ⚠️ AND THE BOX ITSELF TAKES FOCUS, NOT ITS FIRST FOCUSABLE CHILD. In DOM
   * order that child is the CLOSE button (the actions row is drawn above the
   * change block), so the dialog opened with focus on its own dismiss control
   * and Enter shut the thing the reader had just opened. `tabIndex={-1}` on
   * the overlay makes it a focus target without entering the tab ring; from
   * there Tab reaches Close, the resend, then the field, in the order they are
   * drawn, and Enter does nothing at all.
   */
  useEffect(() => {
    if (!isOpen) return;

    const overlay = overlayRef.current;

    overlay?.focus();

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        close();

        return;
      }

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
  }, [isOpen, close]);

  /**
   * Everything outside the portal marked `inert` while open, released on
   * close — `settings/Host.tsx`'s own effect, including its exceptions: a
   * UIkit modal draws ABOVE this one rather than under it (`layouts/admin
   * .blade.php` emits every one of them as a direct child of `<body>`), and
   * so does `ConfirmDialogHost.tsx`'s own confirm (Phase 8) — this surface
   * raises none today, but the same `<body>`-level `inert` sweep would make
   * one unanswerable if it ever did, the exact defect the other three of
   * these four carve-outs exist to avoid — and the element the portal itself
   * lands in is the one to spare.
   */
  useEffect(() => {
    if (!isOpen) return;

    const keep = props.host === 'blade' ? document.getElementById('piju-confirm-email-root') : backdropRef.current;

    inertedRef.current = sweepInert(keep);

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];

      // After the release, never before it: an element inside an `inert`
      // subtree is not focusable, and `settings/Host.tsx`'s own ⚠️ records
      // that ordering being wrong once already.
      if (openerRef.current instanceof HTMLElement) {
        openerRef.current.focus();
      }
    };
  }, [isOpen, props.host]);

  /**
   * ⚠️ `onField` IS WHICH BUTTON ASKED, AND IT IS NOT COSMETIC. BOTH actions
   * refuse with a `ValidationException` keyed `email` — the address field's
   * own rules, but ALSO both throttles, because that is the key
   * `EmailConfirmationController::throttle()` has always used. So a refused
   * RESEND arrived as an error on a box the reader never touched: "Too many
   * attempts" drawn under the address field, with nothing at all beside the
   * button that was actually pressed (found in browser QA). Only the address
   * write may write to the field.
   */
  const run = useCallback(
    async (action: string, body: Record<string, unknown>, fallback: string, onField: boolean): Promise<void> => {
      setBusy(true);
      setError(undefined);

      const result = await saved(action, body);

      setBusy(false);

      if (result.kind === 'refused') {
        const first = result.errors.email;
        const sentence = Array.isArray(first) && typeof first[0] === 'string' ? first[0] : undefined;

        const onTheField = onField ? sentence : undefined;

        setError(onTheField);

        // ⚠️ NOT BOTH, AND THAT IS NOT A TIDINESS CHOICE. `saved()`'s refusal
        // ladder falls back from `payload.error` to the FIRST message in
        // `payload.errors` — so for a 422 with nothing but field errors on it
        // (which is every 422 this surface can raise: one field, one rule)
        // `result.error` IS the field's own sentence. Setting both drew it
        // twice, once over the buttons and once under the box it is about.
        setMessage(onTheField === undefined ? (result.error ?? sentence ?? fallback) : null);
        setFailed(true);

        // ⚠️ A REFUSAL MOVES WHAT THIS SURFACE DRAWS TOO, so the blob is read
        // off both answers, not only the good one. `answering()` carries it on
        // the 422 for the case that made this necessary: the way-back branch
        // cancels a pending change and can still be refused by the limiter
        // afterwards, and the dialog was left naming a link that no longer
        // existed. A refusal that carries none — an older deploy, a proxy that
        // ate the body — leaves what is on screen alone.
        absorb(result.body.dialog);

        return;
      }

      setMessage(result.message);
      setFailed(false);

      absorb(result.body.dialog);
    },
    [absorb]
  );

  if (!isOpen || dialog === null) return null;

  const target = props.host === 'blade' ? document.getElementById('piju-confirm-email-root') : document.body;

  // A Blade page with no root div is a broken deploy, not a state to render
  // around — but this component still must not throw over it.
  if (target === null) return null;

  const overlay = (
    <div
      className="piju-confirm-backdrop"
      ref={backdropRef}
      // See `settings/Host.tsx` on why the mark is a fence and not only an
      // `inert` exemption.
      {...{ [OVERLAY_ATTR]: '' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="piju-confirm-overlay"
        role="dialog"
        aria-modal="true"
        aria-label={dialog.title}
        tabIndex={-1}
        ref={overlayRef}
      >
        <ConfirmEmailDialogView
          title={dialog.title}
          body={dialog.body}
          email={dialog.email}
          resendLabel={dialog.resendLabel}
          changeLead={dialog.changeLead}
          emailLabel={dialog.emailLabel}
          sendLabel={dialog.sendLabel}
          closeLabel={dialog.closeLabel}
          message={message}
          messageFailed={failed}
          error={error}
          busy={busy}
          settled={settled}
          onResend={() => void run(dialog.resendAction, {}, dialog.failed, false)}
          onSend={(email) => void run(dialog.sendAction, { email }, dialog.failed, true)}
          onClose={close}
          testID="confirm-email-dialog"
        />
      </div>
    </div>
  );

  return createPortal(props.host === 'blade' ? <Appearance>{overlay}</Appearance> : overlay, target);
}

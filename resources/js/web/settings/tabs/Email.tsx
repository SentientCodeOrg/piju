/**
 * Account › Email — the form container: the smallest of the nine tabs, per
 * dev-docs/2026-09-05-react-settings-dialog.md batch 6: a copy button, one
 * confirm-guarded write and one auto-saving switch, no text field at all.
 * See `Goals.tsx`'s own docblock for the shape every tab's container shares.
 *
 * ⚠️ `props` ARRIVES `unknown` (`./index.ts`'s own `SettingsTabContainerProps`),
 * narrowed here with a typed cast against the shape
 * `MailSettingsController::show()` builds, shared by the JSON branch (the
 * dialog's own fetch) and the Inertia branch (the full page) through
 * `settingsTab()`'s one `$props` array — the same cast `Goals.tsx`/
 * `Focus.tsx` use, safe for the reason their own docblocks do not restate:
 * `SettingsDialog.tsx` (step 0) only ever mounts this component once its
 * fetch has landed and `state` has turned `'ready'`, and the full page's own
 * controller never answers with anything but the real shape either.
 *
 * ⚠️ TWO WRITES, TWO FORMS. "Re-issue" and the switch are unrelated acts on
 * unrelated fields — `MailSettingsController`'s own docblock states it for
 * the server side (`:19-25`, no shared `,edit` gate either) — so this holds
 * two independent `useSettingsForm` calls rather than one form covering both
 * actions, the way `Goals.tsx` keeps its reset separate from its save.
 *
 * ⚠️ THE SWITCH POSTS THE INSTANT IT FLIPS; THERE IS NO SAVE BUTTON. Setting
 * `values.enabled` and submitting in the same handler would post the STALE
 * value — `submit()` closes over the `values` `useSettingsForm` held at the
 * last render, and `setData`'s update has not committed yet when the very
 * next line runs. The effect below fires once `values.enabled` has actually
 * changed (skipping the mount it runs on for free), so by the time it runs
 * `submit()` is already the closure bound to the new value.
 *
 * ⚠️ THE CLIPBOARD IS WRITTEN HERE, NEVER IN TIER A — `SecretLine`'s own
 * docblock. `navigator.clipboard` is tried first; a browser that refuses it
 * (no permission, no secure context) falls back to a hidden, unfocusable
 * `<textarea>` and `execCommand('copy')`, the same fallback path
 * `calendar-feeds.js` used to lean on UIkit for. A failed copy is left
 * silent rather than drawn as a toast — this tab has no `js`-group toast
 * surface of its own, and `SecretLine`'s own label swap is already the only
 * confirmation the vanilla gave beyond one.
 *
 * ⚠️ `highlight` READS `useSettingsOpen().anchor` DIRECTLY, UNGATED BY THE
 * TAB KEY — `Profile.tsx`'s own precedent: this container is only ever
 * mounted while its own tab (`account-email`) is the dialog's open one (or
 * not mounted through the dialog at all, on the full page), so `open.tab`
 * cannot name a different tab while this tree exists. `Dialog.tsx` (step 0)
 * does not thread a search hit's anchor into the fetched JSON — only `tab`
 * and `query` reach the server — so this reads the client-side open store
 * instead of a server prop.
 */

import React, { useEffect, useRef, useState } from 'react';

import { EmailView, type EmailLabels } from '@piju/ui/components/settings/EmailView';
import { useSettingsOpen } from '../open';
import { useSettingsForm } from '../useSettingsForm';
import type { SettingsTabContainerProps } from './index';

/** The tab key — also the enabled-toggle's draft key prefix. */
export const TAB = 'account-email';

/** What `MailSettingsController::show()` answers with, JSON branch and page alike. */
export interface EmailTabProps {
  mailConfigured: boolean;
  mailAddress: string;
  mailEnabled: boolean;
  labels: EmailLabels;
}

const COPIED_RESET_MS = 2000;

/** `navigator.clipboard`, or a hidden-textarea fallback — see the file's own docblock. */
function copyToClipboard(value: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText !== undefined) {
    return navigator.clipboard.writeText(value);
  }

  return new Promise((resolve, reject) => {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);

      if (ok) resolve();
      else reject(new Error('the copy command was refused'));
    } catch (error) {
      reject(error as Error);
    }
  });
}

export default function Email({ props, onAnswer }: SettingsTabContainerProps): React.ReactElement {
  const p = props as EmailTabProps;
  const open = useSettingsOpen();

  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [confirmingRegenerate, setConfirmingRegenerate] = useState(false);

  const regenerateForm = useSettingsForm<Record<string, never>>({
    tab: `${TAB}-regenerate`,
    initial: {},
    action: '/account/email/regenerate',
    onAnswer,
  });

  const enabledForm = useSettingsForm<{ enabled: boolean }>({
    tab: `${TAB}-enabled`,
    initial: { enabled: p.mailEnabled },
    action: '/account/email/enabled',
    onAnswer,
  });

  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;

      return;
    }

    // See the file's own docblock: `values.enabled` has already committed by
    // the time this runs, which is what makes posting it here safe.
    void enabledForm.submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabledForm.values.enabled]);

  useEffect(
    () => () => {
      if (copyTimer.current !== null) clearTimeout(copyTimer.current);
    },
    []
  );

  const onCopy = (): void => {
    copyToClipboard(p.mailAddress)
      .then(() => {
        setCopied(true);

        if (copyTimer.current !== null) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => setCopied(false), COPIED_RESET_MS);
      })
      .catch(() => undefined);
  };

  return (
    <EmailView
      mailConfigured={p.mailConfigured}
      mailAddress={p.mailAddress}
      mailEnabled={enabledForm.values.enabled}
      labels={p.labels}
      highlight={open.anchor}
      copied={copied}
      onCopy={onCopy}
      confirmingRegenerate={confirmingRegenerate}
      onRegenerateRequest={() => setConfirmingRegenerate(true)}
      onRegenerateConfirm={() => {
        setConfirmingRegenerate(false);
        void regenerateForm.submit();
      }}
      onRegenerateCancel={() => setConfirmingRegenerate(false)}
      regenerating={regenerateForm.processing}
      onEnabledChange={(next) => enabledForm.setData('enabled', next)}
      savingEnabled={enabledForm.processing}
      enabledError={enabledForm.errors.enabled}
    />
  );
}

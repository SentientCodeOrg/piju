/**
 * System › Mailbox: the product's one email-to-task mailbox, and what the
 * poller has found in it.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. Everything between the app bar
 * and the page edge is `../../../ui/system/MailboxView`, a Tier A component
 * that takes props and callbacks and knows nothing below. See
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §18 and `Trash.tsx` for the
 * container/view rule this file follows.
 *
 * ⚠️ THE FORM'S DRAFT STATE LIVES HERE, THROUGH INERTIA'S `useForm`. The
 * view knows nothing about Inertia; it gets `values`, `errors`, `onChange`
 * and `onSave`. `errors` is the bag `useForm` reads off the `errors` prop
 * Inertia shares after `MailboxSettingsRequest` fails and redirects back —
 * see `SystemMailboxController::save()` for the redirect this posts to.
 *
 * ⚠️ THE PASSWORD FIELD IS RESET AFTER A SUCCESSFUL SAVE, TWICE OVER. `onSuccess`
 * both clears `imap_password` in the form's own data (so a second save without
 * retyping it does not resend the just-typed secret) and bumps
 * `passwordResetKey`, which `MailboxView` uses to remount that one `Field` —
 * see its own docblock for why clearing the data alone is not enough:
 * `Field` is uncontrolled, so a prop change with no remount leaves whatever
 * was typed sitting in the input's own DOM node.
 */

import { useForm } from '@inertiajs/react';
import React, { useState } from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { useFlash } from '../../system/useFlash';
import type { SystemScreenProps } from '../../system/types';
import {
  MailboxView,
  type MailboxFacts,
  type MailboxFormValues,
  type MailboxLabels,
  type MailboxSourceOption,
  type PollState,
} from '@piju/ui/components/system/MailboxView';

interface Props extends SystemScreenProps {
  mailbox: MailboxFacts;
  pollState: PollState | null;
  encryptions: string[];
  sources: MailboxSourceOption[];
  // ⚠️ `dateline` IS NOT ON `MailboxLabels` — that type is the view's own
  // contract and the view never draws the masthead. It is the one fixed
  // sentence this screen needs that the view has no use for, so it stays a
  // container-only field on top of the labels the view does consume.
  labels: MailboxLabels & { dateline: string };
}

export default function Mailbox({
  title,
  url,
  flash,
  mailbox,
  pollState,
  encryptions,
  sources,
  labels,
}: Props): React.ReactElement {
  useChrome(url, title, ['system', 'system-mailbox']);
  useFlash(flash);

  const form = useForm<MailboxFormValues>({
    address: mailbox.address,
    source: mailbox.source,
    imap_host: mailbox.imap_host,
    imap_port: String(mailbox.imap_port),
    imap_encryption: mailbox.imap_encryption,
    imap_username: mailbox.imap_username,
    imap_password: '',
    imap_folder: mailbox.imap_folder,
  });

  const [passwordResetKey, setPasswordResetKey] = useState(0);

  const onChange = (field: keyof MailboxFormValues, value: string): void => {
    form.setData(field, value);
  };

  const onSave = (): void => {
    form.post('/system/mailbox', {
      preserveScroll: true,
      onSuccess: () => {
        form.setData('imap_password', '');
        setPasswordResetKey((key) => key + 1);
      },
    });
  };

  return (
    <>
      <AppBarPage title={title} chips={<span>{labels.dateline}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <MailboxView
          mailbox={mailbox}
          pollState={pollState}
          encryptions={encryptions}
          sources={sources}
          labels={labels}
          values={form.data}
          errors={form.errors}
          onChange={onChange}
          onSave={onSave}
          passwordResetKey={passwordResetKey}
          headingIcon={<i className="fas fa-inbox" aria-hidden="true" />}
          introIcon={<i className="fas fa-building" aria-hidden="true" />}
          stateOnIcon={<i className="fas fa-circle-check" aria-hidden="true" />}
          stateOffIcon={<i className="fas fa-circle-minus" aria-hidden="true" />}
          resendMissingIcon={<i className="fas fa-triangle-exclamation" aria-hidden="true" />}
          saveIcon={<i className="fas fa-check" aria-hidden="true" />}
          pollIcon={<i className="fas fa-satellite-dish" aria-hidden="true" />}
          pollErrorIcon={<i className="fas fa-triangle-exclamation" aria-hidden="true" />}
          pollOkIcon={<i className="fas fa-circle-check" aria-hidden="true" />}
        />
      </div>
    </>
  );
}

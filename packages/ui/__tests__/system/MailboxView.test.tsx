/**
 * `MailboxView`, exercised the way the container actually drives it: props
 * and callbacks in, no transport, no translator.
 *
 * ⚠️ THE PASSWORD-RESET TEST IS THE DESTRUCTIVE PATH AND IS RUN FIRST — see
 * the component's own docblock on why `Field` needs a fresh `key` rather
 * than a new `defaultValue` to visibly clear what was typed. It was run red
 * on purpose against a version of the password `Field` with no `key` prop:
 * the input kept the typed text on screen after the simulated save.
 *
 * ⚠️ THE ESCAPING TEST IS THE OTHER HALF OF `MailSettingsScreenTest::
 * test_a_failing_poll_reports_the_raw_error_for_react_to_escape`. The PHP
 * side proves the raw, unescaped string reaches the prop; this proves React
 * renders it as text rather than as markup.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  MailboxView,
  type MailboxFacts,
  type MailboxFormValues,
  type MailboxLabels,
  type MailboxViewProps,
  type PollState,
} from '../../components/system/MailboxView';

const MAILBOX: MailboxFacts = {
  source: 'imap',
  resend_ready: false,
  address: 'tasks@example.org',
  imap_host: 'imap.example.org',
  imap_port: 993,
  imap_encryption: 'ssl',
  imap_username: '',
  imap_folder: 'INBOX',
  has_password: true,
  configured: true,
};

const VALUES: MailboxFormValues = {
  address: 'tasks@example.org',
  source: 'imap',
  imap_host: 'imap.example.org',
  imap_port: '993',
  imap_encryption: 'ssl',
  imap_username: '',
  imap_password: '',
  imap_folder: 'INBOX',
};

const LABELS: MailboxLabels = {
  heading: 'The tasks mailbox',
  intro: 'One mailbox for the whole product, across every workspace.',
  stateOn: 'This mailbox is being polled every minute.',
  stateOff: 'Nothing is being polled.',
  addressLabel: 'Tasks address',
  addressHint: 'The address people forward to.',
  addressPlaceholder: 'tasks@example.org',
  sourceLabel: 'Where mail is read from',
  sourceHint: 'Resend receives on the domain it already sends from.',
  resendMissing: 'Resend is selected but there is no API key in the environment.',
  hostLabel: 'IMAP server',
  portLabel: 'Port',
  encryptionLabel: 'Encryption',
  usernameLabel: 'Account',
  usernameHint: 'Leave this empty to sign in as the address above.',
  passwordLabel: 'Password',
  passwordKept: 'A password is stored. Leave this empty to keep it.',
  passwordNone: 'No password is stored yet.',
  folderLabel: 'Folder',
  save: 'Save the mailbox',
  inboundNote: 'Give this a mailbox nobody replies from.',
  pollHeading: 'What the poller found',
  pollNever: 'This mailbox has not been polled yet.',
  pollLast: 'Last polled 2026-09-01 09:00:00.',
  pollCount: 'Polls so far: 12. Read as far as message 40 in the mailbox.',
  pollOk: 'The last poll reported no error.',
  pollError: null,
  pollQuarantined: null,
};

const POLL_STATE: PollState = {
  last_uid: 40,
  last_poll_at: '2026-09-01 09:00:00',
  poll_count: 12,
  last_error: null,
  last_error_at: null,
  quarantined: 0,
};

function defaultProps(): MailboxViewProps {
  return {
    mailbox: MAILBOX,
    pollState: POLL_STATE,
    encryptions: ['ssl', 'starttls', 'tls', 'none'],
    sources: [
      { value: 'imap', label: 'An IMAP mailbox' },
      { value: 'resend', label: 'Resend' },
    ],
    labels: LABELS,
    values: VALUES,
    errors: {},
    onChange: vi.fn(),
    onSave: vi.fn(),
  };
}

function draw(over: Partial<MailboxViewProps> = {}) {
  return render(<MailboxView {...defaultProps()} {...over} />);
}

describe('the password field', () => {
  it('does not carry a typed secret past a save — it is remounted, not re-valued', () => {
    const { rerender } = draw({ passwordResetKey: 0 });

    fireEvent.change(screen.getByTestId('system-mailbox-password'), {
      target: { value: 'a-typed-secret' },
    });

    expect((screen.getByTestId('system-mailbox-password') as HTMLInputElement).value).toBe('a-typed-secret');

    // The container clears `values.imap_password` and bumps the key together
    // on a successful save; both are re-supplied here as they would be from
    // a fresh render after `onSuccess`.
    rerender(
      <MailboxView {...defaultProps()} values={{ ...VALUES, imap_password: '' }} passwordResetKey={1} />
    );

    expect((screen.getByTestId('system-mailbox-password') as HTMLInputElement).value).toBe('');
  });

  it('says a password is stored when the saved mailbox has one', () => {
    draw({ mailbox: { ...MAILBOX, has_password: true } });

    expect(screen.getByText(LABELS.passwordKept)).toBeTruthy();
  });

  it('says none is stored when the saved mailbox has none', () => {
    draw({ mailbox: { ...MAILBOX, has_password: false } });

    expect(screen.getByText(LABELS.passwordNone)).toBeTruthy();
  });
});

describe('the address field', () => {
  it('reaches onChange with the typed value', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.change(screen.getByTestId('system-mailbox-address'), {
      target: { value: 'new@example.org' },
    });

    expect(onChange).toHaveBeenCalledWith('address', 'new@example.org');
  });

  it('draws the validation error handed back after a failed save', () => {
    draw({ errors: { address: 'That does not look like an email address.' } });

    expect(screen.getByText('That does not look like an email address.')).toBeTruthy();
  });
});

describe('the state line', () => {
  it('says the mailbox is being polled when configured', () => {
    draw({ mailbox: { ...MAILBOX, configured: true } });

    expect(screen.getByText(LABELS.stateOn)).toBeTruthy();
    expect(screen.queryByText(LABELS.stateOff)).toBeNull();
  });

  it('says nothing is being polled otherwise', () => {
    draw({ mailbox: { ...MAILBOX, configured: false } });

    expect(screen.getByText(LABELS.stateOff)).toBeTruthy();
    expect(screen.queryByText(LABELS.stateOn)).toBeNull();
  });
});

describe('the source choice', () => {
  it('reaches onChange with the picked transport', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByTestId('system-mailbox-source-resend'));

    expect(onChange).toHaveBeenCalledWith('source', 'resend');
  });

  it('warns when resend is selected and saved but has no key, using the saved fact rather than the draft', () => {
    draw({
      mailbox: { ...MAILBOX, source: 'resend', resend_ready: false },
      values: { ...VALUES, source: 'imap' },
    });

    expect(screen.getByTestId('system-mailbox-resend-missing')).toBeTruthy();
  });

  it('says nothing once resend is ready', () => {
    draw({ mailbox: { ...MAILBOX, source: 'resend', resend_ready: true } });

    expect(screen.queryByTestId('system-mailbox-resend-missing')).toBeNull();
  });

  it('says nothing while the saved transport is still imap, whatever the unsaved draft says', () => {
    draw({
      mailbox: { ...MAILBOX, source: 'imap', resend_ready: false },
      values: { ...VALUES, source: 'resend' },
    });

    expect(screen.queryByTestId('system-mailbox-resend-missing')).toBeNull();
  });
});

describe('the IMAP grid', () => {
  it('draws the encryption options as their own raw values, exactly as the Blade options were', () => {
    draw({ encryptions: ['ssl', 'starttls', 'tls', 'none'] });

    expect(screen.getByTestId('system-mailbox-encryption-starttls')).toBeTruthy();
    expect(screen.getByText('starttls')).toBeTruthy();
  });

  it('reaches onChange for host, port, username and folder', () => {
    const onChange = vi.fn();

    draw({ onChange });

    fireEvent.change(screen.getByTestId('system-mailbox-host'), { target: { value: 'mail.example.org' } });
    fireEvent.change(screen.getByTestId('system-mailbox-port'), { target: { value: '143' } });
    fireEvent.change(screen.getByTestId('system-mailbox-username'), { target: { value: 'someone' } });
    fireEvent.change(screen.getByTestId('system-mailbox-folder'), { target: { value: 'Forwarded' } });

    expect(onChange).toHaveBeenCalledWith('imap_host', 'mail.example.org');
    expect(onChange).toHaveBeenCalledWith('imap_port', '143');
    expect(onChange).toHaveBeenCalledWith('imap_username', 'someone');
    expect(onChange).toHaveBeenCalledWith('imap_folder', 'Forwarded');
  });
});

describe('field errors', () => {
  it('draws the error for every text field, not only the address', () => {
    draw({
      errors: {
        imap_host: 'The host is too long.',
        imap_port: 'The port has to be a number between 1 and 65535.',
        imap_username: 'The account name is too long.',
        imap_password: 'The password is too long.',
        imap_folder: 'The folder name is too long.',
      },
    });

    expect(screen.getByText('The host is too long.')).toBeTruthy();
    expect(screen.getByText('The port has to be a number between 1 and 65535.')).toBeTruthy();
    expect(screen.getByText('The account name is too long.')).toBeTruthy();
    expect(screen.getByText('The password is too long.')).toBeTruthy();
    expect(screen.getByText('The folder name is too long.')).toBeTruthy();
  });

  it('draws a danger notice under the source choice, which has no error slot of its own', () => {
    draw({ errors: { source: 'Choose one of the offered sources.' } });

    const notice = screen.getByTestId('system-mailbox-source-error');

    expect(notice).toBeTruthy();
    expect(screen.getByText('Choose one of the offered sources.')).toBeTruthy();
  });

  it('draws nothing under the source choice when there is no error for it', () => {
    draw();

    expect(screen.queryByTestId('system-mailbox-source-error')).toBeNull();
  });

  it('draws a danger notice under the encryption choice, which has no error slot of its own', () => {
    draw({ errors: { imap_encryption: 'Choose one of the offered kinds of encryption.' } });

    const notice = screen.getByTestId('system-mailbox-encryption-error');

    expect(notice).toBeTruthy();
    expect(screen.getByText('Choose one of the offered kinds of encryption.')).toBeTruthy();
  });

  it('draws nothing under the encryption choice when there is no error for it', () => {
    draw();

    expect(screen.queryByTestId('system-mailbox-encryption-error')).toBeNull();
  });
});

describe('the client-side constraints the Blade original carried', () => {
  it('caps address, host, username and folder at 190 characters', () => {
    draw();

    expect((screen.getByTestId('system-mailbox-address') as HTMLInputElement).maxLength).toBe(190);
    expect((screen.getByTestId('system-mailbox-host') as HTMLInputElement).maxLength).toBe(190);
    expect((screen.getByTestId('system-mailbox-username') as HTMLInputElement).maxLength).toBe(190);
    expect((screen.getByTestId('system-mailbox-folder') as HTMLInputElement).maxLength).toBe(190);
  });

  it('caps the password at 500 characters', () => {
    draw();

    expect((screen.getByTestId('system-mailbox-password') as HTMLInputElement).maxLength).toBe(500);
  });

  it('caps the port at 5 digits, matching 65535', () => {
    draw();

    expect((screen.getByTestId('system-mailbox-port') as HTMLInputElement).maxLength).toBe(5);
  });
});

describe('saving', () => {
  it('reaches onSave', () => {
    const onSave = vi.fn();

    draw({ onSave });
    fireEvent.click(screen.getByTestId('system-mailbox-save'));

    expect(onSave).toHaveBeenCalled();
  });
});

describe('the inbound note', () => {
  it('is always drawn', () => {
    draw();

    expect(screen.getByText(LABELS.inboundNote)).toBeTruthy();
  });
});

describe('the poll section', () => {
  it('is not drawn at all when there is no poll state', () => {
    draw({ pollState: null });

    expect(screen.queryByText(LABELS.pollHeading)).toBeNull();
  });

  it('says never polled when there is no last poll', () => {
    draw({ pollState: { ...POLL_STATE, last_poll_at: null }, labels: { ...LABELS, pollLast: null, pollCount: null } });

    expect(screen.getByText(LABELS.pollNever)).toBeTruthy();
  });

  it('draws the last-polled and count sentences once there has been a poll', () => {
    draw();

    expect(screen.getByText(LABELS.pollLast!)).toBeTruthy();
    expect(screen.getByText(LABELS.pollCount!)).toBeTruthy();
    expect(screen.queryByText(LABELS.pollNever)).toBeNull();
  });

  it('shows the ok line when the last poll had no error', () => {
    draw();

    expect(screen.getByText(LABELS.pollOk)).toBeTruthy();
  });

  it('shows the warning instead of the ok line when the last poll failed, and renders the error as plain text', () => {
    const errorLabel = 'The last poll failed at 2026-08-29 09:41:00: AUTHENTICATE failed <script>x</script>';

    const { container } = draw({
      pollState: { ...POLL_STATE, last_error: 'AUTHENTICATE failed <script>x</script>', last_error_at: '2026-08-29 09:41:00' },
      labels: { ...LABELS, pollError: errorLabel },
    });

    expect(screen.queryByText(LABELS.pollOk)).toBeNull();
    // ⚠️ TEXT, NOT MARKUP — React escapes on render. If this ever ran as a
    // tag rather than printed as characters, the rendered tree would contain
    // a real `<script>` element; it must not.
    expect(screen.getByText(errorLabel)).toBeTruthy();
    expect(container.querySelector('script')).toBeNull();
  });

  it('draws nothing for a supplied label when the count is zero — the view gates on the count, not on the label', () => {
    draw({
      pollState: { ...POLL_STATE, quarantined: 0 },
      labels: { ...LABELS, pollQuarantined: 'Messages given up on and stepped over: 3.' },
    });

    expect(screen.queryByText('Messages given up on and stepped over: 3.')).toBeNull();
  });

  it('names how many messages were quarantined otherwise', () => {
    const quarantinedLabel = 'Messages given up on and stepped over: 3. They are in no task and no ledger row.';

    draw({
      pollState: { ...POLL_STATE, quarantined: 3 },
      labels: { ...LABELS, pollQuarantined: quarantinedLabel },
    });

    expect(screen.getByText(quarantinedLabel)).toBeTruthy();
  });
});

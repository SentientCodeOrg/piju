/**
 * The bits of the mailbox screen the server cannot decide: that the form
 * posts the reader's draft to `/system/mailbox`, and that a successful save
 * clears the password out of the form's own memory. What the password
 * `Field` looks like on screen after that is `MailboxView.test.tsx`'s
 * concern; this file only has to prove the container asks for the reset.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Nonprofits.test.tsx`
 * does — `AppBarPage` portals into them and draws nothing when they are
 * absent, which would make an assertion on the chip vacuously pass.
 *
 * ⚠️ `useForm` IS MOCKED THE WAY `router` IS MOCKED ELSEWHERE IN THIS
 * DIRECTORY: a plain object standing in for the hook's return value, with
 * `setData` and `post` as spies this file inspects.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Mailbox from '../Mailbox';
import type { MailboxFacts, MailboxFormValues, MailboxLabels, PollState } from '@piju/ui/components/system/MailboxView';

const { useForm } = vi.hoisted(() => ({ useForm: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ useForm }));

let said: SaidFlash[];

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

const POLL_STATE: PollState = {
  last_uid: 40,
  last_poll_at: '2026-09-01 09:00:00',
  poll_count: 12,
  last_error: null,
  last_error_at: null,
  quarantined: 0,
};

const LABELS: MailboxLabels & { dateline: string } = {
  dateline: 'Where forwarded mail arrives, for every workspace — superadmins only',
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

interface FormState {
  data: MailboxFormValues;
  errors: Partial<Record<keyof MailboxFormValues, string>>;
  setData: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
}

let form: FormState;

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  said = captureFlashes();

  form = {
    data: {
      address: MAILBOX.address,
      source: MAILBOX.source,
      imap_host: MAILBOX.imap_host,
      imap_port: String(MAILBOX.imap_port),
      imap_encryption: MAILBOX.imap_encryption,
      imap_username: MAILBOX.imap_username,
      imap_password: '',
      imap_folder: MAILBOX.imap_folder,
    },
    errors: {},
    setData: vi.fn((field: keyof MailboxFormValues, value: string) => {
      form.data[field] = value;
    }),
    post: vi.fn(),
  };

  useForm.mockReturnValue(form);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function draw(over: Partial<React.ComponentProps<typeof Mailbox>> = {}) {
  return render(
    <Mailbox
      title="Mailbox"
      url="/system/mailbox"
      flash={null}
      mailbox={MAILBOX}
      pollState={POLL_STATE}
      encryptions={['ssl', 'starttls', 'tls', 'none']}
      sources={[
        { value: 'imap', label: 'An IMAP mailbox' },
        { value: 'resend', label: 'Resend' },
      ]}
      labels={LABELS}
      {...over}
    />
  );
}

describe('the masthead', () => {
  it('draws the title and the dateline chip through the app-bar portal', () => {
    draw();

    expect(screen.getByText('Mailbox')).toBeTruthy();
    expect(screen.getByText(LABELS.dateline)).toBeTruthy();
  });
});

describe('editing a field', () => {
  it('reaches the form through setData, not a full form submit', () => {
    draw();

    fireEvent.change(screen.getByTestId('system-mailbox-address'), {
      target: { value: 'new@example.org' },
    });

    expect(form.setData).toHaveBeenCalledWith('address', 'new@example.org');
  });
});

describe('saving', () => {
  it('posts the drafted values to /system/mailbox, preserving scroll', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-mailbox-save'));

    expect(form.post).toHaveBeenCalledWith(
      '/system/mailbox',
      expect.objectContaining({ preserveScroll: true, onSuccess: expect.any(Function) })
    );
  });

  /**
   * ⚠️ `Field` IS UNCONTROLLED, so clearing `imap_password` in the form's own
   * data is necessary but not sufficient to blank what is on screen — see
   * `MailboxView`'s own docblock. This file only owns the first half of that
   * contract: that the container's `onSuccess` actually asks for it.
   */
  it('clears the drafted password once the save succeeds', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-mailbox-save'));

    const options = form.post.mock.calls[0]?.[1] as { onSuccess: () => void };

    form.setData.mockClear();
    options.onSuccess();

    expect(form.setData).toHaveBeenCalledWith('imap_password', '');
  });
});

describe('the flash', () => {
  it('is printed through TasksFlash.say when the controller redirected with one', () => {
    draw({ flash: { message: 'The mailbox has been saved.', type: 'success' } });

    expect(said).toEqual([{ message: 'The mailbox has been saved.', status: 'success' }]);
  });

  it('says nothing on a plain load with no flash', () => {
    draw({ flash: null });

    expect(said).toHaveLength(0);
  });
});

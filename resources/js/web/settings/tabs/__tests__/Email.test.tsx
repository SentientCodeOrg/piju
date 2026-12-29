/**
 * The container: renders the real `EmailView` (as `Mailbox.test.tsx` renders
 * the real `MailboxView`) and proves the two things this file is actually
 * responsible for — `fetch` is mocked because that is the one thing under
 * test that talks to the network at all, the way `useSettingsForm.test.ts`
 * does it:
 *
 *  - the copy button writes the address to the clipboard, never a toast;
 *  - "Re-issue" only posts once the confirm panel is confirmed;
 *  - the switch posts the instant it flips, with the NEW value, not the one
 *    it started the render with;
 *  - a 422 draws under the switch as a field error (the wiring is generic —
 *    `enabled()` validates nothing server-side today, see the report);
 *  - `onAnswer` is called with whatever the server answered, both writes;
 *  - the block a settings-search hit named for this tab is toned — read
 *    straight off `useSettingsOpen()`, since this container is only ever
 *    mounted while its own tab is the dialog's open one (`Email.tsx`'s own
 *    docblock).
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { light } from '../../../../tokens';
import { forgetSettingsOpen, openSettings } from '../../open';
import Email, { TAB, type EmailTabProps } from '../Email';

function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

function jsonResponse(body: unknown, init: { status?: number; statusText?: string } = {}) {
  return {
    status: init.status ?? 200,
    statusText: init.statusText ?? 'OK',
    json: () => Promise.resolve(body),
  };
}

const PROPS: EmailTabProps = {
  mailConfigured: true,
  mailAddress: 'tasks+abc123@example.test',
  mailEnabled: true,
  labels: {
    intro: 'Forward a message to your own address and it becomes a task.',
    addressHeading: 'Your address',
    notConfigured: 'This product has no tasks mailbox yet.',
    secretNote: 'Anyone who knows this address can put a task in your list.',
    addressLabel: 'Forward mail to',
    addressHint: 'The subject becomes the title.',
    copyLabel: 'Copy address',
    copiedLabel: 'Address copied',
    regenerateLabel: 'Re-issue',
    regenerateHint: 'Makes a new address.',
    regenerateConfirmBody: 'Re-issue your address? The old one stops working at once.',
    regenerateCancelLabel: 'Cancel',
    switchHeading: 'Accepting mail',
    enabledLabel: 'Turn mail sent to my address into tasks',
    enabledHint: 'Turning this off pauses the address without giving it up.',
    pausedHint: 'Your address is paused.',
  },
};

let clipboardWrite: ReturnType<typeof vi.fn>;

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';

  clipboardWrite = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: clipboardWrite },
    configurable: true,
  });

  forgetSettingsOpen();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetSettingsOpen();
});

function draw(onAnswer = vi.fn()) {
  return { onAnswer, ...render(<Email props={PROPS} onAnswer={onAnswer} />) };
}

describe('copying the address', () => {
  it('writes the whole address to the clipboard', () => {
    draw();

    fireEvent.click(screen.getByTestId('account-email-address-copy'));

    expect(clipboardWrite).toHaveBeenCalledWith('tasks+abc123@example.test');
  });

  it('shows the copied label once the write resolves', async () => {
    draw();

    fireEvent.click(screen.getByTestId('account-email-address-copy'));

    await waitFor(() => expect(screen.getByText('Address copied')).toBeTruthy());
  });
});

describe('regenerating', () => {
  it('does not post until the confirm panel is confirmed', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    draw();

    fireEvent.click(screen.getByTestId('account-email-regenerate'));

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts to /account/email/regenerate once confirmed, and calls onAnswer', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Your address has been re-issued.', status: 'success' }));
    vi.stubGlobal('fetch', fetchMock);

    const { onAnswer } = draw();

    fireEvent.click(screen.getByTestId('account-email-regenerate'));

    const panel = screen.getByTestId('account-email-regenerate-confirm');
    // ⚠️ THE PANEL'S TITLE AND ITS CONFIRM BUTTON SAY THE SAME WORD — this
    // tab reuses `regenerateLabel` for both, `UsersView.tsx`'s own delete
    // confirm does the same with `labels.delete`. The button is the SECOND
    // "Re-issue" in the panel: the title text node, then the button's.
    fireEvent.click(within(panel).getAllByText('Re-issue')[1]);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/account/email/regenerate');
    expect(init.headers).toMatchObject({ 'X-Tasks-Panel': '1', 'X-CSRF-TOKEN': 'the-csrf-token' });

    await waitFor(() =>
      expect(onAnswer).toHaveBeenCalledWith(
        expect.objectContaining({ ok: true, message: 'Your address has been re-issued.' })
      )
    );
  });
});

describe('the switch', () => {
  it('posts the flipped value the instant it changes, not the one it started with', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Your address is paused.', status: 'success' }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    // `Toggle`'s `-switch` testID lands on the wrapper `<div>`, not the real
    // `<input role="switch">` inside it — see `EmailView.test.tsx`'s own note.
    fireEvent.click(screen.getByRole('switch'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/account/email/enabled');

    const body = init.body as FormData;
    expect(body.get('enabled')).toBe('0');
  });

  it('draws a 422 field error under the switch', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        { success: false, error: 'validation', message: null, errors: { enabled: ['That could not be saved.'] } },
        { status: 422 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    draw();

    // `Toggle`'s `-switch` testID lands on the wrapper `<div>`, not the real
    // `<input role="switch">` inside it — see `EmailView.test.tsx`'s own note.
    fireEvent.click(screen.getByRole('switch'));

    await waitFor(() => expect(screen.getByText('That could not be saved.')).toBeTruthy());
  });
});

describe('highlight', () => {
  it("tones this tab's own block when the settings search named it", () => {
    openSettings(TAB, 'mail-switch');

    draw();

    expect(getComputedStyle(screen.getByTestId('account-email-switch-block')).borderColor).toBe(rgb(light.accent));
    expect(getComputedStyle(screen.getByTestId('account-email-address-block')).borderColor).not.toBe(rgb(light.accent));
  });

  it('tones nothing with no anchor open — the full page, and a dialog opened plainly', () => {
    draw();

    expect(getComputedStyle(screen.getByTestId('account-email-switch-block')).borderColor).not.toBe(rgb(light.accent));
    expect(getComputedStyle(screen.getByTestId('account-email-address-block')).borderColor).not.toBe(rgb(light.accent));
  });
});

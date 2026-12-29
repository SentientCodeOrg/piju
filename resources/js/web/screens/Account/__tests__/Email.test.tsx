/**
 * The full page at `/account/email`: the masthead it portals into the bar,
 * the chrome keys it publishes, the flash it says once, and the one thing
 * only this host does — hand a write's answer to `applyAnswer` itself,
 * because there is no dialog here to do it. `Profile.test.tsx` is the
 * worked example this follows.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Mailbox.test.tsx`
 * does — `AppBarPage` portals into them and draws nothing when they are
 * absent, which would make an assertion on the chip vacuously pass.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED even though this tab's own two writes never
 * carry a `shell` or a `reload` — `../../settings/answers` (called on every
 * answer) imports `router` at module scope for the avatar-reload case
 * another tab uses, so the import must resolve to something even here.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import type { EmailTabProps } from '../../../settings/tabs/Email';
import Email from '../Email';

const { reload } = vi.hoisted(() => ({ reload: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { reload } }));

let said: SaidFlash[];

const TAB: EmailTabProps = {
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

function draw(over: Partial<React.ComponentProps<typeof Email>> = {}) {
  return render(<Email {...TAB} title="Email" dateline="Your own address, and what arrives on it" url="/account/email" flash={null} {...over} />);
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' + '<div id="app-bar-page-actions"></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';

  said = captureFlashes();
  reload.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the masthead', () => {
  it('draws the title and the dateline chip through the app-bar portal', () => {
    draw();

    expect(screen.getByText('Email')).toBeTruthy();
    expect(screen.getByText('Your own address, and what arrives on it')).toBeTruthy();
  });
});

describe('the chrome', () => {
  it('names this screen in the document title', () => {
    draw();

    expect(document.title).toContain('Email');
  });
});

describe('the flash', () => {
  it('says a redirect’s message once', () => {
    draw({ flash: { message: 'Your address has been re-issued.', type: 'success' } });

    expect(said).toEqual([{ message: 'Your address has been re-issued.', status: 'success' }]);
  });

  it('says nothing when there is none', () => {
    draw();

    expect(said).toEqual([]);
  });
});

describe('a write', () => {
  it('hands its answer to applyAnswer itself — the flash toast reaches the seam with no dialog around', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      statusText: 'OK',
      json: () => Promise.resolve({ ok: true, message: 'Your address is paused.', status: 'success' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    draw();

    // `Toggle`'s `-switch` testID lands on the wrapper `<div>`, not the real
    // `<input role="switch">` inside it — see `EmailView.test.tsx`'s own note.
    fireEvent.click(screen.getByRole('switch'));

    await waitFor(() => expect(said).toEqual([{ message: 'Your address is paused.', status: 'success' }]));
  });
});

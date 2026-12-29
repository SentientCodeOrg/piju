/**
 * The full page at `/account/profile`: the masthead it portals into the bar,
 * the chrome keys it publishes, the flash it says once, Inertia's shared
 * error bag reaching the view, and the one thing only this host does — hand
 * a write's answer to `applyAnswer` itself, because there is no dialog here
 * to do it.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Mailbox.test.tsx`
 * does — `AppBarPage` portals into them and draws nothing when they are
 * absent, which would make an assertion on the chip vacuously pass.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED WHOLE, `router` INCLUDED. This screen calls
 * `usePage()` for the error bag, and `../../settings/answers` (which it calls
 * on every answer) imports `router` for the chrome reload a photo triggers.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import type { ProfileTabProps } from '../../../settings/tabs/Profile';
import Profile from '../Profile';

const { pageProps, reload } = vi.hoisted(() => ({
  pageProps: { value: {} as Record<string, unknown> },
  reload: vi.fn(),
}));

vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props: pageProps.value }),
  router: { reload },
}));

const here: string[] = [];
let said: SaidFlash[];

const TAB: ProfileTabProps = {
  person: {
    fullName: 'Alessandro Ricciuti',
    email: 'me@piju.test',
    username: 'ale',
    language: 'it',
    timezone: 'Europe/Rome',
    timezoneAuto: false,
    quickAddSuggestions: true,
    weekStart: 'monday',
    timeFormat: 'auto',
    emailVerified: true,
    displayName: 'Alessandro Ricciuti',
  },
  avatar: { url: null, initials: 'AR', accept: 'image/png' },
  locales: [{ value: '', label: 'Whatever this workspace uses' }],
  weekStarts: [
    { value: 'monday', label: 'Monday' },
    { value: 'sunday', label: 'Sunday' },
    { value: 'saturday', label: 'Saturday' },
  ],
  timeFormats: [
    { value: 'auto', label: 'Match my language' },
    { value: '24h', label: '24-hour (14:05)' },
    { value: '12h', label: '12-hour (2:05 PM)' },
  ],
  zones: [{ value: '', label: 'Use the workspace’s own', region: '' }],
  exportUrl: '/export/personal',
  urls: {
    save: '/account/profile',
    avatar: '/account/profile/avatar',
    avatarRemove: '/account/profile/avatar/remove',
    delete: '/account/delete',
  },
  labels: {
    photo: 'Photo',
    photoUpload: 'Upload a photo',
    photoRemove: 'Remove the photo',
    photoHint: 'A square JPEG or PNG, up to 5 MB.',
    you: 'You',
    fullName: 'Name',
    email: 'Email',
    emailHint: 'The address you sign in with.',
    username: 'Username',
    usernameHint: 'Optional.',
    usernameChange: 'Change', usernameNone: 'Not set',
    language: 'Language',
    languageHint: 'The language this product speaks to you in.',
    timezone: 'Time zone',
    timezoneHint: 'Dates and times are shown in this zone.',
    timezoneSearch: 'Search for a city or region…',
    timezoneNarrow: 'Type more to narrow the list',
    timezoneDefault: 'Use the workspace’s own',
    timezoneInEffect: 'Right now that is Europe/Rome (UTC+02:00), where it is 14:05.',
    timezoneAuto: 'Update my time zone automatically',
    timezoneAutoHint: 'When your device moves to another zone, follow it instead of asking.',
    weekStart: 'Week starts on',
    weekStartHint: 'Calendars and date pickers start on this day. Plan, weekly reviews, habits and weekly goals run Monday to Sunday.',
    timeFormat: 'Time format',
    timeFormatHint: 'How times are shown across the product.',
    quickAddSuggestions: 'Suggest finished tasks while typing',
    quickAddSuggestionsHint: 'Offer matching tasks you have finished before.',
    save: 'Save',
    emailPendingResend: 'Send the link again',
    emailPendingCancel: 'Cancel the change',
    exportTitle: 'Take your data with you',
    exportBody: 'Everything you own or wrote, as one JSON file.',
    exportButton: 'Download my data',
    deleteTitle: 'Delete your account',
    deleteBody: 'Everything you have made goes.',
    deleteWarning: 'There is no undo and no grace period.',
    deleteConfirm: 'Type me@piju.test to confirm',
    deleteGo: 'Delete your account',
    cancel: 'Cancel',
  },
};

function draw(over: Partial<React.ComponentProps<typeof Profile>> = {}) {
  return render(
    <Profile
      {...TAB}
      title="Profile"
      dateline="Your account"
      url="/account/profile"
      flash={null}
      {...over}
    />
  );
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' +
    '<div id="app-bar-page-actions"></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';

  pageProps.value = {};
  here.length = 0;
  said = captureFlashes();
  reload.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the masthead', () => {
  it('draws the title and the dateline chip through the app-bar portal', () => {
    draw();

    expect(screen.getByText('Profile')).toBeTruthy();
    expect(screen.getByText('Your account')).toBeTruthy();
  });
});

describe('the chrome', () => {
  it('names the account section and this tab', () => {
    draw();

    expect(document.title).toContain('Profile');
  });
});

describe('the flash', () => {
  it('says a redirect’s message once', () => {
    draw({ flash: { message: 'Your profile is saved.', type: 'success' } });

    expect(said).toEqual([{ message: 'Your profile is saved.', status: 'success' }]);
  });

  it('says nothing when there is none', () => {
    draw();

    expect(said).toEqual([]);
  });
});

describe('Inertia’s shared error bag', () => {
  it('reaches the view as the notices the Blade alert used to draw', () => {
    pageProps.value = { errors: { email: 'That is not the address on this account.' } };

    draw();

    expect(screen.getByTestId('account-profile-notices')).toBeTruthy();
    expect(screen.getByText('That is not the address on this account.')).toBeTruthy();
  });

  it('draws no alert when the bag is empty', () => {
    draw();

    expect(screen.queryByTestId('account-profile-notices')).toBeNull();
  });
});

describe('an answer, on a host with no dialog', () => {
  /**
   * ⚠️ THE PAGE APPLIES ITS OWN ANSWERS. `shell.avatar` on this host means
   * `router.reload({ only: ['chrome'] })` — the account menu wears the face
   * on every screen, and nothing else would redraw it.
   */
  it('reloads the chrome after a photo is removed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        status: 200,
        statusText: 'OK',
        json: () => Promise.resolve({ ok: true, message: 'Your photo is removed.', shell: { avatar: null } }),
      })
    );

    draw({ avatar: { url: '/account/profile/avatar/7?v=1', initials: 'AR', accept: 'image/png' } });

    fireEvent.click(screen.getByTestId('account-profile-photo-remove'));

    await waitFor(() => expect(reload).toHaveBeenCalledWith({ only: ['chrome'] }));
    expect(said).toEqual([{ message: 'Your photo is removed.', status: 'success' }]);
  });
});

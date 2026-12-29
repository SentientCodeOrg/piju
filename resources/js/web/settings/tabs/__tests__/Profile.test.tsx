/**
 * The profile tab's Tier B container: where each of its four writes goes,
 * what body it carries, what it does with the answer, and the two things only
 * this file can prove — that the four forms do not share one draft, and that
 * a language change's `reload` is rewritten to the document under the dialog.
 *
 * ⚠️ `fetch` IS STUBBED PER TEST, the way `useSettingsForm.test.ts` stubs it.
 * Nothing here goes near Inertia: this container never posts through it, which
 * is the point of `useSettingsForm` (plan §3.3).
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAllDrafts, readDraft } from '../../drafts';
import { forgetSettingsOpen, openSettings } from '../../open';
import type { SettingsAnswer } from '../../useSettingsForm';
import Profile, { TAB, type ProfileTabProps } from '../Profile';

const PROPS: ProfileTabProps = {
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
  avatar: { url: '/account/profile/avatar/7?v=1', initials: 'AR', accept: 'image/png,image/jpeg' },
  locales: [
    { value: '', label: 'Whatever this workspace uses' },
    { value: 'en', label: 'English' },
    { value: 'it', label: 'Italiano' },
  ],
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
  zones: [
    { value: '', label: 'Use the workspace’s own', region: '' },
    { value: 'Europe/Rome', label: 'Europe/Rome (UTC+02:00)', region: 'Europe' },
    { value: 'UTC', label: 'UTC (UTC+00:00)', region: 'UTC' },
  ],
  exportUrl: '/export/personal',
  urls: {
    save: '/account/profile',
    avatar: '/account/profile/avatar',
    avatarRemove: '/account/profile/avatar/remove',
    delete: '/account/delete',
    emailResend: '/account/profile/email/resend',
    emailCancel: '/account/profile/email/cancel',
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

function jsonResponse(body: unknown, status = 200) {
  return { status, statusText: status === 200 ? 'OK' : 'Unprocessable Content', json: () => Promise.resolve(body) };
}

let answers: SettingsAnswer[];

function draw(over: { notices?: string[] } = {}) {
  answers = [];

  return render(
    <Profile props={PROPS} onAnswer={(answer) => answers.push(answer)} notices={over.notices} />
  );
}

/** The multipart body a write actually sent, by call index. */
function bodyOf(fetchMock: ReturnType<typeof vi.fn>, call = 0): FormData {
  return fetchMock.mock.calls[call]?.[1].body as FormData;
}

beforeEach(() => {
  clearAllDrafts();
  forgetSettingsOpen();
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the identity form', () => {
  it('posts every field to /account/profile through fetch, never through Inertia', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Your profile is saved.' }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    fireEvent.change(screen.getByTestId('account-profile-full-name'), { target: { value: 'New Name' } });
    fireEvent.click(screen.getByTestId('account-profile-save'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const [url, init] = fetchMock.mock.calls[0];

    expect(url).toBe('/account/profile');
    expect(init.method).toBe('POST');
    expect(init.headers['X-Tasks-Panel']).toBe('1');
    expect(init.headers['X-Requested-With']).toBe('XMLHttpRequest');

    const body = bodyOf(fetchMock);

    expect(body.get('full_name')).toBe('New Name');
    expect(body.get('email')).toBe('me@piju.test');
    expect(body.get('username')).toBe('ale');
    expect(body.get('language_preference')).toBe('it');
    expect(body.get('timezone')).toBe('Europe/Rome');
    // `useSettingsForm`'s own `toFormData` encodes a boolean as '1'/'0' for
    // Laravel's `sometimes|boolean` rule — see that file's own docblock.
    expect(body.get('timezone_auto')).toBe('0');

    await waitFor(() => expect(answers).toHaveLength(1));
    expect(answers[0]?.ok).toBe(true);
  });

  it('flips the auto-update toggle and posts it with the rest of the form', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Your profile is saved.' }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    // ⚠️ `getByRole('switch', {name})`, NOT `getByTestId('…-switch')` — see
    // `ProfileView.test.tsx`'s own note on why a click has to land there.
    fireEvent.click(screen.getByRole('switch', { name: PROPS.labels.timezoneAuto }));
    fireEvent.click(screen.getByTestId('account-profile-save'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(bodyOf(fetchMock).get('timezone_auto')).toBe('1');
  });

  it('posts the suggestions switch with the form: on as the page was built, off once flipped', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Your profile is saved.' }));
    vi.stubGlobal('fetch', fetchMock);

    draw();
    fireEvent.click(screen.getByTestId('account-profile-save'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(bodyOf(fetchMock).get('quick_add_suggestions')).toBe('1');

    fireEvent.click(screen.getByRole('switch', { name: PROPS.labels.quickAddSuggestions }));
    fireEvent.click(screen.getByTestId('account-profile-save'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(bodyOf(fetchMock, 1).get('quick_add_suggestions')).toBe('0');
  });

  it('draws the field error a 422 named, without touching the others', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            success: false,
            error: 'That address is taken.',
            message: 'That address is taken.',
            errors: { email: ['That address is taken.'] },
          },
          422
        )
      )
    );

    draw();

    fireEvent.click(screen.getByTestId('account-profile-save'));

    await waitFor(() =>
      expect(screen.getByTestId('account-profile-email-error').textContent).toBe('That address is taken.')
    );
    expect(screen.queryByTestId('account-profile-username-error')).toBeNull();
  });

  it('sends the zone the picker chose', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    fireEvent.change(screen.getByTestId('account-profile-timezone'), { target: { value: 'UTC' } });
    fireEvent.click(screen.getByTestId('account-profile-save'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(bodyOf(fetchMock).get('timezone')).toBe('UTC');
  });

  /**
   * ⚠️ THE WHOLE-PAGE CONSEQUENCE THIS TAB HAS. The server names its own page
   * because it cannot know where the reader is; the container substitutes the
   * document's own URL, which is the page under the dialog.
   */
  it('rewrites a language change’s reload to the document under the dialog', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.', reload: '/account/profile' }))
    );

    window.history.pushState({}, '', '/spaces/13-marketing-site?view=board');

    draw();

    fireEvent.click(screen.getByTestId('account-profile-save'));

    await waitFor(() => expect(answers).toHaveLength(1));
    expect(answers[0]?.reload).toBe('/spaces/13-marketing-site?view=board');

    window.history.pushState({}, '', '/');
  });

  it('leaves an answer with no reload alone', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.' })));

    draw();

    fireEvent.click(screen.getByTestId('account-profile-save'));

    await waitFor(() => expect(answers).toHaveLength(1));
    expect(answers[0]?.reload).toBeUndefined();
  });
});

describe('a pending address change', () => {
  it('starts absent when the tab loaded with none', () => {
    draw();

    expect(screen.queryByTestId('account-profile-email-pending')).toBeNull();
  });

  it('is drawn from the tab’s own props when one is already in flight', () => {
    const props: ProfileTabProps = {
      ...PROPS,
      pendingEmail: { email: 'new@piju.test', notice: 'Waiting for confirmation at new@piju.test.' },
    };

    answers = [];
    render(<Profile props={props} onAnswer={(answer) => answers.push(answer)} />);

    expect(screen.getByTestId('account-profile-email-pending')).toBeTruthy();
  });

  it('posts a resend to its own route, and echoes the fresh notice locally', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        ok: true,
        message: 'Check new@piju.test for a link.',
        pendingEmail: { email: 'new@piju.test', notice: 'Waiting for confirmation at new@piju.test, again.' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const props: ProfileTabProps = { ...PROPS, pendingEmail: { email: 'new@piju.test', notice: 'Waiting for confirmation at new@piju.test.' } };
    answers = [];
    render(<Profile props={props} onAnswer={(answer) => answers.push(answer)} />);

    fireEvent.click(screen.getByTestId('account-profile-email-pending-resend'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe('/account/profile/email/resend');

    await waitFor(() =>
      expect(screen.getByText('Waiting for confirmation at new@piju.test, again.')).toBeTruthy()
    );
    expect(answers).toHaveLength(1);
  });

  it('posts a cancel to its own route, and the block disappears once the answer says so', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ ok: true, message: 'The address change was cancelled.', pendingEmail: null }));
    vi.stubGlobal('fetch', fetchMock);

    const props: ProfileTabProps = { ...PROPS, pendingEmail: { email: 'new@piju.test', notice: 'Waiting for confirmation at new@piju.test.' } };
    answers = [];
    render(<Profile props={props} onAnswer={(answer) => answers.push(answer)} />);

    expect(screen.getByTestId('account-profile-email-pending')).toBeTruthy();

    fireEvent.click(screen.getByTestId('account-profile-email-pending-cancel'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe('/account/profile/email/cancel');

    await waitFor(() => expect(screen.queryByTestId('account-profile-email-pending')).toBeNull());
  });

  /**
   * ⚠️ THE IDENTITY SAVE CAN ALSO MOVE THIS STATE, not only its own two
   * routes — a save that starts a fresh change replaces whatever was pending
   * before, and the server's answer is where that truth comes from.
   */
  it('is also updated by the identity save’s own answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          ok: true,
          message: 'Check new@piju.test for a link.',
          pendingEmail: { email: 'new@piju.test', notice: 'Waiting for confirmation at new@piju.test.' },
        })
      )
    );

    draw();

    expect(screen.queryByTestId('account-profile-email-pending')).toBeNull();

    fireEvent.click(screen.getByTestId('account-profile-save'));

    await waitFor(() =>
      expect(screen.getByText('Waiting for confirmation at new@piju.test.')).toBeTruthy()
    );
  });
});

describe('the photo', () => {
  it('posts the chosen file to /account/profile/avatar the moment it is chosen', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ ok: true, message: 'Your photo is saved.', shell: { avatar: '/new.png' } }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    const file = new File(['x'], 'face.png', { type: 'image/png' });

    fireEvent.change(screen.getByTestId('account-profile-avatar-input'), { target: { files: [file] } });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(fetchMock.mock.calls[0][0]).toBe('/account/profile/avatar');
    expect(bodyOf(fetchMock).get('avatar')).toBe(file);
  });

  /**
   * ⚠️ THE FOUR FORMS MUST NOT SHARE ONE DRAFT KEY. With one key the identity
   * form's five fields would be read back as the picker's own `values` and
   * posted to the avatar route beside the file.
   */
  it('sends the file and nothing the identity form typed', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null, shell: { avatar: null } }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    fireEvent.change(screen.getByTestId('account-profile-full-name'), { target: { value: 'Typed But Unsaved' } });
    fireEvent.change(screen.getByTestId('account-profile-avatar-input'), {
      target: { files: [new File(['x'], 'face.png', { type: 'image/png' })] },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const body = bodyOf(fetchMock);

    expect(body.get('avatar')).not.toBeNull();
    expect(body.get('full_name')).toBeNull();
    expect(readDraft(TAB)).toEqual(expect.objectContaining({ full_name: 'Typed But Unsaved' }));
    expect(readDraft(`${TAB}:avatar`)).toBeUndefined();
  });

  it('echoes shell.avatar onto this tab as well as forwarding it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Your photo is removed.', shell: { avatar: null } }))
    );

    draw();

    expect(document.querySelector('img.profile-avatar')).not.toBeNull();

    fireEvent.click(screen.getByTestId('account-profile-photo-remove'));

    await waitFor(() => expect(document.querySelector('img.profile-avatar')).toBeNull());
    expect(screen.getByText('AR')).toBeTruthy();
    expect(answers[0]?.shell).toEqual({ avatar: null });
  });

  it('posts the removal to its own route', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null, shell: { avatar: null } }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    fireEvent.click(screen.getByTestId('account-profile-photo-remove'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe('/account/profile/avatar/remove');
  });

  it('draws the reason a picture was refused', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            success: false,
            error: 'That is not an image.',
            message: 'That is not an image.',
            errors: { avatar: ['That is not an image.'] },
          },
          422
        )
      )
    );

    draw();

    fireEvent.change(screen.getByTestId('account-profile-avatar-input'), {
      target: { files: [new File(['x'], 'notes.png', { type: 'image/png' })] },
    });

    await waitFor(() =>
      expect(screen.getByTestId('account-profile-photo-error').textContent).toBe('That is not an image.')
    );
  });
});

describe('the danger zone', () => {
  it('posts the typed address to /account/delete and forwards the reload', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ ok: true, status: 'success', message: 'Your account is gone.', reload: '/' }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    fireEvent.click(screen.getByTestId('account-profile-delete-open'));
    fireEvent.change(screen.getByLabelText(PROPS.labels.deleteConfirm), { target: { value: 'me@piju.test' } });
    fireEvent.click(screen.getByLabelText(PROPS.labels.deleteGo));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(fetchMock.mock.calls[0][0]).toBe('/account/delete');
    expect(bodyOf(fetchMock).get('email')).toBe('me@piju.test');

    await waitFor(() => expect(answers).toHaveLength(1));
    // ⚠️ `/`, NOT THE DOCUMENT'S OWN URL — a destination, not a refresh.
    expect(answers[0]?.reload).toBe('/');
  });

  it('keeps the panel open on a refusal and names the field', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            ok: false,
            status: 'danger',
            message: 'That is not the address on this account.',
            errors: { email: ['That is not the address on this account.'] },
          },
          422
        )
      )
    );

    draw();

    fireEvent.click(screen.getByTestId('account-profile-delete-open'));
    fireEvent.change(screen.getByLabelText(PROPS.labels.deleteConfirm), { target: { value: 'wrong@piju.test' } });
    fireEvent.click(screen.getByLabelText(PROPS.labels.deleteGo));

    await waitFor(() =>
      expect(screen.getByText('That is not the address on this account.')).toBeTruthy()
    );
    expect(screen.getByTestId('account-profile-delete-confirm')).toBeTruthy();
  });

  it('closes without posting anything at all', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    draw();

    fireEvent.click(screen.getByTestId('account-profile-delete-open'));
    fireEvent.click(screen.getByLabelText(PROPS.labels.cancel));

    expect(screen.queryByTestId('account-profile-delete-confirm')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the export link', () => {
  it('is a download the browser handles, outside /account', () => {
    draw();

    const link = screen.getByTestId('account-profile-export-link');

    expect(link.getAttribute('href')).toBe('/export/personal');
    expect(link.hasAttribute('download')).toBe(true);
  });
});

describe('the highlight', () => {
  it('tones the block the search hit named, read from the open store', () => {
    openSettings(TAB, 'profile-language');

    draw();

    expect(screen.getByTestId('profile-block-profile-language').getAttribute('style')).toContain(
      'border-top-width: 2px'
    );
  });

  it('tones nothing on the full page, where nothing opened a dialog', () => {
    draw();

    expect(screen.getByTestId('profile-block-profile-photo').getAttribute('style') ?? '').not.toContain(
      'border-top-width: 2px'
    );
  });
});

describe('the error bag a redirect still carries', () => {
  it('passes the page’s notices through to the view', () => {
    draw({ notices: ['That is not an image.'] });

    expect(screen.getByTestId('account-profile-notices')).toBeTruthy();
  });
});

describe('the Anthropic consent', () => {
  const WITH_CONSENT: ProfileTabProps = {
    ...PROPS,
    person: { ...PROPS.person, aiConsent: true },
    labels: { ...PROPS.labels, aiConsent: 'Allow AI', aiConsentOn: 'Allowed.', aiConsentOff: 'Not allowed.', aiConsentWithdraw: 'Withdraw permission' },
  };

  it('sends DELETE /ai-consent on Withdraw, then says it is no longer allowed', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ success: true }) });
    vi.stubGlobal('fetch', fetchMock);
    answers = [];
    render(<Profile props={WITH_CONSENT} onAnswer={(answer) => answers.push(answer)} />);

    fireEvent.click(screen.getByTestId('account-profile-ai-consent-withdraw'));

    await waitFor(() => expect(screen.getByText('Not allowed.')).toBeTruthy());
    expect(fetchMock.mock.calls[0][0]).toBe('/ai-consent');
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
    expect(screen.queryByTestId('account-profile-ai-consent-withdraw')).toBeNull();
  });

  it('keeps it allowed and announces the failure when the server refuses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, json: () => Promise.resolve({ success: false }) }));
    answers = [];
    render(<Profile props={WITH_CONSENT} onAnswer={(answer) => answers.push(answer)} />);

    fireEvent.click(screen.getByTestId('account-profile-ai-consent-withdraw'));

    await waitFor(() => expect(answers).toHaveLength(1));
    expect(answers[0]?.ok).toBe(false);
    expect(screen.getByText('Allowed.')).toBeTruthy();
  });
});

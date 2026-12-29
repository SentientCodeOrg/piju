/**
 * The profile tab's Tier A view: every block the Blade drew is drawn, the
 * three Tier B nodes land where they were handed in, field errors show, the
 * remove button appears only with a photo, the delete confirm is a panel with
 * a typed address, and `highlight` tones exactly one block.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  HIGHLIGHTS,
  ProfileView,
  type ProfileFormValues,
  type ProfileLabels,
  type ProfilePerson,
  type ProfileViewProps,
} from '../../components/settings/ProfileView';

const PERSON: ProfilePerson = {
  fullName: 'Alessandro Ricciuti',
  email: 'me@piju.test',
  username: 'ale',
  language: 'it',
  timezone: 'Europe/Rome',
  timezoneAuto: false,
  weekStart: 'monday',
  timeFormat: 'auto',
  quickAddSuggestions: true,
  emailVerified: true,
  displayName: 'Alessandro Ricciuti',
};

const VALUES: ProfileFormValues = {
  full_name: 'Alessandro Ricciuti',
  email: 'me@piju.test',
  username: 'ale',
  language_preference: 'it',
  timezone: 'Europe/Rome',
  timezone_auto: false,
  week_start: 'monday',
  time_format: 'auto',
  quick_add_suggestions: true,
};

const LABELS: ProfileLabels = {
  photo: 'Photo',
  photoUpload: 'Upload a photo',
  photoRemove: 'Remove the photo',
  photoHint: 'A square JPEG or PNG, up to 5 MB.',
  you: 'You',
  fullName: 'Name',
  email: 'Email',
  emailHint: 'The address you sign in with.',
  username: 'Username',
  usernameHint: 'Optional. Letters, digits, dot, dash and underscore.',
  usernameChange: 'Change', usernameNone: 'Not set',
  language: 'Language',
  languageHint: 'The language this product speaks to you in.',
  timezone: 'Time zone',
  timezoneHint: 'Dates and times are shown in this zone.',
  timezoneSearch: 'Search for a city or region…',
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
};

function draw(over: Partial<ProfileViewProps> = {}) {
  const props: ProfileViewProps = {
    person: PERSON,
    labels: LABELS,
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
    values: VALUES,
    errors: {},
    onChange: vi.fn(),
    onSave: vi.fn(),
    saving: false,
    avatarPicker: <div data-testid="the-picker">picker</div>,
    avatarUpload: <button data-testid="the-upload">Upload a photo</button>,
    zonePicker: <div data-testid="the-zones">zones</div>,
    exportLink: (
      <a data-testid="the-export" href="/export/personal">
        Download my data
      </a>
    ),
    hasAvatar: true,
    onRemoveAvatar: vi.fn(),
    deleteOpen: false,
    onDeleteOpen: vi.fn(),
    onDeleteCancel: vi.fn(),
    onDelete: vi.fn(),
    ...over,
  };

  return { props, ...render(<ProfileView {...props} />) };
}

describe('the blocks the Blade drew', () => {
  it('draws the photo, identity, export and danger cards', () => {
    draw();

    expect(screen.getByTestId('account-profile-photo')).toBeTruthy();
    expect(screen.getByTestId('account-profile-you')).toBeTruthy();
    expect(screen.getByTestId('account-profile-export')).toBeTruthy();
    expect(screen.getByTestId('account-profile-delete')).toBeTruthy();
  });

  it('names the person beside the picture and repeats the photo hint', () => {
    draw();

    expect(screen.getByText('Alessandro Ricciuti')).toBeTruthy();
    expect(screen.getByText(LABELS.photoHint)).toBeTruthy();
  });

  it('renders the three Tier B nodes it was handed', () => {
    draw();

    expect(screen.getByTestId('the-picker')).toBeTruthy();
    expect(screen.getByTestId('the-upload')).toBeTruthy();
    expect(screen.getByTestId('the-zones')).toBeTruthy();
    expect(screen.getByTestId('the-export')).toBeTruthy();
  });
});

describe('the photo', () => {
  /** ⚠️ `@if ($avatarUrl)` — profile-body.blade.php:84. */
  it('offers no remove button when there is no photo', () => {
    draw({ hasAvatar: false });

    expect(screen.queryByTestId('account-profile-photo-remove')).toBeNull();
  });

  it('offers one when there is, and calls back', () => {
    const { props } = draw({ hasAvatar: true });

    fireEvent.click(screen.getByTestId('account-profile-photo-remove'));

    expect(props.onRemoveAvatar).toHaveBeenCalled();
  });

  it('draws the reason a picture was refused', () => {
    draw({ avatarError: 'That is not an image.' });

    expect(screen.getByTestId('account-profile-photo-error').textContent).toBe('That is not an image.');
  });
});

describe('the identity form', () => {
  it('reports every field through onChange, by its POST name', () => {
    const { props } = draw();

    fireEvent.change(screen.getByTestId('account-profile-full-name'), { target: { value: 'New' } });
    fireEvent.change(screen.getByTestId('account-profile-email'), { target: { value: 'new@piju.test' } });
    // ⚠️ THE HANDLE IS BEHIND A PRESS ON BOTH PLATFORMS. It is an address
    // colleagues type into a mention, not a label, so it does not sit open.
    fireEvent.click(screen.getByTestId('account-profile-username-change'));
    fireEvent.change(screen.getByTestId('account-profile-username'), { target: { value: 'newname' } });

    expect(props.onChange).toHaveBeenCalledWith('full_name', 'New');
    expect(props.onChange).toHaveBeenCalledWith('email', 'new@piju.test');
    expect(props.onChange).toHaveBeenCalledWith('username', 'newname');
  });

  it('chooses a language through the Select, empty choice and all', () => {
    const { props } = draw();

    fireEvent.click(screen.getByTestId('account-profile-language-control'));
    fireEvent.click(screen.getByTestId('account-profile-language-option-'));

    expect(props.onChange).toHaveBeenCalledWith('language_preference', '');
  });

  it('draws a field error under the field it belongs to', () => {
    draw({ errors: { email: 'That address is taken.' } });

    expect(screen.getByTestId('account-profile-email-error').textContent).toBe('That address is taken.');
  });

  /** The zone control is Tier B, so its error is drawn by the view instead. */
  it('draws the timezone error even though the control is a node prop', () => {
    draw({ errors: { timezone: 'That is not a time zone.' } });

    expect(screen.getByTestId('account-profile-timezone-error').textContent).toBe('That is not a time zone.');
  });

  /**
   * ⚠️ WHICH ZONE IS ANSWERING, DRAWN WHETHER OR NOT ONE WAS CHOSEN. The
   * picker's first option is "use the workspace's own", and a reader sitting
   * on it was previously told the product would decide and never told what it
   * decided. `ProfileController::show()` finishes the sentence with
   * `HostClock`'s own answer; the view's whole job is to draw it.
   */
  it('names the zone actually in effect, under the picker', () => {
    draw();

    expect(screen.getByTestId('account-profile-timezone-in-effect').textContent).toBe(LABELS.timezoneInEffect);
  });

  /** A reader who has chosen nothing is exactly the reader this line is for. */
  it('names it for a reader whose own column is empty too', () => {
    draw({
      person: { ...PERSON, timezone: '' },
      values: { ...VALUES, timezone: '' },
      labels: { ...LABELS, timezoneInEffect: 'Right now that is UTC, where it is 12:05.' },
    });

    expect(screen.getByTestId('account-profile-timezone-in-effect').textContent).toBe(
      'Right now that is UTC, where it is 12:05.'
    );
  });

  it('saves', () => {
    const { props } = draw();

    fireEvent.click(screen.getByTestId('account-profile-save'));

    expect(props.onSave).toHaveBeenCalled();
  });

  // ⚠️ `getByRole('switch', {name})`, NOT `getByTestId('…-switch')` — same
  // reason `AppearanceView.test.tsx` gives: react-native-web's `Switch`
  // spreads `testID` onto the wrapping `View`, not the real input a click
  // has to land on.
  it('renders the auto-update toggle from timezone_auto and reports a flip by its POST name', () => {
    const { props } = draw();

    expect(screen.getByRole('switch', { name: LABELS.timezoneAuto })).toBeTruthy();

    fireEvent.click(screen.getByRole('switch', { name: LABELS.timezoneAuto }));

    expect(props.onChange).toHaveBeenCalledWith('timezone_auto', true);
  });

  it('draws the suggestions switch on by default and reports a flip by its POST name', () => {
    const { props } = draw();
    const toggle = screen.getByRole('switch', { name: LABELS.quickAddSuggestions }) as HTMLInputElement;

    expect(toggle.checked).toBe(true);

    fireEvent.click(toggle);
    expect(props.onChange).toHaveBeenCalledWith('quick_add_suggestions', false);
  });

  it('starts the toggle on when timezone_auto is already true', () => {
    draw({ values: { ...VALUES, timezone_auto: true } });

    expect((screen.getByRole('switch', { name: LABELS.timezoneAuto }) as HTMLInputElement).checked).toBe(true);
  });

  /** A double-press must not queue a second write while one is in flight. */
  it('stands the save button down while a save is in flight', () => {
    const { props } = draw({ saving: true });

    fireEvent.click(screen.getByTestId('account-profile-save'));

    expect(props.onSave).not.toHaveBeenCalled();
  });
});

describe('a pending address change', () => {
  it('draws nothing when there is none', () => {
    draw();

    expect(screen.queryByTestId('account-profile-email-pending')).toBeNull();
  });

  it('draws the notice the controller already finished, with both actions', () => {
    draw({ pendingEmail: { email: 'new@piju.test', notice: 'Waiting for confirmation at new@piju.test.' } });

    expect(screen.getByText('Waiting for confirmation at new@piju.test.')).toBeTruthy();
    expect(screen.getByTestId('account-profile-email-pending-resend')).toBeTruthy();
    expect(screen.getByTestId('account-profile-email-pending-cancel')).toBeTruthy();
  });

  it('calls back on resend and on cancel, separately', () => {
    const onResendEmail = vi.fn();
    const onCancelEmail = vi.fn();

    draw({
      pendingEmail: { email: 'new@piju.test', notice: 'Waiting for confirmation at new@piju.test.' },
      onResendEmail,
      onCancelEmail,
    });

    fireEvent.click(screen.getByTestId('account-profile-email-pending-resend'));
    expect(onResendEmail).toHaveBeenCalled();
    expect(onCancelEmail).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('account-profile-email-pending-cancel'));
    expect(onCancelEmail).toHaveBeenCalled();
  });

  it('stands both actions down while one is in flight', () => {
    const onResendEmail = vi.fn();
    const onCancelEmail = vi.fn();

    draw({
      pendingEmail: { email: 'new@piju.test', notice: 'Waiting for confirmation at new@piju.test.' },
      onResendEmail,
      onCancelEmail,
      resendingEmail: true,
      cancelingEmail: true,
    });

    fireEvent.click(screen.getByTestId('account-profile-email-pending-resend'));
    fireEvent.click(screen.getByTestId('account-profile-email-pending-cancel'));

    expect(onResendEmail).not.toHaveBeenCalled();
    expect(onCancelEmail).not.toHaveBeenCalled();
  });
});

describe('the danger zone', () => {
  it('opens the confirm panel rather than a modal', () => {
    const { props } = draw();

    expect(screen.queryByTestId('account-profile-delete-confirm')).toBeNull();

    fireEvent.click(screen.getByTestId('account-profile-delete-open'));

    expect(props.onDeleteOpen).toHaveBeenCalled();
  });

  it('hands back the typed address, and nothing else', () => {
    const { props } = draw({ deleteOpen: true });

    expect(screen.getByText(LABELS.deleteWarning)).toBeTruthy();

    const field = screen.getByLabelText(LABELS.deleteConfirm);

    fireEvent.change(field, { target: { value: 'me@piju.test' } });
    fireEvent.click(screen.getByLabelText(LABELS.deleteGo));

    expect(props.onDelete).toHaveBeenCalledWith('me@piju.test');
  });

  it('cancels without deleting', () => {
    const { props } = draw({ deleteOpen: true });

    fireEvent.click(screen.getByLabelText(LABELS.cancel));

    expect(props.onDeleteCancel).toHaveBeenCalled();
    expect(props.onDelete).not.toHaveBeenCalled();
  });

  it('shows a refusal beside the field that was mistyped', () => {
    draw({ deleteOpen: true, deleteError: 'That is not the address on this account.' });

    expect(screen.getByText('That is not the address on this account.')).toBeTruthy();
  });
});

describe('the error bag the page still redirects with', () => {
  it('draws every message the Blade alert would have listed', () => {
    draw({ notices: ['That is not an image.', 'That is not the address on this account.'] });

    expect(screen.getByTestId('account-profile-notices')).toBeTruthy();
    expect(screen.getByText('That is not an image.')).toBeTruthy();
  });

  it('draws nothing at all when the bag is empty', () => {
    draw({ notices: [] });

    expect(screen.queryByTestId('account-profile-notices')).toBeNull();
  });
});

describe('the highlight', () => {
  it('names every anchor the settings index has for this tab', () => {
    // ⚠️ THE THREE `TasksSettingsIndex` NAMES, spelled out here so a rename
    // on either side fails in the browser tests too, not only in PHP.
    expect(HIGHLIGHTS).toContain('profile-you');
    expect(HIGHLIGHTS).toContain('profile-photo');
    expect(HIGHLIGHTS).toContain('profile-language');
  });

  it('tones exactly the block it names', () => {
    draw({ highlight: 'profile-photo' });

    const toned = screen.getByTestId('profile-block-profile-photo');
    const plain = screen.getByTestId('profile-block-profile-delete');

    expect(toned.getAttribute('style')).toContain('border-top-width: 2px');
    expect(plain.getAttribute('style') ?? '').not.toContain('border-top-width: 2px');
  });

  it('tones the language field on its own, inside the identity card', () => {
    draw({ highlight: 'profile-language' });

    expect(screen.getByTestId('profile-block-profile-language').getAttribute('style')).toContain(
      'border-top-width: 2px'
    );
    expect(screen.getByTestId('profile-block-profile-you').getAttribute('style') ?? '').not.toContain(
      'border-top-width: 2px'
    );
  });
});

describe('identityLocked (offline)', () => {
  it('draws the sentence and greys the photo and identity groups only, with no editable name or handle', () => {
    draw({ identityLocked: 'Needs a connection' });

    expect(screen.getByTestId('account-profile-identity-locked').textContent).toBe('Needs a connection');
    expect(screen.getByTestId('account-profile-photo').closest('[data-locked="true"]')).not.toBeNull();
    expect(screen.getByTestId('account-profile-photo').closest('[data-locked="true"]')?.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('account-profile-full-name-locked').closest('[data-locked="true"]')).not.toBeNull();
    // Nothing to type into: the inputs are not drawn, and the handle's "Change" press is gone.
    expect(screen.queryByTestId('account-profile-full-name')).toBeNull();
    expect(screen.queryByTestId('account-profile-username-change')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    // The preference fields stay live.
    expect(screen.getByTestId('account-profile-language').closest('[data-locked="true"]')).toBeNull();
    expect(screen.getByTestId('account-profile-week-start').closest('[data-locked="true"]')).toBeNull();
    expect(screen.getByTestId('account-profile-save')).toBeTruthy();
  });

  it('without the prop (the web) nothing is greyed and the fields are inputs', () => {
    draw();

    expect(screen.queryByTestId('account-profile-identity-locked')).toBeNull();
    expect(document.querySelector('[data-locked="true"]')).toBeNull();
    expect(document.querySelector('[aria-disabled]')).toBeNull();
    expect(screen.getByTestId('account-profile-full-name')).toBeTruthy();
  });
});

describe('the Anthropic consent row', () => {
  const WORDS = { aiConsent: 'Allow AI to use Anthropic’s Claude', aiConsentOn: 'You allowed it.', aiConsentOff: 'Nothing is sent.', aiConsentWithdraw: 'Withdraw permission' };

  it('is drawn only for a host that wires it', () => {
    draw();

    expect(screen.queryByTestId('account-profile-ai-consent')).toBeNull();
  });

  it('says it is allowed and offers Withdraw, which calls back', () => {
    const onWithdrawAiConsent = vi.fn();
    draw({ person: { ...PERSON, aiConsent: true }, labels: { ...LABELS, ...WORDS }, onWithdrawAiConsent });

    expect(screen.getByText(WORDS.aiConsentOn)).toBeTruthy();
    fireEvent.click(screen.getByTestId('account-profile-ai-consent-withdraw'));

    expect(onWithdrawAiConsent).toHaveBeenCalledTimes(1);
  });

  it('says nothing is sent, and offers no Withdraw, when it is not allowed', () => {
    draw({ person: { ...PERSON, aiConsent: false }, labels: { ...LABELS, ...WORDS }, onWithdrawAiConsent: vi.fn() });

    expect(screen.getByText(WORDS.aiConsentOff)).toBeTruthy();
    expect(screen.queryByTestId('account-profile-ai-consent-withdraw')).toBeNull();
  });
});

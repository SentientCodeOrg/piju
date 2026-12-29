/**
 * Account › Notifications, the full page — see `Appearance.test.tsx` (this
 * directory) for why `@inertiajs/react` is mocked.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { reload } = vi.hoisted(() => ({ reload: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { reload } }));

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import { clearAllDrafts } from '../../../settings/drafts';
import { forgetSettingsOpen } from '../../../settings/open';
import Notifications from '../Notifications';

const PROPS = {
  title: 'Notifications',
  url: '/account/notifications',
  flash: null,
  events: [
    { key: 'assigned', label: 'A task is assigned to you' },
    { key: 'reminder', label: 'A reminder for one of your tasks is due' },
  ],
  channels: [
    { key: 'internal', label: 'In the app' },
    { key: 'email', label: 'Email' },
  ],
  matrix: {
    assigned: { internal: true, email: true },
    reminder: { internal: true, email: true },
  },
  batched: { assigned: false, reminder: false },
  batchExempt: ['reminder'],
  digestEnabled: true,
  quietHours: null,
  liveHold: false,
  labels: {
    dateline: 'Yours alone — nobody else sees or changes these',
    eventsHeading: 'What reaches you',
    eventsHint: 'You are only ever told about work in spaces you can already read.',
    eventColumn: 'Event',
    batchedColumn: 'Together',
    batchedHint: 'Ticked, that event waits and arrives with the others.',
    batchedNever: 'Reminders always arrive on their own, at the time you set.',
    quietHeading: 'Quiet hours',
    quietHint: 'The grid above says whether you are told. This says when.',
    quietLabel: 'Hold email during these hours',
    quietFromLabel: 'From',
    quietToLabel: 'Until',
    quietHeld: 'Nothing is dropped.',
    quietReminder: 'Reminders are the exception.',
    liveHeading: 'Updates on screen',
    liveHint: 'The page normally redraws itself as it happens.',
    liveLabel: 'Let me decide when the screen redraws',
    liveHeld: 'Nothing is missed.',
    liveDrawer: 'A task you have open still keeps up on its own.',
    digestHeading: 'Daily digest',
    digestHint: 'One email each morning.',
    digestLabel: 'Send me the daily digest',
    save: 'Save',
  },
};

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';

  clearAllDrafts();
  forgetSettingsOpen();
  said = captureFlashes();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the masthead', () => {
  it('draws the title and the dateline chip through the app-bar portal', () => {
    render(<Notifications {...PROPS} />);

    expect(screen.getByText('Notifications')).toBeTruthy();
    expect(screen.getByText(PROPS.labels.dateline)).toBeTruthy();
  });
});

describe('the container', () => {
  it('is the same Tier B container the dialog draws', () => {
    render(<Notifications {...PROPS} />);

    expect(screen.getByTestId('account-notifications-view')).toBeTruthy();
  });
});

describe('the flash', () => {
  it('is printed once through TasksFlash.say when the controller redirected with one', () => {
    render(<Notifications {...PROPS} flash={{ message: 'Your notification settings are saved.', type: 'success' }} />);

    expect(said).toEqual([{ message: 'Your notification settings are saved.', status: 'success' }]);
  });
});

/**
 * The Calendars page: the ~25 lines the full-page route adds around the
 * container the settings dialog draws too — the masthead, the tab title, the
 * flash, and the one thing that is genuinely different on a page, the section
 * switch being an Inertia visit.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Mailbox.test.tsx`
 * does — `AppBarPage` portals into them and draws nothing when they are
 * absent, which would make an assertion on the title vacuously pass.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED WHOLE, because this file reaches it twice
 * over: directly for `router.get`, and through
 * `resources/js/web/settings/answers.ts`, which imports the same router for
 * the avatar branch it will one day take.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import CalendarFeedsScreen from '../CalendarFeeds';
import { clearAllDrafts } from '../../../settings/drafts';
import type { CalendarFeedsProps } from '../../../settings/tabs/CalendarFeeds';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, reload: vi.fn(), post: vi.fn() } }));

let said: SaidFlash[];

function props(over: Partial<CalendarFeedsProps> = {}): CalendarFeedsProps {
  return {
    title: 'Calendars',
    dateline: 'Yours alone. Nobody else sees these.',
    url: '/account/calendar-feeds',
    bodyClass: 'tasks-page',
    flash: null,
    section: 'feeds',
    sections: [
      { key: 'feeds', label: 'Calendar feeds', icon: 'fas fa-arrow-up-from-bracket' },
      { key: 'subscribe', label: 'Subscribed calendars', icon: 'fas fa-cloud-arrow-down' },
      { key: 'google', label: 'Google Calendar', icon: 'fa-brands fa-google' },
    ],
    labels: {
      sections: 'Calendars',
      save: 'Save',
      copy: 'Copy',
      copied: 'Address copied',
      confirmTitle: 'Are you sure?',
      confirmCancel: 'Cancel',
    },
    feeds: {
      intro: 'Publish your work.',
      securityNote: 'These are credentials.',
      empty: 'Nothing yet.',
      addressLabel: 'Address',
      subscribeHint: 'Paste it into your client.',
      subscribeLabel: 'Subscribe',
      googleLabel: 'Add to Google Calendar',
      nameLabel: 'Name',
      includeCompletedLabel: 'Include finished work',
      timeBlocksLabel: 'Include my time blocks',
      timeBlocksHint: 'They go out as busy time.',
      timeBlocksAvailable: false,
      regenerateLabel: 'Re-issue',
      regenerateHint: 'Re-issuing breaks every client on the old one.',
      revokeLabel: 'Revoke',
      revokeConfirm: 'Revoke this address?',
      atLimit: true,
      limitReached: 'You are at 20.',
      rows: [],
      create: null,
    },
    subscribe: null,
    google: null,
    ...over,
  };
}

beforeEach(() => {
  clearAllDrafts();
  get.mockReset();

  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';

  said = captureFlashes();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the calendars page', () => {
  it('names itself in the bar and in the tab', () => {
    render(<CalendarFeedsScreen {...props()} />);

    expect(screen.getByText('Calendars')).toBeTruthy();
    expect(screen.getByText('Yours alone. Nobody else sees these.')).toBeTruthy();
    expect(document.title.startsWith('Calendars')).toBe(true);
  });

  it('draws the container the dialog draws, not a second implementation of it', () => {
    render(<CalendarFeedsScreen {...props()} />);

    expect(screen.getByTestId('calendar-feeds-section')).toBeTruthy();
    expect(screen.getByTestId('calendar-feeds-empty').textContent).toBe('Nothing yet.');
  });

  it('makes the section switch a visit, so the address bar keeps up', () => {
    render(<CalendarFeedsScreen {...props()} />);

    fireEvent.click(screen.getByTestId('calendar-section-google'));

    expect(get).toHaveBeenCalledWith('/account/calendar-feeds?section=google');
  });

  it('says the flash the redirect left behind, once', () => {
    render(<CalendarFeedsScreen {...props({ flash: { message: 'Feed revoked.', type: 'success' } })} />);

    expect(said).toEqual([{ message: 'Feed revoked.', status: 'success' }]);
  });
});

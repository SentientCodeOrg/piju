/**
 * The Calendars tab's view: which section is drawn, the empty and at-limit
 * states each section has, the two branches of the create-feed form's kind
 * switch, the Google section's four states, and the highlight the settings
 * search hands it.
 *
 * ⚠️ EVERY STRING HERE IS INVENTED, NOT READ FROM A LANG FILE. The view
 * translates nothing — the controller finishes every sentence — so a test that
 * built its expectation with the same helper the component used would be
 * comparing a value with itself.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../resources/js/tokens';
import {
  CalendarFeedsView,
  FeedCard,
  HIGHLIGHTS,
  SubscriptionCard,
  type CalendarFeedsViewProps,
  type FeedCreateProps,
  type GoogleAccountFacts,
  type GoogleSectionProps,
  type SubscribeSectionProps,
} from '../../components/settings/CalendarFeedsView';

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)` — `EmailView.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const LABELS = {
  sections: 'Calendars',
  save: 'Save',
  copy: 'Copy',
  copied: 'Address copied',
  confirmTitle: 'Are you sure?',
  confirmCancel: 'Cancel',
};

const SECTIONS = [
  { key: 'feeds', label: 'Calendar feeds' },
  { key: 'subscribe', label: 'Subscribed calendars' },
  { key: 'google', label: 'Google Calendar' },
];

function createFeed(over: Partial<FeedCreateProps> = {}): FeedCreateProps {
  return {
    heading: 'A new address',
    kindLabel: 'What this feed answers with',
    kinds: [
      { value: 'mine', label: 'My own tasks' },
      { value: 'space', label: 'A board' },
    ],
    scopeLabel: 'Which of your tasks',
    scopes: [{ value: 'all', label: 'Everything on my plate' }],
    spaceLabel: 'Which board',
    spaces: [{ value: '13', label: 'Ops' }],
    nameLabel: 'Name',
    namePlaceholder: 'My tasks',
    nameHint: 'Only you see this.',
    includeCompletedLabel: 'Include finished work',
    includeCompletedHint: 'The last 60 days of it.',
    timeBlocksLabel: 'Include my time blocks',
    timeBlocksHint: 'They go out as busy time.',
    timeBlocksAvailable: true,
    submitLabel: 'Mint the address',
    values: {
      kind: 'mine',
      scope: 'all',
      space_id: '13',
      name: '',
      include_completed: false,
      include_time_blocks: false,
    },
    errors: {},
    onKind: vi.fn(),
    onScope: vi.fn(),
    onSpace: vi.fn(),
    onName: vi.fn(),
    onIncludeCompleted: vi.fn(),
    onIncludeTimeBlocks: vi.fn(),
    onSubmit: vi.fn(),
    processing: false,
    ...over,
  };
}

function feedsSection(over: Partial<CalendarFeedsViewProps['feeds']> = {}) {
  return {
    intro: 'Publish your work to a calendar client.',
    securityNote: 'Whoever holds one of these reads your tasks with no sign-in.',
    empty: 'You have no addresses yet.',
    atLimit: false,
    limitReached: 'You are at the ceiling of 20.',
    cards: [],
    create: createFeed(),
    ...over,
  } as NonNullable<CalendarFeedsViewProps['feeds']>;
}

function subscribeSection(over: Partial<SubscribeSectionProps> = {}): SubscribeSectionProps {
  return {
    intro: 'Read a published calendar.',
    securityNote: 'That address is a credential too.',
    empty: 'You have subscribed to nothing.',
    autoNote: 'These refresh themselves.',
    atLimit: false,
    limitReached: 'You are at the ceiling of 10.',
    cards: [],
    create: {
      heading: 'Subscribe to a calendar',
      urlLabel: 'Address',
      urlPlaceholder: 'https://…/calendar.ics',
      urlHint: 'The published .ics, not the web page.',
      nameLabel: 'Name',
      nameHint: 'Only you see this.',
      whereToFind: 'Look for "publish" in your provider.',
      submitLabel: 'Subscribe',
      values: { url: '', name: '' },
      errors: {},
      onUrl: vi.fn(),
      onName: vi.fn(),
      onSubmit: vi.fn(),
      processing: false,
    },
    ...over,
  };
}

function googleAccount(over: Partial<GoogleAccountFacts> = {}): GoogleAccountFacts {
  return {
    id: 1,
    email: 'you@example.org',
    summary: 'you@example.org',
    usable: true,
    reconnectNeeded: null,
    error: null,
    calendars: [],
    ...over,
  };
}

function googleSection(over: Partial<GoogleSectionProps> = {}): GoogleSectionProps {
  return {
    heading: 'Google Calendar',
    anchor: 'calendar-google',
    intro: 'Your meetings, beside your deadlines.',
    configured: true,
    notConfigured: null,
    connect: <a href="/account/google-calendar/connect">Connect</a>,
    reconnect: (accountId: number) => <a href={`/account/google-calendar/connect#${accountId}`}>Reconnect</a>,
    accounts: [],
    atLimit: false,
    atLimitNote: null,
    calendarsLabel: 'Which calendars are drawn',
    calendarsHint: 'Only the ticked ones.',
    calendarsSave: 'Save the calendars',
    shown: [],
    onToggleCalendar: vi.fn(),
    onSaveCalendars: vi.fn(),
    savingCalendars: false,
    autoNote: 'This refreshes itself.',
    refreshLabel: 'Refresh now',
    onRefresh: vi.fn(),
    isRefreshing: () => false,
    disconnectLabel: 'Disconnect',
    disconnectConfirm: 'Disconnect this Google account?',
    confirmingId: null,
    onAskDisconnect: vi.fn(),
    onDisconnect: vi.fn(),
    onCancelDisconnect: vi.fn(),
    revokeNote: 'This does not revoke the grant at Google.',
    ...over,
  };
}

function draw(over: Partial<CalendarFeedsViewProps> = {}) {
  return render(
    <CalendarFeedsView
      section="feeds"
      sections={SECTIONS}
      labels={LABELS}
      onSection={vi.fn()}
      feeds={feedsSection()}
      {...over}
    />
  );
}

describe('the section switcher', () => {
  it('draws all three and marks the one on screen', () => {
    draw({ section: 'subscribe', feeds: null, subscribe: subscribeSection() });

    expect(screen.getByTestId('calendar-section-feeds')).toBeTruthy();
    expect(screen.getByTestId('calendar-section-subscribe').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('calendar-section-google').getAttribute('aria-selected')).toBe('false');
  });

  it('asks for a move rather than swapping a panel in place', () => {
    const onSection = vi.fn();

    draw({ onSection });
    fireEvent.click(screen.getByTestId('calendar-section-google'));

    expect(onSection).toHaveBeenCalledWith('google');
  });

  it('does not claim a tablist, because these are navigations', () => {
    draw();

    expect(screen.queryByRole('tablist')).toBeNull();
  });
});

describe('the feeds section', () => {
  it('says so when there is not one address yet', () => {
    draw();

    expect(screen.getByTestId('calendar-feeds-empty').textContent).toBe('You have no addresses yet.');
  });

  it('draws the cards it is handed instead of the empty line', () => {
    draw({ feeds: feedsSection({ cards: [<div key="one">a card</div>] }) });

    expect(screen.queryByTestId('calendar-feeds-empty')).toBeNull();
    expect(screen.getByText('a card')).toBeTruthy();
  });

  it('swaps the create card for the ceiling sentence at the limit', () => {
    draw({ feeds: feedsSection({ atLimit: true, create: null }) });

    expect(screen.getByTestId('calendar-feeds-limit').textContent).toBe('You are at the ceiling of 20.');
    expect(screen.queryByTestId('calendar-feeds-new')).toBeNull();
  });

  it('asks the scope question for a personal feed and the board question for a board one', () => {
    const { rerender } = draw();

    expect(screen.getByTestId('calendar-feeds-new-scope')).toBeTruthy();
    expect(screen.queryByTestId('calendar-feeds-new-space')).toBeNull();

    rerender(
      <CalendarFeedsView
        section="feeds"
        sections={SECTIONS}
        labels={LABELS}
        onSection={vi.fn()}
        feeds={feedsSection({
          create: createFeed({
            values: {
              kind: 'space',
              scope: 'all',
              space_id: '13',
              name: '',
              include_completed: false,
              include_time_blocks: false,
            },
          }),
        })}
      />
    );

    expect(screen.getByTestId('calendar-feeds-new-space')).toBeTruthy();
    expect(screen.queryByTestId('calendar-feeds-new-scope')).toBeNull();
  });

  it('draws no time-block switch on an instance that has not migrated', () => {
    draw({ feeds: feedsSection({ create: createFeed({ timeBlocksAvailable: false }) }) });

    expect(screen.queryByTestId('calendar-feeds-new-blocks')).toBeNull();
    expect(screen.getByTestId('calendar-feeds-new-completed')).toBeTruthy();
  });
});

describe('a feed card', () => {
  function card(over: Partial<React.ComponentProps<typeof FeedCard>> = {}) {
    return render(
      <FeedCard
        name="Ops calendar"
        summary="A board · never fetched"
        addressLabel="Address"
        url="https://piju.test/feed/abc.ics"
        subscribeHint="Paste it into your calendar client."
        links={<a href="webcal://piju.test/feed/abc.ics">Subscribe</a>}
        copyLabel="Copy"
        copiedLabel="Address copied"
        copied={false}
        onCopy={vi.fn()}
        nameLabel="Name"
        includeCompletedLabel="Include finished work"
        timeBlocksLabel="Include my time blocks"
        timeBlocksHint="They go out as busy time."
        timeBlocksAvailable
        values={{ name: 'Ops calendar', include_completed: false, include_time_blocks: false }}
        errors={{}}
        onName={vi.fn()}
        onIncludeCompleted={vi.fn()}
        onIncludeTimeBlocks={vi.fn()}
        saveLabel="Save"
        onSave={vi.fn()}
        processing={false}
        regenerateLabel="Re-issue"
        regenerateHint="Re-issuing breaks every client using the old one."
        onRegenerate={vi.fn()}
        revokeLabel="Revoke"
        revokeConfirm="Revoke this address?"
        confirmTitle="Are you sure?"
        confirmCancel="Cancel"
        confirming={false}
        onAskRevoke={vi.fn()}
        onRevoke={vi.fn()}
        onCancelRevoke={vi.fn()}
        testID="feed-1"
        {...over}
      />
    );
  }

  it('draws the whole address and the links it was handed', () => {
    card();

    expect(screen.getByText('https://piju.test/feed/abc.ics')).toBeTruthy();
    expect(screen.getByText('Subscribe')).toBeTruthy();
  });

  it('swaps the copy label once the container says it landed', () => {
    const { rerender } = card();

    expect(screen.getByText('Copy')).toBeTruthy();

    rerender(
      <FeedCard
        name="Ops calendar"
        summary="A board · never fetched"
        addressLabel="Address"
        url="https://piju.test/feed/abc.ics"
        subscribeHint="Paste it into your calendar client."
        copyLabel="Copy"
        copiedLabel="Address copied"
        copied
        onCopy={vi.fn()}
        nameLabel="Name"
        includeCompletedLabel="Include finished work"
        timeBlocksLabel="Include my time blocks"
        timeBlocksHint="They go out as busy time."
        timeBlocksAvailable
        values={{ name: 'Ops calendar', include_completed: false, include_time_blocks: false }}
        errors={{}}
        onName={vi.fn()}
        onIncludeCompleted={vi.fn()}
        onIncludeTimeBlocks={vi.fn()}
        saveLabel="Save"
        onSave={vi.fn()}
        processing={false}
        regenerateLabel="Re-issue"
        regenerateHint="Re-issuing breaks every client using the old one."
        onRegenerate={vi.fn()}
        revokeLabel="Revoke"
        revokeConfirm="Revoke this address?"
        confirmTitle="Are you sure?"
        confirmCancel="Cancel"
        confirming={false}
        onAskRevoke={vi.fn()}
        onRevoke={vi.fn()}
        onCancelRevoke={vi.fn()}
        testID="feed-1"
      />
    );

    expect(screen.getByText('Address copied')).toBeTruthy();
  });

  it('asks before revoking, and re-issues without asking', () => {
    const onAskRevoke = vi.fn();
    const onRegenerate = vi.fn();

    card({ onAskRevoke, onRegenerate });

    fireEvent.click(screen.getByTestId('feed-1-regenerate'));
    expect(onRegenerate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('feed-1-revoke'));
    expect(onAskRevoke).toHaveBeenCalledTimes(1);
    // The panel is the container's state, so nothing is confirmed by the ask.
    expect(screen.queryByText('Revoke this address?')).toBeNull();
  });

  it('draws the revoke confirmation when the container opens it', () => {
    card({ confirming: true });

    expect(screen.getByText('Revoke this address?')).toBeTruthy();
  });

  it('draws a field error against the name', () => {
    card({ errors: { name: 'That name is too long.' } });

    expect(screen.getByText('That name is too long.')).toBeTruthy();
  });

  it('hides the time-block switch where the save cannot honour it', () => {
    card({ timeBlocksAvailable: false });

    expect(screen.queryByTestId('feed-1-blocks')).toBeNull();
  });

  it('draws `browserFallback` instead of the address and its links when `url` is absent — the bearer mirror never sends one', () => {
    card({
      url: undefined,
      links: <a href="webcal://piju.test/feed/abc.ics">Subscribe</a>,
      browserFallback: <button type="button">Show in your browser</button>,
    });

    expect(screen.getByText('Show in your browser')).toBeTruthy();
    expect(screen.queryByText('https://piju.test/feed/abc.ics')).toBeNull();
    // The links passed alongside `url` never draw either — the whole slot is `browserFallback`'s, not a partial mix of both.
    expect(screen.queryByText('Subscribe')).toBeNull();
  });

  it('draws nothing in the address slot when `url` is absent and no `browserFallback` was given', () => {
    card({ url: undefined, links: <a href="webcal://piju.test/feed/abc.ics">Subscribe</a>, browserFallback: undefined });

    expect(screen.queryByText('https://piju.test/feed/abc.ics')).toBeNull();
    expect(screen.queryByText('Subscribe')).toBeNull();
  });
});

describe('a subscription card', () => {
  function card(over: Partial<React.ComponentProps<typeof SubscriptionCard>> = {}) {
    return render(
      <SubscriptionCard
        name="Holidays"
        host="calendar.example.org"
        hostNote={null}
        synced="Last read 01/09/2026 09:00"
        error={null}
        nameLabel="Name"
        colourLabel="Colour"
        colours={['#4285f4', '#0b8043']}
        shownLabel="Draw this on the grid"
        shownHint="Hiding one removes its events."
        values={{ name: 'Holidays', color: '#4285f4', is_shown: true }}
        errors={{}}
        onName={vi.fn()}
        onColour={vi.fn()}
        onShown={vi.fn()}
        saveLabel="Save"
        onSave={vi.fn()}
        processing={false}
        refreshLabel="Refresh"
        onRefresh={vi.fn()}
        deleteLabel="Remove"
        deleteConfirm="Remove this calendar?"
        confirmTitle="Are you sure?"
        confirmCancel="Cancel"
        confirming={false}
        onAskDelete={vi.fn()}
        onDelete={vi.fn()}
        onCancelDelete={vi.fn()}
        testID="sub-3"
        {...over}
      />
    );
  }

  it('draws the host and never anything longer', () => {
    card();

    expect(screen.getByText('calendar.example.org')).toBeTruthy();
    expect(screen.getByText('Last read 01/09/2026 09:00')).toBeTruthy();
  });

  it('says so instead when the stored address will not decrypt', () => {
    card({ host: null, hostNote: 'That address can no longer be read. Paste it again.' });

    expect(screen.getByTestId('sub-3-unreadable').textContent).toBe(
      'That address can no longer be read. Paste it again.'
    );
  });

  it('draws a dead address loudly', () => {
    card({ error: 'That address did not answer with a calendar.' });

    expect(screen.getByTestId('sub-3-error')).toBeTruthy();
  });

  it('picks a colour from the closed list', () => {
    const onColour = vi.fn();

    card({ onColour });
    fireEvent.click(screen.getByTestId('sub-3-colour-#0b8043'));

    expect(onColour).toHaveBeenCalledWith('#0b8043');
  });
});

describe('the google section', () => {
  it('says an instance with no OAuth client is a state, not an error', () => {
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({ configured: false, notConfigured: 'PiJu has no Google client set up.' }),
    });

    expect(screen.getByTestId('calendar-google-unconfigured')).toBeTruthy();
    expect(screen.queryByText('Connect')).toBeNull();
  });

  it('offers the consent-screen link when there is no account yet', () => {
    draw({ section: 'google', feeds: null, google: googleSection() });

    expect(screen.getByText('Connect')).toBeTruthy();
    expect(screen.queryByTestId('calendar-google-account-1')).toBeNull();
  });

  it('draws one card per account, titled by its email', () => {
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        accounts: [
          googleAccount({ id: 1, email: 'work@example.org' }),
          googleAccount({ id: 2, email: 'home@example.org' }),
        ],
      }),
    });

    expect(screen.getByTestId('calendar-google-account-1')).toBeTruthy();
    expect(screen.getByTestId('calendar-google-account-2')).toBeTruthy();
    expect(screen.getByText('work@example.org')).toBeTruthy();
    expect(screen.getByText('home@example.org')).toBeTruthy();
  });

  it('titles the one email-less account by the section heading, not a blank string', () => {
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({ heading: 'Google Calendar', accounts: [googleAccount({ id: 3, email: '' })] }),
    });

    // `SettingsGroup`'s title lands in the card's own heading text.
    expect(screen.getAllByText('Google Calendar').length).toBeGreaterThan(1);
  });

  it('is loud about a grant that is gone, and offers no refresh for it', () => {
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        accounts: [
          googleAccount({
            summary: 'you@example.org · never read',
            usable: false,
            reconnectNeeded: 'That grant is gone. Connect it again.',
          }),
        ],
      }),
    });

    expect(screen.getByTestId('calendar-google-reconnect-needed-1')).toBeTruthy();
    expect(screen.queryByTestId('calendar-google-refresh-1')).toBeNull();
    expect(screen.getByText('Reconnect')).toBeTruthy();
  });

  it('offers no Reconnect on an instance with no OAuth client, however many accounts it already has', () => {
    // ⚠️ THE BUG THIS GUARDS. `configured` is about the client, not about
    // whether a grant already exists — an instance whose OAuth client was
    // removed AFTER accounts were linked must not offer a Reconnect link
    // that lands on a flash saying no client is configured.
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        configured: false,
        notConfigured: 'PiJu has no Google client set up.',
        accounts: [googleAccount({ id: 1, email: 'you@example.org' })],
      }),
    });

    expect(screen.getByTestId('calendar-google-account-1')).toBeTruthy();
    expect(screen.queryByText('Reconnect')).toBeNull();
  });

  it('draws each calendar with its switch reading the shown list', () => {
    const onToggleCalendar = vi.fn();

    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        accounts: [
          googleAccount({
            calendars: [
              { id: 7, name: 'Work', colour: '#4285f4', isShown: true, tag: 'Main' },
              { id: 8, name: 'Family', colour: null, isShown: false, tag: null },
            ],
          }),
        ],
        shown: [7],
        onToggleCalendar,
      }),
    });

    expect((screen.getByRole('switch', { name: 'Work' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('switch', { name: 'Family' }) as HTMLInputElement).checked).toBe(false);

    fireEvent.click(screen.getByRole('switch', { name: 'Family' }));
    expect(onToggleCalendar).toHaveBeenCalledWith(8, true);
  });

  /**
   * ⚠️ THE TRACK/THUMB COLOURS ARE INLINE, NOT AN ATOMIC CLASS — see
   * `packages/ui/__tests__/primitives.test.tsx`'s own note on why this reads
   * `.style.backgroundColor` off the track/thumb siblings rather than
   * `getComputedStyle`. The third `Switch` on the settings pages, after
   * `Toggle` and `Matrix`: without the colour props it draws react-native-web's
   * default blue, not the workspace's accent.
   */
  it('paints each calendar switch with the accent, on and off', () => {
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        accounts: [
          googleAccount({
            calendars: [
              { id: 7, name: 'Work', colour: '#4285f4', isShown: true, tag: 'Main' },
              { id: 8, name: 'Family', colour: null, isShown: false, tag: null },
            ],
          }),
        ],
        shown: [7],
      }),
    });

    const shownWrapper = screen.getByRole('switch', { name: 'Work' }).parentElement as HTMLElement;
    const hiddenWrapper = screen.getByRole('switch', { name: 'Family' }).parentElement as HTMLElement;
    const shownTrack = shownWrapper.children[0] as HTMLElement;
    const hiddenTrack = hiddenWrapper.children[0] as HTMLElement;
    const shownThumb = shownWrapper.children[1] as HTMLElement;
    const hiddenThumb = hiddenWrapper.children[1] as HTMLElement;

    expect(shownTrack.style.backgroundColor).toBe(rgb(light.accent));
    expect(hiddenTrack.style.backgroundColor).toBe(rgb(light['line-strong']));
    expect(shownThumb.style.backgroundColor).toBe(rgb(light.surface));
    expect(hiddenThumb.style.backgroundColor).toBe(rgb(light.surface));
  });

  it('asks before disconnecting, scoped to the account that was asked', () => {
    const onAskDisconnect = vi.fn();

    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        accounts: [googleAccount({ id: 1 }), googleAccount({ id: 2, email: 'home@example.org' })],
        onAskDisconnect,
      }),
    });

    fireEvent.click(screen.getByTestId('calendar-google-disconnect-2'));

    expect(onAskDisconnect).toHaveBeenCalledWith(2);
    expect(screen.queryByText('Disconnect this Google account?')).toBeNull();
  });

  it('opens only the confirmed account\'s panel, and calls onDisconnect with its id', () => {
    const onDisconnect = vi.fn();

    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        accounts: [googleAccount({ id: 1 }), googleAccount({ id: 2, email: 'home@example.org' })],
        confirmingId: 2,
        onDisconnect,
      }),
    });

    expect(screen.queryByTestId('calendar-google-disconnect-confirm-1')).toBeNull();
    const panel = screen.getByTestId('calendar-google-disconnect-confirm-2');

    fireEvent.click(within(panel).getByRole('button', { name: 'Disconnect' }));
    expect(onDisconnect).toHaveBeenCalledWith(2);
  });

  it('disables only the refreshing account\'s own button', () => {
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        accounts: [googleAccount({ id: 1 }), googleAccount({ id: 2, email: 'home@example.org' })],
        isRefreshing: (accountId) => accountId === 2,
      }),
    });

    expect((screen.getByTestId('calendar-google-refresh-1') as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId('calendar-google-refresh-2') as HTMLButtonElement).disabled).toBe(true);
  });

  it('leaves BOTH accounts busy independently — one overlapping refresh cannot clear the other\'s flag', () => {
    // ⚠️ THE BUG THIS GUARDS. A single `refreshingId` let account 2's own
    // `.finally()` race account 1's and blank the id while account 1's own
    // request was still outstanding. `isRefreshing` is a predicate exactly so
    // two accounts can be true at once.
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        accounts: [googleAccount({ id: 1 }), googleAccount({ id: 2, email: 'home@example.org' })],
        isRefreshing: (accountId) => accountId === 1 || accountId === 2,
      }),
    });

    expect((screen.getByTestId('calendar-google-refresh-1') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('calendar-google-refresh-2') as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers the connect link whenever configured and under the cap, whatever the account count', () => {
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({ accounts: [googleAccount()] }),
    });

    // ⚠️ THE LINK'S OWN WORDS ARE TIER B'S — "Connect Google Calendar" for a
    // reader with none and "Link another Google account" for a reader with
    // one are the same control, and Tier A is handed the finished node.
    expect(screen.getByText('Connect')).toBeTruthy();
  });

  it('hides the link-another link at the cap and says so instead', () => {
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        accounts: [googleAccount()],
        atLimit: true,
        atLimitNote: 'You have reached the limit of 5 accounts.',
      }),
    });

    expect(screen.queryByText('Connect')).toBeNull();
    expect(screen.getByTestId('calendar-google-limit').textContent).toBe('You have reached the limit of 5 accounts.');
  });

  it('draws Save calendars once, after the last account, only when one of them has a calendar', () => {
    const { rerender } = draw({
      section: 'google',
      feeds: null,
      google: googleSection({ accounts: [googleAccount({ id: 1 }), googleAccount({ id: 2, email: 'home@example.org' })] }),
    });

    expect(screen.queryByTestId('calendar-google-calendars-save')).toBeNull();

    rerender(
      <CalendarFeedsView
        section="google"
        sections={SECTIONS}
        labels={LABELS}
        onSection={vi.fn()}
        feeds={null}
        google={googleSection({
          accounts: [
            googleAccount({ id: 1 }),
            googleAccount({
              id: 2,
              email: 'home@example.org',
              calendars: [{ id: 9, name: 'Home', colour: null, isShown: true, tag: null }],
            }),
          ],
        })}
      />
    );

    expect(screen.getAllByTestId('calendar-google-calendars-save').length).toBe(1);
  });

  it('prints calendarsHint, autoNote and revokeNote once for the section, not once per account', () => {
    // ⚠️ THE BUG THIS GUARDS. These three used to live inside the accounts
    // `.map()`; five linked accounts printed each sentence five times, and
    // `calendarsHint` literally reads "across every account you have
    // linked" — a statement about the section, never about one card.
    draw({
      section: 'google',
      feeds: null,
      google: googleSection({
        accounts: [
          googleAccount({
            id: 1,
            email: 'work@example.org',
            calendars: [{ id: 7, name: 'Work', colour: '#4285f4', isShown: true, tag: null }],
          }),
          googleAccount({
            id: 2,
            email: 'home@example.org',
            calendars: [{ id: 8, name: 'Home', colour: null, isShown: false, tag: null }],
          }),
        ],
      }),
    });

    expect(screen.getAllByText('Only the ticked ones.').length).toBe(1);
    expect(screen.getAllByText('This refreshes itself.').length).toBe(1);
    expect(screen.getAllByText('This does not revoke the grant at Google.').length).toBe(1);
  });

  it('says nothing about refreshing or disconnecting when there is no account to do either to', () => {
    draw({ section: 'google', feeds: null, google: googleSection({ accounts: [] }) });

    expect(screen.queryByText('This refreshes itself.')).toBeNull();
    expect(screen.queryByText('This does not revoke the grant at Google.')).toBeNull();
    expect(screen.queryByText('Only the ticked ones.')).toBeNull();
  });
});

describe('the highlight', () => {
  it('names exactly the anchors the settings index carries for this tab', () => {
    expect([...HIGHLIGHTS]).toEqual(['calendar-google']);
  });

  it('tones the google block when the search hit named it, and only then', () => {
    const { rerender } = draw({ section: 'google', feeds: null, google: googleSection() });

    expect(screen.queryByTestId('calendar-google-highlight')).toBeNull();

    rerender(
      <CalendarFeedsView
        section="google"
        sections={SECTIONS}
        labels={LABELS}
        onSection={vi.fn()}
        feeds={null}
        google={googleSection()}
        highlight="calendar-google"
      />
    );

    expect(screen.getByTestId('calendar-google-highlight')).toBeTruthy();
  });

  it('ignores an anchor that belongs to another tab', () => {
    draw({ section: 'google', feeds: null, google: googleSection(), highlight: 'mail-address' });

    expect(screen.queryByTestId('calendar-google-highlight')).toBeNull();
  });
});

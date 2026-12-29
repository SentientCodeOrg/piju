/**
 * The Calendars tab's container: the transport, the clipboard, the section
 * move, and what a write's answer does to the section under it.
 *
 * ⚠️ `fetch` IS STUBBED PER TEST, the way `useSettingsForm.test.ts` stubs it —
 * this container is the only thing under test here that talks to the network,
 * and every write in the product's settings goes through exactly one path.
 *
 * ⚠️ DRAFTS ARE MODULE STATE AND ARE CLEARED BETWEEN TESTS. `drafts.ts` keeps
 * one entry per form key for the life of the page, on purpose; a test that
 * left one behind would seed the next test's form with the previous one's
 * typing.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAllDrafts } from '../../drafts';
import CalendarFeeds, { type CalendarFeedsProps } from '../CalendarFeeds';

const LABELS = {
  sections: 'Calendars',
  save: 'Save',
  copy: 'Copy',
  copied: 'Address copied',
  confirmTitle: 'Are you sure?',
  confirmCancel: 'Cancel',
};

const SECTIONS = [
  { key: 'feeds', label: 'Calendar feeds', icon: 'fas fa-arrow-up-from-bracket' },
  { key: 'subscribe', label: 'Subscribed calendars', icon: 'fas fa-cloud-arrow-down' },
  { key: 'google', label: 'Google Calendar', icon: 'fa-brands fa-google' },
];

function feedsProps(over: Partial<CalendarFeedsProps> = {}): CalendarFeedsProps {
  return {
    title: 'Calendars',
    dateline: 'Yours alone',
    url: '/account/calendar-feeds',
    bodyClass: 'tasks-page',
    flash: null,
    section: 'feeds',
    sections: SECTIONS,
    labels: LABELS,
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
      timeBlocksAvailable: true,
      regenerateLabel: 'Re-issue',
      regenerateHint: 'Re-issuing breaks every client on the old one.',
      revokeLabel: 'Revoke',
      revokeConfirm: 'Revoke this address?',
      atLimit: false,
      limitReached: 'You are at 20.',
      rows: [
        {
          id: 4,
          name: 'Ops calendar',
          summary: 'A board · never fetched',
          url: 'https://piju.test/feed/abc.ics',
          webcal: 'webcal://piju.test/feed/abc.ics',
          googleUrl: 'https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fpiju.test%2Ffeed%2Fabc.ics',
          includeCompleted: false,
          includeTimeBlocks: false,
          updateUrl: '/account/calendar-feeds/4',
          regenerateUrl: '/account/calendar-feeds/4/regenerate',
          deleteUrl: '/account/calendar-feeds/4/delete',
        },
      ],
      create: {
        heading: 'A new address',
        action: '/account/calendar-feeds',
        kindLabel: 'What it answers with',
        kinds: [
          { value: 'mine', label: 'My own tasks' },
          { value: 'space', label: 'A board' },
        ],
        scopeLabel: 'Which of your tasks',
        scopes: [{ value: 'all', label: 'Everything on my plate' }],
        spaceLabel: 'Which board',
        spaces: [{ value: '13', label: 'Ops' }],
        namePlaceholder: 'My tasks',
        nameHint: 'Only you see this.',
        includeCompletedHint: 'The last 60 days.',
        submitLabel: 'Mint it',
      },
    },
    subscribe: null,
    google: null,
    ...over,
  };
}

function googleAccountRow(over: Partial<NonNullable<CalendarFeedsProps['google']>['accounts'][number]> = {}) {
  return {
    id: 1,
    email: 'you@example.org',
    summary: 'you@example.org',
    usable: true,
    reconnectNeeded: null,
    error: null,
    calendars: [
      { id: 7, name: 'Work', colour: '#4285f4', isShown: true, tag: 'Main' },
      { id: 8, name: 'Family', colour: null, isShown: false, tag: null },
    ],
    ...over,
  };
}

function googleProps(over: Partial<NonNullable<CalendarFeedsProps['google']>> = {}): CalendarFeedsProps {
  return feedsProps({
    section: 'google',
    feeds: null,
    google: {
      heading: 'Google Calendar',
      anchor: 'calendar-google',
      intro: 'Your meetings beside your deadlines.',
      configured: true,
      notConfigured: null,
      connectUrl: '/account/google-calendar/connect',
      connectLabel: 'Connect',
      addLabel: 'Link another account',
      reconnectLabel: 'Reconnect',
      atLimit: false,
      atLimitNote: null,
      accounts: [googleAccountRow()],
      calendarsLabel: 'Which calendars are drawn',
      calendarsHint: 'Only the ticked ones.',
      calendarsSave: 'Save the calendars',
      calendarsAction: '/account/google-calendar/calendars',
      autoNote: 'This refreshes itself.',
      refreshLabel: 'Refresh now',
      refreshAction: '/account/google-calendar/refresh',
      disconnectLabel: 'Disconnect',
      disconnectConfirm: 'Disconnect this account?',
      disconnectAction: '/account/google-calendar/disconnect',
      revokeNote: 'This does not revoke the grant at Google.',
      ...over,
    },
  });
}

function jsonResponse(body: unknown, init: { status?: number; ok?: boolean } = {}) {
  return {
    ok: init.ok ?? (init.status ?? 200) < 400,
    status: init.status ?? 200,
    statusText: 'OK',
    json: () => Promise.resolve(body),
  };
}

beforeEach(() => {
  clearAllDrafts();
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The body of the nth fetch, as the plain object a Laravel request would see. */
function bodyOf(call: unknown[]): Record<string, string[]> {
  const init = call[1] as { body?: FormData };
  const out: Record<string, string[]> = {};

  for (const [key, value] of (init.body as FormData).entries()) {
    (out[key] ??= []).push(String(value));
  }

  return out;
}

describe('a write from a feed card', () => {
  it('posts through the one transport and redraws the section the answer names', async () => {
    const onAnswer = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, message: 'Feed saved.', status: 'success', section: 'feeds' }))
      .mockResolvedValueOnce(jsonResponse(feedsProps()));

    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarFeeds props={feedsProps()} onAnswer={onAnswer} />);

    fireEvent.click(screen.getByTestId('calendar-feed-4-save'));

    await waitFor(() => expect(onAnswer).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0] as [string, { method: string; headers: Record<string, string> }];

    expect(url).toBe('/account/calendar-feeds/4');
    expect(init.method).toBe('POST');
    expect(init.headers['X-Tasks-Panel']).toBe('1');
    expect(init.headers['X-CSRF-TOKEN']).toBe('the-csrf-token');
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({
      name: ['Ops calendar'],
      include_completed: ['0'],
      include_time_blocks: ['0'],
    });

    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ ok: true, message: 'Feed saved.' }));

    // The whole-page consequence this tab has: the section it was made from
    // is re-read, because the list it changed is on it.
    await waitFor(() => expect(fetchMock.mock.calls[1]?.[0]).toBe('/account/calendar-feeds?section=feeds'));
  });

  it('leaves the section alone when the write did not land', async () => {
    const onAnswer = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ ok: false, message: 'Feed not found.', status: 'danger', section: 'feeds' }));

    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarFeeds props={feedsProps()} onAnswer={onAnswer} />);
    fireEvent.click(screen.getByTestId('calendar-feed-4-save'));

    await waitFor(() => expect(onAnswer).toHaveBeenCalledTimes(1));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks before revoking and posts only once the reader confirms', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, message: null, section: 'feeds' }))
      .mockResolvedValueOnce(jsonResponse(feedsProps()));

    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarFeeds props={feedsProps()} onAnswer={vi.fn()} />);

    fireEvent.click(screen.getByTestId('calendar-feed-4-revoke'));

    // The ask alone writes nothing — the vanilla's window.confirm(), as a panel.
    expect(fetchMock).not.toHaveBeenCalled();

    const panel = screen.getByTestId('calendar-feed-4-revoke-confirm');

    expect(within(panel).getByText('Revoke this address?')).toBeTruthy();

    fireEvent.click(within(panel).getByRole('button', { name: 'Revoke' }));

    await waitFor(() => expect(fetchMock.mock.calls[0]?.[0]).toBe('/account/calendar-feeds/4/delete'));
  });

  it('with no ports (the web), regenerate posts to its own path and webcal/Google are real hrefs — never opened through a port that does not exist here', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, message: null, section: 'feeds' }))
      .mockResolvedValueOnce(jsonResponse(feedsProps()));

    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarFeeds props={feedsProps()} onAnswer={vi.fn()} />);

    // The two address links are real anchors, unconditionally, with no `sender`/`openUrl` supplied.
    const webcalLink = screen.getByText('Subscribe').closest('a');
    const googleLink = screen.getByText('Add to Google Calendar').closest('a');
    expect(webcalLink?.getAttribute('href')).toBe('webcal://piju.test/feed/abc.ics');
    expect(googleLink?.getAttribute('href')).toBe('https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fpiju.test%2Ffeed%2Fabc.ics');
    // No trailing "↗" — that only appears once a desktop host passes `openUrl`.
    expect(screen.getByText('Re-issue')).toBeTruthy();

    fireEvent.click(screen.getByTestId('calendar-feed-4-regenerate'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/account/calendar-feeds/4/regenerate');
  });

  it('L7: draws no fallback button at all when a row has no address AND there is no `openUrl` — never a button whose click does nothing', () => {
    vi.stubGlobal('fetch', vi.fn());

    const noAddress = feedsProps();
    const row = { ...noAddress.feeds!.rows[0] } as Record<string, unknown>;
    delete row.url;
    delete row.webcal;
    delete row.googleUrl;

    render(<CalendarFeeds props={{ ...noAddress, feeds: { ...noAddress.feeds!, rows: [row as never] } }} onAnswer={vi.fn()} />);

    // `t()` has no lang loaded in this test environment and returns the bare
    // key, so the fallback's own `data-testid` is what proves it did — or did
    // not — draw, independent of translation.
    expect(screen.queryByTestId('calendar-feed-4-browser-fallback')).toBeNull();
    expect(screen.queryByText('Subscribe')).toBeNull();
    expect(screen.queryByText('Add to Google Calendar')).toBeNull();
  });
});

describe('a refused write', () => {
  it('draws the field error the 422 envelope carried', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: 'That name is too long.',
          message: 'That name is too long.',
          errors: { name: ['That name is too long.'] },
        },
        { status: 422 }
      )
    );

    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarFeeds props={feedsProps()} onAnswer={vi.fn()} />);
    fireEvent.click(screen.getByTestId('calendar-feeds-new-submit'));

    await waitFor(() => expect(screen.getAllByText('That name is too long.').length).toBeGreaterThan(0));

    // A refusal is not a landing: nothing is re-read.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('the create-feed form', () => {
  it('sends the kind, the scope and both switches the way a browser form would', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, message: 'Feed created.', section: 'feeds' }))
      .mockResolvedValueOnce(jsonResponse(feedsProps()));

    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarFeeds props={feedsProps()} onAnswer={vi.fn()} />);

    // Two boxes carry this one key — the card's and the new-feed form's — so
    // the form under test is named rather than guessed at.
    const form = screen.getByTestId('calendar-feeds-new');

    // No trailing "↗" — that only appears once a desktop host passes `openUrl`.
    expect(within(form).getByText('Mint it')).toBeTruthy();

    fireEvent.click(within(form).getByRole('switch', { name: 'Include my time blocks' }));
    fireEvent.click(screen.getByTestId('calendar-feeds-new-submit'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/account/calendar-feeds');
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({
      kind: ['mine'],
      scope: ['all'],
      space_id: ['13'],
      name: [''],
      include_completed: ['0'],
      include_time_blocks: ['1'],
    });
  });
});

describe('the section switch', () => {
  it('hands the move to the host when the host can make one', () => {
    const onSection = vi.fn();
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarFeeds props={feedsProps()} onAnswer={vi.fn()} onSection={onSection} />);
    fireEvent.click(screen.getByTestId('calendar-section-google'));

    expect(onSection).toHaveBeenCalledWith('google');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('re-reads the tab itself when there is no host to ask', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(googleProps()));

    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarFeeds props={feedsProps()} onAnswer={vi.fn()} />);
    fireEvent.click(screen.getByTestId('calendar-section-google'));

    await waitFor(() => expect(screen.getByTestId('calendar-google-section')).toBeTruthy());

    const [url, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string> }];

    expect(url).toBe('/account/calendar-feeds?section=google');
    expect(init.headers['X-Tasks-Panel']).toBe('1');
  });
});

describe('copy to clipboard', () => {
  it('writes the whole address and swaps the label', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    vi.stubGlobal('fetch', vi.fn());

    render(<CalendarFeeds props={feedsProps()} onAnswer={vi.fn()} />);

    expect(screen.getByText('Copy')).toBeTruthy();

    fireEvent.click(screen.getByTestId('calendar-feed-4-address-copy'));

    expect(writeText).toHaveBeenCalledWith('https://piju.test/feed/abc.ics');
    await waitFor(() => expect(screen.getByText('Address copied')).toBeTruthy());
  });
});

describe('the google section', () => {
  it('renders connect as a real link, never a fetch', () => {
    vi.stubGlobal('fetch', vi.fn());

    const props = googleProps();

    render(<CalendarFeeds props={{ ...props, google: { ...props.google!, accounts: [] } }} onAnswer={vi.fn()} />);

    const link = screen.getByText('Connect').closest('a');

    expect(link?.getAttribute('href')).toBe('/account/google-calendar/connect');
  });

  it('says "link another" beside an existing account, and hides the link at the cap', () => {
    vi.stubGlobal('fetch', vi.fn());

    // ⚠️ ONE ADDRESS, TWO SENTENCES. The consent screen is the same whether
    // this is the reader's first Google account or their fourth — Google's
    // callback resolves which email came back — but a section that already
    // lists one must not offer to connect "Google Calendar" as though there
    // were none, and an empty one must not name an "other" account.
    const { rerender } = render(<CalendarFeeds props={googleProps()} onAnswer={vi.fn()} />);

    expect(screen.getByText('Link another account')).toBeTruthy();
    expect(screen.queryByText('Connect')).toBeNull();

    const atLimit = googleProps({ atLimit: true, atLimitNote: 'You have reached the limit of 5 accounts.' });

    rerender(<CalendarFeeds props={atLimit} onAnswer={vi.fn()} />);

    expect(screen.queryByText('Link another account')).toBeNull();
    expect(screen.queryByText('Connect')).toBeNull();
    expect(screen.getByText('You have reached the limit of 5 accounts.')).toBeTruthy();
  });

  it('posts every ticked calendar as a repeated field, and nothing else', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, message: 'Saved.', section: 'google' }))
      .mockResolvedValueOnce(jsonResponse(googleProps()));

    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarFeeds props={googleProps()} onAnswer={vi.fn()} />);

    // Seeded from the server: Work on, Family off.
    fireEvent.click(screen.getByRole('switch', { name: 'Family' }));
    fireEvent.click(screen.getByTestId('calendar-google-calendars-save'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/account/google-calendar/calendars');
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({ 'calendars[]': ['7', '8'] });
  });

  it('flattens the shown calendars across every account, not just the first', async () => {
    vi.stubGlobal('fetch', vi.fn());

    const props = googleProps({
      accounts: [
        googleAccountRow({ id: 1, email: 'work@example.org' }),
        googleAccountRow({
          id: 2,
          email: 'home@example.org',
          calendars: [{ id: 20, name: 'Home', colour: null, isShown: true, tag: null }],
        }),
      ],
    });

    render(<CalendarFeeds props={props} onAnswer={vi.fn()} />);

    expect((screen.getByRole('switch', { name: 'Work' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('switch', { name: 'Home' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('switch', { name: 'Family' }) as HTMLInputElement).checked).toBe(false);
  });

  it('posts the account id in the body when refreshing, and only that account is busy meanwhile', async () => {
    let resolveFetch: (value: unknown) => void = () => undefined;
    const fetchMock = vi.fn().mockReturnValueOnce(new Promise((resolve) => (resolveFetch = resolve)));

    vi.stubGlobal('fetch', fetchMock);

    const props = googleProps({
      accounts: [googleAccountRow({ id: 1, email: 'work@example.org' }), googleAccountRow({ id: 2, email: 'home@example.org' })],
    });

    render(<CalendarFeeds props={props} onAnswer={vi.fn()} />);

    fireEvent.click(screen.getByTestId('calendar-google-refresh-2'));

    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({ account: ['2'] });
    expect((screen.getByTestId('calendar-google-refresh-2') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('calendar-google-refresh-1') as HTMLButtonElement).disabled).toBe(false);

    resolveFetch(jsonResponse({ ok: true, message: null, section: 'google' }));
    await waitFor(() => expect((screen.getByTestId('calendar-google-refresh-2') as HTMLButtonElement).disabled).toBe(false));
  });

  it('keeps two overlapping refreshes disabled independently — one settling early does not clear the other', async () => {
    // ⚠️ THE BUG THIS GUARDS. `refreshingId` used to be a single `number |
    // null`; pressing Refresh on account 2 while account 1 was still in
    // flight overwrote it, and whichever `.finally()` landed first cleared
    // BOTH buttons — re-enabling one whose own request was still running.
    let resolveFirst: (value: unknown) => void = () => undefined;
    let resolveSecond: (value: unknown) => void = () => undefined;

    const props = googleProps({
      accounts: [googleAccountRow({ id: 1, email: 'work@example.org' }), googleAccountRow({ id: 2, email: 'home@example.org' })],
    });

    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockImplementationOnce(() => new Promise((resolve) => (resolveSecond = resolve)))
      // Any further call (the reload each landed answer triggers) gets a
      // harmless default that keeps BOTH accounts — a payload that dropped
      // back to the single default account would delete account 2's own
      // button out from under this test, which is not the bug under test.
      .mockResolvedValue(jsonResponse(props));

    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarFeeds props={props} onAnswer={vi.fn()} />);

    fireEvent.click(screen.getByTestId('calendar-google-refresh-1'));
    fireEvent.click(screen.getByTestId('calendar-google-refresh-2'));

    expect((screen.getByTestId('calendar-google-refresh-1') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('calendar-google-refresh-2') as HTMLButtonElement).disabled).toBe(true);

    // Account 1's request settles first…
    resolveFirst(jsonResponse({ ok: true, message: null, section: 'google' }));
    await waitFor(() => expect((screen.getByTestId('calendar-google-refresh-1') as HTMLButtonElement).disabled).toBe(false));

    // …and account 2's own request is still outstanding, so its own button
    // must still be disabled — the exact flag the old shared `refreshingId`
    // would have cleared early.
    expect((screen.getByTestId('calendar-google-refresh-2') as HTMLButtonElement).disabled).toBe(true);

    resolveSecond(jsonResponse({ ok: true, message: null, section: 'google' }));
    await waitFor(() => expect((screen.getByTestId('calendar-google-refresh-2') as HTMLButtonElement).disabled).toBe(false));
  });

  it('posts the account id in the body when disconnecting, only once the reader confirms', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null, section: 'google' }));

    vi.stubGlobal('fetch', fetchMock);

    const props = googleProps({
      accounts: [googleAccountRow({ id: 1, email: 'work@example.org' }), googleAccountRow({ id: 2, email: 'home@example.org' })],
    });

    render(<CalendarFeeds props={props} onAnswer={vi.fn()} />);

    fireEvent.click(screen.getByTestId('calendar-google-disconnect-2'));
    expect(fetchMock).not.toHaveBeenCalled();

    const panel = screen.getByTestId('calendar-google-disconnect-confirm-2');

    fireEvent.click(within(panel).getByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/account/google-calendar/disconnect');
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({ account: ['2'] });
  });
});

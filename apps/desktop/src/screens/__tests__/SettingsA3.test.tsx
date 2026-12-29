/**
 * A3 of `dev-docs/2026-09-24-desktop-settings-and-language.md`: the Calendars
 * tab. `Settings.test.tsx` covers the frame (Calendars now mounts here rather
 * than opening the browser); `SettingsA2.test.tsx` covers the other mirrored
 * tabs. This file covers `SettingsCalendarFeeds.tsx`'s own three ports —
 * `sender`, `reader`, `openUrl` — and the web's own `CalendarFeeds.tsx` under
 * them.
 */

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { httpTransport } from '@piju/core/wire/transport';
import { DesktopTheme } from '../../DesktopTheme';
import { Settings, settingsTransport } from '../Settings';
import { SettingsCalendarFeeds, forgetCalendarFeedsCache, peekCalendarFeedsCache } from '../SettingsCalendarFeeds';
import { forgetSettings } from '../settingsCache';
import { flash } from '../../chrome/FlashHost';
import type { CalendarFeedsProps } from '../../../../../resources/js/web/settings/tabs/CalendarFeeds';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}), openPath: vi.fn(async () => {}) }));
vi.mock('../../chrome/FlashHost', async importOriginal => ({ ...await importOriginal<typeof import('../../chrome/FlashHost')>(), flash: vi.fn() }));

let accounts = 0;
beforeEach(() => { accounts += 1; });
afterEach(() => { cleanup(); vi.mocked(openUrl).mockClear(); vi.mocked(flash).mockClear(); forgetCalendarFeedsCache(); });

/** The real bearer transport over a recorded `fetch` — `SettingsA2.test.tsx`'s own `wire()`. */
function wire(answer: (url: string, init: RequestInit) => Response) {
  const sent: { url: string; method: string; auth: string | undefined; key: string | undefined; body: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    sent.push({ url, method: init.method ?? 'GET', auth: headers.Authorization, key: headers['X-Idempotency-Key'], body: init.body ? JSON.parse(init.body as string) : undefined });
    return answer(url, init);
  });
  const bare = httpTransport({ baseUrl: 'https://web.piju.app', token: 'tok', fetch: fetch as never });
  return { sent, transport: settingsTransport(bare, vi.fn()) };
}

function jsonAnswer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

const LABELS = { sections: 'Calendars', save: 'Save', copy: 'Copy', copied: 'Address copied', confirmTitle: 'Sure?', confirmCancel: 'Cancel' };
const SECTIONS = [
  { key: 'feeds', label: 'Calendar feeds', icon: 'fas fa-arrow-up-from-bracket' },
  { key: 'subscribe', label: 'Subscribed calendars', icon: 'fas fa-cloud-arrow-down' },
  { key: 'google', label: 'Google Calendar', icon: 'fa-brands fa-google' },
];

/** The bearer mirror's own shape: no `url`/`webcal`/`googleUrl` on a feed row — `CalendarFeedController::present()`, A3's server half. */
function feedsSection(over: { withAddress?: boolean } = {}): CalendarFeedsProps {
  const row: Record<string, unknown> = {
    id: 4,
    name: 'Ops calendar',
    summary: 'A board',
    includeCompleted: false,
    includeTimeBlocks: false,
    updateUrl: '/account/calendar-feeds/4',
    regenerateUrl: '/account/calendar-feeds/4/regenerate',
    deleteUrl: '/account/calendar-feeds/4/delete',
  };

  // Only the "defence in depth" test asks for a leaky fixture — every other
  // caller gets the real shape, which never carries these three keys at all.
  if (over.withAddress) {
    row.url = 'https://piju.test/feed/abc.ics';
    row.webcal = 'webcal://piju.test/feed/abc.ics';
    row.googleUrl = 'https://calendar.google.com/calendar/r?cid=webcal://piju.test/feed/abc.ics';
  }

  return {
    title: 'Calendars', dateline: 'Yours alone', url: '/account/calendar-feeds', bodyClass: 'tasks-page', flash: null,
    section: 'feeds', sections: SECTIONS, labels: LABELS,
    feeds: {
      intro: 'Publish your work.', securityNote: 'These are credentials.', empty: 'Nothing yet.',
      addressLabel: 'Address', subscribeHint: 'Paste it into your client.', subscribeLabel: 'Subscribe',
      googleLabel: 'Add to Google Calendar', nameLabel: 'Name', includeCompletedLabel: 'Include finished work',
      timeBlocksLabel: 'Include my time blocks', timeBlocksHint: 'They go out as busy time.', timeBlocksAvailable: true,
      regenerateLabel: 'Re-issue', regenerateHint: 'Re-issuing breaks every client on the old one.',
      revokeLabel: 'Revoke', revokeConfirm: 'Revoke this address?', atLimit: false, limitReached: 'You are at 20.',
      rows: [row as unknown as NonNullable<CalendarFeedsProps['feeds']>['rows'][number]],
      create: {
        heading: 'A new address', action: '/account/calendar-feeds', kindLabel: 'What it answers with',
        kinds: [{ value: 'mine', label: 'My own tasks' }], scopeLabel: 'Which of your tasks',
        scopes: [{ value: 'all', label: 'Everything' }], spaceLabel: 'Which board', spaces: [],
        namePlaceholder: 'My tasks', nameHint: 'Only you see this.', includeCompletedHint: 'The last 60 days.', submitLabel: 'Mint it',
      },
    },
    subscribe: null,
    google: null,
  };
}

function googleSection(over: { connectUrl?: string } = {}): CalendarFeedsProps {
  const feeds = feedsSection();
  return {
    ...feeds,
    section: 'google',
    feeds: null,
    google: {
      heading: 'Google Calendar', anchor: 'calendar-google', intro: 'Your meetings beside your deadlines.',
      configured: true, notConfigured: null, connectUrl: over.connectUrl ?? '/account/google-calendar/connect', connectLabel: 'Connect',
      addLabel: 'Link another account', reconnectLabel: 'Reconnect', atLimit: false, atLimitNote: null,
      accounts: [{ id: 1, email: 'you@example.org', summary: 'you@example.org', usable: true, reconnectNeeded: null, error: null, calendars: [] }],
      calendarsLabel: 'Which calendars are drawn', calendarsHint: 'Only the ticked ones.', calendarsSave: 'Save the calendars',
      calendarsAction: '/account/google-calendar/calendars', autoNote: 'This refreshes itself.', refreshLabel: 'Refresh now',
      refreshAction: '/account/google-calendar/refresh', disconnectLabel: 'Disconnect', disconnectConfirm: 'Disconnect this account?',
      disconnectAction: '/account/google-calendar/disconnect', revokeNote: 'This does not revoke the grant at Google.',
    },
  };
}

function subscribeSection(): CalendarFeedsProps {
  const feeds = feedsSection();
  return {
    ...feeds,
    section: 'subscribe',
    feeds: null,
    subscribe: {
      intro: 'Read someone else\'s calendar.', securityNote: 'This is a credential.', empty: 'Nothing subscribed yet.',
      autoNote: 'This refreshes itself.', nameLabel: 'Name', colourLabel: 'Colour', colours: ['#4285f4'],
      shownLabel: 'Show on my calendar', shownHint: 'Off hides it without deleting it.', refreshLabel: 'Refresh now',
      deleteLabel: 'Remove', deleteConfirm: 'Remove this subscription?', atLimit: false, limitReached: 'You are at 10.',
      rows: [],
      create: {
        heading: 'Add a calendar', action: '/account/calendar-subscriptions', urlLabel: 'Address', urlPlaceholder: 'https://…/calendar.ics',
        urlHint: 'Paste the address your other calendar publishes.', nameLabel: 'Name', nameHint: 'Only you see this.',
        whereToFind: 'Usually under "Settings and sharing".', submitLabel: 'Add it',
      },
    },
  };
}

function bySection(url: string, section: string): boolean {
  return url.startsWith('https://web.piju.app/api/v1/account/calendar-feeds') && url.includes(`section=${section}`);
}

describe('Settings › Calendars', () => {
  it('reads the three sections through bearer GETs', async () => {
    const { sent, transport } = wire((url) => (
      bySection(url, 'google') ? jsonAnswer(googleSection()) : jsonAnswer(feedsSection())
    ));
    render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account={`account-${accounts}`} /></DesktopTheme>);

    await screen.findByTestId('calendar-feed-4');
    expect(sent[0]).toMatchObject({ method: 'GET', auth: 'Bearer tok' });
    expect(bySection(sent[0].url, 'feeds')).toBe(true);

    fireEvent.click(screen.getByTestId('calendar-section-google'));
    await screen.findByTestId('calendar-google-section');
    expect(sent.some((one) => bySection(one.url, 'google'))).toBe(true);

    fireEvent.click(screen.getByTestId('calendar-section-subscribe'));
    await waitFor(() => expect(sent.some((one) => bySection(one.url, 'subscribe'))).toBe(true));
  });

  it('saves a feed to its /api/v1 path with the bearer and an idempotency key', async () => {
    const { sent, transport } = wire((url, init) => (
      (init.method ?? 'GET') === 'GET' ? jsonAnswer(feedsSection()) : jsonAnswer({ ok: true, message: 'Saved.', status: 'success', section: 'feeds' })
    ));
    const onSaved = vi.fn();
    render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account={`account-${accounts}`} onSaved={onSaved} /></DesktopTheme>);

    fireEvent.click(await screen.findByTestId('calendar-feed-4-save'));
    await waitFor(() => expect(sent.some((one) => one.url === 'https://web.piju.app/api/v1/account/calendar-feeds/4' && one.method === 'POST')).toBe(true));
    const write = sent.find((one) => one.method === 'POST')!;
    expect(write.auth).toBe('Bearer tok');
    expect(write.key).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    // H1 of the A3 review: the server's own message and status, not a fixed "Saved".
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Saved.', 'success'));
  });

  it('a throttled answer (`status: "warning"`) flashes the server\'s own sentence as a warning', async () => {
    const { transport } = wire((url, init) => (
      (init.method ?? 'GET') === 'GET' ? jsonAnswer(feedsSection()) : jsonAnswer({ ok: true, message: 'Too many refreshes — try again in a minute.', status: 'warning', section: 'feeds' })
    ));
    render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account={`account-${accounts}`} /></DesktopTheme>);
    fireEvent.click(await screen.findByTestId('calendar-feed-4-save'));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Too many refreshes — try again in a minute.', 'warning'));
  });

  it('a refused write never wakes sync', async () => {
    const { transport } = wire((url, init) => (
      (init.method ?? 'GET') === 'GET' ? jsonAnswer(feedsSection()) : jsonAnswer({ ok: false, message: 'Nope.' })
    ));
    const onSaved = vi.fn();
    render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account={`account-${accounts}`} onSaved={onSaved} /></DesktopTheme>);
    fireEvent.click(await screen.findByTestId('calendar-feed-4-save'));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Nope.', 'danger'));
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('no address, webcal, or feed create/regenerate write is ever posted — every one opens the browser instead, and no `<a>` exists at all', async () => {
    const { sent, transport } = wire(() => jsonAnswer(feedsSection()));
    render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account={`account-${accounts}`} /></DesktopTheme>);
    await screen.findByTestId('calendar-feed-4');

    // No real address: the fallback row draws instead of a broken webcal/Google href.
    expect(screen.getByText('Show in your browser')).toBeTruthy();
    expect(screen.queryByText('Subscribe')).toBeNull();
    expect(screen.queryByText('Add to Google Calendar')).toBeNull();

    // Nothing on this tab is a real link — every click below goes through `openUrl`.
    expect(document.querySelectorAll('a').length).toBe(0);

    fireEvent.click(screen.getByText('Show in your browser'));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/account/calendar-feeds');

    fireEvent.click(screen.getByTestId('calendar-feed-4-regenerate'));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/account/calendar-feeds');

    // The "mint a new address" form's Submit opens the browser too — never `store`, which has no `/api/v1` mirror.
    // L7: the desktop label carries a trailing "↗" so the button does not read like a normal in-app submit.
    fireEvent.click(screen.getByText('Mint it ↗'));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/account/calendar-feeds');

    expect(sent.some((one) => one.method === 'POST')).toBe(false);
  });

  it('never draws a feed address, even when the bearer response carries one — defence in depth over `narrow()`', async () => {
    const { transport } = wire(() => jsonAnswer(feedsSection({ withAddress: true })));
    render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account={`account-${accounts}`} /></DesktopTheme>);
    await screen.findByTestId('calendar-feed-4');

    expect(screen.queryByText('https://piju.test/feed/abc.ics')).toBeNull();
    expect(screen.queryByText(/piju\.test/)).toBeNull();
    expect(document.body.innerHTML).not.toContain('piju.test/feed/abc.ics');
    expect(screen.getByText('Show in your browser')).toBeTruthy();
  });

  it('Google connect and reconnect open the browser, never the Tauri window, and the mirrored writes (calendar choice, refresh, disconnect) still post', async () => {
    const { sent, transport } = wire((url, init) => (
      (init.method ?? 'GET') === 'GET' ? jsonAnswer(googleSection()) : jsonAnswer({ ok: true, message: null, status: 'success', section: 'google' })
    ));
    render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account={`account-${accounts}`} /></DesktopTheme>);
    await screen.findByTestId('calendar-google-section');

    fireEvent.click(screen.getByText('Link another account'));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/account/google-calendar/connect');

    fireEvent.click(screen.getByTestId('calendar-google-refresh-1'));
    await waitFor(() => expect(sent.some((one) => one.url.endsWith('/api/v1/account/google-calendar/refresh') && one.method === 'POST')).toBe(true));

    fireEvent.click(screen.getByTestId('calendar-google-disconnect-1'));
    const confirmPanel = within(screen.getByTestId('calendar-google-disconnect-confirm-1'));
    fireEvent.click(confirmPanel.getByText('Disconnect'));
    await waitFor(() => expect(sent.some((one) => one.url.endsWith('/api/v1/account/google-calendar/disconnect') && one.method === 'POST')).toBe(true));

    expect(document.querySelectorAll('a').length).toBe(0);
  });

  it('offline draws nothing until the connection returns, then reads once', async () => {
    const { sent, transport } = wire(() => jsonAnswer(feedsSection()));
    const { rerender } = render(<DesktopTheme>
      <SettingsCalendarFeeds transport={transport} online={false} account={`account-${accounts}`} />
    </DesktopTheme>);
    expect(sent).toEqual([]);
    expect(screen.queryByTestId('calendar-feed-4')).toBeNull();

    rerender(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account={`account-${accounts}`} /></DesktopTheme>);
    expect(await screen.findByTestId('calendar-feed-4')).toBeTruthy();
    expect(sent.map((one) => one.method)).toEqual(['GET']);
  });

  it('offline, shows the last section this account read — greyed by Settings.tsx, cached here per account', async () => {
    const first = wire(() => jsonAnswer(feedsSection()));
    render(<DesktopTheme><SettingsCalendarFeeds transport={first.transport} online account="account-held" /></DesktopTheme>);
    await screen.findByTestId('calendar-feed-4');
    cleanup();

    const stale = wire(() => jsonAnswer(feedsSection()));
    render(<DesktopTheme><SettingsCalendarFeeds transport={stale.transport} online={false} account="account-held" /></DesktopTheme>);
    expect(screen.getByTestId('calendar-feed-4')).toBeTruthy();
    expect(stale.sent).toEqual([]);
  });

  it('forgetCalendarFeedsCache() clears the cache, so a later offline mount of the same account draws nothing', async () => {
    const first = wire(() => jsonAnswer(feedsSection()));
    render(<DesktopTheme><SettingsCalendarFeeds transport={first.transport} online account="account-forgotten" /></DesktopTheme>);
    await screen.findByTestId('calendar-feed-4');
    cleanup();

    forgetCalendarFeedsCache();

    const stale = wire(() => jsonAnswer(feedsSection()));
    render(<DesktopTheme><SettingsCalendarFeeds transport={stale.transport} online={false} account="account-forgotten" /></DesktopTheme>);
    expect(screen.queryByTestId('calendar-feed-4')).toBeNull();
  });

  it('forgetSettings() (sign-out) clears this tab\'s cache too, not only the mirrors it already knew about', async () => {
    const first = wire(() => jsonAnswer(feedsSection()));
    render(<DesktopTheme><SettingsCalendarFeeds transport={first.transport} online account="account-signing-out" /></DesktopTheme>);
    await screen.findByTestId('calendar-feed-4');
    cleanup();

    forgetSettings();

    const stale = wire(() => jsonAnswer(feedsSection()));
    render(<DesktopTheme><SettingsCalendarFeeds transport={stale.transport} online={false} account="account-signing-out" /></DesktopTheme>);
    expect(screen.queryByTestId('calendar-feed-4')).toBeNull();
  });

  it('the held cache itself carries no `url`, `webcal` or `googleUrl` — not only the DOM', async () => {
    const { transport } = wire(() => jsonAnswer(feedsSection({ withAddress: true })));
    const acc = `account-${accounts}`;
    render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account={acc} /></DesktopTheme>);
    await screen.findByTestId('calendar-feed-4');

    const cached = peekCalendarFeedsCache(`${acc}:feeds`);
    const row = cached?.feeds?.rows[0] as Record<string, unknown> | undefined;
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty('url');
    expect(row).not.toHaveProperty('webcal');
    expect(row).not.toHaveProperty('googleUrl');
  });

  it('greys under "Needs a connection" when offline, through the real Settings frame', () => {
    const { transport } = wire(() => jsonAnswer(feedsSection()));
    render(<DesktopTheme>
      <Settings tab="account-calendar-feeds" onTab={vi.fn()} online={false} panes={{
        'account-profile': null, 'account-appearance': null, desktop: null, 'account-notifications': null,
        'account-new-tasks': null, 'account-goals': null, 'account-habits': null, 'account-email': null, 'account-focus': null,
        'account-calendar-feeds': <SettingsCalendarFeeds transport={transport} online={false} account="account-grey" />,
      }} onClose={vi.fn()} />
    </DesktopTheme>);
    expect(screen.getByText('Needs a connection')).toBeTruthy();
    expect(document.querySelector('[data-settings-pane="account-calendar-feeds"]')!.hasAttribute('inert')).toBe(true);
  });

  it('a foreign `connectUrl` is refused — L1: only this account\'s own host may be opened', async () => {
    const { transport } = wire((url, init) => (
      (init.method ?? 'GET') === 'GET' ? jsonAnswer(googleSection({ connectUrl: 'https://evil.example/account/google-calendar/connect' })) : jsonAnswer({ ok: true, message: null })
    ));
    render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account={`account-${accounts}`} /></DesktopTheme>);
    await screen.findByTestId('calendar-google-section');

    fireEvent.click(screen.getByText('Link another account'));
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('L4: remembers the last section this account was on, and re-reads THAT one on reconnect, not always `feeds`', async () => {
    const { sent, transport } = wire((url) => (bySection(url, 'google') ? jsonAnswer(googleSection()) : jsonAnswer(feedsSection())));
    const { rerender } = render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account="account-remembers" /></DesktopTheme>);
    await screen.findByTestId('calendar-feed-4');

    fireEvent.click(screen.getByTestId('calendar-section-google'));
    await screen.findByTestId('calendar-google-section');

    rerender(<DesktopTheme><SettingsCalendarFeeds transport={transport} online={false} account="account-remembers" /></DesktopTheme>);
    rerender(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account="account-remembers" /></DesktopTheme>);

    await waitFor(() => expect(sent.filter((one) => bySection(one.url, 'google')).length).toBeGreaterThan(1));
    expect(sent.some((one) => bySection(one.url, 'feeds'))).toBe(true); // the very first mount, before the switch
  });

  it('M1: a half-typed subscription URL never survives sign-out into the next account', async () => {
    const { transport } = wire(() => jsonAnswer(subscribeSection()));
    const { unmount } = render(<DesktopTheme><SettingsCalendarFeeds transport={transport} online account="account-a" /></DesktopTheme>);
    await screen.findByTestId('calendar-subscribe-new');

    fireEvent.change(screen.getByTestId('calendar-subscribe-new-url'), { target: { value: 'https://leaked.example/secret.ics' } });
    expect((screen.getByTestId('calendar-subscribe-new-url') as HTMLInputElement).value).toBe('https://leaked.example/secret.ics');

    // Sign-out, the real call: `settingsCache.ts`'s own `forgetSettings()`.
    forgetSettings();
    unmount();

    const next = wire(() => jsonAnswer(subscribeSection()));
    render(<DesktopTheme><SettingsCalendarFeeds transport={next.transport} online account="account-b" /></DesktopTheme>);
    await screen.findByTestId('calendar-subscribe-new');
    expect((screen.getByTestId('calendar-subscribe-new-url') as HTMLInputElement).value).toBe('');
  });
});

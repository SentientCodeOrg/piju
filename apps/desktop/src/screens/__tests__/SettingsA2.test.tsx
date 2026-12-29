/**
 * A2 of `dev-docs/2026-09-24-desktop-settings-and-language.md`: the five
 * bearer-mirrored tabs (Notifications, New tasks, Goals, Habits, Mail to task) and
 * the queued Focus tab. `Settings.test.tsx` covers the frame itself (the
 * rail, the sender port, offline greying); this file covers each tab's own
 * mount, the field-name encoding a review flagged, and `forgetSettings()`.
 */

import { StrictMode, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { httpTransport } from '@piju/core/wire/transport';
import { entries } from '@piju/core/store/queue';
import { storedFocusPrefs } from '@piju/core/store/store';
import { DesktopTheme } from '../../DesktopTheme';
import { DesktopWork } from '../DesktopWork';
import { bearerSender, settingsTransport } from '../Settings';
import { SettingsMirrorTab } from '../SettingsMirror';
import { SettingsEmail } from '../SettingsEmail';
import { SettingsFocus } from '../SettingsFocus';
import { forgetSettings } from '../settingsCache';
import { clearAllDrafts } from '../../../../../resources/js/web/settings/drafts';
import NotificationsContainer from '../../../../../resources/js/web/settings/tabs/Notifications';
import NewTasksContainer from '../../../../../resources/js/web/settings/tabs/NewTasks';
import GoalsContainer from '../../../../../resources/js/web/settings/tabs/Goals';
import HabitsContainer from '../../../../../resources/js/web/settings/tabs/Habits';
import { flash } from '../../chrome/FlashHost';
import { DEFAULT_LOOK } from '../../look';
import { localDb, TODAY } from '../../views/__tests__/fixture';

let failFocusSave = false;
vi.mock('@piju/core/actions/write', async importOriginal => {
  const actual = await importOriginal<typeof import('@piju/core/actions/write')>();
  return { ...actual, saveFocusPreferences: (...args: Parameters<typeof actual.saveFocusPreferences>) => (
    failFocusSave ? Promise.reject(new Error('nope')) : actual.saveFocusPreferences(...args)
  ) };
});
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}), openPath: vi.fn(async () => {}) }));
vi.mock('../../chrome/FlashHost', async importOriginal => ({ ...await importOriginal<typeof import('../../chrome/FlashHost')>(), flash: vi.fn() }));

/** Each `SettingsMirrorTab`/`SettingsEmail` caches per account — a fresh one per test keeps that cache from leaking between tests. */
let accounts = 0;
beforeEach(() => { accounts += 1; failFocusSave = false; });
afterEach(() => { cleanup(); vi.mocked(openUrl).mockClear(); vi.mocked(flash).mockClear(); forgetSettings(); clearAllDrafts(); });

/** The real bearer transport over a recorded `fetch` — `Settings.test.tsx`'s own `wire()`. */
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

const NOTIFICATIONS_FIELDS = ['events', 'channels', 'matrix', 'batched', 'batchExempt', 'digestEnabled', 'quietHours', 'liveHold', 'labels'] as const;
const NEW_TASKS_FIELDS = ['chosen', 'dueOptions', 'priorityOptions', 'durationOptions', 'startHourOptions', 'endHourOptions', 'labels', 'values'] as const;
const GOALS_FIELDS = ['today', 'week', 'chosen', 'graceOptions', 'labels', 'values'] as const;
const HABITS_FIELDS = ['labels', 'currencyOptions', 'values'] as const;

const NOTIFICATIONS_PROPS = {
  events: [{ key: 'assigned', label: 'A task is assigned to you' }],
  channels: [{ key: 'internal', label: 'In the app' }],
  matrix: { assigned: { internal: true } },
  batched: { assigned: false },
  batchExempt: [],
  digestEnabled: true,
  quietHours: null,
  liveHold: false,
  labels: {
    eventsHeading: 'What reaches you', eventsHint: '', eventColumn: 'Event', batchedColumn: 'Together', batchedHint: '', batchedNever: '',
    quietHeading: 'Quiet hours', quietHint: '', quietLabel: '', quietFromLabel: 'From', quietToLabel: 'Until', quietHeld: '', quietReminder: '',
    liveHeading: '', liveHint: '', liveLabel: '', liveHeld: '', liveDrawer: '', digestHeading: '', digestLabel: '', digestHint: '', save: 'Save',
  },
};

const NEW_TASKS_PROPS = {
  chosen: false,
  dueOptions: [{ value: 'today', label: 'Today' }],
  priorityOptions: [{ value: 'medium', label: 'Medium' }],
  durationOptions: [{ value: '30', label: '30 minutes' }],
  startHourOptions: [{ value: '9', label: '9am' }],
  endHourOptions: [{ value: '17', label: '5pm' }],
  labels: {
    dueHeading: 'Due', dueHint: '', priorityHeading: 'Priority', priorityHint: '', durationHeading: 'Duration', durationHint: '',
    hoursHeading: 'Hours', hoursStartLabel: 'Start', hoursEndLabel: 'End', hoursHint: '', save: 'Save', resetButton: 'Reset',
  },
  values: { default_due: 'today', default_priority: 'medium', default_duration: '30', work_starts_hour: '9', work_ends_hour: '17' },
};

const HABITS_PROPS = {
  labels: {
    trackerHeading: 'Habits tracker', enabledLabel: 'Track habits', enabledHint: '', currencyHeading: 'Reward currency',
    currencyLabel: 'Currency', currencyHint: '', quietHoursHeading: 'Quiet hours', quietHoursLabel: 'Respect quiet hours', quietHoursHint: '', save: 'Save',
  },
  currencyOptions: [{ value: 'points', label: 'Points' }],
  values: { enabled: true, reward_currency: 'points', reminders_respect_quiet_hours: false },
};

const GOALS_PROPS = {
  today: '3', week: '11', chosen: false, graceOptions: [{ value: '0', label: 'None' }],
  labels: { todayLabel: 'Today so far', weekLabel: 'This week so far', numbersHeading: 'Goals',
    dailyLabel: 'Tasks a day', dailyHint: '', weeklyLabel: 'Tasks a week', weeklyHint: '',
    measureHeading: 'How this is measured', offLabel: 'Do not measure me', offHint: '',
    graceLabel: 'Blank days a week', graceHint: '', note: '', save: 'Save', resetButton: 'Put back the default' },
  values: { daily_goal: '5', weekly_goal: '25', goals_off: false, grace_days: '0' },
};

/** A REAL address — the review's own ask: prove it never reaches the screen, never just that the fixture happens to omit one. */
const EMAIL_MIRROR = {
  mailConfigured: true,
  mailEnabled: true,
  mailAddress: 'ada+task@mail.piju.app',
  labels: {
    intro: 'Forward mail to make a task.', addressHeading: 'Your address', notConfigured: 'Not set up.',
    switchHeading: 'On or off', enabledLabel: 'Turn mail to task on', enabledHint: 'On.', pausedHint: 'Paused.',
  },
};

function jsonAnswer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('Settings › Notifications', () => {
  it('loads through the bearer GET and saves the exact nested body, with the bearer and an idempotency key', async () => {
    const { sent, transport } = wire((url, init) => (
      url.endsWith('/api/v1/account/notifications') && (init.method ?? 'GET') === 'GET'
        ? jsonAnswer(NOTIFICATIONS_PROPS)
        : jsonAnswer({ ok: true, message: 'Saved.' })
    ));
    render(<DesktopTheme>
      <SettingsMirrorTab path="/account/notifications" account={`account-${accounts}`} fields={NOTIFICATIONS_FIELDS} Container={NotificationsContainer} transport={transport} online />
    </DesktopTheme>);
    await screen.findByTestId('notifications-save');
    expect(sent[0]).toMatchObject({ url: 'https://web.piju.app/api/v1/account/notifications', method: 'GET', auth: 'Bearer tok' });

    fireEvent.click(screen.getByTestId('notifications-save'));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ url: 'https://web.piju.app/api/v1/account/notifications', method: 'POST', auth: 'Bearer tok' });
    expect(sent[1].key).toMatch(/^[0-9a-f-]{36}$/);
    // Bracketed FormData names nested into a real object — a literal `"notify[assigned][internal]"` JSON key answers `input('notify')` with null.
    expect(sent[1].body).toEqual({
      notify: { assigned: { internal: '1' } },
      batched: { assigned: '0' },
      digest: '1',
      live_hold: '0',
      quiet_on: '0',
      quiet_from: '22:00',
      quiet_to: '08:00',
    });
    // H1 of the A3 review: the server's own message and status, not a fixed "Saved".
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Saved.', 'success'));
  });

  it('wakes sync on a successful save, via `onSaved`', async () => {
    const { transport } = wire((url, init) => (
      url.endsWith('/api/v1/account/notifications') && (init.method ?? 'GET') === 'GET'
        ? jsonAnswer(NOTIFICATIONS_PROPS)
        : jsonAnswer({ ok: true, message: 'Saved.' })
    ));
    const onSaved = vi.fn();
    render(<DesktopTheme>
      <SettingsMirrorTab path="/account/notifications" account={`account-${accounts}`} fields={NOTIFICATIONS_FIELDS} Container={NotificationsContainer} transport={transport} online onSaved={onSaved} />
    </DesktopTheme>);
    fireEvent.click(await screen.findByTestId('notifications-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it('a refused save never wakes sync', async () => {
    const { transport } = wire((url, init) => (
      url.endsWith('/api/v1/account/notifications') && (init.method ?? 'GET') === 'GET'
        ? jsonAnswer(NOTIFICATIONS_PROPS)
        : jsonAnswer({ ok: false, message: 'Nope.' })
    ));
    const onSaved = vi.fn();
    render(<DesktopTheme>
      <SettingsMirrorTab path="/account/notifications" account={`account-${accounts}`} fields={NOTIFICATIONS_FIELDS} Container={NotificationsContainer} transport={transport} online onSaved={onSaved} />
    </DesktopTheme>);
    fireEvent.click(await screen.findByTestId('notifications-save'));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Nope.', 'danger'));
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('offline draws nothing until the connection returns, then reads once — `SettingsMirrorTab`\'s own cache, shared by every mirrored tab', async () => {
    const { sent, transport } = wire(() => jsonAnswer(NOTIFICATIONS_PROPS));
    const { rerender } = render(<DesktopTheme>
      <SettingsMirrorTab path="/account/notifications" account={`account-${accounts}`} fields={NOTIFICATIONS_FIELDS} Container={NotificationsContainer} transport={transport} online={false} />
    </DesktopTheme>);
    expect(sent).toEqual([]);
    expect(screen.queryByTestId('notifications-save')).toBeNull();

    rerender(<DesktopTheme>
      <SettingsMirrorTab path="/account/notifications" account={`account-${accounts}`} fields={NOTIFICATIONS_FIELDS} Container={NotificationsContainer} transport={transport} online />
    </DesktopTheme>);
    expect(await screen.findByTestId('notifications-save')).toBeTruthy();
    expect(sent.map(one => one.method)).toEqual(['GET']);
  });

  it('offline, shows the last read this ACCOUNT read, never another account\'s', async () => {
    const first = wire(() => jsonAnswer(NOTIFICATIONS_PROPS));
    render(<DesktopTheme><SettingsMirrorTab path="/account/notifications" account="account-held" fields={NOTIFICATIONS_FIELDS} Container={NotificationsContainer} transport={first.transport} online /></DesktopTheme>);
    await screen.findByTestId('notifications-save');
    cleanup();

    const stale = wire(() => jsonAnswer(NOTIFICATIONS_PROPS));
    render(<DesktopTheme><SettingsMirrorTab path="/account/notifications" account="account-held" fields={NOTIFICATIONS_FIELDS} Container={NotificationsContainer} transport={stale.transport} online={false} /></DesktopTheme>);
    expect(screen.getByTestId('notifications-save')).toBeTruthy();
    expect(stale.sent).toEqual([]);
    cleanup();

    render(<DesktopTheme><SettingsMirrorTab path="/account/notifications" account="account-other" fields={NOTIFICATIONS_FIELDS} Container={NotificationsContainer} transport={wire(() => jsonAnswer(NOTIFICATIONS_PROPS)).transport} online={false} /></DesktopTheme>);
    expect(screen.queryByTestId('notifications-save')).toBeNull();
  });

  it('forgetSettings() clears the cache, so a later offline mount of the same account draws nothing', async () => {
    const first = wire(() => jsonAnswer(NOTIFICATIONS_PROPS));
    render(<DesktopTheme><SettingsMirrorTab path="/account/notifications" account="account-forgotten" fields={NOTIFICATIONS_FIELDS} Container={NotificationsContainer} transport={first.transport} online /></DesktopTheme>);
    await screen.findByTestId('notifications-save');
    cleanup();

    forgetSettings();

    const stale = wire(() => jsonAnswer(NOTIFICATIONS_PROPS));
    render(<DesktopTheme><SettingsMirrorTab path="/account/notifications" account="account-forgotten" fields={NOTIFICATIONS_FIELDS} Container={NotificationsContainer} transport={stale.transport} online={false} /></DesktopTheme>);
    expect(screen.queryByTestId('notifications-save')).toBeNull();
  });
});

describe('bearerSender field encoding', () => {
  it('nests every bracketed name and keeps `[]` as a push array', async () => {
    const { sent, transport } = wire(() => jsonAnswer({ ok: true, message: null }));
    const send = bearerSender(transport);
    const form = new FormData();
    form.append('notify[assigned][internal]', '1');
    form.append('notify[assigned][email]', '0');
    form.append('batched[assigned]', '0');
    form.append('days[]', 'mon');
    form.append('days[]', 'tue');
    form.append('digest', '1');
    await send('/account/notifications', form);
    expect(sent[0].body).toEqual({
      notify: { assigned: { internal: '1', email: '0' } },
      batched: { assigned: '0' },
      days: ['mon', 'tue'],
      digest: '1',
    });
  });
});

describe('Settings › New tasks', () => {
  it('loads, saves and resets through the bearer mirror, and wakes sync only on the successful save', async () => {
    const { sent, transport } = wire((url, init) => (
      url.endsWith('/api/v1/account/new-tasks') && (init.method ?? 'GET') === 'GET'
        ? jsonAnswer(NEW_TASKS_PROPS)
        : jsonAnswer({ ok: true, message: null })
    ));
    const onSaved = vi.fn();
    render(<DesktopTheme>
      <SettingsMirrorTab path="/account/new-tasks" account={`account-${accounts}`} fields={NEW_TASKS_FIELDS} Container={NewTasksContainer} transport={transport} online onSaved={onSaved} />
    </DesktopTheme>);
    fireEvent.click(await screen.findByTestId('tasks-new-tasks-save'));
    await waitFor(() => expect(sent.some(one => one.url.endsWith('/api/v1/account/new-tasks') && one.method === 'POST')).toBe(true));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));

    // The reset row only draws once `chosen` is true — the save above answered `ok`, which sets it.
    fireEvent.click(await screen.findByTestId('tasks-new-tasks-reset'));
    await waitFor(() => expect(sent.some(one => one.url.endsWith('/api/v1/account/new-tasks/reset'))).toBe(true));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  });
});

describe('Settings › Goals', () => {
  it('edits and resets goals inside the desktop Settings pane through bearer writes', async () => {
    const { sent, transport } = wire((url, init) => (
      url.endsWith('/api/v1/account/goals') && (init.method ?? 'GET') === 'GET'
        ? jsonAnswer(GOALS_PROPS) : jsonAnswer({ ok: true, message: 'Saved.', status: 'success' })
    ));
    const onSaved = vi.fn();
    render(<DesktopTheme>
      <SettingsMirrorTab path="/account/goals" account={`account-${accounts}`} fields={GOALS_FIELDS}
        Container={GoalsContainer} transport={transport} online onSaved={onSaved} />
    </DesktopTheme>);
    fireEvent.change(await screen.findByTestId('tasks-goal-daily'), { target: { value: '9' } });
    fireEvent.click(screen.getByTestId('tasks-goals-save'));
    await waitFor(() => expect(sent.filter(one => one.url.endsWith('/api/v1/account/goals') && one.method === 'POST'))
      .toEqual([expect.objectContaining({ body: expect.objectContaining({ daily_goal: '9' }) })]));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByTestId('tasks-goals-reset'));
    await waitFor(() => expect(sent.some(one => one.url.endsWith('/api/v1/account/goals/reset') && one.method === 'POST')).toBe(true));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  });
});

describe('Settings › Habits', () => {
  it('loads and saves through the bearer mirror', async () => {
    const { sent, transport } = wire((url, init) => (
      url.endsWith('/api/v1/account/habits') && (init.method ?? 'GET') === 'GET' ? jsonAnswer(HABITS_PROPS) : jsonAnswer({ ok: true, message: null })
    ));
    render(<DesktopTheme>
      <SettingsMirrorTab path="/account/habits" account={`account-${accounts}`} fields={HABITS_FIELDS} Container={HabitsContainer} transport={transport} online />
    </DesktopTheme>);
    fireEvent.click(await screen.findByTestId('tasks-habits-save'));
    await waitFor(() => expect(sent.some(one => one.url.endsWith('/api/v1/account/habits') && one.method === 'POST')).toBe(true));
  });
});

describe('Settings › Mail to task', () => {
  it('never shows an address, even though the fixture carries a real one; "Show address" opens the browser with a hint it is this account; the switch posts to the enabled mirror', async () => {
    const { sent, transport } = wire((url) => (
      url.endsWith('/api/v1/account/email') ? jsonAnswer(EMAIL_MIRROR) : jsonAnswer({ ok: true, message: null })
    ));
    const onSaved = vi.fn();
    render(<DesktopTheme><SettingsEmail transport={transport} online account={`account-${accounts}`} onSaved={onSaved} /></DesktopTheme>);
    await screen.findByTestId('desktop-email-enabled');

    // No address anywhere in the tab — never the mirror's, even though this fixture carries a real one.
    expect(screen.queryByText(EMAIL_MIRROR.mailAddress)).toBeNull();
    expect(screen.queryByText(/@/)).toBeNull();

    expect(screen.getByTestId('desktop-email-show-address-hint').textContent).toBe('Opens in your browser, signed in as this account.');
    fireEvent.click(screen.getByTestId('desktop-email-show-address'));
    expect(openUrl).toHaveBeenCalledWith('https://web.piju.app/account/email');

    // `Toggle`'s `-switch` testID lands on the wrapper, not the real `<input role="switch">` — use the role.
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(sent.some(one => one.url.endsWith('/api/v1/account/email/enabled') && one.method === 'POST')).toBe(true));
    const write = sent.find(one => one.url.endsWith('/api/v1/account/email/enabled'))!;
    expect(write.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(write.body).toEqual({ enabled: '0' });
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it('draws no controls when mail to task is not configured', async () => {
    const { transport } = wire(() => jsonAnswer({ ...EMAIL_MIRROR, mailConfigured: false }));
    render(<DesktopTheme><SettingsEmail transport={transport} online account={`account-${accounts}`} /></DesktopTheme>);
    await screen.findByTestId('desktop-email-not-configured');
    expect(screen.queryByTestId('desktop-email-enabled')).toBeNull();
  });

  it('draws a field error under the switch', async () => {
    const { transport } = wire((url, init) => (
      (init.method ?? 'GET') === 'GET' ? jsonAnswer(EMAIL_MIRROR) : jsonAnswer({ errors: { enabled: ['That could not be saved.'] } })
    ));
    render(<DesktopTheme><SettingsEmail transport={transport} online account={`account-${accounts}`} /></DesktopTheme>);
    fireEvent.click(await screen.findByRole('switch'));
    expect(await screen.findByText('That could not be saved.')).toBeTruthy();
  });

  it('StrictMode never posts on a bare mount — only a real toggle does', async () => {
    const { sent, transport } = wire((url) => (
      url.endsWith('/api/v1/account/email') ? jsonAnswer(EMAIL_MIRROR) : jsonAnswer({ ok: true, message: null })
    ));
    render(<StrictMode><DesktopTheme><SettingsEmail transport={transport} online account={`account-${accounts}`} /></DesktopTheme></StrictMode>);
    await screen.findByTestId('desktop-email-enabled');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(sent.filter(one => one.method === 'POST')).toEqual([]);

    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(sent.some(one => one.method === 'POST')).toBe(true));
    expect(sent.filter(one => one.method === 'POST')).toHaveLength(1);
  });
});

/** `revision` bumps on every write, `DesktopWork.tsx`'s own `bumpAndSync` — so a re-read picks up the queued change. */
function FocusHarness({ db, locked }: { db: Awaited<ReturnType<typeof localDb>>; locked?: boolean }) {
  const [revision, setRevision] = useState(0);
  return <SettingsFocus db={db} revision={revision} onChanged={() => setRevision(value => value + 1)} locked={locked} />;
}

describe('Settings › Focus', () => {
  it('saves the full payload (minutes, break and log_time) and resets through the queue, including while offline', async () => {
    const db = await localDb();
    render(<DesktopTheme><FocusHarness db={db} /></DesktopTheme>);

    fireEvent.change(await screen.findByTestId('tasks-focus-minutes'), { target: { value: '45' } });
    fireEvent.change(screen.getByTestId('tasks-focus-break'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByTestId('tasks-focus-save'));

    await waitFor(async () => expect((await entries(db)).some(entry => entry.type === 'focus.preferences')).toBe(true));
    const saved = await storedFocusPrefs(db);
    expect(saved?.focusMinutes).toBe(45);
    expect(saved?.breakMinutes).toBe(15);
    expect(saved?.logTime).toBe(true);

    fireEvent.click(await screen.findByTestId('tasks-focus-reset'));
    await waitFor(async () => expect((await entries(db)).some(entry => entry.type === 'focus.reset')).toBe(true));
  });

  it('a failed save flashes the existing failure sentence rather than throwing', async () => {
    failFocusSave = true;
    const db = await localDb();
    render(<DesktopTheme><FocusHarness db={db} /></DesktopTheme>);
    fireEvent.click(await screen.findByTestId('tasks-focus-save'));
    await waitFor(() => expect(flash).toHaveBeenCalledWith(expect.stringMatching(/./), 'danger'));
    expect((await entries(db)).some(entry => entry.type === 'focus.preferences')).toBe(false);
  });

  it('locked (mutationsLocked): Save and Reset are disabled, and a press queues nothing', async () => {
    const db = await localDb();
    render(<DesktopTheme><FocusHarness db={db} locked /></DesktopTheme>);
    const save = await screen.findByTestId('tasks-focus-save');
    expect(save.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(save);
    expect((await entries(db)).some(entry => entry.type === 'focus.preferences')).toBe(false);
  });
});

describe('DesktopWork settings pane wiring', () => {
  it('each rail row reads its own mirror path through its own container', async () => {
    const routed: Record<string, unknown> = {
      '/api/v1/account/notifications': NOTIFICATIONS_PROPS,
      '/api/v1/account/new-tasks': NEW_TASKS_PROPS,
      '/api/v1/account/habits': HABITS_PROPS,
      '/api/v1/account/email': EMAIL_MIRROR,
    };
    const { sent, transport: bare } = (() => {
      const s: { url: string; method: string }[] = [];
      const fetch = vi.fn(async (url: string, init: RequestInit) => {
        s.push({ url, method: init.method ?? 'GET' });
        const path = new URL(url).pathname;
        return new Response(JSON.stringify(routed[path] ?? { ok: true, message: null }), { status: 200 });
      });
      return { sent: s, transport: httpTransport({ baseUrl: 'https://web.piju.app', token: 'tok', fetch: fetch as never }) };
    })();

    render(<DesktopTheme>
      <DesktopWork db={await localDb()} today={TODAY} online look={DEFAULT_LOOK} onLook={() => undefined} transport={bare} />
    </DesktopTheme>);
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
    fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
    const rail = () => within(screen.getByTestId('settings-rail-tabs'));

    fireEvent.click(await rail().findByText('Notifications'));
    await waitFor(() => expect(sent.some(one => one.url.endsWith('/api/v1/account/notifications'))).toBe(true));

    fireEvent.click(rail().getByText('New tasks'));
    await waitFor(() => expect(sent.some(one => one.url.endsWith('/api/v1/account/new-tasks'))).toBe(true));

    fireEvent.click(rail().getByText('Habits'));
    await waitFor(() => expect(sent.some(one => one.url.endsWith('/api/v1/account/habits'))).toBe(true));

    fireEvent.click(rail().getByText('Email to task'));
    await waitFor(() => expect(sent.some(one => one.url.endsWith('/api/v1/account/email'))).toBe(true));
    expect(screen.queryByText(EMAIL_MIRROR.mailAddress)).toBeNull();

    // Focus is the queued tab — no HTTP mirror, its own view mounts.
    fireEvent.click(rail().getByText('Focus'));
    expect(await screen.findByTestId('desktop-focus-settings')).toBeTruthy();
  });
});

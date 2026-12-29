// @vitest-environment jsdom
/**
 * `AppProvider`'s Focus reconcile, end to end against a REAL store and the
 * REAL `reconcileRun`/`syncFocusNotifications` — only `expo-notifications`
 * itself is stubbed. `state.test.tsx` covers the wiring (which effect fires
 * when) with those two mocked as spies; this file covers what the review
 * asked for separately: a sign-out or `forgetWorkspace` clears `focus_run`
 * directly, with no `cancelFocus` of its own (D15 fix 4) — banners are left
 * scheduled until the next revision's reconcile catches it for real.
 */
import React from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { saveFocusRun } from '@piju/core/store/store';
import { startRun } from '@piju/core/when/focusRun';
import type { Db } from '@piju/core/store/db';

const TENANT = 1;

let db: Db;

vi.mock('react-native', () => ({
  View: ({ children, ...props }: { children?: React.ReactNode }) => React.createElement('div', props, children),
  Alert: { alert: vi.fn() },
  useColorScheme: () => 'light',
  Appearance: { setColorScheme: () => {}, getColorScheme: () => 'light' },
  Platform: { OS: 'ios' },
  AppState: {
    currentState: 'active',
    addEventListener: () => ({ remove: () => {} }),
  },
}));

vi.mock('../theme', () => ({
  applyPalette: vi.fn(),
  colour: new Proxy({}, { get: () => '#000' }),
  DEFAULT_ACCENT: '#000',
}));

vi.mock('../platform', () => ({
  AUTH_BASE_URL: 'https://auth.test',
  DEFAULT_BASE_URL: 'https://piju.test',
  appClient: () => 'ios/1.0.0',
  deviceLabel: () => 'Test phone',
  deviceLanguage: () => 'en',
  deviceRandomBytes: (n: number) => new Uint8Array(n),
  deviceSha256: async () => '',
  deviceTimezone: () => 'UTC',
  keychain: () => ({}),
  openStore: async () => db,
}));

vi.mock('../../session/secure', () => ({
  loadPairing: vi.fn(async () => null),
  savePairing: vi.fn(async (_store: unknown, pairing: unknown) => pairing),
  forgetPairing: vi.fn(async () => {}),
  readPairingLink: vi.fn(),
}));

vi.mock('expo-web-browser', () => ({}));
vi.mock('../push', () => ({ drawNotificationsInForeground: vi.fn(), enablePush: vi.fn(async () => false) }));
// `reminder-notify.ts` (real, below) now reads `dev-build.ts`'s `isDevBuild`,
// which reads the real `expo-application` — that drags in `expo`, which
// wants the RN `__DEV__` global this test environment does not provide
// (`push.test.ts`'s own note). Never the dev build here.
vi.mock('../dev-build', () => ({ isDevBuild: () => false }));

const notifications = vi.hoisted(() => ({ cancelled: [] as string[], dismissed: [] as string[] }));

vi.mock('expo-notifications', () => ({
  setNotificationChannelAsync: vi.fn(async () => null),
  scheduleNotificationAsync: vi.fn(async (request: { identifier: string }) => request.identifier),
  cancelScheduledNotificationAsync: vi.fn(async (id: string) => { notifications.cancelled.push(id); }),
  dismissNotificationAsync: vi.fn(async (id: string) => { notifications.dismissed.push(id); }),
  AndroidImportance: { HIGH: 6 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

// `@piju/core/actions/write` (`reconcileRun`) and `../focus-notify`
// (`syncFocusNotifications`, `scheduleFocus`) are DELIBERATELY real here.

import { AppProvider, useApp } from '../state';
import { scheduleFocus } from '../focus-notify';
import { focusLabels } from '@piju/ui/focus-labels';

function Probe(): React.ReactElement {
  const app = useApp();

  return <button onClick={() => app.touch()}>touch</button>;
}

beforeEach(async () => {
  db = await freshDb();
  notifications.cancelled = [];
  notifications.dismissed = [];
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, 10, 'Board', 'team')", [TENANT]);
  await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (?, 100, 10, 'Task', 'task', 'medium')", [TENANT]);
});

afterEach(() => cleanup());

it('a run whose row was cleared directly (sign-out, forgetWorkspace — no cancelFocus of their own) is cancelled for real on the next revision', async () => {
  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);
  await scheduleFocus(run, focusLabels('en'), 'Task'); // banners genuinely scheduled

  // The app is ALREADY RUNNING with this run live — its own launch-time
  // reconcile has already passed, and found nothing to cancel.
  const { getByText } = render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(getByText('touch')).toBeTruthy());
  notifications.cancelled = [];
  notifications.dismissed = [];

  // `forgetWorkspace`/`unpair`'s own shape, happening WHILE the app is open:
  // the row is gone, with no `cancelFocus` call of their own — only the next
  // revision's reconcile can catch this (D15 fix 4, `[db, revision]`).
  await db.run('delete from focus_run');
  fireEvent.click(getByText('touch'));

  await waitFor(() => {
    expect(notifications.cancelled).toEqual(expect.arrayContaining(['piju.focus.run', 'piju.focus.break']));
  });
  expect(notifications.dismissed).toContain('piju.focus.sticky');
});

it('costs nothing when nothing was ever scheduled — no native calls on an ordinary launch', async () => {
  render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(document.body.textContent).toContain('touch'));

  expect(notifications.cancelled).toHaveLength(0);
  expect(notifications.dismissed).toHaveLength(0);
});

// @vitest-environment jsdom
/**
 * `app.savePreferences` — the phone's offline path for language, week start,
 * clock and zone (`dev-docs/2026-10-04-offline-profile-preferences.md`): a pick
 * is queued as `profile.preferences` and drawn at once, a server answer never
 * overwrites it while it is queued, and the server's values come back once the
 * queue is empty (a refusal included).
 */
import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { rememberWorkspaces } from '@piju/core/store/store';
import { saveProfilePreferences } from '@piju/core/actions/write';
import { entries, queuedProfilePreferences } from '@piju/core/store/queue';
import { syncScreen } from '@piju/core/view/sync';
import type { Db } from '@piju/core/store/db';
import type { Pairing } from '../../session/secure';
import type { App } from '../state';

let db: Db;
const PAIRING: Pairing = { baseUrl: 'https://piju.test', token: '1|abc', locale: 'en', weekStart: 'monday', timeFormat: 'auto' };
let storedPairing: Pairing | null = null;
let serverLanguage: string | null = 'en';
let latest: App;

vi.mock('react-native', () => ({
  View: ({ children, ...props }: { children?: React.ReactNode }) => React.createElement('div', props, children),
  Alert: { alert: vi.fn() },
  useColorScheme: () => 'light',
  Appearance: { setColorScheme: () => {}, getColorScheme: () => 'light' },
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock('../theme', () => ({ applyPalette: vi.fn(), colour: new Proxy({}, { get: () => '#000' }), DEFAULT_ACCENT: '#000' }));
vi.mock('../editor/images', () => ({ forgetImages: vi.fn() }));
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
  forgetCachedPhotos: vi.fn(),
}));
vi.mock('../../session/secure', () => ({
  loadPairing: vi.fn(async () => storedPairing),
  savePairing: vi.fn(async (_store: unknown, pairing: Pairing) => { storedPairing = pairing; return pairing; }),
  forgetPairing: vi.fn(async () => { storedPairing = null; }),
  readPairingLink: vi.fn(() => PAIRING),
}));
vi.mock('expo-web-browser', () => ({}));
vi.mock('../push', () => ({ drawNotificationsInForeground: vi.fn(), enablePush: vi.fn(async () => false) }));
vi.mock('../reminder-notify', () => ({ planReminders: vi.fn(async () => {}), reportReminders: vi.fn(async () => {}), cancelReminders: vi.fn(async () => {}) }));
vi.mock('../focus-notify', () => ({ syncFocusNotifications: vi.fn(async () => {}) }));
vi.mock('@piju/core/actions/write', async (original) => ({ ...(await original<object>()), reconcileRun: vi.fn(async () => 'phase' as const) }));

const { http } = vi.hoisted(() => ({ http: vi.fn() }));
vi.mock('@piju/core/wire/transport', () => ({ httpTransport: vi.fn(() => http), publicTransport: vi.fn(() => http) }));

// A sync that has sent everything when `drains` is on: the outbox is empty afterwards.
let drains = false;
vi.mock('@piju/core/sync/sync', () => ({
  sync: vi.fn(async () => {
    if (drains) await db.run("delete from queue where type = 'profile.preferences'");

    return { results: [], refused: [], parked: false };
  }),
}));

import { AppProvider, useApp } from '../state';

function Probe(): React.ReactElement {
  latest = useApp();

  return <div data-testid="locale">{latest.locale}/{latest.weekStart}/{latest.timeFormat}</div>;
}

const answer = () => ({
  status: 200,
  headers: {},
  body: { profile: { id: 7, name: 'Bo', initials: 'B', email: 'bo@test', language: serverLanguage, languages: ['en', 'it'], timezone: null, week_start: 'monday', time_format: 'auto' } },
});

beforeEach(async () => {
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: 1, name: 'Workspace', is_default: true }]);
  storedPairing = PAIRING;
  serverLanguage = 'en';
  drains = false;
  http.mockReset();
  http.mockImplementation(async () => answer());
});

afterEach(() => cleanup());

const open = async () => {
  const view = render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(latest?.pairing).toBeTruthy());
  await waitFor(() => expect(http).toHaveBeenCalled());

  return view;
};

it('queues the pick, draws it at once and keeps it on a cold start, with no connection', async () => {
  http.mockRejectedValue(Object.assign(new Error('offline'), { name: 'TransportError' }));
  const { getByTestId } = await open();

  await latest.savePreferences({ language: 'it', weekStart: 'sunday', timeFormat: '12h' });

  await waitFor(() => expect(getByTestId('locale').textContent).toBe('it/sunday/12h'));
  expect(await queuedProfilePreferences(db)).toEqual({ language: 'it', week_start: 'sunday', time_format: '12h' });
  expect((await entries(db)).map((one) => one.type)).toEqual(['profile.preferences']);
  expect(storedPairing).toMatchObject({ locale: 'it', weekStart: 'sunday', timeFormat: '12h' });
  // The Sync page's own line for a row waiting to go.
  expect((await syncScreen(db, '2026-10-04')).waiting.map((one) => one.what)).toContain('Changed your preferences');
});

it('does not let a server answer put the old language back while the pick is still queued', async () => {
  const { getByTestId } = await open();

  await latest.savePreferences({ language: 'it' });
  await waitFor(() => expect(getByTestId('locale').textContent).toBe('it/monday/auto'));
  await latest.transport!({ method: 'GET', path: '/api/v1/profile', headers: {} });
  await new Promise((done) => setTimeout(done, 50));

  expect(getByTestId('locale').textContent).toBe('it/monday/auto');
});

it('brings the server\'s language back once the queue is empty, which is how a refusal reads', async () => {
  const { getByTestId } = await open();

  await latest.savePreferences({ language: 'it' });
  await waitFor(() => expect(getByTestId('locale').textContent).toBe('it/monday/auto'));

  // The sync drains the row; the server never took it and still says English.
  drains = true;
  await act(() => latest.syncNow());
  expect(await queuedProfilePreferences(db)).toBeNull();
  await waitFor(() => expect(getByTestId('locale').textContent).toBe('en/monday/auto'));
});

it('keeps the pick when the server took it', async () => {
  const { getByTestId } = await open();

  serverLanguage = 'it';
  await latest.savePreferences({ language: 'it' });
  drains = true;
  await act(() => latest.syncNow());
  expect(await queuedProfilePreferences(db)).toBeNull();

  await new Promise((done) => setTimeout(done, 50));
  expect(getByTestId('locale').textContent).toBe('it/monday/auto');
});

it('re-reads after a restart that found a row still queued, so a refusal still reverts', async () => {
  await saveProfilePreferences(db, { language: 'it' });
  storedPairing = { ...PAIRING, locale: 'it' };
  // Launched with no signal: no answer arrives to mark the re-read as owed.
  http.mockRejectedValue(Object.assign(new Error('offline'), { name: 'TransportError' }));
  const { getByTestId } = await open();
  http.mockImplementation(async () => answer());

  expect(getByTestId('locale').textContent).toBe('it/monday/auto');

  drains = true;
  await act(() => latest.syncNow());
  await waitFor(() => expect(getByTestId('locale').textContent).toBe('en/monday/auto'));
});

it('does not PATCH the handset\'s own zone and language over a pick still queued', async () => {
  await saveProfilePreferences(db, { language: 'de' });
  serverLanguage = null;
  await open();
  await new Promise((done) => setTimeout(done, 50));

  expect(http.mock.calls.filter(([request]) => request.method === 'PATCH')).toHaveLength(0);
});

it('remembers the server\'s language list with the pairing', async () => {
  await open();

  await waitFor(() => expect(storedPairing?.languages).toEqual(['en', 'it']));
});

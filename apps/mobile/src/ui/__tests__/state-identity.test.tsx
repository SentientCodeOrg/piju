// @vitest-environment jsdom
/**
 * The reader's own account id (`identity`, `who = 1`), which `view.following`,
 * `comment.mine`, "assigned to me" and the auto-follow-on-create all read
 * through `storedMe()`/`myId()` (`packages/core/store/store.ts`,
 * `packages/core/store/apply.ts`) and which stayed permanently empty on a
 * phone that never called `rememberMe()`. Mirrors the desktop's `expose()`
 * (`apps/desktop/src/session/runtime.ts`): the profile answer `AppProvider`
 * already fetches to follow the phone's own timezone/language (`state.tsx`'s
 * "Refresh once per paired session" effect) now also fills `identity`,
 * through that same writer, the moment a paired session has one — after a
 * fresh sign-in and on every launch that already holds one.
 */
import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { rememberMe, storedMe } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import type { Pairing } from '../../session/secure';

let db: Db;
const PAIRING: Pairing = { baseUrl: 'https://piju.test', token: '1|abc' };
const ACCOUNT = { id: 7, name: 'Bo', initials: 'B', email: 'bo@test', timezone: null, timezoneAuto: false, username: null, language: null, languages: [], hasPhoto: false, hasPassword: true, since: null };

let storedPairing: Pairing | null = null;

vi.mock('react-native', () => ({
  View: ({ children, ...props }: { children?: React.ReactNode }) => React.createElement('div', props, children),
  Alert: { alert: vi.fn() },
  useColorScheme: () => 'light',
  Appearance: { setColorScheme: () => {}, getColorScheme: () => 'light' },
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
}));

vi.mock('../theme', () => ({
  applyPalette: vi.fn(),
  colour: new Proxy({}, { get: () => '#000' }),
  DEFAULT_ACCENT: '#000',
}));

const { forgetCachedPhotos, forgetImages } = vi.hoisted(() => ({ forgetCachedPhotos: vi.fn(), forgetImages: vi.fn() }));
vi.mock('../editor/images', () => ({ forgetImages }));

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
  forgetCachedPhotos,
}));

vi.mock('../../session/secure', () => ({
  loadPairing: vi.fn(async () => storedPairing),
  savePairing: vi.fn(async (_store: unknown, pairing: Pairing) => { storedPairing = pairing; return pairing; }),
  forgetPairing: vi.fn(async () => { storedPairing = null; }),
  readPairingLink: vi.fn(() => PAIRING),
}));

vi.mock('expo-web-browser', () => ({}));
vi.mock('../push', () => ({ drawNotificationsInForeground: vi.fn(), enablePush: vi.fn(async () => false) }));
// Local reminders name `expo-notifications`; their own suite is reminder-notify.test.ts.
vi.mock('../reminder-notify', () => ({ planReminders: vi.fn(async () => {}), reportReminders: vi.fn(async () => {}), cancelReminders: vi.fn(async () => {}) }));
vi.mock('@piju/core/actions/write', () => ({ reconcileRun: vi.fn(async () => 'phase' as const) }));
vi.mock('../focus-notify', () => ({ syncFocusNotifications: vi.fn(async () => {}) }));

vi.mock('@piju/core/wire/transport', () => ({
  httpTransport: vi.fn(() => (async () => ({ status: 200, body: {} })) as unknown),
  publicTransport: vi.fn(() => (async () => ({ status: 200, body: {} })) as unknown),
}));

const { profile, saveProfile } = vi.hoisted(() => ({
  profile: vi.fn(async () => ACCOUNT),
  saveProfile: vi.fn(async () => {}),
}));

vi.mock('@piju/core/wire/profile', () => ({ profile, saveProfile, isoDayOf: (w: string) => (w === 'sunday' ? 7 : w === 'saturday' ? 6 : 1) }));
vi.mock('@piju/core/sync/sync', () => ({ sync: vi.fn(async () => ({ results: [], refused: [], parked: false })) }));

import { AppProvider, useApp } from '../state';

function Probe(): React.ReactElement {
  const app = useApp();

  return (
    <>
      <div data-testid="ready">{app.pairing ? 'paired' : 'unpaired'}</div>
      <div data-testid="me">{String(app.me)}</div>
      <button onClick={() => void app.pair('piju://pair?…')}>pair</button>
      <button onClick={() => void app.unpair()}>unpair</button>
    </>
  );
}

beforeEach(async () => {
  db = await freshDb();
  storedPairing = null;
  profile.mockClear();
  saveProfile.mockClear();
  forgetCachedPhotos.mockClear();
});

afterEach(() => cleanup());

it('fills identity once a fresh sign-in has a profile answer', async () => {
  const { getByText } = render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(getByText('unpaired')).toBeTruthy());
  expect(await storedMe(db)).toBeNull();

  getByText('pair').click();

  await waitFor(async () => expect(await storedMe(db)).toEqual({ id: 7, name: 'Bo', initials: 'B' }));
});

it('heals a phone already signed in: launch with a session and an empty identity fills it', async () => {
  storedPairing = PAIRING;

  render(<AppProvider><Probe /></AppProvider>);

  await waitFor(async () => expect(await storedMe(db)).toEqual({ id: 7, name: 'Bo', initials: 'B' }));
});

it('does not ask again once identity is already known', async () => {
  storedPairing = PAIRING;
  await rememberMe(db, { id: 7, name: 'Bo', initials: 'B' });

  render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(profile).toHaveBeenCalled());
  expect(await storedMe(db)).toEqual({ id: 7, name: 'Bo', initials: 'B' });
});

it('clears identity on sign-out, exactly as forgetEverything already does', async () => {
  storedPairing = PAIRING;
  await rememberMe(db, { id: 7, name: 'Bo', initials: 'B' });

  const { getByText } = render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(getByText('paired')).toBeTruthy());

  getByText('unpair').click();

  await waitFor(async () => expect(await storedMe(db)).toBeNull());
});

/**
 * Adversarial round finding: `cacheOwnPhoto`/`cachePersonPhoto` key their
 * files by a numeric id, which a re-pair to a DIFFERENT account can reuse —
 * a face left on disk under somebody else's old id would draw as them on
 * this phone, under a name it no longer means. `forgetCachedPhotos()` is the
 * sign-out path's own call, beside `forgetEverything`.
 */
it('wipes the cached photo directories on sign-out, beside forgetEverything', async () => {
  storedPairing = PAIRING;

  const { getByText } = render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(getByText('paired')).toBeTruthy());
  expect(forgetCachedPhotos).not.toHaveBeenCalled();

  getByText('unpair').click();

  await waitFor(() => expect(forgetCachedPhotos).toHaveBeenCalledOnce());
  // The note pictures held in memory go with them (phase P).
  expect(forgetImages).toHaveBeenCalledOnce();
});

/** P2: `AppState.me` is the stored reader's id — the lists that are all theirs hide their own face by it. */
it('exposes the stored reader id as app.me, null until there is one', async () => {
  const { getByTestId } = render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(getByTestId('ready').textContent).toBe('unpaired'));
  expect(getByTestId('me').textContent).toBe('null');

  cleanup();
  await rememberMe(db, { id: 7, name: 'Bo', initials: 'B' });
  const again = render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(again.getByTestId('me').textContent).toBe('7'));
});

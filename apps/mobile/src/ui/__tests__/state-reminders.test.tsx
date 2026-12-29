// @vitest-environment jsdom
/**
 * `state.tsx`'s local-reminder wiring (dev-docs/2026-09-25-phone-local-reminders.md),
 * by call order: a sync reports BEFORE it pulls, then plans and reports again;
 * every registration reports; a foreground re-plans; unpair cancels before
 * and after the store is wiped. Deleting any one call fails a test here.
 */
import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import type { Db } from '@piju/core/store/db';
import type { Pairing } from '../../session/secure';

let db: Db;
const PAIRING: Pairing = { baseUrl: 'https://piju.test', token: '1|abc' };
const { log, appState } = vi.hoisted(() => ({ log: [] as string[], appState: { listeners: [] as ((next: string) => void)[] } }));
let storedPairing: Pairing | null = null;

vi.mock('react-native', () => ({
  View: ({ children, ...props }: { children?: React.ReactNode }) => React.createElement('div', props, children),
  Alert: { alert: vi.fn() },
  useColorScheme: () => 'light',
  Appearance: { setColorScheme: () => {}, getColorScheme: () => 'light' },
  AppState: {
    currentState: 'active',
    addEventListener: (_: string, listener: (next: string) => void) => {
      appState.listeners.push(listener);

      return { remove: () => { appState.listeners = appState.listeners.filter((one) => one !== listener); } };
    },
  },
}));
vi.mock('../theme', () => ({ applyPalette: vi.fn(), colour: new Proxy({}, { get: () => '#000' }), DEFAULT_ACCENT: '#000' }));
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
vi.mock('../push', () => ({
  drawNotificationsInForeground: vi.fn(),
  enablePush: vi.fn(async (_t: unknown, tags?: string[]) => { log.push(`register ${JSON.stringify(tags)}`); return true; }),
  reportPush: vi.fn(async () => true),
}));
vi.mock('../reminder-notify', () => ({
  planReminders: vi.fn(async () => { log.push('plan'); }),
  reportReminders: vi.fn(async (_db: unknown, send: (tags: string[] | undefined) => Promise<boolean>, always?: boolean) => {
    log.push(`report ${always === true}`);
    if (always) await send(['piju.r.i1.1']);
  }),
  cancelReminders: vi.fn(async () => { log.push('cancel'); }),
}));
vi.mock('@piju/core/store/store', async (original) => {
  const real = await original<typeof import('@piju/core/store/store')>();

  return { ...real, forgetEverything: async (db: Db) => { log.push('forget'); await real.forgetEverything(db); } };
});
vi.mock('@piju/core/actions/write', () => ({ reconcileRun: vi.fn(async () => null) }));
vi.mock('../focus-notify', () => ({ syncFocusNotifications: vi.fn(async () => {}) }));
vi.mock('@piju/core/wire/transport', () => ({
  httpTransport: vi.fn(() => (async () => ({ status: 200, body: {} })) as unknown),
  publicTransport: vi.fn(() => (async () => ({ status: 200, body: {} })) as unknown),
}));
vi.mock('@piju/core/wire/profile', () => ({ profile: vi.fn(async () => ({ id: 7, name: 'Bo', initials: 'B' })), saveProfile: vi.fn(async () => {}), isoDayOf: () => 1 }));
vi.mock('@piju/core/sync/sync', () => ({ sync: vi.fn(async (_db: unknown, _transport: unknown, options: Record<string, unknown>) => { log.push('sync'); syncOptions.push(options); return { results: [], refused: [], parked: false }; }) }));
const syncOptions: Array<Record<string, unknown>> = [];

import { AppProvider, useApp } from '../state';

function Probe(): React.ReactElement {
  const app = useApp();

  return (
    <>
      <div data-testid="ready">{app.pairing ? 'paired' : 'unpaired'}</div>
      <button onClick={() => void app.unpair()}>unpair</button>
    </>
  );
}

beforeEach(async () => {
  db = await freshDb();
  storedPairing = PAIRING;
  log.length = 0;
  appState.listeners = [];
});

afterEach(() => cleanup());

it('a sync reports before it pulls, then plans and reports a moved set', async () => {
  render(<AppProvider><Probe /></AppProvider>);
  await waitFor(() => expect(log).toContain('sync'));
  await waitFor(() => expect(log.lastIndexOf('report false')).toBeGreaterThan(log.indexOf('sync')));

  const sync = log.indexOf('sync');

  expect(log.slice(0, sync)).toContain('report false');
  expect(log.slice(sync + 1)).toEqual(expect.arrayContaining(['plan', 'report false']));
  expect(log.indexOf('plan', sync)).toBeLessThan(log.indexOf('report false', sync));
});

it('every registration carries the report', async () => {
  render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(log).toContain('register ["piju.r.i1.1"]'));
  expect(log.indexOf('report true')).toBeLessThan(log.indexOf('register ["piju.r.i1.1"]'));
});

it('a foreground re-plans', async () => {
  render(<AppProvider><Probe /></AppProvider>);
  await waitFor(() => expect(log).toContain('sync'));
  await waitFor(() => expect(log).toContain('plan'));

  const before = log.filter((one) => one === 'plan').length;

  appState.listeners.forEach((listener) => listener('active'));

  expect(log.filter((one) => one === 'plan').length).toBeGreaterThan(before);
});

it('unpair cancels every reminder before the store is wiped, and again after', async () => {
  const { getByText } = render(<AppProvider><Probe /></AppProvider>);
  await waitFor(() => expect(getByText('paired')).toBeTruthy());

  getByText('unpair').click();
  await waitFor(() => expect(getByText('unpaired')).toBeTruthy());

  const forget = log.indexOf('forget');

  expect(forget).toBeGreaterThan(-1);
  expect(log.slice(0, forget)).toContain('cancel');
  expect(log.slice(forget)).toContain('cancel');
});

it('the phone asks for note files and note templates (phase P)', async () => {
  render(<AppProvider><Probe /></AppProvider>);
  await waitFor(() => expect(syncOptions.length).toBeGreaterThan(0));

  expect(syncOptions[0]).toMatchObject({ noteFiles: true, noteTemplates: true });
});

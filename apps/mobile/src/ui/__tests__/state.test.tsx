// @vitest-environment jsdom
/**
 * `AppProvider`'s Focus reconcile (D15): once at launch and again on every
 * foreground, sharing `focus-notify.ts`'s sync with the screen's own tick
 * (`focus-timer.ts`) and Shell's explicit settles. Everything else about
 * `AppProvider` — signing in, syncing — is untouched by this batch and stays
 * unpaired here, which keeps every transport-gated effect a no-op.
 */
import React from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import type { Db } from '@piju/core/store/db';
import { holdUnsentLook, rememberAppearance, storedAppearance, unsentLook } from '@piju/core/store/store';

let db: Db;
const appStateListeners: Record<string, ((state: string) => void)[]> = {};

vi.mock('react-native', () => ({
  View: ({ children, ...props }: { children?: React.ReactNode }) => React.createElement('div', props, children),
  Alert: { alert: vi.fn() },
  useColorScheme: () => 'light',
  Appearance: { setColorScheme: () => {}, getColorScheme: () => 'light' },
  AppState: {
    currentState: 'active',
    addEventListener: (event: string, cb: (state: string) => void) => {
      (appStateListeners[event] ??= []).push(cb);

      return { remove: () => { appStateListeners[event] = (appStateListeners[event] ?? []).filter((f) => f !== cb); } };
    },
  },
}));

vi.mock('../theme', () => ({
  applyPalette: vi.fn(),
  colour: new Proxy({}, { get: () => '#000' }),
  DEFAULT_ACCENT: '#000',
}));

const highContrast = vi.hoisted(() => ({ os: false }));

vi.mock('../highContrast', () => ({ useOSHighContrast: () => highContrast.os }));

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

// ⚠️ NULL BY DEFAULT, EVERY OTHER TEST'S OWN REASON (this file's own top
// docblock: "stays unpaired here"). Only the `setLook`-over-the-wire tests
// below set this before rendering, so nothing else in this file gains a
// transport — and with it, a `syncNow()` at mount that would bump `revision`
// and break the exact `reconcileRun`/`syncFocusNotifications` call counts
// above.
const pairingHeld = vi.hoisted(() => ({ value: null as { baseUrl: string; token: string } | null }));

vi.mock('../../session/secure', () => ({
  loadPairing: vi.fn(async () => pairingHeld.value),
  savePairing: vi.fn(async (_store: unknown, pairing: unknown) => pairing),
  forgetPairing: vi.fn(async () => {}),
  readPairingLink: vi.fn(),
}));

// ⚠️ ALWAYS REFUSES, ON PURPOSE — `setLook`'s send always lands in the
// `TransportError` branch, so it holds what it sent (`holdUnsentLook`) rather
// than needing a real server's answer to prove what it SENT.
const transportFails = vi.hoisted(() => ({ value: true }));

vi.mock('@piju/core/wire/transport', () => ({
  httpTransport: () => async () => {
    if (transportFails.value) {
      const error = new Error('offline');
      error.name = 'TransportError';
      throw error;
    }

    return { status: 200, headers: {}, body: {} };
  },
  publicTransport: () => async () => { throw new Error('unused in this suite'); },
}));

// A phone's store takes longer than a frame to answer; node's never does.
vi.mock('@piju/core/store/queue', async (original) => {
  const real = await original<typeof import('@piju/core/store/queue')>();

  return {
    ...real,
    queuedProfilePreferences: async (held: Db) => {
      await new Promise((done) => setTimeout(done, 30));

      return real.queuedProfilePreferences(held);
    },
  };
});

vi.mock('expo-web-browser', () => ({}));
vi.mock('../push', () => ({ drawNotificationsInForeground: vi.fn(), enablePush: vi.fn(async () => false) }));
// Local reminders name `expo-notifications`; their own suite is reminder-notify.test.ts.
vi.mock('../reminder-notify', () => ({ planReminders: vi.fn(async () => {}), reportReminders: vi.fn(async () => {}), cancelReminders: vi.fn(async () => {}) }));

const { reconcileRun } = vi.hoisted(() => ({ reconcileRun: vi.fn(async (..._args: unknown[]) => 'phase' as const) }));

vi.mock('@piju/core/actions/write', () => ({ reconcileRun }));

const { syncFocusNotifications } = vi.hoisted(() => ({ syncFocusNotifications: vi.fn(async (..._args: unknown[]) => {}) }));

vi.mock('../focus-notify', () => ({ syncFocusNotifications }));

import { AppProvider, useApp } from '../state';
import { applyPalette } from '../theme';

function Probe(): React.ReactElement {
  const app = useApp();

  return (
    <>
      <div data-testid="ready">{app.pairing ? 'paired' : 'unpaired'}</div>
      <button onClick={() => app.touch()}>touch</button>
      <button onClick={() => void app.setLook({ accent: 'forest' })}>set accent</button>
      <button onClick={() => void app.setLook({ density: 'compact' })}>set density</button>
      <button onClick={() => void app.setLook({ pureBlack: true })}>set pure black</button>
    </>
  );
}

beforeEach(async () => {
  db = await freshDb();
  reconcileRun.mockClear();
  syncFocusNotifications.mockClear();
  (applyPalette as any).mockClear();
  highContrast.os = false;
  pairingHeld.value = null;
  transportFails.value = true;
  for (const key of Object.keys(appStateListeners)) delete appStateListeners[key];
});

afterEach(() => cleanup());

it('reconciles Focus once the store opens, and syncs notifications with the answer', async () => {
  render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(reconcileRun).toHaveBeenCalledTimes(1));
  expect(reconcileRun.mock.calls[0]?.[3]).toBe('Focus timer');
  await waitFor(() => expect(syncFocusNotifications).toHaveBeenCalledTimes(1));
  expect(syncFocusNotifications.mock.calls[0]?.[2]).toBe('phase');
});

// The sign-in screen flashed on every cold start: the store was handed down one
// read before the pairing was, and `Shell` draws the door while there is none.
it('never says unpaired on its way to a held pairing', async () => {
  pairingHeld.value = { baseUrl: 'https://piju.test', token: 't' };
  const seen: string[] = [];
  const Watch = (): null => {
    seen.push(useApp().pairing ? 'paired' : 'unpaired');

    return null;
  };

  render(<AppProvider><Watch /></AppProvider>);

  await waitFor(() => expect(seen).toContain('paired'));
  expect(seen).not.toContain('unpaired');
});

it('reconciles again on every foreground (AppState "active")', async () => {
  render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(reconcileRun).toHaveBeenCalledTimes(1));

  appStateListeners.change?.forEach((cb) => cb('active'));

  await waitFor(() => expect(reconcileRun).toHaveBeenCalledTimes(2));
});

it('reconciles again on every revision — a sign-out or forgetWorkspace touch()es on its way out (D15 fix 4)', async () => {
  const { getByText } = render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(reconcileRun).toHaveBeenCalledTimes(1));

  fireEvent.click(getByText('touch'));

  await waitFor(() => expect(reconcileRun).toHaveBeenCalledTimes(2));
});

it('does nothing on a background transition', async () => {
  render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(reconcileRun).toHaveBeenCalledTimes(1));

  appStateListeners.change?.forEach((cb) => cb('background'));

  // No new call queued by the background transition itself.
  expect(reconcileRun).toHaveBeenCalledTimes(1);
});

// ⚠️ EFFECTIVE CONTRAST IS THE STORED SETTING OR THE OS READ, NEVER THE OS
// ALONE — the stored `high_contrast` is false by default here (nothing
// synced yet), so this pins the OS half of the OR.
it('passes the OS "increase contrast" read through to the palette as high contrast', async () => {
  highContrast.os = true;

  render(<AppProvider><Probe /></AppProvider>);

  await waitFor(() => expect(applyPalette).toHaveBeenCalled());
  const last = (applyPalette as any).mock.calls.at(-1);

  expect(last[3]).toBe('high');
});

/**
 * ⚠️ NOT `look.highContrast` EITHER — the adversarial-review bug this pins.
 * `next.highContrast` (`wanted.highContrast ?? look.highContrast`) is right
 * for the SCREEN, so the palette does not flicker, but `rememberAppearance`
 * used to be handed `next` wholesale: a sync (or another device, or a `true`
 * this very screen has not re-read into React state yet — no `revision` bump
 * between the write below and the click) leaves this device's OWN `look.highContrast`
 * stale at `false`, and an accent-only tap that trusted it would stamp that
 * stale `false` over the DB row a moment after something else set it `true`.
 * Only `wanted.highContrast` (undefined here) reaching the store keeps it safe.
 */
it('an accent-only setLook does not read back a stale local answer over a true already stored', async () => {
  const { getByText, findByText } = render(<AppProvider><Probe /></AppProvider>);

  await findByText('set accent');
  // What a sync just wrote — before this screen's own `look` state caught up.
  await rememberAppearance(db, { theme: 'system', accent: 'indigo', highContrast: true });

  fireEvent.click(getByText('set accent'));
  await waitFor(async () => expect(await storedAppearance(db)).toMatchObject({ accent: 'forest' }));

  expect(await storedAppearance(db)).toMatchObject({ highContrast: true });
});

/**
 * ⚠️ ROW 7, ADVERSARIAL REVIEW FINDING 6: A DENSITY-ONLY TAP MUST NOT SEND
 * (OR STORE) THEME/ACCENT/ANY OTHER FIELD IT NEVER TOUCHED. Paired, so the
 * PATCH is actually attempted; `transportFails` (always) means it lands in
 * `holdUnsentLook`, which is what lets this assert the WHOLE outgoing shape —
 * `sent` in `setLook` — through what got held, not only what got stored.
 */
it('a density-only setLook stores and sends only density', async () => {
  pairingHeld.value = { baseUrl: 'https://piju.test', token: 't' };
  await rememberAppearance(db, { theme: 'dark', accent: 'amber', muteColours: true });

  const { getByText, findByText } = render(<AppProvider><Probe /></AppProvider>);

  await findByText('set density');
  fireEvent.click(getByText('set density'));

  await waitFor(async () => expect(await storedAppearance(db)).toMatchObject({ density: 'compact' }));
  // Untouched: this tap named density alone, `rememberAppearance`'s own coalesce.
  expect(await storedAppearance(db)).toMatchObject({ muteColours: true });
  await waitFor(async () => expect(await unsentLook(db)).toMatchObject({
    density: 'compact', highContrast: undefined, muteColours: undefined, reduceMotion: undefined, textSize: undefined,
  }));
});

/** Same rule as the density-only tap above, for the newest field. */
it('a pure-black-only setLook stores and sends only pure_black', async () => {
  pairingHeld.value = { baseUrl: 'https://piju.test', token: 't' };
  await rememberAppearance(db, { theme: 'dark', accent: 'amber', muteColours: true });

  const { getByText, findByText } = render(<AppProvider><Probe /></AppProvider>);

  await findByText('set pure black');
  fireEvent.click(getByText('set pure black'));

  await waitFor(async () => expect(await storedAppearance(db)).toMatchObject({ pureBlack: true }));
  // Untouched: this tap named pure black alone, `rememberAppearance`'s own coalesce.
  expect(await storedAppearance(db)).toMatchObject({ muteColours: true });
  await waitFor(async () => expect(await unsentLook(db)).toMatchObject({
    pureBlack: true, highContrast: undefined, density: undefined, muteColours: undefined, reduceMotion: undefined, textSize: undefined,
  }));
});

/**
 * An earlier offline tap (mute colours) is still owed when a second, unrelated
 * tap (density) lands before the first ever reached the server — `setLook`'s
 * "the whole look goes" rule: the density tap's own PATCH must carry the
 * still-unsent mute-colours answer forward, not overwrite it with nothing.
 */
it('carries an earlier owed field forward when a later tap sends its own', async () => {
  pairingHeld.value = { baseUrl: 'https://piju.test', token: 't' };
  // The first tap (mute colours) never got an answer either — held before
  // this render, the way a previous run of this same app would have left it.
  await rememberAppearance(db, { theme: 'dark', accent: 'amber', muteColours: true });
  await holdUnsentLook(db, { theme: 'dark', accent: 'amber', muteColours: true });

  const { getByText, findByText } = render(<AppProvider><Probe /></AppProvider>);

  await findByText('set density');
  fireEvent.click(getByText('set density'));

  await waitFor(async () => expect(await unsentLook(db)).toMatchObject({ density: 'compact', muteColours: true }));
});

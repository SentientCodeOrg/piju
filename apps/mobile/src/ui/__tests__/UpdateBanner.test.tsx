// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const rn = vi.hoisted(() => ({ listener: null as ((state: string) => void) | null }));
vi.mock('react-native', async () => ({
  ...await import('@piju/ui'),
  AppState: { addEventListener: (_: string, fn: (state: string) => void) => { rn.listener = fn; return { remove: () => { rn.listener = null; } }; } },
}));
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: (_t, key) => `colour.${String(key)}` }),
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
}));
vi.mock('../state', () => ({ useApp: () => ({ locale: 'en' }) }));
const updates = vi.hoisted(() => ({
  isEnabled: true,
  pending: false,
  useUpdates: () => ({ isUpdatePending: updates.pending }),
  reloadAsync: vi.fn(async () => {}),
  checkForUpdateAsync: vi.fn(async () => ({ isAvailable: true })),
  fetchUpdateAsync: vi.fn(async () => ({})),
}));
vi.mock('expo-updates', () => ({
  get isEnabled() { return updates.isEnabled; },
  useUpdates: () => updates.useUpdates(),
  reloadAsync: () => updates.reloadAsync(),
  checkForUpdateAsync: () => updates.checkForUpdateAsync(),
  fetchUpdateAsync: () => updates.fetchUpdateAsync(),
}));

import { CHECK_EVERY_MS, UpdateBanner } from '../UpdateBanner';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); updates.pending = false; });

it('draws nothing until an update has been downloaded', () => {
  render(<UpdateBanner />);
  expect(screen.queryByTestId('update-banner')).toBeNull();
});

it('restarts into the downloaded update', () => {
  updates.pending = true;
  render(<UpdateBanner />);
  expect(screen.getByText('An update is ready.')).toBeTruthy();
  fireEvent.click(screen.getByText('Restart PiJu'));
  expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
});

it('dismiss hides it without restarting', () => {
  updates.pending = true;
  render(<UpdateBanner />);
  fireEvent.click(screen.getByLabelText('Dismiss'));
  expect(screen.queryByTestId('update-banner')).toBeNull();
  expect(updates.reloadAsync).not.toHaveBeenCalled();
});

it('a foreground checks and downloads, but not again within the throttle', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  render(<UpdateBanner />);
  rn.listener?.('active');
  expect(updates.checkForUpdateAsync).not.toHaveBeenCalled(); // the launch just checked

  vi.setSystemTime(Date.now() + CHECK_EVERY_MS + 1);
  await act(async () => { rn.listener?.('active'); });
  expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);

  await act(async () => { rn.listener?.('active'); });
  expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
});

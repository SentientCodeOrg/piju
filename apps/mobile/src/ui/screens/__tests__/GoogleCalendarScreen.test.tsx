// @vitest-environment jsdom
/**
 * D23 (c): the screen posts connect, opens Google's URL in an auth session
 * returning to the constant `piju://google-connected`, and says the status.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { surfaceLabels } from '@piju/ui/surface-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';

const held = vi.hoisted(() => ({
  offline: false,
  status: 200,
  body: { success: true, url: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc', max: 5 } as Record<string, unknown>,
  finishStatus: 200,
  finishBody: { success: true, status: 'ok' } as Record<string, unknown>,
  back: { type: 'success', url: 'piju://google-connected?handoff=abc123' } as { type: string; url?: string },
  calls: [] as { method: string; path: string }[],
  opened: [] as unknown[][],
}));

const transport = async (request: { method: string; path: string }) => {
  held.calls.push({ method: request.method, path: request.path });
  return request.path.endsWith('/finish')
    ? { status: held.finishStatus, headers: {}, body: held.finishBody }
    : { status: held.status, headers: {}, body: held.body };
};

vi.mock('react-native', async () => ({ ...(await import('@piju/ui')) }));
vi.mock('expo-web-browser', () => ({
  openAuthSessionAsync: async (...args: unknown[]) => { held.opened.push(args); return held.back; },
}));
vi.mock('../../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }),
  space: new Proxy({}, { get: () => 8 }),
  themed: (factory: () => unknown) => factory(),
}));
vi.mock('../../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('../../parts', () => ({
  Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button>,
}));
vi.mock('../../state', () => ({
  useApp: () => ({ locale: 'en', offline: held.offline, transport }),
}));

import { GoogleCalendarScreen } from '../GoogleCalendarScreen';

const words = surfaceLabels('en').google;

afterEach(() => {
  cleanup();
  held.offline = false;
  held.status = 200;
  held.body = { success: true, url: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc', max: 5 };
  held.finishStatus = 200;
  held.finishBody = { success: true, status: 'ok' };
  held.back = { type: 'success', url: 'piju://google-connected?handoff=abc123' };
  held.calls = [];
  held.opened = [];
});

it('says it needs a connection, and asks nothing, when offline', () => {
  held.offline = true;
  render(<GoogleCalendarScreen />);

  expect(screen.getByText(taskDetailLabels('en').needsConnection)).toBeTruthy();
  expect(screen.queryByText(words.connect)).toBeNull();
  expect(held.calls).toEqual([]);
});

it('posts connect, opens the returned url, and on a handoff posts finish and says connected', async () => {
  render(<GoogleCalendarScreen />);
  fireEvent.click(screen.getByText(words.connect));

  await screen.findByText(words.connected);
  expect(held.calls).toEqual([
    { method: 'POST', path: '/api/v1/account/google-calendar/connect' },
    { method: 'POST', path: '/api/v1/account/google-calendar/finish' },
  ]);
  expect(held.opened).toEqual([['https://accounts.google.com/o/oauth2/v2/auth?state=abc', 'piju://google-connected']]);
});

it('says full with the server cap when the finish call raced into it', async () => {
  held.finishBody = { success: true, status: 'full' };
  render(<GoogleCalendarScreen />);
  fireEvent.click(screen.getByText(words.connect));

  await screen.findByText(words.full(5));
});

it('says unverified from a bad-state status straight off the callback url, posting no finish', async () => {
  held.back = { type: 'success', url: 'piju://google-connected?status=invalid' };
  render(<GoogleCalendarScreen />);
  fireEvent.click(screen.getByText(words.connect));

  await screen.findByText(words.unverified);
  expect(held.calls).toEqual([{ method: 'POST', path: '/api/v1/account/google-calendar/connect' }]);
});

it('says the server refusal as worded and opens nothing', async () => {
  held.status = 422;
  held.body = { success: false, error: 'All 5 Google accounts are linked.' };
  render(<GoogleCalendarScreen />);
  fireEvent.click(screen.getByText(words.connect));

  await screen.findByText('All 5 Google accounts are linked.');
  expect(held.opened).toEqual([]);
});

it('says nothing when the sheet is dismissed', async () => {
  held.back = { type: 'cancel' };
  render(<GoogleCalendarScreen />);
  fireEvent.click(screen.getByText(words.connect));

  await vi.waitFor(() => expect(held.opened.length).toBe(1));
  expect(screen.queryByText(words.failed)).toBeNull();
  expect(screen.queryByText(words.connected)).toBeNull();
});

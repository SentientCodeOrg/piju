// @vitest-environment jsdom
/**
 * The phone calendars' settings (L18 of dev-docs/2026-09-25-phone-device-calendars.md),
 * over the real hook, a real store and a fake adapter.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { surfaceLabels } from '@piju/ui/surface-labels';

const fake = vi.hoisted(() => ({
  access: { status: 'granted', canAskAgain: true } as { status: string; canAskAgain: boolean },
  calls: [] as string[],
  fail: false,
  app: null as any,
}));

vi.mock('react-native', async () => ({
  ...(await import('@piju/ui')),
  Platform: { OS: 'ios' },
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock('@react-navigation/native', async () => ({ NavigationContext: (await import('react')).createContext(undefined) }));
vi.mock('../../theme', () => ({
  colour: new Proxy({}, { get: () => '#000000' }),
  space: new Proxy({}, { get: () => 8 }),
  radius: new Proxy({}, { get: () => 8 }),
  themed: (factory: () => unknown) => factory(),
  muteColour: (hex: string | null) => hex,
}));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
vi.mock('../../parts', () => ({
  Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) => <button data-testid={testID} onClick={onPress}>{label}</button>,
}));
vi.mock('../../state', () => ({ useApp: () => fake.app }));
vi.mock('../../deviceCalendar', () => ({
  status: async () => { fake.calls.push('status'); if (fake.fail) throw new Error('EventKit said no'); return fake.access; },
  ask: async () => { fake.calls.push('ask'); return fake.access; },
  openSettings: async () => { fake.calls.push('settings'); },
  calendars: async () => {
    fake.calls.push('calendars');

    return [
      { id: 'c1', title: 'Work', color: '#336699', source: { name: 'iCloud' } },
      { id: 'b', title: 'Birthdays', type: 'birthdays', source: { name: 'Other' } },
      { id: 'v', title: 'Hidden on the phone', isVisible: false, source: { name: 'iCloud' } },
    ];
  },
  events: async () => [],
  open: async () => {},
}));

import { freshDb } from '@piju/core/store/node';
import { readDeviceCalendarsMark, writeDeviceCalendarsMark } from '../../deviceCalendarMark';
import { PhoneCalendarsScreen } from '../PhoneCalendarsScreen';

const words = surfaceLabels('en').phoneCalendars;
const checked = (testID: string): boolean | undefined => screen.getByTestId(testID).querySelector('input')?.checked;

afterEach(() => { cleanup(); fake.access = { status: 'granted', canAskAgain: true }; fake.calls = []; fake.fail = false; });

async function ready(): Promise<void> {
  await act(async () => { for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
}

async function open(on: boolean | undefined): Promise<void> {
  fake.app = { db: await freshDb(), locale: 'en', first: 1, clock: { zone: 'UTC' } };
  if (on !== undefined) await writeDeviceCalendarsMark(fake.app.db, { on, home: true, hidden: [], shown: [] });
  render(<PhoneCalendarsScreen />);
  await ready();
}

it('lists the phone’s calendars by account, Birthdays off, and says events stay on the phone', async () => {
  await open(true);

  expect(screen.getByText(words.privacy)).toBeTruthy();
  expect(screen.getByTestId('phone-calendars-account-iCloud').textContent).toContain('Work');
  expect(screen.getByTestId('phone-calendars-account-Other').textContent).toContain('Birthdays');
  expect(screen.queryByText('Hidden on the phone')).toBeNull();
  expect(checked('phone-calendars-calendar-c1-switch')).toBe(true);
  expect(checked('phone-calendars-calendar-b-switch')).toBe(false);
});

it('turns a calendar off, a default-hidden one on, and Home off — in the one mark', async () => {
  await open(true);

  fireEvent.click(screen.getByTestId('phone-calendars-calendar-c1-label'));
  await ready();
  fireEvent.click(screen.getByTestId('phone-calendars-calendar-b-label'));
  await ready();
  fireEvent.click(screen.getByTestId('phone-calendars-home-label'));
  await ready();

  expect(await readDeviceCalendarsMark(fake.app.db)).toEqual({ on: true, home: false, hidden: ['c1'], shown: ['b'] });
});

it('says so when every calendar is hidden', async () => {
  await open(true);

  fireEvent.click(screen.getByTestId('phone-calendars-calendar-c1-label'));
  await ready();

  expect(screen.getByText(words.allHidden)).toBeTruthy();
});

it('turns the whole thing off with the master switch, and calls nothing more', async () => {
  await open(true);
  fireEvent.click(screen.getByTestId('phone-calendars-switch-label'));
  await ready();
  fake.calls = [];
  await ready();

  expect((await readDeviceCalendarsMark(fake.app.db)).on).toBe(false);
  expect(screen.queryByTestId('phone-calendars-home')).toBeNull();
  expect(screen.queryByTestId('phone-calendars-account-iCloud')).toBeNull();
  expect(fake.calls).toEqual([]);
});

it('turns it on from never asked, asking the system', async () => {
  fake.access = { status: 'undetermined', canAskAgain: true };
  await open(undefined);

  expect(checked('phone-calendars-switch-switch')).toBe(false);
  fireEvent.click(screen.getByTestId('phone-calendars-switch-label'));
  await ready();

  expect(fake.calls).toContain('ask');
  expect((await readDeviceCalendarsMark(fake.app.db)).on).toBe(true);
});

it('says access is off, with Open Settings, when denied for good', async () => {
  fake.access = { status: 'denied', canAskAgain: false };
  await open(true);

  expect(screen.getByTestId('phone-calendars-off').textContent).toContain(words.off);
  fireEvent.click(screen.getByTestId('phone-calendars-allow'));
  await ready();

  expect(screen.getByTestId('phone-calendars-allow').textContent).toBe(words.openSettings);
  expect(fake.calls).toContain('settings');
});

it('keeps two quick taps: both land in the mark', async () => {
  await open(true);

  fireEvent.click(screen.getByTestId('phone-calendars-calendar-c1-label'));
  fireEvent.click(screen.getByTestId('phone-calendars-home-label'));
  await ready();

  expect(await readDeviceCalendarsMark(fake.app.db)).toEqual({ on: true, home: false, hidden: ['c1'], shown: [] });
});

it('shows the stored switch when the read throws', async () => {
  fake.fail = true;
  await open(true);

  expect(checked('phone-calendars-switch-switch')).toBe(true);
});

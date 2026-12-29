/** `deviceCalendar.ts` over a mocked `expo-calendar/legacy`: the reads, Android's padding, and opening (L8, L11). */
import { beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
  os: 'ios' as 'ios' | 'android',
  openURL: vi.fn(async () => {}),
  openSettings: vi.fn(async () => {}),
  permission: { status: 'granted', canAskAgain: true } as { status: string; canAskAgain: boolean },
}));

vi.mock('react-native', () => ({
  Platform: { get OS() { return native.os; } },
  Linking: { openURL: native.openURL, openSettings: native.openSettings },
}));
vi.mock('expo-calendar/legacy', () => ({
  EntityTypes: { EVENT: 'event' },
  getCalendarPermissionsAsync: vi.fn(async () => native.permission),
  requestCalendarPermissionsAsync: vi.fn(async () => native.permission),
  getCalendarsAsync: vi.fn(async () => [{ id: 'c1' }]),
  getEventsAsync: vi.fn(async () => []),
  openEventInCalendarAsync: vi.fn(async () => ({ action: 'done' })),
}));

import * as expoCalendar from 'expo-calendar/legacy';
import { calendars, events, open, status } from '../deviceCalendar';

const FROM = Date.UTC(2026, 8, 1);
const TO = Date.UTC(2026, 9, 1);
const DAY = 86_400_000;

beforeEach(() => { vi.clearAllMocks(); native.os = 'ios'; });

it('answers the permission as status and canAskAgain', async () => {
  native.permission = { status: 'denied', canAskAgain: false };
  expect(await status()).toEqual({ status: 'denied', canAskAgain: false });

  native.permission = { status: 'undetermined', canAskAgain: true };
  expect(await status()).toEqual({ status: 'undetermined', canAskAgain: true });
});

it('lists event calendars only', async () => {
  await calendars();
  expect(expoCalendar.getCalendarsAsync).toHaveBeenCalledWith('event');
});

it('asks iOS for the window as it is, and Android for 31 more days either side', async () => {
  await events(['c1'], FROM, TO);
  expect(expoCalendar.getEventsAsync).toHaveBeenLastCalledWith(['c1'], new Date(FROM), new Date(TO));

  native.os = 'android';
  await events(['c1'], FROM, TO);
  expect(expoCalendar.getEventsAsync).toHaveBeenLastCalledWith(['c1'], new Date(FROM - 31 * DAY), new Date(TO + 31 * DAY));
});

it('reads nothing for no calendars', async () => {
  expect(await events([], FROM, TO)).toEqual([]);
  expect(expoCalendar.getEventsAsync).not.toHaveBeenCalled();
});

it('opens the occurrence in the system view, without Edit', async () => {
  await open({ id: 'e1', startDate: '2026-09-25T08:00:00.000Z' });

  expect(expoCalendar.openEventInCalendarAsync).toHaveBeenCalledWith({ id: 'e1', instanceStartDate: '2026-09-25T08:00:00.000Z' }, { allowsEditing: false });
  expect(native.openURL).not.toHaveBeenCalled();
});

it('falls back to Calendar on the day (calshow:, seconds since 2001) when iOS cannot open it', async () => {
  vi.mocked(expoCalendar.openEventInCalendarAsync).mockRejectedValueOnce(new Error('not found'));

  await open({ id: 'e1', startDate: '2001-01-02T00:00:00.000Z' });

  expect(native.openURL).toHaveBeenCalledWith('calshow:86400');
});

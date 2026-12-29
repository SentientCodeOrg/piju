/**
 * The phone's own calendars — the ONLY file that imports `expo-calendar` (L3 of
 * dev-docs/2026-09-25-phone-device-calendars.md). Shaping lives in the pure
 * `deviceEvents.ts`.
 *
 * ⚠️ READ-ONLY IN CODE (L4). Android makes the app declare `WRITE_CALENDAR`
 * too — the library asks for both and refuses a read without both granted — so
 * the honesty lives here: no create, update, delete, save or remove function is
 * called anywhere, and `__tests__/deviceCalendarGuard.test.ts` proves it.
 *
 * ⚠️ `expo-calendar/legacy`. SDK 58 moved the function API there and made the
 * root import the object API; the functions are unchanged (P0 of the plan).
 */

import { Linking, Platform } from 'react-native';
import {
  EntityTypes, getCalendarPermissionsAsync, getCalendarsAsync, getEventsAsync, openEventInCalendarAsync,
  requestCalendarPermissionsAsync,
} from 'expo-calendar/legacy';

import type { RawCalendar, RawEvent } from './deviceEvents';

export interface CalendarAccess {
  status: 'granted' | 'denied' | 'undetermined';
  canAskAgain: boolean;
}

const DAY_MS = 86_400_000;
/** Android answers only events wholly inside the query (C2, H3): ask 31 days wider, clip in JS. */
const ANDROID_PAD_MS = 31 * DAY_MS;
/** `calshow:` counts seconds from 2001-01-01 (NSDate's reference date). */
const APPLE_EPOCH_S = 978_307_200;

const accessOf = (answer: { status: string; canAskAgain: boolean }): CalendarAccess => ({
  status: answer.status === 'granted' || answer.status === 'denied' ? answer.status : 'undetermined',
  canAskAgain: answer.canAskAgain,
});

export async function status(): Promise<CalendarAccess> {
  return accessOf(await getCalendarPermissionsAsync());
}

export async function ask(): Promise<CalendarAccess> {
  return accessOf(await requestCalendarPermissionsAsync());
}

export async function calendars(): Promise<RawCalendar[]> {
  return (await getCalendarsAsync(EntityTypes.EVENT)) as RawCalendar[];
}

export async function events(calendarIds: string[], fromMs: number, toMs: number): Promise<RawEvent[]> {
  if (calendarIds.length === 0) return [];

  const pad = Platform.OS === 'android' ? ANDROID_PAD_MS : 0;

  return (await getEventsAsync(calendarIds, new Date(fromMs - pad), new Date(toMs + pad))) as RawEvent[];
}

/**
 * The event in the phone's own calendar (L8): iOS's system event view on this
 * occurrence, Edit hidden; Android's calendar app. If that throws, iOS opens
 * Calendar on the event's day instead.
 */
export async function open(event: { id: string; startDate: string }): Promise<void> {
  try {
    await openEventInCalendarAsync({ id: event.id, instanceStartDate: event.startDate }, { allowsEditing: false });
  } catch {
    if (Platform.OS === 'ios') await Linking.openURL(`calshow:${Math.floor(Date.parse(event.startDate) / 1000) - APPLE_EPOCH_S}`).catch(() => undefined);
  }
}

export function openSettings(): Promise<void> {
  return Linking.openSettings();
}

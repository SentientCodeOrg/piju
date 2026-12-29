/**
 * The phone calendars' one setting, `device_calendars` (L6 of
 * dev-docs/2026-09-25-phone-device-calendars.md): kept on this device in
 * `marks`, never synced, and cleared with every other mark at sign-out
 * (`forgetEverything()`), which puts `on` back to "never asked".
 *
 * ⚠️ THE ONLY FILE THAT TOUCHES THIS MARK — the source guard in
 * `__tests__/deviceCalendarGuard.test.ts` holds it to that.
 */

import type { Db } from '@piju/core/store/db';
import { readMark, writeMark } from '@piju/core/store/store';

import type { DeviceCalendarsMark } from './deviceEvents';

export const DEVICE_CALENDARS_MARK = 'device_calendars';

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []);

/** The stored setting; anything unreadable reads as never set. */
export async function readDeviceCalendarsMark(db: Db): Promise<DeviceCalendarsMark> {
  let raw: Record<string, unknown> = {};

  try {
    const parsed: unknown = JSON.parse((await readMark(db, DEVICE_CALENDARS_MARK)) ?? '{}');

    if (parsed !== null && typeof parsed === 'object') raw = parsed as Record<string, unknown>;
  } catch {
    // A mark this cannot read is the same as none.
  }

  return {
    ...(typeof raw.on === 'boolean' ? { on: raw.on } : {}),
    home: raw.home !== false,
    hidden: strings(raw.hidden),
    shown: strings(raw.shown),
  };
}

export async function writeDeviceCalendarsMark(db: Db, mark: DeviceCalendarsMark): Promise<void> {
  await writeMark(db, DEVICE_CALENDARS_MARK, JSON.stringify(mark));
}

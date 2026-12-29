/**
 * Android 12+'s exact-alarm grant, which decides whether a local reminder
 * rings on the minute (see the Kotlin docblock). True and a no-op on iOS.
 * FALSE on an Android binary built before this module (looked up, never
 * assumed — `modules/focus-live`'s rule): it has no exact-alarm permission,
 * so its reminders are inexact and must not be reported.
 */
import { Platform } from 'react-native';

interface Native {
  canScheduleExactAlarms(): boolean;
  openExactAlarmSettings(): void;
}

function native(): Native | null {
  if (Platform.OS !== 'android') return null;

  return (globalThis as { expo?: { modules?: { PijuExactAlarms?: Native } } }).expo?.modules?.PijuExactAlarms ?? null;
}

export function canScheduleExactAlarms(): boolean {
  if (Platform.OS !== 'android') return true;

  try {
    return native()?.canScheduleExactAlarms() ?? false;
  } catch {
    return false;
  }
}

export function openExactAlarmSettings(): void {
  try {
    native()?.openExactAlarmSettings();
  } catch {
    // The note stays; nothing else to do.
  }
}

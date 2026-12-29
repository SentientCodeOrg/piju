/**
 * The phone's own calendar events, shaped into the web's read-only `ics` chip
 * (`SubscribedEventChip::from()`) — L1, L6, L9 and L10 of
 * dev-docs/2026-09-25-phone-device-calendars.md.
 *
 * ⚠️ PURE. Nothing here names `expo-calendar` (`deviceCalendar.ts` is its only
 * importer), the store or the wire: what comes in is what the adapter read, and
 * what goes out lives in memory only (L5).
 *
 * ⚠️ AN ALL-DAY EVENT IS NEVER CONVERTED BETWEEN ZONES (`IcsEventNormaliser`'s
 * rule). Android hands its all-day instances as UTC midnights, end exclusive,
 * so the day is the UTC date. iOS hands the device-zone midnight and ends on the
 * last day at 23:59:59 (EventKit's floating all-day), so the day is the local
 * date. Both last days are read at `end - 1 ms`, which also covers an exclusive
 * end on either.
 */

import type { MineCalendarChipShape } from '@piju/ui/components/app/mine/MineCalendarChip';
import { addDays } from '@piju/core/when/day';
import { partsIn } from '@piju/core/when/clock';

/** `getCalendarsAsync()`'s fields this reads — both platforms' shapes, all optional but the id. */
export interface RawCalendar {
  id: string;
  title?: string | null;
  color?: string | null;
  /** iOS: `birthdays`, `subscribed`, …; Android sends none. */
  type?: string | null;
  /** Android: `Calendars.NAME` and `OWNER_ACCOUNT` — where Google's holiday and birthday ids show. */
  name?: string | null;
  ownerAccount?: string | null;
  /** Android `VISIBLE`; iOS sends none. */
  isVisible?: boolean;
  source?: { name?: string | null; type?: string | null } | null;
}

/** `getEventsAsync()`'s fields this reads. */
export interface RawEvent {
  id: string;
  calendarId: string;
  title?: string | null;
  startDate: string | Date;
  endDate: string | Date;
  allDay?: boolean;
  /** iOS only (`cancelled`, per `EnumConversions.swift`; `canceled` accepted too); Android reports none. */
  status?: string | null;
}

/** The one mark, `device_calendars` (L6). `on` unset is "never asked". */
export interface DeviceCalendarsMark {
  on?: boolean;
  home: boolean;
  hidden: string[];
  shown: string[];
}

/** `Y-m-d`, both ends drawn. */
export interface DayWindow { from: string; to: string }

/** A drawn event: its chip, and what opening it needs (L8). */
export interface DeviceEvent { key: string; id: string; startDate: string; chip: MineCalendarChipShape }

// ponytail: iOS names its holiday calendars only in the title, so the title is
// matched in the reader's three languages; a holiday calendar this misses shows
// until it is turned off (the plan's accepted risk). Google's own ids catch
// Android's holiday and contacts-birthday calendars exactly.
const GOOGLE_SPECIAL = /#(holiday|contacts)@group\.v\.calendar\.google\.com$/;
const SPECIAL_TITLE = /holiday|birthday|festivit|festivos|feriado|complean|cumplea/i;

/** Birthdays and Holidays start hidden (Q4). */
export function hiddenByDefault(calendar: RawCalendar): boolean {
  return calendar.type === 'birthdays'
    || calendar.source?.type === 'birthdays'
    || [calendar.ownerAccount, calendar.name].some((value) => typeof value === 'string' && GOOGLE_SPECIAL.test(value))
    || SPECIAL_TITLE.test(calendar.title ?? '');
}

/** `shown` wins, then `hidden`, then the default. */
export function isShown(calendar: RawCalendar, mark: DeviceCalendarsMark): boolean {
  if (mark.shown.includes(calendar.id)) return true;

  return !mark.hidden.includes(calendar.id) && !hiddenByDefault(calendar);
}

/** The calendars the phone itself shows (Android `VISIBLE=0` is neither listed nor read). */
export function listedCalendars(calendars: readonly RawCalendar[]): RawCalendar[] {
  return calendars.filter((calendar) => calendar.isVisible !== false);
}

export function visibleCalendars(calendars: readonly RawCalendar[], mark: DeviceCalendarsMark): RawCalendar[] {
  return listedCalendars(calendars).filter((calendar) => isShown(calendar, mark));
}

/** `#rrggbb` after dropping any alpha, or `null` (L9). */
export function calendarColour(color: string | null | undefined): string | null {
  const hex = (color ?? '').trim();
  const bare = /^#[0-9a-f]{8}$/i.test(hex) ? hex.slice(0, 7) : hex;

  return /^#[0-9a-f]{6}$/i.test(bare) ? bare.toLowerCase() : null;
}

const msOf = (value: string | Date): number => (value instanceof Date ? value.getTime() : Date.parse(value));

/**
 * Every visible event as one chip per day it covers inside `window`, each day's
 * all-day chips first, then by the clock, then the title.
 *
 * @param zone The device's zone — where a timed event, and iOS's all-day one, falls.
 * @param colour The calendar's colour through the reader's mute setting; its
 *   fallback when the calendar has none (`tokens['line-strong']`).
 */
export function toChips(
  events: readonly RawEvent[],
  calendars: readonly RawCalendar[],
  window: DayWindow,
  platform: 'ios' | 'android',
  zone: string,
  words: { untitled: string },
  colour: { mute: (hex: string | null) => string | null; fallback: string },
): Map<string, DeviceEvent[]> {
  const byId = new Map(calendars.map((calendar) => [calendar.id, calendar]));
  const days = new Map<string, DeviceEvent[]>();
  const partsAt = (ms: number): { day: string; time: string } => partsIn(zone, new Date(ms));
  const localDay = (ms: number): string => partsAt(ms).day;
  const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

  for (const event of events) {
    const calendar = byId.get(event.calendarId);

    if (!calendar || event.status === 'cancelled' || event.status === 'canceled') continue;

    const start = msOf(event.startDate);
    const end = msOf(event.endDate);

    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

    // An end at exactly midnight belongs to the day before it (C3).
    const last = Math.max(start, end - 1);
    const allDay = event.allDay === true;
    const dayOf = allDay && platform === 'android' ? utcDay : localDay;
    const first = dayOf(start);
    const final = dayOf(last);
    // A timed event crossing midnight has no honest height on one day's hours: all day on each.
    const timed = !allDay && first === final;
    const key = `${event.calendarId}:${event.id}:${start}`;
    const chip: MineCalendarChipShape = {
      taskId: null, eventId: key, blockId: null,
      title: event.title?.trim() || words.untitled,
      start: first === final ? null : first, due: final,
      time: timed ? partsAt(start).time : null,
      // Elapsed time, as the web's `IcsEventNormaliser` counts it (true seconds), across a DST change too.
      minutes: timed ? Math.round((end - start) / 60000) : null,
      kind: 'ics', done: false, priority: '',
      color: colour.mute(calendarColour(calendar.color)) ?? colour.fallback,
      canEdit: false, repeats: false, rank: '', fields: [], labels: [], assignee: null,
      context: calendar.title ?? null, eventHidden: false,
    };
    const drawn: DeviceEvent = {
      key, id: event.id, chip,
      startDate: event.startDate instanceof Date ? event.startDate.toISOString() : event.startDate,
    };

    // Clipped to the window (Android was asked for 31 more days either side).
    for (let day = first < window.from ? window.from : first; day <= final && day <= window.to; day = addDays(day, 1)) {
      days.set(day, [...(days.get(day) ?? []), drawn]);
    }
  }

  for (const list of days.values()) {
    list.sort((a, b) => Number(a.chip.time !== null) - Number(b.chip.time !== null)
      || (a.chip.time ?? '').localeCompare(b.chip.time ?? '')
      || a.chip.title.localeCompare(b.chip.title));
  }

  return days;
}

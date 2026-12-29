/**
 * `deviceEvents.ts`: the phone's events as `ics` chips, per day
 * (P1 of dev-docs/2026-09-25-phone-device-calendars.md).
 */
import { describe, expect, it } from 'vitest';

import { calendarColour, hiddenByDefault, isShown, listedCalendars, toChips, visibleCalendars, type RawCalendar, type RawEvent } from '../deviceEvents';

const WORK: RawCalendar = { id: 'c1', title: 'Work', color: '#3366CC' };
const WINDOW = { from: '2026-09-01', to: '2026-10-31' };
const WORDS = { untitled: '(Busy)' };
const PLAIN = { mute: (hex: string | null) => hex, fallback: '#999999' };

const event = (over: Partial<RawEvent>): RawEvent => ({ id: 'e1', calendarId: 'c1', title: 'Standup', startDate: '', endDate: '', ...over });

function days(events: RawEvent[], platform: 'ios' | 'android', zone: string, window = WINDOW, calendars = [WORK], colour = PLAIN) {
  const map = toChips(events, calendars, window, platform, zone, WORDS, colour);

  return Object.fromEntries([...map].map(([day, list]) => [day, list.map((one) => ({ key: one.key, time: one.chip.time, minutes: one.chip.minutes, title: one.chip.title }))]));
}

describe('all-day events are never moved between zones', () => {
  const android = event({ allDay: true, startDate: '2026-09-25T00:00:00.000Z', endDate: '2026-09-26T00:00:00.000Z' });

  for (const zone of ['America/Los_Angeles', 'Asia/Tokyo']) {
    it(`keeps an Android all-day event (UTC midnight) on its own day in ${zone}`, () => {
      expect(Object.keys(days([android], 'android', zone))).toEqual(['2026-09-25']);
    });
  }

  it('covers three days on Android (exclusive UTC end)', () => {
    const three = event({ allDay: true, startDate: '2026-09-25T00:00:00.000Z', endDate: '2026-09-28T00:00:00.000Z' });

    expect(Object.keys(days([three], 'android', 'Asia/Tokyo'))).toEqual(['2026-09-25', '2026-09-26', '2026-09-27']);
  });

  it('covers three days on iOS, ending at 23:59:59 or at the next midnight', () => {
    // Europe/Rome in September is UTC+2: local midnight of the 25th is 22:00Z on the 24th.
    const inclusive = event({ allDay: true, startDate: '2026-09-24T22:00:00.000Z', endDate: '2026-09-27T21:59:59.000Z' });
    const exclusive = event({ allDay: true, startDate: '2026-09-24T22:00:00.000Z', endDate: '2026-09-27T22:00:00.000Z' });

    expect(Object.keys(days([inclusive], 'ios', 'Europe/Rome'))).toEqual(['2026-09-25', '2026-09-26', '2026-09-27']);
    expect(Object.keys(days([exclusive], 'ios', 'Europe/Rome'))).toEqual(['2026-09-25', '2026-09-26', '2026-09-27']);
  });
});

describe('timed events', () => {
  for (const platform of ['ios', 'android'] as const) {
    it(`draws 22:00–02:00 as all-day on both days (${platform})`, () => {
      const late = event({ startDate: '2026-09-25T22:00:00.000Z', endDate: '2026-09-26T02:00:00.000Z' });

      expect(days([late], platform, 'UTC')).toEqual({
        '2026-09-25': [{ key: `c1:e1:${Date.parse('2026-09-25T22:00:00.000Z')}`, time: null, minutes: null, title: 'Standup' }],
        '2026-09-26': [{ key: `c1:e1:${Date.parse('2026-09-25T22:00:00.000Z')}`, time: null, minutes: null, title: 'Standup' }],
      });
    });
  }

  it('keeps an event ending at exactly 00:00 on one day, with its clock', () => {
    const toMidnight = event({ startDate: '2026-09-25T22:00:00.000Z', endDate: '2026-09-26T00:00:00.000Z' });

    expect(days([toMidnight], 'ios', 'UTC')).toEqual({
      '2026-09-25': [{ key: `c1:e1:${Date.parse('2026-09-25T22:00:00.000Z')}`, time: '22:00', minutes: 120, title: 'Standup' }],
    });
  });

  it('reads the clock in the device zone', () => {
    const morning = event({ startDate: '2026-09-25T07:30:00.000Z', endDate: '2026-09-25T08:00:00.000Z' });

    expect(days([morning], 'android', 'Europe/Rome')['2026-09-25']![0]!.time).toBe('09:30');
  });

  it('gives two occurrences of one recurring event two keys', () => {
    const monday = event({ startDate: '2026-09-21T09:00:00.000Z', endDate: '2026-09-21T09:15:00.000Z' });
    const tuesday = event({ startDate: '2026-09-22T09:00:00.000Z', endDate: '2026-09-22T09:15:00.000Z' });
    const drawn = days([monday, tuesday], 'ios', 'UTC');

    expect(drawn['2026-09-21']![0]!.key).not.toBe(drawn['2026-09-22']![0]!.key);
  });
});

it('clips an event overlapping the window edge', () => {
  const long = event({ allDay: true, startDate: '2026-09-20T00:00:00.000Z', endDate: '2026-09-27T00:00:00.000Z' });

  expect(Object.keys(days([long], 'android', 'UTC', { from: '2026-09-25', to: '2026-09-30' }))).toEqual(['2026-09-25', '2026-09-26']);
});

it('drops a cancelled event, names an untitled one (Busy), and orders all-day first, then by the clock', () => {
  const drawn = days([
    event({ id: 'alsoGone', status: 'canceled', startDate: '2026-09-25T10:00:00.000Z', endDate: '2026-09-25T11:00:00.000Z' }),
    event({ id: 'late', title: 'Late', startDate: '2026-09-25T15:00:00.000Z', endDate: '2026-09-25T16:00:00.000Z' }),
    event({ id: 'gone', status: 'cancelled', startDate: '2026-09-25T08:00:00.000Z', endDate: '2026-09-25T09:00:00.000Z' }),
    event({ id: 'early', title: '  ', startDate: '2026-09-25T08:00:00.000Z', endDate: '2026-09-25T09:00:00.000Z' }),
    event({ id: 'day', title: 'Offsite', allDay: true, startDate: '2026-09-25T00:00:00.000Z', endDate: '2026-09-26T00:00:00.000Z' }),
  ], 'android', 'UTC');

  expect(drawn['2026-09-25']!.map((one) => one.title)).toEqual(['Offsite', '(Busy)', 'Late']);
});

it('is an ics chip: no task, no block, read-only, the calendar named, the key as its event id', () => {
  const [one] = toChips([event({ startDate: '2026-09-25T08:00:00.000Z', endDate: '2026-09-25T09:00:00.000Z' })], [WORK], WINDOW, 'ios', 'UTC', WORDS, PLAIN).get('2026-09-25')!;

  expect(one!.chip).toMatchObject({ taskId: null, blockId: null, kind: 'ics', priority: '', canEdit: false, context: 'Work', eventId: one!.key, color: '#3366cc' });
  expect(one!.startDate).toBe('2026-09-25T08:00:00.000Z');
});

describe('colour', () => {
  it('drops an alpha channel and refuses anything else', () => {
    expect(calendarColour('#11223344')).toBe('#112233');
    expect(calendarColour('#ABCDEF')).toBe('#abcdef');
    expect(calendarColour('red')).toBeNull();
    expect(calendarColour('#12345')).toBeNull();
    expect(calendarColour(null)).toBeNull();
  });

  it('falls back for a bad colour, and mutes when mute colours is on', () => {
    const at = event({ startDate: '2026-09-25T08:00:00.000Z', endDate: '2026-09-25T09:00:00.000Z' });
    const bad = toChips([at], [{ ...WORK, color: 'rgb(1,2,3)' }], WINDOW, 'ios', 'UTC', WORDS, PLAIN).get('2026-09-25')![0]!;
    const muted = toChips([at], [WORK], WINDOW, 'ios', 'UTC', WORDS, { mute: (hex) => (hex === null ? null : '#777777'), fallback: '#999999' }).get('2026-09-25')![0]!;

    expect(bad.chip.color).toBe('#999999');
    expect(muted.chip.color).toBe('#777777');
  });
});

describe('which calendars are read', () => {
  const MARK = { home: true, hidden: [], shown: [] };
  const birthdays: RawCalendar = { id: 'b', title: 'Birthdays', type: 'birthdays' };
  const holidays: RawCalendar = { id: 'h', title: 'Festività in Italia', ownerAccount: 'it.italian#holiday@group.v.calendar.google.com' };
  const contacts: RawCalendar = { id: 'k', title: 'Contacts', ownerAccount: 'addressbook#contacts@group.v.calendar.google.com' };
  const hiddenOnPhone: RawCalendar = { id: 'v', title: 'Old', isVisible: false };

  it('starts Birthdays and Holidays hidden', () => {
    expect([birthdays, holidays, contacts, { id: 'u', title: 'US Holidays', type: 'subscribed' }].map(hiddenByDefault)).toEqual([true, true, true, true]);
    expect(hiddenByDefault(WORK)).toBe(false);
    expect(visibleCalendars([WORK, birthdays, holidays], MARK).map((one) => one.id)).toEqual(['c1']);
  });

  it('lets `shown` turn a default-hidden calendar on, and `hidden` turn any off', () => {
    expect(isShown(birthdays, { ...MARK, shown: ['b'] })).toBe(true);
    expect(isShown(WORK, { ...MARK, hidden: ['c1'] })).toBe(false);
  });

  it('never lists or reads a calendar the phone itself hides (Android VISIBLE=0)', () => {
    expect(listedCalendars([WORK, hiddenOnPhone]).map((one) => one.id)).toEqual(['c1']);
    expect(visibleCalendars([hiddenOnPhone], { ...MARK, shown: ['v'] })).toEqual([]);
  });
});

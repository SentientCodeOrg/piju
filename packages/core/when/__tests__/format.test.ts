import { describe, expect, it } from 'vitest';

import {
  clockLabel, clockTime, countdownLabel, datedDay, dayLabel, dueTone, durationLabel, foldLine, hourLabel, isLate,
  reminderLabel, reminderShort, resolveClock, setDateLocale, shortDay, weekdayName, whenChip,
} from '../format';
import fixture from '../../../../tests/fixtures/clock-labels.json';

const TODAY = '2026-09-05';

describe('dayLabel', () => {
  it('names the days a person does not want a date for', () => {
    expect(dayLabel('2026-09-05', TODAY)).toBe('Today');
    expect(dayLabel('2026-09-06', TODAY)).toBe('Tomorrow');
    expect(dayLabel('2026-09-04', TODAY)).toBe('Yesterday');
  });

  it.each([
    ['ca', 'Ahir', 'Avui', 'Demà'],
    ['gl', 'Onte', 'Hoxe', 'Mañá'],
    ['fr', 'Hier', 'Aujourd’hui', 'Demain'],
    ['de', 'Gestern', 'Heute', 'Morgen'],
    ['pt', 'Ontem', 'Hoje', 'Amanhã'],
    ['pl', 'Wczoraj', 'Dzisiaj', 'Jutro'],
    ['ro', 'Ieri', 'Azi', 'Mâine'],
    ['nl', 'Gisteren', 'Vandaag', 'Morgen'],
    ['da', 'I går', 'I dag', 'I morgen'],
    ['el', 'Χθες', 'Σήμερα', 'Αύριο'],
    ['bg', 'Вчера', 'Днес', 'Утре'],
    ['sv', 'Igår', 'Idag', 'Imorgon'],
    ['nb', 'I går', 'I dag', 'I morgen'],
    ['fi', 'Eilen', 'Tänään', 'Huomenna'],
    ['cs', 'Včera', 'Dnes', 'Zítra'],
    ['sk', 'Včera', 'Dnes', 'Zajtra'],
    ['hu', 'Tegnap', 'Ma', 'Holnap'],
    ['uk', 'Учора', 'Сьогодні', 'Завтра'],
    ['tr', 'Dün', 'Bugün', 'Yarın'],
    ['id', 'Kemarin', 'Hari ini', 'Besok'],
    ['ja', '昨日', '今日', '明日'],
    ['ko', '어제', '오늘', '내일'],
    ['zh-Hans', '昨天', '今天', '明天'],
    ['pt-BR', 'Ontem', 'Hoje', 'Amanhã'],

  ])('names nearby days in %s', (locale, yesterday, today, tomorrow) => {
    expect(dayLabel('2026-09-04', TODAY, locale)).toBe(yesterday);
    expect(dayLabel('2026-09-05', TODAY, locale)).toBe(today);
    expect(dayLabel('2026-09-06', TODAY, locale)).toBe(tomorrow);
    expect(resolveClock('auto', locale)).toBe('24h');
  });

  it('uses the weekday inside the coming week and the date past it', () => {
    expect(dayLabel('2026-09-07', TODAY)).toBe('Monday');
    expect(dayLabel('2026-09-11', TODAY)).toBe('Friday');
    // Seven days out the weekday stops being unambiguous.
    expect(dayLabel('2026-09-12', TODAY)).toBe('12 Sep');
  });

  it('uses the whole language code, keeping Gaelic distinct from Galician', () => {
    expect(dayLabel(TODAY, TODAY, 'gl-ES')).toBe('Hoxe');
    expect(dayLabel(TODAY, TODAY, 'gla')).toBe('Today');
    expect(dayLabel(TODAY, TODAY, 'ca-ES')).toBe('Avui');
    expect(resolveClock('auto', 'eng')).toBe('24h');
  });

  it('never uses a weekday for a day in the past', () => {
    expect(dayLabel('2026-09-02', TODAY)).toBe('2 Sep');
    expect(dayLabel('2026-08-12', TODAY)).toBe('12 Aug');
  });

  it('speaks Italian and Spanish when asked', () => {
    expect(dayLabel('2026-09-04', TODAY, 'it')).toBe('Ieri');
    expect(dayLabel('2026-09-05', TODAY, 'it')).toBe('Oggi');
    expect(dayLabel('2026-09-06', TODAY, 'it')).toBe('Domani');
    expect(dayLabel('2026-09-07', TODAY, 'it')).toBe('lunedì');
    expect(dayLabel('2026-09-12', TODAY, 'it')).toBe('12 set');
    expect(dayLabel('2026-09-04', TODAY, 'es')).toBe('Ayer');
    expect(dayLabel('2026-09-05', TODAY, 'es')).toBe('Hoy');
    expect(dayLabel('2026-09-06', TODAY, 'es')).toBe('Mañana');
    expect(dayLabel('2026-09-07', TODAY, 'es')).toBe('lunes');
    expect(dayLabel('2027-01-03', TODAY, 'es')).toMatch(/^3 ene\.? 2027$/);
  });
});

describe('shortDay', () => {
  it('says the year only when it is not this one', () => {
    expect(shortDay('2026-09-03', TODAY)).toBe('3 Sep');
    expect(shortDay('2027-01-03', TODAY)).toBe('3 Jan 2027');
  });
});

describe('datedDay', () => {
  it('carries the weekday a shortcut is standing for', () => {
    expect(datedDay('2026-09-07', TODAY)).toBe('Mon 7 Sep');
  });
});

describe('weekdayName', () => {
  it('names the day a heading needs', () => {
    expect(weekdayName('2026-09-05')).toBe('Saturday');
  });
});

describe('durationLabel', () => {
  it('reads as a length rather than as a token', () => {
    expect(durationLabel(45)).toBe('45 m');
    expect(durationLabel(60)).toBe('1 h');
    expect(durationLabel(90)).toBe('1 h 30 m');
    expect(durationLabel(1440)).toBe('24 h');
  });
});

describe('countdownLabel', () => {
  /**
   * The four faces the Focus contract names verbatim
   * (`scratchpad/focus-props-contract.md`), plus rounding and a negative
   * deadline — the two `focus-timer.js`'s own `clock()` never had to answer
   * for, because a `setInterval` callback never hands it anything else.
   */
  it('splits seconds into an unpadded minute and a two-digit second', () => {
    expect(countdownLabel(1499)).toBe('24:59');
    expect(countdownLabel(7)).toBe('0:07');
    expect(countdownLabel(5400)).toBe('90:00');
    expect(countdownLabel(0)).toBe('0:00');
  });

  it('rounds to the nearest second before splitting, not after', () => {
    // 59.6 rounds to 60 — one whole minute, not 59 seconds redrawn as 60.
    expect(countdownLabel(59.6)).toBe('1:00');
  });

  it('floors a spent deadline at 0:00 rather than counting up', () => {
    expect(countdownLabel(-3)).toBe('0:00');
  });

  it('answers 0:00 for a deadline that never parsed, not NaN:NaN', () => {
    expect(countdownLabel(NaN)).toBe('0:00');
  });
});

describe('reminderLabel', () => {
  it('covers the seven offsets the server takes', () => {
    expect(reminderLabel(0)).toBe('On time');
    expect(reminderLabel(5)).toBe('5 minutes before');
    expect(reminderLabel(60)).toBe('1 hour before');
    expect(reminderLabel(1440)).toBe('1 day before');
    expect(reminderLabel(2880)).toBe('2 days before');
    expect(reminderLabel(10080)).toBe('7 days before');
  });

  it('has a short form for the fold', () => {
    expect(reminderShort(0)).toBe('remind on time');
    expect(reminderShort(30)).toBe('remind 30 m before');
    expect(reminderShort(1440)).toBe('remind 24 h before');
  });
});

describe('whenChip', () => {
  const empty = { due_date: null, due_time: null, duration_minutes: null, reminder_offset_minutes: null };

  it('draws only what is set', () => {
    expect(whenChip(empty, TODAY)).toBeNull();
    expect(whenChip({ ...empty, due_date: '2026-09-05' }, TODAY)).toBe('Today');
    expect(whenChip({ ...empty, due_date: '2026-09-05', due_time: '09:00' }, TODAY)).toBe('Today 09:00');
    expect(whenChip({ ...empty, due_date: '2026-09-05', due_time: '09:00', duration_minutes: 90 }, TODAY))
      .toBe('Today 09:00 · 1 h 30 m');
  });

  it('draws a time with no day, which is a thing the columns allow', () => {
    expect(whenChip({ ...empty, due_time: '09:00' }, TODAY)).toBe('09:00');
  });
});

describe('foldLine', () => {
  it('says All day rather than an hour nobody chose', () => {
    expect(foldLine({ due_date: '2026-09-05', due_time: null, duration_minutes: null, reminder_offset_minutes: null }))
      .toBe('All day');
  });

  it('is the summary and the control at once', () => {
    expect(foldLine({
      due_date: '2026-09-05', due_time: '09:00', duration_minutes: 90, reminder_offset_minutes: 30,
    })).toBe('09:00 · 1 h 30 m · remind 30 m before');
  });
});

describe('isLate', () => {
  it('is about the reader’s own day and not about an instant', () => {
    expect(isLate('2026-09-04', TODAY)).toBe(true);
    expect(isLate('2026-09-05', TODAY)).toBe(false);
    expect(isLate(null, TODAY)).toBe(false);
  });
});

describe('clockTime', () => {
  /**
   * ⚠️ THE FEED PROMISED `H:i` AND SENT `H:i:s`, and this client printed it
   * onto a card as "Friday 09:00:00". Fixed on the server; trimmed here anyway,
   * because a build in an app store meets whichever server it meets.
   */
  it('trims whatever a TIME column came back as', () => {
    expect(clockTime('09:00')).toBe('09:00');
    expect(clockTime('09:00:00')).toBe('09:00');
    expect(clockTime('09:00:00.000000')).toBe('09:00');
    expect(clockTime(null)).toBeNull();
    expect(clockTime('')).toBeNull();
  });

  it('leaves alone anything it does not recognise, rather than inventing one', () => {
    expect(clockTime('half past nine')).toBe('half past nine');
  });

  it('is applied wherever a time reaches a screen', () => {
    const scheduled = {
      due_date: '2026-09-05', due_time: '09:00:00', duration_minutes: 90, reminder_offset_minutes: 30,
    };

    expect(whenChip(scheduled, TODAY)).toBe('Today 09:00 · 1 h 30 m');
    expect(foldLine(scheduled)).toBe('09:00 · 1 h 30 m · remind 30 m before');
  });
});

describe('resolveClock, clockLabel and hourLabel — tests/fixtures/clock-labels.json', () => {
  /**
   * ⚠️ THE FIXTURE IS THE CONTRACT. Every case here was read off
   * `App\Services\RegionPreference::resolveClock()` and `App\Support\Formatter`
   * (`clock()`/`hour()`) — P3 adds the PHP side reading the same file, so a
   * change to either implementation that the other does not follow fails here
   * or there rather than shipping a server label and a Tier A one that
   * disagree.
   */
  it('resolves auto against the locale exactly as the server does', () => {
    for (const { format, locale, clock } of fixture.resolutions) {
      expect(resolveClock(format as 'auto' | '24h' | '12h', locale)).toBe(clock);
    }
  });

  it('draws a stored H:i as the reader’s clock exactly as the server does', () => {
    for (const { hhmm, clock, label } of fixture.labels) {
      expect(clockLabel(hhmm, clock as '24h' | '12h')).toBe(label);
    }
  });

  it('draws an hour alone exactly as the server does', () => {
    for (const { h, clock, label } of fixture.hours) {
      expect(hourLabel(h, clock as '24h' | '12h')).toBe(label);
    }
  });
});

describe('whenChip and foldLine at 12h', () => {
  it('draw 1:05 PM, 12:00 AM and 12:00 PM — plan D9', () => {
    const scheduled = { due_date: '2026-09-05', due_time: '13:05', duration_minutes: null, reminder_offset_minutes: null };

    expect(whenChip(scheduled, TODAY, '12h')).toBe('Today 1:05 PM');
    expect(whenChip({ ...scheduled, due_time: '00:00' }, TODAY, '12h')).toBe('Today 12:00 AM');
    expect(whenChip({ ...scheduled, due_time: '12:00' }, TODAY, '12h')).toBe('Today 12:00 PM');
    expect(foldLine(scheduled, '12h')).toBe('1:05 PM');
  });

  it('defaults to 24h, reproducing every existing caller unchanged', () => {
    const scheduled = { due_date: '2026-09-05', due_time: '13:05', duration_minutes: null, reminder_offset_minutes: null };

    expect(whenChip(scheduled, TODAY)).toBe('Today 13:05');
    expect(foldLine(scheduled)).toBe('13:05');
  });
});

describe('dueTone', () => {
  it('counts the days a due day is behind, and calls today and tomorrow soon', () => {
    expect(dueTone('2026-08-22', TODAY)).toEqual({ tone: 'late', late: 14 });
    expect(dueTone('2026-09-04', TODAY)).toEqual({ tone: 'late', late: 1 });
    expect(dueTone('2026-09-05', TODAY)).toEqual({ tone: 'soon', late: 0 });
    expect(dueTone('2026-09-06', TODAY)).toEqual({ tone: 'soon', late: 0 });
    expect(dueTone('2026-09-07', TODAY)).toEqual({ tone: 'plain', late: 0 });
    expect(dueTone(null, TODAY)).toEqual({ tone: 'plain', late: 0 });
  });
});

describe('setDateLocale', () => {
  it('words every date helper in the account language until it is put back', () => {
    setDateLocale('it');

    try {
      expect(datedDay('2026-09-07', TODAY)).toBe('lun 7 set');
      expect(whenChip({ due_date: '2026-09-06', due_time: '09:00', duration_minutes: 30, reminder_offset_minutes: null }, TODAY))
        .toBe('Domani 09:00 · 30 m');
      expect(shortDay('2026-09-12', TODAY)).toBe('12 set');
    } finally {
      setDateLocale('en');
    }

    expect(datedDay('2026-09-07', TODAY)).toBe('Mon 7 Sep');
  });
});

it.each(['pt-BR', 'pt-PT', 'zh-Hans', 'ja', 'ko'])('formats regional and Asian dates without throwing in %s', locale => {
  expect(shortDay('2026-09-07', TODAY, locale)).toMatch(/7/);
  expect(weekdayName('2026-09-07', locale)).not.toBe('Monday');
});

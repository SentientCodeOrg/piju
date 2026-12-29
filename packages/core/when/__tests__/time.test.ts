import { afterAll, describe, expect, it, vi } from 'vitest';

import { addDays } from '../day';
import { fixedClock } from '../clock';
import {
  MIN_MINUTES, START_MINUTES, clampLength, endClock, endFromDuration, endSlots, hhmm, minutesOf,
  narrow, parseTypedTime, reminderPast, timeSlots,
} from '../time';

// The originals this file is a port of. `agendaCalc.ts` is pure Tier A with no
// imports of its own and loads cleanly under vitest's Node environment;
// `picker.ts` is guarded behind `typeof window === 'undefined'` at every DOM
// touch, including the `wire()` call at its own foot, so importing it here
// never reaches a `document`. Both were probed standalone before this file
// was written to confirm neither throws on import.
//
// ⚠️ THE `picker.ts` HALF EXPIRES, AND THAT IS NOT A DEFECT TO FIX BY REPOINTING
// IT. That module retires with the vanilla drawer, and when it goes this file
// stops compiling — loudly, in `packages/core`, for a reason that reads as
// nothing to do with the deletion. Delete the sweeps that name a `picker*`
// alias — but not blindly. Most have a standalone twin already (`START_MINUTES`
// is pinned to 15 on its own line before it is compared; `allDayHour`'s rule has
// a test of its own), so those sweeps can simply go. TWO DO NOT: "a malformed
// due_time falls back to allDayHour" and "a due_time with seconds is trimmed,
// not refused" are asserted ONLY against the original. Give those two
// hand-derived expectations first, or the behaviour they describe quietly stops
// being tested. The `agendaCalc.ts` half has no such fate and stays.
import {
  MIN_MINUTES as agendaMinMinutes, clampLength as agendaClampLength, endClock as agendaEndClock,
  hhmm as agendaHhmm, minutesOf as agendaMinutesOf,
} from '../../../../resources/js/ui/app/mine/agendaCalc';
import {
  START_MINUTES as pickerStartMinutes, endFromDuration as pickerEndFromDuration,
  endSlots as pickerEndSlots, parseTypedTime as pickerParseTypedTime,
  reminderPast as pickerReminderPast, timeSlots as pickerTimeSlots,
} from '../../../../resources/js/web/schedule/picker';

/**
 * `narrow`'s own fallback match renders a face through `clockFace()`, which
 * now reads `document.documentElement.getAttribute('data-clock')` (plan
 * dev-docs/2026-09-25-week-start-and-time-format.md §5) rather than the
 * page's language. A minimal stub, not `jsdom`: nothing this sweep calls
 * (`parseTypedTime`, `halfDayClock`, `clockFace`, `narrow`) touches any other
 * DOM surface; `picker.ts`'s own top-level guard is `typeof window ===
 * 'undefined'`, which stays true throughout since `window` itself is never
 * defined here.
 *
 * ⚠️ `lang` STILL SETS `data-clock` TOO, so every existing call site
 * (`setDocumentLang('en-US')`/`setDocumentLang('it')`) keeps meaning what it
 * always meant — twelve-hour and twenty-four-hour — without having to name
 * the clock a second time at each of them.
 *
 * ⚠️ MUTATE THE EXISTING OBJECT, NEVER REPLACE IT ONCE A WORLD EXISTS.
 * `halfDayClock()` no longer caches (it reads the attribute fresh every
 * call), but BOTH worlds still read the one shared `document` LIVE for
 * rendering — so building the `it` world after the `en-US` one, then calling
 * the `en-US` one's `narrow()` without setting the attribute back, renders
 * its twelve-hour faces in Italian's twenty-four-hour style and silently
 * drops every PM face a query only reaches through that fallback. Caught by
 * this sweep itself: query `"9:30"` against `timeSlots(30)` lost `21:30`.
 * Set the tag with {@link setDocumentLang} immediately before EVERY call,
 * not once per world.
 */
function setDocumentLang(lang: string): void {
  const clock: '12h' | '24h' = lang.toLowerCase().startsWith('en') ? '12h' : '24h';
  const host = globalThis as unknown as {
    document?: { documentElement: { lang: string; getAttribute: (name: string) => string | null; setAttribute: (name: string, value: string) => void } };
  };

  if (host.document === undefined) {
    const attrs: Record<string, string> = {};

    host.document = {
      documentElement: {
        lang,
        getAttribute: (name) => attrs[name] ?? null,
        setAttribute: (name, value) => {
          attrs[name] = value;
        },
      },
    };
  } else {
    host.document.documentElement.lang = lang;
  }

  host.document.documentElement.setAttribute('data-clock', clock);
}

/**
 * `picker.test.ts`'s own `load()`/`world()` pattern, reused exactly:
 * `vi.resetModules()` drops the registry entry so the next `import()`
 * re-evaluates the file against whatever `document.documentElement.lang`
 * says at that moment, giving this world its OWN `halfDayClock()` cache.
 */
async function pickerWorld(lang: string): Promise<{ narrow: typeof narrow }> {
  setDocumentLang(lang);

  vi.resetModules();

  const mod = (await import('../../../../resources/js/web/schedule/picker')) as unknown as {
    narrow: typeof narrow;
    halfDayClock(): boolean;
  };

  // Pinned once, on this fresh instance, before any sweep call — the same
  // moment `picker.test.ts`'s own `world()` pins it.
  mod.halfDayClock();

  return mod;
}

/** Every `HH:MM` face there is, generated independently of the code under test. */
function allTimes(): string[] {
  const out: string[] = [];

  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m++) {
      out.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    }
  }

  return out;
}

const INVALID_TIMES: (string | null | undefined)[] = [
  null, undefined, '', '24:00', '9:30', '09:5', '09:60', '25:00', '9:00',
  '09:00:00', 'ab:cd', ' 09:00', '09:00 ', '00:60', '23:60', '-1:00',
];

/** A full `ScheduleDraft` for `picker.ts`'s own `reminderPast`, with every
 * field this function ignores nulled out. */
function draftOf(due_date: string | null, due_time: string | null) {
  return {
    start_date: null,
    due_date,
    due_time,
    duration_minutes: null,
    reminder_offset_minutes: null,
    repeat: null,
  };
}

/**
 * A wide, structured sweep of typed-time spellings for `parseTypedTime` and
 * `narrow` — built from the SHAPES their own docblocks describe (bare digits,
 * every separator, am/pm in every case), independently of either
 * implementation, rather than copied from a handful of examples.
 */
function typedTimeCandidates(): string[] {
  const bodies: string[] = [];

  // Every bare digit run from one to four digits — the one-shot hour path
  // for `9`/`99`, the last-two-are-minutes path for `930`/`0930`/`1234`.
  for (let n = 0; n <= 9999; n++) {
    bodies.push(String(n));
  }

  // Every separator shape across a grid of hours (one past the day, to
  // exercise the refusal) and a representative set of minutes, padded and
  // not.
  const seps = [':', '.', ',', 'h', 'H'];
  const minutes = [0, 1, 5, 9, 10, 15, 29, 30, 31, 45, 59, 60, 99];

  for (let hour = 0; hour <= 24; hour++) {
    for (const minute of minutes) {
      for (const sep of seps) {
        const h = String(hour);
        const h2 = h.padStart(2, '0');
        const m = String(minute);
        const m2 = m.padStart(2, '0');

        bodies.push(`${h}${sep}${m}`, `${h2}${sep}${m2}`);
      }
    }
  }

  const meridiems = ['', 'am', 'AM', 'pm', 'PM', ' pm'];
  const out: string[] = [];

  for (const body of bodies) {
    for (const suffix of meridiems) {
      out.push(body + suffix);
    }
  }

  // A curated set of one/two-digit hours with every meridiem case and
  // spacing — the shape `9pm`/`9 am`/`09am` actually arrive in, which the
  // grid above (which only appends `pm`/` pm` etc. to already-separated or
  // bare forms) does not fully cross with unpadded single digits alone.
  for (const hour of ['0', '1', '9', '11', '12', '13', '23', '24', '99', '930', '0930']) {
    for (const suffix of ['am', 'AM', 'Am', 'pm', 'PM', ' am', ' pm', '\tpm', 'AM.', 'xm']) {
      out.push(hour + suffix);
    }
  }

  return out;
}

/** Garbage no grid would produce — independent of either implementation. */
const GARBAGE_TYPED: string[] = [
  '', ' ', '   ', 'abc', '9:99', '99:9', '25:00', '24:00', '1:2:3', '::', '.', 'h', 'hh:mm',
  '9am9', 'am', 'pm', 'a', '-9:30', '9:-30', '9:30amam', '9:30 xm', '9:30\n', '\t9:30',
  '00:60', '13:60', '24:60', '99999', '-5', '9,30,00', '9::30', '  9  :  30  ', '9:30:00',
];

describe('MIN_MINUTES', () => {
  it('is agendaCalc.ts’s own 5', () => {
    expect(MIN_MINUTES).toBe(5);
    expect(MIN_MINUTES).toBe(agendaMinMinutes);
  });
});

describe('START_MINUTES', () => {
  it('is picker.ts’s own 15', () => {
    expect(START_MINUTES).toBe(15);
    expect(START_MINUTES).toBe(pickerStartMinutes);
  });
});

describe('hhmm', () => {
  it('agrees with agendaCalc.hhmm over an exhaustive-ish sweep', () => {
    const values: number[] = [];

    for (let m = -50; m <= 1500; m++) values.push(m);
    values.push(0.4, 0.5, 0.6, 89.5, 90.5, 1439.4, 1439.5, 1439.6, -0.4, -0.5, NaN, Infinity, -Infinity);

    for (const m of values) {
      expect(hhmm(m)).toBe(agendaHhmm(m));
    }
  });

  it('pins the clamp and rounding boundaries', () => {
    expect(hhmm(-5)).toBe('00:00');
    expect(hhmm(0)).toBe('00:00');
    expect(hhmm(1439)).toBe('23:59');
    expect(hhmm(1440)).toBe('23:59');
    expect(hhmm(1500)).toBe('23:59');
    expect(hhmm(90.4)).toBe('01:30');
    expect(hhmm(90.5)).toBe('01:31');
  });
});

describe('endClock', () => {
  it('agrees with agendaCalc.endClock over an exhaustive-ish sweep', () => {
    const values: number[] = [];

    for (let m = -50; m <= 1500; m++) values.push(m);
    values.push(1438.5, 1439.5, 1440.5, NaN, Infinity, -Infinity);

    for (const m of values) {
      expect(endClock(m)).toBe(agendaEndClock(m));
    }
  });

  it('is the one face allowed to say midnight', () => {
    expect(endClock(1439)).toBe('23:59');
    expect(endClock(1440)).toBe('24:00');
    expect(endClock(1441)).toBe('24:00');
  });
});

describe('clampLength', () => {
  it('agrees with agendaCalc.clampLength over a grid', () => {
    const lengths = [-10, -5, -1, 0, 1, 4, 5, 6, 10, 100, 1000, 1435, 1439, 1440, 1441, 2000, NaN, Infinity, -Infinity];
    const starts = [-5, 0, 1, 500, 1435, 1438, 1439, 1440, 1441, 1500, NaN];

    for (const length of lengths) {
      for (const start of starts) {
        expect(clampLength(length, start)).toBe(agendaClampLength(length, start));
      }
    }
  });

  it('applies the MIN_MINUTES floor LAST, even when the window is shorter', () => {
    // The window from 1438 to the end of the day is 2 minutes — shorter than
    // MIN_MINUTES — and the floor still wins over the ceiling.
    expect(clampLength(3, 1438)).toBe(5);
  });

  it('applies the 1440 clamp when the window is not the constraint', () => {
    expect(clampLength(2000, 0)).toBe(1440);
    expect(clampLength(2000, 100)).toBe(1340);
  });
});

describe('minutesOf', () => {
  it('agrees with agendaCalc.minutesOf for every valid HH:MM and a set of invalid ones', () => {
    for (const time of allTimes()) {
      expect(minutesOf(time)).toBe(agendaMinutesOf(time));
    }

    for (const bad of INVALID_TIMES) {
      expect(minutesOf(bad)).toBe(agendaMinutesOf(bad));
    }
  });

  it('pins the boundaries', () => {
    expect(minutesOf('00:00')).toBe(0);
    expect(minutesOf('23:59')).toBe(1439);
    expect(minutesOf('24:00')).toBeNull();
    expect(minutesOf(null)).toBeNull();
    expect(minutesOf(undefined)).toBeNull();
    expect(minutesOf('')).toBeNull();
    expect(minutesOf('09:00:00')).toBeNull();
  });
});

describe('timeSlots', () => {
  it('agrees with picker.timeSlots across step values, including the falsy-zero quirk', () => {
    const steps = [undefined, 0, 1, 2, 5, 7, 29, 30, 31, 45, 60, 90, 400, 1439, 1440, 1441, 2000, -1, -30, -1440, NaN];

    for (const step of steps) {
      expect(timeSlots(step)).toEqual(pickerTimeSlots(step));
    }
  });

  it('pins a step of 0 to the 30-minute default, not to 1', () => {
    // `Number(0) || 30` is `30` — `0` is falsy — so `Math.max(1, …)` never
    // sees the `0` at all. Ported exactly, quirk included.
    const zero = timeSlots(0);

    expect(zero).toHaveLength(48);
    expect(zero[0]).toBe('00:00');
    expect(zero[1]).toBe('00:30');
  });

  it('pins a step of 1 to one slot per minute', () => {
    expect(timeSlots(1)).toHaveLength(1440);
    expect(timeSlots(1)[1]).toBe('00:01');
  });

  it('pins the default with no argument', () => {
    expect(timeSlots()).toHaveLength(48);
    expect(timeSlots(undefined)).toEqual(timeSlots());
  });

  it('pins a step past the day to one slot', () => {
    expect(timeSlots(1440)).toEqual(['00:00']);
    expect(timeSlots(1441)).toEqual(['00:00']);
  });

  it('pins a negative step to one-minute slots, via the same falsy quirk', () => {
    // `Number(-5) || 30` is `-5` — nonzero, so truthy — then `Math.max(1, -5)`
    // is `1`. Unlike `0`, a negative step DOES fall through to the guard.
    expect(timeSlots(-5)).toHaveLength(1440);
  });
});

describe('endSlots', () => {
  it('agrees with picker.endSlots for every valid start and a set of invalid ones', () => {
    for (const time of allTimes()) {
      expect(endSlots(time)).toEqual(pickerEndSlots(time));
    }

    for (const bad of [null, '', '24:00', '9:30', '09:60', 'garbage']) {
      expect(endSlots(bad)).toEqual(pickerEndSlots(bad));
    }
  });

  it('pins the exact minute the head empties into nothing and the tail takes over', () => {
    // from = 23:54 (1434): the head still offers 23:59 (1439 < 1440), the
    // tail offers nothing (its first candidate is already 1440), and the day
    // has exactly 6 minutes left — enough for the trailing 24:00.
    expect(endSlots('23:54')).toEqual(['23:59', '24:00']);

    // from = 23:55 (1435): the head's first candidate is 1440, already off
    // the grid, so it offers nothing either — but the day still has exactly
    // 5 minutes, which is MIN_MINUTES, so 24:00 alone survives.
    expect(endSlots('23:55')).toEqual(['24:00']);

    // from = 23:56 (1436): only 4 minutes are left, one short of
    // MIN_MINUTES, so even the trailing 24:00 is refused.
    expect(endSlots('23:56')).toEqual([]);
  });

  it('is empty for a start minutesOf refuses', () => {
    expect(endSlots(null)).toEqual([]);
    expect(endSlots('')).toEqual([]);
    expect(endSlots('24:00')).toEqual([]);
  });

  it('steps by five for the first hour before aligning to the clock', () => {
    const slots = endSlots('09:00');

    expect(slots.slice(0, 12)).toEqual([
      '09:05', '09:10', '09:15', '09:20', '09:25', '09:30',
      '09:35', '09:40', '09:45', '09:50', '09:55', '10:00',
    ]);
    // The half-hour grid takes over immediately after, aligned to the clock.
    expect(slots[12]).toBe('10:30');
    expect(slots[slots.length - 1]).toBe('24:00');
  });
});

describe('endFromDuration', () => {
  it('agrees with picker.endFromDuration over a grid of every start and a set of durations', () => {
    const durations = [
      -100, -1, -0.5, 0, 0.4, 0.5, 1, 4, 5, 59, 59.5, 60, 100, 1000, 1379, 1380, 1439, 1440, 1441, 2000,
      NaN, Infinity, -Infinity,
    ];
    const starts = [...allTimes(), null, '', '24:00', '9:30', '09:60', 'garbage'];

    for (const start of starts) {
      for (const minutes of durations) {
        expect(endFromDuration(start, minutes)).toBe(pickerEndFromDuration(start, minutes));
      }
    }
  });

  it('pins null, zero and the midnight clamp', () => {
    expect(endFromDuration(null, 30)).toBeNull();
    expect(endFromDuration('09:00', null)).toBeNull();
    expect(endFromDuration('09:00', 0)).toBeNull();
    expect(endFromDuration('09:00', -5)).toBeNull();
    expect(endFromDuration('24:00', 30)).toBeNull();
    expect(endFromDuration('23:50', 5)).toBe('23:55');
    expect(endFromDuration('23:50', 10)).toBe('24:00');
    // A span that would overshoot midnight is shortened to it, not refused.
    expect(endFromDuration('23:50', 15)).toBe('24:00');
  });
});

describe('reminderPast', () => {
  const ORIGINAL_TZ = process.env.TZ;

  afterAll(() => {
    if (ORIGINAL_TZ === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = ORIGINAL_TZ;
    }
  });

  it('agrees with picker.ts across a combinatorial sweep in a non-UTC, non-DST zone (Asia/Kolkata, UTC+05:30)', () => {
    process.env.TZ = 'Asia/Kolkata';

    const today = '2026-09-21';
    // A local wall-clock instant: constructed and read back with the local
    // Date API only, so it means the same thing under whichever `TZ` is
    // ambient — no UTC conversion anywhere in this test.
    const now = new Date(2026, 8, 21, 12, 0, 0, 0);
    const clock = fixedClock(today, '12:00', 'Asia/Kolkata');

    const dueTimes: (string | null)[] = [null, '00:00', '00:05', '09:00', '13:37', '23:55', '23:59'];
    const offsets: (number | null)[] = [0, 1, 5, 30, 59, 60, 61, 90, 1440, 1439, 2880, 10080, -1, NaN, null];
    const allDayHours = [0, 9, 17, 23];
    let compared = 0;

    for (let deltaDays = -10; deltaDays <= 10; deltaDays++) {
      const due_date = addDays(today, deltaDays);

      for (const due_time of dueTimes) {
        for (const offset of offsets) {
          for (const allDayHour of allDayHours) {
            const original = pickerReminderPast(draftOf(due_date, due_time), offset, now, allDayHour);
            const mine = reminderPast({ due_date, due_time }, offset, clock, allDayHour);

            expect(mine).toBe(original);
            compared += 1;
          }
        }
      }
    }

    expect(compared).toBe(21 * 7 * 15 * 4);
  });

  it('agrees with picker.ts across the US spring-forward boundary (America/New_York, 2026-03-08)', () => {
    process.env.TZ = 'America/New_York';

    const anchor = '2026-03-09';
    const now = new Date(2026, 2, 9, 12, 0, 0, 0);
    const clock = fixedClock(anchor, '12:00', 'America/New_York');

    // Due times and offsets chosen so no reminder lands inside the skipped
    // 02:00-03:00 hour on the 8th, which has no well-defined wall-clock
    // reading on either side of this port — see this file's own report.
    const dueTimes: (string | null)[] = ['09:00', '18:00', null];
    const offsets = [0, 30, 60, 90, 1440, 2880];

    for (let deltaDays = -5; deltaDays <= 5; deltaDays++) {
      const due_date = addDays(anchor, deltaDays);

      for (const due_time of dueTimes) {
        for (const offset of offsets) {
          const original = pickerReminderPast(draftOf(due_date, due_time), offset, now, 9);
          const mine = reminderPast({ due_date, due_time }, offset, clock, 9);

          expect(mine).toBe(original);
        }
      }
    }
  });

  it('differentially confirms a malformed due_time falls back to allDayHour rather than cancelling the reminder', () => {
    process.env.TZ = 'UTC';

    const now = new Date(2026, 8, 21, 12, 0, 0, 0);
    const clock = fixedClock('2026-09-21', '12:00', 'UTC');
    const draft = draftOf('2026-09-21', '25:00');

    const original = pickerReminderPast(draft, 0, now, 9);
    const mine = reminderPast({ due_date: '2026-09-21', due_time: '25:00' }, 0, clock, 9);

    expect(mine).toBe(original);
    expect(mine).toBe(true); // 09:00 all-day fallback is before 12:00 "now".
  });

  it('differentially confirms a due_time with seconds is trimmed, not refused', () => {
    process.env.TZ = 'UTC';

    const now = new Date(2026, 8, 21, 8, 0, 0, 0);
    const clock = fixedClock('2026-09-21', '08:00', 'UTC');
    const draft = draftOf('2026-09-21', '09:00:00');

    const original = pickerReminderPast(draft, 0, now, 9);
    const mine = reminderPast({ due_date: '2026-09-21', due_time: '09:00:00' }, 0, clock, 9);

    expect(mine).toBe(original);
    expect(mine).toBe(false); // 09:00 is still ahead of 08:00 "now".
  });

  describe('hand-derived boundaries, no original involved', () => {
    const clock = fixedClock('2026-09-21', '10:00', 'UTC');

    it('is false for no reminder chosen, and for input that cannot resolve a due day', () => {
      expect(reminderPast(null, 0, clock, 9)).toBe(false);
      expect(reminderPast({ due_date: null, due_time: '09:00' }, 0, clock, 9)).toBe(false);
      expect(reminderPast({ due_date: '2026-09-21', due_time: '09:00' }, null, clock, 9)).toBe(false);
      expect(reminderPast({ due_date: '2026-09-21', due_time: '09:00' }, -1, clock, 9)).toBe(false);
      expect(reminderPast({ due_date: '2026-09-21', due_time: '09:00' }, NaN, clock, 9)).toBe(false);
      expect(reminderPast({ due_date: '2026-02-30', due_time: '09:00' }, 0, clock, 9)).toBe(false);
    });

    it('is strict: a reminder due at exactly now is not yet past', () => {
      expect(reminderPast({ due_date: '2026-09-21', due_time: '10:00' }, 0, clock, 9)).toBe(false);
    });

    it('rolls back across midnight without building a Date', () => {
      // Due 00:10, an hour before: the moment is 23:10 the day before, which
      // is before today regardless of the clock's own time.
      expect(reminderPast({ due_date: '2026-09-21', due_time: '00:10' }, 60, clock, 9)).toBe(true);
      // The same span, one day later, has not arrived yet.
      expect(reminderPast({ due_date: '2026-09-22', due_time: '00:10' }, 60, clock, 9)).toBe(false);
    });

    it('rolls back across several days for the week-ahead offset', () => {
      expect(reminderPast({ due_date: '2026-09-25', due_time: '09:00' }, 10080, clock, 9)).toBe(true);
      expect(reminderPast({ due_date: '2026-09-29', due_time: '09:00' }, 10080, clock, 9)).toBe(false);
    });

    it('uses allDayHour only when due_time is absent, and never assumes 9', () => {
      expect(reminderPast({ due_date: '2026-09-21', due_time: null }, 0, clock, 9)).toBe(true);
      expect(reminderPast({ due_date: '2026-09-21', due_time: null }, 0, clock, 17)).toBe(false);
      expect(reminderPast({ due_date: '2026-09-21', due_time: null }, 0, clock, 0)).toBe(true);
    });
  });
});

describe('parseTypedTime', () => {
  it('agrees with picker.parseTypedTime over a wide sweep of typed spellings', () => {
    const candidates = typedTimeCandidates();
    let compared = 0;

    for (const text of [...candidates, ...GARBAGE_TYPED]) {
      expect(parseTypedTime(text), text).toBe(pickerParseTypedTime(text));
      compared += 1;
    }

    expect(compared).toBe(candidates.length + GARBAGE_TYPED.length);
    expect(compared).toBeGreaterThan(20000);
  });

  it('pins the digit-shape boundaries', () => {
    expect(parseTypedTime('9')).toBe('09:00');
    expect(parseTypedTime('930')).toBe('09:30');
    expect(parseTypedTime('0930')).toBe('09:30');
    expect(parseTypedTime('9:30')).toBe('09:30');
    expect(parseTypedTime('9.30')).toBe('09:30');
    expect(parseTypedTime('9h30')).toBe('09:30');
    expect(parseTypedTime('23')).toBe('23:00');
    expect(parseTypedTime('2359')).toBe('23:59');
    // Four digits past the day, and a two-digit hour past 23 — both refused.
    expect(parseTypedTime('2400')).toBeNull();
    expect(parseTypedTime('99')).toBeNull();
  });

  it('pins am/pm: twelve-hour-only, refused rather than wrapped', () => {
    expect(parseTypedTime('9am')).toBe('09:00');
    expect(parseTypedTime('9pm')).toBe('21:00');
    expect(parseTypedTime('12am')).toBe('00:00');
    expect(parseTypedTime('12pm')).toBe('12:00');
    // `13pm` and `0pm` are mistypes, not one o'clock or noon said twice.
    expect(parseTypedTime('13pm')).toBeNull();
    expect(parseTypedTime('0pm')).toBeNull();
    expect(parseTypedTime('9 pm')).toBe('21:00');
    expect(parseTypedTime('9PM')).toBe('21:00');
  });

  it('pins null, blank and unparseable input', () => {
    expect(parseTypedTime('')).toBeNull();
    expect(parseTypedTime('   ')).toBeNull();
    expect(parseTypedTime('abc')).toBeNull();
    // `24:00` is `endClock`'s spelling alone, never a typed time.
    expect(parseTypedTime('24:00')).toBeNull();
  });
});

describe('narrow', () => {
  afterAll(() => {
    delete (globalThis as { document?: unknown }).document;
  });

  it('agrees with picker.narrow over a wide sweep, on a twelve-hour and a twenty-four-hour clock', async () => {
    // `en-US`/`it` are `picker.test.ts`'s own `american`/`roman` worlds —
    // already proven `halfDayClock()` true/false on this runtime.
    const twelve = await pickerWorld('en-US');
    const twentyFour = await pickerWorld('it');

    const faceSets: string[][] = [
      timeSlots(30),
      endSlots('09:00'),
      ['09:00', '09:30', '21:00'],
      [],
    ];

    // Every 97th candidate — several hundred, still wide — plus every
    // curated garbage string, kept whole: `faces × query × offGrid` already
    // multiplies the raw candidate count past what a full cross needs to be
    // convincing.
    const queries = typedTimeCandidates().filter((_, index) => index % 97 === 0).concat(GARBAGE_TYPED);

    let compared = 0;

    for (const faces of faceSets) {
      for (const query of queries) {
        for (const offGrid of [true, false]) {
          const tag = `${JSON.stringify(query)} offGrid=${offGrid} faces=${faces.length}`;

          // Set immediately before each call — see `setDocumentLang`'s own
          // header on why this cannot be hoisted above the loop.
          setDocumentLang('en-US');
          expect(narrow(faces, query, offGrid, true), `${tag} 12h`).toEqual(twelve.narrow(faces, query, offGrid));

          setDocumentLang('it');
          expect(narrow(faces, query, offGrid, false), `${tag} 24h`).toEqual(twentyFour.narrow(faces, query, offGrid));

          compared += 2;
        }
      }
    }

    expect(compared).toBe(faceSets.length * queries.length * 2 * 2);
    expect(compared).toBeGreaterThan(5000);
  });

  it('pins the odd-digit leading zero rule', () => {
    const all = timeSlots(30);

    expect(narrow(all, '9', false, false)).toEqual(['09:00', '09:30']);
    expect(narrow(all, '23', false, false)).toEqual(['23:00', '23:30']);
    // An EVEN digit count gets no leading zero put back — `13` must not
    // reach `01:30` through `0130`, an hour the first keystroke ruled out.
    expect(narrow(all, '13', false, false)).toEqual(['13:00', '13:30']);
    // Three digits are a one-digit hour, so the zero goes back, and `1300`
    // still prefixes what was typed — both stand, the parsed one leads.
    expect(narrow(all, '130', false, false)).toEqual(['01:30', '13:00']);
  });

  it('pins am/pm exclusivity', () => {
    const all = timeSlots(30);

    expect(narrow(['09:00', '09:30', '21:00'], '9pm', false, false)).toEqual(['21:00']);
    // A meridiem that does not resolve leaves nothing, rather than falling
    // back to the digits in front of it.
    expect(narrow(all, '13pm', false, false)).toEqual([]);
    expect(narrow(all, 'pm', false, false)).toEqual([]);
  });

  it('pins the off-grid hoist: a start takes 09:07, an end refuses it', () => {
    const ends = endSlots('09:00');

    expect(narrow(['09:00', '09:30'], '9:07', true, false)).toEqual(['09:07']);
    expect(narrow(ends, '9:07', false, false)).toEqual([]);
    expect(narrow(ends, '0907', false, false)).toEqual([]);
    // A face the end list already holds still leads it, meridiem and all.
    expect(narrow(ends, '9pm', false, false)).toEqual(['21:00']);
  });

  it('pins the twelve-hour fallback: a bare digit reaches both nines', () => {
    const all = timeSlots(30);

    expect(narrow(all, '9', false, true)).toEqual(['09:00', '09:30', '21:00', '21:30']);
    // Saying which half narrows it back to one.
    expect(narrow(all, '9pm', false, true)).toEqual(['21:00']);
  });

  it('leaves a twenty-four-hour clock exactly as its digits say', () => {
    const all = timeSlots(30);

    // On a twenty-four-hour clock `9` is only the front of the nines that
    // already read `09` or `9` — `21:00` never enters through its spelling.
    expect(narrow(all, '9', false, false)).toEqual(['09:00', '09:30']);
  });

  it('defaults hour12 to the runtime’s own guess when the fourth argument is omitted', () => {
    // Not pinned to a specific value — only that the three-argument call
    // `ScheduleTimeListCalc.narrow` in `packages/ui` expects still works,
    // and still answers a subset of the faces it was handed.
    const all = timeSlots(30);

    expect(all).toEqual(expect.arrayContaining(narrow(all, '9', false)));
  });

  it('returns every face unfiltered for an empty or blank query', () => {
    const all = timeSlots(30);

    expect(narrow(all, '', true, false)).toEqual(all);
    expect(narrow(all, '   ', true, false)).toEqual(all);
  });
});

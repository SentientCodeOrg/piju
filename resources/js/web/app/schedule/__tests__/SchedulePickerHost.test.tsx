/**
 * `SchedulePickerHost` — the six `ScheduleCalc` members this batch adds, and
 * the rules the host keeps that no server-side test can see. See
 * `../SchedulePickerHost.tsx`'s own docblock for each; what follows is one
 * assertion per rule that is silent when broken:
 *
 *  - the task is FETCHED, never seeded off the row — a panel seeded from a cell
 *    would write "this task has no time" on the first OK;
 *  - one fetch in flight at a time;
 *  - nothing is posted for a half that did not move, and the two endpoints go in
 *    order;
 *  - the read-back wins, because `TaskService` clears a time whose date has
 *    gone;
 *  - Escape typed INSIDE a text field still reaches the stack — the wall
 *    `<SCRATCH>/gaps8-wave2.md` names, and the reason the listener is bound in
 *    the CAPTURE phase;
 *  - `focusTypedField` is the pointer question, asked here because Tier A
 *    cannot ask it;
 *  - the panel is placed by `panelSpot()` off the anchor's own rectangle;
 *  - and the drawer's singleton popover, which is in the DOM of every Inertia
 *    page, is never opened.
 *
 * ⚠️ TIER A IS **NOT** MOCKED. Driving the real `SchedulePicker` — pressing a
 * day, typing a time, opening a row — is what proves this host's callbacks
 * rather than a stand-in that always agrees with whatever this file asserts.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// `usePage().props.reader.region` — plan §5. `24h`/Monday, which reproduces
// every existing expectation in this file unchanged.
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props: { reader: { region: { weekStart: 1, clock: '24h' } } } }),
}));

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

// ⚠️ `post` ALONE IS MOCKED — `read()` STAYS REAL, so the GET below is still
// proved end to end against `write.ts`'s own `send()` (both the `response.ok`
// and the `payload.success` checks, the non-JSON guard, the throwing `fetch`)
// rather than against a stub of it. The tests stub `fetch` itself instead.
vi.mock('../../../write', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../write')>()),
  post,
}));

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));

vi.mock('../../../seams', () => ({ flash }));

const { loadSchedulePicker, loadDueLabel } = vi.hoisted(() => ({
  loadSchedulePicker: vi.fn(),
  loadDueLabel: vi.fn(),
}));

vi.mock('../load', () => ({ loadSchedulePicker, loadDueLabel }));

import type { SchedulePicker as SchedulePickerSeam } from '../../../seams';
import type {
  SchedulePickerChrome,
  SchedulePickerGlyphs,
} from '../../../../ui/app/schedule/SchedulePicker';
import { DateCellHost } from '../DateCellHost';
import { buildCalc, SchedulePickerHost, type ScheduleSaved } from '../SchedulePickerHost';
import { fakeDueLabel, fakeSeam, type FakeDueLabel } from './seam';

/** The day every suite here is written against. A Monday. */
const TODAY = '2026-09-07';

let seam: SchedulePickerSeam;
let words: FakeDueLabel;
let saved: ScheduleSaved[];

function chrome(): SchedulePickerChrome {
  return {
    allDayHour: 9,
    labels: {
      due: 'Due',
      start: 'Start',
      end: 'End date',
      dueTime: 'Time',
      zoneNote: 'Times are your own clock, Europe/Rome (UTC+02:00).',
      allDay: 'All day',
      tabDate: 'Date',
      tabDuration: 'Duration',
      quickToday: 'Today',
      quickTomorrow: 'Tomorrow',
      quickNextWeek: 'Next week',
      quickTonight: 'Tonight',
      previousMonth: 'Previous month',
      thisMonth: 'This month',
      nextMonth: 'Next month',
      reminder: 'Reminder',
      clear: 'Clear',
      ok: 'OK',
      repeat: 'Repeat',
      repeatEvery: 'Every',
      repeatOnDays: 'On days',
      repeatMode: 'Mode',
      repeatOnSchedule: 'On schedule',
      repeatAfterCompletion: 'After completion',
      repeatEndsNever: 'Never',
      repeatEndsOn: 'Ends on',
      repeatMaxOccurrences: 'Times',
    },
  };
}

function glyphs(): SchedulePickerGlyphs {
  const one = (name: string): React.ReactNode => name;

  return {
    quickToday: one('today'),
    quickTomorrow: one('tomorrow'),
    quickNextWeek: one('week'),
    quickTonight: one('tonight'),
    previousMonth: one('<'),
    thisMonth: one('.'),
    nextMonth: one('>'),
    time: one('clock'),
    reminder: one('bell'),
    repeat: one('loop'),
    startDate: one('start'),
    endDate: one('end'),
    allDay: one('sun'),
    chevron: one('v'),
    tick: one('tick'),
  };
}

/** What `GET /items/{id}` answers, unless a test says otherwise. */
function task(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 7,
    type: 'task',
    viewer_can_edit: true,
    parent: null,
    start_date: null,
    due_date: '2026-09-12',
    due_time: '14:30:00',
    duration_minutes: 60,
    reminder_offset_minutes: null,
    recurrence: null,
    ...over,
  };
}

function answersWith(body: Record<string, unknown>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => body }) as unknown as Response)
  );
}

function tree(over: { canRepeat?: boolean; value?: string | null } = {}): React.ReactElement {
  return (
    <SchedulePickerHost
      chrome={chrome()}
      glyphs={glyphs()}
      today={TODAY}
      onSaved={(change) => saved.push(change)}
    >
      <DateCellHost
        taskId={7}
        due={{ kind: 'edit', value: over.value ?? '2026-09-10', said: 'Thursday', overdue: false }}
        canRepeat={over.canRepeat ?? true}
        labels={{ due: 'Due', clearDate: 'Clear date' }}
        emptyGlyph="cal"
        plusGlyph="+"
        clearGlyph="x"
      />
    </SchedulePickerHost>
  );
}

async function press(node: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(node);
  });
}

/** Open the panel and settle both awaits — the calculator's, then the task's. */
async function openPanel(): Promise<void> {
  await press(screen.getByTestId('date-cell-open'));
  await waitFor(() => expect(screen.queryByTestId('schedule-panel')).not.toBeNull());
}

beforeEach(() => {
  post.mockReset();
  flash.mockReset();
  saved = [];
  seam = fakeSeam();
  words = fakeDueLabel();
  loadSchedulePicker.mockResolvedValue(seam);
  loadDueLabel.mockResolvedValue(words);
  answersWith({ success: true, task: task() });
  document.documentElement.lang = 'en';
  // An empty start calendar opens on the reader's real month (`monthAround`
  // reads `new Date()` at call time), so the clock is pinned to TODAY or the
  // September cells vanish once the calendar turns. Only `Date` is faked:
  // `waitFor` still needs real timers.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------- the six additions

describe('buildCalc — the six members the seam does not carry', () => {
  /**
   * ⚠️ THE MONTH MATHS COMES FROM `@piju/core/when/calendar`, NOT THE SEAM.
   * The seam still carries its own `monthGrid`/`focusCell`/`isoWeekdayOf` for
   * the vanilla panel, and they answer the same thing — so a test that only
   * checked the answer would pass whichever was called. These three throw
   * instead: one implementation now serves this page and the phone, and a
   * silent slide back to a second one fails here.
   */
  it('draws the month from the shared calculator rather than the seam\'s own copy', () => {
    const calc = buildCalc(
      {
        ...seam,
        monthGrid: () => {
          throw new Error('the seam must not be asked for the grid');
        },
        focusCell: () => {
          throw new Error('the seam must not be asked for the tab stop');
        },
        isoWeekdayOf: () => {
          throw new Error('the seam must not be asked for the weekday');
        },
      } as unknown as SchedulePickerSeam,
      words
    );

    const cells = calc.monthGrid(2026, 9, TODAY);

    expect(cells).toHaveLength(42);
    expect(cells[0].ymd).toBe('2026-08-31');
    expect(cells[0].inMonth).toBe(false);
    expect(cells.filter((cell) => cell.isToday).map((cell) => cell.ymd)).toEqual([TODAY]);
    // March opens on six leading days of February; the tab stop is never one.
    expect(calc.focusCell(calc.monthGrid(2026, 3, null), null, null)).toBe('2026-03-01');
    expect(calc.isoWeekdayOf(TODAY)).toBe(1);
  });

  /**
   * ⚠️ AND SO DOES THE DAY'S OWN CLOCK — `@piju/core/when/time`, NOT THE SEAM.
   * Same technique as the grid above and for the same reason: the seam still
   * carries `timeSlots`/`endSlots`/`endFromDuration` for the vanilla panel and
   * they answer the same things, so a test that only checked the answer would
   * pass whichever ran. These three throw. `narrow` and `clockFace` are
   * deliberately NOT in this list — they are still the seam's, and a seam that
   * threw for them would fail every other test in this file rather than this
   * one.
   */
  it("reads the clock from the shared calculator rather than the seam's own copy", () => {
    const refuse = (what: string) => (): never => {
      throw new Error(`the seam must not be asked for ${what}`);
    };
    const calc = buildCalc(
      {
        ...seam,
        timeSlots: refuse('the faces'),
        endSlots: refuse('the ends'),
        endFromDuration: refuse('where a block finishes'),
      } as unknown as SchedulePickerSeam,
      words
    );

    const faces = calc.timeSlots(15);

    expect(faces).toHaveLength(96);
    expect(faces.slice(0, 3)).toEqual(['00:00', '00:15', '00:30']);
    expect(faces[95]).toBe('23:45');

    // `endSlots`' own shape, and the half the seam's double gets wrong: five
    // minutes for the first hour, then the CLOCK's half hours, then 24:00.
    const ends = calc.endSlots('09:00');

    expect(ends.slice(0, 4)).toEqual(['09:05', '09:10', '09:15', '09:20']);
    expect(ends).toContain('10:30');
    expect(ends).not.toContain('10:15');
    expect(ends[ends.length - 1]).toBe('24:00');

    expect(calc.endFromDuration('09:00', 90)).toBe('10:30');
    // Clamped at midnight rather than refused, and said as `24:00`.
    expect(calc.endFromDuration('23:30', 90)).toBe('24:00');
    expect(calc.endFromDuration(null, 30)).toBeNull();
  });

  it('seeds a month around a date, and around today when there is none', () => {
    const calc = buildCalc(seam, words);

    expect(calc.monthAround('2026-03-15')).toEqual({ year: 2026, month: 3 });

    const now = new Date();

    expect(calc.monthAround(null)).toEqual({ year: now.getFullYear(), month: now.getMonth() + 1 });
  });

  it('steps a month across both year boundaries', () => {
    const calc = buildCalc(seam, words);

    expect(calc.stepMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(calc.stepMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(calc.stepMonth(2026, 3, 0)).toEqual({ year: 2026, month: 3 });
  });

  it('walks a day off the end of its own month, and answers null for a non-date', () => {
    const calc = buildCalc(seam, words);

    expect(calc.shiftYmd('2026-03-31', 1)).toBe('2026-04-01');
    expect(calc.shiftYmd('2026-03-01', -1)).toBe('2026-02-28');
    expect(calc.shiftYmd('2026-03-08', 7)).toBe('2026-03-15');
    expect(calc.shiftYmd('not a date', 1)).toBeNull();
  });

  it('says a month and a weekday in the page\'s own language', () => {
    const calc = buildCalc(seam, words);

    expect(calc.monthName(2026, 3)).toContain('March');
    expect(calc.monthName(2026, 3)).toContain('2026');
    expect(calc.weekdayName(1)).toBe('Mon');
    expect(calc.weekdayName(7)).toBe('Sun');
  });

  it('says a date through TasksDueLabel, and falls back to the day itself', () => {
    const calc = buildCalc(seam, words);

    expect(calc.dateWord('2026-03-15')).toBe('said:2026-03-15');
    expect(calc.dateWord(null)).toBe('');

    words.mute = true;

    expect(calc.dateWord('2026-03-15')).toBe('2026-03-15');
  });

  it('⚠️ B4 — hands TasksDueLabel a (key, fallback) translator that answers the KEY', () => {
    const calc = buildCalc(seam, words);

    calc.dateWord('2026-03-15');

    expect(words.says).toHaveLength(1);
    // `web/t.ts`'s own `t` has no fallback slot; a translator that answered
    // `fallback` here would be `web/dueLabel.ts`'s default, and one that took
    // the fallback as `params` would be `4539c8c` all over again.
    expect(words.says[0]('save_failed', 'Could not save')).toBe('save_failed');
  });

  it('⚠️ B4 — never passes a translator to repeatLabel', () => {
    const spy = vi.fn(() => 'Every week');
    const calc = buildCalc({ ...seam, repeatLabel: spy } as SchedulePickerSeam, words);

    calc.repeatLabel({ frequency: 'weekly' }, '2026-03-15');

    expect(spy.mock.calls).toHaveLength(1);
    expect(spy.mock.calls[0]).toHaveLength(2);
    expect(spy.mock.calls[0].every((each) => typeof each !== 'function')).toBe(true);
  });
});

// ------------------------------------------------------------------- the read

describe('opening', () => {
  it('fetches the task and seeds the panel from IT, never from the row', async () => {
    render(tree({ value: '2026-09-10' }));
    await openPanel();

    // The row said the 10th with no time; the task says the 12th at 14:30.
    expect(fetch).toHaveBeenCalledWith('/items/7?prose=1', {
      method: 'GET',
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(screen.getByTestId('schedule-panel-row-time-value').textContent).toBe('14:30');
    expect(screen.getByTestId('schedule-panel-cal-due-day-2026-09-12')).not.toBeNull();
  });

  it('asks once while an answer is in the air', async () => {
    let release: ((value: unknown) => void) | null = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          ({
            json: async () =>
              new Promise((resolve) => {
                release = resolve;
              }),
          }) as unknown as Response
      )
    );

    render(tree());

    await press(screen.getByTestId('date-cell-open'));
    await press(screen.getByTestId('date-cell-open'));

    expect(fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      (release as unknown as (value: unknown) => void)({ success: true, task: task() });
    });
  });

  it('draws no panel at all for a reader who may not edit it', async () => {
    answersWith({ success: true, task: task({ viewer_can_edit: false }) });

    render(tree());
    await press(screen.getByTestId('date-cell-open'));

    expect(screen.queryByTestId('schedule-panel')).toBeNull();
  });

  it('flashes the server\'s own reason when the task cannot be read', async () => {
    answersWith({ success: false, error: 'Not yours' });

    render(tree());
    await press(screen.getByTestId('date-cell-open'));

    expect(flash).toHaveBeenCalledWith('Not yours', 'danger');
    expect(screen.queryByTestId('schedule-panel')).toBeNull();
  });

  it('never touches the drawer\'s singleton popover', async () => {
    // `inertia.blade.php` puts this on every page, before the port lands.
    const singleton = document.createElement('div');

    singleton.setAttribute('data-schedule-pop', '');
    singleton.hidden = true;
    document.body.appendChild(singleton);

    render(tree());
    await openPanel();

    expect(singleton.hidden).toBe(true);
    expect(
      document.querySelectorAll('[data-schedule-pop]:not([hidden]), [data-schedule-panel-react]')
    ).toHaveLength(1);

    singleton.remove();
  });

  it('places itself with panelSpot, measured off the anchor', async () => {
    render(tree());

    const anchor = screen.getByTestId('date-cell-open');

    anchor.getBoundingClientRect = () =>
      ({ top: 100, bottom: 120, left: 40, right: 140, width: 100, height: 20 }) as DOMRect;

    await openPanel();

    // `panelSpot` puts it below by default, six pixels down.
    expect(screen.getByTestId('schedule-panel-host').style.top).toBe('126px');
    expect(screen.getByTestId('schedule-panel-host').style.left).toBe('40px');
  });
});

// ------------------------------------------------------------------ the write

describe('committing', () => {
  it('posts nothing when OK is pressed over an untouched panel', async () => {
    render(tree());
    await openPanel();
    await press(screen.getByTestId('schedule-panel-ok'));

    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByTestId('schedule-panel')).toBeNull();
    expect(saved).toHaveLength(0);
  });

  it('posts the schedule alone for a day change, and the READ-BACK wins', async () => {
    // TaskService clears a time whose date has gone, so the row must show what
    // the server stored and not the day that was asked for.
    post.mockResolvedValue({ kind: 'ok', body: { success: true, due_date: '2026-09-13' } });

    render(tree());
    await openPanel();
    await press(screen.getByTestId('schedule-panel-cal-due-day-2026-09-20'));
    await press(screen.getByTestId('schedule-panel-ok'));

    await waitFor(() => expect(saved).toHaveLength(1));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/items/7/schedule');
    expect(post.mock.calls[0][1]).toEqual({
      start_date: null,
      due_date: '2026-09-20',
      due_time: '14:30',
      duration_minutes: 60,
    });
    expect(saved[0]).toEqual({ taskId: 7, dueDate: '2026-09-13', repeats: false });
  });

  // ⚠️ ROUND 5 PORT (triage-F, `tasks-board.test.mjs:33` — "a date input value
  // is trimmed to the day"). The test above already reads the server back
  // (`announce()`'s `dayOf(stored.due_date)`), but with a `due_date` that was
  // ALREADY exactly `Y-m-d` — a pass-through, not a proof that `dayOf()`'s own
  // `.slice(0, 10)` (`SchedulePickerHost.tsx:395-397`) does anything at all.
  // A `timestamptz` column answers a full instant
  // (`AGENTS.md`'s schema section: storage is always `timestamptz`), so this
  // feeds the READ-BACK the shape Postgres actually sends and proves the trim.
  it('trims a full timestamp the server reads back down to the day alone', async () => {
    post.mockResolvedValue({
      kind: 'ok',
      body: { success: true, due_date: '2026-09-13T00:00:00.000000Z' },
    });

    render(tree());
    await openPanel();
    await press(screen.getByTestId('schedule-panel-cal-due-day-2026-09-20'));
    await press(screen.getByTestId('schedule-panel-ok'));

    await waitFor(() => expect(saved).toHaveLength(1));

    // Not the full instant the server sent, and not the day that was asked
    // for either — the read-back, trimmed.
    expect(saved[0]).toEqual({ taskId: 7, dueDate: '2026-09-13', repeats: false });
  });

  it('posts the recurrence alone for a rule change, and keeps the drafted day', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true } });

    render(tree());
    await openPanel();
    await press(screen.getByTestId('schedule-panel-row-repeat-open'));
    await press(screen.getByTestId('schedule-panel-repeat-choice-daily'));
    await press(screen.getByTestId('schedule-panel-ok'));

    await waitFor(() => expect(saved).toHaveLength(1));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/items/7/recurrence');
    // `stored` is null, so the day is the one the panel was holding.
    expect(saved[0]).toEqual({ taskId: 7, dueDate: '2026-09-12', repeats: true });
  });

  it('refuses a start after its due date in words, and posts nothing', async () => {
    render(tree());
    await openPanel();

    // The Duration tab's own calendar sets the start.
    await press(screen.getByTestId('schedule-panel-tab-duration'));
    await press(screen.getByTestId('schedule-panel-row-start-date-open'));
    await press(screen.getByTestId('schedule-panel-cal-start-day-2026-09-20'));
    await press(screen.getByTestId('schedule-panel-ok'));

    expect(post).not.toHaveBeenCalled();
    expect(screen.getByTestId('schedule-panel-hint').textContent).toBe('schedule_end_before_start');
    // Still open: a refusal the reader cannot see is not a refusal.
    expect(screen.queryByTestId('schedule-panel')).not.toBeNull();
  });

  it('flashes a refused write and tells nobody the row changed', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'The end cannot be before the start.' });

    render(tree());
    await openPanel();
    await press(screen.getByTestId('schedule-panel-cal-due-day-2026-09-20'));
    await press(screen.getByTestId('schedule-panel-ok'));

    await waitFor(() =>
      expect(flash).toHaveBeenCalledWith('The end cannot be before the start.', 'danger')
    );
    expect(saved).toHaveLength(0);
  });
});

// ----------------------------------------------------------------- the layers

describe('the draft rules', () => {
  it('clearing the date clears the time with it, and Clear reaches no network', async () => {
    render(tree());
    await openPanel();

    // Pressing the day that is already picked puts it down.
    await press(screen.getByTestId('schedule-panel-cal-due-day-2026-09-12'));

    expect(screen.getByTestId('schedule-panel-row-time-value').textContent).toBe('—');

    await press(screen.getByTestId('schedule-panel-clear'));

    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByTestId('schedule-panel')).not.toBeNull();
  });

  it('refuses a time it cannot read, in place, and forgets the refusal on the next keystroke', async () => {
    render(tree());
    await openPanel();
    await press(screen.getByTestId('schedule-panel-row-time-open'));

    const box = screen.getByTestId('schedule-panel-times-time-typed');

    await act(async () => {
      fireEvent.change(box, { target: { value: 'noon' } });
      fireEvent.keyDown(box, { key: 'Enter' });
    });

    expect(screen.getByTestId('schedule-panel-hint').textContent).toBe(
      'schedule_time_not_understood'
    );
    // The layer stays open, holding what was refused.
    expect(screen.queryByTestId('schedule-panel-times-time')).not.toBeNull();

    // ⚠️ RE-QUERIED. A refused commit bumps `ScheduleTimeList`'s own
    // `generation`, which remounts the box — the node held above is detached,
    // and typing into it would prove nothing.
    await act(async () => {
      fireEvent.change(screen.getByTestId('schedule-panel-times-time-typed'), {
        target: { value: 'noo' },
      });
    });

    expect(screen.queryByTestId('schedule-panel-hint')).toBeNull();
  });

  it('takes a time it can read and shuts the layer', async () => {
    render(tree());
    await openPanel();
    await press(screen.getByTestId('schedule-panel-row-time-open'));

    await act(async () => {
      fireEvent.change(screen.getByTestId('schedule-panel-times-time-typed'), {
        target: { value: '9:05' },
      });
      fireEvent.keyDown(screen.getByTestId('schedule-panel-times-time-typed'), { key: 'Enter' });
    });

    expect(screen.queryByTestId('schedule-panel-times-time')).toBeNull();
    expect(screen.getByTestId('schedule-panel-row-time-value').textContent).toBe('09:05');
  });

  it('puts the caret in the box on a pointer, and leaves it alone on a finger', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: query.includes('hover: hover'), media: query }))
    );

    render(tree());
    await openPanel();
    await press(screen.getByTestId('schedule-panel-row-time-open'));

    expect(document.activeElement).toBe(screen.getByTestId('schedule-panel-times-time-typed'));
  });

  it('leaves the box alone where there is no fine pointer', async () => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: false, media: query })));

    render(tree());
    await openPanel();
    await press(screen.getByTestId('schedule-panel-row-time-open'));

    expect(document.activeElement).not.toBe(screen.getByTestId('schedule-panel-times-time-typed'));
  });
});

// ------------------------------------------------------------------ the stack

describe('Escape', () => {
  it('⚠️ THE WALL — an Escape typed INSIDE the panel\'s text field still closes the layer', async () => {
    render(tree());
    await openPanel();
    await press(screen.getByTestId('schedule-panel-row-time-open'));

    const box = screen.getByTestId('schedule-panel-times-time-typed');

    // react-native-web's TextInput calls stopPropagation() on every keydown, so
    // a bubble-phase listener on `document` never sees this at all.
    await act(async () => {
      fireEvent.keyDown(box, { key: 'Escape' });
    });

    expect(screen.queryByTestId('schedule-panel-times-time')).toBeNull();
    expect(screen.queryByTestId('schedule-panel')).not.toBeNull();

    await act(async () => {
      fireEvent.keyDown(screen.getByTestId('schedule-panel'), { key: 'Escape' });
    });

    expect(screen.queryByTestId('schedule-panel')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('shuts the panel from anywhere else on the page, and saves nothing', async () => {
    render(tree());
    await openPanel();

    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'Escape' });
    });

    expect(screen.queryByTestId('schedule-panel')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('shuts on a press outside, and not on a press within', async () => {
    render(tree());
    await openPanel();

    await act(async () => {
      fireEvent.mouseDown(screen.getByTestId('schedule-panel-quick'));
    });

    expect(screen.queryByTestId('schedule-panel')).not.toBeNull();

    await act(async () => {
      fireEvent.mouseDown(document.body);
    });

    expect(screen.queryByTestId('schedule-panel')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });
});

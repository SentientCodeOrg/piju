/**
 * `scheduleDays()` — the Agenda list's rules (plan D7-D9), pure: all-day
 * before timed, timed by minute, the printed end, "+1" past midnight, one
 * draw per key across merged pages, the today repeat, and a bar that reaches
 * a day it began before drawn as CONTINUING, never timed at its deadline.
 */

import { describe, expect, it, vi } from 'vitest';

import { chipOpener, dropTwins, feedChip, scheduleDays, scheduleItemKey } from '../../../components/app/mine/calendarItems';
import type { MineCalendarChipShape } from '../../../components/app/mine/MineCalendarChip';

function chip(over: Partial<MineCalendarChipShape> & { title: string }): MineCalendarChipShape {
  return {
    taskId: null,
    eventId: null,
    blockId: null,
    due: null,
    start: null,
    time: null,
    kind: 'task',
    done: false,
    priority: 'medium',
    color: null,
    canEdit: true,
    repeats: false,
    rank: '',
    fields: [],
    labels: [],
    assignee: null,
    context: null,
    eventHidden: false,
    ...over,
  };
}

const on = (map: Record<string, MineCalendarChipShape[]>) => (date: string) => map[date] ?? [];
const titles = (items: { chip: MineCalendarChipShape }[]) => items.map((item) => item.chip.title);

describe('scheduleDays — one day', () => {
  it('lists the untimed items before the timed ones, and the timed by start minute, stable', () => {
    const map = {
      '2026-09-10': [
        chip({ taskId: 1, title: 'late', due: '2026-09-10', time: '15:00' }),
        chip({ taskId: 2, title: 'timeless', due: '2026-09-10' }),
        chip({ taskId: 3, title: 'early', due: '2026-09-10', time: '08:30' }),
        chip({ taskId: 4, title: 'also early', due: '2026-09-10', time: '08:30' }),
        chip({ taskId: 5, title: 'timeless too', due: '2026-09-10' }),
      ],
    };
    const [day] = scheduleDays(Object.keys(map), on(map), '2026-09-01');

    expect(titles(day.allDay)).toEqual(['timeless', 'timeless too']);
    expect(titles(day.timed)).toEqual(['early', 'also early', 'late']);
  });

  it('prints the end only when the chip carries a length, and never invents one', () => {
    const map = {
      '2026-09-10': [chip({ taskId: 1, title: 'a', due: '2026-09-10', time: '09:25', minutes: 20 }), chip({ taskId: 2, title: 'b', due: '2026-09-10', time: '10:00', minutes: null })],
    };
    const [day] = scheduleDays(Object.keys(map), on(map), '2026-09-01');

    expect(day.timed.map((item) => [item.start, item.end, item.nextDay])).toEqual([
      ['09:25', '09:45', 0],
      ['10:00', null, 0],
    ]);
  });

  it('wraps an end past midnight and says so', () => {
    const map = { '2026-09-10': [chip({ blockId: '7', kind: 'time_block', title: 'night', due: '2026-09-10', time: '23:30', minutes: 60 })] };
    const [day] = scheduleDays(Object.keys(map), on(map), '2026-09-01');

    expect(day.timed[0]).toMatchObject({ start: '23:30', end: '00:30', nextDay: 1 });
  });

  it('counts the days past midnight, and an end exactly at midnight is 00:00 +1', () => {
    const map = {
      '2026-09-10': [
        chip({ blockId: '8', kind: 'time_block', title: 'long', due: '2026-09-10', time: '23:00', minutes: 1500 }),
        chip({ blockId: '9', kind: 'time_block', title: 'to midnight', due: '2026-09-10', time: '23:00', minutes: 60 }),
      ],
    };
    const [day] = scheduleDays(Object.keys(map), on(map), '2026-09-01');

    expect(day.timed.map((item) => [item.end, item.nextDay])).toEqual([
      ['00:00', 2],
      ['00:00', 1],
    ]);
  });

  it('keeps two subscribed events of different feeds apart', () => {
    const map = { '2026-09-10': [chip({ kind: 'ics', title: 'Holiday', due: '2026-09-10', context: 'Feed A' }), chip({ kind: 'ics', title: 'Holiday', due: '2026-09-10', context: 'Feed B' })] };
    const [day] = scheduleDays(Object.keys(map), on(map), '2026-09-01');

    expect(day.allDay).toHaveLength(2);
  });

  it('skips a day with nothing, and sorts the days', () => {
    const map = { '2026-09-12': [chip({ taskId: 1, title: 'x', due: '2026-09-12' })], '2026-09-03': [], '2026-09-05': [chip({ taskId: 2, title: 'y', due: '2026-09-05' })] };

    expect(scheduleDays(Object.keys(map), on(map), '2026-09-01').map((day) => day.date)).toEqual(['2026-09-05', '2026-09-12']);
  });
});

describe('scheduleDays — a range', () => {
  const bar = chip({ taskId: 9, title: 'Launch', start: '2026-09-09', due: '2026-09-11' });

  it('draws a key seen on two merged pages once, on the earliest day', () => {
    const map = { '2026-09-29': [chip({ taskId: 9, title: 'Launch', start: '2026-09-29', due: '2026-10-02' })], '2026-10-01': [chip({ taskId: 9, title: 'Launch', start: '2026-09-29', due: '2026-10-02' })] };
    const days = scheduleDays(Object.keys(map), on(map), '2026-09-01');

    expect(days.map((day) => day.date)).toEqual(['2026-09-29']);
    expect(days[0].allDay[0].continuing).toBe(false);
  });

  it('repeats an item still running today at today\'s row, marked continuing; on its own first day it stays as it is', () => {
    const days = scheduleDays(['2026-09-09'], on({ '2026-09-09': [bar] }), '2026-09-10');

    expect(days.map((day) => [day.date, day.allDay.map((item) => item.continuing)])).toEqual([
      ['2026-09-09', [false]],
      ['2026-09-10', [true]],
    ]);
  });

  it('does not repeat it once today is past its due day, or before it starts', () => {
    expect(scheduleDays(['2026-09-09'], on({ '2026-09-09': [bar] }), '2026-09-12').map((day) => day.date)).toEqual(['2026-09-09']);
    expect(scheduleDays(['2026-09-09'], on({ '2026-09-09': [bar] }), '2026-09-09').map((day) => day.date)).toEqual(['2026-09-09']);
  });

  it('repeats only when today is inside the drawn range', () => {
    const out = scheduleDays(['2026-09-09'], on({ '2026-09-09': [bar] }), '2026-09-10', ['2026-09-01', '2026-09-09']);

    expect(out.map((day) => day.date)).toEqual(['2026-09-09']);
  });

  it('never times an item on a day it began before: a bar ending on the 1st is listed there as all-day, continuing, with no time', () => {
    const ends = chip({ taskId: 3, title: 'Ends on the 1st', start: '2026-09-28', due: '2026-10-01', time: '17:00', minutes: 30 });
    const [day] = scheduleDays(['2026-10-01'], on({ '2026-10-01': [ends] }), '2026-09-01');

    expect(day.timed).toEqual([]);
    expect(day.allDay[0]).toMatchObject({ continuing: true, start: null, end: null });
  });

  it('does not list the today repeat twice when today\'s row already holds it as continuing', () => {
    const ends = chip({ taskId: 3, title: 'Ends on the 1st', start: '2026-09-28', due: '2026-10-02' });
    const [day] = scheduleDays(['2026-10-01'], on({ '2026-10-01': [ends] }), '2026-10-01');

    expect(day.allDay).toHaveLength(1);
  });
});

describe('the item key and the opener', () => {
  it('keys a task, an event and a block by their id, anything else by its face', () => {
    expect(scheduleItemKey(chip({ taskId: 4, title: 'a' }))).toBe('t:4');
    expect(scheduleItemKey(chip({ eventId: 'e1', kind: 'gcal', title: 'a' }))).toBe('e:e1');
    expect(scheduleItemKey(chip({ blockId: '8', kind: 'time_block', title: 'a' }))).toBe('b:8');
    expect(scheduleItemKey(chip({ kind: 'ics', title: 'Busy', due: '2026-09-10', time: '09:00' }))).toBe('ics||Busy||2026-09-10|09:00');
  });

  it('opens a task, an event with an id, a block with an id — and nothing for a bare feed chip', () => {
    const handlers = { onOpenTask: vi.fn(), onOpenEvent: vi.fn(), onOpenBlock: vi.fn() };

    chipOpener(chip({ taskId: 4, title: 'a' }), handlers)?.();
    chipOpener(chip({ eventId: 'e1', kind: 'gcal', title: 'a' }), handlers)?.();
    chipOpener(chip({ blockId: '8', kind: 'time_block', title: 'a' }), handlers)?.();

    expect(handlers.onOpenTask).toHaveBeenCalledWith(4);
    expect(handlers.onOpenEvent).toHaveBeenCalledWith('e1');
    expect(handlers.onOpenBlock).toHaveBeenCalledWith('8');
    expect(chipOpener(chip({ kind: 'ics', title: 'Busy' }), handlers)).toBeUndefined();
  });
});

describe('dropTwins', () => {
  const server = (over: Partial<MineCalendarChipShape> & { title: string }) => chip({ kind: 'gcal', eventId: 'g', canEdit: false, ...over });

  it('drops a single-day timed twin whose device start is null', () => {
    const feed = [server({ title: 'Standup ', start: '2026-10-05', due: '2026-10-05', time: '09:00', minutes: 30 })];
    const device = [chip({ kind: 'ics', title: 'standup', start: null, due: '2026-10-05', time: '09:00', minutes: 30 })];

    expect(dropTwins(feed, device)).toEqual([]);
  });

  it('drops an all-day single-day twin and a multi-day all-day twin', () => {
    const feed = [
      server({ title: 'Holiday', start: '2026-10-05', due: '2026-10-05' }),
      server({ title: 'Trip', start: '2026-10-06', due: '2026-10-09' }),
    ];
    const device = [
      chip({ kind: 'ics', title: 'Holiday', due: '2026-10-05' }),
      chip({ kind: 'ics', title: 'Trip', start: '2026-10-06', due: '2026-10-09' }),
    ];

    expect(dropTwins(feed, device)).toEqual([]);
  });

  it('keeps the same title at a different time', () => {
    const feed = [server({ title: 'Standup', start: '2026-10-05', due: '2026-10-05', time: '09:00', minutes: 30 })];
    const device = [chip({ kind: 'ics', title: 'Standup', due: '2026-10-05', time: '10:00', minutes: 30 })];

    expect(dropTwins(feed, device)).toEqual(device);
  });

  it('keeps an untitled pair', () => {
    const feed = [server({ title: '', due: '2026-10-05', time: '09:00', minutes: 30 })];
    const device = [chip({ kind: 'ics', title: '', due: '2026-10-05', time: '09:00', minutes: 30 })];

    expect(dropTwins(feed, device)).toEqual(device);
  });
});

describe('feedChip', () => {
  it('reads a gcal wire chip into the drawn shape, with its event id and hidden flag', () => {
    const drawn = feedChip({ id: null, event_id: 'abc', title: 'T', type: 'gcal', due: '2026-10-05', start: null, time: null, minutes: null, color: '#123', context: 'Work', event_hidden: true });

    expect(drawn).toMatchObject({ kind: 'gcal', eventId: 'abc', eventHidden: true, context: 'Work' });
    expect(feedChip({ id: null, event_id: 'x', title: 'T', type: 'ics', due: null, start: null, time: null, minutes: null, color: null, context: null }).eventId).toBeNull();
  });
});

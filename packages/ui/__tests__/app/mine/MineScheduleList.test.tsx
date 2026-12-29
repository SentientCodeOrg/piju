/**
 * `MineScheduleList` — one month of the Agenda list. Pins what a row says
 * about WHEN (a range, the start alone, "All day", or a continuing item's
 * date range), the markers the page store anchors on, and that a tap and the
 * ⋯ reach the callbacks the host wires to the task drawer and the row menu.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineScheduleList, type MineScheduleListProps } from '../../../components/app/mine/MineScheduleList';
import { scheduleDays } from '../../../components/app/mine/calendarItems';
import type { MineCalendarChipShape } from '../../../components/app/mine/MineCalendarChip';

const icon = (glyph: string): React.ReactNode => <span data-glyph={glyph} aria-hidden />;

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

const WEEKDAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function setup(map: Record<string, MineCalendarChipShape[]>, over: Partial<MineScheduleListProps> = {}) {
  const props: MineScheduleListProps = {
    heading: 'September 2026',
    days: scheduleDays(Object.keys(map), (date) => map[date] ?? [], '2026-09-10'),
    calc: {
      dayOfMonth: (ymd) => Number(ymd.slice(8, 10)),
      isoWeekdayOf: (ymd) => ((new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7) + 1,
      weekdayShort: (iso) => WEEKDAYS[iso],
    },
    monthShort: (ymd) => MONTHS[Number(ymd.slice(5, 7))],
    clock: '24h',
    today: '2026-09-10',
    words: { allDay: 'All day', empty: 'Nothing scheduled this month.' },
    chipVocabulary: {
      rowMenu: 'More actions',
      typeMilestone: 'Milestone',
      typeApproval: 'Approval',
      googleEvent: 'Calendar',
      timeBlock: 'Time block',
      repeats: 'Repeat',
      timeBlockDone: 'Completed',
      priorityUrgent: 'Urgent',
      priorityHigh: 'High',
      priorityMedium: 'Medium',
      priorityLow: 'Low',
    },
    icon,
    onOpenTask: vi.fn(),
    onOpenEvent: vi.fn(),
    onOpenBlock: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'list',
    ...over,
  };

  render(<MineScheduleList {...props} />);

  return props;
}

const when = (row: Element): string[] =>
  Array.from(row.querySelectorAll('[data-mine-sched-when]')).map((node) => Array.from(node.querySelectorAll('[data-mine-sched-line]')).map((line) => line.textContent ?? '').join('|'));

describe('MineScheduleList', () => {
  it('draws a row per day carrying data-mine-cal-day, today marked, under the month heading', () => {
    setup({
      '2026-09-10': [chip({ taskId: 1, title: 'Ship it', due: '2026-09-10' })],
      '2026-09-14': [chip({ taskId: 2, title: 'Review', due: '2026-09-14' })],
    });

    expect(screen.getByRole('heading', { name: 'September 2026' })).toBeTruthy();
    expect(Array.from(document.querySelectorAll('[data-mine-cal-day]')).map((node) => node.getAttribute('data-mine-cal-day'))).toEqual(['2026-09-10', '2026-09-14']);
    expect(document.querySelector('[data-mine-cal-day="2026-09-10"]')?.hasAttribute('data-mine-cal-today')).toBe(true);
    expect(document.querySelector('[data-mine-cal-day="2026-09-14"]')?.hasAttribute('data-mine-cal-today')).toBe(false);
    expect(document.querySelector('[data-mine-cal-day="2026-09-10"]')?.textContent).toContain('Thu');
  });

  it('says what each row is about when: a range, the start alone, All day, a continuing item\'s dates', () => {
    setup({
      '2026-09-10': [
        chip({ taskId: 1, title: 'Timed', due: '2026-09-10', time: '09:25', minutes: 20 }),
        chip({ taskId: 2, title: 'Start only', due: '2026-09-10', time: '11:00' }),
        chip({ taskId: 3, title: 'No time', due: '2026-09-10' }),
        chip({ taskId: 4, title: 'Running', start: '2026-09-09', due: '2026-09-11' }),
      ],
    });

    expect(when(document.querySelector('[data-mine-cal-day="2026-09-10"]') as Element)).toEqual(['9 Sep|– 11 Sep', 'All day', '09:25|09:45', '11:00']);
  });

  it('renders the range on the 12-hour clock too, with +1 past midnight', () => {
    setup({ '2026-09-10': [chip({ blockId: '5', kind: 'time_block', title: 'Night', due: '2026-09-10', time: '23:30', minutes: 60 })] }, { clock: '12h' });

    expect(when(document.body)).toEqual(['11:30 PM|12:30 AM +1']);
  });

  it('prints +N for a block running N midnights', () => {
    setup({ '2026-09-10': [chip({ blockId: '6', kind: 'time_block', title: 'Long', due: '2026-09-10', time: '23:00', minutes: 1500 })] });

    expect(when(document.body)).toEqual(['23:00|00:00 +2']);
  });

  it('gives the 12-hour when column more room than the 24-hour one, fixed per clock', () => {
    const map = { '2026-09-10': [chip({ taskId: 1, title: 'A', due: '2026-09-10', time: '10:20', minutes: 15 })] };
    const width = (clock: '24h' | '12h'): number => {
      cleanup();
      setup(map, { clock });

      return parseFloat((document.querySelector('[data-mine-sched-when]') as HTMLElement).style.width);
    };

    expect(width('12h')).toBeGreaterThan(width('24h'));
  });

  it('dayShown drops a chip\'s own date but not a span\'s, and whenPx sets the time column; default output unchanged', () => {
    const map = { '2026-09-10': [
      chip({ taskId: 1, title: 'A', due: '2026-09-10', time: '10:20', minutes: 15 }),
      chip({ taskId: 2, title: 'Span', start: '2026-09-09', due: '2026-09-11' }),
      chip({ eventId: 'e1', kind: 'gcal', title: 'Office', start: '2026-09-10', due: '2026-09-10', time: '11:00' }),
    ] };
    const text = (): string => document.querySelector('[data-mine-cal-day="2026-09-10"]')?.textContent ?? '';

    setup(map);
    expect(text().match(/10\/09/g)).toHaveLength(2);
    expect(text()).toContain('11/09');
    expect(parseFloat((document.querySelector('[data-mine-sched-when]') as HTMLElement).style.width)).toBe(52);
    cleanup();

    setup(map, { dayShown: true, whenPx: 46 });
    expect(text()).not.toContain('10/09');
    expect(text()).toContain('11/09');
    expect(text()).toContain('10:20');
    expect(text()).toContain('Office');
    expect(parseFloat((document.querySelector('[data-mine-sched-when]') as HTMLElement).style.width)).toBe(46);
  });

  it('writes the all-day word once per day, on its first all-day row', () => {
    setup({ '2026-09-10': [chip({ taskId: 1, title: 'A', due: '2026-09-10' }), chip({ taskId: 2, title: 'B', due: '2026-09-10' })] });

    expect(screen.getAllByText('All day')).toHaveLength(1);
  });

  it('stacked puts the date on its own row above the items', () => {
    setup({ '2026-09-10': [chip({ taskId: 1, title: 'A', due: '2026-09-10' })] }, { stacked: true });

    const day = document.querySelector('[data-mine-cal-day="2026-09-10"]') as HTMLElement;
    expect(getComputedStyle(day).flexDirection).toBe('column');
  });

  it('draws the empty-month sentence under the heading, and an edge note', () => {
    setup({}, { noteAfter: 'Nothing for three months' });

    expect(screen.getByText('Nothing scheduled this month.')).toBeTruthy();
    expect(screen.getByText('Nothing for three months')).toBeTruthy();
  });

  it('a tap on a task opens it; the ⋯ asks for its menu with the chip', () => {
    const props = setup({ '2026-09-10': [chip({ taskId: 7, title: 'Ship it', due: '2026-09-10' })] });

    fireEvent.click(document.querySelector('[data-mine-cal-chip][data-task-id="7"]') as Element);
    expect(props.onOpenTask).toHaveBeenCalledWith(7);

    fireEvent.click(document.querySelector('[data-row-menu-for="7"]') as Element);
    expect(props.onRowMenu).toHaveBeenCalledWith(expect.objectContaining({ taskId: 7 }), '2026-09-10');
  });

  it('a tap on a meeting opens it', () => {
    const props = setup({ '2026-09-10': [chip({ eventId: 'evt-1', kind: 'gcal', title: 'Standup', due: '2026-09-10', time: '09:30', canEdit: false })] });

    fireEvent.click(document.querySelector('[data-event-id="evt-1"]') as Element);
    expect(props.onOpenEvent).toHaveBeenCalledWith('evt-1');
  });

  it('marks a done task with a check before the chip', () => {
    setup({ '2026-09-10': [chip({ taskId: 7, title: 'Done thing', due: '2026-09-10', done: true })] });

    expect(document.querySelector('[data-glyph="fas fa-check"]')).not.toBeNull();
  });
});

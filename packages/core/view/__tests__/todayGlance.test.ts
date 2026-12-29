import { describe, expect, it } from 'vitest';
import { dedupeEvents, todayGlance, timelineRows } from '../todayGlance';

const win = { start: '09:00', end: '17:00' };
const row = (time: string, minutes: number, type = 'task', title = time) => ({ type, title, time, minutes, done: false, next: false });
const at = (h: number, m = 0) => h * 60 + m;

describe('todayGlance over more than the eight drawn rows', () => {
  it('still finds next after the first eight have ended, and counts free and planned over all nine', () => {
    const rows = [...Array.from({ length: 8 }, (_, i) => row(`09:${String(i * 5).padStart(2, '0')}`, 5)), row('14:00', 60)];
    const g = todayGlance(rows, at(10), win);

    expect(g.next).toEqual({ title: '14:00', inMinutes: 240, running: false });
    expect(g.plannedMinutes).toBe(60);
    expect(g.freeMinutes).toBe(420 - 60);
  });
});

describe('todayGlance', () => {
  it('counts nothing for rows that have ended', () => {
    const g = todayGlance([row('09:00', 60), row('11:00', 60)], at(12), win);
    expect(g.next).toBeNull();
    expect(g.plannedMinutes).toBe(0);
    expect(g.freeFrom).toBe('12:00');
    expect(g.freeMinutes).toBe(300);
  });

  it('merges overlaps and keeps meetings busy but not planned', () => {
    const g = todayGlance([row('10:00', 60, 'time_block'), row('10:30', 60, 'google_event')], at(9), win);
    expect(g.freeFrom).toBe('09:00');
    expect(g.freeMinutes).toBe(60 + 330);
    expect(g.plannedMinutes).toBe(60);
    expect(g.next).toEqual({ title: '10:00', inMinutes: 60, running: false });
  });

  it('has no free time after the window ends', () => {
    const g = todayGlance([], at(18), win);
    expect(g).toMatchObject({ freeFrom: null, freeMinutes: 0, next: null });
  });

  it('reports an empty day as all free from the window start', () => {
    expect(todayGlance([], at(7), win)).toEqual({ next: null, freeFrom: '09:00', freeMinutes: 480, plannedMinutes: 0 });
  });

  it('marks a running meeting and starts free time after it', () => {
    const g = todayGlance([row('13:00', 60, 'google_event', 'Standup')], at(13, 20), win);
    expect(g.next).toEqual({ title: 'Standup', inMinutes: 0, running: true });
    expect(g.freeFrom).toBe('14:00');
    expect(g.plannedMinutes).toBe(0);
  });

  it('keeps a muted meeting busy', () => {
    const g = todayGlance([{ ...row('09:00', 60, 'google_event'), muted: true } as never], at(9), win);
    expect(g.freeFrom).toBe('10:00');
  });

  it('counts only the remaining part of a running block as planned', () => {
    expect(todayGlance([row('10:00', 60, 'time_block')], at(10, 30), win).plannedMinutes).toBe(30);
  });
});

describe('timelineRows', () => {
  it('orders, marks the first unended row next and caps at eight', () => {
    const t = timelineRows([row('11:00', 30), row('09:00', 30), ...Array.from({ length: 8 }, (_, i) => row('12:0' + i, 30))], at(10), 2);
    expect(t.rows).toHaveLength(8);
    expect(t.rows[1].next).toBe(true);
    expect(t.nowLineIndex).toBe(1);
    expect(t.overflow).toBe(4);
  });
});

describe('dedupeEvents', () => {
  it('collapses the same meeting from two feeds, but never tasks or other times', () => {
    const rows = [
      row('08:00', 30, 'ics', 'Standup'), row('08:00', 30, 'gcal', ' standup '), row('09:00', 30, 'ics', 'Standup'),
      row('08:00', 30, 'task', 'Standup'), row('08:00', 30, 'task', 'Standup'),
    ];
    expect(dedupeEvents(rows)).toHaveLength(4);
    expect(timelineRows(rows, 0).rows).toHaveLength(4);
  });
});

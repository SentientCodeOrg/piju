import { describe, expect, it } from 'vitest';
import { scheduleChanges } from '../draft';

describe('scheduleChanges', () => {
  const task = { due_date: '2026-09-21', due_time: '00:00', duration_minutes: 45, reminder_offset_minutes: 30 };
  it('preserves all untouched schedule values and unknown reminders', () => {
    expect(scheduleChanges(task, { ...task, due_date: '2026-09-22' })).toEqual({ due_date: '2026-09-22' });
    const { reminder_offset_minutes: _, ...card } = task;
    expect(scheduleChanges(card, { ...card, due_date: '2026-09-22' })).toEqual({ due_date: '2026-09-22' });
    // R2: a schedule edit never carries the reminder — Clear then OK used to delete it.
    // R3: the server refuses the key, so a draft that still carries it must not send it.
    const cleared = { ...card, reminder_offset_minutes: null };
    const moved = { ...task, reminder_offset_minutes: null, due_date: '2026-09-22' };
    expect(scheduleChanges(card, cleared)).toEqual({});
    expect(scheduleChanges(task, moved)).toEqual({ due_date: '2026-09-22' });
  });
  it('clears time with the date while preserving length and reminder', () => {
    expect(scheduleChanges(task, { ...task, due_date: null })).toEqual({ due_date: null, due_time: null });
    expect(scheduleChanges(task, { ...task, due_time: null })).toEqual({ due_time: null });
  });
  it.each(['2026-03-29', '2026-10-25'])('keeps floating midnight on Rome DST day %s', (day) => {
    expect(scheduleChanges({ due_date: null, due_time: null }, { due_date: day, due_time: '00:00' })).toEqual({ due_date: day, due_time: '00:00' });
  });
});

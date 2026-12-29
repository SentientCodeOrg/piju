import { describe, expect, it } from 'vitest';
import { taskRowLabels } from '../task-row-labels';

describe('offline task row labels', () => {
  it.each(['en', 'it', 'es'])('has every sentence in %s', (locale) => {
    const labels = taskRowLabels(locale);
    expect(labels.pending).not.toBe('task_row_pending');
    expect(labels.readOnly).not.toBe('task_row_read_only');
    expect(labels.complete).not.toBe('mark_complete');
    for (const [priority, label] of Object.entries(labels.priorities)) expect(label).not.toBe(`priority_${priority}`);
  });
  it('uses distinct Italian and Spanish sentences, and exposes a missing locale', () => {
    expect(taskRowLabels('it').pending).toBe('In attesa di sincronizzazione');
    expect(taskRowLabels('es').pending).toBe('Pendiente de sincronización');
    expect(taskRowLabels('unknown').complete).toBe('mark_complete');
    expect(taskRowLabels('unknown').priorities.high).toBe('priority_high');
  });
});

it('translates supported detail and scheduling states and interpolates counts', async () => {
  const { taskDetailLabels } = await import('../task-detail-labels');
  const { scheduleLabels } = await import('../schedule-labels');
  for (const locale of ['en', 'it', 'es']) {
    expect(taskDetailLabels(locale).completedCount(2, 3)).toContain('2');
    expect(taskDetailLabels(locale).completedCount(2, 3)).toContain('3');
    expect(scheduleLabels(locale).invalidTime).not.toBe('schedule_invalid_time');
  }
  expect(taskDetailLabels('it').completedCount(2, 3)).toBe('2 su 3 completate');
  expect(scheduleLabels('es').noReminder).not.toBe(scheduleLabels('en').noReminder);
  expect(taskDetailLabels('missing').noSubtasks).toBe('shared_no_subtasks');
});

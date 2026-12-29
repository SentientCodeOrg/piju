import { describe, expect, it } from 'vitest';

import { moveTo, quadrantOf } from '../matrix';

const TODAY = '2026-10-12';
const task = (priority: string, dueDate: string | null) => ({ priority, dueDate });

describe('quadrantOf', () => {
  it('draws the urgent line between 2 and 3 days out', () => {
    expect(quadrantOf(task('high', '2026-10-14'), TODAY)).toBe('do');
    expect(quadrantOf(task('high', '2026-10-15'), TODAY)).toBe('plan');
    expect(quadrantOf(task('low', '2026-10-14'), TODAY)).toBe('delegate');
    expect(quadrantOf(task('low', '2026-10-15'), TODAY)).toBe('drop');
  });

  it('counts overdue as urgent and priority urgent as important', () => {
    expect(quadrantOf(task('urgent', '2026-09-01'), TODAY)).toBe('do');
    expect(quadrantOf(task('medium', '2026-10-11'), TODAY)).toBe('delegate');
  });

  it('sends an undated task to plan when important and drop when not', () => {
    expect(quadrantOf(task('high', null), TODAY)).toBe('plan');
    expect(quadrantOf(task('urgent', null), TODAY)).toBe('plan');
    expect(quadrantOf(task('medium', null), TODAY)).toBe('drop');
  });

  it('takes today from the argument', () => {
    expect(quadrantOf(task('low', '2030-01-02'), '2030-01-01')).toBe('delegate');
  });
});

describe('moveTo', () => {
  it('changes nothing for the quadrant a task is already in', () => {
    expect(moveTo(task('high', '2026-10-13'), 'do', TODAY)).toEqual({});
    expect(moveTo(task('low', null), 'drop', TODAY)).toEqual({});
  });

  it('raises priority to high, leaving high and urgent alone', () => {
    expect(moveTo(task('low', '2026-10-13'), 'do', TODAY)).toEqual({ priority: 'high' });
    expect(moveTo(task('urgent', '2026-10-13'), 'do', TODAY)).toEqual({});
  });

  it('lowers an important task to medium on the way out', () => {
    expect(moveTo(task('urgent', '2026-10-13'), 'delegate', TODAY)).toEqual({ priority: 'medium' });
  });

  it('sets the due date to today going into urgent, from undated or far out', () => {
    expect(moveTo(task('medium', null), 'delegate', TODAY)).toEqual({ dueDate: TODAY });
    expect(moveTo(task('high', '2026-12-01'), 'do', TODAY)).toEqual({ dueDate: TODAY });
  });

  it('sets the due date to today + 3 going out of urgent, overdue included', () => {
    expect(moveTo(task('high', '2026-10-13'), 'plan', TODAY)).toEqual({ dueDate: '2026-10-15' });
    expect(moveTo(task('low', '2026-09-01'), 'drop', TODAY)).toEqual({ dueDate: '2026-10-15' });
  });

  it('never clears a date and never writes one for a move that needs none', () => {
    expect(moveTo(task('high', null), 'drop', TODAY)).toEqual({ priority: 'medium' });
    expect(moveTo(task('high', '2026-12-01'), 'plan', TODAY)).toEqual({});
    for (const from of [task('low', null), task('high', '2026-10-13'), task('low', '2026-12-01')]) {
      for (const to of ['do', 'plan', 'delegate', 'drop'] as const) {
        expect(Object.keys(moveTo(from, to, TODAY)).every((key) => key === 'priority' || key === 'dueDate')).toBe(true);
      }
    }
  });

  it('crosses both axes at once', () => {
    expect(moveTo(task('low', null), 'do', TODAY)).toEqual({ priority: 'high', dueDate: TODAY });
    expect(moveTo(task('urgent', '2026-10-12'), 'drop', TODAY)).toEqual({ priority: 'medium', dueDate: '2026-10-15' });
  });
});

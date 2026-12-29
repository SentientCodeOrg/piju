/**
 * `ReminderCell` and `ReminderPanel` alone — R2 of
 * dev-docs/2026-09-25-multiple-task-reminders.md. The drawer's own wiring is
 * `TaskDetailView.test.tsx`'s "the Reminders cell".
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MAX_REMINDERS, ReminderCell, ReminderPanel, type ReminderSpec } from '@piju/ui/components/app/schedule/ReminderCell';
import { fakeCalc } from '../../../../../resources/js/ui/app/schedule/__tests__/calc';

const NOW = new Date(2026, 8, 7, 10, 0).getTime();
const LABELS = { heading: 'Reminders', add: 'Add', remove: 'Remove', past: 'Gone by' };

function cell(reminders: ReminderSpec[], over: Partial<React.ComponentProps<typeof ReminderCell>> = {}) {
  const onChange = vi.fn();

  render(
    <ReminderCell
      reminders={reminders}
      offsetName={(offset) => `o${offset}`}
      dated
      past={() => false}
      onChange={onChange}
      calc={fakeCalc()}
      open={false}
      onToggle={vi.fn()}
      labels={LABELS}
      glyphs={{ add: '+', remove: '✕' }}
      now={NOW}
      {...over}
    />
  );

  return onChange;
}

function panel(reminders: ReminderSpec[], over: Partial<React.ComponentProps<typeof ReminderPanel>> = {}) {
  const onChange = vi.fn();
  const onDone = vi.fn();

  render(
    <ReminderPanel
      reminders={reminders}
      offsets={[0, 30, 1440]}
      offsetName={(offset) => `o${offset}`}
      dated
      past={() => false}
      onChange={onChange}
      onDone={onDone}
      calc={fakeCalc()}
      today="2026-09-07"
      labels={{
        atTime: 'At a time', needsDue: 'Needs a date', back: 'Back', past: 'Gone by',
        time: 'Time', noTime: 'No time', notUnderstood: 'Not a time', previousMonth: 'Prev', thisMonth: 'This', nextMonth: 'Next',
      }}
      glyphs={{ tick: '✓', previousMonth: '<', thisMonth: '·', nextMonth: '>' }}
      now={NOW}
      {...over}
    />
  );

  return { onChange, onDone };
}

describe('ReminderCell', () => {
  it('stops offering "+" at the cap', () => {
    cell([0, 5, 30, 60, 1440].map((offset) => ({ offset })));
    expect(MAX_REMINDERS).toBe(5);
    expect(screen.queryByTestId('reminder-cell-add')).toBeNull();
  });

  it('removes the last one as an empty set, the server\'s "none"', () => {
    const onChange = cell([{ offset: 30 }]);

    fireEvent.click(screen.getByTestId('reminder-cell-remove-0'));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('mutes an exact time already gone by and says so, and leaves a coming one alone', () => {
    cell([{ at: new Date(NOW - 60_000).toISOString() }, { at: new Date(NOW + 60_000).toISOString() }]);

    expect(screen.getByTestId('reminder-cell-chip-0-label').querySelector('[title]')?.getAttribute('title')).toBe('Gone by');
    expect(screen.getByTestId('reminder-cell-chip-1-label').querySelector('[title]')).toBeNull();
  });

  // R2 review HIGH-2: a react-native-web View does not shrink, so five chips
  // ran 693px wide in a 260px column. The cell must be allowed to shrink and wrap.
  it('may shrink and wrap inside its column', () => {
    cell([0, 5, 30, 60].map((offset) => ({ offset })));
    const style = getComputedStyle(screen.getByTestId('reminder-cell'));

    expect(style.flexWrap).toBe('wrap');
    expect(style.flexShrink).toBe('1');
    expect(style.maxWidth).toBe('100%');
    expect(style.minWidth).toBe('0px');
  });
});

describe('ReminderPanel', () => {
  it('takes a ticked offset off again, and adds an unticked one', () => {
    const { onChange, onDone } = panel([{ offset: 30 }]);

    expect(screen.getByTestId('reminder-panel-offset-30').getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByTestId('reminder-panel-offset-30'));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(onDone).toHaveBeenCalled();
  });

  it('greys an offset whose moment has gone, and every offset on an undated task', () => {
    panel([], { past: (offset) => offset === 1440 });
    expect(screen.getByTestId('reminder-panel-offset-1440').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('reminder-panel-offset-30').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('hides the times already gone by today, refuses a typed one, and takes one still to come', () => {
    const { onChange } = panel([]);

    fireEvent.click(screen.getByTestId('reminder-panel-exact'));
    fireEvent.click(screen.getByTestId('reminder-panel-calendar-day-2026-09-07'));
    expect(screen.queryByTestId('reminder-panel-times-option-09:30')).toBeNull();
    const typed = screen.getByTestId('reminder-panel-times-typed');
    fireEvent.change(typed, { target: { value: '09:30' } });
    fireEvent.keyDown(typed, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('reminder-panel-refused').textContent).toBe('Gone by');

    fireEvent.click(screen.getByTestId('reminder-panel-times-option-10:30'));
    expect(onChange).toHaveBeenCalledWith([{ at: new Date(2026, 8, 7, 10, 30).toISOString() }]);
  });

  it('takes a typed time off the half-hour grid', () => {
    const { onChange } = panel([]);

    fireEvent.click(screen.getByTestId('reminder-panel-exact'));
    fireEvent.click(screen.getByTestId('reminder-panel-calendar-day-2026-09-08'));
    const typed = screen.getByTestId('reminder-panel-times-typed');
    fireEvent.change(typed, { target: { value: '19:15' } });
    expect(screen.queryByTestId('reminder-panel-times-nothing')).toBeNull();
    fireEvent.keyDown(typed, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith([{ at: new Date(2026, 8, 8, 19, 15).toISOString() }]);
  });

  it('goes back a step at a time: from the times to the calendar, then to the offsets', () => {
    panel([]);

    fireEvent.click(screen.getByTestId('reminder-panel-exact'));
    fireEvent.click(screen.getByTestId('reminder-panel-calendar-day-2026-09-08'));
    expect(screen.getByTestId('reminder-panel-times')).toBeTruthy();

    fireEvent.click(screen.getByTestId('reminder-panel-back'));
    expect(screen.getByTestId('reminder-panel-calendar')).toBeTruthy();

    fireEvent.click(screen.getByTestId('reminder-panel-back'));
    expect(screen.getByTestId('reminder-panel-offset-30')).toBeTruthy();
  });

  it('adds no exact time twice', () => {
    const at = new Date(2026, 8, 8, 9, 30).toISOString();
    const { onChange } = panel([{ at }]);

    fireEvent.click(screen.getByTestId('reminder-panel-exact'));
    fireEvent.click(screen.getByTestId('reminder-panel-calendar-day-2026-09-08'));
    fireEvent.click(screen.getByTestId('reminder-panel-times-option-09:30'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

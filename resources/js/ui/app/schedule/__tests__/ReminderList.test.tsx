/**
 * `ReminderList` — seven offsets, a way to have none, and the rule that a
 * moment which has already gone by is not offered.
 *
 * §16.11h is the census item, and its ⚠️ is the half worth proving: a reminder
 * in the past saves cleanly, draws a bell beside the task and then does
 * nothing, because the scan only looks forward. So the row is DISABLED as well
 * as greyed — one property carrying both halves of the refusal, which is what
 * the vanilla's `button.disabled = true` does under a delegated click handler.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ReminderList, ScheduleOption, type ReminderListProps } from '@piju/ui/components/app/schedule/ReminderList';

const NAMES: Record<string, string> = {
  none: 'None',
  '0': 'When it is due',
  '5': '5 minutes before',
  '30': '30 minutes before',
  '60': 'An hour before',
  '1440': 'A day before',
  '2880': 'Two days before',
  '10080': 'A week before',
};

function props(over: Partial<ReminderListProps> = {}): ReminderListProps {
  return {
    offsets: [0, 5, 30, 60, 1440, 2880, 10080],
    chosen: null,
    nameFor: (offset) => NAMES[offset === null ? 'none' : String(offset)] ?? String(offset),
    past: () => false,
    tick: '✓',
    onPick: vi.fn(),
    ...over,
  };
}

function rows(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll('[role="button"]'));
}

describe('ReminderList', () => {
  it('draws the seven offsets it was given, and a way to have none, in that order', () => {
    const { container } = render(<ReminderList {...props()} />);

    expect(rows(container).map((row) => row.getAttribute('aria-label'))).toEqual([
      'None',
      'When it is due',
      '5 minutes before',
      '30 minutes before',
      'An hour before',
      'A day before',
      'Two days before',
      'A week before',
    ]);
  });

  it('never invents a name for an offset nobody has a word for', () => {
    render(<ReminderList {...props({ offsets: [0, 4321] })} />);

    expect(screen.getByTestId('schedule-reminders-option-4321').getAttribute('aria-label')).toBe('4321');
  });

  it('greys and disables a moment that has already gone by', () => {
    render(<ReminderList {...props({ past: (offset) => offset >= 1440 })} />);

    const day = screen.getByTestId('schedule-reminders-option-1440');

    expect(day.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('schedule-reminders-option-30').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('does not offer a past row to a press', () => {
    const onPick = vi.fn();

    render(<ReminderList {...props({ past: () => true, onPick })} />);

    fireEvent.click(screen.getByTestId('schedule-reminders-option-60'));

    expect(onPick).not.toHaveBeenCalled();
  });

  it('never greys None, which has no moment to be late for', () => {
    render(<ReminderList {...props({ past: () => true })} />);

    expect(screen.getByTestId('schedule-reminders-option-none').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('reports zero as the real offset it is, and none as null', () => {
    const onPick = vi.fn();

    render(<ReminderList {...props({ onPick })} />);

    fireEvent.click(screen.getByTestId('schedule-reminders-option-0'));
    expect(onPick).toHaveBeenCalledWith(0);

    fireEvent.click(screen.getByTestId('schedule-reminders-option-none'));
    expect(onPick).toHaveBeenCalledWith(null);
  });

  it('keeps the tick on a chosen row even when that row is the one that has gone by', () => {
    render(<ReminderList {...props({ chosen: 1440, past: () => true })} />);

    const row = screen.getByTestId('schedule-reminders-option-1440');

    expect(row.getAttribute('aria-checked')).toBe('true');
    expect(row.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('ScheduleOption', () => {
  it('keeps the tick column whether or not it is lit, so rows do not move when picked', () => {
    const { container, rerender } = render(
      <ScheduleOption label="09:30" on={false} tick="✓" onPress={vi.fn()} testID="row" />
    );

    const width = (container.querySelector('[data-testid="row"] > *') as HTMLElement).style.width;

    rerender(<ScheduleOption label="09:30" on tick="✓" onPress={vi.fn()} testID="row" />);

    expect((container.querySelector('[data-testid="row"] > *') as HTMLElement).style.width).toBe(width);
    expect(screen.getByTestId('row').getAttribute('aria-checked')).toBe('true');
  });
});

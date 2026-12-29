/**
 * The two numbers one admin is measured against, and the switch/select pair
 * that decide how hard the target presses on them — props and callbacks in,
 * no transport, no translator.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { GoalsView, HIGHLIGHTS, type GoalsFormValues, type GoalsLabels, type GoalsViewProps } from '../../components/settings/GoalsView';
import type { SelectOption } from '../../components/settings/Select';

const VALUES: GoalsFormValues = {
  daily_goal: '5',
  weekly_goal: '25',
  goals_off: false,
  grace_days: '0',
};

const LABELS: GoalsLabels = {
  todayLabel: 'Today so far',
  weekLabel: 'This week so far',
  numbersHeading: 'Goals',
  dailyLabel: 'Tasks a day',
  dailyHint: 'Up to 100.',
  weeklyLabel: 'Tasks a week',
  weeklyHint: 'Up to 500.',
  measureHeading: 'How this is measured',
  offLabel: 'Do not measure me',
  offHint: 'The numbers stay. Your history stays too.',
  graceLabel: 'Blank days a week',
  graceHint: 'How many days a streak may forgive.',
  note: 'Nobody has chosen these yet — the instance default is 5 a day, 25 a week.',
  save: 'Save',
  resetButton: 'Put back the default',
};

const GRACE_OPTIONS: SelectOption[] = [
  { value: '0', label: 'None' },
  { value: '1', label: '1 day' },
];

function defaultProps(): GoalsViewProps {
  return {
    today: '3',
    week: '11',
    chosen: false,
    graceOptions: GRACE_OPTIONS,
    labels: LABELS,
    values: VALUES,
    errors: {},
    onChange: vi.fn(),
    onSave: vi.fn(),
    onReset: vi.fn(),
  };
}

function draw(over: Partial<GoalsViewProps> = {}) {
  return render(<GoalsView {...defaultProps()} {...over} />);
}

describe('the two numbers', () => {
  it('reaches onChange with the typed daily and weekly goals', () => {
    const onChange = vi.fn();

    draw({ onChange });

    fireEvent.change(screen.getByTestId('tasks-goal-daily'), { target: { value: '9' } });
    expect(onChange).toHaveBeenCalledWith('daily_goal', '9');

    fireEvent.change(screen.getByTestId('tasks-goal-weekly'), { target: { value: '40' } });
    expect(onChange).toHaveBeenCalledWith('weekly_goal', '40');
  });

  it('draws the validation error handed back after a failed save', () => {
    draw({ errors: { daily_goal: 'Pick a number between 1 and 100.' } });

    expect(screen.getByText('Pick a number between 1 and 100.')).toBeTruthy();
  });

  it('shows what has been finished so far', () => {
    draw({ today: '3', week: '11' });

    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('11')).toBeTruthy();
  });
});

describe('the off switch', () => {
  it('stays on screen and live even when off, keeping the numbers postable', () => {
    draw({ values: { ...VALUES, goals_off: true } });

    expect((screen.getByTestId('tasks-goal-daily') as HTMLInputElement).value).toBe('5');
  });

  it('reaches onChange with the flipped value', () => {
    const onChange = vi.fn();

    draw({ onChange });
    // ⚠️ BY ROLE, NOT BY TESTID — `Switch`'s `testID` lands on the wrapping
    // `View` (`other` in react-native-web's own `Switch`), not on the native
    // `<input type="checkbox" role="switch">` that actually receives the
    // click; `Toggle.test.tsx` queries the same way for the same reason.
    fireEvent.click(screen.getByRole('switch'));

    expect(onChange).toHaveBeenCalledWith('goals_off', true);
  });
});

describe('the grace select', () => {
  it('reaches onChange with the picked allowance', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByTestId('tasks-goal-grace-control'));
    fireEvent.click(screen.getByTestId('tasks-goal-grace-option-1'));

    expect(onChange).toHaveBeenCalledWith('grace_days', '1');
  });
});

describe('the way back', () => {
  it('is not offered when nobody has chosen', () => {
    draw({ chosen: false });

    expect(screen.queryByTestId('tasks-goals-reset')).toBeNull();
  });

  it('is offered, and calls onReset, once something has been chosen', () => {
    const onReset = vi.fn();

    draw({ chosen: true, onReset });
    fireEvent.click(screen.getByTestId('tasks-goals-reset'));

    expect(onReset).toHaveBeenCalled();
  });
});

describe('save', () => {
  it('calls onSave', () => {
    const onSave = vi.fn();

    draw({ onSave });
    fireEvent.click(screen.getByTestId('tasks-goals-save'));

    expect(onSave).toHaveBeenCalled();
  });
});

describe('HIGHLIGHTS', () => {
  it('names the four anchors TasksSettingsIndex indexes for this tab', () => {
    expect(HIGHLIGHTS).toEqual(['goals-numbers', 'goals-measure', 'tasks-goal-grace', 'tasks-goal-off']);
  });

  it('tones the matching block and none other', () => {
    draw({ highlight: 'tasks-goal-off' });

    expect(screen.getByTestId('highlight-tasks-goal-off')).toBeTruthy();
    expect(screen.queryByTestId('highlight-tasks-goal-grace')).toBeNull();
    expect(screen.queryByTestId('highlight-goals-numbers')).toBeNull();
  });
});

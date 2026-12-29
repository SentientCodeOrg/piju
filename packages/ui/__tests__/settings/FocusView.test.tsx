/**
 * The focus timer's own run length, break length and the switch that decides
 * whether a completed run is logged as time worked — props and callbacks in,
 * no transport, no translator.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FocusView, HIGHLIGHTS, type FocusFormValues, type FocusLabels, type FocusViewProps } from '../../components/settings/FocusView';

const VALUES: FocusFormValues = {
  focus_minutes: '25',
  break_minutes: '5',
  log_time: false,
};

const LABELS: FocusLabels = {
  runHeading: 'How long a run is',
  focusLabel: 'Minutes per run',
  focusHint: 'Between 5 and 90.',
  breakLabel: 'Minutes of rest',
  breakHint: 'Up to 60. Zero means no break.',
  logHeading: 'What a finished run writes down',
  logLabel: 'Log finished runs as time worked',
  logHint: 'These hours land in the table the workspace reports from.',
  note: 'Nobody has chosen these yet — the instance default is 25 minutes.',
  save: 'Save',
  resetButton: 'Put back the default',
};

function defaultProps(): FocusViewProps {
  return {
    chosen: false,
    labels: LABELS,
    values: VALUES,
    errors: {},
    onChange: vi.fn(),
    onSave: vi.fn(),
    onReset: vi.fn(),
  };
}

function draw(over: Partial<FocusViewProps> = {}) {
  return render(<FocusView {...defaultProps()} {...over} />);
}

describe('the run and the break', () => {
  it('reaches onChange with the typed minutes', () => {
    const onChange = vi.fn();

    draw({ onChange });

    fireEvent.change(screen.getByTestId('tasks-focus-minutes'), { target: { value: '15' } });
    expect(onChange).toHaveBeenCalledWith('focus_minutes', '15');

    fireEvent.change(screen.getByTestId('tasks-focus-break'), { target: { value: '10' } });
    expect(onChange).toHaveBeenCalledWith('break_minutes', '10');
  });

  it('draws the validation error handed back after a failed save', () => {
    draw({ errors: { focus_minutes: 'Pick a number between 5 and 90.' } });

    expect(screen.getByText('Pick a number between 5 and 90.')).toBeTruthy();
  });
});

describe('the log-time switch', () => {
  it('is off by default', () => {
    draw();

    // ⚠️ BY ROLE, NOT BY TESTID — `Switch`'s `testID` lands on the wrapping
    // `View` (`other` in react-native-web's own `Switch`), not on the native
    // `<input type="checkbox" role="switch">` itself; `Toggle.test.tsx`
    // queries the same way for the same reason.
    expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(false);
  });

  it('reaches onChange with the flipped value, and carries the timesheet warning as its hint', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByRole('switch'));

    expect(onChange).toHaveBeenCalledWith('log_time', true);
    expect(screen.getByText(LABELS.logHint)).toBeTruthy();
  });
});

describe('the way back', () => {
  it('is not offered when nobody has chosen', () => {
    draw({ chosen: false });

    expect(screen.queryByTestId('tasks-focus-reset')).toBeNull();
  });

  it('is offered, and calls onReset, once something has been chosen', () => {
    const onReset = vi.fn();

    draw({ chosen: true, onReset });
    fireEvent.click(screen.getByTestId('tasks-focus-reset'));

    expect(onReset).toHaveBeenCalled();
  });
});

describe('save', () => {
  it('calls onSave', () => {
    const onSave = vi.fn();

    draw({ onSave });
    fireEvent.click(screen.getByTestId('tasks-focus-save'));

    expect(onSave).toHaveBeenCalled();
  });
});

describe('HIGHLIGHTS', () => {
  it('names the two anchors TasksSettingsIndex indexes for this tab', () => {
    expect(HIGHLIGHTS).toEqual(['focus-run', 'focus-log']);
  });

  it('tones the matching block and none other', () => {
    draw({ highlight: 'focus-log' });

    expect(screen.getByTestId('highlight-focus-log')).toBeTruthy();
    expect(screen.queryByTestId('highlight-focus-run')).toBeNull();
  });
});

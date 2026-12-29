/**
 * What a new task starts out as — day, priority, length — plus the working
 * window that shares this tab's row: props and callbacks in, no transport,
 * no translator.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  NewTasksView,
  HIGHLIGHTS,
  type NewTasksFormValues,
  type NewTasksLabels,
  type NewTasksViewProps,
} from '../../components/settings/NewTasksView';
import type { ChoiceOption } from '@piju/ui/components/system/Choice';
import type { SelectOption } from '../../components/settings/Select';

const VALUES: NewTasksFormValues = {
  default_due: '',
  default_priority: '',
  default_duration: '',
  work_starts_hour: '',
  work_ends_hour: '',
};

const LABELS: NewTasksLabels = {
  dueHeading: 'When a new task starts',
  dueHint: 'Typed into the sentence, never applied on the wire.',
  priorityHeading: 'Priority',
  priorityHint: 'Also typed into the sentence.',
  durationHeading: 'How long, when it is given a time',
  durationHint: 'Only spent when a time is picked.',
  hoursHeading: 'Working hours',
  hoursStartLabel: 'Day starts',
  hoursEndLabel: 'Day ends',
  hoursHint: 'The product default is 08:00 to 20:00.',
  save: 'Save',
  resetButton: 'Put back the default',
};

const DUE_OPTIONS: ChoiceOption[] = [
  { value: '', label: 'None' },
  { value: 'today', label: 'Today' },
  { value: 'tomorrow', label: 'Tomorrow' },
];

const PRIORITY_OPTIONS: ChoiceOption[] = [
  { value: '', label: 'None' },
  { value: 'urgent', label: 'Urgent' },
];

const DURATION_OPTIONS: ChoiceOption[] = [
  { value: '', label: 'No length' },
  { value: '15', label: '15 minutes' },
];

const START_HOUR_OPTIONS: SelectOption[] = [
  { value: '', label: 'None' },
  { value: '9', label: '09:00' },
];

const END_HOUR_OPTIONS: SelectOption[] = [
  { value: '', label: 'None' },
  { value: '17', label: '17:00' },
];

function defaultProps(): NewTasksViewProps {
  return {
    chosen: false,
    dueOptions: DUE_OPTIONS,
    priorityOptions: PRIORITY_OPTIONS,
    durationOptions: DURATION_OPTIONS,
    startHourOptions: START_HOUR_OPTIONS,
    endHourOptions: END_HOUR_OPTIONS,
    labels: LABELS,
    values: VALUES,
    errors: {},
    onChange: vi.fn(),
    onSave: vi.fn(),
    onReset: vi.fn(),
  };
}

function draw(over: Partial<NewTasksViewProps> = {}) {
  return render(<NewTasksView {...defaultProps()} {...over} />);
}

describe('the three choice groups', () => {
  it('reaches onChange with the picked day', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByTestId('tasks-new-task-due-today'));

    expect(onChange).toHaveBeenCalledWith('default_due', 'today');
  });

  it('reaches onChange with the picked priority', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByTestId('tasks-new-task-priority-urgent'));

    expect(onChange).toHaveBeenCalledWith('default_priority', 'urgent');
  });

  it('reaches onChange with the picked length', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByTestId('tasks-new-task-duration-15'));

    expect(onChange).toHaveBeenCalledWith('default_duration', '15');
  });

  it('draws a validation error under the choice group it belongs to, since Choice has no error slot of its own', () => {
    draw({ errors: { default_due: 'Pick one of the two days.' } });

    expect(screen.getByTestId('tasks-new-task-due-error')).toBeTruthy();
    expect(screen.getByText('Pick one of the two days.')).toBeTruthy();
  });
});

describe('the working window', () => {
  it('reaches onChange with the picked start and end hour', () => {
    const onChange = vi.fn();

    draw({ onChange });

    fireEvent.click(screen.getByTestId('tasks-new-task-hours-start-control'));
    fireEvent.click(screen.getByTestId('tasks-new-task-hours-start-option-9'));
    expect(onChange).toHaveBeenCalledWith('work_starts_hour', '9');

    fireEvent.click(screen.getByTestId('tasks-new-task-hours-end-control'));
    fireEvent.click(screen.getByTestId('tasks-new-task-hours-end-option-17'));
    expect(onChange).toHaveBeenCalledWith('work_ends_hour', '17');
  });

  it('draws the pairing/ordering error on the end select', () => {
    draw({ errors: { work_ends_hour: 'A day has to end after it starts.' } });

    expect(screen.getByText('A day has to end after it starts.')).toBeTruthy();
  });
});

describe('the way back', () => {
  it('is not offered when nobody has chosen', () => {
    draw({ chosen: false });

    expect(screen.queryByTestId('tasks-new-tasks-reset')).toBeNull();
  });

  it('is offered, and calls onReset, once something has been chosen', () => {
    const onReset = vi.fn();

    draw({ chosen: true, onReset });
    fireEvent.click(screen.getByTestId('tasks-new-tasks-reset'));

    expect(onReset).toHaveBeenCalled();
  });
});

describe('save', () => {
  it('calls onSave', () => {
    const onSave = vi.fn();

    draw({ onSave });
    fireEvent.click(screen.getByTestId('tasks-new-tasks-save'));

    expect(onSave).toHaveBeenCalled();
  });
});

describe('HIGHLIGHTS', () => {
  it('names the four anchors TasksSettingsIndex indexes for this tab', () => {
    expect(HIGHLIGHTS).toEqual(['new-task-due', 'new-task-priority', 'new-task-duration', 'new-task-hours']);
  });

  it('tones the matching block and none other', () => {
    draw({ highlight: 'new-task-hours' });

    expect(screen.getByTestId('highlight-new-task-hours')).toBeTruthy();
    expect(screen.queryByTestId('highlight-new-task-due')).toBeNull();
  });
});

/**
 * The New tasks tab's container: `fetch` is stubbed per test, the way
 * `useSettingsForm.test.ts` stubs it, because this is the one thing under
 * test that talks to the network at all.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAllDrafts } from '../../drafts';
import NewTasksTab from '../NewTasks';

function jsonResponse(body: unknown, init: { status?: number; statusText?: string } = {}) {
  return {
    status: init.status ?? 200,
    statusText: init.statusText ?? 'OK',
    json: () => Promise.resolve(body),
  };
}

const PROPS = {
  chosen: false,
  dueOptions: [
    { value: '', label: 'None' },
    { value: 'today', label: 'Today' },
    { value: 'tomorrow', label: 'Tomorrow' },
  ],
  priorityOptions: [
    { value: '', label: 'None' },
    { value: 'urgent', label: 'Urgent' },
  ],
  durationOptions: [
    { value: '', label: 'No length' },
    { value: '15', label: '15 minutes' },
  ],
  startHourOptions: [
    { value: '', label: 'None' },
    { value: '9', label: '09:00' },
  ],
  endHourOptions: [
    { value: '', label: 'None' },
    { value: '17', label: '17:00' },
  ],
  labels: {
    dueHeading: 'When a new task starts',
    dueHint: 'Typed into the sentence.',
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
  },
  values: {
    default_due: '',
    default_priority: '',
    default_duration: '',
    work_starts_hour: '',
    work_ends_hour: '',
  },
};

beforeEach(() => {
  clearAllDrafts();
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('saving', () => {
  it('posts a picked day, priority, length and working window to /account/new-tasks', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.' }));
    vi.stubGlobal('fetch', fetchMock);

    const onAnswer = vi.fn();

    render(<NewTasksTab props={PROPS} onAnswer={onAnswer} />);

    fireEvent.click(screen.getByTestId('tasks-new-task-due-today'));
    fireEvent.click(screen.getByTestId('tasks-new-task-priority-urgent'));
    fireEvent.click(screen.getByTestId('tasks-new-task-duration-15'));

    fireEvent.click(screen.getByTestId('tasks-new-task-hours-start-control'));
    fireEvent.click(screen.getByTestId('tasks-new-task-hours-start-option-9'));
    fireEvent.click(screen.getByTestId('tasks-new-task-hours-end-control'));
    fireEvent.click(screen.getByTestId('tasks-new-task-hours-end-option-17'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-new-tasks-save'));
    });

    const [url, init] = fetchMock.mock.calls[0];
    const body = init.body as FormData;

    expect(url).toBe('/account/new-tasks');
    expect(body.get('default_due')).toBe('today');
    expect(body.get('default_priority')).toBe('urgent');
    expect(body.get('default_duration')).toBe('15');
    expect(body.get('work_starts_hour')).toBe('9');
    expect(body.get('work_ends_hour')).toBe('17');
    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
  });

  it('offers the reset button once the first save lands, with no reload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null }));
    vi.stubGlobal('fetch', fetchMock);

    render(<NewTasksTab props={PROPS} onAnswer={vi.fn()} />);

    expect(screen.queryByTestId('tasks-new-tasks-reset')).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-new-tasks-save'));
    });

    expect(screen.getByTestId('tasks-new-tasks-reset')).toBeTruthy();
  });

  it('draws the working-window ordering error from a 422 refusal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: 'validation_failed',
          message: 'A day has to end after it starts.',
          errors: { work_ends_hour: ['A day has to end after it starts.'] },
        },
        { status: 422, statusText: 'Unprocessable Entity' }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<NewTasksTab props={PROPS} onAnswer={vi.fn()} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-new-tasks-save'));
    });

    expect(screen.getByText('A day has to end after it starts.')).toBeTruthy();
  });
});

describe('resetting', () => {
  it('posts to /account/new-tasks/reset, on its own tab key, and hides the reset button once it lands', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Put back on the default.' }));
    vi.stubGlobal('fetch', fetchMock);

    const onAnswer = vi.fn();

    render(<NewTasksTab props={{ ...PROPS, chosen: true }} onAnswer={onAnswer} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-new-tasks-reset'));
    });

    expect(fetchMock.mock.calls[0][0]).toBe('/account/new-tasks/reset');
    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
    expect(screen.queryByTestId('tasks-new-tasks-reset')).toBeNull();
  });
});

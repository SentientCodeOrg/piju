/**
 * The Goals tab's container: `fetch` is stubbed per test, the way
 * `useSettingsForm.test.ts` stubs it, because this is the one thing under
 * test that talks to the network at all.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAllDrafts } from '../../drafts';
import GoalsTab from '../Goals';

function jsonResponse(body: unknown, init: { status?: number; statusText?: string } = {}) {
  return {
    status: init.status ?? 200,
    statusText: init.statusText ?? 'OK',
    json: () => Promise.resolve(body),
  };
}

const PROPS = {
  today: '3',
  week: '11',
  chosen: false,
  graceOptions: [
    { value: '0', label: 'None' },
    { value: '1', label: '1 day' },
  ],
  labels: {
    todayLabel: 'Today so far',
    weekLabel: 'This week so far',
    numbersHeading: 'Goals',
    dailyLabel: 'Tasks a day',
    dailyHint: 'Up to 100.',
    weeklyLabel: 'Tasks a week',
    weeklyHint: 'Up to 500.',
    measureHeading: 'How this is measured',
    offLabel: 'Do not measure me',
    offHint: 'The numbers stay.',
    graceLabel: 'Blank days a week',
    graceHint: 'How many days a streak may forgive.',
    note: 'Nobody has chosen these yet.',
    save: 'Save',
    resetButton: 'Put back the default',
  },
  values: {
    daily_goal: '5',
    weekly_goal: '25',
    goals_off: false,
    grace_days: '0',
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
  it('posts the typed values to /account/goals and forwards the answer', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.', status: 'success' }));
    vi.stubGlobal('fetch', fetchMock);

    const onAnswer = vi.fn();

    render(<GoalsTab props={PROPS} onAnswer={onAnswer} />);

    fireEvent.change(screen.getByTestId('tasks-goal-daily'), { target: { value: '9' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-goals-save'));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];

    expect(url).toBe('/account/goals');
    expect((init.body as FormData).get('daily_goal')).toBe('9');
    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ ok: true, message: 'Saved.' }));
  });

  it('offers the reset button once the first save lands, with no reload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null }));
    vi.stubGlobal('fetch', fetchMock);

    render(<GoalsTab props={PROPS} onAnswer={vi.fn()} />);

    expect(screen.queryByTestId('tasks-goals-reset')).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-goals-save'));
    });

    expect(screen.getByTestId('tasks-goals-reset')).toBeTruthy();
  });

  it('draws the field error from a 422 refusal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: 'validation_failed',
          message: 'Pick a number between 1 and 100.',
          errors: { daily_goal: ['Pick a number between 1 and 100.'] },
        },
        { status: 422, statusText: 'Unprocessable Entity' }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<GoalsTab props={PROPS} onAnswer={vi.fn()} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-goals-save'));
    });

    expect(screen.getByText('Pick a number between 1 and 100.')).toBeTruthy();
  });
});

describe('resetting', () => {
  it('posts to /account/goals/reset, on its own tab key, and hides the reset button once it lands', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Put back on the default.' }));
    vi.stubGlobal('fetch', fetchMock);

    const onAnswer = vi.fn();

    render(<GoalsTab props={{ ...PROPS, chosen: true }} onAnswer={onAnswer} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-goals-reset'));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/account/goals/reset');
    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
    expect(screen.queryByTestId('tasks-goals-reset')).toBeNull();
  });
});

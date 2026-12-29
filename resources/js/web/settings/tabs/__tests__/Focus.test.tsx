/**
 * The Focus tab's container: `fetch` is stubbed per test, the way
 * `useSettingsForm.test.ts` stubs it, because this is the one thing under
 * test that talks to the network at all.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAllDrafts } from '../../drafts';
import FocusTab from '../Focus';

function jsonResponse(body: unknown, init: { status?: number; statusText?: string } = {}) {
  return {
    status: init.status ?? 200,
    statusText: init.statusText ?? 'OK',
    json: () => Promise.resolve(body),
  };
}

const PROPS = {
  chosen: false,
  labels: {
    runHeading: 'How long a run is',
    focusLabel: 'Minutes per run',
    focusHint: 'Between 5 and 90.',
    breakLabel: 'Minutes of rest',
    breakHint: 'Up to 60.',
    logHeading: 'What a finished run writes down',
    logLabel: 'Log finished runs as time worked',
    logHint: 'These hours land in the workspace report.',
    note: 'Nobody has chosen these yet.',
    save: 'Save',
    resetButton: 'Put back the default',
  },
  values: {
    focus_minutes: '25',
    break_minutes: '5',
    log_time: false,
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
  it('posts the typed values and log_time to /account/focus, whole-payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.' }));
    vi.stubGlobal('fetch', fetchMock);

    const onAnswer = vi.fn();

    render(<FocusTab props={PROPS} onAnswer={onAnswer} />);

    // ⚠️ BY ROLE, NOT BY TESTID — see `FocusView.test.tsx`'s own note: the
    // switch's `testID` lands on its wrapping `View`, not on the native
    // `<input role="switch">` that actually receives the click.
    fireEvent.click(screen.getByRole('switch'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-focus-save'));
    });

    const [url, init] = fetchMock.mock.calls[0];

    expect(url).toBe('/account/focus');
    expect((init.body as FormData).get('log_time')).toBe('1');
    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
  });

  it('offers the reset button once the first save lands, with no reload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null }));
    vi.stubGlobal('fetch', fetchMock);

    render(<FocusTab props={PROPS} onAnswer={vi.fn()} />);

    expect(screen.queryByTestId('tasks-focus-reset')).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-focus-save'));
    });

    expect(screen.getByTestId('tasks-focus-reset')).toBeTruthy();
  });

  it('draws the field error from a 422 refusal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: 'validation_failed',
          message: 'Pick a number between 5 and 90.',
          errors: { focus_minutes: ['Pick a number between 5 and 90.'] },
        },
        { status: 422, statusText: 'Unprocessable Entity' }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<FocusTab props={PROPS} onAnswer={vi.fn()} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-focus-save'));
    });

    expect(screen.getByText('Pick a number between 5 and 90.')).toBeTruthy();
  });
});

describe('resetting', () => {
  it('posts to /account/focus/reset, on its own tab key, and hides the reset button once it lands', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Put back on the default.' }));
    vi.stubGlobal('fetch', fetchMock);

    const onAnswer = vi.fn();

    render(<FocusTab props={{ ...PROPS, chosen: true }} onAnswer={onAnswer} />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('tasks-focus-reset'));
    });

    expect(fetchMock.mock.calls[0][0]).toBe('/account/focus/reset');
    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
    expect(screen.queryByTestId('tasks-focus-reset')).toBeNull();
  });
});

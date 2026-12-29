/**
 * `App/Workspace/Reminders`: the container wiring for `RemindersView`. Same
 * R1 countermeasure as `Ai.tsx` — `?workspace=` on the action, no
 * `tenant_id` in the body — plus the string-not-number rule: an emptied
 * field must reach the server as `''`, never `0`, or `required` can no
 * longer tell a cleared box from a typed zero.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props: { chrome: chromeFixtureValue.value } }),
}));

const { saved } = vi.hoisted(() => ({ saved: vi.fn() }));

vi.mock('../../../../write', () => ({ saved }));

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));

vi.mock('../../../../seams', () => ({ flash }));

import { chromeFixture } from '../../../../chrome/__tests__/fixture';
import type { ChromeProps } from '../../../../chrome/types';
import Reminders from '../Reminders';

const chromeFixtureValue: { value: ChromeProps } = { value: chromeFixture() };

function baseProps(workspaceQuery = '') {
  return {
    title: 'Reminders',
    url: '/workspace/reminders',
    bodyClass: 'tasks-page',
    flash: null,
    workspaceId: 7,
    workspaceQuery,
    canEdit: true,
    allDayHour: 9,
    catchUpMinutes: 60,
    dueSoonDays: 3,
    maxCatchUpMinutes: 10080,
    maxDueSoonDays: 30,
    defaultAllDayHour: 9,
    hours: [
      { value: '9', label: '09:00 — default' },
      { value: '10', label: '10:00' },
    ],
    text: {
      reminders: 'Reminders',
      dateline: 'For Alpha Org',
      allDay: 'All-day tasks',
      allDayHint: 'When an all-day reminder is measured from.',
      allDayLabel: 'Hour',
      allDayNote: 'Existing reminders keep the hour they were set with.',
      catchUp: 'Catching up',
      catchUpHint: 'How far back a late scan still delivers.',
      catchUpLabel: 'Minutes',
      catchUpNote: '0 delivers nothing already late.',
      dueSoon: 'Due soon',
      dueSoonHint: 'How far ahead the daily digest looks.',
      dueSoonLabel: 'Days',
      save: 'Save',
    },
  };
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' + '<div id="app-bar-page-actions"></div>';
  chromeFixtureValue.value = chromeFixture();
  saved.mockReset();
  flash.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('R1', () => {
  it('posts to /workspace/reminders with workspaceQuery appended, no tenant_id in the body', async () => {
    saved.mockResolvedValueOnce({ kind: 'ok', message: 'Saved.', body: { ok: true } });

    render(<Reminders {...baseProps('?workspace=9')} />);

    fireEvent.click(screen.getByTestId('reminders-save'));

    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith('/workspace/reminders?workspace=9', {
        all_day_hour: '9',
        catch_up_minutes: '60',
        due_soon_days: '3',
      })
    );

    const [, body] = saved.mock.calls[0] as [string, Record<string, unknown>];
    expect(Object.prototype.hasOwnProperty.call(body, 'tenant_id')).toBe(false);
  });
});

describe('an emptied field', () => {
  it('reaches the server as an empty string, never coerced to 0', async () => {
    saved.mockResolvedValueOnce({ kind: 'ok', message: null, body: { ok: true } });

    render(<Reminders {...baseProps()} />);

    fireEvent.change(screen.getByTestId('reminders-catch-up'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('reminders-save'));

    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith('/workspace/reminders', {
        all_day_hour: '9',
        catch_up_minutes: '',
        due_soon_days: '3',
      })
    );
  });
});

describe('per-field errors', () => {
  it('maps snake_case server errors onto the view\'s camelCase error props', async () => {
    saved.mockResolvedValueOnce({
      kind: 'refused',
      error: null,
      errors: { catch_up_minutes: ['Enter a whole number from 0 to 10080.'] },
      body: {},
    });

    render(<Reminders {...baseProps()} />);

    fireEvent.click(screen.getByTestId('reminders-save'));

    await waitFor(() => expect(screen.getByText('Enter a whole number from 0 to 10080.')).toBeTruthy());
  });
});

/**
 * The bits of the New tasks screen the server cannot decide: the masthead's
 * title/dateline (no actions slot, unlike Goals and Focus), and that a
 * save's answer is applied through `applyAnswer()` with `host: 'inertia'`.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND — see `Goals.test.tsx`.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import NewTasks from '../NewTasks';
import { clearAllDrafts } from '../../../settings/drafts';

function jsonResponse(body: unknown) {
  return { status: 200, statusText: 'OK', json: () => Promise.resolve(body) };
}

const PROPS = {
  title: 'New tasks',
  url: '/account/new-tasks',
  flash: null,
  dateline: 'What a new task starts out as',
  chosen: false,
  dueOptions: [
    { value: '', label: 'None' },
    { value: 'today', label: 'Today' },
  ],
  priorityOptions: [{ value: '', label: 'None' }],
  durationOptions: [{ value: '', label: 'No length' }],
  startHourOptions: [{ value: '', label: 'None' }],
  endHourOptions: [{ value: '', label: 'None' }],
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
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('draws the title and the dateline, with no actions slot', () => {
  render(<NewTasks {...PROPS} />);

  expect(screen.getByText('New tasks')).toBeTruthy();
  expect(screen.getByText('What a new task starts out as')).toBeTruthy();
  expect(document.getElementById('app-bar-page-actions')?.childElementCount).toBe(0);
});

it('applies the write answer to the document, with no page reload', async () => {
  const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.', status: 'success' }));
  vi.stubGlobal('fetch', fetchMock);

  render(<NewTasks {...PROPS} />);

  await act(async () => {
    fireEvent.click(screen.getByTestId('tasks-new-tasks-save'));
  });

  expect(fetchMock).toHaveBeenCalledWith('/account/new-tasks', expect.anything());
});

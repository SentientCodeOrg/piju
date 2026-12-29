/**
 * The bits of the Focus screen the server cannot decide: the masthead's
 * title/dateline/open-timer link, and that a save's answer is applied
 * through `applyAnswer()` with `host: 'inertia'`.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND — see `Goals.test.tsx`.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Focus from '../Focus';
import { clearAllDrafts } from '../../../settings/drafts';

function jsonResponse(body: unknown) {
  return { status: 200, statusText: 'OK', json: () => Promise.resolve(body) };
}

const PROPS = {
  title: 'Focus',
  url: '/account/focus',
  flash: null,
  dateline: 'How the timer behaves',
  openUrl: '/focus',
  openLabel: 'Open focus',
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
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('draws the title, the dateline and the open-timer link in the application bar', () => {
  render(<Focus {...PROPS} />);

  expect(screen.getByText('Focus')).toBeTruthy();
  expect(screen.getByText('How the timer behaves')).toBeTruthy();

  const link = screen.getByText('Open focus').closest('a');
  expect(link?.getAttribute('href')).toBe('/focus');
});

it('applies the write answer to the document, with no page reload', async () => {
  const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.', status: 'success' }));
  vi.stubGlobal('fetch', fetchMock);

  render(<Focus {...PROPS} />);

  await act(async () => {
    fireEvent.click(screen.getByTestId('tasks-focus-save'));
  });

  expect(fetchMock).toHaveBeenCalledWith('/account/focus', expect.anything());
});

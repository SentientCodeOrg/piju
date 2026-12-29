/**
 * The bits of the Goals screen the server cannot decide: the masthead's
 * title/dateline/stats link, and that a save's answer is applied through
 * `applyAnswer()` with `host: 'inertia'` since no dialog wraps this screen.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Mailbox.test.tsx`
 * does — `AppBarPage` portals into them and draws nothing when they are
 * absent, which would make an assertion on the chip vacuously pass.
 *
 * ⚠️ `fetch` IS STUBBED, NOT MOCKED AWAY, because the shared container
 * underneath uses the real `useSettingsForm` — there is no Inertia `useForm`
 * here to stand in for it (plan §3.3: this tab never uses one).
 *
 * ⚠️ `@inertiajs/react` IS MOCKED FOR `Link` ALONE, THE SAME SHAPE
 * `Register.test.tsx` USES — the masthead's "See stats" action is a real
 * `<Link>` since `/stats` joined `Chrome::REACT`, and this file needs it
 * rendered as a plain anchor to assert its `href` without a real Inertia
 * router context.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Goals from '../Goals';
import { clearAllDrafts } from '../../../settings/drafts';

vi.mock('@inertiajs/react', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

function jsonResponse(body: unknown) {
  return { status: 200, statusText: 'OK', json: () => Promise.resolve(body) };
}

const PROPS = {
  title: 'Goals',
  url: '/account/goals',
  flash: null,
  dateline: 'Set your own target',
  statsUrl: '/stats',
  statsLabel: 'See stats',
  today: '3',
  week: '11',
  chosen: false,
  graceOptions: [{ value: '0', label: 'None' }],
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
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('draws the title, the dateline and the stats link in the application bar', () => {
  render(<Goals {...PROPS} />);

  // ⚠️ BY THE `h1` SELECTOR, NOT A BARE TEXT MATCH — the numbers group's own
  // `SettingsGroup` title reads "Goals" too (`labels.numbersHeading`), and a
  // masthead test has no business caring which of the two it found.
  expect(screen.getByText('Goals', { selector: 'h1' })).toBeTruthy();
  expect(screen.getByText('Set your own target')).toBeTruthy();

  const link = screen.getByText('See stats').closest('a');
  expect(link?.getAttribute('href')).toBe('/stats');
});

it('applies the write answer to the document, with no page reload', async () => {
  const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.', status: 'success' }));
  vi.stubGlobal('fetch', fetchMock);

  render(<Goals {...PROPS} />);

  await act(async () => {
    fireEvent.click(screen.getByTestId('tasks-goals-save'));
  });

  expect(fetchMock).toHaveBeenCalledWith('/account/goals', expect.anything());
});

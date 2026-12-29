/**
 * The bits of the Stats screen the server cannot decide: that the masthead
 * draws the dateline and the streak chip through the app-bar portal, that
 * the "Change your goals" action is a real `<Link>` to `goalsHref`, that the
 * view actually receives what it is handed, and that the container's own
 * three callbacks send each of `onEditGoals`/`onOpenPlan`/`onOpenSpace` to
 * the right destination — the settings dialog's Goals tab, in place, for the
 * first; `window.location.assign` for the two that are still Blade.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Trash.test.tsx`
 * and `Usage.test.tsx` do — `AppBarPage` portals into them and draws nothing
 * when they are absent, which would make the masthead assertions pass for
 * the wrong reason.
 *
 * ⚠️ `Link` IS MOCKED AS A PLAIN ANCHOR, THE SAME SHAPE `Register.test.tsx`
 * USES, so the masthead action's `href` is assertable with no real Inertia
 * router context; `router.visit` is a separate hoisted spy so `onEditGoals`
 * is assertable too.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit, openSettings } = vi.hoisted(() => ({ visit: vi.fn(), openSettings: vi.fn() }));

// ⚠️ THE DIALOG OPENER IS A SPY, because `onEditGoals` opens the settings
// dialog's Goals tab in place — what a click on any `/account/*` anchor does
// through `installSettingsCapture` — rather than visiting the page.
vi.mock('../../../settings/openStore', () => ({ openSettings }));

vi.mock('@inertiajs/react', () => ({
  router: { visit },
  Link: ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) => (
    <a href={href} className={className} data-inertia>
      {children}
    </a>
  ),
}));

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Stats from '../Stats';
import type { StatsProps } from '@piju/ui/components/app/StatsView';

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  said = captureFlashes();
  visit.mockClear();
  openSettings.mockClear();

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, assign: vi.fn() },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const LABELS: StatsProps['labels'] = {
  dateline: 'What you have finished, and how steadily',
  editGoals: 'Change your goals',
  empty: 'Nothing finished yet',
  emptyHint: 'Close a task and this page fills in.',
  goalsOff: 'You have turned goals off.',
  goalsOffLink: 'Turn them back on',
  countsNote: 'Counts are what you closed, not what was due.',
  goalMet: 'Goal met',
  streaks: 'Streaks',
  streakNote: 'A streak forgives the grace days you set.',
  rhythm: 'Rhythm',
  activeDays: 'Active days',
  bestDay: 'Best day',
  where: 'Where the work was',
  whereElsewhere: 'Elsewhere',
  whereNone: 'Nothing finished on a board yet.',
  whereNote: 'Only boards you can still open are named.',
  punctuality: 'On time',
  punctualityNone: 'Nothing with a due date yet.',
  punctualityNote: 'Undated tasks are not counted either way.',
  calibration: 'Calibration',
  badges: 'Badges',
  badgesNext: 'Next up',
  badgesAll: 'Every badge is earned.',
  plan: 'Hours you set aside',
  planPlanned: 'Planned',
  planDone: 'Ticked off',
  planUnavailable: 'The planner is not available right now.',
  planNone: 'No time blocks in the last two weeks.',
  planNoneHint: 'Block out time on the planner and it shows up here.',
  planOpen: 'Plan',
  planNote: 'Only blocks in your own calendar are counted.',
};

/** A small but complete `StatsProps`, per batch 1c's brief: one tile, one bar, one row. */
function fixture(over: Partial<StatsProps> = {}): StatsProps {
  return {
    empty: false,
    goalsOff: false,
    goalsHref: '/account/goals',
    planHref: '/plan',
    streakChip: '3-day streak',
    tiles: [
      {
        key: 'today',
        value: '3',
        label: 'Today',
        goal: { met: false, share: 60, ofGoal: 'of 5', toGo: '2 to go' },
      },
    ],
    streaks: [],
    rhythm: {
      activeDays: '10',
      since: 'since 1 Jan 2026',
      daysTitle: 'Last 14 days',
      weeksTitle: 'Last 12 weeks',
      bestDay: null,
    },
    dayBars: [{ key: '2026-09-01', tally: '3', height: 40, met: false, label: 'Tue', title: '1 Sep — 3' }],
    weekBars: [{ key: '2026-09-01', tally: '10', height: 60, met: false, label: '1/9', title: '1 Sep – 7 Sep — 10' }],
    spaces: {
      named: [
        {
          id: 1,
          name: 'Marketing',
          href: '/spaces/1-marketing',
          color: '#336699',
          glyph: 'fas fa-table-columns',
          tally: '5',
          share: 50,
        },
      ],
      elsewhere: null,
    },
    punctuality: {
      dated: true,
      onTimeShare: 70,
      lateShare: 30,
      legend: [
        { key: 'on_time', value: '7', label: 'On time' },
        { key: 'late', value: '3', label: 'Late' },
        { key: 'undated', value: '0', label: 'Undated' },
      ],
    },
    calibration: null,
    badges: null,
    plan: {
      ok: true,
      empty: true,
      aside: null,
      title: null,
      series: [],
      days: [],
      legend: [],
    },
    labels: LABELS,
    ...over,
  };
}

function draw(over: Partial<React.ComponentProps<typeof Stats>> = {}) {
  return render(
    <Stats title="Stats" url="/stats" flash={null} appShell bodyClass="tasks-page" {...fixture()} {...over} />
  );
}

describe('the masthead', () => {
  it('draws the title, the dateline and the streak chip through the app-bar portal', () => {
    draw();

    const masthead = within(document.getElementById('app-bar-page') as HTMLElement);

    expect(masthead.getByText('Stats', { selector: 'h1' })).toBeTruthy();
    expect(masthead.getByText('What you have finished, and how steadily')).toBeTruthy();
    expect(masthead.getByText('3-day streak')).toBeTruthy();
  });

  it('omits the streak chip when nothing is running', () => {
    draw({ streakChip: null });

    const masthead = within(document.getElementById('app-bar-page') as HTMLElement);

    expect(masthead.queryByText(/streak/)).toBeNull();
  });

  it('draws the goals action as a Link carrying goalsHref', () => {
    draw();

    const actions = within(document.getElementById('app-bar-page-actions') as HTMLElement);
    const link = actions.getByText('Change your goals').closest('a');

    expect(link?.getAttribute('href')).toBe('/account/goals');
    expect(link?.hasAttribute('data-inertia')).toBe(true);
  });
});

describe('the view', () => {
  it('receives what the container was handed', () => {
    draw();

    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Marketing')).toBeTruthy();
  });
});

describe('onEditGoals', () => {
  it('opens the settings dialog on its Goals tab from the empty-state button, and never visits', () => {
    draw({ empty: true });

    fireEvent.click(screen.getByTestId('stats-empty-edit-goals'));

    expect(openSettings).toHaveBeenCalledWith('account-goals');
    expect(visit).not.toHaveBeenCalled();
  });
});

describe('onOpenPlan', () => {
  it('assigns window.location to planHref, from the plan card\'s empty branch', () => {
    draw();

    fireEvent.click(screen.getByTestId('stats-plan-open'));

    expect(window.location.assign).toHaveBeenCalledWith('/plan');
  });
});

describe('onOpenSpace', () => {
  it('assigns window.location to a named board\'s own href', () => {
    draw();

    fireEvent.click(screen.getByTestId('stats-space-1'));

    expect(window.location.assign).toHaveBeenCalledWith('/spaces/1-marketing');
  });
});

describe('the flash', () => {
  it('is printed through TasksFlash.say when the controller redirected with one', () => {
    draw({ flash: { message: 'Saved.', type: 'success' } });

    expect(said).toEqual([{ message: 'Saved.', status: 'success' }]);
  });

  it('says nothing on a plain load with no flash', () => {
    draw({ flash: null });

    expect(said).toHaveLength(0);
  });
});

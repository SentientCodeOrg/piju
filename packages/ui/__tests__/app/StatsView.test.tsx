/**
 * `StatsView`, exercised the way the container actually drives it: props and
 * callbacks in, no transport, no translator, no formatting. Every string
 * below arrives already finished, exactly as `StatsController::show()` would
 * hand it over.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  StatsView,
  type StatsBar,
  type StatsLabels,
  type StatsPlanBar,
  type StatsViewProps,
} from '../../components/app/StatsView';

const LABELS: StatsLabels = {
  dateline: 'What you have finished, and how steadily',
  editGoals: 'Edit goals',
  empty: 'Nothing finished yet',
  emptyHint: 'Once you close a task or two, this page fills in.',
  goalsOff: 'Goals are off, so the target and the streaks are hidden.',
  goalsOffLink: 'Turn them back on',
  countsNote: 'Counts completions by you, on the day you closed them.',
  goalMet: 'Goal met',
  streaks: 'Streaks',
  streakNote: 'A streak skips an unclosed today or this week.',
  rhythm: 'Rhythm',
  activeDays: 'Active days',
  bestDay: 'Best day',
  where: 'Where the work was',
  whereElsewhere: 'Elsewhere',
  whereNone: 'Nothing finished on a board yet.',
  whereNote: 'Counts only boards you can still open.',
  punctuality: 'On time',
  punctualityNone: 'Nothing dated yet.',
  punctualityNote: 'Undated tasks are not counted as late.',
  calibration: 'Calibration',
  badges: 'Badges',
  badgesNext: 'Next up',
  badgesAll: 'Every badge is earned.',
  plan: 'Hours you set aside',
  planPlanned: 'Planned',
  planDone: 'Ticked off',
  planUnavailable: 'Not available yet.',
  planNone: 'No time blocks in the last two weeks.',
  planNoneHint: 'Set aside an hour on the planner to see it here.',
  planOpen: 'Plan',
  planNote: 'Hours, not tasks — a record rather than a score.',
};

function dayBars(count: number): StatsBar[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `2026-08-${String(index + 1).padStart(2, '0')}`,
    tally: index === 2 ? '' : String(index + 1),
    height: index === 2 ? 0 : 20 + index * 5,
    met: index === 5,
    label: 'M T W T F S S'.split(' ')[index % 7],
    title: `Bar ${index + 1} — ${index + 1}`,
  }));
}

function planBars(count: number, seriesLength: number): StatsPlanBar[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `2026-08-${String(index + 1).padStart(2, '0')}`,
    tally: index === 2 ? '' : '1h',
    title: `Plan bar ${index + 1}`,
    label: 'M T W T F S S'.split(' ')[index % 7],
    fills: Array.from({ length: seriesLength }, (_, s) => (index === 2 ? 0 : 30 + s * 10)),
  }));
}

function icon(glyph: string): React.ReactNode {
  return <i data-testid={`icon:${glyph}`} aria-hidden />;
}

function defaultProps(): StatsViewProps {
  return {
    empty: false,
    goalsOff: false,
    goalsHref: '/account/goals',
    planHref: '/plan',
    streakChip: '5-day streak',
    tiles: [
      {
        key: 'today',
        value: '2',
        label: 'Today',
        goal: { met: false, share: 40, ofGoal: 'of 5', toGo: '3 to go' },
      },
      {
        key: 'week',
        value: '12',
        label: 'This week',
        goal: { met: true, share: 100, ofGoal: 'of 10', toGo: '' },
      },
      { key: 'month', value: '30', label: 'This month', goal: null },
      { key: 'total', value: '400', label: 'All time', goal: null },
    ],
    streaks: [
      [
        { key: 'days', glyph: 'fas fa-fire', value: '5', label: 'Day streak', best: 'Best: 9', running: true },
        { key: 'weeks', glyph: 'fas fa-calendar-check', value: '2', label: 'Week streak', best: 'Best: 4', running: false },
      ],
      [
        { key: 'closes', glyph: 'fas fa-moon', value: '3', label: 'Close streak', best: 'Best: 6', running: true },
        {
          key: 'week_closes',
          glyph: 'fas fa-flag-checkered',
          value: '1',
          label: 'Week close streak',
          best: 'Best: 2',
          running: false,
        },
      ],
    ],
    rhythm: {
      activeDays: '12',
      since: 'Since 5 Jan 2026',
      daysTitle: 'The last 14 days',
      weeksTitle: 'The last 12 weeks',
      bestDay: { date: '5 Sep 2026', tally: '8' },
    },
    dayBars: dayBars(14),
    weekBars: dayBars(12),
    spaces: {
      named: [
        { id: 1, name: 'Marketing', href: '/spaces/1-marketing', color: '#22aa66', glyph: 'fas fa-bullhorn', tally: '12', share: 80 },
        { id: 2, name: 'Engineering', href: '/spaces/2-engineering', color: null, glyph: 'fas fa-table-columns', tally: '4', share: 27 },
      ],
      elsewhere: { tally: '3', share: 20 },
    },
    punctuality: {
      dated: true,
      onTimeShare: 70,
      lateShare: 30,
      legend: [
        { key: 'on_time', value: '7', label: 'On time' },
        { key: 'late', value: '3', label: 'Late' },
        { key: 'undated', value: '2', label: 'Undated' },
      ],
    },
    calibration: {
      enough: true,
      waiting: null,
      whatCounts: null,
      headline: 'You estimate 30m and it takes about 55m',
      ratio: 'About right',
      sample: '12 tasks, 9 timed',
      breakdowns: [
        { key: 'spaces', title: 'By space', rows: [{ name: 'Marketing', figure: '×1.10', from: 'from 5 tasks' }], note: null },
        {
          key: 'labels',
          title: 'By label',
          rows: [{ name: 'Bug', figure: '×0.90', from: 'from 3 tasks' }],
          note: 'Labels with too few tasks are left out.',
        },
      ],
    },
    badges: {
      tally: '2 of 6 earned',
      next: [{ key: 'n-closes-10', family: 'closes', glyph: 'fas fa-moon', name: '10 closes', share: 40, foot: '6 to go' }],
      all: [
        { key: 'total-100', family: 'total', glyph: 'fas fa-trophy', name: '100 tasks finished', earned: true },
        { key: 'streak-7', family: 'streak', glyph: 'fas fa-fire', name: '7-day streak', earned: true },
        { key: 'weeks-4', family: 'weeks', glyph: 'fas fa-calendar-check', name: '4-week streak', earned: false },
        { key: 'goal_days-30', family: 'goal_days', glyph: 'fas fa-bullseye', name: '30 goal days', earned: false },
      ],
    },
    plan: {
      ok: true,
      empty: false,
      aside: { planned: '10h', done: '6h' },
      title: 'The last 14 days',
      series: ['planned', 'done', 'logged'],
      days: planBars(14, 3),
      legend: [
        { key: 'planned', value: '10h', label: 'Planned' },
        { key: 'done', value: '6h', label: 'Ticked off' },
        { key: 'logged', value: '2h', label: 'Logged from a block' },
      ],
    },
    labels: LABELS,
    icon,
    onEditGoals: vi.fn(),
    onOpenPlan: vi.fn(),
    onOpenSpace: vi.fn(),
  };
}

function draw(over: Partial<StatsViewProps> = {}) {
  return render(<StatsView {...defaultProps()} {...over} />);
}

describe('the empty branch', () => {
  it('draws the empty heading, hint and a button that reaches onEditGoals', () => {
    const onEditGoals = vi.fn();

    draw({ empty: true, onEditGoals });

    expect(screen.getByTestId('stats-empty')).toBeTruthy();
    expect(screen.getByText(LABELS.empty)).toBeTruthy();
    expect(screen.getByText(LABELS.emptyHint)).toBeTruthy();

    fireEvent.click(screen.getByText(LABELS.editGoals));
    expect(onEditGoals).toHaveBeenCalledTimes(1);
  });

  it('still draws the plan card', () => {
    draw({ empty: true });

    expect(screen.getByTestId('stats-plan-card')).toBeTruthy();
    expect(screen.getByText(LABELS.plan)).toBeTruthy();
  });

  /**
   * The only place Blade's `$total < 1` branch is pinned: every other card
   * is skipped on it, the plan card is the one exception (see the file's own
   * docblock), and a card added to the non-empty branch later without a
   * matching negative here would slip through unnoticed.
   */
  it('draws nothing but the empty card and the plan card — every other card is absent', () => {
    draw({ empty: true });

    expect(screen.queryByTestId('stats-tile-today')).toBeNull();
    expect(screen.queryByTestId('stats-tile-week')).toBeNull();
    expect(screen.queryByTestId('stats-tile-month')).toBeNull();
    expect(screen.queryByTestId('stats-tile-total')).toBeNull();

    expect(screen.queryByText(LABELS.streaks)).toBeNull();
    expect(screen.queryByText(LABELS.rhythm)).toBeNull();
    expect(screen.queryByText(LABELS.where)).toBeNull();
    expect(screen.queryByText(LABELS.punctuality)).toBeNull();
    expect(screen.queryByText(LABELS.calibration)).toBeNull();
    expect(screen.queryByText(LABELS.badges)).toBeNull();

    expect(screen.getByTestId('stats-plan-card')).toBeTruthy();
  });
});

describe('the goals-off branch', () => {
  const goalsOffProps: Partial<StatsViewProps> = {
    goalsOff: true,
    tiles: [
      { key: 'today', value: '2', label: 'Today', goal: null },
      { key: 'week', value: '12', label: 'This week', goal: null },
      { key: 'month', value: '30', label: 'This month', goal: null },
      { key: 'total', value: '400', label: 'All time', goal: null },
    ],
    streaks: [],
    calibration: null,
    badges: null,
  };

  it('draws the note and a link that reaches onEditGoals', () => {
    const onEditGoals = vi.fn();

    draw({ ...goalsOffProps, onEditGoals });

    expect(screen.getByText(LABELS.goalsOff)).toBeTruthy();

    fireEvent.click(screen.getByText(LABELS.goalsOffLink));
    expect(onEditGoals).toHaveBeenCalledTimes(1);
  });

  it('draws no streaks, calibration or badges cards', () => {
    draw(goalsOffProps);

    expect(screen.queryByText(LABELS.streaks)).toBeNull();
    expect(screen.queryByText(LABELS.calibration)).toBeNull();
    expect(screen.queryByText(LABELS.badges)).toBeNull();
  });

  it('draws the tiles with no meter', () => {
    draw(goalsOffProps);

    expect(screen.getByTestId('stats-tile-today')).toBeTruthy();
    expect(screen.queryByTestId('stats-tile-today-meter')).toBeNull();
    expect(screen.queryByTestId('stats-tile-week-meter')).toBeNull();
  });
});

describe('the four tiles', () => {
  it('draws all four, with a meter only on the two carrying a goal', () => {
    draw();

    expect(screen.getByTestId('stats-tile-today')).toBeTruthy();
    expect(screen.getByTestId('stats-tile-week')).toBeTruthy();
    expect(screen.getByTestId('stats-tile-month')).toBeTruthy();
    expect(screen.getByTestId('stats-tile-total')).toBeTruthy();

    expect(screen.getByTestId('stats-tile-today-meter')).toBeTruthy();
    expect(screen.getByTestId('stats-tile-week-meter')).toBeTruthy();
    expect(screen.queryByTestId('stats-tile-month-meter')).toBeNull();
    expect(screen.queryByTestId('stats-tile-total-meter')).toBeNull();
  });

  it('draws "goal met" on the met tile and "of goal / to go" on the other', () => {
    draw();

    expect(within(screen.getByTestId('stats-tile-week')).getByText(LABELS.goalMet)).toBeTruthy();
    expect(within(screen.getByTestId('stats-tile-today')).getByText('of 5')).toBeTruthy();
    expect(within(screen.getByTestId('stats-tile-today')).getByText('3 to go')).toBeTruthy();
  });
});

describe('the streaks card', () => {
  it('draws two pair rows of streak tiles', () => {
    draw();

    expect(screen.getByTestId('stats-streak-days')).toBeTruthy();
    expect(screen.getByTestId('stats-streak-weeks')).toBeTruthy();
    expect(screen.getByTestId('stats-streak-closes')).toBeTruthy();
    expect(screen.getByTestId('stats-streak-week_closes')).toBeTruthy();
  });

  it('is absent when there are no streaks', () => {
    draw({ streaks: [] });

    expect(screen.queryByTestId('stats-streak-days')).toBeNull();
  });
});

describe('the rhythm card', () => {
  it('draws fourteen day bars and twelve week bars', () => {
    draw();

    expect(screen.getAllByTestId(/^stats-day-bars-/)).toHaveLength(14);
    expect(screen.getAllByTestId(/^stats-week-bars-/)).toHaveLength(12);
  });

  it('draws the best day hint when there is one', () => {
    draw();

    expect(screen.getByText(/5 Sep 2026/)).toBeTruthy();
  });
});

describe('where the work was', () => {
  it('draws a pressable row per named space, reaching onOpenSpace with its href', () => {
    const onOpenSpace = vi.fn();

    draw({ onOpenSpace });

    const row = screen.getByTestId('stats-space-1');
    expect(within(row).getByText('Marketing')).toBeTruthy();

    fireEvent.click(row);
    expect(onOpenSpace).toHaveBeenCalledWith('/spaces/1-marketing');
  });

  it('draws the elsewhere row as not pressable', () => {
    draw();

    const row = screen.getByTestId('stats-space-elsewhere');

    expect(row.getAttribute('role')).not.toBe('link');
    expect(row.getAttribute('role')).not.toBe('button');
  });

  it('draws the none message when there are no named spaces', () => {
    draw({ spaces: { named: [], elsewhere: null } });

    expect(screen.getByText(LABELS.whereNone)).toBeTruthy();
  });
});

describe('on time', () => {
  it('draws the three-item legend when dated', () => {
    draw();

    const legend = within(screen.getByTestId('stats-punctuality-legend'));

    expect(legend.getByText('On time')).toBeTruthy();
    expect(legend.getByText('Late')).toBeTruthy();
    expect(legend.getByText('Undated')).toBeTruthy();
  });

  it('draws the none message when nothing is dated', () => {
    draw({ punctuality: { dated: false, onTimeShare: 0, lateShare: 0, legend: [] } });

    expect(screen.getByText(LABELS.punctualityNone)).toBeTruthy();
  });
});

describe('calibration', () => {
  it('draws the waiting sentence when there is not enough data', () => {
    draw({
      calibration: {
        enough: false,
        waiting: 'You have finished 3 of the 10 tasks needed.',
        whatCounts: 'Only tasks with an estimate and a timer count.',
        headline: null,
        ratio: null,
        sample: null,
        breakdowns: [],
      },
    });

    expect(screen.getByText('You have finished 3 of the 10 tasks needed.')).toBeTruthy();
    expect(screen.getByText('Only tasks with an estimate and a timer count.')).toBeTruthy();
  });

  it('draws the headline, ratio and breakdowns when there is enough', () => {
    draw();

    expect(screen.getByText('You estimate 30m and it takes about 55m')).toBeTruthy();
    expect(screen.getByText('About right')).toBeTruthy();
    expect(screen.getByText('By space')).toBeTruthy();
    expect(screen.getByText('By label')).toBeTruthy();
    expect(screen.getByText('×1.10')).toBeTruthy();
    expect(screen.getByText('Labels with too few tasks are left out.')).toBeTruthy();
  });

  it('is absent when goals are off', () => {
    draw({ calibration: null });

    expect(screen.queryByText(LABELS.calibration)).toBeNull();
  });
});

describe('badges', () => {
  it('draws the "next up" strip when there is one', () => {
    draw();

    expect(screen.getByText(LABELS.badgesNext)).toBeTruthy();
    expect(screen.getByTestId('stats-badge-next-n-closes-10')).toBeTruthy();
  });

  it('draws the "every badge earned" hint instead when there is nothing next', () => {
    draw({ badges: { tally: '6 of 6 earned', next: [], all: defaultProps().badges!.all } });

    expect(screen.queryByText(LABELS.badgesNext)).toBeNull();
    expect(screen.getByText(LABELS.badgesAll)).toBeTruthy();
  });

  it('draws every badge in the wall, earned and locked, with a stable testID', () => {
    draw();

    expect(screen.getByTestId('badge-total-100')).toBeTruthy();
    expect(screen.getByTestId('badge-weeks-4')).toBeTruthy();
  });

  it('is absent when goals are off', () => {
    draw({ badges: null });

    expect(screen.queryByText(LABELS.badges)).toBeNull();
  });
});

describe('the plan card', () => {
  it('draws "not available" when it could not be read', () => {
    draw({ plan: { ok: false, empty: false, aside: null, title: null, series: [], days: [], legend: [] } });

    expect(screen.getByText(LABELS.planUnavailable)).toBeTruthy();
  });

  it('draws the empty sentence and a button that reaches onOpenPlan', () => {
    const onOpenPlan = vi.fn();

    draw({
      plan: { ok: true, empty: true, aside: null, title: null, series: [], days: [], legend: [] },
      onOpenPlan,
    });

    expect(screen.getByText(LABELS.planNone)).toBeTruthy();
    expect(screen.getByText(LABELS.planNoneHint)).toBeTruthy();

    fireEvent.click(screen.getByText(LABELS.planOpen));
    expect(onOpenPlan).toHaveBeenCalledTimes(1);
  });

  it('draws a two-series chart when nothing has been logged from a block', () => {
    draw({
      plan: {
        ok: true,
        empty: false,
        aside: { planned: '10h', done: '6h' },
        title: 'The last 14 days',
        series: ['planned', 'done'],
        days: planBars(14, 2),
        legend: [
          { key: 'planned', value: '10h', label: 'Planned' },
          { key: 'done', value: '6h', label: 'Ticked off' },
        ],
      },
    });

    expect(screen.getAllByTestId(/^stats-plan-bars-/)).toHaveLength(14);
    expect(screen.getByText('Planned')).toBeTruthy();
    expect(screen.getByText('Ticked off')).toBeTruthy();
    expect(screen.queryByText('Logged from a block')).toBeNull();
  });

  it('draws a three-series chart with its legend when something has been logged', () => {
    draw();

    expect(screen.getAllByTestId(/^stats-plan-bars-/)).toHaveLength(14);
    expect(screen.getByText('Logged from a block')).toBeTruthy();
  });

  it('always draws the closing note', () => {
    draw();

    expect(screen.getByText(LABELS.planNote)).toBeTruthy();
  });
});

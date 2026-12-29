/**
 * St of `dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md`:
 * the desktop's own `/stats`, mounted from the web's `StatsView` through
 * `read('stats')` (D8), reached from the account menu. Offline the shared
 * note and no numbers; goals save through `writeGoals()`.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { WireRequest, WireResponse } from '@piju/core/wire/types';
import type { StatsProps } from '@piju/ui/components/app/StatsView';
import { DesktopWork } from '../../screens/DesktopWork';
import { localDb, TODAY } from './fixture';

const { openUrl } = vi.hoisted(() => ({ openUrl: vi.fn(async () => undefined) }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl }));

const LABELS: StatsProps['labels'] = {
  dateline: 'Sep 1 – Sep 24', editGoals: 'Change goals', empty: 'Nothing yet',
  emptyHint: 'Finish a task to see stats here.', goalsOff: 'Goals are off.', goalsOffLink: 'Turn them on',
  countsNote: 'Counts note', goalMet: 'Goal met', streaks: 'Streaks', streakNote: 'Streak note',
  rhythm: 'Rhythm', activeDays: 'Active days', bestDay: 'Best day', where: 'Where',
  whereElsewhere: 'Elsewhere', whereNone: 'Nowhere yet', whereNote: 'Where note',
  punctuality: 'On time', punctualityNone: 'No dated tasks yet', punctualityNote: 'Punctuality note',
  calibration: 'Calibration', badges: 'Badges', badgesNext: 'Next', badgesAll: 'All earned',
  plan: 'Plan', planPlanned: 'Planned', planDone: 'Done', planUnavailable: 'Plan unavailable',
  planNone: 'Nothing planned', planNoneHint: 'Plan a day to see it here.', planOpen: 'Plan my day', planNote: 'Plan note',
};

const STATS: StatsProps = {
  empty: false,
  goalsOff: false,
  goalsHref: 'https://web.piju.app/account/goals',
  planHref: 'https://web.piju.app/plan',
  streakChip: '5',
  tiles: [{ key: 'today', value: '3', label: 'Today', goal: null }],
  streaks: [],
  rhythm: { activeDays: '10', since: null, daysTitle: 'Last 14 days', weeksTitle: 'Last 8 weeks', bestDay: null },
  dayBars: [],
  weekBars: [],
  spaces: { named: [], elsewhere: null },
  punctuality: { dated: false, onTimeShare: 0, lateShare: 0, legend: [] },
  calibration: null,
  badges: null,
  plan: { ok: false, empty: true, aside: null, title: null, series: [], days: [], legend: [] },
  labels: LABELS,
};

/** A stats report with two space rows — one this device holds (Gala, board 10), one it does not. */
const STATS_WITH_SPACES: StatsProps = {
  ...STATS,
  spaces: {
    named: [
      { id: 10, name: 'Gala', href: '/spaces/10-gala', color: '#667eea', glyph: 'fas fa-table-columns', tally: '4', share: 100 },
      { id: 999, name: 'Ghost', href: '/spaces/999-ghost', color: null, glyph: 'fas fa-table-columns', tally: '1', share: 25 },
    ],
    elsewhere: null,
  },
};

const GOALS = {
  today: '3 finished', week: '9 finished', chosen: true,
  graceOptions: [{ value: '0', label: 'No grace' }],
  labels: {
    todayLabel: 'Today', weekLabel: 'This week', numbersHeading: 'Your numbers',
    dailyLabel: 'Daily goal', dailyHint: 'Tasks a day', weeklyLabel: 'Weekly goal', weeklyHint: 'Tasks a week',
    measureHeading: 'How it is measured', offLabel: 'Turn goals off', offHint: 'Stop being measured',
    graceLabel: 'Grace days', graceHint: 'Days late still count', note: 'Saved goals shape the report above.',
    save: 'Save', resetButton: 'Reset',
  },
  values: { daily_goal: '3', weekly_goal: '15', goals_off: false, grace_days: '0' },
};

/** A transport answering `/api/v1/stats`, `/api/v1/account/goals` (GET) and a goals save (POST). */
function transportOf(options: { saveOk?: boolean; stats?: StatsProps } = {}) {
  const requests: WireRequest[] = [];
  const transport = async (request: WireRequest): Promise<WireResponse> => {
    requests.push(request);
    if (request.method === 'GET' && request.path === '/api/v1/stats') {
      return { status: 200, headers: {}, body: options.stats ?? STATS };
    }
    if (request.method === 'GET' && request.path === '/api/v1/account/goals') {
      return { status: 200, headers: {}, body: GOALS };
    }
    if (request.method === 'POST' && request.path === '/api/v1/account/goals') {
      if (options.saveOk === false) return { status: 500, headers: {}, body: { success: false } };
      return { status: 200, headers: {}, body: { success: true, ok: true, message: 'Saved.' } };
    }
    throw new Error(`Unexpected request: ${request.method} ${request.path}`);
  };
  return { transport, requests };
}

/** The account menu's own route into Stats — `AccountMenu.tsx`'s re-pointed row. */
async function openStats(online: boolean, transport?: (request: WireRequest) => Promise<WireResponse>) {
  const db = await localDb();
  const view = render(<DesktopWork db={db} today={TODAY} online={online} transport={transport} accountLabel="Ada Lovelace" onSignOut={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ada Lovelace' }));
  const row = [...document.querySelectorAll<HTMLElement>('.user-menu .menu-item')].find(item => item.textContent?.trim() === 'Stats')!;
  fireEvent.click(row);
  await screen.findByTestId(/^stats-(tile-|offline)/); // the screen is up (the bar names it, no second <h1>)
  return { db, rerender: (nextOnline: boolean) => view.rerender(
    <DesktopWork db={db} today={TODAY} online={nextOnline} transport={transport} accountLabel="Ada Lovelace" onSignOut={vi.fn()} />
  ) };
}

describe('the desktop\'s own Stats (St)', () => {
  it('renders the web\'s StatsView from a mocked read(\'stats\')', async () => {
    const { transport } = transportOf();
    await openStats(true, transport);

    expect((await screen.findByTestId('stats-tile-today')).textContent).toContain('3');
    expect(screen.queryByTestId('stats-offline')).toBeNull();
  });

  it('opens the local Plan route from the report', async () => {
    openUrl.mockClear();
    const { transport } = transportOf({ stats: { ...STATS, plan: { ...STATS.plan, ok: true } } });
    await openStats(true, transport);
    fireEvent.click(await screen.findByTestId('stats-plan-open'));
    expect(await screen.findByTestId('desktop-plan')).toBeTruthy();
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('offline draws the shared note and no numbers', async () => {
    await openStats(false);

    expect((await screen.findByTestId('stats-offline')).textContent).toBe('Needs a connection');
    expect(screen.queryByTestId('stats-tile-today')).toBeNull();
  });

  it('the goals dialog saves through writeGoals()', async () => {
    const { transport, requests } = transportOf();
    await openStats(true, transport);
    await screen.findByTestId('stats-tile-today');

    fireEvent.click(screen.getByRole('button', { name: /Change goals/ }));
    const dialog = await screen.findByTestId('stats-goals');
    fireEvent.click(within(dialog).getByTestId('tasks-goals-save'));

    await waitFor(() => {
      const saves = requests.filter(request => request.method === 'POST' && request.path === '/api/v1/account/goals');
      expect(saves).toHaveLength(1);
      expect(saves[0]!.body).toMatchObject({ daily_goal: '3', weekly_goal: '15', goals_off: false, grace_days: '0' });
    });
  });

  it('a failed goals save keeps the form open, what was typed, and says why', async () => {
    const { transport } = transportOf({ saveOk: false });
    await openStats(true, transport);
    await screen.findByTestId('stats-tile-today');

    fireEvent.click(screen.getByRole('button', { name: /Change goals/ }));
    const dialog = await screen.findByTestId('stats-goals');
    fireEvent.change(within(dialog).getByTestId('tasks-goal-daily'), { target: { value: '7' } });
    fireEvent.click(within(dialog).getByTestId('tasks-goals-save'));

    // A real server answer (here 500, no `error` field) gets its own words — never the offline note.
    await waitFor(() => expect(screen.getByTestId('stats-goals').textContent).toContain('The server answered 500.'));
    // The dialog is still open, holding what was typed — not discarded on the refusal.
    expect((within(screen.getByTestId('stats-goals')).getByTestId('tasks-goal-daily') as HTMLInputElement).value).toBe('7');
  });

  it('stats are re-read and the note stays after a successful save', async () => {
    const { transport } = transportOf();
    await openStats(true, transport);
    await screen.findByTestId('stats-tile-today');

    fireEvent.click(screen.getByRole('button', { name: /Change goals/ }));
    const dialog = await screen.findByTestId('stats-goals');
    fireEvent.click(within(dialog).getByTestId('tasks-goals-save'));

    // The save re-reads `stats`/`account/goals` — the confirmation is not wiped by that reload.
    await waitFor(() => expect(screen.getByTestId('stats-goals').textContent).toContain('Saved.'));
  });

  it('going online to offline after data loaded hides the chips, the actions and the dialog', async () => {
    const { transport } = transportOf();
    const { rerender } = await openStats(true, transport);
    await screen.findByTestId('stats-tile-today');
    fireEvent.click(screen.getByRole('button', { name: /Change goals/ }));
    await screen.findByTestId('stats-goals');

    rerender(false);

    await waitFor(() => expect(screen.getByTestId('stats-offline').textContent).toBe('Needs a connection'));
    expect(screen.queryByTestId('stats-tile-today')).toBeNull();
    expect(screen.queryByRole('button', { name: /Change goals/ })).toBeNull();
    expect(screen.queryByTestId('stats-goals')).toBeNull();

    // Back online, the dialog does not reopen on its own — closing it while offline actually closed it.
    rerender(true);
    await screen.findByTestId('stats-tile-today');
    expect(screen.queryByTestId('stats-goals')).toBeNull();
  });

  it('a space with a relative href opens the desktop board route when this device holds it', async () => {
    const { transport } = transportOf({ stats: STATS_WITH_SPACES });
    await openStats(true, transport);
    await screen.findByTestId('stats-tile-today');

    // Board 10 belongs to Gala (`GALA`), which `localDb()` holds — the route resolves without the browser.
    fireEvent.click(screen.getByTestId('stats-space-10'));

    await screen.findByRole('heading', { name: 'Gala' });
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('a space with a relative href falls back to the browser when this device does not hold it', async () => {
    const { transport } = transportOf({ stats: STATS_WITH_SPACES });
    await openStats(true, transport);
    await screen.findByTestId('stats-tile-today');

    fireEvent.click(screen.getByTestId('stats-space-999'));

    await waitFor(() => expect(openUrl).toHaveBeenCalledWith('https://web.piju.app/spaces/999-ghost'));
  });
});

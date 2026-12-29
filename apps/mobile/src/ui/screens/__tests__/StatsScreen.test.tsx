// @vitest-environment jsdom
/**
 * D16: Stats and Goals are online-only — the offline line with no
 * connection, the two web reads when there is one, and a goals save that
 * posts the form and re-reads both.
 */
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { taskDetailLabels } from '@piju/ui/task-detail-labels';

const held = vi.hoisted(() => ({
  offline: false,
  failPosts: false,
  focused: true,
  calls: [] as { method: string; path: string; body?: unknown }[],
  goals: null as null | { onSave: () => void; onReset: () => void; onChange: (field: string, value: unknown) => void; values: Record<string, unknown> },
}));

const transport = async (request: { method: string; path: string; body?: unknown }) => {
  held.calls.push({ method: request.method, path: request.path, body: request.body });
  if (request.method === 'POST' && held.failPosts) throw new Error('no signal');
  if (request.method === 'POST') return { status: 200, headers: {}, body: { ok: true, message: 'Saved', status: 'success' } };
  if (request.path === '/api/v1/stats') return { status: 200, headers: {}, body: { planHref: '/plan', labels: {} } };

  return {
    status: 200, headers: {},
    body: { today: '1', week: '3', chosen: false, graceOptions: [], labels: { note: 'n' }, values: { daily_goal: '5', weekly_goal: '25', goals_off: false, grace_days: '0' } },
  };
};

vi.mock('react-native', async () => ({ ...(await import('@piju/ui')) }));
vi.mock('phosphor-react-native', () => Object.fromEntries(["CalendarBlank", "ChartBar", "ChartLine", "CheckCircle", "Clock", "Columns", "Fire", "Hourglass", "Info", "Lock", "Medal", "Scales", "Target"].map((name) => [name, () => null])));
vi.mock('../../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }),
  space: new Proxy({}, { get: () => 8 }),
  themed: (factory: () => unknown) => factory(),
}));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../../openHref', () => ({ openHref: vi.fn() }));
vi.mock('../../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../parts', () => ({ Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p> }));
vi.mock('@piju/ui/components/app/StatsView', () => ({ StatsView: () => <p>stats-view</p> }));
vi.mock('@piju/ui/components/settings/GoalsView', () => ({
  GoalsView: (props: { onSave: () => void; onReset: () => void; onChange: (field: string, value: unknown) => void; values: Record<string, unknown>; labels: { note: string } }) => {
    held.goals = props;
    return <p>goals-view {props.labels.note} {String(props.values.daily_goal)}</p>;
  },
}));
vi.mock('@react-navigation/native', () => ({ useIsFocused: () => held.focused }));
vi.mock('../../state', () => ({
  useApp: () => ({ locale: 'en', offline: held.offline, transport, serverUrl: 'https://piju.test' }),
}));

import { StatsScreen } from '../StatsScreen';

afterEach(() => {
  cleanup();
  held.calls = [];
  held.goals = null;
  held.offline = false;
  held.failPosts = false;
  held.focused = true;
});

it('says it needs a connection, and asks nothing, when offline', () => {
  held.offline = true;
  render(<StatsScreen />);

  expect(screen.getByText(taskDetailLabels('en').needsConnection)).toBeTruthy();
  expect(held.calls).toEqual([]);
});

it('draws the web answers, and a goals save posts the form then re-reads both', async () => {
  render(<StatsScreen />);

  await screen.findByText('stats-view');
  await screen.findByText(/goals-view/);
  expect(held.calls.map((call) => call.path)).toEqual(['/api/v1/stats', '/api/v1/account/goals']);

  held.goals?.onSave();

  await waitFor(() => expect(held.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
    'GET /api/v1/stats', 'GET /api/v1/account/goals', 'POST /api/v1/account/goals', 'GET /api/v1/stats', 'GET /api/v1/account/goals',
  ]));
  expect(held.calls[2].body).toEqual({ daily_goal: '5', weekly_goal: '25', goals_off: false, grace_days: '0' });

  held.goals?.onReset();
  await waitFor(() => expect(held.calls.some((call) => call.path === '/api/v1/account/goals/reset')).toBe(true));
});

it('a failed save keeps the form and what was typed, and says why', async () => {
  held.failPosts = true;
  render(<StatsScreen />);
  await screen.findByText(/goals-view/);

  act(() => held.goals?.onChange('daily_goal', '7'));
  act(() => held.goals?.onSave());

  await screen.findByText(`goals-view ${taskDetailLabels('en').needsConnection} 7`);
  expect(screen.getByText('stats-view')).toBeTruthy();
});

it('re-reads when it comes back into focus', async () => {
  held.focused = false;
  const { rerender } = render(<StatsScreen />);
  expect(held.calls).toEqual([]);

  held.focused = true;
  rerender(<StatsScreen />);

  await waitFor(() => expect(held.calls.map((call) => call.path)).toEqual(['/api/v1/stats', '/api/v1/account/goals']));
});

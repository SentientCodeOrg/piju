// @vitest-environment jsdom
/**
 * Mobile web-parity F (D22): "Close the day" reads `/plan/close/facts`,
 * closes with `POST /plan/close`, sets a task aside for tomorrow with
 * `POST /plan/close/tomorrow`, and completes a row with the QUEUED
 * `task.complete` command — never `POST /items/{id}/complete`, the web's own
 * online write. Offline draws the offline line and sends nothing.
 */
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { applyPalette, colour } from '../../theme';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';

const held = vi.hoisted(() => ({
  offline: false,
  calls: [] as { method: string; path: string; body?: unknown }[],
  factsBody: null as unknown,
  close: null as null | Record<string, unknown>,
  completeCalls: [] as { tenantId: number; taskId: number }[],
  touchCalls: 0,
  lens: null as number | null,
  keyboard: 0,
}));

const transport = async (request: { method: string; path: string; body?: unknown }) => {
  held.calls.push({ method: request.method, path: request.path, body: request.body });

  if (request.path.startsWith('/api/v1/plan/close/facts')) {
    if (held.factsBody === 'error-500') return { status: 500, headers: {}, body: { error: 'Server refused this day.' } };

    return { status: 200, headers: {}, body: held.factsBody };
  }

  if (request.path === '/api/v1/plan/close') {
    return { status: 200, headers: {}, body: { success: true, close: { closed_at: '2026-09-24 21:05:00', note: 'ok' }, streak: 3 } };
  }

  if (request.path === '/api/v1/plan/close/tomorrow') {
    return { status: 200, headers: {}, body: { success: true, said: 'tomorrow at 09:00' } };
  }

  if (request.path === '/api/v1/timer/stop' || request.path === '/api/v1/timer/discard') {
    return { status: 200, headers: {}, body: { success: true } };
  }

  return { status: 404, headers: {}, body: { success: false } };
};

vi.mock('react-native', async () => ({ ...(await import('@piju/ui')) }));
vi.mock('react-native-keyboard-controller', () => ({
  useKeyboardState: (pick: (s: { isVisible: boolean; height: number }) => number) => pick({ isVisible: held.keyboard > 0, height: held.keyboard }),
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }) }));
// One element per drawn glyph, named, so a test reads which mark the screen asked for.
vi.mock('../../icons', () => ({
  Glyph: ({ name, color }: { name: string; color: string }) => <i data-glyph={name} data-color={color} />,
  ICON: { inline: 18, rail: 26 },
}));
vi.mock('../../workspaceLens', () => ({ LensNote: () => null, useWorkspaceLens: () => held.lens }));
vi.mock('../../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../parts', () => ({
  Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) => <button data-testid={testID} onClick={onPress}>{label}</button>,
}));
vi.mock('@piju/core/actions/write', () => ({
  completeTask: (db: unknown, tenantId: number, taskId: number) => {
    held.completeCalls.push({ tenantId, taskId });

    return Promise.resolve();
  },
}));
vi.mock('@piju/ui/components/app/plan/PlanCloseModal', () => ({
  PlanCloseModal: (props: Record<string, unknown>) => {
    held.close = props;

    return <p>plan-close-modal</p>;
  },
}));
vi.mock('../../state', () => ({
  useApp: () => ({
    locale: 'en', offline: held.offline, transport, today: '2026-09-24',
    touch: () => { held.touchCalls += 1; },
    // Honours the id: task 5 is local, anything else is not — the honest
    // "not found while online" path has no row to resolve.
    db: { all: (_sql: string, params: unknown[]) => Promise.resolve(params[0] === 5 ? [{ tenant_id: 7 }] :
      params[0] === 12 ? [{ tenant_id: 1 }, { tenant_id: 2 }] : []) },
  }),
}));

import { PlanCloseScreen } from '../PlanCloseScreen';

const FACTS = {
  day: '2026-09-24', closed: null, streak: 2, can_complete: true,
  totals: { planned_said: '2h planned' },
  done: { on_plan: [], off_plan: [] },
  unfinished: [{ task_id: 5, title: 'Write report', url: '/items/5', tomorrow_open: true }],
  unreached: [],
};

afterEach(() => {
  cleanup();
  held.calls = [];
  held.factsBody = null;
  held.close = null;
  held.completeCalls = [];
  held.touchCalls = 0;
  held.offline = false;
  held.lens = null;
  held.keyboard = 0;
});

it('says it needs a connection, and asks nothing, when offline', () => {
  held.offline = true;
  render(<PlanCloseScreen onClose={() => {}} />);

  expect(screen.getByText(taskDetailLabels('en').needsConnection)).toBeTruthy();
  expect(held.calls).toEqual([]);
});

it('reads /plan/close/facts?day= on open', async () => {
  held.factsBody = FACTS;
  render(<PlanCloseScreen onClose={() => {}} />);

  await waitFor(() => expect(held.calls).toEqual([{ method: 'GET', path: '/api/v1/plan/close/facts?day=2026-09-24', body: undefined }]));
  expect(held.close?.factsReady).toBe(true);
});

it('Close posts the day and note', async () => {
  held.factsBody = FACTS;
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');

  act(() => { (held.close?.onChangeNote as (v: string) => void)('a good day'); });
  (held.close?.onGo as () => void)();

  await waitFor(() => expect(held.calls.some((c) => c.method === 'POST' && c.path === '/api/v1/plan/close')).toBe(true));
  const post = held.calls.find((c) => c.path === '/api/v1/plan/close');
  expect(post?.body).toEqual({ day: '2026-09-24', note: 'a good day' });
});

it('Tomorrow posts /plan/close/tomorrow with the task and day', async () => {
  held.factsBody = FACTS;
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');

  (held.close?.onVerb as (id: number, verb: string) => void)(5, 'tomorrow');

  await waitFor(() => expect(held.calls.some((c) => c.path === '/api/v1/plan/close/tomorrow')).toBe(true));
  const post = held.calls.find((c) => c.path === '/api/v1/plan/close/tomorrow') as { body: { task_id: number; day: string } };
  expect(post.body.task_id).toBe(5);
  expect(post.body.day).toBe('2026-09-24');
});

it('Done queues task.complete, touches, and never posts /items/{id}/complete', async () => {
  held.factsBody = FACTS;
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');

  (held.close?.onVerb as (id: number, verb: string) => void)(5, 'done');

  await waitFor(() => expect(held.completeCalls).toEqual([{ tenantId: 7, taskId: 5 }]));
  expect(held.calls.some((c) => c.path.includes('/items/'))).toBe(false);
  expect(held.touchCalls).toBe(1);
});

it('Done uses the facts row workspace when another workspace has the same task id', async () => {
  held.factsBody = { ...FACTS, unfinished: [{ task_id: 12, tenant_id: 2, title: 'Studio twelve', url: '/items/12' }] };
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');
  (held.close?.onVerb as (id: number, verb: string, tenantId: number) => void)(12, 'done', 2);
  await waitFor(() => expect(held.completeCalls).toEqual([{ tenantId: 2, taskId: 12 }]));
});

it('Done on a task missing from the local store gives an honest refusal, not "needs a connection"', async () => {
  held.factsBody = {
    ...FACTS,
    unfinished: [{ task_id: 99, title: 'Ghost row', url: '/items/99', tomorrow_open: true }],
  };
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');

  (held.close?.onVerb as (id: number, verb: string) => void)(99, 'done');

  await waitFor(() => expect(held.close?.unfinished).toEqual(
    expect.arrayContaining([expect.objectContaining({ taskId: 99, refusal: 'Could not read this day.' })]),
  ));
  expect(held.completeCalls).toEqual([]);
  expect(held.touchCalls).toBe(0);
});

it('onOpenRow resolves the row tenant locally and calls onOpenTask, matching Shell\'s openTask shape', async () => {
  held.factsBody = FACTS;
  const opened: { tenantId: number; id: number }[] = [];
  render(<PlanCloseScreen onClose={() => {}} onOpenTask={(task) => opened.push(task)} />);
  await screen.findByText('plan-close-modal');

  (held.close?.onOpenRow as (id: number) => void)(5);

  await waitFor(() => expect(opened).toEqual([{ tenantId: 7, id: 5 }]));
});

it('passes no onOpenRow when onOpenTask is not given', async () => {
  held.factsBody = FACTS;
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');

  expect(held.close?.onOpenRow).toBeUndefined();
});

const FACTS_WITH_RUN = {
  ...FACTS,
  run: {
    task_id: 41, started_at: '2026-09-24T18:00:00+00:00', elapsed_seconds: 900, elapsed_minutes: 15,
    proposed_minutes: 15, unattended: false, paused: false, can_stop: true, title: 'Write report',
    said: 'A clock is still running on Write report.',
  },
};

// Z12: a lens that hides every row says so, and no longer shows the whole day's totals over an empty list.
it('under a lens that hides every row, shows the empty line and none of the totals', async () => {
  held.lens = 1;
  held.factsBody = { ...FACTS, unfinished: [{ task_id: 12, tenant_id: 2, title: 'Studio twelve', url: '/items/12' }] };
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');

  expect(held.close?.unfinished).toEqual([]);
  expect(held.close?.empty).toBe(true);
  expect(held.close?.totalsText).toBe('');
});

it('reads runCanStop off the facts, never hard-coded false', async () => {
  held.factsBody = FACTS_WITH_RUN;
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');

  expect(held.close?.run).toEqual(expect.objectContaining({ canStop: true, busy: false }));
});

it('Stop posts /timer/stop with the clock\'s own minutes and re-reads facts', async () => {
  held.factsBody = FACTS_WITH_RUN;
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');
  held.calls = [];

  (held.close?.onRunStop as () => void)();

  await waitFor(() => expect(held.calls.some((c) => c.path === '/api/v1/timer/stop')).toBe(true));
  const post = held.calls.find((c) => c.path === '/api/v1/timer/stop') as { body: Record<string, unknown> };
  expect(post.body).toEqual({ minutes: 15, entry_date: '2026-09-24', note: null, started_at: '2026-09-24T18:00:00+00:00' });
  await waitFor(() => expect(held.calls.some((c) => c.method === 'GET' && c.path.startsWith('/api/v1/plan/close/facts'))).toBe(true));
});

it('Discard posts /timer/discard with no body and re-reads facts', async () => {
  held.factsBody = FACTS_WITH_RUN;
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');
  held.calls = [];

  (held.close?.onRunDiscard as () => void)();

  await waitFor(() => expect(held.calls.some((c) => c.path === '/api/v1/timer/discard')).toBe(true));
  const post = held.calls.find((c) => c.path === '/api/v1/timer/discard') as { body: Record<string, unknown> };
  expect(post.body).toEqual({});
  await waitFor(() => expect(held.calls.some((c) => c.method === 'GET' && c.path.startsWith('/api/v1/plan/close/facts'))).toBe(true));
});

it('a malformed facts read shows day_close_failed, never "needs a connection"', async () => {
  held.factsBody = null; // factsFrom(null) -> null, drives the "read_ === null" branch
  render(<PlanCloseScreen onClose={() => {}} />);

  await waitFor(() => expect(screen.getByText('Could not read this day.')).toBeTruthy());
  expect(screen.queryByText(taskDetailLabels('en').needsConnection)).toBeNull();
});

it('a server-refused facts read shows the server\'s own error, never "needs a connection"', async () => {
  held.factsBody = 'error-500';
  render(<PlanCloseScreen onClose={() => {}} />);

  await waitFor(() => expect(screen.getByText('Server refused this day.')).toBeTruthy());
  expect(screen.queryByText(taskDetailLabels('en').needsConnection)).toBeNull();
});

it('re-reading facts after a Stop/Discard never overwrites a note the reader has typed', async () => {
  held.factsBody = FACTS_WITH_RUN;
  render(<PlanCloseScreen onClose={() => {}} />);
  await screen.findByText('plan-close-modal');

  act(() => { (held.close?.onChangeNote as (v: string) => void)('typed before stopping'); });
  // The next facts read would answer a DIFFERENT note if the server had one —
  // the reader's own text must survive the reload regardless.
  held.factsBody = { ...FACTS_WITH_RUN, closed: { closed_at: '2026-09-24 20:00:00', note: 'server note' } };

  (held.close?.onRunDiscard as () => void)();

  await waitFor(() => expect(held.calls.some((c) => c.path === '/api/v1/timer/discard')).toBe(true));
  await waitFor(() => expect(held.close?.noteValue).toBe('typed before stopping'));
});

it('hosts the modal bare: the screen is the container, with no scroller of its own', async () => {
  held.factsBody = FACTS;
  render(<PlanCloseScreen onClose={() => {}} />);

  await waitFor(() => expect(held.close?.factsReady).toBe(true));
  expect(held.close?.bare).toBe(true);
});

it('draws the run row\'s stop as a glyph, and the Go moon white on the accent', () => {
  held.factsBody = FACTS;
  render(<PlanCloseScreen onClose={() => {}} />);

  const icon = held.close?.icon as (name: string) => React.ReactNode;
  const { container } = render(<>{icon('fas fa-stop')}{icon('fas fa-moon')}{icon('fas fa-stopwatch')}</>);
  const drawn = [...container.querySelectorAll('i')].map((one) => [one.dataset.glyph, one.dataset.color]);

  expect(drawn.map(([name]) => name)).toEqual(['stop', 'evening', 'time']);
  expect(drawn[1][1]).toBe(colour.onAccent);
  expect(drawn[0][1]).toBe(colour.inkSoft);
});

it('offline is a centred block with no Retry, and failure offers Retry which reads again', async () => {
  held.offline = true;
  const offline = render(<PlanCloseScreen onClose={() => {}} />);

  expect(screen.getByTestId('plan-close-unavailable')).toBeTruthy();
  expect(screen.queryByText('Try again')).toBeNull();
  offline.unmount();

  held.offline = false;
  held.factsBody = 'error-500';
  render(<PlanCloseScreen onClose={() => {}} />);

  await waitFor(() => expect(screen.getByText('Try again')).toBeTruthy());
  held.factsBody = FACTS;
  act(() => { screen.getByText('Try again').click(); });

  await waitFor(() => expect(held.close?.factsReady).toBe(true));
  expect(held.calls.filter((call) => call.path.startsWith('/api/v1/plan/close/facts'))).toHaveLength(2);
});

it('follows a theme flip: the screen paints colour.paper, light then dark', () => {
  held.factsBody = FACTS;
  applyPalette('light', 'indigo', 'light');
  const { rerender } = render(<PlanCloseScreen onClose={() => {}} />);
  const root = () => getComputedStyle(screen.getByTestId('plan-close-screen')).backgroundColor;
  const light = root();

  applyPalette('dark', 'indigo', 'dark');
  rerender(<PlanCloseScreen onClose={() => {}} day="2026-09-24" />);

  expect(root()).not.toBe(light);
  applyPalette('light', 'indigo', 'light');
});

it('pads the foot by the home indicator, and by the keyboard while one is up — in the footer\'s white, not the screen\'s grey', () => {
  held.factsBody = FACTS;
  const { rerender } = render(<PlanCloseScreen onClose={() => {}} />);
  const pad = () => getComputedStyle(screen.getByTestId('plan-close-foot')).height;

  expect(pad()).toBe('34px');
  expect(getComputedStyle(screen.getByTestId('plan-close-screen')).paddingBottom).not.toBe('34px');
  expect(getComputedStyle(screen.getByTestId('plan-close-foot')).backgroundColor).not.toBe(getComputedStyle(screen.getByTestId('plan-close-screen')).backgroundColor);
  held.keyboard = 300;
  rerender(<PlanCloseScreen onClose={() => {}} day="2026-09-24" />);
  expect(pad()).toBe('300px');
});

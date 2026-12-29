// @vitest-environment jsdom
/**
 * Mobile web-parity F (D22): the weekly bookend reads `/plan/week/facts`,
 * saves intentions with `POST /plan/week/intentions`, toggles a held mark
 * with `.../intentions/held`, and closes with `.../close`. Offline draws the
 * offline line and sends nothing — except the OPEN editor, which reads the saved
 * `week_intentions` rows and saves through the queue (`setWeekIntentions`), so it
 * works with no connection (day-focus plan, P4).
 */
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { applyPalette } from '../../theme';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';

const held = vi.hoisted(() => ({
  offline: false,
  calls: [] as { method: string; path: string; body?: unknown }[],
  factsBody: null as unknown,
  open: null as null | Record<string, unknown>,
  close: null as null | Record<string, unknown>,
  notices: [] as string[],
  keyboard: 0,
  writes: [] as unknown[][],
  touched: 0,
  /** `weekIntentionsOf()`: the saved boxes, or `'error'` for a failed read. */
  saved: ['', '', '', '', ''] as string[] | 'error',
  reads: [] as string[],
  saveFails: false,
  /** `app.revision`, `app.syncNow()` calls, and a gate that holds the local read open. */
  revision: 0,
  syncs: 0,
  gate: null as null | Promise<void>,
}));

const transport = async (request: { method: string; path: string; body?: unknown }) => {
  held.calls.push({ method: request.method, path: request.path, body: request.body });

  if (request.path.startsWith('/api/v1/plan/week/facts')) {
    if (held.factsBody === 'error-500') return { status: 500, headers: {}, body: { error: 'Server refused this week.' } };

    return { status: 200, headers: {}, body: held.factsBody };
  }

  if (request.path === '/api/v1/plan/week/intentions') {
    return { status: 200, headers: {}, body: { success: true, intentions: [{ position: 1, title: 'Ship it', held: false }] } };
  }

  if (request.path === '/api/v1/plan/week/intentions/held') {
    return { status: 200, headers: {}, body: { success: true, intention: { held: true } } };
  }

  if (request.path === '/api/v1/plan/week/close') {
    return { status: 200, headers: {}, body: { success: true, closed_said: 'Closed.', streak: 4 } };
  }

  return { status: 404, headers: {}, body: { success: false } };
};

vi.mock('react-native', async () => ({ ...(await import('@piju/ui')) }));
vi.mock('react-native-keyboard-controller', () => ({
  useKeyboardState: (pick: (s: { isVisible: boolean; height: number }) => number) => pick({ isVisible: held.keyboard > 0, height: held.keyboard }),
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }) }));
vi.mock('../../icons', () => ({
  Glyph: ({ name, color }: { name: string; color: string }) => <i data-glyph={name} data-color={color} />,
  ICON: { inline: 18, rail: 26 },
}));
vi.mock('../../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../parts', () => ({
  Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) => <button data-testid={testID} onClick={onPress}>{label}</button>,
  useNotice: () => (message: string) => { held.notices.push(message); },
}));
vi.mock('@piju/ui/components/app/plan/PlanWeekOpenModal', () => ({
  PlanWeekOpenModal: (props: Record<string, unknown>) => {
    held.open = props;

    return <p>plan-week-open-modal</p>;
  },
}));
vi.mock('@piju/ui/components/app/plan/PlanWeekCloseModal', () => ({
  PlanWeekCloseModal: (props: Record<string, unknown>) => {
    held.close = props;

    return <p>plan-week-close-modal</p>;
  },
}));
const syncNow = async () => { held.syncs += 1; };
vi.mock('../../state', () => ({
  useApp: () => ({ locale: 'en', offline: held.offline, transport, today: '2026-09-21', db: 'db', revision: held.revision, syncNow, touch: () => { held.touched += 1; } }),
}));
vi.mock('@piju/core/actions/write', () => ({
  completeTask: async (...args: unknown[]) => { held.writes.push(['completeTask', ...args]); },
  setTaskFlags: async (...args: unknown[]) => { held.writes.push(['setTaskFlags', ...args]); },
  setWeekIntentions: async (...args: unknown[]) => {
    held.writes.push(['setWeekIntentions', ...args]);
    if (held.saveFails) throw new Error('No workspace is stored yet');
  },
}));
vi.mock('@piju/core/view/dayFocus', () => ({
  weekIntentionsOf: async (_db: unknown, monday: string) => {
    held.reads.push(monday);
    if (held.gate) await held.gate;
    if (held.saved === 'error') throw new Error('read failed');

    return held.saved;
  },
}));

import { PlanWeekScreen } from '../PlanWeekScreen';

const FACTS = {
  monday: '2026-09-21', is_current: true,
  intentions: [{ position: 1, title: 'Ship it', held: false }],
  days: [], totals: {}, goal: null, closed: null, streak: 1,
};

afterEach(() => {
  cleanup();
  held.calls = [];
  held.factsBody = null;
  held.open = null;
  held.close = null;
  held.notices = [];
  held.offline = false;
  held.keyboard = 0;
  held.writes = [];
  held.touched = 0;
  held.saved = ['', '', '', '', ''];
  held.reads = [];
  held.saveFails = false;
  held.revision = 0;
  held.syncs = 0;
  held.gate = null;
});

it('says it needs a connection, and asks nothing, when the close is opened offline', () => {
  held.offline = true;
  render(<PlanWeekScreen which="close" onClose={() => {}} />);

  expect(screen.getByText(taskDetailLabels('en').needsConnection)).toBeTruthy();
  expect(held.calls).toEqual([]);
});

it('reads /plan/week/facts?monday= on the close', async () => {
  held.factsBody = FACTS;
  render(<PlanWeekScreen which="close" onClose={() => {}} />);

  await waitFor(() => expect(held.calls).toEqual([{ method: 'GET', path: '/api/v1/plan/week/facts?monday=2026-09-21', body: undefined }]));
  expect(held.close?.factsReady).toBe(true);
  expect(held.reads).toEqual([]);
});

it('the open editor reads the saved rows, never the facts, and seeds its boxes from them', async () => {
  held.saved = ['Ship it', 'Rest', '', '', ''];
  render(<PlanWeekScreen which="open" monday="2026-09-14" onClose={() => {}} />);

  await waitFor(() => expect(held.open?.factsReady).toBe(true));
  expect(held.open?.values).toEqual(['Ship it', 'Rest', '', '', '']);
  expect(held.reads).toEqual(['2026-09-14']);
  expect(held.calls).toEqual([]);
});

it('the open editor works with no connection: its boxes seed, no online note, and Save queues the five lines whole and closes', async () => {
  held.offline = true;
  held.saved = ['Ship it', '', '', '', ''];
  const onClose = vi.fn();
  render(<PlanWeekScreen which="open" onClose={onClose} />);
  await waitFor(() => expect(held.open?.factsReady).toBe(true));

  expect(held.open?.values).toEqual(['Ship it', '', '', '', '']);
  expect(screen.queryByTestId('plan-week-unavailable')).toBeNull();
  expect(screen.queryByText(taskDetailLabels('en').needsConnection)).toBeNull();
  act(() => { (held.open?.onChangeLine as (i: number, v: string) => void)(2, 'Rest'); });
  (held.open?.onSave as () => void)();

  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(held.writes).toEqual([['setWeekIntentions', 'db', '2026-09-21', ['Ship it', '', 'Rest', '', '']]]);
  expect(held.touched).toBe(1);
  expect(held.notices).toEqual(['Saved.']);
  expect(held.calls).toEqual([]);
});

it('a failed local read leaves empty boxes and a live Save, with no error', async () => {
  held.saved = 'error';
  held.offline = true;
  const onClose = vi.fn();
  render(<PlanWeekScreen which="open" onClose={onClose} />);

  await waitFor(() => expect(held.open?.factsReady).toBe(true));
  expect(held.open?.values).toEqual(['', '', '', '', '']);
  expect(screen.queryByTestId('plan-week-unavailable')).toBeNull();
  act(() => { (held.open?.onChangeLine as (i: number, v: string) => void)(0, 'Start over'); });
  (held.open?.onSave as () => void)();

  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(held.writes).toEqual([['setWeekIntentions', 'db', '2026-09-21', ['Start over', '', '', '', '']]]);
});

it('a refused local save says save_failed and keeps the editor open, the draft intact', async () => {
  held.saveFails = true;
  const onClose = vi.fn();
  render(<PlanWeekScreen which="open" onClose={onClose} />);
  await waitFor(() => expect(held.open?.factsReady).toBe(true));
  act(() => { (held.open?.onChangeLine as (i: number, v: string) => void)(0, 'Keep me'); });
  (held.open?.onSave as () => void)();

  await waitFor(() => expect(screen.getByTestId('plan-week-error')).toBeTruthy());
  expect(onClose).not.toHaveBeenCalled();
  expect(held.touched).toBe(0);
  expect(held.open?.values).toEqual(['Keep me', '', '', '', '']);
  expect(held.open?.busy).toBe(false);
});

it('the held toggle posts one position', async () => {
  held.factsBody = FACTS;
  render(<PlanWeekScreen which="close" onClose={() => {}} />);
  await screen.findByText('plan-week-close-modal');

  (held.close?.onToggleHeld as (position: number, next: boolean) => void)(1, true);

  await waitFor(() => expect(held.calls.some((c) => c.path === '/api/v1/plan/week/intentions/held')).toBe(true));
  const post = held.calls.find((c) => c.path === '/api/v1/plan/week/intentions/held') as { body: { monday: string; position: number; held: boolean } };
  expect(post.body).toEqual({ monday: '2026-09-21', position: 1, held: true });
});

it('Close posts the week and note', async () => {
  held.factsBody = FACTS;
  render(<PlanWeekScreen which="close" onClose={() => {}} />);
  await screen.findByText('plan-week-close-modal');

  act(() => { (held.close?.onChangeNote as (v: string) => void)('good week'); });
  (held.close?.onGo as () => void)();

  await waitFor(() => expect(held.calls.some((c) => c.path === '/api/v1/plan/week/close')).toBe(true));
  const post = held.calls.find((c) => c.path === '/api/v1/plan/week/close') as { body: { monday: string; note: string } };
  expect(post.body).toEqual({ monday: '2026-09-21', note: 'good week' });
});

it('Save flashes week_open_saved, like the web, before closing', async () => {
  const onClose = vi.fn();
  render(<PlanWeekScreen which="open" onClose={onClose} />);
  await waitFor(() => expect(held.open?.factsReady).toBe(true));

  (held.open?.onSave as () => void)();

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(held.notices).toEqual(['Saved.']);
});

it('a Save pressed before the local read answers sends nothing, so it cannot wipe the stored lines', async () => {
  let release = () => {};
  held.gate = new Promise<void>((resolve) => { release = resolve; });
  held.saved = ['Ship it', 'Rest', '', '', ''];
  const onClose = vi.fn();
  render(<PlanWeekScreen which="open" onClose={onClose} />);
  await screen.findByText('plan-week-open-modal');

  expect(held.open?.factsReady).toBe(false);
  act(() => { (held.open?.onChangeLine as (i: number, v: string) => void)(0, 'typed'); });
  (held.open?.onSave as () => void)();
  await act(async () => { await Promise.resolve(); });

  expect(held.writes).toEqual([]);
  expect(onClose).not.toHaveBeenCalled();
  expect(held.open?.busy).toBe(false);

  release();
  await waitFor(() => expect(held.open?.factsReady).toBe(true));
  expect(held.open?.values).toEqual(['typed', '', '', '', '']);
});

it('online, the open editor pulls once and re-reads the rows after each pull, until a line is typed', async () => {
  held.saved = ['Old', '', '', '', ''];
  const { rerender } = render(<PlanWeekScreen which="open" onClose={() => {}} />);
  await waitFor(() => expect(held.open?.factsReady).toBe(true));
  expect(held.syncs).toBe(1);
  expect(held.open?.values).toEqual(['Old', '', '', '', '']);

  // A web edit lands with the pull: the revision moves and nothing was typed, so the boxes follow it.
  held.saved = ['Web edit', '', '', '', ''];
  held.revision = 1;
  rerender(<PlanWeekScreen which="open" onClose={() => {}} />);
  await waitFor(() => expect(held.open?.values).toEqual(['Web edit', '', '', '', '']));
  expect(held.syncs).toBe(1);

  // Once typed, a later pull never overwrites the draft.
  act(() => { (held.open?.onChangeLine as (i: number, v: string) => void)(1, 'Mine'); });
  held.saved = ['Newer web edit', '', '', '', ''];
  held.revision = 2;
  rerender(<PlanWeekScreen which="open" onClose={() => {}} />);
  await waitFor(() => expect(held.reads.length).toBe(3));
  await act(async () => { await Promise.resolve(); });
  expect(held.open?.values).toEqual(['Web edit', 'Mine', '', '', '']);
});

it('offline, the open editor opens from the local rows and asks the network nothing', async () => {
  held.offline = true;
  render(<PlanWeekScreen which="open" onClose={() => {}} />);
  await waitFor(() => expect(held.open?.factsReady).toBe(true));

  expect(held.syncs).toBe(0);
});

it('a malformed facts read shows week_close_failed, never "needs a connection"', async () => {
  held.factsBody = null;
  render(<PlanWeekScreen which="close" onClose={() => {}} />);

  await waitFor(() => expect(screen.getByText('Could not read this week.')).toBeTruthy());
  expect(screen.queryByText(taskDetailLabels('en').needsConnection)).toBeNull();
});

it('a server-refused facts read shows the server\'s own error, never "needs a connection"', async () => {
  held.factsBody = 'error-500';
  render(<PlanWeekScreen which="close" onClose={() => {}} />);

  await waitFor(() => expect(screen.getByText('Server refused this week.')).toBeTruthy());
  expect(screen.queryByText(taskDetailLabels('en').needsConnection)).toBeNull();
});

it('a typed intention line survives a transport blip (offline then back online), never overwritten (finding 9)', async () => {
  held.saved = ['Ship it', '', '', '', ''];
  const view = render(<PlanWeekScreen which="open" onClose={() => {}} />);
  await screen.findByText('plan-week-open-modal');

  act(() => { (held.open?.onChangeLine as (i: number, v: string) => void)(1, 'typed but not saved'); });
  expect(held.open?.values).toEqual(['Ship it', 'typed but not saved', '', '', '']);

  // A blip: offline, then back online — a reconnect must not re-seed the
  // lines from the server's own answer over what the reader typed.
  held.offline = true;
  view.rerender(<PlanWeekScreen which="open" onClose={() => {}} />);
  held.offline = false;
  view.rerender(<PlanWeekScreen which="open" onClose={() => {}} />);

  // The saved rows are read once; a blip re-reads nothing and overwrites nothing.
  expect(held.reads).toHaveLength(1);
  expect(held.open?.values).toEqual(['Ship it', 'typed but not saved', '', '', '']);
});

it('hosts both modals bare, with the chevrons and bookmark drawn through faGlyph', async () => {
  held.factsBody = FACTS;
  render(<PlanWeekScreen which="open" onClose={() => {}} />);

  await waitFor(() => expect(held.open?.factsReady).toBe(true));
  expect(held.open?.bare).toBe(true);

  const icon = held.open?.icon as (name: string) => React.ReactNode;
  const { container } = render(<>{icon('fas fa-chevron-up')}{icon('fas fa-chevron-down')}{icon('fas fa-bookmark')}</>);

  expect([...container.querySelectorAll('i')].map((one) => one.dataset.glyph)).toEqual(['collapse', 'expand', 'pin']);
  cleanup();
  render(<PlanWeekScreen which="close" onClose={() => {}} />);
  await waitFor(() => expect(held.close?.factsReady).toBe(true));
  expect(held.close?.bare).toBe(true);
});

it('offline is a centred block; a failed read offers Retry which reads again', async () => {
  held.offline = true;
  render(<PlanWeekScreen which="close" onClose={() => {}} />);
  expect(screen.getByTestId('plan-week-unavailable')).toBeTruthy();
  expect(screen.queryByText('Try again')).toBeNull();
  cleanup();

  held.offline = false;
  held.factsBody = 'error-500';
  render(<PlanWeekScreen which="close" onClose={() => {}} />);
  await waitFor(() => expect(screen.getByText('Try again')).toBeTruthy());

  held.factsBody = FACTS;
  act(() => { screen.getByText('Try again').click(); });
  await waitFor(() => expect(held.close?.factsReady).toBe(true));
  expect(held.calls.filter((call) => call.path.startsWith('/api/v1/plan/week/facts'))).toHaveLength(2);
});

it('pads the foot by the keyboard, and follows a theme flip', () => {
  held.factsBody = FACTS;
  applyPalette('light', 'indigo', 'light');
  const { rerender } = render(<PlanWeekScreen which="open" onClose={() => {}} />);
  const style = () => getComputedStyle(screen.getByTestId('plan-week-screen'));
  const light = style().backgroundColor;

  const foot = () => getComputedStyle(screen.getByTestId('plan-week-foot'));

  // In the footer's white, under it — not the screen's grey below it.
  expect(foot().height).toBe('34px');
  expect(foot().backgroundColor).not.toBe(light);
  held.keyboard = 280;
  applyPalette('dark', 'indigo', 'dark');
  rerender(<PlanWeekScreen which="open" monday="2026-09-21" onClose={() => {}} />);
  expect(foot().height).toBe('280px');
  expect(style().backgroundColor).not.toBe(light);
  applyPalette('light', 'indigo', 'light');
});

const REVIEW = {
  can_complete: true,
  overdue: [{ task_id: 7, tenant_id: 3, title: 'Send the invoice', url: '', said: '3 days late', tomorrow_open: true }],
  returning: [], stale: [],
  snooze_until: '2026-09-28', snooze_said: 'Until Mon 28 Sep', someday_label: 'Someday', someday_said: '',
};

type Review = { sections: { key: string; rows: { verbs: string[]; settled: string | null }[] }[]; onVerb(id: number, verb: string, tenant: number): void };

it('the review step lists the rows with the five verbs, and skips an empty review', async () => {
  held.factsBody = { ...FACTS, review: REVIEW };
  render(<PlanWeekScreen which="close" onClose={() => {}} />);
  await waitFor(() => expect((held.close?.review as Review | null)?.sections).toHaveLength(1));
  expect((held.close?.review as Review).sections[0].rows[0].verbs).toEqual(['done', 'tomorrow', 'snooze', 'someday', 'letgo']);

  cleanup();
  held.factsBody = { ...FACTS, review: { ...REVIEW, overdue: [] } };
  render(<PlanWeekScreen which="close" onClose={() => {}} />);
  await waitFor(() => expect(held.close?.factsReady).toBe(true));
  expect(held.close?.review).toBeNull();
});

it('Someday parks the task and Snooze sends the server\'s own date, both through the local store', async () => {
  held.factsBody = { ...FACTS, review: REVIEW };
  render(<PlanWeekScreen which="close" onClose={() => {}} />);
  await waitFor(() => expect(held.close?.review).toBeTruthy());

  await act(async () => { (held.close?.review as Review).onVerb(7, 'someday', 3); });
  await act(async () => { (held.close?.review as Review).onVerb(7, 'snooze', 3); });
  await act(async () => { (held.close?.review as Review).onVerb(7, 'done', 3); });

  expect(held.writes).toEqual([
    ['setTaskFlags', 'db', 3, 7, { parked: true }],
    ['setTaskFlags', 'db', 3, 7, { snoozed_until: '2026-09-28' }],
    ['completeTask', 'db', 3, 7],
  ]);
  await waitFor(() => expect((held.close?.review as Review).sections[0].rows[0].settled).not.toBeNull());
});

it('Tomorrow books through the day close endpoint without sending a day', async () => {
  held.factsBody = { ...FACTS, review: REVIEW };
  render(<PlanWeekScreen which="close" onClose={() => {}} />);
  await waitFor(() => expect(held.close?.review).toBeTruthy());

  await act(async () => { (held.close?.review as Review).onVerb(7, 'tomorrow', 3); });

  const call = held.calls.find((c) => c.path === '/api/v1/plan/close/tomorrow');
  expect(call?.body).toMatchObject({ task_id: 7 });
  expect(call?.body).not.toHaveProperty('day');
});

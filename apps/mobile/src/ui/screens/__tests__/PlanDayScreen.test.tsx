// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({
  app: null as any, now: 0, lens: null as number | null, os: 'android', failPlan: false,
  clock: null as any, backlog: null as any, menu: null as any, sheets: [] as any[], options: null as any,
  icons: {} as Record<string, any>, more: null as any, say: null as any, notice: null as any, focus: null as any,
  facts: null as any, events: null as any, alert: null as any, optionCalls: 0,
}));

vi.mock('../../icons', () => ({ Glyph: ({ name, color }: any) => <i data-glyph={name} data-color={color} />, ICON: { inline: 16, rail: 22 } }));
vi.mock('../../theme', () => ({
  colour: { paper: 'PAPER', onAccent: 'ON-ACCENT', ink: 'INK', lineStrong: 'LINE', inkSoft: 'SOFT', gold: 'GOLD', muted: 'MUTED' }, radius: {}, shadow: {}, space: {}, text: {},
  themed: (factory: () => unknown) => factory(),
}));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
vi.mock('../../workspaceLens', () => ({ LensNote: () => null, useWorkspaceLens: () => held.lens }));
// The phone's own source: Hermes has no crypto.getRandomValues, so a create
// that falls back to the system one throws on the device (seen on the simulator).
const deviceRandomBytes = vi.hoisted(() => vi.fn((length: number) => new Uint8Array(length)));
vi.mock('../../platform', () => ({ deviceRandomBytes }));
// What `parts.tsx` itself imports and the real tick never touches.
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../../haptics', () => ({ knock: vi.fn() }));
vi.mock('../../surface', () => ({ Chrome: () => null, useMaterial: () => ({}) }));
vi.mock('../../reduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('../../swipeOpen', () => ({ markClosed: vi.fn(), markOpen: vi.fn() }));
vi.mock('../../tabBarInset', () => ({ barClearance: () => 0 }));
// `toggleCard` and `completedTaskNews` are the real ones (over the real queued writes); only the hooks are held.
vi.mock('../../parts', async (original) => {
  const real: any = await original();

  return {
    useDone: () => held.say, useNotice: () => held.notice, useOpenFocus: () => held.focus,
    completedTaskNews: real.completedTaskNews,
    toggleCard: real.toggleCard,
    Button: ({ label, onPress, testID }: any) => <button onClick={onPress} data-testid={testID}>{label}</button>,
    Muted: ({ children }: any) => <span>{children}</span>,
  };
});
vi.mock('../../MoreMenu', () => ({
  HeaderIcon: (props: any) => { held.icons[props.testID] = props; return <button data-testid={props.testID} onClick={props.onPress} />; },
  MoreMenu: (props: any) => { held.more = props; return null; },
  headerButton: (label: string, icon: string, onPress: () => void) => ({ type: 'button', label, icon, onPress }),
  headerMenu: (groups: unknown, label: string, icon?: string) => ({ type: 'menu', groups, label, icon }),
}));
vi.mock('../../sheets/ContextMenu', () => ({
  CORNER: { x: 0, y: 0 },
  pointOf: () => undefined,
  ContextMenu: (props: any) => { held.menu = props; return null; },
}));
vi.mock('../../sheets/host', () => ({ useSheet: () => (props: any) => held.sheets.push(props) }));
vi.mock('../../sheets/CaptureSheet', () => ({ openCapture: vi.fn() }));
// `homeExtras` (the priority row's hook) also holds Home's own pieces; their dialogs and links reach native modules.
vi.mock('../../TaskActions', () => ({ confirmDelete: vi.fn() }));
vi.mock('../../openHref', () => ({ openHref: vi.fn() }));
vi.mock('../../useDeviceEvents', () => ({ useDeviceEvents: () => null }));
vi.mock('../calendarEvents', () => ({ useCalendarEvents: () => held.events }));
vi.mock('../PlanCloseScreen', () => ({
  planGlyph: () => null,
  Unavailable: ({ line, onRetry, retry, testID }: any) => <div data-testid={testID}>{line}{onRetry ? <button data-testid={`${testID}-retry`} onClick={onRetry}>{retry}</button> : null}</div>,
}));
vi.mock('../PlanClock', () => ({ PlanClock: (props: any) => { held.clock = props; return null; }, useNowMinute: () => held.now }));
vi.mock('@piju/ui/components/app/plan/PlanBacklog', async (original) => {
  const real: any = await original();

  return { ...real, PlanBacklog: (props: any) => { held.backlog = props; return real.PlanBacklog(props); } };
});
vi.mock('@piju/core/view/plan', async (original) => {
  const real: any = await original();

  return { ...real, planScreen: (...args: unknown[]) => (held.failPlan ? Promise.reject(new Error('read')) : real.planScreen(...args)) };
});
vi.mock('@piju/core/wire/online', async (original) => ({ ...(await original() as object), planFacts: (_t: unknown, day: string) => held.facts(day), post: vi.fn(async () => ({})) }));
vi.mock('@react-navigation/native', async () => {
  const ReactModule = await vi.importActual<typeof import('react')>('react');
  const nav = { setOptions: (options: object) => { held.optionCalls += 1; held.options = { ...held.options, ...options }; } };

  return { useNavigation: () => nav, useFocusEffect: (effect: () => void) => ReactModule.useEffect(effect, [effect]) };
});
vi.mock('react-native', async () => {
  const web: any = await import('react-native-web' as string);
  const ui: any = await import('@piju/ui');

  return { ...web, ...ui, Alert: { alert: (...args: unknown[]) => held.alert(...args) }, Platform: { ...web.Platform, get OS() { return held.os; } } };
});
vi.mock('../../state', async () => {
  const ReactModule = await vi.importActual<typeof import('react')>('react');

  return {
    useApp: () => held.app,
    useView: (read: (app: unknown) => Promise<unknown>, deps: readonly unknown[] = []) => {
      const [value, setValue] = ReactModule.useState<unknown>(null);

      ReactModule.useEffect(() => {
        let alive = true;

        void read(held.app).then((answer) => { if (alive) setValue(answer); });

        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [held.app.revision, ...deps]);

      return value;
    },
  };
});

import { freshDb } from '@piju/core/store/node';
import { rememberMe, rememberWorkspaces } from '@piju/core/store/store';
import { completeTask, reopenTask } from '@piju/core/actions/write';
import { homeLabels } from '@piju/ui/home-labels';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { PlanDayScreen } from '../PlanDayScreen';
import { openCapture } from '../../sheets/CaptureSheet';

const TODAY = '2026-10-01';
const TOMORROW = '2026-10-02';
const YESTERDAY = '2026-09-30';
const ME = 501;
const t = planCloseT('en');
const LABELS = { repeatTitle: 'Repeat' };

let db: Awaited<ReturnType<typeof freshDb>>;

beforeEach(async () => {
  db = await freshDb();
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' } as never);
  await rememberWorkspaces(db, [{ id: 7, name: 'Seven', is_default: true }, { id: 8, name: 'Eight', is_default: false }] as never);
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (7, 10, 'Board', 'team'), (8, 20, 'Other', 'team')");
  await db.run('insert into compose_prefs (id, work_start, work_end, chosen) values (1, 480, 1200, 1)');
  held.app = { db, today: TODAY, locale: 'en', clock: { time: () => '08:30' }, clockFormat: '24h', first: 1, me: ME, revision: 0, offline: false, transport: null, touch: vi.fn(), syncNow: vi.fn(async () => {}) };
  held.now = 510; held.lens = null; held.os = 'android'; held.failPlan = false;
  held.clock = null; held.backlog = null; held.menu = null; held.sheets = []; held.options = null; held.optionCalls = 0; held.icons = {}; held.more = null;
  held.say = vi.fn(); held.notice = vi.fn(); held.focus = vi.fn(); held.alert = vi.fn();
  held.facts = () => new Promise(() => {});
  held.events = { chipsFor: () => [], open: vi.fn(), any: false, blockMeta: {}, repeatLabels: null };
});

afterEach(() => cleanup());

const task = (tenant: number, id: number, title: string, due: string | null, minutes: number | null = null) =>
  db.run('insert into tasks (tenant_id, id, space_id, title, type, priority, assigned_to, due_date, duration_minutes) values (?, ?, ?, ?, \'task\', \'medium\', ?, ?, ?)',
    [tenant, id, tenant === 7 ? 10 : 20, title, ME, due, minutes]);
const block = (id: number, start: string, minutes: number, taskId: number | null = null, day = TODAY) =>
  db.run('insert into time_blocks (tenant_id, id, task_id, block_date, start_time, duration_minutes) values (7, ?, ?, ?, ?, ?)', [id, taskId, day, start, minutes]);
const queued = async (type: string) => (await db.all<{ args: string; tenant_id: number }>('select tenant_id, args from queue where type = ? order by seq', [type]))
  .map((row) => ({ tenant: row.tenant_id, ...JSON.parse(row.args) }));
const ready = async (): Promise<void> => { for (let i = 0; i < 4; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const props = { onOpen: vi.fn(), onOpenClose: vi.fn(), onOpenWeek: vi.fn(), onOpenAi: vi.fn(), onOpenRepeat: vi.fn() };
async function mount(over: Partial<React.ComponentProps<typeof PlanDayScreen>> = {}): Promise<any> {
  const all = { ...props, ...Object.fromEntries(Object.keys(props).map((key) => [key, vi.fn()])), ...over };

  render(<PlanDayScreen {...all} />);
  await ready();

  return all;
}
const sheet = () => held.sheets.at(-1);
const item = (groups: any[], key: string) => groups.flatMap((group) => group.items).find((one: any) => one.key === key);
const header = () => { render(<>{held.options.headerRight()}</>); return held.more.groups as any[]; };

it('books a Waiting row at the next free slot, once, in the card\'s workspace, and Undo takes it back', async () => {
  await task(7, 50, 'Write it up', TODAY, 90);
  await block(1, '09:00', 60);
  await mount();

  fireEvent.click(screen.getByTestId('plan-backlog-row-1-title'));
  await ready();
  expect(sheet().booking.heading).toBe('Write it up');
  // Finding 4: 08:30 now, 09:00-10:00 taken, 90 minutes wanted → 10:00.
  expect(sheet().value).toEqual({ due_date: TODAY, due_time: '10:00', duration_minutes: 90 });

  await act(() => sheet().onSet(sheet().value));
  expect(await queued('block.create')).toEqual([expect.objectContaining({ tenant: 7, task_id: 50, block_date: TODAY, start_time: '10:00', duration_minutes: 90 })]);
  expect(deviceRandomBytes).toHaveBeenCalled();
  const news = held.say.mock.calls[0][0];
  expect(news).toMatchObject({ tenantId: 7, id: 50, note: t('plan_drop_booked'), action: { label: t('move_undo') } });

  await act(async () => { news.action.run(); await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(await db.get('select id from time_blocks where task_id = 50')).toBeNull();
  expect(await queued('block.delete')).toEqual([expect.objectContaining({ tenant: 7, block_id: -1 })]);
});

it('refuses an off-step time and a past day with their sentences, and a booking tomorrow steps there', async () => {
  await task(7, 50, 'Write it up', TODAY, 30);
  await mount();
  fireEvent.click(screen.getByTestId('plan-backlog-row-1-title'));
  await ready();

  await expect(sheet().onSet({ due_date: TODAY, due_time: '10:02', duration_minutes: 30 })).rejects.toThrow(t('ai_plan_err_step'));
  await expect(sheet().onSet({ due_date: YESTERDAY, due_time: '10:00', duration_minutes: 30 })).rejects.toThrow(t('mobile_plan_past_day'));
  expect(await queued('block.create')).toEqual([]);

  await act(() => sheet().onSet({ due_date: TOMORROW, due_time: '10:00', duration_minutes: 30 }));
  await ready();
  expect(held.clock.shown).toBe(TOMORROW);
});

it('books the next free slot once however fast the second press', async () => {
  await task(7, 50, 'Write it up', TODAY, 30);
  await mount();

  act(() => held.backlog.onRowMenu(1));
  const slot = item(held.menu.groups, 'backlog-slot');
  await act(async () => { slot.onPress(); slot.onPress(); await new Promise((resolve) => setTimeout(resolve, 20)); });

  expect(await queued('block.create')).toHaveLength(1);
});

it('a block tap opens the menu: done, remove after the Alert, change time on the day and to another', async () => {
  await task(7, 50, 'Write it up', TODAY, 60);
  await block(1, '09:00', 60, 50);
  await mount();

  const open = () => { act(() => held.clock.onBlockMenu(1, { x: 5, y: 6 })); expect(held.menu.at).toEqual({ x: 5, y: 6 }); return held.menu.groups; };
  const done = item(open(), 'block-done');
  await act(async () => { done.onPress(); await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(await queued('block.complete')).toEqual([expect.objectContaining({ block_id: 1, done: true })]);

  act(() => item(open(), 'block-remove').onPress());
  expect(held.alert.mock.calls[0][0]).toBe(t('time_block_remove_confirm'));
  await act(async () => { held.alert.mock.calls[0][2][1].onPress(); await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(await queued('block.delete')).toEqual([expect.objectContaining({ block_id: 1 })]);
});

it('Change time resizes with its start on the day, and moves to another day', async () => {
  await task(7, 50, 'Write it up', TODAY, 60);
  await block(1, '09:00', 60, 50);
  await mount();

  act(() => held.clock.onBlockMenu(1, { x: 0, y: 0 }));
  act(() => item(held.menu.groups, 'block-change').onPress());
  expect(sheet().booking).toBeTruthy();
  await act(() => sheet().onSet({ due_date: TODAY, due_time: '09:30', duration_minutes: 60 }));
  expect(await queued('block.resize')).toEqual([expect.objectContaining({ block_id: 1, start_time: '09:30', duration_minutes: 60 })]);
  expect(await queued('block.move')).toEqual([]);

  await act(() => sheet().onSet({ due_date: TOMORROW, due_time: '09:30', duration_minutes: 60 }));
  expect(await queued('block.move')).toEqual([expect.objectContaining({ block_id: 1, block_date: TOMORROW, start_time: '09:30' })]);
  expect(await queued('block.resize')).toHaveLength(1);
});

it('still finds a block renumbered while its menu was open', async () => {
  await task(7, 50, 'Write it up', TODAY, 60);
  await block(-3, '09:00', 60, 50);
  await mount();

  act(() => held.clock.onBlockMenu(-3, { x: 0, y: 0 }));
  const done = item(held.menu.groups, 'block-done');
  await db.run('update time_blocks set id = 900 where id = -3');
  await act(async () => { done.onPress(); await new Promise((resolve) => setTimeout(resolve, 20)); });

  expect(await queued('block.complete')).toEqual([expect.objectContaining({ block_id: 900 })]);
});

it('a block dragged on the clock moves on the shown day, found as it stands now', async () => {
  await task(7, 50, 'Write it up', TODAY, 60);
  await block(-3, '09:00', 60, 50);
  await mount();

  const dragged = held.clock.blocks.find((one: any) => one.id === -3);
  await db.run('update time_blocks set id = 900 where id = -3');
  await act(async () => { held.clock.onMoveBlock(dragged, '10:30'); await new Promise((resolve) => setTimeout(resolve, 20)); });

  expect(await queued('block.move')).toEqual([expect.objectContaining({ tenant: 7, block_id: 900, block_date: TODAY, start_time: '10:30' })]);
  expect(await queued('block.resize')).toEqual([]);
  expect(held.app.touch).toHaveBeenCalled();
});

it('offers Repeat online with the feed\'s words, Stop only on a recurring block, and neither offline', async () => {
  await block(1, '09:00', 60);
  await block(2, '11:00', 60);
  const rule = { id: 4, frequency: 'weekly', interval: 1, weekdays: '1', ends_on: null };
  held.events = { ...held.events, repeatLabels: LABELS, blockMeta: { 2: { block_id: 2, block_task_do: false, recurrence: rule } } };
  held.app.transport = {};
  const shell = await mount();

  expect(item(held.clock.blockGroups(1), 'block-stop')).toBeUndefined();
  item(held.clock.blockGroups(1), 'block-repeat').onPress();
  expect(shell.onOpenRepeat).toHaveBeenCalledWith({ block: { id: 1 }, rule: null, labels: LABELS });
  expect(item(held.clock.blockGroups(2), 'block-stop')).toBeTruthy();
  expect(item(held.clock.blockGroups(2), 'block-repeat').label).toBe(t('time_block_recur_edit'));

  cleanup();
  held.app.transport = null;
  await mount();
  expect(item(held.clock.blockGroups(2), 'block-repeat')).toBeUndefined();
  expect(item(held.clock.blockGroups(2), 'block-stop')).toBeUndefined();
});

it('shows Retry when the day cannot be read, and Retry reads again', async () => {
  held.failPlan = true;
  await mount();
  expect(screen.getByText(t('desktop_plan_read_failed'))).toBeTruthy();

  held.failPlan = false;
  fireEvent.click(screen.getByTestId('plan-day-failed-retry'));
  await ready();
  expect(screen.queryByTestId('plan-day-failed')).toBeNull();
  expect(held.clock).not.toBeNull();
});

it('offline: every online ⋯ row is disabled and says why, and Close last week is absent', async () => {
  await mount();
  const groups = header();
  const why = taskDetailLabels('en').needsConnection;

  for (const key of ['plan-ai', 'plan-week-open', 'plan-week-close']) expect(item(groups, key)).toMatchObject({ disabled: true, detail: why });
  expect(item(groups, 'plan-week-last')).toBeUndefined();
});

it('online: the week rows open their reviews with nudges, and an answer about another day is dropped', async () => {
  held.app.transport = {};
  const bookend = { monday: '2026-09-28', isCurrent: true, openOffered: true, openNudge: true, closeOffered: true, closeNudge: false,
    lastMonday: '2026-09-21', lastOffered: true, lastNudge: true, line: null, more: 0 };
  held.facts = async (day: string) => ({ day, closeNudge: true, bookend, weekLine: null });
  const shell = await mount();
  const groups = header();

  expect(item(groups, 'plan-week-open').detail).toBe(t('week_open_nudge'));
  expect(item(groups, 'plan-week-last').detail).toBe(t('week_close_last_nudge'));
  item(groups, 'plan-week-open').onPress();
  item(groups, 'plan-week-close').onPress();
  item(groups, 'plan-week-last').onPress();
  expect(shell.onOpenWeek.mock.calls).toEqual([['open', '2026-09-28'], ['close', '2026-09-28'], ['close', '2026-09-21']]);
  // The moon, filled by the day's nudge.
  expect(held.icons['plan-close-open'].filled).toBe(true);
  // Android's ⋯ carries the week nudge too.
  expect(held.more.filled).toBe(true);

  cleanup();
  held.facts = async () => ({ day: YESTERDAY, closeNudge: true, bookend, weekLine: null });
  await mount();
  expect(item(header(), 'plan-week-open')).toBeUndefined();
});

it('draws the moon on today only, and the iOS items carry the nudge as a filled glyph', async () => {
  held.app.transport = {};
  held.facts = async (day: string) => ({ day, closeNudge: true, bookend: { monday: '2026-09-28', openOffered: false, closeOffered: false, lastOffered: false }, weekLine: null });
  held.os = 'ios';
  await mount();
  expect(held.options.unstable_headerRightItems().map((one: any) => one.icon)).toEqual(['moon.fill', undefined]);

  fireEvent.click(screen.getByTestId('plan-day-stepper-next'));
  await ready();
  expect(held.options.unstable_headerRightItems().map((one: any) => one.type)).toEqual(['menu']);
});

it('on a past day a row tap opens no sheet', async () => {
  await task(7, 50, 'Write it up', TODAY, 30);
  await mount({ day: YESTERDAY });

  fireEvent.click(screen.getByTestId('plan-backlog-row-1-title'));
  await ready();
  expect(held.sheets).toEqual([]);
});

it('lists only the lens\'s workspace', async () => {
  await task(7, 50, 'Mine here', TODAY);
  await task(8, 60, 'Elsewhere', TODAY);
  held.lens = 7;
  await mount();

  const titles = Object.values(held.backlog.backlog as Record<string, { title: string }[]>).flat().map((row) => row.title);
  expect(titles).toEqual(['Mine here']);
});

it('keeps the backlog filter across Day → Waiting → Day', async () => {
  await task(7, 50, 'Write it up', TODAY);
  await mount();

  fireEvent.click(screen.getByTestId('plan-day-segment-waiting'));
  fireEvent.change(screen.getByTestId('plan-backlog-filter-box'), { target: { value: 'write' } });
  fireEvent.click(screen.getByTestId('plan-day-segment-day'));
  fireEvent.click(screen.getByTestId('plan-day-segment-waiting'));

  expect((screen.getByTestId('plan-backlog-filter-box') as HTMLInputElement).value).toBe('write');
  expect(screen.getByTestId('plan-day-clock').style.display).toBe('none');
});

it('an empty hour opens quick add at that time only: the length is the stored default\'s', async () => {
  await mount();

  held.clock.onCreateAt('10:15');
  expect(openCapture).toHaveBeenCalledWith(null, null, TODAY, { time: '10:15' });
});

it('does not re-set the header on a re-render with the same props', async () => {
  const all = { ...props, ...Object.fromEntries(Object.keys(props).map((key) => [key, vi.fn()])) };
  const view = render(<PlanDayScreen {...all} />);
  await ready();

  const settled = held.optionCalls;

  expect(settled).toBeGreaterThan(0);
  for (let i = 0; i < 3; i += 1) view.rerender(<PlanDayScreen {...all} />);
  await ready();
  expect(held.optionCalls).toBe(settled);
});

it('keeps the last facts answer through a refocus on the same day', async () => {
  held.app.transport = {};
  held.facts = async (day: string) => ({ day, closeNudge: true, bookend: { monday: '2026-09-28', openOffered: false, closeOffered: false, lastOffered: false }, weekLine: null });

  const all = { ...props, ...Object.fromEntries(Object.keys(props).map((key) => [key, vi.fn()])) };
  const view = render(<PlanDayScreen {...all} />);
  await ready();
  header();
  expect(held.icons['plan-close-open'].filled).toBe(true);

  // A refocus asks again (a new transport re-runs the effect) and the answer has not come yet.
  held.facts = () => new Promise(() => {});
  held.app = { ...held.app, transport: {} };
  view.rerender(<PlanDayScreen {...all} />);
  await ready();
  header();
  expect(held.icons['plan-close-open'].filled).toBe(true);
});

/**
 * Today's top priority (dev-docs/2026-10-19-home-week-and-day-focus.md, Q7): `DayPriorityRow` above the week line, today only,
 * from this device's own rows — offline included — saved and ticked through the same writes as Home.
 */
const words = homeLabels('en').dayFocus;
const priority = (title: string, taskId: number | null = null) =>
  db.run('insert into day_priorities (day, title, task_id, task_tenant_id) values (?, ?, ?, ?)', [TODAY, title, taskId, taskId === null ? null : 7]);

it('draws the priority row on today only, from the local store with no connection', async () => {
  await priority('Ship the report');
  await mount();

  expect(screen.getByTestId('plan-day-priority-priority').textContent).toContain('Ship the report');
  cleanup();

  await mount({ day: TOMORROW });
  expect(screen.queryByTestId('plan-day-priority-priority')).toBeNull();
});

it('saves a sentence as a queued day.priority for the device’s today, and keeps the stored link', async () => {
  await task(7, 5, 'Quarterly report', null);
  await priority('Ship it', 5);
  await mount();

  fireEvent.click(screen.getByTestId('plan-day-priority-priority-said'));
  fireEvent.change(await screen.findByPlaceholderText(words.placeholder), { target: { value: 'Ship it today' } });
  fireEvent.click(screen.getByTestId('plan-day-priority-priority-save'));
  await ready();

  expect(await queued('day.priority')).toEqual([expect.objectContaining({ tenant: 7, day: TODAY, title: 'Ship it today', task_id: 5 })]);
  expect(held.app.touch).toHaveBeenCalled();
});

it('ticks the linked task through the shared path, completing it in its workspace and raising the banner, once per tap however fast', async () => {
  await task(7, 5, 'Quarterly report', null);
  await priority('Ship it', 5);
  await mount();

  const tick = screen.getByTestId('plan-day-priority-priority-tick');

  fireEvent.click(tick);
  fireEvent.click(tick);
  await ready();

  expect(await queued('task.complete')).toEqual([expect.objectContaining({ tenant: 7, task_id: 5 })]);
  expect(held.say).toHaveBeenCalledOnce();
  expect(held.say.mock.calls[0][0]).toMatchObject({ tenantId: 7, id: 5 });
});

it('draws the check glyph in a done priority tick, and a muted flag until a priority is set', async () => {
  await mount();
  expect(document.querySelector('[data-glyph="priority"]')?.getAttribute('data-color')).toBe('MUTED');
  cleanup();

  await task(7, 5, 'Quarterly report', null);
  await db.run("update tasks set completed_at = '2026-10-01 08:00:00' where tenant_id = 7 and id = 5");
  await priority('Ship it', 5);
  await mount();

  expect(document.querySelector('[data-glyph="priority"]')?.getAttribute('data-color')).toBe('GOLD');
  expect(screen.getByTestId('plan-day-priority-priority-tick').querySelector('[data-glyph="tick"]')?.getAttribute('data-color')).toBe('ON-ACCENT');
});

it('a tap after the write settled but before the re-read landed completes nothing twice', async () => {
  await task(7, 5, 'Quarterly report', null);
  await priority('Ship it', 5);
  await mount();

  const tick = screen.getByTestId('plan-day-priority-priority-tick');

  fireEvent.click(tick);
  await ready();
  // `touch` is a spy here: the row still reads `done: false`, as it does in the gap before the re-read.
  fireEvent.click(tick);
  await ready();

  expect(await queued('task.complete')).toHaveLength(1);
  expect(held.say).toHaveBeenCalledOnce();
});

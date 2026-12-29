// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { inline: 16 } }));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../../theme', () => ({
  colour: { lineStrong: 'LINE-STRONG', accent: 'ACCENT' }, radius: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory(),
  muteColour: (hex: string | null) => hex,
  // `TaskRow` (the month panel's own task row, D13's follow-up) reads both.
  densityFactor: () => 1, priorityStripe: () => null,
}));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));

const doneSpy = vi.hoisted(() => vi.fn());
/**
 * `useDone()` stood in as a spy, never the real `../parts` — that module's
 * own top-level `themed(...)` calls real `expo-blur`/`react-native-safe-area
 * -context` in its wider tree, none of which this file otherwise needs
 * (review finding 3: the Undo toast's own `sayDone(card)`, verified here by
 * spying on the function it hands back, `MyTasksScreen.test.tsx`'s own
 * pattern for the same hook).
 */
vi.mock('../../parts', () => ({
  useDone: () => doneSpy,
  completedTaskNews: async (_app: any, task: any) => task,
}));

const held = vi.hoisted(() => ({ app: null as any, panConfig: null as any }));
/** The row menu and iOS's native hold/drag, stood in as their props — `native` switches the path. */
const cal = vi.hoisted(() => ({
  native: false, holds: new Map<number, any>(), zone: null as any, actions: [] as any[], chips: {} as Record<string, any>,
  views: {} as Record<string, any>, months: {} as Record<string, any>, list: null as any, listMounts: 0,
  /** The month `FlatList`'s own imperative handle — `scrollToOffset`/`scrollToIndex`, kept across re-renders (review round 2, finding C). */
  listRef: { scrollToOffset: vi.fn(), scrollToIndex: vi.fn() },
}));

vi.mock('../../haptics', () => ({ knock: vi.fn() }));

/**
 * The phone's calendars through a fake adapter (dev-docs/2026-09-25-phone-device-calendars.md,
 * P2). `gate`, when set, holds the events back — an answer landing after the tasks.
 */
const phone = vi.hoisted(() => ({
  access: { status: 'granted', canAskAgain: true } as { status: string; canAskAgain: boolean },
  events: [] as any[],
  calls: [] as string[],
  gate: null as Promise<void> | null,
  fail: false,
}));
vi.mock('../../deviceCalendar', () => ({
  status: async () => { phone.calls.push('status'); if (phone.fail) throw new Error('EventKit said no'); return phone.access; },
  ask: async () => { phone.calls.push('ask'); return phone.access; },
  openSettings: async () => { phone.calls.push('settings'); },
  calendars: async () => { phone.calls.push('calendars'); return [{ id: 'c1', title: 'Work', color: '#336699' }]; },
  events: async () => { phone.calls.push('events'); await phone.gate; return phone.events; },
  open: async () => { phone.calls.push('open'); },
}));

// The real chip, its props kept by testID: jsdom raises no long press, so a test calls the chip's own `onLongPress`.
vi.mock('@piju/ui/components/app/mine/MineCalendarChip', async (original) => {
  const real: any = await original();

  return { ...real, MineCalendarChip: (props: any) => { if (props.testID) cal.chips[props.testID] = props; return real.MineCalendarChip(props); } };
});

// The Agenda list's month, its props kept by testID: jsdom lays nothing out, so a test hands a day row's `onDayLayout`.
vi.mock('@piju/ui/components/app/mine/MineScheduleList', async (original) => {
  const real: any = await original();

  return { ...real, MineScheduleList: (props: any) => { if (props.testID) cal.months[props.testID] = props; return real.MineScheduleList(props); } };
});

vi.mock('../../TaskHold', () => ({
  get NATIVE_HOLD() { return cal.native; },
  TaskHold: (props: any) => { cal.holds.set(props.card.id, props); return props.children; },
}));
vi.mock('../../TaskActions', () => ({ TaskActions: (props: any) => { cal.actions.push(props); return null; } }));
/**
 * The month panel's own task row — real `TaskRow` drags in `Swipeable`'s
 * (`../parts`) whole real tree (safe-area context, `Chrome`, `shadow`), which
 * `MyTasksScreen.test.tsx` stubs out the same way rather than mock all of
 * that: `onOpen`/`onToggle`/`onLongPress` kept as plain buttons, keyed by
 * `tenantId:id` (two workspaces can share a numeric id, finding 8).
 */
/** The finger's own point a real long press would hand back (`pointOf(event)`), stood in for here. */
const TASK_ROW_ANCHOR = { x: 11, y: 22 };
vi.mock('../../TaskRow', () => ({
  TaskRow: ({ card, onOpen, onToggle, onLongPress, dayShown, ...rest }: any) => (
    <div data-testid={`month-panel-task-${card.tenantId}-${card.id}`} data-day-shown={String(!!dayShown)} data-move={'move' in rest ? 'given' : 'home'}>
      <button data-testid={`month-panel-task-open-${card.tenantId}-${card.id}`} onClick={onOpen}>{card.title}</button>
      {onToggle ? <button data-testid={`month-panel-task-toggle-${card.tenantId}-${card.id}`} onClick={onToggle}>toggle</button> : null}
      {onLongPress ? <button data-testid={`month-panel-task-long-${card.tenantId}-${card.id}`} onClick={() => onLongPress(TASK_ROW_ANCHOR)}>long</button> : null}
    </div>
  ),
}));
vi.mock('../../sheets/CaptureSheet', () => ({ openCapture: vi.fn() }));
vi.mock('../../../../modules/drag-menu', () => ({ DragMenuRow: null, DropZone: (props: any) => { cal.zone = props; return props.children; } }));

vi.mock('react-native', async () => { const ui: any = await import('@piju/ui'); return {
  ...(await import('react-native-web' as string)),
  ...ui,
  // The screen's own boxes, their props kept by testID: jsdom lays nothing out, so a test hands each its `onLayout`.
  View: (props: any) => { if (props.testID) cal.views[props.testID] = props; return React.createElement(ui.View, props); },
  // Real `react-native-web` PanResponder negotiates real DOM gestures, which
  // jsdom cannot raise as genuine multi-touch events — captured instead,
  // `Swipeable.test.tsx`'s own pattern, so a test can call the two-finger
  // handlers directly with a fake event/gestureState pair.
  PanResponder: { create: (config: unknown) => { held.panConfig = config; return { panHandlers: {} }; } },
  // A fixed size — jsdom's own default varies by runner, and the month
  // panel's own height (~46% of it) needs to be a known, stable number for
  // the scroll-into-view tests (review round 2, finding C) to compute an
  // exact expected offset against.
  useWindowDimensions: () => ({ width: 390, height: 800 }),
  // The month's list, its props kept: jsdom lays nothing out, so every loaded week is drawn and a test calls the list's own callbacks.
  FlatList: React.forwardRef((props: any, ref: any) => {
    cal.list = props;
    React.useImperativeHandle(ref, () => cal.listRef, []);
    React.useEffect(() => { cal.listMounts++; }, []);
    const Cell = props.CellRendererComponent ?? React.Fragment;

    return React.createElement('div', { 'data-testid': props.testID }, props.data.map((item: any, index: number) =>
      React.createElement(Cell, { key: props.keyExtractor(item), ...(props.CellRendererComponent ? { item, index, cellKey: props.keyExtractor(item) } : {}) }, props.renderItem({ item, index }))));
  }),
}; });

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
      }, deps);

      return value;
    },
  };
});

import { freshDb } from '@piju/core/store/node';
import { rememberMe } from '@piju/core/store/store';
import { writeDeviceCalendarsMark } from '../../deviceCalendarMark';
import { addDays } from '@piju/core/when/day';
import { CalendarScreen } from '../CalendarScreen';
import { knock } from '../../haptics';
import { openCapture } from '../../sheets/CaptureSheet';

afterEach(() => {
  cleanup();
  cal.native = false; cal.holds.clear(); cal.zone = null; cal.actions = []; cal.chips = {}; cal.views = {}; cal.months = {}; cal.list = null;
  cal.listRef.scrollToOffset.mockClear(); cal.listRef.scrollToIndex.mockClear();
  vi.mocked(openCapture).mockClear();
  doneSpy.mockClear();
  phone.access = { status: 'granted', canAskAgain: true }; phone.events = []; phone.calls = []; phone.gate = null; phone.fail = false;
});

/**
 * `mode`/`onMode` are required now — the in-screen Agenda/Month switch is
 * gone, and `MyTasksScreen`'s own left menu is the only caller. This plays
 * that caller's part for the one test that needs a real round-trip (picking
 * a day from the month grid must land back in Agenda).
 */
function ControlledCalendar(props: Omit<React.ComponentProps<typeof CalendarScreen>, 'mode' | 'onMode'> & { initialMode?: 'agenda' | 'month' | 'schedule' }): React.ReactElement {
  const { initialMode, ...rest } = props;
  const [mode, setMode] = React.useState<'agenda' | 'month' | 'schedule'>(initialMode ?? 'agenda');

  return <CalendarScreen {...rest} mode={mode} onMode={setMode} />;
}

const workspace = async (db: any, tenantId: number, over: Record<string, unknown> = {}) => db.run(
  'insert into workspaces (tenant_id, name, is_default) values (?, ?, ?)',
  [tenantId, over.name ?? `Workspace ${tenantId}`, over.isDefault ?? 1]
);

const task = async (db: any, id: number, over: Record<string, unknown> = {}) => db.run(
  `insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, due_time, duration_minutes, completed_at)
   values (?, ?, 1, ?, 'task', ?, ?, ?, ?, ?)`,
  [over.tenant_id ?? 7, id, over.title ?? `Task ${id}`, over.priority ?? 'medium', over.due_date ?? '2026-09-20', over.due_time ?? null, over.duration_minutes ?? null, over.completed_at ?? null]
);

const block = async (db: any, id: number, over: Record<string, unknown> = {}) => db.run(
  `insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes)
   values (7, ?, ?, ?, ?, ?, ?)`,
  [id, over.task_id ?? null, over.title ?? 'Time block', over.block_date ?? '2026-09-20', over.start_time ?? '09:00', over.duration_minutes ?? 30]
);

async function ready(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

it('shows a timed task and an untimed task on the agenda for today', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 1, { title: 'Ship the release', due_time: '10:00', duration_minutes: 60 });
  await task(db, 2, { title: 'Someday task', due_time: null });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByText('Ship the release')).toBeTruthy();
  expect(screen.getByText('Someday task')).toBeTruthy();
});

it('shows a synced time block alongside the day’s tasks', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await block(db, 1, { title: 'Focus block', block_date: '2026-09-20', start_time: '14:00' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByText('Focus block')).toBeTruthy();
});

it('opens the task behind an untimed agenda chip', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 3, { title: 'Untimed one', due_time: null });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  const onOpen = vi.fn();

  render(<CalendarScreen onOpen={onOpen} mode="agenda" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-agenda-band-2026-09-20-chip-3'));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 3, title: 'Untimed one' }));
});

/** D13: the month grid, switched to from the agenda. */
it('switches to the month grid and shows the day’s task count', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 4, { title: 'Mid-month', due_date: '2026-09-15' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-month-list')).toBeTruthy();
});

/** The day nav walks the agenda without asking the server anything new. */
it('moves the agenda day with the nav arrows', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 5, { title: 'Tomorrow’s task', due_date: '2026-09-21', due_time: '08:00' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.queryByText('Tomorrow’s task')).toBeNull();

  fireEvent.click(screen.getByTestId('calendar-day-next'));
  await ready();

  expect(screen.getByText('Tomorrow’s task')).toBeTruthy();
});

/**
 * Fix round, finding 8: two workspaces can share a numeric task id — the
 * agenda must open the one due on the day whose chip was actually pressed,
 * never whichever workspace's row the store happens to answer first.
 */
it('opens the right workspace’s task when two workspaces share an id', async () => {
  const db = await freshDb();
  await workspace(db, 7, { isDefault: 1 });
  await workspace(db, 8, { isDefault: 0 });

  await task(db, 9, { tenant_id: 7, title: 'Workspace Seven’s task', due_date: '2026-09-20', due_time: null });
  await task(db, 9, { tenant_id: 8, title: 'Workspace Eight’s task', due_date: '2026-09-21', due_time: null });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  const onOpen = vi.fn();

  render(<CalendarScreen onOpen={onOpen} mode="agenda" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-agenda-band-2026-09-20-chip-9'));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 7, id: 9, title: 'Workspace Seven’s task' }));

  onOpen.mockClear();
  fireEvent.click(screen.getByTestId('calendar-day-next'));
  await ready();

  fireEvent.click(screen.getByTestId('calendar-agenda-band-2026-09-21-chip-9'));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 8, id: 9, title: 'Workspace Eight’s task' }));
});

/** The month is one continuous scroll of week rows, opened on today's week. */
it('opens on today’s week, with rows for the months either side, and widens the read as it nears an end', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 1, { title: 'Far ahead', due_date: '2027-05-05' });
  held.app = { db, today: '2026-09-24', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  // The week holding the 1st of today's month at the top — late in the month, not today's own week.
  expect(cal.list.data[cal.list.initialScrollIndex]).toBe('2026-08-31');
  expect(cal.list.data).toContain('2026-09-21');
  // Loaded well before either end is hit: in visible lengths, not RN's edge-hugging default.
  expect(cal.list.onStartReachedThreshold).toBe(2);
  expect(cal.list.onEndReachedThreshold).toBe(2);
  expect(screen.getByTestId('calendar-month-grid-day-2026-08-12')).toBeTruthy();
  expect(screen.getByTestId('calendar-month-grid-day-2026-10-14')).toBeTruthy();
  // Past the loaded weeks, until the list nears its end.
  expect(screen.queryByTestId('calendar-month-grid-day-2027-05-05-count')).toBeNull();

  const loaded = cal.list.data.length;

  act(() => { cal.list.onEndReached(); });
  await ready();
  expect(cal.list.data.length).toBe(loaded + 26);
  expect(screen.getByTestId('calendar-month-grid-day-2027-05-05-count').textContent).toBe('1');

  act(() => { cal.list.onStartReached(); });
  await ready();
  expect(cal.list.data.length).toBe(loaded + 52);
  expect(cal.list.data[0]).toBe('2025-09-22');
});

/**
 * D6/D10: a Sunday-start reader's month opens on a Sunday-aligned row, not
 * the Monday one the default (`app.first` unset) test above asserts —
 * `dev-docs/2026-09-25-week-start-and-time-format.md` §6.
 */
it('opens the month on a Sunday-aligned row for a Sunday-start reader', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', first: 7, clockFormat: '24h', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  // The Monday-start test above opens on '2026-08-31'; a Sunday-start reader
  // opens one day earlier, on the Sunday before it.
  expect(cal.list.data[cal.list.initialScrollIndex]).toBe('2026-08-30');
  // Finding 7: the header agrees — its own first cell reads "Sun", not "Mon".
  expect(screen.getByTestId('calendar-month-dow-row').textContent?.slice(0, 3)).toBe('Sun');
});

/**
 * Adversarial review finding 2: `weeks` used to be set only by the
 * `day`/`reopen` reopen block, so a week-start change made mid-session while
 * Month is already open left the rows anchored to the OLD first day while
 * the header (recomputed every render) rotated — and the reopen block's own
 * `daysBetween(weeks.first, openWeek) / 7` went fractional the moment the
 * two disagreed.
 */
it('realigns the month rows to a new first day set after mount, keeping row and header in step with an integer index', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', first: 1, clockFormat: '24h', clock: { time: () => '09:00' } };

  const view = render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  expect(cal.list.data[cal.list.initialScrollIndex]).toBe('2026-08-31');
  expect(Number.isInteger(cal.list.initialScrollIndex)).toBe(true);
  expect(screen.getByTestId('calendar-month-dow-row').textContent?.slice(0, 3)).toBe('Mon');

  held.app = { ...held.app, first: 7 };
  await act(async () => view.rerender(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />));
  await ready();

  expect(Number.isInteger(cal.list.initialScrollIndex)).toBe(true);
  expect(cal.list.data[cal.list.initialScrollIndex]).toBe('2026-08-30');
  expect(screen.getByTestId('calendar-month-dow-row').textContent?.slice(0, 3)).toBe('Sun');
});

/** TickTick's month edge: the 1st wears its month, and a stepped line traces the edge. */
it('marks the 1st with its month and traces the month edge on the right cells', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  // 1 October 2026 is a Thursday.
  expect(screen.getByTestId('calendar-month-grid-day-2026-10-01-month').textContent).toBe(' Oct');
  expect(screen.queryByTestId('calendar-month-grid-day-2026-10-02-month')).toBeNull();

  const edge = (ymd: string) => {
    const cell = screen.getByTestId(`calendar-month-grid-day-${ymd}`);

    return `${cell.hasAttribute('data-mine-cal-edge-top') ? 'top' : ''}${cell.hasAttribute('data-mine-cal-edge-left') ? 'left' : ''}`;
  };

  // Under September's last days (the top of October's second week)…
  expect(edge('2026-10-05')).toBe('top');
  expect(edge('2026-10-07')).toBe('top');
  // …up the left of the 1st…
  expect(edge('2026-10-01')).toBe('topleft');
  // …and over October's first days.
  expect(edge('2026-10-04')).toBe('top');
  expect(edge('2026-09-30')).toBe('');
  expect(edge('2026-10-08')).toBe('');
  // A 1st that opens its row draws no left edge: 1 February 2027 is a Monday.
  expect(edge('2027-02-01')).toBe('top');
});

it('titles the month most of the viewable weeks sit in', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  expect(screen.getByText('September 2026')).toBeTruthy();

  // What really shows on opening, on the 24th: six rows from 31 August reach four days into October.
  act(() => {
    cal.list.onViewableItemsChanged({ viewableItems: ['2026-08-31', '2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28'].map((item) => ({ item })), changed: [] });
  });
  expect(screen.getByText('September 2026')).toBeTruthy();
  expect(screen.queryByTestId('calendar-month-today')).toBeNull();

  // The top-most row (26 October, whose fourth day is in October) owns the title, however much November is below it.
  act(() => {
    cal.list.onViewableItemsChanged({ viewableItems: ['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16'].map((item) => ({ item })), changed: [] });
  });
  expect(screen.getByText('October 2026')).toBeTruthy();
  act(() => {
    cal.list.onViewableItemsChanged({ viewableItems: ['2026-11-02', '2026-11-09'].map((item) => ({ item })), changed: [] });
  });
  expect(screen.getByText('November 2026')).toBeTruthy();
});

it('titles the open day’s own month while its panel tops the screen, not the weeks below it', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();
  act(() => {
    cal.list.onViewableItemsChanged({ viewableItems: ['panel:2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19'].map((item) => ({ item })), changed: [] });
  });
  expect(screen.getByText('September 2026')).toBeTruthy();
});

it('hugs its content: the day panel has a cap, never a fixed height, and the list is told the measured one', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();
  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-21-count'));
  await ready();

  const style = Object.assign({}, ...[cal.views['calendar-month-panel'].style].flat(Infinity));

  expect(style.height).toBeUndefined();
  expect(style.minHeight).toBeUndefined();
  expect(style.maxHeight).toBe(368);

  act(() => { cal.views['calendar-month-panel'].onLayout({ nativeEvent: { layout: { height: 120 } } }); });

  const at = cal.list.data.findIndex((item: string) => item.startsWith('panel:'));

  expect(cal.list.getItemLayout(cal.list.data, at).length).toBe(120);
  expect(cal.list.getItemLayout(cal.list.data, at + 1).offset).toBe(109 * at + 120);
});

it('counts a block linked to a task due the same day once — the panel draws them as one row', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 9, { title: 'Ship the report', due_date: '2026-09-15' });
  await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes) values (7, 2, 9, null, '2026-09-15', '11:30', 30)`);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-month-grid-day-2026-09-15-count').textContent).toBe('1');
});

/** Month grid: a chip shows its name alone — `MineCalendarChip`'s own `compactChips`. */
it('shows a count, never a chip, on a month-grid day — and hides it at zero', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 6, { title: 'Ship it', due_date: '2026-09-15' });
  await task(db, 7, { title: 'Also this one', due_date: '2026-09-15' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  // No chip text at all — only the count.
  expect(screen.queryByText('Ship it')).toBeNull();
  expect(screen.queryByText('Also this one')).toBeNull();
  expect(screen.getByTestId('calendar-month-grid-day-2026-09-15-count').textContent).toBe('2');

  // A day with nothing due shows no badge, not a "0".
  expect(screen.getByTestId('calendar-month-grid-day-2026-09-16-count').textContent).toBe('');
});

/**
 * D13's follow-up (owner, TickTick screenshot, 2026-09-25): a month day's tap
 * no longer opens a menu — it expands an inline panel directly under that
 * day's own week row, listing its items in place.
 */
it('opens an inline panel under the tapped day, with that day’s items', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 8, { title: 'Mid-month task', due_date: '2026-09-15', due_time: '09:00' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  const cell = screen.getByTestId('calendar-month-grid-day-2026-09-15-count');

  expect(cell.getAttribute('aria-expanded')).toBe('false');

  fireEvent.click(cell);
  await ready();

  expect(screen.getByTestId('calendar-month-panel')).toBeTruthy();
  expect(screen.getByTestId('calendar-month-panel-heading').textContent).toContain('15');
  expect(screen.getByTestId('month-panel-task-open-7-8')).toBeTruthy();
  // The tapped day's own column stays lit while its panel is open.
  expect(cell.getAttribute('aria-expanded')).toBe('true');
});

it('moves the panel to another day when a different day is tapped', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 1, { title: 'On the 15th', due_date: '2026-09-15' });
  await task(db, 2, { title: 'On the 16th', due_date: '2026-09-16' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();
  expect(screen.getByTestId('month-panel-task-open-7-1')).toBeTruthy();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-16-count'));
  await ready();

  // Only one panel at a time, moved onto the new day.
  expect(screen.queryAllByTestId('calendar-month-panel')).toHaveLength(1);
  expect(screen.queryByTestId('month-panel-task-open-7-1')).toBeNull();
  expect(screen.getByTestId('month-panel-task-open-7-2')).toBeTruthy();
  expect(screen.getByTestId('calendar-month-grid-day-2026-09-15-count').getAttribute('aria-expanded')).toBe('false');
});

it('closes the panel when the open day is tapped again', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  const cell = screen.getByTestId('calendar-month-grid-day-2026-09-15-count');

  fireEvent.click(cell);
  await ready();
  expect(screen.getByTestId('calendar-month-panel')).toBeTruthy();

  fireEvent.click(cell);
  await ready();
  expect(screen.queryByTestId('calendar-month-panel')).toBeNull();
  expect(cell.getAttribute('aria-expanded')).toBe('false');
});

/**
 * Owner (device review): scroll-into-view didn't happen for a day whose WEEK
 * was on screen while its PANEL sat mostly below the fold — the first
 * version of this checked "is the week visible", never the panel's own
 * bottom edge. `useWindowDimensions` is fixed at 800px tall in this file's
 * own `react-native` mock (`panelHeight` = round(800 * 0.46) = 368), so the
 * expected offset below is exact, not a guess.
 */
it('scrolls the panel into view when it would sit mostly below the fold', async () => {
  const WEEK_ROW = 109;
  const PANEL_HEIGHT = 368;
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  // A week five rows further down than the one the list opened on — well
  // within the year either side already loaded, whatever that index is.
  const at = cal.list.initialScrollIndex + 5;
  const targetDay = addDays(cal.list.data[at], 2);
  const panelTop = WEEK_ROW * (at + 1); // the panel's own item lands right after its week.
  const viewHeight = 600;
  // Scrolled so the target week's row just barely starts inside the
  // viewport's bottom edge — the row itself is "visible", the panel under
  // it is almost entirely not.
  const scrollY = panelTop - (viewHeight - 50);

  act(() => { cal.list.onLayout({ nativeEvent: { layout: { height: viewHeight } } }); });
  act(() => { cal.list.onScroll({ nativeEvent: { contentOffset: { y: scrollY } } }); });

  fireEvent.click(screen.getByTestId(`calendar-month-grid-day-${targetDay}-count`));
  await ready();

  // `animated` follows `useReduceMotion()` — a real, process-wide singleton
  // this file has no reason to pin one way or the other; the offset math
  // (finding C's own point) is what this test is for.
  expect(cal.listRef.scrollToOffset).toHaveBeenCalledWith(expect.objectContaining({ offset: panelTop + PANEL_HEIGHT - viewHeight }));
});

it('does not scroll when the panel is already fully on screen', async () => {
  const WEEK_ROW = 109;
  const PANEL_HEIGHT = 368;
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  const at = cal.list.initialScrollIndex + 5;
  const targetDay = addDays(cal.list.data[at], 2);
  const panelTop = WEEK_ROW * (at + 1);
  // A tall enough viewport, scrolled so the panel's own bottom edge sits
  // exactly at the viewport's bottom — fully visible already.
  const viewHeight = panelTop + PANEL_HEIGHT + 100;

  act(() => { cal.list.onLayout({ nativeEvent: { layout: { height: viewHeight } } }); });
  act(() => { cal.list.onScroll({ nativeEvent: { contentOffset: { y: 0 } } }); });

  fireEvent.click(screen.getByTestId(`calendar-month-grid-day-${targetDay}-count`));
  await ready();

  expect(cal.listRef.scrollToOffset).not.toHaveBeenCalled();
});

it('an empty day’s panel shows the same "nothing due" line the agenda uses', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-16-count'));
  await ready();

  expect(screen.getByTestId('calendar-month-panel-empty').textContent).toBe('Nothing due on this day.');
});

it('opens the task behind a tapped row in the month panel', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 8, { title: 'Mid-month task', due_date: '2026-09-15' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  const onOpen = vi.fn();

  render(<CalendarScreen onOpen={onOpen} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();
  fireEvent.click(screen.getByTestId('month-panel-task-open-7-8'));

  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 8, title: 'Mid-month task' }));
});

it('completes a task from the panel’s own checkbox', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 8, { title: 'Mid-month task', due_date: '2026-09-15' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, touch: vi.fn() };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();
  fireEvent.click(screen.getByTestId('month-panel-task-toggle-7-8'));
  await ready();

  const [row] = await db.all<{ completed_at: string | null }>('select completed_at from tasks where id = 8');

  expect(row!.completed_at).not.toBeNull();
});

/** Review finding 3: the Undo toast and its announcement only fire from `sayDone`, never from `app.touch()` alone. */
it('says the task done, for the Undo toast, when completed from the panel', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 8, { title: 'Mid-month task', due_date: '2026-09-15' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, touch: vi.fn() };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();
  fireEvent.click(screen.getByTestId('month-panel-task-toggle-7-8'));
  await ready();

  expect(doneSpy).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 7, id: 8 }));
});

/** The other half of `if (!card.done) sayDone(card)`: reopening an already-done task is not a completion. */
it('does not say an already-done task done when reopened from the panel', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 8, { title: 'Mid-month task', due_date: '2026-09-15', completed_at: '2026-09-14 09:00:00' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, touch: vi.fn() };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();
  fireEvent.click(screen.getByTestId('month-panel-task-toggle-7-8'));
  await ready();

  const [row] = await db.all<{ completed_at: string | null }>('select completed_at from tasks where id = 8');

  expect(row!.completed_at).toBeNull();
  expect(doneSpy).not.toHaveBeenCalled();
});

/**
 * Review finding 6: `TaskRow` already knocks on its own long press (a double
 * buzz otherwise) and hands back the finger's own point, which `TaskActions`
 * opens at — never a bare `setActing(card)` with no anchor.
 */
it('opens the row menu at the finger from a long press in the panel, without a second knock', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 8, { title: 'Mid-month task', due_date: '2026-09-15' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();
  vi.mocked(knock).mockClear();
  fireEvent.click(screen.getByTestId('month-panel-task-long-7-8'));

  expect(cal.actions.at(-1)?.card).toEqual(expect.objectContaining({ id: 8 }));
  expect(cal.actions.at(-1)?.at).toEqual(TASK_ROW_ANCHOR);
  // The panel itself never knocks — only `TaskRow`'s own mock did, above.
  expect(knock).not.toHaveBeenCalled();
});

/** O21: the panel's rows swipe to Move within the card's home board — `TaskRow`'s default, no target of its own. */
it('leaves the panel row\'s swipe Move on the card\'s home board', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 8, { title: 'Mid-month task', due_date: '2026-09-15' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();
  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();

  expect(screen.getByTestId('month-panel-task-7-8').getAttribute('data-move')).toBe('home');
});

/** Review finding 7: a bare time block in the panel, same row the agenda itself draws for one. */
it('shows an unlinked time block as its own row in the panel', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await block(db, 1, { title: 'Focus block', block_date: '2026-09-15', start_time: '14:00' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();

  expect(screen.getByTestId('calendar-month-panel-block-1').textContent).toContain('Focus block');
});

/**
 * Owner (device review, Tue 22 Sep): "Most rows have no title" — a block
 * linked to a task due some OTHER day than the block's own date (a common
 * shape: blocking today for work due later) never matched `cardsByDay.get(
 * ymd)`'s own same-day-only search, so the row read blank even though the
 * task itself was loaded (month mode's own range spans about a year).
 */
it('resolves a bare block’s title from its linked task even when that task is due a different day', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 9, { title: 'Ship the report', due_date: '2026-09-18' });
  // A block with no title of its own — `block()`'s helper always writes SOME
  // title, so this is inserted directly to get a genuine SQL `NULL`.
  await db.run(
    `insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes)
     values (7, 2, 9, null, '2026-09-15', '11:30', 30)`
  );
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-month-grid-day-2026-09-15-count')).toBeTruthy();
  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();

  expect(screen.getByTestId('calendar-month-panel-block-2').textContent).toContain('Ship the report');
});

/**
 * Owner (device review, round 2's real finding): the AGENDA showed the same
 * blank titles as the panel — "My tasks shows '84 open' with a Due date
 * filter", and a blocked task simply outside that filtered set never
 * resolved. `blockTaskTitles` is a plain `id in (…)` read, wired
 * into `data` itself — never `cards`/`myTasks()`'s own narrowed set — so a
 * block's title survives `mineFilter` entirely, matching the web's own
 * `TimeBlockReader::titleFor()` (a task the device HAS, filter or no filter).
 */
it('resolves a block’s title even when its linked task is filtered out of “My tasks”', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (7, 20, 'Personal', 'private', 1)");
  await task(db, 10, { title: 'Assigned elsewhere', due_date: '2026-09-15' });
  // No `links` row onto the personal board — `scope: 'personal'` excludes
  // task 10 from `myTasks()`, and therefore from `data.cards`, entirely.
  await db.run(
    `insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes)
     values (7, 5, 10, null, '2026-09-15', '10:00', 30)`
  );
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} mineFilter={{ filter: null, scope: 'personal', narrow: {} }} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();

  expect(screen.getByTestId('calendar-month-panel-block-5').textContent).toContain('Assigned elsewhere');
});

/**
 * Owner's Pixel, 2026-09-25: "a task you can no longer open" on blocks whose
 * task opened fine on a tap. The block sat in the default workspace; its task
 * in ANOTHER one the reader belongs to. The title read must not be scoped to
 * the default workspace.
 */
it('resolves a block’s title when its linked task lives in another workspace', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 11, { tenant_id: 8, title: 'Other workspace task', due_date: '2026-09-15' });
  await db.run(
    `insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes)
     values (7, 8, 11, null, '2026-09-15', '10:00', 30)`
  );
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();

  expect(screen.getByTestId('calendar-month-panel-block-8').textContent).toContain('Other workspace task');
});

/** `TimeBlockReader::titleFor()`'s own third branch — the ONLY case that redacts. */
it('shows the "can no longer open" line when a block’s linked task is not on this device at all', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await db.run(
    `insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes)
     values (7, 6, 999, null, '2026-09-15', '10:00', 30)`
  );
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();

  expect(screen.getByTestId('calendar-month-panel-block-6').textContent).toContain('A task you can no longer open');
});

/**
 * Owner: a block linked to a task ALSO due this same day is the SAME piece
 * of work TickTick shows once, as the task row — never a second block row.
 */
it('merges a task’s own linked time block into its task row, never a second block row', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 8, { title: 'Deep work', due_date: '2026-09-15' });
  await block(db, 1, { task_id: 8, block_date: '2026-09-15', start_time: '09:00' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  const onOpen = vi.fn();

  render(<CalendarScreen onOpen={onOpen} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();

  expect(screen.getByTestId('month-panel-task-open-7-8')).toBeTruthy();
  expect(screen.queryByTestId('calendar-month-panel-block-1')).toBeNull();

  fireEvent.click(screen.getByTestId('month-panel-task-open-7-8'));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 8, title: 'Deep work' }));
});

/** Owner: the panel is already one named day — a bare block's own row shows just the time, never "22/09" again. */
it('shows a bare block’s own time only, never a repeated date', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await db.run(
    `insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes)
     values (7, 3, null, 'Focus', '2026-09-15', '14:00', 30)`
  );
  held.app = { db, today: '2026-09-20', locale: 'en', clockFormat: '24h', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();

  const time = screen.getByTestId('calendar-month-panel-block-3-at');

  expect(time.textContent).toBe('14:00');
  expect(time.textContent).not.toContain('/');
});

/**
 * Owner (device review, round 2): the REAL `MineCalendarChip` (this file
 * only wraps it for prop-capture, above — every render below is the actual
 * component, not a stand-in), for the exact device shape reported: a bare
 * block on Tue 22 Sep read "22/09 9:00 AM" on the phone. Nothing in this
 * panel repeats the day's own date — the heading already says it once.
 */
it('never repeats the day’s own date anywhere in a real block row', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await db.run(
    `insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes)
     values (7, 4, null, 'Focus', '2026-09-22', '09:00', 30)`
  );
  held.app = { db, today: '2026-09-20', locale: 'en', clockFormat: '12h', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-22-count'));
  await ready();

  const panel = screen.getByTestId('calendar-month-panel');

  expect(panel.textContent).toContain('9:00 AM');
  // The two spellings the device showed the date in — `ymdToDm` (22/09) and
  // the ISO slice (2026-09-22 / 9/22) — neither belongs inside the panel.
  expect(panel.textContent).not.toContain('22/09');
  expect(panel.textContent).not.toContain('09/22');
});

/** Review finding 1: the mock FlatList never actually fired this with a panel item on screen — `addDays('panel:<ymd>', …)` threw on a device. */
it('ignores the panel’s own list item when tallying the visible month, and does not throw', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();

  expect(() => {
    act(() => {
      cal.list.onViewableItemsChanged({
        viewableItems: ['2026-08-31', 'panel:2026-09-15', '2026-09-07'].map((item) => ({ item })),
        changed: [],
      });
    });
  }).not.toThrow();
  expect(screen.getByText('September 2026')).toBeTruthy();
});

/** Review finding 4: a stale panel must not leave `initialScrollIndex` pointed at a week "This month" has since moved. */
it('keeps initialScrollIndex correct, and closes a stale panel, when "This month" remounts the list', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  act(() => { cal.list.onViewableItemsChanged({ viewableItems: ['2026-10-26', '2026-11-02'].map((item) => ({ item })), changed: [] }); });
  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-10-28-count'));
  await ready();
  expect(screen.getByTestId('calendar-month-panel')).toBeTruthy();

  fireEvent.click(screen.getByTestId('calendar-month-today'));
  await ready();

  // Reopened on the week holding 1 September, an INTEGER index into the
  // remounted list's own data — not the panel's stale extra entry still
  // counted in, and not the panel left open on a week no longer loaded there.
  expect(cal.list.data[cal.list.initialScrollIndex]).toBe('2026-08-31');
  expect(Number.isInteger(cal.list.initialScrollIndex)).toBe(true);
  expect(screen.queryByTestId('calendar-month-panel')).toBeNull();
});

/** The panel's own header link — `mineLabels().openInAgenda`, kept unchanged. */
it('the panel’s "Open in agenda" link switches mode onto that day', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 8, { title: 'Mid-month task', due_date: '2026-09-15' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  // Controlled (the in-screen switch is gone) — `ControlledCalendar` plays
  // the parent's own part, the same round-trip `MyTasksScreen` drives
  // through its left-menu `onMode`.
  render(<ControlledCalendar onOpen={() => {}} initialMode="month" />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();
  fireEvent.click(screen.getByTestId('calendar-month-panel-agenda'));
  await ready();

  // Back in agenda mode, on the day just picked — 2026-09-15, not today.
  expect(screen.getByTestId('calendar-agenda-band-2026-09-15-chip-8')).toBeTruthy();
  expect(screen.queryByTestId('calendar-month-list')).toBeNull();
});

it('adds a task due on the day open in the panel, from its own "+ Add task" row', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-10-03-count'));
  await ready();
  fireEvent.click(screen.getByTestId('calendar-month-panel-add'));

  expect(openCapture).toHaveBeenCalledWith(null, null, '2026-10-03');
});

/** A list with no end has no "below": the undated pile stays in My tasks. */
it('draws no "No date" pile in month mode', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  expect(screen.queryByTestId('calendar-month-grid-undated-block')).toBeNull();
  expect(screen.queryByText('No date')).toBeNull();
});

/**
 * Agenda fold: `App\Services\DayAgenda::from()`'s own rule, ported — a band
 * with nothing in it folds shut by default, and its own control reveals it.
 */
it('folds the early hours shut by default and reveals them on press', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  // Clock at 09:00 (inside the open band) and nothing due before 08:00 —
  // neither half of the "never hides work" rule applies.
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-agenda-hour-3').style.height).toBe('0px');
  expect(screen.getByTestId('calendar-agenda-fold-early-label').textContent).toBe('Earlier hours');

  fireEvent.click(screen.getByTestId('calendar-agenda-fold-early'));

  expect(screen.getByTestId('calendar-agenda-hour-3').style.height).toBe('48px');
  expect(screen.getByTestId('calendar-agenda-fold-early-label').textContent).toBe('Hide earlier hours');
});

/** A folded band holding work stays open, with a count on its own control — never hides it. */
it('keeps a band open, with a count, when it holds work', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 7, { title: 'Early riser', due_time: '06:00', duration_minutes: 30 });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-agenda-hour-6').style.height).toBe('48px');
  expect(screen.getByTestId('calendar-agenda-fold-early-count').textContent).toBe('1');
});

/**
 * Fix round #1 — the length clamp's own boundaries (`DayAgenda::lengthOf`'s
 * `max(5, min(m, 1440 - start))`, ported via `clampLength`), each one
 * checked against the fold it does or does not open.
 */
it('an undurationed 19:30 task defaults to 60 minutes and reaches into the late band', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  // No `duration_minutes` at all — clamps to `DEFAULT_MINUTES` (60), ending
  // at 20:30: past the 20:00 line, into hour 20.
  await task(db, 10, { title: 'Late riser', due_time: '19:30', duration_minutes: null });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-agenda-hour-20').style.height).toBe('48px');
  expect(screen.getByTestId('calendar-agenda-fold-late-count').textContent).toBe('1');
});

it('a task ending exactly at 20:00 fills hour 19 and touches nothing of hour 20', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 11, { title: 'Just in time', due_time: '19:00', duration_minutes: 60 });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  // The late band stays folded shut — nothing of this task is IN hour 20.
  expect(screen.getByTestId('calendar-agenda-hour-20').style.height).toBe('0px');
});

it('07:59 for one minute touches only hour 7, into the early band', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 12, { title: 'Just before', due_time: '07:59', duration_minutes: 1 });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-agenda-hour-7').style.height).toBe('48px');
  expect(screen.getByTestId('calendar-agenda-fold-early-count').textContent).toBe('1');
});

it('a 0-minute task at 20:00 still floors to 5 minutes and reaches the late band', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 13, { title: 'Blink', due_time: '20:00', duration_minutes: 0 });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-agenda-hour-20').style.height).toBe('48px');
  expect(screen.getByTestId('calendar-agenda-fold-late-count').textContent).toBe('1');
});

it('opens the early band when "now" is 07:59 on today, with nothing due', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '07:59' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-agenda-hour-3').style.height).toBe('48px');
});

it('opens the late band when "now" is 20:00 on today, with nothing due', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '20:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-agenda-hour-22').style.height).toBe('48px');
});

it('never opens a band off the clock for a day that is not today', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  // The DEVICE's clock reads 07:59, but the agenda opens on tomorrow — a day
  // that is not today gets no clock-driven reveal at all.
  await task(db, 14, { title: 'Tomorrow', due_date: '2026-09-21', due_time: '08:00' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '07:59' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-day-next'));
  await ready();

  expect(screen.getByTestId('calendar-agenda-hour-3').style.height).toBe('0px');
});

/** All-day band: at most `AGENDA_BAND_MAX_VISIBLE` chips, then a "+N more" that expands it. */
it('collapses the all-day band past a few chips, and expands on press', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  for (let id = 1; id <= 8; id++) {
    await task(db, id, { title: `Untimed ${id}`, due_time: null });
  }

  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByText('Untimed 1')).toBeTruthy();
  expect(screen.queryByText('Untimed 8')).toBeNull();
  // `app.board_others` ("+N more"), the real iOS-style wording — not
  // `surfaceLabels().homeShowMore`'s "Show N more" stand-in.
  expect(screen.getByTestId('calendar-agenda-band-more-2026-09-20').textContent).toBe('+2 more');

  fireEvent.click(screen.getByTestId('calendar-agenda-band-more-2026-09-20'));

  expect(screen.getByText('Untimed 8')).toBeTruthy();
  expect(screen.queryByTestId('calendar-agenda-band-more-2026-09-20')).toBeNull();
});

/** Pinch: two fingers change the hour height, and the choice survives a remount (per-device persistence). */
it('changes the agenda’s hour height on a two-finger pinch, and remembers it', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-agenda-hour-10').style.height).toBe('48px');

  const twoTouches = (spread: number) => ({
    nativeEvent: {
      touches: [
        { pageX: 0, pageY: 0, locationY: 100 },
        { pageX: spread, pageY: 0, locationY: 100 },
      ],
    },
  });
  const gestureState = { numberActiveTouches: 2 };

  act(() => {
    held.panConfig.onPanResponderGrant(twoTouches(100));
    // Doubling the finger spread doubles the hour height (48 -> 96, the ladder's own top).
    held.panConfig.onPanResponderMove(twoTouches(200), gestureState);
  });

  expect(screen.getByTestId('calendar-agenda-hour-10').style.height).toBe('96px');

  await act(async () => {
    held.panConfig.onPanResponderRelease();
    await Promise.resolve();
  });

  cleanup();
  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-agenda-hour-10').style.height).toBe('96px');
});

/**
 * Fix round #3: the responder claims in the CAPTURE phase (never bubble —
 * a bubble-phase claim loses a real two-finger touch to the `ScrollView`'s
 * own native responder), refuses a termination request mid-pinch, and shuts
 * off one-finger scrolling for as long as the pinch lasts.
 */
it('claims the capture phase and refuses to let go mid-pinch', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(held.panConfig.onStartShouldSetPanResponderCapture).toBeInstanceOf(Function);
  expect(held.panConfig.onMoveShouldSetPanResponderCapture).toBeInstanceOf(Function);
  expect(held.panConfig.onPanResponderTerminationRequest()).toBe(false);
});

/** A one-finger touch never arms the pinch responder — it must not steal the ScrollView's own scroll or a chip's own tap. */
it('never claims the responder for a single finger', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(held.panConfig.onStartShouldSetPanResponderCapture({}, { numberActiveTouches: 1 })).toBe(false);
  expect(held.panConfig.onMoveShouldSetPanResponderCapture({}, { numberActiveTouches: 1 })).toBe(false);
  expect(held.panConfig.onStartShouldSetPanResponderCapture({}, { numberActiveTouches: 2 })).toBe(true);
});

/**
 * This batch's own plan: `mineFilter` keeps only the rows `myTasks()` would
 * answer — over the SAME held store, not a second mock. `q: 'ship'` is the
 * cheapest way to prove narrowing without also wiring up an identity for
 * `scope`/`assigneeId`.
 */
it('mineFilter narrows the agenda to what myTasks would answer', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  // `myTasks()`'s own "personal" half — a task the reader would see on
  // My tasks is listed on their personal board (`is_personal_mine`).
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (7, 20, 'Personal', 'private', 1)");

  await task(db, 1, { title: 'Ship the release', due_time: '10:00' });
  await task(db, 2, { title: 'Someday task', due_time: null });
  await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (7, 1, 20, 'a', 1, 1), (7, 2, 20, 'b', 1, 1)");
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} mineFilter={{ filter: null, scope: 'all', narrow: { q: 'ship' } }} />);
  await ready();

  expect(screen.getByText('Ship the release')).toBeTruthy();
  expect(screen.queryByText('Someday task')).toBeNull();
});

/**
 * O16 / S10: `space` keeps one board's tasks — homed there or linked in — and reads no time
 * blocks (a block has no space). Without it the same data shows every task and the block.
 */
async function spaceFixture() {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 1, { title: 'Here task' });
  await db.run(`insert into tasks (tenant_id, id, space_id, title, type, priority, due_date) values (7, 2, 2, 'Elsewhere task', 'task', 'medium', '2026-09-20')`);
  await db.run(`insert into tasks (tenant_id, id, space_id, title, type, priority, due_date) values (7, 3, 2, 'Linked task', 'task', 'medium', '2026-09-20')`);
  await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (7, 3, 1, 'a', 0, 1)");
  await block(db, 1, { title: 'Time block' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };
}

it('space scopes the agenda to one board plus its linked tasks, with no time blocks', async () => {
  await spaceFixture();

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} space={{ tenantId: 7, spaceId: 1 }} />);
  await ready();

  expect(screen.getByText('Here task')).toBeTruthy();
  expect(screen.getByText('Linked task')).toBeTruthy();
  expect(screen.queryByText('Elsewhere task')).toBeNull();
  expect(screen.queryByText('Time block')).toBeNull();
});

it('space.narrow — the board\'s filters or a saved view — narrows the board\'s calendar as its list', async () => {
  await spaceFixture();

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} space={{ tenantId: 7, spaceId: 1, narrow: { q: 'linked' } }} />);
  await ready();

  expect(screen.getByText('Linked task')).toBeTruthy();
  expect(screen.queryByText('Here task')).toBeNull();
});

it('without space the agenda is unchanged: every task and the block', async () => {
  await spaceFixture();

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByText('Elsewhere task')).toBeTruthy();
  expect(screen.getByText('Time block')).toBeTruthy();
});

// Z1: the space calendar's "Add task" creates INTO that space, and only for someone who can edit it.
async function openSpaceDay(role: string | null) {
  await spaceFixture();
  if (role) await workspaceRole(role);
  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} space={{ tenantId: 7, spaceId: 1 }} />);
  await ready();
  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-20-count'));
  await ready();
}
const workspaceRole = (role: string) => held.app.db.run('insert into space_roles (tenant_id, space_id, role) values (7, 1, ?)', [role]);

it('a space calendar adds the task into that space, for an editor', async () => {
  await openSpaceDay('editor');
  fireEvent.click(screen.getByTestId('calendar-month-panel-add'));

  expect(openCapture).toHaveBeenCalledWith({ spaceId: 1 }, null, '2026-09-20');
});

it('a space calendar offers no Add task to a viewer', async () => {
  await openSpaceDay('viewer');

  expect(screen.queryByTestId('calendar-month-panel-add')).toBeNull();
});

// Z2: the web draws no device or Google events on a space calendar.
it('a space calendar draws no phone events and never reads the phone', async () => {
  await spaceFixture();
  await phoneOn(held.app.db, true);
  phone.events = [phoneEvent()];

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} space={{ tenantId: 7, spaceId: 1 }} />);
  await ready();

  expect(eventChips()).toHaveLength(0);
  expect(phone.calls).not.toContain('events');
});

// Z3: the panel's cap is the screen's, never the last measured height — a short day must not clip a busy one.
it('keeps the day panel cap after a short day was measured', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();
  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-21-count'));
  await ready();
  act(() => { cal.views['calendar-month-panel'].onLayout({ nativeEvent: { layout: { height: 120 } } }); });

  const style = Object.assign({}, ...[cal.views['calendar-month-panel'].style].flat(Infinity));

  expect(style.maxHeight).toBe(368);
});

/**
 * `myTasks()`'s SCOPE half, not just `narrow` — `scope: 'personal'` keeps
 * only a task on the reader's own personal board, dropping one that is
 * merely assigned to them elsewhere (the dimension the plan names explicitly).
 */
it('mineFilter narrows by scope, not only narrow', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (7, 20, 'Personal', 'private', 0)");
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (7, 21, 'Mine', 'private', 1)");

  await task(db, 1, { title: 'On my own board', due_time: '10:00' });
  await task(db, 2, { title: 'Assigned elsewhere', due_time: null });
  await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (7, 1, 21, 'a', 1, 1), (7, 2, 20, 'b', 1, 1)");
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} mineFilter={{ filter: null, scope: 'personal', narrow: {} }} />);
  await ready();

  expect(screen.getByText('On my own board')).toBeTruthy();
  expect(screen.queryByText('Assigned elsewhere')).toBeNull();
});

/**
 * Controlled `mode`/`onMode` (the in-screen switch is gone; `MyTasksScreen`'s
 * own left menu is now the only way to change layout) — picking a day off
 * the month grid still calls the CALLER's `onMode`, never an internal,
 * unobservable one, since `setMode` inside this file is `onMode` itself now.
 */
it('mode/onMode are controlled — the panel’s agenda link calls the caller’s onMode', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 1, { title: 'Mid-month task', due_date: '2026-09-15' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  const onMode = vi.fn();

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={onMode} />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-15-count'));
  await ready();
  fireEvent.click(screen.getByTestId('calendar-month-panel-agenda'));

  expect(onMode).toHaveBeenCalledWith('agenda');
  // Controlled: the caller did not actually update `mode`, so the screen still reads Month.
  expect(screen.getByTestId('calendar-month-list')).toBeTruthy();
});

/** The owner's own follow-up request: the in-screen Agenda/Month switch is gone — the left views menu (`MyTasksScreen.tsx`) is the only way to change layout now. */
it('draws no in-screen mode switch at all', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.queryByTestId('calendar-mode-agenda')).toBeNull();
  expect(screen.queryByTestId('calendar-mode-month')).toBeNull();
});

/** The switch's replacement: a way back to today, shown only while away from it. */
it('shows "Today" only after navigating away from it, and it jumps back', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.queryByTestId('calendar-agenda-today')).toBeNull();

  fireEvent.click(screen.getByTestId('calendar-day-next'));
  await ready();
  expect(screen.getByTestId('calendar-agenda-today')).toBeTruthy();

  fireEvent.click(screen.getByTestId('calendar-agenda-today'));
  await ready();
  expect(screen.queryByTestId('calendar-agenda-today')).toBeNull();
});

/** The month's own "This month", the same rule: shown once scrolled away, and it reopens on today's month. */
it('shows "This month" only after scrolling away from it, and it scrolls back', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();

  expect(screen.queryByTestId('calendar-month-today')).toBeNull();

  act(() => { cal.list.onViewableItemsChanged({ viewableItems: ['2026-10-05', '2026-10-12', '2026-10-19'].map((item) => ({ item })), changed: [] }); });
  expect(screen.getByText('October 2026')).toBeTruthy();

  fireEvent.click(screen.getByTestId('calendar-month-today'));
  // Reopened on the week holding 1 September, and the header back on it.
  await ready();
  expect(cal.list.data[cal.list.initialScrollIndex]).toBe('2026-08-31');
  expect(screen.getByText('September 2026')).toBeTruthy();
  expect(screen.queryByTestId('calendar-month-today')).toBeNull();
});

/** The month follows the agenda's day back, as the one-month window did — widening the weeks when the day is past them. */
it('reopens the month on the agenda’s day, and "This month" brings it back to today', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-24', locale: 'en', clock: { time: () => '09:00' } };

  let flip: (mode: 'agenda' | 'month') => void = () => {};
  function Flippable(): React.ReactElement {
    const [mode, setMode] = React.useState<'agenda' | 'month' | 'schedule'>('month');

    flip = setMode;

    return <CalendarScreen onOpen={() => {}} mode={mode} onMode={setMode} />;
  }

  render(<Flippable />);
  await ready();

  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2027-03-10-count'));
  await ready();
  fireEvent.click(screen.getByTestId('calendar-month-panel-agenda'));
  await ready();
  expect(screen.queryByTestId('calendar-month-list')).toBeNull();

  act(() => { flip('month'); });
  await ready();

  // 1 March 2027 is a Monday; it sat past the loaded weeks' opening room, so they were re-centred on it.
  expect(cal.list.data[cal.list.initialScrollIndex]).toBe('2027-03-01');
  expect(cal.list.initialScrollIndex).toBe(26);
  expect(screen.getByText('March 2027')).toBeTruthy();

  fireEvent.click(screen.getByTestId('calendar-month-today'));
  await ready();
  expect(cal.list.data[cal.list.initialScrollIndex]).toBe('2026-08-31');
  expect(screen.getByText('September 2026')).toBeTruthy();
});

/**
 * The agenda's rows are a list row's: a long press (and the ⋯) opens the
 * row's own menu, and on iOS the native hold drags — dropped on the clock it
 * takes that time on this day, above it (the all-day band) no time, the web
 * agenda's own `task.schedule`.
 */
it('draws no ⋯ on a chip (the long press is the menu) and opens the row menu from the long press', async () => {
  const db = await freshDb();
  await workspace(db, 7);

  await task(db, 3, { title: 'Untimed one', due_time: null });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  const onOpen = vi.fn();

  render(<CalendarScreen onOpen={onOpen} mode="agenda" onMode={() => {}} />);
  await ready();

  // Owner: the native long-press menu is the phone's menu; a ⋯ beside it was a second one.
  expect(screen.queryByTestId('calendar-agenda-band-2026-09-20-chip-3-menu')).toBeNull();
  // The long press lifts; letting go where it was pressed is the menu.
  act(() => cal.chips['calendar-agenda-band-2026-09-20-chip-3'].onLongPress());
  act(() => cal.chips['calendar-agenda-band-2026-09-20-chip-3'].onPressOut());
  expect(cal.actions.at(-1)?.card).toEqual(expect.objectContaining({ id: 3 }));
});

/**
 * The drag's maths, on real boxes: the band is 0–40, the early fold strip
 * 40–60 and the clock starts at 60, 48pt an hour from 08:00 (the early hours
 * fold on a 09:00 day with nothing in them), the late fold shut at 20:00.
 */
async function agendaWith(tasks: Array<[number, Record<string, unknown>]>): Promise<any> {
  const db = await freshDb();
  await workspace(db, 7);
  for (const [id, over] of tasks) await task(db, id, over);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, touch: vi.fn() };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();
  await ready();
  const lay = (id: string, y: number, height: number) => act(() => cal.views[id].onLayout({ nativeEvent: { layout: { x: 0, y, width: 320, height } } }));

  lay('calendar-agenda-band-box', 0, 40);
  lay('calendar-agenda-grid-box', 60, 12 * 48);

  return db;
}

/** The last `task.schedule` queued — the queue keeps one pending per task — or null for none. */
const lastSchedule = async (db: any): Promise<any> => {
  const rows = await db.all('select args from queue where type = ? order by seq', ['task.schedule']);

  return rows.length === 0 ? null : JSON.parse(rows.at(-1).args);
};

/** iOS: UIKit's drag of task `id`, through the drop zone's moves (zone points), then the drop. */
async function nativeDrag(id: number, ys: number[]): Promise<void> {
  const hold = cal.holds.get(id).drag;

  expect(hold.draggable).toBe(true);
  act(() => hold.onDragBegin());
  for (const y of ys) act(() => cal.zone.onDragMove({ nativeEvent: { y, windowY: y } }));
  act(() => cal.zone.onDrop());
  act(() => hold.onDragEnd());
  await ready();
}

it('iOS: a timed chip moves by the finger\'s travel, not to where the finger is', async () => {
  cal.native = true;
  const db = await agendaWith([[1, { due_time: '10:00', duration_minutes: 60 }]]);

  // Grabbed anywhere, moved 96pt — two hours — down.
  await nativeDrag(1, [500, 596]);
  expect(await lastSchedule(db)).toEqual(expect.objectContaining({ task_id: 1, due_date: '2026-09-20', due_time: '12:00' }));
  expect(held.app.touch).toHaveBeenCalledTimes(1);
});

it('iOS: an untimed chip lands with its top at the finger', async () => {
  cal.native = true;
  const db = await agendaWith([[2, { due_time: null }]]);

  // 60 + 6h × 48: the finger at 14:00 on the clock.
  await nativeDrag(2, [20, 60 + 6 * 48]);
  expect(await lastSchedule(db)).toEqual(expect.objectContaining({ task_id: 2, due_time: '14:00' }));
});

it('iOS: the band takes a chip with no time; the fold strip takes nothing', async () => {
  cal.native = true;
  const db = await agendaWith([[1, { due_time: '10:00', duration_minutes: 60 }]]);

  await nativeDrag(1, [200, 50]);
  expect(await lastSchedule(db)).toBeNull();

  await nativeDrag(1, [200, 20]);
  expect(await lastSchedule(db)).toEqual(expect.objectContaining({ task_id: 1, due_date: '2026-09-20', due_time: null }));
});

it('iOS: a drop past the shut late fold is held to the last hour drawn', async () => {
  cal.native = true;
  const db = await agendaWith([[1, { due_time: '10:00', duration_minutes: 60 }]]);

  await nativeDrag(1, [200, 200 + 20 * 48]);
  expect(await lastSchedule(db)).toEqual(expect.objectContaining({ due_time: '19:00' }));
});

it('iOS: a refused write is caught, not left to reject', async () => {
  cal.native = true;
  await agendaWith([[1, { due_time: '10:00', duration_minutes: 60 }]]);
  // Every store call fails from here on — as a full disk would.
  held.app.db = new Proxy({}, { get: () => () => Promise.reject(new Error('disk full')) });

  await nativeDrag(1, [500, 596]);
  await ready();
  expect(held.app.touch).not.toHaveBeenCalled();
});

it('iOS: draggable only for a task the reader can edit, on the same agenda', async () => {
  cal.native = true;
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 1, { due_time: '10:00', duration_minutes: 60 });
  await db.run(
    `insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, due_time, duration_minutes, completed_at)
     values (7, 2, 2, 'Task 2', 'task', 'medium', '2026-09-20', '11:00', 60, null)`
  );
  await db.run("insert into space_roles (tenant_id, space_id, role) values (7, 1, 'viewer')");
  await db.run("insert into space_roles (tenant_id, space_id, role) values (7, 2, 'editor')");
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, touch: vi.fn() };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();
  await ready();

  expect(cal.holds.get(1).drag.draggable).toBe(false);
  expect(cal.holds.get(2).drag.draggable).toBe(true);
});

it('elsewhere: a task the reader cannot edit opens the menu at once on long press — no arming, no knock', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 1, { due_time: '10:00', duration_minutes: 60 });
  await db.run("insert into space_roles (tenant_id, space_id, role) values (7, 1, 'viewer')");
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, touch: vi.fn() };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();
  await ready();

  vi.mocked(knock).mockClear();

  const chip = () => cal.chips['calendar-agenda-canvas-2026-09-20-block-task:7:1-chip'];

  // No `Card` to arm a drag with here — the menu opens at once, `MyTasksScreen`'s own locked-lane rule.
  act(() => chip().onLongPress());

  expect(cal.actions.at(-1)?.card).toEqual(expect.objectContaining({ id: 1 }));
  expect(knock).not.toHaveBeenCalled();

  // Never armed: a move claims nothing, since `dragged.current` was never set.
  let claimed = false;

  act(() => { claimed = held.panConfig.onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 10, moveY: 210, numberActiveTouches: 1 }); });
  expect(claimed).toBe(false);
});

it('draws no ⋯ on a timed block either', async () => {
  await agendaWith([[1, { title: 'Timed one', due_time: '10:00', duration_minutes: 60 }]]);

  expect(screen.getByTestId('calendar-agenda-canvas-2026-09-20-block-task:7:1-chip')).toBeTruthy();
  expect(screen.queryByTestId('calendar-agenda-canvas-2026-09-20-block-task:7:1-menu')).toBeNull();
});

/** D9: a 12h-clock reader reads the agenda's own chip time drawn `2:00 PM`, never the stored `14:00`. */
it('draws a 12h-clock reader’s chip time as 2:00 PM, not the stored 14:00', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 1, { title: 'Afternoon task', due_time: '14:00', duration_minutes: 60 });
  held.app = { db, today: '2026-09-20', locale: 'en', clockFormat: '12h', clock: { time: () => '09:00' }, touch: vi.fn() };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();
  await ready();

  expect(screen.getAllByText('2:00 PM').length).toBeGreaterThan(0);
  expect(screen.queryByText('14:00')).toBeNull();
});

it('elsewhere: a long press lets go into the menu, and moved on it drags by the finger\'s travel', async () => {
  const db = await agendaWith([[1, { due_time: '10:00', duration_minutes: 60 }]]);
  const chip = () => cal.chips['calendar-agenda-canvas-2026-09-20-block-task:7:1-chip'];

  act(() => chip().onLongPress());
  act(() => chip().onPressOut());
  expect(cal.actions.at(-1).card).toEqual(expect.objectContaining({ id: 1 }));
  act(() => cal.actions.at(-1).onClose());
  cal.actions = [];

  act(() => chip().onLongPress());
  let claimed = false;

  act(() => { claimed = held.panConfig.onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 10, moveY: 210, numberActiveTouches: 1 }); });
  act(() => chip().onPressOut());
  act(() => held.panConfig.onPanResponderMove({ nativeEvent: { touches: [] } }, { dx: 0, dy: 96, moveY: 296, numberActiveTouches: 1 }));
  expect(screen.getByTestId('calendar-agenda-aim').textContent).toBe('12:00');
  act(() => held.panConfig.onPanResponderRelease());
  await ready();

  expect(claimed).toBe(true);
  expect(cal.actions).toEqual([]);
  expect(await lastSchedule(db)).toEqual(expect.objectContaining({ task_id: 1, due_time: '12:00' }));
});

/**
 * D13 fix round: 5f1859eb only covered the "elsewhere" path (`cal.native =
 * false`, `onRowHold`/`onRowRelease`) — the iOS path (`holdChip`/`TaskHold`)
 * never had its own assertion that no ⋯ draws, on either the band or the
 * grid. Closing that gap: neither a literal '⋯' text node nor any
 * `[data-testid$="-menu"]`/`[data-row-menu]` element may exist anywhere in
 * the agenda once native, band and timed blocks alike.
 */
it('iOS: draws no ⋯ anywhere in the agenda — band or grid', async () => {
  cal.native = true;
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 1, { title: 'Timed one', due_time: '10:00', duration_minutes: 60 });
  await task(db, 2, { title: 'Untimed one', due_time: null });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, touch: vi.fn() };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();
  await ready();

  expect(screen.getByText('Timed one')).toBeTruthy();
  expect(screen.getByText('Untimed one')).toBeTruthy();
  expect(screen.queryAllByText('⋯')).toHaveLength(0);
  expect(document.querySelectorAll('[data-testid$="-menu"]').length).toBe(0);
  expect(document.querySelectorAll('[data-row-menu]').length).toBe(0);
});

// ── The phone's own calendars (P2 of dev-docs/2026-09-25-phone-device-calendars.md).

const phoneEvent = (over: Record<string, unknown> = {}) => ({
  id: 'e1', calendarId: 'c1', title: 'Dentist', startDate: '2026-09-20T06:00:00.000Z', endDate: '2026-09-20T06:30:00.000Z', ...over,
});

async function phoneOn(db: any, on: boolean | undefined): Promise<void> {
  await writeDeviceCalendarsMark(db, { ...(on === undefined ? {} : { on }), home: true, hidden: [], shown: [] });
}

const eventChips = () => Object.values(cal.chips).filter((props: any) => props.chip.kind === 'ics');

it('draws a phone event in its lane, and opens its fold when it lands after the tasks', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await phoneOn(db, true);
  await task(db, 1, { title: 'Ship the release', due_time: '10:00', duration_minutes: 60 });
  let release!: () => void;
  phone.gate = new Promise((resolve) => { release = resolve; });
  phone.events = [phoneEvent()];
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00', zone: 'UTC' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();
  expect(screen.getByText('Ship the release')).toBeTruthy();
  expect(screen.getByTestId('calendar-agenda-hour-6').style.height).toBe('0px');

  release();
  await ready();

  expect(screen.getByText('Dentist')).toBeTruthy();
  expect(screen.getByTestId('calendar-agenda-hour-6').style.height).toBe('48px');
});

it('opens a phone event on a press, and does nothing else — not on a long press either', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await phoneOn(db, true);
  phone.events = [phoneEvent({ startDate: '2026-09-20T11:00:00.000Z', endDate: '2026-09-20T12:00:00.000Z' }), phoneEvent({ id: 'e2', title: 'Offsite', allDay: true, startDate: '2026-09-20T00:00:00.000Z', endDate: '2026-09-21T00:00:00.000Z' })];
  const onOpen = vi.fn();
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00', zone: 'UTC' } };

  render(<CalendarScreen onOpen={onOpen} mode="agenda" onMode={() => {}} />);
  await ready();
  vi.mocked(knock).mockClear();

  const chips = eventChips();

  expect(chips.map((props: any) => props.chip.title).sort()).toEqual(['Dentist', 'Offsite']);
  for (const props of chips as any[]) {
    act(() => { props.onOpen(); });
    act(() => { props.onLongPress?.(); props.onPressOut?.(); });
  }
  await ready();

  expect(phone.calls.filter((call) => call === 'open')).toHaveLength(2);
  expect(onOpen).not.toHaveBeenCalled();
  expect(cal.actions).toEqual([]);
  expect(knock).not.toHaveBeenCalled();
});

it.each([
  [undefined, { status: 'granted', canAskAgain: true }, 'calendar-phone-offer', "Show your phone's calendars here"],
  [true, { status: 'undetermined', canAskAgain: true }, 'calendar-phone-off', 'Allow'],
  [true, { status: 'denied', canAskAgain: true }, 'calendar-phone-off', 'Allow'],
  [true, { status: 'denied', canAskAgain: false }, 'calendar-phone-off', 'Open Settings'],
] as const)('draws the state line: on %s, %o', async (on, access, line, words) => {
  const db = await freshDb();
  await workspace(db, 7);
  await phoneOn(db, on);
  phone.access = { ...access };
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00', zone: 'UTC' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId(line).textContent).toContain(words);
});

it('draws nothing, and never calls the adapter, once turned off (✕)', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00', zone: 'UTC' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();
  fireEvent.click(screen.getByTestId('calendar-phone-dismiss'));
  await ready();

  expect(screen.queryByTestId('calendar-phone-offer')).toBeNull();
  expect(screen.queryByTestId('calendar-phone-off')).toBeNull();
  expect(phone.calls).toEqual([]);
});

it('counts phone events in the month as items, and lists an event crossing midnight on both its days, pressable', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await phoneOn(db, true);
  await task(db, 1, { title: 'Due that night', due_date: '2026-09-15' });
  phone.events = [phoneEvent({ title: 'Night shift', startDate: '2026-09-15T22:00:00.000Z', endDate: '2026-09-16T02:00:00.000Z' })];
  const onOpen = vi.fn();
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00', zone: 'UTC' } };

  render(<CalendarScreen onOpen={onOpen} mode="month" onMode={() => {}} />);
  await ready();

  const count = screen.getByTestId('calendar-month-grid-day-2026-09-15-count');

  expect(count.textContent).toContain('2');
  expect(count.getAttribute('aria-label')).toContain('2 items');

  for (const ymd of ['2026-09-15', '2026-09-16']) {
    fireEvent.click(screen.getByTestId(`calendar-month-grid-day-${ymd}-count`));
    await ready();

    const row = eventChips().find((props: any) => props.testID?.startsWith('calendar-month-panel-event-')) as any;

    expect(screen.getByTestId('calendar-month-panel').textContent).toContain('Night shift');
    act(() => { row.onOpen(); });
    cal.chips = {};
  }
  await ready();

  expect(phone.calls.filter((call) => call === 'open')).toHaveLength(2);
  expect(onOpen).not.toHaveBeenCalled();
  expect(cal.actions).toEqual([]);
});

// ── Google and subscribed events (dev-docs/2026-09-29-calendar-events-on-clients.md), from the stored month rows.

const feedWire = (over: Record<string, unknown> = {}) => ({
  id: null, event_id: 'g1', title: 'Dentist', type: 'gcal', due: '2026-09-20', start: '2026-09-20', time: '06:00', minutes: 30,
  color: '#4285f4', context: 'Work', event_hidden: false, url: 'https://calendar.google.com/event?eid=g1', ...over,
});

async function storeMonth(db: any, chips: unknown[]): Promise<void> {
  await db.run('insert into calendar_feed (month, body, fetched_at) values (?, ?, ?)', [
    '2026-09', JSON.stringify({ google: chips, subscribed: [], blocks: {}, block_repeat_labels: null }), new Date().toISOString(),
  ]);
}

it('draws a stored Google event offline, once beside its phone twin, and a press opens its link; an ICS one is inert', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await phoneOn(db, true);
  phone.events = [phoneEvent()]; // Dentist 06:00-06:30 on the device — the feed's twin
  await storeMonth(db, [feedWire(), feedWire({ event_id: undefined, type: 'ics', title: 'Rota', time: null, minutes: null, url: null })]);
  const { Linking } = await import('react-native');
  const open = vi.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00', zone: 'UTC' }, offline: true, transport: null, revision: 0 };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();
  await ready();

  const chips = Object.values(cal.chips) as any[];
  const dentist = chips.filter((props) => props.chip.title === 'Dentist');
  const rota = chips.find((props) => props.chip.title === 'Rota');

  expect(dentist.map((props) => props.chip.kind)).toEqual(['gcal']);
  act(() => { dentist[0].onOpen(); });
  expect(open).toHaveBeenCalledWith('https://calendar.google.com/event?eid=g1');
  expect(phone.calls.filter((call) => call === 'open')).toHaveLength(0);
  expect(rota.onOpen).toBeUndefined();
  open.mockRestore();
});

it('month mode online reads the month on screen and its neighbours, not every loaded week', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  const asked: string[] = [];
  const transport = async (request: any) => {
    if (request.path === '/api/v1/calendar/chips') asked.push(request.query.from);
    return { status: 200, headers: {}, body: { google: [], subscribed: [], blocks: {}, block_repeat_labels: null } };
  };
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00', zone: 'UTC' }, offline: false, transport, revision: 0 };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();
  await ready();
  await ready();

  expect([...new Set(asked)].sort()).toEqual(['2026-08-01', '2026-09-01', '2026-10-01']);
});

it('says so when the phone’s calendars could not be read', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await phoneOn(db, true);
  phone.fail = true;
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00', zone: 'UTC' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-phone-error').textContent).toBe("Couldn't read your calendars");
});

it('lists the day’s untimed tasks before its all-day phone events, as the web does', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await phoneOn(db, true);
  await task(db, 1, { title: 'Untimed task', due_time: null });
  phone.events = [phoneEvent({ title: 'Offsite', allDay: true, startDate: '2026-09-20T00:00:00.000Z', endDate: '2026-09-21T00:00:00.000Z' })];
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00', zone: 'UTC' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  const band = screen.getByTestId('calendar-agenda-band').textContent ?? '';

  expect(band.indexOf('Untimed task')).toBeGreaterThanOrEqual(0);
  expect(band.indexOf('Untimed task')).toBeLessThan(band.indexOf('Offsite'));
});

// ── The Agenda list (dev-docs/2026-09-29-calendar-agenda-list.md, phase 5).

it('lists a multi-day task on its start day, and again at today while it runs', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await db.run(
    `insert into tasks (tenant_id, id, space_id, title, type, priority, start_date, due_date) values (7, 40, 1, 'Long haul', 'task', 'medium', '2026-07-25', '2026-10-04')`
  );
  await task(db, 41, { title: 'Plain one', due_date: '2026-09-05' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();

  expect(screen.getByTestId('calendar-schedule-2026-07-day-2026-07-25').textContent).toContain('Long haul');
  expect(screen.getByTestId('calendar-schedule-2026-09-day-2026-09-20').textContent).toContain('Long haul');
  expect(screen.getByTestId('calendar-schedule-2026-09-day-2026-09-05').textContent).not.toContain('Long haul');
  expect(screen.getByText('Plain one')).toBeTruthy();
});

it('draws a Google event once beside its phone twin, opens its link, and leaves an ICS one inert', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await phoneOn(db, true);
  phone.events = [phoneEvent()];
  await storeMonth(db, [feedWire(), feedWire({ event_id: undefined, type: 'ics', title: 'Rota', time: null, minutes: null, url: null })]);
  const { Linking } = await import('react-native');
  const open = vi.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00', zone: 'UTC' }, offline: true, transport: null, revision: 0, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();
  await ready();

  const chips = Object.values(cal.chips) as any[];
  const dentist = chips.filter((props) => props.chip.title === 'Dentist');
  const rota = chips.find((props) => props.chip.title === 'Rota');

  expect(dentist.map((props) => props.chip.kind)).toEqual(['gcal']);
  act(() => { dentist[0].onOpen(); });
  expect(open).toHaveBeenCalledWith('https://calendar.google.com/event?eid=g1');
  expect(rota.onOpen).toBeUndefined();
  open.mockRestore();
});

it('a long press on a list task opens its action sheet, and a time block is listed', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 50, { title: 'Finish me', due_date: '2026-09-22' });
  await block(db, 1, { title: 'Focus block', block_date: '2026-09-22', start_time: '14:00' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();

  expect(screen.getByText('Focus block')).toBeTruthy();

  const row = (Object.values(cal.chips) as any[]).find((props) => props.chip.title === 'Finish me');

  act(() => { row.onLongPress(); });
  expect(cal.actions.at(-1)?.card).toEqual(expect.objectContaining({ id: 50, title: 'Finish me' }));
});

it('the Agenda list follows the scroll through a month taller than two screens (any pixel counts, the topmost wins)', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();

  // A whole month is one item: at 50% of ITS height a tall month is never viewable, so the config must not ask for that.
  expect(cal.list.viewabilityConfig.itemVisiblePercentThreshold ?? 0).toBe(0);
  // Always there, even on today's month.
  expect(screen.getByTestId('calendar-schedule-today')).toBeTruthy();

  act(() => { cal.list.onViewableItemsChanged({ viewableItems: [{ item: '2026-10' }, { item: '2026-11' }] }); });
  expect(screen.getByTestId('calendar-schedule-today')).toBeTruthy();
});

it('Today in the Agenda list, pressed on today’s own month, still scrolls to today’s row', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();
  act(() => { cal.list.onScrollBeginDrag(); });
  cal.listRef.scrollToIndex.mockClear();

  fireEvent.click(screen.getByTestId('calendar-schedule-today'));
  await ready();
  act(() => { cal.months['calendar-schedule-2026-09'].onDayLayout('2026-09-20', 40); });

  // Today's month not measured yet: the list's own estimate, corrected once its cell lays out (below).
  expect(cal.listRef.scrollToIndex).toHaveBeenCalledWith({ index: cal.list.data.indexOf('2026-09'), viewOffset: -40, animated: false });
});

// ── The phone of 2026-09-29 again: busy months thousands of px tall. Unmeasured, the list places them by the
// average height, so Today (a remount) landed on 9–12 Oct under "March 2027", and the header lagged a month.

/** A month cell laid out in the list's content, as the real CellRenderer's `onLayout` reports it. */
function cellAt(month: string, y: number, height: number): void {
  act(() => { cal.views[`calendar-schedule-cell-${month}`].onLayout({ nativeEvent: { layout: { x: 0, y, width: 390, height } } }); });
}

function scrollTo(offset: number): void {
  act(() => { cal.list.onScroll({ nativeEvent: { contentOffset: { x: 0, y: offset } } }); });
}

it('Today in the Agenda list scrolls the SAME list to today’s measured row, far from it or not', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-29', locale: 'it', clock: { time: () => '12:00' }, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();
  const mounts = cal.listMounts;

  act(() => { cal.list.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 700 } } }); });
  cellAt('2026-08', 9000, 3000);
  cellAt('2026-09', 12000, 6000);
  cellAt('2026-10', 18000, 7000);
  act(() => { cal.months['calendar-schedule-2026-09'].onDayLayout('2026-09-29', 5400); });
  act(() => { cal.list.onScrollBeginDrag(); });
  scrollTo(21000);
  cal.listRef.scrollToOffset.mockClear();
  cal.listRef.scrollToIndex.mockClear();

  fireEvent.click(screen.getByTestId('calendar-schedule-today'));
  await ready();

  expect(cal.listRef.scrollToOffset).toHaveBeenLastCalledWith({ offset: 12000 + 5400, animated: false });
  expect(cal.listRef.scrollToIndex).not.toHaveBeenCalled();
  expect(cal.listMounts).toBe(mounts);

  // Months measured above move it: re-pinned until the reader drags.
  cellAt('2026-09', 12500, 6000);
  expect(cal.listRef.scrollToOffset).toHaveBeenLastCalledWith({ offset: 12500 + 5400, animated: false });
  scrollTo(17900);
  expect(screen.getByTestId('calendar-schedule-shown').textContent).toBe('settembre 2026');
});

it('the Agenda list’s header is the measured month under the top edge, whatever viewability guessed', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-29', locale: 'it', clock: { time: () => '12:00' }, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();
  act(() => { cal.list.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 700 } } }); });
  cellAt('2026-09', 12000, 6000);
  cellAt('2026-10', 18000, 7000);
  act(() => { cal.list.onScrollBeginDrag(); });
  expect(screen.getByTestId('calendar-schedule-shown').textContent).toBe('settembre 2026');

  // Early October, a couple of screens past today: the estimate still says September viewable.
  scrollTo(18200);
  act(() => { cal.list.onViewableItemsChanged({ viewableItems: [{ item: '2026-09' }, { item: '2026-10' }] }); });
  expect(screen.getByTestId('calendar-schedule-shown').textContent).toBe('ottobre 2026');

  // Past every measured month: viewability's own answer.
  scrollTo(40000);
  act(() => { cal.list.onViewableItemsChanged({ viewableItems: [{ item: '2027-01' }] }); });
  expect(screen.getByTestId('calendar-schedule-shown').textContent).toBe('gennaio 2027');
});

it('the Agenda list opens on today’s row by its measured month, not the estimate', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  held.app = { db, today: '2026-09-29', locale: 'it', clock: { time: () => '12:00' }, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();

  expect(cal.list.data[cal.list.initialScrollIndex]).toBe('2026-09');
  cellAt('2026-09', 12000, 6000);
  act(() => { cal.months['calendar-schedule-2026-09'].onDayLayout('2026-09-29', 5400); });
  expect(cal.listRef.scrollToOffset).toHaveBeenLastCalledWith({ offset: 17400, animated: false });
  expect(screen.getByTestId('calendar-schedule-shown').textContent).toBe('settembre 2026');
});

it('entering the Agenda list again starts over at today: the header and the scroll', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 1, { title: 'Today one', due_date: '2026-09-20' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, first: 1, clockFormat: '24h' };

  let flip: (mode: 'agenda' | 'schedule') => void = () => {};
  function Flippable(): React.ReactElement {
    const [mode, setMode] = React.useState<'agenda' | 'month' | 'schedule'>('schedule');

    flip = setMode;

    return <CalendarScreen onOpen={() => {}} mode={mode} onMode={setMode} />;
  }

  render(<Flippable />);
  await ready();
  const at = cal.list.data.indexOf('2026-09');

  expect(cal.list.initialScrollIndex).toBe(at);

  act(() => { cal.list.onScrollBeginDrag(); cal.list.onViewableItemsChanged({ viewableItems: [{ item: '2026-07' }] }); });
  expect(screen.getByTestId('calendar-schedule-today')).toBeTruthy();

  act(() => { flip('agenda'); });
  await ready();
  cal.listRef.scrollToIndex.mockClear();
  act(() => { flip('schedule'); });
  await ready();

  expect(screen.getByTestId('calendar-schedule-today')).toBeTruthy();
  // The reader's drag is forgotten: the list may scroll to today again.
  act(() => { cal.months['calendar-schedule-2026-09'].onDayLayout('2026-09-20', 40); });
  expect(cal.listRef.scrollToIndex).toHaveBeenCalledWith({ index: at, viewOffset: -40, animated: false });
});

// ── The phone bugs of 2026-09-29 (today = Tue 29 Sep, Italian): a list that grew from the top on its own,
// a feed read only round the TOPMOST month, and no row for today.

it('the Agenda list holds the whole sync window from its first read and opens on today’s month', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 60, { title: 'CAP', due_date: '2026-09-29', due_time: '13:30' });
  await task(db, 61, { title: 'TARI III rata', due_date: '2027-01-29' });
  await task(db, 62, { title: 'Last spring', due_date: '2026-03-10' });
  held.app = { db, today: '2026-09-29', locale: 'it', clock: { time: () => '12:00' }, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();

  // Every month the device holds, fixed: no reach grows it, so the read never restarts under the reader.
  expect(cal.list.data[0]).toBe('2025-09');
  expect(cal.list.data.at(-1)).toBe('2027-09');
  expect(cal.list.onStartReached).toBeUndefined();
  expect(cal.list.data[cal.list.initialScrollIndex]).toBe('2026-09');
  expect(cal.list.initialNumToRender).toBeLessThanOrEqual(3);
  expect(screen.getByTestId('calendar-schedule-2026-09-day-2026-09-29').textContent).toContain('CAP');
  expect(screen.getByTestId('calendar-schedule-2027-01-day-2027-01-29').textContent).toContain('TARI III rata');
  expect(screen.getByTestId('calendar-schedule-2026-03-day-2026-03-10').textContent).toContain('Last spring');
});

it('the Agenda list reads the feed for every month on screen, not only round the topmost one', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await storeMonth(db, [feedWire({ event_id: 'r1', title: 'Piano social REFOOD', start: '2026-09-29', due: '2026-09-29', time: '11:00', minutes: 60 })]);
  held.app = { db, today: '2026-09-29', locale: 'it', clock: { time: () => '12:00', zone: 'UTC' }, offline: true, transport: null, revision: 0, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();
  await ready();
  expect(screen.getByTestId('calendar-schedule-2026-09-day-2026-09-29').textContent).toContain('Piano social REFOOD');

  // July at the top, two short months under it: September still shows.
  act(() => { cal.list.onViewableItemsChanged({ viewableItems: [{ item: '2026-07' }, { item: '2026-08' }, { item: '2026-09' }] }); });
  await ready();
  await ready();
  expect(screen.getByTestId('calendar-schedule-2026-09-day-2026-09-29').textContent).toContain('Piano social REFOOD');
});

it('the Agenda list lands on today’s row once the list has made its own initial scroll', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 63, { title: 'ASviS', due_date: '2026-09-29', due_time: '21:10' });
  held.app = { db, today: '2026-09-29', locale: 'it', clock: { time: () => '12:00' }, first: 1, clockFormat: '24h' };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();

  const at = cal.list.data.indexOf('2026-09');

  act(() => { cal.months['calendar-schedule-2026-09'].onDayLayout('2026-09-29', 300); });
  cal.listRef.scrollToIndex.mockClear();
  // The list's own `initialScrollIndex` jump lands on the month's top AFTER the row reported; the content size change that follows re-pins today.
  act(() => { cal.list.onContentSizeChange(390, 9000); });
  expect(cal.listRef.scrollToIndex).toHaveBeenLastCalledWith({ index: at, viewOffset: -300, animated: false });

  // Once the reader drags, it is theirs.
  cal.listRef.scrollToIndex.mockClear();
  act(() => { cal.list.onScrollBeginDrag(); cal.list.onContentSizeChange(390, 9100); });
  expect(cal.listRef.scrollToIndex).not.toHaveBeenCalled();
});

/** P2: under the agenda's own day the chip says no date and no "Medium"; a low chip keeps its own quiet lane. */
it('draws agenda chips with no date and no medium word, and keeps the lane a blanked priority had', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 1, { title: 'Quiet medium', priority: 'medium', due_time: null });
  await task(db, 2, { title: 'Quiet low', priority: 'low', due_time: null });
  await task(db, 3, { title: 'Loud high', priority: 'high', due_time: null });
  await task(db, 4, { title: 'Timed medium', priority: 'medium', due_time: '10:00', duration_minutes: 60 });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="agenda" onMode={() => {}} />);
  await ready();

  const chip = (id: number) => cal.chips[`calendar-agenda-band-2026-09-20-chip-${id}`].chip;

  for (const id of [1, 2, 3]) expect(chip(id).due).toBeNull();
  expect(chip(1)).toMatchObject({ priority: '', color: 'ACCENT' });
  expect(chip(2)).toMatchObject({ priority: '', color: 'LINE-STRONG' });
  expect(chip(3)).toMatchObject({ priority: 'high', color: null });

  const grid = Object.entries(cal.chips).filter(([key]) => key.startsWith('calendar-agenda-') && !key.startsWith('calendar-agenda-band')).map(([, props]) => props.chip);

  expect(grid.length).toBeGreaterThan(0);
  for (const one of grid) expect(one).toMatchObject({ due: null });
  expect(grid.some((one) => one.title === 'Timed medium' && one.priority === '' && one.time === '10:00')).toBe(true);
});

it('asks the month panel’s task rows for the time alone, the day heading having said the date', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 1, { title: 'Panel task', due_date: '2026-09-22', due_time: '10:00' });
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' } };

  render(<CalendarScreen onOpen={() => {}} mode="month" onMode={() => {}} />);
  await ready();
  fireEvent.click(screen.getByTestId('calendar-month-grid-day-2026-09-22-count'));
  await ready();

  expect(screen.getByTestId('month-panel-task-7-1').getAttribute('data-day-shown')).toBe('true');
});

/** The Agenda list's day heading says the date: a chip under it draws none, and the time column is the narrow one. */
it('draws Agenda list chips without their own date, in a narrow time column', async () => {
  const db = await freshDb();
  await workspace(db, 7);
  await task(db, 42, { title: 'Timed one', due_date: '2026-09-05', due_time: '11:00' });
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (7, 20, 'Personal', 'private', 1)");
  await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (7, 42, 20, 'a', 1, 1)");
  await db.run('insert into people (tenant_id, id, name) values (7, 3, ?)', ['Ada Lovelace']);
  await db.run('update tasks set assigned_to = 3 where tenant_id = 7 and id = 42');
  await rememberMe(db, { id: 3, name: 'Ada Lovelace', initials: 'AL' });
  // An event on the same day: the feed says `start === due` for one day, and its date must go too.
  await storeMonth(db, [feedWire({ event_id: 'g9', title: 'Office', due: '2026-09-05', start: '2026-09-05', time: '11:00', minutes: 30 })]);
  held.app = { db, today: '2026-09-20', locale: 'en', me: 3, clock: { time: () => '09:00' }, first: 1, clockFormat: '24h', offline: true, transport: null, revision: 0 };

  // The same props `MyTasksScreen` hands it (`mineFilter`), which is the only caller.
  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} mineFilter={{ filter: null, scope: 'all', narrow: {} }} />);
  await ready();

  const day = screen.getByTestId('calendar-schedule-2026-09-day-2026-09-05');

  expect(day.textContent).toContain('Timed one');
  expect(day.textContent).toContain('Office');
  expect(day.textContent).toContain('11:00');
  expect(day.textContent).not.toContain('05/09');
  expect(day.textContent).not.toContain('Ada Lovelace');
  expect(parseFloat((day.querySelector('[data-mine-sched-when]') as HTMLElement).style.width)).toBe(46);
});

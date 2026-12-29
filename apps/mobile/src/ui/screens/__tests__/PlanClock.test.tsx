// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { inline: 16 } }));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../../theme', () => ({
  colour: { lineStrong: 'LINE-STRONG', accent: 'ACCENT', faint: 'FAINT' }, radius: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory(),
  muteColour: (hex: string | null) => hex,
}));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
vi.mock('../../sheets/ContextMenu', () => ({
  CORNER: { x: 0, y: 0 },
  pointOf: (event: any) => (event?.nativeEvent?.pageY === undefined ? undefined : { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }),
}));

const held = vi.hoisted(() => ({
  app: null as any, panConfig: null as any, native: false, zone: null as any,
  views: {} as Record<string, any>, chips: {} as Record<string, any>, holdMenus: [] as any[], taskHolds: [] as any[], actions: [] as any[],
}));

vi.mock('../../TaskHold', () => ({
  get NATIVE_HOLD() { return held.native; },
  TaskHold: (props: any) => { held.taskHolds.push(props); return props.children; },
}));
vi.mock('../../TaskActions', () => ({ TaskActions: (props: any) => { held.actions.push(props); return null; } }));
vi.mock('../../MoreMenu', () => ({ HoldMenu: (props: any) => { held.holdMenus.push(props); return props.children; } }));
vi.mock('../../state', () => ({ useApp: () => held.app }));
// iOS's drop zone, its props kept: a test reports the native drag's moves and drop through it.
vi.mock('../../../../modules/drag-menu', () => ({ DragMenuRow: null, DropZone: (props: any) => { held.zone = props; return props.children; } }));

// The real chip, its props kept by testID: jsdom raises no long press.
vi.mock('@piju/ui/components/app/mine/MineCalendarChip', async (original) => {
  const real: any = await original();

  return { ...real, MineCalendarChip: (props: any) => { if (props.testID) held.chips[props.testID] = props; return real.MineCalendarChip(props); } };
});

vi.mock('react-native', async () => { const ui: any = await import('@piju/ui'); return {
  ...(await import('react-native-web' as string)),
  ...ui,
  // The clock's own boxes, their props kept by testID: jsdom lays nothing out and raises no touch point.
  View: React.forwardRef((props: any, ref: any) => { if (props.testID) held.views[props.testID] = props; return React.createElement(ui.View, { ...props, ref }); }),
  Pressable: (props: any) => { if (props.testID) held.views[props.testID] = props; return React.createElement(ui.Pressable, props); },
  // `CalendarScreen.test.tsx`'s pattern: the two-finger handlers called directly.
  PanResponder: { create: (config: unknown) => { held.panConfig = config; return { panHandlers: {} }; } },
}; });

import { freshDb } from '@piju/core/store/node';
import { readAgendaHourHeight } from '../calendarAgendaZoomMark';
import { PlanClock, type PlanClockProps, type PlanClockZoom } from '../PlanClock';

afterEach(() => {
  cleanup();
  held.native = false; held.views = {}; held.chips = {}; held.holdMenus = []; held.taskHolds = []; held.actions = [];
});

const TOMORROW = '2026-10-02';
const WINDOW = { start: 480, end: 1200, firstHour: 8, lastHour: 19, chosen: true };

const block = (id: number, start: number, minutes: number, over: Record<string, unknown> = {}): any => ({
  tenantId: 7, id, taskId: null, title: `Block ${id}`, day: TOMORROW, start, minutes, done: false, taskTenantId: null, taskTitle: null, taskDone: false, ...over,
});

/** A timed task on the shown day, `id` 5. */
const timedCard = (start: number, minutes: number): any => ({
  tenantId: 7, id: 5, title: 'Preparati', type: 'task', priority: 'none', dueDate: TOMORROW, dueTime: `${String(Math.floor(start / 60)).padStart(2, '0')}:${String(start % 60).padStart(2, '0')}`,
  durationMinutes: minutes, completedAt: null, parentTaskId: null, spaceId: 9, spaceName: null, workspaceName: null, pending: false, local: false,
  done: false, late: false, when: null, labels: [], assignedTo: null, assignee: null, blockedCount: 0, blockedTooltip: '', openSubtasks: 0,
});

async function ready(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

async function clock(over: Partial<PlanClockProps> = {}) {
  held.app ??= { db: await freshDb(), today: '2026-10-01', locale: 'en', clock: { time: () => '09:00' }, clockFormat: '24h', me: null, touch: vi.fn() };
  const props: PlanClockProps = {
    shown: TOMORROW, today: '2026-10-01', now: 0, window: WINDOW, cards: [], events: [], blocks: [],
    blockGroups: vi.fn(() => []), onBlockMenu: vi.fn(), onMoveBlock: vi.fn(), onOpenTask: vi.fn(), onOpenEvent: vi.fn(), onCreateAt: vi.fn(),
    ...over,
  };
  const view = render(<PlanClock {...props} />);

  return { props, rerender: (more: Partial<PlanClockProps>) => view.rerender(<PlanClock {...props} {...more} />) };
}

/** A press on the canvas at a content `y` (and window `x`) — the wrapper sits at 0 and nothing has scrolled. */
const pressAt = (y: number, long = false, x = 100) => act(() => held.views['plan-clock-canvas'][long ? 'onLongPress' : 'onPress']({ nativeEvent: { pageX: x, pageY: y } }));
const hour = (n: number) => screen.getByTestId(`plan-clock-hour-${n}`).style.height;

afterEach(() => { held.app = null; });

it('draws no grid until the stored hour height answers', async () => {
  await clock();

  expect(screen.queryByTestId('plan-clock-hour-10')).toBeNull();
  await ready();
  expect(hour(10)).toBe('48px');
});

it('reveals a folded band once a block lands in it, and will not fold it shut', async () => {
  const { rerender } = await clock();
  await ready();

  expect(hour(7)).toBe('0px');

  rerender({ blocks: [block(1, 420, 30)] });
  await ready();
  expect(hour(7)).toBe('48px');

  fireEvent.click(screen.getByTestId('plan-clock-fold-early'));
  expect(hour(7)).toBe('48px');
});

it('labels free time, folds a long mid-day gap, and opens the fold when its strip is tapped', async () => {
  await clock({ blocks: [block(1, 540, 60), block(2, 660, 60), block(3, 960, 60)] });
  await ready();

  // The 60-minute gap at 10:00 is labelled; the 12:00-16:00 run folds to one strip.
  expect(screen.getByTestId('plan-clock-canvas-2026-10-02-free-600').textContent).toMatch(/free/);
  expect(hour(12)).toBe('16px');
  expect(hour(13)).toBe('0px');

  // Rows 8-11 are 48px each: the strip starts at 192.
  pressAt(197);
  expect(hour(12)).toBe('48px');
});

it('draws a short item as one readable line, at least a line tall; a long one keeps its facts', async () => {
  await clock({ blocks: [block(1, 565, 30), block(2, 660, 90)], cards: [timedCard(500, 15)] });
  await ready();

  const chip = (key: string) => held.chips[`plan-clock-canvas-${TOMORROW}-block-${key}-chip`];
  const box = (key: string) => screen.getByTestId(`plan-clock-canvas-${TOMORROW}-block-${key}`).style.height;

  // 15 min at 48px/h is 12px: floored to its one line, clock + title + length, no facts row.
  expect(chip('task:7:5')).toMatchObject({ compactChips: true, agendaAt: true, agendaWhen: true });
  expect(box('task:7:5')).toBe('18px');
  // The length says its units: a bare "1 30" reads as nothing.
  expect(screen.getByTestId(`plan-clock-canvas-${TOMORROW}-block-block:7:2`).textContent).toContain('1h 30m');
  // 30 min is 24px — one line, its own height.
  expect(chip('block:7:1')).toMatchObject({ compactChips: true, agendaAt: true });
  expect(box('block:7:1')).toBe('24px');
  expect(chip('block:7:2').compactChips).toBe(false);
  expect(box('block:7:2')).toBe('72px');
});

it('centres a quiet strip\'s ruler label in its strip', async () => {
  await clock({ blocks: [block(1, 540, 60), block(2, 660, 60), block(3, 960, 60)] });
  await ready();

  expect(hour(12)).toBe('16px');
  expect((screen.getByTestId('plan-clock-hour-12').firstChild as HTMLElement).style.alignSelf).toBe('center');
  expect((screen.getByTestId('plan-clock-hour-9').firstChild as HTMLElement).style.alignSelf).toBe('');
});

it('says nothing is planned only when the clock holds no block and no timed task', async () => {
  const { rerender } = await clock();
  await ready();
  expect(screen.queryByTestId('plan-clock-empty')).not.toBeNull();

  rerender({ cards: [timedCard(500, 15)] });
  await ready();
  expect(screen.queryByTestId('plan-clock-empty')).toBeNull();

  rerender({ cards: [], blocks: [block(1, 540, 60)] });
  await ready();
  expect(screen.queryByTestId('plan-clock-empty')).toBeNull();
});

it('creates at an empty hour, snapped to 15 minutes, and never on a past day', async () => {
  const { props, rerender } = await clock();
  await ready();

  // 14:00 is (840 - 480) / 60 * 48 = 288px below an 08:00 grid top.
  pressAt(290);
  expect(props.onCreateAt).toHaveBeenCalledWith('14:00');

  vi.mocked(props.onCreateAt).mockClear();
  rerender({ shown: '2026-09-30', blocks: [] });
  await ready();
  pressAt(290);
  expect(props.onCreateAt).not.toHaveBeenCalled();
});

it('opens the block menu at the finger: a tap on a linked block, a tap on a bare one, an Android hold', async () => {
  const { props } = await clock({ blocks: [block(3, 540, 60, { taskId: 9, taskTitle: 'Write the brief' }), block(4, 720, 60)] });
  await ready();

  act(() => held.views['plan-clock-pinch'].onTouchStart({ nativeEvent: { pageX: 5, pageY: 6 } }));
  fireEvent.click(screen.getByText('Write the brief'));
  expect(props.onBlockMenu).toHaveBeenLastCalledWith(3, { x: 5, y: 6 });

  // A bare block draws no pressable of its own: the canvas finds it. 12:30 is (750 - 480) / 60 * 48 = 216.
  pressAt(216);
  expect(props.onBlockMenu).toHaveBeenLastCalledWith(4, { x: 100, y: 216 });
  expect(props.onCreateAt).not.toHaveBeenCalled();

  act(() => held.views['plan-clock-pinch'].onTouchStart({ nativeEvent: { pageX: 7, pageY: 8 } }));
  // Android: the hold arms a drag; let go unmoved, it is the menu.
  act(() => held.chips['plan-clock-canvas-2026-10-02-block-block:7:3-chip'].onLongPress());
  act(() => held.chips['plan-clock-canvas-2026-10-02-block-block:7:3-chip'].onPressOut());
  expect(props.onBlockMenu).toHaveBeenLastCalledWith(3, { x: 7, y: 8 });
});

it('wraps a block in the native hold menu on iOS', async () => {
  held.native = true;
  const groups = [{ key: 'g', items: [] }];
  const { props } = await clock({ blocks: [block(3, 540, 60)], blockGroups: vi.fn(() => groups) });
  await ready();

  expect(props.blockGroups).toHaveBeenCalledWith(3);
  expect(held.holdMenus.at(-1).groups).toBe(groups);
  expect(held.views['plan-clock-canvas'].onLongPress).toBeUndefined();
});

it('snaps a tap in the last quarter hour to 23:45, never to a 24:00 the booking would refuse', async () => {
  const { props } = await clock({ window: { ...WINDOW, end: 1440, lastHour: 23 } });
  await ready();

  // 23:55 is (1435 - 480) / 60 * 48 = 764px below the 08:00 grid top.
  pressAt(764);
  expect(props.onCreateAt).toHaveBeenCalledWith('23:45');
});

it('changes the hour height on a two-finger pinch, and stores it', async () => {
  await clock();
  await ready();

  const touches = (spread: number) => ({ nativeEvent: { touches: [{ pageX: 0, pageY: 0 }, { pageX: spread, pageY: 0 }] } });

  act(() => {
    held.panConfig.onPanResponderGrant(touches(100));
    held.panConfig.onPanResponderMove(touches(200), { numberActiveTouches: 2 });
  });
  expect(hour(10)).toBe('96px');

  await act(async () => { held.panConfig.onPanResponderRelease(); await Promise.resolve(); });
  expect(await readAgendaHourHeight(held.app.db)).toBe(96);
});

it('steps the hour height from the ⋯ rows, clamped, and stores it', async () => {
  const zoomRef = { current: null as PlanClockZoom | null };
  const onHourHeight = vi.fn();
  await clock({ zoomRef, onHourHeight });
  await ready();

  expect(zoomRef.current?.hourHeightPx).toBe(48);
  await act(async () => { zoomRef.current!.step(-1); await Promise.resolve(); });
  expect(hour(10)).toBe('32px');
  expect(onHourHeight).toHaveBeenLastCalledWith(32);
  await act(async () => { zoomRef.current!.step(-1); await Promise.resolve(); });
  expect(hour(10)).toBe('32px');
  expect(await readAgendaHourHeight(held.app.db)).toBe(32);
});

/** The last `task.schedule` queued — the queue keeps one pending per task — or null. */
const lastSchedule = async (): Promise<any> => {
  const rows = await held.app.db.all('select args from queue where type = ? order by seq', ['task.schedule']);

  return rows.length === 0 ? null : JSON.parse(rows.at(-1).args);
};

/** iOS: UIKit's drag through the drop zone's moves (zone points), then the drop. */
function nativeDrag(drag: any, ys: number[]): void {
  expect(drag.draggable).toBe(true);
  act(() => drag.onDragBegin());
  for (const y of ys) act(() => held.zone.onDragMove({ nativeEvent: { y, windowY: y } }));
  act(() => held.zone.onDrop());
  act(() => drag.onDragEnd());
}

/** The band 0-40, the grid from 60: above 40 is the band, 40-60 the fold strip. */
const layBand = () => act(() => {
  held.views['plan-clock-band-box'].onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 40 } } });
  held.views['plan-clock-canvas'].onLayout({ nativeEvent: { layout: { x: 0, y: 60, width: 320, height: 576 } } });
});

/** Android: one finger moved after the long press, claimed by the pinch's responder, then let go. */
function jsDrag(from: number, by: number, letGo: () => void): boolean {
  let claimed = false;

  act(() => { claimed = held.panConfig.onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 10, moveY: from + 10, numberActiveTouches: 1 }); });
  // The claim terminates the chip's own press: its let-go fires, and must open nothing.
  act(letGo);
  act(() => held.panConfig.onPanResponderMove({ nativeEvent: { touches: [] } }, { dx: 0, dy: by, moveY: from + by, numberActiveTouches: 1 }));
  act(() => held.panConfig.onPanResponderRelease());

  return claimed;
}

it('iOS: a task chip dragged takes the new time by the finger\'s travel, and no time on the band', async () => {
  held.native = true;
  await clock({ cards: [timedCard(600, 60)] });
  await ready();

  // 96pt is two hours: 10:00 → 12:00.
  nativeDrag(held.taskHolds.at(-1).drag, [300, 396]);
  await ready();
  expect(await lastSchedule()).toEqual(expect.objectContaining({ task_id: 5, due_date: TOMORROW, due_time: '12:00' }));
  expect(held.app.touch).toHaveBeenCalledTimes(1);

  layBand();
  nativeDrag(held.taskHolds.at(-1).drag, [300, 20]);
  await ready();
  expect(await lastSchedule()).toEqual(expect.objectContaining({ task_id: 5, due_date: TOMORROW, due_time: null }));
});

it('iOS: a block chip dragged moves to the new start; the band and its own start do nothing', async () => {
  held.native = true;
  const { props } = await clock({ blocks: [block(3, 600, 45)] });
  await ready();

  const drag = () => held.holdMenus.at(-1).drag;

  // 48pt is an hour: 10:00 → 11:00.
  nativeDrag(drag(), [100, 148]);
  expect(props.onMoveBlock).toHaveBeenCalledTimes(1);
  expect(props.onMoveBlock).toHaveBeenLastCalledWith(expect.objectContaining({ id: 3, minutes: 45 }), '11:00');

  layBand();
  nativeDrag(drag(), [200, 20]);
  nativeDrag(drag(), [200, 201]);
  expect(props.onMoveBlock).toHaveBeenCalledTimes(1);
});

it('Android: a long press let go unmoved opens the same menu; moved, it drags the task or the block', async () => {
  const { props } = await clock({ blocks: [block(3, 720, 45)], cards: [timedCard(600, 60)] });
  await ready();

  const chip = () => held.chips[`plan-clock-canvas-${TOMORROW}-block-task:7:5-chip`];
  const canvas = () => held.views['plan-clock-canvas'];

  act(() => chip().onLongPress());
  act(() => chip().onPressOut());
  expect(held.actions.at(-1).card).toEqual(expect.objectContaining({ id: 5 }));
  // A bare block: the canvas finds it at 12:10 ((730 - 480) / 60 * 48 = 200), and its let-go is the block menu.
  pressAt(200, true);
  expect(props.onBlockMenu).not.toHaveBeenCalled();
  act(() => canvas().onPressOut());
  expect(props.onBlockMenu).toHaveBeenLastCalledWith(3, { x: 100, y: 200 });
  expect(await lastSchedule()).toBeNull();

  act(() => held.actions.at(-1).onClose());
  held.actions = [];
  act(() => chip().onLongPress());
  expect(jsDrag(100, 96, () => chip().onPressOut())).toBe(true);
  await ready();
  expect(held.actions).toEqual([]);
  expect(await lastSchedule()).toEqual(expect.objectContaining({ task_id: 5, due_time: '12:00' }));

  pressAt(200, true);
  expect(jsDrag(200, -48, () => canvas().onPressOut())).toBe(true);
  expect(props.onBlockMenu).toHaveBeenCalledTimes(1);
  expect(props.onMoveBlock).toHaveBeenLastCalledWith(expect.objectContaining({ id: 3 }), '11:00');
});

it('a past day drags nothing: iOS offers no drag, Android opens the menu at once', async () => {
  const PAST = '2026-09-30';
  const card = { ...timedCard(600, 60), dueDate: PAST };
  const blocks = [block(3, 720, 45, { day: PAST })];

  held.native = true;
  await clock({ shown: PAST, cards: [card], blocks });
  await ready();
  expect(held.taskHolds.at(-1).drag.draggable).toBe(false);
  expect(held.holdMenus.at(-1).drag.draggable).toBe(false);
  cleanup();

  held.native = false;
  const { props } = await clock({ shown: PAST, cards: [card], blocks });
  await ready();

  act(() => held.chips[`plan-clock-canvas-${PAST}-block-task:7:5-chip`].onLongPress());
  expect(held.actions.at(-1).card).toEqual(expect.objectContaining({ id: 5 }));
  pressAt(200, true);
  expect(props.onBlockMenu).toHaveBeenLastCalledWith(3, { x: 100, y: 200 });

  let claimed = true;
  act(() => { claimed = held.panConfig.onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 10, moveY: 210, numberActiveTouches: 1 }); });
  expect(claimed).toBe(false);
  expect(props.onMoveBlock).not.toHaveBeenCalled();
  expect(await lastSchedule()).toBeNull();
});

it('Android: of two bare blocks side by side, a press takes the lane under the finger', async () => {
  const { props } = await clock({ blocks: [block(3, 600, 60), block(4, 630, 60)] });
  await ready();
  layBand();

  // 10:40 is (640 - 480) / 60 * 48 = 128 below the grid's top (60). The columns are x 46-320: lanes of 137, so 251 is the right one.
  pressAt(188, false, 251);
  expect(props.onBlockMenu).toHaveBeenLastCalledWith(4, { x: 251, y: 188 });
  pressAt(188, false, 100);
  expect(props.onBlockMenu).toHaveBeenLastCalledWith(3, { x: 100, y: 188 });

  pressAt(188, true, 251);
  expect(jsDrag(188, 48, () => held.views['plan-clock-canvas'].onPressOut())).toBe(true);
  expect(props.onMoveBlock).toHaveBeenLastCalledWith(expect.objectContaining({ id: 4 }), '11:30');
  pressAt(188, true, 100);
  expect(jsDrag(188, 48, () => held.views['plan-clock-canvas'].onPressOut())).toBe(true);
  expect(props.onMoveBlock).toHaveBeenLastCalledWith(expect.objectContaining({ id: 3 }), '11:00');
});

it('Android: a hold left armed by a chip that went away is dropped by the next one-finger touch, not by a pinch or its own press', async () => {
  await clock({ cards: [timedCard(600, 60)] });
  await ready();

  const chip = () => held.chips[`plan-clock-canvas-${TOMORROW}-block-task:7:5-chip`];
  const touch = (...fingers: unknown[]) => act(() => held.views['plan-clock-pinch'].onTouchStart({ nativeEvent: { pageX: 1, pageY: 1, touches: fingers } }));
  const claims = () => { let claimed = false; act(() => { claimed = held.panConfig.onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 10, moveY: 110, numberActiveTouches: 1 }); }); return claimed; };

  // The press that arms touches down first: it stays armed.
  touch({});
  act(() => chip().onLongPress());
  expect(claims()).toBe(true);
  act(() => held.panConfig.onPanResponderTerminate());

  // A second finger (a pinch) leaves a hold alone; a lone one clears it.
  act(() => chip().onLongPress());
  touch({}, {});
  act(() => chip().onPressOut());
  expect(held.actions.at(-1).card).toEqual(expect.objectContaining({ id: 5 }));
  held.actions = [];
  act(() => chip().onLongPress());
  touch({});
  expect(claims()).toBe(false);
  act(() => chip().onPressOut());
  expect(held.actions).toEqual([]);
  // …and the next hold arms afresh.
  act(() => chip().onLongPress());
  act(() => chip().onPressOut());
  expect(held.actions.at(-1).card).toEqual(expect.objectContaining({ id: 5 }));
});

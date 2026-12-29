// @vitest-environment jsdom
/**
 * Long-press, then move — `useDragReorder` over the REAL screens, the REAL
 * `TaskRow` (its own `Pressable` and `Swipeable`) and a real `freshDb()`
 * store: the order after a drop is the store's own re-read, and the payload
 * is the queue's own row.
 *
 * jsdom has no touch system, so the gesture is driven the way `Swipeable`'s
 * own test drives it: the row's `Pressable` props (`onLongPress`/`onPressOut`)
 * and the `PanResponder` configs, called in the order React Native's responder
 * system calls them — capture claims, the press is terminated, moves, release.
 * Layout is handed to each row's own `onLayout`, in drawing order.
 */
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
  pans: [] as any[],
  press: {} as Record<string, any>,
  views: {} as Record<string, any>,
  knock: null as any,
}));

vi.mock('react-native', async () => {
  const web: any = await import('react-native-web' as string);
  const ui: any = await import('@piju/ui');
  const ReactModule = await vi.importActual<typeof import('react')>('react');
  const AnimatedView = ReactModule.forwardRef((props: any, ref) => {
    if (props.testID) host.views[props.testID] = props;

    return ReactModule.createElement(web.Animated.View, { ...props, ref });
  });

  return {
    ...web,
    ...ui,
    Alert: { alert: vi.fn() },
    Animated: { ...web.Animated, View: AnimatedView },
    PanResponder: { create: (config: any) => { host.pans.push(config); return web.PanResponder.create(config); } },
    Pressable: (props: any) => {
      if (props.testID) host.press[props.testID] = props;

      return ReactModule.createElement(ui.Pressable, props);
    },
  };
});
vi.mock('../../haptics', () => { host.knock = vi.fn(); return { knock: host.knock }; });
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { rail: 24, inline: 16, tiny: 12 } }));
vi.mock('../../theme', () => ({
  activeScheme: () => 'light', colour: {}, radius: {}, shadow: {}, space: {}, text: {}, priorityStripe: () => null,
  themed: (factory: () => unknown) => factory(),
  densityFactor: () => 1, muteColour: (hex: string | null) => hex, activeDensity: () => 'comfortable',
}));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80, Chrome: ({ children }: any) => <div>{children}</div>, useMaterial: () => null }));
vi.mock('../../tabBarInset', () => ({ barClearance: () => 0 }));
vi.mock('@expo/ui/swift-ui', () => ({
  Host: () => null, Menu: () => null, Section: () => null, Button: () => null, Toggle: () => null, Text: () => null, Image: () => null,
}));
vi.mock('@expo/ui/swift-ui/modifiers', () => {
  const mod = (m: string) => (v?: unknown) => ({ m, v });

  return {
    accessibilityLabel: mod('a11y'), buttonStyle: mod('buttonStyle'), disabled: mod('disabled'), frame: mod('frame'),
    menuIndicator: mod('menuIndicator'), menuOrder: mod('menuOrder'), menuStyle: mod('menuStyle'), glassEffect: mod('glassEffect'),
  };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
vi.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
vi.mock('../../sheets/CaptureSheet', () => ({ openCapture: vi.fn() }));
vi.mock('../../platform', () => ({ deviceRandomBytes: vi.fn() }));
// The phone's calendars' native module: never reached from a list (its mark is never set here).
vi.mock('../../deviceCalendar', () => ({}));

const nav = vi.hoisted(() => ({
  setOptions: vi.fn(),
  getParent: () => ({ setOptions: vi.fn() }),
  addListener: () => () => {},
}));

vi.mock('@react-navigation/native', async () => {
  const RealReact = await vi.importActual<typeof import('react')>('react');

  return {
    useNavigation: () => nav, NavigationContext: RealReact.createContext<unknown>(undefined),
    // `useRowColumns`'s own refresh-on-focus — runs once, like an always-focused screen here.
    useFocusEffect: (callback: () => void) => { RealReact.useEffect(() => { callback(); }, []); },
  };
});
vi.mock('../../sheets/host', () => ({ useSheet: () => () => true, useControlledSheet: () => () => {} }));
vi.mock('../../sheets/WhenSheet', () => ({ WhenSheet: () => null }));
vi.mock('../../sheets/ContextMenu', () => ({
  CORNER: { x: 0, y: 0 },
  pointOf: (event?: any) => (event?.nativeEvent ? { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY } : undefined),
  ContextMenu: ({ groups }: any) => (
    <div data-testid="menu">{groups.flatMap((g: any) => g.items).map((one: any) => <span key={one.key}>{one.label}</span>)}</div>
  ),
  ChoiceMenu: () => null,
}));

const held = vi.hoisted(() => ({ app: null as any, revision: 0, listeners: new Set<() => void>() }));

vi.mock('../../state', async () => {
  const ReactModule = await vi.importActual<typeof import('react')>('react');

  return {
    useApp: () => {
      const [, force] = ReactModule.useReducer((n: number) => n + 1, 0);

      ReactModule.useEffect(() => {
        const listener = () => force();

        held.listeners.add(listener);

        return () => { held.listeners.delete(listener); };
      }, []);

      return {
        ...held.app,
        touch: () => {
          held.revision += 1;
          held.listeners.forEach((listener) => listener());
        },
      };
    },
    useView: (read: (app: unknown) => Promise<unknown>, deps: readonly unknown[] = []) => {
      const [value, setValue] = ReactModule.useState<unknown>(null);

      ReactModule.useEffect(() => {
        let alive = true;

        void read(held.app).then((answer) => { if (alive) setValue(answer); });

        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [...deps, held.revision]);

      return value;
    },
  };
});

import { freshDb } from '@piju/core/store/node';
import type { Db } from '@piju/core/store/db';
import { BoardScreen } from '../BoardScreen';
import { MyTasksScreen } from '../MyTasksScreen';
import { writeDisplay } from '../../nav';

afterEach(() => {
  cleanup();
  held.revision = 0;
  held.listeners.clear();
  host.pans = [];
  host.press = {};
  host.views = {};
  host.knock.mockClear();
});

async function ready(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

const queueArgs = async (db: Db, type: string): Promise<any[]> => {
  const rows = await db.all<{ args: string }>('select args from queue where type = ? order by seq', [type]);

  return rows.map((row) => JSON.parse(row.args));
};

/** Every drag-wrapped heading (40pt) and row (50pt), stacked in drawing order. */
function layOut(): void {
  let y = 0;

  for (const node of document.querySelectorAll('[data-testid^="drag-"]')) {
    const id = node.getAttribute('data-testid')!;
    const height = id.startsWith('drag-head:') ? 40 : 50;

    act(() => host.views[id].onLayout({ nativeEvent: { layout: { x: 0, y, width: 320, height } } }));
    y += height;
  }
}

const order = (): number[] => [...document.querySelectorAll('[data-testid^="task-row-10-"]')]
  .map((node) => Number(node.getAttribute('data-testid')!.split('-').at(-1)));
/** The list's own responder: the one config that claims in the capture phase. */
const list = (): any => host.pans.find((one) => one.onMoveShouldSetPanResponderCapture);
/** A row's `Swipeable` — the only other responder these screens build. */
const swipe = (): any => host.pans.find((one) => one.onMoveShouldSetPanResponder && !one.onMoveShouldSetPanResponderCapture);
const row = (id: number): any => host.press[`task-row-10-${id}`];

function hold(id: number): void {
  act(() => row(id).onLongPress({ nativeEvent: { pageX: 40, pageY: 200 } }));
}

/** Claim after a long press, then move `dy` past the claim, then let go — the responder system's own order. */
async function dragBy(id: number, dy: number): Promise<boolean> {
  let claimed = false;

  act(() => { claimed = list().onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 10 }); });
  // The row's `Pressable` is terminated the moment another responder claims.
  act(() => row(id).onPressOut());
  act(() => list().onPanResponderMove({}, { dx: 0, dy: dy - 10, moveY: 300 }));
  await act(async () => { list().onPanResponderRelease({}, { dx: 0, dy: dy - 10 }); });
  await ready();

  return claimed;
}

async function boardOf(n: number): Promise<Db> {
  const db = await freshDb();

  await db.run("insert into workspaces (tenant_id, name, is_default) values (10, 'Acme', 1)");
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (10, 13, 'Marketing', 'workspace')");
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (10, 7, 13, 'Planning', 'a', 0)");

  for (let id = 1; id <= n; id += 1) {
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (10, ?, 13, ?, 'task', 'medium')", [id, `Task ${id}`]);
    await db.run('insert into links (tenant_id, task_id, space_id, section_id, rank, is_home) values (10, ?, 13, 7, ?, 1)', [id, String.fromCharCode(96 + id)]);
  }

  held.app = { db, today: '2026-09-23', locale: 'en', touch: () => {}, look: { accent: 'indigo', muteColours: false } };

  return db;
}

async function mineOf(display: Record<string, unknown>): Promise<Db> {
  const db = await freshDb();

  await db.run("insert into workspaces (tenant_id, name, is_default) values (10, 'Acme', 1)");
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (10, 20, 'Personal', 'private', 1)");
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (10, 5, 20, 'Doing', 'a', 0)");
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (10, 6, 20, 'Later', 'b', 0)");

  for (const [id, section, rank] of [[1, 5, 'a'], [2, 5, 'b'], [3, 6, 'a'], [4, 6, 'b']] as const) {
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, due_date) values (10, ?, 20, ?, 'task', 'medium', null)", [id, `Task ${id}`]);
    await db.run('insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (10, ?, 20, ?, ?, 1, 1)', [id, section, rank]);
    await db.run('insert into mine_links (tenant_id, task_id, section_id, rank) values (10, ?, ?, ?)', [id, section, rank]);
  }

  await writeDisplay(db, 'mine', display);
  held.app = { db, today: '2026-09-23', locale: 'en', touch: () => {}, look: { accent: 'indigo', muteColours: false } };

  return db;
}

it('board: a long press lifts with a knock, and a drag down two rows queues task.move after the row it passed', async () => {
  const db = await boardOf(4);

  render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
  await ready();
  layOut();
  expect(order()).toEqual([1, 2, 3, 4]);

  hold(1);
  expect(host.knock).toHaveBeenCalledOnce();
  // Lifted, not a menu: that waits for a let-go that did not move.
  expect(screen.queryByTestId('menu')).toBeNull();

  // Row 1's centre is 25; 110 down puts it at 135, past row 3's (125), short of row 4's (175).
  expect(await dragBy(1, 110)).toBe(true);

  expect(screen.queryByTestId('menu')).toBeNull();
  expect(order()).toEqual([2, 3, 1, 4]);
  expect(await queueArgs(db, 'task.move')).toEqual([{ task_id: 1, space_id: 13, section_id: 7, after_id: 3 }]);
});

it('board: two drops in a row both hold — the drawn order is cumulative, and the second is anchored off the first', async () => {
  const db = await boardOf(4);

  render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
  await ready();
  layOut();

  hold(1);
  await dragBy(1, 110);
  layOut();
  expect(order()).toEqual([2, 3, 1, 4]);

  // Row 4 (centre 175) up past rows 1 and 3: to 70, between row 2 (25) and row 3 (75).
  hold(4);
  await dragBy(4, -105);

  expect(order()).toEqual([2, 4, 3, 1]);
  expect(await queueArgs(db, 'task.move')).toEqual([
    { task_id: 1, space_id: 13, section_id: 7, after_id: 3 },
    { task_id: 4, space_id: 13, section_id: 7, before_id: 3 },
  ]);
});

it('board: a long press let go without moving opens the menu, and queues nothing', async () => {
  const db = await boardOf(3);

  render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
  await ready();
  layOut();

  hold(2);
  // A few points of drift is still a rest.
  act(() => { expect(list().onMoveShouldSetPanResponderCapture({}, { dx: 1, dy: 3 })).toBe(false); });
  act(() => row(2).onPressOut());
  await ready();

  expect(screen.getByTestId('menu').textContent).toContain('Move up');
  expect(await queueArgs(db, 'task.move')).toEqual([]);
  expect(order()).toEqual([1, 2, 3]);
});

it('board: a horizontal swipe is still the row\'s — before a long press, and after one', async () => {
  const db = await boardOf(1);

  render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
  await ready();
  layOut();

  // No long press: the list never claims, the row's swipe does.
  act(() => { expect(list().onMoveShouldSetPanResponderCapture({}, { dx: 40, dy: 2 })).toBe(false); });
  expect(swipe().onMoveShouldSetPanResponder({}, { dx: 40, dy: 2 })).toBe(true);
  await act(async () => {
    swipe().onPanResponderMove({}, { dx: 120, dy: 0 });
    swipe().onPanResponderRelease({}, { dx: 120, dy: 0, vx: 0 });
  });
  await ready();

  // O21: it reveals When, and completes nothing — the tick completes.
  expect(screen.getByTestId('swipe-shut')).toBeTruthy();
  expect(await queueArgs(db, 'task.complete')).toEqual([]);

  // After a long press, sideways is still the swipe's — and no menu follows. The lift closed the open row.
  hold(1);
  expect(screen.queryByTestId('swipe-shut')).toBeNull();
  act(() => { expect(list().onMoveShouldSetPanResponderCapture({}, { dx: 20, dy: 2 })).toBe(false); });
  act(() => row(1).onPressOut());
  await ready();

  expect(screen.queryByTestId('menu')).toBeNull();
  expect(await queueArgs(db, 'task.move')).toEqual([]);
});

it('board: no drag when sorted or filtered — the long press is the menu at once', async () => {
  for (const display of [{ sort: 'due', filters: {} }, { sort: 'board', filters: { priority: 'medium' } }]) {
    const db = await boardOf(3);

    host.pans = [];
    await writeDisplay(db, 'board:10:13', display);
    render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
    await ready();
    layOut();

    // A filter that hides nothing is still a filter: Move up/down is withdrawn under it too.
    expect(order()).toEqual([1, 2, 3]);
    hold(1);
    await ready();

    expect(screen.getByTestId('menu')).toBeTruthy();
    act(() => { expect(list().onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 40 })).toBe(false); });
    expect(await queueArgs(db, 'task.move')).toEqual([]);
    cleanup();
  }
});

it('board: a drag across a section heading moves the task into that section, after the row it passed', async () => {
  const db = await boardOf(3);

  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (10, 8, 13, 'Doing', 'b', 0)");
  await db.run('update links set section_id = 8 where tenant_id = 10 and task_id = 3');
  render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
  await ready();
  layOut();
  // No section (head), Planning (head) 1 · 2, Doing (head) 3.
  expect(order()).toEqual([1, 2, 3]);

  // Row 1: y 80–130, centre 105. To 255: past Doing's heading (200) and row 3's centre (245).
  hold(1);
  await dragBy(1, 150);

  expect(order()).toEqual([2, 3, 1]);
  expect(await queueArgs(db, 'task.move')).toEqual([{ task_id: 1, space_id: 13, section_id: 8, after_id: 3 }]);
});

it('board: a viewer gets no drag — the long press is the menu at once, and it offers no Move', async () => {
  const db = await boardOf(3);

  await db.run("insert into space_roles (tenant_id, space_id, role) values (10, 13, 'viewer')");
  render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
  await ready();
  layOut();

  hold(2);
  await ready();

  expect(screen.getByTestId('menu').textContent).not.toContain('Move up');
  act(() => { expect(list().onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 40 })).toBe(false); });
  expect(await queueArgs(db, 'task.move')).toEqual([]);
});

it('my tasks: a drag across a section heading places the task in that section, between its new neighbours', async () => {
  const db = await mineOf({ groupBy: 'section', sort: [] });

  render(<MyTasksScreen onOpen={() => {}} />);
  await ready();
  layOut();
  // No section (head), Doing (head) 1 · 2, Later (head) 3 · 4.
  expect(order()).toEqual([1, 2, 3, 4]);

  // Row 1: y 80–130, centre 105. To 260: past Later's heading (200) and row 3 (245), short of row 4 (295).
  hold(1);
  await dragBy(1, 155);

  expect(order()).toEqual([2, 3, 1, 4]);
  expect(await queueArgs(db, 'task.place')).toEqual([{ task_id: 1, section_id: 6, after_id: 3, before_id: 4 }]);
  expect(await queueArgs(db, 'task.move')).toEqual([]);
});

it('my tasks: within a section, a drag sends what Move up would', async () => {
  const db = await mineOf({ groupBy: 'section', sort: [] });

  render(<MyTasksScreen onOpen={() => {}} />);
  await ready();
  layOut();

  // Row 2: centre 155, up 60 to 95 — above row 1's centre (105), below Doing's heading (60).
  hold(2);
  await dragBy(2, -60);

  expect(order()).toEqual([2, 1, 3, 4]);
  expect(await queueArgs(db, 'task.place')).toEqual([{ task_id: 2, section_id: 5, before_id: 1 }]);
});

it('my tasks: no drag when sorted — the long press is the menu at once', async () => {
  const db = await mineOf({ groupBy: 'section', sort: 'when' });

  render(<MyTasksScreen onOpen={() => {}} />);
  await ready();
  layOut();

  hold(1);
  await ready();

  expect(screen.getByTestId('menu')).toBeTruthy();
  act(() => { expect(list().onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 40 })).toBe(false); });
  expect(await queueArgs(db, 'task.place')).toEqual([]);
});

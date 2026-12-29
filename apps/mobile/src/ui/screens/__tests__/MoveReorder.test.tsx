// @vitest-environment jsdom
/**
 * D8 (fix round, finding 16): Move up/Move down over a REAL store — the row's
 * ⋯ menu is the real `TaskActions`, not a stub, so this proves the whole
 * chain: `boardMoveNeighbours`/the personal-board `sectionId` lookup, the
 * real `moveTask`/`placeTask` writers, and the real `board()`/`myTasks()`
 * projections reading the overlay those writers left in the same
 * transaction — the order shown after two presses is the STORE's own order,
 * not a mock's.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';

// iOS's native hold, switchable per test: the REAL `TaskHold` (and so the real
// `useTaskActionGroups` and `HoldMenu`), over a stand-in native row that draws
// the groups it is handed as buttons, beside the row.
const hold = vi.hoisted(() => ({ native: false }));
vi.mock('../../TaskHold', async (original) => ({
  ...await original<object>(),
  get NATIVE_HOLD() { return hold.native; },
}));
vi.mock('../../../../modules/drag-menu', () => ({
  DropZone: null,
  DragMenuRow: ({ groups, draggable, onAction, children }: any) => (
    <div data-testid="native-row" data-draggable={String(draggable)}>
      {children}
      {groups.flatMap((group: any) => group.items.map((item: any) => (
        <button key={`${group.key}/${item.key}`} disabled={item.disabled} onClick={() => onAction({ nativeEvent: { key: `${group.key}/${item.key}` } })}>{item.label}</button>
      )))}
    </div>
  ),
}));

vi.mock('react-native', async () => ({
  ...(await import('react-native-web' as string)), ...(await import('@piju/ui')),
  Alert: { alert: vi.fn() },
}));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { rail: 24, inline: 16, tiny: 12 } }));
vi.mock('../../theme', () => ({
  activeScheme: () => 'light', colour: {}, radius: {}, shadow: {}, space: {}, text: {}, priorityStripe: () => null,
  themed: (factory: () => unknown) => factory(),
  densityFactor: () => 1, muteColour: (hex: string | null) => hex,
}));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80, Chrome: ({ children }: any) => <div>{children}</div> }));
vi.mock('../../tabBarInset', () => ({ barClearance: () => 0 }));
// The phone's calendars' native module: never reached from a list (its mark is never set here).
vi.mock('../../deviceCalendar', () => ({}));
// Round 3 (owner follow-up): `MoreMenu.tsx`'s `headerMenu` is a pure function
// (unused on this harness's `Platform.OS`), but its MODULE imports
// `@expo/ui/swift-ui`, which reaches for a bare `__DEV__` outside Expo's own
// runtime — `MoreMenu.test.tsx`'s own stand-ins, so importing it does not
// crash this file (transitively, through `BoardScreen.tsx`/`MyTasksScreen.tsx`).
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
vi.mock('../../parts', () => ({
  useDone: () => () => {},
  useNotice: () => () => {},
  useOpenFocus: () => () => {},
  Chip: ({ label, onPress }: any) => <button onClick={onPress}>{label}</button>,
  Button: ({ label, onPress }: any) => <button onClick={onPress}>{label}</button>,
  Fab: ({ onPress }: any) => <button onClick={onPress}>Add here</button>,
  Pill: ({ label, onPress }: any) => <button onClick={onPress}>{label}</button>,
  AppBar: ({ note, action }: any) => <div>{note}{action}</div>,
  SectionHeading: ({ label }: any) => <div>{label}</div>,
  Swipeable: ({ children }: any) => children,
}));
vi.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
vi.mock('../../sheets/CaptureSheet', () => ({ openCapture: vi.fn() }));
vi.mock('../../platform', () => ({ deviceRandomBytes: vi.fn() }));
// Owner feedback (this round): select mode hides the tab bar through
// `navigation.getParent()` once — a stand-in tab navigator, so neither
// screen throws reaching for it (this file never enters select mode).
const nav = vi.hoisted(() => ({
  setOptions: vi.fn(),
  getParent: () => ({ setOptions: vi.fn() }),
  addListener: () => () => {},
}));

vi.mock('@react-navigation/native', async () => {
  const RealReact = await vi.importActual<typeof import('react')>('react');
  const ctx = RealReact.createContext<unknown>(undefined);

  return {
    useNavigation: () => nav, NavigationContext: ctx,
    // `useRowColumns`'s own refresh-on-focus — runs once, like an always-focused screen here.
    useFocusEffect: (callback: () => void) => { RealReact.useEffect(() => { callback(); }, []); },
  };
});
// Round 3: My tasks' grouping/sorting now live behind the real `DisplaySheet`
// (a `displaySheet` route), not the header menu's own items — captured here
// and rendered by the real `DisplaySheet` in `Wrapped` below, same
// "the sheet under test is never mocked" rule `MyTasksScreen.test.tsx` uses.
const sheetHost = vi.hoisted(() => ({ display: null as any, open: false, notify: () => {} }));

vi.mock('../../sheets/host', () => ({
  useSheet: (route: string) => (props: any) => {
    if (route === 'displaySheet') {
      sheetHost.display = props;
      sheetHost.open = true;
      sheetHost.notify();
    }

    return true;
  },
  useControlledSheet: () => () => {},
}));
vi.mock('../../sheets/WhenSheet', () => ({ WhenSheet: () => null }));
// The real row menu — an anchored `ContextMenu`/`ChoiceMenu`, stood in as a
// flat button list (TaskActions.test.tsx's own shape), so pressing "Move up"
// is a real click on the real `TaskActions` component's own row.
vi.mock('../../sheets/ContextMenu', () => ({
  CORNER: { x: 0, y: 0 },
  pointOf: () => ({ x: 0, y: 0 }),
  ContextMenu: ({ groups, onClose }: any) => (
    <div data-testid="menu">
      {groups.flatMap((g: any) => g.items).map((one: any) => (
        <button key={one.key} disabled={one.disabled} onClick={() => { onClose(); one.onPress(); }}>{one.label}</button>
      ))}
    </div>
  ),
  ChoiceMenu: ({ choices, onChoose, onClose }: any) => (
    <div data-testid="choice-menu">
      {choices.map((one: any) => <button key={one.value} onClick={() => { onClose(); onChoose(one.value); }}>{one.label}</button>)}
    </div>
  ),
}));
// The row itself stays a stub — its OWN rendering is not under test here,
// only that a long press opens the real menu at an anchor. ⚠️ A PRESS AND ITS
// LET-GO: where a drag is allowed the long press only lifts the row, and the
// menu opens on the release (`useDragReorder`'s hand-off).
vi.mock('../../TaskRow', () => ({
  TaskRow: ({ card, onOpen, onLongPress, onPressOut }: any) => {
    held.rows[`${card.tenantId}-${card.id}`] = { onLongPress, onPressOut };

    return (
      <div>
        <button data-testid={`task-${card.tenantId}-${card.id}`} onClick={onOpen}>{card.title}</button>
        <button data-testid={`task-${card.tenantId}-${card.id}-menu`} onClick={() => { onLongPress?.({ x: 10, y: 10 }); onPressOut?.(); }}>⋯</button>
      </div>
    );
  },
}));

// ⚠️ `touch()` MUST ACTUALLY RE-RENDER, the same as the real `state.tsx`'s own
// revision bump `useView` depends on — a plain object mutation changes
// nothing a mocked hook would notice. `held.revision` is bumped synchronously
// and a module-level listener set forces every subscribed component to
// re-render, so a `useView` effect whose deps read the NEW revision re-fires.
const held = vi.hoisted(() => ({ app: null as any, revision: 0, listeners: new Set<() => void>(), rows: {} as Record<string, any> }));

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
import { DisplaySheet } from '../../sheets/DisplaySheet';

afterEach(() => {
  cleanup();
  held.revision = 0;
  held.listeners.clear();
  nav.setOptions.mockClear();
  sheetHost.display = null;
  sheetHost.open = false;
});

const MemoMyTasksScreen = React.memo(MyTasksScreen);

/** `MyTasksScreen` plus the route the real `DisplaySheet` now opens on. */
function Wrapped(): React.ReactElement {
  const [, force] = React.useState(0);

  React.useEffect(() => {
    sheetHost.notify = () => force((n) => n + 1);

    return () => { sheetHost.notify = () => {}; };
  }, []);

  return (
    <>
      <MemoMyTasksScreen onOpen={() => {}} />
      {sheetHost.open && sheetHost.display ? (
        <DisplaySheet
          {...sheetHost.display}
          onApply={(result: unknown) => {
            sheetHost.display.onApply(result);
            sheetHost.open = false;
            sheetHost.display = null;
            sheetHost.notify();
          }}
          onClose={() => {
            sheetHost.display.onClose();
            sheetHost.open = false;
            sheetHost.display = null;
            sheetHost.notify();
          }}
        />
      ) : null}
    </>
  );
}

async function ready(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

const queueArgs = async (db: Db, type: string): Promise<any[]> => {
  const rows = await db.all<{ args: string }>('select args from queue where type = ? order by seq', [type]);

  return rows.map((row) => JSON.parse(row.args));
};

it('reorders a board with real Move up/down, naming space_id and section_id, and restores the order', async () => {
  const db = await freshDb();

  await db.run("insert into workspaces (tenant_id, name, is_default) values (10, 'Acme', 1)");
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (10, 13, 'Marketing', 'workspace')");
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (10, 7, 13, 'Planning', 'a', 0)");

  for (const [id, title, rank] of [[1, 'First', 'a'], [2, 'Second', 'b'], [3, 'Third', 'c']] as const) {
    await db.run(
      "insert into tasks (tenant_id, id, space_id, title, type, priority) values (10, ?, 13, ?, 'task', 'medium')",
      [id, title]
    );
    await db.run(
      'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home) values (10, ?, 13, 7, ?, 1)',
      [id, rank]
    );
  }

  held.app = { db, today: '2026-09-23', locale: 'en', touch: () => {}, look: { accent: 'indigo' } };

  const order = () => screen.getAllByTestId(/^task-10-\d+$/).map((node) => node.textContent);
  const rowMenu = (id: number) => fireEvent.click(screen.getByTestId(`task-10-${id}-menu`));

  render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
  await ready();

  expect(order()).toEqual(['First', 'Second', 'Third']);

  // Move "Second" up — it should land ahead of "First".
  rowMenu(2);
  await act(async () => { fireEvent.click(screen.getByText('Move up')); });
  await ready();

  expect(order()).toEqual(['Second', 'First', 'Third']);

  // Move "Second" down again — the original order comes back.
  rowMenu(2);
  await act(async () => { fireEvent.click(screen.getByText('Move down')); });
  await ready();

  expect(order()).toEqual(['First', 'Second', 'Third']);

  const moves = await queueArgs(db, 'task.move');

  expect(moves).toHaveLength(2);
  for (const move of moves) {
    expect(move).toMatchObject({ task_id: 2, space_id: 13, section_id: 7 });
  }
});

it('reorders My tasks’ manual (section-grouped) order with real Move up/down, over task.place', async () => {
  const db = await freshDb();

  await db.run("insert into workspaces (tenant_id, name, is_default) values (10, 'Acme', 1)");
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (10, 20, 'Personal', 'private', 1)");
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (10, 5, 20, 'Doing', 'a', 0)");

  for (const [id, title, rank] of [[1, 'Alpha', 'a'], [2, 'Beta', 'b']] as const) {
    await db.run(
      "insert into tasks (tenant_id, id, space_id, title, type, priority, due_date) values (10, ?, 20, ?, 'task', 'medium', null)",
      [id, title]
    );
    await db.run(
      'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (10, ?, 20, 5, ?, 1, 1)',
      [id, rank]
    );
    await db.run(
      'insert into mine_links (tenant_id, task_id, section_id, rank) values (10, ?, 5, ?)',
      [id, rank]
    );
  }

  held.app = { db, today: '2026-09-23', locale: 'en', touch: () => {}, look: { accent: 'indigo' } };

  render(<Wrapped />);
  await ready();

  // Display is a header button (O24) in the native header (`navigation.setOptions`),
  // which this harness only records — `MyTasksScreen.test.tsx`'s own `pressHeader()`.
  const openDisplay = () => act(() => {
    const row = nav.setOptions.mock.calls.at(-1)?.[0].headerRight();

    (React.Children.toArray(row.props.children).find((one: any) => one.props.testID === 'mine-display-open') as any).props.onPress();
  });

  // D9/D8: Display's own Grouping (Section) then Sorting (Manual order) — the
  // only combination Move up/down is offered under.
  openDisplay();
  await ready();
  fireEvent.click(screen.getByTestId('display-grouping'));
  fireEvent.click(screen.getByTestId('display-option-grouping-section'));
  fireEvent.click(screen.getByTestId('display-sorting'));
  fireEvent.click(screen.getByTestId('display-option-sorting-all'));
  fireEvent.click(screen.getByTestId('display-apply'));
  await ready();

  const order = () => screen.getAllByTestId(/^task-10-\d+$/).map((node) => node.textContent);

  expect(order()).toEqual(['Alpha', 'Beta']);

  fireEvent.click(screen.getByTestId('task-10-2-menu'));
  await act(async () => { fireEvent.click(screen.getByText('Move up')); });
  await ready();

  expect(order()).toEqual(['Beta', 'Alpha']);

  fireEvent.click(screen.getByTestId('task-10-2-menu'));
  await act(async () => { fireEvent.click(screen.getByText('Move down')); });
  await ready();

  expect(order()).toEqual(['Alpha', 'Beta']);

  const places = await queueArgs(db, 'task.place');

  expect(places).toHaveLength(2);
  for (const place of places) {
    expect(place).toMatchObject({ task_id: 2, section_id: 5 });
  }
});

/**
 * LOW item (fix round): the row menu's own "Select" wiring, over the REAL
 * `TaskActions` (not mocked away, same as this file's own Move up/down
 * tests) — a long press, then a real click on "Select", enters the
 * board's own select mode with that one row already ticked.
 */
it('boardScreen row menu: Select over the real TaskActions enters select mode with that row ticked', async () => {
  const db = await freshDb();

  await db.run("insert into workspaces (tenant_id, name, is_default) values (10, 'Acme', 1)");
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (10, 13, 'Marketing', 'workspace')");
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (10, 7, 13, 'Planning', 'a', 0)");

  for (const [id, title, rank] of [[1, 'First', 'a'], [2, 'Second', 'b']] as const) {
    await db.run(
      "insert into tasks (tenant_id, id, space_id, title, type, priority) values (10, ?, 13, ?, 'task', 'medium')",
      [id, title]
    );
    await db.run('insert into links (tenant_id, task_id, space_id, section_id, rank, is_home) values (10, ?, 13, 7, ?, 1)', [id, rank]);
  }

  held.app = { db, today: '2026-09-23', locale: 'en', touch: () => {}, look: { accent: 'indigo' } };

  render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
  await ready();

  fireEvent.click(screen.getByTestId('task-10-2-menu'));
  await act(async () => { fireEvent.click(screen.getByText('Select')); });
  await ready();

  expect(nav.setOptions.mock.calls.at(-1)?.[0].title).toBe('1 selected');
});

/** Same wiring, on My tasks. */
it('myTasksScreen row menu: Select over the real TaskActions enters select mode with that row ticked', async () => {
  const db = await freshDb();

  await db.run("insert into workspaces (tenant_id, name, is_default) values (10, 'Acme', 1)");
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (10, 20, 'Personal', 'private', 1)");
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (10, 5, 20, 'Doing', 'a', 0)");

  for (const [id, title, rank] of [[1, 'Alpha', 'a'], [2, 'Beta', 'b']] as const) {
    await db.run(
      "insert into tasks (tenant_id, id, space_id, title, type, priority, due_date) values (10, ?, 20, ?, 'task', 'medium', null)",
      [id, title]
    );
    await db.run('insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (10, ?, 20, 5, ?, 1, 1)', [id, rank]);
    await db.run('insert into mine_links (tenant_id, task_id, section_id, rank) values (10, ?, 5, ?)', [id, rank]);
  }

  held.app = { db, today: '2026-09-23', locale: 'en', touch: () => {}, look: { accent: 'indigo' } };

  render(<Wrapped />);
  await ready();

  fireEvent.click(screen.getByTestId('task-10-2-menu'));
  await act(async () => { fireEvent.click(screen.getByText('Select')); });
  await ready();

  expect(nav.setOptions.mock.calls.at(-1)?.[0].title).toBe('1 selected');
});

// ── iOS: the native hold (`TaskHold`) carries the SAME rows the JS menu does ──

async function seedBoard(): Promise<void> {
  const db = await freshDb();

  await db.run("insert into workspaces (tenant_id, name, is_default) values (10, 'Acme', 1)");
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (10, 13, 'Marketing', 'workspace')");
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (10, 7, 13, 'Planning', 'a', 0)");

  for (const [id, title, rank] of [[1, 'First', 'a'], [2, 'Second', 'b'], [3, 'Third', 'c']] as const) {
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (10, ?, 13, ?, 'task', 'medium')", [id, title]);
    await db.run('insert into links (tenant_id, task_id, space_id, section_id, rank, is_home) values (10, ?, 13, 7, ?, 1)', [id, rank]);
  }

  held.app = { db, today: '2026-09-23', locale: 'en', touch: () => {}, look: { accent: 'indigo' } };
}

const nativeRow = (id: number): HTMLElement => screen.getByTestId(`task-10-${id}`).closest('[data-testid="native-row"]') as HTMLElement;

it('iOS board: the native row is handed the JS menu’s own rows, draggable, and its Move up reorders', async () => {
  await seedBoard();
  render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
  await ready();
  fireEvent.click(screen.getByTestId('task-10-2-menu'));
  await ready();
  const js = within(screen.getByTestId('menu')).getAllByRole('button').map((one) => one.textContent);
  cleanup();

  hold.native = true;
  onTestFinished(() => { hold.native = false; });
  render(<BoardScreen tenantId={10} spaceId={13} onOpen={() => {}} />);
  await ready();

  expect(held.rows['10-2'].onLongPress).toBeUndefined();
  expect(within(nativeRow(2)).getAllByRole('button').slice(2).map((one) => one.textContent)).toEqual(js);
  expect(nativeRow(2).getAttribute('data-draggable')).toBe('true');

  await act(async () => { fireEvent.click(within(nativeRow(2)).getByText('Move up')); });
  await ready();
  expect(screen.getAllByTestId(/^task-10-\d+$/).map((node) => node.textContent)).toEqual(['Second', 'First', 'Third']);
});

it('iOS My tasks: the native Select enters select mode, and then the row has no menu and no drag', async () => {
  const db = await freshDb();

  await db.run("insert into workspaces (tenant_id, name, is_default) values (10, 'Acme', 1)");
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (10, 20, 'Personal', 'private', 1)");
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (10, 5, 20, 'Doing', 'a', 0)");
  await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, due_date) values (10, 2, 20, 'Beta', 'task', 'medium', null)");
  await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (10, 2, 20, 5, 'a', 1, 1)");
  await db.run("insert into mine_links (tenant_id, task_id, section_id, rank) values (10, 2, 5, 'a')");
  held.app = { db, today: '2026-09-23', locale: 'en', touch: () => {}, look: { accent: 'indigo' } };

  hold.native = true;
  onTestFinished(() => { hold.native = false; });
  render(<Wrapped />);
  await ready();

  await act(async () => { fireEvent.click(within(nativeRow(2)).getByText('Select')); });
  await ready();

  expect(nav.setOptions.mock.calls.at(-1)?.[0].title).toBe('1 selected');
  expect(within(nativeRow(2)).queryAllByRole('button').slice(2)).toEqual([]);
  expect(nativeRow(2).getAttribute('data-draggable')).toBe('false');
});

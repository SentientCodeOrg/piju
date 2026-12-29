import * as spaceHistory from '@piju/core/view/spaceNavigation';
// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
// ⚠️ `react-native-web` FIRST, `@piju/ui` SECOND (D9, P3 — `MyTasksScreen.test.tsx`'s
// own note): `ContextMenu`'s own `Pressable` comes from 'react-native', and
// only `@piju/ui`'s wrapped one answers a plain `fireEvent.click` reliably —
// react-native-web's raw one did not fire at all under this harness.
//
// ⚠️ `Modal` STANDS IN TOO — `ContextMenu`'s `afterDismiss` (the header's own
// `⋯`, D9/P3fix) treats every non-Android platform as iOS (`IOS = Platform.OS
// !== 'android'`, and `@piju/ui`'s own `Platform.OS` is `'web'`), so `choose()`
// waits for the real Modal's `onDismiss` before running the pressed row —
// which jsdom's react-native-web Modal never fires on its own. `visible:
// false` says it instead, the same fix `MyTasksScreen.test.tsx` already made.
vi.mock('react-native', async () => ({
  ...(await vi.importActual<object>('react-native-web')),
  ...await import('@piju/ui'),
  Alert: { alert: vi.fn() },
  Modal: ({ children, visible = true, onDismiss }: any) => {
    React.useEffect(() => { if (!visible) onDismiss?.(); }, [visible, onDismiss]);

    return visible ? <div>{children}</div> : null;
  },
}));
// `@react-navigation/native` stays REAL (S1): the board's own Display panel
// is a root-stack route through `../../sheets/host`'s `nav`, so these tests
// wrap the screen in the same thin `Stack.Navigator` the app itself renders
// it under, with the real route registered next to it.
vi.mock('../../theme', () => ({
  activeScheme: () => 'light', colour: {}, radius: {}, shadow: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory(),
  densityFactor: () => 1, muteColour: (hex: string | null) => hex,
}));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { rail: 24, inline: 16, tiny: 12 } }));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80, Chrome: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
// `ContextMenu`/`DisplaySheet` (behind the header's own `⋯`, unmocked below) read it.
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../../parts', () => ({
  useDone: () => () => {},
  useNotice: () => seen.notice,
  completedTaskNews: async (_app: any, task: any) => task,
  Chip: ({ label, onPress, on }: { label: string; onPress: () => void; on?: boolean }) => <button aria-selected={on} onClick={onPress}>{label}</button>,
  Button: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button>,
  Fab: ({ onPress }: { onPress: () => void }) => <button onClick={onPress}>Add here</button>,
  Pill: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button>,
  // The header's words as the reader sees them: `Name 3`, or `Name 3 / 2` under a WIP limit.
  SectionHeading: ({ label, count, limit, over }: { label: string; count?: number; limit?: number | null; over?: boolean }) => <span data-over={String(!!over)}>{`${label} ${count}${limit != null ? ` / ${limit}` : ''}`}</span>,
}));
// The long-press menu's own props — what `move` (Move up/down) it was handed.
const seen = vi.hoisted(() => ({ actions: [] as any[], rows: new Map<number, any>(), notice: vi.fn((_said: string) => {}) }));
vi.mock('../../TaskActions', () => ({ TaskActions: (props: any) => { seen.actions.push(props); return null; } }));
vi.mock('../../sheets/CaptureSheet', () => ({ openCapture: vi.fn() }));
// The bulk bar's Deadline button opens this route for real (S1: navigation
// stays real). The sheet itself stands in as one button that fires `onSet`
// with a canned day — the same "prove the wiring, not the calendar grid"
// split `../../sheets/host`'s own `useSheetRoute` is built for.
vi.mock('../../sheets/WhenSheet', async () => {
  const { useSheetRoute } = await vi.importActual<typeof import('../../sheets/host')>('../../sheets/host');

  return {
    WhenSheetRoute: () => {
      const { props, settle } = useSheetRoute<{ onSet: (schedule: unknown) => unknown; onClose: () => void }>();

      if (!props) return null;

      return <button data-testid="when-sheet-pick-day" onClick={() => settle(() => props.onSet({ due_date: '2026-10-01' }))} />;
    },
  };
});
// `onSelectToggle`'s own button (`task-select-{id}`) lets a test pick a
// SUBSET of cards while selecting — fix round item 5's own cross-board bulk
// assign needs exactly two of several cards picked, not "select all".
vi.mock('../../TaskRow', () => ({
  TaskRow: (props: { card: { id: number; title: string }; onOpen: () => void; onSelectToggle: () => void; hidden?: ReadonlySet<string>; hideSelf?: boolean; trailing?: string | null }) => { seen.rows.set(props.card.id, props); const { card, onOpen, onSelectToggle, hidden, hideSelf, trailing } = props; return (
    <>
      {trailing ? <i data-testid={`trailing-${card.id}`}>{trailing}</i> : null}
      <i data-testid="row-hidden" data-hidden={[...(hidden ?? [])].sort().join(',')} data-hide-self={String(!!hideSelf)} />
      <button data-testid="task" onClick={onOpen}>{card.title}</button>
      <button data-testid={`task-select-${card.id}`} onClick={onSelectToggle} />
    </>
  ); },
}));
const appFlags = vi.hoisted(() => ({ manyWorkspaces: false }));
vi.mock('../../state', () => ({ useApp: () => ({ db: {}, today: '2026-09-20', locale: 'en', manyWorkspaces: appFlags.manyWorkspaces, look: { theme: 'light', accent: 'indigo', muteColours: false }, touch: vi.fn() }), useView: (read: (held: unknown) => unknown) => read({ db: {}, today: '2026-09-20' }) }));
vi.mock('@piju/core/actions/write', () => ({
  pinSpace: vi.fn(), completeTask: vi.fn(), reopenTask: vi.fn(), scheduleTask: vi.fn(),
  assignTask: vi.fn(), editTask: vi.fn(), moveTask: vi.fn(), deleteTask: vi.fn(),
  createSavedView: vi.fn(async () => ({})), updateSavedView: vi.fn(async () => ({})), deleteSavedView: vi.fn(async () => ({})),
  createSection: vi.fn(async () => ({ seq: 5 })), renameSection: vi.fn(async () => ({})),
  reorderSections: vi.fn(async () => ({})), deleteSection: vi.fn(async () => ({})),
  setSectionLimit: vi.fn(async () => ({})), duplicateSection: vi.fn(async () => ({})),
}));
const sectionRole = vi.hoisted(() => ({ canEdit: true, canManage: true }));
// ⚠️ SYNCHRONOUS, LIKE `board()`'S OWN MOCK ABOVE — this file's `useView` mock
// calls `read()` and uses its return value directly, with no `await`.
// Round 3: `readMark`/`writeMark` back the Display panel's own per-device
// mark (`nav.ts`'s real `readDisplay`/`writeDisplay`, unmocked, read it) —
// held in module state so a relaunch (a re-`draw()`) sees what an earlier
// one wrote, the same store a real relaunch reopens.
const marks = vi.hoisted(() => ({ byName: new Map<string, string>(), names: new Set<string>() }));

// O16: the calendar layouts draw `CalendarScreen`; its props are what these tests read.
const calendar = vi.hoisted(() => ({ props: null as any }));
vi.mock('../CalendarScreen', () => ({ CalendarScreen: (props: any) => { calendar.props = props; return <div data-testid="calendar-screen" data-mode={props.mode} />; } }));

const heldViews = vi.hoisted(() => ({ list: [] as unknown[] }));
/** Who the store and the facets say the reader is; `known: false` is the first render, before either has answered. */
const heldMe = vi.hoisted(() => ({ known: true }));

/**
 * `storedPeople(db, tenantId, spaceId)` — keyed by board, a test's own.
 * `all` is what an unset (workspace-wide) call answers — fix round item 5's
 * own "too many distinct home boards to fan out" fallback.
 */
const heldPeople = vi.hoisted(() => ({ all: [] as Array<{ id: number; name: string }>, byBoard: new Map<number, Array<{ id: number; name: string }>>() }));

vi.mock('@piju/core/store/store', () => ({
  // ⚠️ THE THIRD ARG IS THE BOARD — the bulk assignee menu offers only its
  // own viewers (`TaskService::assign()`'s `canView`); unset, the whole
  // workspace roster (`heldPeople.all`).
  storedPeople: (_db: unknown, _tenantId: number, spaceId?: number) => (spaceId === undefined ? heldPeople.all : heldPeople.byBoard.get(spaceId) ?? []),
  storedSavedViews: () => heldViews.list,
  storedMe: () => (heldMe.known ? { id: 42, name: 'Ada', initials: 'A' } : null),
  defaultSavedView: (views: { isDefault: boolean; shared: boolean }[]) => views.find((one) => one.isDefault && !one.shared) ?? views.find((one) => one.isDefault) ?? null,
  readMark: (_db: unknown, name: string) => Promise.resolve(marks.byName.get(name) ?? null),
  // Fix round, finding 3: the mark NAME is captured too — `board:${tenantId}
  // :${spaceId}`, never bare `board`, or a second board silently inherited
  // the first one's sort/filters.
  writeMark: (_db: unknown, name: string, at: string) => { marks.byName.set(name, at); marks.names.add(name); return Promise.resolve(); },
}));
// Round 3 (owner follow-up): `headerMenu` is a pure function, unused on this
// harness's `Platform.OS` ('web'), but its MODULE imports `@expo/ui/swift-ui`,
// which reaches for a bare `__DEV__` outside Expo's own runtime —
// `MoreMenu.test.tsx`'s own stand-ins, so importing `headerMenu` does not
// crash this file.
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
vi.mock('@piju/core/view/search', async () => ({ ...await vi.importActual('@piju/core/view/search'), facets: () => ({ spaces: [{ tenantId: 10, spaceId: 13, name: 'Marketing' }], people: heldMe.known ? [{ id: 42, name: 'Ada', isMe: true }] : [], labels: [{ id: 9, name: 'Launch' }] }) }));
// `extra`: additional cards a single test can add (a due-filter test's own
// overdue row) without disturbing every other test's exact-3-card `order()`.
// An extra card may carry its own `spaceId` — a cross-posted card
// (`links.is_home` false) whose HOME board differs from the one this screen
// is showing (fix round item 5's own bulk-assign fixture) — and its own
// `sectionId` (default Planning) or `parentTaskId` (a sub-task: folded under
// a drawn parent, promoted with `parents` when its parent is not drawn).
const boardFixture = vi.hoisted(() => ({
  sections: [{ id: 7, name: 'Planning' }, { id: 8, name: 'Doing' }] as Array<{ id: number; name: string; isDone?: boolean; wipLimit?: number | null }>,
  extra: [] as Array<{ id: number; title: string; dueDate: string | null; dueTime: string | null; priority: string; spaceId?: number; sectionId?: number | null; parentTaskId?: number }>,
  parents: [] as Array<{ tenantId: number; id: number; title: string }>,
  fields: [] as Array<{ id: number; name: string; type: 'select'; choices: { label: string; color: null }[] }>,
  answers: {} as Record<string, Record<number, string>>,
  /** Task ids the reader may edit — `spaceMarks().editable`; `null` is every one. */
  editable: null as number[] | null,
}));

// ⚠️ SYNCHRONOUS, LIKE THIS FILE'S `useView` — `myTasks(…, space)` is core's REAL
// `shapeMyTasks()` over the fixture, so every sort, filter and grouping here
// is core's own, as the phone runs it.
vi.mock('@piju/core/view/mine', async () => {
  const real = await vi.importActual<typeof import('@piju/core/view/mine')>('@piju/core/view/mine');

  return {
    ...real,
    myTasks: (_db: unknown, today: string, _filter: unknown, _scope: unknown, narrow: any, sort: any, group: any, direction: any,
      _sections: unknown, subtasks: boolean, _fields: unknown, _collab: unknown, space: { tenantId: number; spaceId: number }, _clock: unknown, list = true) => {
      const cards = [
        { id: 1, title: 'No date', dueDate: null, dueTime: null, priority: 'low' },
        { id: 2, title: 'Due first', dueDate: '2026-09-20', dueTime: null, priority: 'medium' },
        { id: 3, title: 'Urgent', dueDate: '2026-09-21', dueTime: null, priority: 'urgent' },
        ...boardFixture.extra,
      ].map((c: any) => ({
        tenantId: space.tenantId, spaceId: space.spaceId, parentTaskId: null, durationMinutes: null, pending: false, local: false,
        late: false, when: null, assignee: null, blockedCount: 0, blockedTooltip: '', openSubtasks: 0, spaceName: 'Marketing', workspaceName: 'Acme',
        ...c, type: c.id === 3 ? 'milestone' : 'task', done: c.id === 1, completedAt: c.id === 1 ? '2026-09-19T10:00:00Z' : null,
        assignedTo: c.id === 3 ? 42 : null, labels: c.id === 3 ? [{ id: 9, name: 'Launch', color: null }] : [],
      }));
      const top = cards.filter((one) => one.parentTaskId === null || !cards.some((other) => other.id === one.parentTaskId));

      return real.shapeMyTasks(subtasks ? top : cards.filter((one) => one.parentTaskId === null), today, {
        filter: null, workspaces: [], held: 0, narrow, sort, direction, group, me: 42, space, personalBoard: space, promotes: subtasks && list,
        places: Object.fromEntries(cards.map((one) => [`${space.tenantId}:${one.id}`, String(one.id).padStart(4, '0')])),
        sections: boardFixture.sections.map((one) => ({ tenantId: space.tenantId, isDone: false, wipLimit: null, ...one })),
        taskSections: cards.map((one) => ({ tenantId: space.tenantId, id: one.id, sectionId: one.sectionId === undefined ? 7 : one.sectionId, isHome: true, onBoard: true })),
        ...(subtasks ? { subtasks: cards.filter((one) => one.parentTaskId !== null), parents: boardFixture.parents } : {}),
        fields: boardFixture.fields,
        fieldValues: boardFixture.answers,
        fieldAnswers: Object.fromEntries(Object.entries(boardFixture.answers).map(([key, byField]) => [key, Object.fromEntries(Object.entries(byField).map(([id, value]) => [id, [value]]))])),
      });
    },
  };
});

vi.mock('@piju/core/view/boards', () => ({
  canEditBoard: () => sectionRole.canEdit,
  canManageBoard: () => sectionRole.canManage,
  boards: async () => ({ workspaces: [{ tenantId: 10, name: 'Acme', boards: [{ tenantId: 10, spaceId: 13, name: 'Marketing' }, { tenantId: 10, spaceId: 14, name: 'Sales' }] }] }),
  spaceFace: () => ({ icon: null, emoji: '🌱', color: null }),
  spaceMarks: (_db: unknown, _tenantId: number, _spaceId: number, ids: number[]) => ({
    name: 'Marketing', workspaceName: 'Acme', pinned: false, alsoOn: new Map(), subtasks: new Map(),
    editable: new Set(boardFixture.editable ?? ids),
  }),
}));
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { nav } from '../../sheets/host';
import { DisplaySheetRoute } from '../../sheets/DisplaySheet';
import { WhenSheetRoute } from '../../sheets/WhenSheet';
import { BoardScreen } from '../BoardScreen';
import { presetsFor } from '@piju/core/view/presets';
import { pinSpace, completeTask, reopenTask, scheduleTask, createSection, renameSection, reorderSections, deleteSection, setSectionLimit, duplicateSection } from '@piju/core/actions/write';
import { Alert, Platform } from 'react-native';
import { useSheetRoute } from '../../sheets/host';
import { openCapture } from '../../sheets/CaptureSheet';
afterEach(() => { cleanup(); vi.clearAllMocks(); seen.actions = []; seen.rows.clear(); sectionRole.canEdit = true; sectionRole.canManage = true; boardFixture.extra = []; boardFixture.parents = []; boardFixture.fields = []; boardFixture.answers = {}; boardFixture.editable = null; boardFixture.sections = [{ id: 7, name: 'Planning' }, { id: 8, name: 'Doing' }]; marks.byName.clear(); marks.names.clear(); calendar.props = null; heldPeople.byBoard.clear(); heldPeople.all = []; });

const Stack = createNativeStackNavigator();

// The two sheet routes as buttons: the form's own fields and ✓, the action sheet's rows.
function FormStub() {
  const { props, settle } = useSheetRoute<any>();

  if (!props) return null;

  return <div data-testid="form-stub" data-title={props.title} data-can-apply={String(props.canApply)} data-value={props.form.props.value}>
    {props.form}
    <button data-testid="form-apply" onClick={() => void props.onApply().then((ok: boolean) => ok && settle())} />
  </div>;
}
function ActionStub() {
  const { props, settle } = useSheetRoute<any>();

  if (!props) return null;

  return <div>{props.actions.map((one: any) => <button key={one.key} data-testid={`act-${one.key}`} onClick={() => settle(() => one.run())}>{one.label}</button>)}</div>;
}

function draw(props: React.ComponentProps<typeof BoardScreen>): void {
  render(
    <NavigationContainer ref={nav}>
      <Stack.Navigator>
        <Stack.Screen name="board">{() => <BoardScreen {...props} />}</Stack.Screen>
        <Stack.Screen name="displaySheet" component={DisplaySheetRoute} />
        <Stack.Screen name="whenSheet" component={WhenSheetRoute} />
        <Stack.Screen name="formSheet" component={FormStub} />
        <Stack.Screen name="actionSheet" component={ActionStub} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const order = () => screen.getAllByTestId('task').map(row => row.textContent);
/** `nav.ts`'s own collapse mark — My tasks' and a space's alike. */
const COLLAPSE_MARK = 'mine_section_collapse';

/**
 * O24: the header's right side is Layout + Display. `createNativeStackNavigator`'s
 * own header is a native surface `react-native-web` draws nothing for under
 * jsdom, so this reads the REAL options `BoardScreen` set and calls the
 * `onPress` of the control with that testID — the exact closure a real press
 * runs. On this harness's `Platform.OS` ('web') `headerRight` is the row of
 * Pressables Android draws.
 */
const pressHeader = (testID: string) => act(() => {
  const options = nav.getCurrentOptions() as { headerRight?: () => React.ReactElement<{ children: React.ReactNode }> };
  const control = React.Children.toArray(options.headerRight!().props.children)
    .find((one) => (one as React.ReactElement<{ testID?: string }>).props.testID === testID) as React.ReactElement<{ onPress: () => void }>;

  control.props.onPress();
});
const openDisplay = () => pressHeader('board-display-open');
const pickLayout = (key: string) => { pressHeader('board-layout-open'); fireEvent.click(screen.getByTestId(`context-menu-${key}`)); };

/**
 * Owner feedback (this round): "Select all"/"Done" moved off the (now
 * removed) `MineBulkBar` and into select mode's own header
 * `headerLeft`/`headerRight` — read `onPress` straight off the real element
 * the REAL navigation's current options hold (`openMenu`'s own comment,
 * above, on why this file reads `nav.getCurrentOptions()` rather than
 * rendering a header nobody draws under jsdom).
 */
const selectAll = () => act(() => {
  const options = nav.getCurrentOptions() as { headerLeft?: () => React.ReactElement };

  (options.headerLeft!().props as { onPress: () => void }).onPress();
});
const doneSelect = () => act(() => {
  const options = nav.getCurrentOptions() as { headerRight?: () => React.ReactElement };

  (options.headerRight!().props as { onPress: () => void }).onPress();
});
const applyDisplay = () => fireEvent.click(screen.getByTestId('display-apply'));
const cancelDisplay = () => fireEvent.click(screen.getByTestId('display-cancel'));
const openSub = (testId: string) => fireEvent.click(screen.getByTestId(testId));
const pickOption = (page: string, value: string) => fireEvent.click(screen.getByTestId(`display-option-${page}-${value || 'all'}`));

it('sorts only the display and can restore the board order without any write', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  expect(order()).toEqual(['No date', 'Due first', 'Urgent']);

  openDisplay(); openSub('display-sorting'); pickOption('sorting', 'when'); applyDisplay();
  expect(order()).toEqual(['Due first', 'Urgent', 'No date']);

  openDisplay(); openSub('display-sorting'); pickOption('sorting', 'priority'); applyDisplay();
  expect(order()).toEqual(['Urgent', 'Due first', 'No date']);

  openDisplay(); openSub('display-sorting'); pickOption('sorting', ''); applyDisplay();
  expect(order()).toEqual(['No date', 'Due first', 'Urgent']);

  for (const write of [pinSpace, completeTask, reopenTask, scheduleTask]) expect(write).not.toHaveBeenCalled();
});

/** Round 3, R4: no pager — the FAB captures into the space, a section header's "Add here" into that section. */
it('opens the task it names, captures into the space, and into a section from its header', async () => {
  const open = vi.fn();
  draw({ tenantId: 10, spaceId: 13, onOpen: open });

  openDisplay(); openSub('display-sorting'); pickOption('sorting', 'priority'); applyDisplay();

  fireEvent.click(screen.getByRole('button', { name: 'Urgent' }));
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 3, tenantId: 10, spaceId: 13 }));
  fireEvent.click(screen.getByRole('button', { name: 'Add here' }));
  expect(openCapture).toHaveBeenCalledWith({ spaceId: 13 });

  await pressHold('section:10:8');
  fireEvent.click(await screen.findByTestId('act-add'));
  expect(openCapture).toHaveBeenLastCalledWith({ spaceId: 13, sectionId: 8 });
});

it('exposes the selected sorting choice in the Display panel', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openDisplay();
  openSub('display-sorting');

  // Manual order, the board's own — the empty stack.
  expect(screen.getByTestId('display-option-sorting-all').getAttribute('aria-selected')).toBe('true');
});

it('combines board filters with sorting, and clears them without leaving the section', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openDisplay(); openSub('display-sorting'); pickOption('sorting', 'priority'); applyDisplay();

  openDisplay();
  openSub('display-filter-assigneeId');
  pickOption('filter:assigneeId', '42');
  openSub('display-filter-labelId');
  pickOption('filter:labelId', '9');
  applyDisplay();

  expect(order()).toEqual(['Urgent']);

  openDisplay();
  fireEvent.click(screen.getByTestId('display-reset'));
  applyDisplay();

  expect(order()).toEqual(['Urgent', 'Due first', 'No date']);

  openDisplay();
  openSub('display-sorting');
  expect(screen.getByTestId('display-option-sorting-priority').getAttribute('aria-selected')).toBe('true');
});

it('distinguishes a filtered-empty board and keeps capture available', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openDisplay();
  openSub('display-filter-kind');
  pickOption('filter:kind', 'task');
  openSub('display-filter-assigneeId');
  pickOption('filter:assigneeId', '42');
  applyDisplay();

  expect(screen.getByText('No tasks match these filters.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Add here' }));
  expect(openCapture).toHaveBeenCalledWith({ spaceId: 13 });
});

it('sets the native header title from the board it read (D9)', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  expect(nav.getCurrentOptions()).toMatchObject({ title: 'Marketing' });
});

it('has no band under the header: no workspace note, Notes or Files icon, no "section · count" line (O25)', () => {
  appFlags.manyWorkspaces = true;
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {}, onOpenNotes: () => {}, onOpenSearch: () => {} });

  expect(screen.queryByRole('button', { name: 'Notes' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Files' })).toBeNull();
  expect(screen.queryByText('Acme')).toBeNull();
  expect(screen.queryByText('Planning · 3')).toBeNull();
  appFlags.manyWorkspaces = false;
});

it('draws the workspace under the space name in the title, only for an account with several (O25)', () => {
  // The Pressable's one child is the title fragment: its own children are the lines.
  const lines = () => ((nav.getCurrentOptions() as { headerTitle: () => React.ReactElement }).headerTitle() as any).props.children.props.children as unknown[];

  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  expect(flat(lines())).not.toContain('Acme');
  cleanup();

  appFlags.manyWorkspaces = true;
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  expect(flat(lines()).replace('🌱', '')).toBe('MarketingAcme');
  // The name is line one, the workspace line two.
  expect(flat((lines()[0] as React.ReactElement))).toContain('Marketing');
  expect(flat(lines()[1])).toBe('Acme');
  appFlags.manyWorkspaces = false;
});

/** O17: the title is a custom `headerTitle` — the real element `BoardScreen` built, its own `onPress` called. */
const openTitle = () => act(() => {
  const options = nav.getCurrentOptions() as { headerTitle?: () => React.ReactElement };

  (options.headerTitle!().props as { onPress: () => void }).onPress();
});
/** O24: Select moved from the old `⋯` into the title's dropdown. */
const openSelect = () => { openTitle(); fireEvent.click(screen.getByTestId('context-menu-select')); };

it('the title carries the space name and face, and its menu holds Pin and Settings; the band has no pin (O17)', () => {
  const onOpenSettings = vi.fn();
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {}, onOpenNotes: () => {}, onOpenSettings });

  const title = (nav.getCurrentOptions() as { headerTitle: () => React.ReactElement }).headerTitle();
  expect((title.props as { accessibilityLabel: string }).accessibilityLabel).toBe('Marketing');
  expect(screen.queryByRole('button', { name: 'Pin to Spaces' })).toBeNull();

  openTitle();
  fireEvent.click(screen.getByTestId('context-menu-pin'));
  expect(pinSpace).toHaveBeenCalledWith(expect.anything(), 10, 13, true);

  openTitle();
  fireEvent.click(screen.getByTestId('context-menu-settings'));
  expect(onOpenSettings).toHaveBeenCalledTimes(1);
});

it('an editor or a viewer gets no Settings in the title menu: it is the manager\'s (R3, SpaceMast.php:162)', () => {
  for (const canEdit of [true, false]) {
    sectionRole.canManage = false;
    sectionRole.canEdit = canEdit;
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {}, onOpenNotes: () => {}, onOpenSettings: () => {} });

    openTitle();
    expect(screen.getByTestId('context-menu-pin')).toBeTruthy();
    expect(screen.queryByTestId('context-menu-settings')).toBeNull();
    cleanup();
  }
});

it('the title menu holds Views, Notes and Files above Pin, and they open what the band icons did (O25)', () => {
  const onOpenSearch = vi.fn();
  const onOpenNotes = vi.fn();
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {}, onOpenNotes, onOpenSearch });

  openTitle();
  const keys = screen.getAllByTestId(/^context-menu-(?!scrim)/).map((one) => one.getAttribute('data-testid'));
  expect(keys.slice(0, 4)).toEqual(['context-menu-views', 'context-menu-notes', 'context-menu-files', 'context-menu-pin']);
  fireEvent.click(screen.getByTestId('context-menu-notes'));
  expect(onOpenNotes).toHaveBeenCalledTimes(1);

  openTitle(); fireEvent.click(screen.getByTestId('context-menu-files'));
  expect(onOpenSearch).toHaveBeenLastCalledWith('files');

  openTitle(); fireEvent.click(screen.getByTestId('context-menu-search'));
  expect(onOpenSearch).toHaveBeenLastCalledWith('tasks');
});

it('offers Notes and Files only when the screen was given them', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  openTitle();

  expect(screen.queryByTestId('context-menu-notes')).toBeNull();
  expect(screen.queryByTestId('context-menu-files')).toBeNull();
});

/**
 * Round 3, R4: the web's space controls — Grouping (`TaskGrouping::OPTIONS`
 * + field keys, section first), Sorting (`TaskSort::OPTIONS` + field keys,
 * assignee included) and every `SpaceFilters` row, Kind and the field
 * columns included. O24: no Layout tiles and no Views page — Layout is a
 * header control, saved views are the S9 chips.
 */
it('shows the board’s own Display options — Grouping, the web’s sorts and every filter, no layouts or views', () => {
  boardFixture.fields = [{ id: 5, name: 'Stage', type: 'select', choices: [{ label: 'Alpha', color: null }] }];
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openDisplay();

  expect(screen.queryByTestId('display-layouts')).toBeNull();
  expect(screen.queryByTestId('display-views')).toBeNull();
  for (const row of ['kind', 'assigneeId', 'priority', 'due', 'labelId', 'status', 'creator', 'created', 'modified', 'completed', 'field:5']) {
    expect(screen.getByTestId(`display-filter-${row}`)).toBeTruthy();
  }

  openSub('display-grouping');
  expect(screen.getByTestId('display-option-grouping-section').getAttribute('aria-selected')).toBe('true');
  for (const key of ['due', 'assignee', 'priority', 'creator', 'created', 'modified', 'completed', 'label', 'field.5']) {
    expect(screen.getByTestId(`display-option-grouping-${key}`)).toBeTruthy();
  }
  fireEvent.click(screen.getByTestId('display-back'));

  openSub('display-sorting');
  for (const key of ['all', 'title', 'when', 'priority', 'assignee', 'creator', 'label', 'created', 'modified', 'completed', 'field.5']) {
    expect(screen.getByTestId(`display-option-sorting-${key}`)).toBeTruthy();
  }
});

/**
 * Fix round, finding 7: the board's Display panel offers Open/Done through a
 * Status filter row, not the plain "Show completed" toggle — the old board
 * sheet could ask for "Done only" (`git show HEAD:apps/mobile/src/ui/
 * BoardFilterControl.tsx`'s own `filterDone`/`filterOpen`); the boolean
 * toggle could never do that.
 */
it('offers a three-way Status filter (Open/Done), replacing the plain toggle', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openDisplay();

  expect(screen.queryByTestId('display-show-completed')).toBeNull();
  openSub('display-filter-status');
  expect(screen.getByTestId('display-option-filter:status-open')).toBeTruthy();
  expect(screen.getByTestId('display-option-filter:status-done')).toBeTruthy();

  pickOption('filter:status', 'done');
  applyDisplay();

  expect(order()).toEqual(['No date']);
});

/**
 * Fix round, finding 3: one `display_board` mark used to be shared by EVERY
 * board — keyed per board now (`board:${tenantId}:${spaceId}`).
 */
it('keys the Display mark per board, not one shared `display_board`', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openDisplay(); openSub('display-sorting'); pickOption('sorting', 'priority'); applyDisplay();

  expect(marks.names.has('display_board:10:13')).toBe(true);
  expect(marks.names.has('display_board')).toBe(false);
});

/** Fix round, finding 3: a visible indicator on the `⋯` when a board filter is on — never invisible. */
it('shows a count on the `⋯` when a board filter is on', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  const before = nav.getCurrentOptions() as { headerRight: () => React.ReactElement };
  const { queryByText, unmount } = render(before.headerRight());

  expect(queryByText('1')).toBeNull();
  unmount();

  openDisplay();
  openSub('display-filter-priority');
  pickOption('filter:priority', 'high');
  applyDisplay();

  const after = nav.getCurrentOptions() as { headerRight: () => React.ReactElement };

  render(after.headerRight());
  expect(screen.getByText('1')).toBeTruthy();
});

/** ✕ discards a Display session — the board order and filters stay as they were. */
it('✕ discards a Display session instead of applying it', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openDisplay();
  openSub('display-sorting');
  pickOption('sorting', 'priority');
  cancelDisplay();

  expect(order()).toEqual(['No date', 'Due first', 'Urgent']);
});

/** Round 3, item 3: the Display choice is a per-device mark, and survives a relaunch. */
it('keeps the Display choice across a relaunch (remount with the same store)', async () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openDisplay(); openSub('display-sorting'); pickOption('sorting', 'priority'); applyDisplay();
  expect(order()).toEqual(['Urgent', 'Due first', 'No date']);

  cleanup();
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  await act(async () => {});

  expect(order()).toEqual(['Urgent', 'Due first', 'No date']);
});

/**
 * D7 (fix round, finding 7): a bulk complete of every ticked row is N queued
 * commands, one per task, run SEQUENTIALLY (`await act` drains every turn a
 * `for await` loop needs — a `Promise.all` would not need this and that
 * difference is exactly what finding 7 asks to be true).
 */
it('bulk-completes every selected row as its own queued command, in order', async () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openSelect();
  selectAll();
  await act(async () => { fireEvent.click(screen.getByTestId('board-bulk-complete')); });

  expect(completeTask).toHaveBeenCalledTimes(3);
  const order = vi.mocked(completeTask).mock.calls.map((call) => call[2]);

  expect(order).toEqual([1, 2, 3]);
});

/** The mode stays on after a bulk act, but the ticks clear — `Mine.tsx`'s own `runAct`. */
it('clears the ticks but stays in selecting mode after a bulk act', async () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openSelect();
  selectAll();
  await act(async () => { fireEvent.click(screen.getByTestId('board-bulk-complete')); });

  expect(screen.getByTestId('board-bulk-complete')).toBeTruthy();
  expect(nav.getCurrentOptions()).toMatchObject({ title: '0 selected' });
});

/** D7: leaving selection mode clears the bar without touching the queue. */
it('leaves selection mode on Done, writing nothing', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openSelect();
  selectAll();
  doneSelect();

  expect(screen.queryByTestId('board-bulk-complete')).toBeNull();
  expect(completeTask).not.toHaveBeenCalled();
});

/** iOS: select mode sets native header items, and Done must drop the Select all one — only the normal-mode effect resets it. */
it('on iOS, Done drops the native Select all item from the header', () => {
  const was = Platform.OS;

  Platform.OS = 'ios';
  try {
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

    // iOS: the title is the native `TitleMenu` — its rows are handed in as `groups`, Select among them.
    const title = (nav.getCurrentOptions() as { headerTitle: () => React.ReactElement }).headerTitle() as any;
    expect(title.props.testID).toBe('board-title');
    act(() => title.props.groups.flatMap((group: any) => group.items).find((item: any) => item.key === 'select').onPress());
    const left = (nav.getCurrentOptions() as any).unstable_headerLeftItems();
    expect(left).toHaveLength(1);
    expect(left[0].type).toBe('button');

    act(() => (nav.getCurrentOptions() as any).unstable_headerRightItems()[0].onPress());
    expect((nav.getCurrentOptions() as any).unstable_headerLeftItems).toBeUndefined();
  } finally {
    Platform.OS = was;
  }
});

/** D8: the pure half of "Move up"/"Move down" — no `Db`, no rendering. */
it('computes Move up/down against the board’s own displayed order', async () => {
  const { boardMoveNeighbours } = await import('../BoardScreen');
  const cards = [{ id: 1, tenantId: 10 }, { id: 2, tenantId: 10 }, { id: 3, tenantId: 10 }];

  expect(boardMoveNeighbours(cards, 1, 10)).toEqual({ beforeId: undefined, afterId: 2 });
  expect(boardMoveNeighbours(cards, 2, 10)).toEqual({ beforeId: 1, afterId: 3 });
  expect(boardMoveNeighbours(cards, 3, 10)).toEqual({ beforeId: 2, afterId: undefined });
  expect(boardMoveNeighbours(cards, 99, 10)).toBeNull();
});

/**
 * Fix round, finding 12: a neighbour is dropped only when it is BOTH unsent
 * (a local, negative id — `Mine.tsx`'s own `anchor()`) AND in another
 * workspace — the queue can still resolve a same-workspace temp id when the
 * command goes out, but a temp id minted in a different tenant never will.
 */
it('keeps a same-workspace unsent neighbour, and drops one that is both unsent and cross-workspace', async () => {
  const { boardMoveNeighbours } = await import('../BoardScreen');
  const cards = [
    { id: -1, tenantId: 11 }, // locally created AND in another workspace — the one case the guard excludes
    { id: 2, tenantId: 10 },
    { id: -3, tenantId: 10 }, // locally created, same workspace — still a valid anchor
  ];

  expect(boardMoveNeighbours(cards, 2, 10)).toEqual({ beforeId: undefined, afterId: -3 });
});

/**
 * Finding: `filterBoardCards` takes `today` as a third argument and filters
 * by `priority`/`due` too — `BoardScreen` passes it through, and an overdue
 * filter narrows the board the same way Kind/Assignee already do.
 */
it('narrows the board to overdue tasks, through the Display panel’s Due row', () => {
  boardFixture.extra = [{ id: 4, title: 'Overdue task', dueDate: '2026-09-18', dueTime: null, priority: 'low' }];
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  expect(order()).toEqual(['No date', 'Due first', 'Urgent', 'Overdue task']);

  openDisplay();
  openSub('display-filter-due');
  pickOption('filter:due', 'overdue');
  applyDisplay();

  expect(order()).toEqual(['Overdue task']);
});

/** Fix round, finding 16: bulk priority/assignee/section/delete payloads. */
it('sends the right payload for bulk priority, assignee, section and delete', async () => {
  const { assignTask, editTask, moveTask, deleteTask } = await import('@piju/core/actions/write');

  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openSelect();
  selectAll();

  fireEvent.click(screen.getByTestId('board-bulk-priority'));
  fireEvent.click(screen.getByTestId('context-menu-priority-urgent'));
  await act(async () => {});
  expect(editTask).toHaveBeenCalledWith({}, 10, 1, { priority: 'urgent' });
  expect(editTask).toHaveBeenCalledWith({}, 10, 2, { priority: 'urgent' });
  expect(editTask).toHaveBeenCalledWith({}, 10, 3, { priority: 'urgent' });

  doneSelect();
  openSelect();
  selectAll();

  fireEvent.click(screen.getByTestId('board-bulk-assign'));
  fireEvent.click(screen.getByTestId('context-menu-assign-none'));
  await act(async () => {});
  expect(assignTask).toHaveBeenCalledWith({}, 10, 1, null);

  doneSelect();
  openSelect();
  selectAll();

  fireEvent.click(screen.getByTestId('board-bulk-move'));
  fireEvent.click(screen.getByTestId('context-menu-section-8'));
  await act(async () => {});
  expect(moveTask).toHaveBeenCalledWith({}, 10, 1, { spaceId: 13, sectionId: 8, at: 'end' });

  const { Alert } = await import('react-native');

  doneSelect();
  openSelect();
  selectAll();
  fireEvent.click(screen.getByTestId('board-bulk-delete'));
  const confirm = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!.find((one) => one.style === 'destructive')!;

  await act(async () => confirm.onPress!());
  expect(deleteTask).toHaveBeenCalledWith({}, 10, 1);
  expect(seen.notice).toHaveBeenLastCalledWith('3 deleted.');
});

/**
 * Owner bug (8eef9d32): the bulk assignee menu offered every workspace
 * member. `storedPeople(db, tenantId, spaceId)` narrows it to this board —
 * `TaskService::assign()`'s own `canView` check — never a colleague who
 * shares only some OTHER board with the reader.
 */
it('offers the bulk assignee menu only this board\'s people', async () => {
  const { assignTask } = await import('@piju/core/actions/write');
  heldPeople.byBoard.set(13, [{ id: 5, name: 'Dee' }]);
  heldPeople.byBoard.set(99, [{ id: 6, name: 'Eve' }]);

  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openSelect();
  selectAll();
  fireEvent.click(screen.getByTestId('board-bulk-assign'));

  expect(screen.getByTestId('context-menu-assign-5')).toBeTruthy();
  expect(screen.queryByTestId('context-menu-assign-6')).toBeNull();

  fireEvent.click(screen.getByTestId('context-menu-assign-5'));
  await act(async () => {});
  expect(assignTask).toHaveBeenCalledWith({}, 10, 1, 5);
});

/**
 * Fix round item 5: a card drawn on this board can be cross-posted
 * (`links.is_home` false) and keep a DIFFERENT home board — and
 * `TaskService::assign` checks THAT board, not this screen's. Bulk-selecting
 * across two home boards offers only their intersection: nobody either
 * board's own roster would refuse.
 */
it('offers the intersection of each selected task\'s own home board when they differ', async () => {
  const { assignTask } = await import('@piju/core/actions/write');
  boardFixture.extra = [{ id: 4, title: 'Cross-posted', dueDate: null, dueTime: null, priority: 'low', spaceId: 99 }];
  heldPeople.byBoard.set(13, [{ id: 5, name: 'Dee' }, { id: 7, name: 'Zoe' }]);
  heldPeople.byBoard.set(99, [{ id: 7, name: 'Zoe' }, { id: 6, name: 'Eve' }]);

  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openSelect();
  fireEvent.click(screen.getByTestId('task-select-1')); // this board (13)
  fireEvent.click(screen.getByTestId('task-select-4')); // cross-posted, home board 99
  await act(async () => {});
  fireEvent.click(screen.getByTestId('board-bulk-assign'));

  expect(screen.getByTestId('context-menu-assign-7')).toBeTruthy();
  expect(screen.queryByTestId('context-menu-assign-5')).toBeNull();
  expect(screen.queryByTestId('context-menu-assign-6')).toBeNull();

  fireEvent.click(screen.getByTestId('context-menu-assign-7'));
  await act(async () => {});
  expect(assignTask).toHaveBeenCalledWith({}, 10, 1, 7);
});

/**
 * Fix round item 5: past a handful of distinct home boards, fanning out one
 * `storedPeople` read per board stops being "cheap" — the whole workspace
 * roster is offered instead, and a task whose own board refuses the pick is
 * simply refused server-side, same as it would be refused directly.
 */
it('falls back to the whole workspace roster past a handful of distinct home boards', async () => {
  boardFixture.extra = Array.from({ length: 9 }, (_, i) => ({
    id: 10 + i, title: `Elsewhere ${i}`, dueDate: null, dueTime: null, priority: 'low', spaceId: 100 + i,
  }));
  heldPeople.all = [{ id: 8, name: 'Workspace-wide Wren' }];
  heldPeople.byBoard.set(13, [{ id: 5, name: 'Dee' }]);

  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openSelect();
  selectAll(); // 1 card on this board + 9 elsewhere = 10 distinct home boards
  await act(async () => {});
  fireEvent.click(screen.getByTestId('board-bulk-assign'));

  expect(screen.getByTestId('context-menu-assign-8')).toBeTruthy();
  expect(screen.queryByTestId('context-menu-assign-5')).toBeNull();
});

/** The bulk bar's Deadline button: picking a day queues one `task.schedule` per selected row. */
it('bulk-sets a deadline on every selected row through the date picker', async () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openSelect();
  selectAll();
  fireEvent.click(screen.getByTestId('board-bulk-deadline'));
  fireEvent.click(screen.getByTestId('context-menu-deadline-set'));
  await act(async () => { fireEvent.click(screen.getByTestId('when-sheet-pick-day')); });

  expect(scheduleTask).toHaveBeenCalledTimes(3);
  expect(scheduleTask).toHaveBeenCalledWith({}, 10, 1, { due_date: '2026-10-01' });
  expect(scheduleTask).toHaveBeenCalledWith({}, 10, 2, { due_date: '2026-10-01' });
  expect(scheduleTask).toHaveBeenCalledWith({}, 10, 3, { due_date: '2026-10-01' });
  expect(nav.getCurrentOptions()).toMatchObject({ title: '0 selected' });
});

/** The bulk bar's "No deadline" choice: no picker, straight to clearing due_date AND due_time. */
it('bulk-clears the deadline on every selected row without opening the picker', async () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openSelect();
  selectAll();
  fireEvent.click(screen.getByTestId('board-bulk-deadline'));
  await act(async () => { fireEvent.click(screen.getByTestId('context-menu-deadline-clear')); });

  expect(scheduleTask).toHaveBeenCalledWith({}, 10, 1, { due_date: null, due_time: null });
  expect(screen.queryByTestId('when-sheet-pick-day')).toBeNull();
  expect(nav.getCurrentOptions()).toMatchObject({ title: '0 selected' });
});

/** Round 3, item 1: "Select" moved off a standalone button and into the ⋯ menu. */
it('enters select mode from the ⋯ menu’s own Select row', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openSelect();

  expect(screen.getByTestId('board-bulk-complete')).toBeTruthy();
});

/**
 * Fix round, finding 1 (HIGH): Done used to leave the header exactly as
 * select mode left it — the board's own name never came back, and
 * `headerLeft` (the "Select all" button) stayed instead of the native back
 * button.
 */
it('Done restores the header: the board’s own title, no headerLeft', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  expect(nav.getCurrentOptions()).toMatchObject({ title: 'Marketing' });

  openSelect();
  expect(nav.getCurrentOptions()).toMatchObject({ title: '0 selected' });

  doneSelect();

  expect(nav.getCurrentOptions()).toMatchObject({ title: 'Marketing', headerLeft: undefined });
});

/** O24: the header's right side is Layout + Display only; the old ⋯ rows sit in the title's dropdown with Pin and Settings. */
it('draws Layout and Display on the right and moves Search, Select and Plan with AI into the title dropdown (O24)', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {}, onOpenSearch: () => {}, onOpenSettings: () => {}, onPlanWithAi: () => {} });

  const row = (nav.getCurrentOptions() as { headerRight: () => React.ReactElement<{ children: React.ReactNode }> }).headerRight();
  const controls = React.Children.toArray(row.props.children) as React.ReactElement<{ testID: string; label: string }>[];

  expect(controls.map((one) => one.props.testID)).toEqual(['board-layout-open', 'board-display-open']);
  expect(controls[0].props.label).toBe('Layout: List');

  openTitle();
  for (const key of ['pin', 'settings', 'search', 'select', 'plan-with-ai']) {
    expect(screen.getByTestId(`context-menu-${key}`)).toBeTruthy();
  }
  expect(screen.queryByTestId('context-menu-display')).toBeNull();
});

/** O24: the Layout menu ticks the layout on screen, and its label follows the pick. */
it('the Layout menu ticks the current layout and names it (O24)', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  pressHeader('board-layout-open');
  expect(screen.getByTestId('context-menu-list').getAttribute('aria-selected')).toBe('true');
  expect(screen.getByTestId('context-menu-month').getAttribute('aria-selected')).toBe('false');
  fireEvent.click(screen.getByTestId('context-menu-month'));

  const row = (nav.getCurrentOptions() as { headerRight: () => React.ReactElement<{ children: React.ReactNode }> }).headerRight();
  const [layout] = React.Children.toArray(row.props.children) as React.ReactElement<{ label: string }>[];

  expect(layout.props.label).toBe('Layout: Month');
});

/** D10: the web's other board orders run through core's comparator — title A→Z, folded. */
it('sorts by a web order the board did not offer before', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });

  openDisplay(); openSub('display-sorting'); pickOption('sorting', 'title'); applyDisplay();

  expect(order()).toEqual(['Due first', 'No date', 'Urgent']);
});

/** The title's "Views ›" row (O25) — the rows inside it are `context-menu-<key>`. */
const openViews = () => { openTitle(); fireEvent.click(screen.getByTestId('context-menu-views')); };
/** What the header's title draws now: the name, and the view or preset on, muted after it. */
const flat = (node: any): string => (node == null || typeof node === 'boolean' ? '' : typeof node === 'object' ? (Array.isArray(node) ? node.map(flat).join('') : flat(node.props?.children)) : String(node));
// Read off the element, never mounted: a second mounted title would steal the menu's anchor ref.
const titleText = () => flat((nav.getCurrentOptions() as { headerTitle: () => React.ReactElement }).headerTitle()).replace('🌱', '');
const openZtoA = { tenantId: 10, id: 5, spaceId: 13, name: 'Open, Z to A', view: 'list', mode: null, scope: null, state: 'done=hide&sort=title%3Adesc', isDefault: false, shared: false };

/** D11: a board's own saved view applies offline — its order and its filters, at one press. */
it('applies the board’s saved view from the title menu’s Views row', () => {
  heldViews.list = [openZtoA];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });

  openViews();
  fireEvent.click(screen.getByTestId('context-menu-5'));

  expect(order()).toEqual(['Urgent', 'Due first']);
  heldViews.list = [];
});

/** O25: the name follows the title, Display Apply keeps the view in Manage, and the ticked view again restores the board. */
it('names the view after the title, and its row toggles it off', async () => {
  heldViews.list = [openZtoA];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });

  expect(titleText()).toBe('Marketing');
  openViews(); fireEvent.click(screen.getByTestId('context-menu-5'));
  expect(titleText()).toBe('Marketing · Open, Z to A');

  openDisplay(); openSub('display-sorting'); pickOption('sorting', 'priority'); applyDisplay();
  await waitFor(() => expect(titleText()).toBe('Marketing'));
  openViews();
  expect(screen.getByTestId('context-menu-manage')).toBeTruthy();
  fireEvent.click(screen.getByTestId('context-menu-5'));
  expect(titleText()).toBe('Marketing · Open, Z to A');

  openViews(); fireEvent.click(screen.getByTestId('context-menu-5'));
  expect(titleText()).toBe('Marketing');
  expect(order()).toEqual(['No date', 'Due first', 'Urgent']);
  heldViews.list = [];
});

it('has no chips row; the Views row holds the five presets even with no saved view', () => {
  heldViews.list = [openZtoA];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });
  expect(titleText()).toBe('Marketing');
  openViews();
  expect(screen.getByTestId('context-menu-5')).toBeTruthy();
  fireEvent.click(screen.getByTestId('context-menu-submenu-back'));
  fireEvent.click(screen.getByTestId('context-menu-scrim'));

  heldViews.list = [];
  cleanup();
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });
  openViews();

  // core's `presetsFor('board')`: "Waiting on others" is here; Mine's Pinned and Snoozed & someday are not.
  for (const key of [...presetsFor('board').map((one) => one.key), 'save']) expect(screen.getByTestId(`context-menu-${key}`)).toBeTruthy();
  for (const key of ['pinned', 'held']) expect(screen.queryByTestId(`context-menu-${key}`)).toBeNull();
  expect(screen.queryByTestId('context-menu-manage')).toBeNull();
  fireEvent.click(screen.getByTestId('context-menu-incomplete'));
  expect(titleText()).toBe('Marketing · Incomplete tasks');
});

/** "Waiting on others" (board only): I raised it, someone else holds it, it is open — and it needs to know who I am. */
it('applies Waiting on others, and is not offered a reader nobody can name', () => {
  heldViews.list = [];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });
  openViews();
  fireEvent.click(screen.getByTestId('context-menu-waiting'));

  expect(titleText()).toBe('Marketing · Waiting on others');
});

/** The reader is unknown on the first render, and `assignee=me` then resolves to nobody — an unfiltered board, not "Just my tasks". */
it('ticks no view on a fresh unfiltered space while the reader is not yet known', () => {
  heldMe.known = false;
  heldViews.list = [{ ...openZtoA, id: 8, name: 'Mine', state: 'assignee=me' }];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });

  expect(titleText()).toBe('Marketing');
  openViews();
  expect(screen.getByTestId('context-menu-save')).toBeTruthy();
  heldMe.known = true;
  heldViews.list = [];
});

/** `TaskSavedViewService::nameIn()` reads only the reader's own rows; a colleague's shared view does not take a name. */
it('refuses a name the reader already uses, but not one only a shared view holds', () => {
  heldViews.list = [openZtoA, { ...openZtoA, id: 8, name: 'Team view', shared: true }];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });
  openViews(); fireEvent.click(screen.getByTestId('context-menu-save'));
  const name = screen.getByTestId('mine-saved-view-name');

  fireEvent.change(name, { target: { value: 'open, z to a' } });
  expect(screen.getByTestId('form-stub').getAttribute('data-can-apply')).toBe('false');
  fireEvent.change(name, { target: { value: 'Team view' } });
  expect(screen.getByTestId('form-stub').getAttribute('data-can-apply')).toBe('true');
  heldViews.list = [];
});

it('the Views submenu keeps its "Views" heading over the saved rows', () => {
  heldViews.list = [openZtoA];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });
  openViews();

  // The back row and the group's own title.
  expect(screen.getAllByText('Views')).toHaveLength(2);
  heldViews.list = [];
});

/** `TaskSavedViewService::PRESETS` and `currentIn()`: Save only when the screen is neither a preset nor a saved view. */
it('hides Save while the screen matches a preset or a saved view, and shows Update once it drifts', () => {
  heldViews.list = [openZtoA];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });

  openViews();
  expect(screen.getByTestId('context-menu-save')).toBeTruthy();
  fireEvent.click(screen.getByTestId('context-menu-overdue'));
  openViews();
  expect(screen.queryByTestId('context-menu-save')).toBeNull();
  fireEvent.click(screen.getByTestId('context-menu-5'));

  openViews();
  expect(screen.queryByTestId('context-menu-save')).toBeNull();
  fireEvent.click(screen.getByTestId('context-menu-manage'));
  expect(screen.queryByTestId('context-menu-update')).toBeNull();
  fireEvent.click(screen.getByTestId('context-menu-submenu-back'));
  fireEvent.click(screen.getByTestId('context-menu-submenu-back'));
  heldViews.list = [];
});

/** The web's own three acts on a space view: rename, update, star, delete — nothing narrower. */
it('Manage holds Rename, Update, the space default and Delete, and each writes what the web does', async () => {
  const { updateSavedView, deleteSavedView } = await import('@piju/core/actions/write');
  const { Alert } = await import('react-native');

  heldViews.list = [openZtoA];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });
  openViews(); fireEvent.click(screen.getByTestId('context-menu-5'));
  openDisplay(); openSub('display-sorting'); pickOption('sorting', 'priority'); applyDisplay();
  await waitFor(() => expect(titleText()).toBe('Marketing'));

  openViews(); fireEvent.click(screen.getByTestId('context-menu-manage'));
  expect(screen.getByTestId('context-menu-rename')).toBeTruthy();
  expect(screen.getByText('Open this space here')).toBeTruthy();
  fireEvent.click(screen.getByTestId('context-menu-update'));
  await waitFor(() => expect(updateSavedView).toHaveBeenLastCalledWith(expect.anything(), 5, { view: 'list', mode: null, state: 'done=hide&sort=priority' }));

  openViews(); fireEvent.click(screen.getByTestId('context-menu-manage'));
  fireEvent.click(screen.getByTestId('context-menu-toggle-default'));
  await waitFor(() => expect(updateSavedView).toHaveBeenLastCalledWith(expect.anything(), 5, { isDefault: true }));

  openViews(); fireEvent.click(screen.getByTestId('context-menu-manage'));
  fireEvent.click(screen.getByTestId('context-menu-delete'));
  expect(deleteSavedView).not.toHaveBeenCalled();
  const confirm = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!.find((one: any) => one.style === 'destructive')!;
  confirm.onPress!();
  expect(deleteSavedView).toHaveBeenCalledWith(expect.anything(), 5);
  heldViews.list = [];
});

it('a shared view offers no Manage', () => {
  heldViews.list = [{ ...openZtoA, shared: true }];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });
  openViews(); fireEvent.click(screen.getByTestId('context-menu-5'));
  openViews();

  expect(screen.queryByTestId('context-menu-manage')).toBeNull();
  heldViews.list = [];
});

/** D10: the web's due windows reach the board through core's `narrowCards` — `today` was not offered before. */
it('narrows the board by a due window the web offers, through the Display panel', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });

  openDisplay(); openSub('display-filter-due'); pickOption('filter:due', 'today'); applyDisplay();

  expect(order()).toEqual(['Due first']);
});

/** B2 review: a board view's `label=none` keeps the unlabelled cards rather than emptying the board. */
it('applies a board view that narrows to unlabelled cards', () => {
  heldViews.list = [{ tenantId: 10, id: 6, spaceId: 13, name: 'No label', view: 'list', scope: null, state: 'label=none', isDefault: false, shared: false }];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });

  openViews(); fireEvent.click(screen.getByTestId('context-menu-6'));

  expect(order()).toEqual(['No date', 'Due first']);
  heldViews.list = [];
});

/** D11 review: a board with no display state of its own opens on its default view, as its bare URL does. */
it('Reset view is hidden on a fresh board, shown after a preset, and puts the board back', () => {
  heldViews.list = [];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });

  openViews();
  expect(screen.queryByTestId('context-menu-reset')).toBeNull();
  fireEvent.click(screen.getByTestId('context-menu-overdue'));
  expect(titleText()).toBe('Marketing · Overdue');
  openViews();
  fireEvent.click(screen.getByTestId('context-menu-reset'));

  expect(titleText()).toBe('Marketing');
  openViews();
  expect(screen.queryByTestId('context-menu-reset')).toBeNull();
});

it('Reset view goes back to the default saved view when one is set', () => {
  heldViews.list = [{ ...openZtoA, isDefault: true }];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });

  openViews(); fireEvent.click(screen.getByTestId('context-menu-overdue'));
  openViews(); fireEvent.click(screen.getByTestId('context-menu-reset'));

  expect(titleText()).toBe('Marketing · Open, Z to A');
  heldViews.list = [];
});

it('opens on the board’s default view when the device holds no display state', async () => {
  heldViews.list = [{ tenantId: 10, id: 7, spaceId: 13, name: 'Urgent first', view: 'list', scope: null, state: 'sort=priority', isDefault: true, shared: true }];
  draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });
  await act(async () => {});

  expect(order()).toEqual(['Urgent', 'Due first', 'No date']);
  heldViews.list = [];
});

/** P2: the board's name and workspace are said once, by the band above; the reader's own face stays (an unassigned row draws none). */
it('hides the board and the workspace on its rows, and never hides the reader’s face', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  const first = screen.getAllByTestId('row-hidden')[0]!;

  expect(first.getAttribute('data-hidden')).toContain('space');
  expect(first.getAttribute('data-hidden')).toContain('workspace');
  expect(first.getAttribute('data-hide-self')).toBe('false');
});

/** S2: the section tools, for a reader whose role can edit — on a section's header now (R4). */
const header = (key: string) => screen.getByTestId(`board-section-collapse-${key}`);
// react-native-web arms a hold from a real press-down and fires it after its own delay.
async function pressHold(key: string): Promise<void> {
  await waitFor(() => header(key));
  fireEvent.mouseDown(header(key));
  await act(async () => { await new Promise((done) => setTimeout(done, 650)); });
  fireEvent.mouseUp(header(key));
}

it('adds a section from the trailing Add section', async () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  fireEvent.click(screen.getByTestId('board-add-section'));
  const field = await screen.findByLabelText('Section name');
  expect(screen.getByTestId('form-stub').dataset.canApply).toBe('false');
  fireEvent.change(field, { target: { value: '  Later ' } });
  await act(async () => { fireEvent.click(screen.getByTestId('form-apply')); });

  expect(createSection).toHaveBeenCalledWith(expect.anything(), 10, 13, '  Later ');
});

/**
 * Round 3, R4 (replaces the pager's chips): every section is a header — "No
 * section" first, as the web's list — with its count, a done tick on a done
 * section and `n / limit` under a WIP limit; a press folds it, per device.
 */
it('draws every section as a collapsible header with its count, the done tick and the WIP limit', async () => {
  boardFixture.sections = [{ id: 7, name: 'Planning', wipLimit: 2 }, { id: 8, name: 'Doing', isDone: true }];
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  expect(header('nosection:10').textContent).toMatch(/ 0$/);
  expect(within(header('section:10:7')).getByText('Planning 3 / 2').getAttribute('data-over')).toBe('true');
  expect(within(header('section:10:8')).getByText('Doing 0').getAttribute('data-over')).toBe('false');
  expect(screen.getByTestId('board-section-done-section:10:8')).toBeTruthy();
  expect(screen.queryByTestId('board-section-done-section:10:7')).toBeNull();

  fireEvent.click(header('section:10:7'));
  await waitFor(() => expect(screen.queryAllByTestId('task')).toHaveLength(0));
  expect(within(header('section:10:7')).getByText('Planning 3 / 2')).toBeTruthy();
  await waitFor(() => expect(marks.byName.get(COLLAPSE_MARK)).toContain('section:10:7'));

  fireEvent.click(header('section:10:7'));
  await waitFor(() => expect(order()).toEqual(['No date', 'Due first', 'Urgent']));
});

/**
 * Round 3, R4 / fact 4: a sub-task folds under its drawn parent. One whose
 * parent is not drawn is promoted, with its chip, only while a filter narrows
 * (`PromotedSubtasks::among()`); unfiltered it is no row of its own.
 */
it('draws a folded sub-task under its parent, and a promoted one with its “Sub-task of” chip', () => {
  boardFixture.extra = [
    { id: 6, title: 'Child step', dueDate: null, dueTime: null, priority: 'low', parentTaskId: 2 },
    { id: 7, title: 'Orphan step', dueDate: null, dueTime: null, priority: 'low', parentTaskId: 99 },
  ];
  boardFixture.parents = [{ tenantId: 10, id: 99, title: 'Launch plan' }];
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  // Unfiltered: the child under its parent, the orphan nowhere.
  expect(order()).toEqual(['No date', 'Due first', 'Child step', 'Urgent']);
  expect(within(screen.getByTestId('board-child-10:6')).getByText('Child step')).toBeTruthy();
  expect(screen.queryByTestId('trailing-7')).toBeNull();
  expect(screen.queryByTestId('trailing-6')).toBeNull();

  // Narrowed: the orphan stands on its own, naming its parent.
  openDisplay(); openSub('display-filter-priority'); pickOption('filter:priority', 'low'); applyDisplay();
  expect(order()).toEqual(['No date', 'Orphan step']);
  expect(screen.getByTestId('trailing-7').textContent).toBe('Sub-task of Launch plan');
});

/** Round 3, R4: a field column groups the board, one header per answer, unanswered last. */
it('groups the board by a field column through Display, and folds its buckets', async () => {
  boardFixture.fields = [{ id: 5, name: 'Stage', type: 'select', choices: [{ label: 'Alpha', color: null }] }];
  boardFixture.answers = { '10:2': { 5: 'Alpha' } };
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openDisplay(); openSub('display-grouping'); pickOption('grouping', 'field.5'); applyDisplay();

  expect(screen.getByText('Alpha 1')).toBeTruthy();
  expect(screen.getByText(/ 2$/).textContent).toMatch(/2$/);
  expect(order()).toEqual(['Due first', 'No date', 'Urgent']);
  expect(JSON.parse(marks.byName.get('display_board:10:13')!)).toMatchObject({ group: 'field.5' });
  // Every group folds, as on the web — a derived bucket keyed to this board.
  fireEvent.click(header('field=Alpha'));
  await waitFor(() => expect(order()).toEqual(['No date', 'Urgent']));
  await waitFor(() => expect(marks.byName.get(COLLAPSE_MARK)).toContain('field=Alpha:13'));
  fireEvent.click(header('field=Alpha'));
  await waitFor(() => expect(order()).toEqual(['Due first', 'No date', 'Urgent']));

  openDisplay(); openSub('display-filter-field:5'); pickOption('filter:field:5', 'v:Alpha'); applyDisplay();
  expect(order()).toEqual(['Due first']);
});

it('renames from a hold on a header, moves and deletes, each as its own write', async () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  await pressHold('section:10:7');
  expect(screen.queryByTestId('act-up')).toBeNull();
  fireEvent.click(await screen.findByTestId('act-down'));
  await act(async () => {});
  expect(reorderSections).toHaveBeenCalledWith(expect.anything(), 10, 13, [8, 7]);

  await pressHold('section:10:8');
  expect(screen.queryByTestId('act-down')).toBeNull();
  fireEvent.click(await screen.findByTestId('act-up'));
  await act(async () => {});
  expect(reorderSections).toHaveBeenLastCalledWith(expect.anything(), 10, 13, [8, 7]);

  await pressHold('section:10:8');
  fireEvent.click(await screen.findByTestId('act-delete'));
  const [title, , buttons] = (Alert.alert as any).mock.calls.at(-1);
  expect(title).toBe('Delete this section?');
  expect(deleteSection).not.toHaveBeenCalled();
  await act(async () => { buttons[1].onPress(); });
  expect(deleteSection).toHaveBeenCalledWith(expect.anything(), 10, 8);

  await pressHold('section:10:7');
  fireEvent.click(await screen.findByTestId('act-rename'));
  const field = await screen.findByLabelText('Section name');
  // The web shim's field is uncontrolled, so the prefill is read off the element the sheet was handed.
  expect(screen.getByTestId('form-stub').dataset.value).toBe('Planning');
  fireEvent.change(field, { target: { value: 'Plan' } });
  await act(async () => { fireEvent.click(screen.getByTestId('form-apply')); });
  expect(renameSection).toHaveBeenCalledWith(expect.anything(), 10, 7, 'Plan');
});

it('draws no tools for a reader who cannot edit', async () => {
  sectionRole.canEdit = false;
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  expect(screen.queryByTestId('board-add-section')).toBeNull();
  await pressHold('section:10:7');
  expect(await screen.findByTestId('act-add')).toBeTruthy();
  expect(screen.queryByTestId('act-rename')).toBeNull();
});

/** Fact 9: every row write is the row's own `canEdit` — a row the reader cannot edit offers no Move up/down, and no drag. */
it('offers Move up/down only on a row the reader may edit, and only in manual order by section, unfiltered', async () => {
  const { moveTask } = await import('@piju/core/actions/write');
  const press = (id: number) => act(() => seen.rows.get(id).onLongPress());

  boardFixture.editable = [2];
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  press(1);
  expect(seen.actions.at(-1).move).toBeUndefined();
  press(2);
  expect(seen.actions.at(-1).move).toMatchObject({ canUp: true, canDown: true });
  await act(async () => { await seen.actions.at(-1).move.onDown(); });
  expect(moveTask).toHaveBeenCalledWith({}, 10, 2, { spaceId: 13, sectionId: 7, afterId: 3 });

  openDisplay(); openSub('display-filter-priority'); pickOption('filter:priority', 'medium'); applyDisplay();
  press(2);
  expect(seen.actions.at(-1).move).toBeUndefined();

  openDisplay(); fireEvent.click(screen.getByTestId('display-reset')); openSub('display-sorting'); pickOption('sorting', 'title'); applyDisplay();
  press(2);
  expect(seen.actions.at(-1).move).toBeUndefined();
});

/** O21: a row's swipe Move offers this space's own sections, and moves within this space, at the end. */
it('gives each row a swipe Move over this space\'s sections', async () => {
  const { moveTask } = await import('@piju/core/actions/write');

  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  const { move, card } = seen.rows.get(1);

  expect(move.sections.map((one: { id: number }) => one.id)).toEqual(expect.arrayContaining([7, 8]));
  await act(async () => { await move.place(card, 8); });
  expect(moveTask).toHaveBeenCalledWith({}, 10, 1, { spaceId: 13, sectionId: 8, at: 'end' });
});

/** O16: a Layout pick renders `CalendarScreen` scoped to this space, and leaves the list behind. */
it('the Layout switch renders CalendarScreen with `space` set', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  expect(screen.queryByTestId('calendar-screen')).toBeNull();

  pickLayout('month');

  expect(screen.getByTestId('calendar-screen').getAttribute('data-mode')).toBe('month');
  expect(calendar.props.space).toEqual({ tenantId: 10, spaceId: 13, narrow: {} });
  expect(calendar.props.mineFilter).toBeUndefined();
  expect(screen.queryAllByTestId('task')).toHaveLength(0);
  openViews();
  expect(screen.getByTestId('context-menu-incomplete')).toBeTruthy();
});

/** O25 over O16: the Views row works in a calendar layout too, narrows it, and a view saved on a calendar opens that layout. */
it('applies a saved view over a calendar layout, handing the calendar its filters', async () => {
  heldViews.list = [{ tenantId: 10, id: 7, spaceId: 13, name: 'Mine', view: 'calendar', mode: 'month', scope: null, state: 'assignee=42', isDefault: false, shared: false }];
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  pickLayout('agenda');

  openViews(); fireEvent.click(screen.getByTestId('context-menu-7'));
  await waitFor(() => expect(calendar.props.space.narrow).toMatchObject({ assigneeId: 42 }));
  expect(screen.getByTestId('calendar-screen').getAttribute('data-mode')).toBe('month');
  heldViews.list = [];
});

/** O16: the choice is this space's own, kept on the device — a relaunch opens on it, another space does not. */
it('remembers the layout per space', async () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  pickLayout('agenda');

  expect(marks.names.has('display_boardlayout:10:13')).toBe(true);

  cleanup();
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  await waitFor(() => expect(screen.getByTestId('calendar-screen').getAttribute('data-mode')).toBe('agenda'));

  cleanup();
  draw({ tenantId: 10, spaceId: 14, onOpen: () => {} });
  await waitFor(() => expect(screen.getAllByTestId('task').length).toBeGreaterThan(0));
  expect(screen.queryByTestId('calendar-screen')).toBeNull();
});

/**
 * Round 3, R4: the pager's own mark `{sort, filters}` reads once as `{sort,
 * narrow, group}` — `board` is manual, `due` is `when`, Done only is
 * `completed: 'set'`, Open only is `hideDone` — and is written back new.
 */
it('migrates the old per-board display mark on read', async () => {
  marks.byName.set('display_board:10:13', JSON.stringify({ sort: 'due', filters: { status: 'done', priority: 'low' } }));
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  await act(async () => {});

  expect(order()).toEqual(['No date']);
  openDisplay();
  openSub('display-filter-status');
  expect(screen.getByTestId('display-option-filter:status-done').getAttribute('aria-selected')).toBe('true');
  fireEvent.click(screen.getByTestId('display-back'));
  cancelDisplay();

  cleanup();
  marks.byName.set('display_board:10:13', JSON.stringify({ sort: 'board', filters: { status: 'open' } }));
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
  await act(async () => {});

  expect(order()).toEqual(['Due first', 'Urgent']);
  // A filter that hides something is a filter: the ⋯ says so.
  render((nav.getCurrentOptions() as { headerRight: () => React.ReactElement }).headerRight());
  expect(screen.getByText('1')).toBeTruthy();
});

it('reads an old mark’s every filter into the narrow, as the plan’s migration rule says', async () => {
  const { readSpaceDisplay } = await import('../BoardScreen');

  expect(readSpaceDisplay({ sort: 'board', filters: {} })).toEqual({ sort: [], group: 'section', narrow: expect.objectContaining({ completed: null, hideDone: null }) });
  expect(readSpaceDisplay({ sort: 'priority', filters: { kind: 'milestone', assigneeId: '42', labelId: '9', due: 'week', creator: '4', created: 'today', done: false } }))
    .toEqual({ sort: 'priority', group: 'section', narrow: { kind: 'milestone', assigneeId: 42, priority: null, labelId: 9, due: 'week', creatorId: 4, created: 'today', modified: null, completed: null, hideDone: true } });
  expect(readSpaceDisplay({ sort: 'due', filters: { done: true } }).narrow).toMatchObject({ completed: 'set' });
  // Already the new shape: read as it is.
  expect(readSpaceDisplay({ sort: [], narrow: { kind: 'task' }, group: 'priority' })).toEqual({ sort: [], narrow: { kind: 'task' }, group: 'priority' });
});

/** Round 3, R5: web's whole section menu, in its order, each item one queued command. */
describe('section menu', () => {
  const keys = () => screen.getAllByTestId(/^act-/).map((one) => one.dataset.testid!.slice(4));

  it('lists the web items in order, with Duplicate and Add task here', async () => {
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

    await pressHold('section:10:7');
    await screen.findByTestId('act-rename');
    expect(keys()).toEqual(['rename', 'addsection', 'duplicate', 'wip', 'subtasks', 'sections', 'hide', 'down', 'add', 'delete']);
  });

  it('sets a WIP limit, and clears it', async () => {
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

    await pressHold('section:10:7');
    fireEvent.click(await screen.findByTestId('act-wip'));
    fireEvent.click(await screen.findByTestId('act-wip:3'));
    await act(async () => {});
    expect(setSectionLimit).toHaveBeenCalledWith(expect.anything(), 10, 7, 3);

    await pressHold('section:10:7');
    fireEvent.click(await screen.findByTestId('act-wip'));
    fireEvent.click(await screen.findByTestId('act-wip:none'));
    await act(async () => {});
    expect(setSectionLimit).toHaveBeenLastCalledWith(expect.anything(), 10, 7, null);
  });

  it('adds a section before this one, stating the whole order with the new one in place', async () => {
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

    await pressHold('section:10:8');
    fireEvent.click(await screen.findByTestId('act-addsection'));
    fireEvent.click(await screen.findByTestId('act-before'));
    fireEvent.change(await screen.findByLabelText('Section name'), { target: { value: 'Between' } });
    (createSection as any).mockResolvedValueOnce({ seq: 5, mintedLocalId: -5 });
    await act(async () => { fireEvent.click(screen.getByTestId('form-apply')); });

    expect(createSection).toHaveBeenLastCalledWith(expect.anything(), 10, 13, 'Between');
    expect(reorderSections).toHaveBeenLastCalledWith(expect.anything(), 10, 13, [7, -5, 8]);
  });

  const duplicating = async (where: string) => {
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
    await pressHold('section:10:7');
    fireEvent.click(await screen.findByTestId('act-duplicate'));
    fireEvent.click(await screen.findByTestId(`act-${where}`));
    await screen.findByTestId('duplicate-name');
  };
  const apply = () => act(async () => { fireEvent.click(screen.getByTestId('form-apply')); });

  it('duplicates here as a section.duplicate body', async () => {
    await duplicating('here');
    await apply();
    expect(duplicateSection).toHaveBeenLastCalledWith(expect.anything(), 10, 7, {
      name: 'Duplicate of Planning', target_space_id: null, new_space_name: null, copy_tasks: true, shift_to: null,
      details: { description: true, subtasks: true, labels: true, fields: true, assignee: false, followers: false, attachments: true, dependencies: true },
    });
  });

  it('duplicates into another space the reader may edit, shifting the dates through the When sheet', async () => {
    await duplicating('space');
    // `MineSectionDuplicate`'s "To": every writable board (this one too) and a new space, changeable in the form.
    expect(screen.getByTestId('duplicate-target-13')).toBeTruthy();
    expect(screen.getByTestId('duplicate-target-new')).toBeTruthy();
    expect(screen.getByTestId('duplicate-target-14').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('duplicate-note-across')).toBeTruthy();
    expect(screen.getByTestId('duplicate-note-never')).toBeTruthy();
    fireEvent.click(screen.getByTestId('duplicate-shift'));
    fireEvent.click(await screen.findByTestId('when-sheet-pick-day'));
    await waitFor(() => expect(screen.getByTestId('duplicate-shift').textContent).toContain('2026-10-01'));
    await apply();
    expect(duplicateSection).toHaveBeenLastCalledWith(expect.anything(), 10, 7, expect.objectContaining({ target_space_id: 14, new_space_name: null, shift_to: '2026-10-01' }));
  });

  it('duplicates into a new space, and back here from the same form', async () => {
    await duplicating('new');
    expect(screen.getByTestId('duplicate-note-new')).toBeTruthy();
    expect(screen.getByTestId('duplicate-new-space').getAttribute('maxlength')).toBe('160');
    expect(screen.getByTestId('duplicate-name').getAttribute('maxlength')).toBe('120');
    fireEvent.change(screen.getByTestId('duplicate-new-space'), { target: { value: 'Fresh' } });
    await apply();
    expect(duplicateSection).toHaveBeenLastCalledWith(expect.anything(), 10, 7, expect.objectContaining({ target_space_id: null, new_space_name: 'Fresh' }));

    cleanup();
    await duplicating('new');
    fireEvent.click(screen.getByTestId('duplicate-target-13'));
    await waitFor(() => expect(screen.queryByTestId('duplicate-new-space')).toBeNull());
    await apply();
    expect(duplicateSection).toHaveBeenLastCalledWith(expect.anything(), 10, 7, expect.objectContaining({ target_space_id: null, new_space_name: null }));
  });

  it('folds every section, and hides the empty ones, from a header', async () => {
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

    await pressHold('section:10:7');
    fireEvent.click(await screen.findByTestId('act-sections'));
    fireEvent.click(await screen.findByTestId('act-collapse'));
    await waitFor(() => expect(screen.queryAllByTestId('task')).toHaveLength(0));
    await waitFor(() => expect(marks.byName.get(COLLAPSE_MARK)).toContain('section:10:8'));

    await pressHold('section:10:7');
    fireEvent.click(await screen.findByTestId('act-sections'));
    fireEvent.click(await screen.findByTestId('act-expand'));
    await waitFor(() => expect(order()).toEqual(['No date', 'Due first', 'Urgent']));

    await pressHold('section:10:7');
    fireEvent.click(await screen.findByTestId('act-hide'));
    await waitFor(() => expect(screen.queryByTestId('board-section-collapse-section:10:8')).toBeNull());
    expect(marks.byName.get('hide_empty:10:13')).toBe('1');
  });

  it('draws no edit item, no Add section row and no Duplicate for a reader who cannot edit', async () => {
    sectionRole.canEdit = false;
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

    await pressHold('section:10:7');
    await screen.findByTestId('act-hide');
    expect(keys()).toEqual(['hide', 'add']);
    expect(screen.queryByTestId('board-add-section')).toBeNull();
  });

  it('offers no menu on "No section" — a real section only, as the web', async () => {
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

    await pressHold('nosection:10');
    await act(async () => {});
    expect(screen.queryAllByTestId(/^act-/)).toHaveLength(0);
  });

  it('offers Another space only when another writable space exists', async () => {
    sectionRole.canEdit = true;
    const boardsModule = await import('@piju/core/view/boards');
    const spy = vi.spyOn(boardsModule, 'boards').mockResolvedValue({ workspaces: [{ tenantId: 10, name: 'Acme', boards: [{ tenantId: 10, spaceId: 13, name: 'Marketing' }] }] } as any);
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

    await pressHold('section:10:7');
    fireEvent.click(await screen.findByTestId('act-duplicate'));
    await screen.findByTestId('act-here');
    expect(screen.queryByTestId('act-space')).toBeNull();
    spy.mockRestore();
  });

  it('keeps a section\'s folded sub-tasks per board, across a relaunch', async () => {
    boardFixture.extra = [{ id: 6, title: 'Child step', dueDate: null, dueTime: null, priority: 'low', parentTaskId: 2 }];
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
    expect(screen.getByTestId('board-child-10:6')).toBeTruthy();

    await pressHold('section:10:7');
    fireEvent.click(await screen.findByTestId('act-subtasks'));
    fireEvent.click(await screen.findByTestId('act-collapse'));
    await waitFor(() => expect(screen.queryByTestId('board-child-10:6')).toBeNull());
    expect(JSON.parse(marks.byName.get('display_subtasks_folded:10:13')!)).toEqual({ keys: ['section:10:7'] });

    cleanup();
    draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });
    await waitFor(() => expect(screen.queryByTestId('board-child-10:6')).toBeNull());
  });
});

/** Fact 9 / O21: a row the reader cannot edit reaches `TaskRow` as not editable, so it offers no swipe write. */
it('hands a viewer\'s row canEdit false', () => {
  boardFixture.editable = [2];
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  expect(seen.rows.get(1).card.canEdit).toBe(false);
  expect(seen.rows.get(2).card.canEdit).toBe(true);
});

/** The Kind filter in the web FilterPicker's words: "Type", "Any type", "Milestone". */
it('words the Kind filter as the web does', () => {
  draw({ tenantId: 10, spaceId: 13, onOpen: () => {} });

  openDisplay();
  expect(screen.getByTestId('display-filter-kind').textContent).toContain('Type');
  expect(screen.getByTestId('display-filter-kind').textContent).toContain('Any type');
  openSub('display-filter-kind');
  expect(screen.getByTestId('display-option-filter:kind-milestone').textContent).toBe('Milestone');
  pickOption('filter:kind', 'milestone');
  applyDisplay();
  expect(order()).toEqual(['Urgent']);
});


it('records a new visit when a kept-open board regains focus', async () => {
  const remember = vi.spyOn(spaceHistory, 'rememberSpaceVisit').mockResolvedValue(undefined);
  try {
    draw({ tenantId: 10, spaceId: 13, onOpen: vi.fn() });
    await waitFor(() => expect(remember).toHaveBeenCalled());
    await act(async () => { nav.navigate('formSheet'); });
    remember.mockClear();
    await act(async () => { nav.goBack(); });
    await waitFor(() => expect(remember).toHaveBeenCalledWith(expect.anything(), 10, 13));
  } finally { remember.mockRestore(); }
});

// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { Alert } from 'react-native';
import { forgetLens, patchLens } from '../workspaceLens';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { bulkBar, choice, mineLabels } from '@piju/ui/mine-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { mineStrings } from '@piju/ui/generated/mine';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { taskDetailT } from '@piju/ui/task-detail-labels';
import { strings } from '../strings';

/**
 * ⚠️ THE MOCK RECORDS WHAT THE SCREEN ASKED FOR, not just what it drew. The
 * scope is not visible in the output — two scopes can answer with the same
 * rows — so the only way to prove a chip reached the projection is to read the
 * arguments it was called with. `HomeScreen.test.tsx`'s lesson, applied to a
 * screen whose control is a QUESTION rather than a filter.
 */
const fixture = vi.hoisted(() => {
  const held: Record<string, any> = {
    asked: [] as { name: string; args: unknown[] }[],
    mine: null,
    pinned: [] as unknown[],
    heldChips: new Map<string, string>(),
    canEdit: false,
  };

  held.ask = (name: string, args: unknown[]) => {
    held.asked.push({ name, args });

    return Promise.resolve(held[name]);
  };

  return held;
});

const DB = { marker: 'the db this screen was handed' };

// ⚠️ SWITCHABLE (P3fix, finding 12's own test): `Platform.OS`/`Version` read
// off this, not the real `react-native-web` value, so one test can pretend to
// be iOS<26 for `HAS_HEADER_ITEM_BADGE`'s own fallback without a second mock.
const platformHolder = vi.hoisted(() => ({ os: 'web' as string, version: '26' as string | number }));

// ⚠️ `react-native-web` FIRST (D9, P3): `useHeaderHeight` (`@react-navigation/elements`)
// reaches for `Animated`, which `@piju/ui` alone does not re-export —
// `Shell.test.tsx`'s own mock shape, spread before `@piju/ui`'s overrides.
vi.mock('react-native', async () => ({
  ...await import('react-native-web' as string),
  ...await import('@piju/ui'),
  // ⚠️ `visible: false` SAYS `onDismiss`, as iOS does once the fade ends: the
  // ⋯ menu waits for it (`afterDismiss`) before any row runs.
  Modal: ({ children, visible = true, onDismiss }: any) => {
    React.useEffect(() => { if (!visible) onDismiss?.(); }, [visible, onDismiss]);

    return visible ? <div>{children}</div> : null;
  },
  // D7: `bulk()`'s own done/missed tally.
  Alert: { alert: vi.fn() },
  Platform: {
    get OS() { return platformHolder.os; },
    get Version() { return platformHolder.version; },
    select: (options: Record<string, unknown>) => options[platformHolder.os] ?? options.default,
  },
}));
vi.mock('@piju/core/view/mine', async () => {
  const real = await vi.importActual<typeof import('@piju/core/view/mine')>('@piju/core/view/mine');

  return {
    ...real,
    myTasks: (...args: unknown[]) => fixture.ask('mine', args),
  };
});
vi.mock('@piju/core/actions/write', () => ({
  completeTask: vi.fn(() => Promise.resolve()),
  reopenTask: vi.fn(() => Promise.resolve()),
  scheduleTask: vi.fn(() => Promise.resolve()),
  assignTask: vi.fn(() => Promise.resolve()),
  editTask: vi.fn(() => Promise.resolve()),
  deleteTask: vi.fn(() => Promise.resolve()),
  placeTask: vi.fn(() => Promise.resolve()),
  createSavedView: vi.fn(() => Promise.resolve({})),
  updateSavedView: vi.fn(() => Promise.resolve({})),
  deleteSavedView: vi.fn(() => Promise.resolve({})),
  createSection: vi.fn(() => Promise.resolve({ mintedLocalId: -9 })),
  renameSection: vi.fn(() => Promise.resolve({})),
  reorderSections: vi.fn(() => Promise.resolve({})),
  deleteSection: vi.fn(() => Promise.resolve({})),
  setSectionLimit: vi.fn(() => Promise.resolve({})),
  duplicateSection: vi.fn(() => Promise.resolve({})),
}));
// R5: the personal board's role, asked through the same `fixture.ask` harness.
// The pins and the held chips are read through the same `fixture.ask` harness; their words and the countdown stay real.
vi.mock('../pinning', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../pinning')>()),
  pinnedCards: (...args: unknown[]) => fixture.ask('pinned', args),
  heldChips: (...args: unknown[]) => fixture.ask('heldChips', args),
}));
vi.mock('@piju/core/view/boards', () => ({
  canEditBoard: (...args: unknown[]) => fixture.ask('canEdit', args),
  boards: () => Promise.resolve({ workspaces: [] }),
}));
/** `MyTasksScreen` now renders `CalendarScreen` itself (Agenda/Month) — a light sentinel, not the real screen. */
const calendarHost = vi.hoisted(() => ({ props: null as any }));

vi.mock('../screens/CalendarScreen', () => ({
  CalendarScreen: (props: any) => { calendarHost.props = props; return <div data-testid="calendar-screen-mock">{props.mode}</div>; },
}));
// D7: the bulk bar's assignee picker — traced through the same `fixture.ask`
// harness every other projection in this file goes through. D9/Round 3: `nav.ts`'s
// `readCollapsedSections`/`writeCollapsedSections` and `readDisplay`/`writeDisplay`
// read/write marks through this same module — held in module state, so a
// re-mount (a "relaunch") sees what an earlier mount wrote, the same store a
// real relaunch reopens.
const marks = vi.hoisted(() => ({ collapse: null as string | null, display: null as string | null }));
const readDisplayCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock('@piju/core/store/store', async () => ({
  defaultSavedView: (await vi.importActual<typeof import('@piju/core/store/store')>('@piju/core/store/store')).defaultSavedView,
  storedMe: () => Promise.resolve({ id: 4, name: 'Ada', initials: 'A' }),
  storedPeople: (...args: unknown[]) => fixture.ask('people', args),
  storedSavedViews: (...args: unknown[]) => fixture.ask('views', args).then((views: unknown) => views ?? []),
  // `useRowColumns`'s own cache — no mark stored, no answer to give back.
  readMark: () => Promise.resolve(null),
  writeMark: () => Promise.resolve(),
}));
vi.mock('../nav', async () => {
  const real = await vi.importActual<typeof import('../nav')>('../nav');

  return {
    ...real,
    readCollapsedSections: () => Promise.resolve(marks.collapse ? new Set(JSON.parse(marks.collapse)) : new Set()),
    writeCollapsedSections: (_db: unknown, keys: Set<string>) => { marks.collapse = JSON.stringify([...keys]); return Promise.resolve(); },
    // `readDisplayCalls.count` lets a test prove the mount effect's own
    // `skipFirstFocus` really skipped a re-read, not merely that state looks
    // unchanged (which a no-op read would also produce).
    readDisplay: () => { readDisplayCalls.count += 1; return Promise.resolve(marks.display ? JSON.parse(marks.display) : null); },
    writeDisplay: (_db: unknown, _screen: string, state: Record<string, unknown>) => { marks.display = JSON.stringify(state); return Promise.resolve(); },
  };
});
vi.mock('../state', () => ({
  useApp: () => ({ db: DB, locale: 'it', today: '2026-09-21', touch: () => {} }),
  useView: (read: (one: unknown) => Promise<unknown>) => {
    const before = fixture.asked.length;

    void read({ db: DB, today: '2026-09-21' });

    const call = fixture.asked[before];

    if (call === undefined) {
      throw new Error('useView was handed a reader that asked none of this screen’s projections.');
    }

    return fixture[call.name];
  },
}));
// O21: each row's last props, by task id — its swipe Move target among them.
const rowProps = vi.hoisted(() => new Map<number, any>());
vi.mock('../TaskRow', () => ({
  // `onToggle` rendered as its own button (round G2, finding 4): the row's
  // own tick, distinct from the `onOpen` click on the title.
  TaskRow: ({ card, onOpen, onToggle, hideSelf, dayShown, trailing, ...rest }: any) => (rowProps.set(card.id, { card, ...rest }), <div onClick={onOpen} data-hide-self={String(!!hideSelf)} data-day-shown={String(!!dayShown)} data-trailing={trailing ?? ''} data-testid={`row-${card.id}`}>{card.title}
    {onToggle && <button aria-label={`toggle-${card.id}`} onClick={onToggle}>toggle</button>}
  </div>),
}));
/**
 * Round G2, finding 4: `completedTaskNews` defaults to the pass-through every
 * other test in this file relies on, but `partsFixture.completedTaskNews` is
 * swappable per test for the REAL function (imported below) — proving the
 * screen hands it a card whose `openSubtasks` is set, not a mocked stand-in
 * that would hide broken wiring.
 */
const partsFixture = vi.hoisted(() => ({
  say: (..._args: unknown[]) => {},
  notice: vi.fn((_said: string) => {}),
  completedTaskNews: async (_app: any, task: any) => task,
}));
vi.mock('../parts', () => ({
  useDone: () => (news: unknown) => partsFixture.say(news),
  useNotice: () => partsFixture.notice,
  completedTaskNews: (app: unknown, task: unknown) => partsFixture.completedTaskNews(app, task),
  AppBar: ({ title, action }: any) => <div>{title}{action}</div>,
  Fab: () => null,
  Card: ({ children }: any) => <div>{children}</div>,
  SectionHeading: ({ label }: any) => <div>{label}</div>,
  Chip: ({ label, tone, onPress, testID }: any) =>
    <button data-testid={testID} data-on={tone === 'accent' ? 'yes' : 'no'} onClick={onPress}>{label}</button>,
  Button: ({ label, onPress }: any) => <button onClick={onPress}>{label}</button>,
}));
const cardsMock = vi.hoisted(() => ({ openChildIds: vi.fn(async () => [] as number[]) }));
vi.mock('@piju/core/view/cards', () => ({ openChildIds: cardsMock.openChildIds }));
vi.mock('../sheets/CaptureSheet', () => ({ openCapture: vi.fn() }));
vi.mock('../sheets/WhenSheet', () => ({ WhenSheet: () => null }));
vi.mock('../TaskActions', () => ({ TaskActions: () => null }));
/**
 * Round 3: the filter panel, the sort menu and the group menu are gone —
 * ONE `displaySheet` route now, opened through `useSheet` (not the earlier
 * `useControlledSheet`). Captured here and rendered by the real
 * `DisplaySheet` in `Wrapped` below, same "the sheet is not mocked" rule
 * as this file's earlier `MineFiltersSheet` harness.
 */
const sheetHost = vi.hoisted(() => ({ display: null as any, open: false, when: null as any, form: null as any, section: null as any, actions: [] as any[], notify: () => {} }));

vi.mock('../sheets/host', () => ({
  useSheet: (route: string) => (props: any) => {
    if (route === 'whenSheet') {
      sheetHost.when = props;

      return true;
    }

    if (route === 'actionSheet') {
      sheetHost.actions.push(props);

      return true;
    }

    if (route !== 'displaySheet') return true;
    sheetHost.display = props;
    sheetHost.open = true;
    sheetHost.notify();

    return true;
  },
  // Save/Rename's `FormSheet` — captured the same way `HabitsScreen.test.tsx`
  // captures it, and always "opens" (returns true): nothing here needs to
  // exercise `host.ts`'s own animate-out refusal window.
  useControlledSheet: (_route: string, props: any) => {
    // R5: the section tools' own two form sheets, kept off the saved-view form.
    if (props.testID === 'section-sheet') { sheetHost.section = props; return () => true; }
    if (props.testID === 'duplicate-sheet') return () => true;

    sheetHost.form = props;
    sheetHost.notify();

    return () => true;
  },
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('../surface', () => ({
  RAIL_CLEARANCE: 80,
  Chrome: ({ children }: any) => <div>{children}</div>,
}));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: {} }));
// D7: `MineBulkBar`'s own real Tier A tree wants live tokens this harness
// does not otherwise provide — a passthrough, the same "mock everything but
// what's under test" rule as `TaskRow`/`TaskActions` above.
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
vi.mock('../theme', () => ({
  colour: {}, radius: {}, space: {}, text: {}, shadow: {},
  themed: (factory: () => unknown) => factory(),
  densityFactor: () => 1, muteColour: (hex: string | null) => hex,
}));
// D9: the `⋯` control moved into the native header.
// Owner feedback (this round): select mode hides the tab bar through
// `navigation.getParent()` — ONCE: this screen sits in the tab's own stack,
// so its parent is the tab route, whose options the native tab bar reads.
// `tabsNav` stands in for it, so a test can read back `tabBarStyle`.
const tabsNav = vi.hoisted(() => ({ setOptions: vi.fn() }));
// Fix round, finding 2: `beforeRemove`/`blur` listeners, captured so a test
// can fire either — `navListeners.beforeRemove()` / `.blur()`.
const navListeners = vi.hoisted(() => ({} as Record<string, (event?: any) => void>));
const nav = vi.hoisted(() => ({
  setOptions: vi.fn(),
  getParent: () => tabsNav,
  addListener: (event: string, cb: (event?: any) => void) => { navListeners[event] = cb; return () => { delete navListeners[event]; }; },
}));
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => nav,
  // `useRowColumns`'s own refresh-on-focus — runs the callback once, like a
  // screen that is always focused in this harness (no navigator here at all).
  useFocusEffect: (callback: () => void) => { React.useEffect(() => { callback(); }, []); },
}));
// Round 3 (owner follow-up): `MoreMenu.tsx`'s `headerMenu` is a pure function
// (no rendering here — `Platform.OS` is 'web' in this harness, so the
// screen never reaches for `unstable_headerRightItems` at all), but its
// MODULE pulls in `@expo/ui/swift-ui`, which reaches for a bare `__DEV__`
// outside Expo's own runtime — `MoreMenu.test.tsx`'s own stand-ins, so the
// import does not crash the file that merely imports `headerMenu`.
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
// D10: the fixed row above the list clears the header's own live height.
vi.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));

import { MyTasksScreen } from '../screens/MyTasksScreen';
import { openCapture } from '../sheets/CaptureSheet';
import { PRESETS, presetsFor } from '@piju/core/view/presets';
import { pinWords, presetItems } from '../pinning';
import { DisplaySheet } from '../sheets/DisplaySheet';
import { completeTask, createSavedView, createSection, deleteSavedView, deleteSection, deleteTask, placeTask, reorderSections, scheduleTask, setSectionLimit, updateSavedView } from '@piju/core/actions/write';

const labels = surfaceLabels('it');
const mine = mineLabels('it');

afterEach(() => {
  cleanup();
  fixture.asked = [];
  fixture.mine = null;
  fixture.pinned = [];
  fixture.heldChips = new Map();
  platformHolder.os = 'web';
  platformHolder.version = '26';
  sheetHost.display = null;
  sheetHost.open = false;
  sheetHost.when = null;
  sheetHost.form = null;
  sheetHost.section = null;
  sheetHost.actions = [];
  fixture.canEdit = false;
  calendarHost.props = null;
  marks.collapse = null;
  marks.display = null;
  readDisplayCalls.count = 0;
  fixture.views = undefined;
  partsFixture.say = () => {};
  partsFixture.completedTaskNews = async (_app: any, task: any) => task;
  cardsMock.openChildIds.mockClear();
  cardsMock.openChildIds.mockImplementation(async () => []);
});

const noOpen = () => {};
// ⚠️ MEMOISED, STABLE PROPS: `Wrapped`'s re-render (below, to pick up a fresh
// `sheetHost.display`) must not also re-render `MyTasksScreen` — THAT is
// what fed its own `useSheet` mock again, notifying a second time, without
// end.
const MemoMyTasksScreen = React.memo(MyTasksScreen);

/** `MyTasksScreen` plus the routes the real `DisplaySheet` and the Save/Rename `FormSheet` now open on. */
function Wrapped({ onOpenBin, onOpenSettings, onOpenPlanDay }: { onOpenBin?: () => void; onOpenPlanDay?: () => void; onOpenSettings?: (board: { tenantId: number; spaceId: number }) => void } = {}): React.ReactElement {
  const [, force] = React.useState(0);

  React.useEffect(() => {
    sheetHost.notify = () => force((n) => n + 1);

    return () => { sheetHost.notify = () => {}; };
  }, []);

  return (
    <>
      <MemoMyTasksScreen onOpen={noOpen} onOpenBin={onOpenBin} onOpenPlanDay={onOpenPlanDay} onOpenSettings={onOpenSettings} />
      {sheetHost.open && sheetHost.display ? (
        <DisplaySheet
          {...sheetHost.display}
          onApply={(result: unknown) => {
            sheetHost.display.onApply(result);
            sheetHost.open = false;
            sheetHost.display = null;
            sheetHost.notify();
          }}
          // As `DisplaySheetRoute`: apply the drafted choices, then ask for the name.
          onSaveView={sheetHost.display.onSaveView ? (result: unknown) => {
            const { onApply, onSaveView } = sheetHost.display;
            sheetHost.open = false;
            sheetHost.display = null;
            onApply(result);
            onSaveView(result);
            sheetHost.notify();
          } : undefined}
          onClose={() => {
            sheetHost.display.onClose();
            sheetHost.open = false;
            sheetHost.display = null;
            sheetHost.notify();
          }}
        />
      ) : null}
      {/*
        Save/Rename — a light harness, not the real `FormSheetRoute` (no
        keyboard/nav machinery wanted here): the captured `form` JSX drawn
        flat, plus a button that runs the captured `onApply` directly, the
        same "the sheet is not mocked, only its host is" rule as `DisplaySheet` above.
      */}
      {sheetHost.form && sheetHost.form.closed !== true ? (
        <>
          {sheetHost.form.form}
          <button data-testid="mine-saved-view-apply" onClick={() => { void sheetHost.form.onApply(); }}>apply</button>
        </>
      ) : null}
    </>
  );
}

const card = (tenantId: number, id: number, title: string) => ({
  tenantId, id, title, type: 'task', priority: 'medium', dueDate: '2026-09-21', dueTime: null,
  durationMinutes: null, completedAt: null, parentTaskId: null, spaceId: 10, spaceName: 'Board',
  workspaceName: `Workspace ${tenantId}`, pending: false, local: false, done: false, late: false,
  when: null, labels: [], assignedTo: null, assignee: null,
});

const view = (over: Record<string, unknown> = {}) => ({
  workspaces: [], filter: null, scope: 'all', unknown: { personal: false, assigned: false },
  groups: [{ key: 'today', label: 'Today', cards: [card(7, 5, 'Sign the budget')] }],
  open: 1, held: 0,
  narrow: {}, sort: 'when', narrowed: 0, me: null, meName: null, personalBoard: null, sections: [],
  offered: { spaces: [], labels: [], people: [], priorities: [] },
  ...over,
});

const draw = (onOpenBin?: () => void) => render(<Wrapped onOpenBin={onOpenBin} />);

/**
 * ⚠️ THROUGH THE HEADER ITEM, NOT A DOM CLICK (D9, P3). The `⋯` lives in the
 * native header now — `navigation.setOptions`, read back from the mock above
 * — and this screen's own `ContextMenu` still renders in its ordinary tree,
 * so everything downstream of "the menu is open" is unchanged.
 */
/**
 * Owner request (this round): `unstable_headerRightItems` is now iOS-26+
 * only (the native `headerMenu`) — this harness's `Platform.OS` is 'web', so
 * `MyTasksScreen` keeps its bare-dots `headerRight` there. Reading `onPress`
 * straight off the real `<Pressable>` element it built and calling it is the
 * exact closure a real press would run, with no DOM render needed.
 */
/** O24: `headerRight` is a row — Layout, Display, ⋯ — so press the control by its testID. */
const pressHeader = (testID: string) => act(() => {
  const options = nav.setOptions.mock.calls.at(-1)?.[0];
  const control = React.Children.toArray(options.headerRight().props.children)
    .find((one: any) => one.props.testID === testID) as React.ReactElement<{ onPress: () => void }>;

  control.props.onPress();
});
/** The title's own dropdown (it holds what the `⋯` did): headerLeft's Pressable. */
const openMenu = () => act(() => {
  const options = nav.setOptions.mock.calls.at(-1)?.[0];

  // iOS draws it as a custom native left item, elsewhere as `headerLeft`.
  const control = options.headerLeft ? options.headerLeft() : options.unstable_headerLeftItems()[0].element;

  (control.props as { onPress: () => void }).onPress();
});
const openLayout = () => pressHeader('mine-layout-open');

/** O24: Display is its own header button; the `⋯` keeps Select, Plan with AI and Bin. */
const openDisplay = () => pressHeader('mine-display-open');
const openSelect = () => { openMenu(); fireEvent.click(screen.getByTestId('context-menu-select')); };

/** Views: the first row of the title's dropdown, a submenu (as a space's). */
const openLeftMenu = () => { openMenu(); fireEvent.click(screen.getByTestId('context-menu-views')); };

/**
 * Owner feedback (this round): "Select all" moved off the (now removed)
 * `MineBulkBar`'s own row and into select mode's own header `headerLeft` —
 * read `onPress` straight off the real element the LAST `setOptions` call
 * built, the same technique `openMenu`'s own helper above uses.
 */
const selectAll = () => act(() => {
  const options = nav.setOptions.mock.calls.at(-1)?.[0];

  (options.headerLeft().props as { onPress: () => void }).onPress();
});
/** The header's own right button, "Done" — leaves select mode. */
const doneSelect = () => act(() => {
  const options = nav.setOptions.mock.calls.at(-1)?.[0];

  (options.headerRight().props as { onPress: () => void }).onPress();
});
const applyDisplay = () => fireEvent.click(screen.getByTestId('display-apply'));
const cancelDisplay = () => fireEvent.click(screen.getByTestId('display-cancel'));
const backDisplay = () => fireEvent.click(screen.getByTestId('display-back'));
const openSub = (testId: string) => fireEvent.click(screen.getByTestId(testId));
const pickOption = (page: string, value: string) => fireEvent.click(screen.getByTestId(`display-option-${page}-${value || 'all'}`));

/** The last question the projection was asked. */
const lastAsk = () => fixture.asked.filter((one: any) => one.name === 'mine').at(-1);

/**
 * The `⋯` header item's own count — `headerRight`'s inline `Text` on this
 * harness's `Platform.OS` ('web'), where `unstable_headerRightItems` is now
 * omitted (owner request: iOS 26+ only, the native `headerMenu`).
 */
const headerBadge = () => {
  const options = nav.setOptions.mock.calls.at(-1)?.[0];
  const { container, unmount } = render(options.headerRight());
  const text = container.textContent?.trim();

  // ⚠️ UNMOUNTED RIGHT AWAY: this is a throwaway render of the SAME
  // `menuButtonRef` the real header button holds — left mounted, it steals
  // the ref (and leaves a second `mine-menu-open` in the document) until the
  // real header re-renders. Unmounting hands the ref back to `null`, which
  // `openMenu`'s own fallback branch already covers.
  unmount();

  return text ? Number(text) : undefined;
};

const scopeCalls = () => fixture.asked.filter((one: any) => one.name === 'mine').map((one: any) => one.args[3]);

/**
 * ⚠️ THE DEFAULT SCREEN CARRIES NO CONTROL ROW AT ALL, which is the whole
 * point of the change: two sideways-scrolling rows used to sit here before a
 * single task, and on six workspaces the second clipped its last chip.
 */
it('draws no filter row until something is actually narrowing the list', () => {
  fixture.mine = view();
  draw();

  expect(screen.queryByText(labels.scopes.assigned)).toBeNull();
  expect(screen.queryByText(labels.scopes.all)).toBeNull();
});

it('opens Display from the ⋯ menu, with the scope filter row reading “All”', () => {
  fixture.mine = view();
  draw();

  openDisplay();

  const row = screen.getByTestId('display-filter-scope');

  expect(row.textContent).toContain(strings.all);
});

/** What is on stays visible, and comes off where it is shown. */
it('shows what is narrowing the list, and takes it off again', () => {
  fixture.mine = view({ scope: 'personal', narrowed: 1 });
  draw();

  openDisplay();
  openSub('display-filter-scope');
  pickOption('filter:scope', 'personal');
  applyDisplay();

  // Back on the list, the chosen scope is drawn as a removable chip.
  expect(screen.getByText(labels.scopes.personal)).toBeTruthy();

  fireEvent.click(screen.getByText(labels.scopes.personal));

  expect(scopeCalls().at(-1)).toBe('all');
});

it('asks the projection the scope that was picked, through Display', () => {
  fixture.mine = view();
  draw();

  openDisplay();
  openSub('display-filter-scope');
  pickOption('filter:scope', 'personal');
  applyDisplay();

  expect(scopeCalls().at(-1)).toBe('personal');
});

/**
 * ⚠️ THE TWO ARE NOT ALTERNATIVES, which was the old two-row layout's one good
 * argument: "assigned to me, in Gala" is an ordinary thing to want, so both
 * answers have to reach the projection together. Both are set in one Display
 * session now, applied together on ✓.
 */
it('has no workspace option in the Display filter — the lens replaces it — and the scope still applies', () => {
  fixture.mine = view({
    workspaces: [
      { tenantId: 7, name: 'Gala', isDefault: true },
      { tenantId: 8, name: 'Studio', isDefault: false },
    ],
  });
  draw();

  openDisplay();
  expect(screen.queryByTestId('display-filter-workspace')).toBeNull();
  openSub('display-filter-scope');
  pickOption('filter:scope', 'assigned');
  applyDisplay();

  const last = fixture.asked.filter((one: any) => one.name === 'mine').at(-1);

  expect(last.args[2]).toBeNull();
  expect(last.args[3]).toBe('assigned');
});

it('reads My tasks under the device-wide workspace lens, and every workspace again when it is cleared', () => {
  onTestFinished(forgetLens);
  patchLens({ lens: 8 });
  draw();

  expect(fixture.asked.filter((one: any) => one.name === 'mine').at(-1).args[2]).toBe(8);

  cleanup();
  patchLens({ lens: null });
  draw();

  expect(fixture.asked.filter((one: any) => one.name === 'mine').at(-1).args[2]).toBeNull();
});

it('says what it has not been told rather than drawing an empty list', () => {
  fixture.mine = view({ groups: [], open: 0, unknown: { personal: true, assigned: false } });
  draw();

  expect(screen.getByText(labels.mineUnknown.personal)).toBeTruthy();
  expect(screen.queryByText(labels.mineUnknown.assigned)).toBeNull();
});

it('says both, when it can put neither half', () => {
  fixture.mine = view({ groups: [], open: 0, unknown: { personal: true, assigned: true } });
  draw();

  expect(screen.getByText(labels.mineUnknown.personal)).toBeTruthy();
  expect(screen.getByText(labels.mineUnknown.assigned)).toBeTruthy();
});

it('stays quiet about a half the chosen scope does not use', () => {
  fixture.mine = view({ scope: 'all', unknown: { personal: true, assigned: false } });
  draw();

  expect(screen.getByText(labels.mineUnknown.personal)).toBeTruthy();

  openDisplay();
  openSub('display-filter-scope');
  pickOption('filter:scope', 'assigned');
  applyDisplay();

  expect(screen.queryByText(labels.mineUnknown.personal)).toBeNull();
});

it('is silent when it has been told both', () => {
  fixture.mine = view();
  draw();

  expect(screen.queryByText(labels.mineUnknown.personal)).toBeNull();
  expect(screen.queryByText(labels.mineUnknown.assigned)).toBeNull();
});

it('explains an unanswerable list instead of also calling it empty', () => {
  fixture.mine = view({ groups: [], open: 0, unknown: { personal: true, assigned: false } });
  draw();

  expect(screen.getByText(labels.mineUnknown.personal)).toBeTruthy();
  expect(screen.queryByText(mine.empty.mine)).toBeNull();
});

it('still says the list is empty when there is nothing it was not told', () => {
  fixture.mine = view({ groups: [], open: 0 });
  draw();

  expect(screen.getByText(mine.empty.mine)).toBeTruthy();
});

it('offers Add a task on an empty list and opens capture', () => {
  fixture.mine = view({ groups: [], open: 0 });
  draw();

  fireEvent.click(screen.getByText(mine.empty.addTask));

  expect(openCapture).toHaveBeenCalled();
});

it('says nothing matches under a filter, and Clear filters takes the narrowing off', () => {
  fixture.mine = view({ groups: [], open: 0 });
  draw();
  openDisplay();
  openSub('display-filter-scope');
  pickOption('filter:scope', 'personal');
  applyDisplay();

  expect(scopeCalls().at(-1)).toBe('personal');
  expect(screen.getByText(mine.empty.filtered)).toBeTruthy();
  expect(screen.queryByText(mine.empty.addTask)).toBeNull();

  fireEvent.click(screen.getByText(mine.empty.clearFilters));

  expect(scopeCalls().at(-1)).toBe('all');
});

/**
 * ⚠️ TWO WORKSPACES, ONE NUMERIC id. Batch 1's defect, and the Display panel is
 * no reason to stop checking it: the row must hand back the card it drew.
 */
it('opens the workspace’s own task when two of them share a number', () => {
  const gala = card(7, 12, 'Gala twelve');
  const studio = card(8, 12, 'Studio twelve');

  fixture.mine = view({ groups: [{ key: 'today', label: 'Today', cards: [gala, studio] }] });

  const onOpen = vi.fn();
  render(<MyTasksScreen onOpen={onOpen} />);

  fireEvent.click(screen.getByText('Studio twelve'));

  expect(onOpen).toHaveBeenCalledExactlyOnceWith(studio);
});

/** ⚠️ Round 3: one press narrows to a priority through the Display panel's own filter row, not a menu row. */
it('narrows to a priority through the Display filter row', () => {
  fixture.mine = view();
  draw();

  openDisplay();
  openSub('display-filter-priority');
  pickOption('filter:priority', 'high');
  applyDisplay();

  expect(lastAsk().args[4]).toEqual({ hideDone: true, priority: 'high', kind: null, spaceId: null, spaceTenantId: null, due: null, creatorId: null, created: null, modified: null, completed: null });

  // Taking it off through the removable chip clears it rather than pinning
  // it on.
  fireEvent.click(screen.getByText((taskRowLabels('it').priorities as Record<string, string>).high));

  expect(lastAsk().args[4]).toEqual({ hideDone: true, priority: null, kind: null, spaceId: null, spaceTenantId: null, due: null, creatorId: null, created: null, modified: null, completed: null });
});

/**
 * Fix round: `MineNarrow.spaceTenantId` — two of the reader's own workspaces
 * can share a board id, and the space filter must narrow by the CHOSEN
 * board, never merely "id 5, whichever workspace answers first".
 */
it('narrows to the second workspace’s own board when two share an id', () => {
  fixture.mine = view({
    offered: {
      spaces: [{ tenantId: 7, id: 5, name: 'Roadmap' }, { tenantId: 8, id: 5, name: 'Roadmap' }],
      labels: [], people: [], priorities: [],
    },
  });
  draw();

  openDisplay();
  openSub('display-filter-space');
  pickOption('filter:space', '8:5');
  applyDisplay();

  expect(lastAsk().args[4]).toEqual({ hideDone: true, priority: null, kind: null, spaceId: 5, spaceTenantId: 8, due: null, creatorId: null, created: null, modified: null, completed: null });

  // The removable chip names the workspace-8 board, not tenant 7's same-id one.
  expect(screen.getByText('Roadmap')).toBeTruthy();
  fireEvent.click(screen.getByText('Roadmap'));

  expect(lastAsk().args[4]).toEqual({ hideDone: true, priority: null, kind: null, spaceId: null, spaceTenantId: null, due: null, creatorId: null, created: null, modified: null, completed: null });
});

it('does not count its own hideDone default on the ⋯ badge', () => {
  fixture.mine = view({ narrow: { hideDone: true }, narrowed: 1 });
  draw();

  expect(headerBadge()).toBeUndefined();
});

/** ⚠️ Core keeps `'assignee'` (`MineSort`/`MINE_SORT_OPTIONS`) for the web/desktop board; this cut is phone UI only. */
it('offers no Assignee sort, and no Assignee or Label filter, in the Display panel', () => {
  fixture.mine = view();
  draw();

  openDisplay();
  openSub('display-sorting');

  expect(screen.queryByTestId('display-option-sorting-assignee')).toBeNull();

  backDisplay();
  cancelDisplay();
  openDisplay();

  expect(screen.queryByTestId('display-filter-assignee')).toBeNull();
  expect(screen.queryByTestId('display-filter-label')).toBeNull();
});

it('changes the order through the Display panel’s Sorting sub-page', () => {
  fixture.mine = view();
  draw();

  openDisplay();
  openSub('display-sorting');
  pickOption('sorting', 'title');
  applyDisplay();

  expect(lastAsk().args[5]).toBe('title');
});

/**
 * ⚠️ "Group by" IS ITS OWN ROW, WITH ITS OWN SUB-PAGE — `surfaceLabels().groupBys`.
 */
it('offers Date and Section under Grouping, Date ticked by default', () => {
  fixture.mine = view();
  draw();

  openDisplay();
  openSub('display-grouping');

  expect(screen.getByTestId('display-option-grouping-date').getAttribute('aria-selected')).toBe('true');
  expect(screen.getByTestId('display-option-grouping-section').getAttribute('aria-selected')).toBe('false');
});

it('asks the projection for section grouping through Display, and re-asks for date on a second Apply', () => {
  fixture.mine = view();
  draw();

  openDisplay();
  openSub('display-grouping');
  pickOption('grouping', 'section');
  applyDisplay();

  expect(lastAsk().args[6]).toBe('section');

  openDisplay();
  openSub('display-grouping');

  expect(screen.getByTestId('display-option-grouping-section').getAttribute('aria-selected')).toBe('true');

  pickOption('grouping', 'date');
  applyDisplay();

  expect(lastAsk().args[6]).toBe('date');
});

/**
 * ⚠️ SECTION MODE READS EACH GROUP'S OWN `label`, NEVER THE DATE TABLE.
 */
it('draws a section group by its own name, and the two generic buckets in this screen’s own words', () => {
  fixture.mine = view({
    groups: [
      { key: 'section:7:1', label: 'Doing', cards: [card(7, 1, 'Ship it')] },
      { key: 'nosection:7', label: 'No section', cards: [card(7, 2, 'Loose end')] },
      { key: 'assigned', label: 'Assigned to me', cards: [card(7, 3, 'Review PR')] },
    ],
  });
  draw();

  openDisplay();
  openSub('display-grouping');
  pickOption('grouping', 'section');
  applyDisplay();

  expect(screen.getByText('Doing')).toBeTruthy();
  expect(screen.getByText(mineLabels('it').unsectioned)).toBeTruthy();
  expect(screen.getByText(labels.assignedToMe)).toBeTruthy();
});

it('asks with hideDone on by default, and the badge does not count it', () => {
  fixture.mine = view();
  draw();

  expect(lastAsk().args[4]).toEqual({ hideDone: true });
  expect(headerBadge()).toBeUndefined();

  openDisplay();

  expect(screen.getByTestId('display-show-completed')).toBeTruthy();
});

it('shows completed work on request, through the Display toggle, and that DOES count as one narrowing', () => {
  fixture.mine = view();
  draw();

  openDisplay();
  fireEvent.click(screen.getByTestId('display-show-completed'));
  applyDisplay();

  expect(lastAsk().args[4]).toEqual({ hideDone: false, priority: null, kind: null, spaceId: null, spaceTenantId: null, due: null, creatorId: null, created: null, modified: null, completed: null });
  expect(screen.getByText(labels.showCompleted)).toBeTruthy();
  expect(headerBadge()).toBe(1);

  fireEvent.click(screen.getByText(labels.showCompleted));

  expect(lastAsk().args[4]).toEqual({ hideDone: true, priority: null, kind: null, spaceId: null, spaceTenantId: null, due: null, creatorId: null, created: null, modified: null, completed: null });
});

/**
 * ⚠️ FINDING 12 (P3fix): `SharedHeaderItem.badge` is iOS 26+ only
 * (`HAS_HEADER_ITEM_BADGE`) — below it, `unstable_headerRightItems` is
 * omitted so iOS falls back to `headerRight`'s own Pressable, whose count
 * rides beside the glyph as plain text instead of a native badge.
 */
/**
 * Fix round, finding 9 (owner): the native menu itself draws on EVERY iOS
 * version now (the deployment target is 16.4) — only `SharedHeaderItem
 * .badge` stays iOS 26+. Below 26 the item is still there, just with no
 * badge; the count still shows through `headerRight`'s own inline text,
 * which is always set, never a "fallback" any more.
 */
it('draws the native menu item on iOS below 26 too, with no badge — the count still shows on headerRight', () => {
  platformHolder.os = 'ios';
  platformHolder.version = '18';
  fixture.mine = view({ narrowed: 2 });
  draw();

  const options = nav.setOptions.mock.calls.at(-1)?.[0];
  const items = options.unstable_headerRightItems();

  // Layout (menu), Display (button), left to right — Views is in the title menu, as a space's.
  expect(items.map((one: { type: string }) => one.type)).toEqual(['menu', 'button']);
  expect(items[1].badge).toBeUndefined();
  // Below 26 the count is the filled glyph and the label.
  expect(items[1].icon).toEqual({ type: 'sfSymbol', name: 'line.3.horizontal.decrease.circle.fill' });
  expect(items[1].accessibilityLabel).toBe(mobileLabels('it').displayOn.replace(':count', '1'));

  items[1].onPress();
  expect(sheetHost.display).toBeTruthy();
});

/** Fix round, finding 9: iOS 26+ gets the badge too. */
it('draws the native menu item WITH a badge on iOS 26+', () => {
  platformHolder.os = 'ios';
  platformHolder.version = '26';
  fixture.mine = view({ narrowed: 2 });
  draw();

  const options = nav.setOptions.mock.calls.at(-1)?.[0];
  const items = options.unstable_headerRightItems();

  expect(items[1].badge).toEqual({ value: 1 });
  expect(items[1].icon).toEqual({ type: 'sfSymbol', name: 'line.3.horizontal.decrease.circle' });
  expect(items[0].badge).toBeUndefined();
});

/** O24: the Layout item is a menu of the four layouts, the current one on, named in its label and glyph. */
it('draws the Layout header menu with an on-mark, a list/calendar glyph and "Layout: …" label', () => {
  platformHolder.os = 'ios';
  fixture.mine = view();
  draw();

  let [layout] = nav.setOptions.mock.calls.at(-1)?.[0].unstable_headerRightItems();

  expect(layout.icon).toEqual({ type: 'sfSymbol', name: 'list.bullet' });
  expect(layout.accessibilityLabel).toBe(`${mobileLabels('it').layout}: ${mine.list}`);
  const actions = layout.menu.items.flatMap((group: { items: unknown[] }) => group.items);
  expect(actions.map((one: { state: string }) => one.state)).toEqual(['on', 'off', 'off', 'off', 'off']);

  act(() => { actions[2].onPress(); });
  [layout] = nav.setOptions.mock.calls.at(-1)?.[0].unstable_headerRightItems();

  expect(layout.icon).toEqual({ type: 'sfSymbol', name: 'calendar' });
  expect(layout.accessibilityLabel).toBe(`${mobileLabels('it').layout}: ${mine.calendarChrome.mode.month}`);
});

/**
 * B5: the matrix is a fifth layout. Picking it files the open plate under four headings by the same rule the web's
 * drop uses (`view/matrix.ts`, on the device's day), leaves the finished one out, and the hold menu's `TaskActions`
 * is handed the quadrant move instead of the section move.
 */
it('draws the matrix layout in four boxes, and hands the hold menu its quadrant move', async () => {
  platformHolder.os = 'ios';
  const row = (id: number, title: string, over: Record<string, unknown>) => ({ ...card(7, id, title), ...over });
  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [
      row(1, 'Ship it', { priority: 'high', dueDate: '2026-09-22' }),
      row(2, 'Plan the year', { priority: 'urgent', dueDate: null }),
      row(3, 'Answer mail', { priority: 'low', dueDate: '2026-09-20' }),
      row(4, 'Tidy desk', { priority: 'medium', dueDate: '2026-10-30' }),
      row(5, 'Finished', { priority: 'high', done: true }),
    ] }],
  });
  draw();
  const [layout] = nav.setOptions.mock.calls.at(-1)?.[0].unstable_headerRightItems();
  const actions = layout.menu.items.flatMap((group: { items: unknown[] }) => group.items);

  expect(actions.map((one: { label: string }) => one.label).at(-1)).toBe(mineStrings.it.view_matrix);
  act(() => { actions[4].onPress(); });

  const boxOf = (id: number): string | undefined => screen.getByTestId(`row-${id}`).closest('[data-testid^="mine-matrix-"]:not([data-testid^="mine-matrix-card"])')?.getAttribute('data-testid') ?? undefined;

  expect([1, 2, 3, 4].map(boxOf)).toEqual(['mine-matrix-do', 'mine-matrix-plan', 'mine-matrix-delegate', 'mine-matrix-drop']);
  expect(screen.queryByTestId('row-5')).toBeNull();
  expect(nav.setOptions.mock.calls.at(-1)?.[0].unstable_headerRightItems()[0].icon).toEqual({ type: 'sfSymbol', name: 'square.grid.2x2' });
});

/** Android takes the same `headerRight` shape as iOS<26, over the same `Platform.OS !== 'ios'` branch. */
it('draws the same headerRight Pressable and count on Android', () => {
  platformHolder.os = 'android';
  fixture.mine = view({ narrowed: 3 });
  draw();

  const options = nav.setOptions.mock.calls.at(-1)?.[0];

  expect(options.unstable_headerRightItems).toBeUndefined();
  // A row of Layout and Display (with the count); no ⋯.
  const controls = React.Children.toArray(options.headerRight().props.children) as React.ReactElement<{ testID: string; count?: number }>[];

  expect(controls.map((one) => one.props.testID)).toEqual(['mine-layout-open', 'mine-display-open']);
  expect(controls[1].props.count).toBe(2);
  const { getByText } = render(options.headerRight());

  expect(getByText('2')).toBeTruthy();
});

/** D10: every option `MINE_SORT_OPTIONS`/`MINE_GROUP_OPTIONS` supports, not just this screen's old subset. */
it('offers the web’s full sort and group vocabulary — Assignee grouping, but not sorting', () => {
  fixture.mine = view();
  draw();

  openDisplay();
  openSub('display-sorting');

  for (const key of ['when', 'title', 'priority', 'label', 'completed', 'space', 'workspace', 'modified']) {
    expect(screen.getByTestId(`display-option-sorting-${key}`)).toBeTruthy();
  }
  expect(screen.queryByTestId('display-option-sorting-assignee')).toBeNull();

  backDisplay();
  openSub('display-grouping');

  for (const key of ['date', 'section', 'priority', 'label', 'space', 'completed', 'assignee']) {
    expect(screen.getByTestId(`display-option-grouping-${key}`)).toBeTruthy();
  }
});

/** D8 (fix round, finding 3): "Manual order" is the empty sort stack, listed first, and it is what arms Move up/down. */
it('offers Manual order first in Sorting, and moves are withdrawn under any named sort', () => {
  fixture.mine = view({
    groups: [{ key: 'section:7:1', label: 'Doing', cards: [card(7, 1, 'Ship it')] }],
  });
  draw();

  openDisplay();
  openSub('display-grouping');
  pickOption('grouping', 'section');
  openSub('display-sorting');
  pickOption('sorting', '');
  applyDisplay();

  expect(lastAsk().args[5]).toEqual([]);

  openDisplay();
  openSub('display-sorting');

  expect(screen.getByTestId('display-option-sorting-all').getAttribute('aria-selected')).toBe('true');
});

/** D9: a section group collapses, and hides its rows, without a write to any server. */
it('collapses a section group on request, and re-expands it', () => {
  fixture.mine = view({
    groups: [{ key: 'section:7:1', label: 'Doing', cards: [card(7, 1, 'Ship it')] }],
  });
  draw();

  openDisplay();
  openSub('display-grouping');
  pickOption('grouping', 'section');
  applyDisplay();

  expect(screen.getByText('Ship it')).toBeTruthy();

  fireEvent.click(screen.getByTestId('mine-section-collapse-section:7:1'));
  expect(screen.queryByText('Ship it')).toBeNull();

  fireEvent.click(screen.getByTestId('mine-section-collapse-section:7:1'));
  expect(screen.getByText('Ship it')).toBeTruthy();
});

/** D9/Round 3: the collapse AND the Display choice are device marks, and survive the relaunch that recreates this component. */
it('keeps a section collapsed, and Section grouping picked, across a relaunch (remount with the same store)', async () => {
  fixture.mine = view({
    groups: [{ key: 'section:7:1', label: 'Doing', cards: [card(7, 1, 'Ship it')] }],
  });
  draw();

  openDisplay();
  openSub('display-grouping');
  pickOption('grouping', 'section');
  applyDisplay();
  fireEvent.click(screen.getByTestId('mine-section-collapse-section:7:1'));
  expect(screen.queryByText('Ship it')).toBeNull();

  cleanup();
  fixture.asked = [];
  draw();
  await act(async () => {});

  expect(lastAsk().args[6]).toBe('section');
  expect(screen.queryByText('Ship it')).toBeNull();
});

/** ✕ discards every change made in the sheet, live state untouched. */
it('✕ discards a Display session instead of applying it', () => {
  fixture.mine = view({ scope: 'all' });
  draw();

  openDisplay();
  openSub('display-filter-scope');
  pickOption('filter:scope', 'personal');
  cancelDisplay();

  // Never asked with the discarded scope.
  expect(scopeCalls().at(-1)).toBe('all');
  expect(screen.queryByText(labels.scopes.personal)).toBeNull();
});

/** Reset (in the filter list) clears every filter row's draft value before Apply. */
it('Reset clears every filter row, applied together', () => {
  fixture.mine = view();
  draw();

  // First, a real narrowing to reset AWAY FROM (owner's own SheetHeader ✓ is
  // disabled with nothing changed, so Reset needs something on the sheet's
  // own draft to actually clear).
  openDisplay();
  openSub('display-filter-priority');
  pickOption('filter:priority', 'high');
  applyDisplay();

  expect(lastAsk().args[4]).toEqual({ hideDone: true, priority: 'high', kind: null, spaceId: null, spaceTenantId: null, due: null, creatorId: null, created: null, modified: null, completed: null });

  openDisplay();
  fireEvent.click(screen.getByTestId('display-reset'));
  applyDisplay();

  expect(lastAsk().args[4]).toEqual({ hideDone: true, priority: null, kind: null, spaceId: null, spaceTenantId: null, due: null, creatorId: null, created: null, modified: null, completed: null });
});

/** This batch's own plan: the Display sheet no longer offers Layout or Views — the left header menu does. */
it('the Display sheet carries no layouts/views any more', () => {
  fixture.mine = view();
  draw();

  openDisplay();

  expect(sheetHost.display.layouts).toBeUndefined();
  expect(sheetHost.display.views).toBeUndefined();
});

/** O24, then the smart lists: core's `presetsFor('mine')` and nothing else (a board's "Waiting on others" is not here) — and saved views by name. */
it('the left views menu offers core’s Mine presets and saved views, with the right one on, and no layouts', () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [{
    tenantId: 1, id: 9, spaceId: 3, name: 'Mine, urgent first', view: 'list', mode: null, scope: 'all',
    // The default on-screen state (`sort: 'when'`, `group: 'date'`,
    // `narrow: { hideDone: true }`, `filter: null`) canonicalises to this —
    // `writeViewState`'s own output, so the row is the one that lights up.
    state: 'done=hide&group=due&sort=due', isDefault: false, shared: false,
  }];
  draw();

  openLeftMenu();

  expect(screen.queryByTestId('context-menu-list')).toBeNull();
  expect(screen.queryByTestId('context-menu-agenda')).toBeNull();
  expect(screen.queryByTestId('context-menu-month')).toBeNull();
  for (const one of presetsFor('mine')) {
    expect(screen.getByTestId(`context-menu-${one.key}`).textContent).toContain(presetItems('mine', 'it').find((item) => item.key === one.key)!.label);
  }
  for (const one of PRESETS.filter((preset) => preset.only === 'board')) {
    expect(screen.queryByTestId(`context-menu-${one.key}`)).toBeNull();
  }
  expect(screen.getByTestId('context-menu-9').getAttribute('aria-selected')).toBe('true');
  // The screen IS the saved view here, so there is nothing to save.
  expect(screen.queryByText(mine.savedView.saveThis)).toBeNull();
  // Adversarial review, item 3: a byte-for-byte `isCurrent` match (the ★ above)
  // is NOT enough to offer Rename/Update/Delete — nothing has been PICKED yet.
  expect(screen.queryByText(mine.savedView.rename)).toBeNull();
  expect(screen.queryByText(mine.savedView.update)).toBeNull();
  expect(screen.queryByTestId('context-menu-delete')).toBeNull();
  expect(screen.queryByTestId('context-menu-manage')).toBeNull();
});

/** Adversarial review, item 3: picking the matching row PINS it, and only then do Rename/Update/toggle-default/Delete appear. */
it('picking a saved view pins it, which is what offers Rename/Update/Delete', () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [{
    tenantId: 1, id: 9, spaceId: 3, name: 'Mine, urgent first', view: 'list', mode: null, scope: 'all',
    state: 'done=hide&group=due&sort=due', isDefault: false, shared: false,
  }];
  draw();

  openLeftMenu();
  expect(screen.queryByText(mine.savedView.rename)).toBeNull();

  fireEvent.click(screen.getByTestId('context-menu-9'));
  openLeftMenu();

  // The four per-view actions live only inside "Manage “name”".
  expect(screen.queryByText(mine.savedView.saveThis)).toBeNull();
  expect(screen.queryByText(mine.savedView.rename)).toBeNull();
  expect(screen.queryByTestId('context-menu-delete')).toBeNull();
  expect(screen.getByText(mobileLabels('it').manageView.replace(':name', 'Mine, urgent first'))).toBeTruthy();

  fireEvent.click(screen.getByTestId('context-menu-manage'));
  expect(screen.getByText(mine.savedView.rename)).toBeTruthy();
  // Unchanged since applying: Update would be a no-op.
  expect(screen.queryByText(mine.savedView.update)).toBeNull();
  expect(screen.getByText(mine.savedView.openMineHere)).toBeTruthy();
  expect(screen.getByTestId('context-menu-delete')).toBeTruthy();

  // Back returns to the views menu.
  fireEvent.click(screen.getByTestId('context-menu-submenu-back'));
  expect(screen.getByTestId('context-menu-manage')).toBeTruthy();
  expect(screen.queryByTestId('context-menu-delete')).toBeNull();
});

it('Save and Update only appear once the screen differs from the preset or saved view applied', () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [{
    tenantId: 1, id: 9, spaceId: 3, name: 'Mine, urgent first', view: 'list', mode: null, scope: 'all',
    state: 'done=hide&group=due&sort=due', isDefault: false, shared: false,
  }];
  draw();

  // A preset applied: Save hidden; changing to another preset is a different state, but still a preset.
  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-overdue'));
  openLeftMenu();
  expect(screen.queryByText(mine.savedView.saveThis)).toBeNull();
  fireEvent.click(screen.getByTestId('context-menu-9'));

  // The saved view applied: Save hidden, Update hidden.
  openLeftMenu();
  expect(screen.queryByText(mine.savedView.saveThis)).toBeNull();
  fireEvent.click(screen.getByTestId('context-menu-manage'));
  expect(screen.queryByText(mine.savedView.update)).toBeNull();
  fireEvent.click(screen.getByTestId('context-menu-submenu-back'));

  // Changed since (a different sort): Update appears, and so does Save (no exact match now).
  fireEvent.click(screen.getByTestId('context-menu-9'));
  openDisplay();
  openSub('display-sorting');
  pickOption('sorting', 'title');
  applyDisplay();
  openLeftMenu();
  expect(screen.getByText(mine.savedView.saveThis)).toBeTruthy();
  fireEvent.click(screen.getByTestId('context-menu-manage'));
  expect(screen.getByText(mine.savedView.update)).toBeTruthy();
});

/** Select mode's own header owns the left slot too — the native views menu would otherwise cover "Select all". */
/**
 * Adversarial review, item 9: on this harness's default `Platform.OS`
 * ('web') `unstable_headerLeftItems` is `undefined` BEFORE selecting too
 * (the JS-`ContextMenu` fallback path), so the original version of this test
 * was a false negative — it never proved selecting cleared anything. Forcing
 * `Platform.OS` to 'ios' puts the native item there first, so clearing it is
 * a real, observable change.
 */
it('select mode swaps the title dropdown for Select all', () => {
  platformHolder.os = 'ios';
  fixture.mine = view({ groups: [{ key: 'today', label: 'Today', cards: [card(7, 1, 'One')] }] });
  draw();

  // iOS: the title is a custom native left item, borderless.
  const [title] = nav.setOptions.mock.calls.at(-1)?.[0].unstable_headerLeftItems();

  expect(title).toMatchObject({ type: 'custom', hidesSharedBackground: true });
  expect(title.element.props.testID).toBe('mine-title');

  // iOS: the title is the native `TitleMenu` — its rows come in as `groups`, Select among them.
  act(() => title.element.props.groups.flatMap((group: any) => group.items).find((item: any) => item.key === 'select').onPress());

  const options = nav.setOptions.mock.calls.at(-1)?.[0];

  // iOS: Select all and Done are bar items, so both wear the system glass; Done is the prominent one.
  expect(options.headerLeft).toBeUndefined();
  expect(options.unstable_headerLeftItems()).toEqual([expect.objectContaining({ type: 'button', label: expect.any(String) })]);
  expect(options.unstable_headerRightItems()).toEqual([expect.objectContaining({ type: 'button', variant: 'done', icon: { type: 'sfSymbol', name: 'checkmark' } })]);
});

/** Save queues `view.create` with the on-screen state, scope, view and (list) no mode. */
it('Save queues view.create with the state, scope and layout on screen', async () => {
  fixture.mine = view({ me: 4 });
  draw();

  openLeftMenu();
  fireEvent.click(screen.getByText(mine.savedView.saveThis));
  fireEvent.change(screen.getByTestId('mine-saved-view-name'), { target: { value: 'Board of it' } });
  await act(async () => { fireEvent.click(screen.getByTestId('mine-saved-view-apply')); });

  expect(createSavedView).toHaveBeenCalledWith(DB, expect.objectContaining({
    name: 'Board of it', view: 'list', mode: null, scope: 'all', isDefault: false,
  }));
});

/** B5: a view saved from the matrix layout is a `matrix` view (the server accepts it for My tasks only), and one stored that way opens on it. */
it('Save from the matrix layout queues view.create with view matrix', async () => {
  fixture.mine = view({ me: 4 });
  draw();
  openLayout();
  fireEvent.click(screen.getByTestId('context-menu-matrix'));

  openLeftMenu();
  fireEvent.click(screen.getByText(mine.savedView.saveThis));
  fireEvent.change(screen.getByTestId('mine-saved-view-name'), { target: { value: 'Triage' } });
  await act(async () => { fireEvent.click(screen.getByTestId('mine-saved-view-apply')); });

  expect(createSavedView).toHaveBeenCalledWith(DB, expect.objectContaining({ name: 'Triage', view: 'matrix', mode: null, scope: 'all' }));
});

/** Owner request: Display's "Save this view" applies the drafted choices, then saves them as a view. */
it('Save this view in Display saves the choices drafted there', async () => {
  fixture.mine = view({ me: 4 });
  draw();

  openDisplay();
  fireEvent.click(screen.getByTestId('display-filter-priority'));
  fireEvent.click(screen.getByTestId('display-option-filter:priority-high'));
  fireEvent.click(screen.getByTestId('display-save-view'));
  fireEvent.change(screen.getByTestId('mine-saved-view-name'), { target: { value: 'Urgent' } });
  await act(async () => { fireEvent.click(screen.getByTestId('mine-saved-view-apply')); });

  expect(createSavedView).toHaveBeenCalledWith(DB, expect.objectContaining({ name: 'Urgent', state: expect.stringContaining('priority=high') }));
});

/** Update-with-current, on a stored `calendar+days` view viewed as Agenda, sends `days` back unchanged. */
it('Update keeps a calendar+days view’s own mode when the fallback still reads Agenda', () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [{
    tenantId: 1, id: 9, spaceId: 3, name: 'Agenda view', view: 'calendar', mode: 'days', scope: 'all',
    state: 'done=hide&group=due&sort=due', isDefault: false, shared: false,
  }];
  draw();

  // Adversarial review, item 3: Update hangs off the PINNED view now, not a
  // byte-for-byte `isCurrent` match — pick it first, the same way a reader
  // would, before switching layout and hitting Update.
  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-9'));
  openLayout();
  fireEvent.click(screen.getByTestId('context-menu-agenda'));
  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-due-week'));
  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-manage'));
  fireEvent.click(screen.getByText(mine.savedView.update));

  expect(updateSavedView).toHaveBeenCalledWith(DB, 9, expect.objectContaining({ view: 'calendar', mode: 'days' }));
});

/** Round 3, item 1: "Select" moved off a standalone button and into the ⋯ menu. */
it('enters select mode from the ⋯ menu’s own Select row', () => {
  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [card(7, 1, 'One')] }],
  });
  draw();

  openSelect();

  expect(screen.getByTestId('mine-bulk-complete')).toBeTruthy();
});

/**
 * The bin's row moved off Settings and onto this screen's own `⋯` (owner) —
 * last in the group, after Plan with AI. Absent with no `onOpenBin`, since
 * that is what tells this screen the destination even exists (`Shell.tsx`
 * wires it only for the `mine` tab today).
 */
it('offers Trash from the ⋯ menu, last, and pushes the bin route', () => {
  fixture.mine = view();
  const onOpenBin = vi.fn();
  draw(onOpenBin);

  openMenu();

  // The real, unmocked `ContextMenu` — its own group renders every item as a
  // `role="button"` row, in the SAME order `menuGroups` builds them, so the
  // last one in the DOM is the last one in that array.
  const rows = within(screen.getByTestId('context-menu')).getAllByRole('button');
  const last = rows.at(-1);

  expect(last?.getAttribute('data-testid')).toBe('context-menu-bin');
  // ⚠️ 'it', NOT 'en' — this harness's own fixture locale (`useApp` mock above).
  expect(last?.textContent).toContain(taskDetailT('it')('trash'));

  fireEvent.click(screen.getByTestId('context-menu-bin'));
  expect(onOpenBin).toHaveBeenCalledTimes(1);
});

/** Owner: Plan my day is the ⋯'s first row. */
it('offers Plan my day first after Views in the title menu, and opens it', () => {
  fixture.mine = view();
  const onOpenPlanDay = vi.fn();
  render(<Wrapped onOpenPlanDay={onOpenPlanDay} />);

  openMenu();

  const [views, first] = within(screen.getByTestId('context-menu')).getAllByRole('button');

  expect(views?.getAttribute('data-testid')).toBe('context-menu-views');
  expect(first?.getAttribute('data-testid')).toBe('context-menu-plan-day');
  fireEvent.click(first!);
  expect(onOpenPlanDay).toHaveBeenCalledTimes(1);
});

/** R3 (P8d): the web's `/mine/settings` — the personal board's own pages. */
it('offers Settings from the ⋯ menu for the personal board, and opens it on that board', () => {
  fixture.mine = view({ personalBoard: { tenantId: 7, spaceId: 70 } });
  const onOpenSettings = vi.fn();
  render(<Wrapped onOpenSettings={onOpenSettings} />);

  openMenu();
  fireEvent.click(screen.getByTestId('context-menu-settings'));

  expect(onOpenSettings).toHaveBeenCalledWith({ tenantId: 7, spaceId: 70 });
});

it('has no Settings row while no personal board is known', () => {
  fixture.mine = view();
  render(<Wrapped onOpenSettings={() => {}} />);

  openMenu();

  expect(screen.queryByTestId('context-menu-settings')).toBeNull();
});

it('has no Trash row at all without an onOpenBin', () => {
  fixture.mine = view();
  draw();

  openMenu();

  expect(screen.queryByTestId('context-menu-bin')).toBeNull();
});

it('the title names a view only while one is on, and the Views row shows it (O9)', () => {
  fixture.mine = view({ me: 4, groups: [{ key: 'today', label: 'Today', cards: [card(7, 1, 'One')] }] });
  draw();

  const title = () => {
    const { getByTestId, unmount } = render(nav.setOptions.mock.calls.at(-1)?.[0].headerLeft());
    const text = getByTestId('mine-title').textContent;

    unmount();

    return text;
  };

  expect(title()).toBe(strings.myTasks);

  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-overdue'));

  expect(title()).toBe(`${strings.myTasks} · ${mine.toolbar.windowOverdue}`);
  openMenu();
  expect(screen.getByTestId('context-menu-views').textContent).toContain(mine.toolbar.windowOverdue);
});

it('Reset view is hidden at the fresh-open state, shown after a preset, and puts My tasks back', () => {
  fixture.mine = view({ me: 4 });
  draw();

  openLeftMenu();
  expect(screen.queryByTestId('context-menu-reset')).toBeNull();
  fireEvent.click(screen.getByTestId('context-menu-overdue'));
  openLeftMenu();
  expect(screen.getByTestId('context-menu-reset')).toBeTruthy();

  fireEvent.click(screen.getByTestId('context-menu-reset'));
  openLeftMenu();
  expect(screen.queryByTestId('context-menu-reset')).toBeNull();
  expect(screen.getByTestId('context-menu-overdue').getAttribute('aria-selected')).toBe('false');
});

it('Reset view goes back to the default saved view when one is set', () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [{
    tenantId: 1, id: 9, spaceId: 3, name: 'Week', view: 'list', mode: null, scope: 'all',
    state: 'done=hide&due=week', isDefault: true, shared: false,
  }];
  draw();

  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-overdue'));
  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-reset'));
  openLeftMenu();

  expect(screen.getByTestId('context-menu-9').getAttribute('aria-selected')).toBe('true');
  expect(screen.queryByTestId('context-menu-reset')).toBeNull();
});

/** O24: a preset is on when the state on screen is exactly what it writes; the Views label names the active one. */
it('marks the matching preset on and names it on the Views control, else the saved view, else "Views"', () => {
  fixture.mine = view({ me: 4 });
  draw();

  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-overdue'));
  openLeftMenu();

  expect(screen.getByTestId('context-menu-overdue').getAttribute('aria-selected')).toBe('true');
  expect(screen.getByTestId('context-menu-due-week').getAttribute('aria-selected')).toBe('false');
  const { getByTestId, unmount } = render(nav.setOptions.mock.calls.at(-1)?.[0].headerLeft());

  expect(getByTestId('mine-title').textContent).toContain(mine.toolbar.windowOverdue);
  unmount();
});

/**
 * Fix round, finding 1 (HIGH): Done used to leave the header exactly as
 * select mode left it — no large title, "N selected" still the title, the
 * Select all/Done buttons still there. Restored explicitly now.
 */
it('Done restores the header: static title, headerLargeTitle, the views-menu headerLeft', () => {
  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [card(7, 1, 'One')] }],
  });
  draw();

  openSelect();
  expect(nav.setOptions.mock.calls.at(-1)?.[0].title).toBe(`0 ${bulkBar('it', false).selectedWord}`);

  doneSelect();

  const restored = nav.setOptions.mock.calls.at(-1)?.[0];

  // Device bug (fix round): `title: undefined` fell back to the ROUTE NAME
  // ("root") on this native-stack build, never back to the screen's own
  // static option — the real string is restored explicitly instead.
  expect(restored.title).toBe(strings.myTasks);
  expect(restored.headerLargeTitle).toBe(false);
  // This batch's own plan: the left header item now draws the views menu
  // (this harness's `Platform.OS` is 'web', so it is the JS-`ContextMenu`
  // fallback `Pressable`, not `undefined`).
  expect(restored.headerLeft).toBeDefined();
  expect(screen.queryByTestId('mine-bulk-complete')).toBeNull();
});

/**
 * Fix round, finding 2 (HIGH): the tab bar (`Shell`'s `Tabs`, two
 * `getParent()`s up) is hidden entering select mode and restored leaving it.
 */
it('hides the tab bar entering select mode, and restores it on Done', () => {
  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [card(7, 1, 'One')] }],
  });
  draw();

  openSelect();
  expect(tabsNav.setOptions).toHaveBeenCalledWith({ tabBarStyle: { display: 'none' } });

  doneSelect();
  expect(tabsNav.setOptions).toHaveBeenLastCalledWith({ tabBarStyle: undefined });
});

/**
 * Fix round, finding 2 (HIGH): a swipe-back/Android back (`beforeRemove`)
 * leaves select mode instead of letting the screen go, and restores the tab
 * bar the same way Done does.
 */
it('a beforeRemove (swipe-back/Android back) leaves select mode instead of the screen', () => {
  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [card(7, 1, 'One')] }],
  });
  draw();

  openSelect();

  const prevented = { value: false };

  act(() => navListeners.beforeRemove?.({ preventDefault: () => { prevented.value = true; } }));

  expect(prevented.value).toBe(true);
  expect(screen.queryByTestId('mine-bulk-complete')).toBeNull();
  expect(tabsNav.setOptions).toHaveBeenLastCalledWith({ tabBarStyle: undefined });
});

/** LOW item: the My tasks Delete confirm. */
it('confirms before a bulk Delete, and only deletes on confirmation', async () => {
  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [card(7, 1, 'One')] }],
  });
  draw();

  openSelect();
  selectAll();
  fireEvent.click(screen.getByTestId('mine-bulk-delete'));

  const { Alert } = await import('react-native');
  const confirm = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!.find((one: any) => one.style === 'destructive')!;

  expect(deleteTask).not.toHaveBeenCalled();

  await act(async () => confirm.onPress!());
  expect(deleteTask).toHaveBeenCalledWith(DB, 7, 1);
  // A Delete says "deleted", not the edits' "updated".
  expect(partsFixture.notice).toHaveBeenLastCalledWith('1 eliminati.');
});

/** Owner amendment: "Delete this view" confirms first, `confirmBulkDelete`'s own convention — no delete on the row's own press. */
it('confirms before deleting a saved view, and only deletes on confirmation', async () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [{
    tenantId: 1, id: 9, spaceId: 3, name: 'Mine, urgent first', view: 'list', mode: null, scope: 'all',
    state: 'done=hide&group=due&sort=due', isDefault: false, shared: false,
  }];
  draw();

  // Pin it first (adversarial review, item 3: Delete/Rename/Update/toggle-default
  // hang off the PINNED view, the one the reader picked — never merely a
  // byte-for-byte `isCurrent` match).
  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-9'));
  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-manage'));
  fireEvent.click(screen.getByTestId('context-menu-delete'));

  const { Alert } = await import('react-native');
  const confirm = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!.find((one: any) => one.style === 'destructive')!;

  expect(deleteSavedView).not.toHaveBeenCalled();

  await act(async () => confirm.onPress!());
  expect(deleteSavedView).toHaveBeenCalledWith(DB, 9);
});

/** D7: a bulk complete of every selected row is N queued commands, one per task. */
it('bulk-completes every selected row across workspaces as its own queued command, in order', async () => {
  fixture.mine = view({
    groups: [{
      key: 'today', label: 'Today',
      cards: [card(7, 1, 'One'), card(7, 2, 'Two'), card(8, 3, 'Three')],
    }],
  });
  draw();

  openSelect();
  selectAll();
  await act(async () => { fireEvent.click(screen.getByTestId('mine-bulk-complete')); });

  expect(completeTask).toHaveBeenCalledTimes(3);
  expect(completeTask).toHaveBeenCalledWith(DB, 7, 1);
  expect(completeTask).toHaveBeenCalledWith(DB, 7, 2);
  expect(completeTask).toHaveBeenCalledWith(DB, 8, 3);
});

/** The bulk bar's Deadline button: picking a day queues one `task.schedule` per selected row, each with its own tenant. */
it('bulk-sets a deadline on every selected row, one task.schedule per row', async () => {
  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [card(7, 1, 'One'), card(8, 2, 'Two')] }],
  });
  draw();

  openSelect();
  selectAll();
  fireEvent.click(screen.getByTestId('mine-bulk-deadline'));
  fireEvent.click(screen.getByTestId('context-menu-deadline-set'));

  await act(async () => { await sheetHost.when.onSet({ due_date: '2026-10-01' }); });

  expect(scheduleTask).toHaveBeenCalledTimes(2);
  expect(scheduleTask).toHaveBeenCalledWith(DB, 7, 1, { due_date: '2026-10-01' });
  expect(scheduleTask).toHaveBeenCalledWith(DB, 8, 2, { due_date: '2026-10-01' });
  // The ticks clear after the act, as every bulk act's do.
  expect(nav.setOptions.mock.calls.at(-1)?.[0].title).toMatch(/^0 /);
});

/** The bulk bar's "No deadline" choice: no picker, straight to clearing due_date AND due_time. */
it('bulk-clears the deadline on every selected row without opening the picker', async () => {
  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [card(7, 1, 'One')] }],
  });
  draw();

  openSelect();
  selectAll();
  sheetHost.when = null;
  fireEvent.click(screen.getByTestId('mine-bulk-deadline'));
  await act(async () => { fireEvent.click(screen.getByTestId('context-menu-deadline-clear')); });

  expect(scheduleTask).toHaveBeenCalledWith(DB, 7, 1, { due_date: null, due_time: null });
  expect(sheetHost.when).toBeNull();
  expect(nav.setOptions.mock.calls.at(-1)?.[0].title).toMatch(/^0 /);
});

/**
 * Fix round, finding 4: "Select all" (and the bulk act it feeds) must never
 * reach a row sitting under a section the reader has collapsed —
 * `useMineSelection.ts`'s own `visibleIds` rule, ported.
 */
it('excludes a collapsed section’s rows from Select all', async () => {
  fixture.mine = view({
    groups: [
      { key: 'section:7:1', label: 'Doing', cards: [card(7, 1, 'Ship it')] },
      { key: 'section:7:2', label: 'Later', cards: [card(7, 2, 'Someday')] },
    ],
  });
  draw();

  openDisplay();
  openSub('display-grouping');
  pickOption('grouping', 'section');
  applyDisplay();
  fireEvent.click(screen.getByTestId('mine-section-collapse-section:7:2'));

  openSelect();
  selectAll();
  await act(async () => { fireEvent.click(screen.getByTestId('mine-bulk-complete')); });

  expect(completeTask).toHaveBeenCalledTimes(1);
  expect(completeTask).toHaveBeenCalledWith(DB, 7, 1);
});

/**
 * Round G2, finding 4: the screen's own single-row toggle hands the card
 * straight to `completedTaskNews` — proven with the REAL function (swapped in
 * for the pass-through every other test here uses) rather than a mock that
 * would hide broken wiring. `openChildIds` (core, mocked above) answers one
 * open child, so the banner sees a note and an action.
 */
it('completing a row with open sub-tasks hands the real completedTaskNews a card whose openSubtasks is set, and the banner gets its note and action', async () => {
  const real = await vi.importActual<typeof import('../parts')>('../parts');
  partsFixture.completedTaskNews = real.completedTaskNews;
  const said: unknown[] = [];
  partsFixture.say = (news) => said.push(news);
  cardsMock.openChildIds.mockResolvedValueOnce([21]);

  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [{ ...card(7, 1, 'Plan the menu'), openSubtasks: 2 }] }],
  });
  draw();

  await act(async () => { fireEvent.click(screen.getByLabelText('toggle-1')); });

  expect(completeTask).toHaveBeenCalledWith(DB, 7, 1);
  expect(cardsMock.openChildIds).toHaveBeenCalledWith(DB, 7, 1);
  expect(said).toHaveLength(1);
  expect(said[0]).toMatchObject({ note: choice(taskDetailT('it')('open_subtasks_note'), 1), action: { label: taskDetailT('it')('complete_open_subtasks') } });
});

/** D11: a web saved view applies offline — scope, filters, grouping and the whole sort stack at one press — now from the left views menu. */
it('applies a saved view from the views menu, offline, at one press', async () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [{
    tenantId: 1, id: 9, spaceId: 3, name: 'Mine, urgent first', view: 'list', scope: 'assigned',
    state: 'creator=me&group=creator&priority=high&sort=due:desc,title', isDefault: false, shared: false,
  }];
  draw();
  await act(async () => {});

  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-9'));

  const [, , , scope, narrow, sort, group] = lastAsk().args;

  expect(scope).toBe('assigned');
  expect(narrow).toMatchObject({ priority: 'high', creatorId: 4, hideDone: false });
  expect(sort).toEqual([{ key: 'when', direction: 'desc' }, { key: 'title', direction: 'asc' }]);
  expect(group).toBe('creator');
  expect(JSON.parse(marks.display as string)).toMatchObject({ scope: 'assigned', groupBy: 'creator' });
});

/** D10: the web's creator and created windows are Display filter rows, reaching the projection. */
it('narrows by who raised it and when, through the Display panel', () => {
  fixture.mine = view({ me: 4 });
  draw();

  openDisplay();
  openSub('display-filter-creator');
  pickOption('filter:creator', '4');
  openSub('display-filter-created');
  pickOption('filter:created', 'week');
  applyDisplay();

  expect(lastAsk().args[4]).toMatchObject({ creatorId: 4, created: 'week' });
});

/** D11 review: what a view narrows by with no Display row still draws a chip, and each chip takes its own off. */
it('draws a removable chip for a view’s label, assignee, search and field narrowing', async () => {
  fixture.mine = view({ me: 4, fields: [{ id: 12, name: 'Stage', type: 'text', choices: [] }] });
  fixture.views = [{
    tenantId: 1, id: 9, spaceId: 3, name: 'Odd one', view: 'list', scope: 'all',
    state: 'assignee=me&field=12&fv=Done&label=none&q=budget', isDefault: false, shared: false,
  }];
  draw();
  await act(async () => {});

  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-9'));
  expect(lastAsk().args[4]).toMatchObject({ labelId: -1, assigneeId: 4, q: 'budget', fieldId: 12, fieldValue: 'Done' });

  fireEvent.click(screen.getByText(mine.toolbar.unlabelled));
  expect(lastAsk().args[4].labelId).toBeNull();
  fireEvent.click(screen.getByText(`${mine.columns.assignee}: ${strings.me}`));
  expect(lastAsk().args[4].assigneeId).toBeNull();
  fireEvent.click(screen.getByText('“budget”'));
  expect(lastAsk().args[4].q).toBeNull();
  fireEvent.click(screen.getByText('Stage'));
  expect(lastAsk().args[4]).toMatchObject({ fieldId: null, fieldValue: null });
});

/** D11 review: with no display state of its own, My tasks opens on the web's default view, as a bare `/mine` does. */
it('opens on the default saved view when the device holds no display state', async () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [
    { tenantId: 1, id: 1, spaceId: 3, name: 'Shared', view: 'list', scope: 'all', state: 'group=label', isDefault: true, shared: true },
    { tenantId: 1, id: 2, spaceId: 3, name: 'Mine', view: 'list', scope: 'personal', state: 'creator=me&group=priority', isDefault: true, shared: false },
  ];
  draw();
  await act(async () => {});

  const [, , , scope, narrow, , group] = lastAsk().args;

  expect([scope, group, narrow.creatorId]).toEqual(['personal', 'priority', 4]);
});

/**
 * This batch's own plan: on a COLD mount the reader's default saved view now
 * beats the device's own mark (the web's `defaultFor` precedence) — a
 * behaviour change from the previous round, which is why the OLD version of
 * this test (asserting the mark won) is replaced rather than kept.
 */
it('a cold mount opens the default saved view even over the device’s own mark', async () => {
  marks.display = JSON.stringify({ scope: 'all', groupBy: 'section' });
  fixture.mine = view({ me: 4 });
  fixture.views = [{ tenantId: 1, id: 2, spaceId: 3, name: 'Mine', view: 'list', scope: 'personal', state: 'group=priority', isDefault: true, shared: false }];
  draw();
  await act(async () => {});

  expect(lastAsk().args[6]).toBe('priority');
});

/** "See all" (`Shell.tsx`'s own `onSeeAllDue`) writes `handoff: true` — a cold mount honours THAT mark once, then clears the flag. */
it('a handoff mark beats the default saved view on a cold mount, and is cleared after', async () => {
  marks.display = JSON.stringify({ scope: 'all', groupBy: 'section', handoff: true });
  fixture.mine = view({ me: 4 });
  fixture.views = [{ tenantId: 1, id: 2, spaceId: 3, name: 'Mine', view: 'list', scope: 'personal', state: 'group=priority', isDefault: true, shared: false }];
  draw();
  await act(async () => {});

  expect(lastAsk().args[6]).toBe('section');
  expect(JSON.parse(marks.display as string).handoff).toBeUndefined();
});

/** A cold mount with an Agenda default (`calendar` + `day`) renders the agenda, not the list. */
it('a cold mount with an Agenda default renders the agenda', async () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [{
    tenantId: 1, id: 3, spaceId: 3, name: 'Agenda default', view: 'calendar', mode: 'day', scope: 'all',
    state: '', isDefault: true, shared: false,
  }];
  draw();
  await act(async () => {});

  expect(screen.getByTestId('calendar-screen-mock')).toBeTruthy();
  expect(calendarHost.props?.mode).toBe('agenda');
});

/** The Agenda list (phase 5): a saved `schedule` view restores it, and the menu's Day/Agenda pair reaches CalendarScreen. */
it('a cold mount with a saved schedule view renders the Agenda list', async () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [{
    tenantId: 1, id: 5, spaceId: 3, name: 'Schedule default', view: 'calendar', mode: 'schedule', scope: 'all',
    state: '', isDefault: true, shared: false,
  }];
  draw();
  await act(async () => {});

  expect(calendarHost.props?.mode).toBe('schedule');
});

it('the Layout menu calls the day grid Day, offers Agenda, and picking it reaches CalendarScreen', async () => {
  fixture.mine = view({ me: 4 });
  draw();

  openLayout();
  expect(screen.getByTestId('context-menu-agenda').textContent).toContain(mine.calendarChrome.mode.day);
  expect(screen.getByTestId('context-menu-schedule').textContent).toContain(mine.calendarChrome.mode.schedule);

  fireEvent.click(screen.getByTestId('context-menu-schedule'));
  await act(async () => {});
  expect(calendarHost.props?.mode).toBe('schedule');

  act(() => { calendarHost.props.onMode('agenda'); });
  expect(calendarHost.props?.mode).toBe('agenda');

  act(() => { calendarHost.props.onMode('schedule'); });
  expect(calendarHost.props?.mode).toBe('schedule');
});

/** A board/timeline default falls back to the list — this client draws neither — and queues no write. */
it('a board/timeline default renders the list and queues nothing', async () => {
  fixture.mine = view({ me: 4 });
  fixture.views = [{
    tenantId: 1, id: 4, spaceId: 3, name: 'Board default', view: 'board', mode: null, scope: 'all',
    state: '', isDefault: true, shared: false,
  }];
  draw();
  await act(async () => {});

  expect(screen.queryByTestId('calendar-screen-mock')).toBeNull();
  expect(createSavedView).not.toHaveBeenCalled();
  expect(updateSavedView).not.toHaveBeenCalled();
});

/** A small tick, so a `focus` handler's own `.then()` has resolved before the assertion. */
const flush = async (): Promise<void> => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

/** Adversarial review, item 10a: the very first `focus` (which can fire right after mount) must be a no-op — it does not even re-read the mark. */
it('the first focus after mount is a no-op — it does not re-read the mark', async () => {
  fixture.mine = view({ me: 4 });
  draw();
  await act(async () => {});

  const before = readDisplayCalls.count;

  await act(async () => { navListeners.focus?.(); });
  await flush();

  expect(readDisplayCalls.count).toBe(before);
});

/** Adversarial review, item 10b: a LATER focus with a changed mark is applied. */
it('a later focus with a changed mark applies it', async () => {
  fixture.mine = view({ me: 4 });
  draw();
  await act(async () => {});

  await act(async () => { navListeners.focus?.(); }); // the skipped first focus
  await flush();

  marks.display = JSON.stringify({ scope: 'personal', filter: null, narrow: { hideDone: true }, groupBy: 'date', sort: 'when', layout: 'list' });

  await act(async () => { navListeners.focus?.(); });
  await flush();

  expect(lastAsk().args[3]).toBe('personal');
});

/**
 * Adversarial review, item 10c / item 7's own repro: a focus with an
 * UNCHANGED mark must not revert state the reader changed since — proves
 * `saveMark` keeps the stored mark and `lastMarkRawRef` in step (pick the
 * Overdue preset, remove its chip, focus again, Overdue must NOT come back).
 */
it('a focus with an unchanged mark does not revert a chip removed since', async () => {
  fixture.mine = view({ me: 4 });
  draw();
  await act(async () => {});

  await act(async () => { navListeners.focus?.(); }); // the skipped first focus
  await flush();

  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-overdue'));
  expect(lastAsk().args[4]).toMatchObject({ due: 'overdue' });

  // Take the "Overdue" chip off (the removable chip row, not the menu — the
  // menu is already closed).
  fireEvent.click(screen.getByText(mine.toolbar.windowOverdue));
  expect(lastAsk().args[4].due).toBeNull();

  await act(async () => { navListeners.focus?.(); });
  await flush();

  expect(lastAsk().args[4].due).toBeNull();
});

/** Adversarial review, item 10d / item 5's own fix: a focus that finds `handoff: true` applies it AND strips the flag. */
it('a focus that finds handoff:true applies it and strips the flag', async () => {
  fixture.mine = view({ me: 4 });
  draw();
  await act(async () => {});

  await act(async () => { navListeners.focus?.(); }); // the skipped first focus
  await flush();

  marks.display = JSON.stringify({ scope: 'personal', groupBy: 'section', handoff: true });

  await act(async () => { navListeners.focus?.(); });
  await flush();

  expect(lastAsk().args[3]).toBe('personal');
  expect(JSON.parse(marks.display as string).handoff).toBeUndefined();
});

/** P2: every row on My tasks is the reader's; the time alone reads under a "today"/"tomorrow" date heading, never under "later". */
it('asks its rows to hide the reader’s face, and to show the day only under a single-day date heading', () => {
  fixture.mine = view({ groups: [
    { key: 'today', label: 'Today', cards: [card(7, 5, 'Sign the budget')] },
    { key: 'later', label: 'Later', cards: [card(7, 6, 'Plan the gala')] },
  ] });
  draw();

  expect(screen.getByTestId('row-5').getAttribute('data-hide-self')).toBe('true');
  expect(screen.getByTestId('row-5').getAttribute('data-day-shown')).toBe('true');
  expect(screen.getByTestId('row-6').getAttribute('data-hide-self')).toBe('true');
  expect(screen.getByTestId('row-6').getAttribute('data-day-shown')).toBe('false');
});

/** Round 3, R4: My tasks asks for the tree as the web's list does — a folded child under its parent, a promoted one with its chip. */
it('asks for sub-tasks, and draws a child under its parent and a promoted one with its “Sub-task of” chip', () => {
  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [card(7, 5, 'Sign the budget'), card(7, 8, 'Orphan step')] }],
    children: { '7:5': [card(7, 6, 'Child step')] },
    promotedFrom: { '7:8': { id: 99, title: 'Launch plan' } },
  });
  draw();

  expect(lastAsk().args[9]).toBe(true);
  expect(screen.getByTestId('mine-child-7:6').textContent).toContain('Child step');
  expect(screen.getByTestId('row-8').getAttribute('data-trailing')).toBe(mine.subtaskOf('Launch plan'));
  expect(screen.getByTestId('row-5').getAttribute('data-trailing')).toBe('');
});

/** Owner request: Display's "Show sub-tasks" off draws each parent alone, and is kept in the mark. */
it('hides a parent’s sub-tasks when Show sub-tasks is turned off in Display', () => {
  fixture.mine = view({
    groups: [{ key: 'today', label: 'Today', cards: [card(7, 5, 'Sign the budget')] }],
    children: { '7:5': [card(7, 6, 'Child step')] },
  });
  draw();

  expect(screen.getByTestId('mine-child-7:6')).toBeTruthy();

  openDisplay();
  fireEvent.click(screen.getByTestId('display-show-subtasks'));
  applyDisplay();

  expect(screen.queryByTestId('mine-child-7:6')).toBeNull();
  expect(screen.getByTestId('row-5')).toBeTruthy();
  expect(JSON.parse(marks.display!)).toMatchObject({ showSubtasks: false });
});

/** O22: Kind is a filter row on My tasks too, and draws its own removable chip. */
it('narrows by kind through the Display panel, and takes it off from its chip', () => {
  fixture.mine = view();
  draw();

  openDisplay();
  openSub('display-filter-kind');
  pickOption('filter:kind', 'milestone');
  applyDisplay();

  expect(lastAsk().args[4]).toMatchObject({ kind: 'milestone' });
  // The web FilterPicker's word, `type_milestone`.
  fireEvent.click(screen.getByText('Milestone'));
  expect(lastAsk().args[4]).toMatchObject({ kind: null });
});

/** Round 3, R5: the personal board's section tools, on a header's long press — only grouped by section, only for a role that can edit. */
describe('section tools', () => {
  const sections = [{ tenantId: 7, id: 1, name: 'Doing', isDone: false, wipLimit: null }, { tenantId: 7, id: 2, name: 'Later', isDone: false, wipLimit: null }];
  const sectionView = () => view({
    personalBoard: { tenantId: 7, spaceId: 70 }, sections,
    groups: [
      { key: 'section:7:1', label: 'Doing', cards: [card(7, 1, 'Ship it')] },
      { key: 'section:7:2', label: 'Later', cards: [] },
    ],
  });
  const grouped = () => { openDisplay(); openSub('display-grouping'); pickOption('grouping', 'section'); applyDisplay(); };
  const head = (id: number) => screen.getByTestId(`mine-section-collapse-section:7:${id}`);
  async function hold(id: number): Promise<any> {
    fireEvent.mouseDown(head(id));
    await act(async () => { await new Promise((done) => setTimeout(done, 650)); });
    fireEvent.mouseUp(head(id));

    return sheetHost.actions.at(-1);
  }
  const keys = (sheet: any) => sheet.actions.map((one: any) => one.key);

  it('offers the web menu in its order, and queues each item', async () => {
    fixture.mine = sectionView();
    fixture.canEdit = true;
    draw();
    grouped();

    const root = await hold(1);
    // No Duplicate and no Add task here: `/mine` has neither.
    expect(keys(root)).toEqual(['rename', 'addsection', 'wip', 'subtasks', 'sections', 'hide', 'down', 'delete']);

    const run = async (sheet: any, key: string) => { await act(async () => { await sheet.actions.find((one: any) => one.key === key).run(); }); };

    await run(root, 'wip');
    await run(sheetHost.actions.at(-1), 'wip:5');
    expect(setSectionLimit).toHaveBeenCalledWith(DB, 7, 1, 5);
    await run(root, 'wip');
    await run(sheetHost.actions.at(-1), 'wip:none');
    expect(setSectionLimit).toHaveBeenLastCalledWith(DB, 7, 1, null);

    await run(root, 'down');
    expect(reorderSections).toHaveBeenCalledWith(DB, 7, 70, [2, 1]);

    await run(root, 'delete');
    const [, , buttons] = (Alert.alert as any).mock.calls.at(-1);
    await act(async () => { buttons[1].onPress(); });
    expect(deleteSection).toHaveBeenCalledWith(DB, 7, 1);

    // Add section › After: the new one is created, then the whole order is stated with it in place.
    await run(root, 'addsection');
    await run(sheetHost.actions.at(-1), 'after');
    act(() => sheetHost.section.form.props.onChangeText('Middle'));
    await act(async () => { await sheetHost.section.onApply(); });
    expect(createSection).toHaveBeenCalledWith(DB, 7, 70, 'Middle');
    expect(reorderSections).toHaveBeenLastCalledWith(DB, 7, 70, [1, -9, 2]);
  });

  it('grouped by section, a row\'s swipe Move places it among the personal board\'s sections; otherwise its home board', async () => {
    fixture.mine = sectionView();
    draw();
    expect(rowProps.get(1).move).toBeUndefined();

    grouped();
    const { move, card: row } = rowProps.get(1);
    expect(move.sections.map((one: { id: number }) => one.id)).toEqual([1, 2]);
    await act(async () => { await move.place(row, 2); });
    expect(placeTask).toHaveBeenCalledWith(DB, 7, 1, 2);
  });

  it('hides empty sections, per device, from any header', async () => {
    fixture.mine = sectionView();
    draw();
    grouped();

    const root = await hold(2);
    expect(screen.queryByTestId('mine-section-collapse-section:7:2')).not.toBeNull();
    await act(async () => { root.actions.find((one: any) => one.key === 'hide').run(); });
    expect(screen.queryByTestId('mine-section-collapse-section:7:2')).toBeNull();
    expect(screen.queryByTestId('mine-section-collapse-section:7:1')).not.toBeNull();
  });

  it('offers a reader who cannot edit only the hide item, and no Add section row', async () => {
    fixture.mine = sectionView();
    draw();
    grouped();

    expect(keys(await hold(1))).toEqual(['hide']);
    expect(screen.queryByTestId('mine-add-section')).toBeNull();
  });

  it('draws no Add section row when grouped by date, and its headers still fold', async () => {
    fixture.mine = sectionView();
    fixture.canEdit = true;
    draw();

    expect(screen.queryByTestId('mine-add-section')).toBeNull();
    // The web folds every group, not only a section.
    fireEvent.click(head(1));
    await waitFor(() => expect(screen.queryByText('Ship it')).toBeNull());
  });
});

/** D5/D6: the pins are a band above the groups with the countdown, and no task is drawn twice. */
it('draws the pinned band with the countdown and leaves the pinned task out of the groups below', () => {
  const pinned = { ...card(7, 6, 'Pinned one'), dueDate: '2026-09-24' };

  fixture.mine = view({ groups: [{ key: 'today', label: 'Today', cards: [card(7, 5, 'Sign the budget'), pinned] }] });
  fixture.pinned = [pinned];
  draw();

  expect(screen.getByTestId('pinned-band').textContent).toContain(pinWords('it').heading);
  expect(screen.getByTestId('mine-pinned-7:6')).toBeTruthy();
  // The row is drawn with the countdown for its chip; a press still acts on the real card.
  expect(rowProps.get(6).card.when).toBe(pinWords('it').left(3));
  expect(screen.getAllByText('Pinned one')).toHaveLength(1);
  expect(screen.getByTestId('row-5')).toBeTruthy();
});

it('draws no band on the Pinned smart list itself, where the list is the pins', () => {
  const pinned = card(7, 6, 'Pinned one');

  fixture.mine = view({ me: 4, groups: [{ key: 'today', label: 'Today', cards: [pinned] }] });
  fixture.pinned = [pinned];
  draw();
  expect(screen.getByTestId('pinned-band')).toBeTruthy();

  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-pinned'));

  expect(screen.queryByTestId('pinned-band')).toBeNull();
  expect(screen.getByTestId('row-6')).toBeTruthy();
});

it('keeps on a filtered list only the pins it matched, and draws none on the Snoozed list', () => {
  const pinned = card(7, 6, 'Pinned one');
  const other = card(7, 9, 'Pinned elsewhere');

  // The narrowed list (fixture.mine) matched task 6 only: the other pin is not drawn.
  fixture.mine = view({ me: 4, groups: [{ key: 'today', label: 'Today', cards: [pinned, card(7, 5, 'Sign the budget')] }] });
  fixture.pinned = [pinned, other];
  draw();
  expect(screen.getByTestId('mine-pinned-7:9')).toBeTruthy();

  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-overdue'));
  expect(screen.getByTestId('mine-pinned-7:6')).toBeTruthy();
  expect(screen.queryByTestId('mine-pinned-7:9')).toBeNull();

  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-held'));
  expect(screen.queryByTestId('pinned-band')).toBeNull();
});

it('says when each task of the Snoozed & someday list comes back', () => {
  fixture.mine = view({ me: 4 });
  fixture.heldChips = new Map([['7:5', pinWords('it').somedayChip]]);
  draw();

  openLeftMenu();
  fireEvent.click(screen.getByTestId('context-menu-held'));

  expect(screen.getByTestId('row-5').getAttribute('data-trailing')).toBe(pinWords('it').somedayChip);
});

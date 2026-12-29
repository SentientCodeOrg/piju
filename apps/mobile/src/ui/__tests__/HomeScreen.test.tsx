// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi, onTestFinished } from 'vitest';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { datedDay } from '@piju/core/when/format';
import { homeLabels } from '@piju/ui/home-labels';
import { journalStrings } from '@piju/ui/generated/journal';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { lateLine, strings } from '../strings';
import { pinWords } from '../pinning';

/**
 * ⚠️ THE MOCK ANSWERS WHAT THE CALLER ASKED FOR, NEVER THE NEXT THING IN A
 * LIST. It used to hand `useView` a positional array — "home, boards, capture
 * target, files, mentions, approvals, folds, in source order" — with a comment
 * admitting that the invariant was manual and unchecked. It was: replacing
 * BOTH of batch 2's new projections with stubs returning `null` left all
 * nineteen tests green, because nothing on this page ever called
 * `homeApprovals()` or the fold read at all. Each projection is mocked HERE,
 * by name, and records that it was asked — so a screen that stops calling one
 * fails `asks this screen's own projections` below, and a screen that adds one
 * fails it too rather than silently shifting everything after it by one.
 */
const fixture = vi.hoisted(() => {
  const held: Record<string, any> = {
    asked: [] as string[],
    home: null,
    // The reader's live pins as cards (`pinnedCards()`); `null` is "not landed yet", drawn as none.
    pinned: null,
    files: null, mentions: null, approvals: null,
    // Today's priority and the week (`dayFocus()`): `null` is "not landed yet", or no workspace stored — drawn as nothing.
    dayFocus: null,
    // "Latest tasks"/"Spaces" (batch H) — the same `null`-is-"not landed yet"
    // rule as every other projection here.
    latestAssigned: null, latestAdded: null, latestMark: null, spaceCards: null,
    // The reader's stored card layout (batch H review round) and "Latest
    // tasks"' own remembered tab — `null` is "not landed"/"never chosen" for
    // both, the same ambiguity every other mark here lives with.
    // O21: the home board's stored sections a row's swipe Move offers.
    sections: [] as { id: number; name: string }[],
    homeCards: null, latestTab: null, heldLatestTab: null as string | null, latestTabRemembered: [] as string[],
    // `null` here is `useView`'s own "the read has not landed yet", which is a
    // different fact from what the store answers — see the store mock below.
    folds: null,
    pulled: true, transport: null as unknown, plan: null as unknown, extras: null as unknown, checklistMark: null as unknown,
    remembered: [] as [string, boolean][],
    manyWorkspaces: true,
    // The arguments each projection was last called with — the workspace lens is one of them.
    calls: {} as Record<string, unknown[]>,
  };

  held.ask = (name: string, args: unknown[] = []) => {
    held.asked.push(name);
    held.calls[name] = args;

    return Promise.resolve(held[name]);
  };

  return held;
});

// Phone Home extras: the write spies, the clock and the "other" reads, all hoisted for the mock factories.
const extra = vi.hoisted(() => ({
  preview: { asked: [], kept: [] } as any, answer: undefined as 'delete' | 'promote' | 'cancel' | undefined, confirmed: vi.fn(),
  say: vi.fn(), post: vi.fn(async () => ({ success: true })), writeMark: vi.fn(async () => {}), now: 570,
  meetings: [] as any[], openCapture: vi.fn(), openHref: vi.fn(),
}));

const DB = { marker: 'the db this screen was handed' };

/**
 * ⚠️ ONLY A TESTID'D `Pressable` IS CAPTURED. The screen draws several raw
 * `Pressable`s with no `testID` at all (the reschedule options, "All
 * boards"…); capturing every one by overwriting a single slot would make
 * whichever renders last win. `wrapRow`'s own `Pressable` is the only one
 * this file gives a `testID`, so it is the only one that lands here.
 */
const density = vi.hoisted(() => ({ now: 'comfortable' as 'comfortable' | 'compact' }));
const host = vi.hoisted(() => ({
  swipe: {} as any, press: {} as Record<string, any>, touch: vi.fn(), when: null as any, pinning: null as any, choice: null as any, acting: null as any,
}));

vi.mock('react-native-svg', () => ({
  default: ({ children }: any) => <svg>{children}</svg>,
  Path: ({ d }: any) => <path d={d} />,
}));
vi.mock('react-native', async () => {
  const ui = await import('@piju/ui');
  const web: any = await import('react-native-web' as string);

  return {
    ...ui,
    Animated: web.Animated,
    Easing: web.Easing,
    Pressable: (props: any) => { if (props.testID) host.press[props.testID] = props; return <ui.Pressable {...props} />; },
  };
});
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
// The pins read stands in through the same `ask()` plumbing; the band, the countdown and the words stay real.
vi.mock('../pinning', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../pinning')>()),
  pinnedCards: (...a: unknown[]) => fixture.ask('pinned', a),
}));
vi.mock('@piju/core/view/home', () => ({ home: (...a: unknown[]) => fixture.ask('home', a) }));
vi.mock('@piju/core/view/homeCards', () => ({
  homeFiles: (...a: unknown[]) => fixture.ask('files', a),
  homeMentions: (...a: unknown[]) => fixture.ask('mentions', a),
  homeApprovals: (...a: unknown[]) => fixture.ask('approvals', a),
  homeAssigned: (...a: unknown[]) => fixture.ask('latestAssigned', a),
  homeCreated: (...a: unknown[]) => fixture.ask('latestAdded', a),
  homeSpaceCards: (...a: unknown[]) => fixture.ask('spaceCards', a),
}));
vi.mock('@piju/core/store/store', () => ({
  HOME_LATEST_MARK: 'home_latest',
  pulledEveryWorkspace: () => fixture.ask('pulled'),
  // "Latest tasks"'s own mark — a different fact from `pulled` above, see
  // `HomeScreen.tsx`'s own note on `latestKnown`.
  readMark: (_db: unknown, name: string) => fixture.ask(name === 'home_checklist_gone' ? 'checklistMark' : 'latestMark'),
  writeMark: (...a: unknown[]) => (extra.writeMark as any)(...a),
  // ⚠️ THE STORE ALWAYS ANSWERS A MAP. `storedHomeFolds()` cannot return
  // `null`; only `useView` can, before its read lands. `fixture.folds` is the
  // latter, which is why it is coalesced away here and not there.
  storedHomeFolds: () => fixture.ask('folds').then((answer: any) => answer ?? {}),
  rememberHomeFold: (_db: unknown, name: string, open: boolean) => { fixture.remembered.push([name, open]); return Promise.resolve(); },
  storedHomeCards: () => fixture.ask('homeCards'),
  sections: (...a: unknown[]) => fixture.ask('sections', a),
}));
// ⚠️ THE REAL MODULE, LESS ITS LATEST-TAB HALF. The fold functions stay genuine —
// `homeFolds.test.ts` and this file's own fold tests both lean on their real
// first-read-wins cache — and only the tab trio is swapped for the fixture,
// through the same `ask()` plumbing every other projection uses.
vi.mock('../homeFolds', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../homeFolds')>();

  return {
    ...actual,
    readHomeLatestTab: () => fixture.ask('latestTab'),
    heldHomeLatestTab: () => fixture.heldLatestTab,
    writeHomeLatestTab: (_db: unknown, choice: string) => {
      fixture.heldLatestTab = choice;
      fixture.latestTabRemembered.push(choice);
      return Promise.resolve();
    },
  };
});
vi.mock('@piju/core/actions/write', () => ({
  pinSpace: vi.fn(), rescheduleLate: vi.fn(), completeTask: vi.fn(), reopenTask: vi.fn(), scheduleTask: vi.fn(),
  editTask: vi.fn(), moveTask: vi.fn(), deleteTask: vi.fn(), setTaskFlags: vi.fn(), setDayPriority: vi.fn(),
}));
vi.mock('@piju/core/view/dayFocus', () => ({ dayFocus: (...a: unknown[]) => fixture.ask('dayFocus', a), PRIORITY_MAX: 160 }));
vi.mock('@piju/core/view/plan', () => ({ planScreen: (...a: unknown[]) => fixture.ask('plan', a) }));
vi.mock('@piju/core/wire/online', () => ({
  read: (...a: unknown[]) => fixture.ask('extras', a),
  post: (...a: unknown[]) => (extra.post as any)(...a),
}));
vi.mock('../platform', () => ({ deviceRandomBytes: (length: number) => new Uint8Array(length) }));
vi.mock('../useNowMinute', () => ({ useNowMinute: () => extra.now }));
vi.mock('../openHref', () => ({ openHref: (...a: unknown[]) => (extra.openHref as any)(...a) }));
vi.mock('../screens/calendarEvents', async (actual) => ({
  cardToChip: (await actual<typeof import('../screens/calendarEvents')>()).cardToChip,
  useCalendarEvents: () => ({ chipsFor: (ymd: string) => extra.meetings.filter((one) => one.chip.due === ymd) }),
}));
vi.mock('../state', () => ({
  useApp: () => ({
    db: DB, locale: 'it', me: 3, clockFormat: '24h', manyWorkspaces: fixture.manyWorkspaces, today: '2026-09-21', touch: host.touch,
    first: 1, transport: fixture.transport, offline: false, revision: 0, serverUrl: 'https://piju.test',
  }),
  useView: (read: (one: unknown) => Promise<unknown>) => {
    const before = fixture.asked.length;

    // The reader runs for real; whichever projection it calls names itself.
    // A fresh revision each read: `rowPickers`' `once()` would otherwise answer from its memo and ask nothing.
    void read({ db: DB, today: '2026-09-21', revision: Math.random() });

    const name = fixture.asked[before];

    // A reader may decline to read at all: the day head's plan read waits for the page's cards (`homeExtras.tsx`).
    return name === undefined ? null : fixture[name];
  },
}));
vi.mock('../parts', () => ({
  useDone: () => extra.say,
  completedTaskNews: async (_app: any, task: any) => task,
  // Home's own tick, as `parts.tsx` has it, over the mocked writes.
  toggleCard: async (app: any, card: any, say: (news: unknown) => void) => {
    await (card.done ? reopenTask : completeTask)(app.db, card.tenantId, card.id);
    app.touch();
    if (!card.done) say(card);
  },
  AppBar: ({ title, note, action }: any) => <div>{title}{note ? <span data-testid="appbar-note">{note}</span> : null}{action}</div>,
  Button: ({ label, onPress, testID }: any) => <div data-testid={testID} onClick={onPress}>{label}</div>,
  Card: ({ children }: any) => <div>{children}</div>,
  Fab: () => null,
  SectionHeading: ({ label }: any) => <div>{label}</div>,
  Swipeable: (props: any) => { host.swipe = props; return props.children; },
}));
vi.mock('../sheets/CaptureSheet', () => ({ openCapture: () => extra.openCapture() }));
// S1: `WhenSheet`/`ActionSheet` are now opened as routes through `useSheet`,
// not mounted inline — capture what the screen would have opened instead.
vi.mock('../sheets/host', () => ({
  useSheet: (route: string) => (props: any) => {
    if (route === 'whenSheet') host.when = props;
    if (route === 'actionSheet') host.pinning = props;
    if (route === 'choiceSheet') host.choice = props;
  },
}));
// ⚠️ MOCKED FOR ITS IMPORTS, NOT ITS OUTPUT — see `TaskRow.test.tsx`'s own
// note: `ContextMenu` reaches `expo-blur` through `../surface`, which reads
// `__DEV__` at import time and fails the whole suite under vitest. `pointOf`
// is the only export this screen actually uses.
vi.mock('../sheets/ContextMenu', () => ({
  pointOf: (event?: { nativeEvent?: { pageX?: number; pageY?: number } }) =>
    ({ x: event?.nativeEvent?.pageX ?? 0, y: event?.nativeEvent?.pageY ?? 0 }),
}));
vi.mock('../TaskActions', () => ({
  TaskActions: (props: any) => { host.acting = props; return null; },
  // The real dialog is an Alert; here the reader's answer is whatever the test set.
  confirmDelete: (_words: unknown, known: unknown, remove: (subtasks?: 'delete' | 'promote') => void) => { extra.confirmed(known); if (extra.answer !== 'cancel') remove(extra.answer); },
}));
vi.mock('@piju/core/view/drawer', () => ({ deletePreview: async () => extra.preview }));
// iOS's native hold, switchable: `native` on draws every task row through it.
const hold = vi.hoisted(() => ({ native: false, props: [] as any[] }));
vi.mock('../TaskHold', () => ({
  get NATIVE_HOLD() { return hold.native; },
  TaskHold: (props: any) => { hold.props.push(props); return props.children; },
}));
vi.mock('../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../haptics', () => ({ knock: vi.fn() }));
vi.mock('../icons', () => ({ Glyph: ({ name }: any) => <i data-glyph={name} />, ICON: {} }));
vi.mock('../theme', () => ({
  colour: {}, font: { display: 'serif' }, radius: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory(),
  densityFactor: () => 1, muteColour: (hex: string | null) => hex, activeDensity: () => density.now, priorityStripe: () => null,
  activeScheme: () => 'light', textFactor: () => 1,
}));
// D9: the app bar's Focus control moved into the native header.
const nav = vi.hoisted(() => ({ setOptions: vi.fn() }));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => nav }));
// The phone's own calendars (L16): the hook stood in, its events and presses kept.
const phoneCal = vi.hoisted(() => ({ events: [] as any[], asked: [] as unknown[][], open: vi.fn() }));
vi.mock('../useDeviceEvents', () => ({
  useDeviceEvents: (...args: unknown[]) => {
    phoneCal.asked.push(args);

    return { state: 'on', chipsFor: (ymd: string) => phoneCal.events.filter((one) => one.day === ymd), open: phoneCal.open, turnOn: () => {}, dismiss: () => {} };
  },
}));
import { forgetHomeFolds } from '../homeFolds';
import { forgetLens, patchLens, setWorkspaceDirectory } from '../workspaceLens';
import { completeTask, deleteTask, editTask, moveTask, reopenTask, scheduleTask, setDayPriority, setTaskFlags } from '@piju/core/actions/write';
import { HomeScreen } from '../screens/HomeScreen';

afterEach(() => {
  cleanup();
  density.now = 'comfortable';
  // One process holds the fold answer across mounts, which is
  // the whole point of it — and a test file is many mounts in one process.
  forgetHomeFolds();
  fixture.asked = []; fixture.calls = {}; forgetLens();
  fixture.home = null; fixture.pinned = null;
  fixture.files = null; fixture.mentions = null; fixture.approvals = null; fixture.folds = null; fixture.dayFocus = null;
  fixture.latestAssigned = null; fixture.latestAdded = null; fixture.latestMark = null; fixture.spaceCards = null;
  fixture.homeCards = null; fixture.latestTab = null; fixture.heldLatestTab = null; fixture.latestTabRemembered = [];
  fixture.pulled = true; fixture.remembered = []; fixture.manyWorkspaces = true; fixture.sections = [];
  fixture.transport = null; fixture.plan = null; fixture.extras = null; fixture.checklistMark = null;
  extra.say.mockClear(); extra.post.mockClear(); extra.writeMark.mockClear(); extra.meetings = []; extra.now = 570; extra.openCapture.mockClear(); extra.openHref.mockClear();
  extra.confirmed.mockClear(); extra.answer = undefined; extra.preview = { asked: [], kept: [] };
  vi.mocked(scheduleTask).mockClear(); vi.mocked(completeTask).mockClear(); vi.mocked(deleteTask).mockClear(); vi.mocked(setDayPriority).mockReset();
  host.swipe = {}; host.press = {}; host.touch.mockClear(); host.when = null; host.pinning = null; host.acting = null;
  nav.setOptions.mockClear();
  phoneCal.events = []; phoneCal.asked = []; phoneCal.open.mockClear();
});

function baseCard(tenantId: number, id: number, overrides: Record<string, unknown> = {}) {
  return {
    tenantId, id, title: `Task ${tenantId}/${id}`, type: 'task', priority: 'medium', dueDate: null, dueTime: null,
    durationMinutes: null, completedAt: null, parentTaskId: null, spaceId: 10, spaceName: 'Marketing',
    workspaceName: `Workspace ${tenantId}`, pending: false, local: false, done: false, late: false, when: null,
    labels: [], assignedTo: null, assignee: null, blockedCount: 0, blockedTooltip: '', ...overrides,
  };
}

/** `Home`'s own shape, with every card's own empty default — a test overrides only what it needs. */
function baseHome(overrides: Record<string, unknown> = {}) {
  return {
    late: { count: 0, options: [], stale: [], staleCount: 0, mineCount: 0, mineOldestLabel: null },
    today: [],
    waiting: [],
    needsYou: { cards: [], count: 0, seeAll: false },
    dueSoon: { cards: [], count: 0 },
    comingUp: [],
    ...overrides,
  };
}

const draw = () => render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} />);

/**
 * A saved layout that shows Files. A reader with NO saved row gets it hidden (Q1: the server's default, and `-files` in the
 * phone's own fallback), so a test that draws the Files card names a row, the way a reader who turned it on has one.
 */
const FILES_SHOWN = { tenantId: 7, stacks: [['approvals', 'assigned', 'mentions', 'files']], stock: [] };

/** Rows due today, as Needs you draws them: the cards are the reader's, dated today, one count each. */
const dueToday = (cards: any[], overrides: Record<string, unknown> = {}) => {
  const dated = cards.map((card) => ({ ...card, dueDate: '2026-09-21' }));

  return baseHome({ today: dated, needsYou: { cards: dated, count: dated.length, seeAll: false }, ...overrides });
};

/**
 * ⚠️ THE ONE TEST THAT WOULD HAVE CAUGHT THE POSITIONAL MOCK. Every reader on
 * this screen names the projection it calls; if one is dropped, stubbed or
 * replaced by a constant, its name is missing from this set.
 */
it('asks this screen’s own projections, and calls every one of them', () => {
  fixture.home = baseHome();
  fixture.files = { files: [] };
  fixture.mentions = { mentions: [] };
  fixture.approvals = { approvals: [], mine: true };
  fixture.latestAssigned = []; fixture.latestAdded = []; fixture.latestMark = '{}'; fixture.spaceCards = [];
  fixture.homeCards = null; fixture.latestTab = null;
  draw();

  expect(new Set(fixture.asked)).toEqual(new Set([
    'home', 'pinned', 'files', 'mentions', 'approvals', 'folds', 'pulled', 'plan', 'dayFocus',
    'latestAssigned', 'latestAdded', 'latestMark', 'spaceCards', 'homeCards', 'latestTab',
  ]));
});

/**
 * O14: the device-wide workspace lens reaches every Home read as its tenant id
 * — `home()` (the rows) and the five cards — and `null` again restores them all.
 */
it('reads every Home projection under the workspace lens, and restores them on All', () => {
  fixture.home = baseHome();
  const { unmount } = draw();
  const tenantOf = () => ({
    home: (fixture.calls.home[2] as any).tenantId, files: fixture.calls.files[3], mentions: fixture.calls.mentions[3], approvals: fixture.calls.approvals[3],
    assigned: fixture.calls.latestAssigned[2], added: fixture.calls.latestAdded[3], spaces: fixture.calls.spaceCards[2],
  });

  expect(Object.values(tenantOf())).toEqual([null, null, null, null, null, null, null]);

  unmount();
  setWorkspaceDirectory([{ tenantId: 7, name: 'Gala', isDefault: true }, { tenantId: 8, name: 'Studio', isDefault: false }]);
  patchLens({ lens: 8 });
  draw();
  expect(Object.values(tenantOf())).toEqual([8, 8, 8, 8, 8, 8, 8]);
  expect(screen.getByTestId('workspace-lens-note').textContent).toContain('Studio');

  cleanup();
  patchLens({ lens: null });
  draw();
  expect(Object.values(tenantOf())).toEqual([null, null, null, null, null, null, null]);
});

it('draws no Spaces list: the Spaces tab owns it', () => {
  fixture.home = baseHome();
  const { container } = draw();
  expect(container.querySelector('[data-home-fold="boards"]')).toBeNull();
  expect(screen.queryByTestId('home-boards-card')).toBeNull();
});

it('shows loading instead of an empty needs-you snapshot', () => {
  fixture.home = null;
  draw();
  expect(screen.getByText(surfaceLabels('it').loading)).toBeTruthy();
  expect(screen.queryByText(homeLabels('it').nothingDue)).toBeNull();
});

it('draws the shared files/mentions cards from the local projection and opens the right workspace’s task', () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 1, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5, { title: 'Sign the budget' }) }] };
  fixture.mentions = {
    mentions: [
      { card: baseCard(7, 6, { title: 'Task 7/6' }), snippet: 'Please look at this.', commentedAt: '2026-09-20T10:00:00Z' },
      { card: baseCard(8, 9, { title: 'Task 8/9' }), snippet: 'A different workspace entirely.', commentedAt: '2026-09-19T10:00:00Z' },
    ],
  };
  const onOpen = vi.fn();
  render(<HomeScreen onOpen={onOpen} onOpenBoard={() => {}} onOpenSearch={() => {}} />);

  expect(screen.getByText(surfaceLabels('it').homeFilesHeading)).toBeTruthy();
  expect(screen.getByText('Budget.pdf')).toBeTruthy();
  fireEvent.click(screen.getByText('Budget.pdf'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.files.files[0].task);
  onOpen.mockClear();

  expect(screen.getByText(surfaceLabels('it').homeMentionsHeading)).toBeTruthy();
  expect(screen.getByText('A different workspace entirely.')).toBeTruthy();
  fireEvent.click(screen.getByText('Task 8/9'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.mentions.mentions[1].card);
});

/**
 * ⚠️ TWO WORKSPACES, ONE NUMERIC id — and BOTH rows are pressed here, which is
 * the whole point. `find((one) => one.card.id === taskId)` answered with the
 * FIRST row whichever of the two was pressed, so the second one opened the
 * other workspace's task; the shared row hands its own `rowKey` back with the
 * press, and the container resolves that.
 */
it('opens each of two same-numbered rows from two workspaces, not the first of them twice', () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.home = baseHome();
  fixture.files = {
    files: [
      { id: 4, name: 'Gala budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5, { title: 'Gala’s own task 5' }) },
      { id: 4, name: 'Studio budget.pdf', sizeBytes: 2048, createdAt: '2026-09-19T10:00:00Z', task: baseCard(8, 5, { title: 'Studio’s own task 5' }) },
    ],
  };
  fixture.mentions = {
    mentions: [
      { card: baseCard(7, 6, { title: 'Gala’s own task 6' }), snippet: 'Mentioned in Gala.', commentedAt: '2026-09-20T10:00:00Z' },
      { card: baseCard(8, 6, { title: 'Studio’s own task 6' }), snippet: 'Mentioned in Studio.', commentedAt: '2026-09-19T10:00:00Z' },
    ],
  };
  const onOpen = vi.fn();
  render(<HomeScreen onOpen={onOpen} onOpenBoard={() => {}} onOpenSearch={() => {}} />);

  fireEvent.click(screen.getByText('Gala budget.pdf'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.files.files[0].task);
  onOpen.mockClear();
  fireEvent.click(screen.getByText('Studio budget.pdf'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.files.files[1].task);
  onOpen.mockClear();

  fireEvent.click(screen.getByText('Gala’s own task 6'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.mentions.mentions[0].card);
  onOpen.mockClear();
  fireEvent.click(screen.getByText('Studio’s own task 6'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.mentions.mentions[1].card);
});

/** `taskRowModel`'s own rule (`taskRowModel.ts:15`): a workspace qualifies a row only where the account has several. */
it('qualifies both cards’ rows by workspace where the account has several', () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.mentions = { mentions: [{ card: baseCard(8, 6), snippet: 'Mentioned in Studio.', commentedAt: '2026-09-19T10:00:00Z' }] };
  draw();

  // The files and mentions rows draw the workspace like a task row: the building glyph + name, never "◇ name".
  expect(screen.getByLabelText(`${mobileLabels('it').workspace}: Workspace 7`)).toBeTruthy();
  expect(screen.getByLabelText(`${mobileLabels('it').workspace}: Workspace 8`)).toBeTruthy();
  expect(screen.queryByText(/◇/)).toBeNull();
});

it('a task row draws the workspace as the app glyph and its name, spoken as the workspace', () => {
  fixture.home = dueToday([baseCard(7, 5, { title: 'Due today' })]);
  draw();

  expect(screen.getByLabelText(`${mobileLabels('it').workspace}: Workspace 7`)).toBeTruthy();
  expect(screen.queryByText('◇ Workspace 7')).toBeNull();
});

it('names no workspace at all where the account has only one', () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.manyWorkspaces = false;
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.mentions = { mentions: [{ card: baseCard(7, 6), snippet: 'Mentioned here.', commentedAt: '2026-09-19T10:00:00Z' }] };
  draw();

  expect(screen.getByText('Budget.pdf')).toBeTruthy();
  expect(screen.queryByText(/◇/)).toBeNull();
});

// ── what this device has actually read ────────────────────────────────────

it('leaves the files and approvals cards off the page until every workspace has been read', () => {
  fixture.pulled = false;
  fixture.home = baseHome();
  fixture.files = { files: [] };
  fixture.mentions = { mentions: [] };
  fixture.approvals = { approvals: [], mine: true };
  draw();

  expect(screen.queryByText(surfaceLabels('it').homeFilesHeading)).toBeNull();
  expect(screen.queryByText(surfaceLabels('it').homeFilesEmpty)).toBeNull();
  expect(screen.queryByText(surfaceLabels('it').homeApprovalsHeading)).toBeNull();
  expect(screen.queryByText(surfaceLabels('it').homeApprovalsEmpty)).toBeNull();
});

/** One workspace of two read is not "read" — and the mentions card is untouched by the same gate. */
it('draws both cards as soon as every workspace has been read, and says so honestly', () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.home = baseHome();
  fixture.files = { files: [] };
  fixture.mentions = { mentions: [] };
  fixture.approvals = { approvals: [], mine: true };
  draw();

  expect(screen.getByText(surfaceLabels('it').homeFilesEmpty)).toBeTruthy();
  expect(screen.getByText(surfaceLabels('it').homeApprovalsEmpty)).toBeTruthy();
});

it('a fresh install, with no saved layout yet, draws no Files card (Q1), and a saved row that names it does', () => {
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.mentions = { mentions: [] };
  const { unmount } = draw();

  expect(screen.queryByText('Budget.pdf')).toBeNull();
  expect(screen.queryByText(surfaceLabels('it').homeFilesHeading)).toBeNull();
  unmount();

  fixture.asked = [];
  fixture.homeCards = FILES_SHOWN;
  draw();
  expect(screen.getByText('Budget.pdf')).toBeTruthy();
});

it('draws a file and an approval as soon as there is one, read or not', () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.pulled = false;
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.mentions = { mentions: [] };
  fixture.approvals = { approvals: [baseCard(7, 5, { title: 'Sign the budget', type: 'approval' })], mine: true };
  draw();

  expect(screen.getByText('Budget.pdf')).toBeTruthy();
  expect(screen.getByText('Sign the budget')).toBeTruthy();
});

it('says what this device can see rather than that nobody has named the reader', () => {
  fixture.home = baseHome();
  fixture.files = { files: [] };
  fixture.mentions = { mentions: [] };
  draw();

  // An empty Mentions card steps aside into the "All quiet" line.
  expect(screen.getByTestId('home-quiet').textContent).toBe(`${homeLabels('it').quiet.lead} ${homeLabels('it').quiet.mentions}`);

  for (const locale of ['en', 'it', 'es']) {
    expect(surfaceLabels(locale).homeMentionsEmpty).toMatch(/device|dispositivo/i);
  }
});

it('leaves the mentions card off the page while the reader’s identity is not yet known, without hiding files', () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.home = baseHome();
  fixture.files = { files: [] };
  fixture.mentions = null;
  draw();
  expect(screen.getByText(surfaceLabels('it').homeFilesHeading)).toBeTruthy();
  expect(screen.getByText(surfaceLabels('it').homeFilesEmpty)).toBeTruthy();
  expect(screen.queryByText(surfaceLabels('it').homeMentionsHeading)).toBeNull();
});

it('iOS: a task row and an approval are each the native hold round the row, with no JS long press', () => {
  hold.native = true;
  hold.props = [];
  onTestFinished(() => { hold.native = false; });
  fixture.home = dueToday([baseCard(7, 5, { title: 'Due today' })]);
  fixture.approvals = { mine: true, approvals: [baseCard(8, 6, { title: 'Sign it', type: 'approval' })] };
  const onOpen = vi.fn();
  render(<HomeScreen onOpen={onOpen} onOpenBoard={() => {}} onOpenSearch={() => {}} />);

  expect(host.press['home-needs-you-press-7:5'].onLongPress).toBeUndefined();
  const cards = hold.props.map((one) => one.card);
  expect(cards).toContainEqual(fixture.home.today[0]);
  expect(cards).toContainEqual(fixture.approvals.approvals[0]);
  hold.props.find((one) => one.card === fixture.approvals.approvals[0]).onOpen();
  expect(onOpen).toHaveBeenCalledWith(fixture.approvals.approvals[0]);
});

// ── approvals (batch 2) ───────────────────────────────────────────────────

it('draws the approvals card and opens each of two same-numbered approvals, not the first twice', () => {
  fixture.home = baseHome();
  fixture.approvals = {
    mine: true,
    approvals: [
      baseCard(7, 5, { title: 'Gala’s own approval 5', type: 'approval' }),
      baseCard(8, 5, { title: 'Studio’s own approval 5', type: 'approval' }),
    ],
  };
  const onOpen = vi.fn();
  render(<HomeScreen onOpen={onOpen} onOpenBoard={() => {}} onOpenSearch={() => {}} />);

  expect(screen.getByText(surfaceLabels('it').homeApprovalsHeading)).toBeTruthy();

  fireEvent.click(screen.getByText('Gala’s own approval 5'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.approvals.approvals[0]);
  onOpen.mockClear();
  fireEvent.click(screen.getByText('Studio’s own approval 5'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.approvals.approvals[1]);
});

it('heads the list without claiming it is the reader’s own when the device has no identity', () => {
  fixture.home = baseHome();
  fixture.approvals = { approvals: [baseCard(7, 5, { title: 'Somebody’s approval', type: 'approval' })], mine: false };
  draw();

  expect(screen.getByText(surfaceLabels('it').homeApprovalsHeadingAny)).toBeTruthy();
  expect(screen.queryByText(surfaceLabels('it').homeApprovalsHeading)).toBeNull();
  expect(screen.getByText('Somebody’s approval')).toBeTruthy();

  for (const locale of ['en', 'it', 'es']) {
    expect(surfaceLabels(locale).homeApprovalsHeadingAny).not.toBe(surfaceLabels(locale).homeApprovalsHeading);
  }
});

it('says nothing is waiting, in the unowned words, once an identity-less device has read everything', () => {
  fixture.home = baseHome();
  fixture.approvals = { approvals: [], mine: false };
  draw();

  expect(screen.getByText(surfaceLabels('it').homeApprovalsEmptyAny)).toBeTruthy();
});

it('draws three approvals and offers the rest in the product’s own words', () => {
  fixture.home = baseHome();
  fixture.approvals = {
    mine: true,
    approvals: Array.from({ length: 6 }, (_, at) => baseCard(7, at + 1, { title: `Approval ${at + 1}`, type: 'approval' })),
  };
  draw();

  expect(screen.getByText('Approval 3')).toBeTruthy();
  expect(screen.queryByText('Approval 4')).toBeNull();

  fireEvent.click(screen.getByText(surfaceLabels('it').homeShowMore(3)));

  expect(screen.getByText('Approval 4')).toBeTruthy();
  expect(screen.getByText('Approval 6')).toBeTruthy();
  expect(screen.queryByText(surfaceLabels('it').homeShowMore(3))).toBeNull();
});

/** ⚠️ RETIRED. `home()`'s `waiting` has no assignee filter, so "Waiting on you" was false for anybody else's approval. */
it('draws no second, unfiltered waiting section beside the approvals card', () => {
  fixture.home = baseHome({ waiting: [baseCard(7, 9, { title: 'Somebody else’s approval', type: 'approval' })] });
  fixture.approvals = { approvals: [], mine: true };
  draw();

  expect(screen.queryByText(surfaceLabels('it').waitingHeading)).toBeNull();
  expect(screen.queryByText('Somebody else’s approval')).toBeNull();
});

// ── "Latest tasks" and "Spaces" (batch H) — the same `AssignedCardBody`/
// `SpaceCardBody` the desktop mounts, fed by `homeAssigned`/`homeCreated`/
// `homeSpaceCards`. ───────────────────────────────────────────────────────

function latestRow(tenantId: number, id: number, overrides: Record<string, unknown> = {}) {
  return { card: baseCard(tenantId, id, overrides), spaceName: 'Marketing', at: '2026-09-20T10:00:00Z' };
}

function spaceOverview(overrides: Record<string, unknown> = {}) {
  return {
    slot: 1, tenantId: 7, spaceId: 13, name: 'Marketing site',
    face: { kind: 'class' as const, class: 'fas fa-table-columns', emoji: null, url: null },
    open: 8, late: 2, soon: 3, doneWeek: 5, unassigned: 0,
    members: [{ id: 1, name: 'Alex', open: 5 }, { id: 2, name: 'Sam', open: 3 }],
    others: 0,
    ...overrides,
  };
}

it('draws "Latest tasks" on the assigned tab by default, and opens the right workspace’s task from either tab', () => {
  fixture.home = baseHome();
  fixture.latestAssigned = [latestRow(7, 5, { title: 'Sign the budget' })];
  fixture.latestAdded = [latestRow(7, 6, { title: 'Order the cake' })];
  fixture.latestMark = '{}';
  const onOpen = vi.fn();
  render(<HomeScreen onOpen={onOpen} onOpenBoard={() => {}} onOpenSearch={() => {}} />);

  expect(screen.getByText('Sign the budget')).toBeTruthy();
  expect(screen.queryByText('Order the cake')).toBeNull();
  fireEvent.click(screen.getByText('Sign the budget'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.latestAssigned[0].card);
  onOpen.mockClear();

  fireEvent.click(screen.getByRole('tab', { name: homeLabels('it').addedByYou }));
  expect(screen.getByText('Order the cake')).toBeTruthy();
  fireEvent.click(screen.getByText('Order the cake'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.latestAdded[0].card);
});

it('opens each of two same-numbered "Latest tasks" rows from two workspaces, not the first of them twice', () => {
  fixture.home = baseHome();
  fixture.latestAssigned = [
    latestRow(7, 5, { title: 'Gala’s own task 5' }),
    latestRow(8, 5, { title: 'Studio’s own task 5' }),
  ];
  fixture.latestAdded = [];
  fixture.latestMark = '{}';
  const onOpen = vi.fn();
  render(<HomeScreen onOpen={onOpen} onOpenBoard={() => {}} onOpenSearch={() => {}} />);

  fireEvent.click(screen.getByText('Studio’s own task 5'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(fixture.latestAssigned[1].card);
});

it('folds an empty "Latest tasks" into the "All quiet" line, once its own mark has landed', () => {
  fixture.home = baseHome();
  fixture.latestAssigned = [];
  fixture.latestAdded = [];
  fixture.latestMark = '{}';
  fixture.mentions = { mentions: [{ card: baseCard(7, 6), snippet: 'Mentioned here.', commentedAt: '2026-09-19T10:00:00Z' }] };
  const { container } = draw();

  expect(container.querySelector('[data-home-fold="assigned"]')).toBeNull();
  expect(screen.getByTestId('home-quiet').textContent).toBe(`${homeLabels('it').quiet.lead} ${homeLabels('it').quiet.assigned}`);
});

it('joins both empty cards in the quiet line in layout order, and says nothing for a card the reader hid', () => {
  fixture.home = baseHome();
  fixture.latestAssigned = [];
  fixture.latestAdded = [];
  fixture.latestMark = '{}';
  fixture.mentions = { mentions: [] };
  fixture.homeCards = { tenantId: 7, stacks: [['mentions', 'assigned']], stock: [] };
  draw();
  const words = homeLabels('it').quiet;

  expect(screen.getByTestId('home-quiet').textContent).toBe(`${words.lead} ${words.mentions}, ${words.assigned}`);

  cleanup();
  fixture.homeCards = { tenantId: 7, stacks: [['-mentions', 'assigned']], stock: [] };
  draw();
  expect(screen.getByTestId('home-quiet').textContent).toBe(`${words.lead} ${words.assigned}`);
});

it('draws no quiet line while a card has rows', () => {
  fixture.home = baseHome();
  fixture.latestAssigned = [latestRow(7, 5, { title: 'Sign the budget' })];
  fixture.latestAdded = [];
  fixture.latestMark = '{}';
  fixture.mentions = { mentions: [{ card: baseCard(7, 6), snippet: 'Mentioned here.', commentedAt: '2026-09-19T10:00:00Z' }] };
  draw();

  expect(screen.queryByTestId('home-quiet')).toBeNull();
});

it('leaves "Latest tasks" off the page until its own mark has landed, even with two empty lists', () => {
  fixture.home = baseHome();
  fixture.latestAssigned = [];
  fixture.latestAdded = [];
  fixture.latestMark = null;
  const { container } = draw();

  expect(container.querySelector('[data-home-fold="assigned"]')).toBeNull();
});

it('draws a filled "Spaces" card and opens its board on "See all"', () => {
  fixture.home = baseHome();
  fixture.spaceCards = [spaceOverview()];
  const onOpenBoard = vi.fn();
  render(<HomeScreen onOpen={() => {}} onOpenBoard={onOpenBoard} onOpenSearch={() => {}} />);

  // ⚠️ NOT `getByText('8')` — `open: 8` draws TWICE, once as the fold's own
  // badge count (`FoldCard`'s `chrome.count`) and once as this card's own
  // "open" figure, so a bare text query is ambiguous by design.
  expect(screen.getByText('Marketing site')).toBeTruthy();
  expect(screen.getAllByText('8').length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText('Alex')).toBeTruthy();

  fireEvent.click(screen.getByText(homeLabels('it').seeAll));
  expect(onOpenBoard).toHaveBeenCalledExactlyOnceWith({ tenantId: 7, spaceId: 13 });
});

it('draws a quiet "Spaces" card for a board with nothing open', () => {
  fixture.home = baseHome();
  fixture.spaceCards = [spaceOverview({ open: 0, late: 0, soon: 0 })];
  draw();

  expect(screen.getByText(homeLabels('it').space.quiet)).toBeTruthy();
  expect(screen.queryByText('Alex')).toBeNull();
});

it('draws no "Spaces" card for a slot this device holds no board for', () => {
  fixture.home = baseHome();
  fixture.spaceCards = [];
  const { container } = draw();

  expect(container.querySelector('[data-home-fold^="space"]')).toBeNull();
});

// ── "Latest tasks"' own remembered tab, the row menu, and the reader's own
// card layout (review round, batch H, findings 1/3/4) ─────────────────────

it('opens "Latest tasks" on the tab a previous session left it on, not always "Assigned to you"', () => {
  fixture.home = baseHome();
  fixture.latestAssigned = [latestRow(7, 5, { title: 'Sign the budget' })];
  fixture.latestAdded = [latestRow(7, 6, { title: 'Order the cake' })];
  fixture.latestMark = '{}';
  fixture.latestTab = 'added';
  draw();

  expect(screen.getByText('Order the cake')).toBeTruthy();
  expect(screen.queryByText('Sign the budget')).toBeNull();
});

it('remembers a tab picked on "Latest tasks" for the next mount', () => {
  fixture.home = baseHome();
  fixture.latestAssigned = [latestRow(7, 5, { title: 'Sign the budget' })];
  fixture.latestAdded = [latestRow(7, 6, { title: 'Order the cake' })];
  fixture.latestMark = '{}';
  draw();

  fireEvent.click(screen.getByRole('tab', { name: homeLabels('it').addedByYou }));

  expect(fixture.latestTabRemembered).toEqual(['added']);
});

it('opens the task menu from "Latest tasks"’ own ⋯', () => {
  fixture.home = baseHome();
  fixture.latestAssigned = [latestRow(7, 5, { title: 'Sign the budget' })];
  fixture.latestAdded = [];
  fixture.latestMark = '{}';
  draw();

  // `HomeEventRow`'s own ⋯ testID: `${containerTestID}-menu-${rowKey}`.
  fireEvent.click(screen.getByTestId('home-assigned-menu-7:5'));

  expect(host.acting.card).toEqual(fixture.latestAssigned[0].card);
});

/**
 * ⚠️ THE SAME REPORTED LIMITATION AS THE DESKTOP'S OWN `latestMenu()`/
 * `mentionMenu()` — `HomeEventRow`'s ⋯ hands back only the bare `taskId`,
 * never a `rowKey`, so two workspaces sharing a task number resolve to
 * whichever is drawn FIRST regardless of which ⋯ was actually pressed. Not a
 * regression this file introduces; pinned here so a future fix is measured
 * against a real assertion rather than "seems to work".
 */
it('resolves a same-numbered task across two workspaces to the first one drawn, a known limitation', () => {
  fixture.home = baseHome();
  fixture.latestAssigned = [
    latestRow(7, 5, { title: 'Gala’s own task 5' }),
    latestRow(8, 5, { title: 'Studio’s own task 5' }),
  ];
  fixture.latestAdded = [];
  fixture.latestMark = '{}';
  draw();

  fireEvent.click(screen.getByTestId('home-assigned-menu-8:5'));

  expect(host.acting.card).toEqual(fixture.latestAssigned[0].card);
});

it('opens the task menu from the mentions card’s own ⋯ — the same pre-existing gap "Latest tasks" had', () => {
  fixture.home = baseHome();
  fixture.mentions = { mentions: [{ card: baseCard(7, 6, { title: 'Task 7/6' }), snippet: 'Mentioned here.', commentedAt: '2026-09-19T10:00:00Z' }] };
  draw();

  fireEvent.click(screen.getByTestId('home-mentions-menu-7:6'));

  expect(host.acting.card).toEqual(fixture.mentions.mentions[0].card);
});

it('hides a card the reader hid from the web, and draws the rest in the reader’s own order', () => {
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.mentions = { mentions: [{ card: baseCard(7, 6), snippet: 'Mentioned here.', commentedAt: '2026-09-19T10:00:00Z' }] };
  fixture.approvals = { approvals: [baseCard(7, 9, { title: 'Sign the lease', type: 'approval' })], mine: true };
  // `-approvals` hides it; `files` before `mentions` reverses this screen's
  // own default order for the two.
  fixture.homeCards = { tenantId: 7, stacks: [['-approvals', 'files', 'mentions']], stock: [] };
  const { container } = draw();

  expect(screen.queryByText('Sign the lease')).toBeNull();
  const names = Array.from(container.querySelectorAll('[data-home-fold]')).map((one) => one.getAttribute('data-home-fold'));

  expect(names).toEqual(['files', 'mentions']);
});

it('drops a stored card name this screen has no body for, rather than stall the rest of the order', () => {
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.mentions = { mentions: [{ card: baseCard(7, 6), snippet: 'Mentioned here.', commentedAt: '2026-09-19T10:00:00Z' }] };
  // `today_plan`/`badges`/`blocked`/`notes` are the web/desktop's own cards;
  // this screen draws none of them and must not choke on their names.
  fixture.homeCards = { tenantId: 7, stacks: [['today_plan', 'badges'], ['blocked', 'files', 'notes', 'mentions']], stock: [] };
  const { container } = draw();

  const names = Array.from(container.querySelectorAll('[data-home-fold]')).map((one) => one.getAttribute('data-home-fold'));

  expect(names).toEqual(['files', 'mentions']);
});

// ── the card shell and its fold (files/mentions/approvals) ────────

it('draws every list on the page inside the web’s own card shell', () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.mentions = { mentions: [{ card: baseCard(7, 6), snippet: 'Mentioned here.', commentedAt: '2026-09-19T10:00:00Z' }] };
  fixture.approvals = { approvals: [], mine: true };
  const { container } = draw();

  const card = container.querySelector('[data-home-fold="files"]') as HTMLElement;

  expect(card).toBeTruthy();
  expect(card.getAttribute('data-card-name')).toBe(surfaceLabels('it').homeFilesHeading);
  expect(container.querySelector('[data-home-fold="mentions"]')).toBeTruthy();
  expect(container.querySelector('[data-home-fold="approvals"]')).toBeTruthy();
});

it('the search field opens Search, and the header no longer carries Focus', () => {
  fixture.home = baseHome();
  const onOpenSearch = vi.fn();
  const { getByTestId, queryByTestId } = render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={onOpenSearch} />);

  expect(getByTestId('home-search').getAttribute('aria-label')).toBe(strings.search);
  expect(getByTestId('home-search').textContent).toContain(strings.searchPlaceholder);
  fireEvent.click(getByTestId('home-search'));
  expect(onOpenSearch).toHaveBeenCalledOnce();
  expect(queryByTestId('home-open-focus')).toBeNull();
});

it('the search field sits above the date line, so pulling the list down reveals it under the title', () => {
  fixture.home = baseHome();
  const { getByTestId } = render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} />);
  const date = getByTestId('home-day-head-date');

  expect(date.textContent).toBe(datedDay('2026-09-21', '2026-09-21'));
  expect(getByTestId('home-search').compareDocumentPosition(date) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

/** The last header options Home set: what the navigator would draw at the right. */
const headerOptions = () => nav.setOptions.mock.calls.at(-1)![0] as {
  headerRight: () => React.ReactElement;
  unstable_headerRightItems: () => { label: string; accessibilityLabel: string; badge?: { value: number }; onPress: () => void }[];
};

it('the bell at the header right says how many are new, badges only above zero, and opens the Inbox', () => {
  fixture.home = baseHome();
  const onOpenInbox = vi.fn();
  render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} inboxCount={3} onOpenInbox={onOpenInbox} />);

  const [item] = headerOptions().unstable_headerRightItems();

  expect(item.accessibilityLabel).toBe(mobileLabels('it').inboxNew.replace(':n', '3'));
  expect(item.badge).toEqual({ value: 3 });
  item.onPress();
  expect(onOpenInbox).toHaveBeenCalledOnce();

  const android = render(headerOptions().headerRight());

  expect(android.getByTestId('home-open-inbox').getAttribute('aria-label')).toBe(item.accessibilityLabel);
  expect(android.getByTestId('home-inbox-badge').textContent).toBe('3');
  fireEvent.click(android.getByTestId('home-open-inbox'));
  expect(onOpenInbox).toHaveBeenCalledTimes(2);
});

it('the bell draws no badge and a plain "Inbox" at zero', () => {
  fixture.home = baseHome();
  render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} inboxCount={0} onOpenInbox={() => {}} />);

  const [item] = headerOptions().unstable_headerRightItems();
  const android = render(headerOptions().headerRight());

  expect(item.badge).toBeUndefined();
  expect(item.accessibilityLabel).toBe(strings.inbox);
  expect(android.queryByTestId('home-inbox-badge')).toBeNull();
});

it('iOS draws the door as Apple\'s search field: shared style, "Search"; Android keeps its own', async () => {
  const { Platform } = await import('react-native');
  const { appleSearch } = await import('../searchField');
  const was = Platform.OS;
  onTestFinished(() => { (Platform as any).OS = was; });
  fixture.home = baseHome();
  const mount = () => render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} />);

  (Platform as any).OS = 'ios';
  const drawn = mount();
  const ios = drawn.getByTestId('home-search');
  const flat = Object.assign({}, ...[host.press['home-search'].style].flat(3));
  // Collapsed at rest (opens on a pull past the resting offset, which jsdom cannot report: offsets there are never negative).
  expect(flat).toMatchObject({ borderRadius: 18, borderWidth: 0 });
  expect(drawn.getByTestId('home-search-reveal').style.opacity).toBe('0'); // jsdom drops the animated `height: 0`
  expect(host.press['home-search'].style).toContain(appleSearch.box);
  expect(ios.textContent).toBe(strings.search);
  cleanup();

  (Platform as any).OS = 'android';
  const android = mount().getByTestId('home-search');
  expect(android.textContent).toContain(strings.searchPlaceholder);
  expect(Object.assign({}, ...[host.press['home-search'].style].flat(3)).height).not.toBe(0); // Android keeps it drawn
  expect(host.press['home-search'].style).not.toContain(appleSearch.box);
});

// ── the day sheet (dev-docs/2026-10-15-home-day-sheet.md, P4) ─────────────

const lateTask = baseCard(7, 1, { title: 'Late task', dueDate: '2026-09-19', late: true });
const todayTask = baseCard(7, 2, { title: 'Today task', dueDate: '2026-09-21' });
const soonTask = baseCard(7, 3, { title: 'Soon task', dueDate: '2026-09-24' });
const today = homeLabels('it');

/** Seven days after the 21st: `first` on the 24th, the rest empty. */
const week = (first: any = soonTask, count = 1) => [22, 23, 24, 25, 26, 27, 28].map((day) => (
  day === 24 ? { day: `2026-09-${day}`, count, first } : { day: `2026-09-${day}`, count: 0, first: null }
));

/** One late task of the reader's, one due today, one coming up. */
function withDaySheet(overrides: Record<string, unknown> = {}) {
  fixture.home = baseHome({
    late: { cards: [lateTask], count: 1, oldestLabel: null, options: [{ key: 'today', day: '2026-09-21', count: 1, lastLands: null, lastLandsLabel: null }], stale: [], staleCount: 0, mineCount: 1, mineOldestLabel: '19 set' },
    today: [todayTask],
    needsYou: { cards: [todayTask, lateTask], count: 2, seeAll: false },
    dueSoon: { cards: [soonTask], count: 1 },
    comingUp: week(),
    ...overrides,
  });
}

const openLateBar = () => fireEvent.click(screen.getByTestId('home-late-toggle'));

it('heads the page with the date and a sentence over the reader’s own counts', () => {
  withDaySheet();
  draw();

  expect(screen.getByTestId('home-day-head-date').textContent).toBe(datedDay('2026-09-21', '2026-09-21'));
  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(today.headline(1, 1));
  expect(screen.getByTestId('home-day-head-headline').textContent).not.toContain('—');
});

it('says "Clear for today" and a panel of its own only when the reader has nothing late and nothing due', () => {
  fixture.home = baseHome();
  draw();

  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(today.clearToday);
  expect(screen.getByTestId('home-clear').textContent).toBe(today.nothingDue);
  // The sentence and the panel say different things, never the same words twice.
  expect(today.nothingDue).not.toBe(today.clearToday);
  expect(screen.queryByTestId('home-late-toggle')).toBeNull();
});

it('does not call it clear while something is due, and says only the count that is due', () => {
  withDaySheet({ late: { cards: [], count: 0, oldestLabel: null, options: [], stale: [], staleCount: 0, mineCount: 0, mineOldestLabel: null }, needsYou: { cards: [todayTask], count: 1, seeAll: false } });
  draw();

  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(today.headline(0, 1));
  expect(screen.queryByTestId('home-clear')).toBeNull();
  expect(screen.queryByTestId('home-late-toggle')).toBeNull();
});

it('names a teammate’s late task nowhere in the headline or the bar’s title', () => {
  // Core's `late` is everything the reader can EDIT: five tasks, one of them theirs.
  withDaySheet({ late: { cards: [lateTask, baseCard(7, 8), baseCard(7, 9), baseCard(7, 10), baseCard(7, 11)], count: 5, oldestLabel: '1 set', options: [], stale: [], staleCount: 0, mineCount: 1, mineOldestLabel: '19 set' } });
  draw();

  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(today.headline(1, 1));
  expect(screen.getByTestId('home-late').textContent).toContain(today.lateTitle(1));
  expect(screen.getByTestId('home-late').textContent).not.toContain(today.lateTitle(5));
  expect(screen.getByTestId('home-late').textContent).toContain(today.lateOldest('19 set'));
});

it('draws no late bar when the only late task is a teammate’s, and keeps the door that moves it', () => {
  withDaySheet({ late: { cards: [baseCard(7, 8)], count: 1, oldestLabel: '1 set', options: fourOptions, stale: [], staleCount: 0, mineCount: 0, mineOldestLabel: null }, needsYou: { cards: [todayTask], count: 1, seeAll: false } });
  draw();

  expect(screen.queryByTestId('home-late')).toBeNull();
  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(today.headline(0, 1));
  // The sheet moves core's EDITABLE set, so the reader still reaches it: a slim row, not the bar (whose title counts only their own).
  expect(screen.getByTestId('home-late-open').textContent).toContain(lateLine(1));
  fireEvent.click(screen.getByTestId('home-late-open'));
  expect(host.choice.title).toBe(lateLine(1));
  expect(host.choice.choices.map((one: any) => one.value)).toEqual(['today', 'tomorrow', 'monday', 'next-week']);
});

it('draws no Reschedule door at all when nothing is late for anybody', () => {
  withDaySheet({ late: { cards: [], count: 0, oldestLabel: null, options: [], stale: [], staleCount: 0, mineCount: 0, mineOldestLabel: null }, needsYou: { cards: [todayTask], count: 1, seeAll: false } });
  draw();

  expect(screen.queryByTestId('home-late-open')).toBeNull();
});

it('draws a blocked task due today in the Today group, counted in the headline', () => {
  const blocked = baseCard(7, 5, { title: 'Blocked today', dueDate: '2026-09-21', blockedCount: 1, blockedTooltip: 'Waiting on another task' });
  withDaySheet({ late: { cards: [], count: 0, oldestLabel: null, options: [], stale: [], staleCount: 0, mineCount: 0, mineOldestLabel: null }, needsYou: { cards: [], count: 1, seeAll: false }, today: [blocked] });
  draw();

  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(today.headline(0, 1));
  expect(screen.queryByTestId('home-clear')).toBeNull();
  expect(screen.getByTestId('home-needs-you-today').textContent).toBe(today.today);
  expect(screen.getByText('Blocked today')).toBeTruthy();
  expect(screen.getByTestId('home-needs-you-press-7:5')).toBeTruthy();
});

it('draws an unassigned personal-board task due today in the Today group, counted in the headline', () => {
  const loose = baseCard(7, 6, { title: 'Nobody’s yet', dueDate: '2026-09-21', assignedTo: null });
  withDaySheet({ late: { cards: [], count: 0, oldestLabel: null, options: [], stale: [], staleCount: 0, mineCount: 0, mineOldestLabel: null }, needsYou: { cards: [], count: 0, seeAll: false }, today: [loose] });
  draw();

  expect(screen.getByText('Nobody’s yet')).toBeTruthy();
  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(today.headline(0, 1));
  expect(screen.queryByTestId('home-clear')).toBeNull();
});

it('draws as many Today rows as the headline counts, and the clear panel only when today and late are both empty', () => {
  const rows = [1, 2, 3].map((id) => baseCard(7, 20 + id, { title: `Row ${id}`, dueDate: '2026-09-21' }));
  withDaySheet({ late: { cards: [], count: 0, oldestLabel: null, options: [], stale: [], staleCount: 0, mineCount: 0, mineOldestLabel: null }, needsYou: { cards: [], count: 0, seeAll: false }, today: rows });
  const { container } = draw();

  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(today.headline(0, 3));
  expect(container.querySelectorAll('[data-testid^="home-needs-you-press-"]').length).toBe(3);
  expect(screen.queryByTestId('home-clear')).toBeNull();
  cleanup();

  // Nothing today, but a late task of the reader's: still not clear.
  withDaySheet({ today: [], needsYou: { cards: [lateTask], count: 1, seeAll: false } });
  draw();
  expect(screen.queryByTestId('home-clear')).toBeNull();
  cleanup();

  // Neither: clear.
  fixture.home = baseHome();
  draw();
  expect(screen.getByTestId('home-clear')).toBeTruthy();
});

it('counts a pinned task due today in the headline and the link, and draws it in the band only', () => {
  const pin = baseCard(7, 1, { title: 'Pinned today', dueDate: '2026-09-21' });
  const other = baseCard(7, 2, { title: 'Other today', dueDate: '2026-09-21' });
  fixture.home = baseHome({ today: [pin, other], needsYou: { cards: [pin, other], count: 2, seeAll: false } });
  fixture.pinned = [pin];
  render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onSeeAllDue={() => {}} />);

  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(today.headline(0, 2));
  expect(screen.getByTestId('home-pinned-press-7:1')).toBeTruthy();
  expect(screen.queryByTestId('home-needs-you-press-7:1')).toBeNull();
  expect(screen.getByTestId('home-needs-you-press-7:2')).toBeTruthy();
  // Both are on screen (band + group), so the link has nothing to say but "See all".
  expect(screen.getByTestId('home-needs-head-link').textContent).toBe(today.seeAll);
});

it('says "See all" and not "Showing x of y" when nothing is late and every row is drawn', () => {
  withDaySheet({ late: { cards: [], count: 0, oldestLabel: null, options: [], stale: [], staleCount: 0, mineCount: 0, mineOldestLabel: null }, needsYou: { cards: [], count: 0, seeAll: false } });
  render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onSeeAllDue={() => {}} />);

  // No bar, so no shut late fold to hide rows behind, and every today row is drawn: nothing is left to count.
  expect(screen.getByTestId('home-needs-head-link').textContent).toBe(today.seeAll);
});

it('lists today’s rows under Needs you, and keeps the late rows out of sight until the bar is shown', () => {
  withDaySheet();
  draw();

  expect(screen.getByTestId('home-needs-head').textContent).toContain(today.needsYou);
  expect(screen.getByTestId('home-needs-you-today').textContent).toBe(today.today);
  expect(screen.getByText('Today task')).toBeTruthy();
  expect(screen.queryByText('Late task')).toBeNull();
  expect(screen.getByTestId('home-late-toggle').getAttribute('aria-expanded')).toBe('false');

  openLateBar();
  expect(screen.getByText('Late task')).toBeTruthy();
  expect(screen.getByTestId('home-late-toggle').getAttribute('aria-expanded')).toBe('true');
  // Late rows are a task list like any other: the same press testID family.
  expect(screen.getByTestId('home-needs-you-press-7:1')).toBeTruthy();
});

it('remembers Show and Hide in the same row the cards use, and reads only an explicit true as open', async () => {
  withDaySheet();
  draw();

  openLateBar();
  expect(fixture.remembered).toEqual([['late', true]]);
  openLateBar();
  expect(screen.queryByText('Late task')).toBeNull();
  expect(fixture.remembered).toEqual([['late', true], ['late', false]]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  cleanup();

  // Absent is shut (never `?? true`), `false` is shut, `true` is shown.
  for (const [folds, shown] of [[{}, false], [{ late: false }, false], [{ late: true }, true]] as const) {
    forgetHomeFolds();
    fixture.folds = folds as any;
    withDaySheet();
    draw();
    expect(screen.queryByText('Late task') !== null).toBe(shown);
    cleanup();
  }
});

it('draws a stored Show on the first frame of a later mount, before the read lands', async () => {
  withDaySheet();
  fixture.folds = {};
  draw();
  openLateBar();
  await new Promise((resolve) => setTimeout(resolve, 0));
  cleanup();
  fixture.folds = null;
  withDaySheet();
  draw();

  expect(screen.getByText('Late task')).toBeTruthy();
});

it('shows the oldest late date beside the bar’s buttons, and Review and Reschedule only where there is something to open', () => {
  withDaySheet();
  draw();

  expect(screen.getByTestId('home-late-shift').textContent).toBe(today.shiftOverdue);
  expect(screen.queryByTestId('home-late-review')).toBeNull();
});

it('the bell’s page has no lens pills and no sideways swipe any more', () => {
  withDaySheet();
  draw();

  for (const key of ['needsYou', 'today', 'soon']) expect(screen.queryByTestId(`home-lens-${key}`)).toBeNull();
  expect(screen.queryByTestId('home-lens-body')).toBeNull();
});

it('draws today’s phone events above Needs you, opens one on a press, and counts tasks only', () => {
  withDaySheet();
  phoneCal.events = [
    { day: '2026-09-21', key: 'c1:e1:1', chip: { taskId: null, eventId: 'c1:e1:1', blockId: null, title: 'Dentist', due: '2026-09-21', start: null, time: '09:00', minutes: 30, kind: 'ics', done: false, priority: '', color: '#336699', canEdit: false, repeats: false, rank: '', fields: [], labels: [], assignee: null, context: 'Work', eventHidden: false } },
  ];
  const onOpen = vi.fn();
  render(<HomeScreen onOpen={onOpen} onOpenBoard={() => {}} onOpenSearch={() => {}} />);

  const events = screen.getByTestId('home-phone-events');

  expect(events.textContent).toContain('Dentist');
  expect(events.compareDocumentPosition(screen.getByText('Today task')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // One task due and one late, and one event: the headline stays the tasks'.
  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(today.headline(1, 1));
  expect(phoneCal.asked[0]).toEqual(['2026-09-21', true]);

  fireEvent.click(screen.getByTestId('home-phone-event-c1:e1:1'));
  expect(phoneCal.open).toHaveBeenCalledExactlyOnceWith('c1:e1:1');
  expect(onOpen).not.toHaveBeenCalled();
});

it('draws today’s timed tasks beside the phone’s events, by clock, and opens a task on a press', () => {
  const timed = baseCard(7, 4, { title: 'Standup', dueDate: '2026-09-21', dueTime: '08:30:00' });
  withDaySheet({ today: [todayTask, timed] });
  phoneCal.events = [
    { day: '2026-09-21', key: 'c1:e1:1', chip: { taskId: null, eventId: 'c1:e1:1', blockId: null, title: 'Dentist', due: '2026-09-21', start: null, time: '09:00', minutes: 30, kind: 'ics', done: false, priority: '', color: '#336699', canEdit: false, repeats: false, rank: '', fields: [], labels: [], assignee: null, context: 'Work', eventHidden: false } },
  ];
  const onOpen = vi.fn();
  render(<HomeScreen onOpen={onOpen} onOpenBoard={() => {}} onOpenSearch={() => {}} />);

  const rows = screen.getByTestId('home-phone-events');
  const task = screen.getByTestId('home-today-task-7-4');

  // The 08:30 task before the 09:00 event; the untimed one stays in Needs you only.
  expect(rows.contains(task)).toBe(true);
  expect(task.compareDocumentPosition(screen.getByTestId('home-phone-event-c1:e1:1')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(rows.textContent).not.toContain('Today task');
  // The event wears the calendar mark that tells it from a task; the task wears none.
  expect(screen.getByTestId('home-phone-event-c1:e1:1-kind')).toBeTruthy();
  expect(screen.queryByTestId('home-today-task-7-4-kind')).toBeNull();

  fireEvent.click(task);
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(timed);
});

it('draws today’s timed tasks with no phone events at all', () => {
  withDaySheet({ today: [baseCard(7, 4, { title: 'Standup', dueDate: '2026-09-21', dueTime: '08:30:00' })] });
  draw();

  expect(screen.getByTestId('home-phone-events').textContent).toContain('Standup');
});

it('draws no phone events box when there are none today', () => {
  withDaySheet();
  draw();

  expect(screen.queryByTestId('home-phone-events')).toBeNull();
});

it('opens My tasks grouped by due, done hidden, from “See all” — and draws nothing without that wiring', () => {
  withDaySheet({ needsYou: { cards: [todayTask], count: 8, seeAll: true } });
  const { rerender } = draw();

  // No `onSeeAllDue` supplied: the control does not draw at all.
  expect(screen.queryByTestId('home-needs-head-link')).toBeNull();

  const onSeeAllDue = vi.fn();
  rerender(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onSeeAllDue={onSeeAllDue} />);
  fireEvent.click(screen.getByTestId('home-needs-head-link'));
  expect(onSeeAllDue).toHaveBeenCalledOnce();
});

it('says “See all” while the late bar is shut and “Showing x of y” once its rows are drawn', () => {
  // Nine late tasks are the reader's; the card list holds one of them (the cap), so 2 of 10 are drawn.
  withDaySheet({ late: { cards: [lateTask], count: 9, oldestLabel: null, options: [], stale: [], staleCount: 0, mineCount: 9, mineOldestLabel: '19 set' }, needsYou: { cards: [todayTask, lateTask], count: 10, seeAll: true } });
  render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onSeeAllDue={() => {}} />);

  expect(screen.getByTestId('home-needs-head-link').textContent).toBe(today.seeAll);
  openLateBar();
  expect(screen.getByTestId('home-needs-head-link').textContent).toBe(today.showingOf(2, 10));
});

it('says “See all” when nothing is capped, and not at all when nothing is due', () => {
  withDaySheet();
  const { rerender } = render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onSeeAllDue={() => {}} />);

  expect(screen.getByTestId('home-needs-head-link').textContent).toBe(today.seeAll);
  fixture.asked = [];
  fixture.home = baseHome();
  rerender(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onSeeAllDue={() => {}} />);
  expect(screen.queryByTestId('home-needs-head-link')).toBeNull();
});

it('offers “Plan my day” beside the date, and opens it', () => {
  withDaySheet();
  const onOpenPlan = vi.fn();
  const { rerender } = draw();

  expect(screen.queryByTestId('home-open-plan')).toBeNull();

  rerender(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onOpenPlan={onOpenPlan} />);
  expect(screen.getByTestId('home-open-plan').textContent).toBe(today.planMyDay);
  fireEvent.click(screen.getByTestId('home-open-plan'));
  expect(onOpenPlan).toHaveBeenCalledOnce();
});

it('offers “Today’s note” under the plan row, and opens the note for the reader’s day', () => {
  withDaySheet();
  const onOpenJournal = vi.fn();
  const { rerender } = draw();

  expect(screen.queryByTestId('home-open-journal')).toBeNull();

  rerender(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onOpenPlan={() => {}} onOpenJournal={onOpenJournal} />);
  const row = screen.getByTestId('home-open-journal');
  expect(row.textContent).toBe(journalStrings.it.journal_today);
  // After "Plan my day", in the same panel.
  expect(screen.getByTestId('home-open-plan').nextElementSibling).toBe(row);
  fireEvent.click(row);
  expect(onOpenJournal).toHaveBeenCalledExactlyOnceWith('2026-09-21');
});

// ── Coming up ──────────────────────────────────────────────────────

it('Coming up draws a cell for each day that has something, not the empty ones, and a cell opens its day', () => {
  withDaySheet();
  const onOpenDay = vi.fn();
  render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onOpenDay={onOpenDay} />);

  expect(screen.getByTestId('home-coming-up-head').textContent).toContain(today.comingUp);
  expect(screen.getByTestId('home-coming-up-day-2026-09-24').textContent).toContain('Soon task');
  expect(screen.getByTestId('home-coming-up-day-2026-09-24').textContent).toContain('24');
  expect(screen.queryByTestId('home-coming-up-day-2026-09-22')).toBeNull();

  fireEvent.click(screen.getByTestId('home-coming-up-day-2026-09-24'));
  expect(onOpenDay).toHaveBeenCalledExactlyOnceWith('2026-09-24');
});

it('Coming up says how many more a day holds', () => {
  withDaySheet({ comingUp: week(soonTask, 3) });
  draw();

  expect(screen.getByTestId('home-coming-up-day-2026-09-24').textContent).toContain(today.dayMore(2));
});

it('Coming up’s Week view opens the calendar', () => {
  withDaySheet();
  const onOpenWeek = vi.fn();
  render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onOpenWeek={onOpenWeek} />);

  // The phone has no week layout: the door opens the calendar and says so.
  expect(screen.getByTestId('home-coming-up-head-link').textContent).toBe(strings.calendar);
  fireEvent.click(screen.getByTestId('home-coming-up-head-link'));
  expect(onOpenWeek).toHaveBeenCalledOnce();
});

it('Pull one moves the soonest Coming-up task to today, and the toast’s Undo sends back its day and time', async () => {
  fixture.home = baseHome({ comingUp: week() });
  draw();

  expect(screen.getByTestId('home-clear')).toBeTruthy();
  fireEvent.click(screen.getByTestId('home-pull-one'));
  await waitFor(() => expect(scheduleTask).toHaveBeenCalledWith(DB, 7, 3, { due_date: '2026-09-21' }));
  await waitFor(() => expect(extra.say).toHaveBeenCalledOnce());
  const news = extra.say.mock.calls[0][0];

  expect(news).toMatchObject({ tenantId: 7, id: 3, note: mobileLabels('it').dueChanged });
  news.action.run();
  await waitFor(() => expect(scheduleTask).toHaveBeenLastCalledWith(DB, 7, 3, { due_date: '2026-09-24', due_time: null }));
});

it('draws no Pull one while something is due, or when the week holds nothing', () => {
  withDaySheet();
  draw();
  expect(screen.queryByTestId('home-pull-one')).toBeNull();
  cleanup();

  fixture.home = baseHome();
  draw();
  expect(screen.getByTestId('home-clear')).toBeTruthy();
  expect(screen.queryByTestId('home-pull-one')).toBeNull();
});

it('Coming up keeps the Next-7-days rows behind a Show, shut until opened and remembered', () => {
  withDaySheet();
  draw();

  expect(screen.queryByTestId('home-soon-press-7:3')).toBeNull();
  expect(screen.getByTestId('home-coming-up-toggle').getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(screen.getByTestId('home-coming-up-toggle'));
  expect(screen.getByTestId('home-soon-press-7:3')).toBeTruthy();
  expect(fixture.remembered).toEqual([['soon', true]]);
});

it('Coming up shows its rows on a stored Show, and not on an absent or false one', () => {
  for (const [folds, shown] of [[{}, false], [{ soon: false }, false], [{ soon: true }, true]] as const) {
    forgetHomeFolds();
    fixture.folds = folds as any;
    withDaySheet();
    draw();
    expect(screen.queryByTestId('home-soon-press-7:3') !== null).toBe(shown);
    cleanup();
  }
});

it('Coming up leaves a pinned task out of its rows, and says so in the cells all the same', () => {
  withDaySheet();
  fixture.pinned = [soonTask];
  draw();

  expect(screen.getByTestId('home-coming-up-day-2026-09-24').textContent).toContain('Soon task');
  expect(screen.queryByTestId('home-coming-up-toggle')).toBeNull();
});

it('Coming up says so in the old words when the week is empty, and keeps its link', () => {
  fixture.home = baseHome();
  const onOpenWeek = vi.fn();
  render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onOpenWeek={onOpenWeek} />);

  expect(screen.getByTestId('home-coming-none').textContent).toBe(strings.homeNoneSoon);
  fireEvent.click(screen.getByTestId('home-coming-up-link'));
  expect(onOpenWeek).toHaveBeenCalledOnce();
});

const fourOptions = [
  { key: 'today', day: '2026-09-21', count: 1, lastLands: '2026-09-21', lastLandsLabel: 'Mon 21 Sep' },
  { key: 'tomorrow', day: '2026-09-22', count: 3, lastLands: '2026-09-24', lastLandsLabel: 'Thu 24 Sep' },
  { key: 'monday', day: '2026-09-28', count: 3, lastLands: '2026-09-30', lastLandsLabel: 'Wed 30 Sep' },
  { key: 'next-week', day: '2026-10-05', count: 3, lastLands: '2026-10-07', lastLandsLabel: 'Wed 7 Oct' },
];

// The late banner is one line; a press opens the four choices in a sheet, and
// choosing one slides the run to THAT option's day.
it('opens the four shift choices from the late bar, and reschedules to the one chosen', async () => {
  withDaySheet({ late: { cards: [lateTask], count: 1, oldestLabel: '19 Sep', options: fourOptions, stale: [], staleCount: 0, mineCount: 1, mineOldestLabel: '19 Sep' } });
  draw();

  fireEvent.click(screen.getByTestId('home-late-shift'));
  expect(host.choice.choices.map((one: any) => one.value)).toEqual(['today', 'tomorrow', 'monday', 'next-week']);
  // Real lang words, and each option's own moves and last day.
  expect(host.choice.choices.map((one: any) => one.label)).toEqual(['Oggi', 'Domani', 'Lunedì', 'Settimana successiva']);
  expect(host.choice.choices[1].detail).toBe('3 attività spostate · fino al Thu 24 Sep');

  host.choice.onChoose('tomorrow');
  const { rescheduleLate } = await import('@piju/core/actions/write');

  expect(rescheduleLate).toHaveBeenCalledOnce();
  expect((rescheduleLate as any).mock.calls[0][2]).toBe('2026-09-22');
  await waitFor(() => expect(host.touch).toHaveBeenCalledOnce());
});

it('draws no reschedule control once nothing is late', () => {
  withDaySheet({ late: { count: 0, oldestLabel: null, options: [], stale: [], staleCount: 0, mineCount: 0, mineOldestLabel: null }, needsYou: { cards: [todayTask], count: 1, seeAll: false } });
  draw();

  expect(screen.queryByTestId('home-late-shift')).toBeNull();
});

it('says nothing is due in the next week when Coming up has nothing in it', () => {
  fixture.home = baseHome();
  draw();

  expect(screen.getByText(strings.homeNoneSoon)).toBeTruthy();
});

/** Blocked work is excluded from the lists — `home.ts`'s own rule — but the reschedule count is the uncapped, unfiltered backlog. */
it('excludes a blocked task from the late rows while the reschedule count still carries it', () => {
  withDaySheet({
    late: { cards: [lateTask, baseCard(7, 4, { title: 'Blocker’s own blocked task', dueDate: '2026-09-18' })], count: 2, oldestLabel: '18 Sep', options: [{ key: 'today', day: '2026-09-21', count: 2, lastLands: null, lastLandsLabel: null }], stale: [], staleCount: 0, mineCount: 2, mineOldestLabel: '18 Sep' },
    needsYou: { cards: [todayTask, lateTask], count: 3, seeAll: false },
  });
  draw();
  openLateBar();

  expect(screen.getByText('Late task')).toBeTruthy();
  expect(screen.queryByText('Blocker’s own blocked task')).toBeNull();
  expect(screen.getByTestId('home-late-shift')).toBeTruthy();
});

/**
 * ⚠️ THE SAME GESTURES AS MY TASKS, ON A LENS ROW: a tap on the tick
 * completes or reopens, a right swipe does the same, a left swipe opens When,
 * and a long press anchors the task menu at the finger — never a completion
 * swipe or tick on a milestone. Checked once, on the Today rows, the same
 * `rowsOf()` every list shares.
 */
it('completes an open task from its tick and reopens a done one, but offers no tick to a milestone', async () => {
  fixture.home = dueToday([baseCard(7, 5, { title: 'Due today' }), baseCard(7, 6, { title: 'Launch', type: 'milestone' })]);
  draw();

  fireEvent.click(screen.getByRole('button', { name: `${taskRowLabels('it').complete}: Due today` }));
  expect(completeTask).toHaveBeenCalledExactlyOnceWith(DB, 7, 5);
  await waitFor(() => expect(host.touch).toHaveBeenCalledOnce());
  expect(screen.queryByRole('button', { name: new RegExp(`: Launch$`) })).toBeNull();
});

it('wraps each row in the swipe control — When to the right, Priority and the home board\'s Move to the left', async () => {
  fixture.home = dueToday([baseCard(7, 5, { title: 'Due today', done: true })]);
  fixture.sections = [{ id: 4, name: 'Doing' }];
  draw();

  // O21: completion is the tick's alone.
  expect(host.swipe.onRight).toBeUndefined();
  expect(host.swipe.leading.map((one: any) => one.key)).toEqual(['when']);
  expect(host.swipe.trailing.map((one: any) => one.key)).toEqual(['priority', 'move']);
  expect(fixture.calls.sections).toEqual([DB, 7, fixture.home.today[0].spaceId]);

  act(() => host.swipe.trailing[1].onPress());
  await act(async () => { await host.choice.onChoose(4); });
  expect(moveTask).toHaveBeenCalledExactlyOnceWith(DB, 7, 5, { sectionId: 4, at: 'end' });

  act(() => host.swipe.trailing[0].onPress());
  await act(async () => { await host.choice.onChoose('high'); });
  expect(editTask).toHaveBeenCalledExactlyOnceWith(DB, 7, 5, { priority: 'high' });
});

it('gives a milestone row all three, and no Move where its board has no section', () => {
  fixture.home = dueToday([baseCard(7, 5, { title: 'Launch', type: 'milestone' })]);
  draw();

  expect(host.swipe.trailing.map((one: any) => one.key)).toEqual(['priority']);
  act(() => host.swipe.leading[0].onPress());
  expect(host.when).toBeTruthy();
});

it('re-times a task from the When sheet its right swipe opens, and offers the three as actions', async () => {
  fixture.home = dueToday([baseCard(7, 5, { title: 'Due today' })]);
  draw();

  const press = host.press['home-needs-you-press-7:5'];
  expect(press.accessibilityActions.map((one: any) => one.name)).toEqual(['activate', 'when', 'priority']);
  act(() => press.onAccessibilityAction({ nativeEvent: { actionName: 'when' } }));
  const schedule = { due_date: '2026-09-25', due_time: null, duration_minutes: null };

  await act(async () => { await host.when.onSet(schedule); });
  expect(scheduleTask).toHaveBeenCalledExactlyOnceWith(DB, 7, 5, schedule);
});

it('opens the task menu anchored at the finger on a row’s long press, and at the corner with none', () => {
  fixture.home = dueToday([baseCard(7, 5, { title: 'Due today' })]);
  draw();

  act(() => host.press['home-needs-you-press-7:5'].onLongPress({ nativeEvent: { pageX: 40, pageY: 300 } }));
  expect(host.acting.card).toEqual(fixture.home.needsYou.cards[0]);
  expect(host.acting.at).toEqual({ x: 40, y: 300 });

  act(() => host.press['home-needs-you-press-7:5'].onLongPress());
  expect(host.acting.at).toEqual({ x: 0, y: 0 });
});

// ── the card shell's fold (files/mentions/approvals only now) ─────

it('draws no hide control on a client with no customise mode', () => {
  fixture.home = baseHome();
  fixture.files = { files: [] };
  fixture.mentions = { mentions: [] };
  const { container } = draw();

  expect(container.querySelector('[data-card-hide]')).toBeNull();
});

it('folds a card shut on a press and writes the choice down for the next launch', () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.mentions = { mentions: [] };
  draw();

  expect(screen.getByText('Budget.pdf')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: surfaceLabels('it').homeFilesHeading }));

  expect(screen.queryByText('Budget.pdf')).toBeNull();
  expect(fixture.remembered).toEqual([['files', false]]);
});

/** ⚠️ A CARD SHUT LAST WEEK IS STILL SHUT — the stored row, read back on mount. */
it('opens a card that the stored fold says is shut, and only that one', () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.mentions = { mentions: [{ card: baseCard(7, 6, { title: 'Task 7/6' }), snippet: 'Mentioned here.', commentedAt: '2026-09-19T10:00:00Z' }] };
  fixture.folds = { files: false };
  draw();

  expect(screen.queryByText('Budget.pdf')).toBeNull();
  expect(screen.getByText(surfaceLabels('it').homeFilesHeading)).toBeTruthy();
  expect(screen.getByText('Mentioned here.')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: surfaceLabels('it').homeFilesHeading }));
  expect(screen.getByText('Budget.pdf')).toBeTruthy();
  expect(fixture.remembered).toEqual([['files', true]]);
});

/**
 * ⚠️ NO FLASH ON THE WAY BACK TO HOME. `useView` answers `null` on the first
 * render of every mount, so a fold read only through it drew every card OPEN
 * and collapsed the shut ones a frame later — again on every navigation back,
 * because the screen kept the answer in its own state. The process holds it
 * now, which is what `readFolded()` in a `useState` initialiser gives the web.
 */
it('draws a shut card shut on the first frame of a later mount, before the read lands', async () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.folds = { files: false };
  draw();
  expect(screen.queryByText('Budget.pdf')).toBeNull();

  // The store's answer has landed in this process; leaving Home and coming
  // back is a fresh mount whose own read has not.
  await new Promise((resolve) => setTimeout(resolve, 0));
  cleanup();
  fixture.folds = null;
  draw();

  expect(screen.queryByText('Budget.pdf')).toBeNull();
  expect(screen.getByText(surfaceLabels('it').homeFilesHeading)).toBeTruthy();
});

/** A card folded shut on this visit is still shut on the next one, before anything is re-read. */
it('keeps a fold made on one mount across the next one', async () => {
  fixture.homeCards = FILES_SHOWN;
  fixture.home = baseHome();
  fixture.files = { files: [{ id: 4, name: 'Budget.pdf', sizeBytes: 2048, createdAt: '2026-09-20T10:00:00Z', task: baseCard(7, 5) }] };
  fixture.folds = {};
  draw();
  fireEvent.click(screen.getByRole('button', { name: surfaceLabels('it').homeFilesHeading }));
  expect(screen.queryByText('Budget.pdf')).toBeNull();

  await new Promise((resolve) => setTimeout(resolve, 0));
  cleanup();
  fixture.folds = null;
  draw();

  expect(screen.queryByText('Budget.pdf')).toBeNull();
});

// ── P2: quieter rows ────────────────────────────────────────────────────────

const ada = { id: 3, name: 'Ada Lovelace', initials: 'AL' };
const bob = { id: 4, name: 'Bob Byte', initials: 'BB' };

/** Home is the reader's own list (`app.me` is 3): their face is nothing new, a colleague's is not. */
it('draws no avatar for the reader’s own row, on the lenses and on the approvals card, and keeps a colleague’s', () => {
  fixture.home = dueToday([baseCard(7, 1, { title: 'Mine', assignedTo: 3, assignee: ada }), baseCard(7, 2, { title: 'Theirs', assignedTo: 4, assignee: bob })]);
  fixture.approvals = { approvals: [baseCard(7, 5, { title: 'Sign it', type: 'approval', assignedTo: 3, assignee: ada })], mine: true };
  draw();

  expect(screen.queryByLabelText('Ada Lovelace')).toBeNull();
  expect(screen.getByLabelText('Bob Byte')).toBeTruthy();
});

it('says only the time on today’s rows, and keeps the date on a late one', () => {
  const timed = (id: number, title: string) => baseCard(7, id, { title, when: 'Oggi 09:00', dueDate: '2026-09-21', dueTime: '09:00' });
  const overdue = baseCard(7, 2, { title: 'Went late', when: '19 set', dueDate: '2026-09-19', late: true });
  withDaySheet({ late: { cards: [overdue], count: 1, options: [], stale: [], staleCount: 0, mineCount: 1, mineOldestLabel: '19 set' }, today: [timed(1, 'Due now')], needsYou: { cards: [timed(1, 'Due now'), overdue], count: 2, seeAll: false } });
  draw();

  // Needs you: today's row shows its time, not the "Oggi" date pill; the late row keeps its date once the bar is shown.
  // (The timeline above draws the same timed task too: leave its rows out.)
  expect(screen.getAllByText('09:00').filter((one) => !screen.getByTestId('home-phone-events').contains(one))).toHaveLength(1);
  expect(screen.queryByText('Oggi 09:00')).toBeNull();
  openLateBar();
  expect(screen.getByText('19 set')).toBeTruthy();
});

it('Needs you: the “Today” subheading is there only while today has rows', () => {
  const overdue = baseCard(7, 2, { title: 'Went late', dueDate: '2026-09-19', late: true });
  withDaySheet({ late: { cards: [overdue], count: 1, options: [], stale: [], staleCount: 0, mineCount: 1, mineOldestLabel: '19 set' }, today: [], needsYou: { cards: [overdue], count: 1, seeAll: false } });
  draw();

  expect(screen.queryByTestId('home-needs-you-today')).toBeNull();
  // Only late work: the bar is the section, no empty list above it.
  expect(screen.queryByText(homeLabels('it').nothingDue)).toBeNull();
  expect(screen.getByTestId('home-late')).toBeTruthy();
});

/** O5: High and Urgent say their word in both densities; Medium says nothing. */
it('draws the priority word for high only, in comfortable and compact', () => {
  const high = taskRowLabels('it').priorities.high;
  const medium = taskRowLabels('it').priorities.medium;

  for (const now of ['comfortable', 'compact'] as const) {
    density.now = now;
    fixture.home = dueToday([baseCard(7, 1, { title: 'Loud', priority: 'high' }), baseCard(7, 2, { title: 'Quiet', priority: 'medium' })]);
    draw();

    expect(screen.getAllByText(high)).toHaveLength(1);
    expect(screen.queryByText(medium)).toBeNull();
    cleanup();
  }
});


// ── the stale review ("Still relevant?") ──────────────────────────

const staleCard = (tenantId: number, id: number, overrides: Record<string, unknown> = {}) => baseCard(tenantId, id, { title: `Stale ${tenantId}/${id}`, dueDate: '2026-08-01', late: true, ...overrides });

function staleHome(cards: any[]) {
  return baseHome({ late: { cards, count: cards.length, oldestLabel: '1 ago', options: [], stale: cards, staleCount: cards.length, mineCount: cards.length, mineOldestLabel: '1 ago' } });
}

const reviewWords = homeLabels('it').review;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('links "Review N stale" under the late line only when something is stale', () => {
  fixture.home = baseHome({ late: { cards: [staleCard(7, 1)], count: 1, options: [], stale: [], staleCount: 0, mineCount: 1, mineOldestLabel: '1 ago' } });
  const { unmount } = draw();
  expect(screen.getByTestId('home-late')).toBeTruthy();
  expect(screen.queryByTestId('home-late-review')).toBeNull();
  unmount();

  fixture.asked = [];
  fixture.home = staleHome([staleCard(7, 1), staleCard(7, 2)]);
  draw();
  expect(screen.getByTestId('home-late-review').textContent).toBe(homeLabels('it').reviewOpen(2));
});

it('"Review N stale" says the uncapped count, not the 20 it can walk', () => {
  fixture.home = baseHome({ late: { cards: [staleCard(7, 1)], count: 30, options: [], stale: [staleCard(7, 1)], staleCount: 27, mineCount: 30, mineOldestLabel: '1 ago' } });
  draw();
  expect(screen.getByTestId('home-late-review').textContent).toBe(homeLabels('it').reviewOpen(27));
});

it('"Clear for today" is not blocked by a teammate\'s late task', () => {
  fixture.home = baseHome({ late: { cards: [staleCard(7, 1)], count: 1, options: [], stale: [], staleCount: 0, mineCount: 0, mineOldestLabel: null } });
  draw();
  expect(screen.getByTestId('home-day-head-headline').textContent).toBe(homeLabels('it').clearToday);
  expect(screen.getByTestId('home-clear')).toBeTruthy();
});

it('walks the review: reschedule (with undo), done, drop (promote), skip, close — each on the snapshot card', async () => {
  fixture.home = staleHome([
    staleCard(7, 6, { dueTime: '09:00' }), staleCard(8, 6), staleCard(7, 8, { openSubtasks: 2 }), staleCard(7, 9), staleCard(7, 10),
  ]);
  draw();
  fireEvent.click(screen.getByTestId('home-late-review'));
  expect(screen.getByText('Stale 7/6')).toBeTruthy();
  expect(screen.getByText(reviewWords.progress.replace(':n', '1').replace(':total', '5'))).toBeTruthy();

  // Tomorrow on workspace 7's task 6, with the old date AND time put back by the undo.
  press(reviewWords.tomorrow);
  await waitFor(() => expect(scheduleTask).toHaveBeenCalledWith(DB, 7, 6, { due_date: '2026-09-22' }));
  await waitFor(() => expect(screen.getByText('Stale 8/6')).toBeTruthy());
  expect(host.touch).toHaveBeenCalled();
  const news = extra.say.mock.calls.at(-1)![0];
  expect(news).toMatchObject({ tenantId: 7, id: 6, note: mobileLabels('it').dueChanged });
  news.action.run();
  await waitFor(() => expect(scheduleTask).toHaveBeenLastCalledWith(DB, 7, 6, { due_date: '2026-08-01', due_time: '09:00' }));

  // Same id, other workspace: Done acts on tenant 8.
  press(reviewWords.done);
  await waitFor(() => expect(completeTask).toHaveBeenCalledWith(DB, 8, 6));
  await waitFor(() => expect(screen.getByText('Stale 7/8')).toBeTruthy());

  // Drop asks first (the phone's own delete dialog), and sends the reader's sub-task answer.
  extra.preview = { asked: [{ id: 99 }, { id: 98 }], kept: [] };
  extra.answer = 'promote';
  press(reviewWords.drop);
  await waitFor(() => expect(deleteTask).toHaveBeenCalledWith(DB, 7, 8, undefined, 'promote'));
  expect(extra.confirmed).toHaveBeenCalledWith(extra.preview);
  await waitFor(() => expect(screen.getByText('Stale 7/9')).toBeTruthy());

  // Skip writes nothing.
  vi.mocked(scheduleTask).mockClear();
  press(reviewWords.skip);
  expect(screen.getByText('Stale 7/10')).toBeTruthy();
  expect(scheduleTask).not.toHaveBeenCalled();

  // Close leaves the review for the Needs-you list.
  press(reviewWords.close);
  expect(screen.queryByTestId('home-stale-review')).toBeNull();
  expect(screen.getByTestId('home-late-review')).toBeTruthy();
});

it('review: drop does nothing until the dialog is answered', async () => {
  fixture.home = staleHome([staleCard(7, 1)]);
  extra.answer = 'cancel';
  draw();
  fireEvent.click(screen.getByTestId('home-late-review'));
  press(reviewWords.drop);
  await waitFor(() => expect(extra.confirmed).toHaveBeenCalled());
  expect(deleteTask).not.toHaveBeenCalled();
});

it('review: next week is WhenSheet\'s, someday parks and keeps the date (undo unparks), a plain drop sends no sub-task answer', async () => {
  fixture.home = staleHome([staleCard(7, 1), staleCard(7, 2), staleCard(7, 3)]);
  draw();
  fireEvent.click(screen.getByTestId('home-late-review'));

  press(reviewWords.nextWeek);
  // 2026-09-21 is a Monday: the week start after it is the 28th, and "next week" is a week past that — dayShortcuts().
  await waitFor(() => expect(scheduleTask).toHaveBeenCalledWith(DB, 7, 1, { due_date: '2026-10-05' }));
  await waitFor(() => expect(screen.getByText('Stale 7/2')).toBeTruthy());

  vi.mocked(scheduleTask).mockClear();
  press(reviewWords.someday);
  await waitFor(() => expect(setTaskFlags).toHaveBeenCalledWith(DB, 7, 2, { parked: true }));
  expect(scheduleTask).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByText('Stale 7/3')).toBeTruthy());
  const parked = extra.say.mock.calls.at(-1)![0];
  expect(parked).toMatchObject({ tenantId: 7, id: 2, note: pinWords('it').someday });
  parked.action.run();
  await waitFor(() => expect(setTaskFlags).toHaveBeenLastCalledWith(DB, 7, 2, { parked: false }));

  press(reviewWords.drop);
  await waitFor(() => expect(deleteTask).toHaveBeenCalledWith(DB, 7, 3, undefined, undefined));
  await waitFor(() => expect(screen.getByText(reviewWords.empty)).toBeTruthy());
});

// ── the glance (the subline) ──────────────────────────────────────

const glanceWords = mobileLabels('it');
const filled = (line: string, values: Record<string, string>) => Object.entries(values).reduce((out, [name, value]) => out.replaceAll(`:${name}`, value), line);

it('Subline: one glance line from timed tasks, blocks and meetings, and never a count the headline already says', async () => {
  fixture.home = dueToday([baseCard(7, 2, { title: 'Standup', dueTime: '10:00', durationMinutes: 30 })]);
  fixture.plan = { blocks: [{ tenantId: 7, id: 1, taskId: null, title: 'Deep work', day: '2026-09-21', start: 780, minutes: 60, done: false }], window: { start: 540, end: 1080 } };
  draw();
  expect(fixture.asked).toContain('plan');
  // 09:30: Standup (10:00–10:30) is next; the window's 9h minus 30m task and 60m block is free; 90m planned.
  expect(screen.getByTestId('home-day-head-subline').textContent).toBe([
    filled(glanceWords.glanceNext, { title: 'Standup', time: '30 m' }),
    filled(glanceWords.glanceFree, { free: '7 h', from: '09:30' }),
    filled(glanceWords.glancePlanned, { planned: '1 h 30 m' }),
  ].join(' · '));

  // A meeting running now speaks first.
  extra.meetings = [{ key: 'm', chip: { due: '2026-09-21', time: '09:00', minutes: 60, title: 'Board call' } }];
  cleanup();
  fixture.asked = [];
  draw();
  expect(screen.getByTestId('home-day-head-subline').textContent?.startsWith(filled(glanceWords.glanceNow, { title: 'Board call' }))).toBe(true);
});

it('Subline: nothing is drawn when there is nothing next, free or planned', () => {
  fixture.home = baseHome();
  fixture.plan = { blocks: [], window: { start: 540, end: 1080 } };
  extra.now = 1100;
  draw();
  expect(screen.queryByTestId('home-day-head-subline')).toBeNull();
});

it('Subline: waits for the plan read, and says nothing while the page is still loading', () => {
  fixture.home = null;
  fixture.plan = { blocks: [], window: { start: 540, end: 1080 } };
  draw();
  expect(screen.queryByTestId('home-day-head-subline')).toBeNull();
});

// ── the getting-started checklist ─────────────────────────────────

const checklist = () => ({
  gettingStarted: {
    title: 'Get started', dismiss: 'Dismiss', doneCount: '1/5',
    steps: [
      { key: 'space', label: 'Make a space', done: false, href: '/spaces' },
      { key: 'task', label: 'Add a task', done: false, href: '/mine' },
      { key: 'due', label: 'Give one a date', done: false, href: '/mine' },
      { key: 'plan', label: 'Plan your day', done: false, href: '/plan' },
      { key: 'invite', label: 'Invite someone', done: true, href: '/workspace' },
    ],
  },
});

function drawOnline(props: Record<string, unknown> = {}) {
  fixture.transport = {};
  fixture.home = baseHome();

  return render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} {...props} />);
}

it('checklist: online it asks home/extras under the workspace lens, and each step opens its own place', async () => {
  fixture.extras = checklist();
  const calls = { seeAll: vi.fn(), plan: vi.fn(), spaces: vi.fn() };
  drawOnline({ onSeeAllDue: calls.seeAll, onOpenPlan: calls.plan, onOpenSpaces: calls.spaces });
  await waitFor(() => expect(screen.getByTestId('home-getting-started')).toBeTruthy());
  expect(fixture.calls.extras[1]).toBe('home/extras');

  fireEvent.click(screen.getByText('Make a space'));
  expect(calls.spaces).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText('Add a task'));
  expect(extra.openCapture).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText('Give one a date'));
  expect(calls.seeAll).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText('Plan your day'));
  expect(calls.plan).toHaveBeenCalledOnce();
});

it('checklist: the guide line opens the public page', async () => {
  fixture.extras = { gettingStarted: { ...checklist().gettingStarted, guide: { label: 'Read the guide', href: 'https://piju.app/guide/' } } };
  drawOnline();
  fireEvent.click(await screen.findByText('Read the guide'));
  expect(extra.openHref).toHaveBeenCalledWith('https://piju.app/guide/', 'https://piju.test', expect.anything());
});

it('checklist: ✕ hides it at once, posts home/checklist and writes the mark', async () => {
  fixture.extras = checklist();
  drawOnline();
  await waitFor(() => expect(screen.getByTestId('home-getting-started')).toBeTruthy());

  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByTestId('home-getting-started')).toBeNull();
  expect(extra.post).toHaveBeenCalledWith(fixture.transport, null, 'home/checklist', {}, expect.any(String));
  expect(extra.writeMark).toHaveBeenCalledWith(DB, 'home_checklist_gone', '2026-09-21');
});

it('checklist: a body that is not an explicit null writes no mark', async () => {
  fixture.extras = 'upstream said something odd';
  drawOnline();
  await waitFor(() => expect(fixture.asked).toContain('extras'));
  fixture.extras = {};
  cleanup();
  drawOnline();
  await waitFor(() => expect(fixture.asked.filter((one: string) => one === 'extras')).toHaveLength(2));
  expect(extra.writeMark).not.toHaveBeenCalled();
});

it('checklist: a null answer writes the mark, and a held mark is never asked again; offline asks nothing', async () => {
  fixture.extras = { gettingStarted: null };
  const { unmount } = drawOnline();
  await waitFor(() => expect(extra.writeMark).toHaveBeenCalledWith(DB, 'home_checklist_gone', '2026-09-21'));
  expect(screen.queryByTestId('home-getting-started')).toBeNull();
  unmount();

  fixture.asked = [];
  fixture.checklistMark = '2026-09-21';
  drawOnline();
  await waitFor(() => expect(fixture.asked).toContain('checklistMark'));
  expect(fixture.asked).not.toContain('extras');
  cleanup();

  fixture.asked = [];
  fixture.transport = null;
  fixture.checklistMark = null;
  fixture.home = baseHome();
  draw();
  expect(fixture.asked).not.toContain('extras');
  expect(fixture.asked).not.toContain('checklistMark');
});

/**
 * D5/D6: the reader's pins are a band above the lists, drawn with the countdown in place of the date chip,
 * and the lists below leave them out — the pill's count still includes them.
 */
it('draws the pinned band above the lists with the countdown, and leaves those tasks out of the list below', () => {
  const pinned = baseCard(7, 1, { title: 'Pinned one', dueDate: '2026-09-23', when: 'Mer 23 set' });
  const other = baseCard(7, 2, { title: 'Other', dueDate: '2026-09-21', when: 'Oggi' });

  fixture.home = baseHome({ today: [pinned, other], needsYou: { cards: [pinned, other], count: 2, seeAll: false } });
  fixture.pinned = [pinned];
  const { getByTestId, queryByTestId, container } = draw();
  const words = pinWords('it');

  expect(getByTestId('pinned-band').textContent).toContain(words.homeHeading);
  expect(getByTestId('home-pinned-press-7:1').textContent).toContain(words.left(2));
  expect(getByTestId('home-pinned-press-7:1').textContent).not.toContain('Mer 23 set');
  // One row per task: the list under the band keeps only the other one, and the pill still counts both.
  expect(queryByTestId('home-needs-you-press-7:1')).toBeNull();
  expect(getByTestId('home-needs-you-press-7:2')).toBeTruthy();
  // The headline still counts both: pinned tasks are only left out of the list.
  expect(getByTestId('home-day-head-headline').textContent).toBe(homeLabels('it').headline(0, 2));
  expect(container.querySelectorAll('[data-testid="pinned-band"]').length).toBe(1);
});

it('draws five pins and "See all" past them, which opens My tasks on its Pinned list', () => {
  fixture.home = baseHome();
  fixture.pinned = [1, 2, 3, 4, 5, 6].map((id) => baseCard(7, id, { title: `Pin ${id}` }));
  const onSeeAllPinned = vi.fn();
  const { getByTestId, queryByTestId } = render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onSeeAllPinned={onSeeAllPinned} />);

  expect(getByTestId('home-pinned-press-7:5')).toBeTruthy();
  expect(queryByTestId('home-pinned-press-7:6')).toBeNull();
  fireEvent.click(getByTestId('home-pinned-all'));
  expect(onSeeAllPinned).toHaveBeenCalledOnce();
});

it('draws no band with no pins', () => {
  fixture.home = baseHome();
  fixture.pinned = [];
  expect(draw().queryByTestId('pinned-band')).toBeNull();
});

/**
 * Today's top priority and the week's intentions (dev-docs/2026-10-19-home-week-and-day-focus.md, P4): this device's own
 * rows through `dayFocus()`, drawn online or not, saved and ticked through the same writes everything else on the phone uses.
 */
const focusWords = homeLabels('it').dayFocus;
const withFocus = (overrides: Record<string, unknown> = {}) => {
  fixture.home = baseHome();
  fixture.dayFocus = {
    today: { title: 'Ship the quarterly report', task: { id: 5, done: false, canTick: true } },
    week: { monday: '2026-09-21', titles: ['Hire a designer', 'Close the Q4 budget'] },
    linked: { tenantId: 7, id: 5 },
    card: baseCard(7, 5, { title: 'Quarterly report' }),
    ...overrides,
  };
};
const editPriority = async (value: string, press = 'home-intentions-priority-save') => {
  fireEvent.click(screen.getByTestId('home-intentions-priority-said'));
  fireEvent.change(await screen.findByPlaceholderText(focusWords.placeholder), { target: { value } });
  fireEvent.click(screen.getByTestId(press));
};

it('draws the day-focus block from the projection with no connection, and nothing before it lands', () => {
  fixture.home = baseHome();
  draw();
  expect(screen.queryByTestId('home-intentions')).toBeNull();
  cleanup();

  withFocus();
  fixture.transport = null;
  draw();
  const block = screen.getByTestId('home-intentions');

  expect(block.textContent).toContain('Ship the quarterly report');
  expect(block.textContent).toContain('Hire a designer');
  expect(block.textContent).toContain('Close the Q4 budget');
  // The device's own day, as every other read here.
  expect(fixture.calls.dayFocus).toEqual([DB, '2026-09-21']);
});

it('sits between the day head and the rest of the page', () => {
  withFocus();
  draw();

  expect(screen.getByTestId('home-day-head').compareDocumentPosition(screen.getByTestId('home-intentions')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('saves the sentence for the device’s today with the stored link, and keeps the link when the task is not on this device', async () => {
  withFocus({ card: null, today: { title: 'Ship it', task: null } });
  draw();
  await editPriority('Ship it today');

  await waitFor(() => expect(setDayPriority).toHaveBeenCalledExactlyOnceWith(DB, '2026-09-21', 'Ship it today', { tenantId: 7, id: 5 }));
  await waitFor(() => expect(host.touch).toHaveBeenCalledOnce());
});

it('drops the link on Unlink, and clears the day on a blank save', async () => {
  withFocus();
  draw();
  await editPriority('Ship it', 'home-intentions-priority-unlink');
  await waitFor(() => expect(setDayPriority).toHaveBeenLastCalledWith(DB, '2026-09-21', 'Ship it', null));
  cleanup();

  withFocus();
  draw();
  await editPriority('   ');
  await waitFor(() => expect(setDayPriority).toHaveBeenLastCalledWith(DB, '2026-09-21', null, null));
});

it('says the save failed and keeps the field open when the write throws', async () => {
  withFocus();
  vi.mocked(setDayPriority).mockRejectedValueOnce(new Error('No workspace is stored yet'));
  draw();
  await editPriority('Ship it');

  await waitFor(() => expect(screen.getByText(surfaceLabels('it').saveFailed)).toBeTruthy());
  expect(host.touch).not.toHaveBeenCalled();
});

it('draws no tick on a priority linked to a milestone, TaskRow’s own rule, though core’s canTick is the server’s', async () => {
  withFocus({ card: baseCard(7, 5, { title: 'Launch day', type: 'milestone' }) });
  draw();

  await waitFor(() => expect(screen.getByTestId('home-intentions').textContent).toContain('Ship the quarterly report'));
  expect(screen.queryByTestId('home-intentions-priority-tick')).toBeNull();
});

it('ticks the linked task through Home’s own path, completeTask in its workspace then the Done banner, and a double tap sends one', async () => {
  withFocus();
  // The write stays pending, so the second tap lands while the first is in flight.
  let finish = () => {};
  vi.mocked(completeTask).mockImplementationOnce(() => new Promise<any>((resolve) => { finish = () => resolve(undefined); }));
  const view = draw();
  const tick = screen.getByTestId('home-intentions-priority-tick');

  fireEvent.click(tick);
  fireEvent.click(tick);
  expect(completeTask).toHaveBeenCalledExactlyOnceWith(DB, 7, 5);
  finish();
  await waitFor(() => expect(extra.say).toHaveBeenCalledOnce());
  expect(extra.say.mock.calls[0][0]).toMatchObject({ tenantId: 7, id: 5 });
  expect(host.touch).toHaveBeenCalledOnce();

  // Settled but not re-read (`done` still false): a tap now must not complete the same task again.
  fireEvent.click(tick);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(completeTask).toHaveBeenCalledOnce();

  // The re-read landed (`done` flipped) on the SAME mounted row: the next tap goes through, as a reopen.
  withFocus({ today: { title: 'Ship the quarterly report', task: { id: 5, done: true, canTick: true } }, card: baseCard(7, 5, { title: 'Quarterly report', done: true }) });
  view.rerender(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} />);
  fireEvent.click(screen.getByTestId('home-intentions-priority-tick'));
  await waitFor(() => expect(reopenTask).toHaveBeenCalledOnce());
});

it('a failed tick frees the same tap to be tried again', async () => {
  withFocus();
  vi.mocked(completeTask).mockRejectedValueOnce(new Error('No workspace is stored yet'));
  draw();
  const tick = screen.getByTestId('home-intentions-priority-tick');

  fireEvent.click(tick);
  await waitFor(() => expect(completeTask).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve, 0));
  fireEvent.click(tick);
  await waitFor(() => expect(completeTask).toHaveBeenCalledTimes(2));
});

it('a done linked task reopens from its tick, with no banner', async () => {
  withFocus({ today: { title: 'Ship it', task: { id: 5, done: true, canTick: true } }, card: baseCard(7, 5, { done: true }) });
  draw();
  fireEvent.click(screen.getByTestId('home-intentions-priority-tick'));

  await waitFor(() => expect(reopenTask).toHaveBeenCalledExactlyOnceWith(DB, 7, 5));
  expect(extra.say).not.toHaveBeenCalled();
});

it('a press on the week row opens the intentions editor for the week’s Monday', () => {
  withFocus();
  const onOpenWeekIntentions = vi.fn();
  render(<HomeScreen onOpen={() => {}} onOpenBoard={() => {}} onOpenSearch={() => {}} onOpenWeekIntentions={onOpenWeekIntentions} />);
  fireEvent.click(screen.getByTestId('home-intentions-week'));

  expect(onOpenWeekIntentions).toHaveBeenCalledExactlyOnceWith('2026-09-21');
});

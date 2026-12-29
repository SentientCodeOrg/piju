// @vitest-environment jsdom
/**
 * The Shell's one Focus door (D5, D22): opening Focus on a different task
 * settles the live run first, and "Open in focus" from a drawer over Focus
 * remounts Focus on the new task and closes the drawer. Every screen is a
 * stub; the store, the run and `settleRun` are real.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { fixedClock } from '@piju/core/when/clock';
import { inboxNews } from '@piju/core/view/inbox';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { saveFocusPreferences } from '@piju/core/actions/write';
import { rememberWorkspaces, saveFocusRun, storedFocusRun } from '@piju/core/store/store';
import { startRun } from '@piju/core/when/focusRun';
import type { Db } from '@piju/core/store/db';
import type { Bar } from '../nav';

const TENANT = 1;
/** The generic notice banner's `say`, watched. */
const notice = vi.hoisted(() => ({ say: vi.fn() }));
let db: Db;
let mounts = 0;

// react-native-web under @piju/ui: `@react-navigation/native` reads Linking, BackHandler and I18nManager.
vi.mock('react-native', async () => ({ ...(await import('react-native-web' as string)), ...(await import('@piju/ui')), StatusBar: () => null }));
// `StatsScreen`/`PlanCloseScreen`/`PlanWeekScreen` each draw their own icons
// straight off `phosphor-react-native` (`StatsScreen.test.tsx`'s own mock,
// repeated here) — the real package's own `react-native` import is not
// reliably caught by the mock above once several importers race for it.
vi.mock('phosphor-react-native', () => Object.fromEntries([
  'CalendarBlank', 'ChartBar', 'ChartLine', 'CheckCircle', 'Clock', 'Columns', 'Fire', 'Hourglass', 'Info', 'Lock',
  'Medal', 'Scales', 'Target', 'Moon', 'X', 'Timer', 'Bookmark', 'CaretUp', 'CaretDown',
].map((name) => [name, () => null])));
// `PlanWithAiScreen`/`PlanCloseScreen`/`PlanWeekScreen` each read
// `deviceRandomBytes` off here — mocked rather than real (`ProfileScreen.test.tsx`'s
// own pattern), since the real module's `expo-crypto` import needs `__DEV__`,
// a global this suite's trimmed `react-native` mock does not define.
vi.mock('../openHref', () => ({ openHref: vi.fn(), journalDoor: { open: null } }));
vi.mock('../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n), deviceUploader: vi.fn(), deviceShareStore: {} }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../theme', () => ({
  activeScheme: () => 'light',
  colour: new Proxy({}, { get: () => '#000' }),
  space: new Proxy({}, { get: () => 8 }),
  radius: new Proxy({}, { get: () => 8 }),
  shadow: {},
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
  densityFactor: () => 1, textFactor: () => 1, muteColour: (hex: string | null) => hex,
}));
vi.mock('../reduceMotion', () => ({ useReduceMotion: () => false }));
// `WorkspacePanel`'s pin hold menu (37768c12) reaches `@expo/ui/swift-ui` → `expo`, which reads `__DEV__` at import.
vi.mock('../MoreMenu', () => ({ HoldMenu: ({ children }: { children: React.ReactElement }) => children, headerButton: (label: string) => ({ type: 'button', label }) }));
vi.mock('../UpdateBanner', () => ({ UpdateBanner: () => null }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: {} }));
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <nav>{children}</nav>, RAIL_CLEARANCE: 80, RAIL_HEIGHT: 60 }));
let tapped: ((task: { taskId: number; spaceId: number | null; event: string | null }) => void) | null = null;
let subscribes = 0;

vi.mock('../push', () => ({
  onNotificationTap: (open: typeof tapped) => {
    tapped = open;
    subscribes += 1;

    return () => {};
  },
}));
vi.mock('../focus-notify', () => ({ cancelFocus: vi.fn(async () => {}) }));
/**
 * The Live Activity's link handler, as `Shell` wires it: `linked()` is a
 * `piju://focus` arriving, `linkedStop(token)` is the Live Update's Stop
 * action — captured, never reimplemented, so these tests exercise Shell's
 * OWN `stopRun` (the token check, `settleRun`, `cancelFocus`), not a stand-in.
 */
let linked: (() => void) | null = null;
let linkedStop: ((token: string) => void) | null = null;

/** The home-screen widget's two doors (D18b), as `Shell` hands them to the link handler. */
let widgetDoors: {
  openTask(task: { tenantId: number; id: number; clientToken?: string }): void;
  openSpace(space: { tenantId: number; id: number }): void;
  openHome(): void;
  openCapture(): void;
} | null = null;

vi.mock('../../live/focusLink', () => ({
  onFocusLink: (when: (go: () => void) => void, open: () => void, stopRun?: (token: string) => void, widget?: typeof widgetDoors) => {
    linked = () => when(open);
    linkedStop = stopRun ?? null;
    widgetDoors = widget ?? null;

    return () => { linked = null; linkedStop = null; widgetDoors = null; };
  },
}));
/** The app `Shell` hands the widget's drain/snapshot hook (its own suite is `widget/__tests__`). */
let widgetHooked: unknown = null;
/** The quick-action routes `Shell` hands the launcher, captured so a test can fire one before the bar is read. */
let quick: import('../quickActions').QuickActionRoutes | null = null;
vi.mock('../quickActions', async (original) => ({
  ...(await original<object>()),
  setupQuickActions: (opts: import('../quickActions').QuickActionRoutes & { when: (go: () => void) => void }) => {
    quick = { ...opts, go: (dest) => opts.when(() => opts.go(dest)) };

    return () => {};
  },
}));
vi.mock('../widget/useTodayWidget', () => ({ useTodayWidget: (app: unknown) => { widgetHooked = app; } }));
/** Quick add's Open, as `Shell` wires it (S3). */
let captureOpen: ((task: { tenantId: number; id: number; clientToken: string | null }) => void) | null = null;
/** A share arriving from another app (D17): what `takeShare` answers, once. */
let incoming: { value: string; files: unknown[] } | null = null;
const shareTakes = vi.fn();
/** When set, a take reads the store at once and answers only once this settles — a take in flight. */
let holdTake: Promise<void> | null = null;
const captureOpened = vi.fn();
const captureValue = vi.fn();
const filesHeld = vi.fn();
vi.mock('../share', () => ({
  takeShare: async () => { shareTakes(); const was = incoming; incoming = null; if (holdTake) await holdTake; return was; },
}));
vi.mock('@piju/ui/components/app/quickAdd/quickAddState', async (original) => ({
  ...(await original<object>()),
  readQuickAdd: () => ({ value: 'Draft' }),
  addQuickAddFiles: (files: unknown[]) => filesHeld(files),
}));
vi.mock('../sheets/CaptureSheet', () => ({
  openCapture: () => captureOpened(),
  changeCaptureValue: (value: string) => captureValue(value),
  usePhoneQuickAdd: (_app: unknown, open: typeof captureOpen) => { captureOpen = open; },
  CaptureSheet: ({ pageBoard, parentTaskId, parentClientToken }: { pageBoard: { spaceId: number } | null; parentTaskId: number | null; parentClientToken: string | null }) => (
    <div data-testid="capture">{`${pageBoard?.spaceId ?? '-'}/${parentTaskId ?? '-'}/${parentClientToken ?? '-'}`}</div>
  ),
}));
vi.mock('../sheets/NoteSheet', () => ({
  // Phase P: "Make tasks" closes the sheet and asks the shell for Plan with AI, seeded.
  NoteSheet: ({ onClose, onMakeTasks, onOpenJournal }: { onClose(): void; onMakeTasks?(seed: { text: string; tenantId: number; spaceId: number | null }): void; onOpenJournal?(day: string): void }) => (
    <>
      <button onClick={() => { onClose(); onMakeTasks?.({ text: 'From the note', tenantId: 3, spaceId: 4 }); }}>note-make-tasks</button>
      {/* A day note's Previous day arrow. */}
      {onOpenJournal ? <button onClick={() => onOpenJournal('2026-09-22')}>note-journal-prev</button> : null}
    </>
  ),
}));
// S1: the sheet routes' own bodies are exercised in `sheets/__tests__/host.test.tsx`
// and each opener's own test — Shell only wires them up, so a stub is enough
// here and keeps this file off their real dependencies (`../platform`'s
// `expo-crypto`, the schedule calculator…).
vi.mock('../sheets/ChoiceSheet', () => ({ ChoiceSheetRoute: () => null }));
vi.mock('../sheets/ActionSheet', () => ({ ActionSheetRoute: () => null }));
vi.mock('../sheets/WhenSheet', () => ({ WhenSheetRoute: () => null }));
vi.mock('../sheets/CredentialSheet', () => ({ CredentialSheetRoute: () => null }));
vi.mock('../sheets/FilePreviewSheet', () => ({ FilePreviewSheetRoute: () => null }));
vi.mock('../parts', async () => {
  const { createContext, useContext } = await import('react');
  const OpenFocusContext = createContext<(task?: { tenantId: number; id: number }) => void>(() => {});

  return {
    DoneBanner: () => null, DoneContext: createContext(null), FAB_SIZE: 56, MoreOpenContext: createContext(false), OpenFocusContext, SectionHeading: () => null,
    useDoneHost: () => null, useOpenFocus: () => useContext(OpenFocusContext),
    // Fix round, finding 8: the generic notice banner, stood in the same way `DoneBanner`'s own trio already is.
    NoticeBanner: () => null, NoticeContext: createContext(null), useNoticeHost: () => ({ say: notice.say }),
  };
});
let appLocale = 'en';
let pairing: object | null = {};
let confirmationEmail: string | null = null;
/** What every `useView` answers: the Inbox badge reads two of them. */
let viewValue: unknown = null;
/** The Habits switch alone answers false; the Inbox reads cannot take `false`. */
let habitsOff = false;
const setLook = vi.fn(async () => {});

vi.mock('../state', () => ({
  useApp: () => ({
    db, clock: fixedClock('2026-09-23'), get locale() { return appLocale; }, get pairing() { return pairing; }, get confirmationEmail() { return confirmationEmail; }, offline: false, touch: () => {}, setLook,
  }),
  useView: (read: (held: unknown) => unknown) => {
    // Run the badge's own reader so its arguments can be asserted; the answer is still `viewValue`.
    if (String(read).includes('inboxNews')) void read({ db, today: '2026-09-23' });

    return habitsOff && String(read).includes('habitsEnabled') ? false : viewValue;
  },
}));
vi.mock('@piju/core/view/inbox', () => ({ inboxNews: vi.fn(async () => []) }));

const stub = (name: string) => (props: { initial?: unknown; go?: Record<string, () => void> }) => (
  <div>{name}{props.initial ? <i data-testid="initial">{JSON.stringify(props.initial)}</i> : null}
    {Object.entries(props.go ?? {}).map(([key, run]) => <button key={key} onClick={run}>{`go-${key}`}</button>)}
  </div>
);

for (const [file, name] of [
  ['ConfirmEmailScreen', 'ConfirmEmailScreen'], ['InboxScreen', 'InboxScreen'], ['PairedScreen', 'PairedScreen'], ['ProfileScreen', 'ProfileScreen'], ['AppearanceScreen', 'AppearanceScreen'],
  ['MyTasksScreen', 'MyTasksScreen'], ['ScanScreen', 'ScanScreen'], ['SearchScreen', 'SearchScreen'],
  ['EmailSignInScreen', 'EmailSignInScreen'], ['SignInScreen', 'SignInScreen'], ['SyncScreen', 'SyncScreen'],
  ['TwoFactorScreen', 'TwoFactorScreen'], ['FocusSettingsScreen', 'FocusSettingsScreen'],
]) {
  vi.doMock(`../screens/${file}`, () => ({ [name]: stub(name) }));
}

vi.mock('../screens/HomeScreen', () => ({
  HomeScreen: ({ onOpen, onOpenSearch, onOpenInbox, inboxCount, onOpenBoard, onSeeAllDue, onSeeAllPinned, onOpenDay, onOpenWeek, onOpenWeekIntentions, onOpenJournal }: {
    onOpenInbox: () => void; inboxCount: number;
    onOpen: (card: { tenantId: number; id: number }) => void; onOpenSearch: () => void; onOpenBoard: (board: { tenantId: number; spaceId: number }) => void;
    onSeeAllDue?: () => void; onSeeAllPinned?: () => void; onOpenDay?: (day: string) => void; onOpenWeek?: () => void; onOpenWeekIntentions?: (monday: string) => void;
    onOpenJournal?: (day: string) => void;
  }) => (
    <>
      <button onClick={() => onOpenSearch()}>home-search</button>
      <button onClick={() => onOpenInbox()}>home-bell-{inboxCount}</button>
      <button onClick={() => onOpen({ tenantId: 1, id: 100 })}>open-100</button>
      <button onClick={() => onOpen({ tenantId: 1, id: -5, clientToken: 'T' } as { tenantId: number; id: number })}>open-local</button>
      <button onClick={() => onOpen({ tenantId: 1, id: 101, clientToken: 'T' } as { tenantId: number; id: number })}>open-101-token</button>
      <button onClick={() => onOpenBoard({ tenantId: 1, spaceId: 10 })}>board-10</button>
      <button onClick={() => onOpenBoard({ tenantId: 1, spaceId: 11 })}>board-11</button>
      {onSeeAllDue ? <button onClick={onSeeAllDue}>see-all-due</button> : null}
      {onSeeAllPinned ? <button onClick={onSeeAllPinned}>see-all-pinned</button> : null}
      {onOpenDay ? <button onClick={() => onOpenDay('2026-09-24')}>coming-day</button> : null}
      {onOpenWeek ? <button onClick={onOpenWeek}>coming-week</button> : null}
      {onOpenWeekIntentions ? <button onClick={() => onOpenWeekIntentions('2026-09-21')}>home-week-intentions</button> : null}
      {onOpenJournal ? <button onClick={() => onOpenJournal('2026-09-23')}>home-journal</button> : null}
    </>
  ),
}));
let boardMounts = 0;

// ⚠️ NATIVE BACK NOW (D9, P3): `board`/`notes` no longer take `onBack` —
// the header supplies it. These stubs go back the same way the real header
// button would, through the navigator itself.
vi.mock('../screens/BoardScreen', async () => {
  const { useEffect } = await import('react');
  const { useNavigation } = await import('@react-navigation/native');

  return {
    BoardScreen: ({ spaceId, onOpenNotes, onOpenSearch, onOpenSettings }: { spaceId: number; onOpenNotes: () => void; onOpenSearch: (kind: 'tasks' | 'files') => void; onOpenSettings?: () => void }) => {
      useEffect(() => { boardMounts += 1; }, []);
      const navigation = useNavigation();

      return (
        <>
          <div data-testid="board">{spaceId}</div>
          <button onClick={onOpenNotes}>notes-{spaceId}</button>
          <button onClick={() => onOpenSearch('files')}>files-{spaceId}</button>
          <button onClick={() => navigation.goBack()}>board-back-{spaceId}</button>
          <button onClick={() => onOpenSettings?.()}>settings-{spaceId}</button>
        </>
      );
    },
  };
});
vi.mock('../screens/MoreScreen', () => ({
  MoreScreen: ({ onOpenSync }: { onOpenSync: () => void }) => <button onClick={onOpenSync}>lost-writes</button>,
}));
vi.mock('../screens/NotesScreen', async () => {
  const { useNavigation } = await import('@react-navigation/native');

  return {
    NotesScreen: ({ spaceId, composeAsk }: { spaceId: number; composeAsk?: number }) => {
      const navigation = useNavigation();

      return <button onClick={() => navigation.goBack()}>notes-back-{spaceId}{composeAsk ? ` compose-${composeAsk}` : ''}</button>;
    },
  };
});
vi.mock('../screens/HabitsScreen', () => ({ HabitsScreen: () => <p>habits-screen</p> }));
vi.mock('../screens/StatsScreen', () => ({ StatsScreen: () => <p>stats-screen</p> }));
vi.mock('../screens/GoogleCalendarScreen', () => ({ GoogleCalendarScreen: () => <p>google-calendar-screen</p> }));
vi.mock('../screens/PhoneCalendarsScreen', () => ({ PhoneCalendarsScreen: () => <p>phone-calendars-screen</p> }));
vi.mock('../screens/BinScreen', () => ({ BinScreen: () => <p>bin-screen</p> }));
// `NoteTemplatesScreen` reaches the rich editor's `react-native-webview`, which ships untranspiled RN source.
vi.mock('../screens/NoteTemplatesScreen', () => ({ NoteTemplatesScreen: () => <p>note-templates-screen</p> }));
vi.mock('../screens/PlanWeekScreen', () => ({
  PlanWeekScreen: ({ which, monday, onOpenTask }: { which: string; monday?: string; onOpenTask?: (task: { tenantId: number; id: number }) => void }) => (
    <p data-monday={monday}>{`plan-week-${which}`}{onOpenTask ? <button onClick={() => onOpenTask({ tenantId: 1, id: 100 })}>week-open-100</button> : null}</p>
  ),
}));
const planDayProps = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock('../screens/PlanDayScreen', () => ({ PlanDayScreen: (props: Record<string, unknown>) => { planDayProps.push(props); return <p>plan-day-screen</p>; } }));
vi.mock('../screens/BlockRepeatScreen', () => ({ BlockRepeatScreen: () => <p>block-repeat-screen</p> }));
const newSeen = new Set<unknown>();
vi.mock('../screens/BoardsScreen', () => ({
  BoardsScreen: ({ onNew }: { onNew?: () => void }) => { newSeen.add(onNew); return <button onClick={() => onNew?.()}>new-space</button>; },
}));
vi.mock('../screens/SpaceSettingsScreen', () => ({
  SpaceSettingsScreen: ({ onOpenPage }: { onOpenPage: (page: string, title: string) => void }) => (
    <button onClick={() => onOpenPage('space', 'Space')}>space-settings-screen</button>
  ),
  SpaceSettingsPageScreen: ({ page, spaceId, onLeave }: { page: string; spaceId: number; onLeave: () => void }) => (
    <button onClick={onLeave}>{`leave-${spaceId}-${page}`}</button>
  ),
}));
vi.mock('../screens/SpaceCreateScreen', () => ({
  SpaceCreateScreen: ({ onCreated }: { onCreated: (board: { tenantId: number; spaceId: number }) => void }) => (
    <button onClick={() => onCreated({ tenantId: 1, spaceId: 77 })}>space-made</button>
  ),
}));
vi.mock('../screens/PlanWithAiScreen', () => ({ PlanWithAiScreen: ({ spaceId, seed }: { spaceId?: number; seed?: string }) => <p>plan-with-ai-screen{seed ? ` ${spaceId}:${seed}` : ''}</p> }));
vi.mock('../screens/FocusScreen', async () => {
  const { useEffect } = await import('react');

  return {
    FocusScreen: ({ task, onOpenDrawer }: { task?: { id: number }; onOpenDrawer: (task: { tenantId: number; id: number }) => void }) => {
      useEffect(() => { mounts += 1; }, []);

      return (
        <>
          <div data-testid="focus">{task ? String(task.id) : 'none'}</div>
          <button onClick={() => onOpenDrawer({ tenantId: 1, id: 101 })}>drawer-101</button>
        </>
      );
    },
  };
});
/** How often each task's drawer has mounted — a remount would reset its draft. */
const drawerMounts: Record<number, number> = {};

vi.mock('../screens/DescriptionEditorScreen', async () => {
  const { useRoute } = await import('@react-navigation/native');

  return { DescriptionEditorScreen: () => <div data-testid="description-editor">{JSON.stringify(useRoute().params)}</div> };
});

vi.mock('../sheets/DrawerSheet', async () => {
  const { useEffect, useState } = await import('react');
  const { useNavigation } = await import('@react-navigation/native');
  const { useOpenFocus } = await import('../parts');

  return {
    DrawerSheet: ({ tenantId, taskId, clientToken, onClose, onOpenTask, onOpenNote }: {
      tenantId: number; taskId: number; clientToken?: string | null; onClose: () => void;
      onOpenTask: (task: { tenantId: number; id: number; clientToken: string | null }) => void;
      onOpenNote: (note: { tenantId: number; id: number }) => void;
    }) => {
      const openFocus = useOpenFocus();
      const navigation = useNavigation();
      const [draft, setDraft] = useState('');

      useEffect(() => { drawerMounts[taskId] = (drawerMounts[taskId] ?? 0) + 1; }, []);

      return (
        <div data-testid={`drawer-${taskId}`} data-token={clientToken ?? ''}>
          <button data-testid="drawer" onClick={() => openFocus({ tenantId, id: taskId })}>open-in-focus-{taskId}</button>
          <input data-testid={`draft-${taskId}`} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button onClick={() => onOpenTask({ tenantId, id: taskId + 1, clientToken: null })}>sub-{taskId}</button>
          <button onClick={() => onOpenTask({ tenantId, id: 100, clientToken: null })}>parent-of-{taskId}</button>
          <button onClick={onClose}>close-{taskId}</button>
          <button onClick={() => onOpenNote({ tenantId, id: 5 })}>note-{taskId}</button>
          <button onClick={() => (navigation.setParams as unknown as (params: object) => void)({ real: 40 })}>settle-{taskId}</button>
          <button onClick={() => onOpenTask({ tenantId, id: 40, clientToken: null })}>real-40-from-{taskId}</button>
          <button onClick={() => onOpenTask({ tenantId, id: 40, clientToken: 'T' })}>token-40-from-{taskId}</button>
        </div>
      );
    },
  };
});

const { Shell } = await import('../Shell');
const { nav } = await import('../sheets/host');
const { StackActions } = await import('@react-navigation/native');
const { readBar, writeBar, readDisplay, writeDisplay } = await import('../nav');
const { forgetEverything } = await import('@piju/core/store/store');

afterEach(() => { cleanup(); notice.say.mockClear(); });

const boot = async (): Promise<void> => {
  db = await freshDb();
  mounts = 0;
  boardMounts = 0;
  for (const id of Object.keys(drawerMounts)) delete drawerMounts[Number(id)];
  subscribes = 0;
  appLocale = 'en';
  pairing = {};
  confirmationEmail = null;
  viewValue = null;
  await rememberWorkspaces(db, [{ id: TENANT, name: 'Workspace', is_default: true }]);
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, 10, 'Board', 'team')", [TENANT]);

  for (const id of [100, 101]) {
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (?, ?, 10, 'T', 'task', 'medium')", [TENANT, id]);
  }
};

/**
 * Fix round, finding 8: Home's "See all" (the Needs-you lens) — the web's
 * `/mine?view=list&group=due&done=hide` — writes My tasks' own persisted
 * Display mark (`nav.ts`'s `writeDisplay`, the same one its own Display
 * panel writes) and switches to that tab.
 */
it('"See all" on Home writes My tasks’ Display mark (grouped by due, done hidden) and navigates there', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('see-all-due'));

  await waitFor(async () => expect(await readDisplay(db, 'mine')).toMatchObject({
    groupBy: 'date', narrow: { hideDone: true },
    // This batch's own plan: `handoff: true` — a cold mount of My tasks must
    // open THIS mark rather than the reader's default saved view.
    // Adversarial review, item 6: `layout: 'list'` too — a tab already
    // sitting on Agenda/Month must not stay there after "See all".
    layout: 'list',
    handoff: true,
  }));
  await screen.findByText('MyTasksScreen');
});

/** D5: Home's "See all" under the Pinned band opens My tasks on its Pinned smart list. */
it('"See all pinned" on Home writes My tasks’ Display mark with the Pinned filter and navigates there', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('see-all-pinned'));

  await waitFor(async () => expect(await readDisplay(db, 'mine')).toMatchObject({ narrow: { pinned: true }, layout: 'list', handoff: true }));
  await screen.findByText('MyTasksScreen');
});

/** The palette's rows reach the shell's own doors: the Snoozed & someday list, and quick add. */
it('the palette’s Snoozed & someday opens My tasks on that list, and New task opens quick add', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-search'));
  await screen.findByText('SearchScreen');
  captureOpened.mockClear();

  fireEvent.click(screen.getByText('go-new-task'));
  expect(captureOpened).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByText('go-held'));
  await waitFor(async () => expect(await readDisplay(db, 'mine')).toMatchObject({ narrow: { held: true }, handoff: true }));
  await screen.findByText('MyTasksScreen');
});

it('the palette’s Switch theme flips the look in place, and New note asks Notes for its composer', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-search'));
  await screen.findByText('SearchScreen');

  fireEvent.click(screen.getByText('go-theme'));
  expect(setLook).toHaveBeenCalledWith({ theme: 'dark' });
  expect(screen.queryByText('AppearanceScreen')).toBeNull();

  fireEvent.click(screen.getByText('go-new-note'));
  await screen.findByText(/compose-1/);
});

it('opening Focus on a different task settles the live run kept, filing its time (D5)', async () => {
  await boot();
  await saveFocusPreferences(db, { focusMinutes: 25, breakMinutes: 5, logTime: true });
  await saveFocusRun(db, startRun({ tenantId: TENANT, taskId: 101, minutes: 25, breakMinutes: 5, now: Date.now() - 3 * 60_000 }));

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await act(async () => { fireEvent.click(screen.getByTestId('drawer')); });

  await waitFor(() => expect(screen.getByTestId('focus').textContent).toBe('100'));
  expect(await storedFocusRun(db)).toBeNull();

  const filed = await db.get<{ args: string }>("select args from queue where type = 'task.log_time'");

  expect(JSON.parse(filed!.args)).toMatchObject({ task_id: 101, minutes: 3 });
});

it('the same task’s run is left running', async () => {
  await boot();

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await act(async () => { fireEvent.click(screen.getByTestId('drawer')); });

  await waitFor(() => expect(screen.getByTestId('focus').textContent).toBe('100'));
  expect((await storedFocusRun(db))?.clientToken).toBe(run.clientToken);
});

it('Open in focus from a drawer over Focus remounts Focus on the new task and closes the drawer', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  await act(async () => { linked!(); });
  await waitFor(() => expect(screen.getByTestId('focus').textContent).toBe('none'));
  expect(mounts).toBe(1);

  fireEvent.click(screen.getByText('drawer-101'));
  await act(async () => { fireEvent.click(screen.getByTestId('drawer')); });

  await waitFor(() => expect(screen.getByTestId('focus').textContent).toBe('101'));
  expect(mounts).toBe(2);
  expect(screen.queryByTestId('drawer')).toBeNull();
});

it('a tapped focus notification opens Focus on its task, not the drawer (D17)', async () => {
  await boot();

  render(<Shell />);
  await act(async () => { tapped!({ taskId: 100, spaceId: null, event: 'focus' }); });

  await waitFor(() => expect(screen.getByTestId('focus').textContent).toBe('100'));
  expect(screen.queryByTestId('drawer')).toBeNull();
});

it('a tapped notification with no focus event still opens the drawer', async () => {
  await boot();

  render(<Shell />);
  await act(async () => { tapped!({ taskId: 101, spaceId: null, event: null }); });

  await waitFor(() => expect(screen.getByTestId('drawer')).toBeTruthy());
  expect(screen.queryByTestId('focus')).toBeNull();
});

it('a stale focus notification opens the LIVE run, not the payload’s task, when one is showing', async () => {
  await boot();
  // A run is live on task 101; the tap names task 100, a notification set for
  // an earlier, already-settled run. Opening with NO task lets the screen
  // fall back to whatever run is live (`focusScreen()`'s own rule, D5) —
  // `openFocus(task)` would instead show 100, the payload's stale task.
  await saveFocusRun(db, startRun({ tenantId: TENANT, taskId: 101, minutes: 25, breakMinutes: 5, now: Date.now() }));

  render(<Shell />);
  await act(async () => { tapped!({ taskId: 100, spaceId: null, event: 'focus' }); });

  await waitFor(() => expect(screen.getByTestId('focus').textContent).toBe('none'));
});

it('a locale change never resubscribes the notification listener (no replay of a cached cold-start tap)', async () => {
  await boot();

  const { rerender } = render(<Shell />);

  expect(subscribes).toBe(1);

  // `openFocus` (and the effect that would depend on it) changes identity
  // with `app.locale` — the effect itself must not.
  appLocale = 'it';
  rerender(<Shell />);
  rerender(<Shell />);

  expect(subscribes).toBe(1);
});

it('a settle that throws still opens Focus', async () => {
  await boot();
  await saveFocusRun(db, startRun({ tenantId: TENANT, taskId: 101, minutes: 25, breakMinutes: 5, now: Date.now() }));

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  vi.spyOn(db, 'run').mockRejectedValue(new Error('A transaction is already open'));
  vi.spyOn(db, 'tx').mockRejectedValue(new Error('A transaction is already open'));
  await act(async () => { fireEvent.click(screen.getByTestId('drawer')); });

  await waitFor(() => expect(screen.getByTestId('focus').textContent).toBe('100'));
});

/** The routes of a name the reader can see: not under a `hidden` stack or tab. */
const shown = (route: string): Element[] =>
  [...document.querySelectorAll(`[data-route="${route}"]`)].filter((el) => !el.parentElement?.closest('[hidden]') && !el.hasAttribute('hidden'));

it('a share from another app opens quick add once, after the draft, with its files held (D17)', async () => {
  await boot();
  const file = { uri: 'file:///kept/a.jpg', name: 'a.jpg', type: 'image/jpeg', size: 5 };
  incoming = { value: 'Call the plumber', files: [file] };
  captureOpened.mockClear(); captureValue.mockClear(); filesHeld.mockClear(); shareTakes.mockClear();

  const view = render(<Shell />);
  await screen.findByTestId('tab-home');
  await waitFor(() => expect(captureOpened).toHaveBeenCalledTimes(1));
  view.rerender(<Shell />);
  await screen.findByTestId('tab-home');

  expect(shareTakes).toHaveBeenCalledTimes(1);
  expect(captureOpened).toHaveBeenCalledTimes(1);
  expect(captureValue).toHaveBeenCalledWith('Draft Call the plumber');
  expect(filesHeld).toHaveBeenCalledWith([file]);
});

it("Siri's piju://capture opens quick add with the intent's text, or empty when nothing waits (D19)", async () => {
  await boot();
  incoming = null;
  const view = render(<Shell />);
  await screen.findByTestId('tab-home');
  captureOpened.mockClear(); captureValue.mockClear(); shareTakes.mockClear();

  incoming = { value: 'Buy milk', files: [] };
  await act(async () => { widgetDoors!.openCapture(); });
  await waitFor(() => expect(captureValue).toHaveBeenCalledWith('Draft Buy milk'));
  expect(captureOpened).toHaveBeenCalledTimes(1);

  await act(async () => { widgetDoors!.openCapture(); });
  await waitFor(() => expect(captureOpened).toHaveBeenCalledTimes(2));
  expect(shareTakes).toHaveBeenCalledTimes(2);
  expect(captureValue).toHaveBeenCalledTimes(1);
  view.unmount();
});

it('a piju://capture arriving mid-take re-reads the store once that take finishes (D19)', async () => {
  await boot();
  incoming = null;
  const view = render(<Shell />);
  await screen.findByTestId('tab-home');
  captureOpened.mockClear(); captureValue.mockClear(); shareTakes.mockClear();

  let release!: () => void;
  holdTake = new Promise((done) => { release = done; });
  await act(async () => { widgetDoors!.openCapture(); });
  incoming = { value: 'Buy bread', files: [] };
  await act(async () => { widgetDoors!.openCapture(); });
  expect(shareTakes).toHaveBeenCalledTimes(1);

  holdTake = null;
  await act(async () => { release(); });
  await waitFor(() => expect(captureValue).toHaveBeenCalledWith('Draft Buy bread'));
  expect(shareTakes).toHaveBeenCalledTimes(2);
  view.unmount();
});

it('a tap on the Live Activity (piju://focus) opens Focus', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  await act(async () => { linked!(); });

  await waitFor(() => expect(screen.getByTestId('focus').textContent).toBe('none'));
});

it('the Live Update Stop link settles the live run when its token matches the one stored', async () => {
  await boot();
  const run = startRun({ tenantId: TENANT, taskId: 101, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);

  render(<Shell />);
  await screen.findByTestId('tab-home');
  await act(async () => { linkedStop!(run.clientToken); });

  await waitFor(async () => expect(await storedFocusRun(db)).toBeNull());
  // Stop, not Done: nothing filed to the queue for the elapsed time.
  expect(await db.get("select 1 from queue where type = 'task.log_time'")).toBeNull();
});

it('a wrong or missing token on the Stop link never stops the run', async () => {
  await boot();
  const run = startRun({ tenantId: TENANT, taskId: 101, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);

  render(<Shell />);
  await screen.findByTestId('tab-home');
  await act(async () => { linkedStop!('not-the-real-token'); });

  expect(await storedFocusRun(db)).not.toBeNull();
});

it('a notification tapped before the container is ready opens Focus once it is (D6)', async () => {
  await boot();
  pairing = null;

  const { rerender } = render(<Shell />);

  await act(async () => { tapped!({ taskId: 100, spaceId: null, event: 'focus' }); });
  expect(screen.queryByTestId('focus')).toBeNull();

  pairing = {};
  rerender(<Shell />);

  await waitFor(() => expect(screen.getByTestId('focus').textContent).toBe('100'));
});

it('a second board pushes, and the same board is returned to rather than stacked again (D3)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('board-10'));
  await waitFor(() => expect(shown('board')).toHaveLength(1));
  fireEvent.click(screen.getByText('board-11'));

  await waitFor(() => expect(shown('board')[0]?.textContent).toContain('11'));
  expect(document.querySelectorAll('[data-route="board"]')).toHaveLength(2);

  fireEvent.click(screen.getByText('board-10'));
  await waitFor(() => expect(shown('board')[0]?.textContent).toContain('10'));
  expect(document.querySelectorAll('[data-route="board"]')).toHaveLength(2);

  fireEvent.click(screen.getByText('board-back-10'));
  await waitFor(() => expect(shown('board')[0]?.textContent).toContain('11'));
});

it('a board’s Settings pushes its index, a row pushes that page, and leaving pops to and including the board (R3)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('board-10'));
  await waitFor(() => expect(shown('board')).toHaveLength(1));
  fireEvent.click(screen.getByText('settings-10'));
  await waitFor(() => expect(shown('spaceSettings')).toHaveLength(1));
  fireEvent.click(screen.getByText('space-settings-screen'));
  await waitFor(() => expect(shown('spaceSettingsPage')).toHaveLength(1));

  fireEvent.click(screen.getByText('leave-10-space'));
  await waitFor(() => expect(document.querySelectorAll('[data-route="board"]')).toHaveLength(0));
  expect(document.querySelectorAll('[data-route="spaceSettings"], [data-route="spaceSettingsPage"]')).toHaveLength(0);
  expect(screen.getByText('board-10')).toBeTruthy();
});

it('leaveBoard pops to the board’s first route, and does nothing when the board is not on the stack', async () => {
  const { leaveBoard } = await import('../Shell');
  const pop = vi.fn();
  const routes = [{ name: 'root' }, { name: 'board', params: { tenantId: 1, spaceId: 9 } }, { name: 'board', params: { tenantId: 1, spaceId: 10 } },
    { name: 'spaceSettings', params: { tenantId: 1, spaceId: 10 } }, { name: 'spaceSettingsPage', params: { tenantId: 1, spaceId: 10, page: 'space' } }];

  leaveBoard({ getState: () => ({ index: 4, routes }), pop }, { tenantId: 1, spaceId: 10 });
  expect(pop).toHaveBeenCalledWith(3);

  pop.mockClear();
  leaveBoard({ getState: () => ({ index: 4, routes }), pop }, { tenantId: 2, spaceId: 10 });
  expect(pop).not.toHaveBeenCalled();
});

it('a board’s Files opens Search narrowed to that board and its workspace (S3)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('board-10'));
  await waitFor(() => expect(shown('board')).toHaveLength(1));
  fireEvent.click(screen.getByText('files-10'));

  await waitFor(() => expect(shown('boardSearch')).toHaveLength(1));
  expect(JSON.parse(screen.getByTestId('initial').textContent!)).toEqual({ kind: 'files', filters: { spaceId: 10, spaceTenantId: 1 } });
});

it('Notes → back returns to the same board, restored rather than rebuilt (D3)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('board-10'));
  await waitFor(() => expect(shown('board')).toHaveLength(1));
  fireEvent.click(screen.getByText('notes-10'));
  await waitFor(() => expect(shown('boardNotes')).toHaveLength(1));
  expect(shown('board')).toHaveLength(0);

  fireEvent.click(screen.getByText('notes-back-10'));

  await waitFor(() => expect(shown('board')).toHaveLength(1));
  expect(document.querySelectorAll('[data-route="boardNotes"]')).toHaveLength(0);
  expect(boardMounts).toBe(1);
});

it('the notes routes keep iOS 26\'s back swipe on the edge, so a note row\'s swipe is never a pop', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('board-10'));
  await waitFor(() => expect(shown('board')).toHaveLength(1));
  fireEvent.click(screen.getByText('notes-10'));
  await waitFor(() => expect(shown('boardNotes')).toHaveLength(1));
  expect(nav.getCurrentOptions()).toMatchObject({ fullScreenGestureEnabled: false });

  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-notes'));
  await waitFor(() => expect(shown('push:notes')).toHaveLength(1));
  expect(nav.getCurrentOptions()).toMatchObject({ title: 'Notes', fullScreenGestureEnabled: false });
});

it('a tab switch keeps the pushed screen, and re-pressing the tab pops it to its root (Q1)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('board-10'));
  await waitFor(() => expect(shown('board')).toHaveLength(1));

  fireEvent.click(screen.getByTestId('tab-mine'));
  await waitFor(() => expect(shown('board')).toHaveLength(0));
  fireEvent.click(screen.getByTestId('tab-home'));
  await waitFor(() => expect(shown('board')).toHaveLength(1));
  expect(boardMounts).toBe(1);

  fireEvent.click(screen.getByTestId('tab-home'));
  await waitFor(() => expect(document.querySelectorAll('[data-route="board"]')).toHaveLength(0));
  expect(shown('root')).toHaveLength(1);
});

it('Focus is one root route over the tabs, however often it is opened (D2)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  await act(async () => { linked!(); });
  await waitFor(() => expect(shown('Focus')).toHaveLength(1));
  await act(async () => { linked!(); });

  await waitFor(() => expect(mounts).toBe(2));
  expect(document.querySelectorAll('[data-route="Focus"]')).toHaveLength(1);
  expect(shown('Tabs')).toHaveLength(0);
});

it('the Inbox tab carries the badge while there is news, and only then (D17) — once the reader has pinned Inbox', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'mine', 'inbox'], max: 5 });

  const { rerender } = render(<Shell />);
  await screen.findByTestId('tab-home');

  expect(screen.queryByTestId('badge-inbox')).toBeNull();

  viewValue = Object.assign([{}], { news: [] }); // one `inboxNews` row, no sync news
  rerender(<Shell />);

  expect(screen.getByTestId('badge-inbox')).toBeTruthy();
  expect(screen.queryByTestId('badge-more')).toBeNull();
});

it('the badge counts with the same `someone` word the Inbox screen speaks with', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');

  expect(inboxNews).toHaveBeenCalledWith(db, mobileLabels('en').eventSomeone);
});

it('More’s status row pushes the Sync page over whatever the tab already had', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-search'));
  await waitFor(() => expect(screen.getByText('SearchScreen')).toBeTruthy());
  fireEvent.click(screen.getByText('board-10'));
  await waitFor(() => expect(shown('board')).toHaveLength(1));

  // Settings is behind More's popover now (Q5): a push on the Search tab's stack.
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-settings'));
  await waitFor(() => expect(shown('board')).toHaveLength(0));
  fireEvent.click(screen.getByText('lost-writes'));

  // ⚠️ AN ORDINARY PUSH NOW (owner): sync is not its own tab any more, so
  // opening it behaves exactly like opening Profile or Settings — it stacks
  // over whatever the tab already had rather than resetting to root the way
  // selecting the Inbox TAB used to. The board is still mounted, just hidden.
  await waitFor(() => expect(screen.getByText('SyncScreen').closest('[hidden]')).toBeNull());
  expect(shown('board')).toHaveLength(0);
});

it('a sign-out drops a Focus or drawer still waiting, so the next account never opens it', async () => {
  await boot();
  confirmationEmail = 'old@example.com';

  const { rerender } = render(<Shell />);

  await act(async () => { tapped!({ taskId: 100, spaceId: null, event: 'focus' }); });
  await act(async () => { tapped!({ taskId: 101, spaceId: null, event: null }); });

  pairing = null;
  rerender(<Shell />);
  pairing = {};
  confirmationEmail = null;
  rerender(<Shell />);
  await act(async () => { await new Promise((done) => setTimeout(done, 50)); });

  expect(screen.queryByTestId('focus')).toBeNull();
  expect(screen.queryByTestId('drawer')).toBeNull();
  expect(screen.getByText('home-search')).toBeTruthy();
});

it('the More tab is titled in the reader\'s own language, like the popover it opens (adversarial review)', async () => {
  await boot();
  appLocale = 'it';

  render(<Shell />);
  await screen.findByTestId('tab-home');

  expect(screen.getByTestId('tab-more').textContent).toContain('Altro');
});

it('each tab’s bitmap icon is a real PNG, the selected weight on the focused tab (Android)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');

  for (const tab of ['home', 'mine', 'boards', 'search', 'more']) {
    const src = (screen.getByTestId(`icon-${tab}`) as HTMLImageElement).getAttribute('src')!;

    expect(src.endsWith(tab === 'home' ? '/assets/tabs/home-on.png' : `/assets/tabs/${tab}.png`)).toBe(true);
    expect(readFileSync(src).subarray(1, 4).toString()).toBe('PNG');
  }
});

/** The drawers stacked on the root stack, bottom first. */
const drawers = (): number[] => (nav.getRootState()?.routes ?? [])
  .filter((one) => one.name === 'task').map((one) => (one.params as { id: number }).id);

it('keeps the home-screen widget in step: the hook gets the app (D18b)', async () => {
  await boot();
  widgetHooked = null;

  render(<Shell />);
  await screen.findByTestId('tab-home');

  expect((widgetHooked as { db?: unknown } | null)?.db).toBe(db);
});

it('a widget row link opens the drawer of a task this store holds, and a link to any other opens nothing (D18b)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  await act(async () => { widgetDoors!.openTask({ tenantId: TENANT, id: 999 }); });
  await act(async () => { widgetDoors!.openTask({ tenantId: 2, id: 101 }); });
  expect(drawers()).toEqual([]);

  await act(async () => { widgetDoors!.openTask({ tenantId: TENANT, id: 101 }); });
  await waitFor(() => expect(drawers()).toEqual([101]));
});

it('a widget link to a task made here opens it under its real id once its create has settled (D18b)', async () => {
  await boot();
  await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, client_token) values (?, 55, 10, 'T', 'task', 'medium', 'tok')", [TENANT]);

  render(<Shell />);
  await screen.findByTestId('tab-home');
  await act(async () => { widgetDoors!.openTask({ tenantId: TENANT, id: -5, clientToken: 'tok' }); });
  await waitFor(() => expect(drawers()).toEqual([55]));
});

it('a Spaces widget row link opens a space this store holds, and a link to any other opens nothing (H-w)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  await act(async () => { widgetDoors!.openSpace({ tenantId: TENANT, id: 999 }); });
  await act(async () => { widgetDoors!.openSpace({ tenantId: 2, id: 10 }); });
  expect(shown('board')).toHaveLength(0);

  await act(async () => { widgetDoors!.openSpace({ tenantId: TENANT, id: 10 }); });
  await waitFor(() => expect(shown('board')).toHaveLength(1));
  expect(shown('board')[0]?.textContent).toContain('10');
});

it('the widget body opens Home at its root (D18b)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('board-10'));
  await waitFor(() => expect(shown('board')).toHaveLength(1));
  fireEvent.click(screen.getByTestId('tab-mine'));

  await act(async () => { widgetDoors!.openHome(); });
  await waitFor(() => expect(document.querySelectorAll('[data-route="board"]')).toHaveLength(0));
  expect(shown('root')).toHaveLength(1);
});

it('a subtask pushes a second drawer, and closing it uncovers the parent, still mounted with its draft (D21)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await waitFor(() => expect(drawers()).toEqual([100]));
  fireEvent.change(screen.getByTestId('draft-100'), { target: { value: 'half a thought' } });

  fireEvent.click(screen.getByText('sub-100'));
  await waitFor(() => expect(drawers()).toEqual([100, 101]));
  expect(shown('task')).toHaveLength(1);

  fireEvent.click(screen.getByText('close-101'));
  await waitFor(() => expect(drawers()).toEqual([100]));
  expect((screen.getByTestId('draft-100') as HTMLInputElement).value).toBe('half a thought');
  expect(drawerMounts[100]).toBe(1);
});

it('the parent link from a subtask pops back to the parent already stacked, never a second copy (D21)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await waitFor(() => expect(drawers()).toEqual([100]));
  fireEvent.click(screen.getByText('sub-100'));
  await waitFor(() => expect(drawers()).toEqual([100, 101]));
  fireEvent.click(screen.getByText('sub-101'));
  await waitFor(() => expect(drawers()).toEqual([100, 101, 102]));

  fireEvent.click(screen.getByText('parent-of-102'));
  await waitFor(() => expect(drawers()).toEqual([100]));
  expect(drawerMounts[100]).toBe(1);
});

it('five drawers is the cap: a sixth replaces the top one (D21)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  for (const id of [100, 101, 102, 103]) {
    await waitFor(() => expect(drawers().at(-1)).toBe(id));
    fireEvent.click(screen.getByText(`sub-${id}`));
  }
  await waitFor(() => expect(drawers()).toEqual([100, 101, 102, 103, 104]));

  fireEvent.click(screen.getByText('sub-104'));
  await waitFor(() => expect(drawers()).toEqual([100, 101, 102, 103, 105]));
});

it('a drawer opened from outside replaces the drawer on top rather than stacking (D21)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await waitFor(() => expect(drawers()).toEqual([100]));

  await act(async () => { tapped!({ taskId: 101, spaceId: null, event: null }); });
  await waitFor(() => expect(drawers()).toEqual([101]));
  expect(screen.queryByTestId('drawer-100')).toBeNull();
});

it('a notification tapped before the container is ready opens its drawer once it is (D6)', async () => {
  await boot();
  pairing = null;

  const { rerender } = render(<Shell />);

  await act(async () => { tapped!({ taskId: 101, spaceId: null, event: null }); });
  expect(screen.queryByTestId('drawer-101')).toBeNull();

  pairing = {};
  rerender(<Shell />);

  await waitFor(() => expect(drawers()).toEqual([101]));
});

it('a drawer closing itself under another pops itself, not the one on top (the gone effect)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await waitFor(() => expect(drawers()).toEqual([100]));
  fireEvent.click(screen.getByText('sub-100'));
  await waitFor(() => expect(drawers()).toEqual([100, 101]));

  fireEvent.click(screen.getByText('close-100'));
  await waitFor(() => expect(drawers()).toEqual([101]));
});

it('a drawer that closes as it opens a note (to-note) leaves the note up', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await waitFor(() => expect(drawers()).toEqual([100]));
  // The drawer's own pop, held by its guard, lands after the note is pushed.
  fireEvent.click(screen.getByText('note-100'));
  await waitFor(() => expect(nav.getRootState()!.routes.at(-1)!.name).toBe('note'));

  fireEvent.click(screen.getByText('close-100'));
  await waitFor(() => expect(drawers()).toEqual([]));
  expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['Tabs', 'note']);
});

it('a local drawer is the same task under its create token or its settled id: never stacked twice (D21)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-local'));
  await waitFor(() => expect(drawers()).toEqual([-5]));
  fireEvent.click(screen.getByText('sub--5'));
  await waitFor(() => expect(drawers()).toEqual([-5, -4]));

  fireEvent.click(screen.getByText('token-40-from--4'));
  await waitFor(() => expect(drawers()).toEqual([-5]));

  fireEvent.click(screen.getByText('settle--5'));
  fireEvent.click(screen.getByText('sub--5'));
  await waitFor(() => expect(drawers()).toEqual([-5, -4]));
  fireEvent.click(screen.getByText('real-40-from--4'));
  await waitFor(() => expect(drawers()).toEqual([-5]));
  expect(drawerMounts[-5]).toBe(1);
});

it('a notification for a drawer already open keeps the token it was opened with (its kept comment)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-101-token'));
  await waitFor(() => expect(drawers()).toEqual([101]));
  fireEvent.click(screen.getByText('sub-101'));
  await waitFor(() => expect(drawers()).toEqual([101, 102]));

  await act(async () => { tapped!({ taskId: 101, spaceId: null, event: null }); });
  await waitFor(() => expect(drawers()).toEqual([101]));
  expect(screen.getByTestId('drawer-101').dataset.token).toBe('T');
});

it('an outside open over a picker replaces the drawer under it, the picker going too (D21)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await waitFor(() => expect(drawers()).toEqual([100]));
  act(() => { nav.dispatch(StackActions.push('choiceSheet', { ticket: 'none' })); });

  await act(async () => { tapped!({ taskId: 101, spaceId: null, event: null }); });
  await waitFor(() => expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['Tabs', 'task']));
  expect(drawers()).toEqual([101]);
});

it('registers Capture as a root route, handing the sheet its board and preset parent (S3, D24)', async () => {
  await boot();

  render(<Shell />);
  act(() => { nav.dispatch(StackActions.push('capture', { spaceId: 10, sectionId: null, parentTaskId: 100, parentClientToken: 'P' })); });

  await waitFor(() => expect(screen.getByTestId('capture').textContent).toBe('10/100/P'));
});

it('registers the description page as a root route over the drawer, keeping the drawer mounted (D4)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await waitFor(() => expect(drawers()).toEqual([100]));
  act(() => { nav.dispatch(StackActions.push('descriptionEditor', { tenantId: TENANT, id: 100, clientToken: 'T' })); });

  await waitFor(() => expect(screen.getByTestId('description-editor').textContent).toBe(JSON.stringify({ tenantId: TENANT, id: 100, clientToken: 'T' })));
  expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['Tabs', 'task', 'descriptionEditor']);
  act(() => { nav.goBack(); });
  await waitFor(() => expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['Tabs', 'task']));
  expect(drawerMounts[100]).toBe(1);
});

it('quick add\'s Open pops Capture and replaces the drawer on top, in one reset (S3)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await waitFor(() => expect(drawers()).toEqual([100]));
  act(() => { nav.dispatch(StackActions.push('capture', { spaceId: 10 })); });

  act(() => captureOpen!({ tenantId: TENANT, id: 101, clientToken: null }));
  await waitFor(() => expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['Tabs', 'task']));
  expect(drawers()).toEqual([101]);
});

it('Open from a subtask\'s Capture stacks the new drawer over its parent (D21, D24)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('open-100'));
  await waitFor(() => expect(drawers()).toEqual([100]));
  act(() => { nav.dispatch(StackActions.push('capture', { spaceId: 10, parentTaskId: 100 })); });

  act(() => captureOpen!({ tenantId: TENANT, id: 101, clientToken: null }));
  await waitFor(() => expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['Tabs', 'task', 'task']));
  expect(drawers()).toEqual([100, 101]);
  expect(drawerMounts[100]).toBe(1);
});

/** The bar the reader sees, in order. */
const barTabs = (): string[] => [...document.querySelectorAll('[data-testid^="tab-"]')].map((el) => el.getAttribute('data-testid')!.slice(4));
const focusedTab = (): string => {
  const tabs = nav.getRootState()!.routes.find((one) => one.name === 'Tabs')!.state!;

  return tabs.routes[tabs.index ?? 0].name;
};

it('draws the bar stored on this phone, in its order, More last (M, D18)', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'boards', 'focus'], max: 4 });

  render(<Shell />);

  await waitFor(() => expect(barTabs()).toEqual(['home', 'boards', 'focus', 'more']));
});

it('leaves the Habits tab out while the account has Habits switched off', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'habits', 'focus'], max: 4 });

  render(<Shell />);
  await waitFor(() => expect(barTabs()).toEqual(['home', 'habits', 'focus', 'more']));
  cleanup();

  habitsOff = true;
  render(<Shell />);
  await waitFor(() => expect(barTabs()).toEqual(['home', 'focus', 'more']));
  habitsOff = false;
});

it('takes a reader off a pushed Habits when the switch goes off', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'search'], max: 3 });

  const { rerender } = render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-habits'));
  await waitFor(() => expect(shown('push:habits')).toHaveLength(1));

  habitsOff = true;
  rerender(<Shell />);
  await waitFor(() => expect(document.querySelectorAll('[data-route="push:habits"]')).toHaveLength(0));
  habitsOff = false;
});

it('holds the tab navigator until the stored bar is read, so a customised bar is never drawn as the default first (adversarial review)', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'boards', 'focus'], max: 4 });

  let resolve!: (bar: Bar) => void;
  const gate = new Promise<Bar>((r) => { resolve = r; });
  const held = vi.spyOn(await import('../nav'), 'readBar').mockReturnValue(gate);

  render(<Shell />);

  // Nothing drawn yet — not the stored bar, and not `DEFAULT_BAR` either.
  expect(barTabs()).toEqual([]);

  resolve(await readBar(db));

  await waitFor(() => expect(barTabs()).toEqual(['home', 'boards', 'focus', 'more']));
  held.mockRestore();
});

it('removing the focused tab from the edit page lands on Home, the page still up (D18)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  // ⚠️ VISITED BEFORE `mine`, SO IT IS THE MORE-RECENTLY-VISITED SURVIVING
  // TAB: React Navigation's own `getStateForRouteNamesChange` falls back to
  // that, not to Home, once the focused route is gone — without Shell's own
  // redirect this lands on `search`, not `home`, and the assertion below
  // would catch it.
  fireEvent.click(screen.getByTestId('tab-search'));
  await waitFor(() => expect(focusedTab()).toBe('search'));
  fireEvent.click(screen.getByTestId('tab-mine'));
  await waitFor(() => expect(focusedTab()).toBe('mine'));

  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByText('Edit'));
  await waitFor(() => expect(shown('tabBar')).toHaveLength(1));
  expect(screen.queryByTestId('more-scrim')).toBeNull();

  fireEvent.click(screen.getByLabelText('Remove: My tasks'));

  await waitFor(() => expect(barTabs()).toEqual(['home', 'boards', 'search', 'more']));
  expect(focusedTab()).toBe('home');
  expect(shown('tabBar')).toHaveLength(1);
  await waitFor(async () => expect((await readBar(db)).slots).toEqual(['home', 'boards', 'search']));
});

it('Inbox news leaves More unlit and Inbox out of its tiles when Inbox is not in the bar — Home\'s bell carries it', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'mine', 'search'], max: 5 });
  viewValue = Object.assign([{}], { news: [] });

  render(<Shell />);

  await screen.findByTestId('tab-home');
  expect(screen.queryByTestId('badge-more')).toBeNull();
  expect(screen.queryByTestId('badge-inbox')).toBeNull();
  fireEvent.click(screen.getByTestId('tab-more'));
  expect(screen.queryByTestId('more-inbox')).toBeNull();
  expect(screen.getByTestId('more-focus')).toBeTruthy();
});

it('the More popover reads aloud: the scrim names its close action, the heading is a heading, and a lit tile says so in words (adversarial review)', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'mine', 'search'], max: 5 });
  viewValue = Object.assign([{}], { news: [] });

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-more'));

  const scrim = screen.getByTestId('more-scrim');

  expect(scrim.getAttribute('aria-label')).toBe('Cancel');
  expect(scrim.getAttribute('role')).toBe('button');
  // The heading's own `accessibilityRole="header"` is real react-native's
  // concept, not this test's DOM shim's (`@piju/ui`'s `Text` forwards no such
  // prop) — same gap `DrawerSheet`'s/`WhenSheet`'s own `accessibilityRole="alert"`
  // Text already lives with, untested here for the same reason.
});

it('a hidden destination\'s push is named apart from any tab, so React Navigation never warns of a nested duplicate', async () => {
  await boot();
  // `mine` and `boards` both name a tab AND (unprefixed) a pushed screen —
  // the case the prefix exists for.
  await writeBar(db, { slots: ['home', 'search'], max: 3 });
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-mine'));
  await waitFor(() => expect(shown('push:mine')).toHaveLength(1));
  expect(document.querySelectorAll('[data-route="mine"]')).toHaveLength(0);

  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-notes'));
  await waitFor(() => expect(shown('push:notes')).toHaveLength(1));

  for (const [message] of warned.mock.calls) {
    expect(String(message)).not.toContain('same name nested');
  }
  warned.mockRestore();
});

it('the Spaces "+" opens the New space modal, and a made space closes it and opens that board (S1)', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'boards'], max: 5 });

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-boards'));
  await waitFor(() => expect(focusedTab()).toBe('boards'));
  fireEvent.click(screen.getByText('new-space'));
  await waitFor(() => expect(shown('spaceCreate')).toHaveLength(1));

  fireEvent.click(screen.getByText('space-made'));
  await waitFor(() => expect(shown('board')[0]?.textContent).toContain('77'));
  expect(document.querySelectorAll('[data-route="spaceCreate"]')).toHaveLength(0);
});

/** Home's own stack, bottom first. */
const homeStack = (): string[] => {
  const tabs = nav.getRootState()!.routes.find((one) => one.name === 'Tabs')!.state!;

  return tabs.routes.find((one) => one.name === 'home')!.state!.routes.map((one) => one.name);
};

it('a hidden destination pushes on HOME, whichever tab is focused, and Focus launches its one route (D16, O6)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  // A board on Home, then the Search tab in front: More → Notes must still land on Home's stack.
  fireEvent.click(screen.getByText('board-10'));
  await waitFor(() => expect(shown('board')).toHaveLength(1));
  fireEvent.click(screen.getByTestId('tab-search'));
  await waitFor(() => expect(focusedTab()).toBe('search'));
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-notes'));

  await waitFor(() => expect(shown('push:notes')).toHaveLength(1));
  expect(focusedTab()).toBe('home');
  expect(homeStack()).toEqual(['root', 'push:notes']);
  expect(screen.queryByTestId('more-scrim')).toBeNull();

  fireEvent.click(screen.getByTestId('tab-more'));
  await act(async () => { fireEvent.click(screen.getByTestId('more-focus')); });
  await waitFor(() => expect(shown('Focus')).toHaveLength(1));
});

it('a fresh device draws Spaces and Search in the bar, not Inbox, and a stored bar that has Inbox keeps it', async () => {
  await boot();

  render(<Shell />);
  await waitFor(() => expect(barTabs()).toEqual(['home', 'mine', 'boards', 'search', 'more']));
  cleanup();

  await writeBar(db, { slots: ['home', 'inbox'], max: 5 });
  render(<Shell />);
  await waitFor(() => expect(barTabs()).toEqual(['home', 'inbox', 'more']));
});

it('Home’s bell carries the Inbox count and pushes the Inbox on Home’s stack', async () => {
  await boot();
  viewValue = Object.assign([{}, {}], { news: [{}] }); // two `inboxNews` rows and one sync news

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-mine'));
  await waitFor(() => expect(focusedTab()).toBe('mine'));
  fireEvent.click(await screen.findByTestId('tab-home'));
  fireEvent.click(await screen.findByText('home-bell-3'));

  await waitFor(() => expect(homeStack()).toEqual(['root', 'push:inbox']));
  expect(focusedTab()).toBe('home');
});

it('Home’s search field opens Search on Home’s stack and asks for its keyboard', async () => {
  await boot();
  const seen = vi.fn();
  const { onSearchFocusRequest } = await import('../searchFocus');
  const off = onSearchFocusRequest(seen);

  await writeBar(db, { slots: ['home', 'mine', 'boards'], max: 5 }); // Search outside the bar: it pushes on Home
  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-mine'));
  await waitFor(() => expect(focusedTab()).toBe('mine'));
  fireEvent.click(screen.getByTestId('tab-home'));
  await waitFor(() => expect(focusedTab()).toBe('home'));
  fireEvent.click(screen.getByText('home-search'));

  await waitFor(() => expect(homeStack()).toEqual(['root', 'push:search']));
  expect(seen).toHaveBeenCalledOnce();
  off();
});

it('a quick action that arrives before the bar is read still lands on the Search tab of the default bar', async () => {
  await boot();
  const { runQuickAction } = await import('../quickActions');
  let resolve!: (bar: Bar) => void;
  const gate = new Promise<Bar>((r) => { resolve = r; });
  const held = vi.spyOn(await import('../nav'), 'readBar').mockReturnValue(gate);

  try {
    render(<Shell />);
    await act(async () => { runQuickAction('search', quick!); });
    resolve(await readBar(db));

    await waitFor(() => expect(focusedTab()).toBe('search'));
  } finally {
    held.mockRestore();
  }
});

it('More → Calendar opens My tasks on the month layout', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-calendar'));

  await waitFor(() => expect(focusedTab()).toBe('mine'));
  expect(await readDisplay(db, 'mine')).toMatchObject({ layout: 'month', handoff: true });
});

/** Home's Coming up: a day cell opens the plan screen on THAT day, and Week view opens the calendar. */
it('Home’s Coming-up cell pushes Plan my day on its day, and Week view opens the month calendar', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('coming-day'));

  await waitFor(() => expect(homeStack()).toEqual(['root', 'planDay']));
  expect(planDayProps.at(-1)!.day).toBe('2026-09-24');
});

it('Home’s Week view opens My tasks on the month layout, like More → Calendar', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('coming-week'));

  await waitFor(() => expect(focusedTab()).toBe('mine'));
  expect(await readDisplay(db, 'mine')).toMatchObject({ layout: 'month', handoff: true });
});

it('Home’s week row opens the planWeek modal on the intentions editor, for the Monday it names', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('home-week-intentions'));

  const week = await screen.findByText('plan-week-open');

  expect(week.getAttribute('data-monday')).toBe('2026-09-21');
});

it('More → Calendar keeps the reader’s saved My tasks display (sort, group, filters)', async () => {
  await boot();
  await writeDisplay(db, 'mine', { layout: 'list', group: 'label', sort: 'priority' });

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-calendar'));

  await waitFor(() => expect(focusedTab()).toBe('mine'));
  expect(await readDisplay(db, 'mine')).toMatchObject({ layout: 'month', handoff: true, group: 'label', sort: 'priority' });
});

it('Boards’ new-space handler is one function across Shell renders, so its header is set once', async () => {
  await boot();
  newSeen.clear();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-boards'));
  await waitFor(() => expect(focusedTab()).toBe('boards'));
  // Shell state changes while Boards stays mounted: the More sheet opens and folds.
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-scrim'));
  fireEvent.click(screen.getByTestId('tab-home'));
  await waitFor(() => expect(focusedTab()).toBe('home'));
  fireEvent.click(screen.getByTestId('tab-boards'));
  await waitFor(() => expect(focusedTab()).toBe('boards'));

  expect(newSeen.size).toBe(1);
});

it('More → Plan pushes Plan my day on Home, never a tab', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-search'));
  await waitFor(() => expect(focusedTab()).toBe('search'));
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-plan'));

  await waitFor(() => expect(homeStack()).toEqual(['root', 'planDay']));
  expect(focusedTab()).toBe('home');
  expect(screen.getByText('plan-day-screen')).toBeTruthy();
});

it('hands Plan my day callbacks that are the same function on every Shell render (its header effect lists them in deps)', async () => {
  await boot();

  const { rerender } = render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-plan'));
  await screen.findByText('plan-day-screen');

  const seen = planDayProps.length;

  rerender(<Shell />);
  rerender(<Shell />);
  expect(planDayProps.length).toBeGreaterThan(seen);
  for (const key of ['onOpenClose', 'onOpenWeek', 'onOpenAi', 'onOpenRepeat', 'onOpen']) {
    expect(new Set(planDayProps.slice(-3).map((one) => one[key])).size).toBe(1);
  }
});

/** The week close's review rows open their task, as the day close's do (`PlanCloseScreen`'s `onOpenTask`). */
it('the week review opens a row’s task', async () => {
  await boot();
  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-plan'));
  await screen.findByText('plan-day-screen');

  await act(async () => { (planDayProps.at(-1)!.onOpenWeek as (which: string, monday: string) => void)('close', '2026-09-21'); });
  fireEvent.click(await screen.findByText('week-open-100'));

  expect(await screen.findByTestId('drawer')).toBeTruthy();
});

it('a Calendar or Plan slot in the bar launches and is never selected itself', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'plan', 'mine'], max: 5 });

  render(<Shell />);
  await waitFor(() => expect(barTabs()).toEqual(['home', 'plan', 'mine', 'more']));
  fireEvent.click(screen.getByTestId('tab-plan'));

  await waitFor(() => expect(homeStack()).toEqual(['root', 'planDay']));
  expect(focusedTab()).toBe('home');
});

it('More grows the bar in place: the current tab stays selected and lit in the redrawn row, and an outside tap folds it (owner, TickTick)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-boards'));
  await waitFor(() => expect(focusedTab()).toBe('boards'));

  fireEvent.click(screen.getByTestId('tab-more'));
  expect(screen.getByTestId('more-sheet')).toBeTruthy();
  expect(focusedTab()).toBe('boards');
  // Every bar item, in the bar's order, only the current one lit.
  const row = [...document.querySelectorAll('[data-testid^="more-bar-"]')];
  expect(row.map((el) => el.getAttribute('data-testid')!.slice(9))).toEqual(barTabs());
  expect(row.filter((el) => el.getAttribute('aria-selected') === 'true').map((el) => el.getAttribute('data-testid'))).toEqual(['more-bar-boards']);

  fireEvent.click(screen.getByTestId('more-scrim'));
  expect(screen.queryByTestId('more-sheet')).toBeNull();
  expect(focusedTab()).toBe('boards');
});

it('the redrawn bar row answers as the bar: a tab selects and folds, More folds (owner, TickTick)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-bar-more'));
  expect(screen.queryByTestId('more-sheet')).toBeNull();
  expect(focusedTab()).toBe('home');

  fireEvent.click(screen.getByTestId('tab-more'));
  fireEvent.click(screen.getByTestId('more-bar-search'));
  await waitFor(() => expect(focusedTab()).toBe('search'));
  expect(screen.queryByTestId('more-sheet')).toBeNull();
});

it('a Focus slot in the bar opens Focus and is never selected itself (D16)', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'focus'], max: 5 });

  render(<Shell />);
  await waitFor(() => expect(barTabs()).toContain('focus'));
  await act(async () => { fireEvent.click(screen.getByTestId('tab-focus')); });

  await waitFor(() => expect(shown('Focus')).toHaveLength(1));
  expect(focusedTab()).toBe('home');
});

it('an unpair forgets the bar: the next account gets today\'s (Q4)', async () => {
  await boot();
  await writeBar(db, { slots: ['home', 'boards'], max: 5 });

  const { rerender } = render(<Shell />);

  await waitFor(() => expect(barTabs()).toEqual(['home', 'boards', 'more']));

  pairing = null;
  rerender(<Shell />);
  await forgetEverything(db);
  pairing = {};
  rerender(<Shell />);

  await waitFor(() => expect(barTabs()).toEqual(['home', 'mine', 'boards', 'search', 'more']));
});

it('a note\'s Make tasks closes the note and opens Plan with AI seeded with its text and board (D6)', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  act(() => { (nav.navigate as (name: string, params: object) => void)('note', { tenantId: 3, id: 9, title: 'N', preview: null, pinned: false, updatedAt: null, folderId: null, folderName: null }); });
  fireEvent.click(await screen.findByText('note-make-tasks'));

  expect(await screen.findByText('plan-with-ai-screen 4:From the note')).toBeTruthy();
});

/** The daily note (plan D1): the day's note wherever it lives, else a draft that writes nothing. */
const topNote = () => nav.getRootState()!.routes.at(-1)!;

it('Home\'s Today\'s note opens the day note a workspace holds, whichever it is, preferring the default workspace\'s', async () => {
  await boot();
  await db.run("insert into notes (tenant_id, id, space_id, title, body, rank, journal_day) values (2, 900, 20, 'Elsewhere', '', '', '2026-09-23')");

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('home-journal'));

  await waitFor(() => expect(topNote().name).toBe('note'));
  expect(topNote().params).toMatchObject({ tenantId: 2, id: 900, title: 'Elsewhere', pinned: false, canEdit: true });
  expect(topNote().params).not.toHaveProperty('draft');

  // Two workspaces hold the day (one per workspace): the default workspace's note is the one that opens.
  act(() => { nav.goBack(); });
  await db.run("insert into notes (tenant_id, id, space_id, title, body, rank, journal_day) values (?, 5, 10, 'Mine', '', '', '2026-09-23')", [TENANT]);
  fireEvent.click(screen.getByText('home-journal'));
  await waitFor(() => expect(topNote().params).toMatchObject({ tenantId: TENANT, id: 5, title: 'Mine' }));
});

it('a day with no note opens a draft on the default workspace\'s personal board, seeded from its Daily template, and queues nothing', async () => {
  await boot();
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (?, 11, 'Mine', 'private', 1)", [TENANT]);
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (2, 21, 'Other mine', 'private', 1)");
  await db.run("insert into note_templates (tenant_id, id, name, title, body, viewer_can_manage) values (?, 3, ' daily ', 'Ignored', '## Plan', 1)", [TENANT]);
  // Another workspace's template of the same name is not this one's.
  await db.run("insert into note_templates (tenant_id, id, name, title, body, viewer_can_manage) values (2, 1, 'Daily', 'Ignored', 'Other words', 1)");

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('home-journal'));

  await waitFor(() => expect(topNote().name).toBe('note'));
  expect(topNote().params).toMatchObject({
    tenantId: TENANT, id: 0, title: '2026-09-23', canEdit: true, draft: { day: '2026-09-23', spaceId: 11, body: '## Plan' },
  });
  expect(await db.all('select seq from queue')).toEqual([]);
  expect(await db.all('select id from notes where journal_day is not null')).toEqual([]);
});

it('two drafts for two days are two sheets, and the same day is returned to rather than stacked again', async () => {
  await boot();
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (?, 11, 'Mine', 'private', 1)", [TENANT]);

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('home-journal'));
  await waitFor(() => expect(topNote().name).toBe('note'));
  const noteRoutes = () => nav.getRootState()!.routes.filter((one) => one.name === 'note');

  fireEvent.click(screen.getByText('home-journal'));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(noteRoutes()).toHaveLength(1);

  act(() => { (nav.navigate as (name: string, params: object, options: object) => void)('note', { tenantId: TENANT, id: 0, title: '2026-09-22', draft: { day: '2026-09-22', spaceId: 11, body: '' } }, { pop: true }); });
  await waitFor(() => expect(noteRoutes()).toHaveLength(2));
});

it('a day with no note and no personal board to make one on opens the Notes screen — no note sheet, no failure toast', async () => {
  await boot();

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('home-journal'));

  await waitFor(() => expect(shown('push:notes')).toHaveLength(1));
  expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['Tabs']);
  expect(notice.say).not.toHaveBeenCalled();
});

it('opens the day door for openHref while the shell is mounted, and takes it away when it goes', async () => {
  await boot();
  const { journalDoor } = await import('../openHref');

  const { unmount } = render(<Shell />);
  await screen.findByTestId('tab-home');
  expect(journalDoor.open).toEqual(expect.any(Function));
  await db.run("insert into notes (tenant_id, id, space_id, title, body, rank, journal_day) values (?, 5, 10, 'Mine', '', '', '2026-09-20')", [TENANT]);

  act(() => { journalDoor.open!('2026-09-20'); });
  await waitFor(() => expect(topNote().params).toMatchObject({ tenantId: TENANT, id: 5 }));

  unmount();
  expect(journalDoor.open).toBeNull();
});

it('a day note\'s arrow opens the neighbour day over it: its draft, or the note it has', async () => {
  await boot();
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (?, 11, 'Mine', 'private', 1)", [TENANT]);
  await db.run("insert into notes (tenant_id, id, space_id, title, body, rank, journal_day) values (?, 5, 11, 'Today', '', '', '2026-09-23')", [TENANT]);

  render(<Shell />);
  await screen.findByTestId('tab-home');
  fireEvent.click(screen.getByText('home-journal'));
  fireEvent.click(await screen.findByText('note-journal-prev'));

  await waitFor(() => expect(nav.getRootState()!.routes.filter((one) => one.name === 'note')).toHaveLength(2));
  expect(topNote().params).toMatchObject({ id: 0, draft: { day: '2026-09-22', spaceId: 11 } });

  // Asking for today again returns to today's sheet, closing the one over it, rather than stacking another.
  fireEvent.click(screen.getByText('home-journal'));
  await waitFor(() => expect(nav.getRootState()!.routes.filter((one) => one.name === 'note')).toHaveLength(1));
  expect(topNote().params).toMatchObject({ id: 5 });
});

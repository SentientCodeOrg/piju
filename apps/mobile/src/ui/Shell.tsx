/**
 * The whole app: five tabs, each its own native stack of pushed screens, Focus
 * on the root stack over them, and two sheets.
 *
 * ⚠️ THE RAIL IS ASANA'S SHAPE, AND THAT IS BORROWED ON PURPOSE. Home, My
 * tasks, Inbox, Search, and the account — five things people already know where
 * to find, arrived at by a product that has had a decade to get it wrong. What
 * changed from this client's first cut is the last two: a **Sync** tab taught
 * the reader that saving was their job, and a **Boards** tab spent a fifth of
 * the bottom bar on somewhere you go a few times a day. Syncing moved under
 * More because it is something the app does; boards moved onto Home, which is
 * exactly where Asana keeps projects.
 *
 * ⚠️ THE INBOX IS THE ONE THAT CARRIES A DOT. A conflict is news addressed to a
 * person and it now lives two taps from anywhere; the badge is what stops
 * burying the screen from burying the message on it. Nothing else lights it —
 * a badge that meant "two writes are queued" would be lit most of the time and
 * read by nobody.
 *
 * ⚠️ THE BAR IS THE PLATFORM'S OWN (P2 of 2026-09-23-mobile-native-navigation).
 * Native tabs: Liquid Glass on iOS 26, a Material bar on Android, and a re-tap
 * pops the tab's stack to its root. A tab switch keeps each tab's history.
 * What it holds is the reader's since M (D16–D19): up to four destinations in
 * their order, then More, whose popover lists the rest.
 *
 * ⚠️ THE ONE THING DRAWN ABOVE EVERY SCREEN IS THE OFFLINE BAR, and it is here
 * rather than on the Sync screen because it is the only sync fact that changes
 * what a reader should expect of the app. Everything else about syncing —
 * what is queued, when each workspace was last pulled — is a fact about the
 * machine and lives one tap down under More. "This is not going anywhere yet"
 * is a fact about their work, and it has to reach them on the screen they are
 * already looking at.
 *
 * ⚠️ NAVIGATION GOES THROUGH ONE REF, AND WAITS FOR IT. Every door below calls
 * `when()`: a target that arrives before the container is ready — a cold-start
 * notification tap, one tapped before sign-in — is held and run in `onReady`.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { localeDirection } from '@piju/core/locale';
import { AppState, BackHandler, Platform, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { CommonActions, DefaultTheme, NavigationContainer, StackActions, type NavigationState, type PartialState, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createNativeBottomTabNavigator } from '@react-navigation/bottom-tabs/unstable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmEmailScreen } from './screens/ConfirmEmailScreen';
import { BoardScreen } from './screens/BoardScreen';
import { BoardsScreen } from './screens/BoardsScreen';
import { DrawerSheet } from './sheets/DrawerSheet';
import { CaptureSheet, changeCaptureValue, openCapture, usePhoneQuickAdd } from './sheets/CaptureSheet';
import { addQuickAddFiles, readQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';
import { takeShare } from './share';
import { deviceShareStore } from './platform';
import { journalDoor, openHref } from './openHref';
import { journalRoute, type NoteRoute } from './journal';
import { NotesScreen } from './screens/NotesScreen';
import { HabitsScreen } from './screens/HabitsScreen';
import { StatsScreen } from './screens/StatsScreen';
import { BinScreen } from './screens/BinScreen';
import { NoteTemplatesScreen } from './screens/NoteTemplatesScreen';
import { PlanWithAiScreen } from './screens/PlanWithAiScreen';
import { SpaceCreateScreen } from './screens/SpaceCreateScreen';
import { SpaceSettingsPageScreen, SpaceSettingsScreen, type SpaceSettingsPage } from './screens/SpaceSettingsScreen';
import { PlanCloseScreen } from './screens/PlanCloseScreen';
import { PlanWeekScreen } from './screens/PlanWeekScreen';
import { NoteSheet } from './sheets/NoteSheet';
import { DescriptionEditorScreen } from './screens/DescriptionEditorScreen';
import { MAX_DRAWERS, nav, popRoute, showTask } from './sheets/host';
import { ChoiceSheetRoute } from './sheets/ChoiceSheet';
import { ActionSheetRoute } from './sheets/ActionSheet';
import { WhenSheetRoute } from './sheets/WhenSheet';
import { MergeSheetRoute } from './sheets/MergeSheet';
import { AccessSheetRoute } from './sheets/AccessSheet';
import { DisplaySheetRoute } from './sheets/DisplaySheet';
import { FormSheetRoute } from './sheets/FormSheet';
import { CredentialSheetRoute } from './sheets/CredentialSheet';
import { FilePreviewSheetRoute } from './sheets/FilePreviewSheet';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { HomeScreen } from './screens/HomeScreen';
import { PlanDayScreen, type PlanDayRepeat } from './screens/PlanDayScreen';
import { BlockRepeatScreen } from './screens/BlockRepeatScreen';
import { InboxScreen } from './screens/InboxScreen';
import { PairedScreen } from './screens/PairedScreen';
import { MoreScreen } from './screens/MoreScreen';
import { TAB_SYMBOL, TabBarScreen } from './screens/TabBarScreen';
import { MorePopover } from './sheets/MorePopover';
import { ProfileScreen } from './screens/ProfileScreen';
import { AppearanceScreen } from './screens/AppearanceScreen';
import { GoogleCalendarScreen } from './screens/GoogleCalendarScreen';
import { PhoneCalendarsScreen } from './screens/PhoneCalendarsScreen';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { MyTasksScreen } from './screens/MyTasksScreen';
import { ScanScreen } from './screens/ScanScreen';
import { SearchScreen } from './screens/SearchScreen';
import { EmailSignInScreen } from './screens/EmailSignInScreen';
import { SignInScreen } from './screens/SignInScreen';
import { SyncScreen } from './screens/SyncScreen';
import { TwoFactorScreen } from './screens/TwoFactorScreen';
import { FocusScreen } from './screens/FocusScreen';
import { FocusSettingsScreen } from './screens/FocusSettingsScreen';
import { Glyph, ICON, type IconName } from './icons';
import { headerButton } from './MoreMenu';
import { RAIL_CLEARANCE } from './surface';
import { TabBarInsetContext, usePublishTabBarInset } from './tabBarInset';
import { activeScheme, colour, space, text, themed } from './theme';
import { useReduceMotion } from './reduceMotion';
import { readPhoneViewState } from './useSavedViewMenu';
import { barBadge, CATALOGUE, DEFAULT_BAR, hiddenDests, openTarget, readBar, readDisplay, writeBar, writeDisplay, type Bar, type Dest } from './nav';
import { setupQuickActions } from './quickActions';
import { requestSearchFocus } from './searchFocus';
import { onFocusLink } from '../live/focusLink';
import { resolveTask } from './widget/today';
import { useTodayWidget } from './widget/useTodayWidget';
import { tabBarLabels } from '@piju/ui/tab-bar-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { unreadByWorkspace } from './workspaceLens';
import { useHydrateWorkspaces, WorkspacePanel } from './WorkspacePanel';
import { strings } from './strings';
import { syncScreen } from '@piju/core/view/sync';
import { inboxNews } from '@piju/core/view/inbox';
import { useApp, useView } from './state';
import { InvitationBanner } from './InvitationBanner';
import { UpdateBanner } from './UpdateBanner';
import { onNotificationTap } from './push';
import { cancelFocus } from './focus-notify';
import { DoneBanner, DoneContext, FAB_SIZE, MoreOpenContext, NoticeBanner, NoticeContext, OpenFocusContext, useDoneHost, useNoticeHost } from './parts';
import { reopenTask, settleRun } from '@piju/core/actions/write';
import { habitsEnabled, realIdFor, storedFocusRun } from '@piju/core/store/store';
import { taskDetailLabels, taskDetailT } from '@piju/ui/task-detail-labels';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { focusLabels } from '@piju/ui/focus-labels';

type Board = { tenantId: number; spaceId: number };
type FocusParams = { task?: { tenantId: number; id: number }; opened: number };
/**
 * A drawer's params, by value (D23): opened from five-plus places. `real` is
 * written by the drawer itself once a local id settles (D21's one-per-task).
 */
type TaskParams = { tenantId: number; id: number; clientToken?: string | null; real?: number };

/** A bar slot: the reader's destinations (M, D16), then the fixed More. */
type Tab = Dest | 'more';

/**
 * Android's icons, regular and selected (fill; bold for ⋯, whose fill is a
 * pill). Phosphor's paths from phosphor-react-native, rasterised at 24dp
 * @1x/@2x/@3x by a one-off Playwright + Chrome canvas script (not kept).
 */
const PNG: Record<Tab, [number, number]> = {
  home: [require('../../assets/tabs/home.png'), require('../../assets/tabs/home-on.png')],
  mine: [require('../../assets/tabs/mine.png'), require('../../assets/tabs/mine-on.png')],
  inbox: [require('../../assets/tabs/inbox.png'), require('../../assets/tabs/inbox-on.png')],
  search: [require('../../assets/tabs/search.png'), require('../../assets/tabs/search-on.png')],
  more: [require('../../assets/tabs/more.png'), require('../../assets/tabs/more-on.png')],
  boards: [require('../../assets/tabs/boards.png'), require('../../assets/tabs/boards-on.png')],
  focus: [require('../../assets/tabs/focus.png'), require('../../assets/tabs/focus-on.png')],
  settings: [require('../../assets/tabs/settings.png'), require('../../assets/tabs/settings-on.png')],
  // ponytail: no dedicated artwork for the new `notes` tab yet — borrows
  // `boards`' PNGs on Android so the bundler has a real asset to require;
  // iOS reads `TAB_SYMBOL.notes` instead. Commission real notes-tab PNGs
  // (`home.tsx`'s "one-off Playwright + Chrome canvas script, not kept") and
  // swap these two lines when they land.
  notes: [require('../../assets/tabs/boards.png'), require('../../assets/tabs/boards-on.png')],
  // ponytail: `notes`' stand-in again — Habits borrows Focus's target and
  // Stats borrows Sync's arrows on Android until their own PNGs are drawn
  // (the same one-off script); iOS reads `TAB_SYMBOL`.
  habits: [require('../../assets/tabs/focus.png'), require('../../assets/tabs/focus-on.png')],
  stats: [require('../../assets/tabs/sync.png'), require('../../assets/tabs/sync-on.png')],
  // Launchers with no artwork of their own: Calendar borrows My tasks', Plan borrows Focus'.
  calendar: [require('../../assets/tabs/mine.png'), require('../../assets/tabs/mine-on.png')],
  plan: [require('../../assets/tabs/focus.png'), require('../../assets/tabs/focus-on.png')],
};

/** Bar slots that launch something instead of selecting a tab. */
const LAUNCHERS: Tab[] = ['focus', 'calendar', 'plan'];

const Root = createNativeStackNavigator();
const Tabs = createNativeBottomTabNavigator();
const Stack = createNativeStackNavigator();

/** D3: one route per board, so a second board pushes and the same one is returned to. */
const boardId = ({ params }: { params?: object }) => {
  const board = params as Board | undefined;

  return board ? `${board.tenantId}:${board.spaceId}` : undefined;
};

/** One settings page per board and page. */
const settingsPageId = ({ params }: { params?: object }) => {
  const page = params as (Board & { page: string }) | undefined;

  return page ? `${page.tenantId}:${page.spaceId}:${page.page}` : undefined;
};

/**
 * Off a board after an archive or a delete: pops to AND including the board's
 * first route on this stack — the board itself, or (reached from My tasks, the
 * personal board) its settings — so nothing of it stays under the reader.
 */
export function leaveBoard(
  navigation: { getState(): { index: number; routes: { name: string; params?: object }[] }; pop(count?: number): void },
  board: Board
): void {
  const { index, routes } = navigation.getState();
  const first = routes.findIndex((one) => ['board', 'spaceSettings', 'spaceSettingsPage'].includes(one.name)
    && (one.params as Board | undefined)?.tenantId === board.tenantId && (one.params as Board | undefined)?.spaceId === board.spaceId);

  if (first > 0) navigation.pop(index - first + 1);
}

/** D21: one drawer per task, so opening one already stacked pops back to it. */
const taskKey = ({ params }: { params?: object }) => {
  const task = params as TaskParams | undefined;

  return task ? `${task.tenantId}:${task.id}` : undefined;
};
const noteKey = ({ params }: { params?: object }) => {
  const note = params as NoteRoute | undefined;

  // A day with no note yet has id 0: it is keyed by its day, or two drafts would be one route.
  return note ? `${note.tenantId}:${note.draft ? `day:${note.draft.day}` : note.id}` : undefined;
};
/**
 * Quick add's Open, once a create has landed (S3, D20/D22). Capture is a
 * root-stack route now, not a `Modal` racing its own dismissal, so this pops
 * it and lands on the task in ONE update — `showTask`'s branching, expressed
 * as a single `reset` because a pop and a push/popTo cannot both be
 * dispatched separately without a frame where neither has happened yet.
 * An ordinary capture is an "outside" open (the top drawer is replaced); a
 * SUBTASK capture, opened from a drawer, is an inside one (D21): the new
 * subtask's drawer stacks over its parent.
 */
function openFromCapture(task: TaskParams): void {
  const root = nav.getRootState();
  const capture = root?.routes.find((one) => one.name === 'capture');
  const inside = (capture?.params as { parentTaskId?: number | null } | undefined)?.parentTaskId != null;
  const routes = (root?.routes ?? []).filter((one) => one !== capture);
  const drawers = routes.filter((one) => one.name === 'task');
  const same = (one: { params?: object }) => {
    const was = one.params as TaskParams;

    return was.tenantId === task.tenantId && (was.id === task.id || was.real === task.id
      || (task.clientToken != null && was.clientToken === task.clientToken));
  };
  const found = drawers.find(same);
  let next: { key?: string; name: string; params?: object }[];

  if (found) {
    next = routes.slice(0, routes.indexOf(found) + 1);
  } else if (drawers.length === 0 || (inside && drawers.length < MAX_DRAWERS)) {
    next = [...routes, { name: 'task', params: task }];
  } else {
    const at = routes.lastIndexOf(drawers[drawers.length - 1]);

    next = [...routes.slice(0, at), { name: 'task', params: task }];
  }

  const state = { index: next.length - 1, routes: next } as unknown as PartialState<NavigationState>;

  nav.dispatch({ ...CommonActions.reset(state), target: root?.key });
}

/**
 * ⚠️ INSIDE THE TAB HOST, WHICH IS THE WHOLE POINT (D10, adversarial
 * review). A named function component so the hook it calls follows one
 * instance per tab, the way `useNavigationBuilder` already expects a real
 * component behind a `Stack.Screen` render prop.
 */
function TabRoot({ children }: { children: React.ReactNode }): React.ReactElement {
  usePublishTabBarInset();

  return <>{children}</>;
}

export function Shell(): React.ReactElement {
  const app = useApp();
  const direction = localeDirection(app.locale);
  const inset = useSafeAreaInsets();
  // ⚠️ ROW 7C: native-stack ANIMATES ITS OWN PUSH/MODAL TRANSITIONS
  // REGARDLESS OF THE OS SETTING — that is what `useReduceMotion()` even
  // exists to be told (see its own docblock); `'none'` is set ONLY while it
  // is on, so every navigator keeps its own default (`presentation`'s per-
  // screen values untouched) the rest of the time.
  const reduceMotion = useReduceMotion();
  // ⚠️ THE BANNER'S OWN CLEARANCE (D10, adversarial review): `RAIL_CLEARANCE`
  // until a mounted tab publishes its host's real one — see `tabBarInset.ts`.
  const [tabBarInset, setTabBarInset] = useState(RAIL_CLEARANCE);
  // The palette's "New note" asks the Notes tab for its composer (`NotesScreen.composeAsk`).
  const [composeAsk, setComposeAsk] = useState(0);
  // ⚠️ MEMOIZED (adversarial review): an inline object here re-renders every
  // consumer of the context — every tab root's `usePublishTabBarInset` —
  // on every Shell render, not just when the inset itself changes.
  const tabBarInsetValue = useMemo(
    () => ({ bottom: tabBarInset, publish: setTabBarInset }),
    [tabBarInset],
  );
  // ⚠️ THE REAL ID, NOT THE ONE THE BANNER WAS SHOWN WITH. A task made on this
  // phone completes under its local, negative id; a drain can settle the
  // create and rename it to the server's real one before the five seconds
  // run out, and `reopenTask` on the stale id would reopen nothing. The
  // `clientToken` survives that rename — see `realIdFor` — so undo resolves
  // through it first. `.catch` because this runs detached from any caller
  // that could otherwise surface the rejection.
  const doneHost = useDoneHost((news) => {
    void (async () => {
      const id = news.id > 0
        ? news.id
        : news.clientToken
          ? await realIdFor(app.db, news.tenantId, news.clientToken)
          : null;

      if (id === null) return;

      await reopenTask(app.db, news.tenantId, id);
      app.touch();
    })().catch(() => {});
  });

  // Fix round, finding 8: the generic notice banner — a bulk act's own
  // tally, "N moved", anything with no undo — `parts.tsx`'s own doc on why
  // this stands beside `doneHost` rather than folding into it.
  const noticeHost = useNoticeHost();

  /**
   * Open Focus — the entry points' one door (D22). Given no task, the screen
   * falls back to a live run or the ranking, exactly as `focusScreen()` does
   * with no `asked`. Given one, and a DIFFERENT task's run is live, that run
   * is settled kept (D5's owner answer: log the elapsed time so far) before
   * the new task is shown, so a live countdown never keeps ticking under a
   * task nobody is looking at any more.
   */
  const opens = useRef(0);
  const pending = useRef<(() => void) | null>(null);
  const when = useCallback((go: () => void): void => {
    if (nav.isReady()) go();
    else pending.current = go;
  }, []);
  // ⚠️ STABLE: quick add's port is rebuilt whenever its `openTask` changes.
  const openTask = useCallback((card: TaskParams) => when(() => showTask(
    { tenantId: card.tenantId, id: card.id, clientToken: card.clientToken ?? null }, false,
  )), [when]);
  const openNote = useCallback((note: NoteRoute) => when(() => nav.navigate('note', note, { pop: true })), [when]);
  // The reader's note for a day (daily-note plan D1): opened where it lives, else a draft that writes nothing until the
  // first change. Stable: Home's row and the sheet's arrows take it as a prop, and `openHref`'s `/notes/today` door too.
  const openJournal = useCallback((day: string) => {
    const failed = (richEditorChrome[app.locale] ?? richEditorChrome.en!).saveFailed;

    // No personal board to make a note on (before the first sync): the Notes tab, not a failure toast.
    void journalRoute(app.db, day, app.locale).then((route) => (route ? openNote(route) : goRef.current('notes')), () => noticeHost.say(failed));
  }, [app.db, app.locale, openNote, noticeHost.say]);
  useEffect(() => {
    journalDoor.open = openJournal;

    return () => { journalDoor.open = null; };
  }, [openJournal]);
  const openFocus = useCallback((task?: { tenantId: number; id: number }) => {
    void (async () => {
      try {
        if (task) {
          const run = await storedFocusRun(app.db, Date.now());

          if (run && (run.tenantId !== task.tenantId || run.taskId !== task.id)) {
            await settleRun(app.db, app.clock, Date.now(), true, focusLabels(app.locale).focusTimerNote);
            await cancelFocus();
            app.touch();
          }
        }
      } catch {
        // A refused settle leaves the run for the screen's own reconcile; Focus still opens.
      }

      // ⚠️ A FRESH `opened` EVERY TIME, SO FOCUS REMOUNTS: "Open in focus"
      // from a drawer over Focus names a new task, and a mounted screen
      // ignores its initial `asked`.
      opens.current += 1;

      const params: FocusParams = { task, opened: opens.current };

      // ⚠️ ONE RESET, THE TABS KEPT: every drawer closes, as its other exits
      // do — each saving first (D22) — and Focus stays one instance (D2).
      when(() => {
        const root = nav.getRootState()!;
        // A partial state (no `stale: false`), so the router keys the new Focus route; the kept Tabs route keeps its key and stack.
        const state = { index: 1, routes: [root.routes[0], { name: 'Focus', params }] } as unknown as PartialState<NavigationState>;

        nav.dispatch({ ...CommonActions.reset(state), target: root.key });
      });
    })();
  }, [app.db, app.clock, app.locale, app.touch, when]);

  // ⚠️ A REF, NOT A DEPENDENCY OF THE TAP EFFECT BELOW. `openFocus` changes
  // identity whenever `app.locale` does, and the effect must not re-run for
  // that: `onNotificationTap`'s cold-start half asks iOS for the response
  // that LAUNCHED the app, and iOS keeps answering the same one for the
  // whole process lifetime — a second subscribe (from nothing more than a
  // locale change bumping `openFocus`) would replay that same stale tap and
  // settle whatever run is live now on behalf of a task nobody tapped.
  const openFocusRef = useRef(openFocus);

  openFocusRef.current = openFocus;

  // ⚠️ A REF FOR THE SAME REASON AS `openFocusRef`, ABOVE: `go` is not
  // declared until after the pre-auth early returns below (it reads `bar`),
  // so the quick-actions effect — which has to run unconditionally, before
  // those returns — cannot close over it directly.
  const goRef = useRef<(dest: Dest) => void>(() => {});
  // ⚠️ STABLE, AND DECLARED BEFORE EVERY EARLY RETURN BELOW: Home's bell lists
  // it in a `navigation.setOptions` effect's deps, so an inline arrow would
  // re-set the header on every Shell render.
  const openHomeInbox = useCallback(() => goRef.current('inbox'), []);
  // The same, for Boards' "new space" header button.
  const pushRef = useRef<(screen: string, params?: object) => void>(() => {});
  const openSpaceCreate = useCallback(() => pushRef.current('spaceCreate'), []);
  // The same, for Plan my day's header effect (its ⋯ groups list these in deps).
  const openPlanDay = useCallback(() => pushRef.current('planDay'), []);
  const openPlanClose = useCallback(() => pushRef.current('planClose'), []);
  const openPlanWeek = useCallback((which: 'open' | 'close', monday: string) => pushRef.current('planWeek', { which, monday }), []);
  const openPlanAi = useCallback(() => pushRef.current('planWithAi'), []);
  // A note's "Make tasks" (D6): its sheet is leaving — iOS drops a presentation made under a sheet's dismissal.
  const openPlanAiSeeded = useCallback((seed: { text: string; spaceId: number | null }) => {
    const go = () => pushRef.current('planWithAi', { spaceId: seed.spaceId ?? undefined, seed: seed.text });

    if (Platform.OS === 'ios') setTimeout(go, 600); else go();
  }, []);
  const openBlockRepeat = useCallback((params: object) => pushRef.current('blockRepeat', params), []);
  // The same, for `openBoard` (the Spaces widget's row link).
  const boardRef = useRef<(board: Board) => void>(() => {});

  // ⚠️ STABLE: quick add's port is rebuilt whenever this changes (like `openTask`).
  const openFromCaptureCb = useCallback((card: TaskParams) => when(() => openFromCapture(
    { tenantId: card.tenantId, id: card.id, clientToken: card.clientToken ?? null },
  )), [when]);

  // ⚠️ THE QUICK-ADD ENGINE IS MODULE STATE, WIRED PER ACCOUNT. A saved
  // capture's "Open" pops Capture and pushes the task in one update (S3).
  usePhoneQuickAdd(app, openFromCaptureCb);

  // ⚠️ A TAPPED NOTIFICATION OPENS THE TASK IT WAS ABOUT, and the cold-start
  // case is separate because it is the one that gets forgotten: a tap that
  // LAUNCHES the app fires no listener, so the response has to be asked for.
  // See `onNotificationTap`, which also clears that cached response once it
  // has been handled once, so nothing here can replay it a second time.
  //
  // ⚠️ AND THE WORKSPACE IS RESOLVED FROM THE STORE, NEVER FROM THE PAYLOAD.
  // The push carries ids only — a lock screen is read by whoever is holding
  // the phone — so the drawer is opened for the workspace this device actually
  // holds that task in. A `tenant_id` taken off a notification would be a
  // client trusting a value that arrived from outside.
  //
  // ⚠️ A FOCUS NOTIFICATION OPENS FOCUS, NOT THE DRAWER (D17) — AND ON A LIVE
  // RUN'S TASK, NEVER THE PAYLOAD'S. A notification for run A, tapped while a
  // different run B is already showing, must not settle B on A's say-so; and
  // a payload's `task_id` can be an offline id that no longer resolves once
  // the task it named was adopted. So the payload's task is used only when
  // NO run is live — `openFocus()` with nothing falls back to it exactly as
  // the Home entry point does.
  useEffect(() => onNotificationTap(({ taskId, event, clientToken }) => {
    // A local reminder on a task created offline names it by `client_token`,
    // which finds the row under whatever id it holds now.
    const openOnTask = (): void => {
      void app.db
        .get<{ tenant_id: number; id: number }>('select tenant_id, id from tasks where id = ? or client_token = ? limit 1', [taskId, clientToken ?? null])
        .then((row) => { if (row) openTask({ tenantId: Number(row.tenant_id), id: Number(row.id) }); });
    };

    if (event !== 'focus') {
      openOnTask();

      return;
    }

    void storedFocusRun(app.db, Date.now()).then((run) => {
      if (run) {
        openFocusRef.current();

        return;
      }

      void app.db
        .get<{ tenant_id: number }>('select tenant_id from tasks where id = ? limit 1', [taskId])
        .then((row) => { if (row) openFocusRef.current({ tenantId: Number(row.tenant_id), id: taskId }); });
    });
  }), [app.db, openTask, when]);
  // ⚠️ THE READER'S BAR, KEPT ON THIS PHONE ONLY (Q4). Today's until the mark
  // is read; read again on every pairing change, so an unpair (which forgets
  // `marks`) never hands the last account's bar to the next one.
  const [bar, setBar] = useState<Bar>(DEFAULT_BAR);
  // ⚠️ THE TAB NAVIGATOR WAITS FOR THIS (adversarial review): mounting it on
  // `DEFAULT_BAR` and swapping once `readBar` resolves drew the stock bar for
  // one frame on every cold start, however it had been customised — a native
  // bottom-tab remounts its whole tab set on a prop change like that, so a
  // customised bar always flashed the default first.
  const [barReady, setBarReady] = useState(false);
  const paired = app.pairing !== null;

  // ⚠️ HOME-SCREEN QUICK ACTIONS (long-press the app icon): Add task, My
  // tasks, Search, Focus. Set only while paired, and a tap routes through
  // `when` (D6) exactly like a notification tap — held until the navigator
  // is ready, dropped if it never becomes paired. `goRef` is `go`'s stable
  // stand-in, above.
  useEffect(() => {
    if (!paired) return;

    return setupQuickActions({
      locale: app.locale,
      when,
      openCapture: () => openCapture(),
      go: (dest) => goRef.current(dest),
    });
  }, [app.locale, paired, when]);

  // ⚠️ SHARE INTO QUICK ADD (D17): another app's share sheet opens the box
  // prefilled — text and links on the line (after any draft, never over it),
  // files held. Taken (and cleared) on launch and on every foreground, routed
  // through `when` like a quick action. Unpaired, the share waits in the
  // native store until a pairing. One take at a time: launch and the first
  // `active` arrive together and would file the same share twice.
  // Siri's "Add a task to PiJu" (D19) writes the same store and then opens
  // `piju://capture`, which takes with `always`: the box opens even when
  // nothing was waiting. One arriving mid-take runs again after it, so an
  // entry written after the running take read the store is still taken.
  const taking = useRef(false);
  const rerun = useRef(false);
  const take = useCallback((always = false): void => {
    if (taking.current) {
      if (always) rerun.current = true;
      return;
    }
    taking.current = true;
    void takeShare(deviceShareStore).catch(() => null).then((shared) => {
      if (!shared) {
        if (always) when(() => openCapture());
        return;
      }
      when(() => {
        openCapture();
        const was = readQuickAdd().value.trim();
        if (shared.value !== '') changeCaptureValue(was === '' ? shared.value : `${was} ${shared.value}`);
        addQuickAddFiles(shared.files);
      });
    }).finally(() => {
      taking.current = false;
      if (rerun.current) {
        rerun.current = false;
        take(true);
      }
    });
  }, [when]);
  useEffect(() => {
    if (!paired) return;

    take();
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') take(); });

    return () => sub.remove();
  }, [paired, take]);

  // ⚠️ THE ANDROID LIVE UPDATE'S STOP ACTION (`piju://focus?stop=<token>`),
  // same write `FocusScreen`'s own Stop button makes (`settleRun(..., false,
  // ...)` then `cancelFocus()`) — no second path to a settled run. `piju:`
  // is a public scheme (`focusLink.ts`'s own docblock), so this settles ONLY
  // when `token` matches the run actually stored — never on the link's say-so
  // alone. Swallowed like `openFocus`'s own settle: a refused write leaves
  // the run for the next reconcile, never a dialog over a notification tap.
  const stopRun = useCallback((token: string) => {
    void (async () => {
      try {
        const run = await storedFocusRun(app.db, Date.now());

        if (!run || run.clientToken !== token) return;

        await settleRun(app.db, app.clock, Date.now(), false, focusLabels(app.locale).focusTimerNote);
        await cancelFocus();
        app.touch();
      } catch {
        // See above.
      }
    })();
  }, [app.db, app.clock, app.locale, app.touch]);

  // The home-screen widget (D18b): its ticks drained and its snapshot rewritten.
  useTodayWidget(app);

  // A widget row's `piju://task?t=&id=` or `piju://space?t=&id=` opens that
  // task or space — only one this store holds (the scheme is public,
  // `focusLink.ts`); the widget body opens Home.
  const widgetDoors = useMemo(() => ({
    openTask: (task: { tenantId: number; id: number; clientToken?: string }) => {
      void resolveTask(app.db, task).then((found) => { if (found) openTask(found); }, () => {});
    },
    openSpace: (space: { tenantId: number; id: number }) => {
      void app.db.get('select 1 as found from spaces where tenant_id = ? and id = ?', [space.tenantId, space.id]).then((found) => {
        if (found) when(() => boardRef.current({ tenantId: space.tenantId, spaceId: space.id }));
      }, () => {});
    },
    openHome: () => goRef.current('home'),
    openCapture: () => take(true),
    openWeb: (url: string) => openHref(url, app.serverUrl, app.db),
  }), [app.db, app.serverUrl, openTask, when, take]);

  // The Live Activity's tap (`piju://focus`) and the widget's links, cold or warm, like a quick action; only while paired.
  useEffect(
    () => (paired ? onFocusLink(when, () => goRef.current('focus'), stopRun, widgetDoors) : undefined),
    [paired, when, stopRun, widgetDoors],
  );

  useEffect(() => {
    let live = true;

    void readBar(app.db)
      .then((stored) => { if (live) setBar(stored); })
      .catch(() => {})
      .then(() => { if (live) setBarReady(true); });

    return () => { live = false; };
  }, [app.db, paired]);

  const changeBar = useCallback((next: Bar) => {
    // ⚠️ HOME, NOT WHATEVER REACT NAVIGATION WOULD PICK (D18, adversarial
    // review): its own `getStateForRouteNamesChange` falls back to the most
    // recently visited SURVIVING tab, not Home — so removing the focused tab
    // via the edit page is caught here, the one place every bar change goes
    // through, rather than trusted to that default.
    const tabsState = nav.getRootState()?.routes.find((one) => one.name === 'Tabs')?.state;
    const focused = tabsState?.routes[tabsState.index ?? 0]?.name;

    setBar(next);
    void writeBar(app.db, next).catch(() => {});

    if (focused && !next.slots.includes(focused as Dest)) {
      when(() => nav.navigate('Tabs', { screen: 'home', params: { screen: 'root', pop: true } }, { pop: true }));
    }
  }, [app.db, when]);
  const [moreOpen, setMoreOpen] = useState(false);
  // The invitation strip belongs to the tab set: a pushed root route (Focus, a drawer, Capture) covers it.
  const isOnTabs = () => { const root = nav.getRootState(); return !root || root.routes[root.index]?.name === 'Tabs'; };
  const [onTabs, setOnTabs] = useState(true);
  // O14: the workspace switcher's panel, opened by Home's header-left button.
  const [lensOpen, setLensOpen] = useState(false);
  const openLens = useCallback(() => setLensOpen(true), []);
  useHydrateWorkspaces();
  // The open panel's fold (`MorePopover`), for the real iOS More tab pressed again.
  const foldMore = useRef<(() => void) | null>(null);

  /** Which way in the reader has chosen, before there is a pairing. */
  const [door, setDoor] = useState<'choose' | 'email' | 'code'>('choose');
  /** Whether the reader has yet been told the pairing took. */
  const [confirming, setConfirming] = useState(false);
  const wasPaired = useRef(app.pairing);

  // ⚠️ THE TRANSITION, NOT THE STATE. A phone that opens already paired has
  // nothing to confirm; only the moment it BECOMES paired, from the code door,
  // is news. `door` is this component's own, so a browser sign-in — which
  // leaves it on `choose` — passes straight through.
  useEffect(() => {
    if (wasPaired.current === null && app.pairing !== null && door === 'code') {
      setConfirming(true);
    }

    // ⚠️ A SIGN-OUT DROPS WHAT WAS WAITING — the old account's Focus or
    // drawer must not open after the next sign-in. Not on the first null: a
    // cold-start tap before any pairing still needs its target.
    if (wasPaired.current !== null && app.pairing === null) {
      pending.current = null;
    }

    wasPaired.current = app.pairing;
  }, [app.pairing, door]);

  // ⚠️ READ HERE SO THE BADGE IS ALWAYS RIGHT, on every tab. It is one query
  // against a table that holds a handful of rows, and the alternative — telling
  // the Inbox to shout upwards — is a message that has to be re-sent from every
  // screen that writes.
  const news = useView((held) => syncScreen(held.db, held.today));
  // ⚠️ THE SAME TWO HALVES THE INBOX DRAWS — a refusal that needs answering,
  // and work of yours that moved since you looked. A dot for only one of them
  // would be dark over a screen with rows on it.
  const someone = mobileLabels(app.locale).eventSomeone;
  const happened = useView((held) => inboxNews(held.db, someone), [someone]);
  const needsYou = (news?.news.length ?? 0) + (happened?.length ?? 0) > 0;
  // The account's Habits switch (the feed's `habits.enabled`): off, its tab
  // and its More row go, as the web's `/habits` redirects away.
  const habitsOn = useView((held) => habitsEnabled(held.db)) ?? true;
  const shown = (dest: Dest): boolean => habitsOn || dest !== 'habits';

  // ⚠️ ANDROID BACK BEFORE THE CONTAINER EXISTS (D6). The pre-auth doors are
  // not routes, so their inline back is the hardware one too.
  useEffect(() => {
    if (app.pairing || (!app.awaiting && door === 'choose')) return;

    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (app.awaiting) void app.unpair();
      else setDoor('choose');

      return true;
    });

    return () => sub.remove();
  }, [app.pairing, app.awaiting, app.unpair, door]);

  const dark = activeScheme() === 'dark';
  // D7: the native bar and stacks read these. Rebuilt when the palette moves.
  const navTheme = useMemo<Theme>(() => ({
    ...DefaultTheme,
    dark,
    colors: {
      primary: colour.accent, background: colour.paper, card: colour.surface,
      text: colour.ink, border: colour.line, notification: colour.gold,
    },
  }), [dark, colour.accent, colour.paper]);

  // ⚠️ THE INSET APPLIES HERE TOO. These screens returned before the padded
  // view below for one build, which put the sign-in title under the clock — the
  // notch is a fact about the device, not about being signed in.
  // ⚠️ SAID ONCE, AND ONLY FOR THE DOOR THAT WAS OTHERWISE SILENT. A browser
  // sign-in confirms itself on the page it hands back from; scanning a code
  // ended with the camera closing and a list appearing, which is evidence that
  // SOMETHING worked and no answer to what. See {@link PairedScreen}.
  if (app.pairing && confirming) {
    return (
      <View style={[styles.shell, { paddingTop: inset.top, direction }]}>
        <StatusBar barStyle={activeScheme() === 'dark' ? 'light-content' : 'dark-content'} />
        <PairedScreen server={app.serverUrl} onStart={() => setConfirming(false)} />
      </View>
    );
  }

  if (!app.pairing) {
    return (
      <View style={[styles.shell, { paddingTop: inset.top, direction }]}>
        <StatusBar barStyle={activeScheme() === 'dark' ? 'light-content' : 'dark-content'} />
        {app.awaiting ? (
          <TwoFactorScreen onBack={() => void app.unpair()} />
        ) : door === 'code' ? (
          <ScanScreen onBack={() => setDoor('choose')} />
        ) : door === 'email' ? (
          <EmailSignInScreen onBack={() => setDoor('choose')} />
        ) : (
          <SignInScreen onUseEmail={() => setDoor('email')} onUseACode={() => setDoor('code')} />
        )}
      </View>
    );
  }

  if (app.confirmationEmail !== null) {
    return <View style={[styles.shell, { paddingTop: inset.top, direction }]}><ConfirmEmailScreen /></View>;
  }

  // The token lets a drawer opened on a phone-made row follow it past its rename.
  const open = openTask;
  /**
   * A push lands on the focused tab's stack (D2). `pop` first drops Focus off
   * the root stack, as the old push replaced it (D4).
   */
  const push = (screen: string, params?: object) => when(() => {
    const tabs = nav.getRootState()?.routes.find((one) => one.name === 'Tabs')?.state;
    const tab = tabs?.routes[tabs.index ?? 0]?.name ?? 'home';

    nav.navigate('Tabs', { screen: tab, params: { screen, params } }, { pop: true });
  });
  /**
   * A More destination, on HOME's stack (O6): back reads "Home", whichever
   * tab was focused, and the stack is exactly `[root, screen]`. Everything is
   * decided inside one deferred callback and names `home` outright — nothing
   * reads the focused tab, so a tab switch still in flight cannot send the
   * push to the old tab, and a cold-start action queues both halves.
   *
   * ⚠️ TWO NESTED `navigate`S DO NOT COMPOSE: both write `home`'s params in
   * the same tick and the second wins, so the pop of the first never runs.
   * The pop is a stack action aimed at Home's own stack instead; `initial:
   * false` keeps `root` under the screen when Home has not mounted yet.
   */
  const pushOnHome = (screen: string, params?: object) => when(() => {
    const homeStack = nav.getRootState()?.routes.find((one) => one.name === 'Tabs')?.state?.routes.find((one) => one.name === 'home')?.state;

    if (homeStack && homeStack.routes.length > 1) nav.dispatch({ ...StackActions.popToTop(), target: homeStack.key });
    nav.navigate('Tabs', { screen: 'home', params: { screen, params, initial: false } }, { pop: true });
  });
  const openBoard = (board: Board) => { push('board', board); };

  boardRef.current = openBoard;
  const back = () => nav.goBack();

  /**
   * Any destination, wherever it lives now (D16): its tab if the bar holds
   * it (at its root), Focus's one root route, or a push on the focused tab.
   */
  const go = (dest: Dest) => {
    const target = openTarget(dest, bar);

    // ⚠️ `push:${dest}`, NOT `dest` (adversarial review): a pushed screen
    // named plainly `mine`/`inbox`/`search`/`settings`/`boards`/`sync` shares
    // its name with that SAME destination's own Tabs.Screen — a route
    // React Navigation already warns about nesting twice. The prefix is
    // this stack's own, never a tab's; `stack()` below names the matching
    // `Stack.Screen`s the same way.
    if (target === 'focus') openFocus();
    else if (target === 'launch') {
      if (dest === 'plan') pushOnHome('planDay');
      // The month layout, as "See all" opens it: My tasks reads the handoff on mount.
      // Only the layout changes: the reader's saved sort, grouping and filters ride along.
      else void readDisplay(app.db, 'mine').then((was) => writeDisplay(app.db, 'mine', { ...(was ?? {}), layout: 'month', handoff: true })).then(() => go('mine'));
    } else if (target === 'tab') nav.navigate('Tabs', { screen: dest, params: { screen: 'root', pop: true } }, { pop: true });
    else pushOnHome(`push:${dest}`);
  };

  /** My tasks opened on one of its smart lists (`presets.ts`'s state), as "See all pinned" and the palette's Snoozed & someday do. */
  const openMinePreset = (state: string) => {
    const read = readPhoneViewState(state, app.me);

    void writeDisplay(app.db, 'mine', {
      scope: 'all', filter: read.filter, narrow: read.narrow, groupBy: read.group, sort: read.sort, layout: 'list', handoff: true,
    }).then(() => go('mine'));
  };

  goRef.current = go;
  pushRef.current = push;

  const tabs: Tab[] = [...bar.slots.filter(shown), 'more'];
  const barWords = tabBarLabels(app.locale);

  const detailLabels = taskDetailLabels(app.locale);
  /**
   * A modal's ✕: on iOS a native-stack bar item, so UIKit sets it in the iOS 26
   * glass circle; elsewhere the plain Pressable (native-stack ignores the items there).
   */
  const closeHead = (navigation: { goBack: () => void }, testID: string) => (Platform.OS === 'ios'
    ? { headerLeft: undefined, unstable_headerLeftItems: () => [headerButton(detailLabels.close, 'xmark', () => navigation.goBack())] }
    : {
      headerLeft: () => (
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel={detailLabels.close} testID={testID}>
          <Glyph name="close" size={ICON.rail} color={colour.inkSoft} />
        </Pressable>
      ),
    });
  const badge = barBadge(bar, needsYou);
  const count = (news?.news.length ?? 0) + (happened?.length ?? 0);
  // The tab lit under More's panel: More never selects, so it is still the focused one.
  const barState = moreOpen ? nav.getRootState()?.routes.find((one) => one.name === 'Tabs')?.state : undefined;
  const current = barState?.routes[barState.index ?? 0]?.name;

  const roots: Record<Tab, React.ReactElement> = {
    home: (
      <HomeScreen
        onOpen={open}
        onOpenBoard={openBoard}
        onOpenSearch={() => { go('search'); requestSearchFocus(); }}
        inboxCount={count}
        onOpenInbox={openHomeInbox}
        onOpenWorkspaces={openLens}
        // Fix round, finding 8: the web's `/mine?view=list&group=due&
        // done=hide` (`HomeScreen::needsYou()`) — My tasks' own persisted
        // Display mark (`nav.ts`'s `writeDisplay`, the same one its own
        // Display panel writes) grouped by due (`groupBy: 'date'` is the
        // phone's own name for the web's `group=due` — `MyTasksScreen.tsx`'s
        // own `WEB_GROUP` map), completed hidden, before `go('mine')` reads it
        // back on mount.
        onOpenPlan={() => push('planDay')}
        onOpenJournal={openJournal}
        onOpenDay={(day) => push('planDay', { day })}
        onOpenWeek={() => go('calendar')}
        onOpenWeekIntentions={(monday) => openPlanWeek('open', monday)}
        onSeeAllPinned={() => openMinePreset('pinned=only')}
        onOpenSpaces={() => go('boards')}
        onSeeAllDue={() => {
          // `handoff: true` (this batch's own plan): a cold mount of My tasks
          // must open THIS mark, not the reader's default saved view, which
          // otherwise wins on a cold mount (the web's own `defaultFor`
          // precedence) — cleared the first time a cold mount finds it.
          void writeDisplay(app.db, 'mine', {
            // `layout: 'list'` (adversarial review, item 6): "See all" is a
            // list question — a tab already sitting on Agenda/Month must not
            // stay there just because `handoff`'s own `applyMark` only sets a
            // layout when the mark carries one.
            scope: 'all', filter: null, groupBy: 'date', sort: 'when', narrow: { hideDone: true }, layout: 'list', handoff: true,
          }).then(() => go('mine'));
        }}
      />
    ),
    mine: <MyTasksScreen onOpen={open} onOpenPlanDay={openPlanDay} onPlanWithAi={() => push('planWithAi')} onOpenBin={() => push('bin')} onOpenSettings={(board) => push('spaceSettings', board)} />,
    inbox: <InboxScreen onOpen={open} onOpenSync={() => push('push:sync')} />,
    search: (
      <SearchScreen
        onOpen={open}
        onOpenNote={openNote}
        onOpenSpace={openBoard}
        go={{
          home: () => go('home'),
          mine: () => go('mine'),
          plan: () => go('plan'),
          held: () => openMinePreset('held=only'),
          settings: () => go('settings'),
          'new-task': () => openCapture(),
          // The note composer, and the theme flipped in place — as on web and desktop.
          'new-note': () => { setComposeAsk((was) => was + 1); go('notes'); },
          theme: () => void app.setLook({ theme: activeScheme() === 'dark' ? 'light' : 'dark' }),
        }}
      />
    ),
    boards: <BoardsScreen onOpen={openBoard} onNew={openSpaceCreate} />,
    // ⚠️ EVERY WORKSPACE (D21 extended): the tab has no lens picker of its
    // own yet, so `tenantId: null` is the whole span — see `allNotes.ts`.
    notes: <NotesScreen tenantId={null} composeAsk={composeAsk} onOpen={openNote} onOpenBin={() => push('bin', { notesOnly: true })} onOpenTemplates={() => push('noteTemplates')} />,
    habits: <HabitsScreen />,
    stats: <StatsScreen />,
    settings: (
      <MoreScreen
        // ⚠️ `push:sync`, NOT `go('sync')`: sync is not a `Dest` any more —
        // not a tab, not a pickable More entry, reachable only from here and
        // from the Inbox's own refusal notice (owner).
        onOpenSync={() => push('push:sync')}
        onOpenProfile={() => push('profile')}
        onOpenAppearance={() => push('appearance')}
        onOpenGoogleCalendar={() => push('googleCalendar')}
        onOpenPhoneCalendars={() => push('phoneCalendars')}
        onOpenFocus={() => push('focusSettings')}
      />
    ),
    // ⚠️ NEVER SHOWN: these tabs refuse selection and only launch (D16, D17).
    focus: <></>,
    calendar: <></>,
    plan: <></>,
    more: <></>,
  };

  /**
   * Each tab's own stack: its root, then every shared push (D2).
   *
   * ⚠️ HEADERS ARE NATIVE NOW (P3, D9). A large title on the root, a standard
   * one on every push (owner, Q2). Never `headerTransparent` or
   * `headerBlurEffect` together with `scrollEdgeEffects` (screens#3782, #4021),
   * and none is needed: iOS 26's bar is already clear over a Liquid Glass
   * scroll-edge effect, once UIKit finds the ScrollView — see HomeScreen's
   * `collapsable={false}` for why it once did not. `board` and `notes` carry
   * no static title: both name a board only once its own read lands, and set
   * it themselves through `navigation.setOptions`.
   */
  const stack = (tab: Tab) => (
    // ⚠️ `freezeOnBlur`: a covered screen stops re-rendering on every revision.
    // Background TABS are not frozen yet — whether they need a Freeze too is a
    // device measurement.
    <Stack.Navigator screenOptions={{ freezeOnBlur: true, ...(reduceMotion ? { animation: 'none' as const } : {}) }}>
      <Stack.Screen
        name="root"
        options={{ title: tab === 'more' ? strings.more : CATALOGUE[tab].label(app.locale), headerLargeTitle: true }}
      >
        {() => <TabRoot>{roots[tab]}</TabRoot>}
      </Stack.Screen>
      {/* A destination the bar does not hold, pushed from the More popover
          (D16) — named `push:${dest}`, never bare, so it cannot nest under a
          tab of the same name (`go`'s own comment, above). */}
      {/* `filter(shown)`: Habits switched off drops `push:habits`, and the
          stack router takes a reader already on it back off it. */}
      {(['mine', 'inbox', 'search', 'settings', 'notes', 'habits', 'stats'] as const).filter(shown).map((dest) => (
        // Notes' rows swipe too (Pin, Move, Delete): iOS 26's pop-from-anywhere stays on the edge, as on `board`.
        <Stack.Screen key={dest} name={`push:${dest}`} options={{ title: CATALOGUE[dest].label(app.locale), ...(dest === 'notes' ? { fullScreenGestureEnabled: false } : {}) }}>{() => roots[dest]}</Stack.Screen>
      ))}
      <Stack.Screen name="tabBar" options={{ title: barWords.tabBar }}>{() => <TabBarScreen bar={bar} onChange={changeBar} />}</Stack.Screen>
      {/* iOS 26 pops on a swipe from anywhere, which beat the rows' own swipe (When/Priority/Move); back stays on the edge. */}
      <Stack.Screen name="board" getId={boardId} options={{ title: '', fullScreenGestureEnabled: false }}>
        {({ route }) => {
          const board = route.params as Board;

          return (
            <BoardScreen
              onSwitchSpace={() => go('boards')}
              tenantId={board.tenantId}
              spaceId={board.spaceId}
              onOpen={open}
              onOpenNotes={() => push('boardNotes', board)}
              onOpenSearch={(kind) => push('boardSearch', { ...board, kind })}
              onOpenSettings={() => push('spaceSettings', board)}
              onPlanWithAi={() => push('planWithAi', { spaceId: board.spaceId })}
            />
          );
        }}
      </Stack.Screen>
      {/* ⚠️ BACK TO THE BOARD, RESTORED. Notes are reached FROM a board, so
          popping lands on the same board route, scroll and all (D3). Named
          `boardNotes`, never bare `notes` — that name is now the spanning
          `notes` TAB's own route (`go`'s comment on `push:${dest}` states the
          same collision rule this rename avoids). */}
      <Stack.Screen name="boardNotes" getId={boardId} options={{ title: '', fullScreenGestureEnabled: false }}>
        {({ route }) => {
          const board = route.params as Board;

          return <NotesScreen tenantId={board.tenantId} spaceId={board.spaceId} onOpen={openNote} onOpenBin={() => push('bin', { notesOnly: true })} onOpenTemplates={() => push('noteTemplates')} />;
        }}
      </Stack.Screen>
      {/* A board's own search (S3): the same screen, narrowed to the board. */}
      <Stack.Screen name="boardSearch" getId={boardId} options={{ title: strings.search }}>
        {({ route }) => {
          const { kind, ...board } = route.params as Board & { kind: 'tasks' | 'files' };

          return <SearchScreen onOpen={open} onOpenNote={openNote} initial={{ kind, filters: { spaceId: board.spaceId, spaceTenantId: board.tenantId } }} />;
        }}
      </Stack.Screen>
      {/* A space's settings (S4, R3): the index, pushed from its title's menu (or My tasks' ⋯), then one route per page. */}
      <Stack.Screen name="spaceSettings" getId={boardId} options={{ title: barWords.settings }}>
        {({ route, navigation }) => {
          const board = route.params as Board;

          return <SpaceSettingsScreen tenantId={board.tenantId} spaceId={board.spaceId} onOpenPage={(page, title, glyph) => navigation.push('spaceSettingsPage', { ...board, page, title, glyph })} />;
        }}
      </Stack.Screen>
      <Stack.Screen
        name="spaceSettingsPage"
        getId={settingsPageId}
        options={({ route }) => {
          const { title = '', glyph } = (route.params ?? {}) as { title?: string; glyph?: IconName };

          return {
            title,
            // The page's icon beside its name — the panes' own lone heading icon is gone on the phone.
            headerTitle: glyph ? () => (
              <View style={styles.pageTitle} accessible accessibilityRole="header" accessibilityLabel={title}>
                <Glyph name={glyph} size={ICON.inline} color={colour.ink} />
                <Text style={[text.body, styles.pageTitleText]} numberOfLines={1}>{title}</Text>
              </View>
            ) : undefined,
          };
        }}
      >
        {({ route, navigation }) => {
          const { page, ...board } = route.params as Board & { page: SpaceSettingsPage };

          return <SpaceSettingsPageScreen tenantId={board.tenantId} spaceId={board.spaceId} page={page} onLeave={() => leaveBoard(navigation, board)} onOpenBoard={openBoard} />;
        }}
      </Stack.Screen>
      <Stack.Screen name="push:boards" options={{ title: strings.boards }}>{() => <BoardsScreen onOpen={openBoard} onNew={openSpaceCreate} />}</Stack.Screen>
      <Stack.Screen name="planDay" options={{ title: planCloseT(app.locale)('desktop_plan_title') }}>
        {({ route }) => (
          <PlanDayScreen
            day={(route.params as { day?: string } | undefined)?.day}
            onOpen={open}
            onOpenClose={openPlanClose}
            onOpenWeek={openPlanWeek}
            onOpenAi={openPlanAi}
            onOpenRepeat={openBlockRepeat}
          />
        )}
      </Stack.Screen>
      {/* Repeat… on a block: the modal-with-native-head shape of `planWeek`. */}
      <Stack.Screen
        name="blockRepeat"
        options={({ route, navigation }) => ({
          presentation: 'modal',
          title: planCloseT(app.locale)((route.params as { rule?: object | null } | undefined)?.rule ? 'time_block_recur_edit_title' : 'time_block_recur_new_title'),
          ...closeHead(navigation, 'block-repeat-close'),
        })}
      >
        {({ route, navigation }) => <BlockRepeatScreen {...(route.params as PlanDayRepeat)} onDone={() => navigation.goBack()} />}
      </Stack.Screen>
      <Stack.Screen name="push:sync" options={{ title: strings.sync }}>{() => <SyncScreen />}</Stack.Screen>
      <Stack.Screen name="profile" options={{ title: strings.profile }}>{() => <ProfileScreen onBack={back} />}</Stack.Screen>
      <Stack.Screen name="appearance" options={{ title: '' }}>{() => <AppearanceScreen />}</Stack.Screen>
      <Stack.Screen name="googleCalendar" options={{ title: surfaceLabels(app.locale).google.title }}>{() => <GoogleCalendarScreen />}</Stack.Screen>
      <Stack.Screen name="phoneCalendars" options={{ title: surfaceLabels(app.locale).phoneCalendars.title }}>{() => <PhoneCalendarsScreen />}</Stack.Screen>
      <Stack.Screen name="focusSettings" options={{ title: focusLabels(app.locale).focus }}>{() => <FocusSettingsScreen />}</Stack.Screen>
      <Stack.Screen name="bin" options={{ title: taskDetailT(app.locale)('trash') }}>
        {({ route }) => <BinScreen notesOnly={(route.params as { notesOnly?: boolean } | undefined)?.notesOnly === true} />}
      </Stack.Screen>
      <Stack.Screen name="noteTemplates" options={{ title: mobileLabels(app.locale).noteTemplatesTitle }}>{() => <NoteTemplatesScreen />}</Stack.Screen>
      {/* A sheet with the native head: its title, and ✕ to close it. */}
      <Stack.Screen
        name="planWithAi"
        options={({ navigation }) => ({
          presentation: 'modal',
          title: taskDetailT(app.locale)('ai_extract_title'),
          ...closeHead(navigation, 'plan-with-ai-close'),
        })}
      >
        {({ route, navigation }) => (
          <PlanWithAiScreen
            spaceId={(route.params as { spaceId?: number } | undefined)?.spaceId}
            seed={(route.params as { seed?: string } | undefined)?.seed}
            onClose={() => navigation.goBack()}
            onAdded={noticeHost.say}
          />
        )}
      </Stack.Screen>
      {/* New space (S1) — the same modal-with-native-head shape as `planWithAi`. */}
      <Stack.Screen
        name="spaceCreate"
        options={({ navigation }) => ({
          presentation: 'modal',
          title: mobileLabels(app.locale).newSpace,
          ...closeHead(navigation, 'space-create-close'),
        })}
      >
        {({ navigation }) => (
          <SpaceCreateScreen
            onClose={() => navigation.goBack()}
            onCreated={(board) => { navigation.goBack(); openBoard(board); }}
          />
        )}
      </Stack.Screen>
      {/* "Close the day" (mobile web-parity F, D22) — same modal-with-native-head shape as `planWithAi`. */}
      <Stack.Screen
        name="planClose"
        options={({ navigation }) => ({
          presentation: 'modal',
          title: planCloseT(app.locale)('day_close_words_title'),
          ...closeHead(navigation, 'plan-close-close'),
        })}
      >
        {({ navigation }) => <PlanCloseScreen onClose={() => navigation.goBack()} onOpenTask={openTask} />}
      </Stack.Screen>
      {/* "This week" / "Close the week" — same host, `which` from the row that opened it. */}
      <Stack.Screen
        name="planWeek"
        options={({ route, navigation }) => ({
          presentation: 'modal',
          title: (route.params as { which?: 'open' | 'close' } | undefined)?.which === 'close'
            ? planCloseT(app.locale)('week_close_words_title')
            : planCloseT(app.locale)('week_open_words_title'),
          ...closeHead(navigation, 'plan-week-close'),
        })}
      >
        {({ route, navigation }) => (
          <PlanWeekScreen
            which={(route.params as { which?: 'open' | 'close' } | undefined)?.which ?? 'open'}
            monday={(route.params as { monday?: string } | undefined)?.monday}
            onClose={() => navigation.goBack()}
            onOpenTask={openTask}
          />
        )}
      </Stack.Screen>
    </Stack.Navigator>
  );

  const morePopover = moreOpen ? (
    <MorePopover
      // Inbox is Home's bell, not a More tile; the Edit page still offers it for the bar.
      dests={hiddenDests(bar).filter((d) => shown(d) && d !== 'inbox')}
      locale={app.locale}
      title={barWords.more}
      editLabel={barWords.tabBarEdit}
      bottom={tabBarInset}
      row={tabs.map((tab) => ({
        key: tab,
        label: tab === 'more' ? barWords.more : CATALOGUE[tab].label(app.locale),
        icon: PNG[tab][tab === current ? 1 : 0],
        lit: tab === current,
        dot: badge === tab,
        // The redrawn bar answers as the real one: a tab selects, Focus launches, More folds.
        onPress: () => {
          setMoreOpen(false);
          if (LAUNCHERS.includes(tab)) go(tab as Dest);
          else if (tab !== 'more') nav.navigate('Tabs', { screen: tab });
        },
      }))}
      foldRef={foldMore}
      onClose={() => setMoreOpen(false)}
      onOpen={(dest) => { setMoreOpen(false); go(dest); }}
      // ⚠️ ON HOME'S STACK, WHICH NO EDIT CAN REMOVE: pushed on the focused
      // tab, removing that tab would drop the page mid-edit (D18).
      onEdit={() => { setMoreOpen(false); when(() => nav.navigate('Tabs', { screen: 'home', params: { screen: 'tabBar' } }, { pop: true })); }}
    />
  ) : null;

  return (
    <TabBarInsetContext.Provider value={tabBarInsetValue}>
    <MoreOpenContext.Provider value={moreOpen}>
    <DoneContext.Provider value={doneHost}>
    <NoticeContext.Provider value={noticeHost}>
    <OpenFocusContext.Provider value={openFocus}>
    {/* ⚠️ NO TOP PADDING HERE ANY MORE (P3, D10): every tab root and pushed
        screen now has its own native header, which already draws under the
        notch/Dynamic Island correctly — a second `inset.top` here would pad
        it twice. The offline bar, drawn ABOVE the header, pads its own
        `inset.top` instead (below) exactly when it is shown. */}
    <View style={[styles.shell, { direction }]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />

      {/* ⚠️ IN THE FLOW, NOT FLOATING. It must never sit on top of a row
          somebody is reading, and a bar that comes and goes without moving
          anything reads as part of the screen behind it. */}
      {app.offline ? (
        <View style={[styles.offline, { paddingTop: inset.top + space.sm }]}>
          <Glyph name="offline" size={ICON.tiny} weight="bold" color={colour.goldInk} />
          <Text style={styles.offlineLine}>{strings.offlineBar}</Text>
        </View>
      ) : null}

      <View style={styles.body}>
        <NavigationContainer
          direction={direction}
          ref={nav}
          theme={navTheme}
          onReady={() => {
            pending.current?.();
            pending.current = null;
          }}
          onStateChange={() => setOnTabs(isOnTabs())}
        >
          <Root.Navigator screenOptions={{ headerShown: false, freezeOnBlur: true, ...(reduceMotion ? { animation: 'none' as const } : {}) }}>
            <Root.Screen name="Tabs">
              {/* ⚠️ NOTHING UNTIL THE STORED BAR IS IN (adversarial review):
                  mounting on `DEFAULT_BAR` first and swapping would remount
                  the whole tab set a moment later — see `barReady`, above. */}
              {() => (!barReady ? null : (
                <Tabs.Navigator screenOptions={{
                  headerShown: false, lazy: true, tabBarMinimizeBehavior: 'onScrollDown',
                }}>
                  {/* ⚠️ RE-RENDERED IN THE STORED ORDER (D18), KEYED BY NAME: a
                      kept tab keeps its route and stack, a removed one's stack
                      goes with it. More and a Focus slot never select — a
                      press opens the popover, or the one Focus route. */}
                  {tabs.map((tab) => (
                    <Tabs.Screen
                      key={tab}
                      name={tab}
                      listeners={tab === 'more' ? { tabPress: () => (moreOpen ? foldMore.current?.() : setMoreOpen(true)) } : LAUNCHERS.includes(tab) ? { tabPress: () => { setMoreOpen(false); go(tab as Dest); } } : { tabPress: () => setMoreOpen(false) }}
                      options={{
                        title: tab === 'more' ? barWords.more : CATALOGUE[tab].label(app.locale),
                        tabBarSelectionEnabled: tab !== 'more' && !LAUNCHERS.includes(tab),
                        tabBarIcon: Platform.OS === 'ios'
                          ? { type: 'sfSymbol', name: TAB_SYMBOL[tab] as never }
                          : ({ focused }) => ({ type: 'image', source: PNG[tab][focused ? 1 : 0] }),
                        // ⚠️ A COUNT ON iOS, WHERE '' DRAWS A FULL-SIZE EMPTY
                        // BADGE; '' ON ANDROID, WHICH IS ITS SMALL DOT (D17).
                        tabBarBadge: badge === tab ? (Platform.OS === 'ios' ? String(count) : '') : undefined,
                      }}
                    >
                      {/* ⚠️ iOS's More glass mounts INSIDE the focused tab, which UIKit
                          draws under its bar — so the real bar stays on top (owner).
                          The wrapper is always there: toggling it would remount the stack. */}
                      {() => <View style={styles.body}>{stack(tab)}{Platform.OS === 'ios' && tab === current ? morePopover : null}</View>}
                    </Tabs.Screen>
                  ))}
                </Tabs.Navigator>
              ))}
            </Root.Screen>
            {/* D2: one immersive instance over the tabs. A fresh `opened`
                remounts it — a mounted screen ignores its initial `asked`. */}
            <Root.Screen name="Focus">
              {({ route }) => {
                const { task, opened } = route.params as FocusParams;

                return <FocusScreen key={opened} task={task} onBack={back} onOpenDrawer={open} />;
              }}
            </Root.Screen>
            {/*
             * ⚠️ SIX SHEETS, ONE SHAPE (S1, D20, D23): each route's params
             * carry only a `{ ticket }` — `useSheet`/`useSheetRoute` in
             * `sheets/host.ts` hold the real props (callbacks included) in a
             * module map keyed by it. `headerShown: false` because every
             * body draws its own head; the rest is D20's per-sheet
             * presentation: Choice and Action get a grabber, the other four
             * none, and Filters the two-detent split. `contentStyle` is each
             * body's own ground, or `fitToContents` shows the theme's paper
             * as a strip under it.
             */}
            <Root.Screen name="choiceSheet" component={ChoiceSheetRoute} options={{
              headerShown: false, presentation: 'formSheet', sheetAllowedDetents: 'fitToContents', sheetGrabberVisible: true,
              contentStyle: { backgroundColor: colour.surface },
            }} />
            <Root.Screen name="actionSheet" component={ActionSheetRoute} options={{
              headerShown: false, presentation: 'formSheet', sheetAllowedDetents: 'fitToContents', sheetGrabberVisible: true,
              contentStyle: { backgroundColor: colour.surface },
            }} />
            <Root.Screen name="whenSheet" component={WhenSheetRoute} options={{
              headerShown: false, presentation: 'formSheet', sheetAllowedDetents: 'fitToContents',
              contentStyle: { backgroundColor: colour.surface },
            }} />
            {/* "Merge duplicate…" — the drawer's own `⋯`, drawer-only (`TaskActions`'s
                `drawer && canEdit` guard), so this route is never opened unanchored. */}
            <Root.Screen name="mergeSheet" component={MergeSheetRoute} options={{
              headerShown: false, presentation: 'formSheet', sheetAllowedDetents: 'fitToContents', sheetGrabberVisible: true,
              contentStyle: { backgroundColor: colour.surface },
            }} />
            {/* The eye — "who can see this task" (`AccessSheet.tsx`, the drawer's own trigger). */}
            <Root.Screen name="accessSheet" component={AccessSheetRoute} options={{
              headerShown: false, presentation: 'formSheet', sheetAllowedDetents: 'fitToContents', sheetGrabberVisible: true,
              contentStyle: { backgroundColor: colour.surface },
            }} />
            {/* Round 3, item 2: replaces `mineFiltersSheet`/`filtersSheet` —
                one Display panel for My tasks, a board AND Search now. */}
            <Root.Screen name="displaySheet" component={DisplaySheetRoute} options={{
              headerShown: false, presentation: 'formSheet', sheetAllowedDetents: [0.75, 1],
              contentStyle: { backgroundColor: colour.paper },
            }} />
            {/* A whole form (New/Edit habit): full height, the keyboard padded
                under it. Android: a `modal`, since its sheet is always hideable
                and a dirty form must be able to ask first (`FormSheet`). */}
            <Root.Screen name="formSheet" component={FormSheetRoute} options={{
              headerShown: false,
              presentation: Platform.OS === 'ios' ? 'formSheet' : 'modal',
              ...(Platform.OS === 'ios' ? { sheetAllowedDetents: [1], sheetGrabberVisible: true } : {}),
              contentStyle: { backgroundColor: colour.paper },
            }} />
            <Root.Screen name="credentialSheet" component={CredentialSheetRoute} options={{
              headerShown: false, presentation: 'formSheet', sheetAllowedDetents: 'fitToContents',
              contentStyle: { backgroundColor: colour.surface },
            }} />
            {/* ⚠️ THE DRAWER, BY VALUE (D20–D22): `pageSheet` (a modal on
                Android), one per task (`taskKey`), stacked by `showTask`. The
                native gesture pops the top one; closing it uncovers the one below,
                still mounted. Its own `beforeRemove` saves before any exit,
                which is what lets the swipe back in (owner, Q9). */}
            <Root.Screen name="task" getId={taskKey} options={{
              presentation: 'pageSheet', contentStyle: { backgroundColor: colour.paper },
            }}>
              {({ route, navigation }) => {
                const task = route.params as TaskParams;

                return (
                  <DrawerSheet
                    tenantId={task.tenantId}
                    taskId={task.id}
                    clientToken={task.clientToken}
                    onClose={() => popRoute(navigation, route.key)}
                    onOpenTask={(one) => showTask(one, true)}
                    onOpenBoard={openBoard}
                    onOpenNote={openNote}
                  />
                );
              }}
            </Root.Screen>
            {/* The description, full page (D4): Save or Discard, never a draft. Params `{ tenantId, id, clientToken }`. */}
            <Root.Screen name="descriptionEditor" component={DescriptionEditorScreen} options={{
              headerShown: false, presentation: Platform.OS === 'ios' ? 'fullScreenModal' : 'modal',
            }} />
            <Root.Screen name="note" getId={noteKey} options={{
              presentation: 'formSheet', sheetAllowedDetents: [0.6, 1], sheetGrabberVisible: true,
              contentStyle: { backgroundColor: colour.paper },
            }}>
              {({ route, navigation }) => <NoteSheet note={route.params as NoteRoute} onClose={() => popRoute(navigation, route.key)} onMakeTasks={openPlanAiSeeded} onOpenJournal={openJournal} />}
            </Root.Screen>
            <Root.Screen name="filePreview" component={FilePreviewSheetRoute} options={{
              presentation: 'fullScreenModal', contentStyle: { backgroundColor: colour.paper },
            }} />
            {/* ⚠️ CAPTURE, BY VALUE (S3, D20, D22): opened over any screen —
                and, D24, over the drawer, preset to a parent. iOS: a
                `formSheet`, `fitToContents`, keyboard-docked. Android: unverified
                on device, so `transparentModal` with today's known-good
                floating-card layout (`CaptureSheet`'s own `SheetChrome` draws
                it) rather than a formSheet fighting the keyboard's resize. */}
            <Root.Screen name="capture" options={{
              headerShown: false,
              presentation: Platform.OS === 'ios' ? 'formSheet' : 'transparentModal',
              ...(Platform.OS === 'ios' ? { sheetAllowedDetents: 'fitToContents' as const, sheetGrabberVisible: true } : {}),
              contentStyle: { backgroundColor: Platform.OS === 'ios' ? colour.surface : 'transparent' },
            }}>
              {({ route, navigation }) => {
                const params = route.params as {
                  spaceId?: number; sectionId?: number | null; parentTaskId?: number | null; parentClientToken?: string | null; due?: string | null;
                  at?: { time: string; minutes: number } | null;
                } | undefined;

                return (
                  <CaptureSheet
                    pageBoard={params?.spaceId != null ? { spaceId: params.spaceId, sectionId: params.sectionId ?? null } : null}
                    parentTaskId={params?.parentTaskId ?? null}
                    parentClientToken={params?.parentClientToken ?? null}
                    due={params?.due ?? null}
                    at={params?.at ?? null}
                    onClose={() => popRoute(navigation, route.key)}
                  />
                );
              }}
            </Root.Screen>
          </Root.Navigator>
        </NavigationContainer>
      </View>

      <DoneBanner
        label={detailLabels.doneNote}
        undoLabel={detailLabels.undo}
        // ⚠️ `+ space.sm`, NOT `- space.md` (adversarial review): `tabBarInset`
        // is now the bar's own top edge (`tabBarInset.ts`), so subtracting
        // put the banner back UNDER it. Matches the Fab's own clearance.
        style={[styles.done, { bottom: tabBarInset + space.sm }]}
      />

      {/* Fix round, finding 8: the generic notice — same clearance as `DoneBanner`. */}
      <NoticeBanner style={[styles.done, { bottom: tabBarInset + space.sm }]} />

      {/* Invitations by consent, and a downloaded update: persistent, stacked above the toasts' own slot. */}
      {onTabs ? (
        <View pointerEvents="box-none" style={[styles.invitations, { bottom: tabBarInset + space.sm + 64 }]}>
          <UpdateBanner />
          <InvitationBanner />
        </View>
      ) : null}

      {/* Android's sheet is a Modal over everything; iOS's glass lives in the tab, under the bar. */}
      {Platform.OS === 'ios' ? null : morePopover}
      <WorkspacePanel onSwitchSpace={() => { setLensOpen(false); go('boards'); }} open={lensOpen} onClose={() => setLensOpen(false)} unread={unreadByWorkspace(news?.news, happened ?? undefined)} onOpenBoard={openBoard} />

    </View>
    </OpenFocusContext.Provider>
    </NoticeContext.Provider>
    </DoneContext.Provider>
    </MoreOpenContext.Provider>
    </TabBarInsetContext.Provider>
  );
}

const styles = themed(() => ({
  shell: { flex: 1, backgroundColor: colour.paper },
  pageTitle: { flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: 260 },
  pageTitleText: { color: colour.ink, fontWeight: '600', flexShrink: 1 },
  body: { flex: 1 },
  // ⚠️ GOLD, NOT RED. Nothing has gone wrong and nothing has been lost — the
  // phone is doing exactly what it was built to do — so this is the colour the
  // product uses for "look at this", not the one it uses for a failure.
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    backgroundColor: colour.goldTint,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colour.line,
  },
  offlineLine: { ...text.small, color: colour.goldInk, flexShrink: 1 },
  // ⚠️ CLEARS THE FAB, RATHER THAN COVERING IT. Both sit at the same
  // `bottom`, and a banner spanning the full width used to sit on top of the
  // one control a reader would reach for right after completing a task — the
  // Fab, one screen's worth of "add another". The right inset is the Fab's
  // own footprint plus its margin from the edge.
  // ⚠️ `bottom` IS SET INLINE, FROM THE PUBLISHED TAB-BAR INSET (D10, adversarial review).
  done: { position: 'absolute', left: space.md, right: space.lg + FAB_SIZE + space.sm },
  invitations: { position: 'absolute', left: space.md, right: space.md, gap: space.sm },
}));

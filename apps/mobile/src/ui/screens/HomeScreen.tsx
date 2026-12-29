/**
 * Home, and the one control neither competitor has.
 *
 * ⚠️ "RESCHEDULE EVERYTHING LATE" IS THE CARD TO CARRY ACROSS. TickTick's
 * postpone flattens a backlog onto one afternoon; Asana has nothing at all.
 * This slides the whole run and keeps the gaps, and says what the last date
 * will be BEFORE it is pressed — because a six-week backlog honestly comes out
 * stretching six weeks forward.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import { Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card as Panel, Fab, toggleCard, useDone } from '../parts';
import { TaskSwipe } from '../rowPickers';
import { closeOpenSwipe } from '../swipeOpen';
import { openCapture } from '../sheets/CaptureSheet';
import { type ChoiceSheetProps } from '../sheets/ChoiceSheet';
import { pointOf, type Anchor } from '../sheets/ContextMenu';
import { useSheet } from '../sheets/host';
import { TaskListSection } from '@piju/ui/components/app/task/TaskListSection';
import { TaskRowContent, type TaskRowContentProps } from '@piju/ui/components/app/task/TaskRowContent';
import { FilesCardBody } from '@piju/ui/components/app/home/cards/FilesCardBody';
import { MentionsCardBody } from '@piju/ui/components/app/home/cards/MentionsCardBody';
import AssignedCardBody from '@piju/ui/components/app/home/cards/assigned';
import SpaceCardBody from '@piju/ui/components/app/home/cards/space';
import { FoldCard } from '@piju/ui/components/app/home/FoldCard';
import { ComingUp } from '@piju/ui/components/app/home/ComingUp';
import { LateBar } from '@piju/ui/components/app/home/LateBar';
import { SectionHead } from '@piju/ui/components/app/home/SectionHead';
import { comingUpShape } from '@piju/ui/components/app/home/cards/shapes';
import { ShowMore } from '@piju/ui/components/app/home/ShowMore';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { homeLabels } from '@piju/ui/home-labels';
import { taskRowModel } from '../taskRowModel';
import {
  homeFileKey, homeFileRowModel, homeLatestCard, homeLatestKey, homeMentionKey, homeMentionRowModel, homeShowMore, homeSpaceCardShape, HOME_FOLD_ROWS,
} from '../homeCardModels';
import { heldHomeFolds, heldHomeLatestTab, readHomeFolds, readHomeLatestTab, writeHomeFold, writeHomeLatestTab, type HomeLatestTab } from '../homeFolds';
import { toEntries } from '@piju/ui/components/app/HomeView';
import { SharedTokens } from '../SharedTokens';
import { hasSpaceIcon, SpaceIcon } from '../SpaceIcon';
import { TaskActions } from '../TaskActions';
import { NATIVE_HOLD, TaskHold } from '../TaskHold';
import { knock } from '../haptics';
import { HomeIntentions } from '@piju/ui/components/app/home/HomeIntentions';
import { Glyph, ICON, type IconName } from '../icons';
import { useReduceMotion } from '../reduceMotion';
import { APPLE_SEARCH_GLYPH, APPLE_SEARCH_HEIGHT, appleSearch } from '../searchField';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { LensNote, useWorkspaceLens, useWorkspaces } from '../workspaceLens';
import { WorkspaceButton } from '../WorkspaceMark';
import { RAIL_CLEARANCE } from '../surface';
import { activeDensity, colour, font, priorityStripe, radius, space, text, themed } from '../theme';
import { SUBTASK_TICK_GLYPH } from '@piju/ui/components/app/task/priorityTick';
import { lateLine, strings } from '../strings';
import { useApp, useView } from '../state';
import { home } from '@piju/core/view/home';
import { dayFocus, PRIORITY_MAX } from '@piju/core/view/dayFocus';
import { homeApprovals, homeAssigned, homeCreated, homeFiles, homeMentions, homeSpaceCards } from '@piju/core/view/homeCards';
import { HOME_LATEST_MARK, pulledEveryWorkspace, readMark, storedHomeCards } from '@piju/core/store/store';
import { rescheduleLate, scheduleTask } from '@piju/core/actions/write';
import { clockTime as trimClock, datedDay } from '@piju/core/when/format';
import { MILESTONE, type Card } from '@piju/core/view/cards';
import { MineCalendarChip } from '@piju/ui/components/app/mine/MineCalendarChip';
import { useDeviceEvents } from '../useDeviceEvents';
import { chipWords, icon } from './calendarChip';
import { cardToChip } from './calendarEvents';
import { journalWords } from '../journal';
import { HomeChecklist, HomeDayHead, phoneDayFocus, StaleReviewHost, useDayFocusRow } from './homeExtras';
import { PinnedBand, counted, keyOf, pinWords, pinnedCards } from '../pinning';

/** Home's band draws this many pins, then "See all" (D4). */
const PINNED_ROWS = 5;

export function HomeScreen({ onOpen, onOpenBoard, onOpenSearch, inboxCount = 0, onOpenInbox, onOpenWorkspaces, onSeeAllDue, onSeeAllPinned, onOpenPlan, onOpenJournal, onOpenSpaces, onOpenDay, onOpenWeek, onOpenWeekIntentions }: {
  onOpen: (card: Card) => void;
  onOpenBoard: (board: { tenantId: number; spaceId: number }) => void;
  /** The search field at the top of the page: opens Search with its field focused. */
  onOpenSearch: () => void;
  /** The bell at the header's right: how many things need the reader, and where it opens (the Inbox). */
  inboxCount?: number;
  /** ⚠️ STABLE — it is an effect dependency, so an inline arrow re-sets the header every render. */
  onOpenInbox?: () => void;
  /** The workspace switcher at the header's left (O14) — absent, or below two workspaces, no button. ⚠️ STABLE, an effect dependency. */
  onOpenWorkspaces?: () => void;
  /**
   * "See all" beside Needs you — the web's `/mine?view=list&group=due&
   * done=hide` (`HomeScreen::needsYou()`, `app/Services/HomeScreen.php:598`).
   * Optional and reported rather than wired: My tasks has no route param yet
   * for "grouped by due, done hidden" on this client, and `nav.ts`/`Shell.tsx`
   * are outside this batch's files. Absent, the control does not draw.
   */
  onSeeAllDue?: () => void;
  /** "See all pinned" under the band: My tasks on its Pinned preset. Absent, no control. */
  onSeeAllPinned?: () => void;
  /** "Plan my day", under the date (the screen web and desktop have). Absent, no row. */
  onOpenPlan?: () => void;
  /** "Today's note", under "Plan my day" (daily-note plan D1): the reader's note for the day it is handed. Absent, no row. */
  onOpenJournal?: (day: string) => void;
  /** A Coming-up cell: the plan screen on that day (`Shell.tsx` pushes `planDay` with `{ day }`). Absent, the cells do nothing. */
  onOpenDay?: (day: string) => void;
  /** Coming up's "Week view": the calendar. Absent, the link does nothing. */
  onOpenWeek?: () => void;
  /** The block's week row: the intentions editor for this Monday. Absent, the row does nothing. */
  onOpenWeekIntentions?: (monday: string) => void;
  /** The checklist's "Create a space" step: the Spaces tab. Absent, that step does nothing. */
  onOpenSpaces?: () => void;
}): React.ReactElement {
  const app = useApp();
  const navigation = useNavigation();
  const ios = Platform.OS === 'ios';
  // ⚠️ THE FIELD IS COLLAPSED AT REST ON iOS AND OPENS ON A PULL (Mail's gesture). Scrolling it out of view cannot
  // work here: a scroll past the resting offset collapses the LARGE TITLE with it, and RN's `contentOffset` prop is
  // lost to the automatic inset. So the field takes no room until a pull past the resting offset, which UIKit
  // reports as the most negative offset it settled on (it applies the inset in steps, each one a scroll event).
  const [searchOpen, setSearchOpen] = useState(!ios);
  // The field slides open rather than popping: Fabric ignores `LayoutAnimation` inside this ScrollView.
  const reveal = useRef(new Animated.Value(ios ? 0 : 1)).current;
  const reduceMotion = useReduceMotion();
  const rest = useRef(0);
  const settled = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (settle.current) clearTimeout(settle.current); }, []);
  const sayDone = useDone();
  const rowLabels = taskRowLabels(app.locale);
  const labels = surfaceLabels(app.locale);
  // Today's events from the phone's own calendars, above the Today rows (L16) — never counted as tasks.
  const phoneEvents = useDeviceEvents(app.today, true);
  // ⚠️ THE LATE CARD'S SHIFT WORDS, root-level like the desktop's own
  // `shiftShape()` reads (`homeCardModels.ts`) — never `js`, and never a word
  // typed in this file. `ShiftOption.key` carries no label of its own (core
  // holds no English), so this is where a key becomes a chip's text.
  const words = homeLabels(app.locale);
  // O14: the device-wide workspace lens narrows every read below; it never changes where a new task lands.
  const workspaceLens = useWorkspaceLens();
  const { workspaces } = useWorkspaces();
  const view = useView(
    (held) => home(held.db, held.today, { mineOnly: true, tenantId: workspaceLens, first: held.first, clock: held.clockFormat }),
    [app.first, app.clockFormat, workspaceLens]
  );
  // ⚠️ TODAY'S TOP PRIORITY AND THE WEEK'S INTENTIONS: this device's own rows, drawn online or not (`app.today` rolls at midnight).
  const dayFocusView = phoneDayFocus(useView((held) => dayFocus(held.db, held.today), []));
  const dayFocusRow = useDayFocusRow(dayFocusView);
  const [acting, setActing] = useState<{ card: Card; at?: Anchor } | null>(null);
  // The reader's pins (D5): a band above the lists, and left out of the lists below it. The pills' counts still include them.
  const pinned = useView((held) => pinnedCards(held.db, held.today, held.clockFormat, workspaceLens), [app.clockFormat, workspaceLens]) ?? [];
  const pinnedKeys = new Set(pinned.map(keyOf));
  const unpinned = (cards: Card[]): Card[] => cards.filter((card) => !pinnedKeys.has(keyOf(card)));
  // The stale review lives under the late bar and ends with it.
  const [reviewing, setReviewing] = useState(false);
  // Another workspace is another set of tasks: the review's snapshot no longer applies.
  useEffect(() => { setReviewing(false); }, [workspaceLens]);
  const openShift = useSheet<ChoiceSheetProps<string>>('choiceSheet');
  // ⚠️ THE SAME TWO COMPONENTS THE WEB'S FILES/MENTIONS CARDS DRAW, fed from
  // this device's own local projection — `dev-docs/2026-09-21-web-
  // components-on-the-phone.md` batch 1. `mentions` is `null` (not an empty
  // card) until `homeMentions()` knows who this reader is; `files`/`mentions`
  // sections below are left off the page entirely for that same null.
  const files = useView((held) => homeFiles(held.db, held.today, undefined, workspaceLens, held.clockFormat), [app.clockFormat, workspaceLens]);
  const mentions = useView((held) => homeMentions(held.db, held.today, undefined, workspaceLens, held.clockFormat), [app.clockFormat, workspaceLens]);
  // ⚠️ THE SERVER'S OWN `OverviewDigest::approvals()`, ON THIS DEVICE'S COPY OF
  // THE SAME ROWS — batch 2. It never answers `null`: without a stored
  // identity it widens to every open approval and says so through `mine`, so
  // the heading below stops claiming they are this reader's rather than the
  // rows disappearing. See `homeApprovals()`'s own note.
  const approvals = useView((held) => homeApprovals(held.db, held.today, undefined, workspaceLens, held.clockFormat), [app.clockFormat, workspaceLens]);
  // ⚠️ "LATEST TASKS" AND "SPACES" — batch H, the same two core lists the
  // desktop's `latestCard()`/`spaceCard()` shape (`packages/core/view/
  // homeCards.ts`'s `homeAssigned`/`homeCreated`/`homeSpaceCards`), fed
  // through the SAME Tier A card bodies the desktop mounts
  // (`@piju/ui/components/app/home/cards/assigned` and `.../space`) rather
  // than a second port. `latestKnown` mirrors `filesKnown`'s own reasoning —
  // `home_latest` is its own mark (`HOME_LATEST_MARK`), separate from the
  // per-workspace pull cursor `pulledEveryWorkspace()` reads, so "Latest
  // tasks" waits for its own feed key rather than either files' or
  // approvals'.
  const latestAssigned = useView((held) => homeAssigned(held.db, held.today, workspaceLens, held.clockFormat), [app.clockFormat, workspaceLens]);
  const latestAdded = useView((held) => homeCreated(held.db, held.today, undefined, workspaceLens, held.clockFormat), [app.clockFormat, workspaceLens]);
  const latestMark = useView((held) => readMark(held.db, HOME_LATEST_MARK), []);
  const latestKnown = latestMark !== null;
  const spaceCards = useView((held) => homeSpaceCards(held.db, held.today, workspaceLens), [workspaceLens]);
  const homeCards = useView((held) => storedHomeCards(held.db), []);
  // ⚠️ "LATEST TASKS"' OWN TAB, REMEMBERED — `AssignedCardBody` reads
  // `initialTab` once, at mount, so a mount before the stored choice has
  // landed would freeze on the wrong tab forever. `key` below forces a
  // remount whenever the RESOLVED tab actually changes — including the one
  // time it moves from this render's eager guess to the mark's real answer
  // — which is the same trade `latestTab`'s own default takes for granted
  // everywhere else on this screen.
  const storedLatestTab = useView((held) => readHomeLatestTab(held.db), []);
  const [pickedLatestTab, setPickedLatestTab] = useState<HomeLatestTab | null>(null);
  const latestTab: HomeLatestTab = pickedLatestTab ?? storedLatestTab ?? heldHomeLatestTab() ?? 'assigned';
  const selectLatestTab = (next: string) => {
    const tab: HomeLatestTab = next === 'added' ? 'added' : 'assigned';

    setPickedLatestTab(tab);
    void writeHomeLatestTab(app.db, tab);
  };
  const [filesRevealed, setFilesRevealed] = useState(false);
  const [mentionsRevealed, setMentionsRevealed] = useState(false);
  const [approvalsRevealed, setApprovalsRevealed] = useState(false);
  const [latestRevealed, setLatestRevealed] = useState(false);
  // ⚠️ THE FOLD OUTLIVES THE SCREEN, AND THE APP. The web keeps the same fact
  // in `localStorage`, per browser; this client's equivalent is a row in its
  // own database (`home_folds`, schema v12) — so a card shut on the train is
  // still shut tomorrow morning. `writeHomeFold` is deliberately NOT followed
  // by `app.touch()`: a fold changes nothing any list queries, and bumping the
  // revision would re-run every projection on this screen for a chevron.
  //
  // ⚠️ AND `heldHomeFolds()` IS WHY NOTHING FLASHES. `useView` answers `null`
  // on the first render, so reading the fold through it alone drew every card
  // OPEN and then collapsed the shut ones — on every mount, because this
  // screen's own state went with the screen. The process holds the answer now
  // (`homeFolds.ts`); `chosen` is only this mount's un-committed taps laid
  // over it, which is what repaints a chevron without waiting for SQLite.
  const storedFolds = useView((one) => readHomeFolds(one.db), []);
  const [chosenFolds, setChosenFolds] = useState<Record<string, boolean>>({});
  const folds = { ...(storedFolds ?? heldHomeFolds() ?? {}), ...chosenFolds };
  const cardOpen = (name: string): boolean => folds[name] ?? true;
  const toggleFold = (name: string) => {
    const next = !cardOpen(name);

    setChosenFolds((was) => ({ ...was, [name]: next }));
    void writeHomeFold(app.db, name, next);
  };
  // ⚠️ THE LATE BAR AND COMING UP'S ROWS ARE SHUT UNTIL OPENED (Q3, Q16): read as `=== true`, never through `cardOpen`,
  // whose `?? true` would draw an unchosen one open. The same `home_folds` row the cards use, under `late` and `soon`.
  const lateOpen = folds.late === true;
  const soonOpen = folds.soon === true;
  const toggleShown = (name: 'late' | 'soon') => {
    const next = folds[name] !== true;

    setChosenFolds((was) => ({ ...was, [name]: next }));
    void writeHomeFold(app.db, name, next);
  };
  const noIcon = () => null;
  const workspaceMark = { glyph: <Glyph name="workspace" size={ICON.tiny} color={colour.muted} />, label: mobileLabels(app.locale).workspace };
  /**
   * ⚠️ THE CARD SHELL ASKS FOR ITS GLYPHS BY THE WEB'S OWN FONT AWESOME
   * CLASSES — `FoldCard` hard-codes `fas fa-chevron-up`/`-down` for its fold
   * mark — so this maps those, and the names the cards below choose, onto the
   * phone's own set. An unknown class draws nothing rather than a placeholder.
   */
  const cardGlyphs: Record<string, IconName> = {
    board: 'board', attach: 'attach', person: 'person', inbox: 'inbox',
    // The web's own two for these cards (`HomeScreen::todayPlanCard()` and
    // `approvalsCard()`), mapped onto the nearest glyph this phone ships.
    'fas fa-hourglass-half': 'when', 'fas fa-stamp': 'tick', 'fas fa-clock': 'when',
    'fas fa-chevron-up': 'collapse', 'fas fa-chevron-down': 'expand',
    // `SpaceCardBody`'s "See all" arrow, and a board with neither a picture
    // nor an emoji (`SpaceGlyph::of()`'s own default class) — the same two
    // `spaceCard()` sends the web. A board's own icon class is drawn from its
    // outline by `SpaceIcon`; a class neither carries draws no glyph.
    'fas fa-arrow-right': 'forward', 'fas fa-table-columns': 'board',
  };
  const cardIcon = (glyph: string) => {
    const name = cardGlyphs[glyph];

    if (name === undefined) return <SpaceIcon glyph={glyph} size={ICON.tiny} color={colour.faint} />;

    return <Glyph name={name} size={ICON.tiny} color={colour.faint} />;
  };
  // The late bar's clock is brick and the chevrons are the accent, the way the web draws them.
  const barIcon = (glyph: string) => (glyph === 'fas fa-clock' ? <Glyph name="when" size={ICON.inline} color={colour.brickInk} />
    : glyph === 'fas fa-chevron-up' || glyph === 'fas fa-chevron-down' ? <Glyph name={glyph === 'fas fa-chevron-up' ? 'collapse' : 'expand'} size={ICON.tiny} color={colour.accentDeep} />
      : cardIcon(glyph));
  // ⚠️ RESOLVED BY `rowKey`, NEVER BY THE NUMBER. Two workspaces on this device
  // can both hold a task 6 (and an attachment 4), and `find(one => one.id ===
  // id)` answers with the first of them whichever row was pressed — so the
  // second row opened the other workspace's task. The shared row hands its own
  // key back with the press; `homeFileKey`/`homeMentionKey` are the one place
  // that key is built, for both the model and this lookup.
  const openFile = (_id: number, rowKey: string) => {
    const found = files?.files.find((one) => homeFileKey(one) === rowKey);

    if (found) {
      onOpen(found.task);
    }
  };
  const openMention = (_taskId: number, rowKey: string) => {
    const found = mentions?.mentions.find((one) => homeMentionKey(one) === rowKey);

    if (found) {
      onOpen(found.card);
    }
  };
  // ⚠️ THE SAME RESOLVED-BY-KEY RULE, over BOTH lists at once — a task can be
  // in "Assigned to you" or "Added by you" and the row hands back whichever
  // tab it actually came from (`HomeEventRow`'s own `rowKey`).
  //
  // ⚠️ `rowKey` IS OPTIONAL HERE, not because it is ever actually missing —
  // `HomeEventRow` always calls with both — but because this is handed to
  // `AssignedCardBody` as `onOpenEvent`, and `HomeCardComponentProps` (the
  // generic contract every card body but this file's own two others share)
  // declares that callback as `(taskId: number) => void`. A required second
  // parameter there is a function TypeScript refuses to assign to a
  // one-argument slot at all ("too few arguments"); an optional one is.
  const openLatest = (taskId: number, rowKey?: string) => {
    const rows = [...(latestAssigned ?? []), ...(latestAdded ?? [])];
    const found = rowKey === undefined ? rows.find((one) => one.card.id === taskId) : rows.find((one) => homeLatestKey(one) === rowKey);

    if (found) {
      onOpen(found.card);
    }
  };
  // ⚠️ THE ⋯ MENU (review round, batch H) — the desktop's own `latestMenu()`/
  // `mentionMenu()` (`apps/desktop/src/views/Home.tsx:258,262`) open the SAME
  // task-action sheet the approvals card's long-press does here
  // (`setActing`); a plain tap on ⋯ needs no `at` anchor, matching how
  // approvals already opens it. `HomeEventRow`'s own `onRowMenu` hands back
  // only the bare `taskId` (never a `rowKey`), so — like the desktop's own
  // two — this resolves "the first row drawn with it" on a same-numbered
  // collision across workspaces; a known, reported limitation, not a new
  // one this file invents.
  const latestMenu = (taskId: number) => {
    const found = [...(latestAssigned ?? []), ...(latestAdded ?? [])].find((one) => one.card.id === taskId);

    if (found) {
      setActing({ card: found.card });
    }
  };
  const mentionMenu = (taskId: number) => {
    const found = mentions?.mentions.find((one) => one.card.id === taskId);

    if (found) {
      setActing({ card: found.card });
    }
  };
  // ⚠️ "NOT KNOWN YET" IS NOT "NONE", AND THE PROOF IS A CURSOR. `homeFiles()`
  // answers `{ files: [] }` on a device that holds no spaces at all, and
  // `homeApprovals()` answers `{ approvals: [] }` the same way — which is
  // exactly what this phone looks like before its first feed page lands.
  // Drawing "no files added lately" or "nothing is waiting for your approval"
  // there is a claim about workspaces this device has never read.
  //
  // ⚠️ AND IT IS NOT `app.syncedAt`, WHICH ANSWERED THIS WRONG THREE WAYS.
  // That clock is stamped in a `finally`, so a run whose second workspace
  // threw still set it; it is `useState(null)`, so a phone that had synced for
  // months opened offline claiming it held nothing; and it says nothing about
  // WHICH workspaces were read. `pulledEveryWorkspace()` reads the cursor rows
  // instead — on disk, one per workspace, written inside the transaction that
  // applied a pull. See its own note.
  const readEverything = useView((one) => pulledEveryWorkspace(one.db), []) === true;
  const filesKnown = files !== null && (files.files.length > 0 || readEverything);
  const approvalsKnown = approvals !== null && (approvals.approvals.length > 0 || readEverything);
  // ⚠️ THE READER'S OWN LAYOUT (review round, batch H). The web/desktop's
  // "hide this card" and "move this card" both write ONE row, `home_cards`
  // (`HomeCardPreference`), and every client that draws these cards must
  // honour it or a card the reader hid there keeps showing here. `toEntries`
  // (moved to `@piju/ui/components/app/HomeView`, the desktop's own private
  // copy until this round) turns the stored `stacks` into `card`/`slot`/
  // `place` entries exactly as the desktop reads them; this screen keeps
  // only the `card` ones, in order, dropping a hidden (`-name`) or
  // undrawable (a name this screen has no body for — `today_plan`, `badges`,
  // `blocked`, `notes`) one from the page rather than the arrangement.
  // ⚠️ AN EMPTY CARD STEPS ASIDE INTO ONE "ALL QUIET" LINE, as the web's does (`HomeScreen::cardDeclines()`).
  const assignedEmpty = latestAssigned !== null && latestAdded !== null && latestKnown && latestAssigned.length + latestAdded.length === 0;
  const mentionsEmpty = mentions !== null && mentions.mentions.length === 0;
  const cardDrawable = new Set<string>([
    ...(approvals && approvalsKnown ? ['approvals'] : []),
    ...(latestAssigned !== null && latestAdded !== null && latestKnown && !assignedEmpty ? ['assigned'] : []),
    ...(mentions !== null && !mentionsEmpty ? ['mentions'] : []),
    ...(files && filesKnown ? ['files'] : []),
    ...(spaceCards ?? []).map((one) => `space${one.slot}`),
  ]);
  // A device that has never pulled the default workspace's feed has no
  // stored layout yet — this is ONLY that brief window's fallback. Once a
  // pull lands, `homeCards.stacks` is the server's own resolved layout
  // (`HomeCardPreference::defaults()` already bakes the space slots into
  // it), same as the desktop's `DEFAULT_LAYOUT`. The space slots are listed
  // here too so a `spaceCards` answer that lands before `homeCards` does is
  // still drawn rather than silently dropped for that one render. Files is hidden
  // in it (Q1): a fresh install has no saved layout, and the server's default hides it too.
  const homeCardsDefault: string[][] = [['approvals', 'assigned', 'mentions', '-files', ...(spaceCards ?? []).map((one) => `space${one.slot}`)]];
  // The empty two are still PLACED (a card the reader hid stays hidden and says nothing) — only not drawn.
  const placed = toEntries(homeCards?.stacks ?? homeCardsDefault, new Set([...cardDrawable, ...(assignedEmpty ? ['assigned'] : []), ...(mentionsEmpty ? ['mentions'] : [])]))
    .flat()
    .filter((entry) => entry.kind === 'card')
    .map((entry) => entry.card);
  const cardOrder = placed.filter((name) => cardDrawable.has(name));
  const quiet = placed.flatMap((name) => (name === 'assigned' && assignedEmpty ? [words.quiet.assigned] : name === 'mentions' && mentionsEmpty ? [words.quiet.mentions] : []));
  // ⚠️ THE HEADING MAY NOT SAY "YOURS" WHERE THE LIST IS NOT. `mine` is false
  // on a device with no stored identity, where the rows are every open
  // approval rather than this reader's — see `homeApprovals()`.
  const approvalsHeading = approvals?.mine === false ? labels.homeApprovalsHeadingAny : labels.homeApprovalsHeading;
  const approvalsEmpty = approvals?.mine === false ? labels.homeApprovalsEmptyAny : labels.homeApprovalsEmpty;
  const approvalsMore = approvals === null ? null : homeShowMore(approvals.approvals.length, labels.homeShowMore);
  const approvalsDrawn = approvals === null ? []
    : approvalsRevealed ? approvals.approvals : approvals.approvals.slice(0, HOME_FOLD_ROWS);

  const toggle = (card: Card) => toggleCard(app, card, sayDone);

  // ⚠️ TODAY IS `view.today`, NOT `needsYou.cards` (owner, 2026-10-16): My tasks' membership, open, due today, no approval — so an
  // unassigned personal-board task and a blocked one are in it, as the old Today lens drew them. PINNED: counted (headline, link) and
  // drawn in the band above; only the rows leave the group.
  const needsToday = view ? unpinned(view.today) : [];
  const needsOverdue = view ? unpinned(view.needsYou.cards).filter((card) => card.dueDate !== app.today) : [];
  // ⚠️ THE READER'S OWN COUNTS, ONE SET FOR THE HEADLINE, THE CLEAR PANEL AND THE LINK. `late.mineCount` is their open late tasks
  // (core's `late` also counts what a teammate owns); today is everything `view.today` holds.
  const lateCount = view?.late.mineCount ?? 0;
  const todayCount = view ? view.today.length : 0;
  // A non-breaking space holds the headline's height while the view loads, so the page does not jump.
  const headline = view ? words.headline(lateCount, todayCount) : '\u00a0';
  const clearDay = view !== null && lateCount + todayCount === 0;
  const lateBar = view !== null && lateCount > 0
    ? { title: words.lateTitle(lateCount), oldest: view.late.mineOldestLabel ? words.lateOldest(view.late.mineOldestLabel) : null }
    : null;
  // "Showing x of y · See all" says what is ON SCREEN of the headline's own total: every today row (group or band), plus the late
  // rows while the bar shows them. With the bar shut it is "See all".
  const lateShown = lateBar !== null && lateOpen;
  const seeTotal = lateCount + todayCount;
  const seeDrawn = todayCount + (lateShown && view ? view.needsYou.cards.filter((card) => card.dueDate !== app.today).length : 0);
  const seeAll = view && seeTotal > 0 && onSeeAllDue
    ? { label: seeDrawn < seeTotal && (lateShown || lateBar === null) ? words.showingOf(seeDrawn, seeTotal) : words.seeAll, onPress: onSeeAllDue }
    : null;
  // ⚠️ THE RESCHEDULE DOOR OUTLIVES THE BAR: core's `late.count` is every EDITABLE late card, a teammate's included, and the choice
  // sheet moves exactly that set. With none of the reader's own late there is no bar (its title counts only theirs), so the door stands alone.
  const shiftDoor = view !== null && lateBar === null && view.late.count > 0;
  const todayEvents = phoneEvents.chipsFor(app.today);
  // Today's timeline, the desktop's Today card (`HomeToday.tsx`): the timed tasks due today beside the phone's events,
  // all-day events first, then by clock (an event before a task at the same minute).
  const todayRows = [
    ...todayEvents.map((event) => ({ key: `event:${event.key}`, at: event.chip.time ?? '', event, card: null })),
    ...(view ? view.today : []).flatMap((card) => (trimClock(card.dueTime) === null ? []
      : [{ key: `task:${card.tenantId}:${card.id}`, at: trimClock(card.dueTime) as string, event: null, card }])),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const soonRows = view ? unpinned(view.dueSoon.cards) : [];
  const comingAll = view ? comingUpShape(view.comingUp, words, app.locale) : null;
  // ⚠️ THE PHONE HAS NO WEEK LAYOUT: the door opens the calendar (the month), so it says so rather than "Week view".
  const coming = comingAll === null ? null : { ...comingAll, week: { ...comingAll.week, label: strings.calendar }, days: comingAll.days.filter((day) => day.first !== null) };
  // "Pull one into today" (Q13): the soonest Coming-up task moves to today, and the toast's Undo sends back the day and time it held.
  const pullTask = view ? view.comingUp.find((day) => day.first !== null)?.first ?? null : null;
  const pullOne = async () => {
    if (!pullTask) return;

    await scheduleTask(app.db, pullTask.tenantId, pullTask.id, { due_date: app.today });
    app.touch();
    sayDone({
      tenantId: pullTask.tenantId, id: pullTask.id,
      note: mobileLabels(app.locale).dueChanged,
      action: {
        label: taskDetailLabels(app.locale).undo,
        run: () => {
          void (async () => {
            await scheduleTask(app.db, pullTask.tenantId, pullTask.id, { due_date: pullTask.dueDate, due_time: pullTask.dueTime });
            app.touch();
          })();
        },
      },
    });
  };

  const shiftOptionLabel = (key: string): string => (
    key === 'today' ? words.when.today
      : key === 'tomorrow' ? words.when.tomorrow
        : key === 'monday' ? words.when.monday
          : words.nextWeek
  );

  const slide = async (option: { day: string }) => {
    if (!view) {
      return;
    }

    await rescheduleLate(
      app.db,
      view.late.cards
        .filter((card) => card.dueDate !== null)
        .map((card) => ({ tenantId: card.tenantId, id: card.id, dueDate: card.dueDate as string })),
      option.day
    );

    app.touch();
  };

  // The late bar's Reschedule: the four starts in a sheet. Its count is `view.late.count`, the EDITABLE set the write moves.
  const openLateChoices = () => {
    if (!view) return;

    openShift({
      title: lateLine(view.late.count),
      choices: view.late.options.map((one) => ({
        value: one.key,
        label: shiftOptionLabel(one.key),
        detail: `${words.shiftCount(one.count)}${one.lastLandsLabel ? ` · ${words.shiftReaches(one.lastLandsLabel)}` : ''}`,
      })),
      onChoose: (key) => {
        const picked = view.late.options.find((one) => one.key === key);

        if (picked) void slide(picked);
      },
      onClose: () => {},
    });
  };

  // ⚠️ THE INBOX'S BELL, NATIVE (D9): `unstable_headerRightItems` on iOS (an SF
  // Symbol with a native badge), `headerRight` on Android, which does not read
  // the iOS one. The badge is gone at 0.
  useEffect(() => {
    const label = inboxCount > 0 ? mobileLabels(app.locale).inboxNew.replace(':n', String(inboxCount)) : strings.inbox;

    // O14: the workspace switcher, header-left — none below two workspaces.
    const switcher = onOpenWorkspaces && workspaces.length > 1 ? <WorkspaceButton onPress={onOpenWorkspaces} /> : null;

    navigation.setOptions({
      headerLeft: switcher ? () => switcher : undefined,
      // Android has no large title: an inline "Home" ran into the switcher. The tab bar names the screen.
      // An empty view, not null: null falls back to `title` (as My tasks').
      headerTitle: Platform.OS === 'android' && switcher ? () => <View /> : undefined,
      unstable_headerLeftItems: switcher ? () => [{ type: 'custom', element: switcher, hidesSharedBackground: true }] : undefined,
      headerRight: () => (
        <Pressable onPress={onOpenInbox} hitSlop={12} accessibilityRole="button" accessibilityLabel={label} testID="home-open-inbox">
          <Glyph name="follow" size={ICON.rail} color={colour.accentDeep} />
          {inboxCount > 0 ? <View style={styles.bellBadge} testID="home-inbox-badge"><Text style={styles.bellBadgeText}>{inboxCount > 99 ? '99+' : inboxCount}</Text></View> : null}
        </Pressable>
      ),
      unstable_headerRightItems: () => [{
        type: 'button',
        label,
        icon: { type: 'sfSymbol', name: 'bell' },
        accessibilityLabel: label,
        badge: inboxCount > 0 ? { value: inboxCount } : undefined,
        onPress: onOpenInbox,
      }],
    });
  }, [navigation, onOpenInbox, inboxCount, app.locale, onOpenWorkspaces, workspaces.length, workspaceLens]);

  // ⚠️ ONE SHAPE, THREE CALLERS. Needs you, Today and 7 days all draw the same
  // gesture set — a tap opens the task, the tick completes or reopens it, a
  // swipe reveals When / Priority and Move (O21), a long press anchors the task
  // menu — over three different arrays, so this is parameterised on the array
  // and the row keys' own prefix rather than written three times.
  // iOS: the native long-press menu round the row — the rows `acting`'s `TaskActions` draws.
  const hold = (card: Card, row: React.ReactElement): React.ReactElement => (NATIVE_HOLD
    ? <TaskHold card={card} onOpen={() => onOpen(card)}>{row}</TaskHold>
    : row);

  // D-phone-redesign: comfortable/compact, everywhere this screen draws a
  // task row (`TaskListSection`'s own path) — `renderItem` is the opt-in
  // `TaskListSection` added for exactly this, so nothing else about it moves.
  const renderTaskRow = (content: TaskRowContentProps) => <TaskRowContent {...content}
    compact={activeDensity() === 'compact'} metaOneLine labelsInline assigneeAvatarEnd
    workspaceMark={workspaceMark}
    hidePriorityWord={content.task.priority?.tone !== 'urgent' && content.task.priority?.tone !== 'high'} />;

  // Same glyph colour rule as `TaskRow.tsx`: a Phosphor SVG needs its `color`
  // named explicitly, read off `priorityStripe` (urgent/high → brick/gold,
  // same as `priorityTick`), muted otherwise.
  const subtaskIcon = (card: Card) => (glyph: string): React.ReactNode =>
    glyph === SUBTASK_TICK_GLYPH ? <Glyph name="subtasks" size={ICON.tick} color={priorityStripe(card.priority) ?? colour.muted} weight="bold" /> : null;

  // Home is the reader's own list: their face on it is nothing new (the approvals card too).
  const isMe = (card: Card) => app.me !== null && card.assignedTo === app.me;
  const rowsOf = (cards: Card[] | null, prefix: string, dayShown: boolean | ((card: Card) => boolean) = false, countdown = false, bleed: number = space.lg) => ({
    items: cards ? cards.map((card) => ({
      key: `${card.tenantId}:${card.id}`, task: taskRowModel(countdown ? counted(card, app.today, app.locale) : card, rowLabels, app.manyWorkspaces, undefined, false, isMe(card), typeof dayShown === 'function' ? dayShown(card) : dayShown, app.clockFormat), labels: { ...rowLabels, unassigned: undefined },
      onToggle: card.type === MILESTONE ? undefined : () => void toggle(card), icon: subtaskIcon(card),
    })) : null,
    renderItem: renderTaskRow,
    wrapRow: (key: string, row: React.ReactElement) => {
      const card = cards?.find((one) => `${one.tenantId}:${one.id}` === key);

      if (!card) return row;

      // O21: When to the right, Priority and Move to the left — the tick completes.
      return (
        // `bleed`: the rows sit flush in their card (or the late bar), whose padding the swiped row carries itself.
        <TaskSwipe card={card} bleed={bleed}>
          {(acts) => hold(card, (
            <Pressable
              testID={`home-${prefix}-press-${key}`}
              accessibilityValue={card.priority === 'urgent' || card.priority === 'high' ? { text: rowLabels.priorities[card.priority] } : undefined}
              accessibilityActions={acts.actions.length > 0 ? [{ name: 'activate' }, ...acts.actions] : undefined}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'activate') onOpen(card);
                else acts.run(event.nativeEvent.actionName);
              }}
              onPress={() => onOpen(card)}
              onLongPress={NATIVE_HOLD ? undefined : (event) => { knock(); setActing({ card, at: pointOf(event) }); }}
              delayLongPress={600}
            >
              {row}
            </Pressable>
          ))}
        </TaskSwipe>
      );
    },
  });

  return (
    <SharedTokens><View style={styles.screen} collapsable={false}>
    {/* ⚠️ `collapsable={false}`: FABRIC HOISTS A PAINT-ONLY VIEW'S CHILDREN INTO ITS
        PARENT, leaving this View an EMPTY first subview in front of the ScrollView — UIKit's
        first-subview walk then finds no scroll view, so the large title never collapsed. */}
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      onScrollBeginDrag={closeOpenSwipe}
      scrollEventThrottle={16}
      onScroll={ios && !searchOpen ? (event) => {
        const y = event.nativeEvent.contentOffset.y;

        if (settled.current) {
          if (y < rest.current - 8) {
            setSearchOpen(true);
            Animated.timing(reveal, { toValue: 1, duration: reduceMotion ? 0 : 260, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
          }

          return;
        }

        rest.current = Math.min(rest.current, y);
        if (settle.current) clearTimeout(settle.current);
        settle.current = setTimeout(() => { settled.current = true; }, 300);
      } : undefined}
    >
      {/* A field-shaped door to Search (iOS Mail/Notes placement), not a native
          search bar: that would filter Home rather than open Search. */}
      <Animated.View style={ios ? { height: reveal.interpolate({ inputRange: [0, 1], outputRange: [0, APPLE_SEARCH_HEIGHT + space.md] }), opacity: reveal, overflow: 'hidden' } : null} testID="home-search-reveal" pointerEvents={searchOpen ? 'auto' : 'none'}>
      <Pressable onPress={onOpenSearch} accessibilityRole="button" accessibilityLabel={strings.search} style={ios ? [appleSearch.box, styles.searchIos] : styles.search} testID="home-search">
        <Glyph name="search" size={ios ? APPLE_SEARCH_GLYPH : ICON.rail} color={colour.muted} />
        <Text style={ios ? [appleSearch.text, { color: colour.muted }] : [text.body, styles.searchText]} numberOfLines={1}>{ios ? strings.search : strings.searchPlaceholder}</Text>
      </Pressable>
      </Animated.View>

      <LensNote />

      {/* ⚠️ THE DAY SHEET (Q7): the date, the headline over the reader's OWN counts — `late.mineCount` and what is due today
          beside it, never core's `late` (teammates' tasks included) — and the glance as the one subline. */}
      <View style={styles.head}>
        <HomeDayHead cards={view ? view.today : null} lens={workspaceLens} phoneEvents={phoneEvents} date={datedDay(app.today, app.today)} headline={headline} />
      </View>

      {dayFocusView ? (
        <View style={{ marginHorizontal: space.lg, marginBottom: space.md }}>
          <HomeIntentions
            data={dayFocusView}
            words={words.dayFocus}
            max={PRIORITY_MAX}
            editable
            icon={dayFocusRow.icon}
            linked={dayFocusRow.linked}
            onSavePriority={dayFocusRow.onSavePriority}
            onTick={dayFocusRow.onTick}
            onOpenWeek={() => onOpenWeekIntentions?.(dayFocusView.week.monday)}
            testID="home-intentions"
          />
        </View>
      ) : null}

      {app.transport && !app.offline ? (
        <HomeChecklist lens={workspaceLens} onOpenCapture={() => openCapture()} onSeeAllDue={onSeeAllDue} onOpenPlan={onOpenPlan} onOpenSpaces={onOpenSpaces} />
      ) : null}

      {/* Today's timed tasks and the phone's own calendar events, then the door to the plan screen. */}
      {todayRows.length > 0 || onOpenPlan || onOpenJournal ? (
        <Panel style={styles.block}>
          {todayRows.length > 0 ? (
            <View style={styles.phoneEvents} testID="home-phone-events">
              {todayRows.map(({ key, event, card }) => (
                <MineCalendarChip
                  key={key}
                  chip={event ? { ...event.chip, start: null, due: null } : { ...cardToChip(card, false, app.me), due: null }}
                  agendaAt
                  vocabulary={chipWords(app.locale)}
                  icon={icon}
                  clock={app.clockFormat}
                  onOpen={() => (event ? phoneEvents.open(event.key) : onOpen(card))}
                  testID={event ? `home-phone-event-${event.key}` : `home-today-task-${card.tenantId}-${card.id}`}
                />
              ))}
            </View>
          ) : null}
          {onOpenPlan ? (
            <Pressable onPress={onOpenPlan} style={styles.board} accessibilityRole="button" testID="home-open-plan">
              <Text style={[text.card, { color: colour.accentDeep }]}>{words.planMyDay}</Text>
            </Pressable>
          ) : null}
          {onOpenJournal ? (
            <Pressable onPress={() => onOpenJournal(app.today)} style={styles.board} accessibilityRole="button" testID="home-open-journal">
              <Text style={[text.card, { color: colour.accentDeep }]}>{journalWords(app.locale).journal_today}</Text>
            </Pressable>
          ) : null}
        </Panel>
      ) : null}

      {pinned.length > 0 ? (
        <PinnedBand
          heading={pinWords(app.locale).homeHeading}
          footer={pinned.length > PINNED_ROWS && onSeeAllPinned ? (
            <ShowMore showMore={{ text: pinWords(app.locale).seeAll, from: PINNED_ROWS }} onPress={onSeeAllPinned} testID="home-pinned-all" />
          ) : undefined}
        >
          <TaskListSection flush title={pinWords(app.locale).homeHeading} empty="" loading={labels.loading}
            {...rowsOf(pinned.slice(0, PINNED_ROWS), 'pinned', false, true)} />
        </PinnedBand>
      ) : null}

      {/* ⚠️ NEEDS YOU: today's rows (timed, so they say their time), then ONE late bar. The bar's title is the HEADLINE's
          count, the reader's own; the Reschedule inside it still moves the editable set. */}
      {reviewing && view ? (
        <Panel style={styles.block}>
          <StaleReviewHost cards={view.late.stale} onClose={() => setReviewing(false)} />
        </Panel>
      ) : (
        <View style={styles.block}>
          <SectionHead title={words.needsYou} link={seeAll} testID="home-needs-head" />

          {clearDay ? (
            <View style={styles.clear} testID="home-clear">
              <View style={styles.clearMark}><Glyph name="tick" size={ICON.inline} color={colour.onAccent} weight="bold" /></View>
              <View style={styles.clearBody}>
                <Text style={[text.card, styles.clearText]}>{words.nothingDue}</Text>
                {coming?.pull && pullTask ? (
                  <Pressable onPress={() => void pullOne()} style={styles.pull} accessibilityRole="button" testID="home-pull-one">
                    <Text style={[text.card, { color: colour.accentDeep }]}>{coming.pull.label}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : view === null || needsToday.length > 0 ? (
            // ⚠️ NO "NOTHING DUE" LINE HERE: the headline counts the pinned tasks the band draws, so an empty list under
            // "1 due today" would contradict it. Only the clear panel (counts at zero) says nothing is due.
            <Panel>
              {needsToday.length > 0 ? <Text style={[text.chip, styles.subhead]} testID="home-needs-you-today">{words.today}</Text> : null}
              <TaskListSection flush title={words.needsYou} empty="" loading={labels.loading}
                {...rowsOf(view ? needsToday : null, 'needs-you', true)} />
            </Panel>
          ) : null}

          {shiftDoor && view ? (
            <Pressable
              onPress={openLateChoices}
              accessibilityRole="button"
              accessibilityLabel={`${lateLine(view.late.count)} · ${words.shiftDo}`}
              style={styles.lateDoor}
              testID="home-late-open"
            >
              <Text style={text.body}>{lateLine(view.late.count)}</Text>
              <View style={styles.lateAction}>
                <Text style={[text.body, { color: colour.accentDeep }]}>{` ${words.shiftDo}`}</Text>
                <Glyph name="forward" size={ICON.tiny} color={colour.accentDeep} />
              </View>
            </Pressable>
          ) : null}

          {lateBar !== null && view ? (
            <LateBar
              title={lateBar.title}
              oldest={lateBar.oldest}
              review={view.late.staleCount > 0 ? { label: words.reviewOpen(view.late.staleCount), onPress: () => setReviewing(true) } : null}
              shift={view.late.count > 0 ? { label: words.shiftOverdue, count: view.late.count, onPress: openLateChoices } : null}
              open={lateOpen}
              onToggle={() => toggleShown('late')}
              showLabel={words.lateShow}
              hideLabel={words.lateHide}
              icon={barIcon}
              testID="home-late"
            >
              {needsOverdue.length > 0 ? (
                <TaskListSection flush title={words.overdue} empty="" loading={labels.loading} {...rowsOf(needsOverdue, 'needs-you', false, false, LATE_ROWS_INSET)} />
              ) : null}
            </LateBar>
          ) : null}
        </View>
      )}

      {/* ⚠️ COMING UP: the seven days after today, EMPTY DAYS LEFT OUT (a phone screen is not a week board). A cell opens that
          day on the plan screen; the Next-7-days rows (tick, swipes, hold) sit under a Show/Hide, shut until opened (Q16). */}
      {coming !== null ? (
        <View style={styles.block}>
          {coming.days.length > 0 ? (
            <ComingUp
              data={coming}
              none={words.dayNone}
              soon={soonRows.length > 0 && view ? {
                heading: words.dueSoon, count: view.dueSoon.count, open: soonOpen, onToggle: () => toggleShown('soon'),
                showLabel: words.lateShow, hideLabel: words.lateHide,
                children: <Panel><TaskListSection flush title={words.dueSoon} empty={words.noneSoon} loading={labels.loading} {...rowsOf(soonRows, 'soon')} /></Panel>,
              } : null}
              onOpenDay={onOpenDay}
              onWeek={onOpenWeek}
              icon={barIcon}
              testID="home-coming-up"
            />
          ) : (
            <>
              <SectionHead title={coming.heading} link={onOpenWeek ? { label: coming.week.label, onPress: onOpenWeek } : null} testID="home-coming-up" />
              <Text style={[text.body, { color: colour.muted }]} testID="home-coming-none">{strings.homeNoneSoon}</Text>
            </>
          )}
        </View>
      ) : null}

      {/* ⚠️ THE PHONE'S OWN ROWS, NOT THE WEB'S `HomeTaskRow`. Today above is
          a `TaskListSection` and a second row style on one screen is a screen
          that reads as two products. The web's approvals card BODY stays on
          the web for that reason — its shell is shared, its rows are not.

          ⚠️ AND THERE IS NO SECOND "WAITING ON YOU" SECTION ANY MORE.
          `home()`'s `waiting` selects every open approval with no assignee
          filter at all, so that heading was false the moment somebody else's
          approval was on a board this reader can see. This card is that query
          done right; drawing both drew the same rows twice under two headings,
          one of them a lie. `waiting` itself stays in `packages/core` — the
          desktop reads this projection now too.

          ⚠️ AND THE KEY IS THE PAIR. Two workspaces both hold a task 5; an
          array index would move under the re-query both clients run on every
          update, and a bare id would open the other workspace's approval. The
          callback closes over the whole `card`, so nothing is resolved by
          number at all. */}
      {/* ⚠️ ONE ORDERED, HIDEABLE LIST — `cardOrder` (computed above from the
          reader's own `home_cards`), not five separate `{cond ? (...) : null}`
          blocks in a fixed sequence any more (review round, batch H). Each
          case below is unchanged from what used to sit inline; only WHICH
          ones draw, and in what sequence, moved into `cardOrder` itself. */}
      {cardOrder.map((name) => {
        if (name === 'approvals') {
          return approvals && approvalsKnown ? (
            <View key="approvals" style={styles.cardBed}>
              <FoldCard
                name="approvals"
                chrome={{ name: approvalsHeading, glyph: 'fas fa-stamp', count: approvals.approvals.length }}
                open={cardOpen('approvals')}
                onToggleFold={() => toggleFold('approvals')}
                icon={cardIcon}
                testID="home-approvals-card"
              >
                <TaskListSection flush title={approvalsHeading} empty={approvalsEmpty} loading={labels.loading}
                  items={approvalsDrawn.map(card => ({ key: `${card.tenantId}:${card.id}`, task: taskRowModel(card, rowLabels, app.manyWorkspaces, undefined, false, isMe(card)), labels: { ...rowLabels, unassigned: undefined },
                    onOpen: () => onOpen(card), onLongPress: NATIVE_HOLD ? undefined : () => { knock(); setActing({ card }); }, delayLongPress: 600,
                  }))}
                  renderItem={renderTaskRow}
                  wrapRow={(key, row) => {
                    const card = approvalsDrawn.find((one) => `${one.tenantId}:${one.id}` === key);

                    return card ? hold(card, row) : row;
                  }} />
                {/* ⚠️ SIX ARE FETCHED AND THREE ARE DRAWN, WHICH IS THE WEB'S OWN
                    ARITHMETIC (`OverviewDigest::ROWS` and `HomeScreen::FOLD_ROWS`).
                    Without this control the other three were simply gone, with
                    nothing on the screen admitting it. */}
                {approvalsMore !== null && !approvalsRevealed ? (
                  <ShowMore showMore={approvalsMore} onPress={() => setApprovalsRevealed(true)} testID="home-approvals-showmore" />
                ) : null}
              </FoldCard>
            </View>
          ) : null;
        }

        if (name === 'assigned') {
          // ⚠️ "LATEST TASKS" — `HomeScreen::assignedCard()`. Mounts the same
          // `AssignedCardBody` the desktop draws, unmodified — the tab pair,
          // the two row lists and "show more" are all Tier A already; only
          // the shape (`homeLatestCard`) and the row/menu resolvers
          // (`openLatest`/`latestMenu`) are this container's own.
          //
          // ⚠️ `key={latestTab}` — see this screen's own note above on why:
          // `AssignedCardBody` reads `initialTab` once, at mount, and this
          // forces a fresh mount (and a fresh read of it) whenever the
          // RESOLVED tab actually changes, including the one time it moves
          // from this render's eager guess to the stored mark's real answer.
          return latestAssigned !== null && latestAdded !== null && latestKnown ? (
            <View key="assigned" style={styles.cardBed}>
              <FoldCard
                name="assigned"
                chrome={{ name: words.assigned, glyph: 'inbox', count: latestAssigned.length }}
                open={cardOpen('assigned')}
                onToggleFold={() => toggleFold('assigned')}
                icon={cardIcon}
                testID="home-assigned-card"
              >
                <AssignedCardBody
                  key={latestTab}
                  card={homeLatestCard(latestAssigned, latestAdded, { today: app.today, words, canEdit: () => true, locale: app.locale }, app.manyWorkspaces, labels.homeShowMore)}
                  open arranging={false}
                  revealed={latestRevealed}
                  onReveal={() => setLatestRevealed(true)}
                  initialTab={latestTab}
                  onTabChange={selectLatestTab}
                  icon={cardIcon}
                  rowMenuLabel={words.rowMenu}
                  markCompleteLabel=""
                  onOpenTask={() => {}}
                  onOpenParent={() => {}}
                  onRowMenu={latestMenu}
                  onComplete={() => {}}
                  onOpenEvent={openLatest}
                  onOpenNote={() => {}}
                  onOpenFile={() => {}}
                  testID="home-assigned"
                />
              </FoldCard>
            </View>
          ) : null;
        }

        if (name === 'files') {
          return files && filesKnown ? (
            <View key="files" style={styles.cardBed}>
              <FoldCard
                name="files"
                chrome={{ name: labels.homeFilesHeading, glyph: 'attach', count: files.files.length }}
                open={cardOpen('files')}
                onToggleFold={() => toggleFold('files')}
                icon={cardIcon}
                testID="home-files-card"
              >
                <FilesCardBody
                  card={{
                    rows: files.files.map((one) => homeFileRowModel(one, app.today, app.manyWorkspaces, app.locale)),
                    empty: labels.homeFilesEmpty,
                    showMore: homeShowMore(files.files.length, labels.homeShowMore),
                  }}
                  revealed={filesRevealed}
                  onReveal={() => setFilesRevealed(true)}
                  icon={noIcon}
                  workspaceMark={workspaceMark}
                  rowMenuLabel={null}
                  onOpenFile={openFile}
                  onRowMenu={() => {}}
                  testID="home-files"
                />
              </FoldCard>
            </View>
          ) : null;
        }

        if (name === 'mentions') {
          return mentions ? (
            <View key="mentions" style={styles.cardBed}>
              <FoldCard
                name="mentions"
                chrome={{ name: labels.homeMentionsHeading, glyph: 'person', count: mentions.mentions.length }}
                open={cardOpen('mentions')}
                onToggleFold={() => toggleFold('mentions')}
                icon={cardIcon}
                testID="home-mentions-card"
              >
                <MentionsCardBody
                  card={{
                    rows: mentions.mentions.map((one) => homeMentionRowModel(one, app.today, app.manyWorkspaces, app.locale)),
                    empty: labels.homeMentionsEmpty,
                    showMore: homeShowMore(mentions.mentions.length, labels.homeShowMore),
                  }}
                  revealed={mentionsRevealed}
                  onReveal={() => setMentionsRevealed(true)}
                  icon={noIcon}
                  workspaceMark={workspaceMark}
                  // ⚠️ THE PRE-EXISTING GAP (review round, batch H — "fix
                  // glitches met on the way"): this card never offered a task
                  // menu at all, same as "Latest tasks" before this round.
                  rowMenuLabel={words.rowMenu}
                  onOpenEvent={openMention}
                  onRowMenu={mentionMenu}
                  testID="home-mentions"
                />
              </FoldCard>
            </View>
          ) : null;
        }

        if (name.startsWith('space')) {
          const overview = (spaceCards ?? []).find((one) => `space${one.slot}` === name);

          if (!overview) {
            return null;
          }

          // ⚠️ THE SHAPE'S OWN `face`/`glyph`/`name`, NOT `overview.face`
          // AGAIN — `homeSpaceCardShape()` already fell an uploaded picture
          // or an unmapped Font Awesome class back to the board's default
          // glyph (see its own note); reading `overview.face` here a second
          // time would draw the fold's OWN heading with the raw, un-fallen
          // face this device may not be able to draw at all.
          const shape = homeSpaceCardShape(overview, words, (cls) => cardGlyphs[cls] !== undefined || hasSpaceIcon(cls));

          return (
            <View key={`${overview.tenantId}:${overview.spaceId}`} style={styles.cardBed}>
              <FoldCard
                name={name}
                chrome={{ name: shape.name, glyph: shape.glyph, count: shape.count, face: shape.face }}
                open={cardOpen(name)}
                onToggleFold={() => toggleFold(name)}
                icon={cardIcon}
                testID={`home-${name}-card`}
              >
                <SpaceCardBody
                  card={shape}
                  open arranging={false}
                  revealed
                  onReveal={() => {}}
                  icon={cardIcon}
                  rowMenuLabel={null}
                  markCompleteLabel=""
                  onOpenTask={() => {}}
                  onOpenParent={() => {}}
                  onRowMenu={() => {}}
                  onComplete={() => {}}
                  onOpenEvent={() => {}}
                  onOpenNote={() => {}}
                  onOpenFile={() => {}}
                  onOpen={() => onOpenBoard({ tenantId: overview.tenantId, spaceId: overview.spaceId })}
                  testID={`home-${name}`}
                />
              </FoldCard>
            </View>
          );
        }

        return null;
      })}

      {quiet.length > 0 ? (
        <Text style={[text.body, styles.quiet]} testID="home-quiet">{words.quiet.lead} {quiet.join(', ')}</Text>
      ) : null}

      <View style={styles.tail} />
    </ScrollView>

    <Fab label={strings.addHere} onPress={() => openCapture()} />

    {acting ? (
      <TaskActions card={acting.card} at={acting.at} onOpen={() => onOpen(acting.card)} onClose={() => setActing(null)} />
    ) : null}

    </View></SharedTokens>
  );
}

/** The late bar's own side padding: its rows' swipe tray reaches the card edge. */
const LATE_ROWS_INSET = 12;

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  // SearchScreen's `field`, with the glyph in front.
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginHorizontal: space.lg,
    marginBottom: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.lineStrong,
    borderRadius: radius.md,
    backgroundColor: colour.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.md - 2,
  },
  searchText: { flex: 1, color: colour.muted },
  // iOS: the gutter and spacing under the shared `appleSearch.box`.
  bellBadge: { position: 'absolute', top: -6, right: -8, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: colour.brick },
  bellBadgeText: { fontSize: 10, lineHeight: 14, fontWeight: '700', color: colour.paper },
  searchIos: { marginHorizontal: space.lg, marginBottom: space.md },
  head: { marginHorizontal: space.lg, marginBottom: space.md },
  // One day-sheet block: the events card, Needs you, Coming up.
  block: { marginHorizontal: space.lg, marginBottom: space.lg, gap: space.md },
  clear: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colour.forestTint },
  clearMark: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colour.forest },
  clearText: { color: colour.forestInk },
  clearBody: { flex: 1 },
  pull: { minHeight: 44, justifyContent: 'center' },
  lateDoor: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', minHeight: 44 },
  lateAction: { flexDirection: 'row', alignItems: 'center' },
  phoneEvents: { gap: space.xs, paddingBottom: space.sm },
  // ⚠️ THE ROW'S OWN PADDING AND RULE ARE GONE, BECAUSE THE CARD DRAWS BOTH
  // NOW. It used to be a full-bleed strip with a hairline under it, sitting
  // directly on the page; inside `FoldCard` that strip would be inset by the
  // card's own 17.6 and its rule would stop short of the card's border, which
  // reads as a mistake rather than a divider.
  board: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, paddingVertical: space.sm },
  // ⚠️ `FoldCard` BRINGS ITS OWN BORDER, RADIUS AND 17.6 PADDING — what it does
  // not bring is where it sits on the page, because the web's Home lays its
  // cards out in a grid that owns the gutter. This is that gutter.
  cardBed: { marginHorizontal: space.lg, marginTop: space.lg },
  quiet: { marginHorizontal: space.lg, marginTop: space.lg, color: colour.muted },
  subhead: { color: colour.muted, paddingTop: space.sm, paddingBottom: space.xs },
  tail: { height: RAIL_CLEARANCE },
}));

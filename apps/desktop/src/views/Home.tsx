import { spaceNavigationLabels } from '@piju/ui/space-navigation-labels';
import { forgetSpaceVisits } from '@piju/core/view/spaceNavigation';
import { RecentSpaceMenu } from '../../../../resources/js/web/chrome/RecentSpaceMenu';
import type { Db } from '@piju/core/store/db';
import { HomeToday, useHomeToday } from './HomeToday';
import { desktopLocale } from '../screens/workLabels';
import { useRegion } from '../region';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HomeBoardsShape } from '@piju/ui/components/app/home/BoardsStrip';
import type { CustomisePanelShape } from '@piju/ui/components/app/home/CustomisePanel';
import BadgesCardBody, { type BadgesCardShape } from '@piju/ui/components/app/home/cards/badges';
import { hideCard as hideEntry, namesOf, restoreCard as restoreEntry } from '@piju/ui/components/app/home/arrangement';
import { HomeView, toEntries, type HomeCard, type HomeCardComponent, type HomeCardComponentProps, type HomeStackEntry, type HomeTaskRowShape } from '@piju/ui/components/app/HomeView';
import { ConfirmDialog } from '@piju/ui/components/app/ConfirmDialog';
import { FilesCardBody } from '@piju/ui/components/app/home/cards/FilesCardBody';
import type { GettingStartedShape } from '@piju/ui/components/app/home/GettingStarted';
import { hhmm } from '@piju/ui/components/app/mine/agendaCalc';
import { nextSlot } from '@piju/core/view/plan';
import ApprovalsCardBody from '@piju/ui/components/app/home/cards/approvals';
import AssignedCardBody from '@piju/ui/components/app/home/cards/assigned';
import BlockedCardBody from '@piju/ui/components/app/home/cards/blocked';
import NotesCardBody from '@piju/ui/components/app/home/cards/notes';
import { MineMastActions } from '@piju/ui/components/app/mine/MineMast';
import { openQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';
import { homeLabels } from '@piju/ui/home-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { Pressable, View } from '@piju/ui';
import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';
import type { Home as HomeData } from '@piju/core/view/home';
import type { HomeApprovalsCard, HomeFile, HomeFilesCard, HomeLatestRow, HomeMentionsCard, HomeNotesCard, HomeSpaceOverview } from '@piju/core/view/homeCards';
import type { BoardSummary, BoardsList } from '@piju/core/view/boards';
import type { Card } from '@piju/core/view/cards';
import { PRIORITY_MAX, type DayFocus } from '@piju/core/view/dayFocus';
import type { DayFocusWrite } from '../actions/commands';
import { addDays } from '@piju/core/when/day';
import { AppBarPage } from '../../../../resources/js/web/chrome/AppBarPage';
import { ShiftDialog } from '../../../../resources/js/web/app/home/ShiftDialog';
import { chosen, rememberTab, storedTab } from '../../../../resources/js/web/app/home/tabs';
import { Button, type TaskNavigation, type TaskGestures, type WorkLabels } from './shared';
import { mayEdit } from './mineRowRules';
import { useRowMenus, type MenuFile } from './RowMenus';
import { PinnedBandHost } from './PinnedBandHost';
import { openWeb } from '../screens/SettingsWorkspace';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useMinuteNow } from '../../../../resources/js/web/app/home/glance';
import { completeOrReopen } from './completeToast';
import { t } from '../../../../resources/js/lang/store.js';
import { type LocalEvent } from '../chrome/localEvents';
import { MacEventDialog } from './MacEventDialog';
import { hideEvent } from './GoogleEventDialog';
import { dismissFlash, flash } from '../chrome/FlashHost';
import {
  MY_NOTES_HREF, SEE_ALL_HREF, comingUpShape, dayHeadShape, dueSoonShape, forYouCard, homeFileKey, homeFileRowModel, homeShowMore,
  needsYouShape, notesCard, shiftShape, spaceCard, spaceHref, taskListCard, type HomeRowFacts, type NeedsYouSlice,
} from './homeCardModels';

/** `HomeScreen::PINNED_SHOWN` — the pins Home draws before "See all". */
const PINNED_SHOWN = 5;

/** The reader's minute — which of today's rows is next up. */
const minuteNow = (): number => { const at = new Date(); return at.getHours() * 60 + at.getMinutes(); };

/**
 * `HomeCardPreference::DEFAULT_LAYOUT`, the names only, with the three cards a reader with no saved layout does not
 * get (`OFF_BY_DEFAULT`) put away — drawn when this device has never pulled the default workspace's feed
 * (`homeCards === null`, `storedHomeCards()`'s own "no row yet" answer). Customise is disabled in that state: there
 * is no `tenantId` to post an arrangement against.
 */
const DEFAULT_LAYOUT: string[][] = [['today_plan', '-badges'], ['approvals', 'assigned', 'mentions', 'blocked'], ['-notes', '-files'], []];

/** The card names this screen can draw a body for — plus `space1..3`, one per board slot (`SPACE_SLOT`). */
type DesktopCardName = 'today_plan' | 'badges' | 'approvals' | 'blocked' | 'mentions' | 'notes' | 'files' | 'assigned';
const DESKTOP_CARDS: readonly DesktopCardName[] = ['today_plan', 'badges', 'approvals', 'blocked', 'mentions', 'notes', 'files', 'assigned'];

/** `registry.ts`'s `SPACE_SLOT`, bounded by `HomeSpaceCards::LIMIT`. */
const SPACE_SLOT = /^space[1-3]$/;

/** The web's own card bodies (`web/app/home/registry.ts`'s glob), for those whose shape this screen builds. */
const WEB_BODIES: Partial<Record<DesktopCardName, HomeCardComponent>> = {
  badges: BadgesCardBody, approvals: ApprovalsCardBody, blocked: BlockedCardBody, notes: NotesCardBody, assigned: AssignedCardBody,
};

export type DesktopHome = HomeData & {
  recent: BoardsList;
  /** `homeSpaceFigures()` for the recent tiles: `tenant:space` → open, late and done this week. */
  recentFigures: Record<string, { open: number; late: number; done: number }>;
  pinned: BoardsList;
  approvals: HomeApprovalsCard;
  files: HomeFilesCard;
  mentions: HomeMentionsCard | null;
  folds: Record<string, boolean>;
  readEverything: boolean;
  manyWorkspaces: boolean;
  /** `storedHomeCards()` — null on a device that has never pulled the default workspace's feed. */
  homeCards: { tenantId: number; stacks: string[][]; stock: string[][] } | null;
  /** `home()`'s "Needs you now", with the headline's uncapped counts — see `localProjection.ts`. */
  needsYouSlice: NeedsYouSlice;
  blocked: Card[];
  /** `pinnedCards()` — the reader's live pins, newest first; left out of every list below the band. */
  pinnedTasks: Card[];
  notes: HomeNotesCard;
  doneThisWeek: number;
  /** `homeOverdueDates()` — what the shift dialog previews and moves. */
  overdueDates: { tenantId: number; id: number; dueDate: string }[];
  /** `dayFocus()` — today's top priority and the week's intentions, null before any workspace is stored. */
  dayFocus: DayFocus | null;
  /** `parentTitles()` over every task row drawn. */
  parents: ReadonlyMap<string, string>;
  /** `mineRowFacts().canEdit` — `tenant:id` → may edit; absent is "cannot say", which keeps the write. */
  editable: ReadonlyMap<string, boolean>;
  /** "Latest tasks": `homeAssigned()` / `homeCreated()`. */
  latestAssigned: HomeLatestRow[];
  latestAdded: HomeLatestRow[];
  /** Whether a pull has sent `home_latest` yet — until then "New for you" has nothing of its own to say. */
  latestKnown: boolean;
  /** `homeSpaceCards()` — one per filled slot. */
  spaceCards: HomeSpaceOverview[];
};

/** The web's own glyphs — Font Awesome, which `styles.css` loads (`Mine.tsx`'s `icon`). */
const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

function face(board: BoardSummary & { workspace: string }, locale: string) {
  return {
    id: board.spaceId, name: board.name, workspace: board.workspace,
    face: { kind: board.emoji ? 'emoji' as const : 'class' as const, class: 'fas fa-table-columns', emoji: board.emoji, url: null },
    accent: board.color, openText: surfaceLabels(locale).openCount(board.open), lateText: null, pinned: board.pinned,
  };
}

function strip(list: BoardsList) {
  return list.workspaces.flatMap(workspace => workspace.boards.map(board => ({ ...board, workspace: workspace.name }))).slice(0, 6);
}

/** New for you is ONE section: `assigned` and `mentions` are hidden, restored and declined together (`HomeScreen::removedCardLabels()`). */
const pair = (name: string): string[] => (name === 'assigned' || name === 'mentions' ? ['assigned', 'mentions'] : [name]);

export function Home({ db, onRecentChanged, onOpenPlan, data, today, labels, onOpenTask, onOpenFocus, onOpenBoard, onAllBoards, onReschedule, onCommand, busy, onToggleFold, onOpenNote, onOpenNotes, onSeeAll, onSeePinned, onOpenAi, onOpenStats, onOpenDay, onOpenWeek, onOpenWeekIntentions, onDayFocus, onOpenJournal, online = false, transport, lens = null, revision = 0, locale = desktopLocale() }: TaskNavigation & TaskGestures & {
  onRecentChanged?(): void;
  db?: Db; onOpenPlan?(day?: string): void;
  data: DesktopHome; today: string; labels: WorkLabels;
  onOpenBoard(tenantId: number, spaceId: number): void; onAllBoards(): void;
  /** The shift dialog's go — the day the oldest overdue task lands on. */
  onReschedule?(day: string): void;
  onToggleFold?(name: string, open: boolean): void;
  onOpenNote?(tenantId: number, spaceId: number, noteId: number): void;
  /** "All notes" — the spanning `/notes` screen, over every board this reader can see. */
  onOpenNotes?(): void;
  /** "See all" under Needs you — My tasks, grouped by due date. */
  onSeeAll?(): void;
  /** The pinned band's "See all" — My tasks, pinned only. */
  onSeePinned?(): void;
  onOpenAi?(): void;
  onOpenStats?(): void;
  /** A Coming-up cell: the calendar on that day. */
  onOpenDay?(day: string): void;
  /** Coming up's "Week view": the calendar by the week. */
  onOpenWeek?(): void;
  /** The block's week row: the intentions editor over Home, for this Monday. */
  onOpenWeekIntentions?(monday: string): void;
  /** Today's priority, queued under the default workspace; `null` when held, else the refusal's words. Absent draws the block inert. */
  onDayFocus?(write: DayFocusWrite): Promise<string | null>;
  /** The Today card's "Today's note" line: the reader's note for today, found or made. Absent: no line. */
  onOpenJournal?(): void;
  online?: boolean; transport?: Transport; lens?: number | null; revision?: number;
}) {
  const content = surfaceLabels(locale);
  const words = homeLabels(locale);
  const rowLabels = { ...taskRowLabels(locale), complete: labels.complete, reopen: labels.reopen, pending: labels.pending };
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const reveal = (name: string) => setRevealed(was => ({ ...was, [name]: true }));
  const [chosenFolds, setChosenFolds] = useState<Record<string, boolean>>({});
  const [arranging, setArranging] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [extras, setExtras] = useState<{ customise: CustomisePanelShape; badges: BadgesCardShape | null; agenda?: string | null; gettingStarted?: GettingStartedShape | null } | null>(null);
  // Put away at once; the write follows.
  const [checklistGone, setChecklistGone] = useState(false);
  useEffect(() => {
    if (!online || !transport) return undefined;
    let active = true;
    const path = `/api/v1/home/extras${lens === null ? '' : `?workspace=${lens}`}`;
    void transport({ method: 'GET', path, headers: { Accept: 'application/json' } })
      .then(answer => {
        const body = answer.body as typeof extras;
        if (active && answer.status === 200 && body?.customise) setExtras(body);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [online, transport, lens, revision]);
  const dismissChecklist = () => {
    setChecklistGone(true);
    if (!transport) return;
    void transport({ method: 'POST', path: '/api/v1/home/checklist', headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: {} }).catch(() => undefined);
  };
  // The checklist's links are web addresses: each step opens its desktop screen, the invite its web page.
  const openStep = (href: string) => {
    const key = extras?.gettingStarted?.steps.find(step => step.href === href)?.key;
    // The guide is on the public site, a host `openWeb` refuses.
    if (href === extras?.gettingStarted?.guide?.href) void openUrl(href).catch(() => undefined);
    else if (key === 'space') onAllBoards?.();
    else if (key === 'plan') onOpenPlan?.();
    else if (key === 'task' || key === 'due') onSeeAll?.();
    else openWeb(href);
  };
  const folds = { ...data.folds, ...chosenFolds };
  const cardOpen = (name: string) => folds[name] ?? true;
  const toggleFold = (name: string) => {
    const next = !cardOpen(name);
    setChosenFolds(was => ({ ...was, [name]: next }));
    onToggleFold?.(name, next);
  };
  // ⚠️ THE LATE BAR'S ROWS AND COMING UP'S ARE SHOWN ONLY ONCE THE READER PRESSED SHOW: read as `=== true`, never through
  // `cardOpen`, whose `?? true` would draw them open. They share `home_folds` with the cards and are not cards.
  const toggleShown = (name: 'late' | 'soon') => {
    const next = folds[name] !== true;
    setChosenFolds(was => ({ ...was, [name]: next }));
    onToggleFold?.(name, next);
  };
  const folded = Object.fromEntries(Object.entries(folds).filter(([name, open]) => !open && name !== 'late' && name !== 'soon').map(([name]) => [name, true]));
  const filesKnown = data.files.files.length > 0 || data.readEverything;
  // ⚠️ `data.approvals`, NOT `data.waiting` — the same projection the phone
  // draws, so two clients cannot answer one heading differently. `waiting`
  // has no assignee filter, and this heading claims one.
  //
  // ⚠️ NEVER `|| data.readEverything`, UNLIKE `filesKnown`. `HomeScreen::
  // cardDeclines()` says approvals is a `place` whenever it is empty, full
  // stop — the web never draws an empty approvals card regardless of how much
  // of the workspace has been read.
  const approvalsKnown = data.approvals.approvals.length > 0;
  const approvalsHeading = data.approvals.mine ? content.homeApprovalsHeading : content.homeApprovalsHeadingAny;

  // ── Every task row this screen draws is the web's `HomeTaskRow`, which
  // answers a press with the task's id alone — and two workspaces are two id
  // spaces. So each list gets its own three callbacks, resolving the id among
  // ITS rows only. ponytail: two same-id tasks in ONE list still resolve to the
  // first; the web body keys its rows by id too.
  const region = useRegion();
  const facts: HomeRowFacts = {
    today, clock: region.clock, locale, words, parents: data.parents,
    canEdit: card => onCommand !== undefined && mayEdit(data.editable.get(`${card.tenantId}:${card.id}`)),
    openSubtasksLabel: rowLabels.openSubtasks,
  };
  // Every row's ⋯ and right-click — the web's `row.ts` and `noteMenu.ts`
  // menus, through `DesktopWork`'s one host (`RowMenus.tsx`).
  const rowMenus = useRowMenus();
  const menus = onCommand !== undefined && rowMenus !== null;
  /** The ⋯ inside the first row drawn with this mark, as the web's `rowFor(id)` finds it. */
  const dotsIn = (row: string) => root.current?.querySelector(`${row} [data-row-menu], ${row} [data-note-menu-open]`) ?? null;
  // The web Home's `data-menu-offers="dates ranks book"`: the date strip, Priority, and a block in the next free slot.
  // ponytail: meetings are not passed to `nextSlot`, as Mine's "Plan time…" ignores them; add when Home holds the day's events.
  const bookTime = (card: Card) => () => {
    if (!db || !onCommand) return;
    void nextSlot(db, today, nowMinutes, card.durationMinutes ?? 60).then(slot => {
      if (slot === null) { flash(t('desktop_plan_no_slot'), 'danger'); return; }
      void onCommand({ type: 'block.create', tenantId: card.tenantId,
        block: { taskId: card.id, blockDate: today, startTime: hhmm(slot.start), durationMinutes: slot.minutes } });
    }).catch(() => flash(t('desktop_plan_read_failed'), 'danger'));
  };
  const rowsOf = (cards: readonly Card[]) => ({
    onRowMenu: (id: number) => {
      const card = cards.find(one => one.id === id);
      if (card) rowMenus?.task(card, dotsIn(`[data-task-row][data-task-id="${id}"]`), undefined,
        { offers: { dates: true, ranks: true, today }, onPlanTime: db ? bookTime(card) : undefined });
    },
    onOpenTask: (id: number) => {
      const card = cards.find(one => one.id === id);
      if (card) onOpenTask({ tenantId: card.tenantId, taskId: card.id });
    },
    onOpenParent: (id: number) => {
      const child = cards.find(one => one.parentTaskId === id);
      if (child) onOpenTask({ tenantId: child.tenantId, taskId: id });
    },
    onComplete: (id: number) => {
      const card = cards.find(one => one.id === id);
      if (!card || !onCommand || busy) return;
      void completeOrReopen(card, onCommand, rowMenus ? (c => rowMenus.openChildren(c)) : undefined, locale);
    },
  });
  const noop = () => undefined;

  // ── Today's top priority and the week's intentions, from the local store, online or not. The tick is a Needs-you
  // tick's own path (`completeOrReopen`); a linked task this device has not pulled has no card, hence no tick to press.
  // `linked` is the STORED pointer, so an ordinary sentence edit keeps a link whose task is not on this device.
  const focus = data.dayFocus;
  const intentions = focus === null ? null : {
    data: focus, words: words.dayFocus, max: PRIORITY_MAX, editable: onDayFocus !== undefined, icon,
    linked: focus.linked !== null,
    onOpenWeek: () => onOpenWeekIntentions?.(focus.week.monday),
    onSavePriority: async (title: string, unlink: boolean) => onDayFocus
      ? onDayFocus({ type: 'day.priority', day: today, title: title.trim() === '' ? null : title, task: unlink || title.trim() === '' ? null : focus.linked })
      : t('save_failed'), // unreachable: `editable` is false without `onDayFocus`
    onTick: () => { if (focus.card && onCommand && !busy) void completeOrReopen(focus.card, onCommand, rowMenus ? (c => rowMenus.openChildren(c)) : undefined, locale); },
  };

  // The row's own press previews the file in the page — `RowMenus.openFile`,
  // the same in-page lightbox the ⋯ menu's Preview entry opens (image and PDF
  // only; anything else falls back to the task) — falling back to the task
  // outright only where there is no row-menu host at all to run it through
  // (a screen rendered alone, outside `RowMenuHost`).
  // `sizeBytes` rides along so `RowMenus.tsx` can key its preview cache by
  // more than the id alone — a replaced attachment can reuse the same row's
  // id with different bytes (L7 of the review).
  const menuFile = (found: HomeFile): MenuFile =>
    ({ tenantId: found.task.tenantId, id: found.id, name: found.name, taskId: found.task.id, sizeBytes: found.sizeBytes });
  const openFile = (_id: number, rowKey: string) => {
    const found = data.files.files.find(one => homeFileKey(one) === rowKey);
    if (!found) return;
    if (rowMenus) rowMenus.openFile(menuFile(found));
    else onOpenTask({ tenantId: found.task.tenantId, taskId: found.task.id });
  };
  // The notes card's open tab — the list a press came from, so a note id
  // resolves among the rows drawn (`rowsOf`'s rule), never across both lists.
  const [notesTab, setNotesTab] = useState(() => chosen(storedTab('notes'), ['latest', 'pinned']));
  const openNote = (id: number) => {
    const note = (notesTab === 'pinned' ? data.notes.pinned : data.notes.latest).find(one => one.id === id);
    if (note) onOpenNote?.(note.tenantId, note.spaceId, note.id);
  };
  // Home offers the same Pin/Unpin action as the web notes card.
  const noteMenu = (id: number) => {
    const note = (notesTab === 'pinned' ? data.notes.pinned : data.notes.latest).find(one => one.id === id);
    if (note) rowMenus?.note({ ...note, folderId: null }, dotsIn(`[data-note-row="${id}"]`), { postit: true, pin: true });
  };
  // By id, as the rows hand it up: the first drawn with it, `rowFor(id)`'s rule.
  const fileMenu = (id: number) => {
    const found = data.files.files.find(one => one.id === id);
    if (found) rowMenus?.file(menuFile(found), dotsIn(`[data-file-row][data-file-id="${id}"]`));
  };
  // "New for you": assigned, added and mentioned tasks are ONE section, so a row is found among all three by its `tenant:id`
  // key, for the press and for the ⋯ alike (two workspaces both hold a task 7), and the ⋯ anchors under the section's one fold.
  const forYouCards: Card[] = [...data.latestAssigned, ...data.latestAdded].map(row => row.card).concat((data.mentions?.mentions ?? []).map(one => one.card));
  const openLatest = (_taskId: number, rowKey?: string) => {
    const found = forYouCards.find(card => `${card.tenantId}:${card.id}` === rowKey);
    if (found) onOpenTask({ tenantId: found.tenantId, taskId: found.id });
  };
  const latestMenu = (taskId: number, rowKey?: string) => {
    const found = forYouCards.find(card => `${card.tenantId}:${card.id}` === rowKey);
    if (found) rowMenus?.task(found, dotsIn(`[data-home-fold="assigned"] [data-event-row][data-row-key="${rowKey}"]`));
  };
  // ── The top section: the date line and headline, "Needs you", "Coming up",
  // and the shift dialog — `HomeScreen::masthead()`/`needsYou()`/`comingUp()`/
  // `shift()`, each shaped in `homeCardModels.ts`.
  const mineWords = mineLabels(locale);
  const dayHead = dayHeadShape({ overdue: data.needsYouSlice.overdue, today: data.needsYouSlice.today, done: data.doneThisWeek }, words, today);
  // A pinned task is drawn in the band only (one row per task id); the counts above still include it.
  const pinnedKeys = new Set(data.pinnedTasks.map(card => `${card.tenantId}:${card.id}`));
  const unpinned = <R extends { rowKey?: string }>(rows: R[]): R[] => rows.filter(row => !pinnedKeys.has(row.rowKey ?? ''));
  const shift = shiftShape(data.overdueDates, today, words, locale, { cancel: labels.cancel, close: content.close });
  // Nothing the reader may move, or a locked device: no dialog to open.
  const needsYouAll = needsYouShape(data.needsYouSlice, facts, pinnedKeys);
  const needsYou = { ...needsYouAll, shift: onReschedule && shift !== null ? needsYouAll.shift : null };
  const dueSoonAll = dueSoonShape(data.dueSoon.cards, facts);
  const dueSoon = { ...dueSoonAll, rows: unpinned(dueSoonAll.rows) };
  const listed = (card: HomeCard): HomeCard => ({ ...card, rows: unpinned((card.rows ?? []) as HomeTaskRowShape[]) });
  // "Clear for today" keys on the headline's counts, not on the rows (every row may be blocked or pinned).
  const clear = data.needsYouSlice.overdue + data.needsYouSlice.today === 0 ? (needsYou.empty ?? words.nothingDue) : null;

  // ⚠️ NO LINK ON THIS SCREEN MAY NAVIGATE THE WEBVIEW. The web's bodies keep
  // real hrefs (a row's `/items/…`, "See all", "All notes"); a press on one
  // here would load a URL this app does not serve. The rows' own `onPress`
  // still runs; the doors with no press of their own are answered here. (A
  // Coming-up cell, "Week view", a tile and "All spaces" carry no href at all:
  // they press through their callbacks.)
  const root = useRef<HTMLDivElement | null>(null);
  const doors = useRef<Record<string, (() => void) | undefined>>({});
  doors.current = {
    [SEE_ALL_HREF]: onSeeAll,
    [MY_NOTES_HREF]: onOpenNotes,
    // A space card's "See all" — its board.
    ...Object.fromEntries(data.spaceCards.map(one => [spaceHref(one.spaceId), () => onOpenBoard(one.tenantId, one.spaceId)])),
    ...(extras?.badges ? { [extras.badges.more.href]: onOpenStats } : {}),
  };
  useEffect(() => {
    const node = root.current;
    if (!node) return undefined;
    const guard = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!anchor || !node.contains(anchor)) return;
      event.preventDefault();
      doors.current[anchor.getAttribute('href') ?? '']?.();
    };
    node.addEventListener('click', guard, true);
    return () => node.removeEventListener('click', guard, true);
  }, []);

  // ── Customise: hide / restore / reset the sections that can be put away ──
  //
  // ⚠️ NO LOCAL COPY OF THE ARRANGEMENT. `arrangeHome`/`resetHome` write the
  // local db synchronously (`command()` in `DesktopWork.tsx` bumps the host
  // revision on commit), so the next read of `data.homeCards` already carries
  // the change — the same "db is the state" shape every other write on this
  // screen already follows (`reschedule`, `onToggleFold`).
  const homeCards = data.homeCards;
  const tenantId = homeCards?.tenantId ?? null;
  const canCustomise = homeCards !== null;
  const isArranging = arranging && canCustomise;
  const latestEmpty = data.latestAssigned.length === 0 && data.latestAdded.length === 0;
  const mentionCount = data.mentions?.mentions.length ?? 0;
  // ⚠️ ONE DECISION FOR THE PAIR (`HomeScreen::cardDeclines()`): New for you steps aside only when assigned, added AND mentions are all empty.
  // Until a pull has sent `home_latest` only mentions can say anything, so the section is not drawn without them.
  const forYouShown = (data.latestKnown || mentionCount > 0) && (isArranging || !latestEmpty || mentionCount > 0);
  const rawStacks = homeCards?.stacks ?? DEFAULT_LAYOUT;
  const drawable = new Set<string>([
    ...DESKTOP_CARDS.filter(name =>
      name === 'badges' ? extras?.badges !== null && extras?.badges !== undefined : name === 'approvals' ? approvalsKnown
        : name === 'mentions' ? data.mentions !== null && forYouShown
        : name === 'files' ? filesKnown : name === 'assigned' ? forYouShown : true
    ),
    // `spaceCardPayload()`: a slot with no board this device holds is not drawn.
    ...data.spaceCards.map(one => `space${one.slot}`),
  ]);
  const entries = toEntries(rawStacks, drawable);
  const drawn = new Set(entries.flatMap(stack => stack.filter(entry => entry.kind === 'card').map(entry => entry.card)));

  // The web timeline, with local blocks and timed tasks available offline.
  // On the minute, paused while the window is hidden (`app/home/glance.ts`).
  const nowMinutes = useMinuteNow(minuteNow);
  const [openEvent, setOpenEvent] = useState<LocalEvent | null>(null);
  const todayPlan = useHomeToday({ db, dueCount: data.needsYouSlice.today, tasks: data.today, today, now: nowMinutes, lens, revision, online, transport, shown: drawn.has('today_plan') });
  // ⚠️ THE GLANCE LEAVES THE CARD AND BECOMES THE SUBLINE (the headline states the counts, so it never repeats them). With Today put
  // away there is no glance; the server's meetings-left line stands in, online only.
  const { glance, ...planCard } = todayPlan.card;
  const glanceText = drawn.has('today_plan') ? [glance?.next, glance?.free].filter(Boolean).join(' · ') : '';
  const subline = glanceText !== '' ? glanceText : (extras?.agenda ?? null);

  // The web's shapes for the bodies `WEB_BODIES` draws, and every card's
  // summary: its name, glyph and count (`HomeScreen::chrome()`).
  const forYou = forYouCard(data.latestAssigned, data.latestAdded, data.mentions?.mentions ?? [], facts, data.manyWorkspaces, content.homeShowMore);
  const shaped: Record<string, HomeCard> = {
    // `HomeScreen::todayPlanCard()`: the count is the card's rows, events included.
    today_plan: { ...planCard, name: content.todayHeading },
    ...(extras?.badges ? { badges: extras.badges } : {}),
    approvals: listed(taskListCard('approvals', { name: approvalsHeading, glyph: 'fas fa-stamp' }, data.approvals.approvals, facts, null, content.homeShowMore)),
    blocked: listed(taskListCard('blocked', { name: words.blocked, glyph: 'fas fa-lock' }, data.blocked, facts, words.noneBlocked, content.homeShowMore)),
    notes: notesCard(data.notes, today, words, content.homeShowMore, locale),
    files: { card: 'files', name: content.homeFilesHeading, glyph: 'fas fa-paperclip', count: data.files.files.length, face: null },
    // Mentions are the For-you feed's second half; the section draws `assigned`, and one phrase says both are quiet.
    mentions: { card: 'mentions', name: content.homeMentionsHeading, glyph: 'fas fa-at', count: mentionCount, face: null, quiet: words.quiet.mentions },
    // Until a pull has sent `home_latest` this device cannot say the section is empty, so it says nothing.
    assigned: { ...forYou, count: forYou.forYou?.rows.length ?? 0, ...(data.latestKnown ? { quiet: words.quiet.assigned } : {}) },
    ...Object.fromEntries(data.spaceCards.map(one => [`space${one.slot}`, spaceCard(one, words)])),
  };
  const cardLabel = (name: string): string => (pair(name).length > 1 ? words.newForYou : shaped[name]?.name ?? name);

  function sendArrange(next: HomeStackEntry[][]) {
    if (tenantId === null) return;
    onCommand?.({ type: 'home.arrange', tenantId, stacks: namesOf(next) });
  }
  const hideCard = (name: string) => sendArrange(pair(name).reduce(hideEntry, entries));
  const restoreCard = (name: string) => sendArrange(pair(name).reduce(restoreEntry, entries));
  function resetCards() {
    if (tenantId === null) return;
    onCommand?.({ type: 'home.reset', tenantId });
    setConfirmingReset(false);
  }

  // ⚠️ ONLY A HIDDEN NAME THIS DEVICE CAN ACTUALLY DRAW RIGHT NOW IS OFFERED
  // BACK — `dev-docs/2026-09-22-desktop-home-layout.md`'s own rule. Filtered on `drawable`, not
  // `DESKTOP_CARDS`: a name this screen has a body for can still have nothing
  // to show today (empty approvals, no mentions this pull).
  // A space card is never offered back — `removedCardLabels()` skips it; the
  // web re-adds a board through its own picker, which this screen does not draw.
  // ONE CHIP for New for you, as the server draws it.
  const hiddenDrawable = entries
    .flatMap(stack => stack)
    .filter((entry): entry is HomeStackEntry & { kind: 'slot' } => entry.kind === 'slot' && drawable.has(entry.card) && !SPACE_SLOT.test(entry.card))
    .filter((entry, _at, all) => !(entry.card === 'mentions' && all.some(other => other.card === 'assigned')));
  const anyHidden = hiddenDrawable.length > 0;

  const customise: CustomisePanelShape = {
    how: labels.cardsHow,
    cardsHeading: labels.cardsHeading,
    cardsRemoved: hiddenDrawable.map(entry => ({ card: entry.card, label: cardLabel(entry.card) })),
    boardsAddable: [],
    cardsNone: labels.cardsNone,
    cardsReset: {
      label: labels.resetCards, hint: labels.resetCardsHint,
      confirm: { title: labels.resetConfirmTitle, body: labels.resetConfirmBody, confirm: labels.resetConfirmGo },
    },
    hideCard: labels.hideCard,
    missing: anyHidden ? labels.customiseHint : null,
  };

  // A slot space is a tile too, so the tile's press resolves its workspace from the slot cards as well as the recents.
  const tenantBySpace = new Map<number, number>(data.spaceCards.map(one => [one.spaceId, one.tenantId]));
  for (const list of [data.recent, data.pinned]) {
    for (const workspace of list.workspaces) {
      for (const board of workspace.boards) tenantBySpace.set(board.spaceId, board.tenantId);
    }
  }
  const tile = (board: BoardSummary & { workspace: string }) =>
    ({ ...face(board, locale), href: '', pinned: false, figures: data.recentFigures[`${board.tenantId}:${board.spaceId}`] });
  const boardsShape: HomeBoardsShape = {
    recentEmpty: spaceNavigationLabels(locale).recentEmpty,
    heading: words.yourSpaces, headingId: 'home-boards-title', allHref: '', allLabel: words.yourSpacesAll,
    tabs: null,
    recent: strip(data.recent).map(tile),
    pinned: [],
  };
  const forgetRecent = (keys?: string[]) => {
    if (db) void forgetSpaceVisits(db, keys).then(() => onRecentChanged?.()).catch(() => flash(t('save_failed'), 'danger'));
  };
  const openBoard = (spaceId: number) => {
    const tenant = tenantBySpace.get(spaceId);
    if (tenant !== undefined) onOpenBoard(tenant, spaceId);
  };

  /**
   * "Pull one into today": the soonest Coming-up task moves to today (`task.schedule`), and a flash offers Undo, which sends back
   * the day and time it held. ⚠️ `due_date` ALONE going out: a task keeps the time it has (`scheduleTask`); the undo names both,
   * `null` clearing a time the pull may have kept. `rescheduleLate()` has no undo and is not copied.
   */
  const pullOne = () => {
    const task = data.comingUp.find(one => one.first !== null)?.first;
    if (!task || !onCommand || busy) return;
    void Promise.resolve(onCommand({ type: 'task.schedule', tenantId: task.tenantId, taskId: task.id, schedule: { due_date: today } })).then(ok => {
      if (ok === false) return;
      let undone = false;
      const id = flash(t('move_done'), 'primary', undefined, {
        label: t('move_undo'),
        onPress: () => {
          if (undone) return; // once-guard: a second press before the flash clears must not repeat the write
          undone = true;
          dismissFlash(id);
          void onCommand({ type: 'task.schedule', tenantId: task.tenantId, taskId: task.id, schedule: { due_date: task.dueDate, due_time: task.dueTime } });
        },
      });
    });
  };

  // The buttons are the host's, Tier B: Plan my day, then Add task and (where offered) Plan with AI.
  const quickAdd = onCommand === undefined ? null : {
    add: { glyph: 'fas fa-circle-plus', label: words.addTask, tooltip: mineWords.quickAddTooltip },
    aiAssist: onOpenAi ? { glyph: 'fas fa-wand-magic-sparkles', label: t('ai_extract_title'), tooltip: t('ai_extract_title') } : null,
  };
  const actions = <>
    {onOpenPlan && <Button label={words.planMyDay} onPress={() => onOpenPlan()}>{icon('fas fa-hourglass-half')} {words.planMyDay}</Button>}
    <MineMastActions quickAdd={quickAdd} icon={icon} onQuickAdd={() => { openQuickAdd(); }} onAiAssist={onOpenAi ?? noop} onNavigate={noop} />
  </>;

  // Called by `HomeView` as a plain function, never as a component: a component made during render would be a new type every time.
  function renderCard(name: string, props: HomeCardComponentProps): React.ReactNode {
    const Body = WEB_BODIES[name as DesktopCardName];
    if (Body) {
      return <Body {...props}
        rowMenuLabel={menus ? t('row_menu') : null} markCompleteLabel={words.markComplete}
        {...rowsOf(name === 'approvals' ? data.approvals.approvals : name === 'blocked' ? data.blocked : [])}
        onOpenEvent={name === 'assigned' ? openLatest : noop} onOpenNote={openNote} onOpenFile={noop}
        {...(name === 'notes' ? { onRowMenu: noteMenu } : name === 'assigned' ? { onRowMenu: latestMenu } : {})} />;
    }
    switch (name) {
      case 'today_plan':
        return <HomeToday card={planCard} ctaInMasthead={onOpenPlan !== undefined} onOpenTask={id => { void todayPlan.openTask(id, onOpenTask); }}
          onRowMenu={(id, anchor) => { const task = todayPlan.taskFor(id); if (task) rowMenus?.task(task, anchor); }}
          onComplete={id => { const task = todayPlan.taskFor(id); if (task) rowsOf([task]).onComplete(id); }}
          onBlockComplete={(id, done) => { const block = todayPlan.blockFor(id); if (block && onCommand && !busy) void onCommand({ type: 'block.complete', tenantId: block.tenantId, blockId: id, done }); }}
          onOpenFocus={id => { if (onOpenFocus) void todayPlan.openTask(id, onOpenFocus); }}
          transport={online ? transport : undefined}
          onEventHidden={(id, hidden) => { if (!transport || !online) return; return hideEvent(transport, id, hidden).then(ok => { if (ok) todayPlan.refresh(); return ok; }); }}
          onOpenJournal={onOpenJournal} onOpenPlan={day => onOpenPlan?.(day)} onOpenEvent={id => { const event = todayPlan.events.find(one => one.eventId === id); if (event) setOpenEvent(event); }} />;
      case 'files':
        return <FilesCardBody
          card={{
            rows: data.files.files.map(one => homeFileRowModel(one, today, data.manyWorkspaces, locale)),
            empty: content.homeFilesEmpty,
            showMore: homeShowMore(data.files.files.length, content.homeShowMore),
          }}
          revealed={props.revealed} onReveal={props.onReveal}
          icon={icon} rowMenuLabel={menus ? t('row_menu') : null} onOpenFile={openFile} onRowMenu={fileMenu} testID={props.testID} />;
      default:
        return null;
    }
  }

  return <div ref={root} style={{ display: 'contents' }}>
    {/* The date line beside the bar's "Home", as the web has it (`web/screens/App/Home.tsx`). */}
    <AppBarPage title={labels.home} heading={null} chips={<>
      <span>{dayHead.date}</span>
      {dayHead.doneText ? <><span className="dot" aria-hidden="true" /><span>{dayHead.doneText}</span></> : null}
    </>} />
    <HomeView
      testID="home"
      lensNote={null}
      boards={boardsShape}
      recentActions={{
        clearRecentLabel: spaceNavigationLabels(locale).clearRecent, onClearRecent: () => forgetRecent(),
        renderRecentBoard: (board, tile) => <RecentSpaceMenu label={spaceNavigationLabels(locale).hideRecent!} onHide={() => forgetRecent([`${tenantBySpace.get(board.id)}:${board.id}`])}>{tile}</RecentSpaceMenu>,
        onOpenBoard: openBoard, onAllBoards,
        boardLabel: board => labels.openBoard(board.name, board.workspace ?? ''),
      }}
      dayHead={{ ...dayHead, date: null, subline }}
      intentions={intentions}
      actions={actions}
      pinned={<PinnedBandHost cards={data.pinnedTasks} facts={facts} locale={locale} limit={PINNED_SHOWN} onSeeAll={onSeePinned}
        menuLabel={menus ? t('row_menu') : null} markCompleteLabel={words.markComplete}
        onOpen={ref => onOpenTask(ref)}
        onMenu={card => rowsOf(data.pinnedTasks).onRowMenu(card.id)}
        onComplete={card => rowsOf(data.pinnedTasks).onComplete(card.id)} />}
      needsYou={needsYou}
      clear={clear}
      comingUp={comingUpShape(data.comingUp, words, locale)}
      dueSoon={dueSoon}
      words={{
        lateShow: words.lateShow, lateHide: words.lateHide, dayNone: words.dayNone, newForYou: words.newForYou,
        yourSpaces: words.yourSpaces, yourSpacesAll: words.yourSpacesAll, seeAll: words.seeAll,
        spaceFigures: { open: words.space.open, late: words.space.late, done: words.space.done },
      }}
      lateOpen={folds.late === true}
      onToggleLate={() => toggleShown('late')}
      soonOpen={folds.soon === true}
      onToggleSoon={() => toggleShown('soon')}
      soonActions={rowsOf(data.dueSoon.cards)}
      onOpenDay={onOpenDay}
      onWeek={onOpenWeek}
      onPullOne={onCommand && !busy ? pullOne : undefined}
      customise={customise}
      layout={{ stacks: entries }}
      cards={shaped}
      canHideSpaces={false}
      customiseLabel={labels.customise}
      customiseDoneLabel={labels.customiseDone}
      customiseDisabled={!canCustomise}
      quietLabel={words.quiet.lead}
      rowMenuLabel={menus ? t('row_menu') : null}
      markCompleteLabel={words.markComplete}
      folded={folded}
      revealed={revealed}
      arranging={isArranging}
      icon={icon}
      renderCard={renderCard}
      onClearLens={noop}
      {...rowsOf(data.needsYouSlice.cards)}
      onOpenEvent={noop}
      onOpenNote={openNote}
      onOpenFile={noop}
      onShift={() => setShiftOpen(true)}
      onToggleFold={toggleFold}
      onReveal={reveal}
      onHideCard={hideCard}
      onToggleArrange={() => setArranging(was => !was)}
      onRestoreCard={restoreCard}
      onAddBoardCard={noop}
      onResetCards={() => setConfirmingReset(true)}
      initialTab={section => (section === 'notes' ? notesTab : section === 'assigned' ? chosen(storedTab('assigned'), ['assigned', 'forYou', 'added']) : null)}
      onTabChange={(section, name) => { if (section === 'notes') setNotesTab(name); rememberTab(section, name); }}
      gettingStarted={checklistGone ? null : extras?.gettingStarted ?? null}
      onDismissGettingStarted={dismissChecklist}
      onOpenStep={openStep}
    />

    {openEvent !== null && <MacEventDialog event={openEvent} onClose={() => setOpenEvent(null)} />}
    {confirmingReset && <ResetConfirmHost labels={labels} busy={Boolean(busy)} onConfirm={resetCards} onCancel={() => setConfirmingReset(false)} />}
    {shift !== null && <ShiftDialog shift={shift} open={shiftOpen} busy={Boolean(busy)} onClose={() => setShiftOpen(false)}
      onGo={start => { setShiftOpen(false); onReschedule?.(addDays(today, start)); }} />}
  </div>;
}

/**
 * Thin host for the "reset the widgets" confirm — `shared.tsx`'s
 * `DeleteConfirmHost`, the desktop's one other confirm dialog, adapted for a
 * body and no danger tone (a reset is undone by rearranging again, not
 * destructive the way a delete is).
 */
function ResetConfirmHost({ labels, busy, onConfirm, onCancel }: {
  labels: WorkLabels; busy: boolean; onConfirm(): void; onCancel(): void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onCancel();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onCancel]);
  // On <body>, above the post-its — `ModalLayer`'s rule.
  return createPortal(<View
    testID="home-reset-host"
    // ponytail: StyleSheet refuses position:fixed; plain object for the modal layer, `DeleteConfirmHost`'s own note.
    style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1015,
      alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(15, 23, 42, 0.45)' } as const}
  >
    <Pressable role="button" accessibilityLabel={labels.cancel}
      onPress={onCancel} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const} />
    <View style={{ zIndex: 1, maxWidth: 420, width: '90%' } as const}>
      <ConfirmDialog
        titleId="home-reset-title"
        title={labels.resetConfirmTitle}
        body={[labels.resetConfirmBody]}
        question={null}
        costs={[]}
        confirmLabel={labels.resetConfirmGo}
        cancelLabel={labels.cancel}
        icon={null}
        danger={false}
        closeLabel={labels.cancel}
        onConfirm={onConfirm}
        onCancel={onCancel}
        busy={busy}
        testID="home-reset-confirm"
      />
    </View>
  </View>, document.body);
}

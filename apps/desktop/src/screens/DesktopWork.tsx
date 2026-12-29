import { rememberSpaceVisit } from '@piju/core/view/spaceNavigation';
import { choice } from '@piju/ui/mine-labels';
import { DesktopTimerHost } from '../chrome/DesktopTimer';
import { onNoteAdopted } from '@piju/core/store/apply';
import { defaultWorkspaceOf } from '@piju/core/store/store';
import { noteTemplates } from '@piju/core/view/notes';
import { journalStrings } from '@piju/ui/generated/journal';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Db } from '@piju/core/store/db';
import { boards } from '@piju/core/view/boards';
import { homeNotes } from '@piju/core/view/homeCards';
import { searchNotes } from '@piju/core/view/searchContent';
import { windowFor } from '@piju/core/sync/sync';
import type { SyncRetentionWindow } from '@piju/core/wire/types';
import type { HistoryHydrator } from '../sync/history';
import type { HeldLocale } from '../session/runtime';
import { keepDraftNow, keepPlace, keptPlace } from './keptPlace';
import type { LocaleSwitch } from '../App';
import { Home } from '../views/Home';
import { Mine, NO_BOARD_PREFS, type MineBoardPrefs } from '../views/Mine';
import { DesktopSavedViews } from '../views/DesktopSavedViews';
import type { StoredSavedView } from '@piju/core/store/store';
import type { MineView } from '../views/MineToolbar';
import type { MineCalendarPrefs } from '../views/MineCalendar';
import { calendarWindowAt, CALENDAR_MODES, type CalendarMode, type CalendarWindow } from '../views/mineCalendarPlan';
import { Boards } from '../views/Boards';
import { DesktopFiles } from '../views/DesktopFiles';
import { Search } from '../views/Search';
import { Notes, writeFreshNote, type JournalCompose, type NoteDraft } from '../views/Notes';
import { writeFreshTask, type FreshTask } from '@piju/core/store/freshNote';
import { Focus } from '../views/Focus';
import { Plan } from '../views/Plan';
import { PlanReviews } from '../views/PlanReviews';
import { quickCreateAdmitted, quickCreateBoard, quickCreateTaskCommand } from '../views/quickCreateSpaces';
import { PlanWithAi } from '../views/PlanWithAi';
import { Stats } from '../views/Stats';
import { Habits } from '../views/Habits';
import { Activity, ActivityBell } from '../views/Activity';
import { Trash } from '../views/Trash';
import { admittedDraft, DesktopTaskPanel, drawerWords, type TaskDraft } from '../views/DesktopTaskPanel';
import { DrawerFrame } from '../views/DrawerFrame';
import { configureLive, livePort } from '../live/socket';
import { setEditorTransport } from '../live/editor';
import { openerOver } from '../live/taskLive';
import { detachedCentre, openTaskWindow, openTrayTaskWindow, useTaskWindows } from '../chrome/taskWindows';
import { openNoteWindow, useNoteWindows } from '../chrome/noteWindows';
import { listenItemLinks, type ItemLink } from '../chrome/itemLinks';
import { useSpotlight } from '../chrome/spotlight';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauri } from '@tauri-apps/api/core';
import { plural, type TaskRef } from '../views/shared';
import { Appearance } from './Appearance';
import { Settings, settingsTransport, type SettingsTab } from './Settings';
import { SettingsProfile } from './SettingsProfile';
import { SettingsMirrorTab } from './SettingsMirror';
import { SettingsEmail } from './SettingsEmail';
import { SettingsCalendarFeeds } from './SettingsCalendarFeeds';
import { SettingsFocus } from './SettingsFocus';
import { SettingsWorkspace, WorkspaceSection, personalOf, workspacePlace } from './SettingsWorkspace';
import type { WorkspaceTab } from './workspaceWire';
import { SpaceSettingsHost } from './SpaceSettingsHost';
import { SpaceMastHost } from './SpaceMastHost';
import NotificationsContainer from '../../../../resources/js/web/settings/tabs/Notifications';
import NewTasksContainer from '../../../../resources/js/web/settings/tabs/NewTasks';
import GoalsContainer from '../../../../resources/js/web/settings/tabs/Goals';
import HabitsContainer from '../../../../resources/js/web/settings/tabs/Habits';
import { loadable } from '../locale';
import type { ProfileRow } from '@piju/core/wire/profile';
import { Shortcuts, forgetSection } from './Shortcuts';
import { emit, emitTo, listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { DESKTOP_AUTH_URL } from '../session/session';
import { OVER_PANEL, closeClaim, closeMain } from '../chrome/shortcuts';
import { sendSchedule } from '../chrome/focusTray';
import { TrayBridge } from '../chrome/TrayBridge';
import { sendReminders, takeAnswers } from '../chrome/reminders';
import { sendGlance } from '../chrome/glance';
import {
  DEFAULT_MINE_GROUP, panelsTasks, readLocal, sameTask, taskProjection, whileLive, withPanel,
  type LocalProjection, type MineToolbarRoute, type TaskProjection, type WorkRoute,
} from './localProjection';
import { MINE_DIRECTIONS, MINE_GROUP_OPTIONS, MINE_SORT_OPTIONS, fieldIdOf, readViewState, searchTerm, withListDefault, type MineNarrow, type MineScope, type MineSortEntry } from '@piju/core/view/mine';
import { UNASSIGNED } from '@piju/core/view/search';
import { workLabels, desktopLocale } from './workLabels';
import { useRegion } from '../region';
import { Refused, createTaskActions, type DayFocusWrite, type DesktopCommand } from '../actions/commands';
import { createRowPort } from '../actions/rowMenuPort';
import { cardsWhere } from '@piju/core/view/cards';
import { mayEdit } from '../views/mineRowRules';
import { becomeElsewhere } from '../views/MineRowMenu';
import type { MadeRef, RowMenuState } from '../views/MineRowMenu';
import type { Transport } from '@piju/core/wire/types';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { PinLimitReached, pinSpace, leaveIt, reconcileRun, removeAnyway, reorderPins, rescheduleLate, type ProfilePreferenceEdits } from '@piju/core/actions/write';
import { PIN_LIMIT } from '@piju/core/view/flags';
import { deviceClock } from '@piju/core/when/clock';
import { focusLabels } from '@piju/ui/focus-labels';
import { compareRanks } from '@piju/core/wire/rank';
import { AttachmentError, type Pickable } from '@piju/core/wire/attachments';
import type { AttachmentRow } from '@piju/core/wire/types';
import { filePickable, pickAttachmentFile, type OpenLabels } from '../platform/attachments';
import { depth, onForkKept } from '@piju/core/store/queue';
import { onRailLayoutLearned, railLayoutOf, rememberRailLayout, type RailLayout } from '@piju/core/view/railLayout';
import { habitsEnabled, pulledEveryWorkspace, readMark, rememberHomeFold, storedWorkspaces, writeMark } from '@piju/core/store/store';
import { LensNote } from '@piju/ui/components/app/LensNote';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { useRailLens } from '../chrome/Rail';
import { flash, setFlashLinkResolver } from '../chrome/FlashHost';
import { t } from '../../../../resources/js/lang/store.js';
import type { DesktopLook } from '../look';
import { publishedLook } from '../look';
import { Shell } from '../chrome/Shell';
import { buildChrome, titleFor } from '../chrome/buildChrome';
import { useWorkspaceImages } from '../chrome/workspaceImages';
import { useSpaceIconImages } from '../chrome/spaceIconImages';
import { useProfilePhoto } from '../chrome/profilePhoto';
import type { DesktopQuickAddContext } from '../chrome/quickAddPort';
import type { SearchSlotSource } from '../chrome/SearchSlot';
import type { DesktopNavKey } from '../chrome/types';
import { useDesktopProse, richWords } from '../rich/ProseHtml';
import { routeInApp } from '../rich/links';
import { notesInWindow } from '../platform/notesInWindow';
import { RowMenuHost } from '../views/RowMenus';
import { usePostIts } from '../views/PostIts';
import { BugReportHost } from '../../../../resources/js/web/bug-report/BugReportHost';
import { TourHost } from '../../../../resources/js/web/tour/TourHost';
import { endTour } from '../../../../resources/js/web/tour/tourStore';
import { useFirstTour } from '../chrome/firstTour';
import { useRowCursor } from '../views/rowCursor';
import brandWide from '../../../../public/assets/img/logo.svg';

/** `TaskSpacePins::LIMIT` — the server refuses a pin past it. */
const RAIL_LIMIT = 12;

export interface DesktopWorkProps {
  /** The active profile's native SQLite Db, supplied by the desktop host. */
  db: Db;
  /** The profile's name — where My tasks' open branches outlive a reload. Absent: in memory only. */
  profileId?: string;
  today: string;
  online: boolean;
  /** A sync is running — the drawer's server read waits for it to settle. */
  syncing?: boolean;
  /** Host increments after sync or a Task 9 command commits locally. */
  revision?: number;
  /** The coordinator's `lastSuccessfulSync` — moves only when a pull lands; quick add's cache reset keys on it. */
  syncedAt?: string | null;
  retention?: SyncRetentionWindow;
  history?: HistoryHydrator;
  mutationsLocked?: boolean;
  onCommitted?(): void;
  look?: DesktopLook;
  onLook?(wanted: Partial<DesktopLook>): void;
  accountLabel?: string;
  onSignOut?(): void;
  /** Settings' 401/419 (A1): park as sync does — keep the data, lock writes, ask to re-pair. */
  onCredentialRejected?(): void;
  syncStrip?: ReactNode;
  trailing?: ReactNode;
  /** The account's authorised transport — the row menu's online verbs (`actions/rowMenuPort.ts`). */
  transport?: Transport;
  reportBug?: (form: FormData) => Promise<{ status: number; body: { ok?: boolean; success?: boolean; error?: string } }>;
  /** B3: the account menu's language list (the cached `locale-{id}`); absent or null lists none. */
  locales?: HeldLocale | null;
  /** B3: the quick switch (`session/runtime.ts`'s `switchLocale`). */
  onLanguage?(tag: string): Promise<LocaleSwitch>;
  /** Settings › Profile's preference save (`session/runtime.ts`'s `savePreferences`) — queued, so live offline. */
  onPreferences?(edits: ProfilePreferenceEdits): Promise<LocaleSwitch>;
  /** The vault's last profile answer — what an empty in-memory cache falls back to after a restart. */
  heldProfile?(): Promise<ProfileRow | null>;
  /** A4: the default workspace's language was saved (`session/runtime.ts`'s `relearnLocale`). */
  onDefaultLanguage?(): Promise<void>;
  /** Absent for a signed-out preview; the two native, token-holding edges — see `App.tsx`'s own note. */
  attachments?: {
    extractPlan?(tenantId: number, spaceId: number, text: string, file?: Pickable): ReturnType<typeof import('@piju/core/wire/online').extractPlan>;
    upload(tenantId: number, taskId: number, file: Pickable): Promise<AttachmentRow>;
    /** A file into a note's prose (`/v1/notes/{id}/attachments`). */
    uploadToNote?(tenantId: number, noteId: number, file: Pickable): Promise<AttachmentRow>;
    open(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<void>;
    /** The in-page preview's own bytes — absent draws no Preview control. */
    previewBlob?(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<Blob>;
    /** A previewed PDF written to disk and read back as an `asset://` URL — absent keeps a previewed PDF on a `blob:` URL. */
    cachePreviewAsset?(attachmentId: number, name: string, blob: Blob): Promise<string>;
    /** A workspace's picture URL, fetched with the token, as a `data:` URL — null for any failure. */
    workspaceImage?(url: string, tenantId?: number): Promise<string | null>;
    /** The reader's own account photo, fetched with the token — null for no photo or any failure. */
    profilePhoto?(): Promise<Blob | null>;
    /** Settings › Profile: a new account photo, answered with the profile the server now holds. */
    uploadProfilePhoto?(file: Pickable): Promise<ProfileRow>;
    /** Workspace settings › General (A4): the workspace's picture; the raw answer. */
    uploadWorkspaceImage?(tenantId: number, file: Pickable): Promise<{ status: number; body: unknown }>;
    /** A board's masthead (A5): its picture; the raw answer. */
    uploadSpaceIcon?(spaceId: number, file: Pickable): Promise<{ status: number; body: unknown }>;
    /** Notes › Import: files as notes; the raw answer. */
    importNotes?(spaceId: number, files: readonly File[]): Promise<{ status: number; body: unknown }>;
    /** Notes › Download (D7): the note saved through Rust's dialog — the API's zip/`.md` online when it names an attachment, else the local `.md`. `false` = cancelled. */
    saveNote?(tenantId: number, note: { id: number; title: string; body: string }, words: { name: (id: number) => string | null; unknown: string }, online: boolean, format?: 'md' | 'rtf' | 'docx' | 'odt'): Promise<boolean>;
  };
}

/** Unsent text from any one screen, keyed by the route that owns it. */
type ScreenDraft = TaskDraft & NoteDraft;

/**
 * Where My tasks' own toolbar state — scope, narrow, sort, direction, group
 * — is remembered on this device, the way Home's folds are. The workspace is
 * not part of it: that is the rail's lens (`useRailLens`).
 *
 * ⚠️ `marks`, NOT A NEW TABLE. `readMark`/`writeMark` already are a generic
 * local name→string bag — `INBOX_MARK`'s own "you have seen this far" is
 * just its first tenant — and a schema bump for a second one would be a
 * table that stores the same shape a row already can. The column is called
 * `at`; the value stored under it here is JSON, not a timestamp, same as
 * `home_cards.stacks` already stores JSON text in a column with no such name
 * in it either.
 */
export const MINE_TOOLBAR_KEY = 'mine_toolbar';

/**
 * Which view each list opens in — this device only (the plan's "Decided with
 * the user", 3): `mine` for My tasks, `tenantId:spaceId` per space, a JSON
 * map in the same `marks` bag as {@link MINE_TOOLBAR_KEY}. Absent: the board,
 * `ViewPreference::FALLBACK`.
 */
export const MINE_VIEW_KEY = 'mine_view';

/**
 * The board's own filters, sorts and grouping, keyed as {@link MINE_VIEW_KEY} —
 * the web resolves them per view (`ViewState::resolve()`), so grouping the
 * list by date leaves the board in sections. The list's stay in the route
 * (and, for My tasks, {@link MINE_TOOLBAR_KEY}). Absent: sections, manual order.
 */
export const MINE_BOARD_TOOLBAR_KEY = 'mine_board_toolbar';

/**
 * A board's folded headings, "hide empty sections" and put-away lanes (3c) —
 * this device only, keyed as {@link MINE_VIEW_KEY}, in the profile database so
 * sign-out and erasure take them with everything else.
 */
export const MINE_BOARD_PREFS_KEY = 'mine_board_prefs';

/**
 * The calendar's mode and the facts its chips state (3d) — this device only,
 * one entry for every list as the web's `CalendarPreference` is one row per
 * reader, in the same `marks` bag so sign-out takes it.
 */
export const MINE_CALENDAR_KEY = 'mine_calendar';

/** A stored calendar entry, every field checked. Absent: `CalendarPreference`'s month and no details. */
function sanitizedCalendarPrefs(raw: unknown): Record<string, MineCalendarPrefs> {
  const saved = raw !== null && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return Object.fromEntries(Object.entries(saved).map(([name, value]) => {
    const entry = value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
    const mode = CALENDAR_MODES.find(one => one === entry.mode) ?? 'month';
    const span = Number.isInteger(entry.span) ? entry.span as number : undefined;
    return [name, { mode, details: Array.isArray(entry.details) ? entry.details.filter((one): one is string => typeof one === 'string') : [], ...(span === undefined ? {} : { span }) }];
  }));
}

/** Each stored {@link MINE_BOARD_PREFS_KEY} entry, every field checked. */
function sanitizedBoardPrefs(raw: unknown): Record<string, MineBoardPrefs> {
  const saved = raw !== null && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const keys = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []);
  return Object.fromEntries(Object.entries(saved).map(([name, value]) => {
    const entry = value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
    const lanes = entry.lanes !== null && typeof entry.lanes === 'object' ? entry.lanes as Record<string, unknown> : {};
    return [name, { collapsed: keys(entry.collapsed), hideEmpty: entry.hideEmpty === true,
      lanes: Object.fromEntries(Object.entries(lanes).map(([group, hidden]) => [group, keys(hidden)])) }];
  }));
}

/** A stored view map, kept to the views this build draws. */
function sanitizedMineViews(raw: unknown): Record<string, MineView> {
  const saved = raw !== null && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, MineView] => entry[1] === 'board' || entry[1] === 'list' || entry[1] === 'calendar' || entry[1] === 'timeline' || entry[1] === 'matrix'));
}

/** A stored board-toolbar map, each entry checked as the list's is — the scope stays the list's. */
function sanitizedBoardToolbars(raw: unknown): Record<string, MineToolbarRoute> {
  const saved = raw !== null && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return Object.fromEntries(Object.entries(saved).map(([name, value]) => {
    const { narrow, sorts, group } = sanitizedMineToolbar(value, !name.endsWith('mine'));
    return [name, { narrow, sorts, group }];
  }));
}

/**
 * A name→value map kept in one mark, per database. A write waits for the
 * stored map to be read and merged first: one written before it lands would
 * erase every other saved choice.
 */
function useMarkMap<T>(db: Db, key: string, sanitize: (raw: unknown) => Record<string, T>): [Record<string, T>, (name: string, next: (was: T | undefined) => T) => void, boolean] {
  const [state, setState] = useState<{ db: Db; map: Record<string, T>; loaded?: boolean }>({ db, map: {} });
  const latest = useRef<{ db: Db; map: Record<string, T>; loaded?: boolean }>(state);
  const read = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    let active = true;
    latest.current = { db, map: {} };
    read.current = readMark(db, key).then(raw => {
      if (!active) return;
      let stored: Record<string, T> = {};
      try { stored = raw ? sanitize(JSON.parse(raw)) : {}; } catch { /* a corrupt value is no worse than none */ }
      // A choice made while this read was in flight wins over the stored one.
      latest.current = { db, map: { ...stored, ...latest.current.map }, loaded: true };
      setState(latest.current);
    }).catch(() => undefined);
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sanitize` is a module function
  }, [db, key]);
  // From the map in force, not the one the last render saw — two presses before a render keep both.
  function set(name: string, next: (was: T | undefined) => T): void {
    const map = latest.current.db === db ? latest.current.map : {};
    latest.current = { ...latest.current, db, map: { ...map, [name]: next(map[name]) } };
    setState(latest.current);
    void read.current.then(() => writeMark(db, key, JSON.stringify(latest.current.map)));
  }
  return [state.db === db ? state.map : {}, set, state.db === db && state.loaded === true];
}

/**
 * A saved toolbar, every field checked against what this build offers — a
 * value that is not one is dropped to core's own default (absent) rather
 * than trusted as-is.
 *
 * ⚠️ THE OFFERED LISTS CAN CHANGE UNDER A STORED VALUE. `MINE_SORT_OPTIONS`/
 * `MINE_GROUP_OPTIONS` grew a member (`completed`), and the reverse happens
 * too — a key retired from the picker must not keep steering `myTasks()`
 * from a JSON blob nothing offers a control for any more (the assignee
 * filter: `/mine` has none). A blob written before the sort stack (`sort` +
 * `direction`, either absent when never chosen) reads as a one-entry stack on
 * that build's default key, `when` — so a saved "latest first" stays latest
 * first now that the default is manual order. `onlyCompleted` was the
 * "Completed" chip, `completed: 'set'` now. A `field.<id>` sort or group and
 * the field filter trio are kept by SHAPE — whether the field is still a
 * column is the projection's question (`shapeMyTasks()`), asked every read.
 */
export function sanitizedMineToolbar(raw: unknown, keepAssignee = false): MineToolbarRoute {
  const saved = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const isIn = <T extends string>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value);
  const isField = (value: unknown): value is `field.${number}` => typeof value === 'string' && fieldIdOf(value) !== null;
  const legacy = saved.sort ?? (saved.direction !== undefined ? 'when' : undefined);
  const wanted = Array.isArray(saved.sorts) ? saved.sorts
    : legacy !== undefined ? [{ key: legacy, direction: saved.direction ?? 'asc' }] : [];
  const sorts: MineSortEntry[] = [];
  for (const entry of wanted as { key?: unknown; direction?: unknown }[]) {
    if (entry && (isIn(MINE_SORT_OPTIONS, entry.key) || isField(entry.key)) && isIn(MINE_DIRECTIONS, entry.direction) && !sorts.some(one => one.key === entry.key)) {
      sorts.push({ key: entry.key, direction: entry.direction });
    }
  }
  const narrow = (saved.narrow !== null && typeof saved.narrow === 'object' ? saved.narrow : {}) as Record<string, unknown>;
  const id = (value: unknown): number | undefined => (Number.isInteger(value) && (value as number) > 0 ? value as number : undefined);
  const kept: MineNarrow = {
    priority: isIn(['low', 'medium', 'high', 'urgent'] as const, narrow.priority) ? narrow.priority : undefined,
    kind: isIn(['task', 'milestone', 'approval'] as const, narrow.kind) ? narrow.kind : undefined,
    labelId: narrow.labelId === UNASSIGNED ? UNASSIGNED : id(narrow.labelId),
    // A space's filter; My Tasks retired it, so its saved one is dropped.
    assigneeId: !keepAssignee ? undefined : narrow.assigneeId === UNASSIGNED ? UNASSIGNED : id(narrow.assigneeId),
    spaceId: id(narrow.spaceId),
    spaceTenantId: id(narrow.spaceTenantId),
    due: isIn(['overdue', 'today', 'week', 'month', 'set', 'none'] as const, narrow.due) ? narrow.due : undefined,
    modified: isIn(['today', 'week', 'month'] as const, narrow.modified) ? narrow.modified : undefined,
    completed: isIn(['today', 'week', 'month', 'set', 'none'] as const, narrow.completed) ? narrow.completed
      : narrow.onlyCompleted === true ? 'set' : undefined,
    hideDone: typeof narrow.hideDone === 'boolean' ? narrow.hideDone : undefined,
    fieldId: id(narrow.fieldId),
    fieldOp: isIn(['set', 'none'] as const, narrow.fieldOp) ? narrow.fieldOp : undefined,
    fieldValue: typeof narrow.fieldValue === 'string' ? narrow.fieldValue : undefined,
    q: typeof narrow.q === 'string' ? searchTerm(narrow.q) ?? undefined : undefined,
    // The smart lists' own narrows (`presets.ts`): a restart keeps "Pinned", "Snoozed & someday" and "Waiting on others".
    creatorId: narrow.creatorId === UNASSIGNED ? UNASSIGNED : id(narrow.creatorId),
    notAssigneeId: id(narrow.notAssigneeId),
    pinned: narrow.pinned === true ? true : undefined,
    held: narrow.held === true ? true : undefined,
  };
  return {
    // ⚠️ NEVER RESTORED — `/mine` has no scope in its URL either; a bare
    // visit (and the rail's My Tasks entry, and a restart) is always `all`.
    // A stored `scope` would otherwise narrow the list with no control left
    // to undo it, now the picker is gone.
    scope: undefined,
    narrow: Object.fromEntries(Object.entries(kept).filter(([, value]) => value !== undefined)) as MineNarrow,
    sorts: sorts.length > 0 ? sorts : undefined,
    group: isIn(MINE_GROUP_OPTIONS, saved.group) || isField(saved.group) ? saved.group : undefined,
  };
}

/** Platform container: every screen result is re-read from SQLite, even after hydration. */
/**
 * Which place in ⌘[/⌘]'s trail — the screen and what it names, never its
 * filters, query or drawer. Settings is a dialog over the place, never one
 * itself, as on the web (S0).
 */
function placeKey(route: WorkRoute): string {
  const named = route as { tenantId?: number; spaceId?: number; taskId?: number; board?: unknown; note?: { id: number }; space?: unknown; tab?: string };
  return JSON.stringify([route.kind, named.tenantId, named.spaceId, named.taskId, named.board, named.note?.id, named.space, named.tab]);
}

const openLive = openerOver(livePort);

export function DesktopWork({
  db, profileId, today, online, syncing = false, revision = 0, syncedAt = null, retention, history, mutationsLocked = false, onCommitted, look, onLook,
  accountLabel = t('desktop_signed_in_label'), onSignOut, onCredentialRejected, syncStrip, trailing, attachments, transport, reportBug, locales, onLanguage, onPreferences, heldProfile, onDefaultLanguage,
}: DesktopWorkProps) {
  // ⚠️ MEMOIZED WITH AN EMPTY DEP ARRAY, NOT RECOMPUTED EVERY RENDER — safe
  // because B2 remounts this whole tree (a fresh `DesktopWork` instance, a
  // fresh `useMemo`) whenever the locale changes; it never re-renders this
  // same instance under a different `t()`.
  const labels = useMemo(workLabels, []);
  const region = useRegion();
  // A keyed remount (a language switch) lands where the reader was, drafts and all (`keptPlace.ts`).
  const [route, setRoute] = useState<WorkRoute>(() => keptPlace<WorkRoute, ScreenDraft>(db, profileId)?.route ?? { kind: 'home' });
  const keptDone = useRef<{ at: string; keys: string[] }>({ at: '', keys: [] });
  // The count's "+" until this device has read every workspace — on disk, so a
  // launch offline after months of syncing does not read as a partial set.
  const [everyPulled, setEveryPulled] = useState(false);
  useEffect(() => {
    let live = true;
    void pulledEveryWorkspace(db).then(pulled => { if (live) setEveryPulled(pulled); }, () => undefined);
    return () => { live = false; };
  }, [db, revision, syncedAt]);
  useFirstTour({ db, transport, online, syncedAt });
  const [planAi, setPlanAi] = useState<{ spaceId?: number; tenantId?: number; seed?: { text: string; spaceId: number } } | null>(null);
  // ⚠️ THE LAST TOOLBAR STATE, NOT PART OF `route` ITSELF — leaving My tasks
  // for another screen and coming back must not reset the filters, sort or
  // group a reader just set, and neither must the device restarting — see
  // `MINE_TOOLBAR_KEY`'s own docblock. NEVER `scope`: `/mine` has no scope
  // in its URL, so the rail's My Tasks entry (and a restart) always lands on
  // the default, `all` — never a stale value with no control left to undo it.
  const lastMineToolbar = useRef<MineToolbarRoute>({});
  useEffect(() => {
    if (route.kind === 'mine') {
      const { narrow, sorts, group } = route;
      lastMineToolbar.current = { narrow, sorts, group };
    }
  }, [route]);
  useEffect(() => {
    let active = true;
    void readMark(db, MINE_TOOLBAR_KEY).then(raw => {
      if (!active || !raw) return;
      try {
        const saved = sanitizedMineToolbar(JSON.parse(raw));
        lastMineToolbar.current = saved;
        setRoute(was => (was.kind === 'mine' ? { ...was, ...saved } : was));
      } catch { /* a corrupt or outdated value is no worse than none */ }
    });
    return () => { active = false; };
  }, [db]);
  /** Merges into My tasks' own route fields and remembers the toolbar half of the result. */
  function updateMineRoute(patch: MineToolbarRoute, over?: MineNarrow) {
    // The board and the calendar keep their own filters, sorts and grouping; the scope is the list's and shared.
    if (ownToolbar) {
      const { scope, ...rest } = patch;
      const narrowed = over;
      setBoardToolbar(toolbarKey, was => ({ ...was, ...rest, ...(narrowed ? { narrow: { ...was?.narrow, ...narrowed } } : null) }));
      if (scope === undefined) return;
      patch = { scope };
      over = undefined;
    }
    setRoute(was => {
      // A space page keeps its toolbar in its own route, remembered nowhere yet (3b).
      if (was.kind === 'board') return { ...was, ...patch, ...(over ? { narrow: { ...was.narrow, ...over } } : null) };
      const base = was.kind === 'mine' ? was : { kind: 'mine' as const, ...lastMineToolbar.current };
      // `over` merges into the narrow IN FORCE, not the one the last render saw.
      const next = { ...base, ...patch, ...(over ? { narrow: { ...base.narrow, ...over } } : null) };
      const { scope, narrow, sorts, group } = next;
      void writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ scope, narrow, sorts, group }));
      return next;
    });
  }
  // Each list's view, and the board's own toolbar — see `MINE_VIEW_KEY`, `MINE_BOARD_TOOLBAR_KEY`.
  const [mineViews, setMineView, viewsRead] = useMarkMap(db, MINE_VIEW_KEY, sanitizedMineViews);
  const [boardToolbars, setBoardToolbar, toolbarsRead] = useMarkMap(db, MINE_BOARD_TOOLBAR_KEY, sanitizedBoardToolbars);
  const [boardPrefs, setBoardPrefs, prefsRead] = useMarkMap(db, MINE_BOARD_PREFS_KEY, sanitizedBoardPrefs);
  const viewKey = route.kind === 'board' ? `${route.tenantId}:${route.spaceId}` : route.kind === 'notes' && route.board && !route.mine ? `${route.board.tenantId}:${route.board.spaceId}` : 'mine';
  const mineView = mineViews[viewKey] ?? 'board';
  const [fileCounts, setFileCounts] = useState<{ key: string; count: string; total: string | null } | null>(null);
  const receiveFileCounts = useCallback((count: string, total: string | null) => setFileCounts({ key: viewKey, count, total }), [viewKey]);
  const [fileSpace, setFileSpace] = useState<string | null>(null);
  const showFiles = (route.kind === 'board' || route.kind === 'mine') && fileSpace === viewKey;
  useEffect(() => { setFileSpace(null); }, [viewKey]);
  // Another view, and back to the calendar, lands on today's window — `MineScreen`'s own fresh window.
  // `mode`: a Calendar-tab dropdown pick, which lands in that mode and keeps it, as the calendar's own mode menu does.
  const chooseMineView = (view: MineView, mode?: CalendarMode): void => {
    pickCalendarMode(mode);
    setMineView(viewKey, () => view);
    setRoute(was => (was.kind === 'mine' || was.kind === 'board' ? { ...was, cal: undefined } : was));
  };
  const onBoard = (route.kind === 'mine' || route.kind === 'board') && mineView === 'board';
  // The calendar's mode and details, and the window it draws — the route's, or this month's in the remembered mode.
  const [calendarPrefsMap, setCalendarPrefs, calendarRead] = useMarkMap(db, MINE_CALENDAR_KEY, sanitizedCalendarPrefs);
  const calendarPrefs: MineCalendarPrefs = calendarPrefsMap.calendar ?? { mode: 'month', details: [] };
  const pickCalendarMode = (mode?: string): void => {
    const known = CALENDAR_MODES.find(one => one === mode);
    if (known) setCalendarPrefs('calendar', was => ({ ...was, details: was?.details ?? [], mode: known }));
  };
  /** Home's Coming up: My tasks' calendar on that day or week (the web's `?view=calendar&cal=…&day=…`). */
  const openCalendar = (mode: 'day' | 'week', day: string): void => {
    setMineView('mine', () => 'calendar');
    setCalendarPrefs('calendar', was => ({ ...was, mode, details: was?.details ?? [] }));
    setRoute({ kind: 'mine', ...lastMineToolbar.current, cal: calendarWindowAt(mode, day, undefined, region.first) });
  };
  const onCalendar = (route.kind === 'mine' || route.kind === 'board') && mineView === 'calendar';
  // Each view's own filters, sorts and grouping, as the web's `ViewState::resolve()` keeps them —
  // the list's in the route, the board's under the list's key, the calendar's under `calendar:`, the timeline's under `timeline:`.
  const onTimeline = (route.kind === 'mine' || route.kind === 'board') && mineView === 'timeline';
  const ownToolbar = onBoard || onCalendar || onTimeline;
  const toolbarKey = onCalendar ? `calendar:${viewKey}` : onTimeline ? `timeline:${viewKey}` : viewKey;
  const viewToolbar = boardToolbars[toolbarKey] ?? {};
  const calendarWindow: CalendarWindow = (route.kind === 'mine' || route.kind === 'board') && route.cal
    ? route.cal : calendarWindowAt(calendarPrefs.mode, today, calendarPrefs.span, region.first);
  /** The window a link names, remembered as the route's — and its mode as this device's. */
  function chooseWindow(next: CalendarWindow): void {
    setRoute(was => (was.kind === 'mine' || was.kind === 'board' ? { ...was, cal: next } : was));
    // The mode, and `days`' span, are this device's — `CalendarPreference`'s `mode` and `span`.
    if (next.mode !== calendarPrefs.mode || (next.mode === 'days' && next.span !== calendarPrefs.span)) {
      setCalendarPrefs('calendar', was => ({ ...was, details: was?.details ?? [], mode: next.mode, ...(next.mode === 'days' ? { span: next.span } : {}) }));
    }
  }
  /**
   * The route as the view in force reads it: the board's own filters, sorts
   * and grouping over the list's, and the calendar's window only while the
   * calendar is drawn.
   */
  // Tasks completed on this list since the reader opened it stay drawn, struck
  // through — `withListDefault`'s `keptDone`, the web's `?kept=`. A new route
  // (another screen, a filter) starts empty; the task panel beside it does not.
  const keptAt = JSON.stringify(withPanel(route, undefined));
  if (keptDone.current.at !== keptAt) keptDone.current = { at: keptAt, keys: [] };
  const shown: WorkRoute = ownToolbar && (route.kind === 'mine' || route.kind === 'board')
    ? { ...route, cal: onCalendar ? calendarWindow : undefined, tl: onTimeline || undefined, narrow: viewToolbar.narrow ?? {}, sorts: viewToolbar.sorts ?? [], group: viewToolbar.group ?? 'section' }
    // The list (and the matrix, which reads its toolbar) hides completed tasks unless told otherwise — the web's `done` default.
    : route.kind === 'mine' || route.kind === 'board' ? { ...route, cal: undefined, tl: undefined, narrow: withListDefault(route.narrow, keptDone.current.keys) }
    : route;
  const applySavedView = (saved: StoredSavedView | { state: string }, me: number | null): void => {
    if (route.kind !== 'mine' && route.kind !== 'board') return;
    const state = readViewState(saved.state, me);
    const scope: MineScope = 'scope' in saved && (saved.scope === 'assigned' || saved.scope === 'personal') ? saved.scope : 'all';
    const nextView = 'view' in saved ? saved.view as MineView : mineView;
    const nextMode = 'mode' in saved ? saved.mode : null;
    if (nextMode && nextView === 'calendar' && nextMode !== calendarPrefs.mode) {
      setCalendarPrefs('calendar', was => ({ ...was, mode: nextMode as MineCalendarPrefs['mode'], details: was?.details ?? [] }));
    }
    if (route.kind === 'mine') chooseLens(state.filter);
    const next = { narrow: state.narrow, sorts: state.sort, group: state.group };
    const targetKey = nextView === 'calendar' ? `calendar:${viewKey}` : nextView === 'timeline' ? `timeline:${viewKey}` : viewKey;
    // The matrix reads the list's toolbar: it has none of its own.
    if (nextView === 'list' || nextView === 'matrix') {
      setRoute(was => was.kind === 'mine' || was.kind === 'board'
        ? { ...was, ...next, ...(was.kind === 'mine' ? { scope: 'scope' in saved ? scope : was.scope } : {}), cal: undefined }
        : was);
      if (route.kind === 'mine') void writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify(next));
    } else {
      setBoardToolbar(targetKey, () => next);
      if (route.kind === 'mine' && 'scope' in saved) setRoute(was => was.kind === 'mine' ? { ...was, scope } : was);
    }
    chooseMineView(nextView);
  };
  // Settings over the route (A1), a modal since S0: its tab, or null — kept across a keyed remount like the route.
  const [settings, setSettings] = useState<SettingsTab | null>(() => keptPlace<WorkRoute, ScreenDraft, SettingsTab>(db, profileId)?.settings ?? null);
  const [leavingSettings, setLeavingSettings] = useState<SettingsTab | null>(null);
  const lastSettings = useRef<SettingsTab | null>(settings);
  if (settings) lastSettings.current = settings;
  useEffect(() => {
    if (settings) { setLeavingSettings(null); return; }
    if (!lastSettings.current) return;
    setLeavingSettings(lastSettings.current);
    const timer = window.setTimeout(() => { lastSettings.current = null; setLeavingSettings(null); }, 160);
    return () => window.clearTimeout(timer);
  }, [settings]);
  const visibleSettings = settings ?? leavingSettings ?? lastSettings.current;
  const [shortcutMenuKey, setShortcutMenuKey] = useState(0);
  const [returnRoute, setReturnRoute] = useState<WorkRoute>({ kind: 'home' });
  // Where Workspace settings' way out goes: the route it was opened over (S0).
  // Kept across a keyed remount the same way `route` and `drafts` are.
  const [sectionBack, setSectionBack] = useState<WorkRoute>(() => keptPlace<WorkRoute, ScreenDraft>(db, profileId)?.sectionBack ?? { kind: 'home' });
  // Settings' reads and writes (A1): a rejected credential PARKS, as sync does — never a sign-out.
  const parkNow = useRef(onCredentialRejected);
  parkNow.current = onCredentialRejected;
  const settingsWire = useMemo(() => (transport ? settingsTransport(transport, () => parkNow.current?.()) : undefined), [transport]);
  const [localRevision, setLocalRevision] = useState(0);
  // The one nudge a write anywhere on this screen gives: a local re-read
  // (`localRevision`) and a wake for sync (`onCommitted`, `App.tsx`'s own
  // wiring) — `quickAdd.onChanged` below and `Focus`'s own writes share it.
  const bumpAndSync = () => { setLocalRevision(value => value + 1); onCommitted?.(); };
  // A5: a board's Settings, OVER its page as the web's `SpaceSettingsModal` is — on the tab its opener's
  // fragment names; the same host over My tasks, for the personal board (item 2). Leaving the page it
  // opened over (for anywhere, or another board) shuts it.
  const [spaceSettings, setSpaceSettings] = useState<{ spaceId: number; tenantId?: number; hash?: string } | null>(null);
  const routeSpace = route.kind === 'board' ? `board:${route.spaceId}` : route.kind === 'mine' ? 'mine' : null;
  useEffect(() => { setSpaceSettings(null); }, [routeSpace]);
  // Home's week row opens the intentions editor OVER Home. `PlanReviews` portals to <body>, so it would outlive the page
  // without this reset — `spaceSettings`' own rule, on every route change.
  const [homeWeek, setHomeWeek] = useState<string | null>(null);
  useEffect(() => { setHomeWeek(null); }, [route.kind]);
  // A write's picture, or a board's settings: a rejected credential parks, as `settingsTransport` does.
  const parking = <T extends { status: number }>(answer: T): T => {
    if (answer.status === 401 || answer.status === 419) parkNow.current?.();
    return answer;
  };
  // A focus run can end while the reader is on another screen, or with main
  // hidden in the tray — Focus's own tick only runs while it is mounted. So
  // the run is settled here too — when this db opens, whenever the window
  // regains focus, on every revision (a start, a stop, a pull), and when
  // Rust says a deadline passed (`focus:phase-ended`, Q3) — and then
  // described to Rust, which owns the tray's countdown and the phase-end
  // notification (`chrome/focusTray.ts`). Never on a timer: a pass that
  // changed nothing redraws nothing.
  const focusPass = useRef<(always: boolean) => void>(() => undefined);
  useEffect(() => {
    const clock = deviceClock();
    const note = focusLabels(desktopLocale()).focusTimerNote;
    let alive = true;
    focusPass.current = (always: boolean) => {
      // A refused read (this screen unmounting, its db closing mid-flight)
      // is not a failure worth surfacing — the next trigger tries again.
      void reconcileRun(db, clock, Date.now(), note)
        .then(answer => {
          if (!alive) return undefined;
          if (always || answer !== null) bumpAndSync();
          return sendSchedule(db);
        })
        .catch(() => undefined);
    };
    const onFocus = () => focusPass.current(true);
    focusPass.current(true);
    window.addEventListener('focus', onFocus);
    let stop: (() => void) | undefined;
    try {
      void listen('focus:phase-ended', () => focusPass.current(false))
        .then(off => { if (alive) stop = off; else off(); }).catch(() => undefined);
    } catch { /* no native shell: nothing to hear */ }
    return () => {
      alive = false;
      focusPass.current = () => undefined;
      window.removeEventListener('focus', onFocus);
      stop?.();
      // Signed out, or another profile: this one's countdown leaves the tray,
      // and a send still reading the old db is outranked by this one.
      void sendSchedule(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);
  // Every revision — a Focus start or stop, a pull, a write — describes the run afresh.
  useEffect(() => { focusPass.current(false); }, [revision, localRevision]);
  // S2a: this computer's task reminders, described to Rust on every revision
  // (`chrome/reminders.ts`); a notification's Done or Snooze comes back here.
  // Refreshed too when the window regains focus (as the Focus pass above
  // does) and after each Windows ring (`reminder:rung`) — the rung ones drop
  // off the nearest-60 list main sent, and only a fresh send lets the next
  // ones through. S2b: the Dock badge and the tray's Today rows ride the same
  // passes (`chrome/glance.ts`), and a new day. Answers are queued by Rust
  // and taken on its cue and once here — a button that launched the app
  // answered before this listener existed.
  const reminderAnswers = useRef<() => void>(() => undefined);
  reminderAnswers.current = () => {
    void takeAnswers(db, command).then(any => { if (any) bumpAndSync(); }).catch(() => undefined);
  };
  const remindersPass = useRef<() => void>(() => undefined);
  remindersPass.current = () => {
    void sendReminders(db).catch(() => undefined);
    void sendGlance(db, today).catch(() => undefined);
  };
  useEffect(() => { remindersPass.current(); }, [db, revision, localRevision, today]);
  useEffect(() => {
    let alive = true;
    const stops: (() => void)[] = [];
    const onFocus = () => remindersPass.current();
    window.addEventListener('focus', onFocus);
    try {
      void listen('reminder:action', () => reminderAnswers.current())
        .then(off => { if (alive) { stops.push(off); reminderAnswers.current(); } else off(); }).catch(() => undefined);
      void listen('reminder:rung', () => remindersPass.current())
        .then(off => { if (alive) stops.push(off); else off(); }).catch(() => undefined);
    } catch { /* no native shell: nothing to hear */ }
    return () => {
      alive = false; window.removeEventListener('focus', onFocus); stops.forEach(off => off());
      void sendReminders(null); void sendGlance(null, today);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);
  // The tray's New Focus (Q3): main, on Focus's automatic pick — the rail row's own press.
  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    try {
      void listen('menu://focus', () => { setSettings(null); setRoute({ kind: 'focus' }); })
        .then(off => { if (active) stop = off; else off(); }).catch(() => undefined);
    } catch { /* no native shell: nothing to hear */ }
    return () => { active = false; stop?.(); };
  }, []);
  const [loaded, setLoaded] = useState<{ db: Db; key: string; data: LocalProjection; pending: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hydrating, setHydrating] = useState(false);
  const hydrationBusy = useRef(false);
  const locked = useRef(mutationsLocked);
  locked.current = mutationsLocked;
  const actions = useMemo(() => createTaskActions({ db, locked: () => locked.current, today, locale: desktopLocale() }), [db, today]);
  const admissionBusy = useRef(false);
  const [writing, setWriting] = useState(false);
  const [pins, setPins] = useState<{ workspace: string; board: import('@piju/core/view/boards').BoardSummary }[]>([]);
  // The rail's workspace lens: Home, My tasks and Spaces read under it.
  const [lens, chooseLens] = useRailLens(profileId, db);
  const [workspaces, setWorkspaces] = useState<{ tenantId: number; name: string; image?: string | null; isDefault?: boolean }[]>([]);
  // The rail row's own gate (H, `HabitsWire.enabled`) — true until a pull says otherwise, `habitsEnabled()`'s own default.
  const [habitsOn, setHabitsOn] = useState(true);
  // The reader's sidebar arrangement, as this device last learned it (`railLayoutOf`); null is the default.
  const [railLayout, setRailLayout] = useState<RailLayout | null>(null);
  // Keep drafts outside projections: a view's own state dies with the view.
  // Client tokens survive temporary-id settlement; the Db scopes profile data.
  //
  // ⚠️ EVERY SCREEN THAT HOLDS UNSENT TEXT, NOT ONLY THE TASK EDITOR. `revision`
  // is bumped on every coordinator state change — offline, a 1/2/4/8/16/30 s
  // retry ladder — and it once unmounted the view on each tick. It no longer
  // does (the kept-last rule, `mineKeyNow` below; `DesktopWorkNoteRevision.test.tsx`),
  // but a real remount (a route away and back, "Open as page") still would.
  // The route prefixes keep two screens' `title` apart.
  const [drafts, setDrafts] = useState<{ db: Db; rows: Record<string, ScreenDraft> }>(() => ({ db, rows: keptPlace<WorkRoute, ScreenDraft>(db, profileId)?.drafts ?? {} }));
  useEffect(() => { keepPlace(db, profileId, route, drafts.db === db ? drafts.rows : {}, settings, sectionBack); }, [db, profileId, route, drafts, settings, sectionBack]);
  // The task beside a list is keyed exactly as its page is: "Open as page"
  // and back carry every unsent word across (2c).
  const panelRef = panelsTasks(route) ? route.panel : undefined;
  const taskRef = route.kind === 'task' ? route : panelRef;
  const draftKey = taskRef ? `task:${taskRef.tenantId}:${taskRef.clientToken ?? taskRef.taskId}`
    // ⚠️ KEYED ON THE OPEN NOTE, NOT THE SCREEN — switching which note is
    // selected must not show the note just left's unsaved title/body under
    // the one just opened. `'list'` (no note selected) is the composer's own
    // key, so a half-typed "New note title" survives a selection change too.
    : route.kind === 'notes' ? `notes:${route.note?.id ?? 'list'}`
      : null;
  const draft = drafts.db === db && draftKey ? drafts.rows[draftKey] : undefined;
  function changeDraft(patch: ScreenDraft, key = draftKey) {
    if (!key) return;
    setDrafts(previous => {
      const rows = previous.db === db ? previous.rows : {};
      return { db, rows: { ...rows, [key]: { ...rows[key], ...patch } } };
    });
  }
  // My tasks' bulk bar — mode, ticks, and the in-flight/confirm flags — kept
  // outside `Mine.tsx`'s own state for the identical reason `drafts` is:
  // every command this screen queues bumps `revision`/`localRevision`, which
  // once unmounted the current route view until the projection re-read (see
  // this file's own note on `drafts`, above). A bulk act queues one command per
  // ticked row in sequence, so `Mine.tsx`'s own `useState` reset to its
  // initial value after the FIRST row rather than staying on for the
  // whole run — the opposite of "keep selecting mode" (P2). Every setter
  // below goes through `setMineBulk`'s own FUNCTIONAL form, so a call
  // arriving from an already-unmounted `Mine` instance (the bulk act's own
  // loop keeps running across the remount) still lands on the current
  // state rather than a stale snapshot closed over at render time.
  const [mineBulk, setMineBulk] = useState<{ db: Db; selecting: boolean; picked: Set<string>; acting: boolean; deleting: boolean }>(
    { db, selecting: false, picked: new Set(), acting: false, deleting: false }
  );
  const mineBulkDefault = { db, selecting: false, picked: new Set<string>(), acting: false, deleting: false };
  const mineBulkNow = mineBulk.db === db ? mineBulk : mineBulkDefault;
  function setMineSelecting(selecting: boolean) {
    setMineBulk(was => ({ ...(was.db === db ? was : mineBulkDefault), db, selecting }));
    // Selecting makes the tick the row's only control — no menu stays open under it.
    if (selecting) setMineRowMenu(null);
  }
  // My tasks' unfolded branches (`branchKey()`), lifted for `mineBulk`'s
  // reason, and kept per profile in `sessionStorage` so a webview reload
  // keeps them — the web's `app.open.{spaceId}` (`ListHost.tsx`).
  const openStore = profileId === undefined ? null : `app.open.mine.${profileId}`;
  const storedOpen = (): ReadonlySet<string> => {
    try {
      const parsed: unknown = openStore === null ? [] : JSON.parse(window.sessionStorage.getItem(openStore) ?? '[]');
      return new Set(Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : []);
    } catch {
      return new Set();
    }
  };
  const [mineOpen, setMineOpen] = useState<{ db: Db; keys: ReadonlySet<string> }>(() => ({ db, keys: storedOpen() }));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `storedOpen` reads `openStore`
  const mineOpenNow = useMemo(() => (mineOpen.db === db ? mineOpen.keys : storedOpen()), [mineOpen, db, openStore]);
  function toggleMineBranch(branch: string) {
    setMineOpen(was => {
      const keys = new Set(was.db === db ? was.keys : storedOpen());
      if (!keys.delete(branch)) keys.add(branch);
      try {
        if (openStore !== null) window.sessionStorage.setItem(openStore, JSON.stringify([...keys]));
      } catch { /* storage refused: the branch stays open in memory */ }
      return { db, keys };
    });
  }
  // My tasks' one open row menu, lifted for `mineBulk`'s reason.
  const [mineRowMenu, setMineRowMenu] = useState<RowMenuState | null>(null);
  // Leaving the list — or one space for another — shuts it.
  const listBoard = route.kind === 'board' ? `${route.tenantId}:${route.spaceId}` : null;
  useEffect(() => {
    setMineRowMenu(null);
    // ...and the bulk bar's mode and ticks: another list's rows are not these.
    setMineBulk(was => ({ ...was, selecting: false, picked: new Set(), deleting: false }));
  }, [route.kind, listBoard, db]);
  const onlineNow = useRef(online);
  onlineNow.current = online;
  const committed = useRef(onCommitted);
  committed.current = onCommitted;
  const rowPort = useMemo(() => {
    const words = taskDetailLabels(desktopLocale());
    return createRowPort({
      db, transport: transport ?? null,
      isOnline: () => onlineNow.current,
      onChanged: () => { setLocalRevision(value => value + 1); committed.current?.(); },
      say: (message, tone) => flash(message, tone),
      words: { waitForSync: words.waitForSync, saveFailed: words.saveFailed },
    });
  }, [db, transport]);
  function setMineActing(acting: boolean) {
    setMineBulk(was => ({ ...(was.db === db ? was : mineBulkDefault), db, acting }));
  }
  function setMineDeleting(deleting: boolean) {
    setMineBulk(was => ({ ...(was.db === db ? was : mineBulkDefault), db, deleting }));
  }
  function updateMinePicked(updater: (was: ReadonlySet<string>) => ReadonlySet<string>) {
    setMineBulk(was => {
      const base = was.db === db ? was : mineBulkDefault;
      return { ...base, db, picked: new Set(updater(base.picked)) };
    });
  }
  const retained = retention ?? windowFor(today);
  // ⚠️ NOT THE PANEL: opening a task beside the list must not re-read, and so
  // blank, the list it was opened from. `undefined` drops out of the JSON.
  const listRoute = withPanel(shown, undefined);
  const key = JSON.stringify([listRoute, lens, today, revision, localRevision, retained, region.first, region.clock]);
  // My tasks only: a queued command bumps `revision`/`localRevision`, which
  // changes `key` and would otherwise unmount `Mine` — throwing away a half
  // typed cell, an open picker or scroll (see the `drafts` note above; this
  // is the same unmount, B0a's own case). `mineKey` leaves revision out, so
  // it matches across a write. A toolbar change (workspace, scope, sort…)
  // keeps it too — the web's `preserveState` visit: an open panel stays open
  // over the re-read list. While the fresh read for the CURRENT key is still
  // in flight, keep drawing the last mine data — never one from a route we
  // have since left.
  //
  // A task or a note keeps its last projection too, keyed on the whole route:
  // an open rich editor keeps its caret, focus and undo across a sync (D3 of
  // `dev-docs/2026-09-23-rich-editor-on-every-client.md`).
  const mineKeyNow = route.kind === 'mine' ? JSON.stringify([today, retained])
    // A space page is the same list: kept across a write, per board.
    : route.kind === 'board' ? JSON.stringify([route.tenantId, route.spaceId, today, retained])
    : route.kind === 'task' ? JSON.stringify([route, today, retained])
    // ⚠️ THE SPANNING NOTES SCREEN, KEPT ACROSS A WRITE *AND* ACROSS A ROW
    // PRESS — `noteId` is deliberately OUT of this key, unlike every other
    // kind above. Search, page, sort, pinned-only, every shelf's fold and an
    // open composer all live in `Notes.tsx`'s own state; keying on the whole
    // route (as `task` does, correctly, for itself) remounted that component
    // on every row press and threw all of it away. `selected` can lag one
    // render behind `route.note` while the by-id read for the newly pressed
    // note is in flight — `notesReady` below is what tells the screen so,
    // rather than it reading a stale note as if it were current. `board` IS
    // in the key: the global span and a board-scoped one are different
    // lists, and switching between them is exactly the remount every other
    // kind above gets on a real navigation.
    : route.kind === 'notes' ? JSON.stringify(['notes', route.board, lens, today, retained])
    // Every other screen (Home, boards, search…): the same list, kept across a
    // sync — otherwise each pull remounts it, losing its folds, scroll and dialogs.
    : JSON.stringify([listRoute, lens, today, retained]);
  const lastMineRef = useRef<{ db: Db; mineKey: string; data: LocalProjection } | null>(null);
  // ⚠️ CLEARED THE MOMENT THE ROUTE LEAVES `mine`, not only gated at read
  // time. A row's local id can be renamed under a route we've stepped away
  // from (a create settling while its detail is open) — kept data from
  // before that rename would send `openTask` chasing an id that is gone the
  // moment the reader comes back to the list. Losing the cache on the way
  // out is the cost; "Reading saved tasks…" flashes once, same as any other
  // route change, and never a WRONG list.
  if (lastMineRef.current?.mineKey !== mineKeyNow) lastMineRef.current = null;
  if (loaded?.db === db && loaded.key === key && loaded.data.kind === route.kind && mineKeyNow) {
    lastMineRef.current = { db, mineKey: mineKeyNow, data: loaded.data };
  }
  const current = loaded?.db === db && loaded.key === key ? loaded.data
    : (mineKeyNow && lastMineRef.current?.db === db && lastMineRef.current.mineKey === mineKeyNow
      ? lastMineRef.current.data : null);
  // Whether `current` is the read for THIS EXACT route (including `noteId`)
  // rather than a kept-last one from before a row press settles — the
  // spanning notes screen's own pane reads this to show "loading" instead of
  // either the note just left or a premature "not here any more".
  const [notesParent, setNotesParent] = useState<{ db: Db; key: string; data: LocalProjection } | null>(null);
  const notesParentRoute = route.kind === 'notes' && route.board
    ? route.mine ? { kind: 'mine' as const } : { kind: 'board' as const, ...route.board } : null;
  // ⚠️ NOT THE REVISION — the kept-last rule, as `mineKeyNow`: a sync re-reads
  // the header UNDER the mounted one. Keyed on it, every offline retry tick
  // dropped `boardCurrent` to null and unmounted the whole header for a read.
  const notesParentKey = JSON.stringify([notesParentRoute, lens, today]);
  useEffect(() => {
    if (!notesParentRoute) return;
    let active = true;
    void readLocal(whileLive(db, () => active), notesParentRoute, today, retained, lens, region).then(data => {
      if (active) setNotesParent({ db, key: notesParentKey, data });
    }).catch(() => undefined);
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key carries the route, lens and day
  }, [db, notesParentKey, revision, localRevision]);
  const boardCurrent = current?.kind === 'notes' ? notesParent?.db === db && notesParent.key === notesParentKey ? notesParent.data : null : current;
  const filesBoard = route.kind === 'board' ? route : route.kind === 'notes' ? route.board : current?.kind === 'mine' ? current.filesBoard : null;
  const notesReady = loaded?.db === db && loaded.key === key;
  // The task beside a list — its own projection, read on the side of the
  // list's. ⚠️ THE KEPT-LAST RULE, as `mineKeyNow` for a task page: keyed on
  // the panel and the clock, never the revision, so a sync re-reads it UNDER
  // a mounted editor rather than unmounting it (D3). Another task is another
  // key, and draws nothing of the last one.
  const panelKey = panelRef ? JSON.stringify([panelRef, today, retained]) : null;
  const [panelLoaded, setPanelLoaded] = useState<{ db: Db; key: string; data: TaskProjection } | null>(null);
  useEffect(() => {
    if (!panelRef || panelKey === null) return undefined;
    let active = true;
    void taskProjection(db, panelRef, today, region.clock).then(data => { if (active) setPanelLoaded({ db, key: panelKey, data }); })
      .catch(() => { if (active) setError(t('desktop_task_read_failed')); });
    return () => { active = false; };
    // panelKey carries the ref and the clock; the revisions are what re-read it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, panelKey, revision, localRevision, region.clock]);
  const panelShown = panelLoaded?.db === db && panelLoaded.key === panelKey ? panelLoaded.data : null;
  // ⚠️ THE LAST TASK STAYS ON SCREEN WHILE THE NEXT IS READ — `TaskPanelHost`'s
  // `swapping`/`shownData`: no one-line "Loading" box in its place, so the
  // centred sheet never collapses and re-grows per ↑/↓. Dropped on close, so a
  // first open still draws the notice. It is drawn with ITS OWN draft key and
  // inert (below), so nothing of it is ever written under the new task's id.
  const lastPanelRef = useRef<{ db: Db; ref: TaskRef; data: TaskProjection } | null>(null);
  if (!panelRef) lastPanelRef.current = null;
  else if (panelShown) lastPanelRef.current = { db, ref: panelRef, data: panelShown };
  const keptPanel = !panelShown && lastPanelRef.current?.db === db ? lastPanelRef.current : null;
  const panelSwapping = keptPanel !== null && panelRef !== undefined && !sameTask(keptPanel.ref, panelRef);
  const panelOnScreen = panelShown ?? keptPanel?.data ?? null;
  const panelDraftKey = keptPanel && panelSwapping ? `task:${keptPanel.ref.tenantId}:${keptPanel.ref.clientToken ?? keptPanel.ref.taskId}` : draftKey;
  /** The task on screen, page or panel. */
  const shownTask = current?.kind === 'task' ? current : panelShown;
  /** The note open in the spanning `/notes` screen's pane, if any. */
  const selectedNote = current?.kind === 'notes' ? current.selected : null;
  // While composing or picking (no note selected yet to scope it to): the
  // board the composer's picker chose (`draft.composeBoardKey`,
  // `"<tenantId>:<spaceId>"`), else the anchor — `/` search and wiki-link
  // suggestions read the board the note will land on.
  const composeAt = route.kind === 'notes' && draft?.composeBoardKey ? draft.composeBoardKey.split(':').map(Number) : null;
  const notesAnchor = composeAt ? { tenantId: composeAt[0], spaceId: composeAt[1] } : current?.kind === 'notes' ? current.data.anchor : null;
  // The rich editor's names, board notes and `/` search, and where an in-app
  // link in its prose goes.
  const prose = useDesktopProse(db, shownTask?.data ? { tenantId: shownTask.data.card.tenantId, spaceId: shownTask.data.card.spaceId }
    : selectedNote ? { tenantId: selectedNote.tenantId, spaceId: selectedNote.spaceId, exclude: selectedNote.id }
    : route.kind === 'notes' && notesAnchor ? { tenantId: notesAnchor.tenantId, spaceId: notesAnchor.spaceId }
    : null, revision + localRevision);
  // Ids are global; the tenant comes from the row. Not held here: false, and the link goes to the browser.
  useEffect(() => routeInApp(async (kind, id) => {
    if (kind === 'task') {
      const row = await db.get<{ tenant_id: number }>('select tenant_id from tasks where id = ?', [id]);
      if (row) void openTask({ tenantId: Number(row.tenant_id), taskId: id });
      return !!row;
    }
    const row = await db.get<{ tenant_id: number; space_id: number }>('select tenant_id, space_id from notes where id = ?', [id]);
    if (!row) return false;
    const note = { tenantId: Number(row.tenant_id), spaceId: Number(row.space_id), id };
    // Its own window, so main never leaves what it shows — unless main's pane already shows it.
    const shownHere = route.kind === 'notes' && route.note?.tenantId === note.tenantId && route.note.id === id;
    if (isTauri() && !shownHere) void openNoteWindow(note);
    else openNote(note);
    return true;
  }));
  // A note opened under its local id takes the server's when its create settles: the route follows it, instead of
  // reading a row that no longer has that name and falling back to where the reader came from.
  useEffect(() => onNoteAdopted((tenantId, local, real) => {
    if (local >= 0) return;
    setRoute(r => (r.kind === 'notes' && r.note?.tenantId === tenantId && r.note.id === local ? { ...r, note: { ...r.note, id: real } } : r));
  }), []);
  useEffect(() => {
    let active = true;
    setError(null);
    // Gated: a route left mid-read stops querying, so the next screen's read is not queued behind it.
    void Promise.all([readLocal(whileLive(db, () => active), shown, today, retained, lens, region, revision), depth(db)]).then(([data, pending]) => {
      if (!active) return;
      // ⚠️ A LOCALLY-CREATED NOTE CHANGES ITS ID UNDER THIS ROUTE, and there is
      // no handle left to follow it by: `adoptNoteWithin` renames the row when
      // the create settles, and `notes` has no `client_token` column for
      // `realIdFor()` to resolve the way a task route does. So a reader sitting
      // in a note they wrote on a train gets the "not here any more" panel
      // seconds after the sync that actually SAVED it — the worst possible
      // reading of the one event they were waiting for. Back where they opened
      // it from — the list or the search that named it — where the note now is
      // under the id the server gave it, and the one rule `onBack` and the
      // delete both follow.
      if (route.kind === 'notes' && route.note !== undefined && route.note.id < 0 && data.kind === 'notes' && data.selected === null) {
        setRoute(returnRoute);
        return;
      }
      setLoaded({ db, key, data, pending });
    }).catch(() => {
      if (active) setError(t('desktop_tasks_read_failed'));
    });
    return () => { active = false; };
    // key includes the full route, revision, clock, and retention values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, key]);

  useEffect(() => {
    let active = true;
    void boards(db, 'pinned').then(list => {
      if (!active) return;
      // ⚠️ ONE RAIL IN RANK ORDER ACROSS WORKSPACES, as `forRail()` sends the
      // web's — a reorder trades slots in exactly this list.
      setPins(list.workspaces.flatMap(workspace =>
        workspace.boards.map(board => ({ workspace: workspace.name, board })))
        .sort((a, b) => compareRanks(a.board.pinRank, b.board.pinRank)));
    }).catch(() => { if (active) setPins([]); });
    void storedWorkspaces(db).then(list => {
      if (!active) return;
      setWorkspaces(list);
      // Left the workspace since choosing it — forget, as `RemembersWorkspaceLens` does.
      // ⚠️ THIS db's LIST AGAINST THIS PROFILE'S CHOICE: `active` drops an
      // answer from the database just left, and `chooseLens` is bound to the
      // profile it was rendered for, so it cannot clear the next one's.
      if (list.length > 0 && lens !== null && !list.some(one => one.tenantId === lens)) chooseLens(null);
    }).catch(() => undefined);
    void habitsEnabled(db).then(on => { if (active) setHabitsOn(on); }).catch(() => undefined);
    void railLayoutOf(db).then(found => { if (active) setRailLayout(found); }).catch(() => undefined);
    return () => { active = false; };
    // `profileId` too: a profile switch on the same db re-checks the choice it brings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, profileId, revision, localRevision]);

  // A layout learned from a profile read lands after the pull's revision bump: redraw on its own word.
  useEffect(() => onRailLayoutLearned(learned => {
    if (learned === db) void railLayoutOf(db).then(setRailLayout).catch(() => undefined);
  }), [db]);

  // The stranded route: HabitsController.php:50-51 redirects to `app.mine` once the
  // switch is off; the rail row is already hidden, so only a route left over from
  // before the switch flipped (or a deep link) can still land here.
  useEffect(() => {
    if (!habitsOn && route.kind === 'habits') navigate('mine');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habitsOn, route.kind]);

  async function openTask(task: TaskRef) {
    // From a list, beside it — the web's split panel (2c); another row swaps it.
    const beside = panelsTasks(route);
    if (!beside && route.kind !== 'task') setReturnRoute(route);
    try {
      const row = await db.get<{ client_token: string | null }>('select client_token from tasks where tenant_id = ? and id = ?', [task.tenantId, task.taskId]);
      // ⚠️ THE CALLER'S TOKEN WHEN THE ROW HAS GONE. Quick add's "Open it"
      // names the create's LOCAL id, and a sync that adopted it has renamed
      // the row since — the lookup finds nothing, and without the caller's
      // token the route could never follow it to the server id.
      const ref = { tenantId: task.tenantId, taskId: task.taskId, clientToken: row?.client_token ?? task.clientToken };
      // Centred, on the desktop: its own window, and no drawer here (`chrome/taskWindows.ts`).
      if (beside && route.kind !== 'focus' && detachedCentre()) void openTaskWindow(ref);
      else if (beside) setRoute(was => withPanel(was, ref));
      else setRoute({ kind: 'task', ...ref });
    } catch { setError(t('desktop_task_read_failed')); }
  }

  // A web-store toast's "Open it" (`web/menu/row.ts`'s `madeSaid()`) carries
  // only `/items/{id}/open` — the one shape that href takes anywhere this
  // desktop mounts that module. `id` is the bigint identity key, unique
  // across tenants, so no tenant context is needed to resolve it. Anything
  // else FlashHost asks about stays unresolved and draws no link.
  useEffect(() => {
    setFlashLinkResolver(href => {
      const match = /^\/items\/(\d+)\/open$/.exec(href);
      if (!match) return null;
      const taskId = Number(match[1]);
      return () => {
        void db.get<{ tenant_id: number }>('select tenant_id from tasks where id = ?', [taskId])
          .then(row => { if (row) void openTask({ tenantId: row.tenant_id, taskId }); });
      };
    });
    return () => setFlashLinkResolver(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);

  // A description fork the server kept as a comment (collab P6 review G-1): said here, never the sync tray's.
  useEffect(() => onForkKept(() => { flash(t('description_kept_as_comment'), 'warning'); }), []);

  /** "Open as page": the task route, with the list — panel and all — to come back to. */
  function openPanelAsPage() {
    if (!panelRef) return;
    setReturnRoute(route);
    setRoute({ kind: 'task', ...panelRef });
  }

  /**
   * Open one note in the spanning `/notes` screen — the list's own row, Home's
   * "Recent notes" row, a search hit, the ⋯'s "Open". The route now carries
   * the note's own `tenantId`/`spaceId` too (items 4/5 of the adversarial
   * review): the pane reads it by id, independent of whatever the LIST is
   * currently showing, so a lens, a page, a search or the pinned ceiling
   * narrowing the list can no longer also hide the note this call names.
   *
   * ⚠️ `returnRoute` IS SET WHENEVER THE READER WAS NOT ALREADY LOOKING AT AN
   * OPEN NOTE — the list counts as "not a note" here, the same distinction
   * the old `kind !== 'note'` guard drew between the per-board list and the
   * single-note page this folded together. A press from the list therefore
   * points Back at the list; a press from Home or a search result points Back
   * at THAT screen, never at the list a reader who came from search has never
   * opened.
   *
   * ⚠️ THE LENS FOLLOWS THE NOTE — the web's own `readingPath()` adds
   * `?workspace=` when the remembered lens would otherwise exclude the board
   * a write landed on; there is no URL here, so the rail's lens itself moves:
   * a note opened in another workspace than the one currently narrowed to
   * would otherwise vanish from the list the moment the reader leaves it,
   * with no sign of why.
   */
  function openNote(note: { tenantId: number; spaceId: number; id: number }) {
    if (route.kind !== 'notes' || route.note === undefined) setReturnRoute(route);
    if (lens !== null && lens !== note.tenantId) chooseLens(note.tenantId);
    setRoute(was => ({ kind: 'notes', board: was.kind === 'notes' ? was.board : undefined, mine: was.kind === 'notes' ? was.mine : undefined, note }));
  }

  /** A note picked anywhere: its own window when Settings says "Open notes in a new window", else main's Notes pane. */
  function showNote(note: { tenantId: number; spaceId: number; id: number }) {
    if (isTauri() && notesInWindow()) void openNoteWindow(note);
    else openNote(note);
  }

  /**
   * The reader's note for `day` (daily-note plan D1): opened where it lives, whichever workspace holds it (the device
   * never knows which is the personal one). A day with NO note opens a composer on the DEFAULT workspace's own board
   * (`is_personal_mine`), titled for the day and seeded from that workspace's "Daily" template — and nothing is made
   * until the reader changes something, the web's rule (Notes' composer creates on the first save, with `journal_day`
   * and no shelf). Stepping back a week leaves no seven empty notes.
   *
   * ⚠️ `showNote`, NEVER `openPostIt`: this is the note itself, in the pane or its window as Settings says. The composer
   * is the main window's pane always: a note window has none.
   */
  const journalOpening = useRef(false);
  const [journalRequest, setJournalRequest] = useState<JournalCompose | null>(null);
  // A request is for the Notes screen: left for another before it mounted, it is dropped, not kept for next time.
  useEffect(() => { if (route.kind !== 'notes') setJournalRequest(null); }, [route.kind]);
  async function openJournal(day: string) {
    if (journalOpening.current) return;
    journalOpening.current = true;
    try {
      const held = await db.get<{ tenant_id: number; space_id: number; id: number }>('select tenant_id, space_id, id from notes where journal_day = ? order by id < 0, id limit 1', [day]);
      if (held) { showNote({ tenantId: Number(held.tenant_id), spaceId: Number(held.space_id), id: Number(held.id) }); return; }
      const home = await defaultWorkspaceOf(db);
      const board = home && await db.get<{ id: number }>('select id from spaces where tenant_id = ? and is_personal_mine = 1 order by id limit 1', [home.tenantId]);
      // `openNote`'s own rules: Back returns to where the reader was, and the lens follows the workspace.
      if (route.kind !== 'notes') setReturnRoute(route);
      // No personal board on this device (yet): the Notes screen without a composer, not a failure to flash.
      if (home && board) {
        const names = [(journalStrings[desktopLocale()] ?? journalStrings.en).journal_template_name, 'daily'].map(name => name.trim().toLowerCase());
        const template = (await noteTemplates(db)).filter(one => one.tenantId === home.tenantId && names.includes(one.name.trim().toLowerCase())).sort((a, b) => a.id - b.id)[0];
        if (lens !== null && lens !== home.tenantId) chooseLens(home.tenantId);
        setJournalRequest({ day, body: template?.body ?? '', tenantId: home.tenantId, spaceId: Number(board.id) });
      }
      setRoute(was => ({ kind: 'notes', board: was.kind === 'notes' ? was.board : undefined, mine: was.kind === 'notes' ? was.mine : undefined, note: undefined }));
    } catch {
      flash(t('save_failed'), 'danger');
    } finally {
      journalOpening.current = false;
    }
  }

  /**
   * "Open in focus" — the drawer and the row menus (F of the desktop
   * Focus/Habits/Stats/Activity plan). It lands ready, not running (the web
   * row's own docblock, `web/menu/row.ts:4569`): opening the route names the
   * task, it never starts its timer. ⚠️ UNLIKE `openNote`, THE LENS DOES NOT
   * FOLLOW — `focusScreen()`'s own rule (`packages/core/view/focus.ts:236`):
   * the lens narrows the automatic pick only, never a named task, and a named
   * task stays visible under any lens. Moving it here would narrow the rail
   * to a workspace the reader never asked to see, for a screen that does not
   * even filter by it.
   */
  function openFocus(task: TaskRef) {
    if (route.kind !== 'focus') setReturnRoute(route);
    setRoute({ kind: 'focus', task: { tenantId: task.tenantId, taskId: task.taskId } });
  }

  // ⚠️ A SECOND WRITE WAITS ITS TURN, IT IS NOT REFUSED: `actions.execute`
  // already runs admissions one after another, and My tasks' cells can
  // commit two edits faster than SQLite admits one. Only `reschedule` (its
  // own writer, outside that chain) still holds `command` off.
  const admitting = useRef(0);
  /** {@link quietCommand} with its refusal said — every screen's write but a drag's or a calendar composer's. */
  async function command(command: DesktopCommand): Promise<boolean> {
    const refused = await quietCommand(command);
    if (refused !== null) flash(refused, 'danger');
    return refused === null;
  }

  /**
   * Admit one write and say nothing: `null` when it is held, else the
   * refusal's own words. For a web engine or composer that raises its own one
   * toast from them (`WriteResult.error`), as it does on the web.
   */
  async function quietCommand(command: DesktopCommand, opts?: {
    /** Read the instant admission answers — {@link createNoteQuiet}'s own way to learn the minted id without widening this function's return type for every other caller. */
    onAdmitted?(mintedLocalId: number | null, clientToken: string | null): void;
  }): Promise<string | null> {
    // A second write while `reschedule` holds admission, or a locked device
    // — the same single refusal toast as any other admission failure below,
    // so every caller of `command()` sees exactly one toast per `false`.
    if (admissionBusy.current || locked.current) return t('desktop_change_save_failed');
    // `TaskSpacePins::LIMIT`, said now: queued, a 13th pin only comes back
    // refused from the next sync, as a line in the sync review.
    if (command.type === 'space.pin' && command.pinned && pins.length >= RAIL_LIMIT
      && !pins.some(one => one.board.spaceId === command.spaceId)) return t('desktop_rail_full', { count: RAIL_LIMIT });
    if (command.type === 'task.complete') keptDone.current.keys = [...keptDone.current.keys, `${command.tenantId}:${command.taskId}`];
    admitting.current += 1;
    setWriting(true);
    try {
      const admitted = await actions.execute(command);
      // ⚠️ NOT `admitted.mintedLocalId` FOR A NOTE — `queue.ts`'s `append()`
      // only sets that field for `task.create` (`mints = write.type ===
      // 'task.create'`); a note's own local id is the SAME `-seq` scheme
      // (`apply.ts`'s `note.create` case says so explicitly) but never
      // reaches `Appended`. Derived here instead of widening `Appended`
      // itself, which every OTHER command type's admission also returns.
      // A block's local id is the same `-seq` (`apply.ts`'s `block.create`) — Plan's drop Undo deletes it by it.
      const mintedRowId = command.type === 'note.create' || command.type === 'block.create' ? -admitted.seq : null;
      opts?.onAdmitted?.(mintedRowId ?? admitted.mintedLocalId, admitted.clientToken);
      // A list's own write beside the panel (a Mine cell, a row menu) is
      // about ANOTHER task, and clears nothing of this one's draft.
      const forDrafted = !('taskId' in command) || shownTask?.data?.card.id === command.taskId;
      if (draftKey && forDrafted && (command.type === 'task.update' || command.type === 'task.schedule'
        || command.type === 'note.update' || command.type === 'note.create' || command.type === 'comment.create'
        || command.type === 'comment.update' || command.type === 'comment.delete')) {
        setDrafts(previous => {
          if (previous.db !== db) return previous;
          const remaining = admittedDraft({ ...previous.rows[draftKey] }, command);
          return { db, rows: { ...previous.rows, [draftKey]: remaining } };
        });
      }
      setLocalRevision(value => value + 1);
      // Only the page's OWN task: a delete from a task window, or a sub-task's, leaves the page standing.
      if (command.type === 'task.delete' && route.kind === 'task' && command.tenantId === route.tenantId
        && current?.kind === 'task' && current.data?.card.id === command.taskId) {
        // Back to the list, without a panel still naming the task just binned.
        const back = returnRoute;
        setRoute(panelsTasks(back) && back.panel && sameTask(back.panel, route) ? withPanel(back, undefined) : back);
      } else if (command.type === 'task.delete' && panelRef && panelShown?.data
        && command.tenantId === panelShown.data.card.tenantId && command.taskId === panelShown.data.card.id) {
        setRoute(was => (panelsTasks(was) && was.panel && sameTask(was.panel, panelRef) ? withPanel(was, undefined) : was));
      }
      onCommitted?.();
      return null;
    } catch (error) {
      // A refusal in the reader's words is the toast; anything else is the device's.
      // The twelve-pin limit is said in its own words, not as a failed save.
      return error instanceof Refused ? error.message : error instanceof PinLimitReached ? t('pin_limit_reached', { count: PIN_LIMIT }) : t('desktop_change_save_failed');
    }
    finally { admitting.current -= 1; if (admitting.current === 0) setWriting(false); }
  }
  /**
   * Today's priority and the week's intentions are the person's, queued under the default workspace whatever the sender
   * names: `admit()` still wants a STORED workspace, and a screen need not know which is the default (`onBlock`'s own rule).
   * `null` when held, else the refusal's words; `save_failed` before any workspace is stored.
   */
  async function dayFocusCommand(write: DayFocusWrite): Promise<string | null> {
    const home = await defaultWorkspaceOf(db);
    return home ? quietCommand({ ...write, tenantId: home.tenantId }) : t('save_failed');
  }
  /**
   * The Notes compose pane's own autosave (`Notes.tsx`'s `composeSave`):
   * `note.create`, its refusal flashed as {@link command} flashes one, and
   * the minted id handed back rather than navigated to, so the pane the
   * reader is still typing in never unmounts under them. Every save after
   * this one goes through the ordinary `onCommand` as a `note.update`
   * against that id, same as any other note.
   */
  async function createNoteQuiet(command: Extract<DesktopCommand, { type: 'note.create' }>): Promise<{ ok: boolean; id: number | null }> {
    let id: number | null = null;
    const refused = await quietCommand(command, { onAdmitted: minted => { id = minted; } });
    if (refused !== null) flash(refused, 'danger');
    return { ok: refused === null, id };
  }
  /** The board removal the server asked about: send it again knowingly, or drop it — the phone's Inbox answers. */
  async function answerUnlink(deadId: number, remove: boolean) {
    try {
      if (remove) await removeAnyway(db, deadId);
      else await leaveIt(db, deadId);
      setLocalRevision(value => value + 1);
      if (remove) onCommitted?.();
    } catch {
      flash(t('desktop_change_save_failed'), 'danger');
    }
  }
  /** The rail's drag: queued, drawn at once (`space.reorder_pins`). The queue's lane is any named pin's workspace. */
  async function reorderRail(spaceIds: number[]): Promise<boolean> {
    const tenantId = pins.find(one => spaceIds.includes(one.board.spaceId))?.board.tenantId;
    if (tenantId === undefined || locked.current) return false;
    try {
      await reorderPins(db, tenantId, spaceIds);
      setLocalRevision(value => value + 1);
      onCommitted?.();
      return true;
    } catch {
      flash(t('desktop_change_save_failed'), 'danger');
      return false;
    }
  }

  async function reschedule(day: string) {
    if (admissionBusy.current || admitting.current > 0 || locked.current || current?.kind !== 'home') return;
    admissionBusy.current = true;
    setWriting(true);
    try {
      // `HomeScreen::shift()`'s backlog — every overdue task of the reader's,
      // blocked ones included — moved by the same `shiftPlan()` it previewed.
      await rescheduleLate(db, current.data.overdueDates, day);
      setLocalRevision(value => value + 1);
      onCommitted?.();
    } catch {
      flash(t('desktop_change_save_failed'), 'danger');
    }
    finally { admissionBusy.current = false; setWriting(false); }
  }

  /**
   * Pick a file and upload it. Deliberately outside `admissionBusy`/`writing`
   * — this is a multipart request, not a queue admission, and the attach
   * button's own busy state (`DesktopTaskPanel`'s `attaching`) is what disables it
   * while this awaits, the same separation `reschedule` keeps from `command`.
   */
  async function attachFile(taskId: number): Promise<boolean> {
    const tenantId = shownTask?.data?.card.tenantId;
    if (!attachments || tenantId === undefined) return false;
    const picked = await pickAttachmentFile().catch(() => null);
    if (!picked) return false;
    try {
      await attachments.upload(tenantId, taskId, picked);
      // No local row to show: `attachments` is a whole-set sync table with no
      // `updated_at` (`wire/types.ts`), so the reader sees it once the pull
      // this triggers lands — `onCommitted` is the same nudge `command` gives.
      onCommitted?.();
      return true;
    } catch (error) {
      flash(error instanceof AttachmentError ? error.message : t('desktop_attachment_failed'), 'danger');
      return false;
    }
  }

  /**
   * The whole-drawer drop zone's own upload — `AttachmentUploader.tsx`'s
   * `uploadAll()`, ported rather than imported (that component's `upload()`
   * is a session-cookie fetch this device has no cookie for; this runs every
   * file through the same `attachments.upload()` port `attachFile` and the
   * native picker already do, `nativeUploader`'s multipart body and all).
   *
   * ⚠️ ONE FLASH IN TOTAL, matching the web's own rule: every failure is
   * collected as `"name: message"`, and only once every file has been tried
   * (or the run stopped early) does a single flash speak for the whole
   * batch — the whole failure when everything failed, `upload_partial` plus
   * the FIRST failure otherwise. A failure on file 2 of 5 does not abandon
   * 3-5 — the reader dropped them together and expects what fits to land.
   *
   * ⚠️ STOPS EARLY ON A RETRYABLE FAILURE — offline, or a task this device
   * has not synced yet (`uploadAttachment()`'s own two `retryable: true`
   * throws) — because every remaining file would fail the identical way;
   * trying them anyway would only turn one true sentence into a wall of
   * identical ones.
   */
  const dropFiles = useCallback(async (taskId: number, files: File[]): Promise<void> => {
    const tenantId = shownTask?.data?.card.tenantId;
    if (!attachments || tenantId === undefined || files.length === 0) return;

    const total = files.length;
    const failures: string[] = [];
    let landed = 0;

    for (const file of files) {
      try {
        const picked = await filePickable(file);
        await attachments.upload(tenantId, taskId, picked);
        landed += 1;
      } catch (error) {
        const retryable = error instanceof AttachmentError && error.retryable;
        failures.push(`${file.name}: ${error instanceof AttachmentError ? error.message : t('desktop_attachment_failed')}`);
        if (retryable) break;
      }
    }

    if (landed > 0) onCommitted?.();
    // `TaskSurface.tsx`'s own `onUploaded` flash, same key, plural on the count.
    if (failures.length === 0) { flash(plural(t('attachment_added'), landed), 'success'); return; }
    // `landed === 0`, not `failures.length === total`: an early stop tries
    // fewer files than `total`, so a fully-failed batch and a batch that
    // stopped early both read as "every file failed" — never "partial" with
    // nothing to its credit.
    if (landed === 0) { flash(failures[0], 'danger'); return; }
    flash(`${t('upload_partial', { failed: total - landed, total })} ${failures[0]}`, 'danger');
  }, [attachments, shownTask, onCommitted]);

  /** The rich description's paperclip: `attachFile` after the editor's own pick. */
  async function uploadFile(taskId: number, file: Pickable): Promise<{ id: number; name: string }> {
    // Offline or unsynced (a negative id), core's own sentence says so, as the phone's does.
    const tenantId = shownTask?.data?.card.tenantId;
    if (!attachments || tenantId === undefined) throw new AttachmentError(richWords().saveFailed);
    const row = await attachments.upload(tenantId, taskId, file);
    onCommitted?.();
    return { id: row.id, name: row.original_name ?? file.name };
  }

  async function openAttachmentFile(tenantId: number, attachment: { id: number; name: string }, openLabels: OpenLabels) {
    if (!attachments) return;
    try {
      await attachments.open(tenantId, attachment, openLabels);
    } catch (error) {
      flash(error instanceof AttachmentError ? error.message : openLabels.failed, 'danger');
    }
  }

  // The in-page preview's own bytes — null on any failure, flashed exactly
  // like `openAttachmentFile`'s own catch, so a row's own press never fails
  // silently.
  async function previewAttachmentFile(tenantId: number, attachment: { id: number; name: string }, openLabels: OpenLabels): Promise<Blob | null> {
    if (!attachments?.previewBlob) return null;
    try {
      return await attachments.previewBlob(tenantId, attachment, openLabels);
    } catch (error) {
      flash(error instanceof AttachmentError ? error.message : openLabels.failed, 'danger');
      return null;
    }
  }

  /**
   * An image attachment's own bytes for its list tile thumbnail — the same
   * bearer-authorised seam Preview uses (`attachments.previewBlob`), but
   * silent: a failed or offline load answers null and the tile keeps its
   * icon (`AttachmentList`'s own fallback), never a flash — this runs once
   * per image tile the drawer draws, not on a reader's own press. Offline it
   * is not handed down at all: the drawer claims a tile once, win or lose, so
   * an offline miss would keep it on its icon after the connection is back —
   * the prop arriving again re-runs the drawer's effect.
   */
  async function loadAttachmentThumbnail(tenantId: number, attachment: { id: number; name: string }): Promise<Blob | null> {
    if (!attachments?.previewBlob) return null;
    try {
      return await attachments.previewBlob(tenantId, attachment, { unpaired: '', refused: '', gone: '', failed: '' });
    } catch {
      return null;
    }
  }

  /** A previewed PDF's own bytes, cached to disk — null on any failure, so the caller falls back to a `blob:` URL rather than showing nothing. */
  async function cachePdfAsset(attachmentId: number, name: string, blob: Blob): Promise<string | null> {
    if (!attachments?.cachePreviewAsset) return null;
    try {
      return await attachments.cachePreviewAsset(attachmentId, name, blob);
    } catch {
      return null;
    }
  }

  // Home's note press opens a post-it (N1 of the post-its plan); restore waits for the first projection.
  // The note the Notes pane is writing — open, or minted by its composer (M4).
  const [notesEditing, setNotesEditing] = useState<{ tenantId: number; id: number } | null>(null);
  const openPostIt = usePostIts({ db, profileId, projected: loaded?.db === db, syncedAt, locked: mutationsLocked, editing: notesEditing?.id ?? null, command: quietCommand, openNote: showNote, transport: online ? transport ?? null : null });

  const gestures = {
    onCommand: mutationsLocked ? undefined : (value: DesktopCommand) => command(value),
    onQuietCommand: mutationsLocked ? undefined : (value: DesktopCommand, opts?: Parameters<typeof quietCommand>[1]) => quietCommand(value, opts),
    busy: writing,
  };

  /**
   * The window's missing history — only while the read on screen IS the
   * window on screen: a kept-last read from the window just left must not
   * hydrate that one instead.
   */
  const shownCalendar = (current?.kind === 'mine' || current?.kind === 'board') && current.calendar
    && current.calendar.window.mode === calendarWindow.mode && current.calendar.window.anchor === calendarWindow.anchor
    && current.calendar.window.span === calendarWindow.span
    ? current.calendar : undefined;
  /** The window's missing history, asked for on the reader's press — the calendar's "Load history". */
  async function hydrate() {
    const calendar = shownCalendar;
    if (!online || !history || hydrationBusy.current || !calendar) return;
    hydrationBusy.current = true;
    setHydrating(true);
    setError(null);
    try {
      await history.hydrate(calendar.missing.map(tenantId => ({ tenantId, ...calendar.range })));
      setLocalRevision(value => value + 1);
    } catch {
      setError(t('desktop_history_load_failed'));
    } finally {
      hydrationBusy.current = false;
      setHydrating(false);
    }
  }

  /**
   * Workspace settings (A4), a route since S0 — on the lens's workspace when
   * it names one, as the web's `?workspace=`. `ask` overrides that with a
   * tenant to keep instead — the account card's own row inside the section
   * (L5), which must not jump the reader off the workspace they are already
   * editing.
   */
  function openWorkspace(tab?: WorkspaceTab, ask?: number) {
    const place = workspacePlace(profileId ?? 'default', workspaces, ask ?? lens);
    setSettings(null);
    if (route.kind !== 'workspace') setSectionBack(route);
    setRoute({ kind: 'workspace', tenantId: place.tenantId, tab: tab ?? place.tab });
  }
  const placeWorkspace = (tenantId: number, tab: WorkspaceTab) => setRoute({ kind: 'workspace', tenantId, tab });

  /**
   * M3 — the workspace route trusts `route.tenantId`: opened by a stale
   * ⌘[/⌘] trail entry, a language remount's kept place, or a workspace the
   * reader has since left, it named a tenant `workspaces` no longer carries.
   * Once the real list has loaded, a route naming one that is not in it is
   * replaced with wherever Workspace settings would open fresh, rather than
   * left to draw a section (and its General read) for a tenant that is gone.
   */
  useEffect(() => {
    if (route.kind !== 'workspace' || workspaces.length === 0) return;
    if (workspaces.some(one => one.tenantId === route.tenantId)) return;
    setRoute({ kind: 'workspace', ...workspacePlace(profileId ?? 'default', workspaces, lens) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, workspaces]);

  function navigate(key: DesktopNavKey) {
    setSettings(null);
    switch (key) {
      case 'home': setRoute({ kind: 'home' }); break;
      // Sort, group and filters survive the nav press through `lastMineToolbar`;
      // scope resets to all, while the rail keeps its workspace lens.
      case 'mine': setRoute(was => (was.kind === 'mine' ? { ...was, scope: undefined, cal: undefined } : { kind: 'mine', ...lastMineToolbar.current })); break;
      case 'boards': setRoute({ kind: 'boards' }); break;
      case 'notes': setRoute({ kind: 'notes' }); break;
      case 'plan': setRoute({ kind: 'plan' }); break;
      case 'focus': setRoute({ kind: 'focus' }); break;
      case 'habits': setRoute({ kind: 'habits' }); break;
      case 'trash': setRoute({ kind: 'trash' }); break;
      case 'search':
        if (route.kind !== 'search') setRoute({ kind: 'search', query: '', find: 'tasks' });
        break;
      case 'appearance': setSettings('account-appearance'); break;
    }
  }

  // The board the reader is looking at — quick add lands a capture there,
  // the same rule `pageBoard()` states on every other host.
  const quickAddPageBoard = route.kind === 'board' ? { spaceId: route.spaceId } : null;
  const quickAdd: DesktopQuickAddContext = {
    db,
    execute: (value) => actions.execute(value),
    openTask: (ref) => { void openTask({ tenantId: ref.tenantId, taskId: ref.id, clientToken: ref.clientToken }); },
    onChanged: bumpAndSync,
    pageBoard: quickAddPageBoard,
    attach: attachments ? (tenantId, taskId, file) => attachments.upload(tenantId, taskId, file) : undefined,
    revision,
    syncedAt,
    locked: mutationsLocked,
    // S3a: the clipboard shortcut's pasted-URL title. A non-200, a network
    // failure, or no transport at all (signed out) all answer `null` — the
    // bare URL the box already shows is exactly the right fallback for every
    // one of those.
    linkTitle: transport
      ? async (url) => {
        try {
          const answer = await transport({
            method: 'POST',
            path: '/api/v1/links/title',
            headers: { Accept: 'application/json' },
            body: { url },
          });
          const body = answer.body as { title?: unknown; url?: unknown } | null;
          return answer.status === 200 && typeof body?.title === 'string' && typeof body.url === 'string'
            ? { title: body.title, url: body.url }
            : null;
        } catch {
          return null;
        }
      }
      : undefined,
  };

  // The quick-search modal's own local port — same db, and the page it
  // advances to is this same route's `search` kind (S1/S2's "one route
  // state").
  const search: SearchSlotSource = {
    db,
    today,
    revision: revision + localRevision,
    onOpenTask: (task) => { void openTask(task); },
    onOpenNote: (note) => showNote(note),
    onOpenSpace: space => setRoute({ kind: 'board', ...space }),
    onAdvanced: (state) => setRoute({ kind: 'search', ...state }),
    // The palette's "Go to" and "Do" rows — the same moves the rail, the menu bar and Home's links make.
    go: {
      home: () => navigate('home'),
      mine: () => navigate('mine'),
      plan: () => navigate('plan'),
      held: () => { setSettings(null); setMineView('mine', () => 'list'); setRoute({ kind: 'mine', ...lastMineToolbar.current, narrow: { held: true } }); },
      settings: () => setSettings(was => was ?? 'account-appearance'),
      ...(isTauri() ? { 'new-note': () => { void emit('menu://new-note'); } } : {}),
      ...(onLook ? { theme: () => {
        const dark = look?.theme === 'dark' || (look?.theme !== 'light' && window.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
        onLook({ theme: dark ? 'light' : 'dark' });
      } } : {}),
    },
  };

  const visitedTenant = current?.kind === 'board' ? current.space.tenantId : null;
  const visitedId = current?.kind === 'board' ? current.space.spaceId : null;
  useEffect(() => { if (visitedTenant !== null && visitedId !== null) void rememberSpaceVisit(db, visitedTenant, visitedId).then(() => committed.current?.()).catch(() => undefined); }, [db, visitedTenant, visitedId]);
  const boardName = current?.kind === 'board' ? current.space.name : undefined;
  // The task page's own masthead — the web's `Task.tsx` names the board up
  // here, never the task (its own name is the field in the panel below), and
  // draws no back control: the board link is the one route off the page
  // (`app-chrome.css`'s own comment on `.app-bar-title-link`).
  const taskSpace = current?.kind === 'task' ? current.data?.card ?? null : null;
  const taskTitle = taskSpace === null || taskSpace.spaceName === null
    ? <span>{t('no_space')}</span>
    : <a className="app-bar-title-link" href="#" onClick={event => {
      event.preventDefault();
      setRoute({ kind: 'board', tenantId: taskSpace.tenantId, spaceId: taskSpace.spaceId });
    }}>
      <i className="fas fa-table-columns" aria-hidden="true" />
      <span>{taskSpace.spaceName}</span>
    </a>;
  /** A queued preference is on the queue as soon as it answers anything but 'failed': drain it and re-read the rows. */
  const syncedPreferences = async (edits: ProfilePreferenceEdits) => {
    const ended = await onPreferences!(edits);
    if (ended !== 'failed') bumpAndSync();
    return ended;
  };
  /**
   * "Customise sidebar" → Save. Queued like a language change (so it works offline) and drawn at once: the
   * mark is written first, and `bumpAndSync()` after it, so the re-read finds it. Rejects when the write was
   * refused, which keeps the dialog open with the reader's arrangement still in it.
   */
  const saveRailLayout = async (layout: RailLayout | null) => {
    const ended = await onPreferences!({ railLayout: layout });
    if (ended === 'failed') {
      flash(t('settings_save_failed'), 'danger');
      throw new Error('The sidebar layout was not saved.');
    }
    await rememberRailLayout(db, layout);
    bumpAndSync();
  };
  const chrome = buildChrome({
    labels,
    brandWide,
    accountLabel,
    route,
    title: route.kind === 'task' ? taskTitle : titleFor(route, labels, boardName),
    pins: useSpaceIconImages(db, pins, attachments?.workspaceImage),
    workspaces: useWorkspaceImages(db, workspaces, attachments?.workspaceImage),
    // Not `online` alone: the coordinator's `state` starts as its own
    // optimistic `idle` placeholder (`online` reads true) until its first
    // async connectivity check actually lands, and that placeholder is still
    // the value on THIS render (App.tsx's `useState(session.coordinator.state)`
    // initialiser) — firing on it would ask the network before a cold,
    // offline launch has been told it is offline (`runtime.test.tsx`'s own
    // "reopens … offline" case asserts zero fetches). `syncing || syncedAt`
    // is true only once a real check has actually happened.
    photo: useProfilePhoto(online && (syncing || syncedAt !== null) ? attachments?.profilePhoto : undefined),
    lens,
    onLens: chooseLens,
    onNavigate: navigate,
    onOpenBoard: (tenantId, spaceId) => { setSettings(null); setRoute({ kind: 'board', tenantId, spaceId }); },
    onReorderPins: mutationsLocked ? undefined : reorderRail,
    onSignOut: () => onSignOut?.(),
    onHome: () => navigate('home'),
    // A pane that cannot draw here (no look, no transport) leaves its row to the browser, as before A1.
    onAppearance: look && onLook ? () => setSettings('account-appearance') : undefined,
    onProfile: settingsWire ? () => setSettings('account-profile') : undefined,
    theme: look?.theme,
    onTheme: onLook ? theme => onLook({ theme }) : undefined,
    onOpenStats: () => { setSettings(null); setRoute({ kind: 'stats' }); },
    onWorkspace: settingsWire && workspaces.length > 0
      ? () => openWorkspace(undefined, route.kind === 'workspace' ? route.tenantId : undefined) : undefined,
    habitsEnabled: habitsOn,
    railLayout,
    onRailLayout: onPreferences && !mutationsLocked ? saveRailLayout : undefined,
    locales, mutationsLocked,
    onLanguage: onLanguage ? tag => {
      void onLanguage(tag).then(ended => {
        if (ended === 'busy') flash(t('desktop_language_busy'), 'danger');
        else if (ended === 'failed') flash(t('settings_save_failed'), 'danger');
        if (ended !== 'failed') bumpAndSync();
      });
    } : undefined,
  });

  // "Showing :name only." — the web's note on the three pages the lens narrows.
  const lensWords = surfaceLabels(desktopLocale()).lens;
  const lensNote = chrome.lens?.narrowed ? <LensNote text={lensWords.narrowed(chrome.lens.said)} clearLabel={lensWords.clear}
    icon={<i className="fas fa-building" aria-hidden="true" />} clearIcon={<i className="fas fa-xmark" aria-hidden="true" />}
    onClear={() => chooseLens(null)} /> : null;

  const taskWords = taskDetailLabels(desktopLocale());
  const { t: drawerT } = drawerWords(desktopLocale());
  // What the drawer needs beyond the web's props — page and panel alike.
  // The phone's D10: what an online verb made reaches this device by the pull
  // alone, so it opens now if it is here, else once a pull has brought it —
  // the next finished pull, and one more if that missed it; then it gives up
  // quietly. ⚠️ AND NOT AFTER THE READER HAS MOVED ON: any route change drops
  // the wait (the phone's sheet closing takes its `follow` with it), so a late
  // sync never yanks somebody off what they went to. The openers are read
  // through `opens` at open time, never the render that set the wait.
  const opens = useRef({ openTask, showNote, setRoute });
  opens.current = { openTask, showNote, setRoute };
  const madeWait = useRef<{ open(): Promise<boolean>; tries: number } | null>(null);
  const tryMade = (wait: { open(): Promise<boolean>; tries: number }, spend: boolean) => {
    void wait.open().then(done => { if (madeWait.current === wait && (done || (spend && (wait.tries -= 1) <= 0))) madeWait.current = null; });
  };
  useEffect(() => { madeWait.current = null; }, [route]);
  useEffect(() => { if (madeWait.current) tryMade(madeWait.current, true); }, [syncedAt]);
  const onMade = ({ kind, tenantId, id }: MadeRef) => {
    const wait = { tries: 2, open: async () => {
      if (kind === 'note') {
        const note = await db.get<{ space_id: number }>('select space_id from notes where tenant_id = ? and id = ?', [tenantId, id]);
        if (note) opens.current.showNote({ tenantId, spaceId: note.space_id, id });
        return note !== undefined && note !== null;
      }
      const held = await db.get(`select 1 as n from ${kind === 'task' ? 'tasks' : 'spaces'} where tenant_id = ? and id = ?`, [tenantId, id]);
      if (!held) return false;
      if (kind === 'task') void opens.current.openTask({ tenantId, taskId: id });
      else opens.current.setRoute({ kind: 'board', tenantId, spaceId: id });
      return true;
    } };
    madeWait.current = wait;
    tryMade(wait, false);
  };
  // The return route as it is NOW — a transfer's answer may land after the reader moved.
  const returnNow = useRef(returnRoute);
  returnNow.current = returnRoute;
  const hostExtras = {
    online, syncing, onOpenMine: () => navigate('mine'), onUnlinkAnswer: mutationsLocked ? undefined : answerUnlink,
    rowPort, onMade, openLive,
    // The description's live room (collab plan P6): asked of the same transport the Notes pane's is, after this device's outbox.
    transport: settingsWire, db,
    takeFresh: (fresh: FreshTask) => writeFreshTask(db, fresh).then(took => { if (took) setLocalRevision(value => value + 1); return took; }),
    // Only while the screen still names THAT task: an answer landing after the reader opened another closes nothing.
    onLeave: (task: TaskRef) => setRoute(was => (panelsTasks(was) && was.panel && sameTask(was.panel, task) ? withPanel(was, undefined)
      : was.kind === 'task' && sameTask(was, task) ? returnNow.current : was)),
  };
  // Centred's own windows (`chrome/taskWindows.ts`): answered from this screen, as its drawer is.
  // One socket for the app: main's panels and every task window's bridge (`chrome/taskWindows.ts`) watch through it.
  useEffect(() => { configureLive(transport ?? null); return () => configureLive(null); }, [transport]);
  // Offline, nothing asks: the cached engine stands and the offline screens stay off the wire.
  useEffect(() => { setEditorTransport(online ? transport ?? null : null); return () => setEditorTransport(null); }, [transport, online]);
  useTaskWindows({
    db, today, clock: region.clock, online, syncing, locked: mutationsLocked, revision: revision + localRevision, transport, attachments,
    command: quietCommand, changed: bumpAndSync, openTask, openFocus, openNote: showNote, openPostIt, openMine: () => navigate('mine'), onMade, answerUnlink,
    openSpace: (tenantId, spaceId) => setRoute({ kind: 'board', tenantId, spaceId }),
    place: (task, where) => {
      if (where !== 'page') { void openTask(task); return; }
      if (route.kind !== 'task') setReturnRoute(route);
      setRoute({ kind: 'task', ...task });
    },
    draft: task => (drafts.db === db ? drafts.rows[`task:${task.tenantId}:${task.clientToken ?? task.taskId}`] : undefined),
    keepDraft: (task, kept) => {
      const key = `task:${task.tenantId}:${task.clientToken ?? task.taskId}`;
      keepDraftNow(db, key, kept);
      setDrafts(was => ({ db, rows: { ...(was.db === db ? was.rows : {}), [key]: kept } }));
    },
  });
  // A note link's own windows (`chrome/noteWindows.ts`).
  useNoteWindows({
    db, online, locked: mutationsLocked, revision: revision + localRevision, pulled: revision, transport: settingsWire,
    editing: notesEditing, command: quietCommand, openTask: task => { void openTask(task); }, openPostIt,
    uploadToNote: attachments?.uploadToNote,
  });
  // Spotlight (`chrome/spotlight.ts`): fed from the one revision a sync and a local write both bump.
  useSpotlight(db, profileId ?? 'default', revision + localRevision);
  // `piju://note|task/{tenant}/{id}` and Spotlight results (`chrome/itemLinks.ts`): main comes
  // forward and the item opens where a pick opens it — or a flash when this profile does not hold it.
  useEffect(() => {
    if (!isTauri()) return;
    const openLink = async ({ kind, tenantId, id }: ItemLink) => {
      const main = getCurrentWindow();
      void main.unminimize().then(() => main.show()).then(() => main.setFocus()).catch(() => undefined);
      try {
        if (kind === 'note') {
          const note = await db.get<{ space_id: number }>('select space_id from notes where tenant_id = ? and id = ?', [tenantId, id]);
          if (note) { opens.current.showNote({ tenantId, spaceId: note.space_id, id }); return; }
        } else if (await db.get('select 1 as n from tasks where tenant_id = ? and id = ?', [tenantId, id])) {
          void opens.current.openTask({ tenantId, taskId: id });
          return;
        }
      } catch { /* the flash below says it */ }
      flash(t('desktop_link_missing'), 'warning');
    };
    let live = true;
    let stop: (() => void) | null = null;
    void listenItemLinks(link => { void openLink(link); }).then(unlisten => { if (live) stop = unlisten; else unlisten(); }).catch(() => undefined);
    return () => { live = false; stop?.(); };
  }, [db]);
  // ⚠️ THE OPEN ROW WEARS THE WEB'S `is-open` — `web/cursor/row.ts`'s `paint()`
  // (`[data-task-row][data-task-id]`, and the tenant where a row names one).
  // After every render, so a re-read list is re-marked.
  // ponytail: a row re-rendered on its own (without this screen) can lose the class until the next render.
  useEffect(() => {
    document.querySelectorAll('[data-task-row][data-task-id]').forEach(row => {
      const tenant = row.getAttribute('data-tenant-id');
      row.classList.toggle('is-open', panelRef !== undefined && row.getAttribute('data-task-id') === String(panelRef.taskId)
        && (tenant === null || tenant === String(panelRef.tenantId)));
    });
  });
  // ↑/↓ walk the rows and the panel follows — the web's `cursor/row.ts`.
  useRowCursor(db, panelRef, openTask);
  const closePanel = () => setRoute(was => withPanel(was, undefined));
  const aside = panelRef
    ? <DrawerFrame initialPlace={route.kind === 'focus' && detachedCentre() ? 'side' : undefined} task={String(panelRef.taskId)} title={panelOnScreen?.data?.card.title ?? taskWords.loading}
      words={{ close: taskWords.close, openAsPage: drawerT('place_page'), resize: drawerT('drawer_resize'),
        placeWhere: drawerT('place_where'), placeSplit: drawerT('place_split'), placeSide: drawerT('place_side'), placeCentre: drawerT('place_window') }}
      onClose={closePanel} onFullScreen={openPanelAsPage} swapping={panelSwapping}
      onPlace={() => { if (detachedCentre()) { closePanel(); void openTaskWindow(panelRef); } }}>
      {panelOnScreen
        // `.tasks-shell--panel` is what `task-panel.css`'s swap rule dims; `inert` keeps a press off the task just left.
        ? <div className="tasks-shell--panel" inert={panelSwapping}><DesktopTaskPanel inPanel locale={desktopLocale()} today={today} attachments={panelOnScreen.attachments} deletion={panelOnScreen.deletion} data={panelOnScreen.data}
          panel={panelOnScreen.panel} choices={panelOnScreen.choices} labels={labels} {...gestures} draft={drafts.db === db && panelDraftKey ? drafts.rows[panelDraftKey] : undefined}
          onDraftChange={patch => changeDraft(patch, panelDraftKey)} onOpenTask={openTask} onOpenFocus={openFocus}
          onOpenSpace={panelOnScreen.data ? spaceId => setRoute({ kind: 'board', tenantId: panelOnScreen.data!.card.tenantId, spaceId }) : undefined}
          onAttachFile={attachments ? attachFile : undefined} onDropFiles={attachments ? dropFiles : undefined} onOpenAttachment={attachments ? openAttachmentFile : undefined}
          onPreviewAttachment={attachments?.previewBlob ? previewAttachmentFile : undefined} onCachePreviewAsset={attachments?.cachePreviewAsset ? cachePdfAsset : undefined} prose={prose}
          onLoadAttachmentThumbnail={online && attachments?.previewBlob ? loadAttachmentThumbnail : undefined}
          onLoadPersonPhoto={attachments?.workspaceImage}
          onUploadFile={attachments ? uploadFile : undefined} {...hostExtras} /></div>
        : <div className="piju-task-panel-loading" role="status">{taskWords.loading}</div>}
    </DrawerFrame>
    : null;

  // ⌘[ / ⌘] walk the places this window has been: a new place is pushed, a
  // change within one (a filter, the drawer, the query) replaces its entry.
  const trail = useRef<{ stack: WorkRoute[]; at: number }>({ stack: [], at: -1 });
  useEffect(() => {
    const here = route;
    const was = trail.current;
    if (was.at >= 0 && placeKey(was.stack[was.at]) === placeKey(here)) was.stack[was.at] = here;
    else {
      // ponytail: the last 100 places; older ones fall off the back.
      const stack = [...was.stack.slice(0, was.at + 1), here].slice(-100);
      trail.current = { stack, at: stack.length - 1 };
    }
  }, [route]);
  // The native menu's Settings ⌘,, Go (⌘[ ⌘] ⌘1…) and Close Window ⌘W
  // (`lib.rs`'s `install_menu`), read through a ref so the listeners stay put.
  const menuActs = useRef<Record<string, (payload: unknown) => void>>({});
  type TrayTarget = { tenantId: number; taskId: number; action: string; targetId?: number | null; includeSubtasks?: boolean };
  const trayCard = async (target: TrayTarget) => (await cardsWhere(db, 't.tenant_id = ? and t.id = ?', [target.tenantId, target.taskId], today, new Set()))[0];
  const trayContext = async (target: TrayTarget) => {
    try {
      const card = await trayCard(target);
      if (!card) throw new Error('Task unavailable');
      const facts = await rowPort.facts(card);
      const data = {
        tenantId: target.tenantId, taskId: target.taskId, canEdit: mayEdit(facts.canEdit),
        online, pending: facts.pending, type: card.type, subtasks: facts.preview.subtasks,
        targets: facts.targets,
      };
      await emitTo('tray', 'tray://task-context', { ...data, parents: [], parentsLoading: online });
      if (online) void rowPort.parents(card).then(parents =>
        emitTo('tray', 'tray://task-context', { ...data, parents, parentsLoading: false }), () =>
        emitTo('tray', 'tray://task-context', { ...data, parents: [], parentsLoading: false })).catch(() => undefined);
    } catch { void emitTo('tray', 'tray://task-context', { tenantId: target.tenantId, taskId: target.taskId,
      canEdit: false, online: false, pending: true, type: 'task', subtasks: 0, targets: [], parents: [], error: true }); }
  };
  const trayAct = async (target: TrayTarget) => {
    const card = await trayCard(target);
    if (!card) return;
    const facts = await rowPort.facts(card);
    if (!mayEdit(facts.canEdit)) return;
    const pair = { tenantId: target.tenantId, taskId: target.taskId };
    switch (target.action) {
      case 'duplicate':
      case 'follow-up': {
        const made = await rowPort.online(card, target.action, {});
        if (made && target.action === 'follow-up' && 'task_id' in made) onMade({ kind: 'task', tenantId: target.tenantId, id: made.task_id });
        break;
      }
      case 'convert-task': case 'convert-milestone': case 'convert-approval':
        void command({ type: 'task.convert', ...pair, kind: target.action.slice(8) as 'task' | 'milestone' | 'approval' }); break;
      case 'convert-note': case 'convert-space':
        becomeElsewhere(rowPort.online, card, target.action === 'convert-note' ? 'to-note' : 'to-space', onMade, desktopLocale()); break;
      case 'convert-subtask':
        if (facts.pending || !target.targetId || !(await rowPort.parents(card)).some(one => one.id === target.targetId)) return;
        void rowPort.online(card, 'parent', { parent_task_id: target.targetId, at: 'end' }); break;
      case 'link-space':
        if (!target.targetId || !facts.targets.some(one => one.spaceId === target.targetId)) return;
        void command({ type: 'task.link', ...pair, spaceId: target.targetId,
          ...(facts.preview.subtasks ? { includeSubtasks: target.includeSubtasks ?? true } : {}) }); break;
      case 'delete': case 'delete-promote':
        void command({ type: 'task.delete', ...pair, ...(facts.preview.subtasks ? { subtasks: target.action === 'delete' ? 'delete' as const : 'promote' as const } : {}) }); break;
    }
  };
  const sendTrayNotes = async (raw: string) => {
    const query = raw.trim();
    const notes = await (query.length >= 2 ? searchNotes(db, query) : homeNotes(db, 20));
    const rows = 'results' in notes ? notes.results : [...notes.latest, ...notes.pinned];
    const keys = [...new Set(rows.map(note => `${note.tenantId}:${note.id}`))];
    const colours = keys.length ? await db.all<{ tenant_id: number; id: number; postit_colour: string | null }>(
      `select n.tenant_id, n.id, n.postit_colour from notes n where ${keys.map(() => '(n.tenant_id = ? and n.id = ?)').join(' or ')}`,
      keys.flatMap(key => key.split(':').map(Number))) : [];
    const byKey = new Map(colours.map(note => [`${note.tenant_id}:${note.id}`, note.postit_colour]));
    const withColour = <T extends { tenantId: number; id: number }>(list: T[]) => list.map(note => ({ ...note,
      colour: byKey.get(`${note.tenantId}:${note.id}`) ?? publishedLook().postitColour }));
    await emitTo('tray', 'tray://notes', 'results' in notes
      ? { query, results: withColour(notes.results) }
      : { query, latest: withColour(notes.latest), pinned: withColour(notes.pinned) });
  };
  menuActs.current = {
    'menu://settings': () => setSettings(was => was ?? 'account-appearance'),
    // The public guide, English until piju.app lists a language (the Home checklist carries the server's choice).
    'menu://guide': () => { void openUrl(`${DESKTOP_AUTH_URL}/guide/`).catch(() => undefined); },
    'menu://shortcuts': () => { forgetSection(); setShortcutMenuKey(key => key + 1); setSettings('desktop'); },
    // The task panel's "Today's note".
    'menu://journal': () => { setSettings(null); void openJournal(today); },
    'menu://go': key => { if (chrome.destinations.some(item => item.key === key || item.children?.some(child => child.key === key))) navigate(key as DesktopNavKey); },
    'menu://back': () => stepTrail(-1),
    'menu://forward': () => stepTrail(1),
    // The task panel's Today row.
    'menu://task': payload => {
      const target = payload as TrayTarget;
      void trayCard(target).then(card => {
        if (!card) return;
        if (target.action === 'app') { setSettings(null); void openTask(target); }
        else void openTrayTaskWindow(target);
      }).catch(() => { void emitTo('tray', 'tray://note-error', t('desktop_unavailable_label')); });
    },
    'menu://task-complete': payload => { const task = payload as TrayTarget; void trayCard(task).then(card => {
      if (card) void command({ type: task.action === 'reopen' ? 'task.reopen' : 'task.complete', tenantId: task.tenantId, taskId: task.taskId });
    }); },
    'menu://block-complete': payload => { const block = payload as { tenantId: number; blockId: number; done: boolean };
      void db.get('select id from time_blocks where tenant_id = ? and id = ?', [block.tenantId, block.blockId]).then(row => {
        if (row) void command({ type: 'block.complete', ...block });
      });
    },
    'menu://task-focus': payload => { openFocus(payload as TaskRef); },
    'menu://task-context': payload => { void trayContext(payload as TrayTarget); },
    'menu://task-action': payload => { void trayAct(payload as TrayTarget).catch(() => undefined); },
    'menu://notes-request': payload => { void sendTrayNotes(String(payload ?? '')); },
    'menu://note-open': payload => {
      const { tenantId, noteId, action = 'postit', query = '' } = payload as {
        tenantId: number; noteId: number; action?: 'postit' | 'app' | 'window' | 'pin' | 'unpin' | 'delete'; query?: string;
      };
      void db.get<{ space_id: number }>('select n.space_id from notes n join spaces s on s.tenant_id = n.tenant_id and s.id = n.space_id where n.tenant_id = ? and n.id = ?', [tenantId, noteId])
        .then(async note => {
          if (!note) return;
          const ref = { tenantId, spaceId: Number(note.space_id), id: noteId };
          if (action === 'postit') openPostIt(ref);
          else if (action === 'window') void openNoteWindow(ref);
          else if (action === 'app' && notesInWindow()) void openNoteWindow(ref);
          else if (action === 'app') { setSettings(null); openNote(ref); }
          else {
            const refused = await quietCommand(action === 'delete'
              ? { type: 'note.delete', tenantId, noteId }
              : { type: 'note.pin', tenantId, noteId, pinned: action === 'pin' });
            if (refused) { void emitTo('tray', 'tray://note-error', refused); return; }
            if (action === 'delete') setRoute(was => was.kind === 'notes' && was.note?.tenantId === tenantId && was.note.id === noteId
              ? { ...was, note: undefined } : was);
            void sendTrayNotes(query);
          }
        }).catch(() => { void emitTo('tray', 'tray://note-error', t('desktop_change_save_failed')); });
    },
  };
  // ⌘W (`chrome/shortcuts.ts`'s `closeClaim`): what is over the page closes first, as Escape
  // closes it — Settings among them, a dialog since S0; then the drawer; then the window (hidden, D7).
  const closeTop = () => {
    if (document.querySelector(OVER_PANEL)) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    else if (aside) closePanel();
    else closeMain();
  };
  const closeLive = useRef(closeTop);
  closeLive.current = closeTop;
  useEffect(() => {
    const was = closeClaim.current;
    const mine = () => closeLive.current();
    closeClaim.current = mine;
    return () => { if (closeClaim.current === mine) closeClaim.current = was; };
  }, []);
  function stepTrail(delta: number) {
    const to = trail.current.stack[trail.current.at + delta];
    if (!to) return;
    trail.current.at += delta;
    // L4 — entered through the trail rather than `openWorkspace()`, which is
    // the only place `sectionBack` was ever set before: Back is the trail's
    // OWN previous place when there is one, else Home, never whatever the
    // reader last opened Workspace settings over.
    if (to.kind === 'workspace') setSectionBack(trail.current.stack[trail.current.at - 1] ?? { kind: 'home' });
    setRoute(to);
  }
  useEffect(() => {
    let active = true;
    const stops: Array<() => void> = [];
    for (const name of Object.keys(menuActs.current)) {
      // The tray can be opened while a main-window dialog is up; its independent task menu still answers.
      void listen(name, event => { if (!document.querySelector(OVER_PANEL) || name === 'menu://shortcuts' || name === 'menu://task' || name === 'menu://task-complete' || name === 'menu://block-complete' || name === 'menu://task-context' || name === 'menu://task-action' || name === 'menu://notes-request' || name === 'menu://note-open' || name === 'menu://journal') {
        // These open over the page, which would be under the walkthrough.
        if (name === 'menu://shortcuts' || name === 'menu://task' || name === 'menu://note-open' || name === 'menu://journal') endTour();
        menuActs.current[name]?.(event.payload);
      } })
        .then(stop => { if (active) stops.push(stop); else stop(); }).catch(() => undefined);
    }
    return () => { active = false; stops.splice(0).forEach(stop => stop()); };
  }, []);

  // The app bar's bell (A) — the web's own `fas fa-wave-square` placement (`Rail.tsx:133`'s `useUnseen`), ahead of whatever `trailing` the caller already draws.
  const activityBell = <ActivityBell db={db} today={today} revision={revision + localRevision} lens={lens} label={labels.activity}
    active={route.kind === 'activity'} watch={route.kind} onOpen={() => { setSettings(null); setRoute({ kind: 'activity' }); }} />;

  return <DesktopTimerHost db={db} key={profileId ?? 'default'} transport={settingsWire} online={online && !mutationsLocked} revision={revision + localRevision} onChanged={bumpAndSync}
    onOpen={id => { void db.get<{ tenant_id: number }>('select tenant_id from tasks where id = ?', [id]).then(row => { if (row) void openTask({ tenantId: row.tenant_id, taskId: id }); }); }}>
  <RowMenuHost labels={labels} today={today} rowPort={rowPort} online={online} onMade={onMade} onCommand={gestures.onCommand} onOpenTask={openTask} onOpenFocus={openFocus} onOpenNote={showNote}
    onOpenNoteWindow={isTauri() ? note => { void openNoteWindow(note); } : undefined}
    onOpenPostIt={note => openPostIt({ tenantId: note.tenantId, spaceId: note.spaceId, id: note.id })}
    postItEditing={notesEditing} onOpenAttachment={attachments ? openAttachmentFile : undefined}
    onPreviewAttachment={attachments?.previewBlob ? previewAttachmentFile : undefined} onCachePreviewAsset={attachments?.cachePreviewAsset ? cachePdfAsset : undefined}>
  <TrayBridge db={db} today={today} revision={revision + localRevision} lens={lens} locked={mutationsLocked}
    online={online} transport={settingsWire}
    onChanged={bumpAndSync} onOpen={task => { setSettings(null); if (task) openFocus(task); else setRoute({ kind: 'focus' }); }} />
  {reportBug && <BugReportHost submit={reportBug} />}
  {/* Beside the rail it points at; Workspace settings puts its own column there. */}
  {route.kind !== 'workspace' && <TourHost desktop />}
  <Shell chrome={chrome} syncStrip={syncStrip} trailing={<>{activityBell}{trailing}</>} quickAdd={quickAdd} search={search} aside={aside}
    sidebar={route.kind === 'workspace' ? collapsed => <WorkspaceSection chrome={chrome} collapsed={collapsed} account={profileId ?? 'default'} online={online}
      workspaces={workspaces} tenant={route.tenantId} tab={route.tab} onPlace={placeWorkspace} onBack={() => setRoute(sectionBack)} /> : undefined}>
    <section aria-label={t('desktop_saved_task_work_label')}>
    {error && <div role="alert">{error} <button type="button" onClick={() => setLocalRevision(value => value + 1)}>{t('desktop_retry')}</button></div>}
    {/* The page's shape while the local read lands — never the last route's rows (see `lastMineRef`); the words stay for a screen reader. */}
    {!current && !error && <div role="status" aria-busy="true" data-testid="desktop-reading" style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '28px 32px' }}>
      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }}>{t('desktop_reading_tasks')}</span>
      {[34, 72, 64, 80, 58, 70, 46].map((width, row) => <div key={row} aria-hidden="true"
        style={{ height: row === 0 ? 22 : 14, width: `${width}%`, marginBottom: row === 0 ? 10 : 0, borderRadius: 6, background: 'var(--line)' }} />)}
    </div>}
    {visibleSettings && <Settings tab={visibleSettings} closing={!settings} onTab={setSettings} online={online} onClose={() => setSettings(null)}
      onWorkspace={settingsWire && workspaces.length > 0 ? openWorkspace : undefined}
      personal={personalOf(profileId ?? 'default', workspacePlace(profileId ?? 'default', workspaces, lens).tenantId)} panes={{
      'account-profile': settingsWire ? <SettingsProfile transport={settingsWire} onPreferences={onPreferences ? syncedPreferences : undefined} db={db} revision={revision + localRevision} heldProfile={heldProfile} locked={mutationsLocked}
        languages={(locales?.languages ?? []).filter(loadable).map(value => ({ value, label: locales?.language_names[value] ?? value }))}
        uploadPhoto={attachments?.uploadProfilePhoto} loadPhoto={attachments?.profilePhoto} online={online} account={profileId ?? 'default'} /> : null,
      'account-appearance': look && onLook ? <Appearance look={look} onLook={onLook} /> : null,
      'account-notifications': settingsWire
        ? <SettingsMirrorTab path="/account/notifications" account={profileId ?? 'default'}
            fields={['events', 'channels', 'matrix', 'batched', 'batchExempt', 'digestEnabled', 'quietHours', 'liveHold', 'labels']}
            Container={NotificationsContainer} transport={settingsWire} online={online} onSaved={bumpAndSync} /> : null,
      'account-new-tasks': settingsWire
        ? <SettingsMirrorTab path="/account/new-tasks" account={profileId ?? 'default'}
            fields={['chosen', 'dueOptions', 'priorityOptions', 'durationOptions', 'startHourOptions', 'endHourOptions', 'labels', 'values']}
            Container={NewTasksContainer} transport={settingsWire} online={online} onSaved={bumpAndSync} /> : null,
      'account-goals': settingsWire
        ? <SettingsMirrorTab path="/account/goals" account={profileId ?? 'default'}
            fields={['today', 'week', 'chosen', 'graceOptions', 'labels', 'values']}
            Container={GoalsContainer} transport={settingsWire} online={online} onSaved={bumpAndSync} /> : null,
      'account-habits': settingsWire
        ? <SettingsMirrorTab path="/account/habits" account={profileId ?? 'default'}
            fields={['labels', 'currencyOptions', 'values']}
            Container={HabitsContainer} transport={settingsWire} online={online} onSaved={bumpAndSync} /> : null,
      'account-email': settingsWire ? <SettingsEmail transport={settingsWire} online={online} account={profileId ?? 'default'} onSaved={bumpAndSync} /> : null,
      'account-calendar-feeds': settingsWire
        ? <SettingsCalendarFeeds key={profileId ?? 'default'} transport={settingsWire} online={online} account={profileId ?? 'default'} onSaved={bumpAndSync} /> : null,
      'account-focus': <SettingsFocus db={db} revision={revision + localRevision} onChanged={bumpAndSync} locked={mutationsLocked} />,
      desktop: <Shortcuts key={shortcutMenuKey} db={db} profileId={profileId} locked={mutationsLocked} onImported={bumpAndSync} />,
    }} />}
    {route.kind === 'workspace' && settingsWire && workspaces.length > 0
      && <SettingsWorkspace key={profileId ?? 'default'} account={profileId ?? 'default'} transport={settingsWire} online={online}
        workspaces={workspaces} tenant={route.tenantId} tab={route.tab} onPlace={placeWorkspace}
        workspaceImage={attachments?.workspaceImage} onSaved={bumpAndSync}
        onDefaultLanguage={onDefaultLanguage ? () => { void onDefaultLanguage().catch(() => undefined); } : undefined}
        uploadImage={attachments?.uploadWorkspaceImage ? async (tenantId, file) => {
          const answer = await attachments.uploadWorkspaceImage!(tenantId, file);
          // Settings' own rule (`settingsTransport`): a rejected credential parks, never signs out.
          if (answer.status === 401 || answer.status === 419) parkNow.current?.();
          return answer;
        } : undefined} />}
    {(current?.kind === 'home' || current?.kind === 'boards') && lensNote}
    {current?.kind === 'home' && <Home db={db} onOpenPlan={day => setRoute({ kind: 'plan', day: day ?? today })} locale={desktopLocale()} today={today} data={current.data} labels={labels} {...gestures}
      onRecentChanged={bumpAndSync}
      online={online} transport={settingsWire} lens={lens} revision={revision + localRevision}
      onOpenStats={() => setRoute({ kind: 'stats' })}
      // Coming up's cells and "Week view": the calendar, by the day or the week (`/mine?view=calendar&cal=day&day=…`).
      onOpenDay={day => openCalendar('day', day)}
      onOpenWeek={() => openCalendar('week', today)}
      onOpenAi={() => setPlanAi({})}
      onOpenWeekIntentions={setHomeWeek} onDayFocus={mutationsLocked ? undefined : dayFocusCommand}
      onOpenTask={openTask} onOpenFocus={openFocus} onOpenBoard={(tenantId, spaceId) => setRoute({ kind: 'board', tenantId, spaceId })} onAllBoards={() => setRoute({ kind: 'boards' })}
      onReschedule={mutationsLocked ? undefined : day => void reschedule(day)}
      onOpenNote={(tenantId, spaceId, noteId) => openPostIt({ tenantId, spaceId, id: noteId })}
      onOpenJournal={() => void openJournal(today)}
      onOpenNotes={() => setRoute({ kind: 'notes' })}
      // Onto the reader's own toolbar, not over it: "See all" asks for due order
      // and open work, and keeps their scope, sorts and other filters.
      // `/mine?view=list&group=due&done=hide` — the list, whichever view My tasks was left on.
      // Open work only: the list's own default (`withListDefault`), which no filter badge counts.
      onSeeAll={() => { setMineView('mine', () => 'list'); setRoute({ kind: 'mine', ...lastMineToolbar.current, group: 'date', narrow: { ...lastMineToolbar.current.narrow, hideDone: undefined } }); }}
      // The band's "See all": every pin, as the server's `/mine?view=list&pinned=only`.
      onSeePinned={() => { setMineView('mine', () => 'list'); setRoute({ kind: 'mine', ...lastMineToolbar.current, narrow: { pinned: true } }); }}
      onToggleFold={mutationsLocked ? undefined : (name, open) => { void rememberHomeFold(db, name, open); }} />}
    {homeWeek !== null && current?.kind === 'home' && <PlanReviews review={{ kind: 'week-open', monday: homeWeek }} db={db}
      onSaveIntentions={(monday, titles) => dayFocusCommand({ type: 'week.intentions', monday, titles })}
      onClose={() => setHomeWeek(null)} onChanged={bumpAndSync}
      onOpenTask={task => { void openTask(task); }} onComplete={task => command({ type: 'task.complete', ...task })}
      onFlags={(task, flags) => command({ type: 'task.flags', ...task, flags })} />}
    {/* Not before the saved view is read: a list drawn as the wrong view, then redrawn, reads twice. */}
    {viewsRead && toolbarsRead && prefsRead && calendarRead && (boardCurrent?.kind === 'mine' || boardCurrent?.kind === 'board') && <Mine synced={syncedAt !== null || everyPulled} headerOnly={showFiles || route.kind === 'notes'} headerCounts={showFiles && fileCounts?.key === viewKey ? fileCounts : current?.kind === 'notes' ? { count: choice(t('notes_count'), current.data.count), total: null } : undefined} locale={desktopLocale()} today={today} data={boardCurrent.data} pinnedTasks={boardCurrent.kind === 'mine' ? boardCurrent.pinnedTasks : undefined} rows={boardCurrent.rows} labels={labels} {...gestures}
      db={db} revision={revision + localRevision} onChanged={bumpAndSync}
      onOpenAi={() => setPlanAi(boardCurrent.kind === 'board' ? { spaceId: boardCurrent.space.spaceId, tenantId: boardCurrent.space.tenantId } : {})}
      boardPrefs={boardPrefs[viewKey] ?? NO_BOARD_PREFS}
      onBoardPrefs={next => setBoardPrefs(viewKey, was => next(was ?? NO_BOARD_PREFS))}
      // The calendar (3d): the route's window, this device's mode and details, and the history the window lacks.
      calendar={{
        window: calendarWindow, prefs: calendarPrefs, starts: boardCurrent.calendar?.starts ?? {},
        onWindow: chooseWindow,
        onDetails: details => setCalendarPrefs('calendar', was => ({ ...was, mode: was?.mode ?? calendarPrefs.mode, details })),
        blocks: shownCalendar?.blocks ?? [], blockTenantId: boardCurrent.calendar?.blockTenantId ?? null,
        notice: shownCalendar && shownCalendar.missing.length > 0 ? <p role="status">
          {online && history ? labels.historyMissing : labels.historyOffline}
          {online && history && <button type="button" disabled={hydrating} onClick={() => void hydrate()}>{hydrating ? labels.loadingHistory : labels.loadHistory}</button>}
        </p> : null,
      }}
      calendarFeedTransport={settingsWire}
      // The timeline (3f): read only while it is drawn.
      timeline={boardCurrent.timeline} profileId={profileId}
      // A space page (3a): the same list, scoped to the board.
      space={boardCurrent.kind === 'board' ? boardCurrent.space : undefined}
      // A5: online, the web's own masthead container over the mirrors — identity, access and the gear.
      mast={boardCurrent.kind === 'board' && settingsWire ? (local, draw) => <SpaceMastHost key={boardCurrent.space.spaceId} transport={settingsWire} online={online}
        spaceId={boardCurrent.space.spaceId} local={local} draw={draw} onSaved={bumpAndSync} image={attachments?.workspaceImage}
        revision={revision + localRevision}
        onOpenSettings={hash => setSpaceSettings({ spaceId: boardCurrent.space.spaceId, hash })}
        onOpenAi={() => setPlanAi({ spaceId: boardCurrent.space.spaceId, tenantId: boardCurrent.space.tenantId })}
        // M1: the masthead's own bin button opens this device's own Trash,
        // as the web's `SpaceMast.php:128-160` does — not the browser.
        onOpenTrash={route.kind === 'board' ? () => setRoute({ kind: 'trash', space: { tenantId: route.tenantId, spaceId: route.spaceId } }) : undefined}
        uploadIcon={attachments?.uploadSpaceIcon ? async (spaceId, file) => parking(await attachments.uploadSpaceIcon!(spaceId, file)) : undefined} /> : undefined}
      // ⚠️ BOARD-SCOPED, NOT THE GLOBAL SPAN — the web's own
      // `/spaces/{space}?view=notes` (`NoteController::forSpace()`), never
      // `/notes` — item 10 of the adversarial review. `allNotes()`/
      // `noteFoldersFor()` narrow to this one board; the pane's ⋯ then gives
      // its full menu and this board's own shelves.
      onNotes={filesBoard ? () => setRoute({ kind: 'notes', board: { tenantId: filesBoard.tenantId, spaceId: filesBoard.spaceId }, mine: boardCurrent.kind === 'mine' }) : undefined}
      onActivity={route.kind === 'board' ? () => setRoute({ kind: 'activity', space: { tenantId: route.tenantId, spaceId: route.spaceId } }) : undefined}
      onFiles={filesBoard ? () => { setFileSpace(viewKey); if (route.kind === 'notes') setRoute(route.mine ? { kind: 'mine' } : { kind: 'board', ...filesBoard }); } : undefined}
      // A5, item 2: the gear on My tasks — the personal board's own Settings dialog, the same host a board's mast opens.
      onOpenSettings={boardCurrent.kind === 'mine' && boardCurrent.data.personalBoard
        ? () => setSpaceSettings({ spaceId: boardCurrent.data.personalBoard!.spaceId })
        : undefined}
      view={mineView} onView={chooseMineView}
      savedViews={icon => <DesktopSavedViews key={viewKey} db={db} revision={revision + localRevision} locked={mutationsLocked}
        openDefault={route.kind === 'mine' || route.kind === 'board' ? !route.narrow && !route.sorts && !route.group && (route.kind === 'board' || !route.scope) : false}
        locale={desktopLocale()} icon={icon} onChanged={bumpAndSync} onApply={saved => applySavedView(saved, boardCurrent.data.me)}
        place={{ kind: boardCurrent.kind, ...(boardCurrent.kind === 'board' ? { tenantId: boardCurrent.space.tenantId, spaceId: boardCurrent.space.spaceId } : {}),
          view: mineView, mode: mineView === 'calendar' ? calendarPrefs.mode : null,
          scope: shown.kind === 'mine' ? shown.scope ?? 'all' : 'all',
          narrow: shown.kind === 'mine' || shown.kind === 'board' ? shown.narrow ?? {} : {},
          sorts: shown.kind === 'mine' || shown.kind === 'board' ? shown.sorts ?? [] : [],
          group: shown.kind === 'mine' || shown.kind === 'board' ? shown.group ?? DEFAULT_MINE_GROUP : DEFAULT_MINE_GROUP,
          filter: boardCurrent.kind === 'mine' ? lens : null, me: boardCurrent.data.me }} />}
      // The toolbar draws the ROUTE, not `boardCurrent.data`: a re-read in flight
      // still holds the last list, and a second press must see the first.
      toolbar={shown.kind === 'mine' || shown.kind === 'board' ? { narrow: shown.narrow ?? {}, sorts: shown.sorts ?? [], group: shown.group ?? DEFAULT_MINE_GROUP } : undefined}
      selecting={mineBulkNow.selecting} picked={mineBulkNow.picked} acting={mineBulkNow.acting} deleting={mineBulkNow.deleting}
      onSelectingChange={setMineSelecting} onPickedChange={updateMinePicked} onActingChange={setMineActing} onDeletingChange={setMineDeleting}
      rowMenu={mineRowMenu} onRowMenu={setMineRowMenu} rowPort={rowPort} online={online} onMade={onMade}
      open={mineOpenNow} onToggleBranch={toggleMineBranch}
      lensNote={boardCurrent.kind === 'mine' ? lensNote : undefined}
      onOpenTask={openTask}
      onOpenFocus={openFocus}
      onNarrow={over => updateMineRoute({}, over)}
      onSort={sorts => updateMineRoute({ sorts })}
      onGroup={group => updateMineRoute({ group })}
      // ⚠️ FILTERS ONLY — `MineScreen::filtersClearHref`'s own rule
      // (~1420-1508): the workspace lens, the scope, the sort and the group
      // are the reader's own standing choices and Clear says nothing about
      // them. `countNarrowed` (`packages/core/view/mine.ts`) agrees: it
      // never counts `scope` or the workspace, so the button would not even
      // be offered for either.
      onClear={() => updateMineRoute({ narrow: {} })}
    />}
    {viewsRead && filesBoard && showFiles && <DesktopFiles onCounts={receiveFileCounts} key={`${filesBoard.tenantId}:${filesBoard.spaceId}`}
      db={db} tenantId={filesBoard.tenantId} spaceId={filesBoard.spaceId} transport={settingsWire} online={online} backLabel={current?.kind === 'board' ? current.space.name : labels.mine}
      onBack={() => setFileSpace(null)} calendarMode={calendarPrefs.mode}
      onView={(view, mode) => {
        setFileSpace(null);
        if (view === 'notes') setRoute({ kind: 'notes', board: { tenantId: filesBoard.tenantId, spaceId: filesBoard.spaceId }, mine: route.kind === 'mine' });
        else if (view === 'activity') setRoute({ kind: 'activity', space: { tenantId: filesBoard.tenantId, spaceId: filesBoard.spaceId } });
        else if (view === 'board' || view === 'list' || view === 'calendar' || view === 'timeline') chooseMineView(view, mode);
      }}
      onOpenTask={taskId => { void openTask({ tenantId: filesBoard.tenantId, taskId }); }}
      onOpenNote={noteId => { setFileSpace(null); showNote({ tenantId: filesBoard.tenantId, spaceId: filesBoard.spaceId, id: noteId }); }}
      onOpenFile={file => { const words = taskDetailLabels(desktopLocale()); void openAttachmentFile(filesBoard.tenantId, { id: file.id, name: file.name }, {
        unpaired: words.openFileUnpaired, refused: words.openFileRefused, gone: words.fileGone, failed: words.openFileFailed,
      }); }} />}
    {/* A5: the board's own gear, and (item 2) My tasks' — both over the same host,
        keyed on `spaceSettings.spaceId` rather than `route.spaceId` so the personal
        board's dialog opens with no `route.spaceId` to key from. */}
    {(route.kind === 'board' || route.kind === 'mine' || route.kind === 'boards' || (route.kind === 'notes' && route.board)) && settingsWire && spaceSettings !== null
      && (route.kind === 'boards' || spaceSettings.spaceId === (route.kind === 'board' ? route.spaceId : route.kind === 'notes' ? route.board?.spaceId : current?.kind === 'mine' ? current.data.personalBoard?.spaceId : undefined))
      && <SpaceSettingsHost
      key={`${profileId ?? 'default'}:${spaceSettings.spaceId}`} account={profileId ?? 'default'} transport={settingsWire} online={online}
      spaceId={spaceSettings.spaceId} focusHash={spaceSettings.hash} onClose={() => setSpaceSettings(null)} onSaved={bumpAndSync}
      tenantId={spaceSettings.tenantId ?? (route.kind === 'board' ? route.tenantId : route.kind === 'notes' ? route.board?.tenantId : current?.kind === 'mine' ? current.data.personalBoard?.tenantId : undefined)}
      onCommand={quietCommand} db={db} revision={revision + localRevision}
      // Gone: back to the spaces list — the board leaves it with the next pull, which the write already woke.
      // Unreachable from My tasks: the personal board offers no delete.
      onDeleted={() => { setSpaceSettings(null); setRoute({ kind: 'boards' }); }}
      // The copy opens once sync has brought it (`onMade`'s own wait), in the board's workspace.
      onDuplicated={copy => {
        const id = copy.id ?? Number(copy.href.match(/\/spaces\/(\d+)/)?.[1]);
        const tenantId = route.kind === 'board' ? route.tenantId : route.kind === 'boards' ? spaceSettings.tenantId : current?.kind === 'mine' ? current.data.personalBoard?.tenantId : undefined;
        setSpaceSettings(null);
        if (Number.isFinite(id) && id > 0 && tenantId !== undefined) onMade({ kind: 'space', tenantId, id });
      }} />}
    {current?.kind === 'boards' && <Boards image={attachments?.workspaceImage} db={db} locale={desktopLocale()} data={current.data} labels={labels} transport={settingsWire} online={online} lens={lens} revision={revision + localRevision} onClearLens={() => chooseLens(null)}
      onPin={(tenantId, spaceId, pinned) => { void pinSpace(db, tenantId, spaceId, pinned).then(bumpAndSync).catch(() => flash(t('save_failed'), 'danger')); }}
      onSaved={bumpAndSync} uploadIcon={attachments?.uploadSpaceIcon}
      onSettings={(space, hash) => setSpaceSettings({ spaceId: space.id, tenantId: space.workspaceId, hash })}
      onManageTeams={tenantId => placeWorkspace(tenantId, 'teams')}
      onOpen={(tenantId, spaceId) => setRoute({ kind: 'board', tenantId, spaceId })} />}
    {/* ⚠️ ONE SCREEN, THE WEB'S OWN TWO-COLUMN SHAPE — `NotesView` draws the
        list and the pane side by side; the list stays mounted while a note is
        open, so this is a single host rather than the old list/editor pair.
        `route.note` is passed through so the pane can be driven by the route
        (a sync-kept `mineKeyNow` entry, a deep link) as well as by a press
        inside the screen. */}
    {current?.kind === 'notes' && route.kind === 'notes'
      && <Notes db={db} data={current.data} folders={current.folders} selectedId={route.note?.id} selected={current.selected} vocabulary={current.labels}
        // ⚠️ A NOTE SWITCH ONLY — an autosave or a sync re-reads the SAME note,
        // and drawing "Loading" for it would unmount the editor under the caret.
        noteLoading={route.note !== undefined && !notesReady
          && (current.selected?.id !== route.note.id || current.selected.tenantId !== route.note.tenantId)}
        labels={labels} {...gestures} draft={draft} onDraftChange={changeDraft} prose={prose} online={online} transport={settingsWire}
        onCreateNoteQuiet={createNoteQuiet} onOpenTask={task => { void openTask(task); }} onEditing={setNotesEditing} onChanged={bumpAndSync}
        today={today} onOpenJournal={day => void openJournal(day)} journalRequest={journalRequest} onJournalRequestTaken={() => setJournalRequest(null)}
        takeFresh={fresh => writeFreshNote(db, fresh).then(took => { if (took) setLocalRevision(value => value + 1); return took; })}
        importNotes={attachments?.importNotes ? async (spaceId, files) => parking(await attachments.importNotes!(spaceId, files)) : undefined} onMade={onMade}
        saveNote={attachments?.saveNote} uploadToNote={attachments?.uploadToNote} onOpenBin={() => setRoute({ kind: 'trash', filter: 'note' })}
        embedded={!!route.board} calendarMode={calendarPrefs.mode}
        onSwitchView={route.board ? (view, mode) => {
          if (view === 'notes') return;
          pickCalendarMode(mode);
          const parent = route.mine ? { kind: 'mine' as const } : { kind: 'board' as const, ...route.board! };
          if (view === 'activity') setRoute({ kind: 'activity', space: route.board });
          else {
            if (view === 'files') setFileSpace(viewKey);
            else if (view === 'board' || view === 'list' || view === 'calendar' || view === 'timeline') setMineView(viewKey, () => view);
            setRoute(parent);
          }
        } : undefined}
        onOpenWindow={isTauri() ? note => { void openNoteWindow(note); } : undefined}
        onMakeTasks={seed => setPlanAi({ spaceId: seed.spaceId, tenantId: seed.tenantId, seed: { text: seed.text, spaceId: seed.spaceId } })}
        onSelect={note => setRoute({ ...route, note })} />}
    {route.kind === 'focus' && <Focus
      // Keyed on the route's own task, not just `focus`: clicking the rail
      // row while already on Focus must go back to the automatic pick, and a
      // route carrying a different task is a different Focus, not a prop
      // change to the same one (`asked` is `useFocusController`'s own local
      // state, seeded once per mount).
      key={route.task ? `${route.task.tenantId}:${route.task.taskId}` : 'pick'}
      db={db} today={today} revision={revision + localRevision} task={route.task} lens={lens}
      lensNote={lensNote} onOpenTask={openTask} onChanged={bumpAndSync} />}
    {route.kind === 'plan' && <Plan key={`${route.day ?? today}:${lens ?? 'all'}`} db={db} today={today} day={route.day} lens={lens} revision={revision + localRevision}
      onOpenAi={() => setPlanAi({})}
      onSchedule={(card, schedule) => quietCommand({ type: 'task.schedule', tenantId: card.tenantId, taskId: card.id, schedule })}
      onFocus={card => setRoute({ kind: 'focus', task: { tenantId: card.tenantId, taskId: card.id } })}
      // The chip's pick, else its default — `quickCreateBoard()`: no section unless chosen, parsed on the server.
      onCreate={async (title, day, clock) => {
        const board = await quickCreateBoard(db, clock);
        return board ? quietCommand(quickCreateTaskCommand(board, title, day, clock), quickCreateAdmitted(board.tenantId, clock)) : t('save_failed');
      }}
      onBlock={async write => {
        if (write.type !== 'block.create') return quietCommand(write);
        const home = await defaultWorkspaceOf(db);
        return home ? quietCommand({ ...write, tenantId: home.tenantId }) : t('save_failed');
      }}
      locked={mutationsLocked} online={online} transport={transport} onDay={day => setRoute({ kind: 'plan', day })}
      onOpenTask={card => { void openTask({ tenantId: card.tenantId, taskId: card.id }); }}
      onCommand={gestures.onCommand} onDayFocus={mutationsLocked ? undefined : dayFocusCommand}
      onOpenTaskRef={task => { void openTask(task); }} onComplete={task => command({ type: 'task.complete', ...task })}
      onFlags={(task, flags) => command({ type: 'task.flags', ...task, flags })}
      onChanged={bumpAndSync}
      onBook={async (card, day, start, minutes) => {
        let blockId: number | null = null;
        const refused = await quietCommand({ type: 'block.create', tenantId: card.tenantId,
          block: { taskId: card.id, blockDate: day, startTime: start, durationMinutes: minutes } }, { onAdmitted: minted => { blockId = minted; } });
        if (refused !== null) flash(refused, 'danger');
        return refused === null ? blockId : null;
      }} />}
    {route.kind === 'stats' && <Stats db={db} online={online} transport={transport} labels={labels} revision={revision + localRevision}
      onOpenPlan={() => setRoute({ kind: 'plan' })}
      onOpenBoard={(tenantId, spaceId) => setRoute({ kind: 'board', tenantId, spaceId })} />}
    {route.kind === 'habits' && <Habits db={db} today={today} revision={revision + localRevision} title={labels.habits} onChanged={bumpAndSync} />}
    {route.kind === 'activity' && <Activity db={db} today={today} revision={revision + localRevision} transport={transport} online={online}
      lens={lens} labels={labels} lensNote={lensNote} onOpenTask={task => { void openTask(task); }}
      // ⚠️ THE ROUTE'S OWN FILTERS, NAME-MAPPED — `ActivityRouteFilters` calls
      // the kind filter `activityKind` (never bare `kind`, which would
      // collide with the route's own discriminant `kind: 'activity'`
      // inside the same intersected object, `localProjection.ts`'s own
      // note); `Activity`'s own `ActivityFilterState` calls it `kind`. This
      // is the one place the two names meet.
      space={route.space} filters={{ spaceId: route.spaceId, actorId: route.actorId, kind: route.activityKind, days: route.days }}
      onFiltersChange={next => setRoute(was => (was.kind === 'activity'
        ? { ...was, spaceId: next.spaceId, actorId: next.actorId, activityKind: next.kind, days: next.days }
        : was))}
      // The board tab's own view switch — back to the board, on the view pressed.
      calendarMode={calendarPrefs.mode}
      onSwitchView={(view, mode) => {
        if (route.kind !== 'activity' || !route.space) return;
        pickCalendarMode(mode);
        setMineView(`${route.space.tenantId}:${route.space.spaceId}`, () => view);
        setRoute({ kind: 'board', tenantId: route.space.tenantId, spaceId: route.space.spaceId });
      }}
      onOpenBoard={(tenantId, spaceId) => setRoute({ kind: 'board', tenantId, spaceId })} onChanged={bumpAndSync} />}
    {route.kind === 'trash' && <Trash key={`${route.space?.spaceId ?? 'all'}:${route.filter ?? ''}`} initialKind={route.filter} db={db} online={online} transport={transport} space={route.space} labels={labels} onChanged={bumpAndSync}
      onOpenBoard={(tenantId, spaceId) => setRoute({ kind: 'board', tenantId, spaceId })} />}
    {/* The web's `.tasks-pane--task > *` reading measure (`app-shell.css`) —
        this is the page frame TaskSurface draws for `/t/{task}`; the panel
        beside a list (above, `inPanel`) keeps the drawer's own width. */}
    {current?.kind === 'task' && <div className="tasks-pane--task"><DesktopTaskPanel locale={desktopLocale()} today={today} attachments={current.attachments} deletion={current.deletion} data={current.data} panel={current.panel} choices={current.choices} labels={labels} {...gestures} draft={draft} onDraftChange={changeDraft} onOpenTask={openTask} onOpenFocus={openFocus}
      onOpenSpace={current.data ? spaceId => setRoute({ kind: 'board', tenantId: current.data!.card.tenantId, spaceId }) : undefined}
      onAttachFile={attachments ? attachFile : undefined} onDropFiles={attachments ? dropFiles : undefined} onOpenAttachment={attachments ? openAttachmentFile : undefined}
      onPreviewAttachment={attachments?.previewBlob ? previewAttachmentFile : undefined} onCachePreviewAsset={attachments?.cachePreviewAsset ? cachePdfAsset : undefined} prose={prose}
      onLoadAttachmentThumbnail={online && attachments?.previewBlob ? loadAttachmentThumbnail : undefined}
      onLoadPersonPhoto={attachments?.workspaceImage}
      onUploadFile={attachments ? uploadFile : undefined} {...hostExtras} /></div>}
    {route.kind === 'search' && <Search db={db} image={attachments?.workspaceImage} onOpenSpace={(tenantId, spaceId) => setRoute({ kind: 'board', tenantId, spaceId })} locale={desktopLocale()}
      find={route.find === 'notes' || route.find === 'files' ? route.find : 'tasks'}
      data={current?.kind === 'search' && current.find === (route.find === 'notes' || route.find === 'files' ? route.find : 'tasks') ? current.data : { query: route.query, results: [], waiting: true, capped: false }}
      facets={current?.kind === 'search' ? current.facets : { spaces: [], labels: [], people: [] }}
      filters={route} query={route.query} labels={labels} onQuery={query => setRoute({ ...route, query })}
      // ⚠️ `notes` DROPS THE DIMENSIONS IT CANNOT USE — `searchNotes()` takes
      // only a space (`core/view/searchContent.ts`), so a stale assignee/
      // label/type/done left over from Tasks or Files would narrow nothing
      // and mislead about what is on screen (`SearchFilters`'s own note).
      onFind={find => setRoute(was => (was.kind !== 'search' ? was : {
        ...was, find,
        ...(find === 'notes' ? { assigneeId: null, labelId: null, taskType: null, done: null } : null),
      }))}
      onFilter={patch => setRoute(was => (was.kind !== 'search' ? was : { ...was, ...patch }))}
      onOpenTask={openTask} onOpenNote={showNote} />}
    {planAi && <PlanWithAi db={db} online={online} extract={attachments?.extractPlan}
      spaceId={planAi.spaceId} tenantId={planAi.tenantId} seed={planAi.seed} onClose={() => setPlanAi(null)} onChanged={bumpAndSync} />}
    </section>
  </Shell>
  </RowMenuHost></DesktopTimerHost>;
}

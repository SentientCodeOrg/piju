import { useEffect, useMemo, useRef, useCallback, useState, type ReactNode } from 'react';
import { desktopLocale } from '../screens/workLabels';
import { useRegion } from '../region';
import { PinnedBandHost } from './PinnedBandHost';
import { homeLabels } from '@piju/ui/home-labels';
import type { HomeRowFacts } from './homeCardModels';
import { MineRowMenu, RowMenuDialogs, becomeElsewhere, placeFor, useRowMenuDismiss, useRowMenuFacts, type MadeRef, type RowMenuAnchor, type RowMenuState } from './MineRowMenu';
import type { RowPort } from '../actions/rowMenuPort';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { MineListView, type MineListViewProps } from '@piju/ui/components/app/mine/MineListView';
import { EmptyState } from '@piju/ui/components/system/EmptyState';
import { MineColumnAddPanel } from '@piju/ui/components/app/mine/MineColumnAddPanel';
import { mineColumnMoveStates, moveColumn, setColumnHidden } from '@piju/ui/components/app/mine/MineColumnArrange';
import type { MineColumn } from '@piju/ui/components/app/mine/MineColumnHead';
import type { MineSort } from '@piju/core/view/mine';
import { IDEMPOTENCY_HEADER } from '@piju/core/wire/types';
import { hostOf, setLinkTitleRequest } from '../../../../resources/js/web/linkTitle';
import { MineBulkToggle } from '@piju/ui/components/app/mine/MineBulkToggle';
import { MineBulkBar, type MineBulkBarLabels, type MineBulkOption } from '@piju/ui/components/app/mine/MineBulkBar';
import { BulkDeadline } from '../../../../resources/js/web/app/mine/BulkDeadline';
import type { MineOption } from '@piju/ui/components/app/mine/MineInlinePicker';
import { MineMastActions, MineMastChips } from '@piju/ui/components/app/mine/MineMast';
import { MastActions, MastChips, MastHeading, type MastLabels, type MastViewProps, type SpaceFace } from '@piju/ui/components/app/Mast';
import { MineAddTaskRow, MineComposerRow } from '../../../../resources/js/ui/app/mine/MineComposerRow';
import { openQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';
import { AppBarPage } from '../../../../resources/js/web/chrome/AppBarPage';
import { DATE_CLEAR, DATE_EMPTY, DATE_PLUS } from '../../../../resources/js/web/app/schedule/glyphs';
import { MineToolbar, type MineView } from './MineToolbar';
import { MineMatrix } from './MineMatrix';
import type { Transport } from '@piju/core/wire/types';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { groupHeading as localizedHeading } from '@piju/ui/mine-group-heading';
import { branchKey, hex, laneTakes, mineListColumns, mineListGroups, sectionOfKey, usableLabels, type MineListWords, type MineRowFacts } from './mineList';
import { MineBoard, type MineBoardSections } from './MineBoard';
import { MineCalendar, MineCalendarTool, type MineCalendarPrefs } from './MineCalendar';
import { quickCreateAdmitted, quickCreateTaskCommand } from './quickCreateSpaces';
import { MineTimeline, mineTimelineBucket, type MineTimelineFacts } from './MineTimeline';
import { mineAgendaPlanFor } from '../../../../resources/js/web/app/mine/agendaPlan';
import { t, tChoice } from '../../../../resources/js/web/t';
import type { CalendarMode, CalendarWindow } from './mineCalendarPlan';
import type { AgendaBlock } from '../screens/localProjection';
import { MineBoardDetails } from '@piju/ui/components/app/mine/MineBoardDetails';
import { detailFieldChoices, expandFieldDetails } from '../../../../resources/js/web/app/mine/detailFields';
import { retell } from '../../../../resources/js/web/app/mine/useMineCardDetails';
import type { MineCardDetailEveryone } from '../../../../resources/js/web/app/mine/props';
import { MINE_WIP_CHOICE_VALUES, type MineSectionHeadProps } from '@piju/ui/components/app/mine/MineSectionHead';
import type { MineSectionDuplicateWhere } from '@piju/ui/components/app/mine/MineSectionMenu';
import { MineSectionDuplicate } from '@piju/ui/components/app/mine/MineSectionDuplicate';
import { PromptDialog } from '../../../../resources/js/ui/app/PromptDialog';
import { MineSectionDrag } from '../../../../resources/js/web/app/mine/MineSectionDrag';
import { moveSectionTo, sameGroupOrder, sectionIdsInOrder } from '../../../../resources/js/web/app/mine/sectionDrag';
import { mineSectionDuplicateBody } from '../../../../resources/js/web/app/mine/sectionDuplicate';
import { assignablePeople, assignOptions, viewersOf } from './mineRowRules';
import { dayLabel, isLate } from '@piju/core/when/format';
import { Pressable, Switch, Text, View } from '@piju/ui';
import { switchColours } from '@piju/ui/components/settings/Toggle';
import { useTokens } from '@piju/ui/tokens';
import { DateCell } from '@piju/ui/components/app/schedule/DateCell';
import { TaskSchedule, scheduleOf, type ScheduleData, type SchedulePanel } from './TaskSchedule';
import {
  countNarrowed, missingHalves,
  type MineGroupBy, type MineNarrow, type MineSortEntry, type MyTasks,
} from '@piju/core/view/mine';
import type { Card } from '@piju/core/view/cards';
import type { Db } from '@piju/core/store/db';
import { DeleteConfirmHost, ModalLayer, useWorkStyles, type TaskNavigation, type TaskGestures, type WorkLabels } from './shared';
import type { DesktopCommand } from '../actions/commands';
import { flash } from '../chrome/FlashHost';
import { offerCompleteOpenSubtasks } from './completeToast';
import { armMineRowDrag, type MineRowDragHandlers } from '../../../../resources/js/web/app/mine/rowDrag';
import { useMineComposer } from '../../../../resources/js/web/app/mine/useMineTaskCreate';
import {
  adjacentGroup, applyRowPlan, indexBetween, insertRowAt, keyStep, moveRowTo, neighboursIn, sameRowOrder,
  type MineNestOffer, type MineRowGroupRef, type MineRowPlan,
} from '../../../../resources/js/web/app/mine/mineRowOrder';
import { announce, ensureLiveRegion } from '../../../../resources/js/web/app/mine/useMineRowMove';

/**
 * The groups with a pending move drawn — `useMineRowMove.ts`'s `orderRows()`:
 * the section plans as one projection, each `children:` plan on its own row.
 */
function withPlan(groups: MineListViewProps['groups'], plan: MineRowPlan | null): MineListViewProps['groups'] {
  if (plan === null) return groups;
  const sections = Object.fromEntries(Object.entries(plan).filter(([key]) => !key.startsWith('children:')));
  return applyRowPlan(groups, sections).map(group => ({
    ...group,
    rows: group.rows.map(row => {
      const order = plan[`children:${row.id}`];
      return order === undefined ? row : { ...row, children: applyRowPlan([{ key: 'kids', rows: row.children }], { kids: order })[0].rows };
    }),
  }));
}

/** A Font Awesome name as the web draws it (`screens/App/Mine.tsx`'s own `icon`) — `styles.css` loads the font. */
const icon = (glyph: string): ReactNode => <i className={glyph} aria-hidden="true" />;

type MineRowEditing = NonNullable<MineListViewProps['groups'][number]['rows'][number]['editing']>;
type MineRowEditResult = Awaited<ReturnType<MineRowEditing['write']['onAssign']>>;
type MineDateInputOptions = Parameters<MineRowEditing['renderDateInput']>[0];
type MineDatePanelOptions = Parameters<NonNullable<MineRowEditing['renderDatePanelCell']>>[0];

/**
 * The due cell whole — the web's `MineDateCell`: `DateCell`'s words and ✕, and
 * the label button as the anchor the schedule panel hangs off. The + and ✕
 * show on row hover (`styles.css`, the web's `[data-date-plus]`/`[data-date-off]`).
 */
function MineDueCell({ options, onOpen }: { options: MineDatePanelOptions; onOpen(anchor: HTMLElement): void }) {
  const box = useRef<HTMLSpanElement | null>(null);
  const empty = options.value === '';
  return <span ref={box} style={{ display: 'inline-flex', minWidth: 0, maxWidth: '100%' }}>
    <DateCell
      due={{ kind: 'edit', value: empty ? null : options.value, said: options.said !== '' ? options.said : options.value, overdue: options.overdue }}
      labels={{ due: empty ? options.addLabel : options.accessibilityLabel, clearDate: options.clearLabel }}
      emptyGlyph={DATE_EMPTY} plusGlyph={DATE_PLUS} clearGlyph={DATE_CLEAR}
      onOpen={() => { const anchor = box.current?.querySelector('button') ?? box.current; if (anchor) onOpen(anchor); }}
      onClear={options.onClear}
      testID={options.testID}
    />
  </span>;
}

/**
 * The due cell's real date field — a copy of the web's `MineDateBox`
 * (`ListHost.tsx`): always mounted, focused (and its picker shown) when the
 * row opens it, saved on `change`, closed on blur. Unused while `renderDatePanelCell` (the schedule panel) is supplied.
 */
function MineDateBox(options: MineDateInputOptions) {
  const field = useRef<HTMLInputElement | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    const node = field.current;
    if (node !== null && options.open && !wasOpen.current) {
      node.focus();
      try { node.showPicker?.(); } catch { /* focused is enough: typing still works */ }
    }
    wasOpen.current = options.open;
  }, [options.open]);
  return <input
    // Remounted when the value moves under it — a clear or a refusal.
    key={options.value}
    ref={field}
    type="date"
    defaultValue={options.value}
    aria-label={options.accessibilityLabel}
    data-testid={options.testID}
    style={options.open
      ? { width: '100%', minWidth: 0, font: 'inherit', fontSize: '.78rem', color: 'var(--ink)', backgroundColor: 'transparent', border: 0, borderBottom: '1px solid var(--accent)', boxSizing: 'border-box' }
      : { position: 'absolute', width: 1, height: 1, padding: 0, border: 0, opacity: 0, pointerEvents: 'none' }}
    onChange={event => options.onCommit(event.currentTarget.value)}
    onBlur={options.onDismiss}
  />;
}

function keyOf(tenantId: number, taskId: number): string {
  return `${tenantId}:${taskId}`;
}

function parseKey(key: string): { tenantId: number; taskId: number } | null {
  const parts = key.split(':');
  if (parts.length !== 2) return null;
  const tenantId = Number(parts[0]);
  const taskId = Number(parts[1]);
  return Number.isFinite(tenantId) && Number.isFinite(taskId) ? { tenantId, taskId } : null;
}

/**
 * A space page's own facts — `SpaceMast::for()` as far as this device holds
 * them (`localProjection.ts`'s `spacePage()`), and whether the reader may
 * write to the board (`space_roles`).
 */
export interface SpacePage {
  tenantId: number;
  spaceId: number;
  name: string;
  face: SpaceFace;
  color: string | null;
  personal: boolean;
  pinned: boolean;
  /** Past one workspace only — the mast's workspace chip. */
  workspaceName: string | null;
  canEdit: boolean;
}

/** One board's folds, "hide empty sections" and put-away lanes — `DesktopWork.tsx`'s `MINE_BOARD_PREFS_KEY` entry. */
export interface MineBoardPrefs { collapsed: string[]; hideEmpty: boolean; lanes: Record<string, string[]> }

/** No folds, nothing hidden — one object, so a board never stored draws the same prefs every render. */
export const NO_BOARD_PREFS: MineBoardPrefs = Object.freeze({ collapsed: [], hideEmpty: false, lanes: {} }) as MineBoardPrefs;

const NO_PINNED: Card[] = [];

/** The web's `RENAME_CLICK_MS` (`ListHost.tsx`): a title click waits this long for a second one. */
const RENAME_CLICK_MS = 250;

/** The web's `renameTitle()` (`ListHost.tsx`): the title field answers F2 itself, so a double-click is delivered as one. */
function renameTitle(title: HTMLElement): void {
  title.focus();
  title.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
}

export function Mine({
  data, pinnedTasks = NO_PINNED, rows, labels, lensNote, onOpenTask, onOpenFocus, onCommand, onQuietCommand, busy, locale = desktopLocale(), today,
  onNarrow, onSort, onGroup, onClear, toolbar,
  selecting, picked, acting, deleting, onSelectingChange, onPickedChange, onActingChange, onDeletingChange,
  rowMenu, onRowMenu, rowPort, onMade, headerOnly = false, headerCounts, synced = true, online = false, open, onToggleBranch, space, onNotes, onActivity, onFiles, view = 'list', onView,
  boardPrefs = NO_BOARD_PREFS, onBoardPrefs, calendar, calendarFeedTransport, timeline, profileId, mast, onOpenSettings, onOpenAi, savedViews, db, revision, onChanged,
}: TaskNavigation & TaskGestures & {
  data: MyTasks; labels: WorkLabels;
  /** `pinnedCards()` — the reader's live pins, drawn as the list's "Pinned" band and left out of its groups. */
  pinnedTasks?: Card[];
  /**
   * A space page (3a): the web's `App/Mine` on `/spaces/{space}` — this list
   * scoped to one board, with the board's mast. Every top-level placement is
   * then `task.move` on that board (`minePlacement.ts`'s `board` surface),
   * never the reader's `task.place`. Absent: My tasks.
   */
  space?: SpacePage;
  /** The space page's Notes tab. */
  onNotes?(): void;
  /** The space page's Activity tab (A of the desktop Focus/Habits/Stats/Activity plan) — `route.space`. */
  onActivity?(): void;
  /** The online file cabinet for this board. */
  onFiles?(): void;
  headerOnly?: boolean;
  headerCounts?: { count: string; total: string | null };
  /**
   * The first sync has finished. Until then SQLite still fills and the count
   * reads "139+ tasks" — the web's `task_count_more` while the set is partial.
   */
  synced?: boolean;
  /**
   * A space page's masthead with its identity and access (A5,
   * `screens/SpaceMastHost.tsx`): handed the local masthead and where its
   * three parts land. Absent: the local masthead, nothing editable.
   */
  mast?(local: MastViewProps, draw: (parts: { heading: ReactNode; chips: ReactNode; actions: ReactNode }) => ReactNode): ReactNode;
  /** Which view draws the rows — the list or the board (3b); the host remembers it per space and for My tasks. */
  view?: MineView;
  onView?(view: MineView, mode?: CalendarMode): void;
  calendarFeedTransport?: Transport;
  db?: Db;
  revision?: number;
  onChanged?(): void;
  savedViews?(icon: (glyph: string) => ReactNode): ReactNode;
  /** "Showing :name only." — the rail's lens narrows this list; the web's `Toolbar` draws it here. */
  lensNote?: ReactNode;
  /** Roles, board counts and the personal boards — `localProjection.ts`'s one read per projection. */
  rows: MineRowFacts;
  /** `DesktopWork.tsx`'s own clock day — the row's quick due dates (`mineRowRules.ts`'s `quickDates`) are about it. */
  today: string;
  /** What the toolbar draws as chosen — the route's, which moves before `data` re-reads. Absent: `data`'s. */
  toolbar?: { narrow: MineNarrow; sorts: MineSortEntry[]; group: MineGroupBy };
  onNarrow(over: MineNarrow): void;
  /** The whole sort stack, in sequence — `MineSortStack`. */
  onSort(sorts: MineSortEntry[]): void;
  onGroup(group: MineGroupBy): void;
  onClear(): void;
  /**
   * The bulk bar's own mode, ticks, and in-flight/confirm flags — lifted to
   * `DesktopWork.tsx` (alongside its own `drafts`), because every command
   * this screen queues bumps a revision that UNMOUNTS this component until
   * the projection re-reads. Plain `useState` here reset to its initial
   * value after the FIRST ticked row's own command, undoing P2's "keep
   * selecting mode" before a multi-row act ever finished. See
   * `DesktopWork.tsx`'s own `mineBulk` for the survival mechanism.
   */
  selecting: boolean;
  picked: ReadonlySet<string>;
  acting: boolean;
  deleting: boolean;
  onSelectingChange(selecting: boolean): void;
  onPickedChange(updater: (was: ReadonlySet<string>) => ReadonlySet<string>): void;
  onActingChange(acting: boolean): void;
  onDeletingChange(deleting: boolean): void;
  /**
   * The one open row menu — which row, which panel or confirm, where — lifted
   * to `DesktopWork.tsx` with the bulk state for the same reason: a sync tick
   * unmounts this screen.
   */
  rowMenu: RowMenuState | null;
  onRowMenu(next: RowMenuState | null): void;
  /**
   * The unfolded branches, by `branchKey()` — lifted to `DesktopWork.tsx` with
   * the bulk state so a queued write does not shut them. Absent: each row
   * keeps its own fold.
   */
  open?: ReadonlySet<string>;
  onToggleBranch?(key: string): void;
  /** Roles, people, delete preview and the online verbs — absent in a preview with no session. */
  rowPort?: RowPort;
  /** Opens what a row's online verb made — a follow-up's "Open it", the note or space a task became. */
  onMade?(made: MadeRef): void;
  online?: boolean;
  /**
   * This board's folds, "hide empty sections" and put-away lanes — this device
   * only, kept by `DesktopWork.tsx` as a profile mark (`MINE_BOARD_PREFS_KEY`).
   * Absent: nothing folds or hides beyond this screen.
   */
  boardPrefs?: MineBoardPrefs;
  onBoardPrefs?(next: (was: MineBoardPrefs) => MineBoardPrefs): void;
  /**
   * The calendar (3d): the window the route names, this device's mode and
   * details, each drawn card's start date, and what stands above the grid.
   * Absent: no calendar is drawn.
   */
  calendar?: {
    window: CalendarWindow; prefs: MineCalendarPrefs; starts: Record<string, string>; notice?: ReactNode;
    /** The agenda's time blocks, and the workspace they are read from and written to. */
    blocks?: AgendaBlock[]; blockTenantId?: number | null;
    onWindow(window: CalendarWindow): void; onDetails(details: string[]): void;
  };
  /** The timeline's own facts (3f) — start dates, dependency links, the dates below the drawn sub-tasks. Absent: no timeline is drawn. */
  timeline?: MineTimelineFacts;
  /** The signed-in profile — the timeline's remembered choices are its own. */
  profileId?: string;
  /**
   * The My tasks gear (A5) — opens the personal board's own Settings dialog.
   * Absent: no gear is drawn, matching `space` being set (a board masthead
   * draws its own gear through `mast`, never this one).
   */
  onOpenSettings?: () => void;
  onOpenAi?(): void;
}) {
  const styles = useWorkStyles();
  const tokens = useTokens();
  const region = useRegion();
  const rowLabels = { ...taskRowLabels(locale), complete: labels.complete, reopen: labels.reopen, pending: labels.pending };
  const content = surfaceLabels(locale);
  const missing = missingHalves(data.scope, data.unknown);
  const setSelecting = onSelectingChange;
  const setPicked = onPickedChange;
  const setActing = onActingChange;
  const setDeleting = onDeletingChange;

  const priorityLabel = (value: string): string => (rowLabels.priorities as Record<string, string>)[value] ?? value;

  // ⚠️ CORE'S `Group.label` IS AN ENGLISH PLACEHOLDER — every shaping
  // function in `packages/core/view/mine.ts` says so in its own docblock —
  // and this is the screen re-localizing it, the same split `LABELS` and
  // `NO_SECTION_LABEL` there call for. The shared `mine-group-heading` covers the
  // rest (stamp buckets, due windows, creator); a priority,
  // assignee, label or space NAME is the team's own data and has no
  // translation to go back through.
  const groupHeading = (group: MyTasks['groups'][number]): string => {
    const key = group.key as string;

    if (data.group === 'date') return content.groups[key as keyof typeof content.groups] ?? group.label;
    if (data.group === 'assignee' && key === 'assignee:none') return labels.mineUnassigned;
    if (data.group === 'label' && key === 'label:none') return labels.mineNoLabel;
    if (data.group === 'section' && key.startsWith('nosection:')) return mineWords.unsectioned;
    if (data.group === 'section' && key === 'assigned') return mineWords.assigned;
    // A field grouping: the answer itself, but a checkbox's and the unanswered bucket's words are this locale's.
    if (key === 'field:none') return mineWords.fieldNoAnswer;
    if (key.startsWith('field=') && data.fields.find(field => `field.${field.id}` === data.group)?.type === 'checkbox') {
      return key === 'field=1' ? mineWords.fieldYes : mineWords.fieldNo;
    }

    // creator / created / modified / completed / due buckets and the rest: the shared words.
    return localizedHeading(group, data.group, locale, data.fields);
  };

  // Folds, hidden empty sections and put-away lanes: this board, this device.
  const { collapsed, hideEmpty } = boardPrefs;
  const hiddenLanes = boardPrefs.lanes[data.group] ?? NO_BOARD_PREFS.collapsed;
  const setCollapsed = (next: string[]): void => onBoardPrefs?.(was => ({ ...was, collapsed: next }));
  const setHideEmpty = (next: boolean): void => onBoardPrefs?.(was => ({ ...was, hideEmpty: next }));
  const setHiddenLanes = (next: string[]): void => onBoardPrefs?.(was => ({ ...was, lanes: { ...was.lanes, [data.group]: next } }));
  const folded = (key: string): boolean => key !== 'assigned' && collapsed.includes(key);
  // Every row on screen in reading order, an open branch's children right
  // under their parent — the web's `visibleIds` (`ListHost.tsx`): a child has
  // no tick, but select-all and a shift-range sweep it, so a bulk act hits it.
  // A folded group's rows are not on screen.
  const reachable = useMemo(
    () => data.groups.filter((group) => !folded(String(group.key))).flatMap((group) => group.cards.flatMap((card) => [
      keyOf(card.tenantId, card.id),
      ...(open?.has(branchKey(card)) ? (data.children[keyOf(card.tenantId, card.id)] ?? []).map((kid) => keyOf(kid.tenantId, kid.id)) : []),
    ])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `folded` reads `collapsed`.
    [data.groups, data.children, open, collapsed],
  );
  const allPicked = reachable.length > 0 && reachable.every((key) => picked.has(key));

  // D3: a tick whose row left the view — the scope/narrow/sort/group/
  // workspace chip all rebuild `data.groups`, and `reachable` with it — is
  // dropped, so the count, the pickers' `ownsPickers` gate and an act all
  // read the SAME set. Groups do not fold here (`MineSectionHead`'s own
  // stage-1 note applies too); shutting a branch drops its children's ticks.
  useEffect(() => {
    const reachableSet = new Set(reachable);
    setPicked((was) => {
      let changed = false;
      const next = new Set<string>();
      for (const key of was) {
        if (reachableSet.has(key)) next.add(key); else changed = true;
      }
      return changed ? next : was;
    });
  }, [reachable]);

  // The last row a plain click landed on — a shift-click extends the range
  // from here, the same anchor `useMineSelection.ts`'s own `pick()` keeps.
  const anchor = useRef<string | null>(null);
  // Tracked off `window` rather than read from the press — `Pressable.onPress`
  // is deliberately zero-argument (no SyntheticEvent crosses into a Tier A
  // component, and this row is built on the same primitive), the identical
  // reason the web's own `useMineSelection.ts` tracks Shift this way.
  const shiftHeld = useRef(false);

  useEffect(() => {
    function onKeyChange(event: KeyboardEvent): void {
      if (event.key === 'Shift') shiftHeld.current = event.type === 'keydown';
    }
    // ⚠️ AND ON BLUR — alt-tabbing away while Shift is physically held never
    // fires its own `keyup` in this window, so without this the very next
    // click back here would still read as a shift-click. `useMineSelection.ts`
    // gets the identical fix alongside this one.
    function onBlur(): void {
      shiftHeld.current = false;
    }
    window.addEventListener('keydown', onKeyChange);
    window.addEventListener('keyup', onKeyChange);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyChange);
      window.removeEventListener('keyup', onKeyChange);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const exitSelecting = useCallback(() => {
    setSelecting(false);
    setPicked(() => new Set());
    anchor.current = null;
  }, []);

  // Escape clears the selection — `useMineSelection.ts`'s own binding, bound
  // only while selecting is actually on. ⚠️ ON `window`, NOT `document`: it
  // must hear Escape AFTER the toolbar's document listener, which answers
  // (`preventDefault()`) an Escape that closed a panel.
  useEffect(() => {
    if (!selecting) return undefined;
    function onKeyDown(event: KeyboardEvent): void {
      // A picker's own popup answers Escape first and calls
      // `preventDefault()` on the way out (`MineInlinePicker`'s close);
      // this binding must not also clear the whole selection underneath it.
      if (event.key === 'Escape' && !event.defaultPrevented) exitSelecting();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selecting, exitSelecting]);

  // The bulk bar's pinned strip spans the list's column, not the window: from
  // `left: 0` it centred on the whole window and slid under the sidebar.
  const [barBox, setBarBox] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const list = selecting ? document.querySelector('.tasks-mine-list') : null;
    if (!list) return undefined;
    const measure = (): void => { const box = list.getBoundingClientRect(); setBarBox({ left: box.left, width: box.width }); };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(list);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [selecting, view]);

  const toggleKey = useCallback((key: string) => {
    setPicked((was) => {
      const next = new Set(was);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  /**
   * A row's own tick was pressed. Shift-range when Shift is currently held
   * AND a plain click has already set the anchor; a single toggle otherwise
   * — `useMineSelection.ts`'s own `pick()`, ported without its 200-row cap
   * (no bulk endpoint here to overload; each act is its own queued command).
   */
  const pick = useCallback((key: string) => {
    const extending = shiftHeld.current && anchor.current !== null;
    if (extending) {
      const from = reachable.indexOf(anchor.current as string);
      const to = reachable.indexOf(key);
      if (from !== -1 && to !== -1) {
        const lo = Math.min(from, to);
        const hi = Math.max(from, to);
        const run = reachable.slice(lo, hi + 1);
        // The range takes the state of the row just clicked, never toggled
        // independently — the same rule `useMineSelection.ts` ports.
        const wanted = !picked.has(key);
        setPicked((was) => {
          const next = new Set(was);
          for (const id of run) {
            if (wanted) next.add(id); else next.delete(id);
          }
          return next;
        });
      }
      // The anchor does not move on a shift-click, so shrinking a range
      // (shift-clicking a nearer row) stays possible.
      return;
    }
    anchor.current = key;
    toggleKey(key);
  }, [reachable, picked, toggleKey]);

  // ⚠️ `task_ids` TRAVELS IN READING ORDER, NOT TICK ORDER —
  // `useMineSelection.ts`'s own `orderedPickedIds()`, ported: every reachable
  // ticked key first, in `reachable`'s own order, then whatever is left of
  // `picked` (nothing, now that the effect above prunes a key the instant it
  // stops being reachable — kept anyway so this function still answers
  // something sane if that ever changes).
  const orderedPicked = useCallback((): string[] => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const key of reachable) {
      if (picked.has(key)) { ordered.push(key); seen.add(key); }
    }
    for (const key of picked) if (!seen.has(key)) ordered.push(key);
    return ordered;
  }, [reachable, picked]);

  // Every card on screen, keyed the same way `picked` is — how the pickers
  // below find a ticked row's own tenant and board.
  const cardsById = useMemo(() => {
    const map = new Map<string, MyTasks['groups'][number]['cards'][number]>();
    for (const group of data.groups) for (const card of group.cards) map.set(keyOf(card.tenantId, card.id), card);
    // A child is a menu target too — its ⋯ and right-click find it here.
    for (const kids of Object.values(data.children)) for (const card of kids) map.set(keyOf(card.tenantId, card.id), card);
    // A pinned row's ⋯ finds its card here too.
    for (const card of pinnedTasks) map.set(keyOf(card.tenantId, card.id), card);
    return map;
  }, [data.groups, data.children, pinnedTasks]);

  const pickedCards = useMemo(
    () => [...picked].map((key) => cardsById.get(key)).filter((card): card is NonNullable<typeof card> => card != null),
    [picked, cardsById],
  );

  // ── The row menu. One open at a time (`rowMenu` is a single value), its
  // facts read when it opens, drawn once as a fixed panel — the shared row
  // draws its own ⋯ (`[data-row-menu-for]`). ONE delegated listener on the
  // list for right-click and the keyboard.
  const words = taskDetailLabels(locale);
  const listRef = useRef<HTMLElement | null>(null);
  const menuKey = rowMenu?.key ?? null;
  const menuCard = menuKey ? cardsById.get(menuKey) : undefined;
  // Re-read on every projection too (`data` is a new object per revision).
  // The old facts stay drawn until the new ones land.
  const rowFacts = useRowMenuFacts(menuKey, menuCard, rowPort, () => onRowMenu(null), data);

  const listNest = (window as { TasksListNest?: { offer(element: Element): MineNestOffer | null; apply(id: number, direction: 'in' | 'out'): void } }).TasksListNest;
  const menuButton = (key: string): HTMLElement | null => {
    const id = cardsById.get(key)?.id;
    return id === undefined ? null : listRef.current?.querySelector<HTMLElement>(`[data-row-menu-for="${id}"]`)
      // The pinned band's rows are Home's row, whose ⋯ carries no id of its own.
      ?? listRef.current?.querySelector<HTMLElement>(`[data-pinned-band] [data-task-row][data-task-id="${id}"] [data-row-menu]`) ?? null;
  };

  /** Viewport coordinates: under the ⋯, or at the pointer — see {@link placeFor}. */
  const openRowMenu = (key: string, pointer?: { x: number; y: number }): void => {
    const rect = pointer ? null : menuButton(key)?.getBoundingClientRect();
    const anchor: RowMenuAnchor = pointer
      ? { left: pointer.x, right: pointer.x, top: pointer.y, bottom: pointer.y, pointer: true }
      : rect
        ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, pointer: false }
        : { left: 0, right: document.documentElement.clientWidth, top: 0, bottom: 0, pointer: false };
    // The first guess at the panel's height; the panel measures itself once drawn (`onMeasure`).
    onRowMenu({ key, stage: 'menu', place: placeFor(anchor, 380), anchor });
  };

  /** The drawn panel's real height: re-placed against the same anchor when that moves it. */
  const measured = (height: number): void => {
    if (!rowMenu?.anchor) return;
    const place = placeFor(rowMenu.anchor, height);
    if (JSON.stringify(place) !== JSON.stringify(rowMenu.place)) onRowMenu({ ...rowMenu, place });
  };

  /** The row's read-only title, for the menu's Rename — none where the row draws no renameable title. */
  const renameField = (key: string): HTMLElement | null =>
    menuButton(key)?.closest('[data-task-row]')?.querySelector<HTMLElement>('[data-mine-task-name-cell] [data-mine-title][readonly]') ?? null;

  const closeRowMenu = (restore: boolean): void => {
    const key = menuKey;
    onRowMenu(null);
    // Back to the row's own ⋯.
    if (restore && key) menuButton(key)?.focus();
  };

  const panelOpen = rowMenu !== null && !['milestone', 'note', 'space', 'delete'].includes(rowMenu.stage);

  // A fixed panel does not follow its row: a scroll, or a re-read that moves
  // the row, closes it.
  const menuAt = useRef<{ key: string; index: number } | null>(null);
  useEffect(() => {
    if (!panelOpen || menuKey === null) { menuAt.current = null; return; }
    const index = reachable.indexOf(menuKey);
    if (menuAt.current?.key === menuKey && menuAt.current.index !== index) { menuAt.current = null; onRowMenu(null); return; }
    menuAt.current = { key: menuKey, index };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `onRowMenu` is DesktopWork's setter
  }, [panelOpen, menuKey, reachable]);

  // ...and so does anything that shifts the row it was opened against — a
  // notice or a bar appearing above it. Checked after every render.
  const rowTop = useRef<{ key: string; top: number } | null>(null);
  useEffect(() => {
    const card = panelOpen && menuKey !== null ? cardsById.get(menuKey) : undefined;
    const top = card === undefined ? undefined
      : listRef.current?.querySelector(`[data-task-row][data-tenant-id="${card.tenantId}"][data-task-id="${card.id}"]`)?.getBoundingClientRect().top;
    if (top === undefined || menuKey === null) { rowTop.current = null; return; }
    if (rowTop.current?.key === menuKey && rowTop.current.top !== top) { rowTop.current = null; onRowMenu(null); return; }
    rowTop.current = { key: menuKey, top };
  });

  useRowMenuDismiss(panelOpen, () => onRowMenu(null));

  // ── The shared list. Core grouped and sorted; `mineList.ts` restates each
  // card as the web's row. Every callback finds its card by the task id.
  const halted = !!busy || acting;
  const mineWords = mineLabels(locale);
  // The band's rows are Home's: the same row model, with no parent titles read for this list.
  const pinnedFacts: HomeRowFacts = {
    today, clock: region.clock, words: homeLabels(locale), parents: rows.parents ?? new Map(),
    canEdit: card => onCommand !== undefined && card.canEdit !== false,
  };
  const listWords: MineListWords = {
    columns: mineWords.columns,
    priorities: rowLabels.priorities, onlyMe: labels.mineRowOnlyMe, onBoards: labels.mineRowOnBoards,
    subtaskOf: mineWords.subtaskOf,
    yes: mineWords.fieldYes, no: mineWords.fieldNo,
  };
  // ── The due panel: task detail's own `TaskSchedule` in a popover under the
  // row's due cell — the web's `MineDateCell` + `SchedulePickerHost`. OK queues
  // one `task.schedule`; a refusal keeps the panel and its edit (one toast).
  const [due, setDueState] = useState<{ key: string; data: ScheduleData; anchor: HTMLElement; panel: SchedulePanel; saved(day: string): void } | null>(null);
  const [, follow] = useState(0);
  const dueBox = useRef<HTMLDivElement | null>(null);
  // The panel in force as of the last write, not the last render — a save's
  // answer can land between another row's open and its render.
  const dueNow = useRef(due);
  const setDue = (next: typeof due): void => { dueNow.current = next; setDueState(next); };
  const openDue = (card: Card, options: MineDatePanelOptions, anchor: HTMLElement): void => {
    const key = keyOf(card.tenantId, card.id);
    void (rowPort?.schedule(card) ?? Promise.resolve({ startDate: null, reminderOffsetMinutes: null })).then(more => {
      const base = scheduleOf({ card, ...more });
      setDue({ key, data: { card, ...more }, anchor, saved: options.onPanelSaved, panel: { base, draft: { ...base }, hint: null, lastTime: base.due_time } });
    });
  };
  // A press outside cancels; a scroll or resize re-places it (`SchedulePickerHost`'s own pair).
  useEffect(() => {
    if (due === null) return undefined;
    const away = (event: MouseEvent): void => {
      const target = event.target;
      if (target instanceof Node && !dueBox.current?.contains(target) && !due.anchor.contains(target)) setDue(null);
    };
    const moved = (): void => follow(tick => tick + 1);
    document.addEventListener('mousedown', away, true);
    document.addEventListener('scroll', moved, true);
    window.addEventListener('resize', moved);
    return () => {
      document.removeEventListener('mousedown', away, true);
      document.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', moved);
    };
  }, [due]);
  const dueCard = due === null ? undefined : cardsById.get(due.key);
  const duePanel = due !== null && dueCard !== undefined && onCommand !== undefined && due.anchor.isConnected && (() => {
    const box = due.anchor.getBoundingClientRect();
    const shut = (): void => { due.anchor.focus(); setDue(null); };
    return <div ref={dueBox} data-mine-due-panel=""
      style={{
        position: 'fixed', zIndex: 40, overflowY: 'auto', padding: 8, boxSizing: 'border-box',
        background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 10, boxShadow: '0 8px 20px rgba(0,0,0,.14)',
        ...placeFor({ left: box.left, right: box.right, top: box.top, bottom: box.bottom, pointer: true }, 460),
      }}>
      <TaskSchedule bare data={{ ...due.data, card: dueCard }} today={today} locale={locale} busy={halted} panel={due.panel}
        onPanel={next => (next === undefined ? shut() : setDue({ ...due, panel: next }))}
        onCommand={command => void Promise.resolve(onCommand(command)).then(ok => {
          if (ok === false) return;
          if (command.type === 'task.schedule' && 'due_date' in command.schedule) due.saved(command.schedule.due_date ?? '');
          // Only while this panel is still the open one — a second row's
          // panel opened meanwhile keeps both itself and its focus.
          if (dueNow.current?.key !== due.key) return;
          due.anchor.focus();
          setDue(null);
        })} />
    </div>;
  })();

  const editing = onCommand && rowEditing(onCommand);
  // What pressing a row — or a card — does.
  const toggleDone = onCommand && ((card: Card) => {
    if (halted) return;
    const completing = !card.done;
    void Promise.resolve(onCommand({ type: completing ? 'task.complete' : 'task.reopen', tenantId: card.tenantId, taskId: card.id })).then(ok => {
      if (ok !== false && completing) offerCompleteOpenSubtasks(card, rowPort && (c => rowPort.openChildren(c)), onCommand, locale);
    });
  });
  const openCard = (card: Card): void => onOpenTask({ tenantId: card.tenantId, taskId: card.id });
  const toggleRowMenu = onCommand && ((card: Card) => {
    const key = keyOf(card.tenantId, card.id);
    if (menuKey === key) closeRowMenu(true); else openRowMenu(key);
  });
  // The board's own `canEdit` (`space_roles`) gates what writes to the board as a whole.
  const arranges = onCommand !== undefined && (space?.canEdit ?? true);
  // `list.blade.php`'s `$mayDrag`: manual order, grouped by section.
  const manual = arranges && data.group === 'section' && data.sorts.length === 0;
  // The "Pinned" band holds a pin on the list; below it the task is not repeated (one row per task id).
  const bandKeys = new Set(view === 'list' ? pinnedTasks.map(card => keyOf(card.tenantId, card.id)) : []);
  const listed = bandKeys.size === 0 ? data : {
    ...data,
    groups: data.groups.map(group => ({ ...group, cards: group.cards.filter(card => !bandKeys.has(keyOf(card.tenantId, card.id))) })),
  };
  const list = mineListGroups(listed, {
    today, locale, words: listWords, facts: rows, heading: groupHeading, spaceCanEdit: space?.canEdit,
    hooks: {
      selecting,
      manual,
      disabled: halted,
      picked: card => picked.has(keyOf(card.tenantId, card.id)),
      onPick: card => { if (!halted) pick(keyOf(card.tenantId, card.id)); },
      onToggleDone: toggleDone,
      onOpenTask: openCard,
      onHeldBack: onQuietCommand && (card => { void onQuietCommand({ type: 'task.flags', tenantId: card.tenantId, taskId: card.id, flags: { snoozed_until: null, parked: false } }); }),
      onRowMenu: toggleRowMenu,
      editing,
      expanded: open && (card => open.has(branchKey(card))),
      onToggleExpanded: onToggleBranch && (card => onToggleBranch(branchKey(card))),
    },
  });
  const vocabulary: MineListViewProps['vocabulary'] = { ...mineWords.vocabulary, pending: '' };
  // `data.workspaces` is only populated past one workspace. Collaborators
  // show once a drawn task is off the reader's own board — `$hasAssignedTasks`.
  const onOwnBoard = new Set(data.taskSections.filter(row => row.onBoard).map(row => `${row.tenantId}:${row.id}`));
  // A board's assignee and collaborators open drawn once two people can hold a task there (`SpaceController`'s `columnOrder`).
  const spacePeople = space ? viewersOf(rows.people.get(space.tenantId) ?? [], space.spaceId) : [];
  const baseColumns = mineListColumns(listWords, data.workspaces.length > 0, data.fields,
    space ? spacePeople.length > 1
      : data.groups.some(group => group.cards.some(card => !onOwnBoard.has(`${card.tenantId}:${card.id}`))), space !== undefined);
  const columnSpaceId = space?.spaceId ?? 0;
  const [columnChoice, setColumnChoice] = useState<{ scope: number; keys: { key: string; hidden: boolean }[] } | null>(null);
  useEffect(() => {
    if (!online || !calendarFeedTransport) return;
    let live = true;
    void calendarFeedTransport({ method: 'GET', path: '/api/v1/preferences/columns', query: { space_id: String(columnSpaceId) }, headers: { Accept: 'application/json' } })
      .then(answer => {
        const body = answer.body as { columns?: { key: string; hidden: boolean }[] } | null;
        if (live && answer.status === 200 && Array.isArray(body?.columns)) setColumnChoice({ scope: columnSpaceId, keys: body.columns });
      }).catch(() => undefined);
    return () => { live = false; };
  }, [calendarFeedTransport, columnSpaceId, online]);
  const arrangedColumns = columnChoice?.scope === columnSpaceId ? columnChoice.keys : [];
  const positions = new Map(arrangedColumns.map((entry, index) => [entry.key, { index, hidden: entry.hidden }]));
  const columns = baseColumns.map(column => ({ ...column, hidden: positions.get(column.key)?.hidden ?? column.hidden }))
    .sort((a, b) => (a.locked ? -1 : b.locked ? 1 : (positions.get(a.key)?.index ?? 999) - (positions.get(b.key)?.index ?? 999)));
  function arrangeColumns(next: MineColumn[]): void {
    const keys = next.slice(1).map(({ key, hidden }) => ({ key, hidden }));
    setColumnChoice({ scope: columnSpaceId, keys });
    if (!online || !calendarFeedTransport) return;
    void calendarFeedTransport({ method: 'PATCH', path: '/api/v1/preferences/columns', headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: { space_id: columnSpaceId, columns: keys } })
      .then(answer => { if (answer.status >= 300) flash(t('save_failed'), 'danger'); })
      .catch(() => flash(t('save_failed'), 'danger'));
  }
  const columnSortKey = (key: string): MineSort | null => key === 'due' ? 'when' :
    (['title', 'priority', 'assignee', 'label', 'space', 'workspace'].includes(key) || /^field\.\d+$/.test(key) ? key as MineSort : null);
  const shownColumns = columns.map(column => {
    const sortKey = columnSortKey(column.key);
    const currentSort = sortKey === null ? undefined : data.sorts.find(entry => entry.key === sortKey);
    return { ...column, sortable: sortKey !== null, groupable: ['assignee', 'label', 'space'].includes(column.key),
      sort: sortKey === null ? null : {
        current: currentSort?.direction ?? null,
        asc: { href: `#column-sort-${column.key}-asc`, label: t('desktop_sort_ascending') },
        desc: { href: `#column-sort-${column.key}-desc`, label: t('desktop_sort_descending') },
        clearHref: currentSort ? '#column-sort-clear' : null, clearLabel: t('desktop_sort_clear'),
      },
      group: ['assignee', 'label', 'space'].includes(column.key) ? { isGrouped: data.group === column.key, href: `#column-group-${column.key}`, label: t('group'), icon: 'fas fa-layer-group' } : null,
    };
  });
  useEffect(() => {
    if (!online || !calendarFeedTransport) return;
    setLinkTitleRequest(async url => {
      const answer = await calendarFeedTransport({ method: 'POST', path: '/api/v1/links/title', headers: { Accept: 'application/json' }, body: { url } });
      const found = answer.body as { title?: string | null; url?: string | null } | null;
      return answer.status === 200 && found?.title ? { title: found.title, url: found.url || url, host: hostOf(found.url || url) } : null;
    });
    return () => setLinkTitleRequest(null);
  }, [online, calendarFeedTransport]);
  const columnMenu: NonNullable<MineListViewProps['columnMenu']> = column => ({
    icon,
    renderLink: (href, content, options) => <a href={href} title={options?.title} data-testid={options?.testID} onFocus={options?.onFocus} onBlur={options?.onBlur}
      onClick={event => { event.preventDefault(); if (href === '#column-sort-clear') onSort([]); else if (href.startsWith('#column-group-')) onGroup(href.slice(14) as MineGroupBy);
        else { const match = /^#column-sort-(.+)-(asc|desc)$/.exec(href); const key = match && columnSortKey(match[1]); if (key && match) onSort([{ key, direction: match[2] as 'asc' | 'desc' }]); } }}>{content}</a>,
    vocabulary: { sort: t('sort'), group: t('group'), moveColumn: t('move_column'), moveLeft: t('move_column_left'), moveRight: t('move_column_right'), hideColumn: t('hide_column') },
    columnOptionsLabel: t('column_options', { name: column.label }),
    moveState: mineColumnMoveStates(shownColumns.slice(1))[column.key],
    onMove: column.locked ? undefined : direction => arrangeColumns([shownColumns[0], ...moveColumn(shownColumns.slice(1), column.key, direction === 'left' ? -1 : 1)]),
    onHide: column.locked ? undefined : () => arrangeColumns([shownColumns[0], ...setColumnHidden(shownColumns.slice(1), column.key, true)]),
  });

  // ── A section's `+ Add task` row and its draft — `ListHost.tsx`'s
  // `renderAddRow()` over the web's own `MineAddTaskRow`/`MineComposerRow`
  // and the web's own composer state (`useMineComposer`): section grouping
  // only, never the assigned arm, and only the personal board's own tenant —
  // a create lands on that board, so another workspace's group offers no row.
  // The title is stored as typed (`parsed`), as `TaskController::store` does.
  const addable = (key: string): boolean =>
    arranges && data.personalBoard !== null && data.group === 'section' && key !== 'assigned'
    && Number(key.split(':')[1]) === data.personalBoard.tenantId;
  const composer = useMineComposer({
    sectionIdOf: key => (sectionOf(key) == null ? null : String(sectionOf(key))),
    onCreated: () => {},
    create: async ({ sectionId, title, sourceUrl }) => {
      const board = data.personalBoard;
      if (!onCommand || board === null) return null;
      const ok = await onCommand({
        type: 'task.create', tenantId: board.tenantId,
        task: { title, spaceId: board.spaceId, sectionId: sectionId === null ? null : Number(sectionId),
          parsed: true, due_date: null, due_time: null, duration_minutes: null, priority: null, source_url: sourceUrl },
      });
      return ok === false ? null : { taskId: null };
    },
  });
  const { draft, openComposer } = composer;
  const renderAddRow = (group: MineListViewProps['groups'][number]): ReactNode => {
    const open = draft !== null && draft.groupKey === group.key;
    return <>
      {open && <MineComposerRow
        placeholder={mineWords.newTask}
        accessibilityLabel={vocabulary.tasksField ?? ''}
        columns={columns.slice(1)}
        value={draft.title}
        busy={draft.busy}
        focusToken={draft.focusToken}
        onChangeText={composer.onChangeTitle}
        onSubmit={composer.submit}
        onClose={composer.closeComposer}
        onPaste={composer.onPaste}
        confirmLabel={mineWords.addTask}
        testID={`mine-list-composer-${group.key}`}
      />}
      <MineAddTaskRow label={mineWords.addTask} icon={icon} onPress={() => openComposer(group.key)} hidden={open}
        testID={`mine-list-add-task-${group.key}`} />
    </>;
  };

  // ── Row drag — the web's own `rowDrag.ts` over this list, and
  // `useMineRowMove.ts`'s arithmetic. A top-level drop or Alt+↑/↓ queues
  // `task.place` with the neighbours it landed between; a sub-task among its
  // siblings queues `task.move` on its board (the web's `/items/{id}/move`);
  // crossing a parent boundary is the server's reparent, online only. The
  // order is drawn from a plan at once — CUMULATIVE, so a second move before
  // the re-read keeps the first — and dropped when the re-read lands with
  // nothing left in flight; a refusal puts the order back.
  const [plan, setPlan] = useState<MineRowPlan | null>(null);
  const planRef = useRef(plan);
  const moving = useRef(0);
  const takePlan = (next: MineRowPlan | null): void => { planRef.current = next; setPlan(next); };
  useEffect(() => { if (moving.current === 0) takePlan(null); }, [data]);
  // The region must be on the document before the first announcement.
  useEffect(() => { ensureLiveRegion(); }, []);
  // `ListHost.tsx`'s `buildGroups()`: a fold empties the rows (and the add
  // row) rather than hiding them, so the window counts what is drawn; "hide
  // empty sections" drops the ones that ARE empty, never one a fold emptied.
  const drawnGroups = withPlan(list.groups, plan)
    .filter(group => !hideEmpty || group.rows.length > 0)
    .map(group => (folded(group.key) ? { ...group, rows: [] } : addable(group.key) ? { ...group, hasAdd: true } : group));
  /** A bare row id back to its card — the engine names rows by `data-mine-row-for` alone. */
  const cardOf = (id: string | null): Card | undefined => {
    if (id === null) return undefined;
    for (const card of list.byKey.values()) if (String(card.id) === id) return card;
    return undefined;
  };
  const sectionOf = sectionOfKey;
  const roleOf = (key: string): MineRowGroupRef['role'] =>
    sectionOf(key) !== undefined ? 'section' : data.group === 'section' ? 'foreign' : 'bucket';
  const topGroups: MineRowGroupRef[] = drawnGroups.map(group => ({
    key: group.key,
    name: group.section.name,
    sectionId: sectionOf(group.key) == null ? null : String(sectionOf(group.key)),
    role: roleOf(group.key),
    collapsed: false,
    ids: group.rows.map(row => String(row.id)),
  }));
  // `ListHost.tsx`'s `childMoveGroups`: each row's sub-tasks are a real group,
  // in its parent's section and with its parent's role.
  const moveGroups: MineRowGroupRef[] = [...topGroups, ...drawnGroups.flatMap(group => group.rows.map(row => ({
    key: `children:${row.id}`,
    sectionId: sectionOf(group.key) == null ? null : String(sectionOf(group.key)),
    role: roleOf(group.key),
    collapsed: row.expanded !== true,
    ids: row.children.map(child => String(child.id)),
  })))];
  const sectionIdOf = (group: MineRowGroupRef): number | null => (group.sectionId === null ? null : Number(group.sectionId));

  // ── A board's sections (3c) — `useMineSections.ts`'s verbs, each one a
  // queued `section.*` drawn at once. The board is the space on a space page,
  // the personal board on My tasks; a reader who may not arrange it gets none.
  const S = mineWords.sections;
  const sectionBoard = arranges && data.group === 'section' ? data.personalBoard : null;
  const sectionWrite = async (command: DesktopCommand): Promise<boolean> => !!onCommand && (await onCommand(command)) !== false;
  const sectionVerbs: MineBoardSections | undefined = sectionBoard === null ? undefined : {
    rename: (sectionId, name) => sectionWrite({ type: 'section.rename', tenantId: sectionBoard.tenantId, sectionId, name }),
    reorder: (sectionIds) => sectionWrite({ type: 'section.reorder', tenantId: sectionBoard.tenantId, spaceId: sectionBoard.spaceId, sectionIds }),
    add: (name) => sectionWrite({ type: 'section.create', tenantId: sectionBoard.tenantId, spaceId: sectionBoard.spaceId, name }),
  };
  const [asking, setAsking] = useState<{ anchorId: number; before: boolean } | null>(null);
  // Item 3: the web Sections pane's own "done section" checkbox — reset per ask,
  // the same shape `sectionsDraft.isDone` is in `SpaceSettingsPanes.tsx`.
  const [askDone, setAskDone] = useState(false);
  const [binning, setBinning] = useState<number | null>(null);
  const [duplicating, setDuplicating] = useState<{ sectionId: number; name: string; where: MineSectionDuplicateWhere } | null>(null);
  const wipChoices = [{ value: null, label: S.wipNone }, ...MINE_WIP_CHOICE_VALUES.map(count => ({ value: count, label: S.wipN(count) }))];
  const foldable = drawnGroups.filter(group => group.key !== 'assigned').map(group => group.key);
  /**
   * A heading dropped into place — `useMineSections`' `reorderSections()`
   * arithmetic, sent as one `section.reorder`.
   *
   * ⚠️ THROUGH A REF, `ListHost.tsx`'s own fix: the list is windowed, and the
   * heading that armed the engine may have scrolled out and unmounted, leaving
   * its last closure — over a stale group order — registered. Every heading
   * gets the one stable function, and it reads this render's order.
   */
  const dropRef = useRef<(drop: { groupKey: string; toIndex: number }) => void>(() => undefined);
  dropRef.current = (drop) => {
    const keys = drawnGroups.map(group => group.key);
    const next = moveSectionTo(keys, drop.groupKey, drop.toIndex);
    const ids = sectionIdsInOrder(drawnGroups.map(group => ({ key: group.key, sectionId: sectionOf(group.key) == null ? null : String(sectionOf(group.key)) })), next);
    if (!sameGroupOrder(keys, next) && ids.length > 0) void sectionVerbs?.reorder(ids);
  };
  const dropSection = useCallback((drop: { groupKey: string; toIndex: number }) => { dropRef.current(drop); }, []);
  const headingProps = (group: MineListViewProps['groups'][number]): Partial<MineSectionHeadProps> => {
    const id = sectionOf(group.key);
    const real = typeof id === 'number' && sectionBoard !== null;
    return {
      ...(group.hasAdd === true ? { onAddTask: () => openComposer(group.key), addTaskLabel: mineWords.sectionAddTask } : {}),
      collapsed: folded(group.key),
      onToggleCollapse: () => setCollapsed(folded(group.key) ? collapsed.filter(key => key !== group.key) : [...collapsed, group.key]),
      collapseToggleLabel: S.collapse,
      hideEmpty,
      onToggleHideEmpty: () => setHideEmpty(!hideEmpty),
      onFoldAllSections: open => setCollapsed(open ? [] : foldable),
      menuButtonLabel: S.menu.menu,
      menuLabels: S.menu,
      ...(real ? {
        canArrange: true,
        canDrag: true,
        dragHint: S.dragHint,
        pointerIsCoarse: false,
        renameFieldLabel: S.nameLabel,
        onRenameCommit: async (name: string) => ({ ok: await sectionVerbs!.rename(id, name) }),
        wipChoices,
        onAddSection: (before: boolean) => { setAskDone(false); setAsking({ anchorId: id, before }); },
        // The badge draws what core stored — the server's clamp, applied locally.
        onSetWipLimit: async (limit: number | null) => (await sectionWrite({ type: 'section.limit', tenantId: sectionBoard.tenantId, sectionId: id, limit })
          ? { ok: true, limit: limit === null || limit < 1 ? null : Math.min(50, limit) } : { ok: false }),
        onDeleteSection: () => setBinning(id),
        // The web offers a copy on a space page only (`/mine` has no destinations).
        // ponytail: this board or a new one; another board needs a writable-boards list the feed does not carry.
        canDuplicate: space !== undefined,
        hasOtherSpace: false,
        onDuplicate: (where: MineSectionDuplicateWhere) => setDuplicating({ sectionId: id, name: group.section.name, where }),
      } : {}),
    };
  };
  /** Queue one move, drawing `next` at once and putting the order back on a refusal. */
  const queueMove = (next: MineRowPlan, command: DesktopCommand): void => {
    if (!onCommand) return;
    const was = planRef.current;
    const merged = { ...(was ?? {}), ...next };
    takePlan(merged);
    moving.current += 1;
    void Promise.resolve(onCommand(command)).then(ok => {
      moving.current -= 1;
      if (ok === false && planRef.current === merged) takePlan(was);
    });
  };
  /** One placement between two rows, by their bare ids — the list's drop and keys, and the board's card drop. */
  const placeCommand = (card: Card, sectionId: number | null, after: string | null, before: string | null, onBoard: boolean): DesktopCommand => {
    // ponytail: a neighbour still unsent in ANOTHER workspace is left out —
    // the queue resolves a local id within the command's own workspace.
    const anchor = (id: string | null): number | null => {
      const other = cardOf(id);
      return other && (other.id > 0 || other.tenantId === card.tenantId) ? other.id : null;
    };
    const afterId = anchor(after);
    const beforeId = anchor(before);
    // A space's top-level rows are the board's too — `/items/{id}/move` with its `space_id`.
    // A sibling order is a board's — `task.move` naming THE PAGE'S personal
    // board, whatever the sub-task's own home, as `minePlaceWrite()` posts
    // it: a child off that board is the server's refusal, never a reorder
    // of a shared board. No personal board known: no `space_id`, as the web.
    return onBoard || space
      ? {
        type: 'task.move', tenantId: card.tenantId, taskId: card.id,
        move: {
          ...(data.personalBoard !== null ? { spaceId: data.personalBoard.spaceId } : {}), sectionId,
          ...(afterId !== null ? { afterId } : beforeId !== null ? { beforeId } : { at: 'start' as const }),
        },
      }
      : { type: 'task.place', tenantId: card.tenantId, taskId: card.id, sectionId, afterId, beforeId };
  };
  /** False when nothing was sent — the web returns before announcing then. */
  const place = (rowId: string, dest: MineRowGroupRef, toIndex: number, next: MineRowPlan): boolean => {
    const card = cardOf(rowId);
    const around = neighboursIn(dest.ids, rowId, toIndex);
    // Another workspace's "No section" is not this card's to land in.
    if (!card || around === null || !laneTakes(dest.key, card)) return false;
    const [after, before] = 'at' in around ? [null, null] : [around.after_id, around.before_id];
    queueMove(next, placeCommand(card, sectionIdOf(dest), after, before, dest.key.startsWith('children:')));
    return true;
  };
  /** The server's reparent — `/items/{id}/parent`, an online verb here. */
  const reparent = (rowId: string, body: Record<string, unknown>): void => {
    const card = cardOf(rowId);
    if (!card) return;
    if (!rowPort || !online) { flash(words.needsConnection, 'danger'); return; }
    // The web's `useMineRowMove.ts`: `space_id` is THE page's personal board, whichever workspace the card is in.
    const personal = data.personalBoard;
    void rowPort.online(card, 'parent', personal === null ? body : { ...body, space_id: personal.spaceId });
  };
  const idOrNull = (id: string | null): number | null => (id === null ? null : Number(id));
  const dragHandlers: MineRowDragHandlers = {
    onRowDropped: drop => {
      const dest = moveGroups.find(group => group.key === drop.groupKey);
      if (dest === undefined || dest.role !== 'section') return;
      const source = moveGroups.find(group => group.ids.includes(drop.rowId)) ?? null;
      const without = dest.ids.filter(id => id !== drop.rowId);
      const toIndex = drop.atEnd ? without.length : indexBetween(without, drop.afterId, drop.beforeId);
      if (toIndex === null) { flash(mineWords.moveFailed, 'danger'); return; }
      const landed = insertRowAt(dest.ids, drop.rowId, toIndex);
      if (source?.key === dest.key && sameRowOrder(dest.ids, landed)) return;
      // Crossing a parent boundary changes the tree's shape — the server's to state.
      if (source?.key !== dest.key && (source?.key.startsWith('children:') || dest.key.startsWith('children:'))) {
        const around = neighboursIn(dest.ids, drop.rowId, toIndex);
        if (around === null) return;
        const parentId = dest.key.startsWith('children:') ? Number(dest.key.slice(9)) : null;
        reparent(drop.rowId, {
          parent_task_id: parentId,
          ...('at' in around ? around : { after_id: idOrNull(around.after_id), before_id: idOrNull(around.before_id) }),
          ...(parentId === null ? { section_id: sectionIdOf(dest) } : {}),
        });
        return;
      }
      place(drop.rowId, dest, toIndex, {
        [dest.key]: landed,
        ...(source && source.key !== dest.key ? { [source.key]: source.ids.filter(id => id !== drop.rowId) } : {}),
      });
    },
    onKeyMove: ({ rowId, groupKey, direction }) => {
      const group = moveGroups.find(each => each.key === groupKey);
      if (group === undefined || group.role !== 'section') return;
      const step = keyStep(group.ids.indexOf(rowId), group.ids.length, direction);
      if (step.act === 'swap') {
        if (place(rowId, group, step.to, { [group.key]: moveRowTo({ ordered: group.ids, id: rowId, toIndex: step.to }) })) {
          announce(direction < 0 ? mineWords.movedUp : mineWords.movedDown);
        }
      } else if (step.act === 'cross' && !groupKey.startsWith('children:')) {
        const target = adjacentGroup(topGroups, groupKey, direction);
        if (target === null) return;
        const toIndex = direction < 0 ? target.ids.length : 0;
        const sent = place(rowId, target, toIndex, { [target.key]: insertRowAt(target.ids, rowId, toIndex), [group.key]: group.ids.filter(id => id !== rowId) });
        // The section it landed in, not the direction — `list-dnd.js:2263`.
        if (sent && target.name) announce(mineWords.movedToSection(target.name));
      }
    },
    // Dwelt onto another row — `useMineRowMove.ts`'s `onRowNested()`.
    onRowNested: ({ rowId, parentId }) => reparent(rowId, { parent_task_id: idOrNull(parentId), at: 'end' }),
    onUnfold: rowId => {
      const card = cardOf(rowId);
      if (card && open && !open.has(branchKey(card))) onToggleBranch?.(branchKey(card));
    },
    groupRole: key => moveGroups.find(group => group.key === key)?.role ?? 'foreign',
    // Section groups and child groups each supply their own siblings.
    siblingAbove: rowId => {
      for (const group of moveGroups) {
        const at = group.ids.indexOf(rowId);
        if (at >= 0) return at > 0 ? group.ids[at - 1] : null;
      }
      return null;
    },
    subtreeIds: rowId => {
      const card = cardOf(rowId);
      return card ? (data.children[keyOf(card.tenantId, card.id)] ?? []).map(kid => String(kid.id)) : [];
    },
    // "No stated maximum": the server decides, and a refusal says so. ponytail:
    // `TaskTree::MAX_DEPTH` needs each row's `subtreeHeight`, which this
    // device only knows two levels deep.
    maxDepth: () => 0,
    selecting: () => selecting,
  };
  // Read through a ref: a second drop can land before this render's effects run.
  const dragLive = useRef(dragHandlers);
  dragLive.current = dragHandlers;
  // Every render, so a new grid is armed; the engine keeps one registration per grid.
  useEffect(() => {
    if (listRef.current) void armMineRowDrag(listRef.current, new Proxy({} as MineRowDragHandlers, { get: (_, key) => dragLive.current[key as keyof MineRowDragHandlers] }));
  });

  /**
   * One row's inline controls and where each lands — the plan's write map.
   * Every write is queued, never fetched: `onCommand` answering `false` is a
   * refusal it has already toasted (`DesktopWork`'s `command()`), so the row
   * only reverts and flashes; `true` is held on this device until it syncs,
   * and the revision bump that follows re-reads the list, so `onQueued` and
   * `onSaved` have nothing left to do.
   */
  function rowEditing(send: NonNullable<TaskGestures['onCommand']>) {
    const queue = async (command: DesktopCommand): Promise<MineRowEditResult> =>
      (await send(command)) === false ? { ok: false, error: null } : { ok: true, queued: true };
    const me = data.me !== null && data.meName !== null ? { id: data.me, name: data.meName } : null;
    const sectionOptions: MineOption[] = [
      { value: '', label: mineWords.unsectioned },
      ...data.sections.map(section => ({ value: String(section.id), label: section.name })),
    ];
    const doneSections = new Set(data.sections.filter(section => section.isDone).map(section => section.id));
    // The reader's own labels: the personal board's — the same set on every row.
    const board = data.personalBoard;
    // None on a space: its labels are the board's (`usableLabels`), never the reader's.
    const mineOptions = board === null || space ? [] : rows.labels
      .filter(label => label.tenantId === board.tenantId && label.spaceId === board.spaceId)
      .map(label => ({ id: label.id, name: label.name, color: hex(label.color) }));
    const mineIds = new Set(mineOptions.map(label => label.id));
    // Every row on the same board shares the same label list and the same
    // assignee menu — computed once per board here rather than once per row
    // per render, the two Maps below memoise each (tenantId, spaceId) pair
    // the first row that needs it asks for.
    const labelOptionsByBoard = new Map<string, typeof mineOptions>();
    const assigneeOptionsByBoard = new Map<string, MineOption[]>();
    return (card: Card, seed: { sectionId: number | null; mineLabelIds: number[]; fields: MineRowEditing['fields'] }): MineRowEditing => {
      const target = { tenantId: card.tenantId, taskId: card.id };
      const boardKey = `${card.tenantId}:${card.spaceId}`;
      let labelOptions = labelOptionsByBoard.get(boardKey);
      if (!labelOptions) {
        labelOptions = usableLabels(rows.labels, card.tenantId, card.spaceId).map(label => ({ id: label.id, name: label.name, color: hex(label.color) }));
        labelOptionsByBoard.set(boardKey, labelOptions);
      }
      let boardAssigneeOptions = assigneeOptionsByBoard.get(boardKey);
      if (!boardAssigneeOptions) {
        const team = viewersOf(rows.people.get(card.tenantId) ?? [], card.spaceId);
        const people = assignablePeople(rows.personal.has(boardKey), me, team);
        boardAssigneeOptions = assignOptions(people, mineWords.vocabulary.unassigned).map(person => ({
          value: person.id === null ? '' : String(person.id), label: person.name,
          initials: person.id === null ? undefined : person.initials ?? null,
        }));
        assigneeOptionsByBoard.set(boardKey, boardAssigneeOptions);
      }
      // Whoever holds it stays drawn, though the menu would not offer them —
      // Blade's "so the disc has somebody to draw". Per row, never cached:
      // a different row on the same board can hold a different assignee.
      const assigneeOptions = card.assignedTo !== null && card.assignee && !boardAssigneeOptions.some(option => option.value === String(card.assignedTo))
        ? [...boardAssigneeOptions, { value: String(card.assignedTo), label: card.assignee.name, initials: card.assignee.initials }]
        : boardAssigneeOptions;
      // The web's `canAddCollaborators` (`ListHost.tsx`'s `resolveEditing()`):
      // false only when every board this task is listed on is personal —
      // `facts.visibility` is already null for exactly that row (`localProjection.ts`'s
      // `mineRowFacts()`), so there is nothing left to re-derive here.
      const canAddCollaborators = rows.visibility.get(`${card.tenantId}:${card.id}`) !== null;
      // Same people the assignee picker offers this board, minus "Unassigned"
      // and the reader — `collaboratorOptionsFor()`'s `/mine` branch always
      // drops the reader (`page.assignable[0]`), since offering yourself your
      // own name here is a write that says nothing. Already-collaborating
      // people and the current assignee are filtered by `MineListRow` itself.
      const collaboratorOptions = canAddCollaborators
        ? boardAssigneeOptions.filter(option => option.value !== '' && option.value !== String(me?.id))
        : [];
      return {
        priorityValue: (['low', 'medium', 'high', 'urgent'] as const).find(one => one === card.priority) ?? 'medium',
        dueValue: card.dueDate ?? '',
        assignedTo: card.assignedTo,
        sectionId: seed.sectionId,
        labelIds: [...new Set([...card.labels.map(label => label.id), ...seed.mineLabelIds])],
        fields: seed.fields,
        sectionOptions,
        assigneeOptions,
        onAssigneeMenu: () => undefined,
        canAddCollaborators,
        collaboratorOptions,
        onCollaboratorMenu: () => undefined,
        labelOptions,
        mineLabelOptions: mineOptions,
        formatDue: value => dayLabel(value, today, locale),
        isDueOverdue: (value, done) => !done && isLate(value, today),
        write: {
          // Clearing names the hour too — the web's `{due_date: null, due_time: null}`.
          onUpdate: (field, value) => field === 'due_date'
            ? queue({ type: 'task.schedule', ...target, schedule: value === '' ? { due_date: null, due_time: null } : { due_date: value } })
            : queue({ type: 'task.update', ...target, edits: { [field]: value } }),
          onAssign: assigneeId => queue({ type: 'task.assign', ...target, assigneeId }),
          onAddCollaborator: personId => queue({ type: 'task.followers', ...target, personId, on: true }),
          // Core's local `task.place`: a done section completes, leaving one reopens.
          onMove: async sectionId => {
            const result = await queue(space
              ? { type: 'task.move', ...target, move: { spaceId: space.spaceId, sectionId, at: 'end' } }
              : { type: 'task.place', ...target, sectionId });
            const leaving = seed.sectionId !== null && doneSections.has(seed.sectionId);
            return { ...result, completed: sectionId !== null && doneSections.has(sectionId) ? true : card.done && !leaving };
          },
          // The typed text stays until the re-read draws the stored answer ("1,5" → "1.5").
          onField: (fieldId, value) => queue({ type: 'task.field', ...target, fieldId, value }),
          // One union in, two whole sets out, split by which vocabulary an id
          // is from — see `useMineRowEdit.ts`'s own docblock, "BOTH GO OUT ON
          // EVERY PRESS": each endpoint replaces its whole set, so resending
          // an unchanged one is a no-op, and change-detecting which half moved
          // is one more thing to get wrong than the extra write costs. The
          // personal write is skipped only when the reader has no personal
          // vocabulary at all (`mineIds.size === 0`), the same guard the web
          // states as `mineLabelIds.size === 0`.
          onLabels: async ids => {
            const boardIds = ids.filter(id => !mineIds.has(id));
            const ownIds = ids.filter(id => mineIds.has(id));
            const boardSet = await queue({ type: 'task.labels', ...target, labelIds: boardIds });
            if (!boardSet.ok || mineIds.size === 0) return boardSet;
            return queue({ type: 'task.mine_labels', ...target, labelIds: ownIds });
          },
          onPasteLink: async (title, sourceUrl) => {
            if (!online || !calendarFeedTransport || card.id < 0) return { ok: false, title, sourceUrl: null, error: null };
            try {
              const answer = await calendarFeedTransport({ method: 'POST', path: `/api/v1/tasks/${card.id}/update`,
                headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: { title, source_url: sourceUrl } });
              if (answer.status >= 300) return { ok: false, title, sourceUrl: null, error: t('save_failed') };
              return { ok: true, title, sourceUrl: (answer.body as { source_url?: string } | null)?.source_url ?? sourceUrl };
            } catch { return { ok: false, title, sourceUrl: null, error: t('save_failed') }; }
          },
        },
        onQueued: () => undefined,
        onRefused: () => undefined,
        onSaved: () => undefined,
        // No link-title lookup here: a pasted address stays plain text.
        onTitlePaste: async () => null,
        renderDateInput: options => <MineDateBox {...options} />,
        renderDatePanelCell: options => <MineDueCell options={options} onOpen={anchor => openDue(card, options, anchor)} />,
      };
    };
  }

  // One delegated listener set on the list: right-click and the keyboard's
  // menu keys open the row menu; Enter/Space on the focused row opens the
  // task. ↑/↓ are the web's `cursor/row.ts` itself (`rowCursor.ts`).
  const live = useRef({ open: openRowMenu, openTask: onOpenTask, menus: false, byKey: list.byKey, selecting });
  live.current = { open: openRowMenu, openTask: onOpenTask, menus: onCommand !== undefined && !selecting, byKey: list.byKey, selecting };
  useEffect(() => {
    const root = listRef.current;
    if (!root) return undefined;
    const rowOf = (target: EventTarget | null): HTMLElement | null =>
      target instanceof Element ? target.closest<HTMLElement>('[data-task-row]') : null;
    // The browser's own menu inside a field or on a link — the web's `row.ts:6440-6446`.
    const native = (target: EventTarget | null): boolean =>
      target instanceof Element && target.closest('input, textarea, select, a') !== null;
    // The row's own `data-tenant-id` — a bare task id is another workspace's too.
    // A calendar chip names its task by id alone, as the board's card does.
    const cardAt = (row: HTMLElement | null | undefined): Card | undefined => (!row ? undefined : row.dataset.tenantId === undefined
      ? [...live.current.byKey.values()].find(card => String(card.id) === row.dataset.taskId)
      : live.current.byKey.get(`${row.dataset.tenantId}:${row.dataset.taskId}`));
    const keyFor = (row: HTMLElement): string | null => {
      const card = cardAt(row);
      return card ? keyOf(card.tenantId, card.id) : null;
    };
    function onContextMenu(event: MouseEvent): void {
      const row = rowOf(event.target);
      const key = row && !native(event.target) && live.current.menus ? keyFor(row) : null;
      if (key === null) return;
      event.preventDefault();
      // A keyboard-raised contextmenu has no pointer: anchor it under the ⋯.
      live.current.open(key, event.clientX === 0 && event.clientY === 0 ? undefined : { x: event.clientX, y: event.clientY });
    }
    function onKeyDown(event: KeyboardEvent): void {
      const row = rowOf(event.target);
      if (!row || native(event.target)) return;
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        const key = live.current.menus ? keyFor(row) : null;
        if (key === null) return;
        event.preventDefault();
        live.current.open(key);
        return;
      }
      if (event.target !== row || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === 'F2') {
        const title = row.querySelector<HTMLElement>('[data-mine-task-name-cell] [data-mine-title][readonly]');
        if (!title || live.current.selecting) return;
        event.preventDefault();
        renameTitle(title);
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        // Answered here, whether or not it opens: `row.ts`'s own Enter would open it a second time, or while ticking.
        event.stopPropagation();
        if (live.current.selecting) return;
        event.preventDefault();
        const card = cardAt(row);
        if (card && !event.repeat) live.current.openTask({ tenantId: card.tenantId, taskId: card.id });
      }
    }
    // A click on the name cell's own background opens the task — the web's
    // `openNameSpace` (`ListHost.tsx`), without its `id > 0`: a row made here
    // keeps a negative id until it syncs, and still opens.
    // The title too (read-only until renamed); a title click waits out a
    // double-click, which renames instead — the web's own rule.
    let pending: ReturnType<typeof setTimeout> | undefined;
    function onClick(event: MouseEvent): void {
      if (live.current.selecting || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const cell = target.closest('[data-mine-task-name-cell]');
      // ⚠️ AND THE SECTION PICKER'S OPEN LIST: this listener sits below
      // React's root, so an option is still in the row when its click lands
      // here (the web's document listener runs after the list has closed).
      if (!cell || target.closest('input:not([readonly]), textarea, select, button, a, [role="button"], [role="checkbox"], [role="combobox"], [role="menu"], [role="listbox"], [data-mine-grip]')) return;
      const card = cardAt(cell.closest<HTMLElement>('[data-task-row]'));
      if (!card) return;
      const open = (): void => live.current.openTask({ tenantId: card.tenantId, taskId: card.id });
      clearTimeout(pending);
      const title = target.closest<HTMLInputElement>('[data-mine-title]');
      if (!title) open();
      // A drag that selected part of the title is a selection, not an open — the web's rule.
      else if (event.detail <= 1 && title.selectionStart === title.selectionEnd) pending = setTimeout(open, RENAME_CLICK_MS);
    }
    function onDoubleClick(event: MouseEvent): void {
      if (live.current.selecting || !(event.target instanceof Element)) return;
      const title = event.target.closest<HTMLElement>('[data-mine-title][readonly]');
      if (!title) return;
      clearTimeout(pending);
      renameTitle(title);
    }
    root.addEventListener('contextmenu', onContextMenu);
    root.addEventListener('keydown', onKeyDown);
    root.addEventListener('click', onClick);
    root.addEventListener('dblclick', onDoubleClick);
    return () => {
      clearTimeout(pending);
      root.removeEventListener('dblclick', onDoubleClick);
      root.removeEventListener('click', onClick);
      root.removeEventListener('contextmenu', onContextMenu);
      root.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bound once; everything that changes is read through `live`
  }, []);

  /**
   * Every bulk act — P2/P3/Busy: one command per ticked row, in reading
   * order, guarded by `acting` so the bar cannot start a second run while
   * one is still going. Unlike the web's single `POST /items/bulk` (one
   * request, one tally back), each row here is its own queued command — see
   * `useMineSelection.ts`'s own top docblock, "ONE REQUEST, NOT ONE PER ROW",
   * which does not hold on this device: there is no bulk endpoint to
   * overload, and every command already queues offline on its own.
   *
   * ⚠️ THE MODE STAYS ON, ONLY THE TICKS CLEAR — `useMineSelection.ts`'s own
   * `redraw()`: "THE TICKS DO NOT SURVIVE THE REDRAW, BY DESIGN… the MODE
   * stays on". `exitSelecting()` (which also turns `selecting` off) is never
   * called from here.
   */
  const runAct = useCallback(async (build: (target: { tenantId: number; taskId: number }) => DesktopCommand) => {
    if (!onCommand || acting) return;
    const ids = orderedPicked();
    if (ids.length === 0) return;
    setActing(true);
    let done = 0;
    let missed = 0;
    for (const key of ids) {
      const target = parseKey(key);
      if (!target) continue;
      const outcome = await onCommand(build(target));
      if (outcome === false) missed += 1; else done += 1;
    }
    setPicked(() => new Set());
    setActing(false);
    if (missed === 0) flash(labels.mineBulkDone(done), 'success');
    else if (done === 0) flash(labels.mineBulkNone, 'danger');
    else flash(labels.mineBulkPartial(done, missed), 'warning');
  }, [onCommand, acting, orderedPicked, labels]);

  const runBulk = useCallback((type: 'task.complete' | 'task.reopen') => runAct(target => ({ type, ...target })), [runAct]);

  const runPriority = useCallback((value: string) => runAct(target => (
    { type: 'task.update', tenantId: target.tenantId, taskId: target.taskId, edits: { priority: value } }
  )), [runAct]);

  const runAssign = useCallback((value: string) => {
    const assigneeId = value === 'none' ? null : Number(value);
    return runAct(target => ({ type: 'task.assign', tenantId: target.tenantId, taskId: target.taskId, assigneeId }));
  }, [runAct]);

  // `task.place`, the web's own bulk move (`MineItemController::place`): the
  // reader's placement, never a board link — `task.move` rewrote `space_links`
  // and skipped the done-section complete/reopen. Each row names its own
  // workspace; the section is the personal board's.
  const runSection = useCallback((value: string) => {
    const sectionId = value === 'none' ? null : Number(value);
    // A space moves the card on its board, as the section cell does.
    return runAct(target => (space
      ? { type: 'task.move', tenantId: target.tenantId, taskId: target.taskId, move: { spaceId: space.spaceId, sectionId, at: 'end' } }
      : { type: 'task.place', tenantId: target.tenantId, taskId: target.taskId, sectionId }));
  }, [runAct, space]);

  // The web's bulk `due` (`TaskBulkService::DUE`): clearing drops the time too, as the drawer's own clear does.
  const runDeadline = useCallback((day: string | null) => runAct(target => (
    { type: 'task.schedule', ...target, schedule: day === null ? { due_date: null, due_time: null } : { due_date: day } }
  )), [runAct]);

  const confirmDelete = useCallback(() => setDeleting(true), []);
  const runDelete = useCallback(() => {
    setDeleting(false);
    void runAct(target => ({ type: 'task.delete', ...target }));
  }, [runAct]);

  /**
   * Whether the assignee/section pickers may be offered —
   * `useMineSelection.ts`'s own `ownsPickers()`: every ticked row's HOME
   * board is the page's, and the page's board is THE personal board
   * (`MyTasks.personalBoard`, `personalFor()`). A row assigned to the reader
   * on somebody else's board, or only cross-listed onto the personal one,
   * owns no section to move into.
   */
  const board = data.personalBoard;
  const ownsPickers = useMemo(
    () => board !== null && pickedCards.length > 0
      && pickedCards.every((card) => card.tenantId === board.tenantId && card.spaceId === board.spaceId),
    [pickedCards, board],
  );

  const priorityOptions: MineBulkOption[] = (['low', 'medium', 'high', 'urgent'] as const)
    .map((value) => ({ value, label: priorityLabel(value) }));

  // D1: "Unassigned" plus the reader themself — the personal board is
  // private (`MyTasksController::personalAssignable`'s own web answer), so
  // `data.offered.people` (everyone ANY drawn card happens to be assigned
  // to, across every board in scope) is the wrong list; a colleague a card
  // is assigned to on a shared board must never be offered here.
  const assigneeOptions: MineBulkOption[] = [
    { value: 'none', label: labels.unassigned },
    // A space offers whoever can hold a task on it — the web's `page.assignable`.
    ...(space ? spacePeople.map(person => ({ value: String(person.id), label: person.name }))
      : data.me != null && data.meName != null ? [{ value: String(data.me), label: data.meName }] : []),
  ];

  const sectionOptions: MineBulkOption[] = [
    { value: 'none', label: labels.mineBulkUnsectioned },
    // THE personal board's sections (`MyTasks.personalBoard`) — the only ones
    // `MineVocabulary::place()` accepts, whichever workspace a row is in.
    ...data.sections.map((section) => ({ value: String(section.id), label: section.name })),
  ];

  const bulkLabels: MineBulkBarLabels = {
    regionLabel: labels.mineBulkRegion,
    selectedWord: labels.mineBulkSelected,
    selectAllLabel: allPicked ? labels.mineBulkSelectNone : labels.mineBulkSelectAll,
    complete: labels.mineBulkMarkComplete,
    reopen: labels.mineBulkMarkIncomplete,
    priorityLabel: labels.mineBulkPriority,
    priorityPlaceholder: `${labels.mineBulkPriority}…`,
    assigneeLabel: labels.mineBulkAssignee,
    assigneePlaceholder: `${labels.mineBulkAssignee}…`,
    sectionsLabel: labels.mineBulkSections,
    sectionsPlaceholder: `${labels.mineBulkSections}…`,
    deleteLabel: labels.mineBulkDelete,
    clearLabel: labels.mineBulkClear,
  };

  // ── A space's masthead — the web's `MastHost` pieces, which are Tier A. This
  // is the LOCAL one, from the synced board: nothing editable. Online, `mast`
  // (A5, `SpaceMastHost.tsx`) draws the web's own container over the mirrors
  // instead, and takes the pin, quick add and count from here. ponytail: the
  // labels are the ones these three pieces read with `canManage` off.
  const countWords = synced ? mineWords.toolbar.taskCount(data.count) : tChoice('task_count_more', data.count);
  const spaceMast = space && {
    name: space.name, description: '', face: space.face, color: space.color, personal: space.personal, canManage: false,
    workspace: space.workspaceName === null ? null : { name: space.workspaceName, label: mineWords.columns.workspace, glyph: 'fas fa-building' },
    audience: null, personalNote: null, bin: null, settingsHref: null,
    pin: space.personal || !onCommand ? null : { on: space.pinned, label: space.pinned ? labels.unpin : labels.pin },
    quickAdd: arranges ? { add: { glyph: 'fas fa-circle-plus', label: mineWords.addTask, tooltip: mineWords.quickAddTooltip },
      aiAssist: onOpenAi ? { glyph: 'fas fa-wand-magic-sparkles', label: t('ai_extract_title'), tooltip: t('ai_extract_title') } : null } : null,
    countChip: headerCounts?.count ?? countWords, totalChip: headerCounts?.total ?? null,
    labels: { iconAndColour: content.space.iconAndColour, spaceName: space.name, settings: '' } as MastLabels,
    icon,
    onOpenIdentity: () => undefined, onOpenAccess: () => undefined, onRename: () => undefined, onNavigate: () => undefined,
    onPin: () => { if (onCommand && !busy) void onCommand({ type: 'space.pin', tenantId: space.tenantId, spaceId: space.spaceId, pinned: !space.pinned }); },
    onQuickAdd: () => { openQuickAdd(); },
    onAiAssist: onOpenAi,
  };

  // The web and desktop read the same per-person board detail preference —
  // on a space, through that workspace's default, and with the web's "save for
  // everyone" block when the reader is one of its admins.
  const [boardDetailChoice, setBoardDetailChoice] = useState<string[] | null>(null);
  const [boardEveryone, setBoardEveryone] = useState<MineCardDetailEveryone | null>(null);
  /** The details a pressed "save for everyone" will post, read BEFORE the question — `useMineCardDetails.ts`. */
  const [askingEveryone, setAskingEveryone] = useState<string[] | null>(null);
  const boardSpaceId = space?.spaceId ?? 0;
  useEffect(() => {
    setBoardEveryone(null);
    if (!online || !calendarFeedTransport) return;
    let live = true;
    void calendarFeedTransport({ method: 'GET', path: '/api/v1/preferences/board-details', headers: { Accept: 'application/json' },
      ...(boardSpaceId > 0 ? { query: { space_id: String(boardSpaceId) } } : {}) })
      .then(answer => {
        const body = answer.body as { details?: string[]; everyone?: MineCardDetailEveryone | null } | null;
        if (!live || answer.status !== 200 || !Array.isArray(body?.details)) return;
        setBoardDetailChoice(body.details);
        setBoardEveryone(boardSpaceId > 0 ? body.everyone ?? null : null);
      }).catch(() => undefined);
    return () => { live = false; };
  }, [online, calendarFeedTransport, boardSpaceId]);
  const detailBase = space ? ['due', 'assignee', 'labels', 'priority', 'fields'] : ['due', 'labels', 'priority', 'fields'];
  const detailChoices = detailFieldChoices(detailBase.map(key => ({ key, label: mineWords.calendarChrome.detail(key) })), data.fields);
  const detailKeys = detailChoices.map(choice => choice.key);
  const boardDetailsWanted = expandFieldDetails(boardDetailChoice ?? ['due', 'assignee', 'labels', 'priority', 'fields'], detailKeys);
  const saveBoardDetails = (next: string[]) => {
    setBoardDetailChoice(next);
    if (!online || !calendarFeedTransport) return;
    void calendarFeedTransport({ method: 'POST', path: '/api/v1/preferences/board-details',
      headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: { details: next } })
      .then(answer => { if (answer.status >= 300) flash(t('save_failed'), 'danger'); })
      .catch(() => flash(t('save_failed'), 'danger'));
  };
  // POSTs this screen's own switches alone, never the stored "other" ones —
  // `useMineCardDetails.ts`'s "SAVE FOR EVERYONE POSTS `chosen` ALONE".
  const saveBoardEveryone = (details: string[]) => {
    setAskingEveryone(null);
    const everyone = boardEveryone;
    if (!online || !calendarFeedTransport || everyone === null) return;
    void calendarFeedTransport({ method: 'POST', path: '/api/v1/preferences/board-details/default',
      headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body: { space_id: everyone.spaceId, details } })
      .then(answer => {
        if (answer.status >= 300) { flash(t('save_failed'), 'danger'); return; }
        flash(t('saved_for_everyone'), 'success');
        setBoardEveryone({ ...everyone, sentence: retell(everyone, details) });
      })
      .catch(() => flash(t('save_failed'), 'danger'));
  };
  // The board's lanes put away on this device, and the one way back.
  const putAway = hiddenLanes.filter(key => list.groups.some(group => group.key === key));
  // ⚠️ ANCHOR WRAPPER — toolbar-popovers plan, step 8b, matching the web's
  // `BoardHost.tsx` wrapper: `data-picker-anchor` is the coordinator id the
  // trigger already carries (`tasks-card-details`); `shared/mine.css`'s
  // "anchored popovers" block anchors the panel under it, right edge.
  const boardDetails = <div className="tasks-picker" data-picker-anchor="tasks-card-details"><MineBoardDetails label={S.boardDetails} title={S.cardDetails}
    hiddenLanesCaption={S.hiddenLanes} closeLabel={S.closePanel} choices={detailChoices} isChecked={key => boardDetailsWanted.includes(key)}
    onToggle={key => saveBoardDetails(boardDetailsWanted.includes(key) ? boardDetailsWanted.filter(one => one !== key) : [...boardDetailsWanted, key])}
    isOn={putAway.length > 0 || detailKeys.some(key => !boardDetailsWanted.includes(key))} everyone={boardEveryone && { sentence: boardEveryone.sentence, button: boardEveryone.button,
      onSave: () => setAskingEveryone(boardDetailsWanted.filter(key => detailKeys.includes(key))) }} icon={icon} testID="mine-board-details"
    hiddenLanes={putAway.map(key => ({ hideKey: key, name: list.groups.find(group => group.key === key)?.section.name ?? key }))}
    onRestoreLane={key => setHiddenLanes(hiddenLanes.filter(one => one !== key))} /></div>;

  // `flex: 1` — the height the window leaves goes down to `.tasks-pane`, the scroller (`styles.css`).
  // Empty: no row on screen — a pin is a row, so a list holding only pins is not.
  const askedNarrow = toolbar?.narrow ?? data.narrow;
  const filtered = countNarrowed(askedNarrow) > 0 || (askedNarrow.q ?? '').trim() !== '';
  // Everything here is done and the list's default hides it: bring them back (`hideDone: false`, the web's `done=show`).
  const allDone = !filtered && data.hiddenDone === true;
  const emptyState = allDone
    ? <EmptyState icon={icon('fas fa-circle-check')} text={t('empty_all_done')} action={{ label: t('empty_show_completed'), onPress: () => onNarrow({ hideDone: false }) }} testID="mine-empty" />
    : <EmptyState icon={icon(filtered ? 'fas fa-filter' : 'fas fa-list-check')} text={filtered ? mineWords.empty.filtered : mineWords.empty.mine}
      action={filtered ? { label: mineWords.empty.clearFilters, onPress: onClear } : arranges ? { label: mineWords.empty.addTask, onPress: () => { openQuickAdd(); } } : undefined}
      testID="mine-empty" />;
  const emptyNode = view !== 'calendar' && view !== 'matrix' && list.groups.every(group => group.rows.length === 0) && (view !== 'list' || pinnedTasks.length === 0)
    ? emptyState
    : null;

  return <View ref={listRef as never} style={[styles.stack, { flex: headerOnly ? 0 : 1, minHeight: 0 }]}>
    {spaceMast ? (mast
      ? mast(spaceMast, parts => <AppBarPage title={space.name} heading={parts.heading} chips={parts.chips} actions={parts.actions} />)
      : <AppBarPage title={space.name} heading={<MastHeading {...spaceMast} />}
        chips={<MastChips {...spaceMast} />} actions={<MastActions {...spaceMast} />} />) : <>
    {/* The web's masthead (`screens/App/Mine.tsx`): the bar already names the
        page, so no heading; the Personal note and the count beside it, and
        `+ Add task` on the right. The gear (A5) opens the personal board's own
        Settings dialog through `onOpenSettings` — absent, no gear is drawn. */}
    <AppBarPage
      title={labels.mine}
      heading={null}
      // ⚠️ `data.count`, NOT `data.open` — every drawn row, done included,
      // like the web's `tChoice('task_count', total)`.
      chips={<MineMastChips
        personalNote={{
          glyph: 'fas fa-user', markGlyph: 'fas fa-circle-info',
          word: mineWords.toolbar.personalWord, title: mineWords.toolbar.personalTitle, body: mineWords.toolbar.personalBody,
          points: [
            { glyph: 'fas fa-table-columns', text: mineWords.toolbar.personalTask },
            { glyph: 'fas fa-user-group', text: mineWords.toolbar.personalPerson },
          ],
        }}
        countChip={headerCounts?.count ?? countWords}
        icon={icon}
        testID="mine-mast"
      />}
      actions={<MineMastActions
        quickAdd={onCommand ? { add: { glyph: 'fas fa-circle-plus', label: mineWords.addTask, tooltip: mineWords.quickAddTooltip },
          aiAssist: onOpenAi ? { glyph: 'fas fa-wand-magic-sparkles', label: t('ai_extract_title'), tooltip: t('ai_extract_title') } : null } : null}
        settings={onOpenSettings ? { href: '', label: t('desktop_settings_space'), glyph: 'fas fa-gear' } : undefined}
        icon={icon}
        onQuickAdd={() => { openQuickAdd(); }}
        onAiAssist={onOpenAi ?? (() => undefined)}
        onNavigate={() => onOpenSettings?.()}
      />}
    />
    </>}

    {/* The web's `.tasks-shell tasks-shell--page` (`screens/App/Mine.tsx:740`)
        — full-bleed ancestor for the toolbar's own band (`body.app
        .tasks-toolbar`, app-shell.css) and, through `.tasks-pane` below, for
        the scroll container `body.app .tasks-pane` expects. `body.app` is
        already on this window (`chrome/Rail.tsx`'s `useAppBodyClass`); this
        was the missing half. */}
    {!headerOnly && <div className="tasks-shell tasks-shell--page" data-testid="mine-surface">
    <MineToolbar data={data} {...(toolbar ?? { narrow: data.narrow, sorts: [...data.sorts], group: data.group })}
      // A board's filter offers `Label::usableOn()` — its own and the workspace's.
      labels={space ? usableLabels(rows.labels, space.tenantId, space.spaceId) : rows.labels}
      locale={locale} icon={icon} onNarrow={onNarrow} onSort={onSort} onGroup={onGroup} onClear={onClear}
      savedViews={savedViews?.(icon)}
      space={space && { quickMine: content.space.quickMine, assignedToMe: content.assignedToMe, notes: labels.notes, onNotes, activity: labels.activity, onActivity }}
      onNotes={onNotes}
      onFiles={onFiles}
      view={view}
      // Leaving the list leaves its selecting mode: the board has no bulk bar (`my-tasks.blade.php:419-422`).
      calendarMode={calendar?.prefs.mode}
      onView={onView && ((next, mode) => { if (next !== 'list') exitSelecting(); onView(next, mode); })}
      // The list's own tool in the view-tool slot — `ListHost.tsx`'s portalled bulk toggle.
      // `bulk-toggle.blade.php`'s `$canEdit` — a viewer of the space gets none.
      viewTool={view === 'board' ? boardDetails : view === 'calendar' ? calendar && <MineCalendarTool data={data} window={calendar.window} today={today}
        prefs={calendar.prefs} words={mineWords} icon={icon} onWindow={calendar.onWindow} onDetails={calendar.onDetails} /> : view !== 'list' || (space && !space.canEdit) ? undefined : <MineBulkToggle
        label={mineWords.bulkSelect}
        cancelLabel={mineWords.bulkCancel}
        isOn={selecting}
        onToggle={() => (selecting ? exitSelecting() : setSelecting(true))}
        icon={icon}
        testID="mine-bulk-toggle"
      />} />

    {/* The web's `.tasks-pane`/`.tasks-pane--board` (`screens/App/Mine.tsx:879`)
        — its own scroll container once `body.app` is set (app-shell.css);
        `.desktop-work`/`.desktop-work-content` already stand down for it
        (`styles.css`'s `:has(.tasks-pane)` pair), the same rule the Habits
        and Activity pages already opt into. */}
    <div className={view === 'board' ? 'tasks-pane tasks-pane--board' : 'tasks-pane'}>
    {/* Inside the pane, as Activity draws it: the shell above is full-bleed, and the pane carries the gutter. */}
    {lensNote}
    {missing.map(half =>
      <Text key={half} style={styles.text}>{content.mineUnknown[half]}</Text>)}
    {missing.length === 0 && (data.groups.length === 0 || view === 'board' || view === 'timeline') && emptyNode}
    {view === 'calendar' && calendar && <MineCalendar data={data} groups={list.groups} byKey={list.byKey} facts={rows} starts={calendar.starts}
      words={mineWords} canEdit={arranges && onQuietCommand !== undefined} canCreate={data.personalBoard !== null} today={today} locale={locale}
      window={calendar.window} prefs={calendar.prefs} notice={calendar.notice} icon={icon} onWindow={calendar.onWindow} onOpenTask={openCard} onRowMenu={toggleRowMenu}
      onSchedule={(card, schedule) => onQuietCommand!({ type: 'task.schedule', tenantId: card.tenantId, taskId: card.id, schedule })}
      // `useMineCalendarCreate`'s `endpointFor()`: the page's board — the space, or the reader's own — and no section.
      onCreate={(title, day, clock) => { const board = clock?.space ?? data.personalBoard!; return onQuietCommand!(quickCreateTaskCommand(board, title, day, clock), quickCreateAdmitted(board.tenantId, clock)); }}
      // A block is the reader's own: it lives in the workspace its feed came from (`calendarFacts()`).
      blocks={calendar.blocks}
      // A new block lands in the default workspace, whose feed carries blocks; every other verb names its row's own.
      onBlock={write => (write.type !== 'block.create' ? onQuietCommand!(write)
        : calendar.blockTenantId == null ? Promise.resolve(mineWords.moveFailed) : onQuietCommand!({ ...write, tenantId: calendar.blockTenantId }))}
      onCompleteTask={task => onQuietCommand!({ type: 'task.complete', ...task })}
      onOpenRef={onOpenTask} onFocusRef={onOpenFocus} labels={labels} timeBlocks={!space} online={online} transport={calendarFeedTransport}
      db={db} revision={revision} onChanged={onChanged} />}
    {/* Keyed by its bucket: another page's timeline mounts afresh and reads its own zoom, detail and path. */}
    {view === 'timeline' && timeline && <MineTimeline key={mineTimelineBucket(profileId, data)} bucket={mineTimelineBucket(profileId, data)} data={data} groups={list.groups} byKey={list.byKey} facts={timeline} columns={columns}
      words={mineWords} canEdit={arranges && onQuietCommand !== undefined} today={today} locale={locale} icon={icon}
      onSchedule={(card, schedule) => onQuietCommand!({ type: 'task.schedule', tenantId: card.tenantId, taskId: card.id, schedule })}
      onOpenTask={openCard} onRowMenu={toggleRowMenu} />}
    {/* `.tasks-mine-list` is `WindowedMineList`'s own wrapper — the web's column caps key on it. */}
    {data.groups.length > 0 && view === 'board' && <MineBoard data={data} groups={list.groups} byKey={list.byKey} facts={rows}
      details={boardDetailsWanted} detailsOther={boardDetailsWanted.filter(key => !detailKeys.includes(key))}
      words={mineWords} canEdit={arranges} manual={manual} addable={addable} sections={sectionVerbs}
      lanes={{ hidden: hiddenLanes, onHide: key => setHiddenLanes([...hiddenLanes, key]) }}
      composer={composer} icon={icon} onOpenTask={openCard} onRowMenu={toggleRowMenu} onToggleDone={toggleDone}
      onPlace={async (rowId, sectionId, after, before) => {
        const card = cardOf(rowId);
        return card === undefined || onQuietCommand === undefined ? mineWords.moveFailed : onQuietCommand(placeCommand(card, sectionId, after, before, false));
      }} />}
    {view === 'matrix' && missing.length === 0 && onQuietCommand && <MineMatrix data={data} groups={list.groups} byKey={list.byKey} facts={rows}
      words={mineWords} today={today} canEdit={arranges} icon={icon} empty={emptyState}
      onCommand={onQuietCommand} onOpenTask={openCard} onRowMenu={toggleRowMenu} onToggleDone={toggleDone} />}
    {view === 'list' && <PinnedBandHost cards={pinnedTasks} locale={locale} testID="mine-pinned-band"
      facts={pinnedFacts} menuLabel={t('row_menu')} markCompleteLabel={mineWords.vocabulary.markComplete}
      onOpen={ref => onOpenTask(ref)} onMenu={card => toggleRowMenu?.(card)} onComplete={card => toggleDone?.(card)} />}
    {data.groups.length > 0 && view === 'list' && <div className="tasks-mine-list"><MineListView
      columns={shownColumns}
      columnMenu={columnMenu}
      columnAddPanel={<MineColumnAddPanel columns={shownColumns} label={t('add_column')} emptyLabel={t('no_hidden_columns')} icon={icon}
        onShow={key => arrangeColumns([shownColumns[0], ...setColumnHidden(shownColumns.slice(1), key, false)])} />}
      fieldCount={data.fields.length}
      groups={drawnGroups}
      sectionProps={headingProps}
      renderSectionHead={sectionVerbs && ((group, head) => <MineSectionDrag groupKey={group.key} name={group.section.name} canArrange
        sectionId={typeof sectionOf(group.key) === 'number' ? String(sectionOf(group.key)) : null} onSectionDropped={dropSection}>{head}</MineSectionDrag>)}
      renderAddRow={renderAddRow}
      vocabulary={vocabulary}
      descriptionLabel={S.description}
      doneSectionTooltip={labels.done}
      emptyText={labels.emptyTasks}
      empty={emptyNode}
      truncatedNote={null}
      icon={icon}
    /></div>}
    {menuCard && onCommand && <MineRowMenu
      bare
      card={menuCard}
      labels={labels}
      locale={locale}
      today={today}
      state={rowMenu}
      facts={rowFacts}
      online={online && rowPort !== undefined}
      loadParents={() => (rowPort ? rowPort.parents(menuCard) : Promise.resolve([]))}
      onOpen={() => undefined}
      onStage={(stage) => rowMenu && onRowMenu({ ...rowMenu, stage })}
      onMeasure={measured}
      onClose={closeRowMenu}
      onOpenTask={() => onOpenTask({ tenantId: menuCard.tenantId, taskId: menuCard.id })}
      onOpenFocus={onOpenFocus ? () => onOpenFocus({ tenantId: menuCard.tenantId, taskId: menuCard.id }) : undefined}
      onRename={menuKey && renameField(menuKey) ? () => { const title = renameField(menuKey); if (title) renameTitle(title); } : undefined}
      // `row.ts`'s `planTime()`: the next free slot of the agenda on screen (`agendaPlan.ts`, the web's own), or its midnight refusal.
      // Only where the agenda draws blocks — My tasks', never a space's (`AgendaHost`'s `plan` token rides `timeBlocks`).
      onPlanTime={!space && view === 'calendar' && (calendar?.window.mode === 'day' || calendar?.window.mode === 'days') ? () => {
        const slot = mineAgendaPlanFor(menuButton(menuKey!), { newTaskMinutes: null, todayYmd: document.querySelector(`[data-mine-agenda-canvas="${today}"]`) ? today : null });
        if (slot === false) { flash(t('time_block_err_midnight'), 'danger'); return; }
        void onCommand({ type: 'block.create', tenantId: menuCard.tenantId,
          block: { taskId: menuCard.id, blockDate: slot.block_date, startTime: slot.start_time, durationMinutes: slot.duration_minutes } });
      } : undefined}
      // A calendar or an agenda draws no date or priority cell, so its chips' menu offers them (`menuOffers: 'dates ranks'`).
      offers={view === 'calendar' ? { dates: true, ranks: true, today } : undefined}
      onCommand={(command) => onCommand(command)}
      openChildren={rowPort && (card => rowPort.openChildren(card))}
      onOnline={(verb, body) => rowPort?.online(menuCard, verb, body)}
      onMade={onMade}
      // The list's own nest answer (`rowDrag.ts`'s `window.TasksListNest`) — null off the list.
      nest={listNest && menuButton(menuKey!) ? listNest.offer(menuButton(menuKey!)!) : null}
      onNest={direction => listNest?.apply(menuCard.id, direction)}
      testID={`mine-row-menu-${menuKey}`}
    />}
    {menuCard && <RowMenuDialogs stage={rowMenu?.stage ?? null} card={menuCard} facts={rowFacts} labels={labels} locale={locale}
      onCommand={onCommand} onOnline={verb => { if (rowPort) becomeElsewhere(rowPort.online, menuCard, verb, onMade, locale); }}
      onDone={() => onRowMenu(null)} onCancel={() => closeRowMenu(true)} />}
    {/* Pinned to the window's foot as the web's `ListHost.tsx` pins it — Tier A cannot draw `position: fixed`,
        and mounted inline after the list the bar sat below the scroller, out of sight. `barBox` keeps it over the list. */}
    {selecting && view === 'list' && <div style={{ position: 'fixed', left: barBox?.left ?? 0, width: barBox?.width ?? '100%', bottom: 0, zIndex: 20000, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}>
      <div style={{ pointerEvents: 'auto' }}><MineBulkBar
      count={picked.size}
      busy={!!busy || acting}
      labels={bulkLabels}
      priorityOptions={priorityOptions}
      assigneeOptions={assigneeOptions}
      sectionOptions={sectionOptions}
      ownsPickers={ownsPickers}
      canSelectAll={reachable.length > 0}
      onToggleSelectAll={() => {
        // P7: select all/none resets the shift anchor — a stale one, pointed
        // at a row that select-all just ticked or cleared alongside it,
        // would range from a row the reader never actually clicked.
        anchor.current = null;
        setPicked(() => (allPicked ? new Set() : new Set(reachable)));
      }}
      onComplete={() => { void runBulk('task.complete'); }}
      onReopen={() => { void runBulk('task.reopen'); }}
      onPriority={value => { void runPriority(value); }}
      onAssign={value => { void runAssign(value); }}
      onSection={value => { void runSection(value); }}
      deadlineSlot={<BulkDeadline disabled={!!busy || acting || picked.size === 0} onPick={day => { void runDeadline(day); }} icon={icon} />}
      onDelete={confirmDelete}
      onClear={exitSelecting}
      icon={icon}
      testID="mine-bulk-bar"
    /></div>
    </div>}
    {/*
      P1: the web's own `confirmThen()` dialog (`useMineSelection.ts:540-552`)
      — title/body/cost/danger "Delete" reused verbatim, through the
      desktop's one shared confirm host rather than a second dialog.
    */}
    {deleting && <DeleteConfirmHost
      labels={labels}
      busy={acting}
      title={labels.mineBulkDeleteConfirmTitle}
      titleId="mine-bulk-delete-confirm-title"
      body={[labels.mineBulkDeleteConfirmBody]}
      costs={[labels.mineBulkDeleteConfirmCost]}
      confirmLabel={labels.mineBulkDeleteConfirmGo}
      icon={icon('fas fa-trash')}
      onConfirm={runDelete}
      onCancel={() => setDeleting(false)}
    />}
    {askingEveryone && <DeleteConfirmHost
      labels={labels}
      busy={false}
      danger={false}
      title={t('confirm_for_everyone')}
      titleId="mine-board-everyone-confirm-title"
      confirmLabel={t('confirm_for_everyone_go')}
      icon={icon('fas fa-users')}
      onConfirm={() => saveBoardEveryone(askingEveryone)}
      onCancel={() => setAskingEveryone(null)}
    />}
    {asking && sectionBoard && <ModalLayer labels={labels} onCancel={() => setAsking(null)}>
      <PromptDialog titleId="mine-section-name" title={S.nameAsk} body={[]} label={S.nameLabel} value={S.newSection} placeholder=""
        readOnly={false} maxLength={120} choices={null} confirmLabel={S.add} cancelLabel={S.cancel} icon={icon('fas fa-plus')}
        closeLabel={S.duplicate.close} busy={halted} onEmpty={() => undefined} onCopy={() => undefined} onCancel={() => setAsking(null)}
        onSubmit={name => {
          const place = { anchorId: asking.anchorId, before: asking.before, sectionIds: data.sections.map(section => section.id) };
          setAsking(null);
          void sectionWrite({ type: 'section.create', tenantId: sectionBoard.tenantId, spaceId: sectionBoard.spaceId, name, isDone: askDone, place });
        }}
        testID="mine-section-name-prompt" />
      {/* Item 3: the web Sections pane's own checkbox (`SectionsPane.tsx`'s
          `draft.isDone` `Switch`/label pair), restated here since this ask has
          no `choices` shape that fits a plain boolean. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingInline: 20, paddingBottom: 16 }}>
        <Switch value={askDone} onValueChange={setAskDone} accessibilityLabel={mineWords.doneSection}
          testID="mine-section-name-done" {...switchColours(tokens, undefined)} />
        <Pressable accessibilityLabel={mineWords.doneSection} onPress={() => setAskDone(was => !was)} testID="mine-section-name-done-label">
          <Text style={{ fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.ink }}>{mineWords.doneSection}</Text>
        </Pressable>
      </View>
    </ModalLayer>}
    {binning !== null && sectionBoard && <DeleteConfirmHost labels={labels} busy={halted} title={S.deleteConfirm} titleId="mine-section-delete-title"
      costs={[S.deleteCost]} confirmLabel={S.deleteGo} icon={icon('fas fa-trash')}
      onConfirm={() => { const id = binning; setBinning(null); void sectionWrite({ type: 'section.delete', tenantId: sectionBoard.tenantId, sectionId: id }); }}
      onCancel={() => setBinning(null)} />}
    {duplicating && sectionBoard && <ModalLayer labels={labels} onCancel={() => setDuplicating(null)}>
      <MineSectionDuplicate sectionName={duplicating.name} spaceId={sectionBoard.spaceId} spaces={[]} where={duplicating.where}
        labels={S.duplicate} icon={icon} submitting={halted}
        renderDateInput={field => <input type="date" aria-label={field.label} defaultValue={field.defaultValue} disabled={field.disabled}
          onChange={event => field.onChange(event.target.value)} data-testid="mine-section-duplicate-shift-input" />}
        onCancel={() => setDuplicating(null)}
        onSubmit={answers => {
          const { sectionId } = duplicating;
          setDuplicating(null);
          void sectionWrite({ type: 'section.duplicate', tenantId: sectionBoard.tenantId, sectionId, body: { ...mineSectionDuplicateBody(answers) } });
        }}
        testID="mine-section-duplicate" />
    </ModalLayer>}
    {duePanel}
    </div>
    </div>}
  </View>;
}

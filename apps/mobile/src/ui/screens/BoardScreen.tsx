import { spaceNavigationLabels } from '@piju/ui/space-navigation-labels';
import { rememberSpaceVisit } from '@piju/core/view/spaceNavigation';
/**
 * One board, every section at once (round 3, R4) — the desktop's own space
 * list: `myTasks(…, space)`, grouped by section unless the reader groups it
 * otherwise, drawn by the same `GroupedList` My tasks draws.
 *
 * ⚠️ A DONE SECTION'S HEADER CARRIES A TICK. Moving a card there is a
 * completion rather than a move — `sections.is_done_section` — and the header
 * says so rather than making somebody discover it.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Dimensions, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { completedTaskNews, Fab, useDone, useNotice } from '../parts';
import { openCapture } from '../sheets/CaptureSheet';
import { TaskRow } from '../TaskRow';
import { type MoveTarget } from '../rowPickers';
import { CalendarScreen } from './CalendarScreen';
import { useDragReorder } from '../dragReorder';
import { GroupedList, groupHeading, keyOf } from '../GroupedList';
import { useSectionEditor } from '../useSectionEditor';
import { NATIVE_HOLD, TaskHold } from '../TaskHold';
import { TaskActions, type MoveNeighbours } from '../TaskActions';
import { BulkToolbar } from '../BulkToolbar';
import { type DisplayChoice, type DisplayFilterRow, type DisplayRowColumnsSection, type DisplaySheetProps } from '../sheets/DisplaySheet';
import { useRowColumns } from '../useRowColumns';
import { rowColumnItems } from '../rowColumnItems';
import { bulkBar, bulkOutcome, mineLabels } from '@piju/ui/mine-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { ContextMenu, type Anchor, type MenuGroup } from '../sheets/ContextMenu';
import { planWithAiRow } from '../planWithAiRow';
import { HeaderIcon, TitleMenu, displayHeaderItem, headerMenu, layoutMenu, menuSignature, selectHeaderItems } from '../MoreMenu';
import { type WhenSheetProps } from '../sheets/WhenSheet';
import { useSheet } from '../sheets/host';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { Glyph, ICON } from '../icons';
import { hasSpaceIcon, SpaceIcon } from '../SpaceIcon';
import { tabBarLabels } from '@piju/ui/tab-bar-labels';
import { RAIL_CLEARANCE } from '../surface';
import { readCollapsedSections, readDisplay, writeCollapsedSections, writeDisplay } from '../nav';
import { colour, muteColour, space, text, themed } from '../theme';
import { strings } from '../strings';
import { searchStrings } from '../search-strings';
import { useApp, useView } from '../state';
import { presetItems } from '../pinning';
import { layoutFallback, layoutToViewMode, readPhoneViewState, useSavedViewMenu, writePhoneViewState } from '../useSavedViewMenu';
import { canEditBoard, canManageBoard, spaceFace, spaceMarks } from '@piju/core/view/boards';
import {
  fieldIdOf, myTasks,
  type Group, type MineCompletedWindow, type MineDueWindow, type MineField, type MineGroupBy, type MineNarrow, type MinePastWindow,
  type MineSort, type MineSortStack,
} from '@piju/core/view/mine';
import { defaultSavedView, storedMe, storedSavedViews, type StoredSavedView } from '@piju/core/store/store';
import { facets, KINDS, UNASSIGNED } from '@piju/core/view/search';
import { storedPeople } from '@piju/core/store/store';
import {
  assignTask, completeTask, createSavedView, deleteTask, editTask, moveTask, pinSpace, reopenTask,
  scheduleTask, updateSavedView,
} from '@piju/core/actions/write';
import { PRIORITIES } from '@piju/core/capture/parse';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import type { Card } from '@piju/core/view/cards';

/** The Display panel's filter rows, as the plain `Record<string,string>` it drafts (`''` is "All"). */
const KIND_KEY = 'kind', ASSIGNEE_KEY = 'assigneeId', PRIORITY_KEY = 'priority', DUE_KEY = 'due', LABEL_KEY = 'labelId';
/** Open / Done only — `hideDone` / `completed: 'set'` (O22, fact 7). */
const STATUS_KEY = 'status';
const CREATOR_KEY = 'creator', CREATED_KEY = 'created', MODIFIED_KEY = 'modified', COMPLETED_KEY = 'completed';
/** One row per field column — `field:<id>`: any answer, none, or one of a select's choices. */
const FIELD_KEY = 'field:';

/** `TaskSort::OPTIONS` less manual (the empty stack), in core's words; field keys are added per board. */
const SPACE_SORTS: readonly MineSort[] = ['title', 'when', 'priority', 'assignee', 'creator', 'label', 'created', 'modified', 'completed'];
/** `TaskGrouping::OPTIONS` — section first, the space's own arrangement; field keys are added per board. */
const SPACE_GROUPS: readonly MineGroupBy[] = ['section', 'due', 'assignee', 'priority', 'creator', 'created', 'modified', 'completed', 'label'];
/** The old pager's sort words (`orderBoardCards` and D10), for a mark written before R4. */
const OLD_SORTS = new Set(['priority', 'title', 'assignee', 'creator', 'label', 'created', 'modified', 'completed']);

type SpaceSort = MineSort | MineSortStack;
type SpaceDisplay = { sort: SpaceSort; narrow: MineNarrow; group: MineGroupBy };

/**
 * The board's display mark. Round 3, R4: the pager's `{sort, filters}` reads
 * once as `{sort, narrow, group}` — `board` is manual (`[]`), `due` is `when`;
 * filters 1:1, `done: true` (Done only) is `completed: 'set'` and `done: false`
 * (Open only) `hideDone`. A mark in the new shape reads as it is.
 */
export function readSpaceDisplay(saved: Record<string, unknown>): SpaceDisplay {
  const raw = saved.sort;
  const sort: SpaceSort = Array.isArray(raw) ? raw as MineSortStack
    : typeof raw === 'string' && (OLD_SORTS.has(raw) || raw === 'when' || fieldIdOf(raw) !== null) ? raw as MineSort
    : raw === 'due' ? 'when' : [];

  if (saved.narrow && typeof saved.narrow === 'object') {
    return { sort, narrow: saved.narrow as MineNarrow, group: typeof saved.group === 'string' ? saved.group as MineGroupBy : 'section' };
  }

  const old = (saved.filters && typeof saved.filters === 'object' ? saved.filters : {}) as Record<string, unknown>;
  const text = (value: unknown): string | null => (value == null || value === '' ? null : String(value));
  const id = (value: unknown): number | null => (text(value) === null ? null : Number(value));
  const done = typeof old.done === 'boolean' ? old.done : old.status === 'done' ? true : old.status === 'open' ? false : null;

  return {
    sort,
    group: 'section',
    narrow: {
      kind: text(old.kind), assigneeId: id(old.assigneeId), priority: text(old.priority), labelId: id(old.labelId),
      due: text(old.due) as MineDueWindow | null, creatorId: id(old.creatorId ?? old.creator),
      created: text(old.created) as MinePastWindow | null, modified: text(old.modified) as MinePastWindow | null,
      completed: done === true ? 'set' : text(old.completed) as MineCompletedWindow | null,
      hideDone: done === false ? true : null,
    },
  };
}

/** `MineNarrow` ⇄ the Display panel's rows. Status carries Done only (`completed: 'set'`) and Open only (`hideDone`). */
function encodeNarrow(narrow: MineNarrow, fields: readonly MineField[]): Record<string, string> {
  const at = (value: number | null | undefined): string => (value != null ? String(value) : '');

  return {
    [KIND_KEY]: narrow.kind ?? '',
    [ASSIGNEE_KEY]: at(narrow.assigneeId),
    [PRIORITY_KEY]: narrow.priority ?? '',
    [DUE_KEY]: narrow.due ?? '',
    [LABEL_KEY]: at(narrow.labelId),
    [STATUS_KEY]: narrow.completed === 'set' ? 'done' : narrow.hideDone ? 'open' : '',
    [CREATOR_KEY]: at(narrow.creatorId),
    [CREATED_KEY]: narrow.created ?? '',
    [MODIFIED_KEY]: narrow.modified ?? '',
    [COMPLETED_KEY]: narrow.completed === 'set' ? '' : narrow.completed ?? '',
    ...Object.fromEntries(fields.map((field) => [`${FIELD_KEY}${field.id}`, narrow.fieldId !== field.id ? ''
      : narrow.fieldOp ? `op:${narrow.fieldOp}` : narrow.fieldValue ? `v:${narrow.fieldValue}` : ''])),
  };
}

function decodeNarrow(encoded: Record<string, string>, was: MineNarrow): MineNarrow {
  const id = (value: string | undefined): number | null => (value ? Number(value) : null);
  // One field at a time, as `SpaceFilters` reads it: the first row answered.
  const [fieldKey, fieldPick] = Object.entries(encoded).find(([key, value]) => key.startsWith(FIELD_KEY) && value !== '') ?? [null, ''];

  return {
    // A saved view's search stays: the panel has no row for it.
    ...was,
    kind: encoded[KIND_KEY] || null,
    assigneeId: id(encoded[ASSIGNEE_KEY]),
    priority: encoded[PRIORITY_KEY] || null,
    due: (encoded[DUE_KEY] || null) as MineDueWindow | null,
    labelId: id(encoded[LABEL_KEY]),
    creatorId: id(encoded[CREATOR_KEY]),
    created: (encoded[CREATED_KEY] || null) as MinePastWindow | null,
    modified: (encoded[MODIFIED_KEY] || null) as MinePastWindow | null,
    completed: encoded[STATUS_KEY] === 'done' ? 'set' : (encoded[COMPLETED_KEY] || null) as MineCompletedWindow | null,
    hideDone: encoded[STATUS_KEY] === 'open' ? true : null,
    fieldId: fieldKey === null ? null : Number(fieldKey.slice(FIELD_KEY.length)),
    fieldOp: fieldPick.startsWith('op:') ? fieldPick.slice(3) as 'set' | 'none' : null,
    fieldValue: fieldPick.startsWith('v:') ? fieldPick.slice(2) : null,
  };
}

/** Fix round, finding 3: one mark per board, never a shared `display_board`. */
const boardDisplayKey = (tenantId: number, spaceId: number): string => `board:${tenantId}:${spaceId}`;

/** O16: a space's layout, the same four as My tasks — its own per-device mark, apart from the display mark. */
type BoardLayout = 'list' | 'agenda' | 'month' | 'schedule';
const BOARD_LAYOUTS: readonly BoardLayout[] = ['list', 'agenda', 'month', 'schedule'];
const boardLayoutKey = (tenantId: number, spaceId: number): string => `boardlayout:${tenantId}:${spaceId}`;

const NONE = 'none';

// Fix round, finding 9: a FUNCTION, read fresh on every call — not a
// module-level const frozen at import time (`MyTasksScreen.tsx`'s own
// identical fix and comment). The native menu itself works on every iOS
// version this app ships (deployment target 16.4); the board has no badge
// to gate separately.
const isNativeMenuSupported = (): boolean => Platform.OS === 'ios';

export function BoardScreen({ tenantId, spaceId, onOpen, onOpenNotes, onOpenSearch, onOpenSettings, onPlanWithAi, onSwitchSpace }: {
  tenantId: number;
  spaceId: number;
  onOpen: (card: Card) => void;
  /** The web mast's "Plan with AI", opened on this board — a `⋯` row, online-only. */
  onPlanWithAi?: () => void;
  onSwitchSpace?: () => void;
  /**
   * ⚠️ NOTES ARE A SIBLING OF THE BOARD, NOT A SECTION OF IT. A note has no
   * deadline, no assignee and no done, so putting one in the section switcher
   * would put two kinds of thing under one set of controls — which is what the
   * web's own tab avoids.
   */
  onOpenNotes?: () => void;
  /** Search scoped to this board: its tasks (menu) or its files (band). */
  onOpenSearch?: (kind: 'tasks' | 'files') => void;
  /** S4: the space's Settings (name, picture, archive), a row of the title's menu. */
  onOpenSettings?: () => void;
}): React.ReactElement {
  const app = useApp();
  useFocusEffect(useCallback(() => {
    void rememberSpaceVisit(app.db, tenantId, spaceId).then(() => app.touch()).catch(() => undefined);
  }, [app.db, tenantId, spaceId]));
  const sayDone = useDone();
  const notice = useNotice();
  const navigation = useNavigation();
  // Round 3, R4: the web's space controls — `TaskSort`, `TaskGrouping`, `SpaceFilters` — as `myTasks(…, space)` reads them.
  const [narrow, setNarrow] = useState<MineNarrow>({});
  // The empty stack is manual order, the board's own (`links.rank`).
  const [sort, setSort] = useState<SpaceSort>([]);
  const [group, setGroup] = useState<MineGroupBy>('section');
  const [layout, setLayout] = useState<BoardLayout>('list');
  /** The Display sheet's "Show sub-tasks", kept with the layout for this space on this device. */
  const [showSubtasks, setShowSubtasks] = useState(true);
  // D9: a folded section, per device — My tasks' own mark, keyed `section:tenant:id`.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const openWhen = useSheet<WhenSheetProps>('whenSheet');
  const [acting, setActing] = useState<{ card: Card; at?: Anchor } | null>(null);
  // D7: one board, so every ticked row already shares a tenant and section
  // list — `ownsPickers` is unconditionally true here, unlike My tasks.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  // Fix round, finding 5: measured, not guessed — the bar's own height,
  // added to the list's own bottom padding while it is showing, so the
  // last row still clears it.
  const [bulkBarHeight, setBulkBarHeight] = useState(0);
  const insets = useSafeAreaInsets();
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const menuButtonRef = useRef<View>(null);
  // O17: the title's own menu (Pin, Settings), anchored under the name.
  const [titleMenuAt, setTitleMenuAt] = useState<{ x: number; y: number } | null>(null);
  const titleGroupsRef = useRef<MenuGroup[]>([]);
  const [titleSignature, setTitleSignature] = useState('');
  const titleRef = useRef<View>(null);
  const openDisplay = useSheet<DisplaySheetProps>('displaySheet');
  // D-phone-redesign: this board's own space id — the web's own `column_preferences` key.
  const rowColumns = useRowColumns(spaceId);
  // The board name is always this one here — never drawn on its own board,
  // whatever the column preference says; the workspace is in the band above.
  const rowHidden = useMemo(() => new Set([...rowColumns.hidden, 'space' as const, 'workspace' as const]), [rowColumns.hidden]);
  // A task placed here from another space names its home; this space's own say nothing.
  const placedHidden = useMemo(() => new Set([...rowColumns.hidden, 'workspace' as const]), [rowColumns.hidden]);

  // Round 3, item 3: the Display panel's own choice — sort, grouping and every
  // filter — is a per-device mark (`nav.ts`'s `readDisplay`/`writeDisplay`),
  // loaded once and never re-read off a revision: a device preference, not a projection.
  useEffect(() => {
    let alive = true;

    setLayout('list');
    setShowSubtasks(true);
    void readCollapsedSections(app.db).then((held) => { if (alive) setCollapsed(held); });
    void readDisplay(app.db, boardLayoutKey(tenantId, spaceId)).then((saved) => {
      if (alive && BOARD_LAYOUTS.includes(saved?.layout as BoardLayout)) setLayout(saved?.layout as BoardLayout);
      if (alive && typeof saved?.showSubtasks === 'boolean') setShowSubtasks(saved.showSubtasks);
    });
    void readDisplay(app.db, boardDisplayKey(tenantId, spaceId)).then(async (saved) => {
      if (!alive) return;

      // D11 (review): no state of the reader's own — the board's default view, as its bare URL opens.
      if (!saved) {
        const fallback = defaultSavedView(await storedSavedViews(app.db, { tenantId, spaceId }));

        if (alive && fallback) applyView(fallback, (await storedMe(app.db))?.id ?? null);

        return;
      }

      const read = readSpaceDisplay(saved);

      setSort(read.sort);
      setNarrow(read.narrow);
      setGroup(read.group);
    });

    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, spaceId]);

  // Fact 3: the desktop's own space read — sub-tasks folded under a drawn parent in the list, the field columns always.
  const view = useView(
    (held) => myTasks(
      held.db, held.today, null, 'all', narrow, sort, group, 'asc', true, layout === 'list', true, false, { tenantId, spaceId }, held.clockFormat
    ),
    [tenantId, spaceId, narrow, sort, group, layout, app.clockFormat]
  );
  // ⚠️ THIS BOARD, THE COMMON CASE — the bulk assignee menu offers who can
  // see it (`TaskService::assign`'s own `canView` check); `offered.people`
  // below stays the whole roster for filters
  // (`packages/core/view/search.ts`'s facets). A card can be cross-posted
  // (`links.is_home`) and keep a DIFFERENT home board than this one — see
  // `bulkAssigneePeople` below, which is what the bulk bar actually offers.
  const people = useView((held) => storedPeople(held.db, tenantId, spaceId), [tenantId, spaceId]) ?? [];
  const offered = useView((held) => facets(held.db, spaceId, tenantId), [tenantId, spaceId]);

  // O17: the face the header draws beside the name — local, so it shows offline.
  const face = useView((held) => spaceFace(held.db, tenantId, spaceId), [tenantId, spaceId]);

  // D11: this board's own saved views, read-only, applied offline.
  const savedViews = useView((held) => storedSavedViews(held.db, { tenantId, spaceId }), [tenantId, spaceId]);
  // S9, then O25: the board's saved views live in the title menu's "Views ›" row, the same menu My tasks' header item has.
  // The presets are core's `presetsFor('board')` — Mine's Pinned and Snoozed lists are not offered here, "Waiting on others" is.
  // The reader from the store, as the cold mount reads it, so an `assignee=me` state never resolves against nobody.
  const storedReader = useView((held) => storedMe(held.db), []);
  const meId = storedReader?.id ?? offered?.people.find((one) => one.isMe)?.id ?? null;
  // Unknown, "me" is nobody: `readPhoneViewState('assignee=me', null)` narrows nothing and would read as an unfiltered board.
  const needsMe = (state: string): boolean => meId === null && /(^|&)(assignee=(me|others)|creator=me)(&|$)/.test(state);
  const stateNow = writePhoneViewState({ sort, group, narrow, filter: null }, meId);
  const isCurrent = (saved: StoredSavedView): boolean => !needsMe(saved.state) && saved.state === stateNow && layoutFallback(saved.view, saved.mode) === layout;
  const presetOn = (state: string): boolean => !needsMe(state) && writePhoneViewState(readPhoneViewState(state, meId), meId) === stateNow;
  const defaultView = defaultSavedView(savedViews ?? []);
  const atPlain = stateNow === writePhoneViewState({ sort: [], group: 'section', narrow: {}, filter: null }, meId) && layout === 'list';
  const atDefault = defaultView ? isCurrent(defaultView) : atPlain;
  const savedMenu = useSavedViewMenu({
    surface: 'space',
    savedViews,
    presets: presetItems('board', app.locale),
    stateNow,
    dep: `${layout}|${meId}`,
    isCurrent,
    presetOn,
    applyPreset: (state) => {
      const read = readPhoneViewState(state, meId);

      applyDisplay({ sort: read.sort, narrow: read.narrow, group: read.group });
    },
    // The ticked view pressed again is back to the board's own order.
    applyView: (picked) => (isCurrent(picked) ? clearView() : applyView(picked, meId)),
    atDefault,
    reset: () => {
      if (defaultView) return applyView(defaultView, meId);

      clearView();
      applyLayout('list');
    },
    create: (name, isDefault) => {
      const onScreen = layoutToViewMode(layout);

      return createSavedView(app.db, { name, view: onScreen.view, mode: onScreen.mode, spaceId, scope: null, state: stateNow, isDefault });
    },
    update: (saved) => {
      const stored = layoutFallback(saved.view, saved.mode) === layout;
      const onScreen = layoutToViewMode(layout);

      void updateSavedView(app.db, saved.id, {
        view: stored ? saved.view : onScreen.view, mode: stored ? saved.mode : onScreen.mode, state: stateNow,
      }).then(() => app.touch());
    },
  });
  // What is on, by name — nothing when the screen is no preset and no saved view.
  const activeName = atPlain && !defaultView ? null : (savedViews ?? []).find(isCurrent)?.name ?? savedMenu.groups[0].items.find((one) => one.on)?.label ?? null;

  // S2: the section tools are the reader's only when their role here can edit.
  const canEditSections = useView((held) => canEditBoard(held.db, tenantId, spaceId), [tenantId, spaceId]) === true;
  // Fact 9: Settings is the manager's, as the web mast's `settingsHref` (`SpaceMast.php:162`).
  const canManage = useView((held) => canManageBoard(held.db, tenantId, spaceId), [tenantId, spaceId]) === true;

  // A section's collapse is its own key, shared with My tasks; every other bucket ("No section", a due or
  // field bucket) is every board's, so it names this one.
  const foldKey = (key: string): string => (key.startsWith('section:') ? key : `${key}:${spaceId}`);
  const isFolded = (key: string): boolean => collapsed.has(foldKey(key));
  // Every row on screen, a drawn parent's sub-tasks included — never a folded section's (`useMineSelection`'s `visibleIds`).
  const cards: Card[] = (view?.groups ?? []).filter((one) => !isFolded(one.key))
    .flatMap((one) => one.cards.flatMap((card) => [card, ...(showSubtasks ? view?.children[keyOf(card.tenantId, card.id)] ?? [] : [])]));
  const drawnIds = [...(view?.groups ?? []).flatMap((one) => one.cards), ...Object.values(view?.children ?? {}).flat()].map((card) => card.id);
  // The name, workspace and pin, and per row "also on", `1 of 2` and whether the reader may edit it — `board()`'s facts.
  const marks = useView((held) => spaceMarks(held.db, tenantId, spaceId, drawnIds), [tenantId, spaceId, drawnIds.join(',')]);
  /** Fact 9: every row write — a drag, Move up/down — is the row's own `canEdit` (`ListHost.tsx:1526`). */
  const canEdit = (card: Card): boolean => marks?.editable.has(card.id) === true;
  /** O21: a row's swipe Move — this space's own sections. */
  const sectionMove: MoveTarget = {
    sections: view?.sections ?? [],
    place: (card, sectionId) => moveTask(app.db, card.tenantId, card.id, { spaceId, sectionId, at: 'end' }),
  };

  // ⚠️ THE SELECTED TASKS' OWN HOME BOARDS, NOT THIS SCREEN'S. A card drawn
  // here can be cross-posted (`links.is_home` false) and keep a different
  // `spaceId` as its home — and `TaskService::assign` checks THAT board's
  // roster, not this one's. Distinct and small in practice (bulk-selecting
  // spans a handful of boards at most), so up to `CHEAP_HOME_BOARDS` of them
  // each get their own `storedPeople` read and the offer is their
  // intersection — nobody a selected task's own board would refuse. Past
  // that cap, fanning out stops being cheap: the whole workspace roster is
  // offered instead and a wrong pick is simply refused per task, same as
  // the server would refuse it directly.
  const CHEAP_HOME_BOARDS = 8;
  const pickedHomeSpaceIds = [...new Set(cards.filter((one) => picked.has(one.id)).map((one) => one.spaceId))];
  // Nothing selected, or every selected task is at home right here: `people`
  // (already loaded, this board's own) is both correct and free.
  const simpleAssign = pickedHomeSpaceIds.length === 0 || (pickedHomeSpaceIds.length === 1 && pickedHomeSpaceIds[0] === spaceId);
  const [crossBoardPeople, setCrossBoardPeople] = useState<typeof people | null>(null);

  // ⚠️ NOT `useView` — that hook (and this file's own test mock of it) treats
  // its read as a synchronous value, and combining several `storedPeople`
  // reads genuinely needs `Promise.all`. Plain effect + state instead, same
  // shape as the saved-display read above.
  //
  // ⚠️ `people` IS DELIBERATELY NOT A DEPENDENCY. This mock (and every other
  // `useView` caller) hands back a fresh array reference on every render when
  // its own query comes up empty — listing it here re-fires the effect every
  // render, `setCrossBoardPeople` included, forever. `bulkAssigneePeople`
  // below reads it straight from this render's closure instead, so it is
  // never stale.
  useEffect(() => {
    let alive = true;

    if (simpleAssign) {
      setCrossBoardPeople(null);
    } else if (pickedHomeSpaceIds.length > CHEAP_HOME_BOARDS) {
      // `Promise.resolve(...)`: a test's own `storedPeople` stand-in returns a
      // plain array, not a promise — same as the real one either way.
      void Promise.resolve(storedPeople(app.db, tenantId)).then((roster) => { if (alive) setCrossBoardPeople(roster); });
    } else {
      void Promise.all(pickedHomeSpaceIds.map((id) => storedPeople(app.db, tenantId, id))).then((rosters) => {
        if (!alive) return;

        const idsPerBoard = rosters.map((roster) => new Set(roster.map((one) => one.id)));

        setCrossBoardPeople(rosters[0].filter((one) => idsPerBoard.every((ids) => ids.has(one.id))));
      });
    }

    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, spaceId, simpleAssign, pickedHomeSpaceIds.join(',')]);

  const bulkAssigneePeople = crossBoardPeople ?? people;

  // Finding 11: a move's neighbours are only honest against the FULL board, in manual order, by section.
  const narrowed = view?.narrowed ?? 0;
  const arranged = group === 'section' && Array.isArray(sort) && sort.length === 0 && narrowed === 0 && !narrow.q?.trim();
  const pool = new Map((view?.groups ?? []).flatMap((one) => one.cards).map((card) => [keyOf(card.tenantId, card.id), card]));
  /** A section group's id: `null` for "No section", `undefined` for anything that is not a section. */
  const sectionIdOf = (key: string): number | null | undefined =>
    key.startsWith('nosection:') ? null : key.startsWith('section:') ? Number(key.split(':')[2]) : undefined;
  /**
   * Long-press, then move: the same gate as Move up/down (`moveNeighboursFor`),
   * never while selecting, and the same write — `task.move` naming this board
   * and the section it lands in, anchored as Move up/down would be; into
   * another section naming both new neighbours, as the desktop's own drop does.
   */
  const drag = useDragReorder({
    enabled: arranged && view != null && !selecting,
    lanes: (view?.groups ?? []).map((one) => ({
      key: one.key,
      head: true,
      locked: isFolded(one.key),
      name: groupHeading(one, group, app.locale, view?.fields),
      ids: isFolded(one.key) ? [] : one.cards.map((card) => keyOf(card.tenantId, card.id)),
    })),
    version: view,
    words: mineLabels(app.locale),
    edgeBottom: RAIL_CLEARANCE,
    onDrop: async ({ id, from, to, ids, up }) => {
      const card = pool.get(id);
      const sectionId = sectionIdOf(to);

      if (!card || sectionId === undefined || !canEdit(card)) return;

      const landed = ids.flatMap((one) => pool.get(one) ?? []);

      await moveTask(app.db, card.tenantId, card.id, { spaceId, sectionId, ...dropAnchor(landed, card.id, card.tenantId, up, from !== to) });
      app.touch();
    },
  });

  const toggleFolded = (key: string): void => {
    // Re-read first: My tasks writes the same mark from its own tab.
    void readCollapsedSections(app.db).then((held) => {
      const next = new Set(held);

      if (next.has(foldKey(key))) next.delete(foldKey(key)); else next.add(foldKey(key));
      setCollapsed(next);
      void writeCollapsedSections(app.db, next);
    });
  };

  // D3: a card whose row left the current filter/section keeps no stale tick.
  useEffect(() => {
    const reachable = new Set(cards.map((one) => one.id));

    setPicked((was) => {
      const next = new Set([...was].filter((id) => reachable.has(id)));

      return next.size === was.size ? was : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards.map((one) => one.id).join(',')]);

  // S2 / R5 ─ a board's section tools (`useSectionEditor`): the web's whole menu on a header's hold.
  const words = mobileLabels(app.locale);
  const editor = useSectionEditor({
    tenantId, spaceId, sections: view?.sections ?? [], canEdit: canEditSections, inSpace: true, testIDPrefix: 'board',
    // Re-read first, as `toggleFolded` does: My tasks writes the same mark. Real sections only.
    foldAll: (open) => void readCollapsedSections(app.db).then((held) => {
      const next = new Set(held);

      for (const one of view?.groups ?? []) {
        if (!one.key.startsWith('section:')) continue;
        if (open) next.delete(one.key); else next.add(one.key);
      }
      setCollapsed(next);
      void writeCollapsedSections(app.db, next);
    }),
  });

  const exitSelecting = () => { setSelecting(false); setPicked(new Set()); };
  const togglePick = (id: number) => setPicked((was) => {
    const next = new Set(was);

    if (next.has(id)) next.delete(id); else next.add(id);

    return next;
  });

  /**
   * D7 (fix round, finding 7): one command per ticked row, SEQUENTIALLY and
   * in reading order (`Mine.tsx:998-1017`'s own `runAct`) — never
   * `Promise.all`, which fires every command in one burst with no order and
   * turns one refusal into an unhandled rejection instead of a tally. `busy`
   * (guarding a second run) clears only once the whole pass is done; the
   * ticks clear either way, but the MODE stays on — a reader who just bulk-
   * completed three rows is usually about to pick three more.
   */
  const bulk = async (run: (id: number) => Promise<unknown>, deleting = false): Promise<void> => {
    if (bulkBusy) return;

    const ids = cards.filter((one) => picked.has(one.id)).map((one) => one.id);

    setBulkBusy(true);
    let done = 0;
    let missed = 0;

    for (const id of ids) {
      try {
        await run(id);
        done += 1;
      } catch {
        missed += 1;
      }
    }

    app.touch();
    setPicked(new Set());
    setBulkBusy(false);

    // Fix round, finding 8 (owner): a brief timed banner, not a blocking `Alert`.
    notice(bulkOutcome(app.locale, done, missed, deleting));
  };

  const confirmBulkDelete = () => Alert.alert(taskDetailLabels(app.locale).deleteFile, undefined, [
    { text: taskDetailLabels(app.locale).confirmCancel, style: 'cancel' },
    { text: taskDetailLabels(app.locale).deleteFile, style: 'destructive', onPress: () => void bulk((id) => deleteTask(app.db, tenantId, id), true) },
  ]);

  // ⚠️ THE NATIVE HEADER'S OWN TITLE, BOARD NAME ONLY (D9, P3) — the board's
  // name is not known until `view` lands, so `Shell` gives this route no
  // static one. Two workspaces can each hold a "Marketing", and this screen is
  // reached from lists that span every membership — but a shared
  // `name · workspace` title line truncates the workspace away on a narrow
  // one (adversarial review), so the workspace is the note under it instead
  // (below, in the sticky header), the way the web's own space header keeps
  // them apart.
  // Fix round, finding 3: how many filters are on (`narrowed`, above) — the
  // `⋯` badge below, and (D4) the reason Move up/down withdraws under any filter.

  /**
   * Fix round, finding 4: `menuGroups` built ONCE (`useMemo`), items reading
   * `actionsRef.current` — `MyTasksScreen.tsx`'s own identical fix and its
   * comment on why (a fresh array in the header effect's deps re-ran it on
   * every scroll-driven render, breaking scroll-to-top).
   */
  const actionsRef = useRef({ openMenu: () => {}, openDisplay: () => {}, toggleSelect: () => setSelecting(true), planWithAi: () => {}, search: () => {}, pin: () => {}, settings: () => {}, openTitle: () => {} });

  actionsRef.current.openDisplay = () => openDisplayForBoard();
  actionsRef.current.toggleSelect = () => setSelecting(true);
  actionsRef.current.planWithAi = () => onPlanWithAi?.();
  actionsRef.current.search = () => onOpenSearch?.('tasks');
  actionsRef.current.settings = () => onOpenSettings?.();

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layoutControl = useMemo(() => layoutMenu(app.locale, layout, applyLayout), [app.locale, layout]);

  useEffect(() => {
    // Fix round, finding 1: restored — select mode's own effect, below, is
    // the only place that ever sets these away from the screen's own.
    // `headerLeft` is reset unconditionally, whether or not `view` has
    // landed yet — the title only once it names the real board (device bug:
    // a bare `title: undefined` here falls back to the ROUTE NAME, never
    // back to a screen's own static option, on this native-stack build).
    if (selecting) return;

    // O17: the name is a dropdown title — the space's face, the name, a ⌄. It is
    // a custom `headerTitle` (not a native one) so the native back button and
    // the next screen's back label, which read `title`, are untouched.
    navigation.setOptions({
      headerLeft: undefined,
      unstable_headerLeftItems: undefined,
      ...(marks ? {
        title: marks.name,
        headerTitle: () => {
          const faceAndName = (
            <>
              <View style={styles.titleRow}>
              {face?.emoji
                ? <Text style={styles.titleEmoji}>{face.emoji}</Text>
                : face?.icon && hasSpaceIcon(face.icon)
                  ? <SpaceIcon glyph={face.icon} size={ICON.inline + 2} color={muteColour(face.color) ?? colour.accentDeep} />
                  : <Glyph name="board" size={ICON.inline + 2} color={muteColour(face?.color ?? null) ?? colour.accentDeep} />}
              <Text style={[text.body, styles.titleName]} numberOfLines={1}>
                {marks.name}
                {activeName ? <Text style={styles.titleView}>{` · ${activeName}`}</Text> : null}
              </Text>
              <Glyph name="expand" size={ICON.tiny} color={colour.faint} />
              </View>
              {/* Only when there is one to tell apart (adversarial review): an empty Text still lays out a line. */}
              {app.manyWorkspaces && marks.workspaceName ? <Text style={[text.small, styles.titleNote]} numberOfLines={1}>{marks.workspaceName}</Text> : null}
            </>
          );

          // iOS: the native Menu morphs out of the title (Liquid Glass); the title draws inside it, untouched.
          return Platform.OS === 'ios' ? (
            <TitleMenu groups={titleGroupsRef.current} live={titleGroupsRef} accessibilityLabel={marks.name} testID="board-title">
              <View style={styles.titleCol}>{faceAndName}</View>
            </TitleMenu>
          ) : (
            <Pressable
              ref={titleRef}
              onPress={() => actionsRef.current.openTitle()}
              hitSlop={8}
              style={styles.titleCol}
              accessibilityRole="button"
              accessibilityLabel={marks.name}
              testID="board-title"
            >{faceAndName}</Pressable>
          );
        },
      } : null),
    });
    // `titleSignature`: the rows' words and states — a new label or tick redraws the native menu; the acts come through `live`.
  }, [navigation, marks?.name, selecting, face?.icon, face?.emoji, face?.color, activeName, app.manyWorkspaces, marks?.workspaceName, titleSignature]);

  /**
   * Owner feedback (this round): select mode's own header — "N selected",
   * Select all/Deselect all on the left, Done on the right; no `⋯` (the
   * other effect's, backed off while this is true).
   */
  useEffect(() => {
    if (!selecting) return;

    const allPicked = cards.length > 0 && picked.size === cards.length;
    const bulk = bulkBar(app.locale, allPicked);

    navigation.setOptions({
      title: `${picked.size} ${bulk.selectedWord}`,
      headerTitle: undefined,
      headerLeft: () => (
        <Pressable onPress={() => setPicked(allPicked ? new Set() : new Set(cards.map((one) => one.id)))} hitSlop={12} accessibilityRole="button" testID="board-select-all">
          <Text style={text.body}>{bulk.selectAllLabel}</Text>
        </Pressable>
      ),
      headerRight: () => (
        <Pressable onPress={exitSelecting} hitSlop={12} accessibilityRole="button" testID="board-select-done">
          <Text style={[text.body, styles.doneWord]}>{strings.done}</Text>
        </Pressable>
      ),
      unstable_headerRightItems: undefined,
      ...selectHeaderItems(bulk.selectAllLabel, () => setPicked(allPicked ? new Set() : new Set(cards.map((one) => one.id))), strings.done, exitSelecting),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, selecting, picked, cards.map((one) => one.id).join(',')]);

  /**
   * Fix round, finding 2: the tab bar (`Shell`'s `Tabs`, two `getParent()`s
   * up) is hidden ONLY while this effect's own cleanup has not yet run —
   * mount-to-unmount, and on every `selecting` flip, which covers a screen
   * POPPED mid-select (swipe-back, Android back) exactly as it covers Done.
   * `blur` (switching tabs while still selecting) is covered too.
   */
  useEffect(() => {
    // ⚠️ ONE LEVEL UP, the TAB's own screen: each tab hosts its own stack, so
    // this screen's parent is the tab route, whose options the native tab
    // bar reads (`tabBarStyle.display` → `tabBarHidden`). Two levels up was
    // the root stack's `Tabs` screen, which nothing reads — the bar stayed and
    // covered the bulk bar.
    const tabs = navigation.getParent();

    if (!selecting) return undefined;

    tabs?.setOptions({ tabBarStyle: { display: 'none' } });
    const unsubBlur = navigation.addListener('blur', () => tabs?.setOptions({ tabBarStyle: undefined }));

    return () => {
      tabs?.setOptions({ tabBarStyle: undefined });
      unsubBlur();
    };
  }, [navigation, selecting]);

  /** Fix round, finding 2: a swipe-back/Android back leaves select mode first, rather than the screen. */
  useEffect(() => navigation.addListener('beforeRemove', (event: { preventDefault: () => void }) => {
    if (!selecting) return;

    event.preventDefault();
    exitSelecting();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [navigation, selecting]);

  /**
   * O24: the header's right side is Layout and Display; the old `⋯` rows
   * moved into the title's own dropdown (`titleGroups`, below). iOS draws
   * native items (Layout a menu, Display a button with the count as its
   * badge on 26+, a filled glyph below it); Android ignores those and takes
   * `headerRight`'s row of Pressables, Layout opening the JS `ContextMenu`.
   */
  useEffect(() => {
    // Fix round, finding 1: select mode's own header effect owns
    // `headerRight`/`unstable_headerRightItems` while it is on.
    if (selecting) return;

    const openMenu = () => {
      if (menuButtonRef.current?.measureInWindow) {
        menuButtonRef.current.measureInWindow((x, y, width, height) => setMenuAt({ x: x + width, y: y + height }));

        return;
      }

      setMenuAt({ x: Dimensions.get('window').width - insets.right - space.lg, y: 60 });
    };

    actionsRef.current.openMenu = openMenu;

    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerRow}>
          <HeaderIcon ref={menuButtonRef} glyph={layoutControl.glyph} label={layoutControl.label} onPress={() => actionsRef.current.openMenu()} testID="board-layout-open" />
          <HeaderIcon glyph="filter" label={strings.display} count={narrowed} onPress={() => actionsRef.current.openDisplay()} testID="board-display-open" />
        </View>
      ),
      ...(isNativeMenuSupported() ? {
        unstable_headerRightItems: () => [
          { ...headerMenu(layoutControl.groups, layoutControl.label, layoutControl.symbol), accessibilityLabel: layoutControl.label },
          displayHeaderItem(app.locale, narrowed, () => actionsRef.current.openDisplay()),
        ],
      } : { unstable_headerRightItems: undefined }),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, insets.right, selecting, narrowed, layoutControl]);

  // ⚠️ THE STATE IT WANTS, NEVER A TOGGLE ON THE WIRE. This reads the current
  // one and sends the opposite as an absolute value, which is what makes the
  // command survive a batch the outbox retries whole.
  const pin = async () => {
    if (!marks) {
      return;
    }

    await pinSpace(app.db, tenantId, spaceId, !marks.pinned);
    app.touch();
  };

  actionsRef.current.pin = () => void pin();
  actionsRef.current.openTitle = () => {
    if (titleRef.current?.measureInWindow) {
      titleRef.current.measureInWindow((x, y, width, height) => setTitleMenuAt({ x: x + width / 2, y: y + height }));

      return;
    }

    setTitleMenuAt({ x: Dimensions.get('window').width / 2, y: 60 });
  };

  // O17: one place for each space action — Pin here, and Rename/picture/Archive in Settings.
  // O24: the old `⋯` rows (Search, Select, Plan with AI) join them.
  const titleGroups: MenuGroup[] = [{
    key: 'here',
    items: [
      ...(onSwitchSpace ? [{ key: 'switch-space', label: spaceNavigationLabels(app.locale).switchSpace, onPress: onSwitchSpace }] : []),
      { key: 'views', label: mineLabels(app.locale).viewsMenu, glyph: 'views' as const, detail: activeName ?? undefined, onPress: () => {}, submenu: savedMenu.groups.flatMap((one) => one.items), submenuGroups: savedMenu.groups },
      // The band's Notes and Files icons, with the gates they had.
      ...(view && onOpenNotes ? [{ key: 'notes', label: strings.notes, glyph: 'notes' as const, onPress: onOpenNotes }] : []),
      ...(view && onOpenSearch ? [{ key: 'files', label: searchStrings.files, glyph: 'attach' as const, onPress: () => onOpenSearch('files') }] : []),
    ],
  }, {
    key: 'space',
    items: [
      ...(marks ? [{ key: 'pin', label: marks.pinned ? strings.unpinBoard : strings.pinBoard, glyph: 'pin' as const, onPress: () => actionsRef.current.pin() }] : []),
      ...(onOpenSettings && canManage ? [{ key: 'settings', label: tabBarLabels(app.locale).settings, glyph: 'settings' as const, onPress: () => actionsRef.current.settings() }] : []),
    ],
  }, {
    key: 'view',
    items: [
      ...(onOpenSearch ? [{ key: 'search', label: strings.search, glyph: 'search' as const, onPress: () => actionsRef.current.search() }] : []),
      // Select is a list gesture: a calendar layout has no rows to tick.
      ...(layout === 'list' ? [{ key: 'select', label: mineLabels(app.locale).bulkSelectShort, glyph: 'checklist' as const, onPress: () => actionsRef.current.toggleSelect() }] : []),
      ...(onPlanWithAi ? [planWithAiRow(app.locale, app.offline, () => actionsRef.current.planWithAi())] : []),
    ],
  }];
  titleGroupsRef.current = titleGroups;
  const titleNow = menuSignature(titleGroups);
  useEffect(() => setTitleSignature(titleNow), [titleNow]);

  const toggle = async (card: Card) => {
    await (card.done
      ? reopenTask(app.db, card.tenantId, card.id)
      : completeTask(app.db, card.tenantId, card.id));

    app.touch();
    if (!card.done) sayDone(await completedTaskNews(app, card));
  };

  return (
    <View style={styles.screen} collapsable={false} {...drag.handlers}>
      {/* ⚠️ `collapsable={false}`: SEE HomeScreen — without it UIKit never finds the ScrollView. */}
      {/* O25: the band (workspace, Notes, Files) moved into the title, so the list is the ScrollView's first child. */}
      {layout !== 'list' ? (
        // O16: Agenda/Month/Schedule of THIS space — `CalendarScreen` scrolls itself, so the
        // list's ScrollView and its sections are List-only; the saved-view chips sit above it.
        <View style={styles.list}>
          <CalendarScreen
            onOpen={onOpen}
            mode={layout}
            onMode={applyLayout}
            space={{ tenantId, spaceId, narrow }}
          />
        </View>
      ) : (
      <ScrollView
        {...drag.scroll}
        style={styles.list}
        contentContainerStyle={[styles.listBody, selecting ? { paddingBottom: bulkBarHeight + insets.bottom } : null]}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
      >
        {view ? (
          <GroupedList
            view={view}
            groupBy={view.group}
            locale={app.locale}
            drag={drag}
            pool={pool}
            collapsed={isFolded}
            onToggle={toggleFolded}
            testIDPrefix="board"
            empty={drawnIds.length === 0 ? <Text style={[text.small, styles.empty]}>{narrowed > 0 ? words.noTasksMatch : strings.nothingHere}</Text> : null}
            trailing={(card) => {
              const alsoOn = marks?.alsoOn.get(card.id) ?? [];
              const subtasks = marks?.subtasks.get(card.id);

              return [
                alsoOn.length ? `${strings.alsoOn} ${alsoOn.join(', ')}` : null,
                subtasks ? `${subtasks.done} of ${subtasks.total}` : null,
              ].filter(Boolean).join(' · ') || null;
            }}
            onHold={editor.onHold}
            holdActions={editor.holdActions}
            holdGroups={editor.holdGroups}
            hideEmpty={editor.hideEmpty}
            hideKids={(key) => !showSubtasks || editor.hideKids(key)}
            row={(card, { trailing, child }) => {
              const id = keyOf(card.tenantId, card.id);
              // Fact 9: a row the reader cannot edit is opened, never dragged.
              const draggable = !child && canEdit(card);
              const row = <TaskRow
                // Fact 9: the row's own rights, so a viewer's row offers no swipe write.
                card={card.canEdit === canEdit(card) ? card : { ...card, canEdit: canEdit(card) }}
                selecting={selecting}
                selected={picked.has(card.id)}
                onSelectToggle={() => togglePick(card.id)}
                onOpen={() => onOpen(card)}
                onToggle={() => void toggle(card)}
                hidden={card.tenantId === tenantId && card.spaceId === spaceId ? rowHidden : placedHidden}
                trailing={trailing}
                move={sectionMove}
                {...(NATIVE_HOLD ? {} : draggable ? drag.press(id, (at) => setActing({ card, at })) : { onLongPress: (at?: Anchor) => setActing({ card, at }) })}
              />;

              // iOS: the native menu, and its drag — the rows `acting`'s `TaskActions` draws below.
              return NATIVE_HOLD ? (
                <TaskHold
                  card={card}
                  off={selecting}
                  onOpen={() => onOpen(card)}
                  move={moveNeighboursFor(card)}
                  onSelect={() => { setSelecting(true); togglePick(card.id); }}
                  drag={draggable ? drag.hold(id) : undefined}
                >{row}</TaskHold>
              ) : row;
            }}
          />
        ) : null}

        {/* S2: a new section, last — the pager's trailing +. */}
        {view && group === 'section' ? editor.addRow : null}
      </ScrollView>
      )}

      {/*
        Owner feedback (this round): the hosted web `MineBulkBar` read as a
        desktop toolbar at phone width. `BulkToolbar` is the phone-native
        replacement — one row of 6 icon buttons, pinned above the (now
        hidden) tab bar; `MineBulkBar` itself is untouched, for the web.
      */}
      {selecting ? (
        <View style={[styles.bulkBar, { bottom: insets.bottom }]} onLayout={(event) => setBulkBarHeight(event.nativeEvent.layout.height)}>
          <BulkToolbar
            testIDPrefix="board-bulk"
            count={picked.size}
            allDone={picked.size > 0 && cards.filter((one) => picked.has(one.id)).every((one) => one.done)}
            ownsPickers
            labels={{
              complete: bulkBar(app.locale, false).complete,
              reopen: bulkBar(app.locale, false).reopen,
              priority: bulkBar(app.locale, false).priorityLabel,
              assignee: bulkBar(app.locale, false).assigneeLabel,
              move: taskDetailLabels(app.locale).moveTo,
              deadline: bulkBar(app.locale, false).deadlineLabel ?? '',
              noDeadline: bulkBar(app.locale, false).noDeadlineLabel ?? '',
              delete: bulkBar(app.locale, false).deleteLabel,
              cancel: taskDetailLabels(app.locale).confirmCancel,
            }}
            priorityOptions={PRIORITIES.map((one) => ({ value: one, label: taskRowLabels(app.locale).priorities[one] }))}
            assigneeOptions={[{ value: NONE, label: strings.nobody }, ...bulkAssigneePeople.map((one) => ({ value: String(one.id), label: one.name }))]}
            sectionOptions={[{ value: NONE, label: mineLabels(app.locale).unsectioned }, ...(view?.sections ?? []).map((one) => ({ value: String(one.id), label: one.name }))]}
            spaceOptions={(offered?.spaces ?? []).filter((one) => one.spaceId !== spaceId).map((one) => ({ value: String(one.spaceId), label: one.name }))}
            moveToSpaceLabel={taskDetailLabels(app.locale).moveToSpace}
            onComplete={() => void bulk((id) => completeTask(app.db, tenantId, id))}
            onReopen={() => void bulk((id) => reopenTask(app.db, tenantId, id))}
            onPriority={(value) => void bulk((id) => editTask(app.db, tenantId, id, { priority: value }))}
            onAssign={(value) => void bulk((id) => assignTask(app.db, tenantId, id, value === NONE ? null : Number(value)))}
            onSection={(value) => void bulk((id) => moveTask(app.db, tenantId, id, { spaceId, sectionId: value === NONE ? null : Number(value), at: 'end' }))}
            onMoveSpace={(value) => void bulk((id) => moveTask(app.db, tenantId, id, { spaceId: Number(value), at: 'end' }))}
            onDeadline={() => openWhen({
              today: app.today,
              value: { due_date: null, due_time: null, duration_minutes: null },
              onSet: (schedule) => bulk((id) => scheduleTask(app.db, tenantId, id, schedule)),
              onClose: () => {},
            })}
            onNoDeadline={() => void bulk((id) => scheduleTask(app.db, tenantId, id, { due_date: null, due_time: null }))}
            onDelete={confirmBulkDelete}
          />
        </View>
      ) : null}

      {/* ⚠️ IT KNOWS WHICH SECTION IT IS ADDING TO, which is the whole reason to
          be looking at a section rather than at a list. Withdrawn while
          selecting: the bulk bar already occupies the same corner. */}
      {view && !selecting ? <Fab label={strings.addHere} onPress={() => openCapture({ spaceId })} /> : null}

      {acting ? (
        <TaskActions
          card={acting.card}
          at={acting.at}
          onOpen={() => onOpen(acting.card)}
          onClose={() => setActing(null)}
          move={moveNeighboursFor(acting.card)}
          onSelect={() => { setSelecting(true); togglePick(acting.card.id); }}
        />
      ) : null}

      {/* O17/O24: the title's dropdown, and (Android) the header's Layout menu. */}
      {titleMenuAt ? (
        <ContextMenu
          at={titleMenuAt}
          closeLabel={taskDetailLabels(app.locale).confirmCancel}
          afterDismiss
          onClose={() => setTitleMenuAt(null)}
          groups={titleGroups}
        />
      ) : null}

      {menuAt ? (
        <ContextMenu
          at={menuAt}
          align="end"
          closeLabel={taskDetailLabels(app.locale).confirmCancel}
          afterDismiss
          onClose={() => setMenuAt(null)}
          groups={layoutControl.groups}
        />
      ) : null}
    </View>
  );

  /**
   * D8: up/down over the section group the row is drawn in — only while that
   * order is the server's own: grouped by section, manual order (a named sort
   * shows an order the server never agreed to), unfiltered (finding 11: the
   * neighbours would skip what the filter hid), not selecting, and a row the
   * reader may edit (fact 9).
   *
   * ⚠️ `spaceId` AND `sectionId` NAMED EXPLICITLY (finding 1). `task.move`
   * with neither ranks the task on its HOME board, which a card linked here
   * from elsewhere is not — and with no `section_id` the server reads "no
   * section" rather than "leave it where it is".
   */
  function moveNeighboursFor(card: Card): MoveNeighbours | undefined {
    const home = arranged && !selecting && canEdit(card)
      ? view?.groups.find((one) => one.cards.some((other) => other.tenantId === card.tenantId && other.id === card.id)) : undefined;
    const sectionId = home ? sectionIdOf(home.key) : undefined;
    const ids = home && sectionId !== undefined ? boardMoveNeighbours(home.cards, card.id, card.tenantId) : null;

    if (!ids) {
      return undefined;
    }

    const move = (anchor: { afterId?: number; beforeId?: number }) => moveTask(app.db, card.tenantId, card.id, {
      spaceId, sectionId, ...anchor,
    });

    return {
      canUp: ids.beforeId !== undefined,
      canDown: ids.afterId !== undefined,
      onUp: async () => { await move({ beforeId: ids.beforeId }); },
      onDown: async () => { await move({ afterId: ids.afterId }); },
    };
  }

  /** O16: switch layout and remember it for this space on this device. */
  function applyLayout(next: BoardLayout): void {
    setLayout(next);
    void writeDisplay(app.db, boardLayoutKey(tenantId, spaceId), { layout: next, showSubtasks });
  }

  /** Sort, grouping and filters on screen, and kept as this board's display mark. */
  function applyDisplay(next: SpaceDisplay): void {
    setSort(next.sort);
    setNarrow(next.narrow);
    setGroup(next.group);
    void writeDisplay(app.db, boardDisplayKey(tenantId, spaceId), next);
  }

  /** D11: a board view's order, grouping and filters (R4: `group` too). */
  function applyView(picked: StoredSavedView, meId: number | null): void {
    const read = readPhoneViewState(picked.state, meId);

    applyDisplay({ sort: read.sort, narrow: read.narrow, group: read.group });
    applyLayout(layoutFallback(picked.view, picked.mode));
    savedMenu.pin(picked);
  }

  /** The ticked view pressed again — back to the board's own order, by section, nothing narrowed. */
  function clearView(): void {
    applyDisplay({ sort: [], narrow: {}, group: 'section' });
    savedMenu.pin(null);
  }

  /**
   * The board's own Display panel (R4; O24 moved Layout to the header): Grouping (`TaskGrouping::
   * OPTIONS` + field keys), Sorting (`TaskSort::OPTIONS` + field keys, manual
   * first) and one filter row per `SpaceFilters` dimension, Kind and the
   * field columns included.
   */
  function openDisplayForBoard(): void {
    setMenuAt(null);

    const priorities = taskRowLabels(app.locale).priorities as Record<string, string>;
    const toolbar = mineLabels(app.locale).toolbar;
    const fields = view?.fields ?? [];
    // The web FilterPicker's own words: `task_kind`, `any_kind`, `type_<kind>`.
    const kinds = mineLabels(app.locale).kind;
    const fieldChoices = fields.map((field) => ({ value: `field.${field.id}`, label: field.name }));
    const sortingOptions: DisplayChoice[] = [
      { value: '', label: toolbar.sortManual },
      ...SPACE_SORTS.map((one) => ({ value: one, label: toolbar.sortName(one === 'when' ? 'due' : one) })),
      ...fieldChoices,
    ];
    const groupingOptions: DisplayChoice[] = [
      ...SPACE_GROUPS.map((one) => ({ value: one, label: one === 'section' ? surfaceLabels(app.locale).groupBys.section : toolbar.groupName(one) })),
      ...fieldChoices,
    ];
    // A saved view's stack shows its first key; left untouched, Apply keeps the whole stack.
    const sortingCurrent = Array.isArray(sort) ? (sort[0]?.key ?? '') : sort;
    const values = encodeNarrow(narrow, fields);
    const me = offered?.people.find((one) => one.isMe);
    const past: Record<MineCompletedWindow, string> = {
      today: toolbar.windowToday, week: toolbar.windowLastWeek, month: toolbar.windowLastMonth,
      set: toolbar.windowFinished, none: toolbar.windowUnfinished,
    };
    const pastRow = (key: string, label: string, windows: readonly MineCompletedWindow[]): DisplayFilterRow => ({
      key, label, icon: 'when', value: values[key], options: windows.map((one) => ({ value: one, label: past[one] })),
    });

    const filterRows: DisplayFilterRow[] = [
      { key: KIND_KEY, label: kinds.heading, icon: 'checklist', value: values[KIND_KEY], options: [{ value: '', label: kinds.any }, ...KINDS.map((one) => ({ value: one, label: kinds[one] ?? one }))] },
      {
        key: ASSIGNEE_KEY, label: mineLabels(app.locale).columns.assignee, icon: 'person', value: values[ASSIGNEE_KEY],
        options: [
          ...(offered?.people ?? []).filter((one) => one.isMe).map((one) => ({ value: String(one.id), label: strings.me })),
          { value: String(UNASSIGNED), label: strings.unassigned },
          ...(offered?.people ?? []).filter((one) => !one.isMe).map((one) => ({ value: String(one.id), label: one.name })),
        ],
      },
      { key: PRIORITY_KEY, label: mineLabels(app.locale).columns.priority, icon: 'priority', value: values[PRIORITY_KEY], options: PRIORITIES.map((one) => ({ value: one, label: priorities[one] })) },
      {
        key: DUE_KEY, label: toolbar.filterDue, icon: 'when', value: values[DUE_KEY],
        // D10: the web's six windows (`TaskDateWindow::FUTURE`).
        options: [
          { value: 'overdue', label: toolbar.windowOverdue }, { value: 'today', label: toolbar.windowToday },
          { value: 'week', label: toolbar.windowNextWeek }, { value: 'month', label: toolbar.windowNextMonth },
          { value: 'set', label: toolbar.windowDated }, { value: 'none', label: toolbar.windowUndated },
        ],
      },
      ...((offered?.labels.length ?? 0) > 0 ? [{
        key: LABEL_KEY, label: strings.filterLabel, icon: 'label' as const, value: values[LABEL_KEY],
        options: [
          { value: String(UNASSIGNED), label: toolbar.unlabelled },
          ...(offered?.labels ?? []).map((one) => ({ value: String(one.id), label: one.name })),
        ],
      }] : []),
      {
        // Fix round, finding 7: Open only / Done only, the old board sheet's three states.
        key: STATUS_KEY, label: strings.filterOpenDone, icon: 'reveal', value: values[STATUS_KEY],
        options: [{ value: 'open', label: strings.filterOpen }, { value: 'done', label: strings.filterDone }],
      },
      {
        key: CREATOR_KEY, label: toolbar.sortName('creator'), icon: 'person', value: values[CREATOR_KEY],
        options: [
          ...(me ? [{ value: String(me.id), label: strings.me }] : []),
          { value: String(UNASSIGNED), label: toolbar.creatorUnknown },
          ...(offered?.people ?? []).filter((one) => !one.isMe).map((one) => ({ value: String(one.id), label: one.name })),
        ],
      },
      pastRow(CREATED_KEY, toolbar.createdOn, ['today', 'week', 'month']),
      pastRow(MODIFIED_KEY, toolbar.modifiedOn, ['today', 'week', 'month']),
      pastRow(COMPLETED_KEY, toolbar.completedOn, ['today', 'week', 'month', 'set', 'none']),
      // `SpaceFilters`' field trio, one row per column: answered, unanswered, or a select's choice.
      ...fields.map((field): DisplayFilterRow => ({
        key: `${FIELD_KEY}${field.id}`, label: field.name, icon: 'list', value: values[`${FIELD_KEY}${field.id}`],
        options: [
          { value: 'op:set', label: toolbar.fieldAnyAnswer }, { value: 'op:none', label: toolbar.fieldNoAnswer },
          ...field.choices.map((choice) => ({ value: `v:${choice.label}`, label: choice.label })),
        ],
      })),
    ];

    const rowColumnsSection: DisplayRowColumnsSection | undefined = rowColumns.available.length > 0 ? {
      label: surfaceLabels(app.locale).rowColumnsHeading,
      items: rowColumnItems(app.locale, rowColumns.available),
      hidden: rowColumns.hidden,
    } : undefined;

    openDisplay({
      locale: app.locale,
      grouping: { current: group, options: groupingOptions },
      sorting: { current: sortingCurrent, options: sortingOptions },
      filters: filterRows,
      showSubtasks: layout === 'list' ? showSubtasks : undefined,
      rowColumns: rowColumnsSection,
      onSaveView: savedMenu.saveNew,
      onApply: (result) => {
        if (result.hidden) rowColumns.setHidden(result.hidden);
        if (result.showSubtasks !== undefined && result.showSubtasks !== showSubtasks) {
          setShowSubtasks(result.showSubtasks);
          void writeDisplay(app.db, boardLayoutKey(tenantId, spaceId), { layout, showSubtasks: result.showSubtasks });
        }

        // An untouched Sorting row keeps a saved view's whole stack.
        const nextSort: SpaceSort = result.sorting === sortingCurrent ? sort : result.sorting ? result.sorting as MineSort : [];

        applyDisplay({ sort: nextSort, narrow: decodeNarrow(result.filters, narrow), group: (result.grouping ?? group) as MineGroupBy });
      },
      onClose: () => {},
    });
  }
}

/**
 * The pure half of {@link moveNeighboursFor} — which ids "up"/"down" write
 * against, off the array's own order, with no `Db`/`app` to mock. `null` for
 * a card that has left the array between the press and the read.
 *
 * ⚠️ A NEIGHBOUR THAT IS NOT YET SENT (a negative, locally-minted id, `Card
 * .local`) OR LIVES IN ANOTHER WORKSPACE IS NOT A VALID ANCHOR (fix round,
 * finding 12 — `Mine.tsx`'s own `anchor()`, ported: `other.id > 0 ||
 * other.tenantId === card.tenantId`). The server has never heard of an id
 * this device invented, and an id in another tenant's space is a different
 * number entirely. That direction reads as unreachable instead — the same
 * as running off the end of the list.
 */
export function boardMoveNeighbours(
  cards: readonly { id: number; tenantId: number }[],
  id: number,
  tenantId: number
): { beforeId?: number; afterId?: number } | null {
  const at = cards.findIndex((one) => one.id === id);

  if (at === -1) {
    return null;
  }

  const anchor = (one: { id: number; tenantId: number } | undefined): number | undefined =>
    one !== undefined && (one.id > 0 || one.tenantId === tenantId) ? one.id : undefined;

  return { beforeId: anchor(cards[at - 1]), afterId: anchor(cards[at + 1]) };
}

/**
 * A drop's anchor, off the lane it landed in: what Move up/Move down would
 * name — the row now below for a row that went up (`before_id`), the row now
 * above for one that went down (`after_id`), the other side when that one is
 * no valid anchor ({@link boardMoveNeighbours}'s rule), neither at an end.
 * `both` names each side, as the desktop's own drop into another section does.
 */
export function dropAnchor(
  landed: readonly { id: number; tenantId: number }[],
  id: number,
  tenantId: number,
  up: boolean,
  both = false
): { afterId?: number; beforeId?: number } {
  const around = boardMoveNeighbours(landed, id, tenantId);
  const afterId = around?.beforeId;
  const beforeId = around?.afterId;

  if (both) {
    return { ...(afterId !== undefined ? { afterId } : {}), ...(beforeId !== undefined ? { beforeId } : {}) };
  }

  if (up) {
    return beforeId !== undefined ? { beforeId } : afterId !== undefined ? { afterId } : {};
  }

  return afterId !== undefined ? { afterId } : beforeId !== undefined ? { beforeId } : {};
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  // O24: Back + Layout + Display leave ~200pt for the name at 360dp.
  titleCol: { alignItems: 'flex-start', maxWidth: 200 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  // Left-aligned under the NAME, past the face (owner, 2026-09-30).
  titleNote: { color: colour.faint, marginLeft: ICON.inline + 2 + space.xs },
  titleEmoji: { fontSize: 18 },
  titleName: { fontWeight: '600', flexShrink: 1 },
  titleView: { fontWeight: '400', color: colour.inkSoft },
  list: { flex: 1 },
  // ⚠️ THE RAIL FLOATS OVER THIS, so the last row needs room to clear it.
  listBody: { paddingBottom: RAIL_CLEARANCE },
  empty: { padding: space.xl },
  doneWord: { color: colour.accentDeep, fontWeight: '600' },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  // D7: real, out-of-flow positioning — `BulkToolbar`'s own bottom-of-screen
  // surface. `bottom` is set inline, from the safe area (the tab bar is
  // hidden while selecting, so no `barClearance` is added on top of it).
  bulkBar: { position: 'absolute', left: 0, right: 0 },
}));

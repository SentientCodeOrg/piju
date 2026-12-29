/**
 * My tasks: one list, every workspace, grouped by when.
 *
 * ⚠️ THE CONTROLS ARE BEHIND ONE BUTTON, AND THEY USED TO BE TWO SIDEWAYS-
 * SCROLLING ROWS. The scope row and the workspace row sat above the list
 * asking different questions, which was true and cost the top fifth of the
 * screen; on an account with six workspaces the second clipped its last chip
 * off the right edge, so a filter could be on for a reason nobody could see.
 * `FiltersSheet` had already written the rule down for Search — a row that
 * scrolls sideways hides the controls and the state at once — and this screen
 * simply never got it. Todoist and TickTick both put the same panel behind one
 * control in the header.
 *
 * ⚠️ WHAT IS ON STAYS ON THE SCREEN, THOUGH. The sheet is where a filter is
 * turned on; the row under the title is where it can be seen and taken off
 * again without opening anything. A panel that swallowed the state would be
 * the scrolling row's own failure in a different shape.
 *
 * ⚠️ AND THE SCOPE IS A FILTER, NOT A DESTINATION. TickTick makes "Assigned to
 * Me" a sidebar smart list and Todoist a saved view; this product's rule is
 * the opposite and written in `AGENTS.md` — "A person has ONE list of tasks
 * across every workspace, and narrows it with filters."
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Dimensions, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBar, Chip, completedTaskNews, Fab, SectionHeading, useDone, useNotice } from '../parts';
import { GroupedList, groupHeading, keyOf } from '../GroupedList';
import { PinnedBand, counted, heldChips, pinWords, pinnedCards, presetItems } from '../pinning';
import { useSectionEditor } from '../useSectionEditor';
import { canEditBoard } from '@piju/core/view/boards';
import { useSheet } from '../sheets/host';
import { ContextMenu, type Anchor, type MenuGroup } from '../sheets/ContextMenu';
import { planWithAiRow } from '../planWithAiRow';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { HeaderIcon, TitleMenu, displayHeaderItem, headerMenu, layoutMenu, selectHeaderItems } from '../MoreMenu';
import { type DisplayChoice, type DisplayFilterRow, type DisplayRowColumnsSection, type DisplaySheetProps } from '../sheets/DisplaySheet';
import { useRowColumns } from '../useRowColumns';
import { rowColumnItems } from '../rowColumnItems';
import { Glyph, ICON } from '../icons';
import { openCapture } from '../sheets/CaptureSheet';
import { EmptyState } from '@piju/ui/components/system/EmptyState';
import { TaskRow } from '../TaskRow';
import { type MoveTarget } from '../rowPickers';
import { TaskActions, type MatrixMove, type MoveNeighbours } from '../TaskActions';
import { MATRIX_SHOWN, QUADRANTS, moveTo, quadrantOf, type Quadrant } from '@piju/core/view/matrix';
import { boardMoveNeighbours, dropAnchor } from './BoardScreen';
import { CalendarScreen } from './CalendarScreen';
import { useDragReorder } from '../dragReorder';
import { NATIVE_HOLD, TaskHold } from '../TaskHold';
import { BulkToolbar } from '../BulkToolbar';
import { bulkBar, bulkOutcome, mineLabels } from '@piju/ui/mine-labels';
import { LensNote, useWorkspaceLens } from '../workspaceLens';
import { CATALOGUE, readCollapsedSections, writeCollapsedSections, readDisplay, writeDisplay } from '../nav';
import { type WhenSheetProps } from '../sheets/WhenSheet';
import { RAIL_CLEARANCE } from '../surface';
import { colour, space, text, themed } from '../theme';
import { strings } from '../strings';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { mineStrings } from '@piju/ui/generated/mine';
import { tabBarLabels } from '@piju/ui/tab-bar-labels';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { taskDetailLabels, taskDetailT } from '@piju/ui/task-detail-labels';
import { useApp, useView } from '../state';
import { layoutToViewMode, mineLayoutFallback, readPhoneViewState, useSavedViewMenu, writePhoneViewState, type MineLayout } from '../useSavedViewMenu';
import {
  MINE_GROUP_OPTIONS, MINE_SCOPES, MINE_SORT_OPTIONS, missingHalves, myTasks, narrows,
  type MineCompletedWindow, type MineDueWindow, type MineGroupBy, type MineNarrow, type MinePastWindow, type MineScope, type MineSort,
  type MineSortStack,
} from '@piju/core/view/mine';
import { defaultSavedView, storedMe, storedSavedViews, type StoredSavedView } from '@piju/core/store/store';
import { KINDS, UNASSIGNED } from '@piju/core/view/search';
import {
  assignTask, completeTask, createSavedView, deleteTask, editTask, moveTask, placeTask, reopenTask,
  scheduleTask, updateSavedView,
} from '@piju/core/actions/write';
import { PRIORITIES } from '@piju/core/capture/parse';
import type { Card } from '@piju/core/view/cards';

/**
 * D10: core's own key → the web's spelling (`MineToolbar.tsx`'s identical
 * maps) — every option `MINE_SORT_OPTIONS`/`MINE_GROUP_OPTIONS` already
 * offers, minus `assignee` (this list is always the reader's own or
 * nobody's, so that split has nothing to do here — the existing, tested cut).
 */
const WEB_SORT: Record<string, string> = { when: 'due' };
const WEB_GROUP: Record<string, string> = { date: 'due' };
/** D10: the web's `due` grouping sits after this screen's own `date`; core's list leaves it to the caller. */
const GROUPINGS: readonly MineGroupBy[] = MINE_GROUP_OPTIONS.flatMap((one) => (one === 'date' ? ['date', 'due'] as const : [one]));

const NONE = 'none';

// ⚠️ FUNCTIONS, NOT MODULE-LEVEL CONSTS (fix round, finding 9) — a `const`
// computed once at import time freezes whatever `Platform.OS`/`Version` were
// at THAT moment, so a test changing them afterwards (`platformHolder.os =
// 'ios'`) could never be seen; these are read fresh on every call instead.
//
// ⚠️ THE NATIVE MENU ITSELF IS EVERY iOS VERSION (fix round, finding 9,
// owner) — the Podfile's deployment target is 16.4, and native-stack menu
// items work there; only `SharedHeaderItem.badge` is iOS 26+ (native-stack's
// own types). Below 26 the menu still draws, just with no badge — the count
// is genuinely not shown there (owner's own trade-off).
const isNativeMenuSupported = (): boolean => Platform.OS === 'ios';

// ponytail: a rough device measurement of Shell's offline bar (paddingVertical
// + one line of text), not a computed layout value — only used to nudge the
// iOS-26 native-item menu fallback below the bar when it is shown; revisit if
// that bar's own height changes.
const OFFLINE_BAR_HEIGHT = 32;

export function MyTasksScreen({ onOpen, onOpenPlanDay, onPlanWithAi, onOpenBin, onOpenSettings }: {
  onOpen: (card: Card) => void;
  /** The web mast's "Plan with AI" — a `⋯` row, online-only. */
  /** Plan my day — the ⋯'s first row. */
  onOpenPlanDay?: () => void;
  onPlanWithAi?: () => void;
  /** The bin — the web's rail reaches it from everywhere; the phone's own
   *  `⋯` here does, now that the row moved off Settings (owner). Pushes the
   *  same `bin` route Settings used to (`Shell.tsx`'s stack has one per tab). */
  onOpenBin?: () => void;
  /** The personal board's Settings — the web's `/mine/settings`, the same pages as a space's. */
  onOpenSettings?: (board: { tenantId: number; spaceId: number }) => void;
}): React.ReactElement {
  const app = useApp();
  const navigation = useNavigation();
  // ⚠️ NOT FOR PADDING ANY MORE (adversarial review, P3) — the note and the
  // filter chips are now the ScrollView's OWN first (sticky) child, so
  // `contentInsetAdjustmentBehavior` insets them like everything else RNS
  // finds by walking the screen's first children down to a real ScrollView
  // (native-stack looks for one to attach scroll-edge effects and large-title
  // collapse to; a fixed `View` before it hid the list from that walk). This
  // hook now answers one question instead: where the header's bottom edge is,
  // for the `⋯` menu's anchor below.
  const headerHeight = useHeaderHeight();
  // ⚠️ A REF, NOT A DEPENDENCY OF THE HEADER-OPTIONS EFFECT BELOW. On a
  // large-title screen `useHeaderHeight()` changes on every scroll frame as
  // the title collapses; putting it in that effect's deps re-ran
  // `navigation.setOptions` continuously while scrolling and — empirically,
  // on device — that was enough to stop RNS from recognising this screen's
  // own scroll view for a tab re-tap's scroll-to-top. The menu only needs
  // the CURRENT height at the moment `⋯` is pressed.
  const headerHeightRef = useRef(headerHeight);

  headerHeightRef.current = headerHeight;
  const insets = useSafeAreaInsets();
  // ⚠️ THE BUTTON ITSELF, NOT A GUESS (adversarial review): on Android and
  // iOS<26 the `⋯` is a real `Pressable` in `headerRight` and `measureInWindow`
  // gives its true screen position — `useHeaderHeight()` alone was wrong while
  // the offline bar (drawn ABOVE the header, outside its own measurement) was
  // showing, and with the large title expanded. There is no ref for the
  // iOS-26+ `unstable_headerRightItems` native item, so that path keeps the
  // height-based estimate.
  const sayDone = useDone();
  const notice = useNotice();
  // D-phone-redesign: space 0 is "My tasks" — `ColumnPreference::ANY_SPACE`.
  const rowColumns = useRowColumns(0);
  const [filter, setFilter] = useState<number | null>(null);
  // ⚠️ `all` IS THE DEFAULT, WHICH IS THE WEB'S — `MyTaskQuery::scopeFrom()`
  // falls back to it too. Anything else would open this screen on a narrower
  // question than the one its name asks.
  const [scope, setScope] = useState<MineScope>('all');
  // ⚠️ `hideDone: true` IS THE PHONE'S OWN DEFAULT, NOT CORE'S. `myTasks()`
  // now follows the web (`SpaceFilters.php`'s `done=hide`) and shows a done
  // card unless asked to hide it; this screen's own long-standing behaviour
  // was to hide it, so it opts in on mount rather than change what a reader
  // sees. `narrowed` below discounts exactly this opt-in, so the button does
  // not read "1" before anybody has touched anything.
  const [narrow, setNarrow] = useState<MineNarrow>({ hideDone: true });
  // D8 (fix round, finding 3): an empty stack is core's own "manual order"
  // (`sort?: MineSort | MineSortStack`'s own docblock) — `Mine.tsx:526`'s
  // `manual` gate, ported: Move up/down is only offered over a server-agreed
  // order, and a named sort key is a computed one no write could honour.
  const [sort, setSort] = useState<MineSort | MineSortStack>('when');
  /**
   * ⚠️ "Date" IS THE DEFAULT, WHICH IS THIS SCREEN'S OWN LONG-STANDING ONE —
   * `myTasks()`'s own default. "Section" is the web board's own model,
   * `BoardHost.tsx`'s `byArea`/`laneOrder`/`sections`, restated for a flat
   * list instead of columns — see `packages/core/view/mine.ts`'s
   * `sectionGroupsOf()`.
   */
  const [groupBy, setGroupBy] = useState<MineGroupBy>('date');
  // D8 (fix round, finding 3): an empty stack is core's own "manual order"
  // (`sort?: MineSort | MineSortStack`'s own docblock) — `Mine.tsx:526`'s
  // `manual` gate, ported: Move up/down is only offered over a server-agreed
  // order, and a named sort key is a computed one no write could honour.
  const manual = groupBy === 'section' && Array.isArray(sort) && sort.length === 0;
  /** Where the `⋯` (or, O24, the Layout control) was pressed, so that menu opens against it. */
  const [menuAt, setMenuAt] = useState<{ x: number; y: number; which: 'layout' } | null>(null);
  const layoutButtonRef = useRef<View>(null);
  /** List/Agenda/Month — the left header item's own control (this batch's own plan). */
  const [layout, setLayout] = useState<MineLayout>('list');
  /** The Display sheet's "Show sub-tasks": off draws each parent alone. */
  const [showSubtasks, setShowSubtasks] = useState(true);
  const leftMenuButtonRef = useRef<View>(null);
  const [leftMenuAt, setLeftMenuAt] = useState<{ x: number; y: number } | null>(null);
  /** A ref, not a plain closure variable (adversarial review, item 7): every
   * write to the mark after mount — `applyLayout`/`applyPreset`/`applyView`/
   * a removable chip's own `off`/the Display sheet's `onApply` — must update
   * the SAME value the mount effect's `focus` handler compares against, or a
   * later focus reads the STORED mark as "changed since I last read it" and
   * silently reverts whatever the reader just did in between. */
  const lastMarkRawRef = useRef<string | undefined>(undefined);
  const openWhen = useSheet<WhenSheetProps>('whenSheet');
  const [acting, setActing] = useState<{ card: Card; at?: Anchor } | null>(null);
  // D7: bulk selection, keyed `${tenantId}:${id}` (two workspaces are two id
  // spaces). D9: which section groups are collapsed, per device.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  // Fix round, finding 5: measured, not guessed.
  const [bulkBarHeight, setBulkBarHeight] = useState(0);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  // D9: loaded once, off the store directly rather than `useView` — a
  // device-local preference has no projection to re-ask on every revision,
  // and it must survive the very relaunch that recreates this component.
  useEffect(() => {
    let alive = true;

    void readCollapsedSections(app.db).then((held) => { if (alive) setCollapsed(held); });

    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Round 3, item 3 / this batch's own plan: the Display panel's own choice
   * is a per-device mark (`nav.ts`'s `readDisplay`/`writeDisplay`) — loaded
   * once, like the collapse mark, so it survives the very relaunch that
   * recreates this component.
   *
   * ⚠️ COLD MOUNT PREFERS THE DEFAULT SAVED VIEW OVER THE MARK, THE WEB'S OWN
   * PRECEDENCE (`TaskSavedViewService::defaultFor`'s docblock) — UNLESS the
   * mark carries `handoff: true` ("See all", `Shell.tsx`'s own
   * `onSeeAllDue`), which a cold mount honours once and then clears.
   *
   * ⚠️ A `focus` RELOAD STILL READS THE MARK (fix round, finding 8 — a
   * background TAB stays mounted, so a later "See all" must still be seen),
   * but only when it changed since this screen last read it, and the very
   * FIRST `focus` (which can fire right after mount) is skipped outright — it
   * would otherwise put the mark back over the default this same mount just
   * chose.
   */
  useEffect(() => {
    let alive = true;
    let skipFirstFocus = true;

    const applyMark = (saved: Record<string, unknown>): void => {
      if (typeof saved.scope === 'string') setScope(saved.scope as MineScope);
      if ('filter' in saved) setFilter(saved.filter as number | null);
      if (saved.narrow && typeof saved.narrow === 'object') setNarrow(saved.narrow as MineNarrow);
      if (typeof saved.groupBy === 'string') setGroupBy(saved.groupBy as MineGroupBy);
      if ('sort' in saved) setSort(saved.sort as MineSort | MineSortStack);
      if (typeof saved.layout === 'string') setLayout(saved.layout as MineLayout);
      if (typeof saved.showSubtasks === 'boolean') setShowSubtasks(saved.showSubtasks);
    };

    /** Apply a handoff mark, then strip the flag and rewrite it — shared by the cold mount and a later focus (adversarial review, item 5: the flag must be cleared on BOTH paths, or the next cold launch skips the default view wrongly). */
    const applyAndStripHandoff = (saved: Record<string, unknown>): void => {
      applyMark(saved);

      const { handoff: _handoff, ...rest } = saved;

      lastMarkRawRef.current = JSON.stringify(rest);
      void writeDisplay(app.db, 'mine', rest);
    };

    const coldMount = async () => {
      const saved = await readDisplay(app.db, 'mine');

      if (!alive) return;

      if (saved && saved.handoff === true) {
        applyAndStripHandoff(saved);

        return;
      }

      const fallback = defaultSavedView(await storedSavedViews(app.db, { mine: true }));

      if (!alive) return;

      if (fallback) {
        // `applyView` itself keeps `lastMarkRawRef` in step (via `saveMark`) —
        // no separate assignment wanted here, or it would race the actual
        // mark `applyView` is about to write with the STALE `saved` read above.
        applyView(fallback, (await storedMe(app.db))?.id ?? null);

        return;
      }

      if (saved) applyMark(saved);
      lastMarkRawRef.current = JSON.stringify(saved);
    };

    void coldMount();

    const onFocus = () => {
      if (skipFirstFocus) {
        skipFirstFocus = false;

        return;
      }

      void readDisplay(app.db, 'mine').then((saved) => {
        if (!alive) return;

        const raw = JSON.stringify(saved);

        if (raw === lastMarkRawRef.current) return;

        // Adversarial review, item 5: a "See all" written while this tab was
        // already mounted (a background tab) must be treated exactly like the
        // cold-mount handoff path — applied, then its flag cleared — or the
        // NEXT cold launch skips the default view for a mark that already did its job.
        if (saved && saved.handoff === true) {
          applyAndStripHandoff(saved);

          return;
        }

        lastMarkRawRef.current = raw;
        if (saved) applyMark(saved);
      });
    };

    const unsubFocus = navigation.addListener('focus', onFocus);

    return () => { alive = false; unsubFocus(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  /**
   * Adversarial review, item 7: the ONE place that writes the `mine` display
   * mark after mount — every handler that changes scope/filter/narrow/
   * groupBy/sort/layout routes through this, so `lastMarkRawRef` (the mount
   * effect's own `focus` handler reads it) always agrees with what is
   * actually on disk. A handler that called `writeDisplay` directly instead
   * left `lastMarkRawRef` stale, and the next focus event read the disk mark
   * as "changed since I last read it" and silently reverted whatever the
   * reader had just done in between (the reviewer's own repro: pick the
   * Overdue preset, remove its chip, open a task, come back — Overdue
   * returned by itself).
   */
  const saveMark = (patch: Record<string, unknown>): void => {
    const next = { scope, filter, narrow, groupBy, sort, layout, showSubtasks, ...patch };

    lastMarkRawRef.current = JSON.stringify(next);
    void writeDisplay(app.db, 'mine', next);
  };

  const toggleCollapsed = (key: string) => setCollapsed((was) => {
    const next = new Set(was);

    if (next.has(key)) next.delete(key); else next.add(key);
    void writeCollapsedSections(app.db, next);

    return next;
  });

  // D11: the web's own My tasks views, read-only — applied offline from the store.
  // O14: the device-wide workspace lens replaces the panel's own workspace filter (a saved view can still carry one).
  const workspaceLens = useWorkspaceLens();
  const savedViews = useView((held) => storedSavedViews(held.db, { mine: true }), []);
  const mineView = useView(
    // `includeSections`: the bulk bar's "Sections" picker wants the personal
    // board's sections whatever this list is grouped by right now.
    (held) => myTasks(
      held.db, held.today, workspaceLens ?? filter, scope, narrow, sort, groupBy, 'asc', true,
      // Round 3, R4: sub-tasks fold under a drawn parent, an orphan is promoted — the web's list.
      true, undefined, undefined, undefined, held.clockFormat
    ),
    [filter, workspaceLens, scope, narrow, sort, groupBy, app.clockFormat]
  );
  // ⚠️ THE PINNED BAND (D5): the reader's live pins above the groups of the list layout — and no row twice,
  // so the groups below leave them out (counts still include them). On the Pinned and the Snoozed lists there is no band
  // (the list IS the pins; a held task is never pinned), and a narrowed list keeps only the pins it matched itself,
  // so its empty state can still show. ponytail: an off-plate pin drops out under a filter, as on desktop.
  const pinnedAll = useView((held) => pinnedCards(held.db, held.today, held.clockFormat, workspaceLens), [app.clockFormat, workspaceLens]);
  // Hiding done narrows nothing here: a live pin is open.
  const matched = mineView !== null && narrows({ ...narrow, hideDone: false })
    ? new Set([...mineView.groups.flatMap((group) => group.cards), ...Object.values(mineView.children ?? {}).flat()].map((card) => keyOf(card.tenantId, card.id)))
    : null;
  const band = layout === 'list' && !narrow.pinned && !narrow.held
    ? (pinnedAll ?? []).filter((card) => matched === null || matched.has(keyOf(card.tenantId, card.id))) : [];
  const bandKeys = new Set(band.map((card) => keyOf(card.tenantId, card.id)));
  const apart = (cards: Card[]): Card[] => cards.filter((card) => !bandKeys.has(keyOf(card.tenantId, card.id)));
  const view = mineView !== null && bandKeys.size > 0 ? {
    ...mineView,
    // A group the band emptied goes; one that was empty already (a section) stays.
    groups: mineView.groups
      .map((group) => ({ ...group, cards: apart(group.cards) }))
      .filter((group, at) => group.cards.length > 0 || mineView.groups[at].cards.length === 0),
    children: mineView.children && Object.fromEntries(Object.entries(mineView.children).map(([key, kids]) => [key, apart(kids)])),
  } : mineView;
  // "Until Fri 17" / "Someday" on each row of the Snoozed & someday list.
  const heldChip = useView((held) => heldChips(held.db, held.today, app.locale, narrow.held === true), [narrow.held, app.locale]);

  // D7: every row currently on screen, for pruning a stale tick (D3's rule —
  // a filter/sort/group change can drop a ticked row from view) and for
  // "Select all". Subtasks are not folded into this list; bulk acts read
  // only the rows a group actually draws.
  //
  // ⚠️ AND NEVER A COLLAPSED GROUP'S OWN ROWS (fix round, finding 4 —
  // `useMineSelection.ts`'s own `visibleIds`: "never a row inside a
  // collapsed section"). A tick under a section the reader just folded away
  // must not count toward "Select all", or act on a press to a bar the
  // reader can no longer see those rows under.
  const openGroups = view ? view.groups.filter((group) => !collapsed.has(group.key)) : [];
  // Round 3, R4: a drawn parent's own sub-tasks are rows too.
  const openCards = openGroups.flatMap((group) => group.cards.flatMap((card) => [card, ...(showSubtasks ? view?.children?.[keyOf(card.tenantId, card.id)] ?? [] : [])]));
  const reachable = openCards.map((card) => keyOf(card.tenantId, card.id));
  const pickedCards: Card[] = openCards.filter((card) => picked.has(keyOf(card.tenantId, card.id)));
  /**
   * D7 (fix round, finding 6): `Mine.tsx:1055-1077`'s own `ownsPickers`,
   * ported — every ticked row's HOME is `view.personalBoard` itself (both
   * the tenant AND the space), never merely "the same tenant" as I had
   * before. A row assigned to the reader on somebody else's board, or only
   * cross-listed onto the personal one, owns no personal section to move
   * into and no private assignee list to answer from.
   */
  const personalBoard = view?.personalBoard ?? null;
  // R5: the personal board's own section tools, only while grouped by section and only for a role that can edit it.
  const canEditPersonal = useView((held) => canEditBoard(held.db, personalBoard?.tenantId ?? 0, personalBoard?.spaceId ?? 0), [personalBoard?.tenantId, personalBoard?.spaceId]) === true && personalBoard !== null;
  // O21: grouped by section, a row's swipe Move places it among the personal
  // board's sections; otherwise it is the card's home board (`TaskRow`'s default).
  const sectionMove: MoveTarget | undefined = groupBy === 'section' && personalBoard ? {
    sections: (view?.sections ?? []).filter((one) => one.tenantId === personalBoard.tenantId),
    place: (card, sectionId) => placeTask(app.db, card.tenantId, card.id, sectionId),
  } : undefined;
  const editor = useSectionEditor({
    tenantId: personalBoard?.tenantId ?? 0, spaceId: personalBoard?.spaceId ?? 0, testIDPrefix: 'mine', inSpace: false,
    sections: (view?.sections ?? []).filter((one) => one.tenantId === personalBoard?.tenantId),
    canEdit: canEditPersonal && groupBy === 'section',
    // Re-read first: a board writes the same mark from its own tab. Real sections only.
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
  const ownsPickers = personalBoard !== null && pickedCards.length > 0
    && pickedCards.every((card) => card.tenantId === personalBoard.tenantId && card.spaceId === personalBoard.spaceId);
  /**
   * D7 (fix round, finding 6): "Unassigned" plus the reader themself —
   * `Mine.tsx`'s own D1 note: the personal board is private, so a colleague
   * a shared-board card happens to be assigned to must never be offered
   * here. `view.me`/`view.meName` are the same feed facts the desktop reads;
   * no `storedPeople` query is wanted at all.
   */
  const bulkAssigneeOptions = [
    { value: NONE, label: strings.nobody },
    ...(view?.me != null && view.meName != null ? [{ value: String(view.me), label: view.meName }] : []),
  ];

  useEffect(() => {
    const reachableSet = new Set(reachable);

    setPicked((was) => {
      const next = new Set([...was].filter((key) => reachableSet.has(key)));

      return next.size === was.size ? was : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachable.join(',')]);

  const exitSelecting = () => { setSelecting(false); setPicked(new Set()); };
  const togglePick = (card: Card) => setPicked((was) => {
    const key = keyOf(card.tenantId, card.id);
    const next = new Set(was);

    if (next.has(key)) next.delete(key); else next.add(key);

    return next;
  });

  /**
   * D7 (fix round, finding 7): one command per ticked row, SEQUENTIALLY and
   * in reading order (`Mine.tsx:998-1017`'s own `runAct`) — never
   * `Promise.all`, which has no order and turns one refusal into an
   * unhandled rejection instead of a tally. `busy` clears only once the
   * whole pass finishes; the ticks clear either way, but the MODE stays on.
   */
  const bulk = async (run: (card: Card) => Promise<unknown>, deleting = false): Promise<void> => {
    if (bulkBusy) return;

    const targets = pickedCards;

    setBulkBusy(true);
    let done = 0;
    let missed = 0;

    for (const card of targets) {
      try {
        await run(card);
        done += 1;
      } catch {
        missed += 1;
      }
    }

    app.touch();
    setPicked(new Set());
    setBulkBusy(false);

    // Fix round, finding 8 (owner): a brief timed banner, not a blocking
    // `Alert` — nobody has to dismiss "3 updated." to keep working.
    notice(bulkOutcome(app.locale, done, missed, deleting));
  };

  const confirmBulkDelete = () => Alert.alert(taskDetailLabels(app.locale).deleteFile, undefined, [
    { text: taskDetailLabels(app.locale).confirmCancel, style: 'cancel' },
    { text: taskDetailLabels(app.locale).deleteFile, style: 'destructive', onPress: () => void bulk((card) => deleteTask(app.db, card.tenantId, card.id), true) },
  ]);

  // ⚠️ THE CHIPS' SCOPE, NOT `view.scope`. A press moves the local state now
  // and the projection answers a tick later, so the last answer still carries
  // the OLD question — long enough for the chip to say Personal while the
  // sentence under it explained All. What the device has not been TOLD is the
  // projection's to report; which question is on screen is this screen's.
  const missing = view ? missingHalves(scope, view.unknown) : [];
  const openDisplay = useSheet<DisplaySheetProps>('displaySheet');

  const labels = surfaceLabels(app.locale);
  const mine = mineLabels(app.locale);
  // D10: `strings.sorts` keeps this screen's own four long-standing words
  // exactly as they read today; every option D10 adds beyond them reads the
  // shared `mine` bundle's translated name instead of a blank lookup.
  // A saved view's stack (D11) reads as its first key, the web's own trigger.
  const sortLabel = (key: MineSort | MineSortStack): string => Array.isArray(key)
    ? (key.length === 0 ? mine.toolbar.sortManual : sortLabel(key[0].key))
    : strings.sorts[key as MineSort] ?? mine.toolbar.sortName(WEB_SORT[key as MineSort] ?? key as string);
  // ⚠️ CORE COUNTS `hideDone` WHEN IT IS `true`; THE PHONE'S BADGE COUNTS THE
  // OPPOSITE — `true` is this screen's own default and must read as nothing
  // narrowed, while `false` (the reader pressed "Show completed") is the
  // actual deviation from it. Same number core sent back, with that one
  // dimension's contribution flipped.
  const narrowed = (view?.narrowed ?? 0) + (narrow.hideDone === false ? 1 : narrow.hideDone === true ? -1 : 0);

  // ⚠️ NATIVE NOW (D9, P3): `⋯` promises a menu and opens one, unchanged —
  // it just lives in the header. No touch point arrives with a header press,
  // so it opens anchored at the header's own trailing edge — where the
  // control that opened it actually is, not the screen's top-left corner —
  // and the menu still clamps itself onto the screen either way. The count
  // becomes the item's own badge on iOS (D17's own rule for a native badge —
  // `''` would draw a full one, so it is set only when there is something to
  // show).
  // ⚠️ READ AT PRESS TIME, NOT A HOOK. `Dimensions.get` needs no subscription
  // for a one-off anchor point, and a `useWindowDimensions` subscription here
  // re-rendered this screen an extra time on mount in `react-native-web`
  // (settling from its first guess to the real size) — doubling every
  // `useView` read on the way, which is the render this screen most wants to
  // stay cheap.
  //
  // ⚠️ MEASURED WHEN THERE IS A BUTTON TO MEASURE (adversarial review): the
  // height-based fallback below is wrong while the offline bar shows (it sits
  // above the header, outside `useHeaderHeight()`'s own measurement) and with
  // the large title expanded. `x` always clears the right safe-area inset.
  const openMenu = (which: 'layout') => {
    const button = layoutButtonRef;

    if (button.current?.measureInWindow) {
      button.current.measureInWindow((x, y, width, height) => {
        setMenuAt({ x: x + width, y: y + height, which });
      });

      return;
    }

    const offlineExtra = app.offline ? OFFLINE_BAR_HEIGHT : 0;

    setMenuAt({
      x: Dimensions.get('window').width - insets.right - space.lg,
      y: headerHeightRef.current + offlineExtra,
      which,
    });
  };

  /**
   * Fix round, finding 4: EVERY RENDER used to rebuild `menuGroups` (a fresh
   * array) and list it in the header effect's own deps, so that effect (and
   * its `navigation.setOptions` call) re-ran on every render — including the
   * scroll-driven ones `useHeaderHeight()` already causes (`headerHeightRef`'s
   * own comment, above, is the identical fix for a different value), which
   * broke a tab re-tap's scroll-to-top. `actionsRef` holds whatever's CURRENT
   * every render with no effect of its own; `menuGroups` is built ONCE
   * (`useMemo`, empty-ish deps) with items that only ever read `actionsRef
   * .current` — so the effect below can depend on `[navigation, narrowed,
   * selecting]` alone and still never run stale.
   */
  const actionsRef = useRef({ openMenu, openDisplay: () => {}, toggleSelect: () => setSelecting(true), planWithAi: () => {} });

  actionsRef.current = { openMenu, openDisplay: () => openDisplayForMine(), toggleSelect: () => setSelecting(true), planWithAi: () => onPlanWithAi?.() };

  /** The reader's own id, for `writeViewState`/`readViewState` — `view?.me`, the same fact the projection already carries. */
  const me = view?.me ?? null;

  /**
   * `TaskSavedViewService::currentIn()`, ported: one is `on` when the state,
   * the scope AND the layout the reader would fall back onto all match.
   */
  const stateNow = writePhoneViewState({ sort, group: groupBy, narrow, filter }, me);

  function isCurrent(saved: StoredSavedView): boolean {
    return saved.state === stateNow && (saved.scope ?? 'all') === scope && mineLayoutFallback(saved.view, saved.mode) === layout;
  }

  const current = (savedViews ?? []).find(isCurrent) ?? null;
  // Fresh open: the default saved view if one is set, else the plain My tasks.
  const defaultView = defaultSavedView(savedViews ?? []);
  const atPlain = stateNow === writePhoneViewState({ sort: 'when', group: 'date', narrow: { hideDone: true }, filter: null }, me) && scope === 'all' && layout === 'list';
  const atDefault = defaultView ? isCurrent(defaultView) : atPlain;

  function resetView(): void {
    if (defaultView) return applyView(defaultView, me);

    setScope('all');
    setFilter(null);
    setNarrow({ hideDone: true });
    setGroupBy('date');
    setSort('when');
    setLayout('list');
    pin(null);
    saveMark({ scope: 'all', filter: null, narrow: { hideDone: true }, groupBy: 'date', sort: 'when', layout: 'list' });
  }

  /** List/Agenda/Month — only the layout changes; everything else on screen stays. */
  function applyLayout(next: MineLayout): void {
    setLayout(next);
    saveMark({ layout: next });
  }

  /**
   * `TaskSavedViewService::PRESETS` (core's `presets.ts`) — replaces the
   * WHOLE state (as the web picker's own href does), keeping scope and layout.
   */
  function applyPreset(state: string): void {
    const read = readPhoneViewState(state, me);

    setFilter(read.filter);
    setNarrow(read.narrow);
    setGroupBy(read.group);
    setSort(read.sort);
    saveMark({ filter: read.filter, narrow: read.narrow, groupBy: read.group, sort: read.sort });
  }

  /**
   * The current saved view's `view`/`mode`, sent back unchanged when the
   * fallback of the STORED layout is the layout on screen, and the on-screen
   * layout only when the reader actually switched (this batch's own plan).
   */
  function updateCurrentToScreen(currentView: StoredSavedView): void {
    const storedFallback = mineLayoutFallback(currentView.view, currentView.mode);
    const onScreen = layoutToViewMode(layout);
    const nextViewKind = storedFallback === layout ? currentView.view : onScreen.view;
    const nextMode = storedFallback === layout ? currentView.mode : onScreen.mode;

    void updateSavedView(app.db, currentView.id, {
      view: nextViewKind,
      mode: nextMode,
      state: writePhoneViewState({ sort, group: groupBy, narrow, filter }, me),
    }).then(() => app.touch());
  }

  // O24: a preset is current when the state on screen is exactly what it would write.
  const presetOn = (state: string): boolean => writePhoneViewState(readPhoneViewState(state, me), me) === stateNow;
  const { groups: viewGroups, pin, saveNew } = useSavedViewMenu({
    surface: 'mine',
    savedViews,
    // core's one list (`presetsFor('mine')`) — the same smart lists as web and desktop ("Just my tasks" is a space board's).
    presets: presetItems('mine', app.locale),
    stateNow,
    dep: `${layout}|${scope}|${me}`,
    isCurrent,
    presetOn,
    applyPreset,
    applyView: (picked) => applyView(picked, me),
    create: (name, isDefault) => {
      const onScreen = layoutToViewMode(layout);

      return createSavedView(app.db, { name, view: onScreen.view, mode: onScreen.mode, scope, state: stateNow, isDefault });
    },
    update: updateCurrentToScreen,
    atDefault,
    reset: resetView,
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layoutControl = useMemo(() => layoutMenu(app.locale, layout, applyLayout, true), [app.locale, layout]);

  const openLeftMenu = () => {
    if (leftMenuButtonRef.current?.measureInWindow) {
      leftMenuButtonRef.current.measureInWindow((x, y, _width, height) => {
        setLeftMenuAt({ x, y: y + height });
      });

      return;
    }

    const offlineExtra = app.offline ? OFFLINE_BAR_HEIGHT : 0;

    setLeftMenuAt({ x: insets.left + space.lg, y: headerHeightRef.current + offlineExtra });
  };

  // The name of the view or preset that is on — nothing when none is.
  const activeView = atPlain && !defaultView ? null : current?.name ?? viewGroups[0]?.items.find((one) => one.on)?.label ?? null;

  const menuGroups = useMemo<MenuGroup[]>(() => [{
    key: 'views',
    // As a space's title menu: Views first, a submenu, the one on as its detail.
    items: [{ key: 'views', label: mine.viewsMenu, glyph: 'views' as const, detail: activeView ?? undefined, onPress: () => {}, submenu: viewGroups.flatMap((one) => one.items), submenuGroups: viewGroups }],
  }, {
    key: 'view',
    items: [
      ...(onOpenPlanDay ? [{ key: 'plan-day', label: planCloseT(app.locale)('desktop_plan_title'), glyph: 'day' as const, onPress: onOpenPlanDay }] : []),
      // O24: Display is its own header button now.
      // Adversarial review, item 4: Select has nothing to select in
      // Agenda/Month — the left menu already picks the layout.
      ...(layout === 'list' ? [{ key: 'select', label: mine.bulkSelectShort, glyph: 'checklist' as const, onPress: () => actionsRef.current.toggleSelect() }] : []),
      ...(onPlanWithAi ? [planWithAiRow(app.locale, app.offline, () => actionsRef.current.planWithAi())] : []),
      // Online-only, same shape as `planWithAiRow` above: dimmed and saying
      // why rather than vanishing (`TaskActions`' `onlineRow` rule) — the row
      // Settings used to disable the same way (`MoreScreen.tsx`, before this moved).
      ...(onOpenBin ? [{
        key: 'bin', label: taskDetailT(app.locale)('trash'), glyph: 'bin' as const,
        detail: app.offline ? taskDetailLabels(app.locale).needsConnection : undefined,
        disabled: app.offline,
        onPress: app.offline ? () => {} : onOpenBin,
      }] : []),
      ...(onOpenSettings && personalBoard ? [{
        key: 'settings', label: tabBarLabels(app.locale).settings, glyph: 'settings' as const, onPress: () => onOpenSettings(personalBoard),
      }] : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }], [viewGroups, activeView, mine.viewsMenu, mine.bulkSelectShort, app.offline, onOpenPlanDay, onPlanWithAi !== undefined, onOpenBin !== undefined, onOpenSettings, personalBoard?.tenantId, personalBoard?.spaceId, layout, app.locale]);

  useEffect(() => {
    // Owner feedback (this round): while selecting, a SEPARATE effect below
    // owns the header entirely (title, left/right buttons) — this one backs
    // off rather than fighting it over the same `navigation.setOptions` call.
    if (selecting) return;

    const titleText = (
      <>
        <Text style={styles.titleName} numberOfLines={1}>
          {CATALOGUE.mine.label(app.locale)}
          {activeView ? <Text style={styles.titleView}>{` · ${activeView}`}</Text> : null}
        </Text>
        <Glyph name="expand" size={ICON.tiny} color={colour.faint} />
      </>
    );
    // iOS: the native Menu morphs out of the title (Liquid Glass), the title drawn inside it unchanged.
    const titleControl = Platform.OS === 'ios' ? (
      <TitleMenu groups={menuGroups} accessibilityLabel={CATALOGUE.mine.label(app.locale)} testID="mine-title">
        <View style={styles.titleRow}>{titleText}</View>
      </TitleMenu>
    ) : (
      <Pressable
        ref={leftMenuButtonRef}
        onPress={openLeftMenu}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={CATALOGUE.mine.label(app.locale)}
        testID="mine-title"
        style={styles.titleRow}
      >{titleText}</Pressable>
    );

    navigation.setOptions({
      // ⚠️ THE REAL STRING, NEVER `undefined` (device bug, fix round):
      // `undefined` does not fall back to the Stack.Screen's own static
      // `options.title` on this native-stack build — the header read the
      // ROUTE NAME ("root") instead. `CATALOGUE.mine.label` is the exact
      // value `Shell.tsx` gives that Stack.Screen (`~line 697`).
      title: CATALOGUE.mine.label(app.locale),
      // The space's own header: a left-aligned dropdown title, no large title.
      headerLargeTitle: false,
      // An empty view, not null: null falls back to `title`, which draws a second "My tasks".
      headerTitle: () => <View />,
      headerLeft: isNativeMenuSupported() ? undefined : () => titleControl,
      ...(isNativeMenuSupported() ? { unstable_headerLeftItems: () => [{ type: 'custom' as const, element: titleControl, hidesSharedBackground: true }] } : { unstable_headerLeftItems: undefined }),
      // Android (native items are iOS-only): Layout, Display as a row of Pressables; Views is in the title menu, as a space's.
      headerRight: () => (
        <View style={styles.headerRow}>
          <HeaderIcon ref={layoutButtonRef} glyph={layoutControl.glyph} label={layoutControl.label} onPress={() => actionsRef.current.openMenu('layout')} testID="mine-layout-open" />
          <HeaderIcon glyph="filter" label={strings.display} count={narrowed} onPress={() => actionsRef.current.openDisplay()} testID="mine-display-open" />
        </View>
      ),
      /**
       * iOS: Layout (a menu) and Display (a button carrying the count — a badge on iOS 26+,
       * a filled glyph below it).
       */
      ...(isNativeMenuSupported() ? {
        unstable_headerRightItems: () => [
          { ...headerMenu(layoutControl.groups, layoutControl.label, layoutControl.symbol), accessibilityLabel: layoutControl.label },
          displayHeaderItem(app.locale, narrowed, () => actionsRef.current.openDisplay()),
        ],
      } : { unstable_headerRightItems: undefined }),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, narrowed, selecting, layoutControl, activeView, layout, app.locale, menuGroups]);

  /**
   * Owner feedback (this round): select mode's own header — "N selected",
   * Select all/Deselect all on the left, Done on the right; no large title,
   * no `⋯` (both are the OTHER effect's, above, backed off while this is
   * true).
   */
  useEffect(() => {
    if (!selecting) return;

    const allPicked = reachable.length > 0 && picked.size === reachable.length;
    const bulk = bulkBar(app.locale, allPicked);

    navigation.setOptions({
      headerLargeTitle: false,
      title: `${picked.size} ${bulk.selectedWord}`,
      headerTitle: undefined,
      headerLeft: () => (
        <Pressable onPress={() => setPicked(allPicked ? new Set() : new Set(reachable))} hitSlop={12} accessibilityRole="button" testID="mine-select-all">
          <Text style={text.body}>{bulk.selectAllLabel}</Text>
        </Pressable>
      ),
      headerRight: () => (
        <Pressable onPress={exitSelecting} hitSlop={12} accessibilityRole="button" testID="mine-select-done">
          <Text style={[text.body, styles.doneWord]}>{strings.done}</Text>
        </Pressable>
      ),
      unstable_headerRightItems: undefined,
      // The native views menu covers "Select all" otherwise (this batch's own plan).
      unstable_headerLeftItems: undefined,
      ...selectHeaderItems(bulk.selectAllLabel, () => setPicked(allPicked ? new Set() : new Set(reachable)), strings.done, exitSelecting),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, selecting, picked, reachable.join(',')]);

  /**
   * Fix round, finding 2: the tab bar (`Shell`'s `Tabs`, two `getParent()`s
   * up) is hidden ONLY while this effect's own cleanup has not yet run —
   * mount-to-unmount, and on every `selecting` flip, which covers a screen
   * POPPED mid-select (swipe-back, Android back) exactly as it covers Done:
   * React runs an effect's cleanup before the next one, and on unmount.
   * `blur` (the tab losing focus without unmounting — switching tabs while
   * still selecting) is covered too, so the bar never comes back hidden on
   * a DIFFERENT tab.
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

  /**
   * Fix round, finding 2: a swipe-back or the Android hardware back button
   * both raise `beforeRemove` before this screen actually leaves — caught
   * and turned into "leave select mode" instead, the same as Todoist/Gmail's
   * own back-button behaviour while selecting.
   */
  useEffect(() => navigation.addListener('beforeRemove', (event: { preventDefault: () => void }) => {
    if (!selecting) return;

    event.preventDefault();
    exitSelecting();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [navigation, selecting]);

  /**
   * ⚠️ BUILT FROM WHAT IS ON, NOT FROM EVERY DIMENSION. A row of chips that
   * included the ones nobody had chosen would be the scrolling control panel
   * again, wearing a different name.
   */
  // Hoisted so both the removable-chip row and `openDisplayForMine`'s own
  // filter row read the same words (fix round, finding 11 — the chip row).
  const dueWindows: readonly MineDueWindow[] = ['overdue', 'today', 'week', 'month', 'set', 'none'];
  const dueLabel: Record<MineDueWindow, string> = {
    overdue: mine.toolbar.windowOverdue, today: mine.toolbar.windowToday, week: mine.toolbar.windowNextWeek,
    month: mine.toolbar.windowNextMonth, set: mine.toolbar.windowDated, none: mine.toolbar.windowUndated,
  };

  const pastLabel: Record<MineCompletedWindow, string> = {
    today: mine.toolbar.windowToday, week: mine.toolbar.windowLastWeek, month: mine.toolbar.windowLastMonth,
    set: mine.toolbar.windowFinished, none: mine.toolbar.windowUnfinished,
  };
  const pastWindows: readonly MinePastWindow[] = ['today', 'week', 'month'];
  const kindLabel = mine.kind;
  const creatorName = (id: number): string => id === UNASSIGNED ? mine.toolbar.creatorUnknown
    : id === view?.me ? strings.me : view?.offered.creators?.find((one) => one.id === id)?.name ?? String(id);

  /**
   * Every removable chip's own `off` — persisted, not just set in memory
   * (adversarial review, item 7): a chip taken off must reach the mark AND
   * `lastMarkRawRef` together, or a later `focus` reads the still-stale
   * stored mark as "changed since I last read it" and puts the chip back on.
   */
  const offNarrow = (patch: Partial<MineNarrow>): void => {
    const next = { ...narrow, ...patch };

    setNarrow(next);
    saveMark({ narrow: next });
  };
  /** "Clear filters" on the empty state: every narrowing, scope and workspace — not the sort, grouping or layout. */
  const clearFilters = (): void => {
    setScope('all');
    setFilter(null);
    setNarrow({ hideDone: true });
    saveMark({ scope: 'all', filter: null, narrow: { hideDone: true } });
  };
  const offScope = (): void => { setScope('all'); saveMark({ scope: 'all' }); };
  const offFilter = (): void => { setFilter(null); saveMark({ filter: null }); };
  const offSort = (): void => { setSort('when'); saveMark({ sort: 'when' }); };

  const active: { key: string; label: string; off: () => void }[] = [];

  if (scope !== 'all') {
    active.push({ key: 'scope', label: labels.scopes[scope], off: offScope });
  }

  if (filter !== null) {
    const named = view?.workspaces.find((one) => one.tenantId === filter);

    active.push({ key: 'workspace', label: named?.name ?? mineLabels(app.locale).columns.workspace, off: offFilter });
  }

  if (narrow.priority != null) {
    active.push({
      key: 'priority',
      label: (taskRowLabels(app.locale).priorities as Record<string, string>)[narrow.priority] ?? narrow.priority,
      off: () => offNarrow({ priority: null }),
    });
  }

  if (narrow.kind != null) {
    active.push({ key: 'kind', label: kindLabel[narrow.kind] ?? narrow.kind, off: () => offNarrow({ kind: null }) });
  }

  if (narrow.spaceId != null) {
    // Fix round: resolved by BOTH — two of the reader's own workspaces can
    // share a board id, and `narrow.spaceTenantId` is what tells them apart
    // (absent on an older persisted mark, so `== null` still matches by id
    // alone rather than naming nothing).
    const named = view?.offered.spaces.find((one) =>
      one.id === narrow.spaceId && (narrow.spaceTenantId == null || one.tenantId === narrow.spaceTenantId));

    active.push({
      key: 'space',
      label: named?.name ?? mineLabels(app.locale).toolbar.space,
      off: () => offNarrow({ spaceId: null, spaceTenantId: null }),
    });
  }

  // ⚠️ `=== false`, NOT TRUTHY. `true` is this screen's own resting state
  // (see the state's own comment) and draws no chip; `false` is the reader
  // having pressed "Show completed", which is the thing worth a removable
  // chip. "Off" here puts the phone's default back, never `null` — `null`
  // would fall through to core's OWN default, which shows completed work too.
  if (narrow.hideDone === false) {
    active.push({
      key: 'hideDone',
      label: surfaceLabels(app.locale).showCompleted,
      off: () => offNarrow({ hideDone: true }),
    });
  }

  if (narrow.due != null) {
    active.push({
      key: 'due',
      label: dueLabel[narrow.due],
      off: () => offNarrow({ due: null }),
    });
  }

  // D11 (review): a saved view can narrow by what the panel has no row for —
  // a label, an assignee, a search, a field. Each still draws a removable chip,
  // or it would narrow the list with nothing on screen saying so.
  if (narrow.labelId != null) {
    const named = view?.groups.flatMap((group) => group.cards).flatMap((card) => card.labels).find((one) => one.id === narrow.labelId);

    active.push({
      key: 'label',
      label: narrow.labelId === UNASSIGNED ? mine.toolbar.unlabelled : `${strings.filterLabel}: ${named?.name ?? narrow.labelId}`,
      off: () => offNarrow({ labelId: null }),
    });
  }

  if (narrow.assigneeId != null) {
    const id = narrow.assigneeId;

    active.push({
      key: 'assignee',
      label: `${mineLabels(app.locale).columns.assignee}: ${id === UNASSIGNED ? taskRowLabels(app.locale).unassigned
        : id === view?.me ? strings.me : view?.offered.people.find((one) => one.id === id)?.name ?? id}`,
      off: () => offNarrow({ assigneeId: null }),
    });
  }

  if (narrow.q != null && narrow.q.trim() !== '') {
    active.push({ key: 'q', label: `“${narrow.q.trim()}”`, off: () => offNarrow({ q: null }) });
  }

  if (narrow.fieldId != null) {
    active.push({
      key: 'field',
      label: view?.fields?.find((one) => one.id === narrow.fieldId)?.name ?? mine.toolbar.customField,
      off: () => offNarrow({ fieldId: null, fieldOp: null, fieldValue: null }),
    });
  }

  // D10: the four date/raiser filters the panel now offers draw a chip too.
  if (narrow.creatorId != null) {
    active.push({
      key: 'creator',
      label: `${mine.toolbar.sortName('creator')}: ${creatorName(narrow.creatorId)}`,
      off: () => offNarrow({ creatorId: null }),
    });
  }

  for (const [key, label] of [['created', mine.toolbar.createdOn], ['modified', mine.toolbar.modifiedOn], ['completed', mine.toolbar.completedOn]] as const) {
    const at = narrow[key];

    if (at != null) {
      active.push({ key, label: `${label}: ${pastLabel[at]}`, off: () => offNarrow({ [key]: null }) });
    }
  }

  if (sort !== 'when') {
    active.push({ key: 'sort', label: sortLabel(sort), off: offSort });
  }

  const toggle = async (card: Card) => {
    await (card.done
      ? reopenTask(app.db, card.tenantId, card.id)
      : completeTask(app.db, card.tenantId, card.id));

    app.touch();
    if (!card.done) sayDone(await completedTaskNews(app, card));
  };

  const heading = (group: { key: string; label: string }): string => groupHeading(group, groupBy, app.locale);

  /**
   * D8: "Move up"/"Move down" over `task.place` — the personal board's own
   * order, section-grouped only (`sectionGroupsOf()`'s buckets are the only
   * ones this screen draws in a server-agreed order; a date/priority/label
   * bucket is a computed sort no write could honestly reorder), AND only
   * over MANUAL order (fix round, finding 3 — `manual` above). The
   * `'assigned'` bucket is work assigned to the reader on ANOTHER board's
   * section, not a personal-board row — `task.place` has no section of its
   * own to write there, so it draws no move either.
   */
  const moveNeighboursFor = (card: Card): MoveNeighbours | undefined => {
    if (!manual || !view) {
      return undefined;
    }

    const group = view.groups.find((one) => one.cards.some((c) => c.tenantId === card.tenantId && c.id === card.id));
    const groupKey = group?.key as string | undefined;

    if (!group || groupKey === 'assigned') {
      return undefined;
    }

    const sectionId = groupKey!.startsWith('nosection:') ? null : Number(groupKey!.split(':')[2]);

    if (Number.isNaN(sectionId)) {
      return undefined;
    }

    const ids = boardMoveNeighbours(group.cards, card.id, card.tenantId);

    if (!ids) {
      return undefined;
    }

    return {
      canUp: ids.beforeId !== undefined,
      canDown: ids.afterId !== undefined,
      onUp: async () => { await placeTask(app.db, card.tenantId, card.id, sectionId, undefined, { beforeId: ids.beforeId }); },
      onDown: async () => { await placeTask(app.db, card.tenantId, card.id, sectionId, undefined, { afterId: ids.afterId }); },
    };
  };

  /**
   * Round 3, item 2: My tasks' own Display panel — Layout (List/Calendar,
   * replacing the old standalone calendar button), Show completed, Grouping,
   * Sorting (manual order first) and one filter row per dimension this
   * screen already supports (Scope, Workspace, Priority, Space, Due) —
   * Assignee/Label stay cut, the screen's own long-tested reason
   * (`MyTasksScreen.test.tsx`'s own "drops Assignee and Label" case): every
   * row here is already the reader's own or nobody's.
   */
  const openDisplayForMine = () => {
    setMenuAt(null);

    const groupingOptions: DisplayChoice[] = GROUPINGS.map((one) => ({
      value: one,
      label: one === 'date' ? labels.groupBys.date : one === 'section' ? labels.groupBys.section : mine.toolbar.groupName(WEB_GROUP[one] ?? one),
    }));
    // "Manual order" first (owner's own instruction) — the empty sort stack.
    const sortingOptions: DisplayChoice[] = [
      { value: '', label: mine.toolbar.sortManual },
      ...MINE_SORT_OPTIONS.filter((one) => one !== 'assignee').map((one) => ({ value: one, label: sortLabel(one) })),
    ];
    const filterRows: DisplayFilterRow[] = [
      { key: 'scope', label: strings.filterScope, icon: 'mine', value: scope === 'all' ? '' : scope, options: MINE_SCOPES.filter((one) => one !== 'all').map((one) => ({ value: one, label: labels.scopes[one] })) },
      { key: 'priority', label: mineLabels(app.locale).columns.priority, icon: 'priority', value: narrow.priority ?? '', options: PRIORITIES.map((one) => ({ value: one, label: (taskRowLabels(app.locale).priorities as Record<string, string>)[one] })) },
      // O22: Kind — `SpaceFilters::$kind`, `MineNarrow.kind`.
      { key: 'kind', label: kindLabel.heading, icon: 'checklist', value: narrow.kind ?? '', options: [{ value: '', label: kindLabel.any }, ...KINDS.map((one) => ({ value: one, label: kindLabel[one] ?? one }))] },
      // Fix round: `${tenantId}:${id}`, never a bare id — two of the
      // reader's own workspaces can share a board id, and the space filter
      // must not narrow the wrong one's tasks by the right one's number.
      // ⚠️ AN OLDER MARK NAMES NO TENANT (`spaceTenantId` absent) — resolved
      // here against `offered.spaces` by id alone, so its OWN current-value
      // row still finds itself among the options rather than reading "All".
      ...(view && view.offered.spaces.length > 0 ? [{
        key: 'space', label: mineLabels(app.locale).toolbar.space, icon: 'board' as const,
        value: narrow.spaceId != null
          ? `${narrow.spaceTenantId ?? view.offered.spaces.find((one) => one.id === narrow.spaceId)?.tenantId ?? ''}:${narrow.spaceId}`
          : '',
        options: view.offered.spaces.map((one) => ({ value: `${one.tenantId}:${one.id}`, label: one.name })),
      }] : []),
      { key: 'due', label: mine.toolbar.filterDue, icon: 'when', value: narrow.due ?? '', options: dueWindows.map((one) => ({ value: one, label: dueLabel[one] })) },
      // D10: the web's creator and three past windows (`FilterPicker.tsx`).
      {
        key: 'creator', label: mine.toolbar.sortName('creator'), icon: 'person', value: narrow.creatorId != null ? String(narrow.creatorId) : '',
        options: [
          ...(view?.me != null ? [{ value: String(view.me), label: strings.me }] : []),
          { value: String(UNASSIGNED), label: mine.toolbar.creatorUnknown },
          ...(view?.offered.creators ?? []).filter((one) => one.id !== view?.me).map((one) => ({ value: String(one.id), label: one.name })),
        ],
      },
      { key: 'created', label: mine.toolbar.createdOn, icon: 'when', value: narrow.created ?? '', options: pastWindows.map((one) => ({ value: one, label: pastLabel[one] })) },
      { key: 'modified', label: mine.toolbar.modifiedOn, icon: 'when', value: narrow.modified ?? '', options: pastWindows.map((one) => ({ value: one, label: pastLabel[one] })) },
      {
        key: 'completed', label: mine.toolbar.completedOn, icon: 'when', value: narrow.completed ?? '',
        options: (['today', 'week', 'month', 'set', 'none'] as const).map((one) => ({ value: one, label: pastLabel[one] })),
      },
    ];
    // A saved view's stack shows its first key; left untouched, Apply keeps the whole stack.
    const sortingCurrent = Array.isArray(sort) ? (sort[0]?.key ?? '') : sort;

    const rowColumnsSection: DisplayRowColumnsSection | undefined = rowColumns.available.length > 0 ? {
      label: surfaceLabels(app.locale).rowColumnsHeading,
      items: rowColumnItems(app.locale, rowColumns.available),
      hidden: rowColumns.hidden,
    } : undefined;

    openDisplay({
      locale: app.locale,
      showCompleted: narrow.hideDone === false,
      showSubtasks: layout === 'list' ? showSubtasks : undefined,
      grouping: { current: groupBy, options: groupingOptions },
      sorting: { current: sortingCurrent, options: sortingOptions },
      filters: filterRows,
      rowColumns: rowColumnsSection,
      onSaveView: saveNew,
      onApply: (result) => {
        if (result.hidden) rowColumns.setHidden(result.hidden);
        const nextScope = (result.filters.scope || 'all') as MineScope;
        const nextFilter = result.filters.workspace ? Number(result.filters.workspace) : null;
        // `tenantId:id` — split back apart; an empty tenant half (should
        // never happen from a row this same session built, but a defensive
        // read of it anyway) resolves to `null`, same as an absent mark.
        const [spaceTenant, spaceId] = result.filters.space ? result.filters.space.split(':') : ['', ''];
        // ⚠️ SPREAD FIRST: a saved view (D11) can narrow by what this panel
        // has no row for (a label, an assignee, a field) — kept, not dropped.
        const nextNarrow: MineNarrow = {
          ...narrow,
          creatorId: result.filters.creator ? Number(result.filters.creator) : null,
          created: (result.filters.created || null) as MinePastWindow | null,
          modified: (result.filters.modified || null) as MinePastWindow | null,
          completed: (result.filters.completed || null) as MineCompletedWindow | null,
          hideDone: result.showCompleted ? false : true,
          priority: result.filters.priority || null,
          kind: result.filters.kind || null,
          spaceId: spaceId ? Number(spaceId) : null,
          spaceTenantId: spaceTenant ? Number(spaceTenant) : null,
          due: (result.filters.due || null) as MineDueWindow | null,
        };
        const nextGroupBy = (result.grouping ?? groupBy) as MineGroupBy;
        // An untouched Sorting row keeps a saved view's whole stack.
        const nextSort: MineSort | MineSortStack = result.sorting === sortingCurrent ? sort
          : result.sorting === '' ? [] : (result.sorting as MineSort);

        setScope(nextScope);
        setFilter(nextFilter);
        setNarrow(nextNarrow);
        setGroupBy(nextGroupBy);
        setSort(nextSort);
        const nextShowSubtasks = result.showSubtasks ?? showSubtasks;
        setShowSubtasks(nextShowSubtasks);
        saveMark({ scope: nextScope, filter: nextFilter, narrow: nextNarrow, groupBy: nextGroupBy, sort: nextSort, showSubtasks: nextShowSubtasks });
      },
      onClose: () => {},
    });
  };

  /**
   * D11: a saved view, applied whole — scope, filters, grouping, order and
   * (this batch's own plan) the layout its `view`/`mode` fall back to — and
   * kept as this device's display state. Also PINS it (adversarial review,
   * item 3): the view a reader picks, or the cold-mount default, is the one
   * Rename/Update/toggle-default/Delete act on from here on — never a
   * manually-created Save, which does not call this.
   */
  function applyView(picked: StoredSavedView, me: number | null): void {
    const read = readPhoneViewState(picked.state, me);
    const nextScope = (MINE_SCOPES as readonly string[]).includes(picked.scope ?? '') ? picked.scope as MineScope : 'all';
    const nextLayout = mineLayoutFallback(picked.view, picked.mode);

    setScope(nextScope);
    setFilter(read.filter);
    setNarrow(read.narrow);
    setGroupBy(read.group);
    setSort(read.sort);
    setLayout(nextLayout);
    pin(picked);
    saveMark({
      scope: nextScope, filter: read.filter, narrow: read.narrow, groupBy: read.group, sort: read.sort, layout: nextLayout,
    });
  }

  /**
   * Long-press, then move: the same gate as Move up/down (`moveNeighboursFor`
   * — manual order, grouped by section), never while selecting. A collapsed
   * section and the "assigned to me" bucket take no drop, the latter because
   * `task.place` has no section of its own to write there. The write is
   * `task.place`: within a section, anchored as Move up/down would be; into
   * another, naming both new neighbours, as the desktop's own drop does.
   */
  const pool = new Map((view?.groups ?? []).flatMap((group) => group.cards).map((card) => [keyOf(card.tenantId, card.id), card]));
  const drag = useDragReorder({
    enabled: manual && view != null && !selecting,
    lanes: (view?.groups ?? []).map((group) => {
      const shut = collapsed.has(group.key);

      return {
        key: group.key,
        head: true,
        locked: shut || (group.key as string) === 'assigned',
        name: heading(group),
        ids: shut ? [] : group.cards.map((card) => keyOf(card.tenantId, card.id)),
      };
    }),
    version: view,
    words: mine,
    edgeBottom: RAIL_CLEARANCE,
    onDrop: async ({ id, from, to, ids, up }) => {
      const card = pool.get(id);
      const sectionId = to.startsWith('nosection:') ? null : Number(to.split(':')[2]);

      if (!card || Number.isNaN(sectionId)) return;

      const landed = ids.flatMap((one) => pool.get(one) ?? []);

      await placeTask(app.db, card.tenantId, card.id, sectionId, undefined, dropAnchor(landed, card.id, card.tenantId, up, from !== to));
      app.touch();
    },
  });

  const header = (
    <View key="header" style={styles.header}>
      <AppBar
        note={view ? `${view.open} ${strings.open}${view.held ? ` · ${view.held} ${strings.held}` : ''}` : null}
      />
      <LensNote />
      {active.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filters} contentContainerStyle={styles.activeRow}>
          {active.map((one) => (
            <Chip key={one.key} label={one.label} tone="accent" icon="close" onPress={one.off} />
          ))}
        </ScrollView>
      ) : null}
      {missing.map((half) => (
        <Text key={half} style={[text.small, styles.unknown]}>
          {surfaceLabels(app.locale).mineUnknown[half]}
        </Text>
      ))}
    </View>
  );

  // ⚠️ THE MATRIX (D11): the open plate in four boxes by `view/matrix.ts`'s rule, on this device's day. A phone has
  // no dragging, so "Move to…" in the hold menu is the move — the same priority / due-date writes the web's drop makes.
  const matrixOpen = layout === 'matrix' && view
    ? [...new Map(view.groups.flatMap((group) => group.cards).filter((card) => !card.done).map((card) => [keyOf(card.tenantId, card.id), card])).values()]
    : [];
  const matrixShown = matrixOpen.slice(0, MATRIX_SHOWN);
  const quadrantOfCard = (card: Card): Quadrant => quadrantOf({ priority: card.priority, dueDate: card.dueDate }, app.today);
  const matrixMoveFor = (card: Card): MatrixMove => ({
    current: quadrantOfCard(card),
    onMove: async (to) => {
      const move = moveTo({ priority: card.priority, dueDate: card.dueDate }, to, app.today);

      if (move.priority !== undefined) await editTask(app.db, card.tenantId, card.id, { priority: move.priority });
      if (move.dueDate !== undefined) await scheduleTask(app.db, card.tenantId, card.id, { due_date: move.dueDate });
    },
  });
  const emptyPlate = (() => {
    const filtered = narrowed > 0 || (narrow.q ?? '').trim() !== '' || scope !== 'all' || filter !== null;

    return <EmptyState
      icon={<Glyph name={filtered ? 'filter' : 'checklist'} size={28} color={colour.faint} />}
      text={filtered ? mine.empty.filtered : mine.empty.mine}
      action={filtered ? { label: mine.empty.clearFilters, onPress: clearFilters } : { label: mine.empty.addTask, onPress: () => openCapture() }}
      testID="mine-empty" />;
  })();

  return (
    <View style={styles.screen} collapsable={false} {...drag.handlers}>
      {/* ⚠️ `collapsable={false}`: SEE HomeScreen — without it UIKit never finds the ScrollView. */}
      {/*
        ⚠️ ONE SCROLLVIEW, THE NOTE ROW STICKY AT ITS TOP (adversarial review,
        P3). RNS finds "the" scroll view for large-title collapse and
        scroll-edge effects by walking a screen's first children down to one —
        a fixed `View` in front of it (the old shape) hid the list from that
        walk entirely, so the title never collapsed and a re-tap never scrolled
        to top. `stickyHeaderIndices={[0]}` keeps the note and the filter chips
        pinned exactly where they read as fixed today, without a second
        scrolling surface — and it is why they need their own background
        colour now (`styles.header`), so the list does not show through them.

        ⚠️ ANDROID ONLY — on iOS a sticky first child slides UNDER the
        translucent large-title header once scrolled: RN's sticky headers
        don't account for `contentInsetAdjustmentBehavior="automatic"`'s own
        offset. Left to scroll with the content there instead (device check).
      */}
      {layout === 'matrix' ? (
        <ScrollView style={styles.list} contentContainerStyle={styles.listBody} contentInsetAdjustmentBehavior="automatic" testID="mine-matrix">
          {header}
          {matrixShown.length === 0 && missing.length === 0 ? emptyPlate : QUADRANTS.map((quadrant) => {
            const cards = matrixShown.filter((card) => quadrantOfCard(card) === quadrant);

            return (
              <View key={quadrant} testID={`mine-matrix-${quadrant}`}>
                <SectionHeading label={mineStrings[app.locale]?.[`matrix_${quadrant}`] ?? mineStrings.en?.[`matrix_${quadrant}`] ?? quadrant} count={cards.length} />
                {cards.map((card) => {
                  const row = <TaskRow
                    card={card}
                    selecting={false}
                    selected={false}
                    onSelectToggle={() => {}}
                    onOpen={() => onOpen(card)}
                    onToggle={() => void toggle(card)}
                    hidden={rowColumns.hidden}
                    hideSelf
                    {...(NATIVE_HOLD ? {} : { onLongPress: (at?: Anchor) => setActing({ card, at }) })}
                  />;

                  return <View key={keyOf(card.tenantId, card.id)} testID={`mine-matrix-card-${keyOf(card.tenantId, card.id)}`}>
                    {NATIVE_HOLD ? <TaskHold card={card} onOpen={() => onOpen(card)} matrix={matrixMoveFor(card)}>{row}</TaskHold> : row}
                  </View>;
                })}
              </View>
            );
          })}
          {matrixOpen.length > matrixShown.length ? (
            <Text style={[text.small, styles.unknown]} testID="mine-matrix-footer">
              {mineStrings[app.locale]?.matrix_showing?.replace(':shown', String(matrixShown.length)).replace(':total', String(matrixOpen.length))}
            </Text>
          ) : null}
        </ScrollView>
      ) : layout !== 'list' ? (
        // ⚠️ AGENDA/MONTH (this batch's own plan): the note/filter-chip header
        // stays above it, but the list's own ScrollView, drag and bulk
        // machinery are all list-only — `CalendarScreen` scrolls itself.
        <>
          {header}
          <CalendarScreen
            onOpen={onOpen}
            mode={layout === 'agenda' || layout === 'schedule' ? layout : 'month'}
            onMode={(nextMode) => applyLayout(nextMode)}
            mineFilter={{ filter: workspaceLens ?? filter, scope, narrow }}
          />
        </>
      ) : (
      <ScrollView
        {...drag.scroll}
        style={styles.list}
        contentContainerStyle={[styles.listBody, selecting ? { paddingBottom: bulkBarHeight + insets.bottom } : null]}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        stickyHeaderIndices={Platform.OS === 'android' ? [0] : undefined}
      >
        <View key="header" style={styles.header}>
          {/* ⚠️ ONLY THE OPEN/HELD NOTE STAYS (D9); the title and the `⋯`
              control both moved to the native header above. Round 3, item 1:
              the calendar button and the standalone Select button both moved
              into the `⋯` menu (Display…'s own Layout tile, and Select). */}
          <AppBar
            note={view ? `${view.open} ${strings.open}${view.held ? ` · ${view.held} ${strings.held}` : ''}` : null}
          />
          <LensNote />

          {/*
            ⚠️ ONLY WHAT IS ON, AND EACH ONE COMES OFF WHERE IT IS SHOWN. This is
            the half of the old chip rows worth keeping: the state, visible without
            opening anything. A default screen draws no row at all.
          */}
          {active.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.filters}
              contentContainerStyle={styles.activeRow}
            >
              {active.map((one) => (
                <Chip key={one.key} label={one.label} tone="accent" icon="close" onPress={one.off} />
              ))}
            </ScrollView>
          ) : null}

          {/*
            ⚠️ SAID, NOT DRAWN AS AN EMPTY LIST. A half of this question the device
            cannot put — an older server that never names the reader's own board, a
            device no directory has named — makes the list SHORT, and a short list
            with nothing said reads as "you have no work". One line per missing
            half, because the two have different causes.
          */}
          {missing.map((half) => (
            <Text key={half} style={[text.small, styles.unknown]}>
              {surfaceLabels(app.locale).mineUnknown[half]}
            </Text>
          ))}
        </View>

        {band.length > 0 ? (
          <PinnedBand heading={pinWords(app.locale).heading}>
            {band.map((card) => {
              const id = keyOf(card.tenantId, card.id);
              // The countdown replaces the date chip; every press still acts on the real card.
              const row = <TaskRow
                card={counted(card, app.today, app.locale)}
                selecting={false}
                selected={false}
                onSelectToggle={() => {}}
                onOpen={() => onOpen(card)}
                onToggle={() => void toggle(card)}
                hidden={rowColumns.hidden}
                hideSelf
                {...(NATIVE_HOLD ? {} : { onLongPress: (at?: Anchor) => setActing({ card, at }) })}
              />;

              return <View key={id} testID={`mine-pinned-${id}`}>
                {NATIVE_HOLD ? <TaskHold card={card} onOpen={() => onOpen(card)}>{row}</TaskHold> : row}
              </View>;
            })}
          </PinnedBand>
        ) : null}

        {/*
          ⚠️ ONE STATE, ONE SENTENCE. "Nothing here yet." asserts there is
          nothing to show; the line above explains why what is here is short.
          Drawn together, the flat one takes the explanation back.
        */}
        {view ? (
          <GroupedList
            view={view}
            groupBy={groupBy}
            locale={app.locale}
            drag={drag}
            pool={pool}
            collapsed={(key) => collapsed.has(key)}
            onToggle={toggleCollapsed}
            testIDPrefix="mine"
            onHold={groupBy === 'section' && personalBoard ? editor.onHold : undefined}
            holdActions={personalBoard ? editor.holdActions : undefined}
            holdGroups={groupBy === 'section' && personalBoard ? editor.holdGroups : undefined}
            hideEmpty={editor.hideEmpty}
            hideKids={(key) => !showSubtasks || editor.hideKids(key)}
            trailing={narrow.held ? (card) => heldChip?.get(keyOf(card.tenantId, card.id)) ?? null : undefined}
            empty={view.groups.length === 0 && missing.length === 0 && band.length === 0 ? (() => {
              const filtered = narrowed > 0 || (narrow.q ?? '').trim() !== '' || scope !== 'all' || filter !== null;

              return <EmptyState
                icon={<Glyph name={filtered ? 'filter' : 'checklist'} size={28} color={colour.faint} />}
                text={filtered ? mine.empty.filtered : mine.empty.mine}
                action={filtered ? { label: mine.empty.clearFilters, onPress: clearFilters } : { label: mine.empty.addTask, onPress: () => openCapture() }}
                testID="mine-empty" />;
            })() : null}
            row={(card, { group, trailing, child }) => {
              const id = keyOf(card.tenantId, card.id);
              const row = <TaskRow
                card={card}
                selecting={selecting}
                selected={picked.has(id)}
                onSelectToggle={() => togglePick(card)}
                onOpen={() => onOpen(card)}
                onToggle={() => void toggle(card)}
                hidden={rowColumns.hidden}
                hideSelf
                dayShown={groupBy === 'date' && (group.key === 'today' || group.key === 'tomorrow')}
                trailing={trailing}
                move={sectionMove}
                {...(NATIVE_HOLD ? {} : child ? { onLongPress: (at?: Anchor) => setActing({ card, at }) } : drag.press(id, (at) => setActing({ card, at })))}
              />;

              // iOS: the native menu, and its drag — the rows `acting`'s `TaskActions` draws below.
              return NATIVE_HOLD ? (
                <TaskHold
                  card={card}
                  off={selecting}
                  onOpen={() => onOpen(card)}
                  move={child ? undefined : moveNeighboursFor(card)}
                  onSelect={() => { setSelecting(true); togglePick(card); }}
                  drag={child ? undefined : drag.hold(id)}
                >{row}</TaskHold>
              ) : row;
            }}
          />
        ) : null}
        {view && groupBy === 'section' ? editor.addRow : null}
      </ScrollView>
      )}

      {/*
        Owner feedback (this round): the hosted web `MineBulkBar` read as a
        desktop toolbar at phone width. `BulkToolbar` is the phone-native
        replacement — one row of 6 icon buttons, pinned above the (now
        hidden) tab bar; `MineBulkBar` itself is untouched, for the web.
        List-only (this batch's own plan never asks for bulk-select in Agenda/Month).
      */}
      {selecting && layout === 'list' ? (
        <View style={[styles.bulkBar, { bottom: insets.bottom }]} onLayout={(event) => setBulkBarHeight(event.nativeEvent.layout.height)}>
          <BulkToolbar
            testIDPrefix="mine-bulk"
            count={picked.size}
            allDone={pickedCards.length > 0 && pickedCards.every((one) => one.done)}
            ownsPickers={ownsPickers}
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
            assigneeOptions={bulkAssigneeOptions}
            sectionOptions={[
              { value: NONE, label: mineLabels(app.locale).unsectioned },
              ...(personalBoard ? (view?.sections ?? []).filter((one) => one.tenantId === personalBoard.tenantId) : [])
                .map((one) => ({ value: String(one.id), label: one.name })),
            ]}
            // Fix round, finding 5: every picked row already owns the personal
            // board (`ownsPickers`), so "Move to space" only ever offers
            // spaces IN THAT SAME WORKSPACE — an id from another tenant is a
            // different space entirely, never a valid destination here.
            spaceOptions={(view?.offered.spaces ?? []).filter((one) => one.tenantId === personalBoard?.tenantId && one.id !== personalBoard?.spaceId).map((one) => ({ value: String(one.id), label: one.name }))}
            moveToSpaceLabel={taskDetailLabels(app.locale).moveToSpace}
            onComplete={() => void bulk((card) => completeTask(app.db, card.tenantId, card.id))}
            onReopen={() => void bulk((card) => reopenTask(app.db, card.tenantId, card.id))}
            onPriority={(value) => void bulk((card) => editTask(app.db, card.tenantId, card.id, { priority: value }))}
            onAssign={(value) => { if (ownsPickers) void bulk((card) => assignTask(app.db, card.tenantId, card.id, value === NONE ? null : Number(value))); }}
            onSection={(value) => { if (ownsPickers) void bulk((card) => placeTask(app.db, card.tenantId, card.id, value === NONE ? null : Number(value))); }}
            onMoveSpace={(value) => { if (ownsPickers) void bulk((card) => moveTask(app.db, card.tenantId, card.id, { spaceId: Number(value), at: 'end' })); }}
            onDeadline={() => openWhen({
              today: app.today,
              value: { due_date: null, due_time: null, duration_minutes: null },
              onSet: (schedule) => bulk((card) => scheduleTask(app.db, card.tenantId, card.id, schedule)),
              onClose: () => {},
            })}
            onNoDeadline={() => void bulk((card) => scheduleTask(app.db, card.tenantId, card.id, { due_date: null, due_time: null }))}
            onDelete={confirmBulkDelete}
          />
        </View>
      ) : null}

      {!selecting && layout === 'list' ? <Fab label={strings.addHere} onPress={() => openCapture()} /> : null}

      {/* The title's dropdown (Views, Select, Plan with AI, Bin, Settings) — a JS `ContextMenu` on every platform, as a space's. */}
      {leftMenuAt ? (
        <ContextMenu
          at={leftMenuAt}
          closeLabel={taskDetailLabels(app.locale).confirmCancel}
          afterDismiss
          onClose={() => setLeftMenuAt(null)}
          groups={menuGroups}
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

      {acting ? (
        <TaskActions
          card={acting.card}
          at={acting.at}
          onOpen={() => onOpen(acting.card)}
          onClose={() => setActing(null)}
          move={layout === 'matrix' ? undefined : moveNeighboursFor(acting.card)}
          matrix={layout === 'matrix' ? matrixMoveFor(acting.card) : undefined}
          onSelect={layout === 'matrix' ? undefined : () => { setSelecting(true); togglePick(acting.card); }}
        />
      ) : null}
    </View>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  header: { backgroundColor: colour.paper },
  filters: { flexGrow: 0, paddingHorizontal: space.lg, paddingBottom: space.sm },
  activeRow: { gap: space.sm, alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: Dimensions.get('window').width - 170 },
  titleName: { ...text.body, fontWeight: '600', flexShrink: 1 },
  titleView: { fontWeight: '400', color: colour.inkSoft },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  unknown: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  list: { flex: 1 },
  // ⚠️ THE RAIL FLOATS OVER THIS, so the last row needs room to clear it.
  listBody: { paddingBottom: RAIL_CLEARANCE },
  headerActs: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  headerAct: { padding: space.sm },
  doneWord: { color: colour.accentDeep, fontWeight: '600' },
  // D7: real, out-of-flow positioning — `BulkToolbar`'s own bottom-of-screen
  // surface. `bottom` is set inline, from the safe area (the tab bar is
  // hidden while selecting, so no `barClearance` is added on top of it).
  bulkBar: { position: 'absolute', left: 0, right: 0 },
}));

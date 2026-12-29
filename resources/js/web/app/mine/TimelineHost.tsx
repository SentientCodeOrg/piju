/**
 * `/mine?view=timeline` — the Tier B container for the Gantt/timeline chart,
 * the fourth sibling of `ListHost.tsx`/`BoardHost.tsx`/`CalendarHost.tsx`
 * (`Mine.tsx` renders exactly one of them). It turns `MineTimelineProps` plus
 * `MineScreen::timelineChrome()`'s nine strings into
 * `MineTimelineGrid`/`MineTimelineBar`/`MineTimelineArrows`'s finished props,
 * owns the chart's one drag engine (`timelineDrag.ts`), its zoom
 * (`useMineTimelineZoom`) and its detail switch (`useMineTimelineDetail`), and
 * draws the three toolbar controls `timeline-menu.blade.php`/
 * `gantt-menu.blade.php` draw.
 *
 * ⚠️ THE CHART'S WHOLE LAYOUT IS COMPUTED HERE, AND THAT IS A DECISION TAKEN
 * WITH THE USER, NOT AN OMISSION ON THE WIRE — dev-docs/2026-09-09-pijuapp-my-tasks.md
 * §6.5, decision 1. `timeline.blade.php:56-387` does this work in an `@php`
 * block at render time: it groups the rows by section, nests each kept
 * parent's children under it, draws a dateless parent as a bracket over its
 * children's span, drops a branch with no dates at all under the chart, places
 * every bar with `TimelineWindow::bar()`, and only then calls
 * `GanttLinks::plan()` and `CriticalPath::of()` over the rows that actually
 * got a bar. `MineWire::timelineProps()` ships the ingredients and none of the
 * answers, deliberately — so this file is the TypeScript half of that block,
 * and `ganttLinks.ts`/`criticalPath.ts` (Tier A, already landed) are the
 * TypeScript halves of the two services. The cost the user accepted is a
 * second implementation that can drift; `tests/Tasks/GanttLayoutAgreesTest.php`
 * and the two Tier A suites run both over one fixture, which is what catches
 * the drift.
 *
 * ⚠️ `criticalOf()`'S THIRD ARGUMENT IS THE DRAWN ROW IDS, IN THE ORDER THE
 * CHART DRAWS THEM — never `Object.keys(bars)`. Its own docblock spends a
 * screen on why: the PHP walks `$ganttBars` in chart row order, a JavaScript
 * object enumerates integer-like keys ASCENDING whatever order they went in,
 * and both sorts (by end date, descending) are stable — so where two bars end
 * on the same day and one blocks the other, the loser's latest finish is not
 * yet known, falls back to its own end date, and a DIFFERENT set of tasks is
 * marked. `mineTimelineChart()` returns `order` beside `bars` for exactly this
 * reason, built in the same loop, so the two can never be assembled apart.
 *
 * ⚠️ ON A SUCCESSFUL DRAG THE WHOLE VIEW IS RE-ASKED, NEVER PATCHED —
 * `gantt-drag.js:30-36`, quoted again in `timelineDrag.ts`'s own docblock: *"a
 * date moved outside the window CHANGES THE WINDOW — TimelineWindow computes
 * the span from the tasks, so a task dragged into next quarter re-lays every
 * column, every header cell and the today line."* The re-ask is
 * `useMineCalendarShell`'s `redraw()` — an Inertia PARTIAL `visit()` with the
 * response's own `only` list, `preserveUrl`/`preserveScroll`/`preserveState`,
 * and never `router.reload()` (which forces async, cannot be interrupted, and
 * is answered by a matching prefetch). `fetchMoreOnly` for `timeline` carries
 * `window`, `tasks`, `subtasksByParent` and `dependencyLinks` among its
 * thirteen, so everything the chart is built from comes back.
 *
 * ⚠️ AND `useMineCalendarShell` IS REUSED RATHER THAN COPIED, THOUGH ITS NAME
 * SAYS CALENDAR. Its own docblock scopes it to "three pieces of container
 * plumbing" — `redraw()`, `useMineLive`, `pendingIds` — that "would otherwise
 * be two copies drifting apart the first time one of them is fixed and the
 * other is not". A third copy here would be the same bet twice over, and the
 * timeline needs all three unchanged. The file is not this batch's to rename.
 *
 * ⚠️ LIVE UPDATES GO THROUGH THE REACT DOOR, AND `gantt-refresh.js` IS NOT
 * PORTED. `useMineLive` (inside the shell above) calls
 * `TasksViewRefresh.adopt(reask)`, so somebody else's change on a shared board
 * re-asks this screen exactly as it re-asks the list and the board.
 * `gantt-refresh.js`'s 115 lines exist only to carry `data-gantt-*` across the
 * blind `innerHTML` swap `web/viewRefresh.ts` performs on a BLADE page — a swap
 * React never performs — which §6.5 settled by name: "Seven modules, not
 * eight."
 *
 * ⚠️ EVERY VANILLA MODULE THIS CHART STILL NEEDS IS CALLED EXPLICITLY, BECAUSE
 * `Pressable` EATS THE PRESS. react-native-web's `PressResponder.onClick`
 * calls `stopPropagation()` before it even asks whether an `onPress` is wired,
 * so `web/menu/row.ts`'s delegated `[data-row-menu]` listener can never see the ⋯
 * on a Tier A row. The bridge is inverted through `resources/js/web/seams.ts`,
 * exactly as `AgendaHost.tsx` and `ListHost.tsx` already do: React owns the
 * press and calls `openRowMenu`/`openDrawer` itself. What does NOT need this
 * is a right-click or a long press — both are bound on `document` by
 * `web/menu/row.ts` (which rides in the layout bundle, `app-layouts-admin-2.js:22`,
 * on an Inertia document too) and neither is stopped by `Pressable`; they need
 * only the `[data-task-row][data-task-id]` opt-in the bar now carries.
 *
 * ⚠️ THE ⋯ IS NOT `useMineRowMenu.onRowMenu`'S SHAPE, AND THIS CHART IS THE
 * REASON THAT HOOK CANNOT SERVE IT. That function finds the row by
 * `[data-task-row][data-task-id="{id}"]` and then the button by
 * `[data-row-menu-for="{id}"]` INSIDE it — true of a list row, a card and a
 * chip, and false here: `timeline.blade.php` puts the name (with its ⋯) and
 * the bar (with the task's identity) in two different regions of one grid,
 * siblings of everything rather than of each other, and the React port keeps
 * that split because the frozen columns are a separate, non-scrolling region.
 * So `onRowMenu` below finds the two nodes separately and opens at the
 * BUTTON's rect, `left`/`bottom + 4` — `web/menu/row.ts`'s own two
 * numbers, not a second opinion about where a menu belongs. `onOpenTask` is
 * the hook's, unchanged.
 *
 * ⚠️ THE ARROWS FOLLOW A DRAGGED BAR, WHERE BLADE'S FREEZE — a disclosed
 * deviation, not an oversight. `gantt-deps.js` measures both bars' boxes and
 * `gantt-drag.js` never calls its `redraw()` (confirmed by absence in
 * `dev-docs/vanilla-maps/stage5-explore-drag.md` §3), so a Blade arrow stays
 * where it was until the write lands and the view is swapped. Here every box
 * is ANALYTIC — `MineTimelineGrid` builds them from the same
 * `timelineBarLeftPx()` each bar draws itself at — so a bar repainted at its
 * candidate columns takes its arrows with it, for free and on the same frame.
 * WHICH arrows exist is still computed once from the SERVER's dates (below),
 * exactly as vanilla does: a preview never invents or retires a link.
 */

import { useMineFieldDisplay } from './useMineFieldDisplay';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  MineTimelineGrid,
  type MineTimelineColumnPlan,
  type MineTimelineHeaderColumn,
  type MineTimelineRow,
  type MineTimelineVocabulary,
} from '@piju/ui/components/app/mine/MineTimelineGrid';
import type { MineTimelineBarShape } from '@piju/ui/components/app/mine/MineTimelineBar';
import { LabelChip, type LabelChipShape } from '../../../ui/app/LabelChip';
import { Avatar } from '../../../ui/app/Avatar';
import { plan, type GanttBar, type GanttArrow } from '@piju/ui/components/app/mine/ganttLinks';
import { criticalOf } from '@piju/ui/components/app/mine/criticalPath';
import type { MineSpanDatePair } from '@piju/ui/components/app/mine/spanRules';

import { armMineTimelineDrag, disarmMineTimelineDrag, MINE_TIMELINE_GRID_SELECTOR } from './timelineDrag';
import { useMineTimelineZoom } from './useMineTimelineZoom';
import { useMineTimelineDetail } from './useMineTimelineDetail';
import { useMineCalendarShell } from './useMineCalendarShell';
import { useMineRowMenu } from './useMineRowMenu';
import { MineTimelineViewTool, UndatedItem } from './timelineParts';
import { pageLocale } from './calendarShape';
import {
  dictGet,
  MINE_TIMELINE_CRITICAL_KEY_PREFIX,
  MINE_TIMELINE_FIELD_WIDTH_PX,
  MINE_TIMELINE_NAME_WIDTH_PX,
  mineTimelineBarAt,
  mineTimelineChart,
  mineTimelineColumnPlan,
  mineTimelineCriticalKey,
  mineTimelineDatesOfChildren,
  mineTimelineHeaderColumns,
  mineTimelineLabelOffset,
  mineTimelineStoredCritical,
  mineTimelineTodayColumn,
  shortDate,
  useMineTimelineCritical,
  type MineTimelineChartInput,
  type MineTimelineChartRow,
  type MineTimelineChartShape,
  type MineTimelineColumn,
  type MineTimelineCritical,
} from './timelineChart';

export {
  MINE_TIMELINE_CRITICAL_KEY_PREFIX, MINE_TIMELINE_FIELD_WIDTH_PX, MINE_TIMELINE_NAME_WIDTH_PX,
  mineTimelineBarAt, mineTimelineChart, mineTimelineColumnPlan, mineTimelineCriticalKey, mineTimelineDatesOfChildren,
  mineTimelineHeaderColumns, mineTimelineLabelOffset, mineTimelineStoredCritical, mineTimelineTodayColumn, shortDate,
  useMineTimelineCritical,
};
export type { MineTimelineChartInput, MineTimelineChartRow, MineTimelineChartShape, MineTimelineColumn, MineTimelineCritical };
import { openRowMenu } from '../../seams';
import { loadRowCursor } from '../../rowCursor';
import { t, tChoice } from '../../t';
import { mineEmptyState } from './mineEmpty';
import type {
  MineColourMapEntry,
  MineFieldDefinition,
  MineSection,
  MineTaskRow,
  MineTimelineChrome,
  MineTimelineProps,
} from './props';

export interface TimelineHostProps {
  page: MineTimelineProps & {
    /** `AppScreenProps.url` — unread today; kept for the shape every other host's `page` has. */
    url: string;
    /** `MineScreen::timelineChrome()`, merged onto this response only. */
    timelineChrome: MineTimelineChrome;
    /** `MineScreen::truncatedNote()` — `null` when nothing was left off. */
    truncatedNote: string | null;
  };
  icon: (glyph: string) => React.ReactNode;
}


/** The host's own scope node, found once on mount — `CalendarHost.tsx`'s `#tasks-mine-calendar-scope` pattern. */
const SCOPE_ID = 'tasks-mine-timeline-scope';

/** `Toolbar.tsx`'s own slot, contract §3. */
const VIEW_TOOL_SLOT_SELECTOR = '[data-mine-view-tool-slot]';

// ─────────────────────────────────────────────────────────────────────────
// The host.
// ─────────────────────────────────────────────────────────────────────────

export function TimelineHost(props: TimelineHostProps): React.ReactElement {
  const { page, icon } = props;
  const chrome = page.timelineChrome;

  const [scopeNode, setScopeNode] = useState<HTMLElement | null>(null);
  const [viewToolSlot, setViewToolSlot] = useState<Element | null>(null);

  useEffect(() => {
    setScopeNode(document.getElementById(SCOPE_ID));
    setViewToolSlot(document.querySelector(VIEW_TOOL_SLOT_SELECTOR));
  }, []);

  /**
   * ↑/↓ walk the bars and Enter opens one — `ListHost.tsx:549`'s own line, on
   * the view next door, and a lost behaviour rather than a trade-off without
   * it. `app-space-9.js` loaded `web/cursor/row.ts` unconditionally on the Blade
   * board, and `timeline.blade.php:537` draws every bar as
   * `class="tasks-row tasks-gantt-bar …"`, so the walk reached a Gantt bar
   * there. `MineTimelineBar.tsx` marks itself `data-task-row`/`data-task-id`,
   * the opt-in half of `web/cursor/row.ts`'s own `ROWS`, so it reaches this one.
   *
   * ⚠️ AND THE BAR IS THE ONLY DRAWING OF A TASK ON THIS CHART THAT CARRIES
   * THAT PAIR — the frozen name cell beside it wears `data-mine-timeline-name`
   * and no identity at all (`MineTimelineGrid.tsx:511`), so `rowFor()` cannot
   * land the cursor on a cell 190px away from the bar it belongs to.
   *
   * ⚠️ WHAT THE CURSOR LOOKS LIKE IS `gantt.css`'s, NOT THIS FILE'S, AND NOT
   * `MineTimelineBar.tsx`'s EITHER — see that stylesheet's own
   * `[data-mine-timeline-bar].is-cursor` note. `web/cursor/row.ts` writes
   * `is-cursor`/`is-open` onto the bar with `classList.add`, exactly as it does
   * onto `/search`'s React result row, and a stylesheet rule keyed on the
   * class is what draws it there too (`app.css`'s own
   * `[data-task-row].is-cursor`). This host wires the module; it does not
   * carry the state, and Tier A never learns it.
   */
  useEffect(() => { void loadRowCursor(); }, []);

  // `redraw()`/`markPending`/`useMineLive` — see this file's own top docblock
  // on why the calendar's shell serves this screen unchanged.
  const { redraw, markPending } = useMineCalendarShell({ fetchMoreOnly: page.fetchMoreOnly });

  const detail = useMineTimelineDetail({ spaceId: page.rememberSpaceId });
  const zoom = useMineTimelineZoom({
    spaceId: page.rememberSpaceId,
    unit: page.window.unit,
    columns: page.window.columns,
    detailFull: detail.full,
  });
  const critical = useMineTimelineCritical(page.rememberSpaceId);
  const rowMenu = useMineRowMenu(() => redraw());

  /**
   * The candidate pair a live gesture is previewing, per task — `CalendarHost.tsx`'s
   * `spanOverride`, same rule: cleared the moment `page` itself changes
   * identity, so a stale optimistic mark cannot outlive the response that was
   * going to settle it.
   */
  const [spanOverride, setSpanOverride] = useState<ReadonlyMap<number, MineSpanDatePair | null>>(() => new Map());
  const [lastPage, setLastPage] = useState(page);

  if (lastPage !== page) {
    setLastPage(page);
    setSpanOverride(new Map());
  }

  const windowStart = page.window.start.slice(0, 10);
  const windowEnd = page.window.end.slice(0, 10);
  const displayField = useMineFieldDisplay(page.readerNow);

  const locale = useMemo(() => pageLocale(), []);

  const columnPlan = mineTimelineColumnPlan(page.columnOrder, page.fields, {
    label: t('labels'),
    assignee: t('assignee'),
    due: t('due'),
    priority: t('priority'),
    // ⚠️ THE ONE OF THE FIVE THAT IS NOT IN THE `js` GROUP — see
    // `MineTimelineChrome`'s own docblock. Asking the browser translator for
    // `space` would print the word `space` on every chart, in every locale,
    // and pass every test.
    //
    // ⚠️ AND THE CALL IS NOT WRITTEN OUT ABOVE, DELIBERATELY.
    // `BrowserTranslationsTest::keysTheBrowserUses()` greps the raw source
    // for the translator's own call shape and cannot tell a comment from
    // code, so naming the call here failed that guard with a key nothing
    // asks for — the same trap `TierAStaysPortableTest` has with a CSS
    // custom-property reference inside a comment.
    space: chrome.space,
  });

  // ⚠️ `1 + count($ganttPlan)`, AND IT DOES NOT CHANGE WHEN THE COLUMNS FOLD.
  // `gantt-detail.js:15-20`: "Every bar keeps the `grid-column` the server
  // gave it, because the tracks are still there at zero." Folding narrows the
  // cells to nothing; it never renumbers a column, which would move every bar
  // on the chart sideways the moment a reader pressed the switch.
  const labelColumns = 1 + columnPlan.length;

  const chart = mineTimelineChart({
    tasks: page.tasks,
    assigned: page.assignedGroup.tasks,
    assignedLabel: page.assignedSummary.label,
    sections: page.sections,
    unsectionedLabel: t('unsectioned'),
    subtasks: page.subtasks,
    subtasksByParent: page.subtasksByParent,
    subtasksDeeper: page.subtasksDeeper,
    windowStart,
    windowEnd,
    unit: page.window.unit,
    labelColumns,
  });

  // ⚠️ COMPUTED FROM THE SERVER'S DATES, NEVER FROM A PREVIEW — see this
  // file's own top docblock on the arrows. `chart.order` is the drawn row
  // order and `criticalOf()` refuses to be called without it.
  const planned = plan(chart.bars, page.dependencyLinks);
  const criticalMarks = criticalOf(chart.bars, page.dependencyLinks, chart.order);

  const headerColumns = mineTimelineHeaderColumns(windowStart, page.window.unit, page.window.columns, locale);
  const firstCalendarColumn = mineTimelineLabelOffset(labelColumns);
  const todayColumn = mineTimelineTodayColumn(page.readerNow.slice(0, 10), windowStart, windowEnd, page.window.unit, labelColumns);

  const vocabulary: MineTimelineVocabulary = {
    tasksCorner: t('tasks'),
    rowMenu: t('row_menu'),
    sectionDescriptionLabel: t('section_description'),
  };

  /** `people[assignedTo]`, or nothing — `data-assignee`'s own value, and the disc in the assignee column. */
  function personOf(task: MineTaskRow): { name: string; initials: string; avatarUrl?: string } | null {
    return task.assignedTo === undefined ? null : (dictGet(page.people, task.assignedTo) ?? null);
  }

  function barShapeOf(row: MineTimelineChartRow & { kind: 'bar' }): MineTimelineBarShape {
    const candidate = spanOverride.get(row.task.id) ?? null;
    // ⚠️ AND A CANDIDATE THAT WOULD FALL OFF THE WINDOW KEEPS THE ROW WHERE IT
    // IS, rather than un-drawing it. `mineTimelineBarAt()` answers `null` for
    // a bar entirely outside the window, and a `null` here would UNMOUNT the
    // bar mid-gesture — which `timelineDrag.ts`'s own docblock forbids in as
    // many words ("paint the candidate by restyling the SAME bar node"), since
    // there is no `reacquireBar()` on this engine to recover the pointer
    // capture. The pointer itself is clamped to the window's own columns, so
    // this is reachable only from a `Shift`/`Alt`+Arrow press on a bar already
    // at the very edge.
    const previewed = candidate === null ? null : mineTimelineBarAt(candidate.startDate, candidate.dueDate, windowStart, windowEnd, page.window.unit, labelColumns);
    const placed = previewed ?? row.bar;
    const person = personOf(row.task);
    const undrawn = detail.linksOff ? 0 : (planned.more[row.task.id] ?? 0);

    return {
      taskId: row.task.id,
      title: row.task.title,
      // `TaskKind` is `'task' | 'milestone' | 'approval'` and the wire omits
      // the first, so the two shapes are the same union and this passes
      // through whole — no narrowing that could quietly drop a kind the bar
      // draws differently.
      kind: row.task.kind,
      done: row.task.done === true,
      overdue: row.task.overdue === true,
      // `Exclude<MinePriority, 'medium'>` and `MineTimelinePriority` are the
      // same three words, so this needs no cast — and a cast here is exactly
      // what would hide the day one of them grows a fourth.
      priority: row.task.priority,
      summary: row.summary,
      child: row.child,
      critical: criticalMarks.tasks.has(row.task.id),
      // ⚠️ THE ROW'S OWN ANSWER, WHERE BLADE ASKS THE PAGE'S — a deliberate
      // difference, reported rather than shipped quietly.
      // `timeline.blade.php:540` writes `data-can-edit="{{ $canEdit ? '1' : '0' }}"`
      // from the controller's ONE page-level flag, which is the right question
      // on a space board and the wrong one here: `/mine` spans every board the
      // reader's work sits on, and `MineTaskRow.canEdit`'s own docblock says
      // so ("Per row, because this page spans boards the reader may hold
      // different roles on"). The per-row value is what `MineCard`/
      // `MineListRow` already draw their own edit affordances from. The cost
      // is a bar that refuses a drag Blade would have started and the server
      // would then have 403'd.
      canEdit: row.task.canEdit === true,
      column: placed.column,
      span: placed.span,
      band: row.band,
      rank: row.task.rank ?? '',
      // ⚠️ THE TASK'S OWN DATES, NEVER THE SUMMARY'S BORROWED SPAN — these two
      // become `data-start`/`data-due`, which is what the drag reads back off
      // the bar. A summary is refused the gesture by `data-mine-timeline-summary`,
      // not by its dates, so lending it its children's would be a pair the
      // reader could then write onto a task that deliberately has none.
      dueDate: row.task.dueDate ?? null,
      startDate: row.task.startDate ?? null,
      assigneeName: person?.name ?? '',
      linksUndrawnCount: undrawn,
      linksUndrawnTooltip: undrawn > 0 ? tChoice('gantt_links_undrawn', undrawn) : undefined,
    };
  }

  const rows: MineTimelineRow[] = chart.rows.map((row) =>
    row.kind === 'heading'
      ? { kind: 'heading' as const, key: row.key, heading: row.heading, note: row.note }
      : {
          kind: 'bar' as const,
          key: row.key,
          bar: barShapeOf(row),
          subtasksDeeperCount: row.deeper,
          subtasksDeeperTooltip: row.deeper > 0 ? tChoice('gantt_subtasks_deeper', row.deeper) : undefined,
        }
  );

  const arrows: readonly GanttArrow[] = detail.linksOff ? [] : planned.arrows;

  /** The drawn rows by task id — a cell is asked for per row PER COLUMN, and a scan there would be the chart's row count squared. */
  const rowsById = new Map<number, MineTaskRow>(
    chart.rows.flatMap((row) => (row.kind === 'bar' ? [[row.task.id, row.task] as [number, MineTaskRow]] : []))
  );

  // ── The drag, armed on the chart's own grid node and kept fresh on every
  // render. `chart.columnWidthPx` is the whole reason this effect has no
  // dependency array: the engine re-reads its handlers at GESTURE time, so a
  // zoom step between the press and the release has to be visible to it.
  useEffect(() => {
    const grid = scopeNode === null ? null : scopeNode.querySelector<HTMLElement>(MINE_TIMELINE_GRID_SELECTOR);

    if (grid === null) {
      return;
    }

    armMineTimelineDrag(grid, {
      chart: {
        start: windowStart,
        unit: page.window.unit,
        columns: page.window.columns,
        columnWidthPx: zoom.columnWidthPx,
      },
      onBarMoving: (taskId, span) => {
        setSpanOverride((was) => {
          const next = new Map(was);

          if (span === null) next.delete(taskId);
          else next.set(taskId, span);

          return next;
        });
      },
      // ⚠️ THE WHOLE VIEW, NEVER THIS BAR — see this file's own top docblock.
      onBarMoved: () => redraw(),
      onBarQueued: (taskId) => markPending(taskId),
      onBarRefused: (taskId, original) => {
        setSpanOverride((was) => new Map(was).set(taskId, original));
      },
    });
  });

  // ⚠️ THE TEARDOWN IS ITS OWN, DEPENDENCY-SCOPED EFFECT — `CalendarHost.tsx`'s
  // drag review #10, for the same reason: returning the arming call's teardown
  // from the effect above would disarm the engine after every render a live
  // gesture itself causes, cancelling the gesture in progress.
  useEffect(() => {
    const grid = scopeNode === null ? null : scopeNode.querySelector<HTMLElement>(MINE_TIMELINE_GRID_SELECTOR);

    if (grid === null) {
      return undefined;
    }

    return () => disarmMineTimelineDrag(grid);
  }, [scopeNode]);

  /** See this file's own top docblock: the name cell and the bar are siblings in two regions, so the row and its button are found separately. */
  function onRowMenu(taskId: number): void {
    const bar = document.querySelector(`[data-mine-timeline-bar][data-task-id="${taskId}"]`);
    const button = document.querySelector(`[data-row-menu-for="${taskId}"]`);

    if (bar === null || button === null) {
      return;
    }

    const box = button.getBoundingClientRect();

    openRowMenu(bar, { x: box.left, y: box.bottom + 4 });
  }

  /**
   * `gantt-cell.blade.php`, in the frozen columns — "a sentence, not a form",
   * which is what makes it reusable at all.
   *
   * ⚠️ WHAT IS REUSED AND WHAT IS NOT, decided by reading rather than by
   * preference (§6.6's own item 5):
   *  - **labels** — `LabelChip` (Tier A), the same component the card, the
   *    list row and the calendar chip already draw a label with.
   *  - **the assignee** — `Avatar` (Tier A), which IS `person-disc.blade.php`'s
   *    twin, at the 20px `.tasks-person--sm` default this cell wants. Blade
   *    carries the name as the disc's own `title`; `AvatarProps` declares no
   *    `title`, so the name goes on the wrapper's `title` instead — reported
   *    rather than added to another batch's component.
   *  - **the due date, the priority chip, the board name and a custom field's
   *    answer** — plain Tier B markup wearing `gantt.css`'s own classes
   *    (`.tasks-gantt-date`, `.tasks-chip`, `.tasks-gantt-answer`), because
   *    that stylesheet IS loaded on this host (`app.css:24757-24763` checked
   *    it). Custom fields share their display formatter with the list and board.
   */
  function renderCell(row: { bar: MineTimelineBarShape }, column: MineTimelineColumnPlan): React.ReactNode {
    const task = rowsById.get(row.bar.taskId);
    const spec = columnPlan.find((entry) => entry.key === column.key);

    if (task === undefined || spec === undefined) {
      return null;
    }

    if (spec.field !== null) {
      const raw = dictGet<Record<string, string>>(page.fieldValues, task.id)?.[String(spec.field.id)];

      if (raw === undefined || raw === '') {
        return null;
      }

      const colours = dictGet<MineColourMapEntry>(page.colourMap, spec.field.id);
      const { text: shown, color: colour } = displayField(spec.field.type, raw, colours?.colors);

      return (
        <span
          className="tasks-gantt-answer"
          style={colour === null ? undefined : ({ ['--answer-color' as string]: colour } as React.CSSProperties)}
        >
          {shown}
        </span>
      );
    }

    if (column.key === 'label') {
      const chips: LabelChipShape[] = (task.labelIds ?? [])
        .map((id) => page.labels.find((label) => label.id === id))
        .filter((label): label is (typeof page.labels)[number] => label !== undefined)
        .map((label) => ({ id: label.id, name: label.name, color: label.color ?? null }));

      return chips.map((chip) => <LabelChip key={chip.id} label={chip} />);
    }

    if (column.key === 'assignee') {
      const person = personOf(task);

      if (person === null) {
        return null;
      }

      return (
        <span title={person.name} aria-label={person.name}>
          <Avatar initials={person.initials} avatar={person.avatarUrl ?? null} />
        </span>
      );
    }

    if (column.key === 'due') {
      if (task.dueDate === undefined) {
        return null;
      }

      return <span className={task.overdue === true ? 'tasks-gantt-date is-overdue' : 'tasks-gantt-date'}>{shortDate(task.dueDate, locale)}</span>;
    }

    if (column.key === 'priority') {
      // ⚠️ MEDIUM SAYS NOTHING — `gantt-cell.blade.php:75-79`'s own rule: "it
      // is the value every task has until somebody decides otherwise, so a
      // chip on every row states the default rather than a decision." The
      // wire omits `priority` entirely for medium, so absence IS medium here.
      const priority = task.priority;

      if (priority === undefined) {
        return null;
      }

      const tone = priority === 'urgent' ? ' tasks-chip--urgent' : priority === 'high' ? ' tasks-chip--high' : '';

      return <span className={`tasks-chip${tone}`}>{t(`priority_${priority}`)}</span>;
    }

    if (column.key === 'space') {
      const name = page.spaces.find((space) => space.id === task.spaceId)?.name ?? (page.space?.id === task.spaceId ? page.space.name : null);

      return name === null ? null : <span className="tasks-gantt-answer">{name}</span>;
    }

    return null;
  }

  const viewTool = <MineTimelineViewTool chrome={chrome} zoom={zoom} detail={detail} critical={critical} icon={icon} />;

  return (
    <div id={SCOPE_ID} data-mine-timeline-scope="" data-testid="mine-timeline-scope">
      {viewToolSlot !== null && createPortal(viewTool, viewToolSlot)}

      {page.truncatedNote !== null && (
        <p className="tasks-sort-notice" data-testid="mine-timeline-truncated">
          {page.truncatedNote}
        </p>
      )}

      <MineTimelineGrid
        empty={mineEmptyState(page, icon)}
        headerColumns={headerColumns}
        unit={page.window.unit}
        // ⚠️ `.is-columns-off` TAKES THE CELLS AWAY, NOT JUST THEIR WIDTH, and
        // an earlier form of this file got that wrong in the browser: it
        // passed `fieldColumnWidthPx={0}` and kept the plan, which drew five
        // 16px slivers of clipped text down the chart. `gantt.css:570-581`
        // states both halves and says why — "A zero-width sticky cell still
        // paints its border and its background over the day behind it… and
        // its contents would spill, because a chip is not clipped by a track
        // that has no width." Blade needs the zero-width TRACK to stay so a
        // bar keeps its `grid-column`; nothing here does, because the chart is
        // a pixel-positioned sibling of the frozen run, so an empty plan is
        // the whole of it. `labelColumns` above still counts the UNFOLDED
        // plan, which is the half of Blade's trick that does carry over.
        columnPlan={detail.columnsOff ? [] : columnPlan}
        rows={rows}
        todayColumn={todayColumn}
        columnWidthPx={zoom.columnWidthPx}
        firstCalendarColumn={firstCalendarColumn}
        nameColumnWidthPx={MINE_TIMELINE_NAME_WIDTH_PX}
        fieldColumnWidthPx={MINE_TIMELINE_FIELD_WIDTH_PX}
        arrows={arrows}
        criticalLinks={criticalMarks.links}
        criticalPathOn={critical.on}
        vocabulary={vocabulary}
        summaryOfSuffix={chrome.ganttSummaryOf}
        typeMilestoneLabel={t('type_milestone')}
        icon={icon}
        renderCell={renderCell}
        onOpenTask={rowMenu.onOpenTask}
        onRowMenu={onRowMenu}
        testID="mine-timeline"
      />

      {/* ⚠️ THE WRAPPER IS ALWAYS RENDERED, EVEN EMPTY — `timeline.blade.php:629`'s
           own `data-undated-block`, and its reason survives the port: on a
           BLADE page `web/viewRefresh.ts`'s `swapUndated()` (`:521-533`) swaps
           this node by that attribute,
           and "a wrapper that is always there makes every refresh the same
           swap". React re-renders rather than swapping, so the marker is
           parity rather than machinery here — kept because the pile itself is
           real content, and on a board with no dated work it is the ONLY
           content (the chart draws its ruler and nothing else). */}
      <div data-undated-block="">
        {chart.undated.length > 0 && (
          <>
            <h2 className="tasks-team-heading">
              <i className="fas fa-calendar-xmark" aria-hidden="true" /> {chrome.noDueDate}
            </h2>

            <div className="tasks-undated" data-testid="mine-timeline-undated">
              {chart.undated.map((task) => (
                <UndatedItem key={task.id} task={task} person={personOf(task)} onOpen={() => rowMenu.onOpenTask(task.id)} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

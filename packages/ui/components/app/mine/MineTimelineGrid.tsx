/**
 * The chart frame — the header ruler, the frozen label column(s), the today
 * marker and the rows — the Tier A twin of `timeline.blade.php`'s own
 * `<div class="tasks-gantt tasks-gantt--full">` (:396-613) and everything
 * `gantt-cell.blade.php`'s caller wraps a row's field answers in.
 *
 * ⚠️ READ THIS BEFORE `MineTimelineBar.tsx`'s OWN DOCBLOCK ISN'T ENOUGH: two
 * of Blade's three CSS primitives this chart leans on are refused outright by
 * `packages/ui/style.ts`, not merely awkward to port —
 *
 *  - **CSS Grid** (`display:grid`, `gridColumn`, `gridRow`,
 *    `gridTemplateColumns`) — `REFUSED`/`REFUSED_VALUES` both name it ("no
 *    CSS Grid in React Native"). `HomeView.tsx`'s and `PlanCards.tsx:33-35`'s
 *    own docblocks already record the same wall.
 *  - **`position: sticky`** — `REFUSED_VALUES.position` lists it beside
 *    `fixed` ("React Native has `relative` and `absolute` only"). This is the
 *    one the batch brief's own reading (§2 of
 *    `stage5-explore-markup-server.md`) does not warn about, and it is the
 *    bigger of the two for THIS file: `.tasks-gantt-corner`/`.tasks-gantt-name`
 *    stick at `left:0` and `.tasks-gantt-section > span` sticks the same way
 *    so a scrolled-right chart still names its rows and its bands. There is
 *    no Tier A substitute for sticky-during-scroll at all.
 *
 * **The resolution, taken here rather than left half-working:** the frozen
 * columns are not "stuck", they are a SEPARATE region that never scrolls.
 * This file renders two flex siblings — a fixed-width `View` (the name
 * column, and the board's own kept field columns beside it) and an
 * `<ScrollView horizontal>` (the header ruler, the today marker, every row's
 * bar, the arrow overlay) — instead of one CSS Grid whose left columns stick.
 * Blade's chart only ever scrolls HORIZONTALLY (`.tasks-timeline-scroll {
 * overflow-x: auto; overflow-y: hidden; }`, `timeline.blade.php:389`) — the
 * page scrolls vertically, not the chart — so there is no vertical scroll to
 * keep the two regions' rows in sync with; splitting them loses nothing a
 * reader can see and needs no sticky positioning to do it. One nuance IS a
 * disclosed loss: `.tasks-gantt-head { position: sticky; top: 0; }`, which
 * keeps the day ruler on screen while the whole PAGE scrolls past a tall
 * chart, has no equivalent here — recorded rather than attempted.
 *
 * ⚠️ EVERY ROW/COLUMN POSITION IS STILL STATED, NEVER GUESSED AT FROM A
 * SIBLING — the rule `timeline.blade.php:49-51` gives for why Blade never
 * uses grid auto-placement is honoured the same way here, just in pixels:
 * `MineTimelineBar.tsx`'s `timelineBarLeftPx()`/`timelineBarWidthPx()`/
 * `timelineBarTopPx()` place a bar from its own `column`/`span`/`summary`/
 * `child`, never from where a previous sibling happened to end. Ordinary rows
 * (heading bands, and the frozen half of a bar row) use plain vertical flex
 * flow instead — safe auto-placement, because every one of them is exactly
 * `TIMELINE_ROW_HEIGHT_PX` tall and DOM order already is reading order there.
 *
 * ⚠️ GANTT-CELL CONTENT (`gantt-cell.blade.php`'s label chips/person disc/due
 * date/priority chip/space name/custom-field answer) IS DELIBERATELY **NOT**
 * REPRODUCED HERE. The batch brief names three files — this chart's frame,
 * one bar, the arrow overlay — and none of them is "one field cell"; the
 * closest Tier A precedents for that content (`LabelChip.tsx`, a person disc)
 * are reusable, but resolving a custom field's colour/type needs
 * `TaskFieldService`-equivalent logic nothing in this batch's contract
 * supplies. So this file draws the frozen field columns' GEOMETRY (their
 * header, their width, their sticky-simulated position) and takes an optional
 * `renderCell` callback for their CONTENT — the same seam
 * `MineAgendaGrid.tsx`'s `icon` callback already uses for "draw this, I will
 * not guess how". A caller that passes none gets empty, correctly-placed
 * cells, never a crash. Named here rather than silently narrowed — see this
 * batch's own report.
 *
 * ⚠️ WHICH ARROWS EXIST AND WHICH TASKS ARE CRITICAL ARE NOT DECIDED HERE.
 * `ganttLinks.ts#plan()`/`criticalPath.ts#criticalOf()` are the caller's own
 * job (dev-docs/2026-09-09-pijuapp-my-tasks.md §6.5, decision 1) — this file
 * only turns their answers plus each row's own placement into pixel boxes for
 * `MineTimelineArrows.tsx`, the same way it turns a bar's `column`/`span`
 * into pixels for `MineTimelineBar.tsx`. Neither algorithm is recomputed.
 *
 * ⚠️ THE DOM MARKERS ARE A CONTRACT WITH `timelineDrag.ts`, NOT A DETAIL, AND
 * THIS FILE OWNS FOUR OF THE EIGHT. That file exports the whole vocabulary as
 * selectors (`MINE_TIMELINE_GRID_SELECTOR` and its seven siblings,
 * `resources/js/web/app/mine/timelineDrag.ts:169-190`); Tier A may not import
 * a Tier B module, so the four below are written out as `dataSet` keys —
 * react-native-web's own `data-` route, exactly as `MineAgendaGrid.tsx:286-319`
 * spends it (`dataSet={{ mineAgendaCanvas: … }}` reaches the document as
 * `data-mine-agenda-canvas`). Change a spelling here and the drag stops
 * finding the chart, silently:
 *
 *  - `data-mine-timeline-scroll` — the `<ScrollView horizontal>`, twin of
 *    `.tasks-timeline-scroll[data-gantt-scroll]`. `useMineTimelineZoom` writes
 *    its `scrollLeft` and measures its `clientWidth`/`scrollWidth`.
 *  - `data-mine-timeline-grid` — the scrolling CONTENT inside it, twin of
 *    `.tasks-gantt` itself (which, in Blade, is the node that moves under the
 *    scroller while its frozen cells stick). Every listener the drag binds
 *    lands here, and `data-mine-timeline-dragging` is set on it for the life
 *    of a gesture.
 *  - `data-mine-timeline-calendar` — the FIRST header cell, "where the
 *    calendar begins". ⚠️ AND ITS OFFSET INSIDE THE GRID IS ZERO HERE, WHICH
 *    IS THE WHOLE POINT OF PUTTING THE GRID MARKER ON THE SCROLLING CONTENT.
 *    `mineTimelineFrozenWidth()` answers `calendar.left - grid.left`, and the
 *    three modules that spend it read it two different ways: the drag wants
 *    "the client-space origin of day zero" (which this pair gives at every
 *    scroll offset, because both nodes move together), while the zoom and the
 *    detail switch want "how much of the scroller the frozen run is eating"
 *    — and in THIS layout the frozen run is a SIBLING of the scroller, not a
 *    sticky child of it, so the honest answer to the second question is 0 and
 *    `scroller.clientWidth` is already the calendar's own width. Marking the
 *    outer root instead would answer the first question wrongly (it does not
 *    scroll) and the other two by double-counting the frozen columns — a
 *    chart that folds its columns and then refuses to fill the space it just
 *    freed. Written out because it reads like an arbitrary choice and is not.
 *  - `data-mine-timeline-today` — the today line, which the zoom's opening
 *    re-aim looks up inside the scroller.
 *
 * `data-mine-timeline-bar`/`-grip`/`-summary` are `MineTimelineBar.tsx`'s own
 * three; see that file.
 *
 * ⚠️ `--gantt-name-w`'S 640px NARROWING (`gantt.css:284-297`) IS **NOT**
 * REPRODUCED HERE ANY MORE — settled, round 3. It used to be a `useWindow
 * Dimensions()` comparison in JavaScript, which was a THIRD pattern beside the
 * two dev-docs/2026-09-09-pijuapp-my-tasks.md §6.4 settled: the portable style
 * owns the BASE, and CSS owns anything conditional on viewport or pointer,
 * with `!important`. So `nameColumnWidthPx` is REQUIRED and unconditional, the
 * frozen region SIZES ITSELF from its own rows rather than from a number this
 * file adds up, and two markers hand the conditional half to `app.css`, where
 * the rule now lives (`app.css:24782-24808`):
 *
 * - `data-mine-timeline-name` on the name BOXES — every name cell and the
 *   corner above them. It carries the width and the padding, so narrowing the
 *   cells narrows the whole frozen run and no second copy of that sum exists.
 * - `data-mine-timeline-label` on the TEXTS `gantt.css:296-297` resizes: a
 *   task's name, and all three kinds of corner heading. It exists because a
 *   react-native-web `<Text>` writes its own `font-size` inline, so a size on
 *   the box above it is inherited by nothing.
 */

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import {
  MineTimelineBar,
  MineTimelineDeeperBadge,
  TIMELINE_ROW_HEIGHT_PX,
  timelineBarHeightPx,
  timelineBarLeftPx,
  timelineBarTopPx,
  timelineBarWidthPx,
  type MineTimelineBarShape,
} from './MineTimelineBar';
import { MineTimelineArrows, type TimelineArrowBox } from './MineTimelineArrows';
import type { GanttArrow } from './ganttLinks';

/** `$ganttPlan`'s own entries (`timeline.blade.php:97-121`) — the reader's kept list columns, label already resolved (custom field name, or the built-in word) by the caller. Never resolved here: this file calls no translator. */
export interface MineTimelineColumnPlan {
  key: string;
  label: string;
}

/** `TimelineWindow::columns($window)`'s own per-cell answer, already formatted for display — Tier A has no Carbon to format a date with, so the caller (which does) hands over the finished strings. */
export interface MineTimelineHeaderColumn {
  key: string;
  isWeekend: boolean;
  /** Daily mode only — the translated short weekday, e.g. `Mon`. Ignored in weekly mode. */
  dayOfWeek?: string;
  /** The cell's own number/date text — the day-of-month in daily mode, `23/08` in weekly mode. */
  label: string;
}

export interface MineTimelineHeadingRow {
  kind: 'heading';
  key: string;
  heading: string;
  /** `$section->description`, trimmed — absent/empty draws no note glyph, `section-note.blade.php:19` ("with nothing written, nothing is drawn"). */
  note?: string | null;
}

export interface MineTimelineBarRow {
  kind: 'bar';
  key: string;
  bar: MineTimelineBarShape;
  /** `$isChild ? count($subtasksByParent[$task->id] ?? []) : 0` — `MineTimelineDeeperBadge`'s own `count`. */
  subtasksDeeperCount: number;
  /** `trans_choice('app.gantt_subtasks_deeper', subtasksDeeperCount)` — already resolved. */
  subtasksDeeperTooltip?: string;
}

export type MineTimelineRow = MineTimelineHeadingRow | MineTimelineBarRow;

export interface MineTimelineVocabulary {
  /** `app.tasks` — the corner cell above the name column. `js` group, confirmed present (en/es/it). */
  tasksCorner: string;
  /** `app.row_menu` — the ⋯ button's accessible label. `js` group, confirmed present. */
  rowMenu: string;
  /** `app.section_description` — the note glyph's accessible-label PREFIX, `MineSectionHead.tsx`'s own `descriptionLabel` precedent. `js` group, confirmed present at en:5457 (inside the 3790-5657 range); trusted for es/it by that same shipped precedent. */
  sectionDescriptionLabel: string;
}

export interface MineTimelineGridProps {
  headerColumns: readonly MineTimelineHeaderColumn[];
  unit: 'day' | 'week';
  columnPlan: readonly MineTimelineColumnPlan[];
  rows: readonly MineTimelineRow[];
  /** An `EmptyState`, drawn under the chart while no row is a task. */
  empty?: React.ReactNode;
  /** `TimelineWindow::todayColumn()`'s own answer, already offset by `labelColumns`. `null` draws no marker, matching `$todayColumn !== null`. */
  todayColumn: number | null;
  /** Tier A's substitute for `--gantt-col-w` — see `MineTimelineBar.tsx`'s own docblock. Required: the sibling batch's `useMineTimelineZoom` is the intended source. */
  columnWidthPx: number;
  /** `TimelineWindow::labelOffset($labelColumns)`. */
  firstCalendarColumn: number;
  /**
   * Tier A's substitute for `--gantt-name-w` (`gantt.css:47`, fallback 240).
   *
   * ⚠️ **REQUIRED, AND IT USED TO NARROW ITSELF.** See this file's own top
   * docblock: the 640px branch is CSS's again, so this is the base width and
   * nothing here second-guesses it. Required rather than defaulted for
   * exactly the reason `fieldColumnWidthPx` below is — a caller that forgets
   * compiles, runs, and draws a width the stylesheet disagrees with.
   */
  nameColumnWidthPx: number;
  /**
   * Tier A's substitute for `--gantt-cell-w` (`gantt.css:47`, fallback 110).
   *
   * ⚠️ **REQUIRED, AND IT ARRIVED OPTIONAL.** The batch that wrote this gave it
   * `?? 110` and cited `MineAgendaGrid`'s `gutterPx` as the precedent — which
   * is the precedent, and that is the problem: `gutterPx ?? 62` is the first
   * item on the handoff's own debt list, and `spaceContext` and `criticalOf`'s
   * walk order are the same shape. The failure is always identical. A host that
   * forgets compiles, runs, and draws a width the stylesheet disagrees with,
   * and the disagreement shows up as columns that do not line up rather than as
   * an error. The value is not this component's to guess: whoever owns the
   * chart's CSS owns it, and must say so out loud.
   */
  fieldColumnWidthPx: number;
  /** `GanttLinks::plan()`/`ganttLinks.ts#plan()`'s own `arrows` — computed by the caller, never here. */
  arrows: readonly GanttArrow[];
  /** `CriticalPath::of()`/`criticalPath.ts#criticalOf()`'s own `links`. */
  criticalLinks: ReadonlySet<string>;
  criticalPathOn: boolean;
  vocabulary: MineTimelineVocabulary;
  /** `app.gantt_summary_of` — forwarded to every `MineTimelineBar`; see that file's own prop docblock for the `js`-group gap. */
  summaryOfSuffix?: string;
  /** `app.type_milestone` — forwarded to every `MineTimelineBar`. */
  typeMilestoneLabel?: string;
  icon: (glyph: string) => React.ReactNode;
  /** `gantt-cell.blade.php`'s content — see this file's own top docblock. Absent draws empty, correctly-placed cells. */
  renderCell?: (row: MineTimelineBarRow, column: MineTimelineColumnPlan) => React.ReactNode;
  onOpenTask: (taskId: number) => void;
  onRowMenu: (taskId: number) => void;
  testID?: string;
}

const GLYPH = {
  /** `.tasks-rowmenu > i` — `timeline.blade.php:512`. */
  rowMenu: 'fas fa-ellipsis',
  /** `.tasks-gantt-section-note` glyph — `section-note.blade.php:102`. */
  info: 'fas fa-circle-info',
};

const HEADER_HEIGHT_PX = TIMELINE_ROW_HEIGHT_PX;


export function MineTimelineGrid(props: MineTimelineGridProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const nameColumnWidthPx = props.nameColumnWidthPx;
  const fieldColumnWidthPx = props.fieldColumnWidthPx;
  const totalColumnsWidthPx = props.headerColumns.length * props.columnWidthPx;
  const dataRowsHeightPx = props.rows.length * TIMELINE_ROW_HEIGHT_PX;
  const scrollableHeightPx = HEADER_HEIGHT_PX + dataRowsHeightPx;

  // Every drawn bar's pixel box, for the arrow overlay — the SAME
  // `timelineBarLeftPx`/`timelineBarWidthPx`/`timelineBarTopPx` each
  // `MineTimelineBar` uses for itself, so the two can never disagree about
  // where a bar actually is. Never a DOM measurement — see
  // `MineTimelineArrows.tsx`'s own top docblock.
  const boxes: Record<number, TimelineArrowBox> = {};

  props.rows.forEach((row, index) => {
    if (row.kind !== 'bar') {
      return;
    }

    const rowTopPx = HEADER_HEIGHT_PX + index * TIMELINE_ROW_HEIGHT_PX;
    const height = timelineBarHeightPx(row.bar.summary, row.bar.child);
    const left = timelineBarLeftPx(row.bar.column, props.firstCalendarColumn, props.columnWidthPx) + 1;
    const width = Math.max(0, timelineBarWidthPx(row.bar.span, props.columnWidthPx) - 2);

    boxes[row.bar.taskId] = {
      left,
      right: left + width,
      top: rowTopPx + timelineBarTopPx(row.bar.summary, row.bar.child),
      height,
    };
  });

  const styles = StyleSheet.create({
    root: {
      flexDirection: 'row',
    },
    // ⚠️ NO EXPLICIT WIDTH — see this file's own top docblock on the 640px
    // rule. `flexShrink: 0` in a row parent leaves a child sized by its own
    // content, which here is `nameColumnWidthPx + n × fieldColumnWidthPx` of
    // fixed-width cells; so the ONE media rule that narrows
    // `[data-mine-timeline-name]` narrows this region with it, and no second
    // copy of that sum exists to disagree.
    frozen: {
      flexShrink: 0,
    },
    scroll: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
    },
    scrollInner: {
      position: 'relative',
    },
    // A plain flex row — layout only. Height and the cell's own RIGHT edge
    // live on each CELL inside it (`nameCell`/`fieldCell`), not here, so every
    // cell in the row still paints its own edge whatever its neighbour does.
    rowBand: {
      flexDirection: 'row',
    },
    // `.tasks-gantt-corner` (gantt.css:112-121) — typography only; width comes
    // from whichever wrapper positions one (the name corner sizes itself,
    // below; a field corner sits inside `fieldCell`, which already carries
    // the width its column needs).
    // ⚠️ NO `lineHeight` HERE ANY MORE (adversarial review, "larger" text
    // size). Pinning it to `TIMELINE_ROW_HEIGHT_PX` centred the text by
    // matching the row's own fixed height — `remify()` scales `fontSize`
    // and `lineHeight` by the same ratio, so the two stayed proportioned to
    // EACH OTHER at every text size, but the row's `height` is a plain
    // number on a `View` and never scales at all; at 125% the line box grew
    // past a row that did not. `cornerName`'s own `justifyContent: 'center'`
    // centres this text now, the same way `fieldCell`'s `alignItems: 'center'`
    // already centres `cornerField` beside it.
    corner: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      fontWeight: '800',
      // ⚠️ BOTH OF THESE WERE MISSING, and the heading row read `Tasks
      // Assignee Labels` beside Blade's `TASKS ASSIGNEE LABELS` until a
      // browser put the two side by side. `gantt.css:115-116`.
      textTransform: 'uppercase',
      // `.08em` of 9.92px. Stated in points because a portable style has no
      // `em`; it therefore does not grow with the 640px rule's larger font,
      // where Blade reaches .92px. A tenth of a pixel, on a phone, once.
      letterSpacing: 0.7936,
      color: tokens.faint,
    },
    // The corner's own cell — same box `nameCell` draws below it, so the two columns' right edges align.
    cornerName: {
      width: nameColumnWidthPx,
      height: TIMELINE_ROW_HEIGHT_PX,
      justifyContent: 'center',
      paddingHorizontal: 9.6,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
      borderRightWidth: 1,
      borderRightColor: tokens.line,
    },
    cornerField: {
      fontWeight: '600',
      color: tokens.muted,
    },
    // `.tasks-gantt-cell` (gantt.css:316-346). See `nameCell`'s note on why
    // the edge is on the RIGHT. The typography this box does not state —
    // `font-size: .74rem`, `line-height: 1.2`, `color: var(--muted)`,
    // `white-space: nowrap` — is `app.css:24810-24831`'s, because a cell's
    // CONTENTS are the host's own DOM (`renderCell`) and inherit from this
    // box on the web and from nothing at all on a native target.
    fieldCell: {
      height: TIMELINE_ROW_HEIGHT_PX,
      paddingHorizontal: 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRightWidth: 1,
      borderRightColor: tokens.line,
      overflow: 'hidden',
    },
    // The header row is the ONE row Blade underlines — `.tasks-gantt-corner`
    // (gantt.css:118). `cornerName` states the same edge for the name column.
    fieldCellCorner: {
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
    },
    // `.tasks-gantt-name` (gantt.css:62-77,90-97).
    //
    // ⚠️ A RIGHT EDGE AND NO BOTTOM ONE, WHICH IS THE OPPOSITE OF WHAT THIS
    // FILE FIRST DREW. Blade rules the frozen grid into COLUMNS, never into
    // rows: `.tasks-gantt-name` and `.tasks-gantt-cell` each carry
    // `border-right` and neither carries a `border-bottom` (measured on the
    // running page, both 0). Only the header row is underlined, by
    // `.tasks-gantt-corner` (`gantt.css:118`). A bottom border here drew
    // horizontal rules across the frozen columns that stopped dead at the
    // chart, which has none.
    nameCell: {
      width: nameColumnWidthPx,
      height: TIMELINE_ROW_HEIGHT_PX,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 9.6,
      borderRightWidth: 1,
      borderRightColor: tokens.line,
    },
    nameTitle: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 15,
      color: tokens.ink,
    },
    nameTitleChild: {
      color: tokens.muted,
      marginLeft: 25.6,
    },
    // ⚠️ OPACITY-ON-HOVER NOT REPRODUCED — DISCLOSED, NOT SILENT, the same
    // gap `MineCalendarChip.tsx`'s own `rowMenuButton` docblock discloses for
    // the identical reason. Blade hides this at rest on a fine pointer only
    // (`.tasks-gantt-name > .tasks-rowmenu`, gantt.css:97-110, `@media
    // (hover: hover) and (pointer: fine)`, opacity 0 → 1 on `.tasks-gantt-
    // name:hover` or the button's own `:focus-visible`) and — gantt.css's own
    // comment — "hides at rest here" only; "down there [a coarse pointer] the
    // button stays," because no `(hover: none), (pointer: coarse)` override
    // exists to hide it, so the unconditional `.tasks-rowmenu` base
    // (app.css:12651-12667) is what a touch reader sees: resting at `opacity:
    // .45`, not fully hidden. This file takes no `pointerIsCoarse` prop
    // (unlike `MineBoardColumn.tsx`/`MineListRow.tsx`, which do) and tracks
    // no hover on `nameCell` as an ancestor either, so there is no signal
    // here to gate a fine-pointer-only hide on — doing it unconditionally
    // would strand a touch reader with no way to reach the menu at all, the
    // regression the board/list `pointerIsCoarse` plumbing exists to avoid.
    // Flagged for whoever adds that prop. Only the self-hover background
    // below is restored; the button is left fully opaque at rest on every
    // pointer, brighter than Blade's own `.45` — the same shortfall, stated
    // accurately here rather than the way `MineCalendarChip.tsx` first did.
    rowMenuButton: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 4,
    },
    // `.tasks-rowmenu:hover` (app.css:12681-12685) — background only, the
    // same call as `MineListRow.tsx`'s own `toolButtonHot` for the identical
    // shared class.
    rowMenuButtonHover: {
      backgroundColor: tokens['surface-2'],
    },
    rowMenuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 14,
      color: tokens.faint,
    },
    // `.tasks-gantt-head` (gantt.css:118-133).
    headerCell: {
      width: props.columnWidthPx,
      height: HEADER_HEIGHT_PX,
      alignItems: 'center',
      justifyContent: 'center',
      borderLeftWidth: 1,
      borderLeftColor: tokens.line,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
    },
    headerCellWeekend: {
      backgroundColor: tokens['surface-2'],
    },
    headerDow: {
      fontFamily: tokens['font-sans'],
      fontSize: 8.5,
      lineHeight: 11,
      color: tokens.faint,
      textTransform: 'uppercase',
    },
    headerDay: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 14,
      fontWeight: '800',
      color: tokens.muted,
    },
    // `.tasks-gantt-today` (gantt.css:271-282).
    today: {
      position: 'absolute',
      borderLeftWidth: 2,
      borderLeftColor: tokens.accent,
      opacity: 0.55,
    },
    // `.tasks-gantt-section` (gantt.css:161-172) — the band is a plain row here (never sticky; see this file's own top docblock), drawn on BOTH sides so the colour still reads as one continuous strip across the whole visual width.
    sectionBand: {
      height: TIMELINE_ROW_HEIGHT_PX,
      backgroundColor: tokens['surface-2'],
      justifyContent: 'center',
    },
    sectionHeading: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      fontWeight: '800',
      color: tokens.faint,
      textTransform: 'uppercase',
      // `.08em` of 9.92px — `gantt.css:180`. Missed here for the same reason
      // it was missed on `corner` above: uppercase reads as done without it,
      // and only a side-by-side shows the letters sitting too close.
      letterSpacing: 0.7936,
      paddingHorizontal: 9.6,
    },
    sectionNote: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      color: tokens.faint,
      marginLeft: 6.4,
    },
    barRow: {
      height: TIMELINE_ROW_HEIGHT_PX,
      position: 'relative',
    },
  });

  /** `.tasks-gantt-name` (`timeline.blade.php:510`) — title, the deeper badge, the ⋯. */
  function renderNameCell(row: MineTimelineBarRow): React.ReactElement {
    return (
      <View style={styles.nameCell} dataSet={{ mineTimelineName: '' }} testID={part(`name-${row.bar.taskId}`)}>
        <Text
          style={[styles.nameTitle, row.bar.child && styles.nameTitleChild]}
          dataSet={{ mineTimelineLabel: '' }}
          numberOfLines={1}
          title={row.bar.title}
        >
          {row.bar.title}
        </Text>
        <MineTimelineDeeperBadge
          count={row.subtasksDeeperCount}
          tooltip={row.subtasksDeeperTooltip}
          icon={props.icon}
          testID={part(`name-${row.bar.taskId}-deeper`)}
        />
        <Pressable
          role="button"
          accessibilityLabel={props.vocabulary.rowMenu}
          title={props.vocabulary.rowMenu}
          aria-haspopup="true"
          dataSet={{ rowMenu: '', rowMenuFor: String(row.bar.taskId) }}
          onPress={() => props.onRowMenu(row.bar.taskId)}
          style={(state) => [styles.rowMenuButton, state.hovered && styles.rowMenuButtonHover]}
          testID={part(`name-${row.bar.taskId}-menu`)}
        >
          <Text style={styles.rowMenuGlyph}>{props.icon(GLYPH.rowMenu)}</Text>
        </Pressable>
      </View>
    );
  }

  /** `.tasks-gantt-section > span` (`timeline.blade.php:449-476`) — the heading plus its optional note glyph. Frozen-side only; the scrollable side draws the same band with no text (this file's own top docblock). */
  function renderHeading(row: MineTimelineHeadingRow): React.ReactElement {
    const note = (row.note ?? '').trim();

    return (
      <View style={styles.sectionBand} testID={part(`heading-${row.key}`)}>
        <Text style={styles.sectionHeading} numberOfLines={1}>
          {row.heading}
          {note !== '' && (
            <Text
              style={styles.sectionNote}
              dataSet={{ tip: note }}
              accessibilityLabel={`${props.vocabulary.sectionDescriptionLabel}: ${note}`}
              testID={part(`heading-${row.key}-note`)}
            >
              {props.icon(GLYPH.info)}
            </Text>
          )}
        </Text>
      </View>
    );
  }

  const chart = (
    <View style={styles.root} testID={props.testID}>
      <View style={styles.frozen} dataSet={{ mineTimelineFrozen: '' }} testID={part('frozen')}>
        <View style={styles.rowBand} testID={part('corner')}>
          <View style={styles.cornerName} dataSet={{ mineTimelineName: '' }}>
            <Text style={styles.corner} dataSet={{ mineTimelineLabel: '' }} numberOfLines={1}>
              {props.vocabulary.tasksCorner}
            </Text>
          </View>
          {props.columnPlan.map((column) => (
            <View
              key={column.key}
              style={[styles.fieldCell, styles.fieldCellCorner, { width: fieldColumnWidthPx }]}
              testID={part(`corner-field-${column.key}`)}
            >
              <Text
                style={[styles.corner, styles.cornerField]}
                dataSet={{ mineTimelineLabel: '' }}
                numberOfLines={1}
                title={column.label}
              >
                {column.label}
              </Text>
            </View>
          ))}
        </View>

        {props.rows.map((row) =>
          row.kind === 'heading' ? (
            <React.Fragment key={row.key}>{renderHeading(row)}</React.Fragment>
          ) : (
            <View style={styles.rowBand} key={row.key} testID={part(`row-${row.bar.taskId}`)}>
              {renderNameCell(row)}
              {props.columnPlan.map((column) => (
                <View
                  key={column.key}
                  style={[styles.fieldCell, { width: fieldColumnWidthPx }]}
                  dataSet={{ mineTimelineCell: '' }}
                  testID={part(`cell-${row.bar.taskId}-${column.key}`)}
                >
                  {props.renderCell?.(row, column)}
                </View>
              ))}
            </View>
          )
        )}
      </View>

      <ScrollView horizontal style={styles.scroll} dataSet={{ mineTimelineScroll: '' }} testID={part('scroll')}>
        <View
          style={[styles.scrollInner, { width: totalColumnsWidthPx, height: scrollableHeightPx }]}
          dataSet={{ mineTimelineGrid: '' }}
          testID={part('grid')}
        >
          <View style={styles.rowBand} testID={part('ruler')}>
            {props.headerColumns.map((column, index) => (
              <View
                key={column.key}
                style={[styles.headerCell, column.isWeekend && styles.headerCellWeekend]}
                // ⚠️ THE FIRST CELL ONLY — `mineTimelineFrozenWidth()` reads
                // ONE marker's left edge, and a second one would make
                // `querySelector` answer whichever came first in the tree
                // (the same one, today) rather than by intent.
                dataSet={index === 0 ? { mineTimelineCalendar: '' } : undefined}
                testID={part(`ruler-${column.key}`)}
              >
                {props.unit === 'day' && <Text style={styles.headerDow}>{column.dayOfWeek}</Text>}
                <Text style={styles.headerDay}>{column.label}</Text>
              </View>
            ))}
          </View>

          {props.todayColumn !== null && props.rows.length > 0 && (
            <View
              aria-hidden
              dataSet={{ mineTimelineToday: '' }}
              style={[
                styles.today,
                {
                  left: (props.todayColumn - props.firstCalendarColumn) * props.columnWidthPx,
                  width: props.columnWidthPx,
                  top: HEADER_HEIGHT_PX,
                  height: dataRowsHeightPx,
                },
              ]}
              testID={part('today')}
            />
          )}

          <View testID={part('rows')}>
            {props.rows.map((row) =>
              row.kind === 'heading' ? (
                <View style={styles.sectionBand} key={row.key} aria-hidden testID={part(`band-${row.key}`)} />
              ) : (
                <View style={styles.barRow} key={row.key}>
                  <MineTimelineBar
                    bar={row.bar}
                    columnWidthPx={props.columnWidthPx}
                    firstCalendarColumn={props.firstCalendarColumn}
                    criticalPathOn={props.criticalPathOn}
                    summaryOfSuffix={props.summaryOfSuffix}
                    typeMilestoneLabel={props.typeMilestoneLabel}
                    icon={props.icon}
                    onOpen={() => props.onOpenTask(row.bar.taskId)}
                    testID={part(`bar-${row.bar.taskId}`)}
                  />
                </View>
              )
            )}
          </View>

          <MineTimelineArrows
            arrows={props.arrows}
            criticalLinks={props.criticalLinks}
            criticalPathOn={props.criticalPathOn}
            boxes={boxes}
            width={totalColumnsWidthPx}
            height={scrollableHeightPx}
            testID={part('arrows')}
          />
        </View>
      </ScrollView>
    </View>
  );

  return props.empty != null && props.rows.every((row) => row.kind === 'heading') ? (
    <View>
      {chart}
      {props.empty}
    </View>
  ) : (
    chart
  );
}

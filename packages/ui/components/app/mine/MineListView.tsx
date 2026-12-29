/**
 * `/mine`'s list, assembled — the Tier A twin of everything between the
 * toolbar and the page's end in `list.blade.php`: the column headings
 * (`:611-719`), one run of rows per group (`:789-1085`), the "Assigned to
 * me" group (`:1086-1141`), the truncation note and the empty state
 * (`:1150-1151`). `ListHost.tsx` is the container that turns the wire's own
 * `listGroups` into this file's `groups` prop and resolves each entry's
 * `ids` against `tasks`/`assignedGroup.tasks`; this file owns none of that
 * resolution and reads no wire shape directly.
 *
 * ⚠️ NO `<table>` — TIER A HAS NO HTML ELEMENTS. Every row is its own flex
 * container (`mine-stage1-react-notes.md`'s own "the list's geometry"
 * section), the same discipline `/system`'s `SystemTable` and
 * `settings/Matrix.tsx` already keep: a `ScrollView horizontal` around a
 * content box with a stated `minWidth`, columns sized by `flexGrow` rather
 * than by their own content — a column sized by its content drifts row by
 * row, which is how `/system/users` came to print an address under the
 * "Created" heading.
 *
 * The list fills the available pane width, as requested 2026-09-12. The
 * horizontal content container has a definite width so intrinsic heading
 * sizes cannot choose the table's width. Its minimum preserves room for
 * the existing columns when the pane is narrow; column weights stay shared
 * between headings and rows. This also follows split-panel resizing.
 *
 * ⚠️ THE PHONE IS NOT A SEPARATE LAYOUT. `mine-stage1-react-notes.md` is
 * explicit that nothing hides a column at any width and the table simply
 * scrolls sideways past 800px (`app.css:7326`'s own min-width formula) — so
 * this file carries no `useWindowDimensions()`/`useBreakpoint()` stacking
 * branch the way `TaskRow.tsx` does for `/search`. Reproducing a responsive
 * one-column layout here would be a redesign, not a port.
 *
 * ⚠️ `columns[0]` IS THE LOCKED NAME COLUMN — REVISED, this file used to
 * believe the name column was never part of `columns` at all and drew its
 * own heading by hand, ON TOP OF mapping every entry of `columns` (which
 * already included it) through `MineColumnHead` — the name heading twice,
 * verified on a live payload. `MineScreen::columns()` returns
 * `[$name, ...$plan]`; `$name`'s own `label` is `__('app.tasks')`, already
 * translated, so there is nothing left for this file to hard-code or to ask
 * `t()` for. The header row below simply maps the WHOLE array, name column
 * included; `MineColumnHead` already draws every entry identically (the word
 * and the width, nothing that opens) and already skips a `hidden` one, so no
 * caller needs to special-case index 0 there either. Only the RUN OF CELLS
 * past the name — the columns each row's `MineListCells` switches on — must
 * exclude it, since the name column's own cell is `MineListRow`'s hand-drawn
 * `.tasks-cell-main` (grip, twisty, checkbox, title, badges), never a plain
 * label cell; `columns.slice(1)` is how each row is handed the rest.
 *
 * ⚠️ THE LIST IS WINDOWED, AND THIS FILE DECIDES NOTHING ABOUT IT. `range`
 * says which slice of the flattened item list to mount and how much blank
 * space stands in for the rest; `MineListWindow.ts` is the arithmetic and
 * `resources/js/web/app/mine/WindowedMineList.tsx` is what watches
 * `.tasks-pane` and supplies it. With no `range` this file draws every row it
 * is given, exactly as it always did — see that prop's own docblock for why
 * that is the fallback rather than an oversight.
 *
 * ⚠️ THE COLUMN HEADINGS ARE NOT AN ITEM AND ARE NEVER UNMOUNTED. Every row
 * on this page sizes its cells from `MineColumnHead`'s own constants, so the
 * heading row is not what holds the columns in line — but it is the one row
 * that must stay legible at every scroll position for the table to be readable
 * at all, and it is a single row. Only section heads and task rows scroll out.
 */

import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useBreakpoint } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { MineColumnHead, MINE_FIELD_COLUMN_WIDTH, MINE_TABLE_BASE_WIDTH, mineColumnGrowthFactor, type MineColumn, type MineColumnHeadMenu } from './MineColumnHead';
import { MineSectionHead, type MineSectionHeadProps, type MineSectionHeadShape } from './MineSectionHead';
import { MineListRow, type MineListRowTask, type MineRowVocabulary } from '../../../../../resources/js/ui/app/mine/MineListRow';
import {
  mineListStarts,
  MINE_LIST_FLOW_TESTID,
  MINE_LIST_ITEM_TESTID,
  type MineListWindow,
} from './MineListWindow';

export interface MineListGroupShape {
  /** React key AND `list-sections.js`'s own `data-section-id` equivalent — unused for anything but identity here. */
  key: string;
  section: MineSectionHeadShape;
  /** This bucket's own top-level rows — never counts a row's folded children. */
  rows: MineListRowTask[];
  /**
   * The group's real size, or `null` where the response cannot know it —
   * `MineListGroup.total`'s own rule (`MineWire::wholeSetInHand()`), carried
   * through unchanged rather than re-derived from `rows.length`. See
   * `MineSectionHead`'s own docblock: printing `rows.length` here on a paged
   * response is the exact "a section's own count lies" failure
   * `MineArea`'s class docblock names — a heading must draw the real number
   * or nothing, never a page's worth standing in for the whole.
   */
  total: number | null;
  /**
   * Whether this bucket draws the `+ Add task` row under its last one —
   * `list.blade.php:1071`'s `@if ($canEdit && $isSectionHeading)`, and the
   * same flag `MineListWindow.ts` flattens on (this shape structurally
   * satisfies `MineListWindowGroup`, so the two never disagree).
   *
   * ⚠️ ONLY UNDER A SECTION, and that view says why in its own words:
   * *"add a task to Overdue" would have to invent a deadline to make the
   * heading true, and "add a task to Marta" would have to assign it to
   * somebody the reader never named*.
   */
  hasAdd?: boolean;
}

export interface MineListViewProps {
  columns: MineColumn[];
  /** The reader's own board's field COUNT (not the visible column count) — `app.css:7326`'s own `--tasks-field-count` term. */
  fieldCount: number;
  /**
   * The root font-size ratio the "text size" appearance setting put in
   * force — `useRootTextScale()`'s own docblock, `agendaCalc.ts`'s
   * `textScale` precedent. Tier A has no DOM to read this itself.
   *
   * ⚠️ FIX ROUND 2 — THE TABLE NEVER WIDENS. It stays at exactly the pane's
   * own width (`content.width` below is a bare `'100%'`, whatever `scale`
   * is) — a first attempt scaled that fill percentage too, which put a
   * horizontal scrollbar on a wide pane for no reason but text size, and
   * was refused for it. Growing the WORDS (`rem`-scaled `fontSize`,
   * `packages/ui/primitives.tsx`'s own `remify()`) without growing their
   * COLUMN's share of that same fixed width is how "PRIORITY"/"TASK
   * VISIBILITY" started truncating at "larger" — so the fix is a bigger
   * SHARE, not a bigger table: passed to `MineColumnHead` and to every row
   * (`MineListRow`/`MineComposerRow`, off `ListHost.tsx`), it scales every
   * column's `flexGrow` weight but the locked name column's
   * (`mineColumnWeight()`'s own docblock), which grows the metadata
   * columns' width at the name column's expense — the name column is the
   * one column with no `app.css` cap and the one field on this whole grid
   * that is EXPECTED to ellipsize. Only `minWidth` (below) scales the
   * table itself, and only as a FLOOR: exactly today's narrow-pane
   * scrolling, at a proportionally bigger threshold.
   *
   * Absent (`undefined`) is `1` — the identity, what every fixture
   * predating "text size" already gets.
   */
  textScale?: number;
  groups: MineListGroupShape[];
  vocabulary: MineRowVocabulary;
  /** `js.section_description`'s own word — see `MineSectionHead.tsx`. */
  descriptionLabel: string;
  /**
   * `app.done_section`'s tooltip on a section head's done-column flag —
   * `list.blade.php:909`'s `uk-tooltip`. See `ListHost.tsx`'s own docblock:
   * `done_section` is not in the `js` group today, so this reads as the bare
   * key until that is fixed server-side — reported, not invented around.
   */
  doneSectionTooltip: string;
  /** `MineScreen`'s own finished sentence — `app.no_tasks` server-side. */
  emptyText: string;
  /**
   * `MineScreen::truncatedNote()`'s own finished sentence, or `null` when it
   * decided none was owed — REVISED. This prop used to be drawn only when a
   * sibling `truncated` boolean (`hasMore && cursor === null`) also held,
   * which is a narrower question than the one `truncatedNote()` already
   * answered from `hasMore` alone; on any SQL-orderable order past 258 rows,
   * page 1 ships `hasMore: true, cursor: non-null, truncated: false` and the
   * note silently never drew. The server already decided when a reader is
   * owed this sentence — draw it exactly when it sent one, never re-gated
   * here on a narrower fact it did not use itself.
   */
  truncatedNote: string | null;
  /**
   * The reader's "Pinned" band — a finished `PinnedBand`, drawn above the
   * groups. The host has already left its ids out of `groups`, so a band
   * alone is not an empty list.
   */
  pinnedBand?: React.ReactNode;
  /** An `EmptyState` (or `null`: nothing) in place of the `emptyText` paragraph; absent keeps the paragraph. */
  empty?: React.ReactNode;
  /**
   * That column's own heading menu — sort, move, hide — or `undefined` where
   * the reader may not arrange (`MineColumnHead` then draws exactly the
   * stage-1 heading, byte for byte).
   */
  columnMenu?: (column: MineColumn) => MineColumnHeadMenu | undefined;
  /** The `+` panel that brings a hidden column back, built by the host. */
  columnAddPanel?: React.ReactNode;
  /**
   * Everything a heading needs that only the host can supply — the fold, the
   * rename, the ⋯ menu and its acts. Spread onto `MineSectionHead`, whose new
   * fields are all optional, so a caller that supplies none draws exactly the
   * stage-1 heading.
   */
  sectionProps?: (group: MineListGroupShape) => Partial<MineSectionHeadProps>;
  /**
   * Wrap one section heading before it is drawn — the seam section DRAGGING
   * needs, and the only thing on this view that reaches for a DOM node.
   *
   * ⚠️ A HOST'S JOB BECAUSE A GRIP IS. `MineSectionHead` draws the grip
   * (`canDrag`), but arming it means holding a real element and listening to a
   * pointer, which is Tier B's alone — `resources/js/web/app/mine/
   * MineSectionDrag.tsx` is the web's answer, a native host would supply its
   * own gesture recogniser, and a host that supplies nothing leaves the
   * heading exactly as it was. Same shape as `renderSourceLink`.
   */
  renderSectionHead?: (group: MineListGroupShape, head: React.ReactNode) => React.ReactNode;
  /**
   * The `+ Add task` row and, above it while somebody is typing, the draft
   * row — drawn only for a group whose own `hasAdd` is true.
   *
   * ⚠️ ONE WINDOW ITEM, WHATEVER IS OPEN. `task-create.js` inserts its draft
   * BEFORE the add row and hides that row's button
   * (`insertBefore(row, addRow)` + `button.hidden = true`), so the pair is one
   * slot in the flattened list and a reader typing does not change what the
   * window is measuring. The host returns both; this view places them.
   */
  renderAddRow?: (group: MineListGroupShape) => React.ReactNode;
  icon: (glyph: string) => React.ReactNode;
  /**
   * A row's own source link — `MineListRowProps.renderSourceLink`, threaded
   * through untouched exactly as `icon` is. Optional: absent draws no glyph,
   * which is what every fixture that predates the paste path gets.
   */
  renderSourceLink?: (url: string) => React.ReactNode;
  /**
   * Which slice of the flattened item list to mount, and the blank space that
   * stands in for the rest — `MineListWindow.ts` computes it, and
   * `resources/js/web/app/mine/WindowedMineList.tsx` is what supplies it from
   * the pane's own scroll position.
   *
   * ⚠️ ABSENT MEANS "DRAW EVERY ROW", AND THAT IS THE HONEST FALLBACK RATHER
   * THAN AN OVERSIGHT. The host leaves it undefined whenever it cannot answer
   * the question it would need to answer to window correctly — before its
   * first measurement, under SSR, in jsdom, and on any page where the list is
   * not inside a scroll container at all. A list that mounts more rows than it
   * needed is slow; a list that mounts the wrong ones is wrong, and every one
   * of those cases is a case where the host does not yet know which ones are
   * right.
   */
  range?: MineListWindow;
  /**
   * Whether this reader points with a finger — handed straight down to every
   * row, and to `MineSectionHead` through `sectionProps`.
   *
   * ⚠️ A ROW'S GRIP AND ITS TOOL CLUSTER ARE HOVER-REVEALED, AND A FINGER
   * CANNOT HOVER. `app.css:11429` and `:8207-8211` draw both permanently under
   * `@media (hover: none), (pointer: coarse)`; Tier A cannot ask a media
   * query, so the answer arrives as a prop. Absent means "assume a mouse",
   * which is what every fixture written before this got.
   */
  pointerIsCoarse?: boolean;
  testID?: string;
}

export function MineListView(props: MineListViewProps): React.ReactElement {
  const tokens = useTokens();
  const breakpoint = useBreakpoint();
  const isCompact = breakpoint === 'compact';
  const effectiveColumns = isCompact
    ? props.columns
        .filter((col) => col.key === 'title' || col.key === 'due')
        .map((col) => ({ ...col, hidden: false }))
    : props.columns;
  const columnAddPanel = isCompact ? null : props.columnAddPanel;
  const totalRows = props.groups.reduce((sum, group) => sum + group.rows.length, 0);
  const isEmpty = totalRows === 0;
  const textScale = props.textScale ?? 1;
  const minWidth = isCompact ? 0 : (MINE_TABLE_BASE_WIDTH + props.fieldCount * MINE_FIELD_COLUMN_WIDTH) * textScale;
  // `mineColumnWeight()`'s own `scale` argument — NOT `textScale` itself, see
  // `mineColumnGrowthFactor()`'s docblock. Computed from the columns this
  // render actually shows (hidden ones excluded, exactly what
  // `MineColumnHead` itself already skips), so a board with fewer visible
  // metadata columns gets the multiplier THAT pool actually needs.
  const columnScale = mineColumnGrowthFactor(
    effectiveColumns.filter((column) => column.key !== 'title' && !column.hidden).map((column) => column.key),
    textScale
  );
  // `columns[0]` is always the locked name column (`MineColumn`'s own
  // docblock) — `MineListRow` draws its cell by hand, so only the columns
  // past it are handed down for `MineListCells`' own switch.
  const cellColumns = effectiveColumns.slice(1);

  /**
   * `app.css:7513-7538`'s own `.tasks-list-section:hover, …:focus-within`
   * rule for the section head's count pill — "HOVER ON THE SECTION, not on
   * the head", its own comment says, because the pointer is on the ROWS for
   * as long as the reader is reading them. One group's key at a time, tracked
   * here rather than inside `MineSectionHead` itself: the hover boundary this
   * rule names is the whole `group` box below (heading and every row under
   * it), never the heading strip alone.
   *
   * ⚠️ `:focus-within` AND THE PERMANENT-ON-TOUCH `@media (hover: none)`
   * BRANCH ARE NOT REPRODUCED. Neither has a route through `ViewProps` today
   * (`onPointerEnter`/`onPointerLeave` is "the only way a non-pressable box
   * here can answer a hover" — `packages/ui/primitives.tsx`'s own words for
   * why this is not a `Pressable`) without a second prop threaded in from
   * Tier B the way `CommentThread.tsx`'s `pointerIsCoarse` is — a real gap on
   * a touch device, disclosed rather than silently left half-built.
   */
  const [hoveredGroup, setHoveredGroup] = useState<string | null>(null);
  /**
   * Which heading has its ⋯ menu open, if any — see the group box below for
   * why the answer belongs to this component and not to the heading.
   */
  const [openMenuGroup, setOpenMenuGroup] = useState<string | null>(null);
  /** Which row has an open inline picker, so its wrapper is raised above siblings. */
  const [raisedRow, setRaisedRow] = useState<{ groupId: string; rowId: number } | null>(null);

  /**
   * `starts[g]` is group `g`'s section head in the flattened item list; its
   * row `j` is `starts[g] + 1 + j`. Computed only when there is a window to
   * compare those indices against — with none, every row draws and nothing
   * below needs an index at all.
   */
  const range = props.range;
  const starts = range === undefined ? null : mineListStarts(props.groups);

  // ⚠️ THE GRID'S OWN ROW NUMBERING, AND IT IS NOT THE WINDOW'S. `starts`
  // above is `null` on an unwindowed render because nothing needs it there;
  // these indices are needed either way, so they are computed either way.
  // A row's flattened item index is `groupStart + 1 + j` — the same
  // arithmetic the window slices with — and `aria-rowindex` is 1-based and
  // counts the heading row, so it is that plus two.
  const rowStarts = mineListStarts(props.groups);

  /**
   * How many rows this grid holds in total, heading rows included.
   *
   * ⚠️ `-1` WHERE THE WIRE SAYS `null`, WHICH IS THE ARIA CONVENTION FOR
   * "TOTAL UNKNOWN" — and the wire says `null` for a very deliberate reason:
   * `MineListGroup.total` is an integer only where `MineWire::wholeSetInHand()`
   * says the whole matching set was in hand, and `null` on a windowed
   * response, "where a `GROUP BY` over everything matching is a query nobody
   * ran". Summing the loaded rows instead would tell a screen reader a number
   * this page does not know — the same quiet lie `total: null` exists to
   * prevent. Decided with the user, 2026-09-09.
   */
  const ariaRowCount = React.useMemo(() => {
    let count = 1;

    for (const group of props.groups) {
      if (group.total === null) return -1;

      count += 1 + group.total;
    }

    return count;
  }, [props.groups]);

  const lastRow = React.useMemo(() => {
    for (let g = props.groups.length - 1; g >= 0; g--) {
      if (props.groups[g].rows.length > 0) {
        return { groupIndex: g, rowIndex: props.groups[g].rows.length - 1 };
      }
    }

    return { groupIndex: -1, rowIndex: -1 };
  }, [props.groups]);

  const styles = StyleSheet.create({
    root: {
      gap: 12,
    },
    truncatedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    truncatedGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.faint,
    },
    truncatedText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    empty: {
      paddingVertical: 24,
      alignItems: 'center',
    },
    emptyText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.5,
      color: tokens.muted,
    },
    scroll: {
      flexGrow: 0,
    },
    // A definite width makes the available pane space the source of the
    // column widths. A percentage minimum alone leaves intrinsic flex sizing
    // in charge. The floor keeps narrow panes horizontally scrollable.
    content: {
      // ⚠️ ALWAYS A BARE `'100%'` — FIX ROUND 2. A first attempt at this fix
      // scaled the fill percentage too (`${100 * textScale}%`), which forced
      // a horizontal scrollbar onto a wide pane for no reason but "text
      // size: larger" being on — measured, and refused: a wide screen must
      // never gain a sideways scroll just because the words grew. Only the
      // FLOOR scales (`minWidth` below) — a narrow pane already forces this
      // same scroll today, unscaled, and a bigger floor only means it forces
      // it a little sooner. Every column keeping pace with the bigger words
      // inside a table that stays exactly the pane's own width is
      // `mineColumnWeight()`'s job now — see its own docblock.
      width: '100%',
      minWidth,
    },
    table: {
      flexGrow: 1,
      flexBasis: 0,
      minWidth: 0,
      paddingBottom: 24,
    },
    headRow: {
      // ⚠️ ABOVE EVERY ROW WRAPPER, AND THAT IS A STACKING FIX, NOT A LOOK.
      // The heading row and the row-groups are siblings, and each row wrapper
      // now carries its own descending `zIndex` so an open picker paints over
      // the rows beneath it. That leaves the HEADINGS underneath those same
      // wrappers, so a column's own sort/move menu — and the `+` panel beside
      // it — would open behind the first rows of the list. A group can hold at
      // most `rows.length` wrappers, so a number above any of them settles it
      // for good rather than for the current page size.
      zIndex: 10000,
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: 1,
      borderColor: tokens['line-strong'],
      paddingVertical: 8,
    },
    group: {
      marginBottom: 14,
    },
  });

  return (
    // ⚠️ `mineListScope` — ADDED ROUND 3, OFFLINE'S OWN GAP. This root drew
    // no id, no class and no `data-*` hook at all until now, and it is
    // exactly what `offline-view.js`'s SURFACES needs to govern the list the
    // way `#tasks-board` already governs the board: without it, a press on
    // this screen matched none of SURFACES' selectors and `shouldSwallow()`
    // swallowed nothing, offline, on the whole list — silently, since a
    // selector matching zero elements throws no error. `dataSet` is the one
    // way a Tier A view may wear a `data-*` attribute (`packages/ui/
    // primitives.tsx`'s own rule); it reaches the DOM as `data-mine-list-scope`.
    <View style={styles.root} testID={props.testID ?? 'mine-list'} dataSet={{ mineListScope: '' }}>
      {/* ⚠️ NEVER GATED ON `isEmpty` — REVISED. This used to replace the
          whole block below with just the empty sentence; `list.blade.php`
          draws the truncation note (its own condition, `truncatedNote !==
          null`, already decided server-side), the column headings, one
          `.tasks-list-section.is-empty` per group AND the sentence, all
          together — `MineWire::listGroupsBySection()` deliberately keeps
          empty sections rather than a caller discarding them. See finding 9
          / `mine-stage1-fixes.md`. */}
      {props.truncatedNote !== null && (
        <View style={styles.truncatedRow} testID="mine-list-truncated">
          <Text style={styles.truncatedGlyph}>{props.icon('fas fa-circle-info')}</Text>
          <Text style={styles.truncatedText}>{props.truncatedNote}</Text>
        </View>
      )}

      {props.pinnedBand}

      <ScrollView horizontal style={styles.scroll} contentContainerStyle={styles.content} testID="mine-list-scroll">
        {/* ⚠️ A GRID, NOT A PILE OF BOXES. Blade's list is a real `<table>`
            with a `<thead>` and `<th>`s; Tier A has no HTML elements, so the
            roles have to be said out loud or a screen reader is handed
            anonymous `<div>`s — which is what this was from stage 1 until
            2026-09-10, with a single orphan `role="row"` on the headings and
            nothing at all on the rows. Windowing sharpened it (only the
            mounted rows exist to assistive tech at all) but did not cause it.
            `aria-rowcount` and each row's `aria-rowindex` are what make a
            windowed grid honest: they say how many rows there are and where
            the mounted ones sit inside that. Settled with the user. */}
        <View style={styles.table} role="grid" aria-rowcount={ariaRowCount}
          dataSet={columnAddPanel == null ? undefined : { mineColumnAddGutter: '' }}>
          {/* `list.blade.php:611-719`'s column headings, drawn once — the
              WHOLE `columns` array, name column (index 0) included: see
              this file's own docblock on why nothing here special-cases
              it any more. */}
          <View style={styles.headRow} role="row" aria-rowindex={1} testID="mine-list-headings">
            {effectiveColumns.map((column) => (
              <MineColumnHead
                key={column.key}
                column={column}
                menu={props.columnMenu?.(column)}
                textScale={columnScale}
                testID={`mine-list-head-${column.key}`}
              />
            ))}
            {columnAddPanel}
          </View>

          {/* ⚠️ ZERO HEIGHT, AND IT IS THE ORIGIN OF EVERY NUMBER THE HOST
              WORKS IN. `MineListWindow.ts`'s offsets are measured from the top
              of the first group box; the host reads this marker's rectangle to
              find where that is, which is what lets everything ABOVE the groups
              — the truncation note, the column headings, the notices and the
              toolbar outside this component entirely — change height without a
              single number in the window arithmetic having to know. */}
          <View testID={MINE_LIST_FLOW_TESTID} />

          {props.groups.map((group, groupIndex) => {
            const start = starts === null ? -1 : starts[groupIndex];
            const drawn = (index: number): boolean =>
              range === undefined || (index >= range.firstIndex && index <= range.lastIndex);
            const leading = range === undefined ? 0 : (range.leading[groupIndex] ?? 0);
            const trailing = range === undefined ? 0 : (range.trailing[groupIndex] ?? 0);
            // ⚠️ SLICED, NOT FILTERED, AND THAT IS THE POINT OF THE EXERCISE.
            // Row `j` of this group is item `start + 1 + j`, so the window's
            // two indices turn straight into a pair of bounds. Mapping all
            // 5,000 rows and returning `null` for the ones outside would mount
            // the right rows and still hand React a 5,000-element children
            // array to allocate and reconcile on every scroll frame — which is
            // most of the cost windowing exists to remove.
            const from = range === undefined ? 0 : Math.max(0, range.firstIndex - start - 1);
            const to =
              range === undefined
                ? group.rows.length
                : Math.max(from, Math.min(group.rows.length, range.lastIndex - start));

            return (
              <View
                key={group.key}
                // ⚠️ THE GROUP CARRIES ITS HEADING'S MENU, NOT THE MENU ITSELF.
                // Every react-native-web `View` is `position: relative;
                // z-index: 0`, so this box is its own stacking context and the
                // ⋯ panel's own `zIndex` is scoped INSIDE it — the group below
                // paints over it regardless, exactly as a row's picker was
                // painted over before the rows started counting down
                // (`MineListRow.tsx`'s `rowRaised`). 9999 clears every row
                // wrapper in here and stays under the column heading row's
                // 10000, which must keep winning while the page scrolls.
                // ⚠️ AND ONLY WHILE ITS HEADING IS ACTUALLY DRAWN. The list is
                // windowed: a heading scrolled out of the band unmounts without
                // reporting its menu closed, which used to leave that group box
                // raised for the rest of the session — painting over every group
                // after it. `drawn(start)` is the same question the heading
                // itself is gated on, so the two can never disagree. Found by
                // review, 2026-09-10.
                style={[
                  styles.group,
                  (openMenuGroup === group.key || raisedRow?.groupId === group.key) && drawn(start) && { zIndex: 9999 },
                ]}
                role="rowgroup"
                testID={`mine-list-group-${group.key}`}
                onPointerEnter={() => setHoveredGroup(group.key)}
                onPointerLeave={() => setHoveredGroup((was) => (was === group.key ? null : was))}
              >
                {/* The blank standing in for this group's own items above
                    the visible band. Drawn only when it has a height, so an
                    unwindowed list keeps exactly the markup it always had. */}
                {leading > 0 && <View style={{ height: leading }} testID={`mine-list-lead-${group.key}`} />}

                {drawn(start) && (
                  <View
                    role="row"
                    aria-rowindex={rowStarts[groupIndex] + 2}
                    // And above this group's own rows — see the box above. This
                    // one is already inside `drawn(start)`.
                    style={openMenuGroup === group.key ? { zIndex: 9999 } : undefined}
                    testID={`${MINE_LIST_ITEM_TESTID}section:${group.key}`}
                  >
                    {/* ⚠️ THE HEADING IS THE DRAG HANDLE, AND A HANDLE NEEDS A
                        NODE THIS TIER CANNOT NAME. `list-sections.js:2272-2317`
                        makes the whole heading strip the grip a mouse drags a
                        section by, which means something has to hold a real
                        element reference and arm a pointer engine on it —
                        neither of which Tier A may do. `renderSectionHead` is
                        the same injection `renderSourceLink` already is: the
                        host wraps what it is given and returns it, and a host
                        that supplies nothing gets the heading unwrapped and
                        undraggable. */}
                    {(props.renderSectionHead ?? ((_group, head) => head))(
                      group,
                      <MineSectionHead
                        {...(props.sectionProps?.(group) ?? {})}
                        // ⚠️ AFTER THE SPREAD, AND IT COMPOSES RATHER THAN
                        // REPLACES. The host may want to hear this too; the
                        // raising is the VIEW's business because only the view
                        // knows what this heading is drawn inside.
                        onMenuOpenChange={(open: boolean) => {
                          props.sectionProps?.(group).onMenuOpenChange?.(open);
                          setOpenMenuGroup((was) => (open ? group.key : was === group.key ? null : was));
                        }}
                        section={group.section}
                        count={group.total}
                        revealCount={hoveredGroup === group.key}
                        descriptionLabel={props.descriptionLabel}
                        doneSectionTooltip={props.doneSectionTooltip}
                        icon={props.icon}
                        testID={`mine-list-group-head-${group.key}`}
                      />
                    )}
                  </View>
                )}

                {group.rows.slice(from, to).map((row, drawn) => {
                  const rowIndex = from + drawn;
                  const isRowRaised = raisedRow?.rowId === row.id;

                  return (
                    /* ⚠️ THE WRAPPER IS THE THING THE HOST MEASURES, and it is
                       drawn windowed or not — a bare `View` with no style is a
                       full-width block in a column flex box, so it costs the
                       layout nothing, and measuring on the unwindowed first
                       render is what fills the height table with REAL heights
                       before the first windowed frame is ever computed.
                       `MineListRow` cannot carry the mark itself: its props
                       API is another batch's and does not change here. */
                    /* ⚠️ AND IT CARRIES THE ROW'S STACKING ORDER, DESCENDING.
                       Every react-native-web `View` is `position: relative;
                       z-index: 0`, so each of these wrappers is its own
                       stacking context and a picker's panel — `zIndex: 25` on
                       itself, inside a row raised to 30 — is still scoped in
                       here and paints UNDER every later wrapper. Found in a
                       browser: `elementFromPoint` at an open priority panel's
                       centre returned the row beneath it, so the options were
                       unreadable and could not be clicked. Counting down means
                       an earlier row always paints above a later one, which is
                       the direction these panels open. When an inline picker is
                       open, it is raised above all siblings to paint over rows
                       above when opening upward. */
                    /* ⚠️ AND IT IS THE ROW DRAG'S ITEM, WHICH IS WHY THE MARK
                       IS HERE RATHER THAN ON `MineListRow` — the same argument
                       `sectionDrag.ts` makes about the group box. `rowDrag.ts`
                       measures and re-inserts THIS node: it is the row's whole
                       extent (the sub-task rows under an open branch travel
                       with it, because `MineListRow` draws them inside itself),
                       it is a real sibling of every other row in its group, and
                       it is what `resources/js/web/drag/helpers.ts` counts an index among. A mark on the
                       inner `MineListRow` would name a node that is not the
                       engine's item and does not carry the branch. */
                    <View
                      key={row.id}
                      role="row"
                      aria-rowindex={rowStarts[groupIndex] + 1 + rowIndex + 2}
                      // ⚠️ THE MARK IS WHAT MAKES THIS AN ITEM, so a row that
                      // may not be dragged simply does not wear it —
                      // `rowDrag.ts`'s `itemSelector` is `[data-mine-row-for]`
                      // and `list-dnd.js:1636-1641` excludes the same rows by
                      // class (`:not(.tasks-row--promoted)`) for the reason
                      // `list-row.blade.php:102-109` gives: a promoted row's
                      // membership carries `section_id = null`, "so counting
                      // it in a section's slots would number every drop after
                      // it one too high". `sortable === false` also covers a
                      // list ordered by deadline, where nothing may be
                      // reordered at all. Found by review, 2026-09-10.
                      dataSet={row.sortable === false ? undefined : { mineRowFor: String(row.id) }}
                      // ⚠️ THE TAB STOP IS NOT HERE, AND THAT IS A FIX RATHER
                      // THAN AN OMISSION. It was, for one round: `Alt`+↑/↓
                      // needs the row focused and `rowDrag.ts:645` accepts
                      // either node. But `task-drawer.js:14935` resolves a
                      // press with `node.closest(OPENABLE)` — an ANCESTOR walk
                      // — and `data-task-row` is on the row `MineListRow`
                      // draws INSIDE this wrapper, never on the wrapper. So a
                      // reader who tabbed to this box and pressed Enter opened
                      // nothing, and Space scrolled the list. The stop lives on
                      // the row itself now (`MineListRow.tsx`'s own
                      // `tabIndex`), which is where `list-row.blade.php:181`
                      // puts it. Found by review, 2026-09-10.
                      // ⚠️ COUNTED FROM THE GROUP, NOT FROM THE WINDOW SLICE,
                      // AND THAT IS A DRAG FIX. `drawn` is the row's index
                      // within the band currently mounted, so it CHANGES as
                      // the reader scrolls — and react-native-web derives this
                      // element's `className` from its style, so a new
                      // `zIndex` writes a new class list and takes
                      // `is-drop-before` / `is-nest-target` / `is-drag-source`
                      // with it. Edge-scrolling during a drag is exactly the
                      // case that re-windows. `from + drawn` is the row's
                      // place in the whole group, which does not move under a
                      // scroll. Found by review, 2026-09-10.
                      style={{ zIndex: isRowRaised ? 9000 : group.rows.length - rowIndex }}
                      testID={`${MINE_LIST_ITEM_TESTID}row:${group.key}:${row.id}`}
                    >
                      <MineListRow
                        task={row}
                        columns={cellColumns}
                        vocabulary={props.vocabulary}
                        icon={props.icon}
                        renderSourceLink={props.renderSourceLink}
                        pointerIsCoarse={props.pointerIsCoarse}
                        textScale={columnScale}
                        isLastRow={
                          (groupIndex === lastRow.groupIndex && rowIndex === lastRow.rowIndex) ||
                          (rowIndex > 0 && rowIndex === group.rows.length - 1)
                        }
                        onRaisedChange={(raised) => {
                          setRaisedRow((was) => {
                            if (raised) {
                              return was?.rowId === row.id && was.groupId === group.key
                                ? was
                                : { groupId: group.key, rowId: row.id };
                            }
                            return was?.rowId === row.id ? null : was;
                          });
                        }}
                        testID="mine-row"
                      />
                    </View>
                  );
                })}

                {/* ⚠️ ONE ITEM, AT THE INDEX `flattenMineList` PUSHED IT —
                    after this group's last row and before its trailing
                    spacer. The host returns the add row and, above it, the
                    draft row when somebody is typing here; see
                    `renderAddRow`'s own docblock on why that pair is one slot
                    and not two. `drawn()` is asked with the same index the
                    flattening used (`start + 1 + rows.length`), so a group
                    scrolled out of the band takes its add row with it. */}
                {group.hasAdd === true && drawn(start + 1 + group.rows.length) && (
                  <View testID={`${MINE_LIST_ITEM_TESTID}add:${group.key}`}>
                    {props.renderAddRow?.(group)}
                  </View>
                )}

                {trailing > 0 && <View style={{ height: trailing }} testID={`mine-list-trail-${group.key}`} />}
              </View>
            );
          })}
        </View>
      </ScrollView>

      {/* `list.blade.php:1162-1163`'s own `<p class="tasks-list-empty">` —
          an ADDITION past everything above, never a replacement for it. */}
      {isEmpty && props.pinnedBand == null && (props.empty !== undefined ? props.empty : (
        <View style={styles.empty} testID="mine-list-empty">
          <Text style={styles.emptyText}>{props.emptyText}</Text>
        </View>
      ))}
    </View>
  );
}

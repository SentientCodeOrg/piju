/**
 * A data table for the `/system` section: a header row, a hairline between
 * every row, and one honest empty state.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` primitives and reads colours from
 * `useTokens()` — no `<table>`, no class names. See
 * `dev-docs/2026-09-05-pijuapp-react-frontend.md` §13 for the rules this and
 * every file beside it follows, and `TrashRow.tsx` for the worked example.
 *
 * ⚠️ `role="table"` / `"row"` / `"columnheader"` / `"cell"` ARE THE MARKUP,
 * NOT DECORATION. React Native's accessibility roles reach the DOM as plain
 * `role` attributes (see `packages/ui/primitives.tsx`), so a screen-reader and
 * `screen.getByRole(...)` in a test both read this tree as a real table even
 * though not one `<table>`/`<tr>`/`<td>` tag exists anywhere under it —
 * `TierAStaysPortableTest` refuses those tags outright.
 *
 * ⚠️ A STRING CELL IS WRAPPED IN `Text`; ANYTHING ELSE IS RENDERED AS GIVEN.
 * A batch screen that wants a chip, a link or a button in a cell passes the
 * element itself — this component has no idea what a `Chip` or a `Button` is,
 * and must not grow one.
 *
 * ⚠️ THE SCROLLVIEW IS UNCONDITIONAL. The four batches build tables nobody has
 * measured against a phone yet; wrapping every one of them in a horizontal
 * `ScrollView` means a wide table scrolls inside its own box instead of
 * breaking the page's own layout, on every breakpoint, without each batch
 * agent having to remember to ask `useBreakpoint()` first.
 *
 * ⚠️ A COLUMN'S WIDTH NEVER COMES FROM ITS CONTENT, AND THAT IS THE WHOLE
 * REASON THIS FILE HAS A `flex`/`minWidth` VOCABULARY. Every row here is its
 * own flex container — there is no `<table>` and so no shared column model —
 * so a flexible column left at `flexBasis: auto` is sized by the text inside
 * THAT row: the header sized by "LAST SIGN-IN", the first row by a date, the
 * next by "Never". The columns then drift row by row and the address of one
 * account sits under the "Created" heading, which is what /system/users
 * looked like until this was fixed. `flexBasis: 0` plus a per-column `flex`
 * weight makes every row solve the same layout, whatever it holds.
 *
 * ⚠️ `minWidth` IS WHAT MAKES THE SCROLLVIEW EARN ITS KEEP. With a basis of
 * zero and nothing else said, eight columns squeeze into any width at all and
 * an address wraps over four lines rather than scrolling. A column's
 * `minWidth` is the point at which the table stops shrinking and starts
 * scrolling sideways instead — the same floor in the header and in every row,
 * so they stay aligned at any width.
 *
 * ⚠️ `raised` EXISTS BECAUSE EVERY ROW IS ITS OWN STACKING CONTEXT.
 * react-native-web's base `View` style carries `z-index: 0`, so a popup a cell
 * draws — the users list's ⋯ menu — cannot paint over the NEXT row however
 * high its own `zIndex` is: it is trapped in its row's context, and row four
 * plus one paints on top of row four's menu. A row whose cell has something
 * open says `raised` and rises above the rows after it.
 *
 * ⚠️ A COLUMN IS SORTABLE BY HAVING `onPress`, NOT BY HAVING `sort`. A column
 * with `sort` but no `onPress` would draw an indicator nothing responds to,
 * so the header only becomes a `Pressable` — and only then draws the ▲/▼/⇅
 * glyph — when `onPress` is set; `sort` merely says which glyph. Log, Usage
 * and AI spend are the callers this was built for: each has one or two
 * columns a click re-queries by, and the rest stay the plain `Text` header
 * every existing screen already draws.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface SystemColumn {
  label: string;
  align?: 'left' | 'right';
  /** Fixed width, in px. Omit for a column that shares the space by `flex`. */
  width?: number;
  /** How much of the table's width this column takes against the other flexible ones. Default 1. */
  flex?: number;
  /** The narrowest this column may become before the table scrolls sideways instead. */
  minWidth?: number;
  /** Clamp this column's text to one line rather than wrapping it. */
  nowrap?: boolean;
  /** Makes the header a `Pressable` that re-queries by this column. */
  onPress?: () => void;
  /** Which way this column is currently sorted. Only drawn when `onPress` is set. */
  sort?: 'asc' | 'desc' | null;
  testID?: string;
}

export interface SystemRow {
  key: string | number;
  cells: React.ReactNode[];
  /** Paints this row over the ones below it — for a cell holding an open menu. */
  raised?: boolean;
  testID?: string;
}

export interface SystemTableProps {
  columns: SystemColumn[];
  rows: SystemRow[];
  emptyMessage: string;
  accessibilityLabel?: string;
  testID?: string;
}

export function SystemTable(props: SystemTableProps): React.ReactElement {
  const tokens = useTokens();
  // Which sortable column heading the pointer is over, if any — a sibling
  // `Text` cannot read a `Pressable` style callback's own `hovered`, so this
  // is lifted the same way `SettingsTabStrip.tsx` lifts its own tab hover.
  const [hoveredColumn, setHoveredColumn] = useState<number | null>(null);

  const styles = StyleSheet.create({
    scroll: {
      flexGrow: 0,
    },
    // ⚠️ THE `minWidth` HAS TO SIT ON THE SCROLLVIEW'S CONTENT CONTAINER, not
    // on the table below it. react-native-web draws a horizontal ScrollView as
    // an overflowing box with a `flex-direction: row` container inside it, and
    // that container is shrink-to-fit: a `minWidth: '100%'` on the table
    // resolves against the SHRUNK container and is satisfied by any width at
    // all, which is why this table stopped short of the page's right edge —
    // 1049px inside a 1352px box — however much room there was.
    content: {
      minWidth: '100%',
    },
    table: {
      flexGrow: 1,
      minWidth: '100%',
    },
    headerRow: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      paddingBlock: 8,
    },
    row: {
      flexDirection: 'row',
      paddingBlock: 10,
    },
    rowDivider: {
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    rowRaised: {
      zIndex: 20,
    },
    headerCell: {
      paddingInline: 10,
      justifyContent: 'center',
    },
    cell: {
      paddingInline: 10,
      justifyContent: 'center',
    },
    flexible: {
      // ⚠️ A BASIS OF ZERO, NOT `auto` — see the file's own docblock. The
      // grow/shrink weight and the floor are the column's, added below.
      flexBasis: 0,
    },
    fixed: {
      flexGrow: 0,
      flexShrink: 0,
    },
    alignRight: {
      alignItems: 'flex-end',
    },
    headerText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      fontWeight: 700,
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: tokens.muted,
    },
    // ⚠️ HOVER — `.tasks-usage-sort:hover` (app.css:17637): `color: var(--ink)`
    // over the header's own inherited `--muted`.
    headerTextHovered: {
      color: tokens.ink,
    },
    headerTextRight: {
      textAlign: 'right',
    },
    headerPressable: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    // ⚠️ `lineHeight` PINNED TO `fontSize` — this Text's whole content is one
    // of the ▲/▼/⇅ glyphs, and a family swap shifts a lone glyph inside its
    // own line box (`StepList.tsx`'s glyph carries the same note).
    sortIndicator: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 10,
      color: tokens.muted,
    },
    sortIndicatorFaint: {
      color: tokens.faint,
    },
    cellText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    cellTextRight: {
      textAlign: 'right',
    },
    empty: {
      alignItems: 'center',
      paddingBlock: 24,
    },
    emptyText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
  });

  const widthStyle = (column: SystemColumn | undefined) => {
    if (column?.width !== undefined) {
      return { ...styles.fixed, flexBasis: column.width, minWidth: column.width };
    }

    const weight = column?.flex ?? 1;

    return {
      ...styles.flexible,
      flexGrow: weight,
      flexShrink: weight,
      minWidth: column?.minWidth ?? 0,
    };
  };

  return (
    <ScrollView horizontal style={styles.scroll} contentContainerStyle={styles.content}>
      <View role="table" accessibilityLabel={props.accessibilityLabel} testID={props.testID} style={styles.table}>
        <View role="row" style={styles.headerRow}>
          {props.columns.map((column, index) => (
            <View
              key={index}
              role="columnheader"
              style={[styles.headerCell, widthStyle(column), column.align === 'right' && styles.alignRight]}
            >
              {column.onPress === undefined ? (
                <Text
                  style={[styles.headerText, column.align === 'right' && styles.headerTextRight]}
                  numberOfLines={column.nowrap === true ? 1 : undefined}
                >
                  {column.label}
                </Text>
              ) : (
                <Pressable
                  role="button"
                  accessibilityLabel={column.label}
                  testID={column.testID}
                  onPress={column.onPress}
                  onHoverIn={() => setHoveredColumn(index)}
                  onHoverOut={() => setHoveredColumn((was) => (was === index ? null : was))}
                  style={styles.headerPressable}
                >
                  <Text
                    style={[
                      styles.headerText,
                      column.align === 'right' && styles.headerTextRight,
                      hoveredColumn === index && styles.headerTextHovered,
                    ]}
                    numberOfLines={column.nowrap === true ? 1 : undefined}
                  >
                    {column.label}
                  </Text>
                  <Text
                    style={[
                      styles.sortIndicator,
                      (column.sort === undefined || column.sort === null) && styles.sortIndicatorFaint,
                      hoveredColumn === index && styles.headerTextHovered,
                    ]}
                  >
                    {column.sort === 'asc' ? '▲' : column.sort === 'desc' ? '▼' : '⇅'}
                  </Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>

        {props.rows.length === 0 ? (
          <View role="row" style={styles.row}>
            <View role="cell" style={[styles.cell, styles.empty, styles.flexible, { flexGrow: 1 }]}>
              <Text style={styles.emptyText}>{props.emptyMessage}</Text>
            </View>
          </View>
        ) : (
          props.rows.map((row, rowIndex) => (
            <View
              key={row.key}
              role="row"
              testID={row.testID}
              style={[styles.row, rowIndex > 0 && styles.rowDivider, row.raised === true && styles.rowRaised]}
            >
              {row.cells.map((cell, cellIndex) => {
                const column = props.columns[cellIndex];

                return (
                  <View
                    key={cellIndex}
                    role="cell"
                    style={[styles.cell, widthStyle(column), column?.align === 'right' && styles.alignRight]}
                  >
                    {typeof cell === 'string' ? (
                      <Text
                        style={[styles.cellText, column?.align === 'right' && styles.cellTextRight]}
                        numberOfLines={column?.nowrap === true ? 1 : undefined}
                      >
                        {cell}
                      </Text>
                    ) : (
                      cell
                    )}
                  </View>
                );
              })}
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

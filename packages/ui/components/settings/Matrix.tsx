/**
 * The notifications event × channel grid — one `Switch` per (row, column)
 * pair, wrapped in the same `role="table"` vocabulary `SystemTable` draws
 * with, for the same reason: no `<table>`/`<tr>`/`<td>` exists on a native
 * renderer, and `TierAStaysPortableTest` refuses those tags outright.
 *
 * ⚠️ TIER A. See `resources/js/ui/system/SystemTable.tsx` for the pattern
 * this borrows — the unconditional horizontal `ScrollView` in particular:
 * this grid is exactly the kind of table nobody has measured against a
 * phone's width yet.
 *
 * ⚠️ `value` IS READ DEFENSIVELY, `value[row]?.[column] ?? false`. The
 * container sends every key on a save (plan §3.5's note on the notifications
 * matrix — absent means off on the wire), but a row or column added after a
 * person's own row was last written must not read as `undefined` throwing,
 * it must read as unchecked.
 *
 * ⚠️ `labels` IS AN ESCAPE HATCH, NOT THE DEFAULT PATH. Without it, a cell's
 * accessibility label is built here as `"${row.label} — ${column.label}"` —
 * exactly the shape the spec asks for. A caller that wants a fuller sentence
 * ("Email me when a task is due") passes `labels` and overrides it per cell.
 *
 * ⚠️ EVERY CELL CARRIES THE ACCENT, EXACTLY AS `Toggle` DOES — see that
 * file's own docblock for the on/off pair, why it is `tokens` and not a
 * hard-coded blue, and why a disabled cell (`disabled?.(row, column)`, the
 * "Together" column's exemption in `NotificationsView.tsx`) gets none of
 * those three colour props at all, via the same `switchColours()` helper.
 */

import React from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { switchColours } from '@piju/ui/components/settings/Toggle';

export interface MatrixRow {
  key: string;
  label: string;
}

export interface MatrixColumn {
  key: string;
  label: string;
}

export interface MatrixProps {
  rows: MatrixRow[];
  columns: MatrixColumn[];
  value: Record<string, Record<string, boolean>>;
  onToggle: (row: string, column: string, next: boolean) => void;
  disabled?: (row: string, column: string) => boolean;
  /** Overrides the default `"row — column"` accessibility label for one cell. */
  labels?: (row: string, column: string) => string;
  testID?: string;
}

export function Matrix(props: MatrixProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    scroll: {
      flexGrow: 0,
    },
    table: {
      minWidth: '100%',
    },
    headerRow: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      paddingBlockEnd: 8,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingBlock: 10,
    },
    rowDivider: {
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    corner: {
      width: 140,
      flexShrink: 0,
    },
    rowHeaderCell: {
      width: 140,
      flexShrink: 0,
      paddingInlineEnd: 10,
    },
    columnCell: {
      width: 84,
      flexShrink: 0,
      alignItems: 'center',
    },
    headerText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      fontWeight: 700,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      color: tokens.muted,
      textAlign: 'center',
    },
    rowLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
  });

  return (
    <ScrollView horizontal style={styles.scroll} testID={props.testID}>
      <View role="table" accessibilityLabel={props.testID} style={styles.table}>
        <View role="row" style={styles.headerRow}>
          <View style={styles.corner} />
          {props.columns.map((column) => (
            <View key={column.key} role="columnheader" style={styles.columnCell}>
              <Text style={styles.headerText}>{column.label}</Text>
            </View>
          ))}
        </View>

        {props.rows.map((row, index) => (
          <View key={row.key} role="row" style={[styles.row, index > 0 && styles.rowDivider]}>
            <View role="rowheader" style={styles.rowHeaderCell}>
              <Text style={styles.rowLabel}>{row.label}</Text>
            </View>

            {props.columns.map((column) => {
              const checked = props.value[row.key]?.[column.key] ?? false;
              const isDisabled = props.disabled?.(row.key, column.key) ?? false;
              const label = props.labels !== undefined ? props.labels(row.key, column.key) : `${row.label} — ${column.label}`;

              return (
                <View key={column.key} role="cell" style={styles.columnCell}>
                  <Switch
                    value={checked}
                    onValueChange={(next) => props.onToggle(row.key, column.key, next)}
                    disabled={isDisabled}
                    accessibilityLabel={label}
                    testID={props.testID === undefined ? undefined : `${props.testID}-${row.key}-${column.key}`}
                    {...switchColours(tokens, isDisabled)}
                  />
                </View>
              );
            })}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

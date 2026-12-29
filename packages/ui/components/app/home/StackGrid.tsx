/**
 * The day sheet's two-column row: Needs you beside the Today card, and Waiting
 * on others beside New for you. Side by side above one measured width, stacked
 * below it. (The stack grid, its tree and its per-column weights went with card
 * dragging: the sections have a fixed order now.)
 *
 * ⚠️ TIER A.
 */

import React from 'react';
import { StyleSheet, View } from '../../../index';

/** `.tasks-home-grid`'s own `gap: 1.25rem`, in pixels at the CSS default root size. */
export const GRID_GAP = 19.2;

/* ── the two wide work lists, side by side above one threshold ──────────── */

const listsStyles = StyleSheet.create({
  listsStacked: {
    gap: GRID_GAP,
  },
  listsRow: {
    flexDirection: 'row',
    gap: GRID_GAP,
    alignItems: 'flex-start',
  },
  listsCell: {
    flex: 1,
    minWidth: 0,
  },
  // The day sheet's second column: a fixed width, never squeezed.
  listsAside: {
    flexGrow: 0,
    flexShrink: 0,
    minWidth: 0,
  },
});

export interface ListsRowProps {
  /** The measured content width, or `null` before a first measurement lands. */
  width: number | null;
  threshold: number;
  /** The space between the two columns; `GRID_GAP` when absent. */
  gap?: number;
  /** A fixed width for the second child when the row is split; both children share the row otherwise. */
  aside?: number;
  children: React.ReactNode;
  testID?: string;
}

export function ListsRow(props: ListsRowProps): React.ReactElement {
  const unpacked = props.width !== null && props.width >= props.threshold;

  return (
    <View style={[unpacked ? listsStyles.listsRow : listsStyles.listsStacked, props.gap !== undefined && { gap: props.gap }]} testID={props.testID}>
      {React.Children.map(props.children, (child, index) => (
        <View key={index} style={unpacked ? (props.aside !== undefined && index === 1 ? [listsStyles.listsAside, { width: props.aside, flexBasis: props.aside }] : listsStyles.listsCell) : undefined}>
          {child}
        </View>
      ))}
    </View>
  );
}

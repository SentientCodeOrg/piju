/**
 * The Usage page's own stat tile — `.tasks-usage-card` — and the grid that
 * wraps a row of them.
 *
 * ⚠️ TIER A. No `boxShadow`: the Blade card carries `--shadow-sm`, which is a
 * whole CSS `box-shadow` string baked in `resources/js/tokens.ts`, not the
 * four `shadow*` properties React Native actually has — see `@piju/ui`'s
 * `style.ts`, which refuses `boxShadow` outright. The border alone carries the
 * card's edge here, exactly as `TrashRow`'s own row does.
 *
 * ⚠️ `StatGrid`'S "MIN WIDTH" IS FLEX, NOT CSS GRID. The Blade grid is
 * `repeat(auto-fill, minmax(148px, 1fr))`, which has no React Native
 * equivalent (`style.ts` refuses every `grid*` property too); wrapping each
 * child in a `flexGrow: 1, flexBasis: 148` box on a `flexWrap: 'wrap'` row
 * reads the same on screen — cards fill the row evenly and wrap once they no
 * longer fit at 148px.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface StatCardProps {
  label: string;
  value: string;
  testID?: string;
}

export function StatCard(props: StatCardProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    card: {
      flexDirection: 'column',
      gap: 3,
      paddingBlock: 12,
      paddingInline: 13,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 14,
    },
    value: {
      fontFamily: tokens['font-sans'],
      fontSize: 22,
      fontWeight: 700,
      lineHeight: 24,
      color: tokens.ink,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      fontWeight: 600,
      letterSpacing: 0.3,
      color: tokens.muted,
    },
  });

  return (
    <View style={styles.card} testID={props.testID}>
      <Text style={styles.value}>{props.value}</Text>
      <Text style={styles.label}>{props.label}</Text>
    </View>
  );
}

export interface StatGridProps {
  children: React.ReactNode;
}

export function StatGrid(props: StatGridProps): React.ReactElement {
  const styles = StyleSheet.create({
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 11,
    },
    item: {
      flexGrow: 1,
      flexBasis: 148,
      minWidth: 148,
    },
  });

  return (
    <View style={styles.grid}>
      {React.Children.map(props.children, (child, index) => (
        <View key={index} style={styles.item}>
          {child}
        </View>
      ))}
    </View>
  );
}

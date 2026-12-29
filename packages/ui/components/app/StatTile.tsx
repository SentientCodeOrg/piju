/**
 * One count or streak tile — `.tasks-stats-tile` / `.tasks-stats-streak` in
 * the Blade original. The four count tiles (today/week/month/total) and the
 * four streak tiles (days/weeks/closes/week closes) are the same shape:
 * a big value, a label, and two optional trailing bits a caller supplies —
 * a 0–100 `Meter` (a goal tile only) and a `foot` line (either kind). A
 * streak tile additionally passes its own `glyph` and `running`.
 *
 * ⚠️ TIER A. `foot` IS A NODE THE CALLER BUILDS, NOT A STRING, because its
 * shape differs by tile: a goal tile's foot is either "Goal met" beside a
 * check glyph or "of goal · N to go", a streak tile's is just its own "best"
 * sentence. Composing both here would mean this file also carrying
 * `labels.goalMet`/`ofGoal`/`toGo`, which belongs with `StatsView`, the only
 * place that already knows which sentence a tile needs.
 *
 * ⚠️ THE STREAK GLYPH IS AN OPAQUE NODE Tier A CANNOT RECOLOUR BY CLASS —
 * `StatsView` builds it with `props.icon(glyph)`, and the container's `<i
 * className>` is not something this file can reach inside. Wrapping it in a
 * coloured `Text` still tints it, because a Font Awesome glyph paints with
 * `currentColor` absent a more specific rule — the same trick `running`
 * relies on below.
 *
 * ⚠️ `running` ALSO TINTS THE EDGE, THE SAME WAY `met` DOES —
 * `.tasks-stats-streak.is-running { border-color: var(--brick) }` beside
 * `.tasks-stats-tile.is-met { border-color: var(--forest) }` in the Blade
 * original. The two never fire on the same tile (a goal tile carries `met`,
 * a streak tile carries `running`), so both live in the same style array
 * with no conflict to resolve.
 *
 * ⚠️ `flex: 1` IS WHAT MAKES FOUR UNEVEN TILES READ AS ONE ROW. `StatGrid`'s
 * own wrapper already stretches to the row's tallest sibling (`align-items:
 * stretch` is a flex row's default, on both react-native-web and the web),
 * but that only makes the *wrapper* tall — without this, a tile with no
 * meter (`This month`, `All time`) stayed its own shorter, natural height
 * inside it, floating at the top of an equal-height box nobody could see.
 * `flex: 1` on the tile itself is what fills that box, matching the Blade
 * grid's own stretch.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Meter } from './Meter';

export interface StatTileProps {
  value: string;
  label: string;
  /** A streak tile's own icon. Absent on a count tile. */
  glyph?: React.ReactNode;
  /** Tints the glyph — a streak currently running. */
  running?: boolean;
  /** Tints the card's edge — a goal tile that has met its goal. */
  met?: boolean;
  /** A goal tile's progress. Absent when the tile has no goal, or goals are off. */
  meter?: { share: number } | null;
  foot?: React.ReactNode;
  testID?: string;
}

export function StatTile(props: StatTileProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    tile: {
      flex: 1,
      flexDirection: 'column',
      gap: 4,
      paddingBlock: 14,
      paddingInline: 15,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 14,
      position: 'relative',
    },
    met: {
      borderColor: tokens.forest,
    },
    running: {
      borderColor: tokens.brick,
    },
    glyph: {
      position: 'absolute',
      top: 14,
      right: 15,
      color: tokens['line-strong'],
      fontFamily: tokens['font-sans'],
      fontSize: 20,
      // ⚠️ ICON-ONLY `<Text>` — pinned to its own fontSize, or the family
      // change shifts the glyph inside its line box.
      lineHeight: 20,
    },
    glyphRunning: {
      color: tokens.brick,
    },
    value: {
      fontFamily: tokens['font-sans'],
      fontSize: 26,
      fontWeight: 700,
      lineHeight: 28,
      color: tokens.ink,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      fontWeight: 600,
      color: tokens.muted,
    },
    meterSlot: {
      marginTop: 2,
    },
    foot: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 4,
      marginTop: 2,
    },
  });

  return (
    <View
      style={[styles.tile, props.met === true && styles.met, props.running === true && styles.running]}
      testID={props.testID}
    >
      {props.glyph !== undefined && (
        <Text style={[styles.glyph, props.running === true && styles.glyphRunning]}>{props.glyph}</Text>
      )}
      <Text style={styles.value}>{props.value}</Text>
      <Text style={styles.label}>{props.label}</Text>
      {props.meter != null && (
        <View style={styles.meterSlot}>
          <Meter
            share={props.meter.share}
            tone={props.met === true ? 'met' : 'accent'}
            testID={props.testID === undefined ? undefined : `${props.testID}-meter`}
          />
        </View>
      )}
      {props.foot !== undefined && <View style={styles.foot}>{props.foot}</View>}
    </View>
  );
}

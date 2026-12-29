/**
 * A 0–100 horizontal fill — the goal meter under a stat tile, and the
 * "next up" badge's own progress toward its threshold.
 *
 * ⚠️ TIER A. `share` arrives already computed and clamped server-side
 * (`min(100, round(value / max(1, goal) * 100))`); this component draws the
 * number it is given and does no maths of its own.
 *
 * ⚠️ NOT `<progress>`, for the reason `.tasks-stats-meter` in the Blade
 * original was not either: React Native has no such element, and two plain
 * views — a track and a fill — are what the primitive vocabulary offers
 * instead.
 *
 * ⚠️ `role="presentation"` ON THE TRACK, the same way `StatsView`'s own
 * punctuality split (`stats-punctuality-split`) already carries it: the
 * value this draws is always readable as text beside it (a tile's foot, a
 * badge's own foot line), so the track is decoration a screen reader should
 * skip rather than a second, silent announcement of the same number.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface MeterProps {
  /** 0–100. */
  share: number;
  /** `'met'` swaps the fill from the accent to the success token. Default `'accent'`. */
  tone?: 'accent' | 'met';
  testID?: string;
}

export function Meter(props: MeterProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    track: {
      height: 6,
      backgroundColor: tokens['paper-deep'],
      borderRadius: 999,
      overflow: 'hidden',
    },
    fill: {
      height: '100%',
      backgroundColor: tokens.accent,
      borderRadius: 999,
    },
    met: {
      backgroundColor: tokens.forest,
    },
  });

  return (
    <View style={styles.track} testID={props.testID} role="presentation">
      <View style={[styles.fill, props.tone === 'met' && styles.met, { width: `${props.share}%` }]} />
    </View>
  );
}

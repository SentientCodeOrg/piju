/**
 * One day's heading over a run of activity rows — `.tasks-activity-day` in
 * `partials/activity-rows.blade.php`: an uppercase, letter-spaced label on a
 * quiet band, drawn once per day as `ActivityView` walks `bundles` in order.
 *
 * ⚠️ NOT STICKY, AND THAT IS A RECORDED DIFFERENCE FROM BLADE, NOT AN
 * OVERSIGHT. `.tasks-activity-day` is `position: sticky; top: 52px` — pinned
 * under the app bar while its own day's rows scroll past — and
 * `packages/ui/style.ts` refuses `position: sticky` outright (React Native has
 * `relative` and `absolute` only). So this heading scrolls with the list like
 * every row under it; `ActivityView`'s own docblock explains what that in turn
 * frees the list card to do (`overflow: 'hidden'`, safely, where Blade could
 * not afford it).
 *
 * ⚠️ `role="heading"` `aria-level={2}` IS WHAT MAKES THIS A REAL `<h2>` ON THE
 * WEB, not `<h1>` from `role="heading"` alone (`@piju/ui`'s `Text` docblock —
 * react-native-web reads the level to pick the tag) — the same level Blade's
 * own `<h2 class="tasks-activity-day">` carried.
 */

import React from 'react';
import { StyleSheet, Text } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface DayHeadingProps {
  label: string;
  testID?: string;
}

export function DayHeading(props: DayHeadingProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    heading: {
      fontFamily: tokens['font-sans'],
      textTransform: 'uppercase',
      fontSize: 12,
      // ⚠️ 16, NOT THE BODY'S 18: Blade's heading is an `<h2>`, and UIkit
      // gives headings `line-height: 1.3` — 8 + 16 + 8 + the 1px rule = 33,
      // which is what the Blade page measures. The divider under the same
      // band is a `<div>` and keeps the body's 18.
      lineHeight: 16,
      fontWeight: 600,
      letterSpacing: 0.72,
      color: tokens['ink-soft'],
      backgroundColor: tokens['surface-2'],
      paddingBlock: 8,
      paddingInline: 16,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
      borderStyle: 'solid',
    },
  });

  return (
    <Text role="heading" aria-level={2} style={styles.heading} testID={props.testID}>
      {props.label}
    </Text>
  );
}

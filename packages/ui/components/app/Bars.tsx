/**
 * A column chart — `.tasks-stats-chart` in the Blade original: a tally in
 * flow above its own column, one or more fills against a fixed plot height,
 * a label under. The day chart (14 columns), the week chart (12) and the
 * plan card's grouped chart (two or three fills per column) are all this
 * same shape; what differs is only how many fills a column carries, what
 * colour each one is, and — the plan chart only — how wide a column needs
 * to be to hold them.
 *
 * ⚠️ TIER A, AND DELIBERATELY COLOUR-BLIND TO WHAT IT DRAWS. `met` (a day/week
 * bar that hit its goal) and a plan bar's per-series colour are both decided
 * by `StatsView`, which is the only place that already knows a bar's own
 * goal, `planned`/`done`/`logged` and which token each means — handing this
 * file a boolean or a series key instead would mean it also carrying that
 * mapping, and two places deciding the same colour is two places that can
 * disagree about it later. A fill's `background`/`dashed` follow the same
 * rule: `StatsView` decides a bar is hollow (the rhythm chart's own "not yet
 * met", the plan chart's own "planned" series), this file only knows how to
 * draw one.
 *
 * ⚠️ `accessibilityLabel` IS THE WHOLE COLUMN'S, not a per-fill label — the
 * Blade original puts its `title` on the outer `<span>` for exactly this
 * reason: a column is one thing to point at, tally and stub included, and a
 * screen reader should say so once.
 *
 * ⚠️ THE SAME TEXT IS ALSO A CAPTION, ON PRESS. Blade's `title=` attribute
 * put a plan day's `done`/`logged` minutes nowhere but a hover tooltip — the
 * only place they were readable at all — and Tier A has no hover tooltip
 * (`@piju/ui`'s own `Pressable` docblock: the web draws one, native ignores
 * it). Each column is a `Pressable` instead; pressing one — or reaching it
 * with the keyboard and pressing Enter/Space, which react-native-web answers
 * on the same `onPress` path as a click — prints `accessibilityLabel` as a
 * caption line under the chart. `role="img"` overrides `Pressable`'s own
 * default of `"button"`, because a column is a graphic with a value, not a
 * command; pressing it is how Tier A substitutes for hover, not a promise
 * that pressing it *does* anything else.
 *
 * ⚠️ ITS OWN HORIZONTAL SCROLLER. Fourteen 26px columns are 380px wide before
 * gaps; the plan chart's 34px columns are wider still. `.tasks-stats-chart`
 * carries `overflow-x: auto` for exactly this reason (`resources/css/app.css`,
 * "the page body must never scroll sideways, so the overflow belongs here"),
 * and a `View` has no such property to give it (`@piju/ui`'s `style.ts`
 * has no `overflow: 'auto'` promise for a non-scrolling primitive) — so the
 * row of columns is a `ScrollView horizontal` instead, which is what
 * react-native-web's own horizontal `ScrollView` already sets `overflowX:
 * 'auto'` for.
 *
 * ⚠️ HEIGHTS ARE PERCENTAGES OF A FIXED PLOT HEIGHT, never of the column
 * itself. A percentage `height` style resolves against its own parent's
 * height, so the fills row is given `height` in pixels — `plotHeight`,
 * defaulting to the rhythm chart's own 96 — for the fills' `0–100` numbers to
 * mean anything.
 *
 * ⚠️ A HAIRLINE UNDER EVERY COLUMN, WHERE THE FILLS END. `.tasks-stats-bar`
 * has no such rule of its own — every column's fills sit flush against the
 * chart's own `align-items: flex-end` baseline, and the fills' own border
 * (`border-bottom: 0`) stops exactly there, which reads as one shared line
 * under a fortnight of bars in the screenshots even though no single rule
 * draws it. A `View` does not get that for free from alignment alone, so this
 * draws the line itself, once per column, directly under the fills and above
 * the label.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface BarFill {
  /** 0–100, already floored/rounded server-side. */
  height: number;
  /** The fill's own colour — the solid background, or the border when `background` is set. */
  color: string;
  /**
   * A paler backdrop instead of a solid fill of `color` — the rhythm chart's
   * own "not yet met" bar (`tokens['accent-tint']`) and the plan chart's
   * "planned" series (`'transparent'`, paired with `dashed`). Absent draws a
   * plain solid fill, the shape every bar drew before this existed.
   */
  background?: string;
  /** A dashed border — the plan chart's "planned" series only, Blade's own hollow-outline "not done yet" look. */
  dashed?: boolean;
}

export interface BarItem {
  key: string;
  /** Drawn above the column. Empty hides the number without collapsing the space. */
  tally: string;
  /** Drawn under the column. */
  label: string;
  /** The whole column's accessible name — the bar's own `title` in Blade — and, on press, its caption. */
  accessibilityLabel: string;
  /** One fill draws a plain bar; several draw them side by side, in order. */
  fills: BarFill[];
}

export interface BarsProps {
  bars: BarItem[];
  /** The plot area's height in pixels. Default 96, the rhythm chart's own. */
  plotHeight?: number;
  /** A column's minimum width — 26px default (one fill), 34 for the plan chart's two-or-three-fill columns. */
  columnWidth?: number;
  testID?: string;
}

export function Bars(props: BarsProps): React.ReactElement {
  const tokens = useTokens();
  const plotHeight = props.plotHeight ?? 96;
  const columnWidth = props.columnWidth ?? 26;
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const active = props.bars.find((bar) => bar.key === activeKey) ?? null;

  const styles = StyleSheet.create({
    chart: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 4,
      // ⚠️ AT LEAST THE VIEWPORT WIDE, OR THE COLUMNS NEVER GROW. A horizontal
      // ScrollView sizes its content box to its content, so `flexGrow: 1` on
      // the columns had nothing to share and fourteen 26px columns sat in the
      // left third of a 1280px card. Blade's `.tasks-stats-bar` is
      // `flex: 1 0 26px` inside a box that fills the card: this is the same
      // rule, and the scroll only appears once the columns' minimums exceed
      // the card.
      flexGrow: 1,
      minWidth: '100%',
    },
    column: {
      flexGrow: 1,
      flexShrink: 0,
      flexBasis: columnWidth,
      minWidth: columnWidth,
      alignItems: 'stretch',
    },
    tally: {
      fontFamily: tokens['font-sans'],
      minHeight: 13,
      marginBottom: 3,
      fontSize: 9.5,
      fontWeight: 700,
      textAlign: 'center',
      color: tokens.muted,
    },
    fillsRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 2,
    },
    fill: {
      flex: 1,
      minWidth: 0,
      borderRadius: 4,
    },
    baseline: {
      height: 1,
      backgroundColor: tokens.line,
    },
    label: {
      fontFamily: tokens['font-sans'],
      marginTop: 4,
      fontSize: 9.5,
      textAlign: 'center',
      color: tokens.faint,
    },
    caption: {
      fontFamily: tokens['font-sans'],
      marginTop: 8,
      fontSize: 12,
      color: tokens.muted,
    },
  });

  return (
    <View testID={props.testID}>
      <ScrollView horizontal contentContainerStyle={styles.chart}>
        {props.bars.map((bar) => (
          <Pressable
            key={bar.key}
            style={styles.column}
            role="img"
            accessibilityLabel={bar.accessibilityLabel}
            onPress={() => setActiveKey(bar.key)}
            testID={props.testID === undefined ? undefined : `${props.testID}-${bar.key}`}
          >
            <Text style={styles.tally}>{bar.tally}</Text>
            <View style={[styles.fillsRow, { height: plotHeight }]}>
              {bar.fills.map((fill, index) => (
                <View
                  key={index}
                  style={[
                    styles.fill,
                    {
                      height: `${fill.height}%`,
                      backgroundColor: fill.background ?? fill.color,
                      borderWidth: fill.background !== undefined ? 1 : 0,
                      borderColor: fill.color,
                      borderStyle: fill.dashed === true ? 'dashed' : 'solid',
                    },
                  ]}
                />
              ))}
            </View>
            <View style={styles.baseline} />
            <Text style={styles.label}>{bar.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {active !== null && (
        <Text style={styles.caption} testID={props.testID === undefined ? undefined : `${props.testID}-caption`}>
          {active.accessibilityLabel}
        </Text>
      )}
    </View>
  );
}

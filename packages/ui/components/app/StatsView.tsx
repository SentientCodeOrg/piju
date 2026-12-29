/**
 * Stats — what one reader has finished, and how steadily. The Tier A view
 * `resources/views/app/stats.blade.php` (705 lines) is being replaced by;
 * `resources/js/web/screens/App/Stats.tsx` is the container that will own
 * Inertia and hand this file props and callbacks. See
 * `/private/tmp/…/stats-props-contract.md` for the shape both sides build
 * against — every interface below is copied from it verbatim.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `resources/js/ui/system/`'s shared
 * vocabulary only. Every sentence, date, duration and number already arrived
 * finished — this file prints what it is given and computes nothing, exactly
 * as `UsageView.tsx` does for its own read-mostly screen.
 *
 * ⚠️ THE PLAN CARD IS DRAWN WHETHER OR NOT `empty` IS TRUE, because Blade
 * draws it outside the `$total` branch — a reader who has planned hours but
 * finished nothing still sees the hours they planned. Every other card is
 * skipped on the empty branch; this one and the four-tile row's counts note
 * are not both true — see the empty-state block below.
 *
 * ⚠️ EVERY CARD'S HEADING IS `./CardTitle`, NOT `Heading` FROM `ui/system` —
 * `.tasks-home-title`'s own look (a tinted glyph square, sentence case, no
 * hairline) is a different rule from `.tasks-team-heading`'s (`Heading`'s
 * own, uppercase and letter-spaced, built for the `/system` tables), and the
 * two would have disagreed the moment one grew the other's job. `Heading`
 * stays right for the chart sub-titles (`.tasks-stats-chart-title` really is
 * uppercase), which draw with `styles.chartTitle` directly rather than either
 * heading component. A card whose title carries a trailing note passes it as
 * `CardTitle`'s `aside` (Rhythm's active-days line, Plan's totals) or `count`
 * (Badges' own tally pill); the rest (Streaks, Where, On time, Calibration)
 * pass neither.
 *
 * ⚠️ TWO COLOURS ARE PICKED BY THE STYLESHEET, NOT BY GUESSING. The plan
 * card's `is-planned`/`is-done`/`is-logged` fills and swatches
 * (`resources/css/app.css`, "Stats: the plan against itself") are neutral /
 * accent / forest in that order — "done" is the accent, "logged" (an entry
 * that really happened) is the same forest "on time" already means below it.
 * `swatchColor()` reads that mapping once for both the plan legend and the
 * punctuality legend, which share the same forest/brick/neutral vocabulary.
 *
 * ⚠️ `Bars` DRAWS WHATEVER `background`/`dashed` IT IS GIVEN, NOT WHY — a
 * generic column chart shared by a single-series and a three-series chart has
 * no per-domain knowledge of which series is "not yet done"; `planBarItems()`
 * below is the one place that knows the "planned" series wants `is-planned`'s
 * hollow dashed outline (`resources/css/app.css`) and hands `Bars` exactly
 * that, the same way `barItems()` hands it the rhythm chart's own pale-versus-
 * solid fill for an unmet-versus-met bar.
 *
 * ⚠️ A BADGE'S GLYPH IS COLOURED BY FAMILY, EARNED ONLY — `Badge.tsx`'s own
 * `badgeFamilyColor()` is where that mapping lives; this file only ever hands
 * it `badge.family` off the wire, for the wall and for the "next up" strip
 * alike. Locked stays `faint`, never a fade — see `Badge.tsx`'s own docblock.
 * Every badge still draws, earned or not, which is what the wall is for.
 *
 * ⚠️ THE "·" SEPARATOR is `WorkspaceView.tsx`'s own convention for what
 * Blade drew as `<span class="dot">` — a small `Text` between two pieces of
 * one line, not a decorative element neither renderer has.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens, type Tokens } from '@piju/ui/tokens';
import { Bars, type BarItem } from './Bars';
import { Badge, badgeFamilyColor } from './Badge';
import { CardTitle } from './CardTitle';
import { Meter } from './Meter';
import { StatRow } from './StatRow';
import { StatTile } from './StatTile';
import { Button, Hint, StatGrid, TextLink } from '../system/index';

export interface StatsTile {
  key: 'today' | 'week' | 'month' | 'total';
  value: string;
  label: string;
  goal: null | {
    met: boolean;
    share: number;
    ofGoal: string;
    toGo: string;
  };
}

export interface StatsStreakTile {
  key: 'days' | 'weeks' | 'closes' | 'week_closes';
  glyph: string;
  value: string;
  label: string;
  best: string;
  running: boolean;
}

export interface StatsBar {
  key: string;
  tally: string;
  height: number;
  met: boolean;
  label: string;
  title: string;
}

export interface StatsShareRow {
  id: number;
  name: string;
  href: string;
  color: string | null;
  glyph: string;
  tally: string;
  share: number;
}

export interface StatsLegendItem {
  key: string;
  value: string;
  label: string;
}

export interface StatsCalibrationRow {
  name: string;
  figure: string;
  from: string;
}

export interface StatsCalibrationBreakdown {
  key: 'spaces' | 'labels';
  title: string;
  rows: StatsCalibrationRow[];
  note: string | null;
}

export interface StatsCalibration {
  enough: boolean;
  waiting: string | null;
  whatCounts: string | null;
  headline: string | null;
  ratio: string | null;
  sample: string | null;
  breakdowns: StatsCalibrationBreakdown[];
}

export interface StatsNextBadge {
  key: string;
  family: string;
  glyph: string;
  name: string;
  share: number;
  foot: string;
}

export interface StatsBadge {
  key: string;
  family: string;
  glyph: string;
  name: string;
  earned: boolean;
}

export interface StatsBadges {
  tally: string;
  next: StatsNextBadge[];
  all: StatsBadge[];
}

export interface StatsPlanBar {
  key: string;
  tally: string;
  title: string;
  label: string;
  fills: number[];
}

export interface StatsPlan {
  ok: boolean;
  empty: boolean;
  aside: null | { planned: string; done: string };
  title: string | null;
  series: Array<'planned' | 'done' | 'logged'>;
  days: StatsPlanBar[];
  legend: StatsLegendItem[];
}

export interface StatsLabels {
  dateline: string;
  editGoals: string;
  empty: string;
  emptyHint: string;
  goalsOff: string;
  goalsOffLink: string;
  countsNote: string;
  goalMet: string;
  streaks: string;
  streakNote: string;
  rhythm: string;
  activeDays: string;
  bestDay: string;
  where: string;
  whereElsewhere: string;
  whereNone: string;
  whereNote: string;
  punctuality: string;
  punctualityNone: string;
  punctualityNote: string;
  calibration: string;
  badges: string;
  badgesNext: string;
  badgesAll: string;
  plan: string;
  planPlanned: string;
  planDone: string;
  planUnavailable: string;
  planNone: string;
  planNoneHint: string;
  planOpen: string;
  planNote: string;
}

/** What `StatsController::show()` sends, beyond title/url/bodyClass/flash/appShell. */
export interface StatsProps {
  empty: boolean;
  goalsOff: boolean;
  goalsHref: string;
  planHref: string;
  streakChip: string | null;
  tiles: StatsTile[];
  streaks: StatsStreakTile[][];
  rhythm: {
    activeDays: string;
    since: string | null;
    daysTitle: string;
    weeksTitle: string;
    bestDay: null | { date: string; tally: string };
  };
  dayBars: StatsBar[];
  weekBars: StatsBar[];
  spaces: {
    named: StatsShareRow[];
    elsewhere: null | { tally: string; share: number };
  };
  punctuality: {
    dated: boolean;
    onTimeShare: number;
    lateShare: number;
    legend: StatsLegendItem[];
  };
  calibration: StatsCalibration | null;
  badges: StatsBadges | null;
  plan: StatsPlan;
  labels: StatsLabels;
}

export interface StatsViewProps extends StatsProps {
  /** The container builds `<i className={glyph} aria-hidden />`; this file never sees a class name. */
  icon: (glyph: string) => React.ReactNode;
  /** The empty-state button and the goals-off link. The masthead's own action lives in the container. */
  onEditGoals: () => void;
  /** The "Plan" button on the plan card's empty branch. */
  onOpenPlan: () => void;
  /** A named board row. */
  onOpenSpace: (href: string) => void;
}

const GLYPH = {
  empty: 'fas fa-chart-line',
  goals: 'fas fa-bullseye',
  info: 'fas fa-circle-info',
  fire: 'fas fa-fire',
  rhythm: 'fas fa-chart-column',
  where: 'fas fa-table-columns',
  clock: 'fas fa-clock',
  lock: 'fas fa-lock',
  calibration: 'fas fa-scale-balanced',
  badges: 'fas fa-award',
  plan: 'fas fa-hourglass-half',
  goalMet: 'fas fa-circle-check',
  planOpen: 'fas fa-calendar-day',
} as const;

/** `on_time`/`logged` are both "this really happened" and share one green. */
function swatchColor(key: string, tokens: Tokens): string {
  switch (key) {
    case 'on_time':
    case 'logged':
      return tokens.forest;
    case 'late':
      return tokens.brick;
    case 'done':
      return tokens.accent;
    default:
      return tokens['line-strong'];
  }
}

export function StatsView(props: StatsViewProps): React.ReactElement {
  const tokens = useTokens();
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: `a.tasks-stats-share:hover`'s
  // colour is inherited by Blade's own unstyled `.tasks-stats-share-name`, but
  // `Pressable`'s style callback only reaches its OWN node, never the nested
  // `Text` — see `NoteGroup.tsx`'s own `renameHovered`/`deleteHovered` for the
  // same fix, one id here since only one row's `.map()` output is hoverable
  // at a time.
  const [hoveredSpaceId, setHoveredSpaceId] = useState<number | null>(null);

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    card: {
      gap: 10,
      // `.tasks-stats-card { padding: 1rem 1.1rem 1.1rem }` — 16 top, 18 the
      // other three sides (1.1rem rounds to 18, not the 16 flat this drew
      // before).
      paddingTop: 16,
      paddingBottom: 18,
      paddingInline: 18,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 16,
    },
    emptyCard: {
      alignItems: 'center',
      gap: 8,
      paddingBlock: 48,
      paddingInline: 24,
    },
    emptyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 32,
      // ⚠️ AN ICON-ONLY `<Text>` — the Font Awesome glyph's line box shifts
      // inside its row when the family changes; pinned to its own fontSize,
      // since none was set before.
      lineHeight: 32,
      color: tokens['line-strong'],
    },
    emptyHeading: {
      fontFamily: tokens['font-sans'],
      fontSize: 17,
      // `.tasks-stats-empty h2` sets no font-weight of its own — Blade's
      // heading draws at the ordinary text weight, not bold.
      fontWeight: 400,
      color: tokens.ink,
    },
    emptyHint: {
      fontFamily: tokens['font-sans'],
      maxWidth: 480,
      textAlign: 'center',
      fontSize: 13.5,
      color: tokens.muted,
    },
    noteRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
    },
    noteTextWrap: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 4,
    },
    noteText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
      lineHeight: 18,
    },
    aside: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 500,
      color: tokens.muted,
    },
    asideStrong: {
      fontFamily: tokens['font-sans'],
      color: tokens['ink-soft'],
      fontWeight: 700,
    },
    // ⚠️ `fontSize` AND `lineHeight` — a literal `·` glyph (`tileFoot()`
    // below) that had gained a family with nothing pinning its own line
    // box. Sized to match `footText`, the fact it separates on both sides;
    // `lineHeight` equal to `fontSize`, the convention this commit's other
    // icon-only/glyph texts with no established row-rhythm partner carry.
    dot: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 11.5,
      color: tokens.faint,
    },
    chartTitle: {
      fontFamily: tokens['font-sans'],
      marginTop: 4,
      fontSize: 11,
      fontWeight: 700,
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    none: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.faint,
    },
    footText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      color: tokens.faint,
    },
    footMet: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      color: tokens.forest,
      fontWeight: 600,
    },
    shareRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingBlock: 5,
    },
    shareName: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minWidth: 110,
      maxWidth: 180,
    },
    shareNameText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 600,
      color: tokens.ink,
    },
    // `a.tasks-stats-share:hover { color: var(--accent-deep); }` (`app.css:21878`)
    // — the tally keeps its own explicit `muted`, unaffected in Blade too.
    shareNameTextHovered: {
      color: tokens['accent-deep'],
    },
    elsewhereText: {
      color: tokens.faint,
      fontWeight: 500,
    },
    shareBarTrack: {
      flex: 1,
      height: 8,
      backgroundColor: tokens['paper-deep'],
      borderRadius: 999,
      overflow: 'hidden',
    },
    shareBarFill: {
      height: '100%',
      borderRadius: 999,
    },
    shareTally: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 700,
      color: tokens.muted,
      minWidth: 24,
      textAlign: 'right',
    },
    splitTrack: {
      flexDirection: 'row',
      height: 12,
      borderRadius: 999,
      overflow: 'hidden',
      backgroundColor: tokens['paper-deep'],
    },
    splitPart: {
      height: '100%',
    },
    legendRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    swatch: {
      width: 9,
      height: 9,
      borderRadius: 3,
    },
    legendValue: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      color: tokens.ink,
    },
    legendLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.muted,
    },
    calibrationLine: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.5,
      color: tokens.ink,
    },
    calibrationRatio: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 600,
      color: tokens['ink-soft'],
    },
    breakdown: {
      gap: 4,
    },
    calibrationRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 8,
      paddingBlock: 4,
      borderTopWidth: 1,
      borderTopColor: tokens.line,
      borderStyle: 'solid',
    },
    calibrationName: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    calibrationFigure: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 700,
      color: tokens.ink,
    },
    calibrationFrom: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      color: tokens.muted,
    },
    badgeStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    badgeName: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      color: tokens['ink-soft'],
    },
    badgeWall: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    // `Button`'s own root has no width of its own, so the plan card's column
    // (default cross-axis stretch) drew it full-width; Blade's ghost button is
    // inline, auto width, left-aligned.
    planOpenWrap: {
      alignSelf: 'flex-start',
    },
    // `.tasks-stats-next { grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)) }`
    // — wider than `ui/system`'s own `StatGrid` (148px), which is built for
    // the four count tiles and not this batch's to reshape for one card.
    nextGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 11,
    },
    nextItem: {
      flexGrow: 1,
      flexBasis: 190,
      minWidth: 190,
    },
  });

  const tileFoot = (tile: StatsTile): React.ReactNode => {
    if (tile.goal === null) return undefined;

    if (tile.goal.met) {
      return (
        <>
          {props.icon(GLYPH.goalMet)}
          <Text style={styles.footMet}>{props.labels.goalMet}</Text>
        </>
      );
    }

    return (
      <>
        <Text style={styles.footText}>{tile.goal.ofGoal}</Text>
        <Text style={styles.dot}> · </Text>
        <Text style={styles.footText}>{tile.goal.toGo}</Text>
      </>
    );
  };

  const streakTile = (streak: StatsStreakTile): React.ReactElement => (
    <StatTile
      key={streak.key}
      testID={`stats-streak-${streak.key}`}
      value={streak.value}
      label={streak.label}
      glyph={props.icon(streak.glyph)}
      running={streak.running}
      foot={<Text style={styles.footText}>{streak.best}</Text>}
    />
  );

  // ⚠️ A MET BAR IS SOLID FOREST; AN UNMET ONE IS HOLLOW. `.tasks-stats-bar-
  // fill` draws every bar in a pale `accent-tint` with an `accent` border
  // (`resources/css/app.css`, "the floor is set in the template, not here")
  // and only `.is-met` fills it solid — a colour change alone would not read
  // down a fortnight the way filled-versus-outlined does.
  const barItems = (bars: StatsBar[]): BarItem[] =>
    bars.map((bar) => ({
      key: bar.key,
      tally: bar.tally,
      label: bar.label,
      accessibilityLabel: bar.title,
      fills: [
        bar.met
          ? { height: bar.height, color: tokens.forest }
          : { height: bar.height, color: tokens.accent, background: tokens['accent-tint'] },
      ],
    }));

  // ⚠️ "PLANNED" IS THE ONE HOLLOW, DASHED SERIES — `.tasks-stats-plan-
  // fill.is-planned` (`resources/css/app.css`, "the dashed outline is the
  // block chip's own look, said again at chart scale"): a plan is not a
  // commitment, and dashed-versus-solid says "set aside" against "actually
  // done" without a legend. `done` and `logged` stay the solid fills
  // `swatchColor` already gives every other reader of it.
  const planBarItems = (bars: StatsPlanBar[], series: StatsPlan['series']): BarItem[] =>
    bars.map((bar) => ({
      key: bar.key,
      tally: bar.tally,
      label: bar.label,
      accessibilityLabel: bar.title,
      fills: bar.fills.map((height, index) => {
        const color = swatchColor(series[index], tokens);

        return series[index] === 'planned' ? { height, color, background: 'transparent', dashed: true } : { height, color };
      }),
    }));

  const legend = (items: StatsLegendItem[], testID?: string): React.ReactElement => (
    <View style={styles.legendRow} testID={testID}>
      {items.map((item) => (
        <View key={item.key} style={styles.legendItem} testID={testID === undefined ? undefined : `${testID}-${item.key}`}>
          <View style={[styles.swatch, { backgroundColor: swatchColor(item.key, tokens) }]} />
          <Text style={styles.legendValue}>{item.value}</Text>
          <Text style={styles.legendLabel}>{item.label}</Text>
        </View>
      ))}
    </View>
  );

  // -------------------------------------------------------------- the plan
  // Drawn whether or not `empty` is true — see the file's own docblock.
  const planAside =
    props.plan.ok && props.plan.aside !== null ? (
      <Text style={styles.aside}>
        {props.labels.planPlanned}: <Text style={styles.asideStrong}>{props.plan.aside.planned}</Text>
        {' · '}
        {props.labels.planDone}: <Text style={styles.asideStrong}>{props.plan.aside.done}</Text>
      </Text>
    ) : undefined;

  const planCard = (
    <View style={styles.card} testID="stats-plan-card">
      <CardTitle glyph={props.icon(GLYPH.plan)} label={props.labels.plan} aside={planAside} />

      {!props.plan.ok ? (
        <Text style={styles.none}>{props.labels.planUnavailable}</Text>
      ) : props.plan.empty ? (
        <>
          <Text style={styles.none}>{props.labels.planNone}</Text>
          <Hint>{props.labels.planNoneHint}</Hint>
          <View style={styles.planOpenWrap}>
            <Button
              tone="ghost"
              label={props.labels.planOpen}
              icon={props.icon(GLYPH.planOpen)}
              onPress={props.onOpenPlan}
              testID="stats-plan-open"
            />
          </View>
        </>
      ) : (
        <>
          {props.plan.title !== null && <Text style={styles.chartTitle}>{props.plan.title}</Text>}
          <Bars
            testID="stats-plan-bars"
            bars={planBarItems(props.plan.days, props.plan.series)}
            columnWidth={34}
          />
          {legend(props.plan.legend, 'stats-plan-legend')}
        </>
      )}

      <Hint>{props.labels.planNote}</Hint>
    </View>
  );

  // -------------------------------------------------------------- the empty branch
  if (props.empty) {
    return (
      <View style={styles.root}>
        <View style={styles.emptyCard} testID="stats-empty">
          <Text style={styles.emptyGlyph}>{props.icon(GLYPH.empty)}</Text>
          <Text style={styles.emptyHeading}>{props.labels.empty}</Text>
          <Text style={styles.emptyHint}>{props.labels.emptyHint}</Text>
          <Button
            label={props.labels.editGoals}
            icon={props.icon(GLYPH.goals)}
            onPress={props.onEditGoals}
            testID="stats-empty-edit-goals"
          />
        </View>

        {planCard}
      </View>
    );
  }

  // -------------------------------------------------------------- the rhythm card
  const rhythmAside = (
    <Text style={styles.aside}>
      {props.labels.activeDays}: <Text style={styles.asideStrong}>{props.rhythm.activeDays}</Text>
      {props.rhythm.since !== null && <> · {props.rhythm.since}</>}
    </Text>
  );

  // -------------------------------------------------------------- where the work was
  const whereCard = (
    <View style={styles.card}>
      <CardTitle glyph={props.icon(GLYPH.where)} label={props.labels.where} />

      {props.spaces.named.length > 0 ? (
        props.spaces.named.map((row) => (
          <Pressable
            key={row.id}
            role="link"
            accessibilityLabel={row.name}
            onPress={() => props.onOpenSpace(row.href)}
            onHoverIn={() => setHoveredSpaceId(row.id)}
            onHoverOut={() => setHoveredSpaceId((current) => (current === row.id ? null : current))}
            style={styles.shareRow}
            testID={`stats-space-${row.id}`}
          >
            <View style={styles.shareName}>
              {props.icon(row.glyph)}
              <Text
                style={hoveredSpaceId === row.id ? [styles.shareNameText, styles.shareNameTextHovered] : styles.shareNameText}
                numberOfLines={1}
              >
                {row.name}
              </Text>
            </View>
            <View style={styles.shareBarTrack}>
              <View
                style={[styles.shareBarFill, { width: `${row.share}%`, backgroundColor: row.color ?? tokens.accent }]}
              />
            </View>
            <Text style={styles.shareTally}>{row.tally}</Text>
          </Pressable>
        ))
      ) : (
        <Text style={styles.none}>{props.labels.whereNone}</Text>
      )}

      {props.spaces.elsewhere !== null && (
        <View style={styles.shareRow} testID="stats-space-elsewhere">
          <View style={styles.shareName}>
            {props.icon(GLYPH.lock)}
            <Text style={[styles.shareNameText, styles.elsewhereText]} numberOfLines={1}>
              {props.labels.whereElsewhere}
            </Text>
          </View>
          <View style={styles.shareBarTrack}>
            <View
              style={[
                styles.shareBarFill,
                { width: `${props.spaces.elsewhere.share}%`, backgroundColor: tokens['line-strong'] },
              ]}
            />
          </View>
          <Text style={styles.shareTally}>{props.spaces.elsewhere.tally}</Text>
        </View>
      )}

      <Hint>{props.labels.whereNote}</Hint>
    </View>
  );

  // -------------------------------------------------------------- on time
  const punctualCard = (
    <View style={styles.card}>
      <CardTitle glyph={props.icon(GLYPH.clock)} label={props.labels.punctuality} />

      {!props.punctuality.dated ? (
        <Text style={styles.none}>{props.labels.punctualityNone}</Text>
      ) : (
        <>
          <View style={styles.splitTrack} role="presentation" testID="stats-punctuality-split">
            <View
              style={[styles.splitPart, { width: `${props.punctuality.onTimeShare}%`, backgroundColor: tokens.forest }]}
            />
            <View
              style={[styles.splitPart, { width: `${props.punctuality.lateShare}%`, backgroundColor: tokens.brick }]}
            />
          </View>

          {legend(props.punctuality.legend, 'stats-punctuality-legend')}
        </>
      )}

      <Hint>{props.labels.punctualityNote}</Hint>
    </View>
  );

  return (
    <View style={styles.root}>
      {props.goalsOff && (
        <View style={styles.noteRow} testID="stats-goals-off">
          {props.icon(GLYPH.info)}
          <View style={styles.noteTextWrap}>
            <Text style={styles.noteText}>{props.labels.goalsOff}</Text>
            <TextLink label={props.labels.goalsOffLink} onPress={props.onEditGoals} />
          </View>
        </View>
      )}

      {/* ------------------------------------------------------ the four counts */}
      <StatGrid>
        {props.tiles.map((tile) => (
          <StatTile
            key={tile.key}
            testID={`stats-tile-${tile.key}`}
            value={tile.value}
            label={tile.label}
            met={tile.goal?.met ?? false}
            meter={tile.goal !== null ? { share: tile.goal.share } : null}
            foot={tileFoot(tile)}
          />
        ))}
      </StatGrid>

      <View style={styles.noteRow}>
        {props.icon(GLYPH.info)}
        <Hint>{props.labels.countsNote}</Hint>
      </View>

      {/* ------------------------------------------------------------ streaks */}
      {props.streaks.length > 0 && (
        <View style={styles.card}>
          <CardTitle glyph={props.icon(GLYPH.fire)} label={props.labels.streaks} />

          {props.streaks.map((pair, index) => (
            <StatRow key={index}>{[streakTile(pair[0]), streakTile(pair[1])]}</StatRow>
          ))}

          <Hint>{props.labels.streakNote}</Hint>
        </View>
      )}

      {/* ------------------------------------------------------------- rhythm */}
      <View style={styles.card}>
        <CardTitle glyph={props.icon(GLYPH.rhythm)} label={props.labels.rhythm} aside={rhythmAside} />

        <Text style={styles.chartTitle}>{props.rhythm.daysTitle}</Text>
        <Bars testID="stats-day-bars" bars={barItems(props.dayBars)} />

        <Text style={styles.chartTitle}>{props.rhythm.weeksTitle}</Text>
        <Bars testID="stats-week-bars" bars={barItems(props.weekBars)} />

        {props.rhythm.bestDay !== null && (
          <Hint>
            {props.labels.bestDay}: <Text style={styles.asideStrong}>{props.rhythm.bestDay.date}</Text> ·{' '}
            {props.rhythm.bestDay.tally}
          </Hint>
        )}
      </View>

      {/* --------------------------------------- where, and how punctually */}
      <StatRow>{[whereCard, punctualCard]}</StatRow>

      {/* ----------------------------------------------------- calibration */}
      {props.calibration !== null && (
        <View style={styles.card}>
          <CardTitle glyph={props.icon(GLYPH.calibration)} label={props.labels.calibration} />

          {!props.calibration.enough ? (
            <>
              <Hint>{props.calibration.waiting}</Hint>
              <Hint>{props.calibration.whatCounts}</Hint>
            </>
          ) : (
            <>
              <Text style={styles.calibrationLine}>{props.calibration.headline}</Text>
              <Text style={styles.calibrationRatio}>{props.calibration.ratio}</Text>
              <Hint>{props.calibration.sample}</Hint>

              {props.calibration.breakdowns.map((breakdown) => (
                <View key={breakdown.key} style={styles.breakdown}>
                  <Text style={styles.chartTitle}>{breakdown.title}</Text>

                  {breakdown.rows.map((row, index) => (
                    <View key={index} style={styles.calibrationRow}>
                      <Text style={styles.calibrationName} numberOfLines={1}>
                        {row.name}
                      </Text>
                      <Text style={styles.calibrationFigure}>{row.figure}</Text>
                      <Text style={styles.calibrationFrom}>{row.from}</Text>
                    </View>
                  ))}

                  {breakdown.note !== null && <Hint>{breakdown.note}</Hint>}
                </View>
              ))}
            </>
          )}
        </View>
      )}

      {/* ----------------------------------------------------------- badges */}
      {props.badges !== null && (
        <View style={styles.card}>
          <CardTitle glyph={props.icon(GLYPH.badges)} label={props.labels.badges} count={props.badges.tally} />

          {props.badges.next.length > 0 ? (
            <>
              <Text style={styles.chartTitle}>{props.labels.badgesNext}</Text>
              <View style={styles.nextGrid}>
                {props.badges.next.map((badge) => (
                  <View key={badge.key} style={styles.nextItem}>
                    <View testID={`stats-badge-next-${badge.key}`} style={styles.card}>
                      <View style={styles.badgeStrip}>
                        <Text style={{ fontFamily: tokens['font-sans'], color: badgeFamilyColor(badge.family, tokens) }}>
                          {props.icon(badge.glyph)}
                        </Text>
                        <Text style={styles.badgeName}>{badge.name}</Text>
                      </View>
                      <Meter share={badge.share} />
                      <Text style={styles.footText}>{badge.foot}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <Hint>{props.labels.badgesAll}</Hint>
          )}

          <View style={styles.badgeWall}>
            {props.badges.all.map((badge) => (
              <Badge
                key={badge.key}
                testID={`badge-${badge.key}`}
                glyph={props.icon(badge.glyph)}
                name={badge.name}
                earned={badge.earned}
                family={badge.family}
              />
            ))}
          </View>
        </View>
      )}

      {planCard}
    </View>
  );
}

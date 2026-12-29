/**
 * "Your streak" — the Tier A twin of `home-card-badges.blade.php`'s body.
 * The one card on the front page that is not debt: three states
 * (`none`/`goalsOff`/`full`), a meter, a goal sentence and a badge strip.
 * The fold itself is `FoldCard`'s (batch 8b, drawn by `HomeView`); this file
 * is only what sits inside it.
 *
 * ⚠️ THE METER'S `share`/`met` ARRIVE COMPUTED — `HomeScreen::badgesCard()`
 * does the `min(100, round(...))` arithmetic server-side (§3.4 of the props
 * contract: "a Tier A component may do no arithmetic"). This file hands the
 * number it is given to `ui/app/Meter`, already built for exactly this shape
 * ("the goal meter under a stat tile"), rather than a second copy of a 0–100
 * fill.
 *
 * ⚠️ THE BADGE STRIP REUSES THE STATS PAGE'S OWN `Badge`/`badgeFamilyColor`
 * (`ui/app/Badge.tsx`) — "one hue per family" stays written once.
 *
 * ⚠️ THE `goalsOff` SENTENCE LOSES ITS TWO `<strong>` NUMBERS, AND THIS IS A
 * REPORTED LOSS, NOT A SILENT ONE. Blade bolds `$badgeSummary['today']` and
 * `['week']` individually inside a hand-built sentence
 * (`home-card-badges.blade.php:80-82`); `BadgesCard.goalLine` sends
 * `{today, week}` as two ALREADY-JOINED strings ("Today: 5"), because
 * `HomeScreen::badgesCard()` builds them with `__('app.stats_today') . ': '
 * . $today` — there is no number left as its own value to wrap in a bold
 * `Text`. Reproduced plain here, per this batch's brief (§B in the brief):
 * do not invent markup the props do not carry.
 *
 * ⚠️ `running` CAN ONLY COLOUR THIS FILE'S OWN STREAK TEXT
 * (`.tasks-home-streak.is-running` → brick, `app.css:21143`), NOT THE
 * SUMMARY'S FIRE GLYPH (`.tasks-home-glyph.is-running` → brick-tint
 * background + brick icon, `app.css:21134`). That glyph is drawn by
 * `CardChrome`/`FoldCard` (batch 8b) from `chrome.glyph` alone, with no
 * per-card tint prop — reported, not routed around from inside this file.
 *
 * ⚠️ TIER A.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Badge, badgeFamilyColor } from '../../Badge';
import { Meter } from '../../Meter';
import type { HomeCard, HomeCardComponentProps } from '../../HomeView';

export interface BadgesCardShape extends HomeCard {
  card: 'badges';
  state: 'none' | 'goalsOff' | 'full';
  noneText: string | null;
  offText: string | null;
  streakText: string | null;
  running: boolean;
  meter: { share: number; met: boolean } | null;
  goalLine: { today: string; week: string } | null;
  strip: Array<{ family: string; glyph: string; name: string }>;
  more: { href: string; label: string };
}

export default function BadgesCardBody(props: HomeCardComponentProps): React.ReactElement {
  // ⚠️ THE ARROW LEANS IN, and the words go accent — `.tasks-home-more:hover`
  // and `.tasks-home-more:hover i` (app.css:19342, 19347), which app.css calls
  // "the one flourish on the page… on the control whose whole meaning is
  // 'there is more this way'". `BoardsStrip.tsx` carries the same three lines;
  // a Tier A control could not say any of it until `Pressable` took a style
  // function of `{hovered, pressed, focused}`.
  const [moreOn, setMoreOn] = useState(false);
  const tokens = useTokens();
  const card = props.card as BadgesCardShape;

  const styles = StyleSheet.create({
    none: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      color: tokens.faint,
    },
    streak: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      lineHeight: 19.04,
      fontWeight: 700,
      color: tokens.ink,
    },
    streakRunning: {
      color: tokens.brick,
    },
    meterWrap: {
      marginTop: 8,
    },
    goalLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      marginTop: 6.4,
    },
    goalText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16.8,
      color: tokens.muted,
    },
    dot: {
      width: 3,
      height: 3,
      borderRadius: 999,
      backgroundColor: tokens['line-strong'],
    },
    strip: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6.4,
      marginTop: 9.6,
    },
    more: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      marginTop: 9.6,
    },
    moreText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.muted,
    },
    onAccent: {
      color: tokens.accent,
    },
    moreGlyphOn: {
      color: tokens.accent,
      transform: 'translateX(2px)',
    },
    moreGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.24,
      lineHeight: 10.24,
      color: tokens.muted,
    },
  });

  return (
    <View testID={props.testID}>
      {card.state === 'none' && card.noneText !== null && (
        <Text style={styles.none} testID={props.testID === undefined ? undefined : `${props.testID}-none`}>
          {card.noneText}
        </Text>
      )}

      {card.state === 'goalsOff' && (
        <>
          {card.offText !== null && <Text style={styles.none}>{card.offText}</Text>}

          {card.goalLine !== null && (
            <View style={styles.goalLine}>
              <Text style={styles.goalText}>{card.goalLine.today}</Text>
              <View style={styles.dot} aria-hidden />
              <Text style={styles.goalText}>{card.goalLine.week}</Text>
            </View>
          )}
        </>
      )}

      {card.state === 'full' && (
        <>
          {card.streakText !== null && (
            <Text style={[styles.streak, card.running && styles.streakRunning]} testID={props.testID === undefined ? undefined : `${props.testID}-streak`}>
              {card.streakText}
            </Text>
          )}

          {card.meter !== null && (
            <View style={styles.meterWrap}>
              <Meter share={card.meter.share} tone={card.meter.met ? 'met' : 'accent'} testID={props.testID === undefined ? undefined : `${props.testID}-meter`} />
            </View>
          )}

          {card.goalLine !== null && (
            <View style={styles.goalLine}>
              <Text style={styles.goalText}>{card.goalLine.today}</Text>
              <View style={styles.dot} aria-hidden />
              <Text style={styles.goalText}>{card.goalLine.week}</Text>
            </View>
          )}

          {card.strip.length > 0 && (
            <View style={styles.strip}>
              {card.strip.map((badge, index) => (
                <Badge
                  key={`${badge.family}-${index}`}
                  glyph={props.icon(badge.glyph)}
                  name={badge.name}
                  earned
                  family={badge.family}
                  testID={props.testID === undefined ? undefined : `${props.testID}-badge-${index}`}
                />
              ))}
            </View>
          )}
        </>
      )}

      <Pressable
        style={styles.more}
        onHoverIn={() => setMoreOn(true)}
        onHoverOut={() => setMoreOn(false)} href={card.more.href} testID={props.testID === undefined ? undefined : `${props.testID}-more`}>
        <Text style={moreOn ? [styles.moreText, styles.onAccent] : styles.moreText}>{card.more.label}</Text>
        <Text style={moreOn ? [styles.moreGlyph, styles.moreGlyphOn] : styles.moreGlyph} aria-hidden>
          {props.icon('fas fa-arrow-right')}
        </Text>
      </Pressable>
    </View>
  );
}

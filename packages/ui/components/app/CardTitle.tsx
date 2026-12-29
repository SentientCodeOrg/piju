/**
 * A card's own heading — `.tasks-home-title` in the Blade original (reused,
 * unchanged, by every `.tasks-stats-card`): the glyph in a small tinted
 * square, the title in sentence case, and an optional trailing note.
 *
 * ⚠️ NOT `Heading` FROM `ui/system` — that component draws
 * `.tasks-team-heading`'s look instead: an UPPERCASE, letter-spaced label
 * with a trailing hairline rule, built for the `/system` section's own
 * tables. `.tasks-home-title` is a different rule with a different job —
 * sentence case, bold, a glyph tile, no hairline — and the two would have
 * disagreed the moment one grew the other's job. `Heading` stays right for
 * this page's own chart sub-titles (`.tasks-stats-chart-title` really is
 * uppercase), which is the one place this file is not used.
 *
 * ⚠️ TWO DIFFERENT TRAILING SHAPES, BECAUSE BLADE DRAWS TWO. Rhythm's active-
 * days line and the plan card's totals are `.tasks-home-more.tasks-stats-
 * aside` — quiet, plain text, already fully built (bold parts and all) by
 * whoever calls this — so `aside` takes a finished node and only positions
 * it. The badges card's "2 of 36" is a different element, `.tasks-home-
 * count`: a small pill, background and all. `count` builds that pill itself
 * rather than asking every caller to reinvent it for the one card that has
 * one.
 *
 * ⚠️ THE HEADER ROLE SITS ON THE LABEL ONLY, NOT THE WHOLE ROW. Blade's `<h2>`
 * wraps the glyph and the aside too, so a screen reader announces all three
 * as one heading; this splits the aside out as a sibling instead; a heading
 * that also reads out "Active days: 12 · since 5 Jan 2026" as part of its own
 * name is a worse heading than the one that just says "Rhythm".
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface CardTitleProps {
  /** The glyph node — `StatsView` builds it with `props.icon(glyph)`. */
  glyph: React.ReactNode;
  label: string;
  /** A finished, trailing node — `.tasks-home-more`'s own quiet text. Right-aligned; not restyled here. */
  aside?: React.ReactNode;
  /** The badges card's own "2 of 36" — `.tasks-home-count`'s pill, built here. */
  count?: string;
  testID?: string;
}

export function CardTitle(props: CardTitleProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      // ⚠️ WRAPS, SO A PHONE PUTS THE ASIDE UNDER THE TITLE. Without it the
      // trailing box kept its full width and ran off the card's right edge
      // at 375px ("Days you finished something: 2 · Since 3 Se"), which the
      // screenshots found and Blade's `.tasks-home-more` never did.
      flexWrap: 'wrap',
      gap: 9,
    },
    glyphTile: {
      flexShrink: 0,
      width: 26,
      height: 26,
      borderRadius: 9,
      backgroundColor: tokens['surface-2'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      // ⚠️ ICON-ONLY `<Text>` — pinned to its own fontSize, or the family
      // change shifts the glyph inside its line box.
      lineHeight: 12.5,
      color: tokens.muted,
    },
    label: {
      fontFamily: tokens['font-sans'],
      flexShrink: 1,
      fontSize: 13.75,
      fontWeight: 700,
      letterSpacing: -0.14,
      color: tokens.ink,
    },
    trailing: {
      marginLeft: 'auto',
      flexDirection: 'row',
      flexShrink: 1,
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
    },
    count: {
      minWidth: 22,
      paddingBlock: 2,
      paddingInline: 7,
      borderRadius: 999,
      backgroundColor: tokens['surface-2'],
      color: tokens.muted,
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      fontWeight: 700,
      textAlign: 'center',
    },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      <View style={styles.glyphTile}>
        <Text style={styles.glyph}>{props.glyph}</Text>
      </View>

      <Text role="heading" aria-level={2} style={styles.label}>
        {props.label}
      </Text>

      {(props.aside !== undefined || props.count !== undefined) && (
        <View style={styles.trailing}>
          {props.aside}
          {props.count !== undefined && <Text style={styles.count}>{props.count}</Text>}
        </View>
      )}
    </View>
  );
}

/**
 * One pill in the badge wall — `.tasks-stats-badge` in the Blade original: a
 * glyph and a name, earned or locked.
 *
 * ⚠️ LOCKED IS A COLOUR, NEVER AN OPACITY FADE — `resources/css/app.css`
 * says so outright next to `.is-locked`: "opacity alone would take the text
 * below the contrast floor, so the locked state is a colour, not a fade."
 * Both the name and the glyph swap to `tokens.faint` instead; earned swaps
 * them to `tokens.ink` and, for the glyph, a per-family hue.
 *
 * ⚠️ ONE HUE PER FAMILY, EARNED ONLY — `badgeFamilyColor()` below is the
 * Tier A copy of `app.css`'s own comment beside `.is-earned.is-<family>`:
 * "one hue per family, so the strip reads as several kinds of good rather
 * than one ladder with thirty-six rungs." The glyph handed in here is an
 * opaque node `StatsView` builds with `props.icon(glyph)` — a `<i
 * className>` this file cannot reach inside — so, exactly as `StatTile.tsx`
 * already does for a running streak's glyph, it is wrapped in a coloured
 * `Text` instead: a Font Awesome glyph paints with `currentColor` absent a
 * more specific rule, so the wrapper's colour is the glyph's colour.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens, type Tokens } from '@piju/ui/tokens';

export interface BadgeProps {
  glyph: React.ReactNode;
  name: string;
  earned: boolean;
  /** One of six task-badge families. Decides the earned glyph's hue; locked stays `faint` regardless. */
  family: string;
  testID?: string;
}

/**
 * The earned glyph's hue, one per family — `app.css`, "four hues and six
 * families, and the two without one are the two rituals": `closes` and
 * `week_closes` wear the earned pill's own ink rather than a fifth and sixth
 * colour invented here, because the shell's whole accent palette is these
 * four and a value only this file knew the meaning of would be one more
 * thing to keep in sync with it.
 */
export function badgeFamilyColor(family: string, tokens: Tokens): string {
  switch (family) {
    case 'total':
      return tokens.forest;
    case 'streak':
      return tokens.brick;
    case 'weeks':
      return tokens.accent;
    case 'goal_days':
      return tokens.gold;
    default:
      return tokens.ink;
  }
}

export function Badge(props: BadgeProps): React.ReactElement {
  const tokens = useTokens();
  const glyphColor = props.earned ? badgeFamilyColor(props.family, tokens) : tokens.faint;

  const styles = StyleSheet.create({
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingBlock: 7,
      paddingInline: 10,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    earned: {
      backgroundColor: tokens.surface,
      borderColor: tokens['line-strong'],
    },
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      fontWeight: 600,
    },
    nameEarned: {
      color: tokens.ink,
    },
    nameLocked: {
      color: tokens.faint,
    },
  });

  return (
    <View style={[styles.pill, props.earned && styles.earned]} testID={props.testID}>
      <Text style={{ fontFamily: tokens['font-sans'], color: glyphColor }}>{props.glyph}</Text>
      <Text style={[styles.name, props.earned ? styles.nameEarned : styles.nameLocked]}>{props.name}</Text>
    </View>
  );
}

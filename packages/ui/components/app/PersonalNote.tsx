/**
 * "Personal — only you", as the three sentences the note explains once
 * pressed — the body of `resources/views/app/partials/space-personal-pop.blade.php`.
 *
 * ⚠️ TINY, ON PURPOSE. This is the whole panel: a title, a body sentence, and
 * two points, each with a glyph. `Mast.tsx` draws the trigger button (the
 * word plus the two icons) and owns the open/closed flag as local state —
 * unlike the identity editor and the audience roster, this popover needs no
 * viewport measurement (Blade's own version is a `uk-dropdown` with a fixed
 * `pos: bottom-left` offset, not a custom placement script), so there is
 * nothing here for a Tier B host to measure or place.
 *
 * ⚠️ `role="note"`, NOT `"dialog"` — Blade's own docblock: nothing in here is
 * focusable and there is no close control, so a screen reader that announced
 * a dialog would send its reader looking for a way out of three sentences.
 *
 * ⚠️ `!open` RENDERS NOTHING, exactly as `DeferChoices.tsx` does — there is
 * no CSS `display` to withhold here, only presence in the tree.
 *
 * The caller owns hover, press, Escape and focus-leave dismissal.
 *
 * ⚠️ POSITIONED BY THE CALLER'S OWN `position: relative`, NOT HERE — the same
 * split `DeferChoices.tsx` keeps with `FocusView.tsx`'s wrapping `View`.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface PersonalNotePoint {
  /** A full Font Awesome class string, named only as `props.icon()`'s argument. */
  glyph: string;
  text: string;
}

export interface PersonalNoteProps {
  id?: string;
  open: boolean;
  title: string;
  body: string;
  points: PersonalNotePoint[];
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function PersonalNote(props: PersonalNoteProps): React.ReactElement | null {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    panel: {
      position: 'absolute',
      top: 32,
      left: 0,
      width: 320,
      padding: 12,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.06,
      shadowRadius: 14,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: 700,
      color: tokens.ink,
      marginBottom: 5.6,
      lineHeight: 19.2,
    },
    body: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.muted,
      marginBottom: 8,
      lineHeight: 17.92,
    },
    list: {
      gap: 7.2,
    },
    point: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 7.2,
    },
    // ⚠️ `fontFamily` AND `lineHeight` — this icon-only `<Text>` had gained
    // neither (in no batch's own file list, unlike its sibling `pointText`
    // beside it). `lineHeight` equal to `fontSize` rather than `pointText`'s
    // own 17.92: this is a fixed-width icon gutter (`width: 16`), not flowing
    // prose, and `marginTop: 2.4` already nudges it to sit against the first
    // line of text — a taller, row-rhythm line box would double-count that
    // nudge rather than restate it.
    pointGlyph: {
      fontFamily: tokens['font-sans'],
      width: 16,
      textAlign: 'center',
      color: tokens.faint,
      fontSize: 12.8,
      lineHeight: 12.8,
      marginTop: 2.4,
    },
    pointText: {
      flex: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.muted,
      lineHeight: 17.92,
    },
  });

  if (!props.open) {
    return null;
  }

  return (
    <View id={props.id} dataSet={{ personalNotePanel: '' }} style={styles.panel} role="note" testID={props.testID ?? 'personal-note-panel'}>
      <Text style={styles.title} testID="personal-note-title">
        {props.title}
      </Text>

      <Text style={styles.body} testID="personal-note-body">
        {props.body}
      </Text>

      <View style={styles.list} testID="personal-note-points">
        {props.points.map((point, index) => (
          <View key={index} style={styles.point} testID={`personal-note-point-${index}`}>
            <Text style={styles.pointGlyph}>{props.icon(point.glyph)}</Text>
            <Text style={styles.pointText}>{point.text}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

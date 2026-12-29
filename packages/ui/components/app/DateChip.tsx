/**
 * One date, drawn as the pill every screen in this product draws it as —
 * `search.blade.php:328-332`'s inline `.tasks-chip` (`.tasks-chip--overdue`
 * where `isOverdue()`), the same shape the board, Home and the drawer all
 * draw for a due date.
 *
 * ⚠️ TIER A, AND IT TAKES NO DATE. The text, the title and the tone are all
 * already decided — `DueLabel::forDate()` for the text, `$date->format('d/m/Y')`
 * for the title, `isOverdue()` for the tone — and `HostClock`/`inReaderZone()`
 * stay server-side. A chip that took a `Date` or an ISO string would be a
 * second implementation of the reader's day, which is the exact trap
 * `AGENDA.md`'s `APP_TIMEZONE` rule exists to close off.
 *
 * ⚠️ `tone` IS A THREE-WAY ENUM, NOT A BOOLEAN. `'overdue'` and `'urgent'`
 * draw identically today (`.tasks-chip--overdue` and `.tasks-chip--urgent`
 * are both `background: var(--brick-tint); border-color: transparent; color:
 * var(--brick);`) — but Trash's countdown chip already wants `'urgent'` for a
 * task about to be purged, and the board's start-date chip will want a third
 * meaning later. A boolean would have to be renamed the day either arrives;
 * the tone is spelled out now instead.
 *
 * ⚠️ `TrashRow.tsx` HAS A DATE CHIP OF ITS OWN THAT THIS SUPERSEDES. Refactoring
 * Trash to use this one is out of scope here — it is a `/system`-adjacent
 * screen nobody on this page owns — and is recorded as a follow-up rather than
 * done silently.
 *
 * ⚠️ THE TOOLTIP SITS ON THE TEXT, NOT THE WHOLE PILL. Blade's
 * `title="{{ $date->format('d/m/Y') }}"` is on the outer `<span
 * class="tasks-chip">`, so hovering the chip's own padding shows it too.
 * `ViewProps` (`packages/ui/primitives.tsx`) carries no `title` route at all —
 * only `Text`/`Pressable` do — so the container here is a `View` and the
 * title lands on the label `Text` instead; hovering the bare padding around it
 * shows nothing. Recorded rather than silently treated as exact.
 */

import React from 'react';
import { StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';

export type DateChipTone = 'plain' | 'overdue' | 'urgent';

export interface DateChipShape {
  /** `DueLabel::forDate()` — "Tomorrow", "3 Oct", "2 days ago". Finished. */
  text: string;
  /** The full date for the title attribute: `$date->format('d/m/Y')`. */
  title: string;
  tone: DateChipTone;
  /** ⚠️ OPTIONAL. Search draws none; the board draws a calendar glyph. */
  glyph?: string | null;
  /** ⚠️ OPTIONAL. Spoken name when it must say more than the text (Home's "20 days late"). */
  label?: string;
}

export interface DateChipProps {
  chip: DateChipShape;
  icon?: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function DateChip(props: DateChipProps): React.ReactElement {
  const tokens = useTokens();
  const { chip } = props;
  // `.tasks-chip--overdue` and `.tasks-chip--urgent` (app.css:728,731) are the
  // same declaration today — both brick. `'plain'` is the base `.tasks-chip`.
  const hot = chip.tone === 'overdue' || chip.tone === 'urgent';

  const styles = StyleSheet.create({
    // `.tasks-chip` (app.css:706): `gap: .25rem`, `font-size: .69rem`,
    // `line-height: 1.6` (its OWN override, not the body's 1.5),
    // `padding: .05rem .42rem`, `border-radius: 999px`.
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      maxWidth: '100%',
      paddingVertical: 0.8,
      paddingHorizontal: 6.72,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: hot ? 'transparent' : tokens.line,
      backgroundColor: hot ? tokens['brick-tint'] : tokens['surface-2'],
    },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.04,
      lineHeight: 17.664,
      fontWeight: 700,
      color: hot ? tokens.brick : tokens.muted,
    },
    // Read by a screen reader, drawn nowhere: a role-less aria-label is ignored.
    srOnly: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', fontFamily: tokens['font-sans'], lineHeight: 17.664 },
  });

  const glyph = chip.glyph;
  const showGlyph = glyph !== undefined && glyph !== null && props.icon !== undefined;

  return (
    <View style={styles.chip} testID={props.testID}>
      {showGlyph && <Text style={styles.text}>{props.icon!(glyph)}</Text>}
      <Text style={styles.text} title={chip.title} aria-hidden={chip.label !== undefined ? true : undefined}>
        {chip.text}
      </Text>
      {chip.label !== undefined && <Text style={styles.srOnly}>{chip.label}</Text>}
    </View>
  );
}

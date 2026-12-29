/**
 * A wrapping row of small pills — `.tasks-chip`, drawn several to a row on
 * three of these screens: a member's "you"/"suspended" badges
 * (`people.blade.php:67,70`), a team card's member/space counts and its
 * archived flag (`settings/partials/teams-body.blade.php:182-191`), and a
 * pending invitation's role chip (`people.blade.php:256`).
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `useTokens()` only.
 *
 * ⚠️ NOT `ui/system/Chip.tsx`, THOUGH THE SHAPE IS CLOSE. That file's
 * `tone` is `'error' | 'warning'` for a level or a limit; this row's only
 * two looks are the plain pill and `.tasks-chip--warning` (the suspended
 * badge — `people.blade.php:70`, a class with no matching rule anywhere in
 * `app.css`/`workspace.css` today, so `warning` here is styled from
 * `Chip.tsx`'s own `warning` tone rather than left to draw nothing).
 *
 * ⚠️ ONE COMPONENT FOR THE ROW, NOT A LOOSE `Chip` PER CALLER, because every
 * site above draws two or three chips together and `.tasks-chip` has no gap
 * of its own — the row is what supplies `.tasks-space-meta`'s `gap` between
 * them (`app.css`'s space-meta rule, reused here rather than named, since no
 * caller on these seven screens needs the chips without the gap).
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface ChipRowItem {
  label: string;
  tone?: 'warning';
  /** A Font Awesome node from the web container — Tier A does not know Font Awesome. */
  icon?: React.ReactNode;
  testID?: string;
}

export interface ChipRowProps {
  chips: ChipRowItem[];
  testID?: string;
}

export function ChipRow(props: ChipRowProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6.4,
    },
    // `.tasks-chip`.
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 0.8,
      paddingHorizontal: 6.7,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      maxWidth: '100%',
    },
    base: {
      backgroundColor: tokens['surface-2'],
      borderColor: tokens.line,
    },
    warning: {
      backgroundColor: tokens['gold-tint'],
      borderColor: 'transparent',
    },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 17.6,
      fontWeight: 700,
    },
    baseText: {
      color: tokens.muted,
    },
    warningText: {
      color: tokens.gold,
    },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      {props.chips.map((chip, index) => (
        <View
          key={`${chip.label}-${index}`}
          style={[styles.chip, chip.tone === 'warning' ? styles.warning : styles.base]}
          testID={chip.testID}
        >
          {chip.icon}
          <Text style={[styles.text, chip.tone === 'warning' ? styles.warningText : styles.baseText]}>
            {chip.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

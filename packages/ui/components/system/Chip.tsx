/**
 * The `.tasks-chip` pill, for a tier name, a state or a count inside a
 * `/system` table cell.
 *
 * ⚠️ TIER A. See `TrashRow.tsx`'s own chip for the pattern this is lifted
 * from — the shape is identical, only pulled out so eight screens do not each
 * grow their own copy.
 *
 * ⚠️ `muted` IS A SECOND, QUIETER PILL, NOT PLAIN TEXT. The Blade screens
 * sometimes print a bare `uk-text-muted` span instead of a chip for a
 * default/uninteresting value (`users.blade.php`'s "no tier" and "active"
 * cells). That choice — chip or no chip at all — is the calling screen's to
 * make by simply not rendering this component; what `muted` gives it INSTEAD
 * is a de-emphasised pill for a value that is still worth a tag, just not
 * one to draw the eye to (a zero count beside a positive one, an inactive
 * state that still wants its own cell shape for a table to line up).
 *
 * ⚠️ `tone` IS A THIRD SHAPE AGAIN, FOR A VALUE THAT IS WRONG RATHER THAN
 * QUIET. `error`/`warning` are the tinted, borderless pill the Log and Usage
 * screens need for a level or a limit — `brick-tint`/`brick` and
 * `gold-tint`/`gold`, the same pair `.tasks-log-level--error` and
 * `--warning` draw in the Blade original. `muted` and `tone` can both be
 * passed at once; `tone` wins, because a chip is never BOTH de-emphasised and
 * a problem.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface ChipProps {
  label: string;
  muted?: boolean;
  tone?: 'error' | 'warning';
  /** A hover hint. The web draws a tooltip; native ignores it. */
  title?: string;
  testID?: string;
}

export function Chip(props: ChipProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    chip: {
      flexDirection: 'row',
      alignSelf: 'flex-start',
      alignItems: 'center',
      paddingBlock: 1,
      paddingInline: 7,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
    },
    base: {
      backgroundColor: tokens['surface-2'],
      borderColor: tokens.line,
    },
    muted: {
      backgroundColor: 'transparent',
      borderColor: tokens['line-soft'],
    },
    error: {
      backgroundColor: tokens['brick-tint'],
      borderColor: 'transparent',
    },
    warning: {
      backgroundColor: tokens['gold-tint'],
      borderColor: 'transparent',
    },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      fontWeight: 700,
      lineHeight: 18,
    },
    baseText: {
      color: tokens['ink-soft'],
    },
    mutedText: {
      color: tokens.muted,
      fontWeight: 600,
    },
    errorText: {
      color: tokens.brick,
    },
    warningText: {
      color: tokens.gold,
    },
  });

  const boxStyle =
    props.tone === 'error'
      ? styles.error
      : props.tone === 'warning'
        ? styles.warning
        : props.muted === true
          ? styles.muted
          : styles.base;

  const textStyle =
    props.tone === 'error'
      ? styles.errorText
      : props.tone === 'warning'
        ? styles.warningText
        : props.muted === true
          ? styles.mutedText
          : styles.baseText;

  return (
    <View style={[styles.chip, boxStyle]} testID={props.testID}>
      <Text style={[styles.text, textStyle]} title={props.title}>
        {props.label}
      </Text>
    </View>
  );
}

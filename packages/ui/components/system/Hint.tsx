/**
 * Three small pieces of text vocabulary shared by the `/system` screens:
 * a paragraph of help under a control (`.tasks-settings-hint`), a secondary
 * line under a cell's main value (`.uk-text-muted.uk-text-small`), and a
 * section title with a hairline rule beside it (`.tasks-team-heading`).
 *
 * ⚠️ TIER A. Three exports rather than three files because none of them is
 * more than a `Text` with a size and a colour — a separate docblock each
 * would outweigh the component it describes.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface HintProps {
  children: React.ReactNode;
}

export function Hint(props: HintProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
      lineHeight: 18,
    },
  });

  return <Text style={styles.hint}>{props.children}</Text>;
}

export interface DetailProps {
  children: React.ReactNode;
}

/** The secondary line under a cell's main value — smaller and quieter still. */
export function Detail(props: DetailProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    detail: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      color: tokens.muted,
    },
  });

  return <Text style={styles.detail}>{props.children}</Text>;
}

export interface HeadingProps {
  label: string;
  icon?: React.ReactNode;
}

/**
 * A section title with a trailing hairline, standing in for
 * `.tasks-team-heading`'s `::after` rule — React Native has no pseudo-element,
 * so the rule is a real, flex-grown `View` instead.
 */
export function Heading(props: HeadingProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBlock: 12,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      fontWeight: 800,
      letterSpacing: 1,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    rule: {
      flexGrow: 1,
      flexShrink: 1,
      height: 1,
      backgroundColor: tokens.line,
    },
  });

  return (
    <View style={styles.row}>
      {props.icon}
      <Text style={styles.label}>{props.label}</Text>
      <View style={styles.rule} />
    </View>
  );
}

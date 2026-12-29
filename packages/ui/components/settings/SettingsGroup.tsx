/**
 * A titled card with a hairline under its header — the repeated shape of
 * every account body: a heading, an optional line of help under it, then
 * the fields the section actually holds.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` primitives and `useTokens()` only, like
 * every file beside it — see `resources/js/ui/system/ConfirmPanel.tsx` for
 * the card shape this borrows its border and radius from.
 */

import React from 'react';
import { StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';

export interface SettingsGroupProps {
  title: string;
  hint?: string;
  children: React.ReactNode;
  testID?: string;
}

export function SettingsGroup(props: SettingsGroupProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    card: {
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    header: {
      gap: 4,
      paddingBlock: 14,
      paddingInline: 16,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      fontWeight: 700,
      color: tokens.ink,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.muted,
      lineHeight: 17,
    },
    hairline: {
      height: 1,
      backgroundColor: tokens.line,
    },
    body: {
      gap: 14,
      padding: 16,
    },
  });

  return (
    <View style={styles.card} testID={props.testID}>
      <View style={styles.header}>
        <Text style={styles.title}>{props.title}</Text>
        {props.hint !== undefined && <Text style={styles.hint}>{props.hint}</Text>}
      </View>

      <View style={styles.hairline} />

      <View style={styles.body}>{props.children}</View>
    </View>
  );
}

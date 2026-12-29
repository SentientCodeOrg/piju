/**
 * An icon, one sentence and at most one action: the empty state every Mine
 * view draws (`FocusView`'s block is the model). Two uses — "Nothing here yet"
 * with a way to add, "Nothing matches these filters" with a way to clear.
 *
 * ⚠️ `icon` IS A NODE, like `Notice`'s: the container passes its own glyph.
 * The sentence is a finished string; this file owns no key.
 */

import React from 'react';
import { StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';
import { Button } from './Button';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  text: string;
  action?: { label: string; onPress: () => void };
  testID?: string;
}

export function EmptyState(props: EmptyStateProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    root: { alignItems: 'center', gap: 10, paddingBlock: 40, paddingInline: 16 },
    icon: { fontFamily: tokens['font-sans'], fontSize: 28, lineHeight: 28, color: tokens.faint },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 21,
      color: tokens.muted,
      textAlign: 'center',
      maxWidth: 416,
    },
  });

  return (
    <View style={styles.root} testID={props.testID}>
      {props.icon != null && <Text style={styles.icon}>{props.icon}</Text>}
      <Text style={styles.text}>{props.text}</Text>
      {props.action != null && (
        <Button
          label={props.action.label}
          tone="ghost"
          onPress={props.action.onPress}
          testID={props.testID === undefined ? undefined : `${props.testID}-action`}
        />
      )}
    </View>
  );
}

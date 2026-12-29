import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';
import { Marked } from '../notes/Marked';

export interface SearchMetadataRowProps {
  title: string;
  detail?: string | null;
  hint?: string | null;
  icon?: React.ReactNode;
  onPress: () => void;
  testID?: string;
  /** What was searched for: its first folded match is marked in the title and the detail (D6). */
  query?: string | null;
}

/** A local note or file match. The host supplies context and the action it supports. */
export function SearchMetadataRow({ title, detail, hint, icon, onPress, testID, query }: SearchMetadataRowProps): React.ReactElement {
  const tokens = useTokens();
  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 64,
      paddingHorizontal: 16,
      paddingVertical: 12,
      gap: 12,
      backgroundColor: tokens.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.line,
    },
    active: { backgroundColor: tokens['surface-2'] },
    body: { flex: 1, minWidth: 0, gap: 4 },
    title: {
      fontFamily: tokens['font-sans'], fontSize: 15, lineHeight: 22,
      fontWeight: 600, color: tokens.ink, overflowWrap: 'anywhere',
    },
    detail: {
      fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 19,
      color: tokens.muted, overflowWrap: 'anywhere',
    },
    hint: {
      fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18,
      color: tokens['ink-soft'], overflowWrap: 'anywhere',
    },
  });

  return (
    <Pressable
      role="button"
      accessibilityLabel={[title, detail, hint].filter(Boolean).join('. ')}
      onPress={onPress}
      style={({ pressed, hovered }) => [styles.row, (pressed || hovered) && styles.active]}
      testID={testID}
    >
      {icon != null && <View aria-hidden>{icon}</View>}
      <View style={styles.body}>
        <Text style={styles.title}><Marked text={title} query={query} /></Text>
        {detail ? <Text style={styles.detail} numberOfLines={2} testID={testID ? `${testID}-detail` : undefined}><Marked text={detail} query={query} /></Text> : null}
        {hint ? <Text style={styles.hint} testID={testID ? `${testID}-hint` : undefined}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

import React from 'react';
import { StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';

export interface CommentRowProps {
  author: string;
  avatar: React.ReactNode;
  whenLabel: string;
  /** A pending status replaces the unconfirmed local timestamp. */
  status?: React.ReactNode;
  badges?: React.ReactNode;
  /** A personal note: the row is tinted, a note only its writer reads. */
  personal?: boolean;
  children: React.ReactNode;
  testID?: string;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}

/** Shared comment layout; prose, permissions and actions remain with the host. */
export function CommentRow({ author, avatar, whenLabel, status, badges, personal, children, testID, onPointerEnter, onPointerLeave }: CommentRowProps): React.ReactElement {
  const tokens = useTokens();
  const styles = StyleSheet.create({
    row: { flexDirection: 'row', gap: 9.6, paddingVertical: 9.6, borderBottomWidth: 1, borderBottomColor: tokens.line, borderStyle: 'solid' },
    // The 3px gold edge sits on the logical start, so it flips under RTL.
    personal: { backgroundColor: tokens['gold-tint'], borderRadius: 8, paddingHorizontal: 8, borderStartWidth: 3, borderStartColor: tokens.gold },
    body: { flex: 1, minWidth: 0, gap: 4 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
    author: { fontFamily: tokens['font-sans'], fontSize: 13.44, lineHeight: 20.16, fontWeight: 700, color: tokens.ink, flexShrink: 1, overflowWrap: 'anywhere' },
    at: { fontFamily: tokens['font-sans'], fontSize: 11.5, lineHeight: 17.25, color: tokens.faint },
  });
  return <View style={personal === true ? [styles.row, styles.personal] : styles.row} testID={testID} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
    {avatar}
    <View style={styles.body}>
      <View style={styles.head}>
        <Text style={styles.author}>{author}</Text>
        {status ?? <Text style={styles.at}>{whenLabel}</Text>}
        {badges}
      </View>
      {children}
    </View>
  </View>;
}

import React from 'react';

import { Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';

export type SearchPresentationState = 'prompt' | 'empty' | 'results';

export interface SearchPresentationGroup<Item> {
  key: string;
  testID?: string;
  headingTestID?: string;
  label?: string | null;
  context?: string | null;
  count?: number | null;
  glyph?: string | null;
  framed?: boolean;
  marginBottom?: number;
  items: Item[];
}

export interface SearchPresentationProps<Item> {
  state: SearchPresentationState;
  prompt: string;
  empty: string;
  groups: SearchPresentationGroup<Item>[];
  capped?: string | null;
  promptGlyph?: string;
  emptyGlyph?: string;
  emptyAction?: {
    label: string;
    glyph?: string;
    href?: string;
    onPress?: () => void;
  } | null;
  emptyMessageTestID?: string;
  emptyActionTestID?: string;
  icon?: (glyph: string) => React.ReactNode;
  renderItem: (item: Item, group: SearchPresentationGroup<Item>) => React.ReactNode;
  testID?: string;
  /** PHONE-ONLY: the horizontal inset its full-bleed list gives rows but not headings; web and desktop leave it unset. */
  headingInset?: number;
}

/** Shared search states and grouping. Querying, result kinds and navigation stay with each host. */
export function SearchPresentation<Item>(props: SearchPresentationProps<Item>): React.ReactElement {
  const tokens = useTokens();
  const icon = (glyph: string | undefined): React.ReactNode =>
    glyph !== undefined && props.icon !== undefined ? props.icon(glyph) : null;

  const styles = StyleSheet.create({
    root: { flexDirection: 'column' },
    message: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: 9.6,
      paddingVertical: 48,
      paddingHorizontal: 24,
    },
    messageGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 28.8,
      lineHeight: 43.2,
      color: tokens.faint,
    },
    messageText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.4,
      lineHeight: 21.6,
      color: tokens.muted,
      textAlign: 'center',
    },
    action: { flexDirection: 'row', alignItems: 'center', gap: 6.4, marginTop: 6.4 },
    actionGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.brick,
    },
    actionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      fontWeight: 600,
      color: tokens.brick,
    },
    heading: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 30.4,
      marginBottom: 12.8,
    },
    headingGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens.faint,
    },
    headingText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: 800,
      letterSpacing: 1.12,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    context: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      fontWeight: 600,
      color: tokens['ink-soft'],
      backgroundColor: tokens['accent-tint'],
      paddingVertical: 0.8,
      paddingHorizontal: 6.4,
      borderRadius: 999,
    },
    count: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      fontWeight: 800,
      color: tokens.muted,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 999,
      paddingVertical: 0.8,
      paddingHorizontal: 5.6,
      minWidth: 21.6,
      textAlign: 'center',
    },
    framed: {
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 14,
      backgroundColor: tokens.surface,
      overflow: 'hidden',
    },
    cap: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens.muted,
      textAlign: 'center',
      paddingVertical: 24,
      paddingHorizontal: 24,
    },
  });

  const message = props.state === 'prompt' ? props.prompt : props.empty;
  const messageGlyph = props.state === 'prompt' ? props.promptGlyph : props.emptyGlyph;

  return (
    <View style={styles.root} testID={props.testID ?? 'search-presentation'}>
      {props.state !== 'results' ? (
        <View style={styles.message} testID={`search-${props.state}`}>
          {messageGlyph !== undefined && <Text style={styles.messageGlyph}>{icon(messageGlyph)}</Text>}
          <Text style={styles.messageText} testID={props.state === 'empty' ? props.emptyMessageTestID ?? 'search-empty-message' : 'search-prompt-message'}>{message}</Text>
          {props.state === 'empty' && props.emptyAction != null && (
            <Pressable
              style={styles.action}
              href={props.emptyAction.href}
              onPress={props.emptyAction.onPress}
              testID={props.emptyActionTestID ?? 'search-empty-action'}
            >
              {props.emptyAction.glyph !== undefined && <Text style={styles.actionGlyph}>{icon(props.emptyAction.glyph)}</Text>}
              <Text style={styles.actionText}>{props.emptyAction.label}</Text>
            </Pressable>
          )}
        </View>
      ) : (
        props.groups.map((group) => (
          <View key={group.key} testID={group.testID ?? `search-group-${group.key}`}>
            {group.label != null && (
              <View style={[styles.heading, props.headingInset ? { paddingHorizontal: props.headingInset } : undefined]} testID={group.headingTestID ?? `search-group-heading-${group.key}`}>
                {group.glyph != null && <Text style={styles.headingGlyph}>{icon(group.glyph)}</Text>}
                <Text style={styles.headingText}>{group.label}</Text>
                {group.context != null && <Text style={styles.context}>{group.context}</Text>}
                {group.count != null && <Text style={styles.count}>{group.count}</Text>}
              </View>
            )}
            <View style={[group.framed === false ? undefined : styles.framed, { marginBottom: group.marginBottom }]}>
              {group.items.map((item) => props.renderItem(item, group))}
            </View>
          </View>
        ))
      )}
      {props.state === 'results' && props.capped != null && <Text style={styles.cap} testID="search-capped">{props.capped}</Text>}
    </View>
  );
}

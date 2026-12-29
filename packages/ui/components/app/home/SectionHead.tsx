/**
 * A day-sheet section's heading and the one link beside it ("Needs you" and
 * its See all, "Coming up" and Week view, "Your spaces" and All spaces). Tier A.
 *
 * ⚠️ THE LINK IS A REAL `href` ON THE WEB AND A PRESS WHERE THE HOST HAS NO
 * ROUTER — `BoardsStrip`'s own `onAllBoards` rule. The row is 44px tall so the
 * link is a target a finger can hit.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';

export interface SectionHeadProps {
  title: string;
  id?: string;
  link?: { label: string; href?: string; onPress?: () => void } | null;
  testID?: string;
}

export function SectionHead(props: SectionHeadProps): React.ReactElement {
  const tokens = useTokens();
  const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
    title: { flexShrink: 1, minWidth: 0, fontFamily: tokens['font-sans'], fontSize: 20, lineHeight: 26, fontWeight: 700, letterSpacing: -0.2, color: tokens.ink },
    link: { flexShrink: 0, minHeight: 44, justifyContent: 'center' },
    linkText: { fontFamily: tokens['font-sans'], fontSize: 14, lineHeight: 21, fontWeight: 600, color: tokens['accent-deep'] },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      <Text role="heading" aria-level={2} id={props.id} style={styles.title}>{props.title}</Text>
      {props.link != null && (
        <Pressable
          style={styles.link}
          {...(props.link.onPress === undefined ? { href: props.link.href } : { onPress: props.link.onPress })}
          testID={props.testID === undefined ? undefined : `${props.testID}-link`}
        >
          <Text style={styles.linkText}>{props.link.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

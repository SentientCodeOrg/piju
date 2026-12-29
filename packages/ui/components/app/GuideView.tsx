/**
 * The in-app guide: a contents list, one page's title and body, previous and
 * next, and a link to the same page on piju.app.
 *
 * ⚠️ TIER A. Props and callbacks, no DOM, no transport. `body` is a node the
 * container supplies, because the page is server-rendered HTML and Tier A
 * cannot print HTML; every sentence arrives finished in `labels`
 * (`GuideController`). dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D8
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { TextLink } from '../system/index';

export interface GuideLink {
  title: string;
  href: string;
}

export interface GuidePage extends GuideLink {
  key: string;
}

export interface GuideHeading {
  level: number;
  id: string;
  text: string;
}

export interface GuideLabels {
  title: string;
  contents: string;
  onThisPage: string;
  previous: string;
  next: string;
  readOnWeb: string;
}

export interface GuideViewProps {
  pages: GuidePage[];
  page: { key: string; title: string; headings: GuideHeading[] };
  prev: GuideLink | null;
  next: GuideLink | null;
  labels: GuideLabels;
  websiteUrl: string;
  /** The rendered page; the container prints the server's HTML. */
  body: React.ReactNode;
  onNavigate: (href: string) => void;
  onHeading: (id: string) => void;
  onOpenWebsite: (url: string) => void;
  testID?: string;
}

export function GuideView(props: GuideViewProps): React.ReactElement {
  const tokens = useTokens();
  const sections = props.page.headings.filter((heading) => heading.level === 2);
  // ⚠️ NARROW: THE PAGE FIRST, THE CONTENTS AFTER. Wrapped side by side, a
  // phone reader scrolled past eleven titles before the first sentence.
  const narrow = useWindowDimensions().width < 720;

  const styles = StyleSheet.create({
    root: { flex: 1, flexBasis: 0, minWidth: 0, flexDirection: narrow ? 'column' : 'row', gap: 32 },
    side: narrow ? { gap: 2 } : { flexGrow: 0, flexShrink: 0, flexBasis: 220, gap: 2 },
    main: narrow ? { minWidth: 0, gap: 16 } : { flexGrow: 1, flexShrink: 1, flexBasis: 360, minWidth: 0, gap: 16 },
    eyebrow: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, fontWeight: 700, color: tokens.muted, marginBottom: 6 },
    item: { paddingBlock: 6, paddingInline: 10, borderRadius: 8 },
    itemCurrent: { backgroundColor: tokens.surface },
    itemText: { fontFamily: tokens['font-sans'], fontSize: 14, lineHeight: 21, color: tokens.ink },
    itemTextCurrent: { fontWeight: 700 },
    sub: { paddingBlock: 3, paddingInline: 20 },
    subText: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 19.5, color: tokens.muted },
    title: { fontFamily: tokens['font-sans'], fontSize: 28, lineHeight: 36, fontWeight: 700, color: tokens.ink },
    pager: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
    pagerText: { fontFamily: tokens['font-sans'], fontSize: 14, lineHeight: 21, fontWeight: 600, color: tokens.accent },
    pagerLabel: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, color: tokens.muted },
  });

  const contents = (
    <View style={styles.side} role="navigation" accessibilityLabel={props.labels.contents}>
      <Text style={styles.eyebrow}>{props.labels.contents}</Text>
      {props.pages.map((entry) => {
        const current = entry.key === props.page.key;

        return (
          <View key={entry.key}>
            <Pressable
              role="link"
              accessibilityLabel={entry.title}
              onPress={() => props.onNavigate(entry.href)}
              style={current ? [styles.item, styles.itemCurrent] : styles.item}
              testID={`guide-page-${entry.key}`}
            >
              <Text style={current ? [styles.itemText, styles.itemTextCurrent] : styles.itemText}>{entry.title}</Text>
            </Pressable>
            {current &&
              sections.map((heading) => (
                <Pressable
                  key={heading.id}
                  role="link"
                  accessibilityLabel={heading.text}
                  onPress={() => props.onHeading(heading.id)}
                  style={styles.sub}
                  testID={`guide-heading-${heading.id}`}
                >
                  <Text style={styles.subText}>{heading.text}</Text>
                </Pressable>
              ))}
          </View>
        );
      })}
    </View>
  );

  return (
    <View style={styles.root} testID={props.testID ?? 'guide'}>
      {!narrow && contents}

      <View style={styles.main}>
        <Text role="heading" aria-level={1} style={styles.title} testID="guide-title">
          {props.page.title}
        </Text>
        {props.body}
        <View style={styles.pager}>
          {props.prev !== null ? (
            <Pressable role="link" onPress={() => props.onNavigate(props.prev!.href)} testID="guide-prev">
              <Text style={styles.pagerLabel}>{props.labels.previous}</Text>
              <Text style={styles.pagerText}>{props.prev.title}</Text>
            </Pressable>
          ) : (
            <View />
          )}
          {props.next !== null && (
            <Pressable role="link" onPress={() => props.onNavigate(props.next!.href)} testID="guide-next">
              <Text style={styles.pagerLabel}>{props.labels.next}</Text>
              <Text style={styles.pagerText}>{props.next.title}</Text>
            </Pressable>
          )}
        </View>
        <View>
          <TextLink label={props.labels.readOnWeb} onPress={() => props.onOpenWebsite(props.websiteUrl)} muted testID="guide-web" />
        </View>
      </View>
      {narrow && contents}
    </View>
  );
}

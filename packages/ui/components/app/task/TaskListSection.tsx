import React from 'react';
import { StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';
import { TaskRowContent, type TaskRowContentProps } from './TaskRowContent';

export interface TaskListItem extends TaskRowContentProps { key: string }
/** Bounded task groups. List virtualization stays with the platform host. */
export function TaskListSection({ title, items, empty, loading, flush = false, wrapRow = (_key, row) => row, renderItem = (content) => <TaskRowContent {...content} /> }: {
  title: string; items: readonly TaskListItem[] | null; empty: string; loading: string;
  /**
   * Draws one row's content. Defaults to the shared `TaskRowContent` — the
   * phone host swaps this in for its own comfortable/compact row (D-phone-
   * redesign) without this file, or any other caller, changing at all.
   */
  renderItem?: (content: TaskRowContentProps) => React.ReactElement;
  /**
   * Inside a card that already draws the heading and the gutter.
   *
   * ⚠️ THE SECOND SHELL IS WHAT MADE ONE SCREEN READ AS TWO PRODUCTS. This
   * section is a full-bleed strip whose rows carry their own 16 inset and
   * their own rules; `FoldCard` is an inset card that brings a border, a
   * radius and 17.6 of padding of its own, plus a heading (the name, the
   * glyph and the count). Nested without this flag, the two stack: a task row
   * sat 16 from the screen edge and a file row directly below it sat at 34.6,
   * under a heading drawn twice. On, the card owns both and this draws rows
   * only. Off — the desktop's My Tasks, and anything not in a card — nothing
   * about this component changes.
   */
  flush?: boolean;
  /**
   * Wraps one row, keyed. A phone host uses this to add a native swipe/long-
   * press gesture around the shared row without this file ever naming a
   * gesture library — the identity default leaves every other caller
   * unchanged.
   */
  wrapRow?: (key: string, row: React.ReactElement) => React.ReactElement;
}): React.ReactElement {
  const t = useTokens();
  const inset = flush ? 0 : 16;
  const styles = StyleSheet.create({
    root: { gap: flush ? 0 : 8 },
    heading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 16 },
    title: { fontFamily: t['font-sans'], fontSize: 16, lineHeight: 24, fontWeight: '600', color: t.ink },
    count: { fontFamily: t['font-sans'], fontSize: 12, lineHeight: 18, color: t.muted },
    message: { fontFamily: t['font-sans'], fontSize: 14, lineHeight: 21, color: t.muted, paddingHorizontal: inset, paddingBottom: flush ? 0 : 12 },
    row: { paddingHorizontal: inset, paddingVertical: 12, backgroundColor: t.surface, borderBottomWidth: 1, borderBottomColor: t.line },
    // A rule under the last row of a card would run into the card's own
    // border. The strip on its own keeps it — that rule separates it from
    // whatever the page puts next.
    lastRow: { borderBottomWidth: 0 },
  });
  return <View style={styles.root}>
    {!flush && <View style={styles.heading}><Text role="heading" style={styles.title}>{title}</Text>{items !== null && <Text style={styles.count}>{items.length}</Text>}</View>}
    {items === null ? <Text style={styles.message}>{loading}</Text> : items.length === 0 ? <Text style={styles.message}>{empty}</Text>
      : items.map(({ key, ...content }, at) => React.cloneElement(
          wrapRow(key, <View style={flush && at === items.length - 1 ? [styles.row, styles.lastRow] : styles.row}>{renderItem(content)}</View>),
          { key }
        ))}
  </View>;
}
